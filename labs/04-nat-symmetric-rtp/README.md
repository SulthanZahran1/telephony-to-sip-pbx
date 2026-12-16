# Lab 04 — NAT Traversal, RFC 3581 `rport`, Symmetric RTP, STUN & TURN Relay

Deterministic NAT router simulation comparing Endpoint-Independent (EIM / Cone) and Endpoint-Dependent (EDM / Symmetric) NAT with TTL pinhole tables, reproducing signaling breaks, classic one-way audio, Symmetric RTP latching, STUN failure under EDM NAT, and TURN/RTPEngine relay recovery.

## Files
- `nat_symmetric_rtp.py` — `NatRouter`, `MediaRelay`, and the five deterministic NAT traversal scenarios `(a)`–`(e)`.
- `cmd/main.py` — Runnable trace displaying each failure mode and its protocol fix.
- `test_lab04_nat.py` — Unit tests verifying all five scenarios plus UDP pinhole TTL expiry and EDM filtering.

## Run
```bash
make lab-04
python3 -m unittest discover -s labs/04-nat-symmetric-rtp -p "test_*.py" -v
```
