"""Lab 03: RFC 3550 Binary RTP, G.711 Companding, Jitter Buffers, E-Model MOS & RFC 4733 DTMF.

Standard-library-only implementation covering:
- RFC 3550 12-byte binary RTP packet struct.pack / unpack (V=2, P, X, CC, M, PT,
  16-bit sequence number, 32-bit timestamp, 32-bit SSRC, optional CSRCs, extension, padding)
- ITU-T G.711 mu-law and A-law companding (linear16_to_ulaw / ulaw_to_linear16)
- L3 wire bandwidth & overhead calculator across ptime (10/20/40 ms) & codecs
- RFC 3550 Section 6.4.1 interarrival jitter estimator: D(i,j), J <- J + (|D| - J)/16
- Fixed vs Adaptive jitter buffer simulator with PLC concealment and ITU-T G.107 E-Model R-Factor / MOS
- RFC 4733 4-byte binary DTMF telephone-event encoder/decoder surviving UDP packet drop
  via redundant End (E=1) packets.
"""

from __future__ import annotations

from dataclasses import dataclass
import math
import random
import struct


# ---------------------------------------------------------------------------
# 1. RFC 3550 Binary RTP Packet (12-byte fixed header + CSRCs + ext + payload)
# ---------------------------------------------------------------------------


@dataclass
class RtpPacket:
    payload_type: int
    sequence_number: int
    timestamp: int
    ssrc: int
    payload: bytes
    version: int = 2
    padding: bool = False
    padding_len: int = 0
    extension: bool = False
    extension_profile: int = 0
    extension_data: bytes = b""
    marker: bool = False
    csrcs: tuple[int, ...] = ()

    def pack(self) -> bytes:
        if self.version != 2:
            raise ValueError(f"RTP version must be 2, got {self.version}")
        if not (0 <= self.payload_type <= 127):
            raise ValueError(f"Payload type must be 0..127, got {self.payload_type}")
        if len(self.csrcs) > 15:
            raise ValueError("RTP header supports at most 15 CSRCs")

        use_padding = self.padding or self.padding_len > 0
        pad_len = self.padding_len if use_padding else 0
        if use_padding and pad_len < 1:
            pad_len = 1

        use_ext = self.extension or bool(self.extension_data)
        if use_ext and len(self.extension_data) % 4 != 0:
            raise ValueError("RTP header extension data must be a multiple of 4 bytes")

        b0 = (
            ((self.version & 0x03) << 6)
            | ((1 if use_padding else 0) << 5)
            | ((1 if use_ext else 0) << 4)
            | (len(self.csrcs) & 0x0F)
        )
        b1 = ((1 if self.marker else 0) << 7) | (self.payload_type & 0x7F)
        header = struct.pack(
            "!BBHII",
            b0,
            b1,
            self.sequence_number & 0xFFFF,
            self.timestamp & 0xFFFFFFFF,
            self.ssrc & 0xFFFFFFFF,
        )
        csrc_bytes = (
            struct.pack(f"!{len(self.csrcs)}I", *(c & 0xFFFFFFFF for c in self.csrcs))
            if self.csrcs
            else b""
        )
        ext_bytes = b""
        if use_ext:
            ext_words = len(self.extension_data) // 4
            ext_bytes = (
                struct.pack("!HH", self.extension_profile & 0xFFFF, ext_words)
                + self.extension_data
            )
        pad_bytes = (b"\x00" * (pad_len - 1) + bytes([pad_len])) if use_padding else b""
        return header + csrc_bytes + ext_bytes + self.payload + pad_bytes

    @classmethod
    def unpack(cls, data: bytes) -> "RtpPacket":
        if len(data) < 12:
            raise ValueError(f"RTP packet too short ({len(data)} bytes < 12)")
        b0, b1, seq, ts, ssrc = struct.unpack("!BBHII", data[:12])
        version = (b0 >> 6) & 0x03
        if version != 2:
            raise ValueError(f"Unsupported RTP version {version}")
        padding = bool((b0 >> 5) & 0x01)
        extension = bool((b0 >> 4) & 0x01)
        cc = b0 & 0x0F
        marker = bool((b1 >> 7) & 0x01)
        payload_type = b1 & 0x7F

        offset = 12
        csrc_end = offset + 4 * cc
        if len(data) < csrc_end:
            raise ValueError("Truncated RTP CSRC list")
        csrcs = struct.unpack(f"!{cc}I", data[offset:csrc_end]) if cc else ()
        offset = csrc_end

        ext_profile = 0
        ext_data = b""
        if extension:
            if len(data) < offset + 4:
                raise ValueError("Truncated RTP extension header")
            ext_profile, ext_words = struct.unpack("!HH", data[offset : offset + 4])
            offset += 4
            ext_end = offset + 4 * ext_words
            if len(data) < ext_end:
                raise ValueError("Truncated RTP extension payload")
            ext_data = data[offset:ext_end]
            offset = ext_end

        payload_end = len(data)
        pad_len = 0
        if padding:
            if payload_end <= offset:
                raise ValueError("Invalid RTP padding (no payload/padding bytes)")
            pad_len = data[-1]
            if pad_len == 0 or payload_end - pad_len < offset:
                raise ValueError(f"Invalid RTP padding length: {pad_len}")
            payload_end -= pad_len

        return cls(
            version=version,
            padding=padding,
            padding_len=pad_len,
            extension=extension,
            extension_profile=ext_profile,
            extension_data=ext_data,
            marker=marker,
            payload_type=payload_type,
            sequence_number=seq,
            timestamp=ts,
            ssrc=ssrc,
            csrcs=csrcs,
            payload=data[offset:payload_end],
        )


