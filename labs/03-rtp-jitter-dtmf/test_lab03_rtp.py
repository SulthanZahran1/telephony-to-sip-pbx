"""Unit tests for Lab 03: Binary RTP, G.711 Companding, Jitter Buffers & RFC 4733 DTMF."""

import math
from pathlib import Path
import sys
import unittest

LAB_DIR = Path(__file__).resolve().parent
if str(LAB_DIR) not in sys.path:
    sys.path.insert(0, str(LAB_DIR))

from rtp_jitter_dtmf import (  # noqa: E402
    DtmfEvent,
    DtmfReceiver,
    RtpJitterEstimator,
    RtpPacket,
    build_dtmf_rtp_packets,
    calculate_l3_bandwidth,
    compute_e_model_mos,
    compute_snr_db,
    decode_ulaw,
    encode_ulaw,
    generate_network_stream,
    linear16_to_ulaw,
    simulate_jitter_buffer,
    ulaw_to_linear16,
)


class TestRtpPacketAndG711(unittest.TestCase):
    def test_rtp_12byte_pack_unpack_and_extensions(self) -> None:
        pkt = RtpPacket(
            payload_type=0,
            sequence_number=65535,
            timestamp=0x12345678,
            ssrc=0xCAFEBABE,
            marker=True,
            csrcs=(0x00000001, 0x00000002),
            extension=True,
            extension_profile=0xBEDE,
            extension_data=b"\x10\x20\x30\x40",
            padding=True,
            padding_len=4,
            payload=b"\xff" * 160,
        )
        raw = pkt.pack()
        # 12 fixed + 8 CSRCs + 4 ext hdr + 4 ext data + 160 payload + 4 padding = 192
        self.assertEqual(len(raw), 192)
        out = RtpPacket.unpack(raw)
        self.assertEqual(out.version, 2)
        self.assertTrue(out.marker)
        self.assertEqual(out.payload_type, 0)
        self.assertEqual(out.sequence_number, 65535)
        self.assertEqual(out.timestamp, 0x12345678)
        self.assertEqual(out.ssrc, 0xCAFEBABE)
        self.assertEqual(out.csrcs, (1, 2))
        self.assertEqual(out.extension_profile, 0xBEDE)
        self.assertEqual(out.extension_data, b"\x10\x20\x30\x40")
        self.assertEqual(out.payload, b"\xff" * 160)

    def test_g711_ulaw_companding_roundtrip_and_snr(self) -> None:
        # Silence encodes to 0xFF and decodes to 0
        self.assertEqual(linear16_to_ulaw(0), 0xFF)
        self.assertEqual(ulaw_to_linear16(0xFF), 0)
        # Symmetry across positive and negative peaks
        pos = ulaw_to_linear16(linear16_to_ulaw(32635))
        neg = ulaw_to_linear16(linear16_to_ulaw(-32635))
        self.assertEqual(pos, 32124)
        self.assertEqual(neg, -32124)

        # 1 kHz sine wave SNR should be ~35-40 dB (textbook ITU-T G.711 ~38 dB)
        sine = [int(16000 * math.sin(2.0 * math.pi * 1000.0 * n / 8000.0)) for n in range(160)]
        encoded = encode_ulaw(sine)
        self.assertEqual(len(encoded), 160)
        decoded = decode_ulaw(encoded)
        snr = compute_snr_db(sine, decoded)
        self.assertGreater(snr, 35.0)

    def test_l3_bandwidth_calculator_exact_values(self) -> None:
        # G.711 @ 20 ms -> 50 pps, 160 B payload, 40 B header -> 80.0 kbps L3
        bw20 = calculate_l3_bandwidth("G.711", ptime_ms=20)
        self.assertEqual(bw20.packets_per_sec, 50.0)
        self.assertEqual(bw20.payload_bytes, 160)
        self.assertEqual(bw20.rtp_timestamp_step, 160)
        self.assertEqual(bw20.l3_wire_kbps, 80.0)

        # G.711 @ 10 ms -> 100 pps, 80 B payload, 40 B header -> 96.0 kbps L3
        bw10 = calculate_l3_bandwidth("G.711", ptime_ms=10)
        self.assertEqual(bw10.packets_per_sec, 100.0)
        self.assertEqual(bw10.payload_bytes, 80)
        self.assertEqual(bw10.l3_wire_kbps, 96.0)

        # G.711 @ 40 ms -> 25 pps, 320 B payload, 40 B header -> 72.0 kbps L3
        bw40 = calculate_l3_bandwidth("G.711", ptime_ms=40)
        self.assertEqual(bw40.l3_wire_kbps, 72.0)

        # Opus @ 20 ms -> 48 kHz RTP clock => timestamp step 960
        bw_opus = calculate_l3_bandwidth("Opus", ptime_ms=20)
        self.assertEqual(bw_opus.rtp_timestamp_step, 960)
        # G.722 quirk: 16 kHz audio, 8 kHz RTP clock => timestamp step 160
        bw_722 = calculate_l3_bandwidth("G.722", ptime_ms=20)
        self.assertEqual(bw_722.rtp_timestamp_step, 160)


