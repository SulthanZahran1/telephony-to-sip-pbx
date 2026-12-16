#!/usr/bin/env python3
"""Lab 01 CLI Demo: RFC 3261 SIP Parser, Routing Solver, and 32-Second Drop FSM."""

from pathlib import Path
import sys

LAB_DIR = Path(__file__).resolve().parent.parent
if str(LAB_DIR) not in sys.path:
    sys.path.insert(0, str(LAB_DIR))

from sip_parser_fsm import (  # noqa: E402
    InviteClientFsm,
    SipRouteSolver,
    extract_dialog_key,
    extract_transaction_key,
    parse_sdp_summary,
    parse_sip,
    serialize_sip,
    simulate_32s_call_drop,
)


SAMPLE_200_OK = (
    "SIP/2.0 200 OK\r\n"
    "Via: SIP/2.0/UDP proxy.pbx.example:5060;branch=z9hG4bK-proxy-881\r\n"
    "Via: SIP/2.0/UDP 10.0.0.5:5060;branch=z9hG4bK-alice-101;received=203.0.113.5;rport=41200\r\n"
    "Record-Route: <sip:proxy.pbx.example:5060;lr>\r\n"
    "From: \"Alice\" <sip:alice@pbx.example>;tag=a11ce\r\n"
    "To: \"Bob\" <sip:bob@pbx.example>;tag=b0b99\r\n"
    "Call-ID: call-9f41a@10.0.0.5\r\n"
    "CSeq: 1 INVITE\r\n"
    "Contact: <sip:bob@192.168.1.50:5060>\r\n"
    "Content-Type: application/sdp\r\n"
    "Content-Length: 0\r\n"
    "\r\n"
    "v=0\r\n"
    "o=bob 2890844526 2890844526 IN IP4 198.51.100.20\r\n"
    "s=Voice Call\r\n"
    "c=IN IP4 198.51.100.20\r\n"
    "t=0 0\r\n"
    "m=audio 30002 RTP/AVP 0 101\r\n"
    "a=rtpmap:0 PCMU/8000\r\n"
    "a=rtpmap:101 telephone-event/8000\r\n"
    "a=ptime:20\r\n"
    "a=sendrecv\r\n"
)


def main() -> None:
    print("=" * 72)
    print("LAB 01 · RFC 3261 SIP Parser, Routing Solver & 32-Second Call Drop FSM")
    print("=" * 72)

    msg = parse_sip(SAMPLE_200_OK)
    wire = serialize_sip(msg, update_content_length=True)
    reparsed = parse_sip(wire, strict_content_length=True)

    txn = extract_transaction_key(reparsed)
    dlg = extract_dialog_key(reparsed)
    sdp = parse_sdp_summary(reparsed.body)

    print("\n1. Parsed SIP 200 OK (with exact Content-Length serialization):")
    print(f"   Start-Line       : {reparsed.start_line}")
    print(f"   Via stack count  : {len(reparsed.get_headers('Via'))}")
    print(f"   Content-Length   : {reparsed.get_header('Content-Length')} bytes")
    print(f"   Transaction Key  : branch={txn.branch} method={txn.method} rfc3261={txn.rfc3261_compliant}")
    print(f"   Dialog Key       : Call-ID={dlg.call_id} from_tag={dlg.from_tag} to_tag={dlg.to_tag} established={dlg.established}")
    print(f"   SDP Summary      : c={sdp['connection_ip']} m=audio:{sdp['media_port']} ptime={sdp['ptime']}ms dir={sdp['direction']}")

    print("\n2. Response Routing (Via) vs 2xx ACK Routing (Route Set / Contact):")
    resp_hop = SipRouteSolver.route_response(reparsed)
    print(f"   200 OK next hop  : {resp_hop.transport} {resp_hop.next_hop_host}:{resp_hop.next_hop_port} [{resp_hop.mechanism}]")

    route_set = SipRouteSolver.build_route_set(reparsed, for_uac=True)
    contact = reparsed.get_header("Contact") or ""
    ack_with_rr = SipRouteSolver.route_in_dialog_request(contact, route_set)
    ack_no_rr = SipRouteSolver.route_in_dialog_request(contact, [])
    print(f"   ACK WITH RR      : next_hop={ack_with_rr.next_hop_host}:{ack_with_rr.next_hop_port} R-URI={ack_with_rr.request_uri}")
    print(f"   ACK WITHOUT RR   : next_hop={ack_no_rr.next_hop_host}:{ack_no_rr.next_hop_port} R-URI={ack_no_rr.request_uri}")

    print("\n3. Scenario A — Broken Contact (192.168.1.50) + Missing Record-Route:")
    broken = simulate_32s_call_drop(
        callee_contact="<sip:bob@192.168.1.50:5060>",
        proxy_record_route=None,
        reachable_hosts={"proxy.pbx.example", "198.51.100.20"},
    )
    print(f"   ACK Destination  : {broken.ack_route.next_hop_host}:{broken.ack_route.next_hop_port} (reachable={broken.ack_reachable})")
    for ev in broken.events:
        print(f"   t={ev.time_s:5.2f}s  [{ev.actor}] {ev.label:<28} | {ev.detail}")
    print(f"   Result           : Dropped at t={broken.call_dropped_at_s}s after {broken.retransmit_count} 200 OK retransmissions!")

    print("\n4. Scenario B — Fixed with Record-Route (<sip:proxy.pbx.example:5060;lr>):")
    fixed = simulate_32s_call_drop(
        callee_contact="<sip:bob@192.168.1.50:5060>",
        proxy_record_route="<sip:proxy.pbx.example:5060;lr>",
        reachable_hosts={"proxy.pbx.example", "198.51.100.20"},
    )
    print(f"   ACK Destination  : {fixed.ack_route.next_hop_host}:{fixed.ack_route.next_hop_port} (reachable={fixed.ack_reachable})")
    for ev in fixed.events:
        print(f"   t={ev.time_s:5.2f}s  [{ev.actor}] {ev.label:<28} | {ev.detail}")

    print("\n5. Scenario C — UAC Timer A / Timer B (No 100 Trying -> 408 at 32.0s):")
    uac = InviteClientFsm(t1=0.5)
    uac_events = uac.run()
    for ev in uac_events:
        print(f"   t={ev.time_s:5.2f}s  [{ev.actor}] {ev.label:<28} | {ev.detail}")


if __name__ == "__main__":
    main()
