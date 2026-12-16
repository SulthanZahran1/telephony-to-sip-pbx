# telephony-to-sip-pbx

**Eight modules. Eight visual instruments. Six Python PBX labs. One Socratic tutor.**

A primary-source, visual-explainer path from analog copper voice and circuit-switched telephony (PSTN/SS7) through SIP, SDP, RTP, NAT traversal, and B2BUA call control into building and scaling a production SIP PBX.

Every interactive lab runs locally in your browser with plain JavaScript and zero runtime API calls. Every code lab and CLI tutor command runs on Python 3.11+ standard library only, with no root privileges and no external packages required.

## Quick start

```bash
# Serve the Visual-Explainer Socratic site locally (http://127.0.0.1:4174)
make serve

# Run site linter, all 6 Python PBX lab test suites, and tutor tests
make test

# Run all 6 protocol & mini-PBX traces in order
make all

# Check your 0-5 mastery map or start a CLI Socratic tutor session
make status
make next
make tutor-dry
```

## Progression

```text
Act I · Voice & Protocol Foundations
  ├── M0  Copper to Packets         PSTN, Nyquist 8 kHz, G.711 PCM, FXS/FXO, SS7 ISUP -> SIP
  ├── M1  SIP Signaling & FSM       RFC 3261, REGISTER/Digest, INVITE/ACK/BYE, Dialog vs Transaction, 32s drop
  └── M2  SDP, RTP & Voice Quality  RFC 3264, 12B RTP header, RTCP jitter, Jitter Buffer, Codecs, MOS, DTMF

Act II · The Real-World Wall
  └── M3  NAT Traversal & Audio     One-way audio, rport, SIP ALG, Symmetric RTP, STUN/TURN/ICE, RTPEngine

Act III · Building a SIP PBX
  ├── M4  Proxy vs B2BUA Core       Registrar, Location Store, Leg A/B split, RTP Bridge, Dialplan, CDRs
  └── M5  PBX Call Control          183 Early Media & PRACK, Hold/MoH, Blind & Attended REFER, IVR, Mix-Minus

Act IV · Interconnect, Security & Scale
  ├── M6  PSTN Trunks & WebRTC      E.164, SIP Trunks, DIDs, STIR/SHAKEN, WSS RFC 7118, DTLS-SRTP, AI Voice
  └── M7  Hardening & Scaling PBX   SIPVicious/Toll Fraud, TLS/SRTP, SBC, Kamailio + RTPEngine + B2BUA Cluster
```

## The six Python stdlib labs

| Lab | Modules | What you build & trace | Command |
|---|---|---|---|
| `01-sip-parser-fsm` | M0–M1 | RFC 3261 parser, `Via`/`Record-Route`/`Contact` routing, Timer A/B/G/H 32s drop FSM | `make lab-01` |
| `02-registrar-digest` | M1, M4 | SIP Registrar with RFC 2617/7616 MD5 & SHA-256 Digest Auth and multi-contact TTL Location Store | `make lab-02` |
| `03-rtp-jitter-dtmf` | M0, M2 | 12-byte RFC 3550 binary RTP packer, G.711 mu-law companding, jitter estimator, adaptive buffer, RFC 4733 DTMF | `make lab-03` |
| `04-nat-symmetric-rtp` | M3 | EIM vs EDM NAT simulator, one-way audio reproduction, `rport` repair, Symmetric RTP latching, TURN relay | `make lab-04` |
| `05-mini-b2bua-pbx` | M4–M5 | In-memory B2BUA SIP PBX with Dialplan, RTP bridge, Hold/MoH, Blind & Attended `REFER`, Mix-Minus conference, CDRs | `make lab-05` |
| `06-edge-security-scale` | M6–M7 | Edge SBC/Proxy simulator: pike flood limiter, E.164 + STIR/SHAKEN validation, DNS SRV failover, HEP `X-CID` correlation | `make lab-06` |

## HTML Socratic Tutor + CLI Sync

Open `site/index.html` or `site/tutor.html` (via `make serve`) to run:
- **6-question Diagnostic Placement** (zero hints during placement) computing your initial `0–5` skill map
- **Predict-before-reveal visual gates** with branching contradiction probes on wrong answers and devil's-advocate checks on right answers
- **Evidence-gated `0–5` promotions** (requiring 2+ independent checks, including live interactive lab verification) and **7/21-day spaced review**
- **One-click Export/Import** sharing the exact `progress.json` schema with `tutor/tutor.py`, plus a copy-paste AI Tutor Handoff block for live free-text teach-back sessions

## References & Attribution

- Curriculum structure and zero-dependency Socratic CLI inspired by [`SulthanZahran1/canonical-ai-curriculum`](https://github.com/SulthanZahran1/canonical-ai-curriculum) and [`SulthanZahran1/wireguard-to-tailscale`](https://github.com/SulthanZahran1/wireguard-to-tailscale).
- Visual grammar, Paper register typography, steppers, and linked `data-ref` highlighting inspired by [`nicobailon/visual-explainer`](https://github.com/nicobailon/visual-explainer).
- Primary RFC and ITU-T index in [curriculum/sources.md](curriculum/sources.md).
