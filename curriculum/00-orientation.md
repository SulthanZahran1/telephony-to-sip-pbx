# Orientation: how to use this course

Every module in this repository follows one loop:

```text
1. Predict on the diagram  ->  2. Test or build the mechanism  ->  3. Explain it from memory
```

## Networking bridge (`wireguard-to-tailscale`)

If you already studied NAT, UDP vs TCP, control plane vs data plane, and STUN/DERP relays, telephony applies the same packet-networking constraints under new RFC names:

| Networking concept | Telephony equivalent |
|---|---|
| Control plane vs data plane | **SIP** sets up and controls calls; **RTP** carries 20 ms UDP voice packets on separate ports. |
| UDP vs TCP | RTP avoids TCP retries because waiting 200 ms for a lost syllable stalls live speech. |
| NAT router table | NAT rewrites outer IP/UDP headers, not SDP `c=IN IP4` private IPs — fixed by `Via;rport` and Symmetric RTP. |
| Symmetric (EDM) NAT + DERP relay | Raw STUN fails behind Symmetric NAT; **TURN** or **RTPEngine** relays media instead. |
| Tailnet Lock signing | **STIR/SHAKEN PASSporT** signs Caller ID numbers so carriers can verify ownership. |

## Mastery scale (0–5)

- **0 — Unaware:** Have not encountered the mechanism yet.
- **1 — Heard of it:** Recognize the terms (`INVITE`, `RTP`, `B2BUA`), cannot trace the flow.
- **2 — Can follow along:** Can read a call ladder or packet dump with guidance.
- **3 — Can do with help:** Can predict outcomes and finish labs with occasional probing.
- **4 — Independent (target):** Passed 2+ independent checks (prediction, lab verification, and cold recall).
- **5 — Mastery:** Defended devil's-advocate edge cases and can explain the mechanism without notes.

## Spaced review

Logging a verified level schedules the next review in **7 days** (levels `< 4`) or **21 days** (levels `4` and `5`). Missing a cold review lowers the recorded level by 1 until re-verified.
