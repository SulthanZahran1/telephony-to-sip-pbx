/* Lab 03 — One-Way Audio & NAT Traversal Debugger
 * Pure local JS; zero external dependencies.
 * Verifies Module 03 labChallenge:
 *   Reproduce One-Way Audio (NAT -> Public without Symmetric RTP/Relay) AND Sym-to-Sym No Audio,
 *   then achieve full clean two-way audio on both WITHOUT SIP ALG -> SocraticTutor.recordLabPass('m3-nat-traversal').
 */
(() => {
  const MODULE_ID = 'm3-nat-traversal';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const el = (tag, attrs = {}, text) => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const init = () => {
    const root = document.getElementById('lab-03-root');
    if (!root) return;

    const sceneG = document.getElementById('lab3-scene');
    const flowAB = document.getElementById('lab3-flow-ab');
    const flowBA = document.getElementById('lab3-flow-ba');

    const callerSel = document.getElementById('lab3-caller-nat');
    const calleeSel = document.getElementById('lab3-callee-nat');
    const togRport = document.getElementById('lab3-tog-rport');
    const togSymRtp = document.getElementById('lab3-tog-symrtp');
    const togStun = document.getElementById('lab3-tog-stun');
    const togRelay = document.getElementById('lab3-tog-relay');
    const togAlg = document.getElementById('lab3-tog-alg');

    const sdpACode = document.querySelector('#lab3-sdp-a code');
    const sdpBCode = document.querySelector('#lab3-sdp-b code');
    const readout = document.getElementById('lab3-readout');
    const milestonesEl = document.getElementById('lab3-milestones');
    const badgeEl = document.getElementById('lab3-badge');

    const alreadyPassed = Boolean(window.SocraticTutor?.loadProgress()?.modules?.[MODULE_ID]?.lab_passed);

    const state = {
      caller: 'cone',   // 'public' | 'cone' | 'sym'
      callee: 'public', // 'public' | 'cone' | 'sym'
      rport: true,
      symRtp: false,
      stun: false,
      relay: false,
      sipAlg: false,
      seenOneWay: alreadyPassed,
      fixedOneWay: alreadyPassed,
      seenSymNoAudio: alreadyPassed,
      fixedSymNoAudio: alreadyPassed,
      passed: alreadyPassed
    };

    const simulate = () => {
      const aNat = state.caller !== 'public';
      const bNat = state.callee !== 'public';

      // 1. SIP Signaling check
      const sigOk = (!aNat && !bNat) || state.rport || state.sipAlg;
      let sigReason = 'Public IPs — direct SIP signaling OK';
      if (aNat || bNat) {
        if (state.rport) sigReason = 'Via;rport + received= keeps SIP responses & pinholes aligned';
        else if (state.sipAlg) sigReason = 'SIP ALG rewrote Via/Contact (fragile; breaks TLS/Content-Length!)';
        else sigReason = 'SIP responses sent to private Via IP -> 200 OK never arrives!';
      }

      // 2. Media SDP & path physics
      let aToB = false;
      let bToA = false;
      let abReason = '';
      let baReason = '';
      let sdpAIp = state.caller === 'public' ? '198.51.100.12' : '192.168.1.50';
      let sdpAPort = 40000;
      let sdpBIp = state.callee === 'public' ? '203.0.113.10' : '10.0.4.20';
      let sdpBPort = 42000;
      let sdpANote = 'Raw local LAN IP';
      let sdpBNote = state.callee === 'public' ? 'Public PBX IP' : 'Raw local LAN IP';

      if (!sigOk) {
        abReason = 'No call setup (SIP failed)';
        baReason = 'No call setup (SIP failed)';
      } else if (state.relay) {
        // RTPEngine / TURN public relay anchors BOTH sides!
        aToB = true;
        bToA = true;
        sdpAIp = '203.0.113.20';
        sdpAPort = 30000;
        sdpBIp = '203.0.113.20';
        sdpBPort = 30002;
        sdpANote = 'Rewritten to RTPEngine / TURN public anchor';
        sdpBNote = 'Rewritten to RTPEngine / TURN public anchor';
        abReason = 'Alice punches out to RTPEngine -> relayed to Bob';
        baReason = 'Bob punches out to RTPEngine -> relayed to Alice';
      } else if (!aNat && !bNat) {
        aToB = true;
        bToA = true;
        sdpANote = 'Public routable IP';
        sdpBNote = 'Public routable IP';
        abReason = 'Direct public RTP OK';
        baReason = 'Direct public RTP OK';
      } else if (aNat && !bNat) {
        // Alice behind NAT -> Public PBX
        aToB = true;
        abReason = 'Alice sends outbound RTP to Public PBX 203.0.113.10';

        if (state.symRtp) {
          bToA = true;
          sdpANote = 'Private in SDP, ignored — PBX latches real NAT src_ip:port';
          baReason = 'PBX latches onto Alice\'s observed NAT pinhole (Symmetric RTP)';
        } else if (state.stun && state.caller === 'cone') {
          bToA = true;
          sdpAIp = '198.51.100.7';
          sdpAPort = 41200;
          sdpANote = 'STUN reflexive IP:port (valid on EIM Cone NAT)';
          baReason = 'Cone NAT reuses STUN port 41200 for PBX return RTP';
        } else if (state.stun && state.caller === 'sym') {
          bToA = false;
          sdpAIp = '198.51.100.7';
          sdpAPort = 41200;
          sdpANote = 'STUN port 41200 — INVALID for PBX under EDM Symmetric NAT!';
          baReason = 'EDM NAT mapped port 53901 for PBX, NOT STUN port 41200 -> DROPPED';
        } else if (state.sipAlg) {
          bToA = true;
          sdpAIp = '198.51.100.7';
          sdpAPort = 40000;
          sdpANote = 'Router SIP ALG rewrote c= (breaks TLS / Content-Length risk)';
          baReason = 'ALG rewrote SDP (works only on plaintext UDP; unsafe)';
        } else {
          bToA = false;
          baReason = 'PBX sends RTP to 192.168.1.50 (unroutable private IP -> DROPPED)';
        }
      } else if (!aNat && bNat) {
        // Public Caller -> NAT Callee (exact mirror)
        bToA = true;
        baReason = 'Bob sends outbound RTP to Alice\'s Public IP 198.51.100.12';
        if (state.symRtp) {
          aToB = true;
          sdpBNote = 'Private in SDP, ignored — Alice latches Bob\'s observed NAT port';
          abReason = 'Alice latches onto Bob\'s observed NAT pinhole (Symmetric RTP)';
        } else if (state.stun && state.callee === 'cone') {
          aToB = true;
          sdpBIp = '203.0.113.88';
          sdpBPort = 43100;
          sdpBNote = 'STUN reflexive IP:port (valid on EIM Cone NAT)';
          abReason = 'Bob\'s Cone NAT reuses STUN port 43100';
        } else if (state.stun && state.callee === 'sym') {
          aToB = false;
          sdpBIp = '203.0.113.88';
          sdpBPort = 43100;
          sdpBNote = 'STUN port 43100 — INVALID for Alice under EDM Symmetric NAT!';
          abReason = 'Bob\'s EDM NAT rejects RTP sent to stale STUN port 43100';
        } else if (state.sipAlg) {
          aToB = true;
          sdpBIp = '203.0.113.88';
          sdpBPort = 42000;
          sdpBNote = 'Router SIP ALG rewrote c= (fragile hack)';
          abReason = 'ALG rewrote Bob\'s SDP (plaintext UDP only)';
        } else {
          aToB = false;
          abReason = 'Alice sends RTP to 10.0.4.20 (unroutable private IP -> DROPPED)';
        }
      } else {
        // Both behind NAT!
        if (state.caller === 'cone' && state.callee === 'cone' && state.stun) {
          aToB = true;
          bToA = true;
          sdpAIp = '198.51.100.7';
          sdpAPort = 41200;
          sdpBIp = '203.0.113.88';
          sdpBPort = 43100;
          sdpANote = 'STUN reflexive EIM port 41200';
          sdpBNote = 'STUN reflexive EIM port 43100';
          abReason = 'Both EIM Cone NATs reuse STUN ports and punch open';
          baReason = 'Both EIM Cone NATs reuse STUN ports and punch open';
        } else if (state.caller === 'sym' || state.callee === 'sym') {
          aToB = false;
          bToA = false;
          if (state.stun) {
            if (state.caller === 'sym') {
              sdpAIp = '198.51.100.7';
              sdpAPort = 41200;
              sdpANote = 'STUN port 41200 invalid for Bob (EDM allocates new port per dst)';
            } else {
              sdpAIp = '198.51.100.7';
              sdpAPort = 41200;
              sdpANote = 'STUN EIM port 41200';
            }
            if (state.callee === 'sym') {
              sdpBIp = '203.0.113.88';
              sdpBPort = 43100;
              sdpBNote = 'STUN port 43100 invalid for Alice (EDM allocates new port per dst)';
            } else {
              sdpBIp = '203.0.113.88';
              sdpBPort = 43100;
              sdpBNote = 'STUN EIM port 43100';
            }
            abReason = 'EDM Symmetric NAT port mismatch — STUN port dropped!';
            baReason = 'EDM Symmetric NAT port mismatch — STUN port dropped!';
          } else if (state.symRtp) {
            abReason = 'Symmetric-RTP Deadlock: both NAT\'d phones wait for the other\'s first packet!';
            baReason = 'Symmetric-RTP Deadlock: neither can send a valid first packet to 192.168/10.0!';
          } else if (state.sipAlg) {
            abReason = 'Double EDM NAT breaks SIP ALG too — per-destination ports cannot be guessed';
            baReason = 'Double EDM NAT drops inbound RTP despite ALG rewrite';
          } else {
            abReason = 'Alice sends RTP to 10.0.4.20 (unroutable private LAN IP)';
            baReason = 'Bob sends RTP to 192.168.1.50 (unroutable private LAN IP)';
          }
        } else {
          // Cone <-> Cone without STUN or Relay
          aToB = false;
          bToA = false;
          if (state.symRtp) {
            abReason = 'Symmetric-RTP Deadlock: both wait on private IPs without a public anchor';
            baReason = 'Symmetric-RTP Deadlock: enable STUN (for Cone) or RTPEngine/TURN';
          } else {
            abReason = 'Private SDP 10.0.4.20 is unroutable across the internet';
            baReason = 'Private SDP 192.168.1.50 is unroutable across the internet';
          }
        }
      }

      let verdict = 'Two-Way Audio';
      let verdictClass = 'is-ok';
      if (!sigOk) {
        verdict = 'Call Failed';
        verdictClass = 'is-risk';
      } else if (aToB && bToA) {
        verdict = state.sipAlg ? 'Fragile (ALG)' : 'Two-Way Audio';
        verdictClass = state.sipAlg ? 'is-warn' : 'is-ok';
      } else if (aToB || bToA) {
        verdict = 'One-Way Audio';
        verdictClass = 'is-warn';
      } else {
        verdict = 'No Audio';
        verdictClass = 'is-risk';
      }

      return {
        aNat, bNat, sigOk, sigReason, aToB, bToA, abReason, baReason,
        sdpAIp, sdpAPort, sdpBIp, sdpBPort, sdpANote, sdpBNote,
        verdict, verdictClass
      };
    };

    const renderSvg = (res) => {
      sceneG.innerHTML = '';

      // Trust boundaries
      sceneG.appendChild(el('rect', { class: 've-bnd', x: 14, y: 14, width: 274, height: 298, rx: 6 }));
      sceneG.appendChild(el('text', { class: 've-bnd-t', x: 26, y: 33 }, `Caller Side · ${state.caller.toUpperCase()}`));

      sceneG.appendChild(el('rect', { class: 've-bnd', x: 320, y: 14, width: 280, height: 298, rx: 6 }));
      sceneG.appendChild(el('text', { class: 've-bnd-t', x: 332, y: 33 }, 'Public Internet · Proxy / Relay'));

      sceneG.appendChild(el('rect', { class: 've-bnd', x: 632, y: 14, width: 274, height: 298, rx: 6 }));
      sceneG.appendChild(el('text', { class: 've-bnd-t', x: 644, y: 33 }, `Callee Side · ${state.callee.toUpperCase()}`));

      // Helper for boxes
      const box = (x, y, w, h, title, sub, cls = 've-n', sub2 = '') => {
        const g = el('g', { class: cls });
        g.appendChild(el('rect', { class: 'box', x, y, width: w, height: h, rx: 5 }));
        g.appendChild(el('text', { x: x + w / 2, y: y + 23, 'text-anchor': 'middle', 'font-size': 12.5, 'font-weight': 600 }, title));
        g.appendChild(el('text', { x: x + w / 2, y: y + 40, 'text-anchor': 'middle', 'font-size': 10, class: 'mono dim' }, sub));
        if (sub2) {
          g.appendChild(el('text', { x: x + w / 2, y: y + 54, 'text-anchor': 'middle', 'font-size': 9.5, class: 'mono', fill: 'var(--accent)' }, sub2));
        }
        sceneG.appendChild(g);
      };

      // Alice & optional Alice NAT
      box(28, 128, 122, 64, 'Alice UA', state.caller === 'public' ? '198.51.100.12' : '192.168.1.50', 've-n');
      if (res.aNat) {
        const natLabel = state.caller === 'sym' ? 'EDM Sym NAT' : 'EIM Cone NAT';
        const natSub = state.caller === 'sym' ? 'dst1:41200/dst2:53901' : 'any dst -> :41200';
        box(168, 124, 110, 72, natLabel, '198.51.100.7', state.caller === 'sym' ? 've-n is-risk' : 've-n is-dashed', natSub);
      }

      // Center SIP Proxy (top) + RTPEngine/TURN Relay (bottom)
      box(378, 52, 164, 58, 'SIP Proxy / SBC', state.rport ? 'rport + received= ON' : 'No rport (trusts Via)', res.sigOk ? 've-n is-info' : 've-n is-risk');

      if (state.relay) {
        box(366, 206, 188, 66, 'RTPEngine / TURN', '203.0.113.20:30000', 've-n is-ok', 'Media Anchor + Sym RTP');
      } else if (state.stun) {
        box(378, 214, 164, 54, 'STUN Server', 'stun.pbx.local:3478', 've-n is-dashed', 'Discovers outer IP:port');
      } else {
        box(378, 214, 164, 54, 'Direct Media Path', 'No public RTP relay', 've-n is-dashed');
      }

      // Bob & optional Bob NAT
      if (res.bNat) {
        const natLabel = state.callee === 'sym' ? 'EDM Sym NAT' : 'EIM Cone NAT';
        const natSub = state.callee === 'sym' ? 'per-dst port map' : 'any dst -> :43100';
        box(642, 124, 110, 72, natLabel, '203.0.113.88', state.callee === 'sym' ? 've-n is-risk' : 've-n is-dashed', natSub);
      }
      box(770, 128, 122, 64, state.callee === 'public' ? 'Cloud PBX' : 'Bob UA', state.callee === 'public' ? '203.0.113.10' : '10.0.4.20', 've-n');

      // SIP Signaling Line (top)
      const sigColor = res.sigOk ? 'var(--info)' : 'var(--risk)';
      const sigCls = res.sigOk ? 've-e is-sig is-info' : 've-e is-sig is-risk';
      sceneG.appendChild(el('path', {
        class: sigCls, d: 'M 89 128 L 89 81 L 374 81',
        style: `color:${sigColor}`, 'marker-end': 'url(#lab3-ah)'
      }));
      sceneG.appendChild(el('path', {
        class: sigCls, d: 'M 542 81 L 831 81 L 831 124',
        style: `color:${sigColor}`, 'marker-end': 'url(#lab3-ah)'
      }));
      sceneG.appendChild(el('text', {
        x: 460, y: 45, 'text-anchor': 'middle', 'font-size': 10.5, class: 'mono', fill: sigColor
      }, res.sigOk ? 'SIP Control Plane: INVITE / 200 OK / ACK OK' : '✕ SIP Signaling Blocked (Enable Via;rport)'));

      // RTP Path Coordinates (Alice <-> Bob or Alice <-> Relay <-> Bob)
      const startX = 150;
      const endX = 770;
      const abPathD = state.relay
        ? `M ${startX} 152 L 296 152 L 366 232 L 554 232 L 624 152 L ${endX - 4} 152`
        : `M ${startX} 148 L ${endX - 4} 148`;
      const baPathD = state.relay
        ? `M ${endX} 170 L 624 170 L 554 252 L 366 252 L 296 170 L ${startX + 4} 170`
        : `M ${endX} 174 L ${startX + 4} 174`;

      // Alice -> Bob RTP visual
      if (res.aToB) {
        sceneG.appendChild(el('path', {
          class: 've-e is-ok', d: abPathD,
          style: 'color:var(--ok)', 'marker-end': 'url(#lab3-ah)'
        }));
        sceneG.appendChild(el('text', {
          x: 460, y: state.relay ? 196 : 140, 'text-anchor': 'middle',
          'font-size': 11, class: 'mono', 'font-weight': 600, fill: 'var(--ok)'
        }, '● RTP Alice -> Bob: FLOWING'));
        flowAB.setAttribute('d', abPathD);
        flowAB.dataset.flowActive = 'true';
      } else {
        const stopX = res.bNat ? 630 : 480;
        sceneG.appendChild(el('path', {
          class: 've-e is-risk', d: `M ${startX} 148 L ${stopX} 148`,
          style: 'color:var(--risk)'
        }));
        sceneG.appendChild(el('circle', { cx: stopX + 10, cy: 148, r: 9, fill: 'var(--risk-dim)', stroke: 'var(--risk)', 'stroke-width': 1.5 }));
        sceneG.appendChild(el('text', { x: stopX + 10, y: 152, 'text-anchor': 'middle', 'font-size': 11.5, 'font-weight': 700, fill: 'var(--risk)' }, '✕'));
        sceneG.appendChild(el('text', {
          x: 460, y: 138, 'text-anchor': 'middle', 'font-size': 10.5, class: 'mono', 'font-weight': 600, fill: 'var(--risk)'
        }, '✕ RTP Alice -> Bob: DROPPED'));
        flowAB.dataset.flowActive = 'false';
      }

      // Bob -> Alice RTP visual
      if (res.bToA) {
        sceneG.appendChild(el('path', {
          class: 've-e is-ok', d: baPathD,
          style: 'color:var(--ok)', 'marker-end': 'url(#lab3-ah)'
        }));
        sceneG.appendChild(el('text', {
          x: 460, y: state.relay ? 288 : 192, 'text-anchor': 'middle',
          'font-size': 11, class: 'mono', 'font-weight': 600, fill: 'var(--ok)'
        }, '● RTP Bob -> Alice: FLOWING'));
        flowBA.setAttribute('d', baPathD);
        flowBA.dataset.flowActive = 'true';
      } else {
        const stopX = res.aNat ? 290 : 440;
        sceneG.appendChild(el('path', {
          class: 've-e is-risk', d: `M ${endX} 174 L ${stopX} 174`,
          style: 'color:var(--risk)'
        }));
        sceneG.appendChild(el('circle', { cx: stopX - 10, cy: 174, r: 9, fill: 'var(--risk-dim)', stroke: 'var(--risk)', 'stroke-width': 1.5 }));
        sceneG.appendChild(el('text', { x: stopX - 10, y: 178, 'text-anchor': 'middle', 'font-size': 11.5, 'font-weight': 700, fill: 'var(--risk)' }, '✕'));
        sceneG.appendChild(el('text', {
          x: 460, y: 193, 'text-anchor': 'middle', 'font-size': 10.5, class: 'mono', 'font-weight': 600, fill: 'var(--risk)'
        }, '✕ RTP Bob -> Alice: DROPPED'));
        flowBA.dataset.flowActive = 'false';
      }

      // SIP ALG warning banner inside SVG when enabled
      if (state.sipAlg) {
        sceneG.appendChild(el('rect', {
          x: 24, y: 276, width: 254, height: 28, rx: 4,
          fill: 'var(--warn-dim)', stroke: 'var(--warn)', 'stroke-width': 1.2
        }));
        sceneG.appendChild(el('text', {
          x: 151, y: 294, 'text-anchor': 'middle', 'font-size': 10, class: 'mono', 'font-weight': 600, fill: 'var(--warn)'
        }, '▲ SIP ALG ON: breaks TLS & Content-Length'));
      }
    };

    const render = () => {
      const res = simulate();

      // Update challenge milestones
      const isOneWayTopo = (state.caller !== 'public' && state.callee === 'public') || (state.caller === 'public' && state.callee !== 'public');
      const isSymSym = state.caller === 'sym' && state.callee === 'sym';

      if (isOneWayTopo && res.sigOk && (res.aToB !== res.bToA)) {
        state.seenOneWay = true;
      }
      if (isOneWayTopo && res.sigOk && res.aToB && res.bToA && !state.sipAlg) {
        state.fixedOneWay = true;
      }
      if (isSymSym && res.sigOk && !res.aToB && !res.bToA) {
        state.seenSymNoAudio = true;
      }
      if (isSymSym && res.sigOk && res.aToB && res.bToA && !state.sipAlg) {
        state.fixedSymNoAudio = true;
      }

      if (!state.passed && state.seenOneWay && state.fixedOneWay && state.seenSymNoAudio && state.fixedSymNoAudio) {
        state.passed = true;
        window.SocraticTutor?.recordLabPass(
          MODULE_ID,
          'Reproduced and fixed One-Way Audio (NAT->Public) and Sym-to-Sym No Audio cleanly without SIP ALG'
        );
      }

      // Sync toggle aria-pressed
      togRport.setAttribute('aria-pressed', String(state.rport));
      togSymRtp.setAttribute('aria-pressed', String(state.symRtp));
      togStun.setAttribute('aria-pressed', String(state.stun));
      togRelay.setAttribute('aria-pressed', String(state.relay));
      togAlg.setAttribute('aria-pressed', String(state.sipAlg));

      // KPIs
      const sigEl = document.getElementById('lab3-kpi-sig');
      sigEl.textContent = res.sigOk ? '200 OK' : 'No Reply';
      sigEl.className = `kpi-val ${res.sigOk ? 'is-ok' : 'is-risk'}`;
      document.getElementById('lab3-kpi-sig-sub').textContent = state.rport ? 'Via;rport ON' : state.sipAlg ? 'SIP ALG hack' : 'rport OFF';

      const abEl = document.getElementById('lab3-kpi-ab');
      abEl.textContent = res.aToB ? 'Audio OK' : 'Blocked';
      abEl.className = `kpi-val ${res.aToB ? 'is-ok' : 'is-risk'}`;
      document.getElementById('lab3-kpi-ab-sub').textContent = res.aToB ? '50 pkt/s RTP' : 'Dropped';

      const baEl = document.getElementById('lab3-kpi-ba');
      baEl.textContent = res.bToA ? 'Audio OK' : 'Blocked';
      baEl.className = `kpi-val ${res.bToA ? 'is-ok' : 'is-risk'}`;
      document.getElementById('lab3-kpi-ba-sub').textContent = res.bToA ? '50 pkt/s RTP' : 'Dropped';

      const vEl = document.getElementById('lab3-kpi-verdict');
      vEl.textContent = res.verdict;
      vEl.className = `kpi-val ${res.verdictClass}`;
      document.getElementById('lab3-kpi-verdict-sub').textContent = state.sipAlg ? 'Disable SIP ALG!' : state.relay ? 'RTPEngine / TURN' : 'Direct media';

      // SDP Previews
      sdpACode.textContent = `# Alice INVITE SDP (seen by Callee/PBX)\nc=IN IP4 ${res.sdpAIp}   # ${res.sdpANote}\nm=audio ${res.sdpAPort} RTP/AVP 0 101\na=rtpmap:0 PCMU/8000${state.relay ? '\na=candidate:relay 1 udp 16777215 203.0.113.20 30000 typ relay' : state.stun && res.aNat ? `\na=candidate:srflx 1 udp 1694498815 ${res.sdpAIp} ${res.sdpAPort} typ srflx` : ''}`;
      sdpBCode.textContent = `# Bob / PBX 200 OK SDP (seen by Alice)\nc=IN IP4 ${res.sdpBIp}   # ${res.sdpBNote}\nm=audio ${res.sdpBPort} RTP/AVP 0 101\na=rtpmap:0 PCMU/8000${state.relay ? '\na=candidate:relay 1 udp 16777215 203.0.113.20 30002 typ relay' : state.stun && res.bNat ? `\na=candidate:srflx 1 udp 1694498815 ${res.sdpBIp} ${res.sdpBPort} typ srflx` : ''}`;

      // Diagnosis readout
      const algWarn = state.sipAlg
        ? ' <strong>Warning:</strong> SIP ALG is enabled — router regex rewriting breaks TLS/WSS and mangles Content-Length; turn SIP ALG OFF to verify a production-safe fix.'
        : '';
      readout.innerHTML = `<strong>Packet Diagnosis:</strong> <em>Signaling:</em> ${res.sigReason}. <em>Alice &rarr; Bob:</em> ${res.abReason}. <em>Bob &rarr; Alice:</em> ${res.baReason}.${algWarn}`;

      // Badge + milestones
      badgeEl.innerHTML = state.passed
        ? '<span class="chip" data-st="ok">Lab Challenge Verified</span>'
        : '<span class="chip" data-st="info">Lab Challenge In Progress</span>';

      milestonesEl.innerHTML = [
        `<span class="chip" data-st="${state.seenOneWay ? 'ok' : 'info'}">1. Reproduce One-Way Audio</span>`,
        `<span class="chip" data-st="${state.fixedOneWay ? 'ok' : 'info'}">2. Fix One-Way (No SIP ALG)</span>`,
        `<span class="chip" data-st="${state.seenSymNoAudio ? 'ok' : 'info'}">3. Reproduce Sym&harr;Sym No Audio</span>`,
        `<span class="chip" data-st="${state.fixedSymNoAudio ? 'ok' : 'info'}">4. Fix Sym&harr;Sym (No SIP ALG)</span>`
      ].join('');

      renderSvg(res);
    };

    callerSel.addEventListener('change', () => {
      state.caller = callerSel.value;
      render();
    });
    calleeSel.addEventListener('change', () => {
      state.callee = calleeSel.value;
      render();
    });

    const wireToggle = (btn, key) => {
      btn.addEventListener('click', () => {
        state[key] = !state[key];
        render();
      });
    };
    wireToggle(togRport, 'rport');
    wireToggle(togSymRtp, 'symRtp');
    wireToggle(togStun, 'stun');
    wireToggle(togRelay, 'relay');
    wireToggle(togAlg, 'sipAlg');

    render();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
