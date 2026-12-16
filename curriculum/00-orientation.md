# Orientation: How to Use This Telephony & SIP PBX Path

Every concept in this repository follows one loop:

```text
1. Predict on the figure  ->  2. Break or build the mechanism  ->  3. Explain it back cold
```

## Bridge from Networking (`wireguard-to-tailscale`)

If you previously studied NAT, UDP vs TCP, Control Plane vs Data Plane, and STUN/DERP relays, telephony uses the exact same physical constraints under new protocol names:

| Networking Primitive | Telephony / SIP PBX Equivalent |
|---|---|
| Control Plane (Coordination Server) | **SIP** (Registrar, Proxy, B2BUA signaling — never carries audio) |
| Data Plane (WireGuard UDP packets) | **RTP** (50 UDP audio packets/sec — refuses TCP head-of-line blocking) |
| NAT Receptionist + Sticky Notes | **SDP `c=IN IP4` private IP leak** + **`Via;rport`** + **Symmetric RTP** |
| Hard / Symmetric (EDM) NAT | Breaks raw STUN; requires **TURN** or **RTPEngine** media anchoring |
| DERP Relay (TCP/443 fallback) | **TURN Relay** / **RTPEngine** (guaranteed audio path at bandwidth cost) |
| Tailnet Lock Ed25519 Signature | **STIR/SHAKEN PASSporT** (cryptographic JWT proving caller-ID ownership) |

## Evidence-Gated Mastery Scale (0–5)

- **0 — Unaware:** Have not encountered the mechanism yet.
- **1 — Heard of it:** Recognize the terminology (`INVITE`, `RTP`, `B2BUA`), cannot trace it.
- **2 — Can follow along:** Can read a call ladder or packet dump with guidance.
- **3 — Can do with help:** Can predict outcomes and pass interactive labs with occasional probing.
- **4 — Independent (Target):** Passed 2+ independent checks (predict + lab + unprompted recall).
- **5 — Mastery:** Defended adversarial devil's-advocate edge cases and can teach the mechanism clearly without notes.

## Spaced Review Rules

Logging a verified level schedules the next review in **7 days** (for levels `< 4`) or **21 days** (for levels `4` and `5`). Missing a review check drops the recorded level by 1 until re-verified.