# ---------------------------------------------------------------------------
# 2. ITU-T G.711 mu-law (PCMU) & A-law (PCMA) Companding + L3 Bandwidth Math
# ---------------------------------------------------------------------------

ULAW_BIAS = 0x84  # 132
ULAW_CLIP = 32635


def linear16_to_ulaw(sample: int) -> int:
    """Encode 16-bit signed linear PCM sample to 8-bit ITU-T G.711 mu-law."""
    sample = max(-32768, min(32767, sample))
    sign = 0x80 if sample < 0 else 0x00
    mag = -sample if sample < 0 else sample
    if mag > ULAW_CLIP:
        mag = ULAW_CLIP
    mag += ULAW_BIAS

    exponent = 7
    mask = 0x4000
    while exponent > 0 and not (mag & mask):
        exponent -= 1
        mask >>= 1

    mantissa = (mag >> (exponent + 3)) & 0x0F
    return (~(sign | (exponent << 4) | mantissa)) & 0xFF


def ulaw_to_linear16(ulaw_byte: int) -> int:
    """Decode 8-bit ITU-T G.711 mu-law byte back to 16-bit signed linear PCM."""
    u = (~ulaw_byte) & 0xFF
    sign = u & 0x80
    exponent = (u >> 4) & 0x07
    mantissa = u & 0x0F
    mag = (((mantissa << 3) + ULAW_BIAS) << exponent) - ULAW_BIAS
    return -mag if sign else mag


def encode_ulaw(samples: list[int]) -> bytes:
    return bytes(linear16_to_ulaw(s) for s in samples)


def decode_ulaw(encoded: bytes) -> list[int]:
    return [ulaw_to_linear16(b) for b in encoded]


def compute_snr_db(original: list[int], reconstructed: list[int]) -> float:
    """Signal-to-Quantization-Noise Ratio in dB."""
    sig_power = sum(float(x) * float(x) for x in original)
    noise_power = sum(float(x - y) ** 2 for x, y in zip(original, reconstructed))
    if noise_power == 0.0:
        return 99.9
    return 10.0 * math.log10(sig_power / noise_power)


@dataclass(frozen=True)
class CodecSpec:
    name: str
    payload_type: int
    codec_kbps: float
    audio_sample_rate_hz: int
    rtp_clock_hz: int
    ie: float   # ITU-T G.107 equipment impairment factor
    bpl: float  # Packet-loss robustness factor


