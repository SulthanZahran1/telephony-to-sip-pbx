/* Module 05 Interactive Lab: 5-Scenario Office Phone Feature Player
 * Scenarios:
 *  1. Pre-answer audio (183 Early Media + PRACK, RFC 3262 / 3960)
 *  2. Hold + Music on Hold (RFC 6337)
 *  3. Blind Transfer (REFER RFC 3515)
 *  4. Attended / Warm Transfer (Bridge Swap + Replaces RFC 3891)
 *  5. 3-Party Mix-Minus Conference (O_i = S - X_i)
 * Verifies lab pass once learner reaches final step on both Attended Transfer and 3-Party Mix-Minus.
 */
(() => {
  const MODULE_ID = 'm5-pbx-call-control';

  const SCENARIOS = {
    'early-media': {
      title: 'Pre-answer audio (183 early media + PRACK)',
      steps: [
        {
          caption: 'Step 1: Alice dials a real phone number through the PBX, advertising Supported: 100rel (reliable pre-answer receipts) so the carrier can send early audio safely over UDP.',
          legs: 'Leg A + Leg B (dialing)',
          legsSub: 'Waiting for reply',
          bridge: 'Reserved (idle)',
          bridgeSub: 'Waiting for audio setup',
          sdp: 'Offer: G.711 + keypad',
          sdpSub: 'Supported: 100rel',
          billing: 'Unbilled (0 s)',
          billingSub: 'Not answered yet',
          trace: 'Alice -> B2BUA: INVITE sip:+14155550199@pbx.local\n  Supported: 100rel  // Supports PRACK receipts for 1xx messages\n  SDP offer: c=10.0.1.15 m=audio 16400 PCMU\nB2BUA -> Carrier: INVITE (Leg B, Supported: 100rel)',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'Dials outside number', state: 'key' },
            topRight: { name: 'Phone carrier', sub: 'Call request received', state: 'normal' },
            botRight: { name: 'Billing clock', sub: 'Paused (not answered)', state: 'dashed' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'INVITE (100rel)', kind: 'hot' }, { from: 'C', to: 'TR', label: 'INVITE Leg B', kind: 'info' }],
          bridgeLabel: 'Waiting for carrier audio setup',
          bridgeActive: 'none'
        },
        {
          caption: 'Step 2: Before anyone picks up, the carrier replies 183 Session Progress (Require: 100rel, RSeq: 1 — sequence #1) with audio details so it can play a network message.',
          legs: 'Leg A + Leg B (early)',
          legsSub: 'Pre-answer audio open',
          bridge: 'Carrier → Alice',
          bridgeSub: 'One-way message',
          sdp: '183 SDP (a=sendonly)',
          sdpSub: 'Require: 100rel, RSeq: 1',
          billing: 'Unbilled (0 s)',
          billingSub: 'No 200 OK answer yet',
          trace: 'Carrier -> B2BUA: 183 Session Progress\n  Require: 100rel | RSeq: 1\n  SDP answer: c=192.0.2.50 m=audio 42100 a=sendonly\nB2BUA -> Alice: 183 Session Progress (RSeq: 1, SDP :30000)',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'Gets 183 + audio setup', state: 'normal' },
            topRight: { name: 'Phone carrier', sub: '183 RSeq: 1 + SDP', state: 'key' },
            botRight: { name: 'Billing clock', sub: 'Still 0 s (unbilled)', state: 'dashed' }
          },
          arrows: [{ from: 'TR', to: 'C', label: '183 (RSeq 1)', kind: 'hot' }, { from: 'C', to: 'L', label: '183 pre-answer', kind: 'hot' }],
          bridgeLabel: 'Pre-answer ready (needs PRACK)',
          bridgeActive: 'early'
        },
        {
          caption: 'Step 3: Alice sends back PRACK with RAck: 1 1 INVITE (confirming RSeq 1 for CSeq 1 INVITE) so the carrier knows the UDP 183 arrived, and listens to the one-way announcement while upstream audio stays blocked.',
          legs: 'Leg A + Leg B (early)',
          legsSub: 'PRACK confirmed',
          bridge: 'Carrier → Alice',
          bridgeSub: 'One-way announcement',
          sdp: 'RAck: 1 1 INVITE',
          sdpSub: '183 delivery confirmed',
          billing: 'Unbilled (capped)',
          billingSub: 'Blocks free 2-way talk',
          trace: 'Alice -> B2BUA: PRACK (RAck: 1 1 INVITE) -> 200 OK (PRACK)\nB2BUA -> Carrier: PRACK -> 200 OK (PRACK)\nRTP [one-way]: Carrier "Please wait while we connect you..." -> Bridge -> Alice',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'Hears network message', state: 'ok' },
            topRight: { name: 'Phone carrier', sub: 'Streams 1-way audio', state: 'ok' },
            botRight: { name: 'Fraud guard', sub: 'Blocks caller mic pre-answer', state: 'normal' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'PRACK (RAck 1)', kind: 'info' }, { from: 'TR', to: 'C', label: '1-way audio', kind: 'ok' }, { from: 'C', to: 'L', label: 'Audio → Alice', kind: 'ok' }],
          bridgeLabel: 'One-way audio (blocks free calls)',
          bridgeActive: 'early-rtp'
        },
        {
          caption: 'Step 4: The person picks up (200 OK — call answered). The bridge opens two-way voice (a=sendrecv) and the call log starts counting billable seconds.',
          legs: 'Leg A + Leg B (live)',
          legsSub: 'Full call connected',
          bridge: 'A ↔ B (two-way)',
          bridgeSub: ':30000 ↔ :30002',
          sdp: 'a=sendrecv',
          sdpSub: 'Two-way voice active',
          billing: 'Billing started',
          billingSub: 'answer_time recorded',
          trace: 'Carrier -> B2BUA: 200 OK (INVITE) -> ACK\nB2BUA -> Alice: 200 OK (INVITE) -> ACK\nCDR: answer_time = NOW() | Bridge: two-way voice A <-> B',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'Two-way conversation', state: 'ok' },
            topRight: { name: 'Phone carrier', sub: '200 OK (answered)', state: 'ok' },
            botRight: { name: 'Billing clock', sub: 'billsec ticking', state: 'ok' }
          },
          arrows: [{ from: 'TR', to: 'C', label: '200 OK answer', kind: 'ok' }, { from: 'C', to: 'L', label: '200 OK → ACK', kind: 'ok' }],
          bridgeLabel: 'Two-way bridged: Leg A ↔ Leg B',
          bridgeActive: 'ab'
        }
      ]
    },

    'hold-moh': {
      title: 'Hold + elevator music (RFC 6337)',
      steps: [
        {
          caption: 'Step 1: Alice and Bob are talking normally through the PBX audio bridge with both sides set to two-way audio (a=sendrecv).',
          legs: 'Leg A + Leg B',
          legsSub: 'Live 2-way call',
          bridge: 'A ↔ B',
          bridgeSub: ':30000 ↔ :30002',
          sdp: 'a=sendrecv',
          sdpSub: 'Both sides speaking',
          billing: 'Live talk',
          billingSub: 'Call timer running',
          trace: 'Leg A (Alice): sendrecv on :30000\nLeg B (Bob):   sendrecv on :30002\nBridge table:  slot[A] <-> slot[B]',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'a=sendrecv', state: 'ok' },
            topRight: { name: 'Bob (1002)', sub: 'a=sendrecv', state: 'ok' },
            botRight: { name: 'Hold music player', sub: 'Standby (idle)', state: 'dashed' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'Voice A', kind: 'ok' }, { from: 'C', to: 'TR', label: 'Voice B', kind: 'ok' }],
          bridgeLabel: 'Connected: Leg A ↔ Leg B',
          bridgeActive: 'ab'
        },
        {
          caption: 'Step 2: Alice presses Hold. Her phone sends a mid-call update (re-INVITE with a=sendonly) while keeping her real IP and port so keepalives never break.',
          legs: 'Leg A (hold) + Leg B',
          legsSub: 'Hold requested',
          bridge: 'Switching...',
          bridgeSub: 'Loading hold music',
          sdp: 'Offer: a=sendonly',
          sdpSub: 'RFC 6337 clean hold',
          billing: 'Held (line open)',
          billingSub: 'Call stays connected',
          trace: 'Alice -> B2BUA: re-INVITE (CSeq: 2 INVITE)\n  c=IN IP4 10.0.1.15\n  m=audio 16400 RTP/AVP 0 101  // Port 16400, G.711 (0) + keypad (101)\n  a=sendonly',
          nodes: {
            left: { name: 'Alice (1001)', sub: 're-INVITE a=sendonly', state: 'key' },
            topRight: { name: 'Bob (1002)', sub: 'Still connected', state: 'normal' },
            botRight: { name: 'Hold music player', sub: 'Loading moh.wav', state: 'key' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'Hold: sendonly', kind: 'hot' }],
          bridgeLabel: 'Unplugging Alice from Bob',
          bridgeActive: 'switching'
        },
        {
          caption: 'Step 3: The PBX replies 200 OK (a=recvonly) to Alice, unplugs Alice from the bridge, and streams local elevator music (Music on Hold) straight into Bob on Leg B.',
          legs: 'Leg A (paused) | Leg B (MoH)',
          legsSub: 'Two legs independent',
          bridge: 'Music → Leg B',
          bridgeSub: 'Alice unplugged',
          sdp: 'A: recvonly | B: sendrecv',
          sdpSub: 'Bob hears hold music',
          billing: 'On hold (MoH)',
          billingSub: 'Bob never dropped',
          trace: 'B2BUA -> Alice: 200 OK (a=recvonly) -> ACK\nBridge table:\n  slot[A] -> parked (Alice muted from Bob)\n  local_moh_wav -> slot[B] (50 voice packets/s)',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'Held (200 recvonly)', state: 'dashed' },
            topRight: { name: 'Bob (1002)', sub: 'Hears elevator music', state: 'ok' },
            botRight: { name: 'Hold music player', sub: 'Streaming 50 pkt/s', state: 'ok' }
          },
          arrows: [{ from: 'C', to: 'L', label: '200 (recvonly)', kind: 'info' }, { from: 'BR', to: 'C', label: 'Music audio', kind: 'hot' }, { from: 'C', to: 'TR', label: 'Music → Bob', kind: 'ok' }],
          bridgeLabel: 'Alice held · Hold music → Bob',
          bridgeActive: 'moh'
        },
        {
          caption: 'Step 4: Alice presses Resume. Her phone sends re-INVITE (a=sendrecv); the PBX stops the hold music and reconnects Alice directly to Bob.',
          legs: 'Leg A + Leg B (resumed)',
          legsSub: 'Two-way talk back',
          bridge: 'A ↔ B',
          bridgeSub: 'Hold music stopped',
          sdp: 'a=sendrecv',
          sdpSub: 'Conversation resumed',
          billing: 'Live talk',
          billingSub: 'Zero dropped calls',
          trace: 'Alice -> B2BUA: re-INVITE (a=sendrecv) -> 200 OK (a=sendrecv) -> ACK\nBridge table: stop hold music; reconnect slot[A] <-> slot[B]',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'Resumed (sendrecv)', state: 'ok' },
            topRight: { name: 'Bob (1002)', sub: 'Hears Alice again', state: 'ok' },
            botRight: { name: 'Hold music player', sub: 'Stopped', state: 'dashed' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'Resume (2-way)', kind: 'ok' }, { from: 'C', to: 'TR', label: 'Voice A ↔ B', kind: 'ok' }],
          bridgeLabel: 'Resumed: Leg A ↔ Leg B',
          bridgeActive: 'ab'
        }
      ]
    },

    'blind-transfer': {
      title: 'Blind transfer (REFER RFC 3515)',
      steps: [
        {
          caption: 'Step 1: Alice is talking to Bob (Leg A ↔ Leg B) and wants to send Bob straight to Charlie without calling Charlie first.',
          legs: 'Leg A + Leg B',
          legsSub: 'Live call before handoff',
          bridge: 'A ↔ B',
          bridgeSub: 'Alice talks to Bob',
          sdp: 'a=sendrecv',
          sdpSub: 'Active call',
          billing: 'Active',
          billingSub: 'About to transfer',
          trace: 'Active call: Alice (Leg A) <-> PBX audio bridge <-> Bob (Leg B)',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'Transfers call (Leg A)', state: 'ok' },
            topRight: { name: 'Bob (1002)', sub: 'Caller waiting (Leg B)', state: 'ok' },
            botRight: { name: 'Charlie (1003)', sub: 'Idle (destination)', state: 'dashed' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'Voice Leg A', kind: 'ok' }, { from: 'C', to: 'TR', label: 'Voice Leg B', kind: 'ok' }],
          bridgeLabel: 'Connected: Leg A ↔ Leg B',
          bridgeActive: 'ab'
        },
        {
          caption: 'Step 2: Alice sends REFER (Refer-To: sip:1003@pbx.local). The PBX replies 202 Accepted, plays ringing tone to Bob, and promises to send Alice progress updates.',
          legs: 'Leg A + Leg B',
          legsSub: 'Transfer accepted',
          bridge: 'Ringtone → Leg B',
          bridgeSub: 'Preparing to dial Charlie',
          sdp: 'REFER / 202 Accepted',
          sdpSub: 'Progress updates active',
          billing: 'Transferring',
          billingSub: 'Bob stays on the line',
          trace: 'Alice -> B2BUA: REFER sip:pbx.local\n  Refer-To: <sip:1003@pbx.local>\nB2BUA -> Alice: 202 Accepted',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'Sent REFER → 202 OK', state: 'key' },
            topRight: { name: 'Bob (1002)', sub: 'Hears ringback', state: 'normal' },
            botRight: { name: 'Charlie (1003)', sub: 'Queued to dial', state: 'normal' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'REFER → 1003', kind: 'hot' }],
          bridgeLabel: 'Ringtone to Bob · Dialing Charlie',
          bridgeActive: 'switching'
        },
        {
          caption: 'Step 3: The PBX places a brand-new call (Leg C) to Charlie and reports "Charlie is ringing" back to Alice via NOTIFY (message/sipfrag: 180 Ringing).',
          legs: 'Leg A + B + Leg C (new)',
          legsSub: 'Ringing Charlie',
          bridge: 'Bob waiting for Charlie',
          bridgeSub: 'NOTIFY updates Alice',
          sdp: 'INVITE Leg C',
          sdpSub: 'NOTIFY: 180 Ringing',
          billing: 'Ringing Charlie',
          billingSub: 'Alice sees status',
          trace: 'B2BUA -> Charlie: INVITE sip:1003@10.0.3.41 [Leg C: cid-C-7701]\nCharlie -> B2BUA: 180 Ringing\nB2BUA -> Alice: NOTIFY (Content-Type: message/sipfrag -> SIP/2.0 180 Ringing)',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'NOTIFY: 180 Ringing', state: 'normal' },
            topRight: { name: 'Bob (1002)', sub: 'Leg B stays alive', state: 'normal' },
            botRight: { name: 'Charlie (1003)', sub: 'Leg C ringing...', state: 'key' }
          },
          arrows: [{ from: 'C', to: 'BR', label: 'INVITE (Leg C)', kind: 'info' }, { from: 'C', to: 'L', label: 'NOTIFY (180)', kind: 'hot' }],
          bridgeLabel: 'Dialing fresh Leg C to Charlie',
          bridgeActive: 'switching'
        },
        {
          caption: 'Step 4: Charlie picks up (200 OK). The PBX tells Alice via NOTIFY (200 OK), connects Bob straight to Charlie (Leg B ↔ Leg C), and Alice hangs up with BYE.',
          legs: 'Leg B + Leg C (live)',
          legsSub: 'Alice hung up (BYE)',
          bridge: 'Leg B ↔ Leg C',
          bridgeSub: 'Bob talks to Charlie',
          sdp: 'NOTIFY 200 OK + BYE A',
          sdpSub: 'Handoff finished',
          billing: 'Transferred',
          billingSub: 'Alice leaves call',
          trace: 'Charlie -> B2BUA: 200 OK -> ACK\nB2BUA -> Alice: NOTIFY (message/sipfrag: SIP/2.0 200 OK)\nAlice -> B2BUA: BYE [Leg A]\nBridge table: slot[B] <-> slot[C] (two-way audio)',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'Leg A → BYE (done)', state: 'dashed' },
            topRight: { name: 'Bob (1002)', sub: 'Talking to Charlie', state: 'ok' },
            botRight: { name: 'Charlie (1003)', sub: 'Leg C live (200 OK)', state: 'ok' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'BYE (Leg A)', kind: 'risk' }, { from: 'C', to: 'TR', label: 'Voice Leg B', kind: 'ok' }, { from: 'C', to: 'BR', label: 'Voice Leg C', kind: 'ok' }],
          bridgeLabel: 'Transfer done: Bob ↔ Charlie',
          bridgeActive: 'bc'
        }
      ]
    },

    'attended-transfer': {
      title: 'Warm (attended) transfer (bridge swap + Replaces)',
      steps: [
        {
          caption: 'Step 1: Call 1 is live — Alice talks to Bob through the PBX audio bridge (Leg A1 ↔ Leg B1).',
          legs: 'Call 1: A1 + B1',
          legsSub: 'One live call',
          bridge: 'A1 ↔ B1',
          bridgeSub: 'Normal conversation',
          sdp: 'Call 1: sendrecv',
          sdpSub: 'Cid-A1 / Cid-B1',
          billing: 'Call 1 active',
          billingSub: 'Before consulting',
          trace: 'Call 1 active:\n  Leg A1 (Alice) <-> Audio Bridge <-> Leg B1 (Bob)',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'Call 1: Leg A1 live', state: 'ok' },
            topRight: { name: 'Bob · Leg B1', sub: 'Talking with Alice', state: 'ok' },
            botRight: { name: 'Charlie · Leg B2', sub: 'Not dialed yet', state: 'dashed' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'Leg A1 voice', kind: 'ok' }, { from: 'C', to: 'TR', label: 'Leg B1 voice', kind: 'ok' }],
          bridgeLabel: 'Call 1 live: Leg A1 ↔ Leg B1',
          bridgeActive: 'ab'
        },
        {
          caption: 'Step 2: Alice puts Bob on hold (re-INVITE a=sendonly on Leg A1). The PBX plays elevator music into Bob\'s Leg B1 while freeing Alice to dial Charlie.',
          legs: 'Call 1: A1 (hold) + B1 (MoH)',
          legsSub: 'Bob hears hold music',
          bridge: 'Music → Leg B1',
          bridgeSub: 'A1 paused',
          sdp: 'A1: sendonly',
          sdpSub: 'B1 hears hold music',
          billing: 'Call 1 held',
          billingSub: 'Ready to ask Charlie',
          trace: 'Alice -> B2BUA: re-INVITE [Leg A1] (a=sendonly) -> 200 OK (a=recvonly)\nBridge: local hold music -> Leg B1 (Bob)',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'Call 1 held (sendonly)', state: 'key' },
            topRight: { name: 'Bob · Leg B1', sub: 'Listening to hold music', state: 'normal' },
            botRight: { name: 'Charlie · Leg B2', sub: 'About to call', state: 'dashed' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'Hold (A1)', kind: 'hot' }, { from: 'C', to: 'TR', label: 'Music → B1', kind: 'info' }],
          bridgeLabel: 'Bob on hold · Alice dials Call 2',
          bridgeActive: 'switching'
        },
        {
          caption: 'Step 3: Alice dials Charlie on Call 2 (Leg A2 ↔ Leg B2). Charlie picks up (200 OK) and says "Sure, put Bob through." Notice both Bob and Charlie are already wired to the PBX.',
          legs: '4 legs (A1,B1 + A2,B2)',
          legsSub: 'Private consult live',
          bridge: 'MoH → B1 | A2 ↔ B2',
          bridgeSub: 'Two live calls on PBX',
          sdp: 'A2 ↔ B2: sendrecv',
          sdpSub: 'Bob still on music',
          billing: 'Consulting',
          billingSub: 'B1 and B2 both anchored',
          trace: 'Call 1: Leg A1 (held) | Hold music -> Leg B1 (Bob)\nCall 2: Leg A2 (Alice) <-> Bridge <-> Leg B2 (Charlie, 200 OK)\nKey insight: both Bob (B1) and Charlie (B2) already terminate on the PBX bridge',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'A1 held · A2 talking', state: 'ok' },
            topRight: { name: 'Bob · Leg B1', sub: 'Connected (hold music)', state: 'normal' },
            botRight: { name: 'Charlie · Leg B2', sub: 'Connected (200 OK)', state: 'ok' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'Call 2: Leg A2', kind: 'ok' }, { from: 'C', to: 'BR', label: 'Call 2: Leg B2', kind: 'ok' }],
          bridgeLabel: 'Consult: Music → B1 | A2 ↔ B2',
          bridgeActive: 'consult'
        },
        {
          caption: 'Step 4: Alice clicks Complete Transfer, sending REFER on Call 1 with ?Replaces=<Call2-ID> (RFC 3891) so the PBX knows which two calls to join.',
          legs: 'REFER + Replaces',
          legsSub: 'Matching Call 1 + Call 2',
          bridge: 'Swapping B1 ↔ B2',
          bridgeSub: 'Zero new calls placed',
          sdp: 'RFC 3891 Replaces',
          sdpSub: 'Instant bridge swap',
          billing: 'Connecting...',
          billingSub: '202 Accepted',
          trace: 'Alice -> B2BUA: REFER [on Leg A1]\n  Refer-To: <sip:1003@pbx.local?Replaces=cid-A2%3Bto-tag%3Dp2%3Bfrom-tag%3Da2>\nB2BUA -> Alice: 202 Accepted\nB2BUA matches Call 2 -> finds Charlie (Leg B2) already live on the bridge',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'REFER ?Replaces=A2', state: 'key' },
            topRight: { name: 'Bob · Leg B1', sub: 'Stopping hold music...', state: 'key' },
            botRight: { name: 'Charlie · Leg B2', sub: 'Matched by Replaces', state: 'key' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'REFER Replaces', kind: 'hot' }],
          bridgeLabel: 'Preparing swap: B1 ↔ B2',
          bridgeActive: 'switching'
        },
        {
          caption: 'Step 5: The PBX stops Bob\'s hold music, wires Leg B1 straight to Leg B2 inside the audio bridge (zero new INVITEs), and hangs up Alice\'s A1 and A2 with BYE.',
          legs: 'Leg B1 + Leg B2',
          legsSub: 'Alice closed (BYE)',
          bridge: 'Leg B1 ↔ Leg B2',
          bridgeSub: 'Wired directly in bridge',
          sdp: 'B1 and B2 intact',
          sdpSub: '0 new INVITEs needed',
          billing: 'Transfer done',
          billingSub: 'Bob and Charlie live',
          trace: 'B2BUA audio bridge action:\n  1. Stop hold music on Leg B1\n  2. Rewire bridge table in place: slot[B1] <-> slot[B2]\n  3. Send BYE on Leg A1 and Leg A2 -> Alice leaves\nResult: Bob and Charlie talk immediately with zero ringing',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'BYE A1 + BYE A2', state: 'dashed' },
            topRight: { name: 'Bob · Leg B1', sub: 'Connected to Charlie', state: 'ok' },
            botRight: { name: 'Charlie · Leg B2', sub: 'Connected to Bob', state: 'ok' }
          },
          arrows: [{ from: 'C', to: 'L', label: 'BYE A1 + A2', kind: 'risk' }, { from: 'C', to: 'TR', label: 'Voice Leg B1', kind: 'ok' }, { from: 'C', to: 'BR', label: 'Voice Leg B2', kind: 'ok' }],
          bridgeLabel: 'Swapped: Bob ↔ Charlie (0 dials)',
          bridgeActive: 'bc'
        }
      ]
    },

    'mix-minus': {
      title: '3-way group call (mix-minus: out = S − own)',
      steps: [
        {
          caption: 'Step 1: Alice, Bob, and Charlie dial conference room 3000. The PBX decodes each person\'s voice into raw 16-bit audio numbers (linear PCM) every 20 ms.',
          legs: '3 legs (A, B, C)',
          legsSub: 'Group room 3000',
          bridge: '3-way mixer (MCU)',
          bridgeSub: '20 ms audio tick',
          sdp: 'G.711 / Opus / G.711',
          sdpSub: 'Mixed formats allowed',
          billing: 'Group call live',
          billingSub: '3 people talking',
          trace: 'Room 3000 participants:\n  Leg A (Alice):   G.711 8 kHz -> raw PCM\n  Leg B (Bob):     Opus 48 kHz -> resampled to 8 kHz PCM\n  Leg C (Charlie): G.711 8 kHz -> raw PCM',
          mixSamples: { a: 420, b: -180, c: 310, phase: 'decode' },
          nodes: {
            left: { name: 'Alice (In +420)', sub: 'In room 3000', state: 'ok' },
            topRight: { name: 'Bob (In -180)', sub: 'In room 3000', state: 'ok' },
            botRight: { name: 'Charlie (In +310)', sub: 'In room 3000', state: 'ok' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'In A (+420)', kind: 'info' }, { from: 'TR', to: 'C', label: 'In B (-180)', kind: 'info' }, { from: 'BR', to: 'C', label: 'In C (+310)', kind: 'info' }],
          bridgeLabel: 'Decode 3 voices to 16-bit PCM',
          bridgeActive: 'mix'
        },
        {
          caption: 'Step 2: The mixer adds all three voices once: S = +420 + (-180) + (+310) = +550. Sending S straight back to everyone would echo every speaker\'s own voice ~200 ms late.',
          legs: '3 voices → 1 sum',
          legsSub: 'Single master sum S',
          bridge: 'S = +550',
          bridgeSub: 'Do not send S as-is',
          sdp: '16-bit linear PCM',
          sdpSub: 'Fast O(N) addition',
          billing: 'Self-echo hazard',
          billingSub: '200 ms delayed echo',
          trace: 'One 20 ms audio sample slice:\n  Alice A = +420 | Bob B = -180 | Charlie C = +310\n  Master sum S = 420 - 180 + 310 = +550\n  Warning: sending S (+550) to Alice echoes her own +420 back ~200 ms late and causes feedback howl',
          mixSamples: { a: 420, b: -180, c: 310, phase: 'sum' },
          nodes: {
            left: { name: 'Alice (In +420)', sub: 'Would hear echo from S', state: 'normal' },
            topRight: { name: 'Bob (In -180)', sub: 'Would hear echo from S', state: 'normal' },
            botRight: { name: 'Charlie (In +310)', sub: 'Would hear echo from S', state: 'normal' }
          },
          arrows: [{ from: 'L', to: 'C', label: '+420', kind: 'hot' }, { from: 'TR', to: 'C', label: '-180', kind: 'hot' }, { from: 'BR', to: 'C', label: '+310', kind: 'hot' }],
          bridgeLabel: 'Master sum S = A + B + C = +550',
          bridgeActive: 'mix'
        },
        {
          caption: 'Step 3: Mix-minus subtracts each person\'s own voice (S − own): Alice gets +130 (Bob + Charlie), Bob gets +730 (Alice + Charlie), Charlie gets +240 (Alice + Bob). Zero echo.',
          legs: '3 custom mixes',
          legsSub: 'Zero self-echo',
          bridge: 'Out = S − own',
          bridgeSub: 'A:+130 B:+730 C:+240',
          sdp: 'Re-encoded per phone',
          sdpSub: 'Clear group audio',
          billing: 'Mix-minus active',
          billingSub: 'Zero feedback loop',
          trace: 'Mix-minus subtraction (from master sum S = +550):\n  Alice out:   S - A = 550 -  420 = +130  (Bob + Charlie only)\n  Bob out:     S - B = 550 -(-180)= +730  (Alice + Charlie only)\n  Charlie out: S - C = 550 -  310 = +240  (Alice + Bob only)\nEncode each custom mix back to that phone\'s codec and send 20 ms RTP',
          mixSamples: { a: 420, b: -180, c: 310, phase: 'minus' },
          nodes: {
            left: { name: 'Alice out (+130)', sub: 'Hears Bob + Charlie', state: 'ok' },
            topRight: { name: 'Bob out (+730)', sub: 'Hears Alice + Charlie', state: 'ok' },
            botRight: { name: 'Charlie out (+240)', sub: 'Hears Alice + Bob', state: 'ok' }
          },
          arrows: [{ from: 'C', to: 'L', label: 'A out (+130)', kind: 'ok' }, { from: 'C', to: 'TR', label: 'B out (+730)', kind: 'ok' }, { from: 'C', to: 'BR', label: 'C out (+240)', kind: 'ok' }],
          bridgeLabel: 'Mix-minus: A +130 · B +730 · C +240',
          bridgeActive: 'mix-out'
        }
      ]
    }
  };

  const state = {
    scen: 'early-media',
    idx: 0,
    timer: null,
    completed: new Set(),
    passed: false
  };

  const escapeXml = (str) =>
    String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const nodeBoxClass = (st) => {
    if (st === 'ok') return 've-n is-ok';
    if (st === 'key') return 've-n is-key';
    if (st === 'risk') return 've-n is-risk';
    if (st === 'dashed') return 've-n is-dashed';
    return 've-n';
  };

  const arrowColor = (kind) => {
    if (kind === 'ok') return 'var(--ok)';
    if (kind === 'hot') return 'var(--accent)';
    if (kind === 'risk') return 'var(--risk)';
    return 'var(--info)';
  };

  const arrowClass = (kind) => {
    if (kind === 'ok') return 've-e is-ok';
    if (kind === 'hot') return 've-e is-hot';
    if (kind === 'risk') return 've-e is-sig is-risk';
    return 've-e is-sig is-info';
  };

  const renderMixBars = (mix) => {
    if (!mix) return '';
    const s = mix.a + mix.b + mix.c;
    const oA = s - mix.a;
    const oB = s - mix.b;
    const oC = s - mix.c;
    const scale = (v) => Math.max(8, Math.min(82, Math.round((Math.abs(v) / 800) * 82)));
    const items =
      mix.phase === 'decode'
        ? [
            { lbl: 'In A', val: mix.a, col: 'var(--info)' },
            { lbl: 'In B', val: mix.b, col: 'var(--info)' },
            { lbl: 'In C', val: mix.c, col: 'var(--info)' }
          ]
        : mix.phase === 'sum'
        ? [
            { lbl: 'In A', val: mix.a, col: 'var(--info)' },
            { lbl: 'In B', val: mix.b, col: 'var(--info)' },
            { lbl: 'In C', val: mix.c, col: 'var(--info)' },
            { lbl: 'Sum S', val: s, col: 'var(--accent)' }
          ]
        : [
            { lbl: 'Sum S', val: s, col: 'var(--accent)' },
            { lbl: 'Out A (B+C)', val: oA, col: 'var(--ok)' },
            { lbl: 'Out B (A+C)', val: oB, col: 'var(--ok)' },
            { lbl: 'Out C (A+B)', val: oC, col: 'var(--ok)' }
          ];

    const startX = 110;
    const gap = 185;
    const bars = items
      .map((it, i) => {
        const x = startX + i * gap;
        const w = scale(it.val);
        const sign = it.val >= 0 ? `+${it.val}` : String(it.val);
        return `
          <text x="${x}" y="314" font-size="11" class="mono">${escapeXml(it.lbl)} (${sign})</text>
          <rect x="${x}" y="322" width="120" height="14" rx="2" fill="var(--surface-2)" stroke="var(--border)" />
          <rect x="${x}" y="322" width="${w}" height="14" rx="2" fill="${it.col}" />
        `;
      })
      .join('');

    return `
      <rect x="24" y="294" width="872" height="58" rx="6" fill="var(--surface)" stroke="var(--border-bright)" />
      <text x="40" y="328" font-size="11" font-weight="500" class="mono" fill="var(--accent)">PCM</text>
      ${bars}
    `;
  };

  const renderSvg = (step) => {
    const svg = document.getElementById('lab05-svg');
    if (!svg) return;

    const coords = {
      L: { x: 204, y: 152 },
      CL: { x: 320, y: 152 },
      CTR: { x: 600, y: 108 },
      CBR: { x: 600, y: 214 },
      TR: { x: 704, y: 108 },
      BR: { x: 704, y: 214 }
    };

    const arrowSvg = (step.arrows || [])
      .map((a, idx) => {
        let d = '';
        let lx = 0;
        let ly = 0;
        const dy = idx % 2 === 0 ? -12 : 14;
        if (a.from === 'L' && a.to === 'C') {
          d = `M ${coords.L.x} ${coords.L.y + dy} L ${coords.CL.x - 4} ${coords.CL.y + dy}`;
          lx = 262;
          ly = coords.L.y + dy - 8;
        } else if (a.from === 'C' && a.to === 'L') {
          d = `M ${coords.CL.x} ${coords.CL.y + dy} L ${coords.L.x + 4} ${coords.L.y + dy}`;
          lx = 262;
          ly = coords.L.y + dy - 8;
        } else if (a.from === 'C' && a.to === 'TR') {
          d = `M ${coords.CTR.x} ${coords.CTR.y} L ${coords.TR.x - 4} ${coords.TR.y}`;
          lx = 652;
          ly = coords.CTR.y - 10;
        } else if (a.from === 'TR' && a.to === 'C') {
          d = `M ${coords.TR.x} ${coords.TR.y} L ${coords.CTR.x + 4} ${coords.CTR.y}`;
          lx = 652;
          ly = coords.CTR.y - 10;
        } else if (a.from === 'C' && a.to === 'BR') {
          d = `M ${coords.CBR.x} ${coords.CBR.y} L ${coords.BR.x - 4} ${coords.BR.y}`;
          lx = 652;
          ly = coords.CBR.y - 10;
        } else if (a.from === 'BR' && a.to === 'C') {
          d = `M ${coords.BR.x} ${coords.BR.y} L ${coords.CBR.x + 4} ${coords.CBR.y}`;
          lx = 652;
          ly = coords.CBR.y - 10;
        }
        return `
          <path class="${arrowClass(a.kind)}" d="${d}" style="color:${arrowColor(a.kind)}" marker-end="url(#l5-ah)" />
          <text x="${lx}" y="${ly}" text-anchor="middle" font-size="10.5" class="mono">${escapeXml(a.label)}</text>
        `;
      })
      .join('');

    let bridgeInner = '';
    if (step.bridgeActive === 'ab') {
      bridgeInner = `<path class="ve-e is-ok" d="M 354 166 L 566 132" style="color:var(--ok)" marker-end="url(#l5-ah)" marker-start="url(#l5-ah)" />`;
    } else if (step.bridgeActive === 'bc') {
      bridgeInner = `<path class="ve-e is-ok" d="M 556 128 C 460 128, 460 218, 556 218" style="color:var(--ok)" marker-end="url(#l5-ah)" marker-start="url(#l5-ah)" />
        <text x="430" y="176" text-anchor="middle" font-size="11" class="mono" fill="var(--ok)">Wired direct</text>`;
    } else if (step.bridgeActive === 'moh') {
      bridgeInner = `<path class="ve-e is-hot" d="M 548 214 C 482 214, 482 132, 558 132" style="color:var(--accent)" marker-end="url(#l5-ah)" />
        <text x="424" y="176" text-anchor="middle" font-size="11" class="mono" fill="var(--accent)">Music &rarr; B</text>`;
    } else if (step.bridgeActive === 'consult') {
      bridgeInner = `<path class="ve-e is-ok" d="M 354 176 L 564 214" style="color:var(--ok)" marker-end="url(#l5-ah)" marker-start="url(#l5-ah)" />
        <text x="460" y="142" text-anchor="middle" font-size="10.5" class="mono dim">Music &rarr; B1 | A2 &harr; B2</text>`;
    } else if (step.bridgeActive === 'early-rtp') {
      bridgeInner = `<path class="ve-e is-ok" d="M 564 132 L 354 166" style="color:var(--ok)" marker-end="url(#l5-ah)" />
        <text x="460" y="198" text-anchor="middle" font-size="10.5" class="mono dim">One-way (carrier &rarr; Alice only)</text>`;
    } else if (step.bridgeActive === 'mix' || step.bridgeActive === 'mix-out') {
      const col = step.bridgeActive === 'mix-out' ? 'var(--ok)' : 'var(--accent)';
      bridgeInner = `
        <circle cx="460" cy="172" r="30" fill="var(--surface-2)" stroke="${col}" stroke-width="2" />
        <text x="460" y="168" text-anchor="middle" font-size="12" font-weight="500" class="mono">${step.bridgeActive === 'mix-out' ? 'S &minus; own' : 'Sum S'}</text>
        <text x="460" y="185" text-anchor="middle" font-size="10" class="mono dim">+550</text>
      `;
    } else {
      bridgeInner = `<text x="460" y="176" text-anchor="middle" font-size="11" class="mono dim">Updating call state...</text>`;
    }

    svg.innerHTML = `
      <defs>
        <marker id="l5-ah" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="currentColor" />
        </marker>
      </defs>

      <rect class="ve-bnd" x="14" y="14" width="206" height="266" rx="6" />
      <text class="ve-bnd-t" x="26" y="34">Caller (Leg A)</text>

      <rect class="ve-bnd" x="304" y="14" width="312" height="266" rx="6" />
      <text class="ve-bnd-t" x="318" y="34">Phone system (B2BUA + bridge)</text>

      <rect class="ve-bnd" x="688" y="14" width="218" height="266" rx="6" />
      <text class="ve-bnd-t" x="702" y="34">Other callers / apps</text>

      <g class="${nodeBoxClass(step.nodes.left.state)}">
        <rect class="box" x="28" y="114" width="176" height="76" rx="6" />
        <text x="116" y="144" text-anchor="middle" font-size="13.5" font-weight="500">${escapeXml(step.nodes.left.name)}</text>
        <text x="116" y="165" text-anchor="middle" font-size="10.5" class="mono dim">${escapeXml(step.nodes.left.sub)}</text>
      </g>

      <g class="ve-n is-key">
        <rect class="box" x="320" y="58" width="280" height="202" rx="6" />
        <text x="460" y="84" text-anchor="middle" font-size="13.5" font-weight="500">PBX core and audio bridge</text>
        <text x="460" y="104" text-anchor="middle" font-size="10.5" class="mono dim">${escapeXml(step.bridgeLabel)}</text>
        ${bridgeInner}
      </g>

      <g class="${nodeBoxClass(step.nodes.topRight.state)}">
        <rect class="box" x="704" y="68" width="186" height="76" rx="6" />
        <text x="797" y="98" text-anchor="middle" font-size="13.5" font-weight="500">${escapeXml(step.nodes.topRight.name)}</text>
        <text x="797" y="119" text-anchor="middle" font-size="10.5" class="mono dim">${escapeXml(step.nodes.topRight.sub)}</text>
      </g>

      <g class="${nodeBoxClass(step.nodes.botRight.state)}">
        <rect class="box" x="704" y="176" width="186" height="76" rx="6" />
        <text x="797" y="206" text-anchor="middle" font-size="13.5" font-weight="500">${escapeXml(step.nodes.botRight.name)}</text>
        <text x="797" y="227" text-anchor="middle" font-size="10.5" class="mono dim">${escapeXml(step.nodes.botRight.sub)}</text>
      </g>

      ${arrowSvg}
      ${renderMixBars(step.mixSamples)}
    `;
  };

  const stopPlay = () => {
    if (state.timer) {
      clearInterval(state.timer);
      state.timer = null;
    }
    const playBtn = document.getElementById('lab05-play');
    if (playBtn) {
      playBtn.textContent = 'Play';
      playBtn.setAttribute('aria-pressed', 'false');
    }
  };

  const updateBadges = () => {
    const chkAtt = document.getElementById('lab05-chk-att');
    const chkMix = document.getElementById('lab05-chk-mix');
    if (chkAtt) {
      chkAtt.dataset.st = state.completed.has('attended-transfer') ? 'ok' : '';
      chkAtt.textContent = state.completed.has('attended-transfer')
        ? 'Warm transfer: verified'
        : 'Warm transfer: step to end';
    }
    if (chkMix) {
      chkMix.dataset.st = state.completed.has('mix-minus') ? 'ok' : '';
      chkMix.textContent = state.completed.has('mix-minus')
        ? '3-way mix-minus: verified'
        : '3-way mix-minus: step to end';
    }

    if (
      !state.passed &&
      state.completed.has('attended-transfer') &&
      state.completed.has('mix-minus')
    ) {
      state.passed = true;
      window.SocraticTutor?.recordLabPass(
        MODULE_ID,
        'Stepped through Attended Transfer (Leg B1 <-> Leg B2 bridge swap with Replaces) and 3-Party Mix-Minus Conference (O_i = S - X_i).'
      );
    }

    const badge = document.getElementById('lab05-badge');
    if (badge) {
      if (state.passed) {
        badge.dataset.st = 'ok';
        badge.textContent = 'Lab verified';
      } else {
        badge.dataset.st = 'info';
        badge.textContent = 'Challenge: finish warm transfer and 3-way mix-minus';
      }
    }
  };

  const render = (userAction = false) => {
    const scenario = SCENARIOS[state.scen] || SCENARIOS['early-media'];
    const total = scenario.steps.length;
    state.idx = Math.max(0, Math.min(total - 1, state.idx));
    const step = scenario.steps[state.idx];

    if (userAction && state.idx === total - 1) {
      state.completed.add(state.scen);
    }

    renderSvg(step);

    const range = document.getElementById('lab05-range');
    const pos = document.getElementById('lab05-pos');
    const cap = document.getElementById('lab05-caption');
    const trace = document.getElementById('lab05-trace');
    if (range) {
      range.max = String(total - 1);
      range.value = String(state.idx);
    }
    if (pos) pos.textContent = `${state.idx + 1} / ${total}`;
    if (cap) cap.textContent = `${scenario.title} — ${step.caption}`;
    if (trace) trace.textContent = step.trace;

    const setText = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };
    setText('lab05-kpi-legs', step.legs);
    setText('lab05-kpi-legs-sub', step.legsSub);
    setText('lab05-kpi-bridge', step.bridge);
    setText('lab05-kpi-bridge-sub', step.bridgeSub);
    setText('lab05-kpi-sdp', step.sdp);
    setText('lab05-kpi-sdp-sub', step.sdpSub);
    setText('lab05-kpi-state', step.billing);
    setText('lab05-kpi-state-sub', step.billingSub);

    const prevBtn = document.getElementById('lab05-prev');
    const nextBtn = document.getElementById('lab05-next');
    if (prevBtn) prevBtn.disabled = state.idx === 0;
    if (nextBtn) nextBtn.disabled = state.idx === total - 1;

    updateBadges();
  };

  const boot = () => {
    const root = document.getElementById('lab05-root');
    if (!root) return;

    const existing = window.SocraticTutor?.loadProgress?.();
    if (existing?.modules?.[MODULE_ID]?.lab_passed) {
      state.passed = true;
      state.completed.add('attended-transfer');
      state.completed.add('mix-minus');
    }

    const scenBtns = root.querySelectorAll('#lab05-scenarios [data-scen]');
    scenBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        stopPlay();
        state.scen = btn.dataset.scen;
        state.idx = 0;
        scenBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.scen === state.scen)));
        render(true);
      });
    });

    document.getElementById('lab05-prev')?.addEventListener('click', () => {
      stopPlay();
      state.idx -= 1;
      render(true);
    });

    document.getElementById('lab05-next')?.addEventListener('click', () => {
      stopPlay();
      state.idx += 1;
      render(true);
    });

    document.getElementById('lab05-range')?.addEventListener('input', (e) => {
      stopPlay();
      state.idx = Number(e.target.value);
      render(true);
    });

    document.getElementById('lab05-play')?.addEventListener('click', () => {
      if (state.timer) {
        stopPlay();
        return;
      }
      const total = SCENARIOS[state.scen].steps.length;
      if (state.idx >= total - 1) state.idx = 0;
      const playBtn = document.getElementById('lab05-play');
      if (playBtn) {
        playBtn.textContent = 'Pause';
        playBtn.setAttribute('aria-pressed', 'true');
      }
      render(true);
      state.timer = setInterval(() => {
        const len = SCENARIOS[state.scen].steps.length;
        if (state.idx < len - 1) {
          state.idx += 1;
          render(true);
        } else {
          stopPlay();
        }
      }, 1700);
    });

    render(false);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
