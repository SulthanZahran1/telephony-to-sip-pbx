/* Lab 01 — SIP Call Ladder Wire Sync + 32-Second Drop & RFC 3261 Timer FSM Simulator
 * Pure local JS; no external dependencies.
 * Verifies Module 01 labChallenge:
 *   Reproduce the 32.0 s Timer G/H drop via broken Contact IP, then repair ACK routing
 *   (valid Contact or Record-Route) -> SocraticTutor.recordLabPass('m1-sip-signaling').
 */
(() => {
  const MODULE_ID = 'm1-sip-signaling';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const el = (tag, attrs = {}, text) => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
    if (text !== undefined) node.textContent = text;
    return node;
  };

  /* Sync the Module 01 Ladder Stepper with the pre-rendered Raw SIP Wire Packet Deck */
  const initLadderWireSync = () => {
    const stepper = document.getElementById('m1-ladder-steps');
    const deck = document.getElementById('m1-wire-deck');
    const label = document.getElementById('m1-wire-label');
    if (!stepper || !deck) return;

    const blocks = [...deck.querySelectorAll('[data-wire-step]')];
    const titles = [
      'Step 1 · REGISTER (initial, no auth)',
      'Step 2 · 401 Unauthorized (Digest Challenge)',
      'Step 3 · REGISTER (with Digest Authorization)',
      'Step 4 · 200 OK (AoR -> Contact Bound)',
      'Step 5 · INVITE (Proxy pushes Via & Record-Route)',
      'Step 6 · 100 Trying (Hop-by-hop, stops Timer A)',
      'Step 7 · 180 Ringing (Bob adds To;tag -> Early Dialog)',
      'Step 8 · 200 OK (Follows Via stack; carries Bob Contact)',
      'Step 9 · ACK to 2xx (New branch; routes via Route + Contact)',
      'Step 10 · BYE (Same Dialog, incremented CSeq)'
    ];

    const sync = (idx) => {
      blocks.forEach((pre, i) => {
        pre.hidden = i !== idx;
      });
      if (label) label.textContent = `Raw Wire Packet · ${titles[idx] || `Step ${idx + 1}`}`;
    };

    stepper.addEventListener('ve:step', (e) => {
      sync(e.detail.index);
    });
    sync(0);
  };

  /* RFC 3261 Timer schedule generators (T1 = 0.5 s, T2 = 4.0 s, 64*T1 = 32.0 s) */
  const buildTimerASchedule = () => {
    // INVITE over UDP without 100 Trying: 0, 0.5, 1.5, 3.5, 7.5, 15.5, 31.5 -> Timer B at 32.0 s
    const ticks = [{ t: 0.0, label: 'INVITE #1', kind: 'init' }];
    let t = 0.0;
    let interval = 0.5;
    let n = 2;
    while (t + interval < 32.0) {
      t = Number((t + interval).toFixed(1));
      ticks.push({ t, label: `Retry #${n} (+${interval}s)`, kind: 'retry' });
      interval *= 2;
      n += 1;
    }
    ticks.push({ t: 32.0, label: 'Timer B: 408 Timeout', kind: 'fatal' });
    return ticks;
  };

  const buildTimerGSchedule = (transport) => {
    // Bob retransmits 200 OK over UDP capped at T2=4.0s until Timer H=32.0s.
    // Over TCP, hop-level retransmissions stop, yet Timer H STILL fires at 32.0s without ACK!
    const ticks = [{ t: 0.0, label: '200 OK #1', kind: 'init' }];
    if (transport === 'udp') {
      let t = 0.0;
      let interval = 0.5;
      let n = 2;
      while (t + interval < 32.0) {
        t = Number((t + interval).toFixed(1));
        ticks.push({ t, label: `200 OK #${n}`, kind: 'retry' });
        interval = Math.min(interval * 2, 4.0);
        n += 1;
      }
    } else {
      ticks.push({ t: 2.0, label: 'TCP SYN to 192.168.1.50 hangs', kind: 'warn' });
    }
    ticks.push({ t: 32.0, label: 'Timer H: BYE (No ACK)', kind: 'fatal' });
    return ticks;
  };

  const initFsmLab = () => {
    const root = document.getElementById('lab-01-root');
    if (!root) return;

    const svg = document.getElementById('lab1-svg');
    const wireCode = document.querySelector('#lab1-wire code');
    const readout = document.getElementById('lab1-readout');
    const milestonesEl = document.getElementById('lab1-milestones');
    const badgeEl = document.getElementById('lab1-badge');
    const presetBtns = [...document.querySelectorAll('#lab1-presets [data-preset]')];

    const btnContactOk = document.getElementById('lab1-btn-contact-ok');
    const btnContactBad = document.getElementById('lab1-btn-contact-bad');
    const btnRrOn = document.getElementById('lab1-btn-rr-on');
    const btnRrOff = document.getElementById('lab1-btn-rr-off');
    const btnUdp = document.getElementById('lab1-btn-udp');
    const btnTcp = document.getElementById('lab1-btn-tcp');
    const btnPlay = document.getElementById('lab1-btn-play');
    const btnStep = document.getElementById('lab1-btn-step');
    const timeOut = document.getElementById('lab1-time-out');

    const alreadyPassed = Boolean(window.SocraticTutor?.loadProgress()?.modules?.[MODULE_ID]?.lab_passed);

    const state = {
      preset: 'normal',
      contactPrivate: false,
      recordRoute: true,
      firewalledBob: false,
      drop100: false,
      transport: 'udp',
      tickIdx: 99,
      playTimer: null,
      reproduced32s: alreadyPassed,
      repairedAfterDrop: alreadyPassed,
      passed: alreadyPassed
    };

    const stopPlay = () => {
      if (state.playTimer) {
        clearInterval(state.playTimer);
        state.playTimer = null;
      }
      btnPlay.textContent = 'Play Timers';
    };

    const evaluate = () => {
      // Scenario 1: Drop 100 Trying (upstream INVITE black-holed / no provisional)
      if (state.drop100) {
        const ticks = state.transport === 'udp'
          ? buildTimerASchedule()
          : [
              { t: 0.0, label: 'INVITE over TCP', kind: 'init' },
              { t: 32.0, label: 'Timer B: 408 Timeout', kind: 'fatal' }
            ];
        return {
          mode: 'drop-100',
          ok: false,
          ticks,
          activeTimer: state.transport === 'udp' ? 'Timer A -> B' : 'Timer B (TCP)',
          retries: state.transport === 'udp' ? ticks.length - 2 : 0,
          dialogState: 'Terminated',
          dialogSub: 'Never got 100/200',
          outcome: '408 @ 32.0 s',
          outcomeClass: 'is-risk',
          ackTarget: 'none',
          ackFails: true,
          failReason: 'No 100 Trying arrived to halt Timer A; INVITE retransmitted (0.5, 1, 2, 4, 8, 16 s) until Timer B fired 408 Request Timeout at 32.0 s.'
        };
      }

      // Scenario 2: ACK routing check
      // If Proxy includes Record-Route, Proxy stays in path and translates/routes ACK back to Bob's active socket.
      // If Record-Route is stripped AND (Bob Contact is private OR Bob is behind firewall requiring Proxy), ACK goes into a black hole!
      // Wait: if Contact is private AND Record-Route is ON, what happens? A NAT-aware proxy with Record-Route receives ACK via Route and forwards it to Bob's observed socket (repairing the call!).
      // If Contact is private AND Record-Route is OFF -> ACK hits 192.168.1.50 black hole -> 32.0 s drop!
      const ackBlocked = !state.recordRoute && (state.contactPrivate || state.firewalledBob);
      const bobContactUri = state.contactPrivate
        ? 'sip:bob@192.168.1.50:5060'
        : 'sip:bob@203.0.113.44:5060';

      if (ackBlocked) {
        const ticks = buildTimerGSchedule(state.transport);
        const failDetail = state.contactPrivate
          ? `200 OK reached Alice via the Via stack, so RTP audio plays! Yet Alice sent ACK straight to Bob's private Contact (${bobContactUri}) because Record-Route was absent. ${state.transport === 'tcp' ? 'Even over TCP, SYN to 192.168.1.50 never connects — ' : 'Bob retransmits 200 OK on Timer G (0.5, 1, 2, 4, 4... s) until '}Timer H expires at 32.0 s and Bob sends BYE.`
          : `Proxy stripped Record-Route, so Alice bypassed the Proxy and sent ACK directly to Bob's firewalled address (${bobContactUri}). Firewall drops unsolicited direct SIP; Bob never receives ACK and tears down the call at Timer H (32.0 s).`;
        return {
          mode: 'drop-32',
          ok: false,
          ticks,
          activeTimer: state.transport === 'udp' ? 'Timer G -> H' : 'Timer H (TCP)',
          retries: state.transport === 'udp' ? ticks.length - 2 : 0,
          dialogState: 'Dropped @ 32s',
          dialogSub: 'Missing 2xx ACK',
          outcome: 'BYE @ 32.0 s',
          outcomeClass: 'is-risk',
          ackTarget: bobContactUri,
          ackFails: true,
          failReason: failDetail
        };
      }

      return {
        mode: 'healthy',
        ok: true,
        ticks: [
          { t: 0.0, label: 'INVITE', kind: 'init' },
          { t: 0.1, label: '100 Trying', kind: 'ok' },
          { t: 0.4, label: '200 OK', kind: 'ok' },
          { t: 0.5, label: 'ACK Confirmed', kind: 'ok' }
        ],
        activeTimer: 'Cleared',
        retries: 0,
        dialogState: 'Confirmed',
        dialogSub: state.recordRoute ? 'Routed via Proxy Route' : 'Direct public Contact',
        outcome: 'Connected',
        outcomeClass: 'is-ok',
        ackTarget: bobContactUri,
        ackFails: false,
        failReason: state.recordRoute
          ? `200 OK returned along Via carrying Record-Route: <sip:proxy.pbx.local;lr>. Alice sent ACK through the Proxy Route set; Proxy forwarded ACK to Bob's live socket and halted Timer G/H immediately.`
          : `200 OK returned along Via with Bob's reachable public Contact (${bobContactUri}). Alice sent ACK directly to Bob, confirming the dialog at 0.5 s with zero retransmissions.`
      };
    };

    const renderSvg = (res, shownIdx) => {
      svg.innerHTML = '';
      const defs = el('defs');
      const marker = el('marker', {
        id: 'lab1-ah', viewBox: '0 0 10 10', refX: 8.5, refY: 5,
        markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse'
      });
      marker.appendChild(el('path', { d: 'M 1 1.5 L 9 5 L 1 8.5 z', fill: 'currentColor' }));
      defs.appendChild(marker);
      svg.appendChild(defs);

      const xA = 110;
      const xP = 460;
      const xB = 810;

      // Top mini-ladder nodes
      const drawNode = (cx, title, sub, cls = 've-n') => {
        const g = el('g', { class: cls });
        g.appendChild(el('rect', { class: 'box', x: cx - 84, y: 12, width: 168, height: 42, rx: 5 }));
        g.appendChild(el('text', { x: cx, y: 30, 'text-anchor': 'middle', 'font-size': 12.5, 'font-weight': 600 }, title));
        g.appendChild(el('text', { x: cx, y: 45, 'text-anchor': 'middle', 'font-size': 10, class: 'mono dim' }, sub));
        svg.appendChild(g);
      };

      drawNode(xA, 'Alice (UAC)', '198.51.100.12:5060');
      drawNode(xP, 'SIP Proxy', state.recordRoute ? 'Record-Route: ON' : 'Record-Route: OFF', state.recordRoute ? 've-n is-ok' : 've-n is-dashed');
      drawNode(
        xB,
        'Bob (UAS)',
        state.contactPrivate ? 'Contact: 192.168.1.50' : 'Contact: 203.0.113.44',
        state.contactPrivate ? 've-n is-risk' : 've-n'
      );

      // Lifelines
      [xA, xP, xB].forEach((x) => {
        svg.appendChild(el('line', {
          x1: x, y1: 54, x2: x, y2: 198,
          stroke: 'var(--border-bright)', 'stroke-dasharray': '4 4', 'stroke-width': 1.2
        }));
      });

      // Row 1: INVITE
      svg.appendChild(el('path', {
        class: 've-e is-sig is-info', d: `M ${xA} 80 L ${xP - 6} 80`,
        style: 'color:var(--info)', 'marker-end': 'url(#lab1-ah)'
      }));
      svg.appendChild(el('text', { x: (xA + xP) / 2, y: 74, 'text-anchor': 'middle', 'font-size': 11, class: 'mono' }, `INVITE (${state.transport.toUpperCase()})`));

      if (res.mode === 'drop-100') {
        svg.appendChild(el('path', {
          class: 've-e is-sig is-risk', d: `M ${xP} 112 L ${xA + 120} 112`,
          style: 'color:var(--risk)'
        }));
        svg.appendChild(el('text', { x: xA + 110, y: 117, 'font-size': 15, 'font-weight': 700, fill: 'var(--risk)' }, '✕'));
        svg.appendChild(el('text', { x: (xA + xP) / 2, y: 105, 'text-anchor': 'middle', 'font-size': 11, class: 'mono', fill: 'var(--risk)' }, '100 Trying DROPPED -> Timer A keeps retrying INVITE'));
      } else {
        svg.appendChild(el('path', {
          class: 've-e is-sig is-info', d: `M ${xP} 80 L ${xB - 6} 80`,
          style: 'color:var(--info)', 'marker-end': 'url(#lab1-ah)'
        }));
        svg.appendChild(el('text', { x: (xP + xB) / 2, y: 74, 'text-anchor': 'middle', 'font-size': 11, class: 'mono' }, state.recordRoute ? 'INVITE + Record-Route' : 'INVITE (no Record-Route)'));

        // Row 2: 200 OK back along Via
        svg.appendChild(el('path', {
          class: 've-e is-sig is-ok', d: `M ${xB} 114 L ${xP + 6} 114`,
          style: 'color:var(--ok)', 'marker-end': 'url(#lab1-ah)'
        }));
        svg.appendChild(el('path', {
          class: 've-e is-sig is-ok', d: `M ${xP} 114 L ${xA + 6} 114`,
          style: 'color:var(--ok)', 'marker-end': 'url(#lab1-ah)'
        }));
        svg.appendChild(el('text', { x: xP, y: 106, 'text-anchor': 'middle', 'font-size': 11, class: 'mono', fill: 'var(--ok)' }, '200 OK + SDP returns cleanly via Via stack (RTP audio starts!)'));

        // Row 3: ACK routing
        if (res.ackFails) {
          // Alice bypasses proxy straight into red black hole!
          svg.appendChild(el('path', {
            class: 've-e is-sig is-risk', d: `M ${xA} 152 L ${xP + 135} 152`,
            style: 'color:var(--risk)'
          }));
          svg.appendChild(el('circle', { cx: xP + 145, cy: 152, r: 10, fill: 'var(--risk-dim)', stroke: 'var(--risk)', 'stroke-width': 1.5 }));
          svg.appendChild(el('text', { x: xP + 145, y: 156, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 700, fill: 'var(--risk)' }, '✕'));
          svg.appendChild(el('text', {
            x: (xA + xP + 120) / 2, y: 144, 'text-anchor': 'middle', 'font-size': 11, class: 'mono', 'font-weight': 600, fill: 'var(--risk)'
          }, `ACK -> ${res.ackTarget} (BLACK HOLE — never reaches Bob)`));

          // Timer H BYE at 32s if reached
          const curTick = res.ticks[Math.min(shownIdx, res.ticks.length - 1)];
          if (curTick && curTick.t >= 32.0) {
            svg.appendChild(el('path', {
              class: 've-e is-sig is-risk', d: `M ${xB} 184 L ${xA + 6} 184`,
              style: 'color:var(--risk)', 'marker-end': 'url(#lab1-ah)'
            }));
            svg.appendChild(el('text', {
              x: xP, y: 178, 'text-anchor': 'middle', 'font-size': 11, class: 'mono', 'font-weight': 600, fill: 'var(--risk)'
            }, 't = 32.0 s · Timer H expires -> Bob sends BYE (call drops!)'));
          }
        } else {
          if (state.recordRoute) {
            svg.appendChild(el('path', {
              class: 've-e is-sig is-ok', d: `M ${xA} 152 L ${xP - 6} 152`,
              style: 'color:var(--ok)', 'marker-end': 'url(#lab1-ah)'
            }));
            svg.appendChild(el('path', {
              class: 've-e is-sig is-ok', d: `M ${xP} 152 L ${xB - 6} 152`,
              style: 'color:var(--ok)', 'marker-end': 'url(#lab1-ah)'
            }));
            svg.appendChild(el('text', { x: xP, y: 144, 'text-anchor': 'middle', 'font-size': 11, class: 'mono', 'font-weight': 600, fill: 'var(--ok)' }, 'ACK follows Route: proxy.pbx.local -> Bob (Dialog Confirmed)'));
          } else {
            svg.appendChild(el('path', {
              class: 've-e is-sig is-ok', d: `M ${xA} 152 L ${xB - 6} 152`,
              style: 'color:var(--ok)', 'marker-end': 'url(#lab1-ah)'
            }));
            svg.appendChild(el('text', { x: xP, y: 144, 'text-anchor': 'middle', 'font-size': 11, class: 'mono', 'font-weight': 600, fill: 'var(--ok)' }, `ACK reaches Bob directly at ${res.ackTarget} (Dialog Confirmed)`));
          }
          svg.appendChild(el('path', {
            class: 've-e is-ok', d: `M ${xA + 6} 182 L ${xB - 6} 182`,
            style: 'color:var(--ok)', 'marker-end': 'url(#lab1-ah)', 'marker-start': 'url(#lab1-ah)'
          }));
          svg.appendChild(el('text', { x: xP, y: 176, 'text-anchor': 'middle', 'font-size': 10.5, class: 'mono', fill: 'var(--ok)' }, 'Sustained two-way RTP audio (call stays up past 32 s)'));
        }
      }

      // Bottom portion: RFC 3261 .ve-dim Timeline (0.0 s to 32.0 s)
      const tlLeft = 56;
      const tlRight = 864;
      const tlW = tlRight - tlLeft;
      const tlY = 266;

      svg.appendChild(el('rect', {
        x: 20, y: 212, width: 880, height: 106, rx: 6,
        fill: 'var(--surface)', stroke: 'var(--border)', 'stroke-width': 1
      }));
      svg.appendChild(el('text', {
        x: 34, y: 232, 'font-size': 11, class: 'mono', 'font-weight': 600
      }, `RFC 3261 Retransmission Timeline (${res.activeTimer}) · 0.0 s to 32.0 s (64 × T1)`));

      // Main dimension rail
      const dimG = el('g', { class: res.ok ? 've-dim' : 've-dim is-key' });
      dimG.appendChild(el('line', { x1: tlLeft, y1: tlY, x2: tlRight, y2: tlY }));
      [0, 4, 8, 12, 16, 20, 24, 28, 32].forEach((sec) => {
        const x = tlLeft + (sec / 32) * tlW;
        dimG.appendChild(el('line', { x1: x, y1: tlY - 5, x2: x, y2: tlY + 5 }));
        dimG.appendChild(el('text', { x, y: tlY + 20, 'text-anchor': 'middle', 'font-size': 10, class: 'mono dim' }, `${sec}s`));
      });
      svg.appendChild(dimG);

      // Plot visible timer ticks
      const visibleTicks = res.ticks.slice(0, Math.min(shownIdx + 1, res.ticks.length));
      visibleTicks.forEach((tk, i) => {
        const x = tlLeft + (tk.t / 32) * tlW;
        const color = tk.kind === 'fatal' ? 'var(--risk)' : tk.kind === 'ok' ? 'var(--ok)' : tk.kind === 'warn' ? 'var(--warn)' : 'var(--accent)';
        svg.appendChild(el('line', { x1: x, y1: tlY - 16, x2: x, y2: tlY, stroke: color, 'stroke-width': 2 }));
        svg.appendChild(el('circle', { cx: x, cy: tlY, r: tk.kind === 'fatal' ? 5.5 : 4, fill: color }));
        // Label key milestones cleanly without overlapping
        const showLabel = tk.kind === 'fatal' || i === 0 || i === visibleTicks.length - 1 || (res.ticks.length <= 5) || tk.t === 3.5 || tk.t === 15.5;
        if (showLabel) {
          const anchor = tk.t > 28 ? 'end' : tk.t < 2 ? 'start' : 'middle';
          const yOff = i % 2 === 1 && tk.t < 28 ? tlY - 22 : tlY - 19;
          svg.appendChild(el('text', {
            x, y: tk.kind === 'fatal' ? tlY - 22 : yOff,
            'text-anchor': anchor, 'font-size': 10, class: 'mono', 'font-weight': tk.kind === 'fatal' ? 600 : 400,
            fill: color
          }, `${tk.t.toFixed(1)}s ${tk.kind === 'fatal' ? tk.label : ''}`.trim()));
        }
      });

      // Bottom summary label
      const lastShown = visibleTicks[visibleTicks.length - 1];
      svg.appendChild(el('text', {
        x: 34, y: 306, 'font-size': 10.5, class: 'mono dim'
      }, lastShown ? `Latest event at t = ${lastShown.t.toFixed(1)} s: ${lastShown.label}` : ''));
    };

    const render = () => {
      const res = evaluate();
      const clampedIdx = Math.min(state.tickIdx, res.ticks.length - 1);
      const latestTick = res.ticks[clampedIdx] || res.ticks[0];

      // Lab challenge milestones
      if (res.mode === 'drop-32' && state.contactPrivate && latestTick.t >= 32.0) {
        state.reproduced32s = true;
      }
      if (state.reproduced32s && res.ok) {
        state.repairedAfterDrop = true;
      }
      if (!state.passed && state.reproduced32s && state.repairedAfterDrop) {
        state.passed = true;
        window.SocraticTutor?.recordLabPass(
          MODULE_ID,
          'Reproduced the 32.0 s Timer G/H drop from a broken Contact IP and restored ACK routing'
        );
      }

      // Sync button states
      presetBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.preset === state.preset)));
      btnContactOk.setAttribute('aria-pressed', String(!state.contactPrivate));
      btnContactBad.setAttribute('aria-pressed', String(state.contactPrivate));
      btnRrOn.setAttribute('aria-pressed', String(state.recordRoute));
      btnRrOff.setAttribute('aria-pressed', String(!state.recordRoute));
      btnUdp.setAttribute('aria-pressed', String(state.transport === 'udp'));
      btnTcp.setAttribute('aria-pressed', String(state.transport === 'tcp'));
      timeOut.textContent = `${latestTick.t.toFixed(1)} s`;

      // KPIs
      const stEl = document.getElementById('lab1-kpi-state');
      stEl.textContent = res.dialogState;
      stEl.className = `kpi-val ${res.ok ? 'is-ok' : 'is-risk'}`;
      document.getElementById('lab1-kpi-state-sub').textContent = res.dialogSub;
      document.getElementById('lab1-kpi-timer').textContent = res.activeTimer;
      document.getElementById('lab1-kpi-retries').textContent = String(res.retries);
      document.getElementById('lab1-kpi-retries-sub').textContent = state.transport === 'udp' ? 'UDP retries (T1=0.5s)' : 'TCP hop reliable';
      const outEl = document.getElementById('lab1-kpi-outcome');
      outEl.textContent = res.outcome;
      outEl.className = `kpi-val ${res.outcomeClass}`;
      document.getElementById('lab1-kpi-outcome-sub').textContent = `t = ${latestTick.t.toFixed(1)} s`;

      // Wire trace preview
      const bobContact = state.contactPrivate ? 'sip:bob@192.168.1.50:5060' : 'sip:bob@203.0.113.44:5060';
      const rrLine = state.recordRoute ? 'Record-Route: <sip:proxy.pbx.local;lr>\n' : '# (Record-Route omitted by proxy)\n';
      const routeLine = state.recordRoute ? 'Route: <sip:proxy.pbx.local;lr>\n' : '# (No Route header — Alice sends ACK straight to Contact IP!)\n';
      wireCode.textContent = res.mode === 'drop-100'
        ? `# Alice INVITE over ${state.transport.toUpperCase()} — 100 Trying lost\nINVITE sip:bob@pbx.local SIP/2.0\nVia: SIP/2.0/${state.transport.toUpperCase()} 198.51.100.12:5060;branch=z9hG4bK-inv-1\n# Retransmits at 0.5s, 1.5s, 3.5s, 7.5s, 15.5s, 31.5s -> Timer B (32.0s) = 408 Request Timeout`
        : `# Bob -> Alice (returned safely via Via stack)\nSIP/2.0 200 OK\nVia: SIP/2.0/${state.transport.toUpperCase()} 198.51.100.12:5060;branch=z9hG4bK-inv-1\n${rrLine}Contact: <${bobContact}>\n\n# Alice's end-to-end 2xx ACK (new branch!)\nACK ${bobContact} SIP/2.0\nVia: SIP/2.0/${state.transport.toUpperCase()} 198.51.100.12:5060;branch=z9hG4bK-ack-2\n${routeLine}CSeq: 1 ACK   # ${res.ackFails ? 'UNREACHABLE -> Bob triggers BYE at 32.0 s!' : 'DELIVERED -> Dialog confirmed!'}`;

      readout.innerHTML = `<strong>FSM Diagnosis:</strong> ${res.failReason}`;

      badgeEl.innerHTML = state.passed
        ? '<span class="chip" data-st="ok">Lab Challenge Verified</span>'
        : '<span class="chip" data-st="info">Lab Challenge In Progress</span>';

      milestonesEl.innerHTML = [
        `<span class="chip" data-st="${state.reproduced32s ? 'ok' : 'info'}">1. Reproduce 32.0 s drop (Corrupt Contact IP)</span>`,
        `<span class="chip" data-st="${state.repairedAfterDrop ? 'ok' : 'info'}">2. Repair ACK (Valid Contact or Record-Route)</span>`
      ].join('');

      renderSvg(res, clampedIdx);
    };

    const applyPreset = (name) => {
      stopPlay();
      state.preset = name;
      state.tickIdx = 99;
      if (name === 'normal') {
        state.contactPrivate = false;
        state.recordRoute = true;
        state.firewalledBob = false;
        state.drop100 = false;
      } else if (name === 'bad-contact') {
        state.contactPrivate = true;
        state.recordRoute = false;
        state.firewalledBob = false;
        state.drop100 = false;
      } else if (name === 'strip-rr') {
        state.contactPrivate = false;
        state.recordRoute = false;
        state.firewalledBob = true;
        state.drop100 = false;
      } else if (name === 'drop-100') {
        state.contactPrivate = false;
        state.recordRoute = true;
        state.firewalledBob = false;
        state.drop100 = true;
      }
      render();
    };

    presetBtns.forEach((btn) => {
      btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
    });

    btnContactOk.addEventListener('click', () => {
      stopPlay();
      state.contactPrivate = false;
      state.firewalledBob = false;
      state.drop100 = false;
      state.preset = 'custom';
      state.tickIdx = 99;
      render();
    });

    btnContactBad.addEventListener('click', () => {
      stopPlay();
      state.contactPrivate = true;
      state.drop100 = false;
      state.preset = 'custom';
      state.tickIdx = 99;
      render();
    });

    btnRrOn.addEventListener('click', () => {
      stopPlay();
      state.recordRoute = true;
      state.drop100 = false;
      state.preset = 'custom';
      state.tickIdx = 99;
      render();
    });

    btnRrOff.addEventListener('click', () => {
      stopPlay();
      state.recordRoute = false;
      state.drop100 = false;
      state.preset = 'custom';
      state.tickIdx = 99;
      render();
    });

    btnUdp.addEventListener('click', () => {
      stopPlay();
      state.transport = 'udp';
      state.tickIdx = 99;
      render();
    });

    btnTcp.addEventListener('click', () => {
      stopPlay();
      state.transport = 'tcp';
      state.tickIdx = 99;
      render();
    });

    btnStep.addEventListener('click', () => {
      stopPlay();
      const res = evaluate();
      if (state.tickIdx >= res.ticks.length - 1) state.tickIdx = 0;
      else state.tickIdx += 1;
      render();
    });

    btnPlay.addEventListener('click', () => {
      if (state.playTimer) {
        stopPlay();
        return;
      }
      const res = evaluate();
      state.tickIdx = 0;
      btnPlay.textContent = 'Pause';
      render();
      state.playTimer = setInterval(() => {
        const cur = evaluate();
        if (state.tickIdx < cur.ticks.length - 1) {
          state.tickIdx += 1;
          render();
        } else {
          stopPlay();
        }
      }, 450);
    });

    render();
  };

  const boot = () => {
    initLadderWireSync();
    initFsmLab();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
