# Lab 03 — Binary RTP, G.711 Companding, Jitter Buffers & RFC 4733 DTMF

Implements binary RFC 3550 RTP packet packing/unpacking, pure-Python ITU-T G.711 mu-law companding, L3 wire bandwidth calculations across `ptime` values, RFC 3550 Section 6.4.1 interarrival jitter estimation, fixed vs. adaptive jitter buffer simulation with ITU-T G.107 E-Model MOS, and 4-byte binary RFC 4733 DTMF event packets.

## Files
- `rtp_jitter_dtmf.py` — `RtpPacket`, `linear16_to_ulaw`/`ulaw_to_linear16`, `calculate_l3_bandwidth`, `RtpJitterEstimator`, `simulate_jitter_buffer`, `compute_e_model_mos`, and `DtmfEvent`/`DtmfReceiver`.
- `cmd/main.py` — Runnable trace demonstrating binary RTP headers, G.711 SNR, L3 wire bitrates, fixed vs. adaptive jitter buffer MOS, and DTMF surviving dropped End packets.
- `test_lab03_rtp.py` — Unit tests covering binary packing, G.711 companding math, exact bandwidth figures, RFC 3550 jitter recurrence, adaptive buffer superiority, and DTMF deduplication.

## Run
```bash
make lab-03
python3 -m unittest discover -s labs/03-rtp-jitter-dtmf -p "test_*.py" -v
```
