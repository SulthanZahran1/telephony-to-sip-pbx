/* Module 07 Interactive Lab: Production PBX Capacity, Attack & Failover Simulator
 * Computes CPS, RTP bandwidth Mbps, RTPEngine CPU %, B2BUA CPU %, healthy-node call drops,
 * and Fraud Risk across concurrent calls, transcoding %, SIPVicious flood, Node #2 failure,
 * Kamailio Edge + Pike, Kernel RTPEngine, and TLS + SRTP + Dialplan Geo-Cap.
 */
(() => {
  const MODULE_ID = 'm7-security-scale';

  const state = {
    calls: 400,
    transcodePct: 45,
    attack: false,
    node2Down: false,
    edgeProxy: false,
    kernelRtp: false,
    hardening: false,
    passed: false
  };

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  const escapeXml = (s) =>
    String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const compute = () => {
    const calls = state.calls;
    const tFrac = state.transcodePct / 100;
    const passCalls = calls * (1 - tFrac);
    const transCalls = calls * tFrac;
    const healthyNodes = state.node2Down ? 2 : 3;

    // Signaling CPS (average 120 s call duration -> calls/120 baseline)
    const cleanCps = calls / 120;
    const floodCps = state.attack ? 1800 : 0;
    const coreCps = state.edgeProxy ? cleanCps : cleanCps + floodCps;

    // Bidirectional RTP bandwidth across 2 anchored legs (Leg A + Leg B):
    // G.711 = 160 kbps duplex/leg -> 320 kbps per bridged call; Opus leg slightly lower (~110 kbps duplex)
    const kbpsPerCall = 320 * (1 - tFrac) + 270 * tFrac;
    const rtpMbps = (calls * kbpsPerCall) / 1000;

    // RTPEngine CPU %
    // Kernel xt_RTPENGINE passthrough: ~0.004% CPU/call (2500 calls = 10%)
    // User-space transcode (Opus <-> G.711): ~0.11% CPU/call (600 calls = 66%)
    // Without Kernel RTPEngine: all passthrough runs in user-space (~0.032% CPU/call) + higher transcode cost
    const rtpCpuRaw = state.kernelRtp
      ? 2 + passCalls * 0.004 + transCalls * 0.11
      : 4 + passCalls * 0.032 + transCalls * 0.135;
    const rtpCpu = clamp(Math.round(rtpCpuRaw), 1, 100);

    // B2BUA CPU % per healthy node
    // With Kernel RTPEngine, B2BUA offloads media forwarding/transcoding and runs dialog/dialplan state only (~0.018%/call).
    // Without Kernel RTPEngine, B2BUA must also anchor & transcode media directly!
    // Without Kamailio Edge Proxy, traffic isn't cleanly shed/balanced and SIPVicious flood hits B2BUA (+58% CPU).
    const perNodeCalls = state.edgeProxy ? calls / healthyNodes : calls / (state.node2Down ? 1.5 : 2.3);
    const b2bSigCpu = 4 + perNodeCalls * 0.018;
    const b2bMediaCpu = state.kernelRtp
      ? 0
      : perNodeCalls * (1 - tFrac) * 0.032 + perNodeCalls * tFrac * 0.135;
    const b2bAttackCpu = state.attack && !state.edgeProxy ? 58 : 0;
    const b2bCpu = clamp(Math.round(b2bSigCpu + b2bMediaCpu + b2bAttackCpu), 1, 100);

    // Kamailio Edge CPU %
    const edgeCpu = state.edgeProxy
      ? clamp(Math.round(2 + cleanCps * 0.04 + (state.attack ? 5 : 0)), 1, 100)
      : 0;

    // Healthy-Node Active Call Drops
    let healthyDrops = 0;
    if (state.node2Down && !state.edgeProxy) {
      // Without dispatcher health checks, traffic & retries slam dead IP and cascade failures
      healthyDrops += Math.round(calls * 0.24);
    }
    if (b2bCpu >= 90) {
      healthyDrops += Math.round(calls * ((b2bCpu - 86) / 100) * 1.4);
    }
    if (rtpCpu >= 92) {
      healthyDrops += Math.round(calls * ((rtpCpu - 88) / 100) * 1.1);
    }
    if (state.attack && !state.edgeProxy) {
      healthyDrops += Math.round(calls * 0.12);
    }
    healthyDrops = Math.min(calls, healthyDrops);

    const node2LostNote = state.node2Down
      ? state.edgeProxy
        ? 'Node #2 failed (abrupt kill); Kamailio dispatcher keeps Nodes #1 & #3 at 0 drops'
        : 'No dispatcher failover — calls still aimed at dead Node #2!'
      : 'All 3 B2BUA nodes healthy';

    // Fraud Risk assessment
    let fraudRisk = 'Low';
    let fraudChip = 'ok';
    let fraudNote = 'Pike + TLS/SRTP + Geo-Cap active';
    if (state.edgeProxy && state.hardening) {
      fraudRisk = 'Low';
      fraudChip = 'ok';
      fraudNote = state.attack
        ? 'SIPVicious banned at edge + geo-cap active'
        : 'Defense-in-depth active (TLS/SRTP + Pike + Geo-Cap)';
    } else if (state.attack && !state.hardening && !state.edgeProxy) {
      fraudRisk = 'Critical';
      fraudChip = 'risk';
      fraudNote = 'Active brute-force toll fraud on open UDP 5060!';
    } else if ((state.attack && !state.hardening) || (!state.hardening && !state.edgeProxy)) {
      fraudRisk = 'High';
      fraudChip = 'risk';
      fraudNote = !state.hardening
        ? 'Missing TLS/SRTP & dialplan geo/spend caps'
        : 'No edge Pike rate limiter shielding B2BUA';
    } else {
      fraudRisk = 'Moderate';
      fraudChip = 'warn';
      fraudNote = !state.hardening
        ? 'Edge Pike helps, but leaked creds lack geo-caps/TLS'
        : 'Geo-caps active, but B2BUA exposed without edge Pike';
    }

    const maxCpu = Math.max(rtpCpu, b2bCpu);
    const stressActive = calls >= 2000 && state.attack && state.node2Down;
    const challengeMet =
      stressActive && fraudRisk === 'Low' && healthyDrops === 0 && maxCpu < 75;

    // Summary & diagnostic log
    const warnings = [];
    if (state.attack && !state.edgeProxy) {
      warnings.push('SIPVicious 1,800 req/s flood is hitting B2BUA directly -> enable Kamailio Edge + Pike.');
    }
    if (!state.hardening) {
      warnings.push('Dialplan geo-allowlists and TLS/SRTP are OFF -> enable TLS + SRTP + Dialplan Geo-Cap to lower fraud risk to Low.');
    }
    if (state.node2Down && !state.edgeProxy) {
      warnings.push('B2BUA Node #2 is dead with no Kamailio dispatcher failover -> healthy nodes are dropping calls.');
    }
    if (rtpCpu >= 75) {
      warnings.push(
        state.kernelRtp
          ? `RTPEngine CPU is ${rtpCpu}% because ${Math.round(transCalls)} transcoded calls left kernel space for user-space Opus<->G.711 DSP! Lower Transcoding % toward passthrough.`
          : `Media relay CPU is ${rtpCpu}% in user space -> enable Kernel RTPEngine (xt_RTPENGINE) and reduce Transcoding %.`
      );
    }
    if (b2bCpu >= 75) {
      warnings.push(`Healthy B2BUA CPU is ${b2bCpu}% -> offload media with Kernel RTPEngine and shield signaling with Kamailio Edge.`);
    }

    const summary =
      warnings.length === 0
        ? `Cluster healthy at ${calls} concurrent calls (${Math.round(transCalls)} transcoded, ${Math.round(passCalls)} passthrough): RTPEngine ${rtpCpu}% CPU, B2BUA ${b2bCpu}% CPU, 0 healthy-node drops, Fraud Risk ${fraudRisk}.`
        : warnings.join(' ');

    const logLines = [
      `[TELEMETRY] calls=${calls} | passthrough=${Math.round(passCalls)} | transcoded=${Math.round(transCalls)} (${state.transcodePct}%)`,
      `[SIGNALS  ] clean_cps=${cleanCps.toFixed(1)}/s | attack_cps=${floodCps}/s | edge_pike=${state.edgeProxy ? `ON (dropped ${floodCps}/s, edge_cpu=${edgeCpu}%)` : 'OFF (flood hits B2BUA!)'}`,
      `[MEDIA    ] rtp_bw=${rtpMbps.toFixed(1)} Mbps | mode=${state.kernelRtp ? 'xt_RTPENGINE kernel passthrough + user-space DSP for transcode' : 'USER-SPACE ONLY (no kernel offload)'} | rtp_cpu=${rtpCpu}%`,
      `[B2BUA    ] healthy_nodes=${healthyNodes}/3 (Node#2=${state.node2Down ? 'OFFLINE' : 'UP'}) | node_cpu=${b2bCpu}% | healthy_drops=${healthyDrops}`,
      `[SECURITY ] tls_srtp_geocap=${state.hardening ? 'ENABLED' : 'DISABLED'} | fraud_risk=${fraudRisk.toUpperCase()}`,
      `[HOMER/HEP] X-CID correlation active -> Leg A Call-ID stitched to Leg B across ${healthyNodes} live B2BUAs`
    ];

    return {
      calls,
      passCalls,
      transCalls,
      healthyNodes,
      cleanCps,
      floodCps,
      coreCps,
      rtpMbps,
      rtpCpu,
      b2bCpu,
      edgeCpu,
      maxCpu,
      healthyDrops,
      node2LostNote,
      fraudRisk,
      fraudChip,
      fraudNote,
      stressActive,
      challengeMet,
      summary,
      logText: logLines.join('\n')
    };
  };

  const cpuColor = (pct) => {
    if (pct >= 85) return 'var(--risk)';
    if (pct >= 75) return 'var(--warn)';
    return 'var(--ok)';
  };

  const renderSvg = (sim) => {
    const svg = document.getElementById('lab07-svg');
    if (!svg) return;

    const edgeBoxCls = !state.edgeProxy
      ? 've-n is-dashed'
      : state.attack
      ? 've-n is-ok'
      : 've-n is-key';
    const rtpBoxCls = sim.rtpCpu >= 85 ? 've-n is-risk' : sim.rtpCpu >= 75 ? 've-n is-key' : 've-n is-ok';
    const b2bHealthyCls = sim.b2bCpu >= 85 ? 've-n is-risk' : sim.b2bCpu >= 75 ? 've-n is-key' : 've-n is-ok';
    const node2Cls = state.node2Down ? 've-n is-risk is-dashed' : b2bHealthyCls;

    const bar = (x, y, w, pct) => {
      const fillW = Math.round((clamp(pct, 0, 100) / 100) * w);
      return `
        <rect x="${x}" y="${y}" width="${w}" height="8" rx="2" fill="var(--surface-2)" stroke="var(--border)" />
        <rect x="${x}" y="${y}" width="${fillW}" height="8" rx="2" fill="${cpuColor(pct)}" />
      `;
    };

    const attackSvg = state.attack
      ? state.edgeProxy
        ? `
          <g class="ve-n is-risk">
            <rect class="box" x="26" y="246" width="154" height="66" rx="6" />
            <text x="103" y="273" text-anchor="middle" font-size="12.5" font-weight="600">SIPVicious Flood</text>
            <text x="103" y="293" text-anchor="middle" font-size="10.5" class="mono" fill="var(--risk)">1,800 req/s</text>
          </g>
          <path class="ve-e is-sig is-risk" d="M 180 278 L 222 150" style="color:var(--risk)" />
          <rect x="190" y="186" width="90" height="22" rx="3" fill="var(--ok-dim)" stroke="var(--ok)" />
          <text x="235" y="201" text-anchor="middle" font-size="9.5" class="mono" fill="var(--ok)">PIKE BANNED</text>
        `
        : `
          <g class="ve-n is-risk">
            <rect class="box" x="26" y="246" width="154" height="66" rx="6" />
            <text x="103" y="273" text-anchor="middle" font-size="12.5" font-weight="600">SIPVicious Flood</text>
            <text x="103" y="293" text-anchor="middle" font-size="10.5" class="mono" fill="var(--risk)">1,800 req/s BREACH!</text>
          </g>
          <path class="ve-e is-risk" d="M 180 278 L 492 104" style="color:var(--risk)" marker-end="url(#l7-ah)" />
        `
      : `
          <g class="ve-n is-dashed">
            <rect class="box" x="26" y="246" width="154" height="66" rx="6" />
            <text x="103" y="273" text-anchor="middle" font-size="12" font-weight="600">Threat Monitor</text>
            <text x="103" y="293" text-anchor="middle" font-size="10" class="mono dim">No active flood</text>
          </g>
        `;

    svg.innerHTML = `
      <defs>
        <marker id="l7-ah" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="currentColor" />
        </marker>
      </defs>

      <rect class="ve-bnd" x="14" y="14" width="180" height="322" rx="6" />
      <text class="ve-bnd-t" x="26" y="34">Traffic &amp; Threats</text>

      <rect class="ve-bnd" x="214" y="14" width="240" height="322" rx="6" />
      <text class="ve-bnd-t" x="228" y="34">Edge SBC + Media Plane</text>

      <rect class="ve-bnd" x="474" y="14" width="246" height="322" rx="6" />
      <text class="ve-bnd-t" x="488" y="34">B2BUA Pool (${sim.healthyNodes}/3 Live)</text>

      <rect class="ve-bnd" x="740" y="14" width="206" height="322" rx="6" />
      <text class="ve-bnd-t" x="754" y="34">State, Policy &amp; HEP3</text>

      <!-- Call Load Box -->
      <g class="ve-n is-key">
        <rect class="box" x="26" y="64" width="154" height="122" rx="6" />
        <text x="103" y="92" text-anchor="middle" font-size="13.5" font-weight="600">${sim.calls} Calls</text>
        <text x="103" y="113" text-anchor="middle" font-size="10.5" class="mono">${sim.cleanCps.toFixed(1)} CPS</text>
        <text x="103" y="133" text-anchor="middle" font-size="10.5" class="mono dim">${sim.rtpMbps.toFixed(0)} Mbps RTP</text>
        <text x="103" y="153" text-anchor="middle" font-size="10" class="mono">${state.transcodePct}% Transcode</text>
        <text x="103" y="171" text-anchor="middle" font-size="10" class="mono dim">${state.hardening ? 'TLS + SRTP' : 'Open UDP 5060'}</text>
      </g>

      ${attackSvg}

      <!-- Kamailio Edge SBC -->
      <g class="${edgeBoxCls}">
        <rect class="box" x="236" y="56" width="196" height="110" rx="6" />
        <text x="334" y="83" text-anchor="middle" font-size="13.5" font-weight="600">Kamailio Edge SBC</text>
        <text x="334" y="102" text-anchor="middle" font-size="10.5" class="mono">${state.edgeProxy ? `ACTIVE · CPU ${sim.edgeCpu}%` : 'BYPASSED / OFF'}</text>
        <text x="334" y="121" text-anchor="middle" font-size="10" class="mono dim">${state.edgeProxy ? 'pike + dispatcher ON' : 'No flood shield / failover'}</text>
        ${state.edgeProxy ? bar(256, 138, 156, sim.edgeCpu) : ''}
      </g>

      <!-- RTPEngine -->
      <g class="${rtpBoxCls}">
        <rect class="box" x="236" y="198" width="196" height="114" rx="6" />
        <text x="334" y="225" text-anchor="middle" font-size="13.5" font-weight="600">${state.kernelRtp ? 'Kernel RTPEngine' : 'User-Space Media'}</text>
        <text x="334" y="244" text-anchor="middle" font-size="10.5" class="mono" fill="${cpuColor(sim.rtpCpu)}">CPU ${sim.rtpCpu}% (${state.kernelRtp ? 'xt_RTPENGINE' : 'No kernel'})</text>
        <text x="334" y="263" text-anchor="middle" font-size="10" class="mono dim">${Math.round(sim.transCalls)} DSP / ${Math.round(sim.passCalls)} pass</text>
        ${bar(256, 282, 156, sim.rtpCpu)}
      </g>

      <!-- B2BUA Nodes 1, 2, 3 -->
      <g class="${b2bHealthyCls}">
        <rect class="box" x="496" y="56" width="202" height="76" rx="6" />
        <text x="597" y="80" text-anchor="middle" font-size="13" font-weight="600">B2BUA Node #1</text>
        <text x="597" y="98" text-anchor="middle" font-size="10.5" class="mono" fill="${cpuColor(sim.b2bCpu)}">LIVE · CPU ${sim.b2bCpu}%</text>
        ${bar(516, 110, 162, sim.b2bCpu)}
      </g>

      <g class="${node2Cls}">
        <rect class="box" x="496" y="148" width="202" height="76" rx="6" />
        <text x="597" y="172" text-anchor="middle" font-size="13" font-weight="600">B2BUA Node #2</text>
        <text x="597" y="191" text-anchor="middle" font-size="10.5" class="mono" fill="${state.node2Down ? 'var(--risk)' : cpuColor(sim.b2bCpu)}">${state.node2Down ? 'KILLED / OFFLINE' : `LIVE · CPU ${sim.b2bCpu}%`}</text>
        ${state.node2Down ? '<text x="597" y="212" text-anchor="middle" font-size="9.5" class="mono dim">' + (state.edgeProxy ? 'Skipped by dispatcher' : 'Blackholing requests!') + '</text>' : bar(516, 202, 162, sim.b2bCpu)}
      </g>

      <g class="${b2bHealthyCls}">
        <rect class="box" x="496" y="240" width="202" height="76" rx="6" />
        <text x="597" y="264" text-anchor="middle" font-size="13" font-weight="600">B2BUA Node #3</text>
        <text x="597" y="282" text-anchor="middle" font-size="10.5" class="mono" fill="${cpuColor(sim.b2bCpu)}">LIVE · CPU ${sim.b2bCpu}%</text>
        ${bar(516, 294, 162, sim.b2bCpu)}
      </g>

      <!-- Policy + State Right Column -->
      <g class="ve-n ${sim.fraudChip === 'ok' ? 'is-ok' : sim.fraudChip === 'risk' ? 'is-risk' : 'is-key'}">
        <rect class="box" x="758" y="56" width="170" height="106" rx="6" />
        <text x="843" y="83" text-anchor="middle" font-size="13" font-weight="600">Security Posture</text>
        <text x="843" y="104" text-anchor="middle" font-size="11.5" class="mono" fill="${sim.fraudChip === 'ok' ? 'var(--ok)' : sim.fraudChip === 'risk' ? 'var(--risk)' : 'var(--warn)'}">Fraud: ${escapeXml(sim.fraudRisk)}</text>
        <text x="843" y="124" text-anchor="middle" font-size="9.5" class="mono dim">${state.hardening ? 'TLS+SRTP+Geo-Cap ON' : 'Geo-Cap / TLS OFF'}</text>
        <text x="843" y="144" text-anchor="middle" font-size="9.5" class="mono dim">Drops: ${sim.healthyDrops}</text>
      </g>

      <g class="ve-n">
        <rect class="box" x="758" y="198" width="170" height="114" rx="6" />
        <text x="843" y="226" text-anchor="middle" font-size="13" font-weight="600">Redis + HOMER</text>
        <text x="843" y="246" text-anchor="middle" font-size="10" class="mono dim">Shared Location TTL</text>
        <text x="843" y="266" text-anchor="middle" font-size="10" class="mono dim">Postgres CDRs</text>
        <text x="843" y="288" text-anchor="middle" font-size="10" class="mono" fill="var(--ok)">HEP3 X-CID Active</text>
      </g>

      <!-- Wiring edges -->
      <path class="ve-e is-sig is-info" d="M 180 100 L 232 100" style="color:var(--info)" marker-end="url(#l7-ah)" />
      <path class="ve-e is-ok" d="M 180 144 L 200 144 L 200 255 L 232 255" style="color:var(--ok)" marker-end="url(#l7-ah)" />
      <path class="ve-e is-sig is-hot" d="M 432 94 L 492 94" style="color:var(--accent)" marker-end="url(#l7-ah)" />
      ${!state.node2Down || !state.edgeProxy ? `<path class="ve-e is-sig ${state.node2Down ? 'is-risk' : 'is-hot'}" d="M 432 114 L 492 184" style="color:${state.node2Down ? 'var(--risk)' : 'var(--accent)'}" marker-end="url(#l7-ah)" />` : ''}
      <path class="ve-e is-sig is-hot" d="M 432 132 L 492 276" style="color:var(--accent)" marker-end="url(#l7-ah)" />
      <path class="ve-e is-sig" d="M 698 94 L 754 94" style="color:var(--border-bright)" marker-end="url(#l7-ah)" />
      <path class="ve-e is-sig" d="M 698 268 L 754 256" style="color:var(--border-bright)" marker-end="url(#l7-ah)" />
    `;
  };

  const render = (userAction = false) => {
    const sim = compute();
    renderSvg(sim);

    const setText = (id, text, cls) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = text;
      if (cls) el.className = cls;
    };

    const callsOut = document.getElementById('lab07-calls-out');
    const tcOut = document.getElementById('lab07-transcode-out');
    if (callsOut) callsOut.textContent = `${sim.calls} calls`;
    if (tcOut) tcOut.textContent = `${state.transcodePct}%`;

    setText(
      'lab07-kpi-cps',
      `${sim.coreCps >= 100 ? Math.round(sim.coreCps) : sim.coreCps.toFixed(1)} /s`,
      `kpi-val ${sim.coreCps > 500 ? 'is-risk' : ''}`
    );
    setText(
      'lab07-kpi-cps-sub',
      state.attack && state.edgeProxy
        ? `1,800/s banned at Pike`
        : state.attack
        ? '1,800/s flood hitting B2BUA!'
        : 'Clean signaling rate'
    );

    setText('lab07-kpi-bw', `${sim.rtpMbps.toFixed(0)} Mbps`, 'kpi-val');
    setText('lab07-kpi-bw-sub', `${Math.round(sim.passCalls)} pass · ${Math.round(sim.transCalls)} DSP`);

    setText(
      'lab07-kpi-rtpcpu',
      `${sim.rtpCpu}%`,
      `kpi-val ${sim.rtpCpu >= 85 ? 'is-risk' : sim.rtpCpu >= 75 ? 'is-warn' : 'is-ok'}`
    );
    setText('lab07-kpi-rtpcpu-sub', state.kernelRtp ? 'Kernel xt_RTPENGINE' : 'User-space relay');

    setText(
      'lab07-kpi-b2bcpu',
      `${sim.b2bCpu}%`,
      `kpi-val ${sim.b2bCpu >= 85 ? 'is-risk' : sim.b2bCpu >= 75 ? 'is-warn' : 'is-ok'}`
    );
    setText('lab07-kpi-b2bcpu-sub', `${sim.healthyNodes} healthy nodes`);

    setText(
      'lab07-kpi-drops',
      String(sim.healthyDrops),
      `kpi-val ${sim.healthyDrops > 0 ? 'is-risk' : 'is-ok'}`
    );
    setText('lab07-kpi-drops-sub', sim.node2LostNote);

    const fraudEl = document.getElementById('lab07-kpi-fraud');
    if (fraudEl) {
      fraudEl.innerHTML = `<span class="chip" data-st="${sim.fraudChip}">${escapeXml(sim.fraudRisk)}</span>`;
    }
    setText('lab07-kpi-fraud-sub', sim.fraudNote);

    const sumEl = document.getElementById('lab07-summary');
    const logEl = document.getElementById('lab07-log');
    if (sumEl) sumEl.textContent = sim.summary;
    if (logEl) logEl.textContent = sim.logText;

    // Update live challenge checklist chips
    const setChip = (id, ok) => {
      const el = document.getElementById(id);
      if (el) el.dataset.st = ok ? 'ok' : '';
    };
    setChip('lab07-c-load', sim.stressActive);
    setChip('lab07-c-fraud', sim.fraudRisk === 'Low');
    setChip('lab07-c-drops', sim.healthyDrops === 0 && sim.stressActive);
    setChip('lab07-c-cpu', sim.maxCpu < 75 && sim.stressActive);

    if (userAction && !state.passed && sim.challengeMet) {
      state.passed = true;
      window.SocraticTutor?.recordLabPass(
        MODULE_ID,
        'Survived SIPVicious flood + B2BUA Node #2 crash at >= 2,000 calls with Kamailio Pike SBC, kernel RTPEngine passthrough, and TLS/SRTP geo-caps (Low fraud risk, 0 healthy drops, CPU < 75%).'
      );
    }

    const badge = document.getElementById('lab07-badge');
    if (badge) {
      if (state.passed) {
        badge.dataset.st = 'ok';
        badge.textContent = 'Lab Challenge Verified';
      } else {
        badge.dataset.st = 'info';
        badge.textContent = 'Challenge: Survive SIPVicious + Node #2 Crash at >= 2,000 calls (Low fraud, 0 drops, CPU < 75%)';
      }
    }
  };

  const boot = () => {
    const root = document.getElementById('lab07-root');
    if (!root) return;

    const existing = window.SocraticTutor?.loadProgress?.();
    if (existing?.modules?.[MODULE_ID]?.lab_passed) {
      state.passed = true;
    }

    document.getElementById('lab07-calls')?.addEventListener('input', (e) => {
      state.calls = Number(e.target.value);
      render(true);
    });

    document.getElementById('lab07-transcode')?.addEventListener('input', (e) => {
      state.transcodePct = Number(e.target.value);
      render(true);
    });

    root.querySelectorAll('[data-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.toggle;
        state[key] = !state[key];
        btn.setAttribute('aria-pressed', String(state[key]));
        render(true);
      });
    });

    render(false);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
