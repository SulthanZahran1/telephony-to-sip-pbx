"""Lab 05: Complete In-Memory Mini B2BUA SIP PBX.

Standard-library-only implementation uniting Act III (Modules 4 & 5):
- Independent Leg A and Leg B B2BUA dialogs (distinct Call-IDs, tags, topology hiding)
- Ordered Dialplan Engine (911 emergency, *97 IVR/voicemail, 2000 parallel-forking
  ring group with CANCEL to losing branches, 1XXX internal, +E.164 PSTN trunk)
- RTP Media Bridge (port pair allocator, bidirectional packet forwarder, MoH injector,
  and dead-media RTP timeout teardown)
- Call Hold (re-INVITE a=sendonly -> 200 OK a=recvonly + MoH injection) & Resume
- Blind Transfer (REFER + 202 Accepted + NOTIFY sipfrag + Leg C origination)
- Attended Transfer (REFER with Replaces + atomic Leg B1 <-> Leg B2 bridge swap)
- 3-Party Mix-Minus Audio Conference Mixer verifying O_i = (sum_j X_j) - X_i (zero self-echo)
- Immutable CDR Engine computing exact duration, billsec, disposition, and Q.850 cause.
"""

from __future__ import annotations

from dataclasses import dataclass, field
import re


# ---------------------------------------------------------------------------
# 1. Clock, Trace Events & Dialplan Engine
# ---------------------------------------------------------------------------


class VirtualClock:
    def __init__(self, start_s: float = 0.0) -> None:
        self.now: float = start_s

    def advance(self, delta_s: float) -> float:
        if delta_s < 0:
            raise ValueError("Clock cannot move backwards")
        self.now = round(self.now + delta_s, 3)
        return self.now


@dataclass(frozen=True)
class SignalingEvent:
    time_s: float
    session_id: str
    leg_id: str
    call_id: str
    src: str
    dst: str
    message: str
    detail: str = ""


@dataclass(frozen=True)
class DialplanMatch:
    rule_name: str
    route_type: str  # EMERGENCY, IVR_VOICEMAIL, RING_GROUP, INTERNAL_EXT, PSTN_TRUNK, NOT_FOUND
    targets: tuple[str, ...]
    priority: int


class DialplanEngine:
    """Ordered priority dialplan matching 911, *97, 2000 ring group, 1XXX, +E.164."""

    def __init__(self, ring_group_2000: tuple[str, ...] = ("1001", "1002", "1003")) -> None:
        self.ring_group_2000 = ring_group_2000
        self._rules: list[tuple[int, str, re.Pattern[str], str]] = [
            (10, "emergency-e911", re.compile(r"^911$"), "EMERGENCY"),
            (20, "voicemail-ivr", re.compile(r"^\*97$"), "IVR_VOICEMAIL"),
            (30, "sales-ring-group", re.compile(r"^2000$"), "RING_GROUP"),
            (40, "internal-extension", re.compile(r"^1[0-9]{3}$"), "INTERNAL_EXT"),
            (50, "outbound-e164-trunk", re.compile(r"^\+[1-9][0-9]{6,14}$"), "PSTN_TRUNK"),
        ]

    def match(self, dialed: str) -> DialplanMatch:
        for priority, name, pattern, route_type in self._rules:
            if pattern.match(dialed):
                if route_type == "EMERGENCY":
                    return DialplanMatch(name, route_type, ("e911-psap-trunk",), priority)
                if route_type == "IVR_VOICEMAIL":
                    return DialplanMatch(name, route_type, ("pbx-ivr-voicemail",), priority)
                if route_type == "RING_GROUP":
                    return DialplanMatch(name, route_type, self.ring_group_2000, priority)
                if route_type == "INTERNAL_EXT":
                    return DialplanMatch(name, route_type, (dialed,), priority)
                if route_type == "PSTN_TRUNK":
                    return DialplanMatch(name, route_type, (f"pstn-trunk:{dialed}",), priority)
        return DialplanMatch("unallocated", "NOT_FOUND", (), 999)


# ---------------------------------------------------------------------------
# 2. SIP Legs, RTP Media Bridge & CDR Ledger
# ---------------------------------------------------------------------------


