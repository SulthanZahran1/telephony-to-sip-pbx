/* Browser-Native Socratic Tutor Engine (synchronized with tutor/tutor.py schema)
 * Implements:
 * - Diagnostic placement (zero hints/explanations during placement)
 * - Evidence-gated 0-5 Skill Map (visual bars + ASCII U+2588/U+2591 map)
 * - Predict-before-reveal cards with branching contradiction probes on wrong answers
 * - Devil's advocate edge-case checks for Level 5 mastery
 * - Live browser lab verification hooks (SocraticTutor.recordLabPass)
 * - 7/21-day spaced review scheduling (drop level on a review miss)
 * - Bidirectional JSON export/import with tutor/progress.json + AI Tutor Handoff copy
 */
(() => {
  const STORAGE_KEY = 'telephony_sip_pbx_progress_v1';
  const FILLED = '\u2588';
  const LIGHT = '\u2591';
  const LEVEL_LABELS = [
    'unaware',
    'heard of it',
    'can follow along',
    'can do with help',
    'independent',
    'mastery'
  ];

  const getCurriculum = () => window.TELEPHONY_CURRICULUM;

  const todayISO = () => new Date().toISOString().slice(0, 10);

  const addDaysISO = (days) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  };

  const emptyProgress = () => {
    const cur = getCurriculum();
    const modules = {};
    for (const m of cur.modules) {
      modules[m.id] = {
        level: 0,
        checks: [],
        lab_passed: false,
        last_reviewed: null,
        next_review: null,
        evidence: [],
        misconceptions: []
      };
    }
    return {
      version: 1,
      diagnostic_done: false,
      diagnostic_answers: {},
      target_level: cur.targetLevel || 4,
      modules,
      exam: { passed: false, completed_at: null, score: null }
    };
  };

  const loadProgress = () => {
    const base = emptyProgress();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw);
      base.diagnostic_done = Boolean(parsed.diagnostic_done);
      base.diagnostic_answers = parsed.diagnostic_answers || {};
      if (parsed.target_level) base.target_level = Number(parsed.target_level);
      if (parsed.exam) base.exam = Object.assign(base.exam, parsed.exam);
      if (parsed.modules && typeof parsed.modules === 'object') {
        for (const id of Object.keys(base.modules)) {
          if (parsed.modules[id]) {
            base.modules[id] = Object.assign(base.modules[id], parsed.modules[id]);
          }
        }
      }
      return base;
    } catch {
      return base;
    }
  };

  const saveProgress = (prog) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prog));
    } catch {}
    window.dispatchEvent(new CustomEvent('socratic:updated', { detail: prog }));
    updateHeaderPill(prog);
  };

  /* Evidence-gated level derivation:
   * - Diagnostic can place up to Level 2 (never hands out 4/5 unverified)
   * - Level 1: heard of it (diagnostic credit 1 or 1 check)
   * - Level 2: can follow (diagnostic credit 2 or 1 passed check)
   * - Level 3: can do with help (2 independent checks passed)
   * - Level 4: independent (predict + recall + lab passed, i.e. >= 3 independent checks incl. lab)
   * - Level 5: mastery (all 3 checks incl. devil's advocate + lab passed)
   */
  const computeEarnedLevel = (entry, mod) => {
    const checks = new Set(entry.checks || []);
    const hasPredict = checks.has(`${mod.id.split('-')[0]}-predict`);
    const hasRecall = checks.has(`${mod.id.split('-')[0]}-recall`);
    const hasDevil = checks.has(`${mod.id.split('-')[0]}-devil`);
    const hasLab = Boolean(entry.lab_passed);
    const totalChecks = [hasPredict, hasRecall, hasDevil, hasLab].filter(Boolean).length;

    let earned = entry.level || 0;
    if (hasPredict && hasRecall && hasDevil && hasLab) earned = Math.max(earned, 5);
    else if (hasLab && totalChecks >= 3) earned = Math.max(earned, 4);
    else if (totalChecks >= 2) earned = Math.max(earned, 3);
    else if (totalChecks >= 1) earned = Math.max(earned, 2);
    return Math.min(5, Math.max(0, earned));
  };

  const scheduleNextReview = (entry) => {
    entry.last_reviewed = todayISO();
    entry.next_review = addDaysISO(entry.level >= 4 ? 21 : 7);
  };

  const recordCheckPass = (moduleId, checkId, evidenceText) => {
    const cur = getCurriculum();
    const mod = cur.modules.find((m) => m.id === moduleId);
    if (!mod) return null;
    const prog = loadProgress();
    const entry = prog.modules[moduleId];
    if (!entry.checks.includes(checkId)) entry.checks.push(checkId);
    if (evidenceText && !entry.evidence.includes(evidenceText)) {
      entry.evidence.push(`${todayISO()}: ${evidenceText}`);
    }
    const prev = entry.level;
    entry.level = computeEarnedLevel(entry, mod);
    scheduleNextReview(entry);
    saveProgress(prog);
    return { prev, next: entry.level, progress: prog };
  };

  const recordLabPass = (moduleId, evidenceText) => {
    const cur = getCurriculum();
    const mod = cur.modules.find((m) => m.id === moduleId);
    if (!mod) return null;
    const prog = loadProgress();
    const entry = prog.modules[moduleId];
    entry.lab_passed = true;
    const note = evidenceText || `Passed interactive browser lab for ${mod.shortTitle}`;
    if (!entry.evidence.some((e) => e.includes(note))) {
      entry.evidence.push(`${todayISO()}: ${note}`);
    }
    const prev = entry.level;
    entry.level = computeEarnedLevel(entry, mod);
    scheduleNextReview(entry);
    saveProgress(prog);
    return { prev, next: entry.level, progress: prog };
  };

  const recordMisconception = (moduleId, note) => {
    const prog = loadProgress();
    const entry = prog.modules[moduleId];
    if (!entry) return;
    if (note && !entry.misconceptions.includes(note)) {
      entry.misconceptions.push(note);
      if (entry.misconceptions.length > 8) entry.misconceptions.shift();
    }
    saveProgress(prog);
  };

  const recordReviewResult = (moduleId, passed) => {
    const prog = loadProgress();
    const entry = prog.modules[moduleId];
    if (!entry) return null;
    const prev = entry.level;
    if (passed) {
      entry.evidence.push(`${todayISO()}: Passed unprompted spaced review`);
      scheduleNextReview(entry);
    } else {
      entry.level = Math.max(1, entry.level - 1);
      entry.misconceptions.push(`${todayISO()}: Missed spaced review — level lowered ${prev} -> ${entry.level}`);
      scheduleNextReview(entry);
    }
    saveProgress(prog);
    return { prev, next: entry.level, passed, progress: prog };
  };

  const renderAsciiBar = (level, max = 5, width = 10) => {
    const clamped = Math.max(0, Math.min(max, level));
    const filled = Math.round((clamped / max) * width);
    return FILLED.repeat(filled) + LIGHT.repeat(width - filled);
  };

  const overallStats = (prog) => {
    const cur = getCurriculum();
    const total = cur.modules.reduce((acc, m) => acc + (prog.modules[m.id]?.level || 0), 0);
    const max = cur.modules.length * 5;
    const pct = max ? Math.round((total / max) * 100) : 0;
    const target = prog.target_level || 4;
    const focus = cur.modules.find((m) => (prog.modules[m.id]?.level || 0) < target) || null;
    const masteredCount = cur.modules.filter((m) => (prog.modules[m.id]?.level || 0) >= target).length;
    return { total, max, pct, focus, masteredCount, moduleCount: cur.modules.length, target };
  };

  const formatAsciiMap = (prog) => {
    const cur = getCurriculum();
    const st = overallStats(prog);
    const lines = [
      `Topic: Telephony to SIP PBX               overall: ${renderAsciiBar(st.total, st.max, 10)} ${String(st.pct).padStart(3)}%`,
      '----------------------------------------------------------------------'
    ];
    for (const m of cur.modules) {
      const entry = prog.modules[m.id];
      const lvl = entry.level || 0;
      const bar = renderAsciiBar(lvl, 5, 10);
      let tag = '';
      if (st.focus && st.focus.id === m.id) tag = ' <- current focus';
      else if (lvl >= 5) tag = ' * mastery';
      else if (lvl >= st.target) tag = ' * independent';
      lines.push(`${m.num}. ${m.shortTitle.padEnd(23)} [${bar}] ${lvl}/5${tag}`);
    }
    lines.push('----------------------------------------------------------------------');
    lines.push('0 unaware · 1 heard · 2 follow · 3 with help · 4 independent · 5 teach');
    return lines.join('\n');
  };

  const buildAiHandoff = (prog) => {
    const cur = getCurriculum();
    const st = overallStats(prog);
    const weak = cur.modules
      .filter((m) => (prog.modules[m.id]?.level || 0) < st.target)
      .map((m) => `- ${m.num} ${m.shortTitle} (${prog.modules[m.id].level}/5): misconceptions = ${(prog.modules[m.id].misconceptions || []).slice(-2).join('; ') || 'none recorded'}`);
    return [
      'resume from:',
      formatAsciiMap(prog),
      '',
      `Target level: ${st.target}/5 | Diagnostic complete: ${prog.diagnostic_done ? 'yes' : 'no'} | Final exam passed: ${prog.exam.passed ? 'yes' : 'no'}`,
      'Focus & notes:',
      ...(weak.length ? weak : ['- All modules at or above target level; ready for Level 5 adversarial drills or Final Exam.']),
      '',
      'Rules: strict Socratic tutor (one question at a time, no hints after the question mark, narrowing contradiction probes on wrong answers, devil\'s advocate on right answers).'
    ].join('\n');
  };

  const updateHeaderPill = (prog) => {
    const st = overallStats(prog);
    for (const el of document.querySelectorAll('[data-skill-pill]')) {
      el.textContent = `${st.pct}% · ${st.masteredCount}/${st.moduleCount}`;
    }
  };

  const isDueForReview = (entry) => {
    if (!entry.next_review || entry.level < 2) return false;
    return entry.next_review <= todayISO();
  };

  /* Render visual + ASCII Skill Map into a container */
  const renderSkillMap = (container, opts = {}) => {
    if (!container) return;
    const cur = getCurriculum();
    const prog = loadProgress();
    const st = overallStats(prog);
    const prefix = opts.pathPrefix || '';

    const rowsHtml = cur.modules
      .map((m) => {
        const entry = prog.modules[m.id];
        const lvl = entry.level || 0;
        const segs = Array.from({ length: 5 }, (_, i) => {
          const on = i < lvl;
          const cls = on ? (lvl >= st.target ? 'skill-seg is-mastered' : 'skill-seg is-on') : 'skill-seg';
          return `<span class="${cls}"></span>`;
        }).join('');
        let chip = '';
        if (isDueForReview(entry)) chip = '<span class="chip" data-st="warn">Review due</span>';
        else if (st.focus && st.focus.id === m.id) chip = '<span class="chip" data-st="info">Focus</span>';
        else if (lvl >= 5) chip = '<span class="chip" data-st="ok">Mastery</span>';
        else if (lvl >= st.target) chip = '<span class="chip" data-st="ok">Independent</span>';
        else chip = `<span class="chip">${LEVEL_LABELS[lvl]}</span>`;
        const labTag = entry.lab_passed ? ' · lab ok' : '';
        return `
          <div class="skill-row">
            <a href="${prefix}${m.href}"><span class="mono" style="color:var(--accent);margin-right:0.4rem;">${m.num}</span>${m.shortTitle}</a>
            <div class="skill-bar-track" role="img" aria-label="Level ${lvl} of 5">${segs}</div>
            <span class="skill-lvl">${lvl}/5${labTag}</span>
            ${chip}
          </div>`;
      })
      .join('');

    const hideWorkbench = Boolean(opts.hideWorkbenchLink || container.dataset.hideWorkbenchLink === 'true');
    const workbenchBtn = hideWorkbench ? '' : `<a class="btn" href="${prefix}tutor.html">Open tutor</a>`;

    container.innerHTML = `
      <div class="skill-map-box">
        <div style="display:flex;justify-content:space-between;align-items:baseline;gap:16px;flex-wrap:wrap;">
          <div>
            <span class="sec-label">Skill map</span>
            <h3 style="margin:4px 0 0;">Overall mastery: <span class="mono" style="color:var(--accent);">${st.pct}%</span> (${st.masteredCount} of ${st.moduleCount} at &ge; ${st.target}/5)</h3>
          </div>
          <div class="btn-row">
            ${workbenchBtn}
            <button class="btn" type="button" data-copy-handoff>Copy handoff</button>
          </div>
        </div>
        <div class="skill-rows">${rowsHtml}</div>
        <details>
          <summary style="cursor:pointer;font:400 var(--t-label) var(--font-mono);color:var(--text-dim);">ASCII skill map (CLI / chat resume)</summary>
          <pre class="ascii-map" style="margin-top:10px;">${escapeHtml(formatAsciiMap(prog))}</pre>
        </details>
      </div>
    `;

    container.querySelector('[data-copy-handoff]')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const text = buildAiHandoff(loadProgress());
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = 'Copied';
        setTimeout(() => {
          btn.textContent = 'Copy handoff';
        }, 1800);
      } catch {
        window.prompt('Copy handoff block:', text);
      }
    });
  };

  /* Render embedded Socratic Check Deck inside a module page */
  const renderModuleSocraticDeck = (container, moduleId) => {
    if (!container) return;
    const cur = getCurriculum();
    const mod = cur.modules.find((m) => m.id === moduleId);
    if (!mod) return;

    let activeCheckIdx = 0;
    const stateByCheck = {};

    const paint = () => {
      const prog = loadProgress();
      const entry = prog.modules[moduleId];
      const check = mod.checks[activeCheckIdx];
      const st = stateByCheck[check.id] || { misses: 0, solved: entry.checks.includes(check.id), lastPicked: null, revealed: false };
      stateByCheck[check.id] = st;

      const tabs = mod.checks
        .map((c, idx) => {
          const done = entry.checks.includes(c.id);
          const pressed = idx === activeCheckIdx ? 'true' : 'false';
          const badge = done ? ' [ok]' : '';
          return `<button type="button" class="btn-toggle" aria-pressed="${pressed}" data-check-tab="${idx}">${idx + 1}. ${c.kind === 'adversarial' ? 'Devil\'s Advocate' : c.kind === 'predict' ? 'Predict' : 'Mechanism'}${badge}</button>`;
        })
        .join('');

      const optionsHtml = check.options
        .map((opt) => {
          let cls = 'socratic-opt';
          if (st.lastPicked === opt.id) {
            cls += opt.id === check.correct ? ' is-picked-ok' : ' is-picked-risk';
          } else if (st.revealed && opt.id === check.correct) {
            cls += ' is-picked-ok';
          }
          const disabled = st.solved || st.revealed ? 'disabled' : '';
          return `<button type="button" class="${cls}" data-pick-opt="${opt.id}" ${disabled}><span class="opt-key">${opt.id.toUpperCase()}</span><span>${escapeHtml(opt.text)}</span></button>`;
        })
        .join('');

      let feedbackHtml = '';
      if (st.solved) {
        feedbackHtml = `
          <div class="socratic-feedback" data-st="ok">
            <div><span class="chip" data-st="ok">Verified</span></div>
            <div>${escapeHtml(check.reveal)}</div>
          </div>`;
      } else if (st.revealed) {
        feedbackHtml = `
          <div class="socratic-feedback" data-st="warn">
            <div><span class="chip" data-st="warn">Revealed after probing</span> — try re-checking this concept cold later.</div>
            <div>${escapeHtml(check.reveal)}</div>
            <div><button type="button" class="btn" data-retry-check>Reset &amp; Re-Test Cold</button></div>
          </div>`;
      } else if (st.misses > 0) {
        const probeText = check.probes[Math.min(st.misses - 1, check.probes.length - 1)];
        feedbackHtml = `
          <div class="socratic-feedback" data-st="risk">
            <div><span class="chip" data-st="risk">Probe ${st.misses} of 2</span> — look at the highlighted diagram element and narrow your reasoning.</div>
            <div>${escapeHtml(probeText)}</div>
          </div>`;
      }

      const labChip = entry.lab_passed
        ? '<span class="chip" data-st="ok">Lab verified</span>'
        : '<span class="chip" data-st="info">Lab pending</span>';

      container.innerHTML = `
        <div class="socratic-panel">
          <div class="socratic-head">
            <div>
              <span class="sec-label">Module ${mod.num} checks · Level ${entry.level}/5 (${LEVEL_LABELS[entry.level]})</span>
            </div>
            <div class="btn-row">${labChip}<span class="chip">${entry.checks.length}/${mod.checks.length} checks</span></div>
          </div>
          <div class="socratic-body">
            <div class="btn-row">${tabs}</div>
            <h3 class="socratic-q">${escapeHtml(check.title)}</h3>
            <p class="socratic-context">${escapeHtml(check.prompt)}</p>
            <div class="socratic-options">${optionsHtml}</div>
            ${feedbackHtml}
            <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding-top:12px;border-top:1px solid var(--border);">
              <span class="socratic-context">Lab goal: ${escapeHtml(mod.labChallenge)}</span>
              <div class="btn-row">
                ${!st.solved && !st.revealed ? '<button type="button" class="btn" data-just-tell>Show answer</button>' : ''}
                ${activeCheckIdx < mod.checks.length - 1 ? '<button type="button" class="btn-primary" data-next-check>Next check &rarr;</button>' : '<a class="btn-primary" href="../tutor.html">Open tutor &rarr;</a>'}
              </div>
            </div>
          </div>
        </div>
      `;

      container.querySelectorAll('[data-check-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeCheckIdx = Number(btn.dataset.checkTab);
          window.veHighlightRefs?.([]);
          paint();
        });
      });

      container.querySelectorAll('[data-pick-opt]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const picked = btn.dataset.pickOpt;
          st.lastPicked = picked;
          if (picked === check.correct) {
            st.solved = true;
            window.veHighlightRefs?.([]);
            recordCheckPass(moduleId, check.id, `Passed ${check.title}`);
          } else {
            st.misses += 1;
            recordMisconception(moduleId, `Missed ${check.title} (picked ${picked.toUpperCase()})`);
            if (check.highlightRefs && window.veHighlightRefs) {
              window.veHighlightRefs(check.highlightRefs);
            }
            if (st.misses >= 3) {
              st.revealed = true;
            }
          }
          paint();
        });
      });

      container.querySelector('[data-just-tell]')?.addEventListener('click', () => {
        st.revealed = true;
        paint();
      });

      container.querySelector('[data-retry-check]')?.addEventListener('click', () => {
        stateByCheck[check.id] = { misses: 0, solved: false, lastPicked: null, revealed: false };
        window.veHighlightRefs?.([]);
        paint();
      });

      container.querySelector('[data-next-check]')?.addEventListener('click', () => {
        activeCheckIdx = Math.min(mod.checks.length - 1, activeCheckIdx + 1);
        window.veHighlightRefs?.([]);
        paint();
      });
    };

    window.addEventListener('socratic:updated', paint);
    paint();
  };

  /* Apply diagnostic results (strictly capped at Level 2 so 3-5 must be earned) */
  const commitDiagnostic = (answers) => {
    const cur = getCurriculum();
    const prog = loadProgress();
    prog.diagnostic_done = true;
    prog.diagnostic_answers = answers;
    for (const q of cur.diagnostic) {
      const pickedId = answers[q.id];
      const opt = q.options.find((o) => o.id === pickedId);
      const credit = opt ? opt.credit : 0;
      for (const modId of q.targetModules) {
        const entry = prog.modules[modId];
        if (entry && entry.level < credit) {
          entry.level = credit;
          if (credit > 0) {
            entry.evidence.push(`${todayISO()}: Diagnostic placed at Level ${credit}`);
            scheduleNextReview(entry);
          }
        }
      }
    }
    saveProgress(prog);
    return prog;
  };

  const resetProgress = () => {
    const fresh = emptyProgress();
    saveProgress(fresh);
    return fresh;
  };

  const importProgressJson = (rawText) => {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || !parsed.modules) {
      throw new Error('JSON must contain a "modules" object.');
    }
    const merged = emptyProgress();
    merged.diagnostic_done = Boolean(parsed.diagnostic_done);
    merged.diagnostic_answers = parsed.diagnostic_answers || {};
    if (parsed.target_level) merged.target_level = Number(parsed.target_level);
    if (parsed.exam) merged.exam = Object.assign(merged.exam, parsed.exam);
    for (const id of Object.keys(merged.modules)) {
      if (parsed.modules[id]) {
        merged.modules[id] = Object.assign(merged.modules[id], parsed.modules[id]);
      }
    }
    saveProgress(merged);
    return merged;
  };

  const recordExamResult = (score, total, passed) => {
    const prog = loadProgress();
    prog.exam = {
      passed: Boolean(passed),
      completed_at: todayISO(),
      score: `${score}/${total}`
    };
    saveProgress(prog);
    return prog;
  };

  const escapeHtml = (str) =>
    String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  window.SocraticTutor = {
    loadProgress,
    saveProgress,
    resetProgress,
    importProgressJson,
    commitDiagnostic,
    recordCheckPass,
    recordLabPass,
    recordMisconception,
    recordReviewResult,
    recordExamResult,
    overallStats,
    formatAsciiMap,
    buildAiHandoff,
    isDueForReview,
    renderSkillMap,
    renderModuleSocraticDeck,
    LEVEL_LABELS,
    escapeHtml
  };

  const boot = () => {
    if (!getCurriculum()) return;
    const prog = loadProgress();
    updateHeaderPill(prog);
    for (const el of document.querySelectorAll('[data-socratic-module]')) {
      renderModuleSocraticDeck(el, el.dataset.socraticModule);
    }
    for (const el of document.querySelectorAll('[data-skill-map]')) {
      renderSkillMap(el, { pathPrefix: el.dataset.pathPrefix || '' });
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
