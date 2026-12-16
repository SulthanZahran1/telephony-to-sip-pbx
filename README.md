# telephony-to-sip-pbx

**From raw voice to your own phone system (SIP PBX).**

Built to be read with zero telecom background assumed. Start with how a microphone turns speech into tiny internet packets, learn how two phones find each other and ring, hit the real-world walls like one-way audio behind a home router, and build a company phone system with hold music, transfers, phone menus, and browser calling.

Everything runs locally with plain JavaScript and Python 3.11+ standard library only — no external packages, no API keys, and no root privileges required.

## Quick start

```bash
# Open the interactive guide and Socratic tutor (http://127.0.0.1:4174)
make serve

# Run site checks, all 6 Python lab tests, and CLI tutor tests
make test

# Run all 6 Python protocol and mini-PBX traces
make all

# Check your 0-5 skill map or start a CLI tutor session
make status
make next
make tutor-dry
```

## Progression

```text
Part 1 · How an internet phone call works
  00  How your voice turns into internet packets
  01  How two phones find each other and ring (SIP)
  02  How your voice stays smooth over a bumpy internet (RTP)

Part 2 · The home router problem
  03  Why calls go one-way behind a home router (NAT)

Part 3 · Building a company phone system (PBX)
  04  Forwarding vs sitting in the middle (Proxy vs B2BUA)
  05  Hold music, call transfers, phone menus, and group calls

Part 4 · Real numbers, browsers, and scale
  06  Calling real phone numbers, web browsers, and AI voice agents
  07  Protecting and scaling a phone system for thousands of calls
```

## Six Python labs (standard library only)

| Lab | Modules | What the code builds | Command |
|---|---|---|---|
| `01-sip-parser-fsm` | 00–01 | Parses real SIP messages, routes replies, and reproduces the 32-second missing-ACK drop | `make lab-01` |
| `02-registrar-digest` | 01, 04 | Phone login server with challenge-response auth (Digest) and multi-device ring lookup | `make lab-02` |
| `03-rtp-jitter-dtmf` | 00, 02 | Packs 12-byte audio packets, smooths bumpy jitter, and decodes keypad button presses | `make lab-03` |
| `04-nat-symmetric-rtp` | 03 | Simulates home vs corporate routers, breaks audio one-way, then fixes it with Symmetric RTP and TURN | `make lab-04` |
| `05-mini-b2bua-pbx` | 04–05 | Working mini office phone system: dialplan, ring groups, hold music, call transfers, 3-way mixing, call logs | `make lab-05` |
| `06-edge-security-scale` | 06–07 | Blocks scanner floods and toll fraud, checks caller ID signatures, drains servers with zero dropped calls | `make lab-06` |

## Credits

- Teaching voice and hands-on lab progression modeled on [`SulthanZahran1/wireguard-to-tailscale`](https://github.com/SulthanZahran1/wireguard-to-tailscale) and [`SulthanZahran1/canonical-ai-curriculum`](https://github.com/SulthanZahran1/canonical-ai-curriculum).
- Visual grammar inspired by [`nicobailon/visual-explainer`](https://github.com/nicobailon/visual-explainer).
- UI and copy polish informed by [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (`@heydamir`), CC BY 4.0.
- Primary RFC and ITU-T sources listed in [curriculum/sources.md](curriculum/sources.md).
