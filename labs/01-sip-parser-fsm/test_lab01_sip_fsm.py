"""Unit tests for Lab 01: RFC 3261 SIP Parser, Routing Solver, and Timer FSM."""

from pathlib import Path
import sys
import unittest

LAB_DIR = Path(__file__).resolve().parent
if str(LAB_DIR) not in sys.path:
    sys.path.insert(0, str(LAB_DIR))

from sip_parser_fsm import (  # noqa: E402
    InviteClientFsm,
    InviteServerFsm,
    SipMessage,
    SipRouteSolver,
    extract_dialog_key,
    extract_transaction_key,
    parse_sdp_summary,
    parse_sip,
    serialize_sip,
    simulate_32s_call_drop,
)


class TestSipParserAndRouting(unittest.TestCase):
    def test_parse_and_serialize_preserves_multi_via_and_content_length(self) -> None:
        raw = (
            "INVITE sip:bob@pbx.local SIP/2.0\r\n"
            "v: SIP/2.0/UDP proxy2.local:5060;branch=z9hG4bK-p2\r\n"
            "Via: SIP/2.0/UDP proxy1.local:5060;branch=z9hG4bK-p1\r\n"
            "Record-Route: <sip:proxy2.local:5060;lr>\r\n"
            "Record-Route: <sip:proxy1.local:5060;lr>\r\n"
            "f: \"Alice\" <sip:alice@pbx.local>;tag=a1\r\n"
            "t: <sip:bob@pbx.local>\r\n"
            "i: cid-001@alice\r\n"
            "CSeq: 1 INVITE\r\n"
            "m: <sip:alice@10.0.0.5:5060>\r\n"
            "c: application/sdp\r\n"
            "l: 999\r\n"
            "\r\n"
            "v=0\r\n"
            "c=IN IP4 10.0.0.5\r\n"
            "m=audio 40000 RTP/AVP 0 101\r\n"
            "a=rtpmap:0 PCMU/8000\r\n"
            "a=ptime:20\r\n"
        )
        msg = parse_sip(raw)
        self.assertTrue(msg.is_request)
        self.assertEqual(msg.method, "INVITE")
        self.assertEqual(len(msg.get_headers("Via")), 2)
        self.assertEqual(len(msg.get_headers("Record-Route")), 2)
        # Compact headers expanded cleanly
        self.assertEqual(msg.get_header("Call-ID"), "cid-001@alice")

        # Strict length check fails before re-serialization because l: 999
        with self.assertRaises(ValueError):
            parse_sip(raw, strict_content_length=True)

        wire = serialize_sip(msg, update_content_length=True)
        reparsed = parse_sip(wire, strict_content_length=True)
        self.assertEqual(reparsed.get_headers("Via"), msg.get_headers("Via"))
        self.assertEqual(int(reparsed.get_header("Content-Length") or "0"), len(msg.body.encode()))

        sdp = parse_sdp_summary(reparsed.body)
        self.assertEqual(sdp["connection_ip"], "10.0.0.5")
        self.assertEqual(sdp["media_port"], 40000)
        self.assertEqual(sdp["ptime"], 20)

    def test_transaction_key_vs_dialog_key_and_ack_distinction(self) -> None:
        invite = SipMessage.request(
            "INVITE",
            "sip:bob@pbx.local",
            headers=[
                ("Via", "SIP/2.0/UDP 10.0.0.5:5060;branch=z9hG4bK-inv1"),
                ("From", "<sip:alice@pbx.local>;tag=from1"),
                ("To", "<sip:bob@pbx.local>"),
                ("Call-ID", "dlg-100"),
                ("CSeq", "1 INVITE"),
            ],
        )
        ok_200 = SipMessage.response(
            200,
            "OK",
            headers=[
                ("Via", "SIP/2.0/UDP 10.0.0.5:5060;branch=z9hG4bK-inv1"),
                ("From", "<sip:alice@pbx.local>;tag=from1"),
                ("To", "<sip:bob@pbx.local>;tag=to2"),
                ("Call-ID", "dlg-100"),
                ("CSeq", "1 INVITE"),
            ],
        )
        ack_2xx = SipMessage.request(
            "ACK",
            "sip:bob@192.168.1.50:5060",
            headers=[
                ("Via", "SIP/2.0/UDP 10.0.0.5:5060;branch=z9hG4bK-ack2xx"),
                ("From", "<sip:alice@pbx.local>;tag=from1"),
                ("To", "<sip:bob@pbx.local>;tag=to2"),
                ("Call-ID", "dlg-100"),
                ("CSeq", "1 ACK"),
            ],
        )
        ack_486 = SipMessage.request(
            "ACK",
            "sip:bob@pbx.local",
            headers=[
                ("Via", "SIP/2.0/UDP 10.0.0.5:5060;branch=z9hG4bK-inv1"),
                ("From", "<sip:alice@pbx.local>;tag=from1"),
                ("To", "<sip:bob@pbx.local>;tag=to2"),
                ("Call-ID", "dlg-100"),
                ("CSeq", "1 ACK"),
            ],
        )

        # Initial INVITE has unestablished dialog (no To-tag)
        self.assertFalse(extract_dialog_key(invite).established)
        # 200 OK and 2xx ACK share the exact same established DialogKey
        self.assertTrue(extract_dialog_key(ok_200).established)
        self.assertEqual(extract_dialog_key(ok_200), extract_dialog_key(ack_2xx))

        # INVITE and 200 OK share the exact same TransactionKey
        self.assertEqual(extract_transaction_key(invite), extract_transaction_key(ok_200))
        # Non-2xx ACK shares INVITE transaction key
        self.assertEqual(
            extract_transaction_key(invite),
            extract_transaction_key(ack_486, ack_for_non_2xx=True),
        )
        # 2xx ACK is a SEPARATE transaction (new branch + method=ACK)
        self.assertNotEqual(
            extract_transaction_key(invite),
            extract_transaction_key(ack_2xx, ack_for_non_2xx=False),
        )

    def test_route_solver_via_rport_and_loose_routing(self) -> None:
        resp = SipMessage.response(
            200,
            "OK",
            headers=[
                ("Via", "SIP/2.0/UDP 192.168.1.9:5060;branch=z9hG4bK-a;received=203.0.113.9;rport=51111"),
                ("Record-Route", "<sip:p2.example:5060;lr>"),
                ("Record-Route", "<sip:p1.example:5060;lr>"),
                ("Contact", "<sip:bob@192.168.1.50:5060>"),
            ],
        )
        via_hop = SipRouteSolver.route_response(resp)
        self.assertEqual(via_hop.next_hop_host, "203.0.113.9")
        self.assertEqual(via_hop.next_hop_port, 51111)

        # UAC reverses Record-Route headers -> p1 first, then p2
        uac_routes = SipRouteSolver.build_route_set(resp, for_uac=True)
        self.assertEqual(uac_routes, ["<sip:p1.example:5060;lr>", "<sip:p2.example:5060;lr>"])

        ack_hop = SipRouteSolver.route_in_dialog_request("<sip:bob@192.168.1.50:5060>", uac_routes)
        self.assertEqual(ack_hop.next_hop_host, "p1.example")
        self.assertEqual(ack_hop.request_uri, "sip:bob@192.168.1.50:5060")
        self.assertEqual(ack_hop.route_headers, tuple(uac_routes))

        # Without Record-Route, ACK goes straight to Contact
        direct_hop = SipRouteSolver.route_in_dialog_request("<sip:bob@192.168.1.50:5060>", [])
        self.assertEqual(direct_hop.next_hop_host, "192.168.1.50")
        self.assertEqual(direct_hop.next_hop_port, 5060)


