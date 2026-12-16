/* Visual-Explainer Kit Runtime (Paper / Editorial)
 * Implements:
 * - Light/dark theme toggle (light-first Paper default)
 * - Linked highlighting across prose terms, raw SIP headers, and SVG parts ([data-ref])
 * - Stepper & Scene Player (.ve-steps / .ve-player) with Prev / Play / Range / Next
 * - Before / After figure toggles ([data-view-toggle])
 * - Animated SVG flow dots (path[data-flow]) respecting prefers-reduced-motion
 * - Sticky section TOC active tracker (.ve-toc)
 */
(() => {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* 1. Theme toggle (light-first Paper register) */
  const THEME_KEY = 'telephony_pbx_theme_v1';
  const applyTheme = (mode) => {
    document.documentElement.dataset.theme = mode;
    for (const btn of document.querySelectorAll('[data-theme-toggle]')) {
      btn.setAttribute('aria-pressed', String(mode === 'dark'));
      btn.textContent = mode === 'dark' ? 'Paper Light' : 'Dark Ink';
    }
  };
  const savedTheme = (() => {
    try {
      return localStorage.getItem(THEME_KEY);
    } catch {
      return null;
    }
  })();
  applyTheme(savedTheme === 'dark' ? 'dark' : 'light');

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-theme-toggle]');
    if (!btn) return;
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {}
  });

  /* 2. Linked highlighting ([data-ref]) */
  const initLinkedRefs = () => {
    const linked = [...document.querySelectorAll('[data-ref]')];
    if (!linked.length) return;
    const getKeys = (el) => (el.dataset.ref || '').trim().split(/\s+/).filter(Boolean);
    let hovered = null;
    let focused = null;

    const paint = () => {
      const active = hovered || focused;
      const keys = active ? getKeys(active) : [];
      for (const node of linked) {
        const match = keys.length > 0 && getKeys(node).some((k) => keys.includes(k));
        node.classList.toggle('is-lit', match);
      }
      for (const svg of document.querySelectorAll('svg')) {
        svg.classList.toggle('has-lit', Boolean(svg.querySelector('.is-lit')));
      }
    };

    for (const el of linked) {
      if (el.classList.contains('term') && !el.hasAttribute('tabindex')) {
        el.setAttribute('tabindex', '0');
      }
      el.addEventListener('pointerenter', () => {
        hovered = el;
        paint();
      });
      el.addEventListener('pointerleave', () => {
        if (hovered === el) hovered = null;
        paint();
      });
      el.addEventListener('focus', () => {
        focused = el;
        paint();
      });
      el.addEventListener('blur', () => {
        if (focused === el) focused = null;
        paint();
      });
    }

    window.veHighlightRefs = (refList) => {
      const keys = Array.isArray(refList) ? refList : String(refList || '').split(/\s+/).filter(Boolean);
      for (const node of linked) {
        const match = keys.length > 0 && getKeys(node).some((k) => keys.includes(k));
        node.classList.toggle('is-lit', match);
      }
      for (const svg of document.querySelectorAll('svg')) {
        svg.classList.toggle('has-lit', Boolean(svg.querySelector('.is-lit')));
      }
    };
  };

  /* 3. Steppers & Scene Players (.ve-steps) */
  const initSteppers = () => {
    for (const root of document.querySelectorAll('.ve-steps')) {
      const parts = [...root.querySelectorAll('[data-s]')];
      const caps = [...root.querySelectorAll('.ve-cap > li')];
      const range = root.querySelector('input[type="range"]');
      const play = root.querySelector('[data-play]');
      const counter = root.querySelector('[data-step-pos]');
      const total = caps.length;
      if (!total) continue;

      let idx = 0;
      let timer = null;
      if (range) {
        range.min = 0;
        range.max = total - 1;
      }

      const show = (k) => {
        idx = Math.max(0, Math.min(total - 1, k));
        for (const el of parts) {
          const steps = el.dataset.s
            .trim()
            .split(/\s+/)
            .map(Number)
            .filter((n) => !Number.isNaN(n));
          const first = steps[0] ?? 1;
          const isNow = steps.includes(idx + 1);
          const isOn = first === 0 || first <= idx + 1;
          el.classList.toggle('on', isOn);
          el.classList.toggle('now', isNow);
        }
        caps.forEach((li, j) => {
          li.hidden = j !== idx;
        });
        if (range) range.value = String(idx);
        if (counter) counter.textContent = `${idx + 1} / ${total}`;
        root.classList.toggle('is-full', idx === total - 1);
        root.dispatchEvent(new CustomEvent('ve:step', { detail: { index: idx, total } }));
      };

      const stop = () => {
        if (timer) {
          clearInterval(timer);
          timer = null;
        }
        if (play) {
          play.textContent = 'Play';
          play.setAttribute('aria-pressed', 'false');
        }
      };

      root.addEventListener('click', (e) => {
        const go = e.target.closest('[data-go]');
        if (go) {
          stop();
          show(idx + Number(go.dataset.go));
          return;
        }
        const jump = e.target.closest('[data-step-jump]');
        if (jump) {
          stop();
          show(Number(jump.dataset.stepJump));
        }
      });

      range?.addEventListener('input', () => {
        stop();
        show(Number(range.value));
      });

      play?.addEventListener('click', () => {
        if (timer) {
          stop();
          return;
        }
        if (idx === total - 1) show(0);
        play.textContent = 'Pause';
        play.setAttribute('aria-pressed', 'true');
        const speed = Number(root.dataset.interval || 2400);
        timer = setInterval(() => {
          if (idx < total - 1) show(idx + 1);
          else stop();
        }, speed);
      });

      const startAt = root.dataset.start === 'first' ? 0 : total - 1;
      show(startAt);
      window.addEventListener('beforeprint', () => {
        stop();
        show(total - 1);
      });
    }
  };

  /* 4. Before / After view switches */
  const initViewToggles = () => {
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-view-set]');
      if (!btn) return;
      const targetId = btn.dataset.viewTarget;
      const host = targetId ? document.getElementById(targetId) : btn.closest('[data-view]');
      if (!host) return;
      const view = btn.dataset.viewSet;
      host.dataset.view = view;
      const group = btn.closest('.btn-row') || host;
      for (const sibling of group.querySelectorAll('[data-view-set]')) {
        sibling.setAttribute('aria-pressed', String(sibling.dataset.viewSet === view));
      }
      host.dispatchEvent(new CustomEvent('ve:view', { detail: { view } }));
    });
  };

  /* 5. Animated SVG flow dots (path[data-flow]) */
  const initFlowDots = () => {
    if (reducedMotion) return;
    for (const svg of document.querySelectorAll('svg')) {
      const paths = [...svg.querySelectorAll('[data-flow]')];
      if (!paths.length) continue;
      let layer = svg.querySelector('.ve-dots');
      if (!layer) {
        layer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        layer.setAttribute('class', 've-dots');
        svg.appendChild(layer);
      }
      const stepsRoot = svg.closest('.ve-steps');
      let dots = [];
      let visible = false;
      let running = false;

      const getRoutes = () =>
        [...svg.querySelectorAll('[data-flow]')]
          .filter((p) => p.dataset.flowActive !== 'false' && p.getTotalLength && p.getTotalLength() > 2)
          .map((p) => {
            if (!p._veRoute) {
              p._veRoute = { p, next: 0 };
            }
            p._veRoute.len = p.getTotalLength();
            p._veRoute.every = Math.max(220, Number(p.dataset.every || 950));
            return p._veRoute;
          });

      const isLive = () => visible && (!stepsRoot || stepsRoot.classList.contains('is-full'));

      const tick = (t) => {
        if (!isLive()) {
          running = false;
          for (const d of dots) d.c.remove();
          dots = [];
          return;
        }
        const routes = getRoutes();
        for (const r of routes) {
          if (t >= r.next) {
            r.next = t + r.every;
            const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
            c.setAttribute('r', String(Number(r.p.dataset.dotRadius || 3.8)));
            c.setAttribute('class', r.p.dataset.flow || 've-dot-hot');
            layer.appendChild(c);
            dots.push({ c, r, t0: t });
          }
        }
        const speed = Number(svg.dataset.flowSpeed || 0.24);
        dots = dots.filter((d) => {
          const dist = (t - d.t0) * speed;
          if (dist > d.r.len || d.r.p.dataset.flowActive === 'false') {
            d.c.remove();
            return false;
          }
          const pt = d.r.p.getPointAtLength(dist);
          d.c.setAttribute('cx', pt.x.toFixed(1));
          d.c.setAttribute('cy', pt.y.toFixed(1));
          return true;
        });
        requestAnimationFrame(tick);
      };

      const start = () => {
        if (!running && isLive()) {
          running = true;
          requestAnimationFrame(tick);
        }
      };

      stepsRoot?.addEventListener('ve:step', start);
      const io = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        start();
      });
      io.observe(svg);
    }
  };

  /* 6. Sticky Section TOC */
  const initToc = () => {
    for (const nav of document.querySelectorAll('.ve-toc')) {
      const links = [...nav.querySelectorAll('a[href^="#"]')];
      const pos = nav.querySelector('.pos');
      const targets = links
        .map((a) => ({ a, el: document.getElementById(decodeURIComponent(a.hash.slice(1))) }))
        .filter((x) => x.el);
      if (!targets.length) continue;

      let queued = false;
      const update = () => {
        queued = false;
        const line = window.innerHeight * 0.26;
        let activeIdx = 0;
        targets.forEach((item, i) => {
          const rect = item.el.getBoundingClientRect();
          if (rect.top <= line) activeIdx = i;
        });
        targets.forEach((item, i) => {
          if (i === activeIdx) item.a.setAttribute('aria-current', 'true');
          else item.a.removeAttribute('aria-current');
        });
        if (pos) pos.textContent = `${activeIdx + 1} / ${targets.length}`;
      };

      const queue = () => {
        if (!queued) {
          queued = true;
          requestAnimationFrame(update);
        }
      };

      window.addEventListener('scroll', queue, { passive: true });
      window.addEventListener('resize', queue);
      update();
    }
  };

  /* 7. Auto-number Fig. N captions if empty */
  const initFigureNumbers = () => {
    let n = 0;
    for (const span of document.querySelectorAll('figcaption .fig-n')) {
      n += 1;
      if (!span.textContent.trim()) {
        span.textContent = `Fig. ${n}`;
      }
    }
  };

  const boot = () => {
    initFigureNumbers();
    initLinkedRefs();
    initSteppers();
    initViewToggles();
    initFlowDots();
    initToc();
    document.documentElement.dataset.veKit = 'ready';
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