class TestJitterBufferAndDtmf(unittest.TestCase):
    def test_rfc3550_jitter_estimator_exact_recurrence(self) -> None:
        est = RtpJitterEstimator(rtp_clock_hz=8000)
        # Packet 0: ts=0, arrives t=20ms
        self.assertEqual(est.update(0, 20.0), 0.0)
        # Packet 1: ts=160 (20ms later), arrives t=50ms (+10ms jitter -> |D|=80 units)
        # J = 0 + (80 - 0)/16 = 5 units = 0.625 ms
        j1 = est.update(160, 50.0)
        self.assertAlmostEqual(j1, 0.625, places=6)
        # Packet 2: ts=320, arrives t=70ms (no extra delay -> D=0 -> J = 5 - 5/16 = 4.6875 units)
        j2 = est.update(320, 70.0)
        self.assertAlmostEqual(j2, 4.6875 / 8.0, places=6)

    def test_adaptive_jitter_buffer_outperforms_tiny_fixed_buffer(self) -> None:
        stream = generate_network_stream(
            num_frames=200, ptime_ms=20, base_wan_ms=35.0, jitter_ms=45.0, loss_rate=0.0, seed=19
        )
        fixed_20 = simulate_jitter_buffer(stream, mode="fixed", fixed_depth_ms=20.0, base_wan_ms=35.0)
        adaptive = simulate_jitter_buffer(stream, mode="adaptive", min_depth_ms=20.0, max_depth_ms=160.0, base_wan_ms=35.0)

        self.assertGreater(fixed_20.late_dropped, 30)
        self.assertLess(adaptive.late_dropped, fixed_20.late_dropped)
        self.assertGreater(adaptive.quality.mos, fixed_20.quality.mos)

        # Clean low-latency G.711 call should produce MOS > 4.2
        clean = compute_e_model_mos(mouth_to_ear_ms=65.0, effective_loss_pct=0.0, codec_name="G.711")
        self.assertGreater(clean.mos, 4.2)

    def test_rfc4733_dtmf_4byte_encoding_and_drop_survival(self) -> None:
        ev = DtmfEvent(event=11, end=True, volume=10, duration=960)
        raw = ev.pack()
        self.assertEqual(len(raw), 4)
        self.assertEqual(raw, bytes([11, 0x80 | 10, 0x03, 0xC0]))
        dec = DtmfEvent.unpack(raw)
        self.assertEqual(dec.digit, "#")
        self.assertTrue(dec.end)
        self.assertEqual(dec.volume, 10)
        self.assertEqual(dec.duration, 960)

        # Build sequence for "12*" and drop 2 of 3 End packets for every digit
        rx = DtmfReceiver(telephone_event_pt=101)
        seq = 100
        ts = 8000
        for digit in ("1", "2", "*"):
            pkts = build_dtmf_rtp_packets(digit, start_seq=seq, event_timestamp=ts, ssrc=0x55)
            self.assertTrue(pkts[0].marker)
            # Every packet of one digit shares the same RTP timestamp
            self.assertEqual(len({p.timestamp for p in pkts}), 1)
            # Drop first two redundant E=1 packets, deliver only the 3rd E=1 packet
            for idx, pkt in enumerate(pkts):
                if idx in (len(pkts) - 3, len(pkts) - 2):
                    continue
                rx.feed(pkt)
            seq += len(pkts)
            ts += 3200
        self.assertEqual(rx.decoded_digits, ["1", "2", "*"])

        # Delivering ALL 3 redundant E=1 packets must STILL emit the digit only ONCE
        rx2 = DtmfReceiver(telephone_event_pt=101)
        for pkt in build_dtmf_rtp_packets("5", start_seq=1, event_timestamp=1600, ssrc=1):
            rx2.feed(pkt)
        self.assertEqual(rx2.decoded_digits, ["5"])


if __name__ == "__main__":
    unittest.main()
