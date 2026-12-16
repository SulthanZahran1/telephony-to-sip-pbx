"""Unit tests for Lab 02: RFC 2617/7616 Digest Auth & Multi-Contact SIP Registrar."""

from pathlib import Path
import sys
import unittest

LAB_DIR = Path(__file__).resolve().parent
if str(LAB_DIR) not in sys.path:
    sys.path.insert(0, str(LAB_DIR))

from registrar_digest import (  # noqa: E402
    RegisterRequest,
    SipRegistrar,
    build_authorization_header,
    compute_digest_response,
    compute_ha1,
    compute_ha2,
    parse_digest_header,
)


class TestDigestMath(unittest.TestCase):
    def test_rfc2617_md5_known_vector(self) -> None:
        # Classic RFC 2617 Section 3.5 test vector (HTTP GET /dir/index.html)
        ha1 = compute_ha1("Mufasa", "testrealm@host.com", "Circle Of Life", algorithm="MD5")
        ha2 = compute_ha2("GET", "/dir/index.html", algorithm="MD5")
        resp = compute_digest_response(
            ha1=ha1,
            nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093",
            ha2=ha2,
            qop="auth",
            nc="00000001",
            cnonce="0a4f113b",
            algorithm="MD5",
        )
        self.assertEqual(resp, "6629fae49393a05397450978507c4ef1")

    def test_sha256_digest_roundtrip_and_no_plaintext_password(self) -> None:
        reg = SipRegistrar("pbx.local", {"bob": "TopSecret!42"}, algorithm="SHA-256")
        r1 = reg.handle_register(
            RegisterRequest(
                aor="sip:bob@pbx.local",
                request_uri="sip:pbx.local",
                contact="sip:bob@10.0.0.8:5060",
                expires=180,
                call_id="c1",
                cseq=1,
                source_ip="10.0.0.8",
                source_port=5060,
            ),
            now=100.0,
        )
        self.assertEqual(r1.status_code, 401)
        assert r1.www_authenticate is not None
        auth = build_authorization_header(
            "bob", "TopSecret!42", "REGISTER", "sip:pbx.local", r1.www_authenticate
        )
        self.assertNotIn("TopSecret!42", auth)
        r2 = reg.handle_register(
            RegisterRequest(
                aor="sip:bob@pbx.local",
                request_uri="sip:pbx.local",
                contact="sip:bob@10.0.0.8:5060",
                expires=180,
                call_id="c1",
                cseq=2,
                source_ip="10.0.0.8",
                source_port=5060,
                authorization=auth,
            ),
            now=101.0,
        )
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(len(r2.contacts), 1)


