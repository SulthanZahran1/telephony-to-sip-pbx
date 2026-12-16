/* Lab 00 — Waveform Sampler, Packetization Overhead Ruler & Q.850 <-> SIP Mapper
 * Pure local JS; no external dependencies.
 * Verifies Module 00 labChallenge:
 *   Compare G.711 PCMU at 10 ms (96 kbps, 33.3% overhead) and 20 ms (80 kbps, 20.0% overhead)
 *   plus confirm an 8 kHz Nyquist-safe sample rate -> SocraticTutor.recordLabPass('m0-copper-packets').
 */
(() => {
  const MODULE_ID = 'm0-copper-packets';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const CODECS = {
    g711: { name: 'G.711 PCMU / PCMA', kbps: 64, clock: 8000, note: 'Uncompressed 8-bit companded PCM (8 B/ms)' },
    g722: { name: 'G.722 Wideband', kbps: 64, clock: 16000, note: '16 kHz wideband speech in 64 kbps (RTP clock 8000)' },
    opus: { name: 'Opus Voice (32 kbps)', kbps: 32, clock: 48000, note: 'Adaptive wideband/fullband with built-in FEC' },
    g729: { name: 'G.729A', kbps: 8, clock: 8000, note: 'High-compression 10 ms frames; headers dominate wire rate' }
  };

  const Q850_MAP = {
    '16': {
      cause: 16,
      isup: 'REL (Normal Call Clearing)',
      sip: 'BYE / 200 OK',
      header: 'BYE sip:bob@203.0.113.44:5060 SIP/2.0\nReason: Q.850;cause=16;text="Normal call clearing"',
      meaning: 'Standard hangup after conversation; billing stops at this instant.'
    },
    '17': {
      cause: 17,
      isup: 'REL (User Busy)',
      sip: '486 Busy Here',
      header: 'SIP/2.0 486 Busy Here\nReason: Q.850;cause=17;text="User busy"',
      meaning: 'Remote line is occupied; triggers voicemail or busy tone (billsec = 0).'
    },
    '1': {
      cause: 1,
      isup: 'REL (Unallocated / Unassigned Number)',
      sip: '404 Not Found',
      header: 'SIP/2.0 404 Not Found\nReason: Q.850;cause=1;text="Unallocated number"',
      meaning: 'Dialed E.164 number does not exist in carrier routing tables.'
    },
    '19': {
      cause: 19,
      isup: 'REL (No Answer from User)',
      sip: '480 Temporarily Unavailable',
      header: 'SIP/2.0 480 Temporarily Unavailable\nReason: Q.850;cause=19;text="No answer"',
      meaning: 'Phone rang past the alerting timer without an ANM / 200 OK answer.'
    },
    '21': {
      cause: 21,
      isup: 'REL (Call Rejected)',
      sip: '603 Decline (or 403 Forbidden)',
      header: 'SIP/2.0 603 Decline\nReason: Q.850;cause=21;text="Call rejected"',
      meaning: 'Called endpoint or carrier policy actively refused the call.'
    },
    '34': {
      cause: 34,
      isup: 'REL (No Circuit / Channel Available)',
      sip: '503 Service Unavailable',
      header: 'SIP/2.0 503 Service Unavailable\nReason: Q.850;cause=34;text="No circuit available"',
      meaning: 'Trunk saturated; SIP PBX should immediately fail over to Carrier B (LCR).'
    },
    '41': {
      cause: 41,
      isup: 'REL (Temporary Failure)',
      sip: '503 Service Unavailable',
      header: 'SIP/2.0 503 Service Unavailable\nReason: Q.850;cause=41;text="Temporary failure"',
      meaning: 'Transient upstream switch outage; safe to retry on an alternate route.'
    }
  };

  const el = (tag, attrs = {}, text) => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const init = () => {
    const root = document.getElementById('lab-00-root');
    if (!root) return;

    const waveSvg = document.getElementById('lab0-wave-svg');
    const rulerHdr = document.getElementById('lab0-ruler-hdr');
    const rulerPay = document.getElementById('lab0-ruler-pay');
    const rulerDims = document.getElementById('lab0-ruler-dims');
    const srBtns = [...document.querySelectorAll('#lab0-sr-btns [data-sr]')];
    const ptimeBtns = [...document.querySelectorAll('#lab0-ptime-btns [data-ptime]')];
    const toneInput = document.getElementById('lab0-tone');
    const codecSelect = document.getElementById('lab0-codec');
    const q850Select = document.getElementById('lab0-q850');
    const q850Wire = document.querySelector('#lab0-q850-wire code');
    const readout = document.getElementById('lab0-readout');
    const milestonesEl = document.getElementById('lab0-milestones');
    const badgeEl = document.getElementById('lab0-badge');

    const alreadyPassed = Boolean(window.SocraticTutor?.loadProgress()?.modules?.[MODULE_ID]?.lab_passed);

    const state = {
      sampleRate: 4000,
      toneHz: 3200,
      ptime: 20,
      codec: 'g711',
      q850: '16',
      seen10ms: alreadyPassed,
      seen20ms: alreadyPassed,
      verified8k: alreadyPassed,
      passed: alreadyPassed,
      interacted: false
    };

    const aliasFrequency = (fTone, fSample) => {
      const nyq = fSample / 2;
      if (fTone <= nyq) return fTone;
      const k = Math.round(fTone / fSample);
      return Math.abs(fTone - k * fSample);
    };

    const renderWave = () => {
      waveSvg.innerHTML = '';
      const W = 920;
      const H = 205;
      const left = 56;
      const right = W - 26;
      const plotW = right - left;
      const midY = 108;
      const amp = 56;
      const windowMs = 2.0; // 2 ms window shows clear cycles at 3200 Hz (6.4 cycles) & 8 kHz (16 samples)

      // Background axis & grid
      waveSvg.appendChild(el('rect', {
        x: left, y: 28, width: plotW, height: 152, rx: 4,
        fill: 'var(--surface)', stroke: 'var(--border)', 'stroke-width': 1
      }));
      waveSvg.appendChild(el('line', {
        x1: left, y1: midY, x2: right, y2: midY,
        stroke: 'var(--border-bright)', 'stroke-dasharray': '4 4', 'stroke-width': 1
      }));

      // Time axis ticks
      for (let t = 0; t <= 4; t += 1) {
        const x = left + (t / 4) * plotW;
        waveSvg.appendChild(el('line', {
          x1: x, y1: 180, x2: x, y2: 185, stroke: 'var(--border-bright)', 'stroke-width': 1
        }));
        waveSvg.appendChild(el('text', {
          x, y: 198, 'text-anchor': 'middle', 'font-size': 10.5, class: 'mono dim'
        }, `${(t * 0.5).toFixed(1)} ms`));
      }
      waveSvg.appendChild(el('text', {
        x: 14, y: midY + 4, 'font-size': 10.5, class: 'mono dim'
      }, '0 V'));

      const fTone = state.toneHz;
      const fSample = state.sampleRate;
      const nyq = fSample / 2;
      const isAliased = fTone > nyq;
      const fRecon = aliasFrequency(fTone, fSample);

      // Original continuous analog speech tone
      const ptsOrig = [];
      const steps = 260;
      for (let i = 0; i <= steps; i += 1) {
        const frac = i / steps;
        const tSec = (frac * windowMs) / 1000;
        const x = left + frac * plotW;
        const y = midY - Math.sin(2 * Math.PI * fTone * tSec) * amp;
        ptsOrig.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`);
      }
      waveSvg.appendChild(el('path', {
        d: ptsOrig.join(' '),
        fill: 'none',
        stroke: isAliased ? 'var(--border-bright)' : 'var(--ok)',
        'stroke-width': isAliased ? 1.5 : 2.2,
        'stroke-dasharray': isAliased ? '5 4' : 'none'
      }));

      // If aliased, draw the false folded low-frequency waveform reconstructed by DAC
      if (isAliased) {
        const ptsAlias = [];
        for (let i = 0; i <= steps; i += 1) {
          const frac = i / steps;
          const tSec = (frac * windowMs) / 1000;
          const x = left + frac * plotW;
          // Phase matches discrete sample points: sin(2*pi*fTone*n/fs) = -sin(2*pi*(fs-fTone)*n/fs)
          const sign = fTone < fSample ? -1 : 1;
          const y = midY - sign * Math.sin(2 * Math.PI * fRecon * tSec) * amp;
          ptsAlias.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`);
        }
        waveSvg.appendChild(el('path', {
          d: ptsAlias.join(' '),
          fill: 'none',
          stroke: 'var(--risk)',
          'stroke-width': 2.5
        }));
      }

      // Sample points (cap visual clutter at 48 kHz by drawing crisp small dots)
      const nSamples = Math.floor((windowMs / 1000) * fSample);
      const dotR = fSample >= 48000 ? 2.2 : fSample >= 16000 ? 3.2 : 4.2;
      for (let n = 0; n <= nSamples; n += 1) {
        const tSec = n / fSample;
        const frac = (tSec * 1000) / windowMs;
        if (frac > 1.0001) break;
        const x = left + frac * plotW;
        const y = midY - Math.sin(2 * Math.PI * fTone * tSec) * amp;
        if (fSample <= 16000) {
          waveSvg.appendChild(el('line', {
            x1: x, y1: midY, x2: x, y2: y,
            stroke: isAliased ? 'var(--risk)' : 'var(--accent)',
            'stroke-width': 1, opacity: 0.45
          }));
        }
        waveSvg.appendChild(el('circle', {
          cx: x.toFixed(1), cy: y.toFixed(1), r: dotR,
          fill: isAliased ? 'var(--risk)' : 'var(--accent)'
        }));
      }

      // Header legend inside SVG
      waveSvg.appendChild(el('text', {
        x: left, y: 18, 'font-size': 11.5, class: 'mono', 'font-weight': 600
      }, `Input ${fTone.toLocaleString()} Hz tone sampled at ${fSample.toLocaleString()} Hz (Nyquist ceiling ${nyq.toLocaleString()} Hz)`));

      const statusText = isAliased
        ? `✕ ALIASING: ${fTone} Hz folds into false ${Math.round(fRecon)} Hz wave`
        : `● NYQUIST SAFE: ${(fSample / fTone).toFixed(1)} samples/cycle`;
      waveSvg.appendChild(el('text', {
        x: right, y: 18, 'text-anchor': 'end', 'font-size': 11.5, class: 'mono', 'font-weight': 600,
        fill: isAliased ? 'var(--risk)' : 'var(--ok)'
      }, statusText));
    };

    const renderRuler = (calc) => {
      rulerHdr.innerHTML = '';
      rulerPay.innerHTML = '';
      rulerDims.innerHTML = '';

      const left = 24;
      const maxBarW = 872;
      const barY = 42;
      const barH = 48;

      // Scale proportional to max possible G.711 40 ms packet (360 B) OR current packet cleanly
      // Use proportional share of current packet so overhead % visually jumps out immediately!
      const total = calc.totalBytes;
      const wIp = (20 / total) * maxBarW;
      const wUdp = (8 / total) * maxBarW;
      const wRtp = (12 / total) * maxBarW;
      const wHdr = wIp + wUdp + wRtp;
      const wPay = maxBarW - wHdr;

      // IPv4 (20B)
      rulerHdr.appendChild(el('rect', {
        x: left, y: barY, width: wIp, height: barH,
        fill: 'var(--accent-dim)', stroke: 'var(--accent)', 'stroke-width': 1.5
      }));
      if (wIp >= 42) {
        rulerHdr.appendChild(el('text', {
          x: left + wIp / 2, y: barY + 21, 'text-anchor': 'middle', 'font-size': 11, class: 'mono', 'font-weight': 600
        }, 'IPv4'));
        rulerHdr.appendChild(el('text', {
          x: left + wIp / 2, y: barY + 37, 'text-anchor': 'middle', 'font-size': 10.5, class: 'mono dim'
        }, '20 B'));
      }

      // UDP (8B)
      const xUdp = left + wIp;
      rulerHdr.appendChild(el('rect', {
        x: xUdp, y: barY, width: wUdp, height: barH,
        fill: 'var(--warn-dim)', stroke: 'var(--warn)', 'stroke-width': 1.5
      }));
      if (wUdp >= 34) {
        rulerHdr.appendChild(el('text', {
          x: xUdp + wUdp / 2, y: barY + 21, 'text-anchor': 'middle', 'font-size': 10.5, class: 'mono', 'font-weight': 600
        }, 'UDP'));
        rulerHdr.appendChild(el('text', {
          x: xUdp + wUdp / 2, y: barY + 37, 'text-anchor': 'middle', 'font-size': 10, class: 'mono dim'
        }, '8 B'));
      }

      // RTP (12B)
      const xRtp = xUdp + wUdp;
      rulerHdr.appendChild(el('rect', {
        x: xRtp, y: barY, width: wRtp, height: barH,
        fill: 'var(--info-dim)', stroke: 'var(--info)', 'stroke-width': 1.5
      }));
      if (wRtp >= 38) {
        rulerHdr.appendChild(el('text', {
          x: xRtp + wRtp / 2, y: barY + 21, 'text-anchor': 'middle', 'font-size': 10.5, class: 'mono', 'font-weight': 600
        }, 'RTP'));
        rulerHdr.appendChild(el('text', {
          x: xRtp + wRtp / 2, y: barY + 37, 'text-anchor': 'middle', 'font-size': 10, class: 'mono dim'
        }, '12 B'));
      }

      // Voice Payload
      const xPay = left + wHdr;
      rulerPay.appendChild(el('rect', {
        x: xPay, y: barY, width: wPay, height: barH,
        fill: 'var(--ok-dim)', stroke: 'var(--ok)', 'stroke-width': 1.6
      }));
      rulerPay.appendChild(el('text', {
        x: xPay + wPay / 2, y: barY + 21, 'text-anchor': 'middle', 'font-size': 12, class: 'mono', 'font-weight': 600
      }, `${CODECS[state.codec].name} Payload`));
      rulerPay.appendChild(el('text', {
        x: xPay + wPay / 2, y: barY + 38, 'text-anchor': 'middle', 'font-size': 11, class: 'mono'
      }, `${calc.payloadBytes} B (${state.ptime} ms) · ${(100 - calc.overheadPct).toFixed(1)}% voice`));

      // Title
      rulerDims.appendChild(el('text', {
        x: left, y: 24, 'font-size': 11.5, class: 'mono', 'font-weight': 600
      }, `Single Layer-3 VoIP Packet Structure — ${calc.totalBytes} B total × ${calc.pps} pkt/s = ${calc.wireKbps.toFixed(1)} kbps`));

      // Dimension rail: Header 40 B
      const dimY = 114;
      const gHdrDim = el('g', { class: 've-dim is-key' });
      gHdrDim.appendChild(el('line', { x1: left, y1: dimY, x2: left + wHdr - 2, y2: dimY }));
      gHdrDim.appendChild(el('line', { x1: left, y1: dimY - 5, x2: left, y2: dimY + 5 }));
      gHdrDim.appendChild(el('line', { x1: left + wHdr - 2, y1: dimY - 5, x2: left + wHdr - 2, y2: dimY + 5 }));
      gHdrDim.appendChild(el('text', {
        x: left + wHdr / 2, y: dimY + 18, 'text-anchor': 'middle', 'font-size': 11, class: 'mono'
      }, `40 B fixed (${calc.overheadPct.toFixed(1)}%)`));
      rulerDims.appendChild(gHdrDim);

      // Dimension rail: Voice Payload
      const gPayDim = el('g', { class: 've-dim' });
      gPayDim.appendChild(el('line', { x1: xPay + 2, y1: dimY, x2: left + maxBarW, y2: dimY }));
      gPayDim.appendChild(el('line', { x1: xPay + 2, y1: dimY - 5, x2: xPay + 2, y2: dimY + 5 }));
      gPayDim.appendChild(el('line', { x1: left + maxBarW, y1: dimY - 5, x2: left + maxBarW, y2: dimY + 5 }));
      gPayDim.appendChild(el('text', {
        x: xPay + wPay / 2, y: dimY + 18, 'text-anchor': 'middle', 'font-size': 11, class: 'mono'
      }, `${calc.payloadBytes} B voice (${(calc.payloadBytes * 8 * calc.pps / 1000).toFixed(0)} kbps payload)`));
      rulerDims.appendChild(gPayDim);
    };

    const render = () => {
      const codec = CODECS[state.codec];
      const pps = Math.round(1000 / state.ptime);
      const payloadBytes = Math.round(((codec.kbps * 1000) / 8) * (state.ptime / 1000));
      const headerBytes = 40;
      const totalBytes = headerBytes + payloadBytes;
      const overheadPct = (headerBytes / totalBytes) * 100;
      const wireKbps = (totalBytes * 8 * pps) / 1000;
      const nyquist = state.sampleRate / 2;
      const isAliased = state.toneHz > nyquist;
      const reconHz = aliasFrequency(state.toneHz, state.sampleRate);

      // Track lab milestones once learner interacts
      if (state.interacted) {
        if (state.codec === 'g711' && state.ptime === 10) state.seen10ms = true;
        if (state.codec === 'g711' && state.ptime === 20) state.seen20ms = true;
        if (state.sampleRate === 8000 && !isAliased) state.verified8k = true;
      }

      if (!state.passed && state.seen10ms && state.seen20ms && state.verified8k) {
        state.passed = true;
        window.SocraticTutor?.recordLabPass(
          MODULE_ID,
          'Compared G.711 at 10 ms (96 kbps, 33.3% hdr) vs 20 ms (80 kbps, 20.0% hdr) and verified 8 kHz Nyquist-safe sampling'
        );
      }

      // Sync UI readouts
      document.getElementById('lab0-sr-out').textContent = `${state.sampleRate.toLocaleString()} Hz`;
      document.getElementById('lab0-tone-out').textContent = `${state.toneHz.toLocaleString()} Hz`;
      document.getElementById('lab0-ptime-out').textContent = `${state.ptime} ms`;

      srBtns.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.sr) === state.sampleRate)));
      ptimeBtns.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.ptime) === state.ptime)));

      // KPIs
      document.getElementById('lab0-kpi-pps').textContent = `${pps} pps`;
      document.getElementById('lab0-kpi-pps-sub').textContent = `${state.ptime} ms framing`;
      document.getElementById('lab0-kpi-pay').textContent = `${payloadBytes} B`;
      document.getElementById('lab0-kpi-pay-sub').textContent = `+ 40 B fixed hdr`;

      const ohEl = document.getElementById('lab0-kpi-oh');
      ohEl.textContent = `${overheadPct.toFixed(1)}%`;
      ohEl.className = `kpi-val ${overheadPct > 30 ? 'is-risk' : overheadPct > 20 ? 'is-warn' : 'is-ok'}`;
      document.getElementById('lab0-kpi-oh-sub').textContent = `40 / ${totalBytes} B`;

      document.getElementById('lab0-kpi-wire').textContent = `${wireKbps.toFixed(1)} kbps`;
      document.getElementById('lab0-kpi-wire-sub').textContent = `codec ${codec.kbps} kbps`;

      const nyqEl = document.getElementById('lab0-kpi-nyq');
      nyqEl.textContent = isAliased ? 'Aliased' : 'Safe';
      nyqEl.className = `kpi-val ${isAliased ? 'is-risk' : 'is-ok'}`;
      document.getElementById('lab0-kpi-nyq-sub').textContent = `f_s/2 = ${nyquist.toLocaleString()} Hz`;

      // Q.850 mapper
      const q = Q850_MAP[state.q850] || Q850_MAP['16'];
      q850Wire.textContent = `# ISUP: ${q.isup} -> SIP: ${q.sip}\n${q.header}`;

      // Diagnosis readout
      const nyqNote = isAliased
        ? `Aliasing detected: a ${state.toneHz} Hz voice harmonic exceeds the ${nyquist} Hz Nyquist limit and reconstructs as a distorted ${Math.round(reconHz)} Hz phantom tone. Raise sample rate to at least 8 kHz.`
        : `Nyquist satisfied (${state.sampleRate.toLocaleString()} Hz > 2 × ${state.toneHz.toLocaleString()} Hz).`;
      readout.innerHTML = `<strong>Wire Breakdown:</strong> ${codec.name} at <code>${state.ptime} ms</code> packs <code>${payloadBytes} B</code> of speech behind <code>40 B</code> of IPv4/UDP/RTP headers (<code>${totalBytes} B</code> × <code>${pps} pps</code> = <strong>${wireKbps.toFixed(1)} kbps</strong> L3, <strong>${overheadPct.toFixed(1)}%</strong> header tax). ${nyqNote} <strong>Q.850 Cause ${q.cause}:</strong> ${q.meaning}`;

      // Checkpoints + badge
      badgeEl.innerHTML = state.passed
        ? '<span class="chip" data-st="ok">Lab Challenge Verified</span>'
        : '<span class="chip" data-st="info">Lab Challenge In Progress</span>';

      milestonesEl.innerHTML = [
        `<span class="chip" data-st="${state.seen10ms ? 'ok' : 'info'}">1. G.711 @ 10 ms (96 kbps, 33.3%)</span>`,
        `<span class="chip" data-st="${state.seen20ms ? 'ok' : 'info'}">2. G.711 @ 20 ms (80 kbps, 20.0%)</span>`,
        `<span class="chip" data-st="${state.verified8k ? 'ok' : 'info'}">3. Verify 8 kHz Nyquist-safe</span>`
      ].join('');

      renderWave();
      renderRuler({ pps, payloadBytes, totalBytes, overheadPct, wireKbps });
    };

    srBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.interacted = true;
        // Also credit the current 20 ms G.711 view if they were looking at it before changing controls
        if (state.codec === 'g711' && state.ptime === 20) state.seen20ms = true;
        state.sampleRate = Number(btn.dataset.sr);
        render();
      });
    });

    ptimeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.interacted = true;
        if (state.codec === 'g711' && state.ptime === 20) state.seen20ms = true;
        state.ptime = Number(btn.dataset.ptime);
        render();
      });
    });

    toneInput.addEventListener('input', () => {
      state.interacted = true;
      state.toneHz = Number(toneInput.value);
      render();
    });

    codecSelect.addEventListener('change', () => {
      state.interacted = true;
      state.codec = codecSelect.value;
      render();
    });

    q850Select.addEventListener('change', () => {
      state.q850 = q850Select.value;
      render();
    });

    render();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
