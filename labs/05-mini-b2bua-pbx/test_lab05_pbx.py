"""Unit tests for Lab 05: In-Memory Mini B2BUA SIP PBX."""

from pathlib import Path
import sys
import unittest

LAB_DIR = Path(__file__).resolve().parent
if str(LAB_DIR) not in sys.path:
    sys.path.insert(0, str(LAB_DIR))

from mini_b2bua_pbx import (  # noqa: E402
    DialplanEngine,
    MiniB2buaPbx,
    MixMinusConference,
    VirtualClock,
)


class TestMiniB2buaPbx(unittest.TestCase):
    def test_dialplan_ordering_and_topology_hiding(self) -> None:
        dp = DialplanEngine()
        self.assertEqual(dp.match("911").route_type, "EMERGENCY")
        self.assertEqual(dp.match("*97").route_type, "IVR_VOICEMAIL")
        self.assertEqual(dp.match("2000").route_type, "RING_GROUP")
        self.assertEqual(dp.match("1005").route_type, "INTERNAL_EXT")
        self.assertEqual(dp.match("+628123456789").route_type, "PSTN_TRUNK")
        self.assertEqual(dp.match("5555").route_type, "NOT_FOUND")

        pbx = MiniB2buaPbx(clock=VirtualClock(0.0))
        sess = pbx.originate_call("1001", "1002", caller_ip="192.168.50.7", caller_ua="SecretSoftphone/9")
        assert sess.leg_b is not None
        # Independent Call-IDs and tags across Leg A and Leg B
        self.assertNotEqual(sess.leg_a.call_id, sess.leg_b.call_id)
        self.assertNotEqual(sess.leg_a.local_tag, sess.leg_b.local_tag)
        # Topology hiding: Leg B headers expose PBX identity, never Caller's private IP or UA
        self.assertNotIn("192.168.50.7", str(sess.leg_b.exposed_headers))
        self.assertNotIn("SecretSoftphone", str(sess.leg_b.exposed_headers))
        self.assertNotIn(sess.leg_a.call_id, str(sess.leg_b.exposed_headers))

    def test_parallel_forking_cancels_losing_branches(self) -> None:
        pbx = MiniB2buaPbx(clock=VirtualClock(0.0))
        sess = pbx.originate_call("1099", "2000", winning_branch="1003")
        assert sess.leg_b is not None
        self.assertEqual(sess.leg_b.party, "1003")
        self.assertEqual(sess.leg_b.state, "ACTIVE")
        losers = [b for b in sess.forked_legs if b.party != "1003"]
        self.assertEqual(len(losers), 2)
        for loser in losers:
            self.assertEqual(loser.state, "CANCELLED")
        cancel_msgs = [e for e in pbx.trace if e.message == "CANCEL"]
        self.assertEqual(len(cancel_msgs), 2)

    def test_hold_moh_and_resume_and_rtp_timeout(self) -> None:
        clock = VirtualClock(0.0)
        pbx = MiniB2buaPbx(clock=clock)
        sess = pbx.originate_call("1001", "1002", answer_delay_s=2.0)
        assert sess.leg_b is not None

        # Normal bidirectional RTP flows
        self.assertTrue(pbx.bridge.forward_rtp(sess.leg_a.leg_id, b"A->B", now=clock.now))
        self.assertEqual(sess.leg_b.received_rtp[-1], b"A->B")

        # Hold: a=sendonly -> a=recvonly + MoH injected into Leg B
        clock.advance(5.0)
        moh = pbx.put_on_hold(sess.session_id, moh_frames=2)
        self.assertEqual(sess.leg_a.sdp_direction, "sendonly")
        self.assertEqual(len(moh), 2)
        self.assertTrue(sess.leg_b.moh_active)
        self.assertIsNone(pbx.bridge.peer_of(sess.leg_a.leg_id))

        # Resume restores bridge
        clock.advance(3.0)
        pbx.resume_from_hold(sess.session_id)
        self.assertEqual(sess.leg_a.sdp_direction, "sendrecv")
        self.assertFalse(sess.leg_b.moh_active)
        self.assertTrue(pbx.bridge.forward_rtp(sess.leg_a.leg_id, b"RESUMED", now=clock.now))
        self.assertEqual(sess.leg_b.received_rtp[-1], b"RESUMED")

        # Dead-media timeout after 30s silence -> automatic BYE + MEDIA_TIMEOUT CDR
        clock.advance(31.0)
        reaped = pbx.check_rtp_timeouts(timeout_s=30.0)
        self.assertEqual(len(reaped), 1)
        self.assertEqual(reaped[0].disposition, "MEDIA_TIMEOUT")
        self.assertEqual(reaped[0].q850_cause, 102)
        self.assertEqual(reaped[0].duration, 41.0)
        self.assertEqual(reaped[0].billsec, 39.0)

    def test_blind_transfer_and_attended_transfer(self) -> None:
        clock = VirtualClock(0.0)
        pbx = MiniB2buaPbx(clock=clock)

        # Blind transfer: Alice -> Bob, then REFER Bob to Charlie
        s_blind = pbx.originate_call("1001", "1002", answer_delay_s=1.0)
        orig_leg_a = s_blind.leg_a
        leg_b = s_blind.leg_b
        assert leg_b is not None
        leg_c = pbx.blind_transfer(s_blind.session_id, "1003")
        self.assertEqual(orig_leg_a.state, "TERMINATED")
        self.assertEqual(pbx.bridge.peer_of(leg_b.leg_id), leg_c.leg_id)
        self.assertTrue(pbx.bridge.forward_rtp(leg_b.leg_id, b"BLIND-MEDIA", now=clock.now))
        self.assertEqual(leg_c.received_rtp[-1], b"BLIND-MEDIA")
        pbx.hangup(s_blind.session_id)

        # Attended transfer: Call 1 (Alice-Bob on hold) + Call 2 (Alice-Charlie) -> splice Bob<->Charlie
        s1 = pbx.originate_call("1001", "1002", answer_delay_s=1.0)
        pbx.put_on_hold(s1.session_id, moh_frames=1)
        s2 = pbx.originate_call("1001", "1003", answer_delay_s=1.0)
        alice_a1, alice_a2 = s1.leg_a, s2.leg_a
        b1, b2 = pbx.attended_transfer(s1.session_id, s2.session_id)
        self.assertEqual(alice_a1.state, "TERMINATED")
        self.assertEqual(alice_a2.state, "TERMINATED")
        self.assertFalse(b1.moh_active)
        self.assertEqual(pbx.bridge.peer_of(b1.leg_id), b2.leg_id)
        self.assertTrue(pbx.bridge.forward_rtp(b2.leg_id, b"ATTENDED-MEDIA", now=clock.now))
        self.assertEqual(b1.received_rtp[-1], b"ATTENDED-MEDIA")

    def test_ivr_cdr_accounting_and_mix_minus_zero_echo(self) -> None:
        clock = VirtualClock(0.0)
        pbx = MiniB2buaPbx(clock=clock)

        # IVR answered locally by B2BUA
        s_ivr = pbx.originate_call("1001", "*97")
        self.assertIsNone(s_ivr.leg_b)
        self.assertEqual(pbx.send_ivr_dtmf(s_ivr.session_id, "1"), "PLAYING_NEW_VOICEMAIL_1")
        clock.advance(10.0)
        cdr_ivr = pbx.hangup(s_ivr.session_id)
        self.assertEqual(cdr_ivr.disposition, "ANSWERED")
        self.assertEqual(cdr_ivr.billsec, 10.0)

        # Busy call -> billsec == 0, Q.850 == 17
        pbx.originate_call("1001", "1004", callee_busy=True)
        cdr_busy = pbx.cdrs[-1]
        self.assertEqual(cdr_busy.disposition, "BUSY")
        self.assertEqual(cdr_busy.q850_cause, 17)
        self.assertEqual(cdr_busy.billsec, 0.0)

        # Unallocated number -> 404, Q.850 == 1
        pbx.originate_call("1001", "9999")
        cdr_404 = pbx.cdrs[-1]
        self.assertEqual(cdr_404.disposition, "FAILED")
        self.assertEqual(cdr_404.q850_cause, 1)

        # 3-party Mix-Minus Conference: O_i = (sum_j X_j) - X_i
        conf = MixMinusConference("room-1")
        for member in ("A", "B", "C"):
            conf.join(member)
        frames = {"A": [1000, -400, 50], "B": [250, 100, -50], "C": [-50, 300, 200]}
        out = conf.mix_frame(frames)
        # Verify exact O_i = sum_others (zero self-echo)
        self.assertEqual(out["A"], [200, 400, 150])     # B + C
        self.assertEqual(out["B"], [950, -100, 250])    # A + C
        self.assertEqual(out["C"], [1250, -300, 0])     # A + B
        # Single speaker in room hears pure silence (0, never their own echo!)
        solo = conf.mix_frame({"A": [5000, -5000], "B": [0, 0], "C": [0, 0]})
        self.assertEqual(solo["A"], [0, 0])
        self.assertEqual(solo["B"], [5000, -5000])
        # Naive full-sum mixer DOES echo A back to A!
        naive = conf.naive_mix_frame({"A": [5000, -5000], "B": [0, 0], "C": [0, 0]})
        self.assertEqual(naive["A"], [5000, -5000])


if __name__ == "__main__":
    unittest.main()
