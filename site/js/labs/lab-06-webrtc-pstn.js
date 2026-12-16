/* Module 06 Interactive Lab: Multi-Boundary Edge Protocol Translator
 * Translates Transport, Media Security, Codec/Sample Rate, and E.164 + STIR/SHAKEN Identity
 * across Origin | Edge Gateway + PBX | ITSP Trunk / Target.
 * Verifies lab pass on WebRTC Browser Agent -> PSTN Mobile (+62...) with verified STIR Attestation A.
 */
(() => {
  const MODULE_ID = 'm6-pstn-trunks-webrtc';

  const CALLERS = {
    webrtc: {
      name: 'WebRTC browser agent',
      short: 'Browser (SIP.js)',
      transport: 'WSS (TCP 443 · RFC 7118)',
      shortTrans: 'WSS',
      crypto: 'DTLS-SRTP (a=fingerprint · PFS)',
      shortCrypto: 'DTLS-SRTP',
      codec: 'Opus 48 kHz (PT 111)',
      shortCodec: 'Opus 48k',
      identity: 'Browser session -> Ext 1001',
      natDtmf: 'ICE + RTCP-mux · RFC 4733 (101)',
      sdp: [
        'INVITE sip:TARGET@pbx.example.com SIP/2.0',
        'Via: SIP/2.0/WSS df7jal23ls0d.invalid;branch=z9hG4bK-w1',
        'From: "Agent 1001" <sip:1001@pbx.example.com>;tag=wb81',
        'm=audio 51920 UDP/TLS/RTP/SAVPF 111 101',
        'a=ice-ufrag:7kP9 | a=ice-pwd:8xQmL2...',
        'a=fingerprint:sha-256 9A:4F:11:E2:0B:7C:...',
        'a=rtcp-mux',
        'a=rtpmap:111 opus/48000/2',
        'a=rtpmap:101 telephone-event/8000'
      ]
    },
    desk: {
      name: 'Desk SIP phone',
      short: 'Desk phone (1001)',
      transport: 'SIP over TLS (TCP 5061)',
      shortTrans: 'TLS',
      crypto: 'SDES-SRTP (a=crypto: in SDP)',
      shortCrypto: 'SDES-SRTP',
      codec: 'G.711 PCMU 8 kHz (PT 0)',
      shortCodec: 'G.711 8k',
      identity: 'Internal Ext 1001',
      natDtmf: 'rport + Sym RTP · RFC 4733 (101)',
      sdp: [
        'INVITE sip:TARGET@pbx.local SIP/2.0',
        'Via: SIP/2.0/TLS 10.0.1.15:5061;rport;branch=z9hG4bK-d1',
        'From: "Alice" <sip:1001@pbx.local>;tag=dk42',
        'm=audio 16400 RTP/SAVP 0 101',
        'a=crypto:1 AES_CM_128_HMAC_SHA1_80 inline:d0Rmdm...',
        'a=rtpmap:0 PCMU/8000',
        'a=rtpmap:101 telephone-event/8000'
      ]
    },
    ai: {
      name: 'AI voice agent',
      short: 'AI pipeline (LiveKit)',
      transport: 'WSS / AudioSocket + B2BUA control',
      shortTrans: 'WSS/ESL',
      crypto: 'DTLS-SRTP (WebRTC ingress)',
      shortCrypto: 'DTLS-SRTP',
      codec: 'Opus 48 kHz / 16 kHz PCM + VAD',
      shortCodec: 'Opus/PCM',
      identity: 'AI agent ai-support-01 (REFER capable)',
      natDtmf: 'ICE + VAD barge-in · RFC 4733 (101)',
      sdp: [
        'INVITE sip:TARGET@pbx.example.com SIP/2.0',
        'From: "AI Concierge" <sip:ai-support-01@pbx.example.com>;tag=ai09',
        'X-AI-Pipeline: LiveKit-SIP (VAD barge-in <120ms, REFER enabled)',
        'm=audio 54400 UDP/TLS/RTP/SAVPF 111 101',
        'a=fingerprint:sha-256 3C:8B:44:D1:AA:10:...',
        'a=rtpmap:111 opus/48000/2'
      ]
    }
  };

  const DESTS = {
    pstn: {
      name: 'PSTN mobile (+62 812-5550-0199)',
      short: 'PSTN mobile (+62...)',
      targetUri: '+6281255500199',
      transport: 'SIP trunk TLS / UDP (5061/5060)',
      shortTrans: 'TLS/UDP',
      crypto: 'Plain RTP or carrier SDES-SRTP',
      shortCrypto: 'SDES/RTP',
      codec: 'G.711 PCMU/PCMA 8 kHz (PT 0/8)',
      shortCodec: 'G.711 8k',
      isPstn: true,
      natDtmf: 'No ICE · Symmetric RTP · RFC 4733 (101)'
    },
    ext: {
      name: 'Internal extension 1002',
      short: 'Desk Ext 1002',
      targetUri: '1002',
      transport: 'SIP over TLS (TCP 5061)',
      shortTrans: 'TLS',
      crypto: 'SDES-SRTP (internal LAN)',
      shortCrypto: 'SDES-SRTP',
      codec: 'G.711 PCMU 8 kHz (PT 0)',
      shortCodec: 'G.711 8k',
      isPstn: false,
      natDtmf: 'No ICE · LAN RTP · RFC 4733 (101)'
    },
    webrtc_peer: {
      name: 'WebRTC peer (browser)',
      short: 'WebRTC peer',
      targetUri: 'agent-1002',
      transport: 'WSS (TCP 443 · RFC 7118)',
      shortTrans: 'WSS',
      crypto: 'DTLS-SRTP (a=fingerprint · PFS)',
      shortCrypto: 'DTLS-SRTP',
      codec: 'Opus 48 kHz (PT 111)',
      shortCodec: 'Opus 48k',
      isPstn: false,
      natDtmf: 'ICE + RTCP-mux · RFC 4733 (101)'
    }
  };

  const STIR_MODES = {
    verified: {
      grade: 'A',
      label: 'Attestation A (full)',
      chip: 'ok',
      header: 'Identity: eyJhbGciOiJFUzI1NiIsInBwdCI6InNoYWtlbiJ9...;info=<https://cert.carrier.net/sti.pem>;alg=ES256;ppt="shaken"  // attest:"A"',
      action: 'STI-AS verifies DID ownership (+14155550100) and signs PASSporT JWT Attestation A',
      result: 'E.164 +14155550100 -> +6281255500199 · STIR A (verified)'
    },
    unverified: {
      grade: 'B',
      label: 'Attestation B (partial)',
      chip: 'warn',
      header: 'Identity: eyJhbGciOiJFUzI1NiIsInBwdCI6InNoYWtlbiJ9...;ppt="shaken"  // attest:"B" (foreign DID)',
      action: 'Customer authenticated, DID not owned on this trunk -> signs Attestation B (partial)',
      result: 'E.164 +14155550100 -> +6281255500199 · STIR B (partial)'
    },
    gateway: {
      grade: 'C',
      label: 'Attestation C (gateway)',
      chip: 'risk',
      header: 'Identity: eyJhbGciOiJFUzI1NiIsInBwdCI6InNoYWtlbiJ9...;ppt="shaken"  // attest:"C" (transit)',
      action: 'No direct customer check -> gateway transit stamp Attestation C (high spam risk)',
      result: 'E.164 +14155550100 -> +6281255500199 · STIR C (gateway)'
    }
  };

  const state = {
    caller: 'desk',
    dest: 'ext',
    stir: 'unverified',
    passed: false
  };

  const escapeHtml = (s) =>
    String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const compute = () => {
    const c = CALLERS[state.caller];
    const d = DESTS[state.dest];
    const stir = STIR_MODES[state.stir];

    const needsTranscode = c.shortCodec !== d.shortCodec;
    const needsCryptoBridge = c.shortCrypto !== d.shortCrypto;
    const needsTransportBridge = c.shortTrans !== d.shortTrans;
    const stripsIce = (state.caller === 'webrtc' || state.caller === 'ai') && state.dest !== 'webrtc_peer';
    const addsIce = state.caller === 'desk' && state.dest === 'webrtc_peer';

    const edgeTransport = needsTransportBridge
      ? `Kamailio edge converts ${c.shortTrans} -> ${d.shortTrans}`
      : `Kamailio proxies ${c.shortTrans}`;
    const edgeCrypto = needsCryptoBridge
      ? `RTPEngine terminates ${c.shortCrypto} and re-encrypts ${d.shortCrypto}`
      : `Matching ${c.shortCrypto} profile`;
    const edgeCodec = needsTranscode
      ? `User-space DSP transcodes ${c.shortCodec} <-> ${d.shortCodec} (48k <-> 8k resample)`
      : `Zero-copy kernel passthrough (${c.shortCodec})`;
    const edgeIdentity = d.isPstn
      ? `B2BUA rewrites Ext -> E.164 PAI; ${stir.action}`
      : 'Internal SIP AoR lookup (no STIR/SHAKEN on LAN)';
    const edgeIce = stripsIce
      ? 'RTPEngine terminates ICE and RTCP-mux; strips a=candidate before egress'
      : addsIce
      ? 'RTPEngine generates ICE candidates and DTLS fingerprint for remote browser'
      : 'Symmetric RTP / ICE pass through; RFC 4733 PT 101 preserved';

    const sdpIn = c.sdp.map((line) => line.replace('TARGET', d.targetUri)).join('\n');
    const sdpOutLines = d.isPstn
      ? [
          `INVITE sip:${d.targetUri}@itsp-trunk.carrier.net SIP/2.0`,
          'Via: SIP/2.0/TLS 203.0.113.10:5061;branch=z9hG4bK-tr9',
          'From: <sip:+14155550100@pbx.example.com>;tag=b2b-77',
          'P-Asserted-Identity: <sip:+14155550100@pbx.example.com>',
          stir.header,
          'c=IN IP4 203.0.113.10  // RTPEngine public IP',
          'm=audio 34200 RTP/SAVP 0 8 101  // ICE and DTLS stripped',
          'a=rtpmap:0 PCMU/8000',
          'a=rtpmap:101 telephone-event/8000'
        ]
      : state.dest === 'webrtc_peer'
      ? [
          `INVITE sip:${d.targetUri}@browser.edge SIP/2.0`,
          'Via: SIP/2.0/WSS 203.0.113.10:443;branch=z9hG4bK-wp2',
          'm=audio 34210 UDP/TLS/RTP/SAVPF 111 101',
          'a=fingerprint:sha-256 E1:99:2A:70:04:FF:...',
          'a=rtcp-mux',
          'a=rtpmap:111 opus/48000/2'
        ]
      : [
          `INVITE sip:${d.targetUri}@10.0.2.28:5061 SIP/2.0`,
          'Via: SIP/2.0/TLS 10.0.0.5:5061;branch=z9hG4bK-lan4',
          'c=IN IP4 10.0.0.5',
          'm=audio 30002 RTP/SAVP 0 101',
          'a=crypto:1 AES_CM_128_HMAC_SHA1_80 inline:internal...',
          'a=rtpmap:0 PCMU/8000'
        ];

    const summary = d.isPstn
      ? `${c.name} calling ${d.name}: edge gateway bridges ${c.shortTrans} -> ${d.shortTrans}, converts ${c.shortCrypto} -> ${d.shortCrypto}, ${needsTranscode ? `transcodes ${c.shortCodec} -> ${d.shortCodec} in DSP` : 'keeps G.711 passthrough'}, and signs outbound E.164 with ${stir.label}.`
      : `${c.name} calling ${d.name}: private call stays inside the enterprise boundary (${c.shortTrans} -> ${d.shortTrans}, ${needsTranscode ? `${c.shortCodec} <-> ${d.shortCodec} transcoded` : `native ${c.shortCodec} passthrough`}). Switch destination to PSTN mobile to inspect E.164 and STIR/SHAKEN signing.`;

    return {
      c,
      d,
      stir,
      needsTranscode,
      needsCryptoBridge,
      needsTransportBridge,
      rows: [
        { layer: 'Signaling transport', hop1: c.transport, edge: edgeTransport, hop2: d.transport },
        { layer: 'Media security', hop1: c.crypto, edge: edgeCrypto, hop2: d.crypto },
        { layer: 'Codec and sample rate', hop1: c.codec, edge: edgeCodec, hop2: d.codec },
        { layer: 'Identity and attestation', hop1: c.identity, edge: edgeIdentity, hop2: d.isPstn ? stir.result : `sip:${d.targetUri}@pbx.local` },
        { layer: 'NAT / ICE and DTMF', hop1: c.natDtmf, edge: edgeIce, hop2: d.natDtmf }
      ],
      sdpIn,
      sdpOut: sdpOutLines.join('\n'),
      summary
    };
  };

  const renderSvg = (sim) => {
    const svg = document.getElementById('lab06-svg');
    if (!svg) return;
    const transcodeColor = sim.needsTranscode ? 'var(--accent)' : 'var(--ok)';
    const stirColor = !sim.d.isPstn
      ? 'var(--border-bright)'
      : sim.stir.grade === 'A'
      ? 'var(--ok)'
      : sim.stir.grade === 'B'
      ? 'var(--warn)'
      : 'var(--risk)';

    svg.innerHTML = `
      <defs>
        <marker id="l6-ah" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="currentColor" />
        </marker>
      </defs>

      <rect class="ve-bnd" x="14" y="14" width="224" height="320" rx="6" />
      <text class="ve-bnd-t" x="26" y="34">1. Origin boundary</text>

      <rect class="ve-bnd" x="262" y="14" width="436" height="320" rx="6" />
      <text class="ve-bnd-t" x="276" y="34">2. Edge gateway + B2BUA PBX</text>

      <rect class="ve-bnd" x="722" y="14" width="224" height="320" rx="6" />
      <text class="ve-bnd-t" x="734" y="34">3. ${sim.d.isPstn ? 'ITSP trunk / PSTN' : 'Destination boundary'}</text>

      <g class="ve-n is-key">
        <rect class="box" x="30" y="62" width="192" height="106" rx="6" />
        <text x="126" y="92" text-anchor="middle" font-size="13.5" font-weight="500">${escapeHtml(sim.c.short)}</text>
        <text x="126" y="114" text-anchor="middle" font-size="10.5" class="mono">${escapeHtml(sim.c.shortTrans)}</text>
        <text x="126" y="133" text-anchor="middle" font-size="10.5" class="mono dim">${escapeHtml(sim.c.shortCrypto)}</text>
        <text x="126" y="152" text-anchor="middle" font-size="10.5" class="mono dim">${escapeHtml(sim.c.shortCodec)}</text>
      </g>

      <g class="ve-n is-key">
        <rect class="box" x="286" y="54" width="388" height="92" rx="6" />
        <text x="480" y="81" text-anchor="middle" font-size="13.5" font-weight="500">Kamailio edge + B2BUA signaling</text>
        <text x="480" y="102" text-anchor="middle" font-size="10.5" class="mono">${escapeHtml(sim.c.shortTrans)} &rarr; ${escapeHtml(sim.d.shortTrans)} · Leg A &rarr; Leg B</text>
        <text x="480" y="123" text-anchor="middle" font-size="10.5" class="mono" fill="${stirColor}">${sim.d.isPstn ? escapeHtml(`STIR/SHAKEN PASSporT: ${sim.stir.label}`) : 'Internal AoR routing (no PSTN PASSporT)'}</text>
      </g>

      <g class="ve-n ${sim.needsTranscode ? 'is-key' : 'is-ok'}">
        <rect class="box" x="286" y="198" width="388" height="104" rx="6" />
        <text x="480" y="226" text-anchor="middle" font-size="13.5" font-weight="500">RTPEngine media translator</text>
        <text x="480" y="247" text-anchor="middle" font-size="10.5" class="mono">${escapeHtml(sim.c.shortCrypto)} &rarr; ${escapeHtml(sim.d.shortCrypto)}</text>
        <text x="480" y="268" text-anchor="middle" font-size="10.5" class="mono" fill="${transcodeColor}">${sim.needsTranscode ? escapeHtml(`DSP transcode: ${sim.c.shortCodec} <-> ${sim.d.shortCodec}`) : escapeHtml(`Kernel passthrough: ${sim.c.shortCodec}`)}</text>
        <text x="480" y="288" text-anchor="middle" font-size="10" class="mono dim">RFC 4733 DTMF (PT 101) preserved</text>
      </g>

      <g class="ve-n ${sim.d.isPstn && sim.stir.grade === 'A' ? 'is-ok' : sim.d.isPstn && sim.stir.grade === 'C' ? 'is-risk' : ''}">
        <rect class="box" x="738" y="62" width="192" height="106" rx="6" />
        <text x="834" y="92" text-anchor="middle" font-size="13.5" font-weight="500">${escapeHtml(sim.d.short)}</text>
        <text x="834" y="114" text-anchor="middle" font-size="10.5" class="mono">${escapeHtml(sim.d.shortTrans)}</text>
        <text x="834" y="133" text-anchor="middle" font-size="10.5" class="mono dim">${escapeHtml(sim.d.shortCrypto)}</text>
        <text x="834" y="152" text-anchor="middle" font-size="10.5" class="mono dim">${escapeHtml(sim.d.shortCodec)}</text>
      </g>

      <rect x="738" y="206" width="192" height="84" rx="6" fill="var(--surface)" stroke="${stirColor}" stroke-width="1.5" />
      <text x="834" y="232" text-anchor="middle" font-size="12" font-weight="500">${sim.d.isPstn ? 'Carrier STI-VS check' : 'Private domain'}</text>
      <text x="834" y="253" text-anchor="middle" font-size="11" class="mono" fill="${stirColor}">${sim.d.isPstn ? escapeHtml(`Grade ${sim.stir.grade} · ${sim.stir.grade === 'A' ? 'Verified' : sim.stir.grade === 'B' ? 'Partial' : 'Spam risk'}`) : 'LAN trust zone'}</text>
      <text x="834" y="274" text-anchor="middle" font-size="10" class="mono dim">${sim.d.isPstn ? '+6281255500199' : escapeHtml(sim.d.targetUri)}</text>

      <path class="ve-e is-sig is-info" d="M 222 96 L 282 96" style="color:var(--info)" marker-end="url(#l6-ah)" />
      <text x="252" y="86" text-anchor="middle" font-size="10" class="mono">${escapeHtml(sim.c.shortTrans)}</text>

      <path class="ve-e is-sig is-info" d="M 674 96 L 734 96" style="color:var(--info)" marker-end="url(#l6-ah)" />
      <text x="704" y="86" text-anchor="middle" font-size="10" class="mono">${escapeHtml(sim.d.shortTrans)}</text>

      <path class="ve-e is-sig" d="M 480 146 L 480 194" style="color:var(--border-bright)" marker-end="url(#l6-ah)" />
      <text x="536" y="175" font-size="10" class="mono dim">ng control / SDP</text>

      <path class="ve-e is-ok" d="M 126 168 L 126 250 L 282 250" style="color:var(--ok)" marker-end="url(#l6-ah)" />
      <text x="196" y="241" text-anchor="middle" font-size="10" class="mono">${escapeHtml(sim.c.shortCrypto)}</text>

      <path class="ve-e is-ok" d="M 674 250 L 706 250 L 706 142 L 734 142" style="color:var(--ok)" marker-end="url(#l6-ah)" />
      <text x="702" y="266" text-anchor="middle" font-size="10" class="mono">${escapeHtml(sim.d.shortCrypto)}</text>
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

    setText('lab06-kpi-sig', `${sim.c.shortTrans} -> ${sim.d.shortTrans}`, 'kpi-val');
    setText('lab06-kpi-sig-sub', sim.needsTransportBridge ? 'Edge transport bridge' : 'Native match');
    setText(
      'lab06-kpi-sec',
      `${sim.c.shortCrypto} -> ${sim.d.shortCrypto}`,
      `kpi-val ${sim.needsCryptoBridge ? 'is-accent' : 'is-ok'}`
    );
    setText('lab06-kpi-sec-sub', sim.needsCryptoBridge ? 'RTPEngine crypto bridge' : 'Same crypto profile');
    setText(
      'lab06-kpi-codec',
      sim.needsTranscode ? 'Transcode' : 'Passthrough',
      `kpi-val ${sim.needsTranscode ? 'is-warn' : 'is-ok'}`
    );
    setText('lab06-kpi-codec-sub', `${sim.c.shortCodec} <-> ${sim.d.shortCodec}`);

    if (sim.d.isPstn) {
      setText(
        'lab06-kpi-stir',
        `STIR ${sim.stir.grade}`,
        `kpi-val ${sim.stir.grade === 'A' ? 'is-ok' : sim.stir.grade === 'B' ? 'is-warn' : 'is-risk'}`
      );
      setText('lab06-kpi-stir-sub', sim.stir.label);
    } else {
      setText('lab06-kpi-stir', 'Internal', 'kpi-val');
      setText('lab06-kpi-stir-sub', 'LAN AoR (no STIR)');
    }

    const tbody = document.getElementById('lab06-table-body');
    if (tbody) {
      tbody.innerHTML = sim.rows
        .map(
          (r) => `
          <tr>
            <td><strong>${escapeHtml(r.layer)}</strong></td>
            <td><code>${escapeHtml(r.hop1)}</code></td>
            <td>${escapeHtml(r.edge)}</td>
            <td><code>${escapeHtml(r.hop2)}</code></td>
          </tr>`
        )
        .join('');
    }

    const sumEl = document.getElementById('lab06-summary');
    const inEl = document.getElementById('lab06-sdp-in');
    const outEl = document.getElementById('lab06-sdp-out');
    if (sumEl) sumEl.textContent = sim.summary;
    if (inEl) inEl.textContent = sim.sdpIn;
    if (outEl) outEl.textContent = sim.sdpOut;

    if (
      userAction &&
      !state.passed &&
      state.caller === 'webrtc' &&
      state.dest === 'pstn' &&
      state.stir === 'verified'
    ) {
      state.passed = true;
      window.SocraticTutor?.recordLabPass(
        MODULE_ID,
        'Configured WebRTC Browser Agent -> PSTN Mobile (+62...) across WSS->TLS, DTLS-SRTP->SDES/RTP, Opus->G.711, and verified E.164 STIR/SHAKEN Attestation A.'
      );
    }

    const badge = document.getElementById('lab06-badge');
    if (badge) {
      if (state.passed) {
        badge.dataset.st = 'ok';
        badge.textContent = 'Lab verified';
      } else {
        badge.dataset.st = 'info';
        badge.textContent = 'Challenge: WebRTC browser -> PSTN mobile (+62...) with STIR A';
      }
    }
  };

  const boot = () => {
    const root = document.getElementById('lab06-root');
    if (!root) return;

    const existing = window.SocraticTutor?.loadProgress?.();
    if (existing?.modules?.[MODULE_ID]?.lab_passed) {
      state.passed = true;
    }

    const callerSel = document.getElementById('lab06-caller');
    const destSel = document.getElementById('lab06-dest');
    const stirSel = document.getElementById('lab06-stir');

    callerSel?.addEventListener('change', () => {
      state.caller = callerSel.value;
      render(true);
    });
    destSel?.addEventListener('change', () => {
      state.dest = destSel.value;
      render(true);
    });
    stirSel?.addEventListener('change', () => {
      state.stir = stirSel.value;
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