class TestSipTimerFsm(unittest.TestCase):
    def test_uac_timer_a_doubling_and_timer_b_32s_timeout(self) -> None:
        fsm = InviteClientFsm(t1=0.5)
        events = fsm.run()
        self.assertEqual(fsm.retransmit_times, [0.5, 1.5, 3.5, 7.5, 15.5, 31.5])
        self.assertEqual(events[-1].event_type, "TIMER_B")
        self.assertEqual(events[-1].time_s, 32.0)

    def test_uac_provisional_cancels_timer_a_and_b(self) -> None:
        fsm = InviteClientFsm(t1=0.5)
        events = fsm.run(provisional_at_s=0.2, final_status=200, final_at_s=35.0)
        self.assertEqual(fsm.retransmit_times, [])
        self.assertEqual(events[-1].label, "200 OK")
        self.assertEqual(fsm.state, "Terminated")

    def test_uas_timer_g_capped_at_t2_and_32s_call_drop(self) -> None:
        broken = simulate_32s_call_drop(
            callee_contact="<sip:bob@192.168.1.50:5060>",
            proxy_record_route=None,
            reachable_hosts={"proxy.pbx.example"},
        )
        self.assertFalse(broken.ack_reachable)
        self.assertEqual(broken.call_dropped_at_s, 32.0)
        self.assertEqual(broken.retransmit_count, 10)
        self.assertEqual(broken.events[-1].label, "BYE (ACK timeout teardown)")
        self.assertEqual(broken.events[-1].time_s, 32.0)

        # Verify exact Timer G cumulative timestamps (0.5, 1.5, 3.5, 7.5, ..., 31.5)
        fsm = InviteServerFsm(t1=0.5, t2=4.0)
        fsm.run_final_response(status_code=200, ack_arrives_at_s=None)
        self.assertEqual(
            fsm.retransmit_times,
            [0.5, 1.5, 3.5, 7.5, 11.5, 15.5, 19.5, 23.5, 27.5, 31.5],
        )

    def test_record_route_prevents_32s_call_drop(self) -> None:
        fixed = simulate_32s_call_drop(
            callee_contact="<sip:bob@192.168.1.50:5060>",
            proxy_record_route="<sip:proxy.pbx.example:5060;lr>",
            reachable_hosts={"proxy.pbx.example"},
        )
        self.assertTrue(fixed.ack_reachable)
        self.assertIsNone(fixed.call_dropped_at_s)
        self.assertEqual(fixed.retransmit_count, 0)


if __name__ == "__main__":
    unittest.main()