CODECS: dict[str, CodecSpec] = {
    "G.711": CodecSpec("G.711 PCMU", 0, 64.0, 8000, 8000, ie=0.0, bpl=25.1),
    "G.722": CodecSpec("G.722", 9, 64.0, 16000, 8000, ie=0.0, bpl=25.1),
    "G.729": CodecSpec("G.729", 18, 8.0, 8000, 8000, ie=11.0, bpl=19.0),
    "Opus": CodecSpec("Opus (24k)", 111, 24.0, 48000, 48000, ie=0.0, bpl=30.0),
}


@dataclass(frozen=True)
class BandwidthResult:
    codec: str
    ptime_ms: int
    packets_per_sec: float
    payload_bytes: int
    l3_header_bytes: int
    total_l3_bytes: int
    rtp_timestamp_step: int
    codec_kbps: float
    l3_wire_kbps: float
    overhead_pct: float


def calculate_l3_bandwidth(
    codec_name: str, ptime_ms: int = 20, ipv6: bool = False
) -> BandwidthResult:
    """Compute exact L3 IP+UDP+RTP wire bitrate for a codec and ptime."""
    if codec_name not in CODECS:
        raise ValueError(f"Unknown codec {codec_name!r}; expected one of {sorted(CODECS)}")
    if ptime_ms <= 0:
        raise ValueError("ptime_ms must be positive")
    spec = CODECS[codec_name]
    pps = 1000.0 / ptime_ms
    payload_bytes = int(round((spec.codec_kbps * 1000.0 / 8.0) * (ptime_ms / 1000.0)))
    l3_header_bytes = (40 if ipv6 else 20) + 8 + 12  # IP + UDP + RTP
    total_l3_bytes = payload_bytes + l3_header_bytes
    l3_wire_kbps = (total_l3_bytes * 8.0 * pps) / 1000.0
    ts_step = (spec.rtp_clock_hz * ptime_ms) // 1000
    overhead_pct = (l3_header_bytes / total_l3_bytes) * 100.0
    return BandwidthResult(
        codec=spec.name,
        ptime_ms=ptime_ms,
        packets_per_sec=pps,
        payload_bytes=payload_bytes,
        l3_header_bytes=l3_header_bytes,
        total_l3_bytes=total_l3_bytes,
        rtp_timestamp_step=ts_step,
        codec_kbps=spec.codec_kbps,
        l3_wire_kbps=round(l3_wire_kbps, 2),
        overhead_pct=round(overhead_pct, 2),
    )


# ---------------------------------------------------------------------------
# 3. RFC 3550 Sec 6.4.1 Interarrival Jitter Estimator + Jitter Buffers + MOS
# ---------------------------------------------------------------------------


class RtpJitterEstimator:
    """RFC 3550 Section 6.4.1 / A.8 smoothed interarrival jitter estimator."""

    def __init__(self, rtp_clock_hz: int = 8000) -> None:
        self.rtp_clock_hz = rtp_clock_hz
        self._last_transit: float | None = None
        self.jitter_units: float = 0.0
        self.packet_count: int = 0
        self.max_abs_d_ms: float = 0.0

    def update(self, rtp_timestamp: int, arrival_ms: float) -> float:
        """Feed one packet's RTP timestamp and receiver arrival time in ms; return J in ms."""
        arrival_units = (arrival_ms / 1000.0) * self.rtp_clock_hz
        transit = arrival_units - float(rtp_timestamp)
        self.packet_count += 1
        if self._last_transit is not None:
            d = transit - self._last_transit
            abs_d = abs(d)
            self.jitter_units += (abs_d - self.jitter_units) / 16.0
            abs_d_ms = (abs_d / self.rtp_clock_hz) * 1000.0
            if abs_d_ms > self.max_abs_d_ms:
                self.max_abs_d_ms = abs_d_ms
        self._last_transit = transit
        return self.jitter_ms

    @property
    def jitter_ms(self) -> float:
        return (self.jitter_units / self.rtp_clock_hz) * 1000.0