class TestRegistrarLifecycle(unittest.TestCase):
    def setUp(self) -> None:
        self.reg = SipRegistrar(
            realm="pbx.local",
            user_passwords={"alice": "pw123"},
            algorithm="MD5",
            min_expires=60,
            nonce_ttl_s=30.0,
        )

    def _get_challenge(self, now: float = 0.0) -> str:
        resp = self.reg.handle_register(
            RegisterRequest(
                aor="sip:alice@pbx.local",
                request_uri="sip:pbx.local",
                contact="sip:alice@10.0.0.1:5060",
                expires=120,
                call_id="init",
                cseq=1,
                source_ip="10.0.0.1",
                source_port=5060,
            ),
            now=now,
        )
        self.assertEqual(resp.status_code, 401)
        assert resp.www_authenticate is not None
        return resp.www_authenticate

    def test_replay_and_stale_nonce_and_wrong_password(self) -> None:
        chal = self._get_challenge(now=0.0)
        good_auth = build_authorization_header(
            "alice", "pw123", "REGISTER", "sip:pbx.local", chal, nc=1
        )
        # First use succeeds
        ok = self.reg.handle_register(
            RegisterRequest(
                "sip:alice@pbx.local", "sip:pbx.local", "sip:alice@10.0.0.1:5060",
                120, "c1", 2, "10.0.0.1", 5060, authorization=good_auth,
            ),
            now=1.0,
        )
        self.assertEqual(ok.status_code, 200)

        # Replay exact same Authorization header (same nc=1) is rejected
        replay = self.reg.handle_register(
            RegisterRequest(
                "sip:alice@pbx.local", "sip:pbx.local", "sip:alice@10.0.0.1:5060",
                120, "c1", 3, "10.0.0.1", 5060, authorization=good_auth,
            ),
            now=2.0,
        )
        self.assertEqual(replay.status_code, 401)
        self.assertEqual(replay.auth_status, "REPLAY_DETECTED")

        # Wrong password rejected without stale=true even after expiry
        bad_auth = build_authorization_header(
            "alice", "WRONG", "REGISTER", "sip:pbx.local", chal, nc=2
        )
        bad = self.reg.handle_register(
            RegisterRequest(
                "sip:alice@pbx.local", "sip:pbx.local", "sip:alice@10.0.0.1:5060",
                120, "c1", 4, "10.0.0.1", 5060, authorization=bad_auth,
            ),
            now=40.0,
        )
        self.assertEqual(bad.status_code, 401)
        self.assertEqual(bad.auth_status, "INVALID_CREDENTIALS")
        self.assertNotIn("stale=true", bad.www_authenticate or "")

        # Valid password with expired nonce returns 401 with stale=true
        stale_auth = build_authorization_header(
            "alice", "pw123", "REGISTER", "sip:pbx.local", chal, nc=2
        )
        stale = self.reg.handle_register(
            RegisterRequest(
                "sip:alice@pbx.local", "sip:pbx.local", "sip:alice@10.0.0.1:5060",
                120, "c1", 5, "10.0.0.1", 5060, authorization=stale_auth,
            ),
            now=40.0,
        )
        self.assertEqual(stale.status_code, 401)
        self.assertEqual(stale.auth_status, "STALE_NONCE")
        self.assertEqual(parse_digest_header(stale.www_authenticate or "").get("stale"), "true")

    def test_multi_contact_parallel_forking_deregister_and_ttl_expiry(self) -> None:
        chal = self._get_challenge(now=0.0)
        # Register 2 high-q phones (parallel wave 1) + 1 lower-q fallback (wave 2)
        devices = [
            ("sip:alice@10.0.0.1:5060", 120, 1.0, "d1"),
            ("sip:alice@10.0.0.2:5060", 300, 1.0, "d2"),
            ("sip:alice@10.0.0.3:5060", 300, 0.5, "d3"),
        ]
        for idx, (contact, exp, qv, cid) in enumerate(devices, start=1):
            auth = build_authorization_header(
                "alice", "pw123", "REGISTER", "sip:pbx.local", chal, nc=idx
            )
            r = self.reg.handle_register(
                RegisterRequest(
                    "sip:alice@pbx.local", "sip:pbx.local", contact,
                    exp, cid, 1, "10.0.0.1", 5060 + idx, q_value=qv, authorization=auth,
                ),
                now=1.0,
            )
            self.assertEqual(r.status_code, 200)

        waves = self.reg.location_store.lookup_fork_groups("sip:alice@pbx.local", now=10.0)
        self.assertEqual(len(waves), 2)
        self.assertEqual(len(waves[0]), 2)  # parallel fork targets
        self.assertEqual(len(waves[1]), 1)  # sequential fallback

        # Min-Expires check -> 423 Interval Too Brief
        auth4 = build_authorization_header("alice", "pw123", "REGISTER", "sip:pbx.local", chal, nc=4)
        too_brief = self.reg.handle_register(
            RegisterRequest(
                "sip:alice@pbx.local", "sip:pbx.local", "sip:alice@10.0.0.4:5060",
                15, "d4", 1, "10.0.0.4", 5060, authorization=auth4,
            ),
            now=11.0,
        )
        self.assertEqual(too_brief.status_code, 423)
        self.assertEqual(too_brief.min_expires, 60)

        # Advance time past d1's 120s TTL -> automatically purged
        active_after_150 = self.reg.location_store.lookup("sip:alice@pbx.local", now=150.0)
        self.assertEqual(len(active_after_150), 2)

        # Explicit Expires: 0 deregistration on d2
        chal2 = self._get_challenge(now=150.0)
        auth5 = build_authorization_header("alice", "pw123", "REGISTER", "sip:pbx.local", chal2, nc=1)
        dereg = self.reg.handle_register(
            RegisterRequest(
                "sip:alice@pbx.local", "sip:pbx.local", "sip:alice@10.0.0.2:5060",
                0, "d2", 2, "10.0.0.2", 5060, authorization=auth5,
            ),
            now=151.0,
        )
        self.assertEqual(dereg.status_code, 200)
        self.assertEqual(len(dereg.contacts), 1)
        self.assertEqual(dereg.contacts[0].contact_uri, "sip:alice@10.0.0.3:5060")

        # Wildcard Contact: * with Expires > 0 -> 400; with Expires: 0 -> clears all
        auth6 = build_authorization_header("alice", "pw123", "REGISTER", "sip:pbx.local", chal2, nc=2)
        bad_star = self.reg.handle_register(
            RegisterRequest(
                "sip:alice@pbx.local", "sip:pbx.local", "*", 60, "star", 1, "10.0.0.1", 5060,
                authorization=auth6,
            ),
            now=152.0,
        )
        self.assertEqual(bad_star.status_code, 400)

        auth7 = build_authorization_header("alice", "pw123", "REGISTER", "sip:pbx.local", chal2, nc=3)
        good_star = self.reg.handle_register(
            RegisterRequest(
                "sip:alice@pbx.local", "sip:pbx.local", "*", 0, "star", 2, "10.0.0.1", 5060,
                authorization=auth7,
            ),
            now=153.0,
        )
        self.assertEqual(good_star.status_code, 200)
        self.assertEqual(good_star.contacts, [])


if __name__ == "__main__":
    unittest.main()
