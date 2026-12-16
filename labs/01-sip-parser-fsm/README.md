# Lab 01 — RFC 3261 SIP Parser, Routing Solver & 32-Second Drop FSM

Implements an RFC 3261 SIP parser/serializer, transaction vs. dialog key extractors, `Via`/`Record-Route`/`Contact` route solver, and deterministic UDP Timer A/B/G/H state machines using only Python 3.11+ standard library modules.

## Files
- `sip_parser_fsm.py` — Parser, serializer, `Via`/`Record-Route`/`Contact` solver, `InviteClientFsm`, `InviteServerFsm`, and `simulate_32s_call_drop`.
- `cmd/main.py` — Runnable trace demonstrating parsing, routing differences, the 32-second unreachable-`Contact` call drop, its `Record-Route` fix, and Timer A/B timeout.
- `test_lab01_sip_fsm.py` — Unit tests covering compact headers, `Content-Length`, `2xx` vs non-`2xx` `ACK` transactions, loose routing, and exact RFC 3261 retransmission schedules.

## Run
```bash
make lab-01
python3 -m unittest discover -s labs/01-sip-parser-fsm -p "test_*.py" -v
```
