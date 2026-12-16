# Primary Sources & Standards Index

Every protocol detail, header behavior, timer value, and packet layout in this curriculum maps back to a primary IETF RFC, ITU-T recommendation, or production softswitch reference.

## Act I — Voice, PSTN, SIP & RTP

- **ITU-T G.711** — *Pulse code modulation (PCM) of voice frequencies* (8 kHz sampling, 8-bit mu-law/A-law companding, 64 kbps DS0).
- **ITU-T Q.850** — *Usage of cause and location in the Digital Subscriber Signalling System No. 1 and the Signalling System No. 7 ISDN user part*.
- **IETF RFC 3398** — *Integrated Services Digital Network (ISDN) User Part (ISUP) to Session Initiation Protocol (SIP) Mapping* (`IAM/ACM/ANM/REL/RLC` ↔ `INVITE/180/200/BYE`).
- **IETF RFC 3326** — *The Reason Header Field for the Session Initiation Protocol (SIP)* (carrying raw Q.850 causes across SIP boundaries).
- **IETF RFC 3261** — *SIP: Session Initiation Protocol* (Sections 8, 10, 12, 16, 17: Registration, Digest Auth, Dialogs, Proxies, Transaction State Machines, Timers `T1=500ms`, `T2=4s`, `Timer A–K`).
- **IETF RFC 3264** — *An Offer/Answer Model with the Session Description Protocol (SDP)*.
- **IETF RFC 3550** — *RTP: A Transport Protocol for Real-Time Applications* (12-byte fixed header, RTCP SR/RR, Section 6.4.1 & Appendix A.8 interarrival jitter estimator).
- **IETF RFC 4733** — *RTP Payload for DTMF Digits, Telephony Tones, and Telephony Signals* (`telephone-event`, replacing RFC 2833).
- **ITU-T G.114** — *One-way transmission time* (150 ms good interactive target, 400 ms upper limit).
- **ITU-T G.107** — *The E-model: a computational model for use in transmission planning* (R-factor → MOS mapping).

## Act II — NAT Traversal

- **IETF RFC 3581** — *An Extension to the Session Initiation Protocol (SIP) for Symmetric Response Routing* (`Via;rport` and `received=`).
- **IETF RFC 5389** — *Session Traversal Utilities for NAT (STUN)*.
- **IETF RFC 5766** — *Traversal Using Relays around NAT (TURN)*.
- **IETF RFC 8445** — *Interactive Connectivity Establishment (ICE)*.

## Act III — Building a SIP PBX & Call Control

- **IETF RFC 7092** — *A Taxonomy of Semantics and Mechanisms for Session Initiation Protocol (SIP) Back-to-Back User Agents (B2BUAs)*.
- **IETF RFC 4028** — *Session Timers in the Session Initiation Protocol (SIP)* (detecting dead calls when `BYE` is never sent).
- **IETF RFC 3262** — *Reliability of Provisional Responses in SIP (`PRACK`)*.
- **IETF RFC 3960** — *Early Media and Ringing Tone Generation in SIP* (`183 Session Progress`).
- **IETF RFC 3515** — *The Session Initiation Protocol (SIP) `REFER` Method* (Blind & Attended Call Transfers).
- **IETF RFC 3891** — *The Session Initiation Protocol (SIP) `Replaces` Header* (Attended transfer dialog replacement).
- **IETF RFC 6337** — *Session Initiation Protocol (SIP) Usage of the Offer/Answer Model* (Hold `a=sendonly`/`a=inactive`).
- **IETF RFC 4235** — *An INVITE-Initiated Dialog Event Package for SIP* (`SUBSCRIBE`/`NOTIFY` BLF).

## Act IV — PSTN Trunks, WebRTC, Security & Scale

- **ITU-T E.164** — *The international public telecommunication numbering plan*.
- **IETF RFC 7118** — *The WebSocket Protocol as a Transport for the Session Initiation Protocol (SIP)* (`WSS`).
- **IETF RFC 4568** — *Session Description Protocol (SDP) Security Descriptions for Media Streams (`SDES`)*.
- **IETF RFC 5763 / RFC 5764** — *Framework for Establishing a Secure Real-time Transport Protocol (SRTP) Security Context Using Datagram Transport Layer Security (`DTLS-SRTP`)*.
- **IETF RFC 8224 / RFC 8225** — *Authenticated Identity Management in SIP (`STIR`) & Personal Assertion Token (`PASSporT` / `SHAKEN`)*.
- **IETF RFC 3263** — *SIP: Locating SIP Servers* (`NAPTR` and `SRV` DNS failover).
- **Open-Source Production Engines:** Kamailio SIP Server, Sipwise RTPEngine (kernel-mode media relay), FreeSWITCH, Asterisk (PJSIP + AudioSocket), LiveKit SIP Gateway, HOMER / HEP3 Capture.