@dataclass(frozen=True)
class QualityReport:
    r_factor: float
    mos: float
    mouth_to_ear_ms: float
    effective_loss_pct: float


def compute_e_model_mos(
    mouth_to_ear_ms: float, effective_loss_pct: float, codec_name: str = "G.711"
) -> QualityReport:
    """Simplified ITU-T G.107 E-Model R-Factor and MOS estimate."""
    spec = CODECS.get(codec_name, CODECS["G.711"])
    r0 = 93.2
    # Delay impairment Id (piecewise G.107 approximation with knee at 177.3 ms)
    h = 1.0 if mouth_to_ear_ms > 177.3 else 0.0
    id_imp = 0.024 * mouth_to_ear_ms + 0.11 * (mouth_to_ear_ms - 177.3) * h
    ppl = max(0.0, min(100.0, effective_loss_pct))
    ie_eff = spec.ie + (95.0 - spec.ie) * (ppl / (ppl + spec.bpl))
    r_factor = max(0.0, min(100.0, r0 - id_imp - ie_eff))

    if r_factor <= 0.0:
        mos = 1.0
    elif r_factor >= 100.0:
        mos = 4.5
    else:
        mos = 1.0 + 0.035 * r_factor + 7e-6 * r_factor * (r_factor - 60.0) * (100.0 - r_factor)
        mos = max(1.0, min(4.5, mos))

    return QualityReport(
        r_factor=round(r_factor, 2),
        mos=round(mos, 2),
        mouth_to_ear_ms=round(mouth_to_ear_ms, 2),
        effective_loss_pct=round(ppl, 2),
    )


@dataclass(frozen=True)
class NetworkRtpFrame:
    seq: int
    timestamp: int
    send_time_ms: float
    arrival_time_ms: float | None  # None indicates UDP loss in transit


@dataclass(frozen=True)
class JitterBufferStats:
    mode: str
    total_frames: int
    played: int
    plc_concealed: int
    network_lost: int
    late_dropped: int
    avg_buffer_depth_ms: float
    final_rfc3550_jitter_ms: float
    quality: QualityReport


def generate_network_stream(
    num_frames: int = 200,
    ptime_ms: int = 20,
    base_wan_ms: float = 35.0,
    jitter_ms: float = 35.0,
    loss_rate: float = 0.01,
    rtp_clock_hz: int = 8000,
    seed: int = 42,
) -> list[NetworkRtpFrame]:
    """Generate a deterministic RTP frame arrival trace with jitter and UDP loss."""
    rng = random.Random(seed)
    ts_step = (rtp_clock_hz * ptime_ms) // 1000
    frames: list[NetworkRtpFrame] = []
    for i in range(num_frames):
        send_t = float(i * ptime_ms)
        if rng.random() < loss_rate:
            arrival_t = None
        else:
            # Non-negative asymmetric network queueing jitter (exponential-like tail)
            extra = abs(rng.gauss(0.0, jitter_ms * 0.65))
            if i % 40 in (15, 16, 17):  # periodic micro-burst
                extra += jitter_ms * 0.8
            arrival_t = send_t + base_wan_ms + extra
        frames.append(
            NetworkRtpFrame(
                seq=(1000 + i) & 0xFFFF,
                timestamp=(i * ts_step) & 0xFFFFFFFF,
                send_time_ms=send_t,
                arrival_time_ms=arrival_t,
            )
        )
    return frames


