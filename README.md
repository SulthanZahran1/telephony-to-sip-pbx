# telephony-to-sip-pbx

**Eight modules. Eight browser labs. Six Python PBX labs. One Socratic tutor.**

Learn how phone calls work and how to build a SIP PBX — from 8 kHz PCM voice and SIP state machines through NAT traversal, B2BUA call control, WebRTC bridging, and scaling with Kamailio and RTPEngine.

Everything runs locally with plain JavaScript and Python 3.11+ standard library only. No external packages, no API keys, and no root privileges required.

## Quick start

```bash
# Serve the interactive site at http://127.0.0.1:4174
make serve

# Run site checks, all 6 Python lab test suites, and tutor tests
make test

# Run all 6 Python protocol and mini-PBX traces
make all

# Check progress or print a CLI tutor session prompt
make status
make next
make tutor-dry
```

## Modules

```text
Act 1 · Voice and protocol basics
  00  Copper to packets        8 kHz PCM, G.711, FXS/FXO, SS7 ISUP -> SIP
  01  SIP signaling            REGISTER Digest Auth, Via/Record-Route/Contact, 32 s ACK drop
  02  SDP, RTP, and quality    Offer/Answer, 12-byte RTP, jitter buffer, MOS, RFC 4733 DTMF

Act 2 · The NAT wall
  03  NAT and one-way audio    rport, SIP ALG, Symmetric RTP, STUN, TURN, ICE

Act 3 · Building a SIP PBX
  04  Proxy vs B2BUA           Registrar, Leg A/B split, RTP bridge, dialplan, forking, CDRs
  05  PBX call control         183 Early Media, PRACK, Hold/MoH, REFER transfers, mix-minus

Act 4 · Trunks, WebRTC, and scale
  06  SIP trunks and WebRTC    E.164, DIDs, STIR/SHAKEN, WSS, DTLS-SRTP, Voice AI bridges
  07  Security and scale       SIPVicious/toll fraud, SBCs, Kamailio + RTPEngine + B2BUA pool
```

## Python labs

| Lab | Modules | Mechanism | Command |
|---|---|---|---|
| `01-sip-parser-fsm` | 00–01 | RFC 3261 parser, Via/Record-Route/Contact routing, 32 s drop FSM | `make lab-01` |
| `02-registrar-digest` | 01, 04 | 401 Digest Auth (MD5/SHA-256) and multi-contact TTL location store | `make lab-02` |
| `03-rtp-jitter-dtmf` | 00, 02 | 12-byte binary RTP, G.711 mu-law, jitter estimator, adaptive buffer, RFC 4733 DTMF | `make lab-03` |
| `04-nat-symmetric-rtp` | 03 | Cone vs Symmetric NAT, one-way audio, `rport`, Symmetric RTP latch, TURN | `make lab-04` |
| `05-mini-b2bua-pbx` | 04–05 | In-memory B2BUA PBX: dialplan, RTP bridge, hold/MoH, REFER transfers, mix-minus, CDRs | `make lab-05` |
| `06-edge-security-scale` | 06–07 | Flood limiter, E.164 + STIR/SHAKEN check, DNS SRV failover, graceful drain, HEP traces | `make lab-06` |

## Credits

- Curriculum and CLI tutor structure adapted from [`SulthanZahran1/canonical-ai-curriculum`](https://github.com/SulthanZahran1/canonical-ai-curriculum) and [`SulthanZahran1/wireguard-to-tailscale`](https://github.com/SulthanZahran1/wireguard-to-tailscale).
- Visual grammar inspired by [`nicobailon/visual-explainer`](https://github.com/nicobailon/visual-explainer).
- Design and copy audit: [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (`@heydamir`), CC BY 4.0.
- Primary RFC and ITU-T sources listed in [curriculum/sources.md](curriculum/sources.md).
