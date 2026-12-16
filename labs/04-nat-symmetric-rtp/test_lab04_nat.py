"""Unit tests for Lab 04: NAT Routers, RFC 3581 rport, Symmetric RTP, STUN & TURN."""

from pathlib import Path
import sys
import unittest

LAB_DIR = Path(__file__).resolve().parent
if str(LAB_DIR) not in sys.path:
    sys.path.insert(0, str(LAB_DIR))

from nat_symmetric_rtp import (  # noqa: E402
    NatBehavior,
    NatRouter,
    UdpDatagram,
    simulate_edm_to_edm_turn_relay,
    simulate_pbx_media_nat,
    simulate_sip_rport_scenario,
    simulate_stun_discovery,
    simulate_symmetric_rtp_deadlock,
)


class TestNatTraversalScenarios(unittest.TestCase):
    def test_a_sip_rport_and_pinhole_ttl_expiry(self) -> None:
        broken = simulate_sip_rport_scenario(use_rport=False)
        self.assertFalse(broken.delivered)
        self.assertEqual(broken.reply_target, ("192.168.1.50", 5060))

        fixed = simulate_sip_rport_scenario(use_rport=True)
        self.assertTrue(fixed.delivered)
        self.assertIn("received=203.0.113.10", fixed.via_annotated)
        self.assertIn("rport=41000", fixed.via_annotated)

        # Idle past 30s UDP NAT pinhole TTL causes inbound SIP delivery failure
        expired = simulate_sip_rport_scenario(use_rport=True, wait_seconds_before_reply=35.0, nat_ttl_s=30.0)
        self.assertFalse(expired.delivered)
        self.assertIn("TTL expired", expired.reason)

    def test_b_one_way_audio_without_symmetric_rtp(self) -> None:
        res = simulate_pbx_media_nat(symmetric_rtp=False)
        self.assertTrue(res.phone_to_pbx_ok)
        self.assertFalse(res.pbx_to_phone_ok)
        self.assertEqual(res.audio_state, "ONE_WAY_AUDIO")

    def test_c_symmetric_rtp_latching_and_p2p_deadlock(self) -> None:
        res = simulate_pbx_media_nat(symmetric_rtp=True)
        self.assertTrue(res.phone_to_pbx_ok)
        self.assertTrue(res.pbx_to_phone_ok)
        self.assertEqual(res.audio_state, "TWO_WAY_AUDIO")
        self.assertEqual(res.pbx_latched_target, ("203.0.113.10", 42000))

        deadlock = simulate_symmetric_rtp_deadlock()
        self.assertEqual(deadlock.audio_state, "NO_AUDIO")

    def test_d_stun_works_on_eim_and_fails_on_edm(self) -> None:
        eim = simulate_stun_discovery(NatBehavior.EIM_CONE)
        self.assertTrue(eim.port_prediction_valid)
        self.assertTrue(eim.peer_to_client_delivered)
        self.assertEqual(eim.stun_mapped_addr, eim.actual_peer_mapped_addr)

        edm = simulate_stun_discovery(NatBehavior.EDM_SYMMETRIC)
        self.assertFalse(edm.port_prediction_valid)
        self.assertFalse(edm.peer_to_client_delivered)
        self.assertNotEqual(edm.stun_mapped_addr, edm.actual_peer_mapped_addr)

    def test_e_turn_relay_recovers_edm_to_edm(self) -> None:
        res = simulate_edm_to_edm_turn_relay()
        self.assertTrue(res.alice_to_bob_delivered)
        self.assertTrue(res.bob_to_alice_delivered)
        self.assertEqual(res.audio_state, "TWO_WAY_AUDIO")
        self.assertIsNotNone(res.alice_latched_wan)
        self.assertIsNotNone(res.bob_latched_wan)

    def test_edm_router_enforces_endpoint_dependent_port_and_filter(self) -> None:
        nat = NatRouter("Corp-EDM", "203.0.113.7", NatBehavior.EDM_SYMMETRIC, ttl_s=10.0, port_start=50000)
        p1 = nat.translate_outbound(UdpDatagram(("10.0.0.5", 4000), ("198.51.100.1", 5000), "a"), now=0.0)
        p2 = nat.translate_outbound(UdpDatagram(("10.0.0.5", 4000), ("198.51.100.2", 5000), "b"), now=0.1)
        self.assertNotEqual(p1.src[1], p2.src[1])
        # Unsolicited sender hitting p1's mapped port is rejected by EDM NAT
        rejected, _ = nat.translate_inbound(UdpDatagram(("198.51.100.99", 9999), p1.src, "evil"), now=0.2)
        self.assertIsNone(rejected)


if __name__ == "__main__":
    unittest.main()