@dataclass
class SipLeg:
    leg_id: str
    call_id: str
    local_tag: str
    remote_tag: str
    party: str
    remote_ip: str
    user_agent: str
    rtp_port: int
    rtcp_port: int
    sdp_direction: str = "sendrecv"
    state: str = "INIT"  # INIT, RINGING, ACTIVE, HELD, CANCELLED, TERMINATED
    last_rtp_at: float = 0.0
    received_rtp: list[bytes] = field(default_factory=list)
    moh_active: bool = False
    exposed_headers: dict[str, str] = field(default_factory=dict)

    @property
    def dialog_id(self) -> str:
        return f"{self.call_id};to-tag={self.remote_tag};from-tag={self.local_tag}"


class RtpMediaBridge:
    """Port-pair allocator, bidirectional RTP packet forwarder, and MoH stream injector."""

    def __init__(self, pbx_media_ip: str = "198.51.100.20", port_start: int = 30000) -> None:
        self.pbx_media_ip = pbx_media_ip
        self._next_port = port_start
        self._legs: dict[str, SipLeg] = {}
        self._peers: dict[str, str] = {}  # leg_id -> peer leg_id
        self.total_forwarded_packets = 0
        self.total_moh_packets = 0

    def allocate_port_pair(self) -> tuple[int, int]:
        rtp_port = self._next_port
        rtcp_port = rtp_port + 1
        self._next_port += 2
        return rtp_port, rtcp_port

    def register_leg(self, leg: SipLeg) -> None:
        self._legs[leg.leg_id] = leg

    def bridge(self, leg_x_id: str, leg_y_id: str) -> None:
        self.unbridge(leg_x_id)
        self.unbridge(leg_y_id)
        self._peers[leg_x_id] = leg_y_id
        self._peers[leg_y_id] = leg_x_id
        self._legs[leg_x_id].moh_active = False
        self._legs[leg_y_id].moh_active = False

    def unbridge(self, leg_id: str) -> None:
        peer = self._peers.pop(leg_id, None)
        if peer is not None:
            self._peers.pop(peer, None)

    def peer_of(self, leg_id: str) -> str | None:
        return self._peers.get(leg_id)

    def forward_rtp(self, from_leg_id: str, payload: bytes, now: float) -> bool:
        src_leg = self._legs[from_leg_id]
        src_leg.last_rtp_at = now
        if src_leg.sdp_direction in ("recvonly", "inactive"):
            return False
        peer_id = self._peers.get(from_leg_id)
        if peer_id is None:
            return False
        dst_leg = self._legs[peer_id]
        if dst_leg.sdp_direction in ("sendonly", "inactive"):
            return False
        dst_leg.received_rtp.append(payload)
        self.total_forwarded_packets += 1
        return True

    def inject_moh(self, target_leg_id: str, now: float, frames: int = 3) -> list[bytes]:
        leg = self._legs[target_leg_id]
        leg.moh_active = True
        injected: list[bytes] = []
        for idx in range(1, frames + 1):
            pkt = f"MOH-RTP-FRAME-{idx}".encode("ascii")
            leg.received_rtp.append(pkt)
            leg.last_rtp_at = now
            injected.append(pkt)
            self.total_moh_packets += 1
        return injected


@dataclass(frozen=True)
class CdrRecord:
    session_id: str
    caller: str
    dialed: str
    route_type: str
    start_time: float
    answer_time: float | None
    end_time: float
    duration: float
    billsec: float
    disposition: str  # ANSWERED, BUSY, CANCELLED, FAILED, MEDIA_TIMEOUT
    q850_cause: int
    leg_a_call_id: str
    leg_b_call_id: str | None


@dataclass
class CallSession:
    session_id: str
    caller: str
    dialed: str
    route_type: str
    leg_a: SipLeg
    leg_b: SipLeg | None = None
    forked_legs: list[SipLeg] = field(default_factory=list)
    start_time: float = 0.0
    answer_time: float | None = None
    end_time: float | None = None
    state: str = "RINGING"  # RINGING, ACTIVE, HELD, TRANSFERRED, TERMINATED
    disposition: str = "IN_PROGRESS"
    q850_cause: int = 16
    ivr_dtmf_log: list[str] = field(default_factory=list)


