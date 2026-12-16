/* Lab 02 — Interactive RFC 3550 RTP Header Bit-Ruler, SDP/DTMF Matcher & Jitter/MOS Simulator
 * Pure local JS; zero external dependencies.
 * Verifies Module 02 labChallenge:
 *   Under Network Jitter >= 35 ms and WAN Delay >= 45 ms, tune Jitter Buffer so:
 *   late drops < 2%, Mouth-to-Ear <= 150 ms, and MOS >= 3.9 -> SocraticTutor.recordLabPass('m2-sdp-rtp-quality').
 */
(() => {
  const MODULE_ID = 'm2-sdp-rtp-quality';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const el = (tag, attrs = {}, text) => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
    if (text !== undefined) node.textContent = text;
    return node;
  };

  /* -------------------------------------------------------------
   * 1. Interactive 12-Byte RFC 3550 RTP Header Bit-Ruler
   * ------------------------------------------------------------- */
  const initRtpHeaderInspector = () => {
    const svg = document.getElementById('m2-rtp-svg');
    const detail = document.getElementById('m2-rtp-detail');
    const meta = document.getElementById('m2-rtp-pkt-meta');
    if (!svg || !detail) return;

    const pkt = {
      count: 1,
      seq: 4100,
      ts: 32000,
      marker: 0,
      pt: 0,
      ssrc: '0x4A91C0E2',
      eventNote: 'Normal 20 ms G.711 speech frame',
      selected: 'ts'
    };

    const getFields = () => [
      { id: 'v', row: 0, startBit: 0, bits: 2, label: 'V', val: '2', title: 'Version (2 bits · Bits 0–1)', desc: 'Always 2 for RFC 3550 RTP. Distinguishes RTP from legacy v1 and aids STUN/DTLS demultiplexing on shared UDP ports.' },
      { id: 'p', row: 0, startBit: 2, bits: 1, label: 'P', val: '0', title: 'Padding (1 bit · Bit 2)', desc: 'Set to 1 if trailing padding octets follow the payload (used by some block-cipher SRTP profiles).' },
      { id: 'x', row: 0, startBit: 3, bits: 1, label: 'X', val: '0', title: 'Extension (1 bit · Bit 3)', desc: 'Set to 1 when a header extension follows the fixed 12-byte header (e.g., RFC 6464 audio level or WebRTC transport-wide CC).' },
      { id: 'cc', row: 0, startBit: 4, bits: 4, label: 'CC', val: '0', title: 'CSRC Count (4 bits · Bits 4–7)', desc: 'Number of 32-bit Contributing Source (CSRC) IDs appended by a conference mixer (0 for direct point-to-point calls).' },
      { id: 'm', row: 0, startBit: 8, bits: 1, label: 'M', val: String(pkt.marker), title: 'Marker (1 bit · Bit 8)', desc: 'Set to 1 on the first audio packet after a silence pause (talk-spurt start) so the adaptive jitter buffer knows it is safe to resize without audible pitch glitches.' },
      { id: 'pt', row: 0, startBit: 9, bits: 7, label: 'PT', val: `${pkt.pt} (PCMU)`, title: 'Payload Type (7 bits · Bits 9–15)', desc: 'Identifies the codec agreed in SDP: static 0=PCMU, 8=PCMA, 9=G.722, 18=G.729; dynamic 96–127 (e.g., 101=telephone-event DTMF, 111=Opus).' },
      { id: 'seq', row: 0, startBit: 16, bits: 16, label: 'Sequence Number', val: String(pkt.seq), title: 'Sequence Number (16 bits · Bits 16–31 · Bytes 2–3)', desc: 'Increments strictly by +1 for every RTP packet transmitted — NEVER skips during DTX silence — so the receiver detects true wire packet loss and reorders packets.' },
      { id: 'ts', row: 1, startBit: 0, bits: 32, label: 'Timestamp (32-bit sample clock)', val: `${pkt.ts} (+${pkt.marker ? '8000 after 1s DTX' : '160 / 20ms'})`, title: 'Timestamp (32 bits · Bytes 4–7)', desc: 'Measures the sampling instant of the first octet in the payload at the codec clock rate (8,000 Hz -> +160 per 20 ms, or +8,000 after 1 second of DTX silence).' },
      { id: 'ssrc', row: 2, startBit: 0, bits: 32, label: 'SSRC (Synchronization Source ID)', val: pkt.ssrc, title: 'SSRC (32 bits · Bytes 8–11)', desc: 'Randomly chosen 32-bit identifier uniquely naming this media source stream so mixers and RTCP SR/RR reports correlate statistics accurately.' }
    ];

    const render = () => {
      svg.innerHTML = '';
      const fields = getFields();
      const left = 64;
      const totalW = 876;
      const bitW = totalW / 32;
      const rowY = [46, 104, 162];
      const rowH = 46;

      // Top bit-index ruler (0, 8, 16, 24, 31)
      [0, 4, 8, 16, 24, 31].forEach((b) => {
        const x = left + (b === 31 ? 31.5 : b) * bitW;
        svg.appendChild(el('text', {
          x, y: 26, 'text-anchor': b === 31 ? 'end' : 'start', 'font-size': 10.5, class: 'mono dim'
        }, `bit ${b}`));
      });
      svg.appendChild(el('line', { x1: left, y1: 34, x2: left + totalW, y2: 34, stroke: 'var(--border-bright)', 'stroke-width': 1 }));

      // Byte offset labels on left
      ['Bytes 0–3', 'Bytes 4–7', 'Bytes 8–11'].forEach((lbl, r) => {
        svg.appendChild(el('text', {
          x: 10, y: rowY[r] + 27, 'font-size': 10, class: 'mono dim'
        }, lbl));
      });

      for (const f of fields) {
        const x = left + f.startBit * bitW;
        const w = f.bits * bitW;
        const y = rowY[f.row];
        const isSel = f.id === pkt.selected;
        const isHot = (f.id === 'm' && pkt.marker === 1) || isSel;

        const g = el('g', { style: 'cursor:pointer;' });
        g.appendChild(el('rect', {
          x: x + 1, y, width: w - 2, height: rowH, rx: 4,
          fill: isSel ? 'var(--accent-dim)' : (f.id === 'm' && pkt.marker === 1 ? 'var(--warn-dim)' : 'var(--surface)'),
          stroke: isHot ? 'var(--accent)' : 'var(--border-bright)',
          'stroke-width': isSel ? 2.2 : 1.3
        }));

        const cx = x + w / 2;
        if (f.bits >= 4) {
          g.appendChild(el('text', {
            x: cx, y: y + 19, 'text-anchor': 'middle', 'font-size': 11, class: 'mono', 'font-weight': 600
          }, f.label));
          g.appendChild(el('text', {
            x: cx, y: y + 36, 'text-anchor': 'middle', 'font-size': 10.5, class: 'mono',
            fill: isSel ? 'var(--accent)' : 'var(--text-dim)'
          }, f.val));
        } else {
          g.appendChild(el('text', {
            x: cx, y: y + 19, 'text-anchor': 'middle', 'font-size': 10.5, class: 'mono', 'font-weight': 600
          }, f.label));
          g.appendChild(el('text', {
            x: cx, y: y + 36, 'text-anchor': 'middle', 'font-size': 10, class: 'mono',
            fill: (f.id === 'm' && pkt.marker === 1) ? 'var(--accent)' : 'var(--text-dim)'
          }, f.val));
        }

        g.addEventListener('click', () => {
          pkt.selected = f.id;
          render();
        });
        svg.appendChild(g);
      }

      const active = fields.find((f) => f.id === pkt.selected) || fields[0];
      meta.textContent = `Packet #${pkt.count} · Seq ${pkt.seq} · TS ${pkt.ts} · M=${pkt.marker} · ${pkt.eventNote}`;
      detail.innerHTML = `<strong>${active.title}:</strong> Current value <code>${active.val}</code>. ${active.desc}`;
    };

    document.getElementById('m2-btn-next-pkt')?.addEventListener('click', () => {
      pkt.count += 1;
      pkt.seq += 1;
      pkt.ts += 160;
      pkt.marker = 0;
      pkt.eventNote = 'Steady 20 ms talk frame (+1 Seq, +160 TS)';
      render();
    });

    document.getElementById('m2-btn-dtx')?.addEventListener('click', () => {
      pkt.count += 1;
      pkt.seq += 1;
      pkt.ts += 8000;
      pkt.marker = 1;
      pkt.selected = 'ts';
      pkt.eventNote = '1.0 s DTX silence pause -> Talk-spurt (+1 Seq, +8000 TS, M=1!)';
      render();
    });

    document.getElementById('m2-btn-reset-rtp')?.addEventListener('click', () => {
      pkt.count = 1;
      pkt.seq = 4100;
      pkt.ts = 32000;
      pkt.marker = 0;
      pkt.eventNote = 'Normal 20 ms G.711 speech frame';
      render();
    });

    render();
  };

  /* -------------------------------------------------------------
   * 2. Interactive SDP Offer/Answer & RFC 4733 DTMF Matcher
   * ------------------------------------------------------------- */
  const initSdpMatcher = () => {
    const offerHost = document.getElementById('m2-offer-btns');
    const answerHost = document.getElementById('m2-answer-btns');
    const offerPre = document.querySelector('#m2-sdp-offer-pre code');
    const answerPre = document.querySelector('#m2-sdp-answer-pre code');
    const statusEl = document.getElementById('m2-sdp-status');
    if (!offerHost || !answerHost) return;

    const CATALOG = [
      { pt: 111, name: 'Opus', rtpmap: '111 opus/48000/2', isDtmf: false },
      { pt: 9, name: 'G.722', rtpmap: '9 G722/8000', isDtmf: false },
      { pt: 0, name: 'PCMU', rtpmap: '0 PCMU/8000', isDtmf: false },
      { pt: 8, name: 'PCMA', rtpmap: '8 PCMA/8000', isDtmf: false },
      { pt: 18, name: 'G.729', rtpmap: '18 G729/8000', isDtmf: false },
      { pt: 101, name: 'RFC 4733 DTMF', rtpmap: '101 telephone-event/8000', isDtmf: true }
    ];

    const offerSet = new Set([111, 0, 8, 101]);
    const answerSet = new Set([0, 8, 18, 101]);

    const formatSdp = (owner, ip, port, pts) => {
      const list = CATALOG.filter((c) => pts.includes(c.pt));
      const mLine = `m=audio ${port} RTP/AVP ${list.map((c) => c.pt).join(' ') || '0'}`;
      const rtpmaps = list.map((c) => `a=rtpmap:${c.rtpmap}`).join('\n');
      const fmtp = list.some((c) => c.pt === 101) ? '\na=fmtp:101 0-16' : '';
      return `v=0\no=${owner} 2890844526 2890844526 IN IP4 ${ip}\nc=IN IP4 ${ip}\nt=0 0\n${mLine}\n${rtpmaps}${fmtp}\na=ptime:20\na=sendrecv`;
    };

    const render = () => {
      const renderBtns = (host, set) => {
        host.innerHTML = '';
        for (const c of CATALOG) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn-toggle';
          btn.setAttribute('aria-pressed', String(set.has(c.pt)));
          btn.textContent = `${c.pt} ${c.name}`;
          btn.addEventListener('click', () => {
            if (set.has(c.pt)) set.delete(c.pt);
            else set.add(c.pt);
            render();
          });
          host.appendChild(btn);
        }
      };

      renderBtns(offerHost, offerSet);
      renderBtns(answerHost, answerSet);

      const offered = CATALOG.filter((c) => offerSet.has(c.pt));
      const commonAudio = offered.filter((c) => !c.isDtmf && answerSet.has(c.pt));
      const dtmfOk = offerSet.has(101) && answerSet.has(101);

      offerPre.textContent = `# Alice INVITE SDP Offer\n${formatSdp('alice', '198.51.100.12', 40000, offered.map((c) => c.pt))}`;

      if (!commonAudio.length) {
        statusEl.innerHTML = '<span class="chip" data-st="risk">488 Not Acceptable Here (0 common audio codecs)</span>';
        answerPre.textContent = `# Bob SIP Response (RFC 3264 failure)\nSIP/2.0 488 Not Acceptable Here\nWarning: 305 "Incompatible media format — no shared audio codec"\n# Fix: enable a common codec or insert a B2BUA transcoder.`;
      } else {
        const chosen = commonAudio[0];
        const ansPts = commonAudio.map((c) => c.pt).concat(dtmfOk ? [101] : []);
        const dtmfBadge = dtmfOk
          ? '<span class="chip" data-st="ok">Matched: ' + chosen.name + ' + RFC 4733 DTMF</span>'
          : '<span class="chip" data-st="warn">Matched: ' + chosen.name + ' (No PT 101 — DTMF risk!)</span>';
        statusEl.innerHTML = dtmfBadge;
        answerPre.textContent = `# Bob 200 OK SDP Answer (Preferred: ${chosen.name})\n${formatSdp('bob', '203.0.113.44', 42010, ansPts)}`;
      }
    };

    render();
  };

  /* -------------------------------------------------------------
   * 3. Lab 02 — RTP Jitter Buffer, Codec & MOS Simulator
   * ------------------------------------------------------------- */
  const initJitterLab = () => {
    const root = document.getElementById('lab-02-root');
    if (!root) return;

    const playoutG = document.getElementById('lab2-playout');
    const budgetG = document.getElementById('lab2-budget');
    const jitterIn = document.getElementById('lab2-jitter');
    const lossIn = document.getElementById('lab2-loss');
    const bufIn = document.getElementById('lab2-buf');
    const wanIn = document.getElementById('lab2-wan');
    const codecSel = document.getElementById('lab2-codec');
    const readout = document.getElementById('lab2-readout');
    const milestonesEl = document.getElementById('lab2-milestones');
    const badgeEl = document.getElementById('lab2-badge');

    const CODECS = {
      pcmu: { name: 'G.711 PCMU', l3Kbps: 80, ie: 0, bpl: 4.3, codecDelay: 25, fecFactor: 1.0 },
      g722: { name: 'G.722 Wideband', l3Kbps: 80, ie: 0, bpl: 4.5, codecDelay: 26, fecFactor: 1.0 },
      opus: { name: 'Opus 32k + FEC', l3Kbps: 48, ie: 2, bpl: 15.0, codecDelay: 26.5, fecFactor: 0.65 },
      g729: { name: 'G.729A (8 kbps)', l3Kbps: 24, ie: 11, bpl: 19.0, codecDelay: 35, fecFactor: 1.0 }
    };

    // 50 deterministic realistic jitter delay multipliers (median ~0.62, 98th pct ~1.54, max 1.66)
    const SPREAD = [
      0.18, 0.45, 0.92, 0.31, 0.74, 1.12, 0.25, 0.63, 1.38, 0.41,
      0.55, 0.88, 0.22, 1.05, 0.67, 0.34, 1.48, 0.59, 0.19, 0.81,
      0.47, 1.24, 0.62, 0.28, 0.95, 1.66, 0.52, 0.39, 1.15, 0.71,
      0.24, 0.84, 1.32, 0.43, 0.68, 0.16, 1.08, 0.57, 0.91, 0.35,
      1.54, 0.49, 0.77, 0.29, 1.19, 0.64, 0.37, 0.86, 0.53, 0.27
    ];

    const alreadyPassed = Boolean(window.SocraticTutor?.loadProgress()?.modules?.[MODULE_ID]?.lab_passed);
    let passed = alreadyPassed;

    const computeSimulation = (jitterMs, wireLossPct, bufMs, wanMs, codecKey) => {
      const codec = CODECS[codecKey] || CODECS.pcmu;
      const n = SPREAD.length;
      const wireLostCount = Math.round((wireLossPct / 100) * n);
      const wireLostIdx = new Set();
      if (wireLostCount > 0) {
        const step = n / wireLostCount;
        for (let k = 0; k < wireLostCount; k += 1) {
          wireLostIdx.add(Math.min(n - 1, Math.floor(k * step + step * 0.45)));
        }
      }

      const packets = [];
      let rfcJ = 0;
      let prevR = null;
      let prevS = null;
      let lateCount = 0;
      let playedCount = 0;

      for (let i = 0; i < n; i += 1) {
        const sendMs = i * 20;
        const extraDelay = jitterMs * SPREAD[i];
        const recvMs = sendMs + wanMs + extraDelay;
        const lostOnWire = wireLostIdx.has(i);
        let status = 'ok';

        if (lostOnWire) {
          status = 'wire-loss';
        } else {
          if (prevR !== null) {
            const D = (recvMs - prevR) - (sendMs - prevS);
            rfcJ = rfcJ + (Math.abs(D) - rfcJ) / 16;
          }
          prevR = recvMs;
          prevS = sendMs;
          if (extraDelay > bufMs) {
            status = 'late';
            lateCount += 1;
          } else {
            status = 'ok';
            playedCount += 1;
          }
        }
        packets.push({ i, extraDelay, status });
      }

      const lateDropPct = (lateCount / n) * 100;
      const m2eMs = codec.codecDelay + wanMs + bufMs;

      // ITU-T G.107 E-Model (simplified R-factor -> MOS)
      const R0 = 93.2;
      const Id = 0.024 * m2eMs + 0.11 * Math.max(0, m2eMs - 177.3);
      const rawEffLoss = wireLossPct + lateDropPct * (1 - wireLossPct / 100);
      const effLoss = rawEffLoss * codec.fecFactor;
      const IeEff = codec.ie + (95 - codec.ie) * (effLoss / (effLoss + codec.bpl));
      const R = Math.max(0, Math.min(100, R0 - Id - IeEff));
      const mos = R <= 0
        ? 1.0
        : R >= 100
        ? 4.5
        : Math.max(1.0, Math.min(4.5, 1 + 0.035 * R + R * (R - 60) * (100 - R) * 7e-6));

      return { codec, packets, rfcJ, lateCount, wireLostCount, playedCount, lateDropPct, m2eMs, R, mos };
    };

    const renderSvg = (sim, bufMs, wanMs) => {
      playoutG.innerHTML = '';
      budgetG.innerHTML = '';

      // 1) Top Playout Timeline (first 36 packets for clean legible columns)
      const left = 52;
      const right = 896;
      const plotW = right - left;
      const topY = 30;
      const baseY = 156;
      const plotH = baseY - topY;
      const maxScaleMs = 175;

      playoutG.appendChild(el('rect', {
        x: left, y: topY, width: plotW, height: plotH, rx: 4,
        fill: 'var(--surface)', stroke: 'var(--border)', 'stroke-width': 1
      }));
      playoutG.appendChild(el('text', {
        x: left, y: 19, 'font-size': 11.5, class: 'mono', 'font-weight': 600
      }, 'RTP Packet Arrival Jitter vs Jitter Buffer Playout Ceiling (50-packet window)'));

      // Y-axis scale ticks
      [0, 50, 100, 150].forEach((ms) => {
        const y = baseY - (ms / maxScaleMs) * plotH;
        playoutG.appendChild(el('line', {
          x1: left, y1: y, x2: right, y2: y,
          stroke: 'var(--border)', 'stroke-dasharray': '3 3', 'stroke-width': 1
        }));
        playoutG.appendChild(el('text', {
          x: left - 8, y: y + 4, 'text-anchor': 'end', 'font-size': 10, class: 'mono dim'
        }, `${ms}ms`));
      });

      // Packet bars
      const count = sim.packets.length;
      const slotW = plotW / count;
      const barW = Math.max(8, slotW - 4);
      sim.packets.forEach((p, idx) => {
        const x = left + idx * slotW + (slotW - barW) / 2;
        if (p.status === 'wire-loss') {
          playoutG.appendChild(el('rect', {
            x, y: baseY - 26, width: barW, height: 26, rx: 2,
            fill: 'var(--warn-dim)', stroke: 'var(--warn)', 'stroke-width': 1.2, 'stroke-dasharray': '2 2'
          }));
          playoutG.appendChild(el('text', {
            x: x + barW / 2, y: baseY - 9, 'text-anchor': 'middle', 'font-size': 9, class: 'mono', fill: 'var(--warn)'
          }, 'P'));
        } else {
          const clamped = Math.min(maxScaleMs, p.extraDelay);
          const h = Math.max(4, (clamped / maxScaleMs) * plotH);
          const color = p.status === 'late' ? 'var(--risk)' : 'var(--ok)';
          const fill = p.status === 'late' ? 'var(--risk-dim)' : 'var(--ok-dim)';
          playoutG.appendChild(el('rect', {
            x, y: baseY - h, width: barW, height: h, rx: 2,
            fill, stroke: color, 'stroke-width': 1.3
          }));
        }
      });

      // Jitter Buffer Playout Ceiling Line
      const bufY = baseY - (Math.min(maxScaleMs, bufMs) / maxScaleMs) * plotH;
      playoutG.appendChild(el('line', {
        x1: left, y1: bufY, x2: right, y2: bufY,
        stroke: 'var(--accent)', 'stroke-width': 2.2, 'stroke-dasharray': '7 4'
      }));
      playoutG.appendChild(el('rect', {
        x: right - 186, y: Math.max(topY + 4, bufY - 22), width: 180, height: 18, rx: 3,
        fill: 'var(--surface)', stroke: 'var(--accent)', 'stroke-width': 1
      }));
      playoutG.appendChild(el('text', {
        x: right - 96, y: Math.max(topY + 16, bufY - 10), 'text-anchor': 'middle',
        'font-size': 10.5, class: 'mono', 'font-weight': 600, fill: 'var(--accent)'
      }, `Buffer Ceiling: ${bufMs} ms`));

      // Legend below plot
      playoutG.appendChild(el('text', {
        x: left, y: 174, 'font-size': 10.5, class: 'mono dim'
      }, `● Green = Played (${sim.playedCount})   ▲ Amber [P] = Wire Drop / PLC (${sim.wireLostCount})   ✕ Red = Late Drop past ${bufMs} ms (${sim.lateCount})`));

      // 2) Bottom Stacked Mouth-to-Ear Latency Bar vs 150 ms ITU-T G.114 Ceiling
      const barY = 216;
      const barH = 34;
      const maxM2E = 300;
      const m2eScale = (ms) => (Math.min(maxM2E, ms) / maxM2E) * plotW;

      budgetG.appendChild(el('text', {
        x: left, y: 204, 'font-size': 11.5, class: 'mono', 'font-weight': 600
      }, `One-Way Mouth-to-Ear Latency Budget: ${sim.m2eMs.toFixed(0)} ms total (ITU-T G.114 good ceiling = 150 ms)`));

      budgetG.appendChild(el('rect', {
        x: left, y: barY, width: plotW, height: barH, rx: 4,
        fill: 'var(--surface)', stroke: 'var(--border)', 'stroke-width': 1
      }));

      const wCodec = m2eScale(sim.codec.codecDelay);
      const wWan = m2eScale(wanMs);
      const wBuf = Math.min(plotW - wCodec - wWan, m2eScale(bufMs));

      // Codec + ptime
      budgetG.appendChild(el('rect', {
        x: left, y: barY, width: wCodec, height: barH,
        fill: 'var(--info-dim)', stroke: 'var(--info)', 'stroke-width': 1.4
      }));
      if (wCodec > 56) {
        budgetG.appendChild(el('text', { x: left + wCodec / 2, y: barY + 21, 'text-anchor': 'middle', 'font-size': 10, class: 'mono' }, `Codec ${sim.codec.codecDelay}ms`));
      }

      // WAN delay
      budgetG.appendChild(el('rect', {
        x: left + wCodec, y: barY, width: wWan, height: barH,
        fill: 'var(--ok-dim)', stroke: 'var(--ok)', 'stroke-width': 1.4
      }));
      if (wWan > 56) {
        budgetG.appendChild(el('text', { x: left + wCodec + wWan / 2, y: barY + 21, 'text-anchor': 'middle', 'font-size': 10, class: 'mono' }, `WAN ${wanMs}ms`));
      }

      // Jitter Buffer
      const over150 = sim.m2eMs > 150;
      budgetG.appendChild(el('rect', {
        x: left + wCodec + wWan, y: barY, width: Math.max(0, wBuf), height: barH,
        fill: over150 ? 'var(--risk-dim)' : 'var(--accent-dim)',
        stroke: over150 ? 'var(--risk)' : 'var(--accent)', 'stroke-width': 1.5
      }));
      if (wBuf > 62) {
        budgetG.appendChild(el('text', { x: left + wCodec + wWan + wBuf / 2, y: barY + 21, 'text-anchor': 'middle', 'font-size': 10, class: 'mono', 'font-weight': 600 }, `Buffer ${bufMs}ms`));
      }

      // 150 ms ITU-T G.114 Vertical Marker
      const x150 = left + m2eScale(150);
      budgetG.appendChild(el('line', {
        x1: x150, y1: barY - 8, x2: x150, y2: barY + barH + 10,
        stroke: over150 ? 'var(--risk)' : 'var(--ok)', 'stroke-width': 2, 'stroke-dasharray': '5 3'
      }));
      budgetG.appendChild(el('text', {
        x: x150 + 6, y: barY + barH + 24, 'font-size': 10.5, class: 'mono', 'font-weight': 600,
        fill: over150 ? 'var(--risk)' : 'var(--ok)'
      }, '150 ms ITU-T G.114 Limit'));

      // Dimension rail under active total M2E
      const totalEnd = left + Math.min(plotW, wCodec + wWan + wBuf);
      const gDim = el('g', { class: over150 ? 've-dim is-key' : 've-dim' });
      gDim.appendChild(el('line', { x1: left, y1: barY + barH + 16, x2: totalEnd, y2: barY + barH + 16 }));
      gDim.appendChild(el('line', { x1: left, y1: barY + barH + 11, x2: left, y2: barY + barH + 21 }));
      gDim.appendChild(el('line', { x1: totalEnd, y1: barY + barH + 11, x2: totalEnd, y2: barY + barH + 21 }));
      gDim.appendChild(el('text', {
        x: left + (totalEnd - left) / 2, y: barY + barH + 34, 'text-anchor': 'middle', 'font-size': 10.5, class: 'mono'
      }, `${sim.m2eMs.toFixed(0)} ms mouth-to-ear`));
      budgetG.appendChild(gDim);
    };

    const render = () => {
      const jitterMs = Number(jitterIn.value);
      const wireLossPct = Number(lossIn.value);
      const bufMs = Number(bufIn.value);
      const wanMs = Number(wanIn.value);
      const codecKey = codecSel.value;

      document.getElementById('lab2-jitter-out').textContent = `${jitterMs} ms`;
      document.getElementById('lab2-loss-out').textContent = `${wireLossPct.toFixed(1)}%`;
      document.getElementById('lab2-buf-out').textContent = `${bufMs} ms`;
      document.getElementById('lab2-wan-out').textContent = `${wanMs} ms`;

      const sim = computeSimulation(jitterMs, wireLossPct, bufMs, wanMs, codecKey);

      // KPIs
      document.getElementById('lab2-kpi-jitter').textContent = `${sim.rfcJ.toFixed(1)} ms`;
      const lateEl = document.getElementById('lab2-kpi-late');
      lateEl.textContent = `${sim.lateDropPct.toFixed(1)}%`;
      lateEl.className = `kpi-val ${sim.lateDropPct < 2 ? 'is-ok' : sim.lateDropPct < 8 ? 'is-warn' : 'is-risk'}`;
      document.getElementById('lab2-kpi-late-sub').textContent = `${sim.lateCount} of 50 packets`;

      const m2eEl = document.getElementById('lab2-kpi-m2e');
      m2eEl.textContent = `${sim.m2eMs.toFixed(0)} ms`;
      m2eEl.className = `kpi-val ${sim.m2eMs <= 150 ? 'is-ok' : sim.m2eMs <= 200 ? 'is-warn' : 'is-risk'}`;

      const mosEl = document.getElementById('lab2-kpi-mos');
      mosEl.textContent = sim.mos.toFixed(2);
      mosEl.className = `kpi-val ${sim.mos >= 3.9 ? 'is-ok' : sim.mos >= 3.4 ? 'is-warn' : 'is-risk'}`;
      document.getElementById('lab2-kpi-r').textContent = `R-Factor: ${sim.R.toFixed(1)}`;

      document.getElementById('lab2-kpi-bw').textContent = `${sim.codec.l3Kbps} kbps`;
      document.getElementById('lab2-kpi-codec-sub').textContent = sim.codec.name;

      // Challenge checks
      const condLoad = jitterMs >= 35 && wanMs >= 45;
      const condLate = sim.lateDropPct < 2.0;
      const condM2e = sim.m2eMs <= 150;
      const condMos = sim.mos >= 3.9;

      if (!passed && condLoad && condLate && condM2e && condMos) {
        passed = true;
        window.SocraticTutor?.recordLabPass(
          MODULE_ID,
          `Tuned jitter buffer (${bufMs} ms) under ${jitterMs} ms jitter & ${wanMs} ms WAN -> ${sim.lateDropPct.toFixed(1)}% late drops, ${sim.m2eMs.toFixed(0)} ms M2E, MOS ${sim.mos.toFixed(2)}`
        );
      }

      badgeEl.innerHTML = passed
        ? '<span class="chip" data-st="ok">Lab Challenge Verified</span>'
        : '<span class="chip" data-st="info">Lab Challenge In Progress</span>';

      milestonesEl.innerHTML = [
        `<span class="chip" data-st="${condLoad ? 'ok' : 'warn'}">Stress: Jitter &ge; 35 ms &amp; WAN &ge; 45 ms</span>`,
        `<span class="chip" data-st="${condLate ? 'ok' : 'risk'}">Late Drops &lt; 2% (${sim.lateDropPct.toFixed(1)}%)</span>`,
        `<span class="chip" data-st="${condM2e ? 'ok' : 'risk'}">M2E &le; 150 ms (${sim.m2eMs.toFixed(0)} ms)</span>`,
        `<span class="chip" data-st="${condMos ? 'ok' : 'warn'}">MOS &ge; 3.90 (${sim.mos.toFixed(2)})</span>`
      ].join('');

      let advice = '';
      if (sim.lateDropPct >= 2) {
        advice = `Your ${bufMs} ms buffer is too shallow for ${jitterMs} ms jitter — ${sim.lateCount} packets arrived past deadline and were discarded. Increase the Jitter Buffer depth.`;
      } else if (sim.m2eMs > 150) {
        advice = `Late drops are eliminated, but ${sim.m2eMs.toFixed(0)} ms mouth-to-ear latency exceeds ITU-T G.114's 150 ms conversational ceiling. Trim buffer depth closer to the tail of the jitter spread.`;
      } else if (sim.mos < 3.9) {
        advice = `Timing is clean, yet codec impairment or wire packet loss (${wireLossPct}%) dragged MOS down to ${sim.mos.toFixed(2)}. Try lowering wire loss or switching to G.711 / G.722 / Opus with FEC.`;
      } else {
        advice = `Balanced playout: ${sim.lateDropPct.toFixed(1)}% late drops, ${sim.m2eMs.toFixed(0)} ms one-way delay (within G.114), and toll-quality MOS ${sim.mos.toFixed(2)} (R = ${sim.R.toFixed(1)}).`;
      }

      readout.innerHTML = `<strong>Quality Assessment:</strong> ${advice}`;
      renderSvg(sim, bufMs, wanMs);
    };

    [jitterIn, lossIn, bufIn, wanIn].forEach((inp) => inp.addEventListener('input', render));
    codecSel.addEventListener('change', render);
    render();
  };

  const boot = () => {
    initRtpHeaderInspector();
    initSdpMatcher();
    initJitterLab();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
