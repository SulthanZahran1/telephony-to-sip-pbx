/* Lab 01 — SIP Call Ladder Wire Sync + 32-Second Drop & RFC 3261 Timer Simulator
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

  const initLadderWireSync = () => {
    const stepper = document.getElementById('m1-ladder-steps');
    const deck = document.getElementById('m1-wire-deck');
    const label = document.getElementById('m1-wire-label');
    if (!stepper || !deck) return;

    const blocks = [...deck.querySelectorAll('[data-wire-step]')];
    const titles = [
      'Step 1 · REGISTER (check in without password)',
      'Step 2 · 401 Unauthorized (one-time Digest challenge)',
      'Step 3 · REGISTER (hashed password proof)',
      'Step 4 · 200 OK (phonebook binding saved)',
      'Step 5 · INVITE (switchboard pushes Via and Record-Route)',
      'Step 6 · 100 Trying (receipt from proxy, stops Timer A)',
      'Step 7 · 180 Ringing (Bob adds To;tag -> early call)',
      'Step 8 · 200 OK (returns via Via; carries Bob Contact)',
      'Step 9 · ACK to 200 OK (new branch; routes via Route + Contact)',
      'Step 10 · BYE (same call dialog, CSeq increments to 2)'
    ];

    const sync = (idx) => {
      blocks.forEach((pre, i) => {
        pre.hidden = i !== idx;
      });
      if (label) label.textContent = `Raw SIP message · ${titles[idx] || `Step ${idx + 1}`}`;
    };

    stepper.addEventListener('ve:step', (e) => {
      sync(e.detail.index);
    });
    sync(0);
  };

  const buildTimerASchedule = () => {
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
    ticks.push({ t: 32.0, label: 'Timer B: 408 timeout', kind: 'fatal' });
    return ticks;
  };

  const buildTimerGSchedule = (transport) => {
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
      ticks.push({ t: 2.0, label: 'TCP connect to 192.168.1.50 stalls', kind: 'warn' });
    }
    ticks.push({ t: 32.0, label: 'Timer H: BYE (no ACK)', kind: 'fatal' });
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
      btnPlay.textContent = 'Play timers';
    };

    const evaluate = () => {
      if (state.drop100) {
        const ticks = state.transport === 'udp'
          ? buildTimerASchedule()
          : [
              { t: 0.0, label: 'INVITE over TCP', kind: 'init' },
              { t: 32.0, label: 'Timer B: 408 timeout', kind: 'fatal' }
            ];
        return {
          mode: 'drop-100',
          ok: false,
          ticks,
          activeTimer: state.transport === 'udp' ? 'Timer A -> B' : 'Timer B (TCP)',
          retries: state.transport === 'udp' ? ticks.length - 2 : 0,
          dialogState: 'Timed out',
          dialogSub: 'No 100 or 200 reply',
          outcome: '408 at 32.0 s',
          outcomeClass: 'is-risk',
          ackTarget: 'none',
          ackFails: true,
          failReason: state.transport === 'tcp'
            ? 'Over TCP, Alice sends INVITE once (TCP handles reliable hop delivery, so UDP Timer A does not run), but because the switchboard never replies with 100 Trying, Timer B still expires at 32.0 s with 408 Request Timeout.'
            : 'Alice never got a 100 Trying receipt to stop Timer A, so her phone retried INVITE over UDP (0.5, 1, 2, 4, 8, 16 s) until Timer B gave up with 408 Request Timeout at 32.0 s.'
        };
      }

      const ackBlocked = !state.recordRoute && (state.contactPrivate || state.firewalledBob);
      const bobContactUri = state.contactPrivate
        ? 'sip:bob@192.168.1.50:5060'
        : 'sip:bob@203.0.113.44:5060';

      if (ackBlocked) {
        const ticks = buildTimerGSchedule(state.transport);
        const failDetail = state.contactPrivate
          ? `Bob's 200 OK followed the Via breadcrumbs back to Alice, so voice audio starts playing normally. Because the switchboard omitted Record-Route, Alice mailed her ACK straight to Bob's private Wi-Fi Contact (${bobContactUri}). ${state.transport === 'tcp' ? 'Switching to TCP does not help — the TCP connection to 192.168.1.50 still stalls, and ' : 'Bob keeps resending 200 OK on Timer G (0.5, 1, 2, 4, 4... s) until '}Timer H runs out at 32.0 s and Bob hangs up with BYE.`
          : `The switchboard stripped Record-Route, so Alice sent ACK straight to Bob's firewalled IP (${bobContactUri}). The firewall drops unsolicited SIP messages and Bob's phone hangs up when Timer H expires at 32.0 s.`;
        return {
          mode: 'drop-32',
          ok: false,
          ticks,
          activeTimer: state.transport === 'udp' ? 'Timer G -> H' : 'Timer H (TCP)',
          retries: state.transport === 'udp' ? ticks.length - 2 : 0,
          dialogState: 'Dropped at 32 s',
          dialogSub: 'ACK never reached Bob',
          outcome: 'BYE at 32.0 s',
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
          { t: 0.5, label: 'ACK confirmed', kind: 'ok' }
        ],
        activeTimer: 'Cleared',
        retries: 0,
        dialogState: 'Confirmed',
        dialogSub: state.recordRoute ? 'Routed via switchboard' : 'Direct public Contact',
        outcome: 'Stays connected',
        outcomeClass: 'is-ok',
        ackTarget: bobContactUri,
        ackFails: false,
        failReason: state.recordRoute
          ? 'Bob\'s 200 OK returned along the Via breadcrumbs with Record-Route: <sip:proxy.pbx.local;lr>. Alice mailed ACK back through the switchboard, which delivered it to Bob and stopped Timer G/H.'
          : `Bob's 200 OK returned along Via with his real public Contact (${bobContactUri}). Alice delivered ACK directly to Bob at 0.5 s and the call stays up.`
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

      const drawNode = (cx, title, sub, cls = 've-n') => {
        const g = el('g', { class: cls });
        g.appendChild(el('rect', { class: 'box', x: cx - 88, y: 12, width: 176, height: 42, rx: 5 }));
        g.appendChild(el('text', { x: cx, y: 30, 'text-anchor': 'middle', 'font-size': 12.5, 'font-weight': 500 }, title));
        g.appendChild(el('text', { x: cx, y: 45, 'text-anchor': 'middle', 'font-size': 10, class: 'mono dim' }, sub));
        svg.appendChild(g);
      };

      drawNode(xA, "Alice's phone", '198.51.100.12:5060');
      drawNode(xP, 'Switchboard (proxy)', state.recordRoute ? 'Record-Route: on' : 'Record-Route: off', state.recordRoute ? 've-n is-ok' : 've-n is-dashed');
      drawNode(
        xB,
        "Bob's phone",
        state.contactPrivate ? 'Contact: 192.168.1.50' : 'Contact: 203.0.113.44',
        state.contactPrivate ? 've-n is-risk' : 've-n'
      );

      [xA, xP, xB].forEach((x) => {
        svg.appendChild(el('line', {
          x1: x, y1: 54, x2: x, y2: 198,
          stroke: 'var(--border-bright)', 'stroke-dasharray': '4 4', 'stroke-width': 1.2
        }));
      });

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
        svg.appendChild(el('text', { x: xA + 110, y: 117, 'font-size': 15, 'font-weight': 500, fill: 'var(--risk)' }, '✕'));
        svg.appendChild(el('text', { x: (xA + xP) / 2, y: 105, 'text-anchor': 'middle', 'font-size': 11, class: 'mono', fill: 'var(--risk)' }, state.transport === 'tcp' ? '100 Trying lost -> waits on Timer B (no UDP retries)' : '100 Trying lost -> Timer A retries INVITE'));
      } else {
        svg.appendChild(el('path', {
          class: 've-e is-sig is-info', d: `M ${xP} 80 L ${xB - 6} 80`,
          style: 'color:var(--info)', 'marker-end': 'url(#lab1-ah)'
        }));
        svg.appendChild(el('text', { x: (xP + xB) / 2, y: 74, 'text-anchor': 'middle', 'font-size': 11, class: 'mono' }, state.recordRoute ? 'INVITE + Record-Route' : 'INVITE (no Record-Route)'));

        svg.appendChild(el('path', {
          class: 've-e is-sig is-ok', d: `M ${xB} 114 L ${xP + 6} 114`,
          style: 'color:var(--ok)', 'marker-end': 'url(#lab1-ah)'
        }));
        svg.appendChild(el('path', {
          class: 've-e is-sig is-ok', d: `M ${xP} 114 L ${xA + 6} 114`,
          style: 'color:var(--ok)', 'marker-end': 'url(#lab1-ah)'
        }));
        svg.appendChild(el('text', { x: xP, y: 106, 'text-anchor': 'middle', 'font-size': 11, class: 'mono', fill: 'var(--ok)' }, '200 OK returns along Via breadcrumbs (voice audio starts)'));

        if (res.ackFails) {
          svg.appendChild(el('path', {
            class: 've-e is-sig is-risk', d: `M ${xA} 152 L ${xP + 135} 152`,
            style: 'color:var(--risk)'
          }));
          svg.appendChild(el('circle', { cx: xP + 145, cy: 152, r: 10, fill: 'var(--risk-dim)', stroke: 'var(--risk)', 'stroke-width': 1.5 }));
          svg.appendChild(el('text', { x: xP + 145, y: 156, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 500, fill: 'var(--risk)' }, '✕'));
          svg.appendChild(el('text', {
            x: (xA + xP + 120) / 2, y: 144, 'text-anchor': 'middle', 'font-size': 11, class: 'mono', 'font-weight': 500, fill: 'var(--risk)'
          }, `ACK -> ${res.ackTarget} (unreachable — never reaches Bob)`));

          const curTick = res.ticks[Math.min(shownIdx, res.ticks.length - 1)];
          if (curTick && curTick.t >= 32.0) {
            svg.appendChild(el('path', {
              class: 've-e is-sig is-risk', d: `M ${xB} 184 L ${xA + 6} 184`,
              style: 'color:var(--risk)', 'marker-end': 'url(#lab1-ah)'
            }));
            svg.appendChild(el('text', {
              x: xP, y: 178, 'text-anchor': 'middle', 'font-size': 11, class: 'mono', 'font-weight': 500, fill: 'var(--risk)'
            }, 't = 32.0 s · Timer H expires -> Bob hangs up with BYE'));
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
            svg.appendChild(el('text', { x: xP, y: 144, 'text-anchor': 'middle', 'font-size': 11, class: 'mono', 'font-weight': 500, fill: 'var(--ok)' }, 'ACK follows Route through switchboard -> Bob (call confirmed)'));
          } else {
            svg.appendChild(el('path', {
              class: 've-e is-sig is-ok', d: `M ${xA} 152 L ${xB - 6} 152`,
              style: 'color:var(--ok)', 'marker-end': 'url(#lab1-ah)'
            }));
            svg.appendChild(el('text', { x: xP, y: 144, 'text-anchor': 'middle', 'font-size': 11, class: 'mono', 'font-weight': 500, fill: 'var(--ok)' }, `ACK reaches Bob directly at ${res.ackTarget} (call confirmed)`));
          }
          svg.appendChild(el('path', {
            class: 've-e is-ok', d: `M ${xA + 6} 182 L ${xB - 6} 182`,
            style: 'color:var(--ok)', 'marker-end': 'url(#lab1-ah)', 'marker-start': 'url(#lab1-ah)'
          }));
          svg.appendChild(el('text', { x: xP, y: 176, 'text-anchor': 'middle', 'font-size': 10.5, class: 'mono', fill: 'var(--ok)' }, 'Two-way voice audio stays up past 32 s'));
        }
      }

      const tlLeft = 56;
      const tlRight = 864;
      const tlW = tlRight - tlLeft;
      const tlY = 266;
      const isZoomedHealthy = res.mode === 'healthy';
      const maxSec = isZoomedHealthy ? 1.0 : 32.0;
      const axisTicks = isZoomedHealthy
        ? [0, 0.2, 0.4, 0.6, 0.8, 1.0]
        : [0, 4, 8, 12, 16, 20, 24, 28, 32];

      svg.appendChild(el('rect', {
        x: 20, y: 212, width: 880, height: 106, rx: 6,
        fill: 'var(--surface)', stroke: 'var(--border)', 'stroke-width': 1
      }));
      svg.appendChild(el('text', {
        x: 34, y: 232, 'font-size': 11, class: 'mono', 'font-weight': 500
      }, isZoomedHealthy
        ? `Call setup clock (${res.activeTimer}) · 0.0 s to 1.0 s (zoomed in)`
        : `Retry clock (${res.activeTimer}) · 0.0 s to 32.0 s (64 × T1)`));

      const dimG = el('g', { class: res.ok ? 've-dim' : 've-dim is-key' });
      dimG.appendChild(el('line', { x1: tlLeft, y1: tlY, x2: tlRight, y2: tlY }));
      axisTicks.forEach((sec) => {
        const x = tlLeft + (sec / maxSec) * tlW;
        dimG.appendChild(el('line', { x1: x, y1: tlY - 5, x2: x, y2: tlY + 5 }));
        dimG.appendChild(el('text', { x, y: tlY + 20, 'text-anchor': 'middle', 'font-size': 10, class: 'mono dim' }, isZoomedHealthy ? `${sec.toFixed(1)}s` : `${sec}s`));
      });
      svg.appendChild(dimG);

      const visibleTicks = res.ticks.slice(0, Math.min(shownIdx + 1, res.ticks.length));
      const hasFatalVisible = visibleTicks.some((t) => t.kind === 'fatal');
      let lastLabelX = -Infinity;
      visibleTicks.forEach((tk, i) => {
        const x = tlLeft + (tk.t / maxSec) * tlW;
        const color = tk.kind === 'fatal' ? 'var(--risk)' : tk.kind === 'ok' ? 'var(--ok)' : tk.kind === 'warn' ? 'var(--warn)' : 'var(--accent)';
        svg.appendChild(el('line', { x1: x, y1: tlY - 16, x2: x, y2: tlY, stroke: color, 'stroke-width': 2 }));
        svg.appendChild(el('circle', { cx: x, cy: tlY, r: tk.kind === 'fatal' ? 5.5 : 4, fill: color }));
        const isLast = i === visibleTicks.length - 1;
        const wantLabel = tk.kind === 'fatal' || i === 0 || isLast || (res.ticks.length <= 5) || tk.t === 3.5 || tk.t === 15.5;
        const clearOfFatal = tk.kind === 'fatal' || !hasFatalVisible || x < tlRight - 155;
        const clearOfPrev = tk.kind === 'fatal' || (x - lastLabelX >= 40);
        if (wantLabel && clearOfFatal && clearOfPrev) {
          const anchor = tk.kind === 'fatal' || x > tlRight - 30 ? 'end' : x < tlLeft + 20 ? 'start' : 'middle';
          svg.appendChild(el('text', {
            x, y: tlY - 21,
            'text-anchor': anchor, 'font-size': 10, class: 'mono', 'font-weight': tk.kind === 'fatal' ? 500 : 400,
            fill: color
          }, `${tk.t.toFixed(1)}s ${tk.kind === 'fatal' ? tk.label : ''}`.trim()));
          lastLabelX = x;
        }
      });

      const lastShown = visibleTicks[visibleTicks.length - 1];
      svg.appendChild(el('text', {
        x: 34, y: 306, 'font-size': 10.5, class: 'mono dim'
      }, lastShown ? `Latest event at t = ${lastShown.t.toFixed(1)} s: ${lastShown.label}` : ''));
    };

    const render = () => {
      const res = evaluate();
      const clampedIdx = Math.min(state.tickIdx, res.ticks.length - 1);
      const latestTick = res.ticks[clampedIdx] || res.ticks[0];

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
          'Reproduced the 32.0 s Timer G/H drop from a private Contact IP and repaired ACK routing'
        );
      }

      presetBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.preset === state.preset)));
      btnContactOk.setAttribute('aria-pressed', String(!state.contactPrivate));
      btnContactBad.setAttribute('aria-pressed', String(state.contactPrivate));
      btnRrOn.setAttribute('aria-pressed', String(state.recordRoute));
      btnRrOff.setAttribute('aria-pressed', String(!state.recordRoute));
      btnUdp.setAttribute('aria-pressed', String(state.transport === 'udp'));
      btnTcp.setAttribute('aria-pressed', String(state.transport === 'tcp'));
      timeOut.textContent = `${latestTick.t.toFixed(1)} s`;

      const stEl = document.getElementById('lab1-kpi-state');
      stEl.textContent = res.dialogState;
      stEl.className = `kpi-val ${res.ok ? 'is-ok' : 'is-risk'}`;
      document.getElementById('lab1-kpi-state-sub').textContent = res.dialogSub;
      document.getElementById('lab1-kpi-timer').textContent = res.activeTimer;
      document.getElementById('lab1-kpi-retries').textContent = String(res.retries);
      document.getElementById('lab1-kpi-retries-sub').textContent = state.transport === 'udp' ? 'UDP retries (T1=0.5s)' : 'No UDP retries (TCP)';
      const outEl = document.getElementById('lab1-kpi-outcome');
      outEl.textContent = res.outcome;
      outEl.className = `kpi-val ${res.outcomeClass}`;
      document.getElementById('lab1-kpi-outcome-sub').textContent = `t = ${latestTick.t.toFixed(1)} s`;

      const bobContact = state.contactPrivate ? 'sip:bob@192.168.1.50:5060' : 'sip:bob@203.0.113.44:5060';
      const rrLine = state.recordRoute ? 'Record-Route: <sip:proxy.pbx.local;lr>\n' : '# Switchboard left out Record-Route\n';
      const routeLine = state.recordRoute ? 'Route: <sip:proxy.pbx.local;lr>\n' : '# No Route header — Alice sends ACK straight to Bob Contact\n';
      wireCode.textContent = res.mode === 'drop-100'
        ? (state.transport === 'tcp'
          ? '# Alice sends INVITE once over TCP — 100 Trying never arrives\nINVITE sip:bob@pbx.local SIP/2.0\nVia: SIP/2.0/TCP 198.51.100.12:5060;branch=z9hG4bK-inv-1\n# No UDP Timer A retries; Timer B still expires at 32.0 s -> 408 Request Timeout'
          : '# Alice sends INVITE over UDP — 100 Trying lost\nINVITE sip:bob@pbx.local SIP/2.0\nVia: SIP/2.0/UDP 198.51.100.12:5060;branch=z9hG4bK-inv-1\n# Timer A retries at 0.5s, 1.5s, 3.5s, 7.5s, 15.5s, 31.5s -> Timer B (32.0s) = 408 Request Timeout')
        : `# Bob -> Alice (returns cleanly along Via breadcrumbs)\nSIP/2.0 200 OK\nVia: SIP/2.0/${state.transport.toUpperCase()} 198.51.100.12:5060;branch=z9hG4bK-inv-1\n${rrLine}Contact: <${bobContact}>\n\n# Alice answer confirmation (new branch)\nACK ${bobContact} SIP/2.0\nVia: SIP/2.0/${state.transport.toUpperCase()} 198.51.100.12:5060;branch=z9hG4bK-ack-2\n${routeLine}CSeq: 1 ACK   # ${res.ackFails ? 'unreachable -> Bob hangs up at 32.0 s' : 'delivered -> call stays connected'}`;

      readout.innerHTML = `<strong>What happened:</strong> ${res.failReason}`;

      badgeEl.innerHTML = state.passed
        ? '<span class="chip" data-st="ok">Lab verified</span>'
        : '<span class="chip" data-st="info">In progress</span>';

      milestonesEl.innerHTML = [
        `<span class="chip" data-st="${state.reproduced32s ? 'ok' : 'info'}">1. Trigger 32.0 s drop (private Contact IP)</span>`,
        `<span class="chip" data-st="${state.repairedAfterDrop ? 'ok' : 'info'}">2. Fix ACK route (valid Contact or Record-Route)</span>`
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
