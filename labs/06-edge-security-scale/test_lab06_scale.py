"""Unit tests for Lab 06: Edge SBC Hardening, STIR/SHAKEN, DNS SRV, Drain & HEP3."""

from pathlib import Path
import sys
import unittest

LAB_DIR = Path(__file__).resolve().parent
if str(LAB_DIR) not in sys.path:
    sys.path.insert(0, str(LAB_DIR))

from edge_security_scale import (  # noqa: E402
    B2buaNode,
    DispatcherPool,
    DnsSrvRecord,
    HepCollector,
    HepEvent,
    PikeRateLimiter,
    TollFraudGuard,
    normalize_e164,
    resolve_dns_srv,
    sign_passport_token,
    verify_stir_shaken,
)


class TestEdgeSecurityAndScale(unittest.TestCase):
    def test_pike_blocks_sipvicious_and_bursts_without_hurting_legit(self) -> None:
        pike = PikeRateLimiter(window_seconds=2.0, max_requests=4, ban_seconds=30.0)
        # Known scanner immediately banned
        scan = pike.check("198.51.100.1", now=0.0, user_agent="friendly-scanner")
        self.assertFalse(scan.allowed)
        self.assertEqual(scan.banned_until, 30.0)

        # Sliding window allows 4 requests, bans on 5th within 2s
        for i in range(4):
            self.assertTrue(pike.check("203.0.113.50", now=1.0 + i * 0.2).allowed)
        fifth = pike.check("203.0.113.50", now=1.8)
        self.assertFalse(fifth.allowed)
        # Still banned during ban window
        self.assertFalse(pike.check("203.0.113.50", now=15.0).allowed)
        # Unbanned once ban window expires
        self.assertTrue(pike.check("203.0.113.50", now=35.0).allowed)
        # Unrelated legitimate IP unaffected
        self.assertTrue(pike.check("192.0.2.10", now=2.0, user_agent="Polycom/6").allowed)

    def test_e164_normalizer_and_toll_fraud_guard(self) -> None:
        self.assertEqual(normalize_e164("0812-3456-7890", "62"), "+6281234567890")
        self.assertEqual(normalize_e164("(415) 555-0199", "1"), "+14155550199")
        self.assertEqual(normalize_e164("0044 20 7946 0958"), "+442079460958")
        with self.assertRaises(ValueError):
            normalize_e164("123", "1")

        guard = TollFraudGuard(allowed_prefixes=("+1", "+62"), max_concurrent_per_account=1)
        # Premium rate blocked
        self.assertEqual(guard.authorize_outbound("a1", "c1", "+19005551234").sip_status, 403)
        # Unlisted country blocked
        self.assertEqual(guard.authorize_outbound("a1", "c1", "+33123456789").sip_status, 403)
        # Allowed call occupies single concurrency slot
        self.assertTrue(guard.authorize_outbound("a1", "c1", "+14155550199").allowed)
        # Second concurrent call blocked with 503
        self.assertEqual(guard.authorize_outbound("a1", "c2", "+628123456789").sip_status, 503)
        # Releasing first call frees concurrency slot
        guard.release_call("a1", "c1")
        self.assertTrue(guard.authorize_outbound("a1", "c2", "+628123456789").allowed)

    def test_stir_shaken_attestation_and_tamper_detection(self) -> None:
        cert = "https://sti-ca.example/cert1.pem"
        keys = {cert: "super-secret-carrier-key"}
        now = 1700000000

        tok_a = sign_passport_token("+14155550100", "+12125550199", "A", now - 2, "o1", keys[cert], cert)
        r_a = verify_stir_shaken(tok_a, "+14155550100", "+12125550199", now, keys)
        self.assertTrue(r_a.signature_valid)
        self.assertEqual(r_a.attestation, "A")
        self.assertEqual(r_a.policy_action, "ALLOW_VERIFIED")

        tok_b = sign_passport_token("+14155550100", "+12125550199", "B", now - 2, "o2", keys[cert], cert)
        self.assertEqual(
            verify_stir_shaken(tok_b, "+14155550100", "+12125550199", now, keys).policy_action,
            "ALLOW_WITH_WARNING",
        )

        tok_c = sign_passport_token("+14155550100", "+12125550199", "C", now - 2, "o3", keys[cert], cert)
        self.assertEqual(
            verify_stir_shaken(tok_c, "+14155550100", "+12125550199", now, keys).policy_action,
            "ROUTE_TO_SPAM_CHECK",
        )

        # Tampered signature rejected
        tampered = tok_a[:-4] + "AAAA"
        r_bad = verify_stir_shaken(tampered, "+14155550100", "+12125550199", now, keys)
        self.assertFalse(r_bad.signature_valid)
        self.assertEqual(r_bad.policy_action, "REJECT")

        # Spoofed caller mismatch rejected
        r_spoof = verify_stir_shaken(tok_a, "+19995550100", "+12125550199", now, keys)
        self.assertFalse(r_spoof.signature_valid)
        self.assertEqual(r_spoof.verstat, "TN-Validation-Failed")

        # Stale iat replay rejected
        r_old = verify_stir_shaken(tok_a, "+14155550100", "+12125550199", now + 500, keys, max_age_s=60)
        self.assertFalse(r_old.signature_valid)

    def test_dns_srv_priority_failover_and_zero_drop_graceful_drain(self) -> None:
        recs = [
            DnsSrvRecord("backup.pbx", 5061, priority=20, weight=100, healthy=True),
            DnsSrvRecord("dead-pri.pbx", 5061, priority=10, weight=50, healthy=False),
            DnsSrvRecord("pri-1.pbx", 5061, priority=10, weight=80, healthy=True),
            DnsSrvRecord("pri-2.pbx", 5061, priority=10, weight=20, healthy=True),
        ]
        order = resolve_dns_srv(recs, seed=1)
        self.assertEqual(len(order), 3)  # unhealthy target excluded
        self.assertEqual(order[-1].target, "backup.pbx")  # priority 20 always last
        self.assertEqual({order[0].target, order[1].target}, {"pri-1.pbx", "pri-2.pbx"})

        pool = DispatcherPool([
            B2buaNode("b2b-1", "10.0.0.1:5080"),
            B2buaNode("b2b-2", "10.0.0.2:5080"),
        ])
        n1 = pool.dispatch_new_call("c1")
        n2 = pool.dispatch_new_call("c2")
        self.assertEqual({n1.node_id, n2.node_id}, {"b2b-1", "b2b-2"})

        # Drain b2b-1: existing call stays alive, all new calls go to b2b-2
        in_flight = pool.begin_graceful_drain("b2b-1")
        self.assertEqual(in_flight, 1)
        self.assertFalse(pool.is_ready_for_shutdown("b2b-1"))
        for cid in ("c3", "c4", "c5"):
            self.assertEqual(pool.dispatch_new_call(cid).node_id, "b2b-2")

        # Once b2b-1's existing call ends naturally, node is ready with 0 dropped calls!
        call_on_1 = "c1" if n1.node_id == "b2b-1" else "c2"
        pool.end_call(call_on_1)
        self.assertTrue(pool.is_ready_for_shutdown("b2b-1"))
        self.assertEqual(pool.dropped_calls, 0)

    def test_hep3_collector_correlates_leg_a_and_leg_b_via_xcid(self) -> None:
        hep = HepCollector()
        hep.ingest(HepEvent(0.05, "freeswitch-1", "SIP", "10.0.0.1", "10.0.0.2", "legB-55", "legA-11", "INVITE Leg B"))
        hep.ingest(HepEvent(0.01, "kamailio-1", "SIP", "203.0.113.1", "10.0.0.1", "legA-11", None, "INVITE Leg A"))
        hep.ingest(HepEvent(0.03, "kamailio-1", "SIP", "192.0.2.9", "10.0.0.1", "other-call", None, "Unrelated"))
        hep.ingest(HepEvent(2.00, "rtpengine-1", "RTCP", "10.0.0.3", "10.0.0.1", "legB-55", "legA-11", "RTCP RR", mos=4.4))

        # Querying from EITHER Leg A or Leg B Call-ID yields the same complete 3-event trace
        trace_from_a = hep.correlate_call("legA-11")
        trace_from_b = hep.correlate_call("legB-55")
        self.assertEqual(trace_from_a, trace_from_b)
        self.assertEqual(len(trace_from_a), 3)
        self.assertEqual([e.timestamp_s for e in trace_from_a], [0.01, 0.05, 2.00])


if __name__ == "__main__":
    unittest.main()
