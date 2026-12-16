/* Lab 00 — Voice Wave Sampler, Packet Envelope Ruler & Hangup Code Mapper
 * Pure local JS; no external dependencies.
 * Verifies Module 00 labChallenge:
 *   Compare G.711 at 10 ms (96 kbps, 33.3% overhead) and 20 ms (80 kbps, 20.0% overhead)
 *   plus confirm an 8 kHz Nyquist-safe sample rate -> SocraticTutor.recordLabPass('m0-copper-packets').
 */
(() => {
  const MODULE_ID = 'm0-copper-packets';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const CODECS = {
    g711: { name: 'G.711 classic phone', short: 'G.711', kbps: 64, clock: 8000, note: 'Uncompressed 8-bit phone audio (8 B/ms)' },
    g722: { name: 'G.722 HD voice', short: 'G.722', kbps: 64, clock: 16000, note: 'Crisper wideband speech inside 64 kbps' },
    opus: { name: 'Opus modern voice', short: 'Opus', kbps: 32, clock: 48000, note: 'Adaptive internet codec with built-in loss recovery' },
    g729: { name: 'G.729A compressed', short: 'G.729A', kbps: 8, clock: 8000, note: 'Heavily compressed; fixed packet headers dominate wire rate' }
  };

  const Q850_MAP = {
    '16': {
      cause: 16,
      isup: 'REL (normal hangup)',
      sip: 'BYE / 200 OK',
      header: 'BYE sip:bob@203.0.113.44:5060 SIP/2.0\nReason: Q.850;cause=16;text="Normal call clearing"',
      meaning: 'Someone hung up normally and the billing clock stops.'
    },
    '17': {
      cause: 17,
      isup: 'REL (user busy)',
      sip: '486 Busy Here',
      header: 'SIP/2.0 486 Busy Here\nReason: Q.850;cause=17;text="User busy"',
      meaning: 'The other line is already on a call, so your phone system (PBX) plays busy or sends you to voicemail (0 billable seconds).'
    },
    '1': {
      cause: 1,
      isup: 'REL (unallocated number)',
      sip: '404 Not Found',
      header: 'SIP/2.0 404 Not Found\nReason: Q.850;cause=1;text="Unallocated number"',
      meaning: 'The phone number you dialed is not assigned to anyone.'
    },
    '19': {
      cause: 19,
      isup: 'REL (no answer)',
      sip: '480 Temporarily Unavailable',
      header: 'SIP/2.0 480 Temporarily Unavailable\nReason: Q.850;cause=19;text="No answer"',
      meaning: 'The phone kept ringing until the timeout expired without anyone picking up.'
    },
    '21': {
      cause: 21,
      isup: 'REL (call rejected)',
      sip: '603 Decline (or 403 Forbidden)',
      header: 'SIP/2.0 603 Decline\nReason: Q.850;cause=21;text="Call rejected"',
      meaning: 'The person pressed decline, or a carrier policy blocked the call.'
    },
    '34': {
      cause: 34,
      isup: 'REL (no circuit available)',
      sip: '503 Service Unavailable',
      header: 'SIP/2.0 503 Service Unavailable\nReason: Q.850;cause=34;text="No circuit available"',
      meaning: 'That carrier link is full, so your phone system (PBX) should automatically try backup Carrier B.'
    },
    '41': {
      cause: 41,
      isup: 'REL (temporary failure)',
      sip: '503 Service Unavailable',
      header: 'SIP/2.0 503 Service Unavailable\nReason: Q.850;cause=41;text="Temporary failure"',
      meaning: 'A short upstream outage occurred; retry the call on another carrier route.'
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
      const left = 56;
      const right = W - 26;
      const plotW = right - left;
      const midY = 108;
      const amp = 56;
      const windowMs = 2.0;

      waveSvg.appendChild(el('rect', {
        x: left, y: 28, width: plotW, height: 152, rx: 4,
        fill: 'var(--surface)', stroke: 'var(--border)', 'stroke-width': 1
      }));
      waveSvg.appendChild(el('line', {
        x1: left, y1: midY, x2: right, y2: midY,
        stroke: 'var(--border-bright)', 'stroke-dasharray': '4 4', 'stroke-width': 1
      }));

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

      if (isAliased) {
        const ptsAlias = [];
        for (let i = 0; i <= steps; i += 1) {
          const frac = i / steps;
          const tSec = (frac * windowMs) / 1000;
          const x = left + frac * plotW;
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

      waveSvg.appendChild(el('text', {
        x: left, y: 18, 'font-size': 11.5, class: 'mono', 'font-weight': 500
      }, `Tone ${fTone.toLocaleString()} Hz · ${fSample.toLocaleString()} snapshots/sec (limit ${nyq.toLocaleString()} Hz)`));

      const statusText = isAliased
        ? `✕ Distorted (aliased): ${fTone} Hz sounds like ${Math.round(fRecon)} Hz`
        : `● Clean capture: ${(fSample / fTone).toFixed(1)} snapshots per wave`;
      waveSvg.appendChild(el('text', {
        x: right, y: 18, 'text-anchor': 'end', 'font-size': 11.5, class: 'mono', 'font-weight': 500,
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

      const total = calc.totalBytes;
      const wIp = (20 / total) * maxBarW;
      const wUdp = (8 / total) * maxBarW;
      const wRtp = (12 / total) * maxBarW;
      const wHdr = wIp + wUdp + wRtp;
      const wPay = maxBarW - wHdr;

      rulerHdr.appendChild(el('rect', {
        x: left, y: barY, width: wIp, height: barH,
        fill: 'var(--accent-dim)', stroke: 'var(--accent)', 'stroke-width': 1.5
      }));
      if (wIp >= 42) {
        rulerHdr.appendChild(el('text', {
          x: left + wIp / 2, y: barY + 21, 'text-anchor': 'middle', 'font-size': 11, class: 'mono', 'font-weight': 500
        }, 'IPv4'));
        rulerHdr.appendChild(el('text', {
          x: left + wIp / 2, y: barY + 37, 'text-anchor': 'middle', 'font-size': 10.5, class: 'mono dim'
        }, '20 B'));
      }

      const xUdp = left + wIp;
      rulerHdr.appendChild(el('rect', {
        x: xUdp, y: barY, width: wUdp, height: barH,
        fill: 'var(--warn-dim)', stroke: 'var(--warn)', 'stroke-width': 1.5
      }));
      if (wUdp >= 34) {
        rulerHdr.appendChild(el('text', {
          x: xUdp + wUdp / 2, y: barY + 21, 'text-anchor': 'middle', 'font-size': 10.5, class: 'mono', 'font-weight': 500
        }, 'UDP'));
        rulerHdr.appendChild(el('text', {
          x: xUdp + wUdp / 2, y: barY + 37, 'text-anchor': 'middle', 'font-size': 10, class: 'mono dim'
        }, '8 B'));
      }

      const xRtp = xUdp + wUdp;
      rulerHdr.appendChild(el('rect', {
        x: xRtp, y: barY, width: wRtp, height: barH,
        fill: 'var(--info-dim)', stroke: 'var(--info)', 'stroke-width': 1.5
      }));
      if (wRtp >= 38) {
        rulerHdr.appendChild(el('text', {
          x: xRtp + wRtp / 2, y: barY + 21, 'text-anchor': 'middle', 'font-size': 10.5, class: 'mono', 'font-weight': 500
        }, 'RTP'));
        rulerHdr.appendChild(el('text', {
          x: xRtp + wRtp / 2, y: barY + 37, 'text-anchor': 'middle', 'font-size': 10, class: 'mono dim'
        }, '12 B'));
      }

      const xPay = left + wHdr;
      rulerPay.appendChild(el('rect', {
        x: xPay, y: barY, width: wPay, height: barH,
        fill: 'var(--ok-dim)', stroke: 'var(--ok)', 'stroke-width': 1.6
      }));
      const payTitle = wPay < 260
        ? `${CODECS[state.codec].short} voice`
        : `${CODECS[state.codec].name} voice data`;
      const paySub = wPay < 260
        ? `${calc.payloadBytes} B (${(100 - calc.overheadPct).toFixed(1)}%)`
        : `${calc.payloadBytes} B (${state.ptime} ms slice) · ${(100 - calc.overheadPct).toFixed(1)}% useful voice`;
      rulerPay.appendChild(el('text', {
        x: xPay + wPay / 2, y: barY + 21, 'text-anchor': 'middle', 'font-size': wPay < 260 ? 11 : 12, class: 'mono', 'font-weight': 500
      }, payTitle));
      rulerPay.appendChild(el('text', {
        x: xPay + wPay / 2, y: barY + 38, 'text-anchor': 'middle', 'font-size': wPay < 260 ? 10.5 : 11, class: 'mono'
      }, paySub));

      rulerDims.appendChild(el('text', {
        x: left, y: 24, 'font-size': 11.5, class: 'mono', 'font-weight': 500
      }, `One internet voice packet — ${calc.totalBytes} B total × ${calc.pps} packets/sec = ${calc.wireKbps.toFixed(1)} kbps on the wire`));

      const dimY = 114;
      const gHdrDim = el('g', { class: 've-dim is-key' });
      gHdrDim.appendChild(el('line', { x1: left, y1: dimY, x2: left + wHdr - 2, y2: dimY }));
      gHdrDim.appendChild(el('line', { x1: left, y1: dimY - 5, x2: left, y2: dimY + 5 }));
      gHdrDim.appendChild(el('line', { x1: left + wHdr - 2, y1: dimY - 5, x2: left + wHdr - 2, y2: dimY + 5 }));
      gHdrDim.appendChild(el('text', {
        x: wHdr < 190 ? left : left + wHdr / 2,
        y: dimY + 18,
        'text-anchor': wHdr < 190 ? 'start' : 'middle',
        'font-size': 11, class: 'mono'
      }, `40 B fixed envelope (${calc.overheadPct.toFixed(1)}%)`));
      rulerDims.appendChild(gHdrDim);

      const gPayDim = el('g', { class: 've-dim' });
      gPayDim.appendChild(el('line', { x1: xPay + 2, y1: dimY, x2: left + maxBarW, y2: dimY }));
      gPayDim.appendChild(el('line', { x1: xPay + 2, y1: dimY - 5, x2: xPay + 2, y2: dimY + 5 }));
      gPayDim.appendChild(el('line', { x1: left + maxBarW, y1: dimY - 5, x2: left + maxBarW, y2: dimY + 5 }));
      gPayDim.appendChild(el('text', {
        x: wPay < 220 ? left + maxBarW : xPay + wPay / 2,
        y: dimY + 18,
        'text-anchor': wPay < 220 ? 'end' : 'middle',
        'font-size': 11, class: 'mono'
      }, `${calc.payloadBytes} B voice (${(calc.payloadBytes * 8 * calc.pps / 1000).toFixed(0)} kbps raw audio)`));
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

      if (state.interacted) {
        if (state.codec === 'g711' && state.ptime === 10) state.seen10ms = true;
        if (state.codec === 'g711' && state.ptime === 20) state.seen20ms = true;
        if (state.sampleRate === 8000 && !isAliased) state.verified8k = true;
      }

      if (!state.passed && state.seen10ms && state.seen20ms && state.verified8k) {
        state.passed = true;
        window.SocraticTutor?.recordLabPass(
          MODULE_ID,
          'Compared G.711 at 10 ms (96 kbps, 33.3% envelope) vs 20 ms (80 kbps, 20.0% envelope) and verified 8 kHz Nyquist-safe sampling'
        );
      }

      document.getElementById('lab0-sr-out').textContent = `${state.sampleRate.toLocaleString()} Hz`;
      document.getElementById('lab0-tone-out').textContent = `${state.toneHz.toLocaleString()} Hz`;
      document.getElementById('lab0-ptime-out').textContent = `${state.ptime} ms`;

      srBtns.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.sr) === state.sampleRate)));
      ptimeBtns.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.ptime) === state.ptime)));

      document.getElementById('lab0-kpi-pps').textContent = `${pps} / sec`;
      document.getElementById('lab0-kpi-pps-sub').textContent = `${state.ptime} ms slice`;
      document.getElementById('lab0-kpi-pay').textContent = `${payloadBytes} B`;
      document.getElementById('lab0-kpi-pay-sub').textContent = '+ 40 B envelope';

      const ohEl = document.getElementById('lab0-kpi-oh');
      ohEl.textContent = `${overheadPct.toFixed(1)}%`;
      ohEl.className = `kpi-val ${overheadPct > 30 ? 'is-risk' : overheadPct > 20 ? 'is-warn' : 'is-ok'}`;
      document.getElementById('lab0-kpi-oh-sub').textContent = `40 / ${totalBytes} B`;

      document.getElementById('lab0-kpi-wire').textContent = `${wireKbps.toFixed(1)} kbps`;
      document.getElementById('lab0-kpi-wire-sub').textContent = `voice ${codec.kbps} kbps`;

      const nyqEl = document.getElementById('lab0-kpi-nyq');
      nyqEl.textContent = isAliased ? 'Distorted' : 'Clean';
      nyqEl.className = `kpi-val ${isAliased ? 'is-risk' : 'is-ok'}`;
      document.getElementById('lab0-kpi-nyq-sub').textContent = `Limit ${nyquist.toLocaleString()} Hz`;

      const q = Q850_MAP[state.q850] || Q850_MAP['16'];
      q850Wire.textContent = `# Old network (ISUP): ${q.isup} -> Internet (SIP): ${q.sip}\n${q.header}`;

      const nyqNote = isAliased
        ? `Too few snapshots: ${state.toneHz} Hz is higher than half the sample rate (${nyquist} Hz), so it folds into a fake ${Math.round(reconHz)} Hz tone (aliasing). Raise the sample rate to at least 8 kHz.`
        : `Clean capture: ${state.sampleRate.toLocaleString()} snapshots/sec is more than twice the ${state.toneHz.toLocaleString()} Hz voice tone (Nyquist safe).`;
      readout.innerHTML = `<strong>What you are seeing:</strong> ${codec.name} with <code>${state.ptime} ms</code> slices sends <code>${payloadBytes} B</code> of voice inside a <code>40 B</code> envelope (<code>${totalBytes} B</code> × <code>${pps} packets/sec</code> = <strong>${wireKbps.toFixed(1)} kbps</strong> total, <strong>${overheadPct.toFixed(1)}%</strong> header tax). ${nyqNote} <strong>Hangup cause ${q.cause}:</strong> ${q.meaning}`;

      badgeEl.innerHTML = state.passed
        ? '<span class="chip" data-st="ok">Lab verified</span>'
        : '<span class="chip" data-st="info">In progress</span>';

      milestonesEl.innerHTML = [
        `<span class="chip" data-st="${state.seen10ms ? 'ok' : 'info'}">1. Check G.711 at 10 ms (96 kbps, 33.3%)</span>`,
        `<span class="chip" data-st="${state.seen20ms ? 'ok' : 'info'}">2. Check G.711 at 20 ms (80 kbps, 20.0%)</span>`,
        `<span class="chip" data-st="${state.verified8k ? 'ok' : 'info'}">3. Confirm 8 kHz clean capture</span>`
      ].join('');

      renderWave();
      renderRuler({ pps, payloadBytes, totalBytes, overheadPct, wireKbps });
    };

    srBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.interacted = true;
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
