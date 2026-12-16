# Orientation: how to use this course

Zero telecom background is assumed. You start with how a microphone turns speech into tiny internet packets, learn how two phones find each other and ring, hit real-world walls like one-way audio behind a home router, and build a company phone system (SIP PBX) with hold music, transfers, phone menus, and browser calling.

Every module follows the same three-step loop:

```text
1. Predict on the diagram  ->  2. Test or build the mechanism  ->  3. Explain it from memory
```

## Course progression (4 parts, 8 modules)

### Part 1 · How an internet phone call works
- **00 — How your voice turns into internet packets:** Old phone lines vs internet packets, why speech is sliced 8,000 times a second, and how every phone call follows the same 5 steps.
- **01 — How two phones find each other and ring (SIP):** Logging into a phone server, ringing a friend, the three routing headers that trip everyone up, and why one wrong address drops calls at 32 seconds.
- **02 — How your voice stays smooth over a bumpy internet (RTP):** Agreeing on an audio format (SDP), sending 50 voice packets per second, smoothing bumpy timing with a jitter buffer, and sending keypad presses.

### Part 2 · The home router problem
- **03 — Why calls go one-way behind a home router (NAT):** Why one side hears fine while the other hears silence, why router "SIP helpers" break things, and how Symmetric RTP, STUN, TURN, and ICE fix it.

### Part 3 · Building a company phone system (PBX)
- **04 — Forwarding vs sitting in the middle (Proxy vs B2BUA):** Why a real phone system splits every call into two separate legs, plus how dialplans, ring groups, audio bridges, and call logs fit together.
- **05 — Hold music, call transfers, phone menus, and group calls:** How a PBX puts callers on hold music, hands calls to a teammate without hanging up, runs "Press 1" menus, and mixes 3-way calls without echo.

### Part 4 · Real numbers, browsers, and scale
- **06 — Calling real phone numbers, web browsers, and AI voice agents:** Connecting your PBX to phone carriers (SIP trunks), proving caller ID is real, bridging browser WebRTC calls, and wiring live audio to AI agents.
- **07 — Protecting and scaling a phone system for thousands of calls:** Stopping spam bots and toll fraud, upgrading servers without dropping live calls, and splitting work across Kamailio, RTPEngine, and FreeSWITCH/Asterisk.

## Networking bridge (`wireguard-to-tailscale`)

Already read `wireguard-to-tailscale`? Half of VoIP solves the same networking problems under older telecom names (and if you have not read it, every module explains routers, UDP, and relays from scratch):

| Everyday idea (WireGuard -> Tailscale) | Telephony equivalent | Modules |
|---|---|---|
| Central phonebook vs direct data pipe | **SIP** sets up and controls calls; **RTP** carries 50 small UDP voice packets per second on separate ports. | 01, 02 |
| Postcards (UDP) vs phone calls (TCP) | Live voice uses **UDP** because waiting to resend one lost syllable stalls the whole conversation. | 00, 02 |
| Router receptionist & sticky notes (NAT) | Routers rewrite outer IP/UDP headers, not the private LAN IP inside SDP `c=IN IP4` — causing one-way audio until `Via;rport` and **Symmetric RTP** fix it. | 03 |
| Strict NAT + DERP relay server | Raw **STUN** fails behind strict (Symmetric) NAT; **TURN** or **RTPEngine** relays audio instead. | 03 |
| Tailnet Lock wax seal (signatures) | **STIR/SHAKEN** signs caller ID numbers so carriers can verify who owns the number. | 06 |

## Mastery scale (0–5)

- **0 — Unaware:** Have not encountered the mechanism yet.
- **1 — Heard of it:** Recognize the terms (`INVITE`, `RTP`, `B2BUA`), cannot trace the flow.
- **2 — Can follow along:** Can read a call ladder or packet dump with guidance (diagnostic cap).
- **3 — Can do with help:** Can predict outcomes and finish labs with occasional probing.
- **4 — Independent (target):** Passed 2+ independent checks (prediction, lab verification, and cold recall).
- **5 — Mastery:** Defended devil's-advocate edge cases and can explain the mechanism without notes.

## Spaced review

Logging a verified level schedules the next review in **7 days** (levels `< 4`) or **21 days** (levels `4` and `5`). Missing a cold review lowers the recorded level by 1 until re-verified.