def simulate_jitter_buffer(
    frames: list[NetworkRtpFrame],
    mode: str = "fixed",
    fixed_depth_ms: float = 20.0,
    min_depth_ms: float = 20.0,
    max_depth_ms: float = 160.0,
    base_wan_ms: float = 35.0,
    ptime_ms: int = 20,
    codec_name: str = "G.711",
    rtp_clock_hz: int = 8000,
) -> JitterBufferStats:
    """Run a deterministic fixed or adaptive jitter buffer over a frame stream."""
    if mode not in ("fixed", "adaptive"):
        raise ValueError(f"mode must be 'fixed' or 'adaptive', got {mode!r}")

    estimator = RtpJitterEstimator(rtp_clock_hz=rtp_clock_hz)
    current_depth = fixed_depth_ms if mode == "fixed" else min_depth_ms

    played = 0
    network_lost = 0
    late_dropped = 0
    depth_samples: list[float] = []

    for frame in frames:
        depth_samples.append(current_depth)
        playout_deadline = frame.send_time_ms + base_wan_ms + current_depth

        if frame.arrival_time_ms is None:
            network_lost += 1
            continue

        est_jitter = estimator.update(frame.timestamp, frame.arrival_time_ms)
        if frame.arrival_time_ms > playout_deadline:
            late_dropped += 1
            if mode == "adaptive":
                # React swiftly to late drops by stepping depth up to cover overshoot
                overshoot = frame.arrival_time_ms - (frame.send_time_ms + base_wan_ms)
                target = math.ceil(overshoot / ptime_ms) * ptime_ms
                current_depth = min(max_depth_ms, max(current_depth + ptime_ms, target))
        else:
            played += 1
            if mode == "adaptive":
                # Smoothly converge toward 4 * J + ptime (RFC 3550 smoothed jitter target)
                desired = math.ceil((4.0 * est_jitter + ptime_ms) / ptime_ms) * ptime_ms
                desired = max(min_depth_ms, min(max_depth_ms, desired))
                if desired > current_depth:
                    current_depth = min(max_depth_ms, current_depth + ptime_ms)
                elif desired < current_depth and played % 15 == 0:
                    current_depth = max(min_depth_ms, current_depth - ptime_ms)

    total = len(frames)
    plc_concealed = network_lost + late_dropped
    avg_depth = sum(depth_samples) / len(depth_samples) if depth_samples else 0.0
    # Mouth-to-ear = packetization (ptime) + WAN + avg jitter buffer + ~10ms encode/decode
    mouth_to_ear = ptime_ms + base_wan_ms + avg_depth + 10.0
    eff_loss_pct = (plc_concealed / total * 100.0) if total else 0.0
    quality = compute_e_model_mos(mouth_to_ear, eff_loss_pct, codec_name=codec_name)

    return JitterBufferStats(
        mode=mode,
        total_frames=total,
        played=played,
        plc_concealed=plc_concealed,
        network_lost=network_lost,
        late_dropped=late_dropped,
        avg_buffer_depth_ms=round(avg_depth, 2),
        final_rfc3550_jitter_ms=round(estimator.jitter_ms, 2),
        quality=quality,
    )


# ---------------------------------------------------------------------------
# 4. RFC 4733 Binary 4-Byte DTMF telephone-event Encoder / Decoder
# ---------------------------------------------------------------------------

DTMF_DIGIT_TO_CODE: dict[str, int] = {
    "0": 0, "1": 1, "2": 2, "3": 3, "4": 4,
    "5": 5, "6": 6, "7": 7, "8": 8, "9": 9,
    "*": 10, "#": 11, "A": 12, "B": 13, "C": 14, "D": 15,
}
DTMF_CODE_TO_DIGIT: dict[int, str] = {v: k for k, v in DTMF_DIGIT_TO_CODE.items()}


