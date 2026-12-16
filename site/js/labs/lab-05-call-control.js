/* Module 05 Interactive Lab: 5-Scenario B2BUA Call-Control State Machine Player
 * Scenarios:
 *  1. 183 Early Media + PRACK (RFC 3262 / 3960)
 *  2. Hold + Music on Hold (RFC 6337)
 *  3. Blind Transfer (REFER RFC 3515)
 *  4. Attended Transfer (Bridge Swap + Replaces RFC 3891)
 *  5. 3-Party Mix-Minus Conference (O_i = S - X_i)
 * Verifies lab pass once learner reaches final step on BOTH Attended Transfer AND 3-Party Mix-Minus.
 */
(() => {
  const MODULE_ID = 'm5-pbx-call-control';

  const SCENARIOS = {
    'early-media': {
      title: '183 Early Media + PRACK (RFC 3262 / 3960)',
      steps: [
        {
          caption: 'Step 1: Alice invites a PSTN number via the B2BUA, advertising Supported: 100rel so reliable provisional responses (PRACK) can carry early SDP.',
          legs: 'Leg A + Leg B (Pending)',
          legsSub: 'Initial INVITE',
          bridge: 'Allocated (Idle)',
          bridgeSub: 'Waiting for SDP answer',
          sdp: 'Offer: PCMU / 101',
          sdpSub: 'Supported: 100rel',
          billing: 'Unbilled (Pre-ANM)',
          billingSub: 'Calling state',
          trace: 'Alice -> B2BUA: INVITE sip:+14155550199@pbx.local\n  Supported: 100rel\n  SDP Offer: c=10.0.1.15 m=audio 16400 PCMU\nB2BUA -> Carrier: INVITE (Leg B, Supported: 100rel)',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'Supported: 100rel', state: 'key' },
            topRight: { name: 'PSTN Carrier', sub: 'ISUP IAM received', state: 'normal' },
            botRight: { name: 'Billing Engine', sub: 'ANM = false (0 s)', state: 'dashed' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'INVITE (100rel)', kind: 'hot' }, { from: 'C', to: 'TR', label: 'INVITE Leg B', kind: 'info' }],
          bridgeLabel: 'Bridge waiting for 183 SDP',
          bridgeActive: 'none'
        },
        {
          caption: 'Step 2: Carrier returns 183 Session Progress with Require: 100rel, RSeq: 1, and SDP to stream a custom network announcement before answering.',
          legs: 'Leg A + Leg B (Early)',
          legsSub: 'Early dialog created',
          bridge: 'Carrier -> Alice',
          bridgeSub: 'One-way early RTP',
          sdp: '183 SDP (a=sendonly)',
          sdpSub: 'Require: 100rel, RSeq: 1',
          billing: 'Unbilled (0 s)',
          billingSub: 'No 200 OK / ANM yet',
          trace: 'Carrier -> B2BUA: 183 Session Progress\n  Require: 100rel | RSeq: 1\n  SDP Answer: c=192.0.2.50 m=audio 42100 a=sendonly\nB2BUA -> Alice: 183 Session Progress (RSeq: 1, SDP :30000)',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'Receives 183 + SDP', state: 'normal' },
            topRight: { name: 'PSTN Carrier', sub: '183 RSeq: 1 + SDP', state: 'key' },
            botRight: { name: 'Billing Engine', sub: 'Still Unbilled (0 s)', state: 'dashed' }
          },
          arrows: [{ from: 'TR', to: 'C', label: '183 + SDP (RSeq:1)', kind: 'hot' }, { from: 'C', to: 'L', label: '183 Early Media', kind: 'hot' }],
          bridgeLabel: 'Early SDP negotiated (needs PRACK)',
          bridgeActive: 'early'
        },
        {
          caption: 'Step 3: Because 183 carries SDP over UDP, Alice sends PRACK (RAck: 1 1 INVITE) and the B2BUA relays PRACK to Carrier, stopping 183 retransmissions.',
          legs: 'Leg A + Leg B (Early)',
          legsSub: 'PRACK confirmed',
          bridge: 'Carrier => Alice',
          bridgeSub: 'Downstream announcement',
          sdp: 'RAck: 1 1 INVITE',
          sdpSub: 'Reliable 183 ACKed',
          billing: 'Unbilled (Capped)',
          billingSub: 'Carrier caps early media',
          trace: 'Alice -> B2BUA: PRACK (RAck: 1 1 INVITE) -> 200 OK (PRACK)\nB2BUA -> Carrier: PRACK -> 200 OK (PRACK)\nRTP [One-Way]: Carrier "All circuits busy..." -> Bridge -> Alice',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'Hears carrier prompt', state: 'ok' },
            topRight: { name: 'PSTN Carrier', sub: 'Streams 1-way RTP', state: 'ok' },
            botRight: { name: 'Toll-Bypass Guard', sub: 'Blocks upstream RTP', state: 'normal' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'PRACK (RAck: 1)', kind: 'info' }, { from: 'TR', to: 'C', label: '1-Way Early RTP', kind: 'ok' }, { from: 'C', to: 'L', label: 'Early RTP -> Alice', kind: 'ok' }],
          bridgeLabel: 'Downstream-only Early Media (Anti-Toll-Bypass)',
          bridgeActive: 'early-rtp'
        },
        {
          caption: 'Step 4: Destination finally answers with 200 OK (ISUP ANM). Bridge opens full two-way sendrecv RTP and the CDR starts counting billsec.',
          legs: 'Leg A + Leg B (Confirmed)',
          legsSub: 'Full dialog established',
          bridge: 'A <-> B (Full Duplex)',
          bridgeSub: ':30000 <-> :30002',
          sdp: 'a=sendrecv',
          sdpSub: 'Two-way voice live',
          billing: 'BILLING ACTIVE',
          billingSub: 'answer_time stamped',
          trace: 'Carrier -> B2BUA: 200 OK (INVITE) -> ACK\nB2BUA -> Alice: 200 OK (INVITE) -> ACK\nCDR: answer_time = NOW() | Bridge: Full-duplex RTP A <-> B',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'Two-way talk', state: 'ok' },
            topRight: { name: 'PSTN Carrier', sub: '200 OK (ANM)', state: 'ok' },
            botRight: { name: 'Billing Engine', sub: 'billsec ticking', state: 'ok' }
          },
          arrows: [{ from: 'TR', to: 'C', label: '200 OK (ANM)', kind: 'ok' }, { from: 'C', to: 'L', label: '200 OK -> ACK', kind: 'ok' }],
          bridgeLabel: 'Full-Duplex Bridged RTP: Leg A <-> Leg B',
          bridgeActive: 'ab'
        }
      ]
    },

    'hold-moh': {
      title: 'Hold + Music on Hold (RFC 6337)',
      steps: [
        {
          caption: 'Step 1: Alice and Bob are in an active two-way call anchored across the B2BUA RTP bridge (both legs a=sendrecv).',
          legs: 'Leg A + Leg B',
          legsSub: 'Active 2-way call',
          bridge: 'A <-> B',
          bridgeSub: ':30000 <-> :30002',
          sdp: 'a=sendrecv',
          sdpSub: 'Both sides speaking',
          billing: 'Active Talk',
          billingSub: 'CDR billsec running',
          trace: 'Leg A (Alice): sendrecv on :30000\nLeg B (Bob):   sendrecv on :30002\nBridge Table:  slot[A] <-> slot[B]',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'a=sendrecv', state: 'ok' },
            topRight: { name: 'Bob (1002)', sub: 'a=sendrecv', state: 'ok' },
            botRight: { name: 'MoH Generator', sub: 'Standby (idle)', state: 'dashed' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'RTP A', kind: 'ok' }, { from: 'C', to: 'TR', label: 'RTP B', kind: 'ok' }],
          bridgeLabel: 'Bridged: Leg A <-> Leg B',
          bridgeActive: 'ab'
        },
        {
          caption: 'Step 2: Alice presses Hold. Her phone sends a mid-dialog re-INVITE with a=sendonly (preserving real IP/port so RTCP stays alive).',
          legs: 'Leg A (re-INVITE) + B',
          legsSub: 'Hold requested',
          bridge: 'Switching...',
          bridgeSub: 'Preparing MoH slot',
          sdp: 'Offer: a=sendonly',
          sdpSub: 'RFC 6337 Hold',
          billing: 'Held (Active)',
          billingSub: 'Dialog stays open',
          trace: 'Alice -> B2BUA: re-INVITE (CSeq: 2 INVITE)\n  c=IN IP4 10.0.1.15\n  m=audio 16400 RTP/AVP 0 101\n  a=sendonly',
          nodes: {
            left: { name: 'Alice (1001)', sub: 're-INVITE a=sendonly', state: 'key' },
            topRight: { name: 'Bob (1002)', sub: 'Still connected', state: 'normal' },
            botRight: { name: 'MoH Generator', sub: 'Loading moh.wav', state: 'key' }
          },
          arrows: [{ from: 'L', to: 'C', label: 're-INVITE (sendonly)', kind: 'hot' }],
          bridgeLabel: 'Detaching Leg A from Leg B',
          bridgeActive: 'switching'
        },
        {
          caption: 'Step 3: B2BUA replies 200 OK (a=recvonly) to Alice, unbridges Leg A, and injects local Music on Hold RTP directly into Bob on Leg B.',
          legs: 'Leg A (Held) | Leg B (MoH)',
          legsSub: 'Legs decoupled',
          bridge: 'MoH -> Leg B',
          bridgeSub: 'Leg A isolated',
          sdp: 'A: recvonly | B: sendrecv',
          sdpSub: 'Bob hears hold music',
          billing: 'On Hold (MoH)',
          billingSub: 'Bob never dropped',
          trace: 'B2BUA -> Alice: 200 OK (a=recvonly) -> ACK\nBridge Table:\n  slot[A] -> PARKED (no audio sent to Bob)\n  local_moh_wav -> slot[B] (50 pkt/s G.711 RTP)',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'Held (200 recvonly)', state: 'dashed' },
            topRight: { name: 'Bob (1002)', sub: 'Hears Music on Hold', state: 'ok' },
            botRight: { name: 'MoH Generator', sub: 'Streaming 50 pkt/s', state: 'ok' }
          },
          arrows: [{ from: 'C', to: 'L', label: '200 OK (recvonly)', kind: 'info' }, { from: 'BR', to: 'C', label: 'MoH PCM -> RTP', kind: 'hot' }, { from: 'C', to: 'TR', label: 'MoH Audio -> Bob', kind: 'ok' }],
          bridgeLabel: 'Leg A Parked · Local MoH -> Leg B',
          bridgeActive: 'moh'
        },
        {
          caption: 'Step 4: Alice presses Resume. Her phone sends re-INVITE (a=sendrecv); B2BUA stops MoH and re-bridges Leg A <-> Leg B seamlessly.',
          legs: 'Leg A + Leg B (Resumed)',
          legsSub: 'Full duplex restored',
          bridge: 'A <-> B',
          bridgeSub: 'MoH stopped',
          sdp: 'a=sendrecv',
          sdpSub: 'Normal talk resumed',
          billing: 'Active Talk',
          billingSub: 'Zero call drops',
          trace: 'Alice -> B2BUA: re-INVITE (a=sendrecv) -> 200 OK (a=sendrecv) -> ACK\nBridge Table: Stop MoH; restore slot[A] <-> slot[B]',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'Resumed (sendrecv)', state: 'ok' },
            topRight: { name: 'Bob (1002)', sub: 'Hears Alice again', state: 'ok' },
            botRight: { name: 'MoH Generator', sub: 'Stopped', state: 'dashed' }
          },
          arrows: [{ from: 'L', to: 'C', label: 're-INVITE (sendrecv)', kind: 'ok' }, { from: 'C', to: 'TR', label: 'RTP A <-> B Restored', kind: 'ok' }],
          bridgeLabel: 'Resumed: Leg A <-> Leg B',
          bridgeActive: 'ab'
        }
      ]
    },

    'blind-transfer': {
      title: 'Blind Transfer (REFER RFC 3515)',
      steps: [
        {
          caption: 'Step 1: Alice is speaking with Bob (Leg A <-> Leg B) and wants to transfer Bob straight to Charlie without calling Charlie first.',
          legs: 'Leg A + Leg B',
          legsSub: 'Pre-transfer active call',
          bridge: 'A <-> B',
          bridgeSub: 'Alice talks to Bob',
          sdp: 'a=sendrecv',
          sdpSub: 'Active dialog',
          billing: 'Active',
          billingSub: 'Transfer pending',
          trace: 'Active Call: Alice (Leg A) <-> B2BUA Bridge <-> Bob (Leg B)',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'Transferor (Leg A)', state: 'ok' },
            topRight: { name: 'Bob (1002)', sub: 'Transferee (Leg B)', state: 'ok' },
            botRight: { name: 'Charlie (1003)', sub: 'Idle (Target)', state: 'dashed' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'RTP Leg A', kind: 'ok' }, { from: 'C', to: 'TR', label: 'RTP Leg B', kind: 'ok' }],
          bridgeLabel: 'Active Bridge: Leg A <-> Leg B',
          bridgeActive: 'ab'
        },
        {
          caption: 'Step 2: Alice sends REFER with Refer-To: sip:1003@pbx.local. B2BUA replies 202 Accepted, holds Bob on ringback, and opens an implicit NOTIFY subscription.',
          legs: 'Leg A + Leg B',
          legsSub: 'REFER accepted',
          bridge: 'Ringback -> Leg B',
          bridgeSub: 'Waiting for Leg C',
          sdp: 'REFER / 202 Accepted',
          sdpSub: 'RFC 3515 subscription',
          billing: 'Transferring',
          billingSub: 'Bob stays live',
          trace: 'Alice -> B2BUA: REFER sip:pbx.local\n  Refer-To: <sip:1003@pbx.local>\nB2BUA -> Alice: 202 Accepted',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'Sent REFER -> 202 OK', state: 'key' },
            topRight: { name: 'Bob (1002)', sub: 'Hears ringback', state: 'normal' },
            botRight: { name: 'Charlie (1003)', sub: 'Target queued', state: 'normal' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'REFER (Refer-To: 1003)', kind: 'hot' }],
          bridgeLabel: 'Leg B parked on Ringback while dialing Leg C',
          bridgeActive: 'switching'
        },
        {
          caption: 'Step 3: B2BUA originates brand-new Leg C (INVITE) to Charlie and reports progress to Alice via NOTIFY (message/sipfrag: SIP/2.0 180 Ringing).',
          legs: 'Leg A + B + Leg C (New)',
          legsSub: 'Dialing Charlie',
          bridge: 'Leg B waiting for C',
          bridgeSub: 'NOTIFY sipfrag active',
          sdp: 'INVITE Leg C',
          sdpSub: 'NOTIFY: 180 Ringing',
          billing: 'Ringing Leg C',
          billingSub: 'Alice still monitoring',
          trace: 'B2BUA -> Charlie: INVITE sip:1003@10.0.3.41 [Leg C: cid-C-7701]\nCharlie -> B2BUA: 180 Ringing\nB2BUA -> Alice: NOTIFY (Content-Type: message/sipfrag -> SIP/2.0 180 Ringing)',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'NOTIFY: 180 Ringing', state: 'normal' },
            topRight: { name: 'Bob (1002)', sub: 'Leg B alive', state: 'normal' },
            botRight: { name: 'Charlie (1003)', sub: 'Leg C Ringing...', state: 'key' }
          },
          arrows: [{ from: 'C', to: 'BR', label: 'INVITE (Leg C)', kind: 'info' }, { from: 'C', to: 'L', label: 'NOTIFY (180 sipfrag)', kind: 'hot' }],
          bridgeLabel: 'Originating Leg C to Charlie',
          bridgeActive: 'switching'
        },
        {
          caption: 'Step 4: Charlie answers 200 OK! B2BUA sends NOTIFY (SIP/2.0 200 OK) to Alice, splices Leg B <-> Leg C, and Alice hangs up Leg A with BYE.',
          legs: 'Leg B + Leg C (Active)',
          legsSub: 'Leg A closed (BYE)',
          bridge: 'Leg B <-> Leg C',
          bridgeSub: 'Bob talks to Charlie',
          sdp: 'NOTIFY 200 OK + BYE A',
          sdpSub: 'Transfer complete',
          billing: 'Transferred',
          billingSub: 'Alice out of path',
          trace: 'Charlie -> B2BUA: 200 OK -> ACK\nB2BUA -> Alice: NOTIFY (message/sipfrag: SIP/2.0 200 OK)\nAlice -> B2BUA: BYE [Leg A]\nBridge Table: slot[B] <-> slot[C] (Full duplex)',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'Leg A -> BYE (Done)', state: 'dashed' },
            topRight: { name: 'Bob (1002)', sub: 'Bridged to Charlie', state: 'ok' },
            botRight: { name: 'Charlie (1003)', sub: 'Leg C Active (200 OK)', state: 'ok' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'BYE (Leg A)', kind: 'risk' }, { from: 'C', to: 'TR', label: 'RTP Leg B', kind: 'ok' }, { from: 'C', to: 'BR', label: 'RTP Leg C', kind: 'ok' }],
          bridgeLabel: 'Blind Transfer Complete: Leg B <-> Leg C',
          bridgeActive: 'bc'
        }
      ]
    },

    'attended-transfer': {
      title: 'Attended Transfer (Bridge Swap + Replaces RFC 3891)',
      steps: [
        {
          caption: 'Step 1: Call 1 is active — Alice speaks to Bob across Leg A1 <-> Leg B1.',
          legs: 'Call 1: A1 + B1',
          legsSub: 'Single active call',
          bridge: 'A1 <-> B1',
          bridgeSub: 'Normal conversation',
          sdp: 'Call 1: sendrecv',
          sdpSub: 'Cid-A1 / Cid-B1',
          billing: 'Call 1 Active',
          billingSub: 'Pre-consult',
          trace: 'Call 1 Active:\n  Leg A1 (Alice) <-> Bridge <-> Leg B1 (Bob)',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'Call 1: Leg A1 active', state: 'ok' },
            topRight: { name: 'Bob · Leg B1', sub: 'Speaking with Alice', state: 'ok' },
            botRight: { name: 'Charlie · Leg B2', sub: 'Not yet dialed', state: 'dashed' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'Leg A1 RTP', kind: 'ok' }, { from: 'C', to: 'TR', label: 'Leg B1 RTP', kind: 'ok' }],
          bridgeLabel: 'Call 1 Bridged: Leg A1 <-> Leg B1',
          bridgeActive: 'ab'
        },
        {
          caption: 'Step 2: Alice puts Bob on Hold (re-INVITE a=sendonly on Leg A1). B2BUA injects MoH into Leg B1 so Bob waits comfortably.',
          legs: 'Call 1: A1 (Hold) + B1 (MoH)',
          legsSub: 'Bob parked safely',
          bridge: 'MoH -> Leg B1',
          bridgeSub: 'A1 paused',
          sdp: 'A1: sendonly',
          sdpSub: 'B1 receives MoH',
          billing: 'Call 1 Held',
          billingSub: 'Ready to consult',
          trace: 'Alice -> B2BUA: re-INVITE [Leg A1] (a=sendonly) -> 200 OK (a=recvonly)\nBridge: Local MoH -> Leg B1 (Bob)',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'Call 1 Held (sendonly)', state: 'key' },
            topRight: { name: 'Bob · Leg B1', sub: 'Listening to MoH', state: 'normal' },
            botRight: { name: 'Charlie · Leg B2', sub: 'About to consult', state: 'dashed' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'Hold A1 (sendonly)', kind: 'hot' }, { from: 'C', to: 'TR', label: 'MoH -> Leg B1', kind: 'info' }],
          bridgeLabel: 'Leg B1 on MoH · Alice free for Call 2',
          bridgeActive: 'switching'
        },
        {
          caption: 'Step 3: Alice dials Charlie on Call 2 (Leg A2 <-> Leg B2). Charlie answers 200 OK and confirms he is ready to speak with Bob.',
          legs: '4 Legs (A1,B1 + A2,B2)',
          legsSub: 'Consultative call live',
          bridge: 'MoH->B1 | A2<->B2',
          bridgeSub: 'Two active calls on PBX',
          sdp: 'A2<->B2: sendrecv',
          sdpSub: 'B1 still on MoH',
          billing: 'Consult Live',
          billingSub: 'Both B1 & B2 anchored',
          trace: 'Call 1: Leg A1 (held) | MoH -> Leg B1 (Bob)\nCall 2: Leg A2 (Alice) <-> Bridge <-> Leg B2 (Charlie, 200 OK)\nKey insight: BOTH Bob (B1) and Charlie (B2) already terminate on the PBX bridge!',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'A1 Held · A2 Talking', state: 'ok' },
            topRight: { name: 'Bob · Leg B1', sub: 'Anchored (MoH)', state: 'normal' },
            botRight: { name: 'Charlie · Leg B2', sub: 'Anchored (200 OK)', state: 'ok' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'Call 2: Leg A2', kind: 'ok' }, { from: 'C', to: 'BR', label: 'Call 2: Leg B2', kind: 'ok' }],
          bridgeLabel: 'Consult Live: MoH -> B1 | A2 <-> B2',
          bridgeActive: 'consult'
        },
        {
          caption: 'Step 4: Alice clicks Complete Transfer, sending REFER on Call 1 with Refer-To carrying ?Replaces=<Call2-Dialog-ID> (RFC 3891).',
          legs: 'REFER + Replaces',
          legsSub: 'Linking Call 1 & Call 2',
          bridge: 'Swapping B1 <-> B2',
          bridgeSub: 'Zero new INVITEs',
          sdp: 'RFC 3891 Replaces',
          sdpSub: 'Atomic bridge splice',
          billing: 'Splicing...',
          billingSub: '202 Accepted',
          trace: 'Alice -> B2BUA: REFER [on Leg A1]\n  Refer-To: <sip:1003@pbx.local?Replaces=cid-A2%3Bto-tag%3Dp2%3Bfrom-tag%3Da2>\nB2BUA -> Alice: 202 Accepted\nB2BUA looks up Call 2 dialog -> finds Leg B2 already anchored!',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'REFER ?Replaces=A2', state: 'key' },
            topRight: { name: 'Bob · Leg B1', sub: 'Stopping MoH...', state: 'key' },
            botRight: { name: 'Charlie · Leg B2', sub: 'Matched by Replaces', state: 'key' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'REFER (?Replaces=A2)', kind: 'hot' }],
          bridgeLabel: 'Atomic Bridge Swap Preparing: Leg B1 <-> Leg B2',
          bridgeActive: 'switching'
        },
        {
          caption: 'Step 5: Complete! B2BUA stops MoH, splices Leg B1 <-> Leg B2 directly inside its RTP bridge (NO new INVITE to Bob or Charlie), and sends BYE to Alice\'s A1 & A2.',
          legs: 'Leg B1 + Leg B2 ONLY',
          legsSub: 'A1 & A2 closed (BYE)',
          bridge: 'Leg B1 <-> Leg B2',
          bridgeSub: 'Direct PBX splice',
          sdp: 'B1 & B2 intact',
          sdpSub: '0 new INVITEs placed',
          billing: 'Transfer Complete',
          billingSub: 'Bob & Charlie live',
          trace: 'B2BUA Bridge Action:\n  1. Stop MoH on Leg B1\n  2. Rewire RTP forwarding table: slot[B1] <-> slot[B2]\n  3. Send BYE on Leg A1 & BYE on Leg A2 -> Alice exits cleanly\nResult: Bob and Charlie converse seamlessly on existing dialogs!',
          nodes: {
            left: { name: 'Alice (1001)', sub: 'BYE A1 + BYE A2', state: 'dashed' },
            topRight: { name: 'Bob · Leg B1', sub: 'Bridged to Charlie!', state: 'ok' },
            botRight: { name: 'Charlie · Leg B2', sub: 'Bridged to Bob!', state: 'ok' }
          },
          arrows: [{ from: 'C', to: 'L', label: 'BYE A1 & BYE A2', kind: 'risk' }, { from: 'C', to: 'TR', label: 'RTP Leg B1', kind: 'ok' }, { from: 'C', to: 'BR', label: 'RTP Leg B2', kind: 'ok' }],
          bridgeLabel: 'BRIDGE SWAPPED: Leg B1 <-> Leg B2 (0 New INVITEs)',
          bridgeActive: 'bc'
        }
      ]
    },

    'mix-minus': {
      title: '3-Party Mix-Minus Conference (O_i = S - X_i)',
      steps: [
        {
          caption: 'Step 1: Alice, Bob, and Charlie dial Conference Bridge 3000. Each terminates an independent RTP leg on the B2BUA MCU.',
          legs: '3 Legs (A, B, C)',
          legsSub: 'Conf room 3000',
          bridge: 'MCU 3-Way Room',
          bridgeSub: '20 ms frame clock',
          sdp: 'G.711 / Opus / G.711',
          sdpSub: 'Mixed codecs allowed',
          billing: 'Conf Active',
          billingSub: '3 participants',
          trace: 'Room 3000 Members:\n  Leg A (Alice):   G.711 PCMU 8 kHz\n  Leg B (Bob):     Opus 48 kHz (resampled to 8 kHz PCM)\n  Leg C (Charlie): G.711 PCMU 8 kHz',
          mixSamples: { a: 420, b: -180, c: 310, phase: 'decode' },
          nodes: {
            left: { name: 'Alice (X_A = +420)', sub: 'Joined Room 3000', state: 'ok' },
            topRight: { name: 'Bob (X_B = -180)', sub: 'Joined Room 3000', state: 'ok' },
            botRight: { name: 'Charlie (X_C = +310)', sub: 'Joined Room 3000', state: 'ok' }
          },
          arrows: [{ from: 'L', to: 'C', label: 'X_A (+420)', kind: 'info' }, { from: 'TR', to: 'C', label: 'X_B (-180)', kind: 'info' }, { from: 'BR', to: 'C', label: 'X_C (+310)', kind: 'info' }],
          bridgeLabel: 'Decode all 3 legs to 16-bit Linear PCM',
          bridgeActive: 'mix'
        },
        {
          caption: 'Step 2: MCU computes the single shared linear sum S = X_A + X_B + X_C = +420 + (-180) + (+310) = +550. Broadcasting S directly would echo every speaker back to themselves!',
          legs: '3 Legs -> 1 Sum Bus',
          legsSub: 'Linear PCM addition',
          bridge: 'S = +550',
          bridgeSub: 'Do NOT broadcast S!',
          sdp: '16-bit Linear PCM',
          sdpSub: 'O(N) single sum',
          billing: 'Warning if Naive',
          billingSub: '200 ms self-echo risk',
          trace: 'Linear PCM Frame Sample t:\n  X_A = +420 | X_B = -180 | X_C = +310\n  Total Sum S = 420 - 180 + 310 = +550\n  [!] If we send S (+550) to Alice, she hears her own +420 echoed 200 ms late -> speakerphone howl!',
          mixSamples: { a: 420, b: -180, c: 310, phase: 'sum' },
          nodes: {
            left: { name: 'Alice (X_A = +420)', sub: 'Would hear echo if S sent', state: 'normal' },
            topRight: { name: 'Bob (X_B = -180)', sub: 'Would hear echo if S sent', state: 'normal' },
            botRight: { name: 'Charlie (X_C = +310)', sub: 'Would hear echo if S sent', state: 'normal' }
          },
          arrows: [{ from: 'L', to: 'C', label: '+420', kind: 'hot' }, { from: 'TR', to: 'C', label: '-180', kind: 'hot' }, { from: 'BR', to: 'C', label: '+310', kind: 'hot' }],
          bridgeLabel: 'Total Sum S = X_A + X_B + X_C = +550',
          bridgeActive: 'mix'
        },
        {
          caption: 'Step 3: Mix-Minus Subtraction! For each speaker i, the MCU computes O_i = S - X_i: Alice gets +130 (B+C), Bob gets +730 (A+C), Charlie gets +240 (A+B).',
          legs: '3 Unique Output Mixes',
          legsSub: 'Zero self-echo',
          bridge: 'O_i = S - X_i',
          bridgeSub: 'A:+130 B:+730 C:+240',
          sdp: 'Re-Encoded per Leg',
          sdpSub: 'Clean conference',
          billing: 'Mix-Minus Live',
          billingSub: 'Zero feedback loop',
          trace: 'Mix-Minus Per-Leg Subtraction (S = +550):\n  O_A = S - X_A = 550 -  420 = +130  (Bob + Charlie only)\n  O_B = S - X_B = 550 -(-180)= +730  (Alice + Charlie only)\n  O_C = S - X_C = 550 -  310 = +240  (Alice + Bob only)\nRe-encode each O_i to its leg codec & transmit 20 ms RTP!',
          mixSamples: { a: 420, b: -180, c: 310, phase: 'minus' },
          nodes: {
            left: { name: 'Alice Out (+130)', sub: 'Hears Bob + Charlie', state: 'ok' },
            topRight: { name: 'Bob Out (+730)', sub: 'Hears Alice + Charlie', state: 'ok' },
            botRight: { name: 'Charlie Out (+240)', sub: 'Hears Alice + Bob', state: 'ok' }
          },
          arrows: [{ from: 'C', to: 'L', label: 'O_A = B+C (+130)', kind: 'ok' }, { from: 'C', to: 'TR', label: 'O_B = A+C (+730)', kind: 'ok' }, { from: 'C', to: 'BR', label: 'O_C = A+B (+240)', kind: 'ok' }],
          bridgeLabel: 'Mix-Minus Complete: O_A=+130 | O_B=+730 | O_C=+240',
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
            { lbl: 'X_A', val: mix.a, col: 'var(--info)' },
            { lbl: 'X_B', val: mix.b, col: 'var(--info)' },
            { lbl: 'X_C', val: mix.c, col: 'var(--info)' }
          ]
        : mix.phase === 'sum'
        ? [
            { lbl: 'X_A', val: mix.a, col: 'var(--info)' },
            { lbl: 'X_B', val: mix.b, col: 'var(--info)' },
            { lbl: 'X_C', val: mix.c, col: 'var(--info)' },
            { lbl: 'Sum S', val: s, col: 'var(--accent)' }
          ]
        : [
            { lbl: 'Sum S', val: s, col: 'var(--accent)' },
            { lbl: 'O_A (B+C)', val: oA, col: 'var(--ok)' },
            { lbl: 'O_B (A+C)', val: oB, col: 'var(--ok)' },
            { lbl: 'O_C (A+B)', val: oC, col: 'var(--ok)' }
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
      <text x="40" y="328" font-size="11" font-weight="600" class="mono" fill="var(--accent)">PCM</text>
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
        <text x="430" y="176" text-anchor="middle" font-size="11" class="mono" fill="var(--ok)">SPLICED</text>`;
    } else if (step.bridgeActive === 'moh') {
      bridgeInner = `<path class="ve-e is-hot" d="M 548 214 C 482 214, 482 132, 558 132" style="color:var(--accent)" marker-end="url(#l5-ah)" />
        <text x="424" y="176" text-anchor="middle" font-size="11" class="mono" fill="var(--accent)">MoH -&gt; B</text>`;
    } else if (step.bridgeActive === 'consult') {
      bridgeInner = `<path class="ve-e is-ok" d="M 354 176 L 564 214" style="color:var(--ok)" marker-end="url(#l5-ah)" marker-start="url(#l5-ah)" />
        <text x="460" y="142" text-anchor="middle" font-size="10.5" class="mono dim">MoH -&gt; B1 | A2 &harr; B2</text>`;
    } else if (step.bridgeActive === 'early-rtp') {
      bridgeInner = `<path class="ve-e is-ok" d="M 564 132 L 354 166" style="color:var(--ok)" marker-end="url(#l5-ah)" />
        <text x="460" y="198" text-anchor="middle" font-size="10.5" class="mono dim">1-Way Downstream Only</text>`;
    } else if (step.bridgeActive === 'mix' || step.bridgeActive === 'mix-out') {
      const col = step.bridgeActive === 'mix-out' ? 'var(--ok)' : 'var(--accent)';
      bridgeInner = `
        <circle cx="460" cy="172" r="30" fill="var(--surface-2)" stroke="${col}" stroke-width="2" />
        <text x="460" y="168" text-anchor="middle" font-size="12" font-weight="600" class="mono">${step.bridgeActive === 'mix-out' ? 'S - X_i' : 'Sum S'}</text>
        <text x="460" y="185" text-anchor="middle" font-size="10" class="mono dim">+550</text>
      `;
    } else {
      bridgeInner = `<text x="460" y="176" text-anchor="middle" font-size="11" class="mono dim">Signaling state transitioning...</text>`;
    }

    svg.innerHTML = `
      <defs>
        <marker id="l5-ah" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="currentColor" />
        </marker>
      </defs>

      <rect class="ve-bnd" x="14" y="14" width="206" height="266" rx="6" />
      <text class="ve-bnd-t" x="26" y="34">Leg A / Caller</text>

      <rect class="ve-bnd" x="304" y="14" width="312" height="266" rx="6" />
      <text class="ve-bnd-t" x="318" y="34">B2BUA Signaling + RTP Bridge</text>

      <rect class="ve-bnd" x="688" y="14" width="218" height="266" rx="6" />
      <text class="ve-bnd-t" x="702" y="34">Peer Legs / Media Apps</text>

      <!-- Left Node -->
      <g class="${nodeBoxClass(step.nodes.left.state)}">
        <rect class="box" x="28" y="114" width="176" height="76" rx="6" />
        <text x="116" y="144" text-anchor="middle" font-size="13.5" font-weight="600">${escapeXml(step.nodes.left.name)}</text>
        <text x="116" y="165" text-anchor="middle" font-size="10.5" class="mono dim">${escapeXml(step.nodes.left.sub)}</text>
      </g>

      <!-- Center B2BUA Bridge -->
      <g class="ve-n is-key">
        <rect class="box" x="320" y="58" width="280" height="202" rx="6" />
        <text x="460" y="84" text-anchor="middle" font-size="13.5" font-weight="600">B2BUA Core &amp; RTP Bridge</text>
        <text x="460" y="104" text-anchor="middle" font-size="10.5" class="mono dim">${escapeXml(step.bridgeLabel)}</text>
        ${bridgeInner}
      </g>

      <!-- Top Right Node -->
      <g class="${nodeBoxClass(step.nodes.topRight.state)}">
        <rect class="box" x="704" y="68" width="186" height="76" rx="6" />
        <text x="797" y="98" text-anchor="middle" font-size="13.5" font-weight="600">${escapeXml(step.nodes.topRight.name)}</text>
        <text x="797" y="119" text-anchor="middle" font-size="10.5" class="mono dim">${escapeXml(step.nodes.topRight.sub)}</text>
      </g>

      <!-- Bottom Right Node -->
      <g class="${nodeBoxClass(step.nodes.botRight.state)}">
        <rect class="box" x="704" y="176" width="186" height="76" rx="6" />
        <text x="797" y="206" text-anchor="middle" font-size="13.5" font-weight="600">${escapeXml(step.nodes.botRight.name)}</text>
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
        ? 'Attended Transfer: Verified'
        : 'Attended Transfer: Step to end';
    }
    if (chkMix) {
      chkMix.dataset.st = state.completed.has('mix-minus') ? 'ok' : '';
      chkMix.textContent = state.completed.has('mix-minus')
        ? '3-Party Mix-Minus: Verified'
        : '3-Party Mix-Minus: Step to end';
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
        badge.textContent = 'Lab Challenge Verified';
      } else {
        badge.dataset.st = 'info';
        badge.textContent = 'Challenge: Complete Attended Transfer & 3-Party Mix-Minus';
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
