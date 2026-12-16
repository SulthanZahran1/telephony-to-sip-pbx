"""Lab 04: NAT Traversal, RFC 3581 rport, Symmetric RTP, STUN & TURN/RTPEngine Relay.

Standard-library-only deterministic network simulator covering:
- Endpoint-Independent Mapping (EIM / Cone) vs Endpoint-Dependent Mapping (EDM / Symmetric)
  NAT routers with explicit TTL pinhole mapping tables
- (a) SIP signaling break & RFC 3581 Via;rport + received= repair (and UDP pinhole expiry)
- (b) Classic One-Way Audio when SDP advertises private IP 192.168.1.50 without Symmetric RTP
- (c) Symmetric RTP latching onto real observed NAT outer ip:port (plus direct P2P deadlock)
- (d) STUN reflexive discovery succeeding on EIM NAT but failing on EDM NAT
- (e) TURN / RTPEngine public media relay recovering EDM-to-EDM double-symmetric-NAT calls.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum
import ipaddress


Address = tuple[str, int]


PRIVATE_NETS = (
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("100.64.0.0/10"),
    ipaddress.ip_network("169.254.0.0/16"),
)


def is_private_ip(ip: str) -> bool:
    """Return True for RFC 1918 / CGNAT / link-local addresses (allows RFC 5737 WAN docs IPs)."""
    addr = ipaddress.ip_address(ip)
    return any(addr in net for net in PRIVATE_NETS)


class NatBehavior(Enum):
    PUBLIC = "PUBLIC"
    EIM_CONE = "EIM_CONE"            # Same external port for all destinations
    EDM_SYMMETRIC = "EDM_SYMMETRIC"  # Fresh external port per (dst_ip, dst_port)


@dataclass
class UdpDatagram:
    src: Address
    dst: Address
    payload: str


@dataclass
class NatMapping:
    private_addr: Address
    public_addr: Address
    remote_dst: Address | None  # None for EIM (any remote), specific Address for EDM
    expires_at: float


class NatRouter:
    """Simulated NAT router with EIM (Cone) or EDM (Symmetric) mapping and TTL pinholes."""

    def __init__(
        self,
        name: str,
        public_ip: str,
        behavior: NatBehavior,
        ttl_s: float = 30.0,
        port_start: int = 41000,
    ) -> None:
        self.name = name
        self.public_ip = public_ip
        self.behavior = behavior
        self.ttl_s = ttl_s
        self._next_port = port_start
        self.mappings: list[NatMapping] = []

    def purge_expired(self, now: float) -> int:
        before = len(self.mappings)
        self.mappings = [m for m in self.mappings if m.expires_at > now]
        return before - len(self.mappings)

    def translate_outbound(self, pkt: UdpDatagram, now: float) -> UdpDatagram:
        """Translate private LAN source -> public WAN source, creating/refreshing pinhole."""
        self.purge_expired(now)
        if self.behavior == NatBehavior.PUBLIC:
            return pkt

        for m in self.mappings:
            if m.private_addr != pkt.src:
                continue
            if self.behavior == NatBehavior.EIM_CONE:
                m.expires_at = now + self.ttl_s
                return UdpDatagram(src=m.public_addr, dst=pkt.dst, payload=pkt.payload)
            if self.behavior == NatBehavior.EDM_SYMMETRIC and m.remote_dst == pkt.dst:
                m.expires_at = now + self.ttl_s
                return UdpDatagram(src=m.public_addr, dst=pkt.dst, payload=pkt.payload)

        # Allocate new external UDP port
        pub_addr = (self.public_ip, self._next_port)
        self._next_port += 1
        self.mappings.append(
            NatMapping(
                private_addr=pkt.src,
                public_addr=pub_addr,
                remote_dst=None if self.behavior == NatBehavior.EIM_CONE else pkt.dst,
                expires_at=now + self.ttl_s,
            )
        )
        return UdpDatagram(src=pub_addr, dst=pkt.dst, payload=pkt.payload)

    def translate_inbound(
        self, pkt: UdpDatagram, now: float
    ) -> tuple[UdpDatagram | None, str]:
        """Translate WAN inbound packet -> private LAN destination if pinhole permits."""
        self.purge_expired(now)
        if is_private_ip(pkt.dst[0]):
            return None, f"DROPPED on WAN: destination {pkt.dst[0]}:{pkt.dst[1]} is unroutable RFC 1918 private IP"

        if self.behavior == NatBehavior.PUBLIC:
            if pkt.dst[0] != self.public_ip:
                return None, f"DROPPED: wrong public IP {pkt.dst[0]}"
            return pkt, "DELIVERED (direct public host)"

        if pkt.dst[0] != self.public_ip:
            return None, f"DROPPED: destination {pkt.dst[0]} does not match NAT public IP {self.public_ip}"

        for m in self.mappings:
            if m.public_addr != pkt.dst:
                continue
            if self.behavior == NatBehavior.EDM_SYMMETRIC and m.remote_dst != pkt.src:
                return (
                    None,
                    f"DROPPED by EDM NAT {self.name}: port {pkt.dst[1]} bound to {m.remote_dst}, rejected src {pkt.src}",
                )
            m.expires_at = now + self.ttl_s
            return (
                UdpDatagram(src=pkt.src, dst=m.private_addr, payload=pkt.payload),
                f"DELIVERED via {self.name} pinhole {m.public_addr} -> {m.private_addr}",
            )

        return (
            None,
            f"DROPPED by NAT {self.name}: no active pinhole for {pkt.dst[0]}:{pkt.dst[1]} (missing or TTL expired)",
        )


# ---------------------------------------------------------------------------
# Scenario (a): SIP Signaling Break & RFC 3581 Via;rport + received= Repair
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class SignalingNatResult:
    via_sent: str
    via_annotated: str
    reply_target: Address
    delivered: bool
    reason: str


def simulate_sip_rport_scenario(
    use_rport: bool,
    wait_seconds_before_reply: float = 0.2,
    nat_ttl_s: float = 30.0,
) -> SignalingNatResult:
    """Reproduce SIP reply failure without rport/received= and repair with RFC 3581."""
    nat = NatRouter("Home-NAT", "203.0.113.10", NatBehavior.EIM_CONE, ttl_s=nat_ttl_s, port_start=41000)
    phone_lan: Address = ("192.168.1.50", 5060)
    pbx_pub: Address = ("198.51.100.20", 5060)

    via_sent = (
        "SIP/2.0/UDP 192.168.1.50:5060;branch=z9hG4bK-reg1;rport"
        if use_rport
        else "SIP/2.0/UDP 192.168.1.50:5060;branch=z9hG4bK-reg1"
    )
    req_out = nat.translate_outbound(UdpDatagram(phone_lan, pbx_pub, f"REGISTER | Via: {via_sent}"), now=0.0)
    observed_ip, observed_port = req_out.src

    if use_rport:
        via_annotated = (
            f"SIP/2.0/UDP 192.168.1.50:5060;branch=z9hG4bK-reg1;"
            f"received={observed_ip};rport={observed_port}"
        )
        reply_target = (observed_ip, observed_port)
    else:
        via_annotated = via_sent
        reply_target = phone_lan  # Naive PBX trusts Via sent-by private IP!

    reply_pkt = UdpDatagram(src=pbx_pub, dst=reply_target, payload="SIP/2.0 200 OK")
    delivered_pkt, reason = nat.translate_inbound(reply_pkt, now=wait_seconds_before_reply)
    return SignalingNatResult(
        via_sent=via_sent,
        via_annotated=via_annotated,
        reply_target=reply_target,
        delivered=delivered_pkt is not None,
        reason=reason,
    )


# ---------------------------------------------------------------------------
# Scenarios (b) & (c): One-Way Audio vs Symmetric RTP Latching (+ Deadlock)
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class MediaAudioResult:
    scenario: str
    phone_sdp: Address
    pbx_sdp: Address
    pbx_latched_target: Address
    phone_to_pbx_ok: bool
    pbx_to_phone_ok: bool
    audio_state: str  # "TWO_WAY_AUDIO", "ONE_WAY_AUDIO", "NO_AUDIO"
    trace: tuple[str, ...]


def simulate_pbx_media_nat(symmetric_rtp: bool) -> MediaAudioResult:
    """Reproduce (b) One-Way Audio without Symmetric RTP and (c) Two-Way Audio with latching."""
    nat = NatRouter("Office-NAT", "203.0.113.10", NatBehavior.EDM_SYMMETRIC, ttl_s=30.0, port_start=42000)
    phone_rtp_lan: Address = ("192.168.1.50", 40000)
    pbx_rtp_pub: Address = ("198.51.100.20", 30000)
    trace: list[str] = []

    # 1. Phone sends first RTP packet to PBX's public SDP IP:port -> ALWAYS succeeds!
    out_rtp = nat.translate_outbound(UdpDatagram(phone_rtp_lan, pbx_rtp_pub, "RTP(phone->pbx)"), now=1.0)
    phone_to_pbx_ok = out_rtp.dst == pbx_rtp_pub
    trace.append(
        f"Phone -> PBX: LAN {phone_rtp_lan} translated to WAN {out_rtp.src} -> arrived at PBX {pbx_rtp_pub} [OK]"
    )

    # 2. PBX decides where to send return RTP
    if symmetric_rtp:
        pbx_target = out_rtp.src  # Latch onto observed NAT outer ip:port!
        trace.append(f"PBX Symmetric RTP: ignored SDP {phone_rtp_lan}, latched onto observed {pbx_target}")
    else:
        pbx_target = phone_rtp_lan  # Naive PBX trusts SDP c=192.168.1.50:40000!
        trace.append(f"PBX Naive RTP: trusted SDP c=192.168.1.50 m=40000 -> sending to {pbx_target}")

    ret_pkt, reason = nat.translate_inbound(
        UdpDatagram(src=pbx_rtp_pub, dst=pbx_target, payload="RTP(pbx->phone)"),
        now=1.02,
    )
    pbx_to_phone_ok = ret_pkt is not None
    trace.append(f"PBX -> Phone: {reason}")

    if phone_to_pbx_ok and pbx_to_phone_ok:
        state = "TWO_WAY_AUDIO"
    elif phone_to_pbx_ok or pbx_to_phone_ok:
        state = "ONE_WAY_AUDIO"
    else:
        state = "NO_AUDIO"

    return MediaAudioResult(
        scenario="Symmetric RTP Latching" if symmetric_rtp else "Naive SDP (No Symmetric RTP)",
        phone_sdp=phone_rtp_lan,
        pbx_sdp=pbx_rtp_pub,
        pbx_latched_target=pbx_target,
        phone_to_pbx_ok=phone_to_pbx_ok,
        pbx_to_phone_ok=pbx_to_phone_ok,
        audio_state=state,
        trace=tuple(trace),
    )


def simulate_symmetric_rtp_deadlock() -> MediaAudioResult:
    """Two NAT'd peers both using direct Symmetric RTP wait forever for each other's first packet."""
    alice_lan: Address = ("192.168.1.50", 40000)
    bob_lan: Address = ("10.0.0.80", 40000)
    trace = (
        "Alice waits to latch onto Bob's first packet (or sends to unroutable 10.0.0.80 -> DROPPED)",
        "Bob waits to latch onto Alice's first packet (or sends to unroutable 192.168.1.50 -> DROPPED)",
        "Deadlock: neither NAT pinhole ever opens toward the other peer without a public anchor/relay!",
    )
    return MediaAudioResult(
        scenario="Direct NAT-to-NAT Symmetric RTP Deadlock",
        phone_sdp=alice_lan,
        pbx_sdp=bob_lan,
        pbx_latched_target=alice_lan,
        phone_to_pbx_ok=False,
        pbx_to_phone_ok=False,
        audio_state="NO_AUDIO",
        trace=trace,
    )


# ---------------------------------------------------------------------------
# Scenario (d): STUN Succeeds on EIM (Cone) NAT, Fails on EDM (Symmetric) NAT
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class StunTestResult:
    nat_behavior: str
    stun_mapped_addr: Address
    actual_peer_mapped_addr: Address
    port_prediction_valid: bool
    peer_to_client_delivered: bool
    reason: str


def simulate_stun_discovery(nat_behavior: NatBehavior) -> StunTestResult:
    """Test STUN reflexive candidate accuracy under EIM vs EDM NAT."""
    nat = NatRouter(
        name=f"Client-{nat_behavior.value}",
        public_ip="203.0.113.44",
        behavior=nat_behavior,
        ttl_s=30.0,
        port_start=43000,
    )
    client_lan: Address = ("192.168.1.50", 40000)
    stun_server: Address = ("198.51.100.99", 3478)
    remote_peer: Address = ("198.51.100.50", 50000)

    # Step 1: Client queries STUN server -> STUN reports XOR-MAPPED-ADDRESS
    stun_req = nat.translate_outbound(UdpDatagram(client_lan, stun_server, "STUN Binding Request"), now=0.0)
    stun_mapped = stun_req.src

    # Step 2: Client puts stun_mapped into SDP and sends outbound RTP toward remote_peer
    to_peer = nat.translate_outbound(UdpDatagram(client_lan, remote_peer, "RTP(client->peer)"), now=0.1)
    actual_for_peer = to_peer.src

    # Step 3: Remote peer sends RTP to the address client advertised from STUN
    delivered_pkt, reason = nat.translate_inbound(
        UdpDatagram(src=remote_peer, dst=stun_mapped, payload="RTP(peer->client)"),
        now=0.15,
    )
    return StunTestResult(
        nat_behavior=nat_behavior.value,
        stun_mapped_addr=stun_mapped,
        actual_peer_mapped_addr=actual_for_peer,
        port_prediction_valid=(stun_mapped == actual_for_peer),
        peer_to_client_delivered=delivered_pkt is not None,
        reason=reason,
    )


# ---------------------------------------------------------------------------
# Scenario (e): TURN / RTPEngine Relay Recovers EDM-to-EDM Double-Symmetric NAT
# ---------------------------------------------------------------------------


@dataclass
class RelayAllocation:
    call_id: str
    relay_ip: str
    leg_a_port: int
    leg_b_port: int
    latched_a: Address | None = None
    latched_b: Address | None = None
    packets_a_to_b: int = 0
    packets_b_to_a: int = 0


class MediaRelay:
    """Public TURN / RTPEngine relay with symmetric latching for both EDM NAT legs."""

    def __init__(self, public_ip: str = "198.51.100.77", port_start: int = 35000) -> None:
        self.public_ip = public_ip
        self._next_port = port_start
        self.allocations: dict[str, RelayAllocation] = {}

    def allocate(self, call_id: str) -> RelayAllocation:
        port_a = self._next_port
        port_b = self._next_port + 2
        self._next_port += 4
        alloc = RelayAllocation(call_id, self.public_ip, port_a, port_b)
        self.allocations[call_id] = alloc
        return alloc

    def receive_from_leg(
        self, call_id: str, leg: str, pkt: UdpDatagram
    ) -> UdpDatagram | None:
        alloc = self.allocations[call_id]
        if leg == "A":
            alloc.latched_a = pkt.src
            if alloc.latched_b is None:
                return None  # Wait until Leg B's pinhole has sent its first packet
            alloc.packets_a_to_b += 1
            return UdpDatagram(
                src=(self.public_ip, alloc.leg_b_port),
                dst=alloc.latched_b,
                payload=pkt.payload,
            )
        if leg == "B":
            alloc.latched_b = pkt.src
            if alloc.latched_a is None:
                return None
            alloc.packets_b_to_a += 1
            return UdpDatagram(
                src=(self.public_ip, alloc.leg_a_port),
                dst=alloc.latched_a,
                payload=pkt.payload,
            )
        raise ValueError(f"Unknown leg: {leg!r}")


@dataclass(frozen=True)
class RelayRecoveryResult:
    relay_leg_a_addr: Address
    relay_leg_b_addr: Address
    alice_latched_wan: Address | None
    bob_latched_wan: Address | None
    alice_to_bob_delivered: bool
    bob_to_alice_delivered: bool
    audio_state: str
    trace: tuple[str, ...]


def simulate_edm_to_edm_turn_relay() -> RelayRecoveryResult:
    """Recover audio when BOTH Alice and Bob sit behind strict EDM (Symmetric) NATs."""
    nat_a = NatRouter("Alice-EDM", "203.0.113.10", NatBehavior.EDM_SYMMETRIC, port_start=45000)
    nat_b = NatRouter("Bob-EDM", "198.51.100.88", NatBehavior.EDM_SYMMETRIC, port_start=46000)
    relay = MediaRelay(public_ip="198.51.100.77", port_start=35000)
    alloc = relay.allocate("call-edm-1")

    alice_lan: Address = ("192.168.1.50", 40000)
    bob_lan: Address = ("10.20.30.40", 40000)
    relay_a: Address = (alloc.relay_ip, alloc.leg_a_port)
    relay_b: Address = (alloc.relay_ip, alloc.leg_b_port)
    trace: list[str] = []

    # 1. Alice sends initial RTP to relay_a -> opens EDM pinhole on Alice-EDM, relay latches Alice
    a1 = nat_a.translate_outbound(UdpDatagram(alice_lan, relay_a, "RTP(alice#1)"), now=1.0)
    relay.receive_from_leg("call-edm-1", "A", a1)
    trace.append(f"Alice EDM pinhole opened: {alice_lan} -> WAN {a1.src} -> Relay {relay_a} (latched)")

    # 2. Bob sends initial RTP to relay_b -> opens EDM pinhole on Bob-EDM, relay latches Bob & forwards to Alice!
    b1 = nat_b.translate_outbound(UdpDatagram(bob_lan, relay_b, "RTP(bob#1)"), now=1.01)
    fwd_to_alice = relay.receive_from_leg("call-edm-1", "B", b1)
    assert fwd_to_alice is not None
    alice_rx, reason_a = nat_a.translate_inbound(fwd_to_alice, now=1.02)
    trace.append(f"Bob -> Relay -> Alice: {reason_a}")

    # 3. Alice sends second RTP -> relay now has Bob's latched pinhole and forwards to Bob!
    a2 = nat_a.translate_outbound(UdpDatagram(alice_lan, relay_a, "RTP(alice#2)"), now=1.03)
    fwd_to_bob = relay.receive_from_leg("call-edm-1", "A", a2)
    assert fwd_to_bob is not None
    bob_rx, reason_b = nat_b.translate_inbound(fwd_to_bob, now=1.04)
    trace.append(f"Alice -> Relay -> Bob: {reason_b}")

    ok_a_to_b = bob_rx is not None
    ok_b_to_a = alice_rx is not None
    return RelayRecoveryResult(
        relay_leg_a_addr=relay_a,
        relay_leg_b_addr=relay_b,
        alice_latched_wan=alloc.latched_a,
        bob_latched_wan=alloc.latched_b,
        alice_to_bob_delivered=ok_a_to_b,
        bob_to_alice_delivered=ok_b_to_a,
        audio_state="TWO_WAY_AUDIO" if (ok_a_to_b and ok_b_to_a) else "BROKEN",
        trace=tuple(trace),
    )