# ---------------------------------------------------------------------------
# 3. 3-Party Mix-Minus Audio Conference Mixer
# ---------------------------------------------------------------------------


def _clip_pcm16(val: int) -> int:
    return max(-32768, min(32767, val))


class MixMinusConference:
    """Linear PCM audio conference bridge implementing O_i = (sum_j X_j) - X_i."""

    def __init__(self, room_id: str) -> None:
        self.room_id = room_id
        self.participants: list[str] = []

    def join(self, participant_id: str) -> None:
        if participant_id not in self.participants:
            self.participants.append(participant_id)

    def leave(self, participant_id: str) -> None:
        if participant_id in self.participants:
            self.participants.remove(participant_id)

    def mix_frame(self, inputs: dict[str, list[int]]) -> dict[str, list[int]]:
        """Compute mix-minus output frame per participant (zero self-echo)."""
        active = [p for p in self.participants if p in inputs]
        if not active:
            return {}
        frame_len = len(inputs[active[0]])
        for p in active:
            if len(inputs[p]) != frame_len:
                raise ValueError("All conference frames must have equal sample count")

        total_sum = [
            sum(inputs[p][n] for p in active)
            for n in range(frame_len)
        ]
        outputs: dict[str, list[int]] = {}
        for p in active:
            own = inputs[p]
            outputs[p] = [_clip_pcm16(total_sum[n] - own[n]) for n in range(frame_len)]
        return outputs

    def naive_mix_frame(self, inputs: dict[str, list[int]]) -> dict[str, list[int]]:
        """Broken naive mixer sending sum_j X_j to everyone (demonstrates self-echo!)."""
        active = [p for p in self.participants if p in inputs]
        if not active:
            return {}
        frame_len = len(inputs[active[0]])
        total_sum = [
            _clip_pcm16(sum(inputs[p][n] for p in active))
            for n in range(frame_len)
        ]
        return {p: list(total_sum) for p in active}


# ---------------------------------------------------------------------------
# 4. Mini B2BUA SIP PBX Core
# ---------------------------------------------------------------------------