@dataclass(frozen=True)
class DtmfEvent:
    """RFC 4733 Section 2.3 4-byte binary telephone-event payload."""

    event: int      # 0..15 for DTMF 0-9, *, #, A-D
    end: bool       # E bit (bit 7 of byte 1)
    volume: int     # 0..63 dBm0 (bits 5..0 of byte 1)
    duration: int   # 16-bit duration in RTP timestamp units

    @property
    def digit(self) -> str:
        if self.event not in DTMF_CODE_TO_DIGIT:
            raise ValueError(f"Unknown DTMF event code: {self.event}")
        return DTMF_CODE_TO_DIGIT[self.event]

    def pack(self) -> bytes:
        if not (0 <= self.event <= 255):
            raise ValueError("DTMF event code must be 0..255")
        if not (0 <= self.volume <= 63):
            raise ValueError("DTMF volume must be 0..63")
        if not (0 <= self.duration <= 65535):
            raise ValueError("DTMF duration must be 0..65535")
        b1 = ((1 if self.end else 0) << 7) | (self.volume & 0x3F)
        return struct.pack("!BBH", self.event, b1, self.duration)

    @classmethod
    def unpack(cls, payload: bytes) -> "DtmfEvent":
        if len(payload) != 4:
            raise ValueError(f"RFC 4733 event payload must be 4 bytes, got {len(payload)}")
        event, b1, duration = struct.unpack("!BBH", payload)
        end = bool((b1 >> 7) & 0x01)
        volume = b1 & 0x3F
        return cls(event=event, end=end, volume=volume, duration=duration)


def build_dtmf_rtp_packets(
    digit: str,
    start_seq: int,
    event_timestamp: int,
    ssrc: int,
    payload_type: int = 101,
    volume: int = 10,
    duration_ms: int = 120,
    ptime_ms: int = 20,
    rtp_clock_hz: int = 8000,
    redundant_end_packets: int = 3,
) -> list[RtpPacket]:
    """Generate RFC 4733 RTP packets for a single keypad press.

    Notice RFC 4733 invariants:
    - First packet sets RTP Marker bit M=1.
    - All packets of the same keypress share the EXACT same RTP timestamp.
    - Duration increments each 20 ms frame (e.g. 160, 320, ..., 960).
    - The final End packet (E=1) is transmitted 3 times redundantly (RFC 4733 Sec 2.5.1.4)
      so a dropped UDP packet never loses the digit or leaves the key stuck!
    """
    key = digit.upper()
    if key not in DTMF_DIGIT_TO_CODE:
        raise ValueError(f"Unsupported DTMF digit: {digit!r}")
    code = DTMF_DIGIT_TO_CODE[key]
    step = (rtp_clock_hz * ptime_ms) // 1000
    steps = max(1, duration_ms // ptime_ms)
    total_duration = steps * step

    packets: list[RtpPacket] = []
    seq = start_seq
    for idx in range(1, steps):
        ev = DtmfEvent(event=code, end=False, volume=volume, duration=idx * step)
        packets.append(
            RtpPacket(
                payload_type=payload_type,
                sequence_number=seq & 0xFFFF,
                timestamp=event_timestamp & 0xFFFFFFFF,
                ssrc=ssrc,
                marker=(idx == 1),
                payload=ev.pack(),
            )
        )
        seq += 1

    # Emit 3 redundant End (E=1) packets at the final duration
    for rep in range(redundant_end_packets):
        ev = DtmfEvent(event=code, end=True, volume=volume, duration=total_duration)
        packets.append(
            RtpPacket(
                payload_type=payload_type,
                sequence_number=seq & 0xFFFF,
                timestamp=event_timestamp & 0xFFFFFFFF,
                ssrc=ssrc,
                marker=(steps == 1 and rep == 0),
                payload=ev.pack(),
            )
        )
        seq += 1

    return packets


class DtmfReceiver:
    """Stateful RFC 4733 receiver that deduplicates redundant End packets."""

    def __init__(self, telephone_event_pt: int = 101) -> None:
        self.telephone_event_pt = telephone_event_pt
        self._completed_events: set[tuple[int, int]] = set()
        self.decoded_digits: list[str] = []

    def feed(self, pkt: RtpPacket) -> str | None:
        if pkt.payload_type != self.telephone_event_pt:
            return None
        ev = DtmfEvent.unpack(pkt.payload)
        key = (pkt.timestamp, ev.event)
        if ev.end and key not in self._completed_events:
            self._completed_events.add(key)
            digit = ev.digit
            self.decoded_digits.append(digit)
            return digit
        return None
