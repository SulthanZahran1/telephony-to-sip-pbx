#!/usr/bin/env python3
"""Lab 03 CLI Demo: RFC 3550 Binary RTP, G.711 Companding, Jitter Buffers & RFC 4733 DTMF."""

import math
from pathlib import Path
import sys

LAB_DIR = Path(__file__).resolve().parent.parent
if str(LAB_DIR) not in sys.path:
    sys.path.insert(0, str(LAB_DIR))

from rtp_jitter_dtmf import (  # noqa: E402
    DtmfEvent,
    DtmfReceiver,
    RtpPacket,
    build_dtmf_rtp_packets,
    calculate_l3_bandwidth,
    compute_snr_db,
    decode_ulaw,
    encode_ulaw,
    generate_network_stream,
    simulate_jitter_buffer,
)


def main() -> None:
    print("=" * 76)
    print("LAB 03 · RFC 3550 Binary RTP, G.711 Companding, Jitter Buffer & RFC 4733 DTMF")
    print("=" * 76)

    # 1. G.711 mu-law companding on a 20 ms 1 kHz sine wave (160 samples @ 8 kHz)
    samples = [int(16000 * math.sin(2.0 * math.pi * 1000.0 * n / 8000.0)) for n in range(160)]
    ulaw_payload = encode_ulaw(samples)
    restored = decode_ulaw(ulaw_payload)
    snr = compute_snr_db(samples, restored)

    pkt = RtpPacket(
        payload_type=0,
        sequence_number=1001,
        timestamp=16000,
        ssrc=0xDEADBEEF,
        marker=True,
        payload=ulaw_payload,
    )
    wire = pkt.pack()
    unpacked = RtpPacket.unpack(wire)

    print("\n1. RFC 3550 12-Byte RTP Binary Packet + G.711 mu-law (20 ms frame):")
    print(f"   Linear PCM input : {len(samples) * 2} bytes (160 x 16-bit) -> mu-law: {len(ulaw_payload)} bytes (SNR={snr:.1f} dB)")
    print(f"   Wire RTP bytes   : {len(wire)} bytes (12B RTP header + {len(unpacked.payload)}B payload)")
    print(f"   Header hex       : {wire[:12].hex(' ')}")
    print(f"   Decoded fields   : V={unpacked.version} M={int(unpacked.marker)} PT={unpacked.payload_type} seq={unpacked.sequence_number} ts={unpacked.timestamp} ssrc=0x{unpacked.ssrc:08X}")

    # 2. L3 Bandwidth calculator across ptime & codecs
    print("\n2. L3 Wire Bandwidth (IPv4 20B + UDP 8B + RTP 12B = 40B fixed header):")
    print(f"   {'Codec':<12} {'ptime':>6} {'PPS':>6} {'Payload':>8} {'TS Step':>8} {'Codec kbps':>11} {'L3 Wire kbps':>13} {'Overhead':>9}")
    for codec, ptime in [
        ("G.711", 10),
        ("G.711", 20),
        ("G.711", 40),
        ("G.722", 20),
        ("G.729", 20),
        ("Opus", 20),
    ]:
        bw = calculate_l3_bandwidth(codec, ptime_ms=ptime)
        print(
            f"   {bw.codec:<12} {bw.ptime_ms:>4}ms {bw.packets_per_sec:>6.0f} "
            f"{bw.payload_bytes:>6} B {bw.rtp_timestamp_step:>8} {bw.codec_kbps:>10.1f} "
            f"{bw.l3_wire_kbps:>12.2f} {bw.overhead_pct:>8.1f}%"
        )

    # 3. Fixed vs Adaptive jitter buffer under 45 ms network jitter
    print("\n3. Jitter Buffer Simulation (200 frames, 35 ms WAN, 45 ms jitter, 1% UDP loss):")
    stream = generate_network_stream(
        num_frames=200, ptime_ms=20, base_wan_ms=35.0, jitter_ms=45.0, loss_rate=0.01, seed=7
    )
    fixed_20 = simulate_jitter_buffer(stream, mode="fixed", fixed_depth_ms=20.0, base_wan_ms=35.0)
    fixed_160 = simulate_jitter_buffer(stream, mode="fixed", fixed_depth_ms=160.0, base_wan_ms=35.0)
    adaptive = simulate_jitter_buffer(stream, mode="adaptive", min_depth_ms=20.0, max_depth_ms=160.0, base_wan_ms=35.0)

    for label, st in [
        ("Fixed 20ms ", fixed_20),
        ("Adaptive   ", adaptive),
        ("Fixed 160ms", fixed_160),
    ]:
        print(
            f"   {label} | played={st.played:3d} late_drop={st.late_dropped:3d} plc={st.plc_concealed:3d} "
            f"| avg_buf={st.avg_buffer_depth_ms:5.1f}ms M2E={st.quality.mouth_to_ear_ms:5.1f}ms "
            f"| J={st.final_rfc3550_jitter_ms:4.1f}ms | R={st.quality.r_factor:5.1f} MOS={st.quality.mos:.2f}"
        )

    # 4. RFC 4733 DTMF survival under dropped UDP End packets
    print("\n4. RFC 4733 Binary DTMF (4-byte payload) Surviving 2 Dropped End Packets:")
    dtmf_pkts = build_dtmf_rtp_packets(
        digit="#", start_seq=500, event_timestamp=48000, ssrc=0x11223344, duration_ms=80
    )
    receiver = DtmfReceiver(telephone_event_pt=101)
    # Drop the first two E=1 end packets (indices -3 and -2), leaving only the 3rd redundant E=1!
    dropped_indices = {len(dtmf_pkts) - 3, len(dtmf_pkts) - 2}
    for idx, p in enumerate(dtmf_pkts):
        ev = DtmfEvent.unpack(p.payload)
        if idx in dropped_indices:
            print(f"   seq={p.sequence_number} ts={p.timestamp} [DROPPED ON WIRE] event={ev.digit} E={int(ev.end)} dur={ev.duration}")
            continue
        emitted = receiver.feed(p)
        note = f" -> DECODED DIGIT '{emitted}'!" if emitted else ""
        print(f"   seq={p.sequence_number} ts={p.timestamp} hex={p.payload.hex()} event={ev.digit} E={int(ev.end)} dur={ev.duration}{note}")
    print(f"   Final DTMF digits decoded: {receiver.decoded_digits} (exact single keypress!)")


if __name__ == "__main__":
    main()
