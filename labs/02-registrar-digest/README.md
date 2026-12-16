# Lab 02 — SIP Registrar, Digest Authentication & TTL Location Store

Implements RFC 2617 (`MD5`) and RFC 7616 (`SHA-256`) HTTP Digest authentication with `qop=auth`, `nc` anti-replay tracking, and `stale=true` nonce renewal, paired with a multi-contact TTL SIP Registrar supporting parallel forking lookups, `423 Interval Too Brief`, and `Expires: 0` / `Contact: *` deregistration.

## Files
- `registrar_digest.py` — Digest math (`HA1`/`HA2`/response), `DigestAuthenticator`, `LocationStore`, and `SipRegistrar`.
- `cmd/main.py` — End-to-end trace covering `REGISTER -> 401 -> 200 OK`, replay defense, multi-device parallel forking, stale nonce renewal, and TTL expiry.
- `test_lab02_registrar.py` — Unit tests including the RFC 2617 Section 3.5 reference vector, `SHA-256` auth, replay blocking, stale nonces, `q`-value waves, and wildcard deregistration.

## Run
```bash
make lab-02
python3 -m unittest discover -s labs/02-registrar-digest -p "test_*.py" -v
```
