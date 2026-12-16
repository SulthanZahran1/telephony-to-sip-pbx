/* Module 07 Interactive Lab: Production Phone System Capacity, Attack & Failover Simulator
 * Computes call setup rate (CPS), voice bandwidth Mbps, RTPEngine CPU %, App Server CPU %,
 * healthy-server call drops, and Fraud Risk across concurrent calls, transcoding %,
 * SIPVicious bot flood, App Server #2 crash, Kamailio + pike, Kernel RTPEngine, and TLS/SRTP + country caps.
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

    // Bidirectional voice bandwidth across 2 anchored legs (Leg A + Leg B):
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

    // App server (B2BUA) CPU % per healthy node
    // With Kernel RTPEngine, B2BUA offloads audio forwarding/conversion and tracks call state only (~0.018%/call).
    // Without Kernel RTPEngine, B2BUA must also anchor and convert audio directly.
    // Without Kamailio front door, traffic isn't evenly routed and bot flood hits B2BUA (+58% CPU).
    const perNodeCalls = state.edgeProxy ? calls / healthyNodes : calls / (state.node2Down ? 1.5 : 2.3);
    const b2bSigCpu = 4 + perNodeCalls * 0.018;
    const b2bMediaCpu = state.kernelRtp
      ? 0
      : perNodeCalls * (1 - tFrac) * 0.032 + perNodeCalls * tFrac * 0.135;
    const b2bAttackCpu = state.attack && !state.edgeProxy ? 58 : 0;
    const b2bCpu = clamp(Math.round(b2bSigCpu + b2bMediaCpu + b2bAttackCpu), 1, 100);

    // Kamailio front door CPU %
    const edgeCpu = state.edgeProxy
      ? clamp(Math.round(2 + cleanCps * 0.04 + (state.attack ? 5 : 0)), 1, 100)
      : 0;

    // Healthy-Server Active Call Drops
    let healthyDrops = 0;
    if (state.node2Down && !state.edgeProxy) {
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
        ? 'Server #2 down; Kamailio keeps Servers #1 and #3 at 0 drops'
        : 'No front-door router — calls keep hitting dead Server #2'
      : 'All 3 app servers live';

    // Fraud Risk assessment
    let fraudRisk = 'Low';
    let fraudChip = 'ok';
    let fraudNote = 'Pike bans + TLS/SRTP + country caps on';
    if (state.edgeProxy && state.hardening) {
      fraudRisk = 'Low';
      fraudChip = 'ok';
      fraudNote = state.attack
        ? 'Bot flood blocked at edge + country caps active'
        : 'Layered defense active (TLS/SRTP + pike + country caps)';
    } else if (state.attack && !state.hardening && !state.edgeProxy) {
      fraudRisk = 'Critical';
      fraudChip = 'risk';
      fraudNote = 'Password guessing and toll fraud on open port 5060';
    } else if ((state.attack && !state.hardening) || (!state.hardening && !state.edgeProxy)) {
      fraudRisk = 'High';
      fraudChip = 'risk';
      fraudNote = !state.hardening
        ? 'Missing TLS/SRTP encryption and country spend caps'
        : 'No front-door pike guard shielding app servers';
    } else {
      fraudRisk = 'Moderate';
      fraudChip = 'warn';
      fraudNote = !state.hardening
        ? 'Edge pike helps, but leaked passwords lack country caps'
        : 'Country caps on, but app servers exposed without front door';
    }

    const maxCpu = Math.max(rtpCpu, b2bCpu);
    const stressActive = calls >= 2000 && state.attack && state.node2Down;
    const challengeMet =
      stressActive && fraudRisk === 'Low' && healthyDrops === 0 && maxCpu < 75;

    const warnings = [];
    if (state.attack && !state.edgeProxy) {
      warnings.push('Automated bot flood (1,800 req/s) is slamming the app servers directly; turn on Front door (Kamailio + pike).');
    }
    if (!state.hardening) {
      warnings.push('Country allowlists and TLS/SRTP encryption are off; turn on Encryption + country caps to reach Low fraud risk.');
    }
    if (state.node2Down && !state.edgeProxy) {
      warnings.push('App Server #2 crashed with no front-door failover; surviving servers are dropping active calls.');
    }
    if (rtpCpu >= 75) {
      warnings.push(
        state.kernelRtp
          ? `Audio relay CPU is ${rtpCpu}% because ${Math.round(transCalls)} calls are converting Opus ↔ G.711 in user space. Lower the audio conversion slider toward passthrough.`
          : `Audio relay CPU is ${rtpCpu}% in user space; turn on Fast audio relay (Kernel RTPEngine) and lower audio conversion %.`
      );
    }
    if (b2bCpu >= 75) {
      warnings.push(`Healthy app server CPU is ${b2bCpu}%; offload voice packets to Kernel RTPEngine and block floods at the Kamailio front door.`);
    }

    const summary =
      warnings.length === 0
        ? `Phone cluster healthy at ${calls} live calls (${Math.round(transCalls)} converting codecs, ${Math.round(passCalls)} fast passthrough): audio relay ${rtpCpu}% CPU, app servers ${b2bCpu}% CPU, 0 healthy-server drops, fraud risk ${fraudRisk}.`
        : warnings.join(' ');

    const logLines = [
      `[traffic  ] live_calls=${calls} | passthrough=${Math.round(passCalls)} | transcoding=${Math.round(transCalls)} (${state.transcodePct}%)`,
      `[frontdoor] clean_rate=${cleanCps.toFixed(1)}/s | bot_flood=${floodCps}/s | kamailio_pike=${state.edgeProxy ? `on (blocked ${floodCps}/s, cpu=${edgeCpu}%)` : 'off (flood hits app servers)'}`,
      `[audio    ] voice_bw=${rtpMbps.toFixed(1)} Mbps | mode=${state.kernelRtp ? 'Linux kernel xt_RTPENGINE + user-space only for transcode' : 'user-space only (no kernel offload)'} | cpu=${rtpCpu}%`,
      `[appsrv   ] live_servers=${healthyNodes}/3 (server2=${state.node2Down ? 'crashed' : 'up'}) | cpu=${b2bCpu}% | healthy_drops=${healthyDrops}`,
      `[security ] tls_srtp_country_caps=${state.hardening ? 'enabled' : 'disabled'} | fraud_risk=${fraudRisk.toLowerCase()}`,
      `[homer/hep] X-CID tracking header active -> Leg A and Leg B stitched across ${healthyNodes} live app servers`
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
            <text x="103" y="273" text-anchor="middle" font-size="12.5" font-weight="500">Bot flood</text>
            <text x="103" y="293" text-anchor="middle" font-size="10.5" class="mono" fill="var(--risk)">1,800 req/s</text>
          </g>
          <path class="ve-e is-sig is-risk" d="M 180 278 L 222 150" style="color:var(--risk)" />
          <rect x="190" y="186" width="90" height="22" rx="3" fill="var(--ok-dim)" stroke="var(--ok)" />
          <text x="235" y="201" text-anchor="middle" font-size="9.5" class="mono" fill="var(--ok)">Pike banned</text>
        `
        : `
          <g class="ve-n is-risk">
            <rect class="box" x="26" y="246" width="154" height="66" rx="6" />
            <text x="103" y="273" text-anchor="middle" font-size="12.5" font-weight="500">Bot flood</text>
            <text x="103" y="293" text-anchor="middle" font-size="10.5" class="mono" fill="var(--risk)">1,800 req/s &rarr; apps</text>
          </g>
          <path class="ve-e is-risk" d="M 180 278 L 492 104" style="color:var(--risk)" marker-end="url(#l7-ah)" />
        `
      : `
          <g class="ve-n is-dashed">
            <rect class="box" x="26" y="246" width="154" height="66" rx="6" />
            <text x="103" y="273" text-anchor="middle" font-size="12" font-weight="500">Threat monitor</text>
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
      <text class="ve-bnd-t" x="26" y="34">Traffic and attacks</text>

      <rect class="ve-bnd" x="214" y="14" width="240" height="322" rx="6" />
      <text class="ve-bnd-t" x="228" y="34">Front door + audio relay</text>

      <rect class="ve-bnd" x="474" y="14" width="246" height="322" rx="6" />
      <text class="ve-bnd-t" x="488" y="34">App servers (${sim.healthyNodes}/3 live)</text>

      <rect class="ve-bnd" x="740" y="14" width="206" height="322" rx="6" />
      <text class="ve-bnd-t" x="754" y="34">Security and tracing</text>

      <g class="ve-n is-key">
        <rect class="box" x="26" y="64" width="154" height="122" rx="6" />
        <text x="103" y="92" text-anchor="middle" font-size="13.5" font-weight="500">${sim.calls} calls</text>
        <text x="103" y="113" text-anchor="middle" font-size="10.5" class="mono">${sim.cleanCps.toFixed(1)} setup/s</text>
        <text x="103" y="133" text-anchor="middle" font-size="10.5" class="mono dim">${sim.rtpMbps.toFixed(0)} Mbps voice</text>
        <text x="103" y="153" text-anchor="middle" font-size="10" class="mono">${state.transcodePct}% converting</text>
        <text x="103" y="171" text-anchor="middle" font-size="10" class="mono dim">${state.hardening ? 'TLS + SRTP on' : 'Open port 5060'}</text>
      </g>

      ${attackSvg}

      <g class="${edgeBoxCls}">
        <rect class="box" x="236" y="56" width="196" height="110" rx="6" />
        <text x="334" y="83" text-anchor="middle" font-size="13.5" font-weight="500">Front door (Kamailio)</text>
        <text x="334" y="102" text-anchor="middle" font-size="10.5" class="mono">${state.edgeProxy ? `Active · CPU ${sim.edgeCpu}%` : 'Bypassed (off)'}</text>
        <text x="334" y="121" text-anchor="middle" font-size="10" class="mono dim">${state.edgeProxy ? 'pike + failover on' : 'No flood guard / failover'}</text>
        ${state.edgeProxy ? bar(256, 138, 156, sim.edgeCpu) : ''}
      </g>

      <g class="${rtpBoxCls}">
        <rect class="box" x="236" y="198" width="196" height="114" rx="6" />
        <text x="334" y="225" text-anchor="middle" font-size="13.5" font-weight="500">${state.kernelRtp ? 'Kernel RTPEngine' : 'User-space audio'}</text>
        <text x="334" y="244" text-anchor="middle" font-size="10.5" class="mono" fill="${cpuColor(sim.rtpCpu)}">CPU ${sim.rtpCpu}% (${state.kernelRtp ? 'xt_RTPENGINE' : 'slow path'})</text>
        <text x="334" y="263" text-anchor="middle" font-size="10" class="mono dim">${Math.round(sim.transCalls)} convert / ${Math.round(sim.passCalls)} pass</text>
        ${bar(256, 282, 156, sim.rtpCpu)}
      </g>

      <g class="${b2bHealthyCls}">
        <rect class="box" x="496" y="56" width="202" height="76" rx="6" />
        <text x="597" y="80" text-anchor="middle" font-size="13" font-weight="500">App Server #1</text>
        <text x="597" y="98" text-anchor="middle" font-size="10.5" class="mono" fill="${cpuColor(sim.b2bCpu)}">Live · CPU ${sim.b2bCpu}%</text>
        ${bar(516, 110, 162, sim.b2bCpu)}
      </g>

      <g class="${node2Cls}">
        <rect class="box" x="496" y="148" width="202" height="76" rx="6" />
        <text x="597" y="172" text-anchor="middle" font-size="13" font-weight="500">App Server #2</text>
        <text x="597" y="191" text-anchor="middle" font-size="10.5" class="mono" fill="${state.node2Down ? 'var(--risk)' : cpuColor(sim.b2bCpu)}">${state.node2Down ? 'Offline (crashed)' : `Live · CPU ${sim.b2bCpu}%`}</text>
        ${state.node2Down ? '<text x="597" y="212" text-anchor="middle" font-size="9.5" class="mono dim">' + (state.edgeProxy ? 'Skipped by Kamailio' : 'Dropping live traffic') + '</text>' : bar(516, 202, 162, sim.b2bCpu)}
      </g>

      <g class="${b2bHealthyCls}">
        <rect class="box" x="496" y="240" width="202" height="76" rx="6" />
        <text x="597" y="264" text-anchor="middle" font-size="13" font-weight="500">App Server #3</text>
        <text x="597" y="282" text-anchor="middle" font-size="10.5" class="mono" fill="${cpuColor(sim.b2bCpu)}">Live · CPU ${sim.b2bCpu}%</text>
        ${bar(516, 294, 162, sim.b2bCpu)}
      </g>

      <g class="ve-n ${sim.fraudChip === 'ok' ? 'is-ok' : sim.fraudChip === 'risk' ? 'is-risk' : 'is-key'}">
        <rect class="box" x="758" y="56" width="170" height="106" rx="6" />
        <text x="843" y="83" text-anchor="middle" font-size="13" font-weight="500">Fraud guard</text>
        <text x="843" y="104" text-anchor="middle" font-size="11.5" class="mono" fill="${sim.fraudChip === 'ok' ? 'var(--ok)' : sim.fraudChip === 'risk' ? 'var(--risk)' : 'var(--warn)'}">Risk: ${escapeXml(sim.fraudRisk)}</text>
        <text x="843" y="124" text-anchor="middle" font-size="9.5" class="mono dim">${state.hardening ? 'TLS + SRTP + caps on' : 'Country caps / TLS off'}</text>
        <text x="843" y="144" text-anchor="middle" font-size="9.5" class="mono dim">Healthy drops: ${sim.healthyDrops}</text>
      </g>

      <g class="ve-n">
        <rect class="box" x="758" y="198" width="170" height="114" rx="6" />
        <text x="843" y="226" text-anchor="middle" font-size="13" font-weight="500">Logs + HOMER</text>
        <text x="843" y="246" text-anchor="middle" font-size="10" class="mono dim">Redis phonebook</text>
        <text x="843" y="266" text-anchor="middle" font-size="10" class="mono dim">Postgres call logs</text>
        <text x="843" y="288" text-anchor="middle" font-size="10" class="mono" fill="var(--ok)">X-CID links A &harr; B</text>
      </g>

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
        ? '1,800/s blocked at pike'
        : state.attack
        ? '1,800/s flood hitting app servers'
        : 'Normal setup rate'
    );

    setText('lab07-kpi-bw', `${sim.rtpMbps.toFixed(0)} Mbps`, 'kpi-val');
    setText('lab07-kpi-bw-sub', `${Math.round(sim.passCalls)} pass · ${Math.round(sim.transCalls)} convert`);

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
    setText('lab07-kpi-b2bcpu-sub', `${sim.healthyNodes} live servers`);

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
        'Survived SIPVicious flood + App Server #2 crash at ≥ 2,000 calls with Kamailio pike front door, Kernel RTPEngine passthrough, and TLS/SRTP country caps (Low fraud risk, 0 healthy drops, CPU < 75%).'
      );
    }

    const badge = document.getElementById('lab07-badge');
    if (badge) {
      if (state.passed) {
        badge.dataset.st = 'ok';
        badge.textContent = 'Lab verified';
      } else {
        badge.dataset.st = 'info';
        badge.textContent = 'Challenge: survive bot flood + Server #2 crash at ≥ 2,000 calls';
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
