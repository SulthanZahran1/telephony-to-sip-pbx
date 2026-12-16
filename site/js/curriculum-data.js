/* Canonical Curriculum & Socratic Question Bank for telephony-to-sip-pbx
 * Shared across index.html, tutor.html, and all 8 module pages.
 * Zero external API calls; strict maieutic probes on wrong answers and
 * devil's-advocate edge cases for Level 5 mastery.
 */
window.TELEPHONY_CURRICULUM = {
  title: 'Telephony to SIP PBX',
  targetLevel: 4,
  modules: [
    {
      id: 'm0-copper-packets',
      num: '00',
      act: 'Act I · Voice & Protocol Foundations',
      shortTitle: 'Copper to Packets',
      title: 'From Copper Wires to Packets',
      href: 'modules/00-copper-to-packets.html',
      pythonLab: 'labs/03-rtp-jitter-dtmf',
      labCmd: 'make lab-03',
      rfcs: ['ITU-T G.711', 'ITU-T Q.850', 'RFC 3398'],
      summary: 'Why PSTN samples speech at 8 kHz (64 kbps G.711), how FXS/FXO copper loops work, and why SIP mirrors SS7 ISUP call states.',
      labChallenge: 'In the Voice Packetizer instrument, set G.711 PCMU at 10 ms vs 20 ms ptime to observe header overhead jump from 20% to 33.3% (96 kbps wire rate), then verify an 8 kHz Nyquist-safe sample rate.',
      checks: [
        {
          id: 'm0-predict',
          kind: 'predict',
          title: 'Predict: Shrinking ptime from 20 ms to 10 ms',
          prompt: 'A G.711 PCMU stream carries 64 kbps of voice. You lower packetization time (ptime) from 20 ms to 10 ms to shave 10 ms of delay. What happens to packets per second and IPv4/UDP/RTP Layer-3 wire bandwidth?',
          highlightRefs: ['overhead', 'ptime'],
          options: [
            { id: 'a', text: 'Packets/sec stays 50, and wire bandwidth drops from 80 kbps to 72 kbps.' },
            { id: 'b', text: 'Packets/sec doubles to 100 pps, and wire bandwidth jumps from 80 kbps to 96 kbps.' },
            { id: 'c', text: 'Packets/sec doubles to 100 pps, while wire bandwidth stays fixed at 80 kbps.' },
            { id: 'd', text: 'Packets/sec halves to 25 pps, and wire bandwidth doubles to 160 kbps.' }
          ],
          correct: 'b',
          probes: [
            'Not quite. How many bytes of G.711 voice fit inside 10 ms at 8 bytes/ms, and does the 40-byte IPv4 + UDP + RTP header shrink when the payload shrinks?',
            'Count the total bytes per packet at 10 ms: 80 bytes payload + 40 bytes fixed headers = 120 bytes, sent 100 times per second. Multiply 120 × 8 × 100.'
          ],
          reveal: 'At 20 ms you send 50 pps × (160 B payload + 40 B headers) = 80 kbps. At 10 ms you send 100 pps × (80 B + 40 B) = 96 kbps — doubling the fixed 40-byte header tax per second.'
        },
        {
          id: 'm0-recall',
          kind: 'recall',
          title: 'Mechanism: SS7 ISUP to SIP Lifecycle',
          prompt: 'When a traditional PSTN switch bridges into your SIP PBX (RFC 3398), which SS7 ISUP sequence maps directly onto SIP INVITE -> 180 Ringing -> 200 OK -> BYE -> 200 OK?',
          highlightRefs: ['isup-map'],
          options: [
            { id: 'a', text: 'SYN -> SYN-ACK -> ACK -> FIN -> FIN-ACK' },
            { id: 'b', text: 'IAM -> ACM -> ANM -> REL -> RLC' },
            { id: 'c', text: 'SETUP -> ALERT -> CONNECT -> DROP -> DONE' },
            { id: 'd', text: 'OFFER -> RING -> ANSWER -> CANCEL -> ACK' }
          ],
          correct: 'b',
          probes: [
            'Check the PSTN trunk signaling protocol: SS7 ISUP uses three-letter circuit-control messages starting with Initial Address Message.',
            'Initial Address (IAM) invites the trunk, Address Complete (ACM) reports ringing, Answer (ANM) starts billing, and Release / Release Complete (REL/RLC) free the circuit.'
          ],
          reveal: 'RFC 3398 maps SS7 ISUP IAM -> INVITE, ACM -> 180/183, ANM -> 200 OK, REL -> BYE, and RLC -> 200 OK (BYE), carrying Q.850 disconnect causes in the SIP Reason header (RFC 3326).'
        },
        {
          id: 'm0-devil',
          kind: 'adversarial',
          title: 'Devil\'s Advocate (L5): Wiring FXS vs FXO',
          prompt: 'A technician plugs an analog desk phone into an FXO port on a VoIP gateway instead of an FXS port, and plugs a second FXS port straight into the PSTN wall jack. What actually happens in both cases?',
          highlightRefs: ['fxs-fxo'],
          options: [
            { id: 'a', text: 'Both work after auto-negotiating polarity because RJ11 lines are symmetrical.' },
            { id: 'b', text: 'The phone on FXO stays dead (neither side supplies -48V DC or dial tone), and connecting two FXS sources together risks damaging both line cards when ringing voltage fires.' },
            { id: 'c', text: 'The phone rings continuously on FXO, while FXS-to-FXS silently negotiates G.711 A-law.' },
            { id: 'd', text: 'Only DTMF fails; voice audio still passes normally.' }
          ],
          correct: 'b',
          probes: [
            'Think about which side supplies -48V DC battery and ~90V AC ringing voltage: the wall jack (FXS) or the telephone handset (FXO)?',
            'An FXO port expects battery and dial tone from a line, just like a phone. Two FXO devices wait forever with zero voltage; two FXS sources push power into each other.'
          ],
          reveal: 'FXS (Foreign Exchange Subscriber) delivers -48V DC, dial tone, and ringing voltage to a phone. FXO (Foreign Exchange Office) draws loop current like a phone. FXO-to-FXO is dead; FXS-to-FXS drives voltage into another power source.'
        }
      ],
      spacedReview: {
        prompt: 'Unprompted review: Human speech spans ~300 to 3,400 Hz. Why did ITU-T G.711 standardize 8,000 Hz sampling instead of 4,000 Hz, and what breaks if you sample a 3,200 Hz tone at 4,000 Hz?',
        options: [
          { id: 'a', text: 'Nyquist requires > 2x the highest frequency (~6.8 kHz + filter guard band -> 8 kHz); at 4 kHz a 3.2 kHz tone aliases into a distorted 800 Hz artifact.' },
          { id: 'b', text: '8,000 Hz was chosen solely because Ethernet frames are multiples of 8 bytes.' },
          { id: 'c', text: '4,000 Hz works cleanly for speech, but 8,000 Hz doubles audio volume.' }
        ],
        correct: 'a',
        reveal: 'Nyquist requires sampling strictly above 2 * f_max. For a 3.4 kHz voiceband with real-world anti-aliasing roll-off, 8 kHz is the floor; sampling at 4 kHz folds frequencies above 2 kHz back as aliasing distortion.'
      }
    },
    {
      id: 'm1-sip-signaling',
      num: '01',
      act: 'Act I · Voice & Protocol Foundations',
      shortTitle: 'SIP Signaling & FSM',
      title: 'SIP Signaling, Routing Headers & the 32-Second Drop',
      href: 'modules/01-sip-signaling.html',
      pythonLab: 'labs/01-sip-parser-fsm',
      labCmd: 'make lab-01',
      rfcs: ['RFC 3261', 'RFC 2617 / 7616'],
      summary: 'REGISTER Digest auth, Transaction vs Dialog identity, Via vs Record-Route vs Contact, and why missing 2xx ACK drops calls at 32 seconds.',
      labChallenge: 'In the SIP Call Ladder & Timer Simulator, inject a broken Contact IP, observe Timer G retransmissions hit the 32.0 s wall, then restore Contact or Record-Route so ACK completes the dialog.',
      checks: [
        {
          id: 'm1-predict',
          kind: 'predict',
          title: 'Predict: Audio Works, Then Call Drops at 32.0 Seconds',
          prompt: 'Alice calls Bob through a SIP proxy. Bob answers, both hear clear audio, yet at exactly t = 32 seconds Bob sends BYE. Your trace shows Bob retransmitting 200 OK repeatedly and never seeing ACK. Why did 200 OK reach Alice while Alice\'s ACK vanished?',
          highlightRefs: ['contact', 'via', 'ack'],
          options: [
            { id: 'a', text: 'RTP packets clogged UDP port 5060 and drowned out ACK.' },
            { id: 'b', text: '200 OK returned along the Via stack, whereas Alice routed ACK directly to an unreachable IP in Bob\'s Contact header (without a proxy Record-Route).' },
            { id: 'c', text: 'Alice forgot to increment CSeq on the ACK request.' },
            { id: 'd', text: 'SIP Digest Auth expired at 32 seconds because REGISTER TTL was too low.' }
          ],
          correct: 'b',
          probes: [
            'Not quite. Look at which header routed Bob\'s 200 OK back to Alice (the hop-by-hop return stack) versus which header tells Alice where to send the 2xx ACK.',
            'In RFC 3261, responses always follow the Via stack back. An ACK to a 2xx is a brand-new end-to-end request routed to the remote Contact URI (or Record-Route set) — NOT the Via header!'
          ],
          reveal: '200 OK follows Via headers hop-by-hop back to Alice. Alice\'s 2xx ACK is routed to Bob\'s Contact URI (unless a proxy added Record-Route). If Contact holds an unroutable private IP, ACK vanishes and Bob tears down the dialog after Timer H (64 * T1 = 32 s).'
        },
        {
          id: 'm1-recall',
          kind: 'recall',
          title: 'Mechanism: Transaction vs Dialog Identifiers',
          prompt: 'During an active phone call, Alice sends a mid-call re-INVITE to put Bob on hold, and later sends BYE. Which identifiers stay identical across the whole call (Dialog), and which identifier changes for every new request (Transaction)?',
          highlightRefs: ['dialog', 'transaction'],
          options: [
            { id: 'a', text: 'Dialog = Via branch; Transaction = Call-ID + From tag + To tag.' },
            { id: 'b', text: 'Dialog = Call-ID + From tag + To tag; Transaction = top Via branch (z9hG4bK...) + CSeq method.' },
            { id: 'c', text: 'Dialog = Contact IP + UDP port; Transaction = Request-URI.' },
            { id: 'd', text: 'Both Dialog and Transaction are identified solely by CSeq number.' }
          ],
          correct: 'b',
          probes: [
            'Think about scope: a dialog spans INVITE, re-INVITE, and BYE over 20 minutes; a transaction spans one request and its responses over milliseconds.',
            'Which three fields uniquely pair two endpoints in a long-lived session (one shared ID plus two endpoint-generated tags), and which parameter does every sender mint fresh with prefix z9hG4bK?'
          ],
          reveal: 'RFC 3261 identifies a Dialog by (Call-ID, local tag, remote tag) across the whole call, and a Transaction by the top Via branch parameter (starting with magic cookie z9hG4bK) plus CSeq method.'
        },
        {
          id: 'm1-devil',
          kind: 'adversarial',
          title: 'Devil\'s Advocate (L5): Does TCP Eliminate Contact / Record-Route Bugs?',
          prompt: 'A teammate says: "Let\'s switch SIP from UDP to TCP so TCP guarantees packet delivery and we never see the 32-second missing-ACK call drop again." Does TCP fix that failure?',
          highlightRefs: ['contact', 'record-route'],
          options: [
            { id: 'a', text: 'Yes — TCP retransmits the lost ACK automatically until Bob receives it.' },
            { id: 'b', text: 'No — TCP only guarantees delivery along a single hop to the destination IP you chose; if Alice sends ACK to a wrong Contact IP (e.g. 192.168.1.50), TCP SYN hits a dead address and Bob still times out at 32 seconds.' },
            { id: 'c', text: 'Yes — TCP removes the need for ACK messages in SIP altogether.' },
            { id: 'd', text: 'No — SIP RFC 3261 forbids running INVITE over TCP.' }
          ],
          correct: 'b',
          probes: [
            'Wait: when Alice builds the ACK for 200 OK, what IP address does she open a TCP connection to if the proxy omitted Record-Route and Bob advertised a private Contact IP?',
            'Can TCP deliver bytes to an unroutable private IP across the internet? And does Bob\'s UAS still require a SIP-layer ACK to its 200 OK over TCP?'
          ],
          reveal: 'TCP fixes hop-level UDP packet loss (so Timer A/G hop retransmits stop), NOT SIP-layer misrouting. Because 2xx ACK is still end-to-end routed via Contact/Route, an unroutable Contact still fails to deliver ACK and Bob still aborts after 64 * T1 (32 s).'
        }
      ],
      spacedReview: {
        prompt: 'Unprompted review: In RFC 3261 over UDP, why does the INVITE Client Transaction stop Timer A as soon as 100 Trying arrives, even though the phone has not been answered yet?',
        options: [
          { id: 'a', text: '100 Trying proves the next hop received the INVITE and took over downstream reliability, preventing futile hop-by-hop INVITE retransmission storms.' },
          { id: 'b', text: '100 Trying means the callee picked up and RTP audio can start immediately.' },
          { id: 'c', text: '100 Trying closes the SIP dialog and frees port 5060.' }
        ],
        correct: 'a',
        reveal: '100 Trying is a hop-by-hop provisional response that moves the INVITE client transaction from Calling to Proceeding, halting Timer A retransmissions while the callee rings.'
      }
    },
    {
      id: 'm2-sdp-rtp-quality',
      num: '02',
      act: 'Act I · Voice & Protocol Foundations',
      shortTitle: 'SDP, RTP & Voice Quality',
      title: 'SDP Offer/Answer, RTP Streams, Jitter Buffers & DTMF',
      href: 'modules/02-sdp-rtp-quality.html',
      pythonLab: 'labs/03-rtp-jitter-dtmf',
      labCmd: 'make lab-03',
      rfcs: ['RFC 3264', 'RFC 3550', 'RFC 4733', 'ITU-T G.107 / G.114'],
      summary: 'SDP codec negotiation, 12-byte RTP headers, RFC 3550 jitter math, jitter-buffer vs latency trade-offs, MOS/R-factor, and RFC 4733 DTMF.',
      labChallenge: 'In the RTP Jitter & MOS Simulator, set Network Jitter to 35 ms and WAN delay to 45 ms, then tune the Jitter Buffer so packet late-drops stay under 2% AND Mouth-to-Ear delay stays <= 150 ms (MOS >= 3.9).',
      checks: [
        {
          id: 'm2-predict',
          kind: 'predict',
          title: 'Predict: 40 ms Jitter Inside a 20 ms Fixed Jitter Buffer',
          prompt: 'A VoIP call has 0% network packet loss on the wire, 30 ms one-way WAN delay, and bursts of 40 ms network jitter. The receiver uses a tiny 20 ms fixed jitter buffer. What happens to voice quality, and what breaks if you instead crank the buffer to 200 ms?',
          highlightRefs: ['jitter-buf', 'latency-budget'],
          options: [
            { id: 'a', text: 'At 20 ms, audio is pristine because wire loss is 0%; at 200 ms, audio breaks up.' },
            { id: 'b', text: 'At 20 ms, packets delayed by 30-40 ms arrive past their playout deadline and are discarded as effective packet loss (choppy audio); at 200 ms, late drops vanish but total mouth-to-ear latency exceeds 250 ms, causing awkward talk-over.' },
            { id: 'c', text: 'At 20 ms, RTP requests TCP retransmissions; at 200 ms, codec bandwidth doubles.' },
            { id: 'd', text: 'Both 20 ms and 200 ms sound identical because RTCP automatically cancels jitter.' }
          ],
          correct: 'b',
          probes: [
            'Not quite. Even with 0% wire loss, if packet #8 arrives 35 ms late when the playout buffer only holds 20 ms of cushion, can the speaker wait without stalling?',
            'A late packet past the playout deadline is discarded just like a lost packet. Now add 200 ms of buffer onto codec + WAN latency and compare against ITU-T G.114\'s 150 ms interactive ceiling.'
          ],
          reveal: 'A jitter buffer trades latency for smoothness. Too small (< jitter spread) turns jitter into late-arrival discards; too large pushes mouth-to-ear delay past ITU-T G.114\'s 150 ms target into walkie-talkie talk-over.'
        },
        {
          id: 'm2-recall',
          kind: 'recall',
          title: 'Mechanism: RTP Sequence Number vs Timestamp',
          prompt: 'In an active 8 kHz G.711 call using 20 ms frames, packet N has Sequence = 4100 and Timestamp = 32000. After 1 second of silence (DTX/VAD suppressed sending packets), the speaker talks again. What happens to Sequence vs Timestamp on the very next RTP packet?',
          highlightRefs: ['rtp-header'],
          options: [
            { id: 'a', text: 'Sequence jumps by +50 (to 4150), and Timestamp increments by +160.' },
            { id: 'b', text: 'Sequence increments by +1 (to 4101), Timestamp jumps by +8000 (to 40000), and the Marker (M) bit is set to 1.' },
            { id: 'c', text: 'Both Sequence and Timestamp reset to 0 with a new SSRC.' },
            { id: 'd', text: 'Sequence stays 4100 and Timestamp stays 32000.' }
          ],
          correct: 'b',
          probes: [
            'Ask what each field measures: Sequence counts transmitted packets so the receiver detects wire loss; Timestamp marks wall-clock audio sampling instants at 8,000 ticks/sec.',
            'If zero packets were sent during the 1-second pause, should Sequence skip numbers (making the receiver think 50 packets were lost!), or increment by 1 while Timestamp advances by 8,000 samples?'
          ],
          reveal: 'Sequence increments by +1 per sent packet (so DTX silence is not miscounted as packet loss). Timestamp advances by real elapsed sample clock (+8,000 for 1 s at 8 kHz), and Marker (M=1) signals a new talk-spurt so the jitter buffer can re-sync.'
        },
        {
          id: 'm2-devil',
          kind: 'adversarial',
          title: 'Devil\'s Advocate (L5): Surviving UDP Loss in RFC 4733 DTMF',
          prompt: 'We ditched in-band audio DTMF tones because low-bitrate codecs distort dual sine waves, and switched to RFC 4733 (telephone-event inside RTP over UDP). What stops a single dropped UDP packet from erasing a digit or leaving the key stuck down forever?',
          highlightRefs: ['dtmf'],
          options: [
            { id: 'a', text: 'RFC 4733 automatically switches the DTMF packet onto TCP port 5060.' },
            { id: 'b', text: 'Each event shares the same RTP timestamp while updating cumulative duration every 20 ms, and the final packet with the End (E) bit set is transmitted redundantly 3 times.' },
            { id: 'c', text: 'RTCP Receiver Reports ask the sender to re-press the key.' },
            { id: 'd', text: 'Nothing — a single lost RTP packet always drops a DTMF digit.' }
          ],
          correct: 'b',
          probes: [
            'Remember RTP runs over unreliable UDP. When a user presses "5" for 160 ms, does RFC 4733 send just one packet or a stream of updates carrying elapsed duration?',
            'If the very last packet saying "key released" drops on the wire, how does RFC 4733 make sure the receiver still sees the End (E) bit?'
          ],
          reveal: 'RFC 4733 sends continuous 20 ms updates with the same start timestamp and increasing duration, then sends the End (E=1) packet redundantly (typically 3x) so single-packet UDP loss neither drops the digit nor hangs the tone.'
        }
      ],
      spacedReview: {
        prompt: 'Unprompted review: Alice offers SDP codecs `0 8 111` (PCMU, PCMA, Opus) and Bob supports only `18` (G.729) with no transcoder in the path. What SIP response does Bob return?',
        options: [
          { id: 'a', text: '488 Not Acceptable Here (empty codec intersection).' },
          { id: 'b', text: '200 OK with port 0 and silence audio.' },
          { id: 'c', text: '401 Unauthorized.' }
        ],
        correct: 'a',
        reveal: 'When no mutually supported media codec exists in the SDP Offer/Answer (RFC 3264) and no B2BUA transcoder bridges them, the UAS rejects the session with 488 Not Acceptable Here.'
      }
    },
    {
      id: 'm3-nat-traversal',
      num: '03',
      act: 'Act II · The Real-World Wall',
      shortTitle: 'NAT & One-Way Audio',
      title: 'The NAT Wall: One-Way Audio, SIP ALG & ICE/STUN/TURN',
      href: 'modules/03-nat-traversal.html',
      pythonLab: 'labs/04-nat-symmetric-rtp',
      labCmd: 'make lab-04',
      rfcs: ['RFC 3581', 'RFC 5389', 'RFC 5766', 'RFC 8445'],
      summary: 'Why NAT breaks SIP signaling and RTP media independently, why SIP ALG is toxic, Symmetric RTP latching, and ICE/STUN/TURN.',
      labChallenge: 'In the NAT One-Way Audio Debugger, reproduce One-Way Audio (Cone NAT -> Public PBX without Symmetric RTP) AND Symmetric-to-Symmetric No Audio, then repair both cleanly without enabling SIP ALG.',
      checks: [
        {
          id: 'm3-predict',
          kind: 'predict',
          title: 'Predict: Who Hears Whom in Naive NAT-to-Cloud-PBX?',
          prompt: 'Alice\'s phone sits behind home NAT (`192.168.1.50`) and calls a cloud PBX on a public IP (`203.0.113.10`). SIP signaling gets through via rport, but Alice puts `c=IN IP4 192.168.1.50` in her SDP and the PBX does NOT enable Symmetric RTP. Who hears whom?',
          highlightRefs: ['nat-alice', 'sdp-c', 'rtp-a-to-b', 'rtp-b-to-a'],
          options: [
            { id: 'a', text: 'Alice hears the PBX, while the PBX hears dead silence from Alice.' },
            { id: 'b', text: 'The PBX hears Alice clearly, while Alice hears dead silence from the PBX.' },
            { id: 'c', text: 'Both hear each other fine because NAT translates UDP payloads automatically.' },
            { id: 'd', text: 'Neither hears anything because home NAT blocks outbound UDP.' }
          ],
          correct: 'b',
          probes: [
            'Careful — trace BOTH directions separately! First: where does Alice send her RTP packets (look at the PBX\'s public IP in 200 OK SDP)? Does that reach the PBX?',
            'Second: where does the PBX send its return RTP packets when it trusts Alice\'s SDP `c=IN IP4 192.168.1.50`? Can a cloud server route to `192.168.1.50`?'
          ],
          reveal: 'Alice sends RTP outbound to the PBX\'s public IP (`203.0.113.10`), so the PBX hears Alice! The PBX blindly sends return RTP to `192.168.1.50` from Alice\'s SDP, which drops unrouted — leaving Alice with silence until Symmetric RTP or RTPEngine latches onto Alice\'s real NAT source IP:port.'
        },
        {
          id: 'm3-recall',
          kind: 'recall',
          title: 'Mechanism: Why STUN Fails Behind Symmetric (EDM) NAT',
          prompt: 'Just like in WireGuard-to-Tailscale, Alice\'s phone asks a public STUN server "what is my public IP:port?" and puts the STUN answer (`198.51.100.7:41200`) into her SDP. Why does this STILL fail when Alice sits behind a Symmetric (Endpoint-Dependent Mapping) NAT?',
          highlightRefs: ['stun', 'edm-nat'],
          options: [
            { id: 'a', text: 'STUN only returns IPv6 addresses and SIP uses IPv4.' },
            { id: 'b', text: 'A Symmetric NAT allocates a different external port per destination IP:port — so the port mapped for the STUN server is NOT the port the NAT uses when talking to the peer or PBX.' },
            { id: 'c', text: 'STUN encrypts the port number so the remote peer cannot read it.' },
            { id: 'd', text: 'Symmetric NAT blocks all UDP traffic on every port.' }
          ],
          correct: 'b',
          probes: [
            'Recall the "building receptionist" model from WireGuard-to-Tailscale: an EIM (Cone) receptionist reuses one sticky-note port for every destination, whereas an EDM (Symmetric) receptionist assigns a brand-new room number for every distinct destination IP:port.',
            'If the receptionist gave Alice port 41200 for the STUN server, what happens when Bob sends RTP to 41200 from a DIFFERENT IP?'
          ],
          reveal: 'Under Endpoint-Dependent (Symmetric) NAT, the mapping `(local_ip:port -> external_port)` changes for every remote destination IP:port. The STUN-discovered port is valid only for the STUN server; reaching the peer requires a TURN relay or public media anchor (RTPEngine).'
        },
        {
          id: 'm3-devil',
          kind: 'adversarial',
          title: 'Devil\'s Advocate (L5): The Symmetric-RTP Deadlock',
          prompt: 'Symmetric RTP (waiting for the first inbound RTP packet to learn the peer\'s true NAT address) fixes NAT-to-Cloud-PBX calls cleanly. Why does Symmetric RTP deadlock into total silence if BOTH phones behind NAT try to use it directly peer-to-peer without a public relay?',
          highlightRefs: ['sym-rtp', 'turn-relay'],
          options: [
            { id: 'a', text: 'Both phones wait for the other to send the first RTP packet (or send to unroutable private IPs) — neither NAT pinhole ever receives a valid outbound-then-inbound pair, so silence lasts forever.' },
            { id: 'b', text: 'Symmetric RTP doubles the audio volume until both phones mute.' },
            { id: 'c', text: 'RFC 3550 forbids two phones from using the same codec over NAT.' },
            { id: 'd', text: 'It only deadlocks on TCP, never on UDP.' }
          ],
          correct: 'a',
          probes: [
            'Suppose Phone A waits for Phone B\'s first RTP packet before learning where to send, and Phone B simultaneously waits for Phone A\'s first RTP packet — who speaks first, and where can they aim?',
            'Contrast that with a public PBX / RTPEngine: at least ONE side has a fixed public IP that both NAT\'d phones can safely transmit their first packet to.'
          ],
          reveal: 'Symmetric RTP requires at least one publicly addressable anchor (PBX / RTPEngine / TURN) that NAT\'d endpoints can send their first packet toward. Two NAT\'d endpoints waiting on each other deadlock unless coordinated by ICE hole punching or anchored by a public relay.'
        }
      ],
      spacedReview: {
        prompt: 'Unprompted review: Why do VoIP engineers almost universally disable SIP ALG on office routers, especially once SIP over TLS is enabled?',
        options: [
          { id: 'a', text: 'Router SIP ALGs use brittle regex rewrites that corrupt headers/Content-Length, cannot inspect TLS-encrypted SIP anyway, and clash with server-side NAT handling (rport/RTPEngine).' },
          { id: 'b', text: 'SIP ALG increases voice codec sample rate from 8 kHz to 48 kHz.' },
          { id: 'c', text: 'SIP ALG blocks port 443 web browsing.' }
        ],
        correct: 'a',
        reveal: 'Consumer router SIP ALGs frequently corrupt SDP/Contact headers and Content-Length, cannot read TLS/WSS traffic, and interfere with proper rport + ICE/RTPEngine NAT traversal.'
      }
    },
    {
      id: 'm4-proxy-vs-b2bua',
      num: '04',
      act: 'Act III · Building a SIP PBX',
      shortTitle: 'Proxy vs B2BUA Core',
      title: 'Proxy vs B2BUA: Architecting the Core of a SIP PBX',
      href: 'modules/04-proxy-vs-b2bua.html',
      pythonLab: 'labs/05-mini-b2bua-pbx',
      labCmd: 'make lab-05',
      rfcs: ['RFC 3261 §16', 'RFC 7092', 'RFC 4028'],
      summary: 'Why a feature PBX must be a B2BUA splitting Leg A and Leg B, plus Registrar/Location Table, RTP Media Bridge, Dialplan, Forking, and CDRs.',
      labChallenge: 'In the Proxy vs B2BUA & Dialplan Sandbox, switch the call to B2BUA mode, dial ring group `2000` (parallel forking), then test an unanswered vs answered call and inspect the Leg A/B Call-IDs and CDR billsec.',
      checks: [
        {
          id: 'm4-predict',
          kind: 'predict',
          title: 'Predict: Caller Loses Signal Mid-Call Without Sending BYE',
          prompt: 'Alice calls Bob via a VoIP system. Mid-conversation, Alice\'s phone battery dies instantly — no SIP BYE is ever sent. Compare what happens in a pure SIP Proxy (direct RTP) versus a B2BUA with an RTP Media Bridge (and/or RFC 4028 Session Timers).',
          highlightRefs: ['b2bua-legs', 'rtp-bridge', 'cdr'],
          options: [
            { id: 'a', text: 'The pure Proxy immediately sees RTP stop and bills accurately to the second.' },
            { id: 'b', text: 'The pure Proxy never sees media and thinks the call is still active until someone hangs up (ghost call / runaway billing); the B2BUA detects RTP silence timeout on its media bridge (or Session Timer expiry), sends BYE to Bob, and closes the CDR cleanly.' },
            { id: 'c', text: 'UDP automatically sends a FIN packet to the Proxy when Alice\'s phone loses power.' },
            { id: 'd', text: 'Both architectures drop the call in exactly 500 ms via Timer A.' }
          ],
          correct: 'b',
          probes: [
            'Check the data plane in a pure SIP Proxy: do RTP packets flow through the Proxy after 200 OK/ACK?',
            'If no RTP touches the Proxy and Alice never sent BYE, how could a pure Proxy know Alice\'s phone died — versus a B2BUA anchoring the RTP bridge?'
          ],
          reveal: 'A pure SIP Proxy is blind to media; if a phone dies without BYE, it can leave ghost dialogs and broken billing. A B2BUA anchoring RTP detects media timeout (e.g. 30 s zero RTP) or RFC 4028 Session Timer failure, sends BYE to the surviving leg, and seals the CDR.'
        },
        {
          id: 'm4-recall',
          kind: 'recall',
          title: 'Mechanism: Parallel Forking and CANCEL',
          prompt: 'Extension `2000` (Sales Ring Group) forks an incoming call to 3 phones (`1001`, `1002`, `1003`) simultaneously. Phone `1002` picks up first (`200 OK`). What exact SIP method must the PBX immediately send to `1001` and `1003`, and why NOT `BYE`?',
          highlightRefs: ['forking', 'cancel'],
          options: [
            { id: 'a', text: 'Send BYE to 1001 and 1003 because they are already ringing.' },
            { id: 'b', text: 'Send CANCEL to 1001 and 1003 — because CANCEL aborts a pending INVITE that has not yet returned a final 200 OK, whereas BYE terminates an established dialog.' },
            { id: 'c', text: 'Send 486 Busy Here to 1001 and 1003.' },
            { id: 'd', text: 'Send REGISTER with Expires: 0 to silence them.' }
          ],
          correct: 'b',
          probes: [
            'Check the SIP rule for tearing down a call BEFORE 200 OK versus AFTER 200 OK: have 1001 and 1003 confirmed dialogs yet?',
            'Which SIP request cancels a ringing (provisional 180) INVITE transaction using the same Call-ID, CSeq number, and branch?'
          ],
          reveal: 'RFC 3261 uses CANCEL to abort a pending INVITE before a final response arrives (1001 and 1003 reply 200 OK to CANCEL + 487 Request Terminated to INVITE). BYE is used only after a dialog is confirmed with 200 OK.'
        },
        {
          id: 'm4-devil',
          kind: 'adversarial',
          title: 'Devil\'s Advocate (L5): Why Keep a Proxy If B2BUA Can Do Everything?',
          prompt: 'A B2BUA gives you topology hiding, IVR, recording, transcoding, and clean billing. So why do production VoIP systems still deploy a SIP Proxy (like Kamailio) in front of a B2BUA pool instead of pointing all phones directly at one big B2BUA?',
          highlightRefs: ['proxy-vs-b2bua'],
          options: [
            { id: 'a', text: 'Because B2BUAs cannot speak RFC 3261 over UDP.' },
            { id: 'b', text: 'Because a B2BUA maintains heavy per-call dialog and media state (thousands of calls per box), whereas an edge Proxy handles 100k+ CPS, absorbs registration/DoS floods, terminates TLS, and load-balances across stateless/replaceable B2BUA nodes.' },
            { id: 'c', text: 'Because B2BUAs cannot handle Digest Auth.' },
            { id: 'd', text: 'Only for licensing reasons; technically a single B2BUA scales identically.' }
          ],
          correct: 'b',
          probes: [
            'Compare per-call memory/CPU and failure blast radius: what happens when 10,000 phones re-REGISTER every 60 seconds or a single monolithic B2BUA needs a kernel reboot?',
            'Decoupling stateless/lightweight edge routing from stateful media/call apps lets you scale and drain B2BUAs cleanly.'
          ],
          reveal: 'B2BUAs are stateful application/media servers (heavy per call). Fronting them with a lightweight SIP Proxy (Kamailio/OpenSIPS) isolates public attacks, absorbs high-CPS signaling, handles TLS/NAT edge routing, and distributes calls horizontally across B2BUAs.'
        }
      ],
      spacedReview: {
        prompt: 'Unprompted review: In a CDR row, a call rings for 14 seconds, is answered, and lasts 42 seconds of conversation before hangup. What are `duration` and `billsec`?',
        options: [
          { id: 'a', text: 'duration = 56 s (start to end), billsec = 42 s (answer to end).' },
          { id: 'b', text: 'duration = 42 s, billsec = 56 s.' },
          { id: 'c', text: 'Both are 42 s; ring time is never recorded.' }
        ],
        correct: 'a',
        reveal: 'Standard CDR accounting tracks total call lifetime in `duration` (end - start = 56 s) and billable talk time in `billsec` (end - answer = 42 s). Unanswered calls have `answer_time = NULL` and `billsec = 0`.'
      }
    },
    {
      id: 'm5-pbx-call-control',
      num: '05',
      act: 'Act III · Building a SIP PBX',
      shortTitle: 'PBX Call Control',
      title: 'Early Media, Hold, Transfers, IVR & Mix-Minus Conferencing',
      href: 'modules/05-pbx-call-control.html',
      pythonLab: 'labs/05-mini-b2bua-pbx',
      labCmd: 'make lab-05',
      rfcs: ['RFC 3262', 'RFC 3960', 'RFC 3515', 'RFC 3891', 'RFC 6337'],
      summary: '183 Session Progress + PRACK, Hold re-INVITE + Music on Hold, Blind & Attended REFER transfers, IVR/ACD queues, and mix-minus audio mixing.',
      labChallenge: 'In the B2BUA Call-Control State Machine Player, step completely through Attended Transfer (Bridge Swap) and 3-Party Mix-Minus Conference, verifying how Leg B1 connects to Leg B2 and how each participant receives sum-minus-self.',
      checks: [
        {
          id: 'm5-predict',
          kind: 'predict',
          title: 'Predict: Attended Transfer Inside a B2BUA Bridge',
          prompt: 'Alice holds Bob (Call 1: Leg A1 <-> Leg B1), dials Charlie to confirm (Call 2: Leg A2 <-> Leg B2), then clicks "Complete Transfer". Why does the B2BUA PBX NOT need to place a brand-new INVITE to Charlie or Bob?',
          highlightRefs: ['bridge-swap', 'leg-b1', 'leg-b2'],
          options: [
            { id: 'a', text: 'Because Bob and Charlie already know each other\'s private LAN IP addresses.' },
            { id: 'b', text: 'Because both Leg B1 (Bob) and Leg B2 (Charlie) are already active media legs anchored on the PBX bridge — the B2BUA rewires its RTP bridge so Leg B1 <-> Leg B2 directly, resumes Bob from hold, and sends BYE to Alice\'s two legs.' },
            { id: 'c', text: 'Because SIP REFER merges both Call-IDs into one UDP packet automatically.' },
            { id: 'd', text: 'It actually must hang up on both Bob and Charlie and redial them.' }
          ],
          correct: 'b',
          probes: [
            'Look at the PBX RTP Media Bridge right before Alice hits Complete Transfer: is Bob already connected to the PBX? Is Charlie already connected to the PBX?',
            'Since the B2BUA terminates Leg B1 and Leg B2 independently, what happens when the bridge cross-connects B1 directly to B2 and releases A1 and A2?'
          ],
          reveal: 'Because a B2BUA anchors every leg independently, an attended transfer (via REFER with Replaces, RFC 3891) simply unholds Bob, cross-connects Leg B1 <-> Leg B2 inside the media bridge (sending re-INVITE only if codec/display updates are needed), and tears down Alice\'s Leg A1 and A2.'
        },
        {
          id: 'm5-recall',
          kind: 'recall',
          title: 'Mechanism: Modern SIP Hold & Music on Hold',
          prompt: 'When Alice presses Hold on a modern RFC 6337 SIP phone, what SDP direction attribute does her re-INVITE send to the PBX, and what does the PBX do on Leg B toward Bob?',
          highlightRefs: ['hold-sdp', 'moh'],
          options: [
            { id: 'a', text: 'Alice sends `a=sendonly` (or `a=inactive`); the PBX replies `a=recvonly` to Alice, pauses forwarding Alice\'s mic to Leg B, and injects local Music on Hold RTP audio into Leg B.' },
            { id: 'b', text: 'Alice sends `BYE` with `Reason: Hold`, and the PBX redials Bob when she resumes.' },
            { id: 'c', text: 'Alice drops UDP port 5060 and sends RTP packets filled with 0xFF bytes.' },
            { id: 'd', text: 'Alice sends `a=recvonly` so Bob can still hear her office microphone.' }
          ],
          correct: 'a',
          probes: [
            'Check the SDP direction keywords: `sendrecv` is normal two-way audio. When Alice stops listening to Bob (putting him on hold) while keeping RTCP alive, does she offer `sendonly`/`inactive`?',
            'And why doesn\'t Bob hear dead silence when the PBX acts as a B2BUA? Where does the Music on Hold RTP stream come from?'
          ],
          reveal: 'Modern SIP Hold (RFC 6337) sends a re-INVITE with `a=sendonly` (replacing legacy `c=IN IP4 0.0.0.0`, which broke RTCP). The B2BUA answers `a=recvonly` on Leg A, unbridges Alice, and feeds a local Music on Hold RTP stream into Leg B.'
        },
        {
          id: 'm5-devil',
          kind: 'adversarial',
          title: 'Devil\'s Advocate (L5): Why Naive Audio Mixing Ruins Conferences',
          prompt: 'You code a 3-party PBX conference mixer (Alice, Bob, Charlie) by decoding all three G.711 streams to linear PCM, summing `Mix = A + B + C` once, re-encoding it, and broadcasting `Mix` to all three phones. Why do users hang up in 2 seconds?',
          highlightRefs: ['mix-minus'],
          options: [
            { id: 'a', text: 'Summing three 8 kHz streams exceeds UDP\'s 65,535-byte packet limit.' },
            { id: 'b', text: 'Every speaker hears their own voice echoed back 100-200 ms late (and speakerphones re-capture it into a howling feedback loop) — a conference MCU must compute mix-minus: send `B + C` to Alice, `A + C` to Bob, and `A + B` to Charlie.' },
            { id: 'c', text: 'Linear PCM cannot add negative sample values.' },
            { id: 'd', text: 'SIP RFC 3261 forbids more than two RTP streams per server.' }
          ],
          correct: 'b',
          probes: [
            'Trace Alice\'s voice: she speaks -> network + jitter buffer (~120 ms) -> your mixer adds A + B + C -> network back (~120 ms) -> Alice\'s earpiece plays `A` back to Alice 240 ms after she spoke!',
            'What happens to human speech and conference speakerphones when your own voice comes back delayed by 200 ms?'
          ],
          reveal: 'Broadcasting a single sum `A + B + C` echoes every participant\'s own voice back after round-trip delay, causing speech disruption and acoustic howl. Conference MCUs use mix-minus: compute total sum `S`, then output `S - X_i` to each participant `i`.'
        }
      ],
      spacedReview: {
        prompt: 'Unprompted review: Why do telecom carriers enforce strict timeouts or one-way media rules on `183 Session Progress` (Early Media) before `200 OK`?',
        options: [
          { id: 'a', text: 'Because billing starts only on `200 OK` (ANM) — unrestricted bidirectional early media would let attackers hold entire free conversations inside a "ringing" state.' },
          { id: 'b', text: 'Because `183` packets cannot carry SDP.' },
          { id: 'c', text: 'Because `183` disables RFC 4733 DTMF permanently.' }
        ],
        correct: 'a',
        reveal: 'Billing begins at `200 OK` (ISUP ANM). Carriers restrict `183` Early Media (usually downstream-only announcements + short timeout) to prevent toll-bypass fraud where two parties converse for free before answering.'
      }
    },
    {
      id: 'm6-pstn-trunks-webrtc',
      num: '06',
      act: 'Act IV · Interconnect, Security & Scale',
      shortTitle: 'PSTN Trunks & WebRTC',
      title: 'SIP Trunks, E.164, STIR/SHAKEN, WebRTC & Voice AI Bridges',
      href: 'modules/06-pstn-trunks-webrtc.html',
      pythonLab: 'labs/06-edge-security-scale',
      labCmd: 'make lab-06',
      rfcs: ['ITU-T E.164', 'RFC 7118', 'RFC 5764', 'RFC 8224 / 8225'],
      summary: 'Connecting internal PBXs to global PSTN via SIP Trunks, DIDs, STIR/SHAKEN anti-spoofing, WebRTC WSS + DTLS-SRTP translation, and Voice AI SIP gateways.',
      labChallenge: 'In the Edge Protocol Translator, configure a Browser WebRTC Agent calling a PSTN Mobile (+62...) and verify all 4 boundary translations (WSS->TLS, DTLS-SRTP->RTP/SRTP, Opus->G.711, Ext->E.164 + STIR Attestation A).',
      checks: [
        {
          id: 'm6-predict',
          kind: 'predict',
          title: 'Predict: Why WebRTC Forbids SDES-SRTP Even Over TLS/WSS',
          prompt: 'Your SIP signaling from a browser already uses TLS (`wss://`, RFC 7118). Why does WebRTC still forbid sending media keys inside SDP (`a=crypto:`, SDES-SRTP) and mandate DTLS-SRTP (`a=fingerprint:`)?',
          highlightRefs: ['dtls-srtp', 'sdes'],
          options: [
            { id: 'a', text: 'Because JavaScript cannot generate ASCII strings inside SDP.' },
            { id: 'b', text: 'Because with SDES, every intermediate SIP proxy/logger along the TLS hop-by-hop signaling path sees the plaintext SRTP key (and lacks forward secrecy); DTLS-SRTP negotiates ephemeral keys directly over the media path with Perfect Forward Secrecy.' },
            { id: 'c', text: 'Because DTLS-SRTP skips encryption to save browser CPU.' },
            { id: 'd', text: 'Because SDES only works with G.729.' }
          ],
          correct: 'b',
          probes: [
            'Remember TLS on SIP/WSS is hop-by-hop: the WebSocket server, edge proxy, and any SIP logging system decrypt the SIP/SDP text to route it.',
            'If the media decryption key sits inside SDP `a=crypto:`, can any SIP proxy or SIP trace archive decrypt recorded RTP audio later? How does DTLS-SRTP avoid putting the session key in SDP?'
          ],
          reveal: 'SDES puts raw SRTP master keys inside SDP text, exposing media keys to every signaling hop and SIP log with no forward secrecy. DTLS-SRTP puts only a certificate hash (`a=fingerprint`) in SDP and runs an ephemeral Diffie-Hellman DTLS handshake directly on the media path.'
        },
        {
          id: 'm6-recall',
          kind: 'recall',
          title: 'Mechanism: STIR/SHAKEN Attestation Levels (A, B, C)',
          prompt: 'When an originating carrier signs an outbound call\'s `Identity` PASSporT JWT (RFC 8224/8225), what exact proof earns **Attestation A (Full)** versus **Attestation B (Partial)**?',
          highlightRefs: ['stir-shaken'],
          options: [
            { id: 'a', text: 'A = call uses Opus HD audio; B = call uses G.711.' },
            { id: 'b', text: 'A = carrier authenticated the customer AND verified their right to use that exact Caller-ID E.164 number; B = carrier knows the customer, but cannot verify ownership of the presented Caller-ID.' },
            { id: 'c', text: 'A = domestic call; B = international call; C = WebRTC call.' },
            { id: 'd', text: 'A = encrypted SRTP; B = unencrypted RTP.' }
          ],
          correct: 'b',
          probes: [
            'STIR/SHAKEN fights Caller-ID spoofing: think of two separate facts a carrier must prove — (1) who initiated the call on their network, and (2) whether that customer is actually authorized to display that phone number.',
            'If a verified enterprise customer presents a number purchased from a DIFFERENT carrier that your carrier cannot verify, which attestation level must your carrier sign?'
          ],
          reveal: 'Attestation A (Full): carrier knows the customer AND confirms right-to-use the E.164 calling number. Attestation B (Partial): carrier knows the customer, not number ownership. Attestation C (Gateway): carrier only received the call from an external gateway with no customer authentication.'
        },
        {
          id: 'm6-devil',
          kind: 'adversarial',
          title: 'Devil\'s Advocate (L5): Connecting an AI Voice Agent to a SIP Trunk',
          prompt: 'You connect an AI Voice Agent (STT -> LLM -> TTS) to PSTN callers via your SIP PBX. Why can\'t you simply treat the AI turn like an HTTP request-response webhook, and what two telephony mechanisms must your SIP-to-AI bridge preserve?',
          highlightRefs: ['ai-bridge'],
          options: [
            { id: 'a', text: 'AI agents only work on analog FXS ports.' },
            { id: 'b', text: 'You must stream continuous bidirectional 20 ms RTP/PCM frames with low-latency VAD barge-in (flushing queued TTS audio when the caller interrupts), AND keep SIP dialog control alive for DTMF (RFC 4733) and live `REFER`/B2BUA transfer to a human agent.' },
            { id: 'c', text: 'HTTP webhooks cannot send JSON payloads containing phone numbers.' },
            { id: 'd', text: 'SIP trunks automatically pause billing while the LLM thinks.' }
          ],
          correct: 'b',
          probes: [
            'What happens while the AI is speaking a 6-second reply and the human caller says "Wait, stop — transfer me to billing"?',
            'And once the AI decides to escalate to a human agent at extension `1005`, which SIP/B2BUA primitive hands the caller off without dropping the PSTN trunk call?'
          ],
          reveal: 'A Voice AI SIP bridge (e.g., LiveKit SIP, Asterisk AudioSocket, FreeSWITCH ESL) must continuously stream bidirectional 20 ms audio frames with real-time barge-in buffer cancellation AND maintain full B2BUA SIP control for RFC 4733 DTMF capture and seamless warm/blind transfer (`REFER` / bridge swap) to humans.'
        }
      ],
      spacedReview: {
        prompt: 'Unprompted review: A browser running SIP.js connects to your PBX over `wss://pbx.example.com:8089/ws`. Why is an edge translator like RTPEngine required before bridging that call to a legacy desk phone or PSTN SIP trunk?',
        options: [
          { id: 'a', text: 'Legacy SIP phones/trunks typically expect UDP/TLS SIP + RTP/SDES + G.711 without ICE, whereas browsers mandate WSS + ICE + DTLS-SRTP + Opus + RTCP-mux.' },
          { id: 'b', text: 'Browsers cannot send SIP From headers.' },
          { id: 'c', text: 'PSTN trunks only accept WebSockets on port 80.' }
        ],
        correct: 'a',
        reveal: 'WebRTC browsers require WSS, ICE, DTLS-SRTP, RTCP-mux, and Opus; traditional SIP trunks/phones speak UDP/TLS SIP, plain RTP or SDES-SRTP, and G.711. An edge gateway (Kamailio + RTPEngine or FreeSWITCH/SBC) bridges every mismatched layer.'
      }
    },
    {
      id: 'm7-security-scale',
      num: '07',
      act: 'Act IV · Interconnect, Security & Scale',
      shortTitle: 'Security, SBC & Scale',
      title: 'Hardening & Scaling a Production SIP PBX (Kamailio + RTPEngine + B2BUA)',
      href: 'modules/07-security-and-scale.html',
      pythonLab: 'labs/06-edge-security-scale',
      labCmd: 'make lab-06',
      rfcs: ['RFC 3263', 'Kamailio / RTPEngine / HEP3'],
      summary: 'Stopping SIPVicious toll fraud, SBC defense-in-depth, separating Kamailio + kernel RTPEngine + FreeSWITCH/Asterisk pools, HA failover, and HOMER/HEP observability.',
      labChallenge: 'In the Production PBX Capacity & Failure Simulator, trigger a SIPVicious flood AND a B2BUA Node crash at 2,000 concurrent calls — then enable Edge SBC + Rate Limiting + Kernel RTPEngine + Passthrough to bring fraud risk to Low and CPU under 75%.',
      checks: [
        {
          id: 'm7-predict',
          kind: 'predict',
          title: 'Predict: Edge Proxy Restarts for 3 Seconds During 1,200 Active Calls',
          prompt: 'Your architecture uses Kamailio (Edge Proxy) + RTPEngine (Media Relay) + FreeSWITCH (B2BUA Pool). Kamailio crashes and restarts for 3 seconds while 1,200 calls are mid-conversation. What happens to active voice audio during those 3 seconds, and what happens if a user hangs up right then?',
          highlightRefs: ['kamailio', 'rtpengine', 'b2bua-pool'],
          options: [
            { id: 'a', text: 'All 1,200 calls immediately drop audio because every RTP packet passes through Kamailio.' },
            { id: 'b', text: 'Voice audio continues uninterrupted on all 1,200 calls because RTPEngine/B2BUA handle the RTP media plane independently; only signaling events (new INVITEs or BYE) retransmit via SIP timers until Kamailio or the HA standby answers.' },
            { id: 'c', text: 'RTPEngine shuts down automatically whenever Kamailio loses TCP keepalive.' },
            { id: 'd', text: 'Audio switches to plaintext HTTP until Kamailio comes back.' }
          ],
          correct: 'b',
          probes: [
            'Check the plane split: does Kamailio EVER forward RTP audio packets during an active conversation?',
            'If RTPEngine keeps forwarding RTP uninterrupted, what happens to a `BYE` sent during a 3-second proxy hiccup under RFC 3261 UDP retransmission (Timer E: 0.5s, 1s, 2s...)?'
          ],
          reveal: 'Separating signaling (Kamailio) from media (RTPEngine/B2BUA) means brief signaling proxy restarts do NOT cut live voice audio! New calls fail over via DNS SRV/VRRP, and mid-call BYEs retransmit cleanly under RFC 3261 timers until the proxy recovers.'
        },
        {
          id: 'm7-recall',
          kind: 'recall',
          title: 'Mechanism: Stopping $10,000 International Toll Fraud',
          prompt: 'Within 10 minutes of exposing UDP port 5060 on a new cloud PBX, automated `SIPVicious` bots discover extension `1001` has password `1001` and blast 80 simultaneous calls to premium international numbers. Which layered defenses actually stop this class of attack?',
          highlightRefs: ['sbc-sec', 'toll-fraud'],
          options: [
            { id: 'a', text: 'Switching codec from G.711 to Opus stops toll fraud completely.' },
            { id: 'b', text: 'Defense-in-depth: strong random SIP secrets + pike/fail2ban rate limiting at the SBC + outbound dialplan geo-allowlists + per-extension concurrent call caps + carrier spend limits + TLS/IP ACLs.' },
            { id: 'c', text: 'Disabling RTCP Receiver Reports hides the PBX from port scanners.' },
            { id: 'd', text: 'Setting REGISTER Expires to 60 seconds prevents brute-force attacks.' }
          ],
          correct: 'b',
          probes: [
            'Wait: even if one control slips (say one user\'s softphone credential leaks on a laptop), which PBX dialplan and carrier controls cap the financial blast radius?',
            'Think in layers: edge rate limiting (`pike`), credential strength, dialplan geo-restrictions, concurrency caps, and carrier credit limits.'
          ],
          reveal: 'No single switch stops toll fraud. Production PBXs combine strong random credentials, SBC flood rate-limiting (`pike`/fail2ban), TLS + trunk IP ACLs, strict dialplan country allowlists, per-extension channel caps, and hard carrier spend ceilings.'
        },
        {
          id: 'm7-devil',
          kind: 'adversarial',
          title: 'Devil\'s Advocate (L5): Why Kernel RTPEngine CPU Spikes 15x on Transcoding',
          prompt: 'Your RTPEngine node effortlessly relays 2,500 G.711-to-G.711 calls at < 8% CPU thanks to its Linux kernel module (`xt_RTPENGINE`). Then you enable Opus-to-G.711 transcoding for 500 WebRTC callers and CPU pegs at 95%. Why did kernel forwarding stop helping?',
          highlightRefs: ['rtpengine', 'transcode'],
          options: [
            { id: 'a', text: 'Opus packets use TCP instead of UDP.' },
            { id: 'b', text: 'Kernel-space forwarding can only swap IP/UDP headers (and SRTP crypto) without touching codec payloads; transcoding forces every 20 ms packet up into user space to decode Opus PCM, resample 48 kHz -> 8 kHz, and re-encode G.711.' },
            { id: 'c', text: 'The Linux kernel limits UDP ports to 500 concurrent sockets.' },
            { id: 'd', text: 'RTPEngine disables SRTP whenever Opus is used.' }
          ],
          correct: 'b',
          probes: [
            'What does passthrough media relay actually do to an RTP packet? (Rewrite IP/UDP/SRTP headers and forward in kernel space without decoding audio!)',
            'When Caller speaks Opus (48 kHz compressed) and Callee only speaks G.711 (8 kHz PCM), can the kernel forward raw bytes untouched?'
          ],
          reveal: 'In passthrough mode, `xt_RTPENGINE` rewrites IP/UDP headers (and SRTP) directly in Linux kernel space with zero user-space copies. Transcoding forces every 20 ms audio frame into user-space DSP decode -> resample -> encode, raising CPU cost by ~10-20x.'
        }
      ],
      spacedReview: {
        prompt: 'Unprompted review: In a Kamailio + FreeSWITCH deployment monitored by HOMER/HEP, Leg A and Leg B have DIFFERENT `Call-ID` headers. How do engineers see both legs stitched together in one call ladder?',
        options: [
          { id: 'a', text: 'The B2BUA copies Leg A\'s Call-ID into a correlation header (like `X-CID`) on Leg B so HEP/HOMER links both dialogs into one unified trace.' },
          { id: 'b', text: 'HOMER guesses which calls belong together by matching G.711 payload bytes.' },
          { id: 'c', text: 'FreeSWITCH is forced to reuse the exact same Call-ID and From/To tags on both legs.' }
        ],
        correct: 'a',
        reveal: 'Because a B2BUA creates a new Call-ID for Leg B, production stacks inject a correlation header (commonly `X-CID` or `X-Correlation-ID`) holding Leg A\'s Call-ID so HOMER/HEP stitches the full end-to-end ladder.'
      }
    }
  ],

  diagnostic: [
    {
      id: 'diag-1',
      targetModules: ['m0-copper-packets'],
      prompt: 'Traditional phone lines sample speech at 8,000 Hz (64 kbps G.711), and VoIP sends audio in 20 ms UDP packets instead of TCP. Why 8 kHz and why UDP?',
      options: [
        { id: 'a', text: 'Nyquist needs > 2x the ~3.4 kHz voiceband (~8 kHz), and UDP avoids TCP head-of-line retransmission stalls that ruin real-time speech.', credit: 2 },
        { id: 'b', text: 'I recognize G.711 and UDP are used for VoIP, but I am not sure about Nyquist or why TCP stalls voice.', credit: 1 },
        { id: 'c', text: 'TCP is faster for voice, while 8 kHz is an arbitrary legacy baud rate.', credit: 0 },
        { id: 'd', text: 'No idea yet — start me from scratch here.', credit: 0 }
      ]
    },
    {
      id: 'diag-2',
      targetModules: ['m1-sip-signaling'],
      prompt: 'In a SIP call through a proxy, what distinguishes `Via`, `Record-Route`, and `Contact` — and why does a bad `Contact` IP often kill the call at 32 seconds?',
      options: [
        { id: 'a', text: 'Via routes hop-by-hop responses; Record-Route keeps proxies in mid-dialog requests; Contact is the endpoint target. A wrong Contact breaks end-to-end 2xx ACK until Timer H (64*T1 = 32 s) expires.', credit: 2 },
        { id: 'b', text: 'I know SIP uses INVITE/200 OK/ACK and headers like Via and Contact, but I cannot trace why 32 seconds happens.', credit: 1 },
        { id: 'c', text: 'All three headers carry the RTP audio IP address.', credit: 0 },
        { id: 'd', text: 'No idea yet — start me from scratch here.', credit: 0 }
      ]
    },
    {
      id: 'diag-3',
      targetModules: ['m2-sdp-rtp-quality'],
      prompt: 'Why do keypad tones (DTMF) break when sent as raw audio over compressed codecs like G.729 or low-bitrate Opus, and how does RFC 4733 solve it?',
      options: [
        { id: 'a', text: 'Voice codecs model human vocal tracts and distort pure dual sine waves; RFC 4733 sends discrete `telephone-event` digit packets inside RTP with redundant End-bit packets.', credit: 2 },
        { id: 'b', text: 'I know DTMF is sent out-of-band via RTP events (RFC 2833/4733), though I could not explain the packet mechanics.', credit: 1 },
        { id: 'c', text: 'Compressed codecs strip UDP port numbers from keypad presses.', credit: 0 },
        { id: 'd', text: 'No idea yet — start me from scratch here.', credit: 0 }
      ]
    },
    {
      id: 'diag-4',
      targetModules: ['m3-nat-traversal'],
      prompt: 'A phone behind home NAT calls a cloud PBX: the PBX hears the caller, but the caller hears silence. Which field inside SIP caused this, and how does Symmetric RTP fix it?',
      options: [
        { id: 'a', text: 'The phone put its private LAN IP in SDP `c=IN IP4`; Symmetric RTP ignores the private SDP IP and latches return media onto the real NAT source IP:port of the first inbound RTP packet.', credit: 2 },
        { id: 'b', text: 'I understand NAT causes one-way audio and STUN/TURN help, but I have not traced SDP `c=` or Symmetric RTP.', credit: 1 },
        { id: 'c', text: 'Enabling SIP ALG on the router is the standard fix for all NAT and TLS VoIP issues.', credit: 0 },
        { id: 'd', text: 'No idea yet — start me from scratch here.', credit: 0 }
      ]
    },
    {
      id: 'diag-5',
      targetModules: ['m4-proxy-vs-b2bua', 'm5-pbx-call-control'],
      prompt: 'Why must a full-featured PBX (IVR, Hold music, Call Recording, Attended Transfer) act as a B2BUA instead of a pure SIP Proxy?',
      options: [
        { id: 'a', text: 'A B2BUA splits calls into independent Leg A and Leg B dialogs and anchors the RTP bridge, letting it answer locally, inject MoH, swap legs on REFER, mix audio, and detect dead media.', credit: 2 },
        { id: 'b', text: 'I have heard Asterisk/FreeSWITCH are B2BUAs and Kamailio is a proxy, but I cannot explain Leg A/B or REFER bridge swaps.', credit: 1 },
        { id: 'c', text: 'A SIP Proxy cannot route INVITE messages at all.', credit: 0 },
        { id: 'd', text: 'No idea yet — start me from scratch here.', credit: 0 }
      ]
    },
    {
      id: 'diag-6',
      targetModules: ['m6-pstn-trunks-webrtc', 'm7-security-scale'],
      prompt: 'Why do production stacks put Kamailio + RTPEngine in front of FreeSWITCH/Asterisk, and why does WebRTC mandate DTLS-SRTP over SDES-SRTP?',
      options: [
        { id: 'a', text: 'Kamailio handles high-CPS edge routing/security and kernel RTPEngine offloads media/WebRTC bridging while B2BUAs scale behind them; DTLS-SRTP keeps media keys off signaling hops with forward secrecy.', credit: 2 },
        { id: 'b', text: 'I know WebRTC needs encryption and Kamailio helps scale, but I have not designed an SBC or DTLS-SRTP edge.', credit: 1 },
        { id: 'c', text: 'Kamailio transcodes Opus to G.711 inside DNS SRV records.', credit: 0 },
        { id: 'd', text: 'No idea yet — start me from scratch here.', credit: 0 }
      ]
    }
  ],

  finalExam: {
    title: 'Final Mixed Assessment & 2 a.m. Production Incident',
    description: 'Eight fresh module questions plus one integrative multi-layer incident. Pass >= 8/9 (including the 2 a.m. incident) to earn course completion.',
    questions: [
      {
        id: 'exam-m0',
        moduleId: 'm0-copper-packets',
        prompt: '[M0] A PSTN carrier releases a call with Q.850 Cause 17 (User Busy). Under RFC 3398, what SIP response code should the PSTN gateway emit, and which header preserves the exact Q.850 cause?',
        options: [
          { id: 'a', text: '486 Busy Here + `Reason: Q.850;cause=17` (RFC 3326).' },
          { id: 'b', text: '404 Not Found + `Via: Q.850=17`.' },
          { id: 'c', text: '503 Service Unavailable + `Contact: busy`.' }
        ],
        correct: 'a',
        explanation: 'RFC 3398 maps Q.850 Cause 17 -> 486 Busy Here, and RFC 3326 carries the lossless cause in the `Reason` header.'
      },
      {
        id: 'exam-m1',
        moduleId: 'm1-sip-signaling',
        prompt: '[M1] A stateful SIP proxy forwards an INVITE but forgets to insert `Record-Route`. The initial call sets up cleanly. Where does the caller\'s later `BYE` request go?',
        options: [
          { id: 'a', text: 'Straight to the callee\'s `Contact` URI, bypassing the proxy completely.' },
          { id: 'b', text: 'Through the proxy anyway because `Via` stays valid for the whole call.' },
          { id: 'c', text: 'To the Registrar\'s UDP port 5060.' }
        ],
        correct: 'a',
        explanation: '`Via` is transaction-only. Without `Record-Route`, mid-dialog requests (ACK to 2xx, re-INVITE, BYE) bypass the proxy straight to the peer\'s `Contact`.'
      },
      {
        id: 'exam-m2',
        moduleId: 'm2-sdp-rtp-quality',
        prompt: '[M2] On a G.722 call (16 kHz wideband audio), what RTP timestamp increment appears per 20 ms packet due to RFC 3551\'s famous historical quirk?',
        options: [
          { id: 'a', text: '160 ticks (8,000 Hz RTP clock rate kept for backwards compatibility despite 16 kHz audio).' },
          { id: 'b', text: '960 ticks (48,000 Hz clock).' },
          { id: 'c', text: '20 ticks (1 tick per ms).' }
        ],
        correct: 'a',
        explanation: 'RFC 3551 Section 4.5.2 intentionally froze G.722\'s RTP clock rate at 8,000 Hz (160 ticks per 20 ms) even though G.722 samples speech at 16 kHz.'
      },
      {
        id: 'exam-m3',
        moduleId: 'm3-nat-traversal',
        prompt: '[M3] An IP phone behind NAT registers once (`Expires: 3600`), then sits idle for 10 minutes. Outbound calls still work, but inbound calls never ring the phone. What expired?',
        options: [
          { id: 'a', text: 'The router\'s NAT UDP pinhole table entry (typically 30-60 s) closed before the 3600 s re-REGISTER, so inbound INVITEs from the PBX are dropped by the router.' },
          { id: 'b', text: 'The phone\'s G.711 codec license timed out.' },
          { id: 'c', text: 'STUN changed the phone\'s private LAN MAC address.' }
        ],
        correct: 'a',
        explanation: 'Consumer NAT UDP mappings expire in ~30-60 seconds without traffic. Phones keep pinholes open with short re-REGISTER intervals, SIP OPTIONS pings, or RFC 5626 CRLF keepalives.'
      },
      {
        id: 'exam-m4',
        moduleId: 'm4-proxy-vs-b2bua',
        prompt: '[M4] Why does a B2BUA assign a brand-new `Call-ID` and `From` tag on Leg B instead of copying Leg A\'s values?',
        options: [
          { id: 'a', text: 'Because Leg A and Leg B are independent RFC 3261 dialogs — decoupling them hides topology, allows independent re-INVITEs/holds/transfers, and prevents CSeq collisions between endpoints.' },
          { id: 'b', text: 'Because UDP packets reject strings longer than 16 bytes.' },
          { id: 'c', text: 'Only so CDR tables use more disk space.' }
        ],
        correct: 'a',
        explanation: 'Independent dialogs let the B2BUA send mid-call re-INVITEs (Hold/MoH/codec renegotiation) to one side without desynchronizing CSeq or exposing internal topology to the other.'
      },
      {
        id: 'exam-m5',
        moduleId: 'm5-pbx-call-control',
        prompt: '[M5] During a Blind Transfer (`REFER` RFC 3515), how does the transferring phone know whether the target (Charlie) actually answered before hanging up?',
        options: [
          { id: 'a', text: 'The PBX accepts the REFER (`202 Accepted`) and streams implicit subscription `NOTIFY` (`message/sipfrag`) updates (`100 Trying`, `180 Ringing`, `200 OK` or `486 Busy`) back to the transferor.' },
          { id: 'b', text: 'It polls the Registrar with REGISTER every 500 ms.' },
          { id: 'c', text: 'It listens directly to Charlie\'s RTP stream.' }
        ],
        correct: 'a',
        explanation: 'RFC 3515 creates an implicit subscription so the transferee/PBX reports transfer leg progress via `NOTIFY` carrying `message/sipfrag` status lines.'
      },
      {
        id: 'exam-m6',
        moduleId: 'm6-pstn-trunks-webrtc',
        prompt: '[M6] A WebRTC softphone negotiates `DTLS-SRTP + Opus + ICE`. Your PSTN SIP trunk only accepts `UDP SIP + plain RTP + G.711 PCMU` with no ICE. Which edge component translates every mismatched layer?',
        options: [
          { id: 'a', text: 'An SBC / WebRTC-to-SIP gateway (e.g. Kamailio WSS + RTPEngine or FreeSWITCH) terminating WSS, ICE, and DTLS-SRTP while transcoding Opus <-> G.711.' },
          { id: 'b', text: 'A DNS SRV record on the PSTN carrier.' },
          { id: 'c', text: 'The browser automatically falls back to raw UDP port 5060.' }
        ],
        correct: 'a',
        explanation: 'Browsers cannot speak raw UDP SIP or unencrypted RTP; an edge gateway terminates WSS/ICE/DTLS-SRTP and transcodes Opus <-> G.711 toward the PSTN trunk.'
      },
      {
        id: 'exam-m7',
        moduleId: 'm7-security-scale',
        prompt: '[M7] You scale to 3 FreeSWITCH B2BUA nodes behind Kamailio. Node #2 needs a software upgrade with 400 active calls. How do you upgrade with zero dropped calls?',
        options: [
          { id: 'a', text: 'Mark Node #2 draining in Kamailio `dispatcher` so zero NEW INVITEs route to it, let existing calls finish naturally (keeping mid-dialog traffic pinned via Record-Route), then restart once active channels hit 0.' },
          { id: 'b', text: 'Kill Node #2 immediately; Kamailio automatically moves the 400 live RTP bridges to Node #1.' },
          { id: 'c', text: 'Change DNS A records and hope phones reconnect mid-word.' }
        ],
        correct: 'a',
        explanation: 'Graceful drain removes the node from new-call dispatch while preserving mid-dialog routing for active calls until channel count hits zero.'
      },
      {
        id: 'exam-incident',
        moduleId: 'm7-security-scale',
        isCapstone: true,
        prompt: '[2 A.M. INCIDENT CAPSTONE] A WebRTC agent calls a PSTN mobile (+62...) via Kamailio + RTPEngine + FreeSWITCH + SIP Trunk. Symptoms: (1) Mobile hears agent, agent hears silence; (2) Pressing IVR digits fails; (3) Call disconnects at 32.0 s. Which root-cause bundle explains ALL THREE symptoms together?',
        options: [
          { id: 'a', text: '(1) RTPEngine did not strip ICE/DTLS or latch symmetric RTP on the PSTN leg (mobile RTP misrouted/unmatched); (2) RFC 4733 `telephone-event` PT 101 was omitted or transcoded wrong between Opus/G.711; (3) Kamailio omitted `Record-Route` or advertised a private `Contact` IP toward the trunk, dropping 2xx ACK until Timer H (32 s) fired.' },
          { id: 'b', text: 'STIR/SHAKEN Attestation B caused all three symptoms simultaneously.' },
          { id: 'c', text: 'The mobile carrier used 16 kHz G.722 while the browser used TCP port 5061.' }
        ],
        correct: 'a',
        explanation: 'Every symptom maps to a distinct telephony layer: one-way audio = SDP/ICE/DTLS/Symmetric-RTP mismatch on media plane; broken keypad = missing RFC 4733 negotiation; 32.0 s disconnect = unroutable Contact / missing Record-Route losing the end-to-end 2xx ACK (Timer H = 64 * T1).'
      }
    ]
  }
};
