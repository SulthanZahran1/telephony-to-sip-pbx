# Telephony to SIP PBX — 6-question placement diagnostic

Run this placement check before teaching any module. Zero telecom background is assumed — saying *"no idea"* is fine and simply starts that module from scratch.

## Rules

1. Ask one question at a time, in order (`Q1` through `Q6`).
2. Give no hints, explanations, or corrections during the diagnostic. Acknowledge neutrally (*"Noted. Question 2:"*) and move to the next question.
3. If the learner says *"no idea"*, score that module `0` and move on.
4. Cap placement at **Level 2/5** (`0` unaware, `1` heard of it / partial recognition, `2` clear causal explanation). Levels `3–5` are earned later through labs and independent checks.
5. After `Q6`, log each module's starting level with `tutor.py log`, print the ASCII skill map (`python3 tutor/tutor.py status`), and suggest starting on the first module below target (`python3 tutor/tutor.py next`).

---

## Placement questions (easy to hard)

### Q1 — Part 1: How your voice turns into internet packets (`m0-copper-packets`)
> Why do traditional phone lines sample voice at **8,000 Hz** (64 kbps G.711), and why is VoIP audio sent in **20 ms** UDP packets instead of over TCP?

*Placement rubric (private to tutor):*
- `0`: Cannot explain 8 kHz or UDP vs TCP for voice.
- `1`: Mentions G.711 or UDP vaguely without Nyquist or head-of-line blocking reasoning.
- `2`: Ties 8 kHz to Nyquist (`> 2x` the ~3.4 kHz voiceband) and ties UDP/20 ms to avoiding TCP head-of-line retransmission stalls.

### Q2 — Part 1: How two phones find each other and ring (SIP) (`m1-sip-signaling`)
> In a SIP call through a proxy, what distinguishes `Via`, `Record-Route`, and `Contact` — and why does a wrong `Contact` IP often drop the call at **32 seconds** instead of immediately?

*Placement rubric (private to tutor):*
- `0`: Confuses headers or cannot explain the 32-second disconnect.
- `1`: Recognizes `INVITE/200 OK/ACK` and header names, cannot separate response routing from mid-dialog request routing.
- `2`: Separates hop-by-hop response routing (`Via`), proxy mid-dialog pinning (`Record-Route`), and endpoint target (`Contact`), and ties 32 s (`64 * T1`, Timer H) to a missing end-to-end `2xx ACK`.

### Q3 — Part 1: How your voice stays smooth over a bumpy internet (RTP) (`m2-sdp-rtp-quality`)
> Why do keypad tones (DTMF) break when sent as raw audio over compressed codecs like G.729 or low-bitrate Opus, and how does **RFC 4733** solve it?

*Placement rubric (private to tutor):*
- `0`: Unfamiliar with codec distortion of DTMF or RFC 4733.
- `1`: Knows DTMF is sent out-of-band via RTP events without explaining tone distortion or UDP loss handling.
- `2`: Explains vocal-tract codec distortion of dual sine waves and describes RFC 4733 `telephone-event` RTP packets carrying digit, cumulative duration, and redundant End (`E`) packets.

### Q4 — Part 2: Why calls go one-way behind a home router (NAT) (`m3-nat-traversal`)
> A phone behind home NAT calls a cloud PBX. One side hears clear audio while the other hears silence. Which field inside the SIP message caused this, which direction works, and how does **Symmetric RTP** fix it?

*Placement rubric (private to tutor):*
- `0`: Blames SIP ALG or cannot trace SDP media addressing across NAT.
- `1`: Recognizes NAT causes one-way audio and mentions STUN/TURN vaguely.
- `2`: Identifies the private LAN IP in SDP `c=IN IP4`, notes that the PBX hears the caller while return RTP drops, and explains Symmetric RTP latching onto the observed NAT source `ip:port`.

### Q5 — Part 3: Building a company phone system (Proxy vs B2BUA, hold, transfers, menus) (`m4-proxy-vs-b2bua`, `m5-pbx-call-control`)
> Why must a full-featured PBX (IVR, Hold music, Call Recording, Attended Transfer) act as a **B2BUA** rather than a pure **SIP Proxy**?

*Placement rubric (private to tutor):*
- `0`: Cannot contrast Proxy vs B2BUA.
- `1`: Recognizes Asterisk/FreeSWITCH vs Kamailio without explaining Leg A/B dialog splitting or RTP anchoring.
- `2`: Explains independent Leg A and Leg B dialogs (`Call-ID` split) and an anchored RTP bridge enabling local IVR answers, Hold/MoH injection, `REFER` bridge swaps, and media-timeout CDR cleanup.

### Q6 — Part 4: Real numbers, web browsers, AI agents, security, and scale (`m6-pstn-trunks-webrtc`, `m7-security-scale`)
> Why do production VoIP stacks put **Kamailio + RTPEngine** in front of **FreeSWITCH/Asterisk**, and why does WebRTC mandate **DTLS-SRTP** over **SDES-SRTP**?

*Placement rubric (private to tutor):*
- `0`: Cannot explain the edge/core split or SDES vs DTLS-SRTP.
- `1`: Mentions scaling or encryption broadly without separating signaling CPS, kernel media offload, or key exposure in SDP.
- `2`: Explains Kamailio edge routing and security plus kernel `xt_RTPENGINE` media/WebRTC offload in front of stateful B2BUAs, and explains SDES key exposure in hop-by-hop SIP/SDP vs DTLS-SRTP ephemeral media-path keys (PFS).

---

## Recording placement results

After `Q6`, record each module's placed level (`0`, `1`, or `2`) and mark the diagnostic complete:

```bash
python3 tutor/tutor.py log m0-copper-packets <0-2> --evidence "Diagnostic placement" --diagnostic-done
python3 tutor/tutor.py log m1-sip-signaling <0-2> --evidence "Diagnostic placement"
python3 tutor/tutor.py log m2-sdp-rtp-quality <0-2> --evidence "Diagnostic placement"
python3 tutor/tutor.py log m3-nat-traversal <0-2> --evidence "Diagnostic placement"
python3 tutor/tutor.py log m4-proxy-vs-b2bua <0-2> --evidence "Diagnostic placement"
python3 tutor/tutor.py log m5-pbx-call-control <0-2> --evidence "Diagnostic placement"
python3 tutor/tutor.py log m6-pstn-trunks-webrtc <0-2> --evidence "Diagnostic placement"
python3 tutor/tutor.py log m7-security-scale <0-2> --evidence "Diagnostic placement"
python3 tutor/tutor.py status
python3 tutor/tutor.py next
```
