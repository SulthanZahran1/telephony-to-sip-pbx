/* Module 04 Interactive Lab: Proxy vs B2BUA, dialplan, parallel forking, and CDR sandbox
 * Pure local JavaScript state machine with live SVG topology, SIP wire trace,
 * SQL CDR JSON generation, and SocraticTutor.recordLabPass verification.
 */
(() => {
  const MODULE_ID = 'm4-proxy-vs-b2bua';

  const DIALPLAN_ROUTES = {
    '1001': {
      rule: '^1[0-9]{3}$ -> internal_ext',
      label: 'Alice desk (1001)',
      targets: [{ ext: '1001', label: 'Alice desk', ip: '10.0.1.15:5060', rtp: 16400 }],
      localOnly: false,
      ringSec: 11,
      note: 'Single AoR binding in Redis location table.'
    },
    '1002': {
      rule: '^1[0-9]{3}$ -> internal_multi_aor',
      label: 'Bob multi-device (1002)',
      targets: [
        { ext: '1002-desk', label: 'Bob desk', ip: '10.0.2.28:5060', rtp: 18200 },
        { ext: '1002-mob', label: 'Bob mobile', ip: '198.51.100.44:51902', rtp: 24110 }
      ],
      localOnly: false,
      ringSec: 9,
      note: 'Two contacts registered under sip:1002@pbx.local (parallel ring).'
    },
    '2000': {
      rule: '^2000$ -> ring_group_sales',
      label: 'Sales ring group (2000)',
      targets: [
        { ext: '1001', label: 'Sales · 1001', ip: '10.0.1.15:5060', rtp: 16400 },
        { ext: '1002', label: 'Sales · 1002', ip: '10.0.2.28:5060', rtp: 18200, winner: true },
        { ext: '1003', label: 'Sales · 1003', ip: '10.0.3.41:5060', rtp: 19600 }
      ],
      localOnly: false,
      ringSec: 14,
      note: 'Parallel forking across 3 agents; first 200 OK wins and losing branches get CANCEL.'
    },
    '*97': {
      rule: '^\\*97$ -> app_voicemail_ivr',
      label: 'Voicemail / IVR (*97)',
      targets: [{ ext: 'IVR', label: 'Local media app', ip: '127.0.0.1:local', rtp: 30000 }],
      localOnly: true,
      ringSec: 1,
      note: 'Requires B2BUA to answer Leg A locally with 200 OK, stream WAV prompts, and read RFC 4733 DTMF.'
    },
    '+14155550199': {
      rule: '^\\+[1-9][0-9]{6,14}$ -> outbound_itsp_trunk',
      label: 'ITSP trunk (+14155550199)',
      targets: [{ ext: 'ITSP', label: 'Carrier trunk', ip: '192.0.2.50:5061', rtp: 42100 }],
      localOnly: false,
      ringSec: 12,
      note: 'E.164 normalization, Caller-ID / P-Asserted-Identity rewrite, and outbound ACL check.'
    },
    '911': {
      rule: '^911$ -> priority_e911_override',
      label: 'Emergency PSAP (911)',
      targets: [{ ext: 'E911', label: 'PSAP trunk', ip: '192.0.2.91:5061', rtp: 49900 }],
      localOnly: false,
      ringSec: 4,
      note: 'Evaluated first in dialplan; bypasses toll ACLs and attaches registered street address (PIDF-LO).'
    }
  };

  const state = {
    mode: 'proxy',
    dial: '1001',
    outcome: 'answered',
    seenB2bua2000: false,
    seenAnswered2000: false,
    seenUnanswered2000: false,
    passed: false
  };

  /* Sync flow dots inside Before/After static diagram on ve:view */
  const wireBeforeAfterFlow = () => {
    const host = document.getElementById('view-proxy-b2bua');
    if (!host) return;
    const sync = () => {
      const view = host.dataset.view || 'before';
      for (const p of host.querySelectorAll('.only-before [data-flow]')) {
        p.dataset.flowActive = view === 'before' ? 'true' : 'false';
      }
      for (const p of host.querySelectorAll('.only-after [data-flow]')) {
        p.dataset.flowActive = view === 'after' ? 'true' : 'false';
      }
    };
    host.addEventListener('ve:view', sync);
    sync();
  };

  const escapeXml = (str) =>
    String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const computeSimulation = () => {
    const route = DIALPLAN_ROUTES[state.dial] || DIALPLAN_ROUTES['1001'];
    const isB2BUA = state.mode === 'b2bua';
    const isFork = route.targets.length > 1;
    const proxyCannotAnswer = !isB2BUA && route.localOnly;
    const winnerIdx = Math.max(0, route.targets.findIndex((t) => t.winner));

    const cidA = 'cid-A-8841@10.0.1.15';
    const legBCids = isB2BUA
      ? route.targets.map((_, i) => `cid-B${i + 1}-${3091 + i}@pbx.local`)
      : route.targets.map(() => cidA);

    let ringSec = route.ringSec;
    let talkSec = 0;
    let duration = ringSec;
    let billsec = 0;
    let disposition = 'ANSWERED';
    let dispLabel = 'Answered';
    let q850 = 16;
    let q850Text = 'Normal clearing';
    let billingIntegrity = 'clean';
    let mediaState = isB2BUA ? 'Anchored (:30000 <-> :30002)' : 'Direct peer RTP';
    let summary = '';

    if (proxyCannotAnswer) {
      disposition = 'FAILED_501';
      dispLabel = 'Failed (501)';
      ringSec = 0;
      duration = 0;
      billsec = 0;
      q850 = 79;
      q850Text = 'Service not implemented';
      mediaState = 'Blocked (no media stack)';
      summary = 'A SIP proxy cannot answer Leg A locally to play voicemail prompts or collect RFC 4733 DTMF. Switch to B2BUA mode so the PBX can answer 200 OK and stream media.';
    } else if (state.outcome === 'answered') {
      talkSec = 42;
      duration = ringSec + talkSec;
      billsec = talkSec;
      disposition = 'ANSWERED';
      dispLabel = 'Answered';
      q850 = 16;
      q850Text = 'Normal clearing';
      summary = isB2BUA
        ? `B2BUA matched "${route.rule}", terminated Leg A (${cidA}), and originated ${route.targets.length} Leg B dialog(s). ${isFork ? `${route.targets[winnerIdx].label} answered first; losing branches received CANCEL and 487.` : 'RTP stayed anchored on :30000 <-> :30002.'}`
        : `Proxy forwarded one Call-ID (${cidA}) to the target(s). RTP bypassed the proxy directly between endpoints, and Via/Contact/SDP stayed visible.`;
    } else if (state.outcome === 'busy') {
      ringSec = 6;
      duration = 6;
      billsec = 0;
      disposition = 'BUSY';
      dispLabel = 'Busy';
      q850 = 17;
      q850Text = 'User busy';
      mediaState = 'No RTP established';
      summary = `Target returned 486 Busy Here (Q.850 cause 17). Without a 200 OK, answer_time is null and billsec is 0 s (duration = ${duration} s).`;
    } else if (state.outcome === 'cancel') {
      ringSec = 9;
      duration = 9;
      billsec = 0;
      disposition = 'NO ANSWER';
      dispLabel = 'No answer';
      q850 = 16;
      q850Text = 'Originator cancel (487)';
      mediaState = 'Cancelled before 200 OK';
      summary = `Caller hung up after ${ringSec} s of ringing. Because no 200 OK confirmed the dialog, the core sent CANCEL (not BYE) to ${route.targets.length} pending branch(es) and received 487 Request Terminated. Billsec is 0 s.`;
    } else if (state.outcome === 'rtp_timeout') {
      talkSec = 27;
      if (isB2BUA) {
        const timeoutDetect = 30;
        duration = ringSec + talkSec + timeoutDetect;
        billsec = talkSec + timeoutDetect;
        disposition = 'ANSWERED';
        dispLabel = 'Answered';
        q850 = 102;
        q850Text = 'Media timeout';
        billingIntegrity = 'clean_rtp_watchdog';
        mediaState = 'Timeout -> BYE sent';
        summary = 'Caller battery died after 27 s without sending BYE. Because the B2BUA anchors RTP on :30000, the watchdog detected 30 s of silence, sent BYE on Leg B, and closed the CDR.';
      } else {
        duration = 14400;
        billsec = 14386;
        disposition = 'GHOST_ACTIVE';
        dispLabel = 'Ghost call';
        q850 = 0;
        q850Text = 'Unclosed dialog';
        billingIntegrity = 'corrupt_ghost_call';
        mediaState = 'Blind (direct RTP stopped)';
        summary = 'Caller battery died without sending BYE. Because RTP bypassed the SIP proxy, the proxy never saw audio stop and left a ghost call open in billing.';
      }
    }

    const startTs = '2026-12-16T10:15:00Z';
    const ansTs = billsec > 0 ? `2026-12-16T10:15:${String(ringSec).padStart(2, '0')}Z` : null;
    const endSecTotal = duration;
    const endMin = 15 + Math.floor(endSecTotal / 60);
    const endSec = endSecTotal % 60;
    const endTs =
      disposition === 'GHOST_ACTIVE'
        ? null
        : `2026-12-16T10:${String(endMin).padStart(2, '0')}:${String(endSec).padStart(2, '0')}Z`;

    const cdrObj = {
      cdr_id: `cdr-${state.mode}-${state.dial.replace(/[^0-9a-z]/gi, '')}-${state.outcome}`,
      architecture: isB2BUA ? 'B2BUA' : 'STATEFUL_PROXY',
      call_id_leg_a: cidA,
      call_id_leg_b: proxyCannotAnswer ? null : route.localOnly ? 'local-ivr-channel' : legBCids[winnerIdx],
      src: '1001',
      dst: state.dial,
      dialplan_rule: route.rule,
      start_time: startTs,
      answer_time: ansTs,
      end_time: endTs,
      duration_sec: duration,
      billsec: billsec,
      disposition,
      hangup_cause_q850: `${q850} (${q850Text})`,
      billing_integrity: billingIntegrity
    };

    const traceLines = [
      `# Dialplan match: ${route.rule}`,
      `# Location lookup: ${route.targets.map((t) => `${t.ext}@${t.ip}`).join(', ')}`,
      ''
    ];
    if (proxyCannotAnswer) {
      traceLines.push(
        `Alice  --> Proxy : INVITE sip:*97@pbx.local [Call-ID: ${cidA}]`,
        `Proxy  --> Alice : 501 Not Implemented (proxy cannot terminate IVR media)`,
        `Alice  --> Proxy : ACK sip:*97@pbx.local`
      );
    } else if (route.localOnly && isB2BUA) {
      traceLines.push(
        `Alice  --> B2BUA : INVITE sip:*97@pbx.local [Leg A: ${cidA}]`,
        `B2BUA  --> Alice : 200 OK (SDP c=203.0.113.10 m=audio 30000)`,
        `Alice  --> B2BUA : ACK`,
        `B2BUA  <=> Alice : RTP audio prompt ("You have 2 new messages...") + RFC 4733 DTMF`,
        state.outcome === 'rtp_timeout'
          ? `[+57s] B2BUA RTP watchdog: 0 packets for 30 s -> tear down Leg A and write CDR`
          : `Alice  --> B2BUA : BYE [Leg A: ${cidA}] -> 200 OK`
      );
    } else {
      traceLines.push(
        `Alice  --> ${isB2BUA ? 'B2BUA' : 'Proxy'} : INVITE sip:${state.dial}@pbx.local [Call-ID: ${cidA}]`,
        `${isB2BUA ? 'B2BUA' : 'Proxy'}  --> Alice : 100 Trying`
      );
      route.targets.forEach((t, idx) => {
        traceLines.push(
          `${isB2BUA ? 'B2BUA' : 'Proxy'}  --> ${t.ext.padEnd(9)} : INVITE sip:${t.ext}@${t.ip} [${isB2BUA ? `Leg B${idx + 1}: ` : 'Same: '}${legBCids[idx]}]`
        );
      });
      if (state.outcome === 'busy') {
        route.targets.forEach((t) => {
          traceLines.push(`${t.ext.padEnd(9)} --> ${isB2BUA ? 'B2BUA' : 'Proxy'} : 486 Busy Here (Q.850;cause=17)`);
        });
        traceLines.push(`${isB2BUA ? 'B2BUA' : 'Proxy'}  --> Alice : 486 Busy Here -> ACK (billsec = 0)`);
      } else if (state.outcome === 'cancel') {
        traceLines.push(`Targets --> Alice : 180 Ringing (${ringSec} s)`);
        traceLines.push(`Alice  --> ${isB2BUA ? 'B2BUA' : 'Proxy'} : CANCEL [Call-ID: ${cidA}]`);
        route.targets.forEach((t, idx) => {
          traceLines.push(`${isB2BUA ? 'B2BUA' : 'Proxy'}  --> ${t.ext.padEnd(9)} : CANCEL [${legBCids[idx]}] -> 200 OK + 487 Request Terminated`);
        });
        traceLines.push(`${isB2BUA ? 'B2BUA' : 'Proxy'}  --> Alice : 487 Request Terminated -> ACK (billsec = 0)`);
      } else {
        const win = route.targets[winnerIdx];
        traceLines.push(`Targets --> Alice : 180 Ringing (${ringSec} s)`);
        traceLines.push(`${win.ext.padEnd(9)} --> ${isB2BUA ? 'B2BUA' : 'Proxy'} : 200 OK (winner, SDP ${win.ip}:${win.rtp})`);
        traceLines.push(`${isB2BUA ? 'B2BUA' : 'Proxy'}  --> Alice : 200 OK (SDP ${isB2BUA ? '203.0.113.10:30000' : `${win.ip}:${win.rtp}`}) -> ACK`);
        if (isFork) {
          route.targets.forEach((t, idx) => {
            if (idx !== winnerIdx) {
              traceLines.push(`${isB2BUA ? 'B2BUA' : 'Proxy'}  --> ${t.ext.padEnd(9)} : CANCEL [${legBCids[idx]}] -> 487 Request Terminated`);
            }
          });
        }
        if (state.outcome === 'answered') {
          traceLines.push(
            isB2BUA
              ? `[+42s] RTP bridge active (:30000 <-> :30002), Alice sends BYE -> B2BUA sends BYE on Leg B`
              : `[+42s] Direct RTP (Alice <-> ${win.ext}), Alice sends BYE -> Proxy forwards BYE`
          );
        } else if (state.outcome === 'rtp_timeout') {
          traceLines.push(
            isB2BUA
              ? `[+27s] Alice battery dies (0 RTP packets, no BYE sent)\n[+57s] B2BUA RTP watchdog fires -> sends BYE to ${win.ext} [${legBCids[winnerIdx]}] -> CDR closed`
              : `[+27s] Alice battery dies (0 RTP packets, no BYE sent)\n[+?? ] Proxy sees no media and no BYE -> ghost call stays open`
          );
        }
      }
    }

    return {
      route,
      isB2BUA,
      isFork,
      proxyCannotAnswer,
      winnerIdx,
      cidA,
      legBCids,
      duration,
      billsec,
      disposition,
      dispLabel,
      q850,
      q850Text,
      mediaState,
      summary,
      cdrObj,
      traceText: traceLines.join('\n')
    };
  };

  const renderSvg = (sim) => {
    const svg = document.getElementById('lab04-svg');
    if (!svg) return;
    const targets = sim.route.targets;
    const count = targets.length;
    const ys = count === 1 ? [170] : count === 2 ? [110, 232] : [76, 170, 264];

    const coreTitle = sim.isB2BUA ? 'B2BUA PBX core' : 'Stateful SIP proxy';
    const coreSub = sim.isB2BUA
      ? 'UAS Leg A | Dialplan | UAC Leg B'
      : 'Single Call-ID | No media stack';
    const coreClass = sim.proxyCannotAnswer
      ? 've-n is-risk'
      : sim.isB2BUA
      ? 've-n is-key'
      : 've-n';

    const targetSvg = targets
      .map((t, idx) => {
        const cy = ys[idx];
        const isWinner =
          !sim.proxyCannotAnswer &&
          (state.outcome === 'answered' || state.outcome === 'rtp_timeout') &&
          idx === sim.winnerIdx;
        const isCancelled =
          !sim.proxyCannotAnswer &&
          (state.outcome === 'cancel' ||
            ((state.outcome === 'answered' || state.outcome === 'rtp_timeout') &&
              sim.isFork &&
              idx !== sim.winnerIdx));
        const isBusy = !sim.proxyCannotAnswer && state.outcome === 'busy';

        let boxCls = 've-n';
        let edgeCls = 've-e is-sig is-info';
        let edgeColor = 'var(--info)';
        let edgeLabel = sim.isB2BUA ? `Leg B${idx + 1}` : 'Same CID';
        let sub2 = t.ip;

        if (sim.proxyCannotAnswer) {
          boxCls = 've-n is-dashed';
          edgeCls = 've-e is-sig is-risk';
          edgeColor = 'var(--risk)';
          edgeLabel = '501 unreachable';
        } else if (isWinner) {
          boxCls = state.outcome === 'rtp_timeout' && !sim.isB2BUA ? 've-n is-risk' : 've-n is-ok';
          edgeCls = 've-e is-ok';
          edgeColor = 'var(--ok)';
          edgeLabel = sim.isB2BUA ? `200 OK · ${sim.legBCids[idx].slice(0, 11)}` : '200 OK (same CID)';
          sub2 = state.outcome === 'rtp_timeout' && sim.isB2BUA ? 'BYE via RTP timeout' : `Winner · RTP :${t.rtp}`;
        } else if (isCancelled) {
          boxCls = 've-n is-dashed';
          edgeCls = 've-e is-sig is-risk';
          edgeColor = 'var(--risk)';
          edgeLabel = 'CANCEL -> 487';
          sub2 = 'Stopped ringing';
        } else if (isBusy) {
          boxCls = 've-n is-risk';
          edgeCls = 've-e is-sig is-risk';
          edgeColor = 'var(--risk)';
          edgeLabel = '486 Busy Here';
          sub2 = 'Q.850 cause 17';
        }

        return `
          <path class="${edgeCls}" d="M 556 ${sim.isB2BUA ? 148 : 138} C 618 ${sim.isB2BUA ? 148 : 138}, 624 ${cy}, 694 ${cy}" style="color:${edgeColor}" marker-end="url(#l4-ah)" />
          <text x="626" y="${cy - 10}" text-anchor="middle" font-size="10.5" class="mono">${escapeXml(edgeLabel)}</text>
          <g class="${boxCls}">
            <rect class="box" x="698" y="${cy - 30}" width="194" height="60" rx="6" />
            <text x="795" y="${cy - 6}" text-anchor="middle" font-size="13" font-weight="500">${escapeXml(t.label)}</text>
            <text x="795" y="${cy + 13}" text-anchor="middle" font-size="10.5" class="mono dim">${escapeXml(sub2)}</text>
          </g>
        `;
      })
      .join('');

    const winY = ys[sim.winnerIdx] ?? 170;
    let mediaOverlay = '';
    if (!sim.proxyCannotAnswer && (state.outcome === 'answered' || state.outcome === 'rtp_timeout')) {
      if (sim.isB2BUA) {
        const dead = state.outcome === 'rtp_timeout';
        const rtpStroke = dead ? 'is-risk' : 'is-ok';
        const rtpColor = dead ? 'var(--risk)' : 'var(--ok)';
        mediaOverlay = `
          <g class="ve-n ${dead ? 'is-risk' : 'is-ok'}">
            <rect class="box" x="326" y="216" width="230" height="64" rx="6" />
            <text x="441" y="241" text-anchor="middle" font-size="12.5" font-weight="500">${dead ? 'RTP watchdog tripped' : 'RTP media bridge'}</text>
            <text x="441" y="260" text-anchor="middle" font-size="10.5" class="mono dim">${dead ? '0 pkt for 30 s -> BYE Leg B' : ':30000 (Leg A) <-> :30002 (Leg B)'}</text>
          </g>
          <path class="ve-e ${rtpStroke}" d="M 110 206 L 110 248 L 322 248" style="color:${rtpColor}" marker-end="url(#l4-ah)" />
          ${sim.route.localOnly ? '' : `<path class="ve-e ${rtpStroke}" d="M 556 248 L 664 248 L 694 ${winY + 14}" style="color:${rtpColor}" marker-end="url(#l4-ah)" />`}
        `;
      } else {
        const dead = state.outcome === 'rtp_timeout';
        mediaOverlay = `
          <path class="ve-e ${dead ? 'is-risk' : 'is-info'}" stroke-dasharray="${dead ? '5 4' : 'none'}" d="M 110 206 L 110 304 L 795 304 L 795 ${winY + 34}" style="color:${dead ? 'var(--risk)' : 'var(--info)'}" marker-end="url(#l4-ah)" />
          <text x="441" y="295" text-anchor="middle" font-size="11" class="mono">${dead ? 'Direct RTP stopped — proxy blind (ghost call)' : 'Direct peer-to-peer RTP (bypasses proxy)'}</text>
        `;
      }
    }

    const callerBoxCls = state.outcome === 'rtp_timeout' ? 've-n is-risk' : 've-n';
    svg.innerHTML = `
      <defs>
        <marker id="l4-ah" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="currentColor" />
        </marker>
      </defs>
      <rect class="ve-bnd" x="14" y="14" width="194" height="312" rx="6" />
      <text class="ve-bnd-t" x="26" y="34">Caller · Ext 1001</text>

      <rect class="ve-bnd" x="296" y="14" width="290" height="312" rx="6" />
      <text class="ve-bnd-t" x="310" y="34">${sim.isB2BUA ? 'B2BUA core + dialplan' : 'Stateful SIP proxy'}</text>

      <rect class="ve-bnd" x="676" y="14" width="230" height="312" rx="6" />
      <text class="ve-bnd-t" x="688" y="34">${sim.route.localOnly ? 'Local media app' : 'Registered targets'}</text>

      <g class="${callerBoxCls}">
        <rect class="box" x="28" y="128" width="166" height="78" rx="6" />
        <text x="111" y="156" text-anchor="middle" font-size="13.5" font-weight="500">Alice (1001)</text>
        <text x="111" y="175" text-anchor="middle" font-size="10.5" class="mono dim">Dialed: ${escapeXml(state.dial)}</text>
        <text x="111" y="192" text-anchor="middle" font-size="10.5" class="mono dim">${state.outcome === 'rtp_timeout' ? 'Battery died (no BYE)' : 'cid-A-8841'}</text>
      </g>

      <path class="ve-e is-sig is-hot" d="M 194 148 L 322 148" style="color:var(--accent)" marker-end="url(#l4-ah)" />
      <text x="258" y="138" text-anchor="middle" font-size="10.5" class="mono">Leg A · INVITE</text>

      <g class="${coreClass}">
        <rect class="box" x="326" y="96" width="230" height="88" rx="6" />
        <text x="441" y="126" text-anchor="middle" font-size="13.5" font-weight="500">${escapeXml(coreTitle)}</text>
        <text x="441" y="146" text-anchor="middle" font-size="10.5" class="mono dim">${escapeXml(coreSub)}</text>
        <text x="441" y="166" text-anchor="middle" font-size="10.5" class="mono">${escapeXml(sim.route.rule.split('->')[1]?.trim() || '')}</text>
      </g>

      ${targetSvg}
      ${mediaOverlay}
    `;
  };

  const checkProgress = (userInitiated) => {
    if (userInitiated && state.mode === 'b2bua' && state.dial === '2000') {
      state.seenB2bua2000 = true;
      if (state.outcome === 'answered') state.seenAnswered2000 = true;
      if (state.outcome === 'busy' || state.outcome === 'cancel') state.seenUnanswered2000 = true;
    } else if (userInitiated && state.mode === 'b2bua') {
      if (state.outcome === 'answered') state.seenAnswered2000 = true;
      if (state.outcome === 'busy' || state.outcome === 'cancel') state.seenUnanswered2000 = true;
    }

    const chkFork = document.getElementById('lab04-chk-fork');
    const chkAns = document.getElementById('lab04-chk-ans');
    const chkUnans = document.getElementById('lab04-chk-unans');
    if (chkFork) chkFork.dataset.st = state.seenB2bua2000 ? 'ok' : '';
    if (chkAns) chkAns.dataset.st = state.seenAnswered2000 ? 'ok' : '';
    if (chkUnans) chkUnans.dataset.st = state.seenUnanswered2000 ? 'ok' : '';

    if (
      !state.passed &&
      state.seenB2bua2000 &&
      state.seenAnswered2000 &&
      state.seenUnanswered2000
    ) {
      state.passed = true;
      window.SocraticTutor?.recordLabPass(
        MODULE_ID,
        'Verified B2BUA parallel forking on ext 2000 (distinct Leg A/B Call-IDs + CANCEL) and compared answered vs unanswered CDR billsec.'
      );
    }

    const badge = document.getElementById('lab04-badge');
    if (badge) {
      if (state.passed) {
        badge.dataset.st = 'ok';
        badge.textContent = 'Lab verified';
      } else {
        badge.dataset.st = 'info';
        badge.textContent = 'Challenge: run B2BUA on 2000 (answered and unanswered)';
      }
    }
  };

  const render = (userInitiated = false) => {
    const sim = computeSimulation();
    renderSvg(sim);

    const kLegs = document.getElementById('lab04-kpi-legs');
    const kLegsSub = document.getElementById('lab04-kpi-legs-sub');
    const kCids = document.getElementById('lab04-kpi-cids');
    const kCidsSub = document.getElementById('lab04-kpi-cids-sub');
    const kRtp = document.getElementById('lab04-kpi-rtp');
    const kRtpSub = document.getElementById('lab04-kpi-rtp-sub');
    const kBill = document.getElementById('lab04-kpi-bill');
    const kBillSub = document.getElementById('lab04-kpi-bill-sub');
    const kDisp = document.getElementById('lab04-kpi-disp');
    const kQ850 = document.getElementById('lab04-kpi-q850');

    const legCount = sim.proxyCannotAnswer
      ? 1
      : sim.isB2BUA
      ? sim.route.localOnly
        ? 1
        : 1 + sim.route.targets.length
      : 1;
    const cidCount = sim.proxyCannotAnswer
      ? 1
      : sim.isB2BUA
      ? sim.route.localOnly
        ? 1
        : 1 + sim.route.targets.length
      : 1;

    if (kLegs) kLegs.textContent = String(legCount);
    if (kLegsSub) kLegsSub.textContent = sim.isB2BUA ? (sim.route.localOnly ? 'Leg A local IVR' : `Leg A + ${sim.route.targets.length} Leg B`) : '1 forwarded dialog';
    if (kCids) {
      kCids.textContent = String(cidCount);
      kCids.className = `kpi-val ${sim.isB2BUA ? 'is-accent' : ''}`;
    }
    if (kCidsSub) kCidsSub.textContent = sim.isB2BUA ? 'Isolated Call-IDs' : 'Shared Call-ID';
    if (kRtp) {
      kRtp.textContent = sim.proxyCannotAnswer ? 'Error' : sim.isB2BUA ? 'Anchored' : 'Direct';
      kRtp.className = `kpi-val ${sim.proxyCannotAnswer || (state.outcome === 'rtp_timeout' && !sim.isB2BUA) ? 'is-risk' : sim.isB2BUA ? 'is-ok' : ''}`;
    }
    if (kRtpSub) kRtpSub.textContent = sim.mediaState;
    if (kBill) {
      kBill.textContent = `${sim.duration} s / ${sim.billsec} s`;
      kBill.className = `kpi-val ${sim.disposition === 'GHOST_ACTIVE' ? 'is-risk' : ''}`;
    }
    if (kBillSub) kBillSub.textContent = sim.billsec > 0 ? 'duration / billsec' : 'Unanswered (billsec = 0)';
    if (kDisp) {
      kDisp.textContent = sim.dispLabel;
      kDisp.className = `kpi-val ${
        sim.disposition === 'ANSWERED'
          ? 'is-ok'
          : sim.disposition === 'GHOST_ACTIVE' || sim.disposition.startsWith('FAILED')
          ? 'is-risk'
          : 'is-warn'
      }`;
    }
    if (kQ850) kQ850.textContent = `Q.850 ${sim.q850} · ${sim.q850Text}`;

    const summaryEl = document.getElementById('lab04-summary');
    const traceEl = document.getElementById('lab04-trace');
    const cdrEl = document.getElementById('lab04-cdr');
    if (summaryEl) summaryEl.textContent = sim.summary;
    if (traceEl) traceEl.textContent = sim.traceText;
    if (cdrEl) cdrEl.textContent = JSON.stringify(sim.cdrObj, null, 2);

    checkProgress(userInitiated);
  };

  const boot = () => {
    wireBeforeAfterFlow();
    const root = document.getElementById('lab04-root');
    if (!root) return;

    const existing = window.SocraticTutor?.loadProgress?.();
    if (existing?.modules?.[MODULE_ID]?.lab_passed) {
      state.passed = true;
      state.seenB2bua2000 = true;
      state.seenAnswered2000 = true;
      state.seenUnanswered2000 = true;
    }

    const modeBtns = root.querySelectorAll('#lab04-mode-btns [data-mode]');
    modeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.mode = btn.dataset.mode;
        modeBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === state.mode)));
        render(true);
      });
    });

    const dialSel = document.getElementById('lab04-dial');
    dialSel?.addEventListener('change', () => {
      state.dial = dialSel.value;
      render(true);
    });

    const outSel = document.getElementById('lab04-outcome');
    outSel?.addEventListener('change', () => {
      state.outcome = outSel.value;
      render(true);
    });

    render(false);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
