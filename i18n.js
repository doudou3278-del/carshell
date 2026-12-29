/* 头蚊字 Dou — 中文 / English
 * The site is written in Chinese. In English mode this file translates the rendered UI on the fly:
 * every Chinese run in a text node / placeholder / aria-label / title / canvas text is looked up in DICT
 * (longest match first). User content (shell names, nicknames, comments, notes) is protected and left as written.
 * Switching language stores dou.lang and reloads.
 */
(function () {
'use strict';
let lang = null;
try { lang = JSON.parse(localStorage.getItem('dou.lang')); } catch {}
if (lang !== 'en' && lang !== 'zh') lang = /^zh/i.test(navigator.language || 'zh') ? 'zh' : 'en';
document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';

const DICT = window.DOU_DICT || {};   // i18n-en.js
const HAS = /[　-〿一-鿿＀-￯]/;
const RUN = /[　-〿一-鿿＀-￯]+/g;
let MAX = 0; for (const k in DICT) if (k.length > MAX) MAX = k.length;
const cache = new Map();

const has = k => Object.prototype.hasOwnProperty.call(DICT, k);
function trRun(run) {
  if (has(run)) return DICT[run];
  const out = []; let i = 0, raw = '';
  while (i < run.length) {
    let hit = null;
    for (let l = Math.min(MAX, run.length - i); l > 0; l--) { const s = run.substr(i, l); if (has(s)) { hit = s; break; } }
    if (hit) { if (raw) { out.push(raw); raw = ''; } out.push(DICT[hit]); i += hit.length; } else { raw += run[i]; i++; }
  }
  if (raw) out.push(raw);
  return out.filter(x => x !== '').join(' ');
}
// a Chinese run that is not a known UI phrase may contain a short user string (e.g. a nickname) — keep it intact
function trMixed(run) {
  if (has(run)) return DICT[run];
  for (const p of protectedShort) {
    const i = run.indexOf(p);
    if (i >= 0) return [trMixed(run.slice(0, i)), p, trMixed(run.slice(i + p.length))].filter(Boolean).join(' ');
  }
  return trRun(run);
}
const protectedSet = new Set();
let protectedList = [], protectedShort = [];
const outputs = new Set();
function protect(list) {
  let added = false;
  for (let s of list || []) {
    s = String(s ?? '').trim();
    if (s.length < 2 || !HAS.test(s) || Object.prototype.hasOwnProperty.call(DICT, s) || protectedSet.has(s)) continue;
    protectedSet.add(s); added = true;
  }
  if (added) {
    const all = [...protectedSet].sort((a, b) => b.length - a.length);
    protectedList = all.filter(x => x.length >= 5);      // shell names, comments: protect anywhere
    protectedShort = all.filter(x => x.length < 5);      // nicknames: only inside unknown runs
    cache.clear();
  }
}
function t(s) {
  if (lang !== 'en' || !s || !HAS.test(s)) return s;
  if (cache.has(s)) return cache.get(s);
  if (outputs.has(s)) return s;
  const trimmed = s.trim();
  if (protectedSet.has(trimmed) || protectedSet.has(trimmed.replace(/^@/, ''))) { cache.set(s, s); return s; }
  // keep user content embedded in a longer string
  const keep = [];
  let src = s;
  for (const p of protectedList) if (src.includes(p)) src = src.split(p).join('\u0001' + (keep.push(p) - 1) + '\u0002');
  src = src.replace(/(\d{4})年(\d{1,2})月(\d{1,2})日/g, '$1-$2-$3').replace(/^TA 的车壳$/, 'Their shells');
  let r = src.replace(RUN, (m, off) => {
    let x = trMixed(m);
    const prev = src[off - 1], next = src[off + m.length];
    if (x && prev && /[A-Za-z0-9)%°\u0002]/.test(prev) && /^[A-Za-z0-9(“+−-]/.test(x)) x = ' ' + x;
    if (x && next && /[A-Za-z0-9(\u0001]/.test(next) && /[A-Za-z0-9.,:;)”']$/.test(x)) x += ' ';
    return x;
  });
  r = r.replace(/\b([A-Za-z]{3,})( \1\b)+/gi, '$1').replace(/[ \u00a0]{2,}/g, ' ').replace(/ ([,.;:!?)”])/g, '$1').replace(/([(“]) /g, '$1').replace(/\.\./g, '.');
  if (/^\s/.test(s) && !/^\s/.test(r)) r = ' ' + r;
  if (/\s$/.test(s) && !/\s$/.test(r)) r += ' ';
  if (keep.length) r = r.replace(/\u0001(\d+)\u0002/g, (_, i) => keep[+i]);
  cache.set(s, r); if (r !== s) outputs.add(r);
  return r;
}

const SKIP = 'script,style,textarea,.card-title,.comment-bubble p,.comment-bubble b,.my-comment p,.note,[data-noi18n]';
const ATTRS = ['placeholder', 'aria-label', 'title'];
function doText(n) {
  const v = n.nodeValue;
  if (!v || !HAS.test(v)) return;
  const p = n.parentElement;
  if (p && p.closest(SKIP)) return;
  const r = t(v);
  if (r !== v) n.nodeValue = r;
}
function doEl(el) {
  if (el.closest('[data-noi18n]')) return;
  for (const a of ATTRS) { const v = el.getAttribute(a); if (v && HAS.test(v)) { const r = t(v); if (r !== v) el.setAttribute(a, r); } }
}
function walk(root) {
  if (root.nodeType === 3) return doText(root);
  if (root.nodeType !== 1) return;
  if (root.closest && root.closest('script,style,textarea')) return;
  doEl(root);
  root.querySelectorAll('[placeholder],[aria-label],[title]').forEach(doEl);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n; while ((n = w.nextNode())) doText(n);
}

function startEnglish() {
  try { if (window.DOU_DATA) protect([].concat(DOU_DATA.cars.flatMap(c => [c.name, c.by, c.note]), DOU_DATA.comments.flatMap(c => [c.text, c.by]))); } catch {}
  walk(document.body);
  document.title = t(document.title);
  new MutationObserver(list => {
    for (const m of list) {
      if (m.type === 'characterData') doText(m.target);
      else if (m.type === 'attributes') doEl(m.target);
      else m.addedNodes.forEach(walk);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  const titleEl = document.querySelector('title');
  if (titleEl) new MutationObserver(() => { const r = t(document.title); if (r !== document.title) document.title = r; }).observe(titleEl, { childList: true, characterData: true, subtree: true });
  for (const fn of ['confirm', 'alert', 'prompt']) { const o = window[fn]; window[fn] = function (msg, ...rest) { return o.call(window, t(String(msg ?? '')), ...rest); }; }
  const C = CanvasRenderingContext2D.prototype;
  for (const fn of ['fillText', 'strokeText', 'measureText']) { const o = C[fn]; C[fn] = function (s, ...rest) { return o.call(this, typeof s === 'string' ? t(s) : s, ...rest); }; }
}

function setLang(l) { try { localStorage.setItem('dou.lang', JSON.stringify(l)); } catch {} location.reload(); }
function mountSwitch() {
  const btn = document.getElementById('langBtn'); if (!btn) return;
  btn.innerHTML = `<span class="${lang === 'zh' ? 'on' : ''}">中</span><span class="${lang === 'en' ? 'on' : ''}">EN</span>`;
  btn.setAttribute('aria-label', lang === 'en' ? 'Language: English — switch to Chinese' : '语言：中文 — 切换到英文');
  btn.title = lang === 'en' ? '切换到中文' : 'Switch to English';
  btn.onclick = () => setLang(lang === 'en' ? 'zh' : 'en');
}

window.DOU_I18N = { lang, t, protect, setLang };
mountSwitch();
if (lang === 'en') startEnglish();
})();
