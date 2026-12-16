#!/usr/bin/env python3
"""Lab 05 CLI Demo: Complete In-Memory Mini B2BUA SIP PBX."""

from pathlib import Path
import sys

LAB_DIR = Path(__file__).resolve().parent.parent
if str(LAB_DIR) not in sys.path:
    sys.path.insert(0, str(LAB_DIR))

from mini_b2bua_pbx import (  # noqa: E402
    MiniB2buaPbx,
    MixMinusConference,
    VirtualClock,
)


def main() -> None:
    print("=" * 78)
    print("LAB 05 · In-Memory Mini B2BUA SIP PBX (Dialplan, Bridge, Hold, REFER, Mix-Minus)")
    print("=" * 78)

    clock = VirtualClock(0.0)
    pbx = MiniB2buaPbx(clock=clock)

    # 1. Parallel-forking Ring Group 2000 with CANCEL to losing branches
    print("\n1. Parallel Forking Ring Group (2000 -> 1001, 1002, 1003; 1002 wins):")
    s_fork = pbx.originate_call("1099", "2000", answer_delay_s=2.0, winning_branch="1002")
    assert s_fork.leg_b is not None
    print(f"   Leg A Call-ID : {s_fork.leg_a.call_id} (caller IP={s_fork.leg_a.remote_ip})")
    print(f"   Leg B Call-ID : {s_fork.leg_b.call_id} (winner={s_fork.leg_b.party}, distinct={s_fork.leg_a.call_id != s_fork.leg_b.call_id})")
    print(f"   Leg B Headers : {s_fork.leg_b.exposed_headers} (topology hidden!)")
    cancelled = [b.party for b in s_fork.forked_legs if b.state == "CANCELLED"]
    print(f"   Cancelled     : {cancelled}")

    # 2. Call Hold + MoH injection + Resume
    print("\n2. Call Hold (re-INVITE a=sendonly -> a=recvonly) + Music on Hold:")
    clock.advance(5.0)
    moh = pbx.put_on_hold(s_fork.session_id, moh_frames=2)
    print(f"   Leg A dir     : {s_fork.leg_a.sdp_direction} | MoH injected into {s_fork.leg_b.party}: {[m.decode() for m in moh]}")
    clock.advance(3.0)
    pbx.resume_from_hold(s_fork.session_id)
    pbx.bridge.forward_rtp(s_fork.leg_a.leg_id, b"VOICE:hello-after-hold", now=clock.now)
    print(f"   Resumed RTP   : {s_fork.leg_b.party} received {s_fork.leg_b.received_rtp[-1]!r}")

    # 3. Blind Transfer (REFER -> Leg C -> bridge B <-> C -> BYE A)
    print("\n3. Blind Transfer (1099 REFERs 1002 to 1003):")
    clock.advance(4.0)
    leg_c = pbx.blind_transfer(s_fork.session_id, "1003")
    pbx.bridge.forward_rtp(s_fork.leg_a.leg_id, b"VOICE:bob-to-charlie-blind", now=clock.now)
    print(f"   Transferred   : {s_fork.leg_a.party} <-> {leg_c.party} | received={leg_c.received_rtp[-1]!r}")
    clock.advance(6.0)
    pbx.hangup(s_fork.session_id)

    # 4. Attended Transfer (REFER ?Replaces= atomic B1 <-> B2 splice)
    print("\n4. Attended Transfer (Alice puts Bob on Hold, consults Charlie, splices Bob <-> Charlie):")
    s1 = pbx.originate_call("1001", "1002", answer_delay_s=1.0)
    clock.advance(4.0)
    pbx.put_on_hold(s1.session_id, moh_frames=1)
    s2 = pbx.originate_call("1001", "1003", answer_delay_s=1.0)
    clock.advance(5.0)
    b1, b2 = pbx.attended_transfer(s1.session_id, s2.session_id)
    pbx.bridge.forward_rtp(b1.leg_id, b"VOICE:bob-to-charlie-attended", now=clock.now)
    print(f"   Spliced Legs  : {b1.party} ({b1.leg_id}) <-> {b2.party} ({b2.leg_id}) | peer={pbx.bridge.peer_of(b1.leg_id)}")
    print(f"   Media check   : {b2.party} received {b2.received_rtp[-1]!r}")

    # 5. Dead-Media RTP Timeout Teardown (battery dies mid-call, no BYE sent!)
    print("\n5. Dead-Media RTP Timeout Teardown (no RTP for 35s -> automatic BYE + Q.850 102):")
    clock.advance(35.0)
    timed_out = pbx.check_rtp_timeouts(timeout_s=30.0)
    for rec in timed_out:
        print(f"   Reaped zombie : {rec.session_id} disposition={rec.disposition} q850={rec.q850_cause} billsec={rec.billsec}s")

    # 6. IVR Voicemail (*97) + Emergency (911) + Outbound E.164 Trunk
    print("\n6. Dialplan Routes (*97 IVR DTMF, 911 Emergency, +14155550199 Trunk):")
    s_ivr = pbx.originate_call("1001", "*97")
    ivr_action = pbx.send_ivr_dtmf(s_ivr.session_id, "1")
    clock.advance(8.0)
    pbx.hangup(s_ivr.session_id)
    print(f"   *97 IVR       : local answer (leg_b={s_ivr.leg_b}) DTMF '1' -> {ivr_action}")

    s_911 = pbx.originate_call("1001", "911", answer_delay_s=0.5)
    clock.advance(10.0)
    pbx.hangup(s_911.session_id)
    s_pstn = pbx.originate_call("1001", "+14155550199", callee_busy=True)
    print(f"   911 route     : {s_911.route_type} | +14155550199 outcome: {s_pstn.disposition} (Q.850 {s_pstn.q850_cause})")

    # 7. 3-Party Mix-Minus Conference Mixer (zero self-echo)
    print("\n7. 3-Party Mix-Minus Audio Conference Mixer (O_i = sum_j X_j - X_i):")
    conf = MixMinusConference("conf-100")
    for p in ("Alice", "Bob", "Charlie"):
        conf.join(p)
    inputs = {"Alice": [1000, -500], "Bob": [300, 200], "Charlie": [-100, 400]}
    mixed = conf.mix_frame(inputs)
    naive = conf.naive_mix_frame(inputs)
    for p in ("Alice", "Bob", "Charlie"):
        print(f"   {p:<7} | input={inputs[p]} -> mix-minus={mixed[p]} (naive echo={naive[p]})")

    # 8. Immutable CDR Ledger
    print("\n8. Immutable CDR Ledger:")
    print(f"   {'Session':<10} {'Caller':<7} {'Dialed':<14} {'Route':<14} {'Disp':<14} {'Q850':>4} {'Dur':>6} {'Bill':>6}")
    for c in pbx.cdrs:
        print(
            f"   {c.session_id:<10} {c.caller:<7} {c.dialed:<14} {c.route_type:<14} "
            f"{c.disposition:<14} {c.q850_cause:>4} {c.duration:>5.1f}s {c.billsec:>5.1f}s"
        )


if __name__ == "__main__":
    main()
