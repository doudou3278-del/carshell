/* 头蚊字 Dou — motion polish (desktop smooth wheel, card tilt, scroll progress, press feedback).
 * Everything here is optional sugar: it is skipped for prefers-reduced-motion, and the
 * mouse-only parts are skipped on touch devices. */
(() => {
  'use strict';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;

  /* ---------- scroll progress bar (all devices) ---------- */
  const bar = document.createElement('div');
  bar.className = 'scroll-progress';
  document.body.appendChild(bar);
  let spQueued = false;
  const updateBar = () => {
    spQueued = false;
    const max = document.documentElement.scrollHeight - innerHeight;
    const p = max > 40 ? Math.min(1, Math.max(0, scrollY / max)) : 0;
    bar.style.transform = `scaleX(${p})`;
    bar.style.opacity = p > 0.005 ? '1' : '0';
  };
  addEventListener('scroll', () => { if (!spQueued) { spQueued = true; requestAnimationFrame(updateBar); } }, { passive: true });
  addEventListener('hashchange', () => setTimeout(updateBar, 60));
  updateBar();

  if (reduce) return;

  /* ---------- smooth mouse-wheel scrolling (desktop mouse only) ----------
   * Trackpads and touch already scroll smoothly, so only coarse wheel steps are eased. */
  if (finePointer) {
    let target = scrollY, cur = scrollY, active = false, lastSet = -1;
    const maxScroll = () => document.documentElement.scrollHeight - innerHeight;
    const scrollableAncestor = el => {
      for (; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
        if (el.nodeType !== 1) continue;
        const oy = getComputedStyle(el).overflowY;
        if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 1) return el;
      }
      return null;
    };
    const step = () => {
      // someone else moved the page (keyboard, scrollbar, scrollTo, anchor) — hand control back
      if (lastSet >= 0 && Math.abs(scrollY - lastSet) > 3) { active = false; return; }
      cur += (target - cur) * 0.13;
      if (Math.abs(target - cur) < 0.6) cur = target;
      scrollTo({ top: cur, behavior: 'instant' }); lastSet = scrollY;
      if (cur !== target) requestAnimationFrame(step); else active = false;
    };
    addEventListener('wheel', e => {
      if (e.ctrlKey || e.metaKey || e.defaultPrevented) return;
      if (document.body.classList.contains('locked')) return;
      const dy = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * innerHeight : e.deltaY;
      if (Math.abs(dy) < 50 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;   // trackpad / sideways
      if (scrollableAncestor(e.target)) return;                                     // let inner panels scroll natively
      if (e.target.closest && e.target.closest('input[type=range], canvas, .steer-wheel, .spotlight, .lightbox, .cal')) return;
      e.preventDefault();
      if (!active) { target = cur = scrollY; lastSet = -1; }
      target = Math.max(0, Math.min(maxScroll(), target + dy));
      if (!active) { active = true; requestAnimationFrame(step); }
    }, { passive: false });
  }

  /* ---------- gentle 3D tilt on cards (desktop mouse only, no glow) ---------- */
  if (finePointer) {
    let el = null, rx = 0, ry = 0, queued = false;
    const apply = () => {
      queued = false;
      if (el) el.style.setProperty('--tilt', `perspective(900px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`);
    };
    const reset = c => { if (c) { c.style.removeProperty('--tilt'); c.classList.remove('tilting'); } };
    document.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      const c = e.target.closest && e.target.closest('.card, .model-tile, .tool-tile');
      if (c !== el) { reset(el); el = c; if (el) el.classList.add('tilting'); }
      if (!el) return;
      if (el.closest('.shelf.dragging')) return;
      const r = el.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
      rx = -py * 5; ry = px * 6;
      if (!queued) { queued = true; requestAnimationFrame(apply); }
    }, { passive: true });
    document.addEventListener('pointerleave', () => { reset(el); el = null; });
    addEventListener('blur', () => { reset(el); el = null; });
  }
})();
