# Telephony to SIP PBX — 6-Question Placement Diagnostic

Run this placement check BEFORE teaching any module.

## Rules for the Tutor
1. Ask **one question at a time**, in order (`Q1` through `Q6`).
2. Give **zero hints, zero explanations, and zero corrections** while the diagnostic is running. Acknowledge receipt neutrally (*"Noted. Question 2:"*) and move straight to the next question.
3. If the learner says *"no idea"*, mark that scope `0` and move on immediately.
4. Cap diagnostic placement strictly at **Level 2/5** (`0` unaware, `1` heard of it / partial recognition, `2` clear causal explanation). Levels `3–5` must be earned later through live labs and independent checks.
5. After `Q6`, log each module's starting level with `tutor.py log`, print the initial ASCII skill map (`python3 tutor/tutor.py status`), and propose starting at the lowest-numbered module below target level (`python3 tutor/tutor.py next`).

---

## Placement Questions (Easy -> Hard)

### Q1 — Act I: Copper, Voice & Packetization (`m0-copper-packets`)
> Why do traditional phone lines sample voice at **8,000 Hz** (producing 64 kbps G.711), and why is VoIP audio chopped into **20 ms** UDP packets instead of streamed over TCP?

*Placement rubric (private to tutor):*
- `0`: Cannot explain 8 kHz or UDP vs TCP for voice.
- `1`: Mentions G.711 or UDP vaguely without Nyquist or head-of-line delay reasoning.
- `2`: Correctly ties 8 kHz to Nyquist (`> 2x` the ~3.4 kHz voiceband) AND ties UDP/20 ms to avoiding TCP head-of-line retransmission stalls in real-time speech.

### Q2 — Act I: SIP Signaling & Transaction FSM (`m1-sip-signaling`)
> In a SIP call through a proxy, what is the difference between `Via`, `Record-Route`, and `Contact` — and why does a broken `Contact` IP often kill the call at **32 seconds** instead of immediately?

*Placement rubric (private to tutor):*
- `0`: Confuses headers or cannot explain the 32-second disconnect.
- `1`: Recognizes `INVITE/200 OK/ACK` and header names, cannot separate response routing from mid-dialog request routing.
- `2`: Separates hop-by-hop response routing (`Via`), proxy mid-dialog pinning (`Record-Route`), and endpoint target (`Contact`), and ties 32 s (`64 * T1`, Timer H) to missing end-to-end `2xx ACK`.

### Q3 — Act I: SDP, RTP & DTMF (`m2-sdp-rtp-quality`)
> Why can't you reliably send keypad button presses (DTMF) as normal audio tones over a compressed codec like G.729 or low-bitrate Opus, and how does **RFC 4733** solve it?

*Placement rubric (private to tutor):*
- `0`: Unfamiliar with codec distortion of DTMF or RFC 4733.
- `1`: Knows DTMF is sent out-of-band / via RTP events without explaining why tones distort or how packets survive UDP loss.
- `2`: Explains vocal-tract codec distortion of dual sine waves and describes RFC 4733 `telephone-event` RTP packets carrying digit, cumulative duration, and redundant End (`E`) packets.

### Q4 — Act II: The NAT Wall (`m3-nat-traversal`)
> A phone behind home NAT calls a cloud PBX. One side hears crystal-clear audio while the other hears total silence. Which exact field inside the SIP message caused this, which direction works first, and how does **Symmetric RTP** fix it?

*Placement rubric (private to tutor):*
- `0`: Blames SIP ALG or cannot trace SDP media addressing across NAT.
- `1`: Recognizes NAT causes one-way audio and mentions STUN/TURN vaguely.
- `2`: Identifies private LAN IP in SDP `c=IN IP4`, traces that the PBX hears the caller while return RTP drops, and explains Symmetric RTP latching onto the real observed NAT source `ip:port`.

### Q5 — Act III: Building a SIP PBX (`m4-proxy-vs-b2bua`, `m5-pbx-call-control`)
> Why must a feature-rich PBX (with IVR, Hold music, Call Recording, and Attended Transfer) act as a **B2BUA** rather than a pure **SIP Proxy**?

*Placement rubric (private to tutor):*
- `0`: Cannot contrast Proxy vs B2BUA.
- `1`: Recognizes Asterisk/FreeSWITCH vs Kamailio without explaining Leg A/B dialog splitting or RTP anchoring.
- `2`: Explains independent Leg A / Leg B dialogs (`Call-ID` split) and anchored RTP bridge enabling local IVR answers, Hold/MoH injection, `REFER` bridge swaps, and media-timeout CDR cleanup.

### Q6 — Act IV: PSTN, WebRTC, Security & Scale (`m6-pstn-trunks-webrtc`, `m7-security-scale`)
> Why do production VoIP platforms put **Kamailio + RTPEngine** in front of **FreeSWITCH/Asterisk**, and why does WebRTC forbid **SDES-SRTP** in favor of **DTLS-SRTP**?

*Placement rubric (private to tutor):*
- `0`: Cannot explain the edge/core split or SDES vs DTLS-SRTP.
- `1`: Mentions scaling or encryption broadly without separating signaling CPS, kernel media offload, or key exposure in SDP.
- `2`: Explains Kamailio edge routing/security + kernel `xt_RTPENGINE` media/WebRTC offload in front of stateful B2BUAs, AND explains SDES key exposure in hop-by-hop SIP/SDP vs DTLS-SRTP media-path ephemeral keys (PFS).

---

## Recording Placement Results

After finishing all 6 questions, record each module's placed level (`0`, `1`, or `2`) and mark the diagnostic done:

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
