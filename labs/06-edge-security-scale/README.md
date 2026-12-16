# Lab 06 — Edge SBC Hardening, STIR/SHAKEN, DNS SRV, Graceful Drain & HEP3

Implements production-grade SIP edge security and scaling primitives: a Kamailio-style `pike` flood limiter, outbound toll-fraud geo/concurrency guard, E.164 normalization and STIR/SHAKEN PASSporT verification, RFC 3263 DNS SRV priority/weight resolution, zero-drop B2BUA `dispatcher` graceful drain, and HEP3 `X-CID` cross-leg call trace correlation.

## Files
- `edge_security_scale.py` — `PikeRateLimiter`, `TollFraudGuard`, `normalize_e164`, `sign_passport_token`/`verify_stir_shaken`, `resolve_dns_srv`, `DispatcherPool`, and `HepCollector`.
- `cmd/main.py` — Runnable trace demonstrating flood mitigation, toll-fraud rejection, STIR/SHAKEN policy checks, SRV failover, graceful node drain, and unified HEP traces.
- `test_lab06_scale.py` — Unit tests covering every security, failover, drain, and correlation invariant.

## Run
```bash
make lab-06
python3 -m unittest discover -s labs/06-edge-security-scale -p "test_*.py" -v
```