class MiniB2buaPbx:
    """In-memory B2BUA SIP PBX with Dialplan, Bridge, Hold, Transfers, IVR & CDRs."""

    def __init__(
        self,
        domain: str = "pbx.local",
        pbx_ip: str = "198.51.100.20",
        clock: VirtualClock | None = None,
    ) -> None:
        self.domain = domain
        self.pbx_ip = pbx_ip
        self.clock = clock or VirtualClock(0.0)
        self.dialplan = DialplanEngine()
        self.bridge = RtpMediaBridge(pbx_media_ip=pbx_ip)
        self.sessions: dict[str, CallSession] = {}
        self.cdrs: list[CdrRecord] = []
        self.trace: list[SignalingEvent] = []
        self._seq = 0

    def _next_id(self, prefix: str) -> str:
        self._seq += 1
        return f"{prefix}-{self._seq:03d}"

    def _log(
        self,
        session_id: str,
        leg: SipLeg,
        src: str,
        dst: str,
        message: str,
        detail: str = "",
    ) -> None:
        self.trace.append(
            SignalingEvent(
                time_s=self.clock.now,
                session_id=session_id,
                leg_id=leg.leg_id,
                call_id=leg.call_id,
                src=src,
                dst=dst,
                message=message,
                detail=detail,
            )
        )

    def _new_leg(
        self,
        party: str,
        remote_ip: str,
        user_agent: str,
        prefix: str,
        is_outbound: bool = False,
    ) -> SipLeg:
        rtp_port, rtcp_port = self.bridge.allocate_port_pair()
        leg_id = self._next_id(prefix)
        call_id = f"{leg_id}@{self.domain}"
        exposed = (
            {
                "Call-ID": call_id,
                "User-Agent": "MiniB2BUA-PBX/1.0",
                "Contact": f"<sip:pbx@{self.pbx_ip}:5060>",
            }
            if is_outbound
            else {
                "Call-ID": call_id,
                "User-Agent": user_agent,
                "Contact": f"<sip:{party}@{remote_ip}:5060>",
            }
        )
        leg = SipLeg(
            leg_id=leg_id,
            call_id=call_id,
            local_tag=f"pbx-{leg_id}",
            remote_tag=f"ua-{leg_id}",
            party=party,
            remote_ip=remote_ip,
            user_agent=user_agent,
            rtp_port=rtp_port,
            rtcp_port=rtcp_port,
            last_rtp_at=self.clock.now,
            exposed_headers=exposed,
        )
        self.bridge.register_leg(leg)
        return leg

    def _finalize_cdr(self, session: CallSession) -> CdrRecord:
        end_t = self.clock.now
        session.end_time = end_t
        session.state = "TERMINATED"
        duration = round(end_t - session.start_time, 3)
        billsec = (
            round(end_t - session.answer_time, 3)
            if session.answer_time is not None
            else 0.0
        )
        rec = CdrRecord(
            session_id=session.session_id,
            caller=session.caller,
            dialed=session.dialed,
            route_type=session.route_type,
            start_time=session.start_time,
            answer_time=session.answer_time,
            end_time=end_t,
            duration=duration,
            billsec=billsec,
            disposition=session.disposition,
            q850_cause=session.q850_cause,
            leg_a_call_id=session.leg_a.call_id,
            leg_b_call_id=session.leg_b.call_id if session.leg_b else None,
        )
        self.cdrs.append(rec)
        return rec

    def originate_call(
        self,
        caller: str,
        dialed: str,
        caller_ip: str = "10.0.0.50",
        caller_ua: str = "Yealink-T54W/96",
        answer_delay_s: float = 2.0,
        winning_branch: str | None = None,
        callee_busy: bool = False,
        caller_cancels_early: bool = False,
    ) -> CallSession:
        """Process an incoming INVITE on Leg A through Dialplan and B2BUA Leg B origination."""
        sid = self._next_id("sess")
        match = self.dialplan.match(dialed)
        leg_a = self._new_leg(caller, caller_ip, caller_ua, prefix="legA", is_outbound=False)
        session = CallSession(
            session_id=sid,
            caller=caller,
            dialed=dialed,
            route_type=match.route_type,
            leg_a=leg_a,
            start_time=self.clock.now,
        )
        self.sessions[sid] = session

        self._log(sid, leg_a, caller, "PBX", f"INVITE sip:{dialed}@{self.domain}", f"rule={match.rule_name}")
        self._log(sid, leg_a, "PBX", caller, "100 Trying")

        # Unmatched number -> 404 Not Found (Q.850 Cause 1)
        if match.route_type == "NOT_FOUND":
            leg_a.state = "TERMINATED"
            self._log(sid, leg_a, "PBX", caller, "404 Not Found", "Q.850=1 Unallocated Number")
            session.disposition = "FAILED"
            session.q850_cause = 1
            self._finalize_cdr(session)
            return session

        # IVR / Voicemail (*97) -> B2BUA answers Leg A directly without Leg B!
        if match.route_type == "IVR_VOICEMAIL":
            self.clock.advance(0.2)
            leg_a.state = "ACTIVE"
            session.answer_time = self.clock.now
            session.state = "ACTIVE"
            session.disposition = "ANSWERED"
            session.q850_cause = 16
            self._log(sid, leg_a, "PBX", caller, "200 OK (IVR answered locally)", f"SDP={self.pbx_ip}:{leg_a.rtp_port}")
            self._log(sid, leg_a, caller, "PBX", "ACK")
            leg_a.received_rtp.append(b"IVR-PROMPT:Press 1 for messages, 2 to record greeting")
            return session

        # Parallel-forking Ring Group (2000) or single target (1XXX, 911, +E.164)
        targets = match.targets
        branches: list[SipLeg] = []
        for target in targets:
            leg_b = self._new_leg(target, "10.10.0.10", "Callee-UA/1.0", prefix="legB", is_outbound=True)
            leg_b.state = "RINGING"
            branches.append(leg_b)
            extra = "P-Asserted-Identity: E911-LOC" if match.route_type == "EMERGENCY" else "topology-hidden"
            self._log(sid, leg_b, "PBX", target, f"INVITE sip:{target}@{self.domain}", f"Call-ID={leg_b.call_id} ({extra})")

        session.forked_legs = branches

        if callee_busy:
            self.clock.advance(0.5)
            for b in branches:
                b.state = "TERMINATED"
                self._log(sid, b, b.party, "PBX", "486 Busy Here")
            leg_a.state = "TERMINATED"
            self._log(sid, leg_a, "PBX", caller, "486 Busy Here", "Q.850=17 User Busy")
            session.disposition = "BUSY"
            session.q850_cause = 17
            self._finalize_cdr(session)
            return session

        # All branches ring
        self.clock.advance(0.5)
        for b in branches:
            self._log(sid, b, b.party, "PBX", "180 Ringing")
        leg_a.state = "RINGING"
        self._log(sid, leg_a, "PBX", caller, "180 Ringing")

        if caller_cancels_early:
            self.clock.advance(1.5)
            self._log(sid, leg_a, caller, "PBX", "CANCEL")
            self._log(sid, leg_a, "PBX", caller, "200 OK (CANCEL)")
            for b in branches:
                b.state = "CANCELLED"
                self._log(sid, b, "PBX", b.party, "CANCEL")
                self._log(sid, b, b.party, "PBX", "487 Request Terminated")
            leg_a.state = "TERMINATED"
            self._log(sid, leg_a, "PBX", caller, "487 Request Terminated")
            session.disposition = "CANCELLED"
            session.q850_cause = 16
            self._finalize_cdr(session)
            return session

        # Pick winning branch (explicit or first target)
        self.clock.advance(max(0.0, answer_delay_s - 0.5))
        winner = branches[0]
        if winning_branch is not None:
            matched_winners = [b for b in branches if b.party == winning_branch]
            if not matched_winners:
                raise ValueError(f"Winning branch {winning_branch!r} not in {targets}")
            winner = matched_winners[0]

        winner.state = "ACTIVE"
        winner.last_rtp_at = self.clock.now
        self._log(sid, winner, winner.party, "PBX", "200 OK", f"RTP={self.pbx_ip}:{winner.rtp_port}")
        self._log(sid, winner, "PBX", winner.party, "ACK")

        # Send CANCEL to every losing branch in a parallel fork!
        for loser in branches:
            if loser.leg_id != winner.leg_id:
                loser.state = "CANCELLED"
                self._log(sid, loser, "PBX", loser.party, "CANCEL", "Parallel fork lost")
                self._log(sid, loser, loser.party, "PBX", "487 Request Terminated")

        session.leg_b = winner
        leg_a.state = "ACTIVE"
        leg_a.last_rtp_at = self.clock.now
        session.answer_time = self.clock.now
        session.state = "ACTIVE"
        session.disposition = "ANSWERED"
        session.q850_cause = 16

        # Bridge RTP media Leg A <-> Leg B
        self.bridge.bridge(leg_a.leg_id, winner.leg_id)
        self._log(sid, leg_a, "PBX", caller, "200 OK", f"RTP={self.pbx_ip}:{leg_a.rtp_port}")
        self._log(sid, leg_a, caller, "PBX", "ACK")
        return session

    def send_ivr_dtmf(self, session_id: str, digit: str) -> str:
        """Process RFC 4733 DTMF digit on an IVR (*97) session."""
        session = self.sessions[session_id]
        if session.route_type != "IVR_VOICEMAIL" or session.state != "ACTIVE":
            raise ValueError("Session is not an active IVR call")
        session.ivr_dtmf_log.append(digit)
        actions = {
            "1": "PLAYING_NEW_VOICEMAIL_1",
            "2": "RECORDING_GREETING",
            "#": "HANGUP_REQUESTED",
        }
        action = actions.get(digit, "INVALID_MENU_OPTION")
        session.leg_a.received_rtp.append(f"IVR-ACTION:{action}".encode("ascii"))
        return action

    def put_on_hold(self, session_id: str, moh_frames: int = 3) -> list[bytes]:
        """Caller sends re-INVITE (a=sendonly) -> PBX responds a=recvonly and injects MoH into Leg B."""
        session = self.sessions[session_id]
        if session.leg_b is None or session.state != "ACTIVE":
            raise ValueError("Session must be ACTIVE with Leg B to hold")

        session.leg_a.sdp_direction = "sendonly"
        session.leg_a.state = "HELD"
        session.state = "HELD"
        self._log(session_id, session.leg_a, session.caller, "PBX", "re-INVITE (a=sendonly)")
        self._log(session_id, session.leg_a, "PBX", session.caller, "200 OK (a=recvonly)")
        self._log(session_id, session.leg_a, session.caller, "PBX", "ACK")

        # Unbridge Leg A <-> Leg B and feed MoH stream into Leg B
        self.bridge.unbridge(session.leg_a.leg_id)
        return self.bridge.inject_moh(session.leg_b.leg_id, now=self.clock.now, frames=moh_frames)

    def resume_from_hold(self, session_id: str) -> None:
        """Caller sends re-INVITE (a=sendrecv) -> PBX stops MoH and restores Leg A <-> Leg B bridge."""
        session = self.sessions[session_id]
        if session.leg_b is None or session.state != "HELD":
            raise ValueError("Session must be HELD to resume")
        session.leg_a.sdp_direction = "sendrecv"
        session.leg_a.state = "ACTIVE"
        session.state = "ACTIVE"
        self._log(session_id, session.leg_a, session.caller, "PBX", "re-INVITE (a=sendrecv)")
        self._log(session_id, session.leg_a, "PBX", session.caller, "200 OK (a=sendrecv)")
        self._log(session_id, session.leg_a, session.caller, "PBX", "ACK")
        self.bridge.bridge(session.leg_a.leg_id, session.leg_b.leg_id)

    def blind_transfer(self, session_id: str, target_ext: str) -> SipLeg:
        """RFC 3515 Blind Transfer: REFER -> 202 -> NOTIFY sipfrag -> Leg C -> bridge B<->C -> BYE A."""
        session = self.sessions[session_id]
        if session.leg_b is None:
            raise ValueError("Cannot blind-transfer a session without Leg B")
        leg_a = session.leg_a
        leg_b = session.leg_b

        self._log(session_id, leg_a, session.caller, "PBX", f"REFER (Refer-To: sip:{target_ext}@{self.domain})")
        self._log(session_id, leg_a, "PBX", session.caller, "202 Accepted")
        self._log(session_id, leg_a, "PBX", session.caller, "NOTIFY (sipfrag: SIP/2.0 100 Trying)")

        # Originate Leg C to transfer target while keeping Leg B alive
        leg_c = self._new_leg(target_ext, "10.10.0.30", "Target-UA/1.0", prefix="legC", is_outbound=True)
        self._log(session_id, leg_c, "PBX", target_ext, f"INVITE sip:{target_ext}@{self.domain}", f"Call-ID={leg_c.call_id}")
        self.clock.advance(1.0)
        leg_c.state = "ACTIVE"
        leg_c.last_rtp_at = self.clock.now
        self._log(session_id, leg_c, target_ext, "PBX", "200 OK")
        self._log(session_id, leg_c, "PBX", target_ext, "ACK")

        # Atomically re-bridge Leg B <-> Leg C and release Leg A
        self.bridge.bridge(leg_b.leg_id, leg_c.leg_id)
        self._log(session_id, leg_a, "PBX", session.caller, "NOTIFY (sipfrag: SIP/2.0 200 OK)")
        leg_a.state = "TERMINATED"
        self._log(session_id, leg_a, "PBX", session.caller, "BYE", "Blind transfer complete")
        self._log(session_id, leg_a, session.caller, "PBX", "200 OK (BYE)")

        # Update session so Leg B & Leg C remain tracked as active transferred call
        session.leg_a = leg_b
        session.leg_b = leg_c
        session.state = "ACTIVE"
        return leg_c

    def attended_transfer(
        self, held_session_id: str, consult_session_id: str
    ) -> tuple[SipLeg, SipLeg]:
        """RFC 3515 + RFC 3891 Attended Transfer: REFER ?Replaces= -> atomic Leg B1 <-> Leg B2 swap."""
        s1 = self.sessions[held_session_id]
        s2 = self.sessions[consult_session_id]
        if s1.leg_b is None or s2.leg_b is None:
            raise ValueError("Both held and consultation sessions must have active B legs")

        leg_a1, leg_b1 = s1.leg_a, s1.leg_b
        leg_a2, leg_b2 = s2.leg_a, s2.leg_b

        replaces = leg_a2.dialog_id
        self._log(
            held_session_id,
            leg_a1,
            s1.caller,
            "PBX",
            f"REFER (Refer-To: sip:{leg_b2.party}@{self.domain}?Replaces={replaces})",
        )
        self._log(held_session_id, leg_a1, "PBX", s1.caller, "202 Accepted")

        # Atomic media bridge splice: Leg B1 <-> Leg B2 (NO new INVITE needed to Bob or Charlie!)
        self.bridge.bridge(leg_b1.leg_id, leg_b2.leg_id)
        leg_b1.state = "ACTIVE"
        leg_b2.state = "ACTIVE"

        self._log(held_session_id, leg_a1, "PBX", s1.caller, "NOTIFY (sipfrag: SIP/2.0 200 OK)")

        # Tear down both of Transferor's (Alice's) legs
        leg_a1.state = "TERMINATED"
        leg_a2.state = "TERMINATED"
        self._log(held_session_id, leg_a1, "PBX", s1.caller, "BYE", "Attended transfer spliced B1<->B2")
        self._log(consult_session_id, leg_a2, "PBX", s2.caller, "BYE", "Consultation leg released")

        # Close consultation session CDR; keep s1 tracking live B1 <-> B2
        s2.disposition = "ANSWERED"
        s2.q850_cause = 16
        self._finalize_cdr(s2)

        s1.leg_a = leg_b1
        s1.leg_b = leg_b2
        s1.state = "ACTIVE"
        return leg_b1, leg_b2

    def hangup(self, session_id: str, q850_cause: int = 16) -> CdrRecord:
        """Normal BYE teardown on active legs and immutable CDR generation."""
        session = self.sessions[session_id]
        if session.state == "TERMINATED":
            raise ValueError(f"Session {session_id} already terminated")

        self.bridge.unbridge(session.leg_a.leg_id)
        session.leg_a.state = "TERMINATED"
        self._log(session_id, session.leg_a, session.leg_a.party, "PBX", "BYE")
        self._log(session_id, session.leg_a, "PBX", session.leg_a.party, "200 OK (BYE)")
        if session.leg_b is not None:
            session.leg_b.state = "TERMINATED"
            self._log(session_id, session.leg_b, "PBX", session.leg_b.party, "BYE")
            self._log(session_id, session.leg_b, session.leg_b.party, "PBX", "200 OK (BYE)")

        session.q850_cause = q850_cause
        return self._finalize_cdr(session)

    def check_rtp_timeouts(self, timeout_s: float = 30.0) -> list[CdrRecord]:
        """Detect dead-media calls (e.g. phone lost battery without BYE) and tear them down."""
        expired_cdrs: list[CdrRecord] = []
        for session in list(self.sessions.values()):
            if session.state != "ACTIVE" or session.leg_b is None:
                continue
            idle_a = self.clock.now - session.leg_a.last_rtp_at
            idle_b = self.clock.now - session.leg_b.last_rtp_at
            if idle_a >= timeout_s or idle_b >= timeout_s:
                self.bridge.unbridge(session.leg_a.leg_id)
                session.leg_a.state = "TERMINATED"
                session.leg_b.state = "TERMINATED"
                self._log(
                    session.session_id,
                    session.leg_b,
                    "PBX",
                    session.leg_b.party,
                    "BYE (RTP Media Timeout)",
                    f"idle_a={idle_a:.1f}s idle_b={idle_b:.1f}s >= {timeout_s:.1f}s",
                )
                session.disposition = "MEDIA_TIMEOUT"
                session.q850_cause = 102
                expired_cdrs.append(self._finalize_cdr(session))
        return expired_cdrs
