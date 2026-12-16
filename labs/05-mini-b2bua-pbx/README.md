# Lab 05 — In-Memory Mini B2BUA SIP PBX

Implements a complete deterministic in-memory B2BUA SIP PBX combining independent Leg A/B dialogs with topology hiding, an ordered priority dialplan (`911`, `*97` IVR, `2000` parallel-forking ring group with `CANCEL`, `1XXX`, `+E.164`), an RTP media bridge with MoH injection and dead-media timeout teardown, Hold/Resume, Blind & Attended `REFER` transfers, a 3-party mix-minus audio conference mixer, and an immutable CDR ledger.

## Files
- `mini_b2bua_pbx.py` — `DialplanEngine`, `RtpMediaBridge`, `MixMinusConference`, `MiniB2buaPbx`, and `CdrRecord`.
- `cmd/main.py` — End-to-end PBX demo exercising parallel forking, Hold+MoH, Blind/Attended transfers, RTP timeout cleanup, IVR DTMF, mix-minus mixing, and CDR output.
- `test_lab05_pbx.py` — Unit tests covering all PBX call-control state transitions, zero self-echo mix-minus math, and Q.850/billsec CDR accuracy.

## Run
```bash
make lab-05
python3 -m unittest discover -s labs/05-mini-b2bua-pbx -p "test_*.py" -v
```
