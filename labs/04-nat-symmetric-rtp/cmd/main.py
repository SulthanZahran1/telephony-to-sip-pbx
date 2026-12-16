#!/usr/bin/env python3
"""Lab 04 CLI Demo: NAT Routers, rport, One-Way Audio, Symmetric RTP, STUN & TURN Relay."""

from pathlib import Path
import sys

LAB_DIR = Path(__file__).resolve().parent.parent
if str(LAB_DIR) not in sys.path:
    sys.path.insert(0, str(LAB_DIR))

from nat_symmetric_rtp import (  # noqa: E402
    NatBehavior,
    simulate_edm_to_edm_turn_relay,
    simulate_pbx_media_nat,
    simulate_sip_rport_scenario,
    simulate_stun_discovery,
    simulate_symmetric_rtp_deadlock,
)


def main() -> None:
    print("=" * 76)
    print("LAB 04 · NAT Traversal: rport, One-Way Audio, Symmetric RTP, STUN & TURN")
    print("=" * 76)

    print("\n(a) SIP Signaling NAT Break & RFC 3581 Via;rport + received= Repair:")
    sig_broken = simulate_sip_rport_scenario(use_rport=False)
    sig_fixed = simulate_sip_rport_scenario(use_rport=True)
    sig_expired = simulate_sip_rport_scenario(use_rport=True, wait_seconds_before_reply=45.0, nat_ttl_s=30.0)
    print(f"    Without rport    : target={sig_broken.reply_target} delivered={sig_broken.delivered} | {sig_broken.reason}")
    print(f"    With RFC 3581    : target={sig_fixed.reply_target} delivered={sig_fixed.delivered} | {sig_fixed.reason}")
    print(f"      Annotated Via  : {sig_fixed.via_annotated}")
    print(f"    After 45s idle   : target={sig_expired.reply_target} delivered={sig_expired.delivered} | {sig_expired.reason}")

    print("\n(b) Classic One-Way Audio (SDP c=192.168.1.50 without Symmetric RTP):")
    one_way = simulate_pbx_media_nat(symmetric_rtp=False)
    for line in one_way.trace:
        print(f"    {line}")
    print(f"    Result           : {one_way.audio_state} (phone->pbx={one_way.phone_to_pbx_ok}, pbx->phone={one_way.pbx_to_phone_ok})")

    print("\n(c) Symmetric RTP Latching Restores Two-Way Audio:")
    two_way = simulate_pbx_media_nat(symmetric_rtp=True)
    for line in two_way.trace:
        print(f"    {line}")
    print(f"    Result           : {two_way.audio_state} (latched={two_way.pbx_latched_target})")

    deadlock = simulate_symmetric_rtp_deadlock()
    print(f"    Direct P2P Edge  : {deadlock.scenario} -> {deadlock.audio_state}")

    print("\n(d) STUN Reflexive Discovery: EIM (Cone) vs EDM (Symmetric) NAT:")
    for beh in (NatBehavior.EIM_CONE, NatBehavior.EDM_SYMMETRIC):
        res = simulate_stun_discovery(beh)
        print(
            f"    {res.nat_behavior:<14} | STUN={res.stun_mapped_addr} actual_peer_port={res.actual_peer_mapped_addr} "
            f"| valid={res.port_prediction_valid} delivered={res.peer_to_client_delivered}"
        )
        print(f"                     | {res.reason}")

    print("\n(e) TURN / RTPEngine Public Relay Recovers EDM-to-EDM Calls:")
    rel = simulate_edm_to_edm_turn_relay()
    for line in rel.trace:
        print(f"    {line}")
    print(
        f"    Result           : {rel.audio_state} "
        f"(Alice={rel.alice_latched_wan} <-> Relay <-> Bob={rel.bob_latched_wan})"
    )


if __name__ == "__main__":
    main()
