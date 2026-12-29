(function () {
'use strict';
const DATA = window.DOU_DATA;
// Start from the newest list we have: the one saved on this device last time, or the snapshot shipped with the site.
let carsReady = false;
try { const c = JSON.parse(localStorage.getItem('dou.cars')); if (c && c.v === 1 && c.list.length && c.t > DATA.exportedAt) { DATA.cars = c.list; carsReady = true; window.DOU_I18N?.protect(c.list.flatMap(x => [x.name, x.by, x.note])); } } catch {}
const CARS = DATA.cars;
const BY_ID = new Map(CARS.map(c => [c.id, c]));
// Unmodified kits: one width is given, so front and rear track use the same number. Kept out of CARS (counts, ranks) but usable on the board.
const KITS = (window.DOU_KITS || []).map(k => ({ ...k, thumb: k.img || 'icon.png', cover: k.img || 'icon.png', len: k.len || null, ft: k.w, rt: k.w, kit: true, by: '心语', parts: [], comments: 0 }));
const addKits = () => KITS.forEach(k => BY_ID.set(k.id, k));
addKits();
let COMMENTS = DATA.comments.filter(c => BY_ID.has(c.car));
const CFG = window.DOU_CONFIG || {};
const sb = (window.supabase && CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY) ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { flowType: 'pkce' } }) : null;
let remote = false, isAdmin = false;
if (!sb) carsReady = true;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const store = {
  get(k, d) { try { const v = localStorage.getItem('dou.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('dou.' + k, JSON.stringify(v)); } catch {} }
};
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let saved = new Set(store.get('saved', []));
let liked = new Set(store.get('liked', []));
let compare = store.get('compare', []).filter(id => BY_ID.has(id));
let TOKEN = store.get('token', null) || (() => { const t = [...crypto.getRandomValues(new Uint8Array(20))].map(b => b.toString(16).padStart(2, '0')).join(''); store.set('token', t); return t; })();
let myComments = new Set(store.get('myComments', []));
let nickname = store.get('nick', '');
let myCars = new Set();
let goneCount = null; // Map(car_id → 「已经卖掉了」反馈数)；null = edit-sold.sql 还没运行，编辑和反馈入口都不显示
let weekTop = null; try { weekTop = JSON.parse(localStorage.getItem('dou.weekTop')); } catch {} // [{car_id, views}] for the current week, from Supabase
let profile = store.get('profile', null); // {public_id, nickname, avatar}
let wxLogged = store.get('wx', false);
let acct = store.get('acct', null); // {email} when signed in with an email account
const loggedIn = () => wxLogged || !!acct;
if (profile?.nickname && !nickname) nickname = profile.nickname;
const COLS = 'id,name,brand,model,scale,wide,wide_link,len,wb,ft,rt,cover,thumb,ratio,finished,scan,parts,note,by_name,by_id,avatar,views,base_likes,like_count,week,week_key,created_ms,status,for_sale,sale_url,sale_price,sale_ms,sale_kind';
const BRANDS = ['田宫', '青岛社', '长谷川', '富士美', '京商', '其他'];
const MODEL_RULES = [
  ['Supra', 'supra|supar|苏普拉|牛魔王|jza80|(^|[^a-z0-9])a[ -]?[89]0([^0-9]|$)'],
  ['GT-R', 'gt[ -]?r|skyline|斯凯莱茵|(^|[^a-z0-9])r3[2345]([^a-z0-9]|$)'],
  ['86/BRZ', 'gt[ -]?86|gr[ -]?86|brz|zn[68]|(^|[^a-z0-9])86([^a-z0-9]|$)'],
  ['Silvia', 'silvia|silva|小乔|西尔维娅|sil[ -]?80|sileighty|onevia|180[ -]?sx|240[ -]?sx|尼桑 ?180([^0-9]|$)|(^|[^a-z0-9])s1[345]([^a-z0-9]|$)'],
  ['RX-7', 'rx[ -]?7|fd3s|fc3s'], ['RX-8', 'rx[ -]?8'],
  ['Fairlady Z', 'fairlady|350[ -]?z|370[ -]?z|400[ -]?z|rz34|(^|[^a-z0-9])z3[234]([^a-z0-9]|$)'],
  ['BMW', 'bmw|宝马|(^|[^a-z0-9])m[234]([ -]?gt[34])?([^a-z0-9]|$)|(^|[^a-z0-9])[ef]9[0-2]([^0-9]|$)|f8[0-3]'],
  ['Mercedes-AMG', 'amg'],
  ['Lancer Evo', 'lancer|evolution|(^|[^a-z])evo([^a-z]|$)|蓝瑟'], ['Impreza', 'impreza|wrx|翼豹'], ['NSX', 'nsx'], ['MX-5', 'mx[ -]?5|miata|马自达小跑'], ['S2000', 's[ -]?2000'], ['Civic', 'civic|思域']];
// AE86 is checked first so "AE86" isn't caught by the 86/BRZ rule.
const MODEL_RULES_ORDERED = [['AE86', 'ae[ -]?86|豆腐店|trueno|levin'], ...MODEL_RULES];
const MODEL_NAMES = ['Silvia', 'Supra', 'GT-R', '86/BRZ', 'RX-7', 'RX-8', 'Fairlady Z', 'AE86', 'BMW', 'Mercedes-AMG', 'Lancer Evo', 'Impreza', 'NSX', 'MX-5', 'S2000', 'Civic', '其他'];
function inferModel(name) { for (const [m, re] of MODEL_RULES_ORDERED) if (new RegExp(re, 'i').test(name || '')) return m; return '其他'; }

/* ---------- icons ---------- */
const I = {
  undo: '<svg viewBox="0 0 24 24"><path d="M9 7L4 12l5 5M4 12h10a6 6 0 0 1 0 12" transform="translate(0 -3)"/></svg>',
  bookmark: '<svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4-6 4z"/></svg>',
  heart: '<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>',
  arrow: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
  left: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>',
  ruler: '<svg viewBox="0 0 24 24"><path d="M3 17L17 3l4 4L7 21H3z"/><path d="M13 7l2 2M10 10l2 2M7 13l2 2"/></svg>',
  compare: '<svg viewBox="0 0 24 24"><path d="M8 4v16M16 4v16M4 8h8M12 16h8"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>',
  sliders: '<svg viewBox="0 0 24 24"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>',
  expand: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  shrink: '<svg viewBox="0 0 24 24"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  fish: '<svg viewBox="0 0 24 24"><path d="M3 12c3-5 9-6.5 13-3l4-3v12l-4-3c-4 3.5-10 2-13-3z"/><circle cx="9" cy="11" r="1"/></svg>',
  tag: '<svg viewBox="0 0 24 24"><path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/></svg>'
};

/* ---------- helpers ---------- */
function toast(text) {
  const t = $('#toast'); t.textContent = text; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 1800);
}
const dim = v => v == null ? '—' : v;
const fmtPrice = v => (+v).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
const IN_WECHAT = /MicroMessenger/i.test(navigator.userAgent);
const SALE_RE = /^https?:\/\/([a-z0-9-]+\.)*(goofish\.com|taobao\.com|tb\.cn|xianyu\.com|tmall\.com)(:\d+)?([/?#]|$)/i;
// People paste Xianyu's whole share text (「【闲鱼】https://m.tb.cn/h.xxx?tk=… 点击链接直接打开」) — pull the link out of it.
function pickSaleUrl(text) {
  const all = String(text || '').match(/https?:\/\/[^\s"'<>，。、！）】]+/gi) || [];
  return all.find(u => SALE_RE.test(u)) || '';
}
// 宽体来源是自由文字（店名、分享口令…）：闲鱼/淘宝/天猫以外的网址一律隐藏，防止钓鱼链接混进来。
const WEB_ADDR = /(?:https?:\/\/|www\.)[^\s"'<>，。、！）】」]+|(?:[a-z0-9-]+\.)+(?:com|cn|net|org|top|xyz|vip|shop|site|cc|co|me|io|info|club|online|store|link|live|fun|icu|app|ltd|work|tk|ru|jp|hk)(?![a-z0-9])[^\s"'<>，。、！）】」]*/gi;
const safeWide = t => String(t || '').replace(WEB_ADDR, u => SALE_RE.test(/^https?:/i.test(u) ? u : 'https://' + u) ? u : '（外站链接已隐藏）');
CARS.forEach(c => { c.wideLink = safeWide(c.wideLink); });   // the bundled snapshot; live rows go through fromRow
// Ask the server where a link really leads: { ok: true, id } Xianyu item / { ok: false } something else / { ok: null } unknown.
const linkChecks = new Map();
function checkSaleLink(url) {
  const m = /^https:\/\/(?:[a-z0-9-]+\.)*goofish\.com\/[^?#]*item[^?#]*\?(?:[^#]*&)?id=(\d{6,20})(?:[&#]|$)/i.exec(url);
  if (m) return Promise.resolve({ ok: true, id: m[1] });
  if (!linkChecks.has(url)) {
    const C = window.DOU_CONFIG || {}, ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 10000);
    linkChecks.set(url, fetch(C.SUPABASE_URL + '/functions/v1/xianyu-link', { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json', apikey: C.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + C.FUNCTIONS_JWT }, body: JSON.stringify({ url }) })
      .then(r => r.json()).then(d => ({ ok: d.ok ?? null, id: /^\d{6,20}$/.test(d.id || '') ? d.id : '' })).catch(() => ({ ok: null, id: '' }))
      .then(d => { clearTimeout(t); if (d.ok === null) linkChecks.delete(url); return d; }));
  }
  return linkChecks.get(url);
}
const itemUrl = id => 'https://www.goofish.com/item?id=' + id;
// For a link someone is about to publish: returns the link to store, or '' when it is definitely not a Xianyu item.
async function vetSaleUrl(url) { const d = await checkSaleLink(url); return d.ok === false ? '' : d.ok && d.id ? itemUrl(d.id) : url; }
const NOT_ITEM = '这条链接打开后不是闲鱼商品，请在闲鱼商品页点「分享 → 复制链接」';
const saleCars = kind => CARS.filter(c => c.forSale && (!kind || (c.saleKind || 'sale') === kind));
// 在售 = selling this shell; 代工展示 = a build shown to take commissions. Same Xianyu link + optional price, different wording.
const KIND = {
  sale: { tag: '在售', pill: 'sale-pill', priceNone: '价格见闲鱼', line: '在闲鱼出售这款车壳', btn: '去闲鱼购买', edit: '修改在售信息', off: '已售出 / 下架', offAsk: '确定下架吗？详情页的闲鱼按钮会消失。', done: '已设为在售', priceLabel: '价格' },
  commission: { tag: '代工展示', pill: 'job-pill', priceNone: '代工价见闲鱼', line: '接这款车壳的代工，这台是 TA 做的展示作品', btn: '去闲鱼找 TA 代工', edit: '修改代工信息', off: '不接了 / 下架', offAsk: '确定下架吗？详情页的代工按钮会消失。', done: '已挂到代工专区', priceLabel: '代工参考价' } };
const kindOf = c => KIND[c.saleKind] || KIND.sale;
const brands = () => count(CARS, 'brand');
const models = () => count(CARS, 'model');
function count(list, key) {
  const m = new Map(); list.forEach(c => m.set(c[key], (m.get(c[key]) || 0) + 1));
  return [...m.entries()].sort((a, b) => (a[0] === '其他') - (b[0] === '其他') || b[1] - a[1]);
}
const likeCount = c => c.likes + (!remote && liked.has(c.id) ? 1 : 0);
function fmtDate(ms) { if (!ms) return ''; const d = new Date(ms); return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`; }
function ago(ms) {
  if (!ms) return ''; const s = (Date.now() - ms) / 1000;
  if (s < 3600) return Math.max(1, Math.round(s / 60)) + ' 分钟前';
  if (s < 86400) return Math.round(s / 3600) + ' 小时前';
  if (s < 86400 * 30) return Math.round(s / 86400) + ' 天前';
  return fmtDate(ms);
}
function img(src, alt, cls = '', now = false) {
  return `<img class="loading ${cls}" src="${esc(src)}" alt="${esc(alt)}" ${now ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" onload="this.classList.remove('loading')" onerror="this.classList.remove('loading')">`;
}
function featuredCar() {
  if (weekTop && weekTop.length) { const c = BY_ID.get(weekTop[0].car_id); if (c) { c.week = weekTop[0].views; return c; } }
  const wk = CARS.reduce((m, c) => c.weekKey > m ? c.weekKey : m, '');
  return [...CARS].filter(c => c.weekKey === wk).sort((a, b) => b.week - a.week)[0] || [...CARS].sort((a, b) => b.views - a.views)[0];
}


/* ---------- 我的车 vs 车壳：全站共用的一组尺寸（就是调车板上的轴距、前后轮距） ---------- */
const MINE = [['wheelbase', 'wb', '轴距', 80, 140], ['frontTrack', 'ft', '前轮距', 55, 105], ['rearTrack', 'rt', '后轮距', 55, 105]];
const START = { wheelbase: 106, frontTrack: 80, rearTrack: 80 };   // where the rulers rest before the visitor sets their own car
const FIT_OK = 1.5, FIT_NEAR = 4;                                  // mm; track is judged per side
const pick3 = o => ({ wheelbase: o.wheelbase, frontTrack: o.frontTrack, rearTrack: o.rearTrack });
const hasMine = () => !!store.get('mineSet', false) || !!gCar() || MINE.some(([k]) => board[k] !== DEFAULT_BOARD[k]);
const mine = () => hasMine() ? pick3(board) : null;
const mm1 = v => Math.round(v * 10) / 10;
function saveMine(m) {
  store.set('mineSet', true);
  MINE.forEach(([k]) => { board[k] = Math.max(CTL_BY[k][2], Math.min(CTL_BY[k][3], mm1(m[k]))); });
  saveBoard(); paintFits();
}
function fitOf(c, m = mine()) {
  if (!m) return null;
  if (!c.wb) return { g: 'na', score: 999 };
  const w = m.wheelbase - c.wb, f = c.ft ? (m.frontTrack - c.ft) / 2 : null, r = c.rt ? (m.rearTrack - c.rt) / 2 : null;
  const worst = Math.max(Math.abs(w), Math.abs(f || 0), Math.abs(r || 0));
  return { g: worst <= FIT_OK ? 'ok' : worst <= FIT_NEAR ? 'near' : 'far', w: mm1(w), f: f == null ? null : mm1(f), r: r == null ? null : mm1(r), score: Math.abs(w) * 1.2 + Math.abs(f ?? 1.5) + Math.abs(r ?? 1.5) };
}
const FIT_WORD = { ok: '对得上', near: '要微调', far: '差得多', na: '缺轴距，没法比' };
const wText = w => w === 0 ? '轴距一样' : `轴距${w > 0 ? '长' : '短'} ${Math.abs(w)}`;
const tText = (l, t) => t === 0 ? `${l}对正` : `${l}${t > 0 ? '凸' : '缩'} ${Math.abs(t)}`;
// The one or two differences that matter most, e.g. 「轴距短 2.5，后轮凸 3」
function fitWhy(f) {
  if (!f || f.g === 'na') return '';
  const parts = [[Math.abs(f.w), wText(f.w)], [Math.abs(f.f || 0), tText('前轮', f.f || 0)], [Math.abs(f.r || 0), tText('后轮', f.r || 0)]].filter(x => x[0] > FIT_OK).sort((a, b) => b[0] - a[0]);
  return parts.slice(0, 1).map(x => x[1]).join('，');
}
function fitInner(c) { const f = fitOf(c); if (!f) return ''; const why = fitWhy(f); return `<i></i><b>${FIT_WORD[f.g]}</b>${why ? `<span>${why}</span>` : ''}`; }
const fitTag = c => { const f = fitOf(c); return `<p class="fit${f ? ' g-' + f.g : ''}" data-fit="${esc(c.id)}"${f ? '' : ' hidden'}>${fitInner(c)}</p>`; };
function paintFits() {
  $$('[data-fit]').forEach(el => { const c = BY_ID.get(el.dataset.fit); if (!c) return; const f = fitOf(c); el.hidden = !f; el.className = 'fit' + (f ? ' g-' + f.g : ''); el.innerHTML = fitInner(c); });
}

/* A caliper-style ruler. The dots above the scale are real shells at that size; green ones fit the current car. */
let rulerBusy = 0;
function rulerHtml(m) {
  return MINE.map(([k, , l]) => `<div class="rl" data-rl="${k}"><button class="rl-val" type="button" title="点一下直接输入"><span>${l}</span><b>${m[k]}</b><small>mm</small></button><div class="rl-track" role="slider" tabindex="0" aria-label="${l}"><canvas></canvas><i></i></div></div>`).join('');
}
function bindRulers(box, m, onChange) {
  const PX = 7, STEP = .5, list = [];
  const redraw = () => list.forEach(x => x.draw());
  $$('.rl', box).forEach(row => {
    const [k, ck, label, lo0, hi0] = MINE.find(x => x[0] === row.dataset.rl), lo = Math.min(lo0, m[k]), hi = Math.max(hi0, m[k]);
    const tr = $('.rl-track', row), cv = $('canvas', tr), val = $('.rl-val', row); let pos = m[k], anim = 0;
    const clamp = v => Math.max(lo, Math.min(hi, v));
    const draw = () => {
      const w = tr.clientWidth, h = tr.clientHeight, d = devicePixelRatio || 1; if (!w) return;
      if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
      const ctx = cv.getContext('2d'); ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, w, h);
      const mid = w / 2, base = h - 21, X = v => mid + (v - pos) / STEP * PX;
      const bins = new Map();
      CARS.forEach(c => { if (!c[ck]) return; const b = Math.round(c[ck]); const x = X(b); if (x < -8 || x > w + 8) return; if (!bins.has(b)) bins.set(b, [0, 0]); const n = bins.get(b); n[fitOf(c, m).g === 'ok' ? 0 : 1]++; });
      const room = Math.max(1, Math.floor((base - 6) / 5));
      bins.forEach(([ok, no], b) => { const all = ok + no, k2 = all > room ? room / all : 1, g = ok ? Math.max(1, Math.round(ok * k2)) : 0, tot = Math.min(room, all);
        for (let i = 0; i < tot; i++) { ctx.fillStyle = i < g ? '#00ff66' : 'rgba(255,255,255,.26)'; ctx.beginPath(); ctx.arc(X(b), base - 5 - i * 5, 1.9, 0, 7); ctx.fill(); } });
      ctx.font = '500 10.5px ' + getComputedStyle(document.body).fontFamily; ctx.textAlign = 'center';
      for (let v = Math.max(lo, Math.ceil(pos - mid / PX * STEP)); v <= Math.min(hi, pos + mid / PX * STEP); v++) {
        const x = X(v), ten = v % 10 === 0, five = v % 5 === 0; ctx.fillStyle = `rgba(255,255,255,${ten ? .75 : five ? .5 : .28})`;
        ctx.fillRect(Math.round(x), base, 1, ten ? 9 : five ? 7 : 4); if (five) { ctx.fillStyle = `rgba(255,255,255,${ten ? .7 : .42})`; ctx.fillText(v, x, h - 1); }
      }
    };
    const set = (v, live) => { v = mm1(Math.round(clamp(v) / STEP) * STEP); tr.setAttribute('aria-valuenow', v); tr.setAttribute('aria-valuetext', v + ' mm'); if (v !== m[k]) { m[k] = v; if (!$('input', val)) $('b', val).textContent = v; redraw(); onChange(m, live); } else draw(); };
    const settle = () => { cancelAnimationFrame(anim); const go = () => { const d = m[k] - pos; if (Math.abs(d) < .02) { pos = m[k]; draw(); return; } pos += d * .3; draw(); anim = requestAnimationFrame(go); }; go(); };
    const finish = () => { rulerBusy = 0; settle(); onChange(m, false); };
    let x0 = 0, p0 = 0, lx = 0, lt = 0, vel = 0, drag = false, lock = false;
    tr.addEventListener('pointerdown', e => { if (e.button) return; cancelAnimationFrame(anim); drag = true; lock = false; rulerBusy = Date.now(); x0 = lx = e.clientX; p0 = pos; lt = performance.now(); vel = 0; });
    tr.addEventListener('pointermove', e => { if (!drag) return; if (!lock) { if (Math.abs(e.clientX - x0) < 8) return; lock = true; x0 = lx = e.clientX; lt = performance.now(); tr.setPointerCapture(e.pointerId); tr.classList.add('grab'); return; } const t = performance.now(); vel = vel * .6 + (e.clientX - lx) / Math.max(1, t - lt) * .4; lx = e.clientX; lt = t; pos = clamp(p0 - (e.clientX - x0) / PX * STEP); set(pos, true); });
    const up = () => { if (!drag) return; drag = false; tr.classList.remove('grab'); if (performance.now() - lt > 80) vel = 0; if (Math.abs(vel) < .15 || reduceMotion) return finish();
      let v = vel * 16; const fling = () => { v *= .92; pos = clamp(pos - v / PX * STEP); set(pos, true); if (Math.abs(v) > .4) anim = requestAnimationFrame(fling); else finish(); }; fling(); };
    tr.addEventListener('pointerup', up); tr.addEventListener('pointercancel', up);
    tr.addEventListener('keydown', e => { const n = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[e.key]; if (!n) return; e.preventDefault(); set(m[k] + n * STEP, false); settle(); });
    tr.addEventListener('wheel', e => { if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return; e.preventDefault(); cancelAnimationFrame(anim); pos = clamp(pos + e.deltaX / 30); set(pos, true); clearTimeout(tr._t); tr._t = setTimeout(finish, 140); }, { passive: false });
    val.addEventListener('click', () => { if ($('input', val)) return; const b = $('b', val); b.innerHTML = `<input inputmode="decimal" value="${m[k]}" aria-label="${label}">`; const i = $('input', b); i.focus(); i.select();
      const done = () => { const v = parseFloat(String(i.value).replace(',', '.')); b.textContent = m[k]; if (isFinite(v)) { set(v, false); settle(); } b.textContent = m[k]; };
      i.onblur = done; i.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') i.blur(); }; });
    set(m[k]); list.push({ draw });
  });
  redraw();
  const ro = new ResizeObserver(redraw); ro.observe(box);
}
function mineDialog(done) {
  const m = mine() || { ...START }, el = document.createElement('div'); el.className = 'cal auth';
  el.innerHTML = `<div class="login-card mine-card" role="dialog" aria-modal="true" aria-label="我的车"><h2>我的车有多大</h2><p class="muted">轴距量前后轴心，轮距量左右轮胎外侧。拖尺子，或点数字直接输入。</p>
    <div class="finder">${rulerHtml(m)}</div><div class="login-btns"><button type="button" class="btn secondary" data-no>取消</button><button type="button" class="btn primary" data-yes>用这组尺寸</button></div></div>`;
  document.body.appendChild(el); bindRulers($('.finder', el), m, () => {});
  const close = () => { el.remove(); removeEventListener('keydown', key, true); }, key = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  addEventListener('keydown', key, true);
  el.onclick = e => { if (e.target === el || e.target.closest('[data-no]')) close(); else if (e.target.closest('[data-yes]')) { close(); saveMine(m); toast('记住了，全站都按这组尺寸比'); done?.(); } };
}
/* first screen: drag to your car's size, the shells that fit line up below */
function bindFinder() {
  const box = $('#finder'); if (!box) return;
  const m = mine() || { ...START }; let touched = false, t = 0, last = 0;
  const strip = $('#fitStrip'), els = new Map();
  const paint = () => {
    last = performance.now();
    const all = CARS.map(c => [fitOf(c, m), c]).filter(x => x[0].g !== 'na').sort((a, b) => a[0].score - b[0].score);
    const ok = all.filter(x => x[0].g === 'ok'), near = all.filter(x => x[0].g === 'near');
    $('#fitCount').innerHTML = `<b>${ok.length}</b> 款对得上<span>${near.length} 款要微调</span>`;
    const go = $('#fitGo'); go.textContent = ok.length ? `看这 ${ok.length} 款` : '看最接近的'; go.href = ok.length ? '#/library?fit=1' : '#/library?sort=fit';
    const show = [...ok, ...near, ...all.filter(x => x[0].g === 'far')].slice(0, 12), ids = new Set(show.map(x => x[1].id));
    const was = new Map([...els].map(([id, e]) => [id, e.offsetLeft]));
    els.forEach((e, id) => { if (!ids.has(id)) { e.remove(); els.delete(id); } });
    show.forEach(([f, c]) => {
      let e = els.get(c.id); const fresh = !e;
      if (fresh) { e = document.createElement('a'); e.href = '#/car/' + c.id; e.dataset.car = c.id; e.className = 'fs-item'; e.draggable = false; e.innerHTML = `<span class="card-img">${img(c.thumb, '')}</span><b>${esc(c.name)}</b><em></em>`; els.set(c.id, e); }
      e.dataset.g = f.g; $('em', e).textContent = f.g === 'ok' ? '对得上' : fitWhy(f);
      strip.appendChild(e);
    });
    if (!reduceMotion) els.forEach((e, id) => { const a = was.get(id), b = e.offsetLeft; if (a == null) { if (was.size) e.animate([{ opacity: 0, transform: 'scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'ease-out' }); } else if (a !== b) e.animate([{ transform: `translateX(${a - b}px)` }, { transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.32,.72,0,1)' }); });
  };
  bindRulers(box, m, (_, live) => {
    touched = true; clearTimeout(t); box.classList.add('used'); if (strip.scrollLeft) strip.scrollLeft = 0;
    if (performance.now() - last > 110) paint(); else t = setTimeout(paint, 110);
    if (!live) { clearTimeout(bindFinder.s); bindFinder.s = setTimeout(() => { if (touched) saveMine(m); }, 200); }
  });
  $('#fitGo').addEventListener('click', () => { clearTimeout(bindFinder.s); saveMine(m); });
  paint(); bindShelf(strip);
}

/* ---------- card ---------- */
const sub = c => { const s = [c.brand, c.model].filter(v => v !== '其他'); return s.length ? s.map(esc).join(' · ') : '其他'; };
function card(c, i = 0) {
  return `<article class="card" data-car="${esc(c.id)}" style="--i:${Math.min(i, 16)}" tabindex="0" aria-label="${esc(c.name)}">
    <div class="card-img">${img(c.thumb, c.name, '', i < 4)}
      <div class="card-tags">${c.forSale ? `<span class="pill ${kindOf(c).pill}">${kindOf(c).tag}${c.salePrice != null ? ' ¥' + fmtPrice(c.salePrice) : ''}</span>` : ''}${c.wide ? '<span class="pill glass">宽体</span>' : ''}</div>
      <button class="save-btn ${saved.has(c.id) ? 'on' : ''}" data-save="${esc(c.id)}" aria-label="${saved.has(c.id) ? '取消收藏' : '收藏'}">${I.bookmark}</button>
    </div>
    <div class="card-body">
      <span class="card-sub">${sub(c)}</span>
      <h3 class="card-title">${esc(c.name)}</h3>
      <div class="card-dims"><div><b>${dim(c.wb)}</b><span>轴距</span></div><div><b>${dim(c.ft)}</b><span>前轮距</span></div><div><b>${dim(c.rt)}</b><span>后轮距</span></div></div>
      ${fitTag(c)}
      <div class="card-meta"><span class="by">@${esc(c.by)}</span><span class="likes">${I.heart}${likeCount(c)}</span></div>
    </div>
  </article>`;
}
function shelf(id, title, sub, inner, link) {
  return `<section class="section reveal"><div class="wrap">
    <div class="section-head shelf-head"><div><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div>
      <div class="shelf-btns">${link ? `<a class="btn ghost" href="${link}">全部</a>` : ''}<button class="round" data-shelf="${id}" data-dir="-1" aria-label="向左">${I.left}</button><button class="round" data-shelf="${id}" data-dir="1" aria-label="向右">${I.arrow}</button></div></div>
    <div class="shelf" id="${id}">${inner}</div></div></section>`;
}

/* ---------- pages ---------- */
function splitChars(text, cls, delay) {
  if (window.DOU_I18N?.lang === 'en') { // animate word by word in English
    const words = DOU_I18N.t(text).trim().split(/\s+/);
    return `<span class="h2-line ${cls}">${words.map((w, i) => `<span class="ch" style="--d:${(delay + i) * 90}ms">${esc(w)}</span>`).join(' ')}</span>`;
  }
  return `<span class="h2-line ${cls}">${[...text].map((ch, i) => `<span class="ch" style="--d:${(delay + i) * 55}ms">${esc(ch)}</span>`).join('')}</span>`;
}
function heroWall() {
  const pool = [...CARS].filter(c => c.thumb).sort((a, b) => b.views - a.views).slice(0, 36);
  const rows = [0, 1, 2].map(r => pool.filter((_, i) => i % 3 === r));
  return rows.map((row, r) => `<div class="h2-row" style="--dur:${70 + r * 18}s;--dir:${r % 2 ? 'reverse' : 'normal'}">${[...row, ...row].map((c, i) => `<img src="${esc(c.thumb)}" alt="" ${i < row.length ? '' : 'aria-hidden="true"'} loading="${r === 1 && i < 6 ? 'eager' : 'lazy'}" decoding="async">`).join('')}</div>`).join('');
}
let heroCleanup = null;
function heroFx() {
  heroCleanup?.();
  const hero = $('#hero2'); if (!hero) return;
  const wall = $('#h2wall');
  requestAnimationFrame(() => hero.classList.add('ready'));
  if (reduceMotion) return;
  let raf = 0, alive = true;
  const tick = () => {
    if (!alive) return;
    const p = Math.min(1, Math.max(0, scrollY / (hero.offsetHeight * .9)));
    wall.style.transform = `translate3d(0, ${p * -60}px, 0) rotateX(${26 - p * 14}deg) rotateZ(-9deg) scale(${1.32 - p * .12})`;
    if (visible) raf = requestAnimationFrame(tick);
  };
  // only spend frames while the hero is on screen; pause the photo-wall marquee too
  let visible = true;
  const io = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting; hero.classList.toggle('offscreen', !visible);
    cancelAnimationFrame(raf); if (visible && alive) raf = requestAnimationFrame(tick);
  });
  io.observe(hero);
  raf = requestAnimationFrame(tick);
  heroCleanup = () => { alive = false; cancelAnimationFrame(raf); io.disconnect(); heroCleanup = null; };
}
function home() {
  const f = featuredCar();
  const contributors = new Set(CARS.map(c => c.byId || c.by)).size;
  const latest = CARS.slice(0, 12);
  const onSale = saleCars().sort((a, b) => b.saleMs - a.saleMs).slice(0, 12);
  const modelTiles = models().map(([m, n]) => {
    const cover = CARS.find(c => c.model === m);
    return `<a class="model-tile" href="#/library?model=${encodeURIComponent(m)}">${img(cover.thumb, '')}<b>${esc(m)}</b><span>${n} 款车壳</span></a>`;
  }).join('');
  app.innerHTML = `
  <section class="hero3" id="hero2" aria-label="找对得上的车壳">
    <div class="h2-wall" id="h2wall" aria-hidden="true">${heroWall()}</div><div class="h3-shade" aria-hidden="true"></div>
    <div class="wrap h3-grid">
      <div class="h3-copy"><h1>这个壳，<br>能上我的车吗？</h1>
        <p>把尺子拖到你车的尺寸，对得上的壳马上排出来。</p></div>
      <div class="finder" id="finder">${rulerHtml(mine() || START)}</div>
      <div class="h3-out"><div class="h3-line"><p id="fitCount" aria-live="polite"></p><a class="btn primary" id="fitGo" href="#/library?fit=1">看车壳</a></div>
        <div class="shelf fit-strip" id="fitStrip"></div></div>
    </div>
  </section>
  <section class="wrap"><p class="stats-line">${contributors} 位车友用卡尺量了 ${CARS.length} 款车壳。<span id="visitStrip"${siteStats ? '' : ' hidden'}>${visitHTML()}</span></p></section>
  <section class="section reveal"><div class="wrap">
    <div class="section-head"><div><h2>本周精选</h2><p>这周被看得最多的一款。</p></div></div>
    <a class="featured" href="#/car/${esc(f.id)}" id="featured">
      <img src="${esc(innerWidth > 700 ? f.cover : f.thumb)}" alt="${esc(f.name)}" loading="lazy" decoding="async">
      <div class="featured-copy">
        <div><span class="wk">本周 ${f.week || f.views} 次浏览</span><h3>${esc(f.name)}</h3><p class="muted">${esc(f.brand)} · ${esc(f.model)} · @${esc(f.by)}</p></div>
        <div class="featured-specs"><div><b>${dim(f.wb)}</b><span>轴距 mm</span></div><div><b>${dim(f.ft)}</b><span>前轮距</span></div><div><b>${dim(f.rt)}</b><span>后轮距</span></div>${fitTag(f)}</div>
      </div>
    </a>
  </div></section>
  ${shelf('s-latest', '最近收录', '车友刚量完传上来的。', latest.map(card).join(''), '#/library')}
  ${shelf('s-models', '按车型找', '', modelTiles)}
  ${onSale.length ? shelf('s-sale', '在售与代工', '车友挂在闲鱼上的壳和代工作品。', onSale.map(card).join(''), '#/sale')
    : `<section class="section reveal"><div class="wrap"><div class="section-head"><div><h2>在售与代工</h2><p>车友挂在闲鱼上的壳和代工作品。</p></div></div>
      <a class="sale-cta" href="#/sale"><span class="pill sale-pill">在售</span><div><b>有壳想出，或者接代工？挂到这里。</b><span>投稿时打开「挂到闲鱼」贴上闲鱼链接，或在自己车壳的详情页点「挂到闲鱼」。</span></div><i>${I.arrow}</i></a></div></section>`}
  <section class="wrap"><div class="cta-band reveal">
    <div><h2>平板放桌上，<br>就是调车台</h2><p>拿尺子校准一次，屏幕按真实毫米画出车轮和车壳轮眉。前束、外倾差多少，摆上去对着看就知道。</p><div class="cta-btns"><a class="btn primary" href="#/setup">打开调车板</a><a class="btn ghost" href="#/setup?tab=trial">车不好开？找原因</a></div></div>
    ${miniBoard()}
  </div></section>`;
  bindFinder(); bindShelves(); parallax(); heroFx();
}

function miniBoard() {
  return `<svg class="mini-board" viewBox="0 0 200 240" aria-hidden="true">
    <defs><pattern id="g" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" stroke="#13251d" stroke-width=".6"/></pattern></defs>
    <rect width="200" height="240" rx="16" fill="#080b0a"/><rect width="200" height="240" rx="16" fill="url(#g)"/>
    <path d="M100 10V230M10 120H190" stroke="#00ff66" stroke-dasharray="4 4" stroke-width=".8"/>
    <g stroke="#00ff66" stroke-width="1.6"><path d="M62 70H138M60 170H140"/></g>
    <g stroke="#fff" stroke-width="1.6" fill="none"><rect x="56" y="58" width="10" height="24" rx="2" transform="rotate(-6 61 70)"/><rect x="134" y="58" width="10" height="24" rx="2" transform="rotate(6 139 70)"/><rect x="55" y="158" width="10" height="24" rx="2"/><rect x="135" y="158" width="10" height="24" rx="2"/></g>
    <text x="100" y="60" fill="#c8ffd9" font-size="7" text-anchor="middle">前轮距 76 mm</text><text x="106" y="116" fill="#c8ffd9" font-size="7">轴距 98 mm</text>
  </svg>`;
}

function parseQuery() {
  const q = (location.hash.split('?')[1] || '');
  return Object.fromEntries(new URLSearchParams(q));
}
let lib = null;
/* ---------- unmodified kits ---------- */
let kitF = { brand: '全部', sort: 'def' };
function kitsPage() {
  const bs = count(KITS, 'brand');
  app.innerHTML = `${libTabs('kits')}<section class="wrap kits"><h1 class="sr-only">原厂板件</h1>
    <p class="kits-lead">没改过的 1/24 板件，宽和轴距都在这。数据由 <b>心语</b> 提供。</p>
    <div class="kits-bar"><div class="chips" id="kitBrands">${[['全部', KITS.length], ...bs].map(([b]) => `<button type="button" class="chip${kitF.brand === b ? ' on' : ''}" aria-pressed="${kitF.brand === b}" data-kb="${esc(b)}">${esc(b)}</button>`).join('')}</div>
    <label class="sort-pick"><span class="sr-only">排序</span><select id="kitSort">${[['def', '按品牌'], ['fit', '最接近我的车'], ['wb', '轴距从短到长'], ['w', '从窄到宽']].map(([k, l]) => `<option value="${k}"${kitF.sort === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>
    <div class="grid kit-grid" id="kitGrid"></div>
    <p class="kits-note">宽是单一数值，和你的车比的时候，前后轮距都按它算。同一款车厂家会出好几个版本，你手上的盒子可能和图不一样。下刀之前，拿卡尺再量一次。</p></section>`;
  const paint = () => {
    let l = KITS.filter(k => kitF.brand === '全部' || k.brand === kitF.brand);
    if (kitF.sort === 'fit' && hasMine()) l = l.map(k => [fitOf(k).score, k]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    if (kitF.sort === 'wb' || kitF.sort === 'w') l = [...l].sort((a, b) => (a[kitF.sort] ?? 999) - (b[kitF.sort] ?? 999));
    $('#kitGrid').innerHTML = l.map((k, i) => kitCard(k, i)).join('');
  };
  $('#kitBrands').onclick = e => { const b = e.target.closest('[data-kb]'); if (!b) return; kitF.brand = b.dataset.kb; $$('#kitBrands .chip').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); }); paint(); };
  $('#kitSort').onchange = e => { const v = e.target.value; if (v === 'fit' && !hasMine()) { e.target.value = kitF.sort; return mineDialog(() => { kitF.sort = 'fit'; kitsPage(); }); } kitF.sort = v; paint(); };
  paint();
}
function kitCard(k, i = 0) {
  return `<article class="card kit" data-car="${esc(k.id)}" tabindex="0" aria-label="${esc(k.name)}"><div class="card-img kit-box${k.img ? '' : ' none'}">${k.img ? img(k.img, k.name + ' 盒子', '', i < 4) : '<span>盒图待补</span>'}</div>
    <div class="card-body"><span class="card-sub">${esc(k.brand)}${k.no ? ' ' + esc(k.no) : ''}</span><h3 class="card-title kit-name">${esc(k.name)}</h3>
      <div class="card-dims two"><div><b>${dim(k.wb)}</b><span>轴距</span></div><div><b>${dim(k.w)}</b><span>宽</span></div></div>
      ${fitTag(k)}</div></article>`;
}
function kitDetail(k) {
  const en = window.DOU_I18N?.lang === 'en', same = k.model && CARS.filter(c => c.model === k.model).length, near = similarCars({ ...k, wide: false }, 10);
  return `<div class="d-hero"><div class="d-gallery kit-hero" id="gallery"><figure ${k.img ? 'data-lb="0"' : 'class="none"'}>${k.img ? `<img src="${esc(k.img)}" alt="${esc(k.name)} 盒子">` : '<span>盒图待补</span>'}</figure></div></div>
    <div class="d-content">
      <div class="d-title"><div><h2 class="kit-name">${esc(k.name)}</h2><p class="d-kind">${esc(k.brand)}${k.no ? ' ' + esc(k.no) : ''}，原厂板件</p></div>
        <div class="d-actions"><button class="btn secondary ic" data-share="${esc(k.id)}">${I.share}<span>分享</span></button><button class="btn primary" data-board="${esc(k.id)}">叠到调车板</button></div></div>
      <div class="d-specs">${[['轴距', k.wb], ['宽', k.w], ['成品长', k.len]].filter(x => x[1]).map(([l, v]) => `<div><b>${v}<small>mm</small></b><span>${l}</span></div>`).join('')}</div>
      ${k.note ? `<p class="kit-warn">${esc(k.note)}</p>` : ''}
      ${k.intro ? `<div class="panel kit-intro"><h3>官方简介</h3><p data-noi18n>${esc(en ? k.introEn : k.intro)}</p><a class="link-btn" href="${esc(k.url)}" target="_blank" rel="noopener">看厂家原文 ↗</a></div>` : ''}
      <div id="fitPanel">${fitPanel(k)}</div>
      <p class="kits-note">轴距和宽由 <b>心语</b> 提供，成品长来自厂家。和你的车比时，前后轮距都按这个宽算。下刀之前，拿卡尺再量一次。</p>
      ${same ? `<a class="btn secondary kit-same" href="#/library?model=${encodeURIComponent(k.model)}">看 ${same} 款车友做好的同款车</a>` : ''}
      ${near.length ? `<div class="d-section sim-section"><div class="sim-head"><h3>尺寸接近的车壳</h3></div><div class="shelf related sim-shelf" id="simShelf" style="padding-left:0;margin-left:0">${near.map(x => simCard(k, x)).join('')}</div></div>` : ''}
    </div>`;
}
const LIB_TABS = [['library', '车壳库'], ['kits', '原厂板件'], ['rank', '点赞榜'], ['sale', '在售'], ['saved', '收藏']];
const libTabs = on => `<nav class="wrap lib-tabs" aria-label="车壳库分栏">${LIB_TABS.map(([k, l]) => `<a href="#/${k}"${k === on ? ' class="on" aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`;
function library() {
  const q = parseQuery();
  lib = { q: q.q || '', brand: q.brand || '全部', model: q.model || '全部', sort: q.sort || (q.fit === '1' ? 'fit' : 'time'), fit: q.fit === '1' && hasMine(), wide: q.wide === '1', sale: q.sale === '1', job: q.job === '1', ranges: {}, showRanges: false };
  const brandList = [['全部', CARS.length], ...brands()];
  const SORTS = [['time', '最新'], ['fit', '最接近我的车'], ['views', '看得最多'], ['likes', '赞最多'], ['wb', '轴距从短到长']];
  app.innerHTML = `${libTabs('library')}
  <div class="toolbar"><div class="wrap">
    <div class="toolbar-row">
      <label class="search">${I.search}<input id="libSearch" type="search" placeholder="搜索名称、品牌或上传者" value="${esc(lib.q)}" aria-label="搜索车壳"></label>
      <button class="filter-btn" id="rangeBtn" aria-expanded="false" aria-controls="ranges">${I.sliders} 筛选<b hidden></b></button>
    </div>
    <div class="chips" id="modelChips"><button class="chip chip-fit" data-fitme="1">对得上我的车</button>${[['全部', CARS.length], ...models()].map(([m]) => `<button class="chip" data-model="${esc(m)}">${m === '全部' ? '全部车型' : esc(m)}</button>`).join('')}</div>
    <div class="ranges" id="ranges" hidden>
      <div class="r-block"><h3>品牌</h3><div class="chips wrap-chips" id="brandChips">${brandList.map(([b, n]) => `<button class="chip" data-brand="${esc(b)}">${esc(b)}<small>${n}</small></button>`).join('')}</div></div>
      <div class="r-block"><h3>只看</h3><div class="chips wrap-chips" id="onlyChips"><button class="chip" data-wide="1">宽体</button><button class="chip" data-sale="1">在售</button><button class="chip" data-job="1">代工</button></div></div>
      <div class="r-size">${[['wb', '轴距'], ['ft', '前轮距'], ['rt', '后轮距']].map(([k, l]) => `<label>${l}<span class="pair"><input inputmode="decimal" data-range="${k}Min" placeholder="最小" aria-label="${l}最小"><span class="muted">到</span><input inputmode="decimal" data-range="${k}Max" placeholder="最大" aria-label="${l}最大"></span></label>`).join('')}</div>
    </div>
  </div></div>
  <section class="wrap"><h1 class="sr-only">车壳库</h1><div class="result-line"><span><span id="resultCount"></span><button id="clearAll" hidden>清除条件</button></span><label class="sort-pick"><span class="sr-only">排序</span><select id="sortSel">${SORTS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label></div><div class="mine-line" id="mineLine"></div><div class="grid" id="grid"></div></section>`;
  const search = $('#libSearch');
  let t; search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { lib.q = search.value.trim(); renderGrid(); }, 120); });
  const needMine = go => hasMine() ? go() : mineDialog(go);
  $('#sortSel').addEventListener('change', e => { const v = e.target.value; if (v === 'fit' && !hasMine()) { e.target.value = lib.sort; return needMine(() => { lib.sort = 'fit'; renderGrid(); }); } lib.sort = v; renderGrid(); });
  $('#ranges').addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    if (b.dataset.wide) lib.wide = !lib.wide; else if (b.dataset.sale) lib.sale = !lib.sale; else if (b.dataset.job) lib.job = !lib.job; else lib.brand = b.dataset.brand;
    renderGrid();
  });
  $('#modelChips').addEventListener('click', e => { const b = e.target.closest('.chip'); if (!b) return; if (b.dataset.fitme) return needMine(() => { lib.fit = !lib.fit; if (lib.fit) lib.sort = 'fit'; renderGrid(); }); lib.model = b.dataset.model; renderGrid(); });
  $('#rangeBtn').addEventListener('click', () => { lib.showRanges = !lib.showRanges; $('#ranges').hidden = !lib.showRanges; $('#rangeBtn').setAttribute('aria-expanded', lib.showRanges); });
  $('#mineLine').addEventListener('click', e => { if (e.target.closest('button')) mineDialog(() => renderGrid()); });
  $('#ranges').addEventListener('input', e => { const k = e.target.dataset.range; if (!k) return; const v = parseFloat(e.target.value); if (isFinite(v)) lib.ranges[k] = v; else delete lib.ranges[k]; renderGrid(); });
  $('#clearAll').addEventListener('click', () => { Object.assign(lib, { q: '', brand: '全部', model: '全部', fit: false, wide: false, sale: false, job: false, ranges: {} }); search.value = ''; $$('#ranges input').forEach(i => i.value = ''); renderGrid(); });
  renderGrid(true);
}
function filterCars(f) {
  const q = f.q.toLowerCase();
  let list = CARS.filter(c => (f.brand === '全部' || c.brand === f.brand) && (f.model === '全部' || c.model === f.model) && (!f.fit || fitOf(c)?.g === 'ok') && (!f.wide || c.wide) && (!f.sale || (c.forSale && c.saleKind !== 'commission')) && (!f.job || (c.forSale && c.saleKind === 'commission')) &&
    (!q || [c.name, c.brand, c.model, c.by, c.note].join(' ').toLowerCase().includes(q)));
  for (const [k, v] of Object.entries(f.ranges)) {
    const key = k.slice(0, 2), max = k.endsWith('Max');
    list = list.filter(c => c[key] != null && (max ? c[key] <= v : c[key] >= v));
  }
  const m = mine(), s = { fit: (a, b) => m ? fitOf(a, m).score - fitOf(b, m).score : b.time - a.time, time: (a, b) => b.time - a.time, views: (a, b) => b.views - a.views, likes: (a, b) => likeCount(b) - likeCount(a), wb: (a, b) => (a.wb ?? 999) - (b.wb ?? 999) }[f.sort];
  return list.sort(s || ((a, b) => b.time - a.time));
}
const BATCH = 24;
let gridList = [], gridShown = 0, gridIO = null;
const skeleton = () => Array.from({ length: 6 }, () => '<div class="card skel" aria-hidden="true"><div class="card-img"></div><div class="card-body"><i></i><i></i><i></i></div></div>').join('');
function growGrid() {
  const g = $('#grid'), m = $('#gridMore'); if (!g || !m || gridShown >= gridList.length) return;
  g.insertAdjacentHTML('beforeend', gridList.slice(gridShown, gridShown + BATCH).map((c, i) => card(c, gridShown + i)).join('')); gridShown += BATCH;
  gridIO.unobserve(m); if (gridShown < gridList.length) gridIO.observe(m);
}
function fillGrid(list, keep) {
  gridList = list; gridShown = keep ? Math.max(BATCH, gridShown) : BATCH;
  let m = $('#gridMore'); if (!m) { m = document.createElement('div'); m.id = 'gridMore'; m.style.height = '1px'; $('#grid').after(m); }
  gridIO?.disconnect(); gridIO = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) growGrid(); }, { rootMargin: '1400px 0px' });
  if (gridShown < list.length) gridIO.observe(m);
  return list.slice(0, gridShown).map((c, i) => card(c, i)).join('');
}
function renderGrid(first, keep) {
  if (!carsReady) { $('#grid').innerHTML = skeleton(); $('#resultCount').textContent = '正在取最新的车壳'; clearTimeout(renderGrid.t); renderGrid.t = setTimeout(() => { if (!carsReady) { carsReady = true; if ($('#grid')) renderGrid(true); } }, 3000); return; }
  const list = filterCars(lib);
  $('#sortSel').value = lib.sort;
  $$('#ranges .chip').forEach(b => { const on = b.dataset.wide ? lib.wide : b.dataset.sale ? lib.sale : b.dataset.job ? lib.job : b.dataset.brand === lib.brand; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  $$('#modelChips .chip').forEach(b => { const on = b.dataset.fitme ? lib.fit : b.dataset.model === lib.model; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  const nHidden = (lib.brand !== '全部') + lib.wide + lib.sale + lib.job + Object.keys(lib.ranges).length;
  const active = lib.q || lib.model !== '全部' || lib.fit || nHidden, m = mine();
  const nb = $('#rangeBtn b'); nb.hidden = !nHidden; nb.textContent = nHidden; $('#rangeBtn').classList.toggle('on', nHidden > 0);
  $('#mineLine').innerHTML = m ? `<span>我的车：轴距 <b>${m.wheelbase}</b>，前 <b>${m.frontTrack}</b>，后 <b>${m.rearTrack}</b></span><button type="button">改尺寸</button>` : `<span>填你车的尺寸，看每款合不合</span><button type="button">填尺寸</button>`;
  $('#clearAll').hidden = !active;
  $('#resultCount').textContent = active ? `找到 ${list.length} 款` : `全部 ${list.length} 款`;
  $('#grid').innerHTML = list.length ? fillGrid(list, keep) : `<div class="empty" style="grid-column:1/-1">${lib.fit ? '<b>没有完全对得上的。</b>底盘轴距能调几毫米的话，看看最接近的。<br><br><button class="btn primary" id="nearGo">看最接近的</button>' : '<b>没有找到匹配的车壳。</b>换个关键词，或者放宽尺寸范围试试。'}</div>`;
  if ($('#nearGo')) $('#nearGo').onclick = () => { lib.fit = false; lib.sort = 'fit'; renderGrid(); };
  const params = new URLSearchParams();
  if (lib.q) params.set('q', lib.q); if (lib.brand !== '全部') params.set('brand', lib.brand); if (lib.model !== '全部') params.set('model', lib.model);
  if (lib.fit) params.set('fit', '1'); if (lib.sort !== 'time' && !(lib.fit && lib.sort === 'fit')) params.set('sort', lib.sort); if (lib.wide) params.set('wide', '1'); if (lib.sale) params.set('sale', '1'); if (lib.job) params.set('job', '1');
  const h = '#/library' + (params.toString() ? '?' + params : '');
  if (!first && location.hash !== h) { history.replaceState(null, '', h); lastPage = h; currentPage = h; }
}
function moveSeg(seg) {
  if (!seg) return; const on = $('button.on', seg), pill = $('i', seg);
  if (!on) return; pill.style.left = on.offsetLeft + 'px'; pill.style.width = on.offsetWidth + 'px';
}

let rankTab = 'likes';
function rank() {
  const weekly = rankTab === 'week';
  let list;
  if (weekly) {
    const src = weekTop && weekTop.length ? weekTop.map(w => ({ c: BY_ID.get(w.car_id), v: w.views })) : (() => { const wk = CARS.reduce((m, c) => c.weekKey > m ? c.weekKey : m, ''); return CARS.filter(c => c.weekKey === wk && c.week > 0).map(c => ({ c, v: c.week })); })();
    list = src.filter(x => x.c).sort((a, b) => b.v - a.v);
  } else list = [...CARS].sort((a, b) => likeCount(b) - likeCount(a) || b.views - a.views).map(c => ({ c, v: likeCount(c) }));
  const top = list.slice(0, 3);
  const val = v => weekly ? `<svg viewBox="0 0 24 24" class="eye"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>${v}` : `${I.heart}${v}`;
  app.innerHTML = `
  ${libTabs('rank')}<section class="wrap sub-head"><h1 class="sr-only">点赞榜</h1><p>${weekly ? '这周被看得最多的车壳，每周一零点重新算。' : '车友点赞最多的车壳。'}</p>
    <div class="seg" id="rankSeg"><i></i><button data-r="likes">点赞总榜</button><button data-r="week">本周浏览</button></div></section>
  <section class="wrap">
    ${list.length ? `<div class="podium">${top.map((x, i) => `<div class="p${i + 1} reveal" style="position:relative"><span class="medal">${i + 1}</span>${card(x.c)}</div>`).join('')}</div>
    <div class="rank-list reveal">${list.slice(3, 50).map((x, i) => `<div class="rank-row" data-car="${esc(x.c.id)}"><span class="n">${i + 4}</span>${img(x.c.thumb, '')}<div><h4>${esc(x.c.name)}</h4><p>${esc(x.c.brand)} · ${esc(x.c.model)} · @${esc(x.c.by)}</p></div><span class="v">${val(x.v)}</span></div>`).join('')}</div>`
    : `<div class="empty"><b>这周还没有浏览记录。</b>去车壳库逛逛，第一位就是你看的那款。</div>`}
  </section>`;
  $$('#rankSeg button').forEach(b => b.classList.toggle('on', b.dataset.r === rankTab)); moveSeg($('#rankSeg'));
  $('#rankSeg').onclick = e => { const b = e.target.closest('[data-r]'); if (b && b.dataset.r !== rankTab) { rankTab = b.dataset.r; rank(); reveal(); } };
}
let saleSort = 'time';
function salePage() {
  const tab = parseQuery().tab === 'commission' ? 'commission' : 'sale', K = KIND[tab];
  const all = saleCars(tab), nSale = saleCars('sale').length, nJob = saleCars('commission').length;
  const sorters = { time: (a, b) => b.saleMs - a.saleMs || b.time - a.time, low: (a, b) => (a.salePrice ?? 1e9) - (b.salePrice ?? 1e9), high: (a, b) => (b.salePrice ?? -1) - (a.salePrice ?? -1) };
  const list = [...all].sort(sorters[saleSort]);
  const intro = tab === 'sale'
    ? (all.length ? `${all.length} 款车友在闲鱼出售的车壳，尺寸都是实测的，点进去一键跳转闲鱼。` : '车友在闲鱼出售的车壳会出现在这里。')
    : (all.length ? `${all.length} 款车友做的代工展示。看中哪台的做工，点进去去闲鱼找 TA 聊。` : '接喷涂、贴纸、改宽体代工的车友，会把展示作品挂在这里。');
  const empty = tab === 'sale'
    ? '<b>还没有在售的车壳。</b>投稿时打开「挂到闲鱼」选「在售」并贴上闲鱼链接；已经发过的车壳，在详情页点「挂到闲鱼」。'
    : '<b>还没有代工展示。</b>投稿时打开「挂到闲鱼」选「代工展示」并贴上你的闲鱼代工链接；已经发过的作品，在详情页点「挂到闲鱼」。';
  app.innerHTML = `
  ${libTabs('sale')}<section class="wrap sub-head"><h1 class="sr-only">在售</h1><p>${intro}</p><a class="btn secondary small" href="#/submit">${tab === 'sale' ? '我也要卖' : '我也接代工'}</a></section>
  <div class="wrap sale-tabs" role="tablist"><a role="tab" href="#/sale" class="${tab === 'sale' ? 'on' : ''}" aria-selected="${tab === 'sale'}">在售<small>${nSale}</small></a><a role="tab" href="#/sale?tab=commission" class="${tab === 'commission' ? 'on' : ''}" aria-selected="${tab === 'commission'}">代工专区<small>${nJob}</small></a></div>
  ${all.length ? `<div class="toolbar"><div class="wrap"><div class="toolbar-row"><div class="seg" id="saleSeg"><i></i><button data-s="time">最新上架</button><button data-s="low">价格从低到高</button><button data-s="high">价格从高到低</button></div></div></div></div>` : ''}
  <section class="wrap" style="margin-top:24px">${list.length ? `<div class="grid">${list.map(card).join('')}</div>` : `<div class="empty">${empty}<br><br><a class="btn primary" href="#/submit">去投稿</a></div>`}
    <p class="muted sale-foot">${tab === 'sale' ? '交易都在闲鱼完成，本站只展示链接、不经手钱款，如遇诈骗或纠纷与本网站无关。买之前看清实物照片和尺寸，走闲鱼担保交易。' : '代工的价格、工期和要求都在闲鱼跟车友确认，本站只展示作品和链接、不经手钱款，如遇诈骗或纠纷与本网站无关。下单走闲鱼担保交易。'}</p></section>`;
  const seg = $('#saleSeg'); if (!seg) return;
  $$('button', seg).forEach(b => b.classList.toggle('on', b.dataset.s === saleSort)); moveSeg(seg);
  seg.onclick = e => { const b = e.target.closest('[data-s]'); if (b && b.dataset.s !== saleSort) { saleSort = b.dataset.s; salePage(); reveal(); } };
}
function savedPage() {
  const list = CARS.filter(c => saved.has(c.id));
  app.innerHTML = `
  ${libTabs('saved')}<section class="wrap sub-head"><h1 class="sr-only">收藏</h1><p>${list.length ? `你收藏了 ${list.length} 款车壳。收藏保存在这台设备的浏览器里。` : '收藏保存在这台设备的浏览器里。'}</p></section>
  <section class="wrap" style="margin-top:30px">${list.length ? `<div class="grid">${list.map(card).join('')}</div>` : `<div class="empty"><b>还没有收藏。</b>在车壳卡片右上角点一下书签就能收藏。<br><br><a class="btn primary" href="#/library">去车壳库看看</a></div>`}</section>`;
}

function comparePage() {
  const list = compare.map(id => BY_ID.get(id)).filter(Boolean);
  if (!list.length) {
    app.innerHTML = `<section class="wrap lib-head page-enter"><h1>车壳对比</h1><p>在车壳详情里点「加入对比」，最多三款。</p></section><section class="wrap"><div class="empty"><b>还没有选车壳。</b><a class="btn primary" href="#/library" style="margin-top:20px">去挑车壳</a></div></section>`;
    return;
  }
  const row = (key, label) => {
    const max = Math.max(...list.map(c => c[key] || 0)) || 1;
    return `<div class="cmp-row reveal"><h4>${label}</h4><div class="cmp-cols" style="--n:${list.length}">${list.map(c => `<div><b>${dim(c[key])}<small> mm</small></b><div class="bar"><i style="width:${(c[key] || 0) / max * 100}%"></i></div></div>`).join('')}</div></div>`;
  };
  app.innerHTML = `
  <section class="wrap lib-head page-enter"><h1>车壳对比</h1><p>并排看尺寸，差 1 mm 都看得见。</p></section>
  <section class="wrap cmp">
    <div class="cmp-cols" style="--n:${list.length}">${list.map(c => `<div class="cmp-col"><a href="#/car/${esc(c.id)}">${img(c.thumb, c.name)}</a><h3>${esc(c.name)}</h3><p>${esc(c.brand)} · ${esc(c.model)}</p><button class="x" data-uncompare="${esc(c.id)}">移除</button></div>`).join('')}</div>
    <div class="cmp-row reveal"><h4>俯视轮廓（同比例叠放）</h4><div class="cmp-overlay">${overlaySvg(list)}</div></div>
    ${row('wb', '轴距')}${row('ft', '前轮距')}${row('rt', '后轮距')}${row('len', '车身长度')}
    <div class="cmp-row"><h4>点赞 / 浏览</h4><div class="cmp-cols" style="--n:${list.length}">${list.map(c => `<div><b>${likeCount(c)}<small> 赞</small></b><p class="muted">${c.views} 次浏览</p></div>`).join('')}</div></div>
  </section>`;
}
function overlaySvg(list) {
  const colors = ['#00ff66', '#64d2ff', '#ff9f0a'];
  const W = Math.max(...list.map(c => Math.max(c.ft || 80, c.rt || 80))) + 40, H = Math.max(...list.map(c => c.len || (c.wb || 100) + 70)) + 30;
  return `<svg viewBox="${-W / 2} ${-H / 2} ${W} ${H}" style="width:min(420px,100%);height:auto">${list.map((c, i) => {
    const wb = c.wb || 100, ft = c.ft || 80, rt = c.rt || 80;
    return `<g stroke="${colors[i]}" fill="none" stroke-width="1"><path d="M${-ft / 2} ${-wb / 2}H${ft / 2}M${-rt / 2} ${wb / 2}H${rt / 2}M0 ${-wb / 2}V${wb / 2}"/>${[[-ft / 2, -wb / 2], [ft / 2, -wb / 2], [-rt / 2, wb / 2], [rt / 2, wb / 2]].map(([x, y]) => `<rect x="${x - 4}" y="${y - 11}" width="8" height="22" rx="2"/>`).join('')}</g>`;
  }).join('')}${list.map((c, i) => `<text x="${-W / 2 + 4}" y="${-H / 2 + 10 + i * 10}" fill="${colors[i]}" font-size="7">● ${esc(c.name)}</text>`).join('')}</svg>`;
}

/* ---------- setup board ---------- */
const DEFAULT_BOARD = { wheelbase: 98, frontTrack: 76, rearTrack: 78, frontToe: 0, rearToe: 0, frontCamber: 0, rearCamber: 0, caster: 0, frontRide: 0, rearRide: 0, gyro: 0, steer: 60 };
// Tyre outline defaults per scale — starting points only; the user should type their own tyre's size.
const SCALES = { '1/24': { d: 30, w: 10 }, '1/28': { d: 24, w: 8 } };
let rig = Object.assign({ scale: '1/24', tireD: 30, tireW: 10, shellOn: true }, store.get('rig', {}));
if (!SCALES[rig.scale]) Object.assign(rig, { scale: '1/24', tireD: 30, tireW: 10 });
const saveRig = () => { store.set('rig', rig); drawBoard(); garageTouch(); };
let board = SetupBoard.validate(store.get('board', DEFAULT_BOARD)) || { ...DEFAULT_BOARD };
let boardCar = store.get('boardCar', null);
let cal = store.get('calibration', null);
const screenKey = () => [screen.width, screen.height, devicePixelRatio].join('x');
// [key, label, min, max, step, unit, group, short label, English]
const CTL = [
  ['wheelbase', '轴距', 50, 300, 0.5, 'mm', 'size', '轴距', 'Wheelbase'], ['frontTrack', '前轮距', 30, 250, 0.5, 'mm', 'size', '前轮距', 'Front track'], ['rearTrack', '后轮距', 30, 250, 0.5, 'mm', 'size', '后轮距', 'Rear track'],
  ['frontToe', '前束（前）', -5, 5, 0.5, '°', 'front', '前束', 'Toe'], ['frontCamber', '外倾（前）', -20, 20, 0.5, '°', 'front', '外倾', 'Camber'], ['caster', '主销后倾', 0, 25, 0.5, '°', 'front', '后倾', 'Caster'],
  ['rearToe', '前束（后）', -10, 10, 0.5, '°', 'rear', '后束', 'Toe'], ['rearCamber', '外倾（后）', -20, 20, 0.5, '°', 'rear', '外倾', 'Camber'],
  ['frontRide', '前车高', 0, 15, 0.5, 'mm', 'ride', '前车高', 'Front ride height'], ['rearRide', '后车高', 0, 15, 0.5, 'mm', 'ride', '后车高', 'Rear ride height'], ['gyro', '陀螺仪感度', 0, 100, 5, '%', 'ride', '陀螺仪', 'Gyro gain']
];
const CTL_BY = Object.fromEntries(CTL.map(c => [c[0], c]));
const TITLES = { wheelbase: '轴距', frontTrack: '前轮距', rearTrack: '后轮距', frontToe: '前束', frontCamber: '前轮外倾', caster: '主销后倾', rearToe: '后束', rearCamber: '后轮外倾', frontRide: '前车高', rearRide: '后车高', gyro: '陀螺仪感度' };
const GROUPS = [['size', '尺寸'], ['front', '前轮'], ['rear', '后轮'], ['ride', '其他']];
/* Reference ranges and what each direction does. Starting points only; sources are listed on the page. */
const REF = {
  wheelbase: { note: '常见可调范围：HPI D24 是 95 到 110，BMR-X Pro 是 99.5 到 117。蚊车车友的经验是越长越稳。' },
  frontTrack: { note: '前轮距比后轮距略宽一点，甩起来更柔和。收得太窄容易抖舵。左右要一样。' },
  rearTrack: { note: '比前轮距略窄一点。左右要一样。' },
  frontCamber: { lo: -9, hi: -4, start: -6, less: '更负：大角度时前轮不容易翻到外侧边。太负会丢转向抓地，有的车架过了 −7° 会卡。', more: '往 0 靠：停着更平，打满方向时容易压外侧边。', tip: '国内车友多在 −4° 到 −6°，也有调到 −9° 的。左右一定要一样。' },
  rearCamber: { lo: -4, hi: -2, start: -2.5, less: '更负：蚊车容易过甩，后轮趴一点能减甩。', more: '往 0 靠：出弯推力更足，尾巴也更容易甩开。', tip: '1/10 常说后轮不用趴，蚊车不一样，太轻太贼。' },
  caster: { lo: 6, hi: 10, start: 8, less: '减小：转向更灵，回正弱。', more: '加大：更稳、回正强，转向变钝。', tip: '改完要重新核对前束。有的 1/24 车架不能调后倾。' },
  frontToe: { lo: -1, hi: 0, start: -0.5, less: '外八：入弯更快，带一点更稳。太多直线会发飘。', more: '内八：漂移一般不用，打方向时别让前轮变成内八。', tip: '数值是单侧的。' },
  rearToe: { lo: 1, hi: 3, start: 1.5, less: '减小：车尾更容易转起来。', more: '内八加大：尾巴更稳，转得慢。', tip: '数值是单侧的。' },
  frontRide: { note: '1/24 没有统一数值。先保证前轮下摆臂离地至少 3 mm，底盘不刮地。装好电池和车壳再量。' },
  rearRide: { note: '1/24 没有统一数值。先让底盘前后平行于地面，再微调。' },
  gyro: { start: 50, note: '车友多从 50% 开始。太高会推头、漂不出去，太低容易过甩。小场地往下减，大场地 50% 到 60%。先设好限位再调感度。' } };
const ANGLES = ['frontCamber', 'caster', 'frontToe', 'rearCamber', 'rearToe'];
const isUnset = (k, v = board[k]) => CTL_BY[k][6] === 'ride' && !v;
const offRef = k => { const f = REF[k]; return !!f && f.lo != null && (board[k] < f.lo || board[k] > f.hi); };
const noAngles = () => ANGLES.every(k => !board[k]);
function flatCaster(camber) { let best = 0, e = 1e9; for (let t = 0; t <= 15; t += .5) { const a = Math.abs(camberAt(camber, t, board.steer)); if (a < e - 1e-9) { e = a; best = t; } } return best; }
/* Camber of a front wheel once it is steered. Pure geometry: the wheel turns about a kingpin leaned back by the
   caster angle. steer > 0 = the leading wheel in a drift, steer < 0 = the trailing one. Kingpin inclination and body roll are left out. */
function camberAt(camber, caster, steer) {
  const q = Math.PI / 180, g = camber * q, t = caster * q, d = steer * q;
  const z = -Math.sin(g) * Math.cos(d) - Math.sin(t) * Math.cos(g) * Math.sin(d) - Math.cos(t) ** 2 * Math.sin(g) * (1 - Math.cos(d));
  return mm1(-Math.asin(Math.max(-1, Math.min(1, z))) / q);
}
const leadCamber = (b = board) => camberAt(b.frontCamber, b.caster, b.steer);
// static camber that would leave the leading wheel flat with the present caster and steering angle
function flatCamber(b = board) { let best = 0, e = 1e9; for (let c = -15; c <= 0; c += .5) { const a = Math.abs(camberAt(c, b.caster, b.steer)); if (a < e - 1e-9) { e = a; best = c; } } return best; }

const QUICK = {
  frontToe: [[-1, '外八 1°'], [0, '平行'], [1, '内八 1°']], rearToe: [[0, '平行'], [2, '内八 2°'], [3, '内八 3°']],
  frontCamber: [[0, '0°'], [-3, '−3°'], [-5, '−5°']], rearCamber: [[0, '0°'], [-2, '−2°'], [-3, '−3°']], caster: [[0, '0°'], [6, '6°'], [8, '8°'], [10, '10°']]
};
let focusK = CTL_BY[store.get('focusK')] ? store.get('focusK') : 'wheelbase';
const hintOf = (k, v) => isUnset(k, v) ? '' : (k === 'frontToe' || k === 'rearToe') ? (v > 0 ? '内八' : v < 0 ? '外八' : '平行') : (k === 'frontCamber' || k === 'rearCamber') ? (v < 0 ? '负' : v > 0 ? '正' : '') : '';
const fmtVal = (k, v) => isUnset(k, v) ? '未填' : `${v > 0 && CTL_BY[k][5] === '°' && k !== 'caster' ? '+' : ''}${v}`;
const fullVal = (k, v) => fmtVal(k, v) + (isUnset(k, v) ? '' : CTL_BY[k][5] === 'mm' ? ' mm' : CTL_BY[k][5]);
function valHtml(k) {
  const v = board[k], u = CTL_BY[k][5], hint = hintOf(k, v);
  return `${fmtVal(k, v)}${isUnset(k, v) ? '' : u === '°' ? '°' : `<small>${u}</small>`}${hint ? `<em>${hint}</em>` : ''}`;
}
const isCal = () => !!(cal && cal.key === screenKey());
const SETUP_TABS = [['#/setup', '调车'], ['#/setup?tab=trial', '试车'], ['#/setup?tab=log', '记录'], ['#/tools', '工具']];
const setupTabs = i => `<nav class="wrap lib-tabs" aria-label="调车板分栏">${SETUP_TABS.map(([h, l], j) => `<a href="${h}"${i === j ? ' class="on" aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`;
function setup() {
  const q = parseQuery();
  if (q.tab === 'trial') return trialPage();
  if (q.tab === 'log') return logPage();
  if (q.car && BY_ID.has(q.car)) loadCarToBoard(BY_ID.get(q.car), false);
  rig.shellOn = true;
  app.innerHTML = `${setupTabs(0)}<h1 class="sr-only">电子调车板</h1>
  <section class="wrap bench tbench">
    <div class="tuner">
      <div class="g-bar" id="gBar"></div>
      <div class="t-grid" id="tGrid">${GROUPS.map(([g, gl]) => `<div class="t-group"><h3>${gl}</h3><div class="t-cells">${CTL.filter(c => c[6] === g).map(c =>
        `<button class="t-cell" data-k="${c[0]}" aria-pressed="false"><span>${c[7]}</span><b id="v-${c[0]}">${valHtml(c[0])}</b></button>`).join('')}</div></div>`).join('')}</div>
      <div class="t-dial" id="tDial">
        <div class="t-dial-head"><div class="t-title"><b id="tName"></b><small id="tEn"></small></div>
          <button class="t-undo" id="undoBtn" type="button" hidden>${I.undo}撤销</button><button class="t-big" id="tBig" type="button" title="点一下直接输入数值"></button></div>
        <div class="t-ruler-row"><button class="t-step" data-d="-1" type="button" aria-label="减少">−</button>
          <div class="t-ruler" id="tRuler" role="slider" tabindex="0"><canvas></canvas><i class="t-needle"></i></div>
          <button class="t-step" data-d="1" type="button" aria-label="增加">+</button></div>
        <div class="t-quick" id="tQuick"></div>
        <div class="t-why" id="tWhy"></div>
      </div>
      <div class="contact" id="contact" hidden></div>
      <div class="start-card" id="startCard" hidden><div><b>还没填角度</b><span>先套一组后驱漂移的起步值，再按自己的车改。</span></div><button class="btn small primary" id="applyBase" type="button">套用起步值</button></div>
      <div class="shell-box" id="shellBox"></div>
      <details class="t-more"><summary><span>比例与轮胎</span><b id="rigSum"></b></summary>
        <div class="t-more-body">
          <div class="bsheet-cell"><span>比例</span><div class="seg" id="scaleSeg"><i></i>${Object.keys(SCALES).map(k => `<button data-scale="${k}">${k}</button>`).join('')}</div></div>
          <label class="bsheet-cell"><span>轮胎外径</span><div class="unit"><input id="tireD" inputmode="decimal" value="${rig.tireD}"><em>mm</em></div></label>
          <label class="bsheet-cell"><span>轮胎宽</span><div class="unit"><input id="tireW" inputmode="decimal" value="${rig.tireW}"><em>mm</em></div></label>
        </div></details>
      <button class="bsheet-reset" id="resetBoard">恢复默认</button>
    </div>
    <div class="board-wrap"><div class="board-card" id="boardCard"><canvas id="board"></canvas><div class="bpop" id="bpop" hidden></div>
      <div class="board-bar"><button class="status" id="boardStatus" type="button"><i></i>未校准</button><span style="display:flex;gap:8px"><button class="btn small secondary" id="calBtn">${I.ruler} 校准</button><button class="fs-btn" id="fsBtn" type="button">${I.expand}<span>全屏</span></button></span></div>
    </div></div>
  </section>
  <section class="wrap"><a class="trial-link" href="#/setup?tab=trial"><div><b>车不好开？</b><span>推头、过甩、抖舵、断电，一步一步找原因。</span></div>${I.arrow}</a>
    <details class="fine"><summary>数值依据</summary><p>绿色范围是起点，不是答案。外倾、感度和轮距主要参考国内蚊车车友在 RCFans 和抖音讲的经验，再对照 HPI D24 的建议。后倾和后束还没找到 1/24 的数，参考的是 1/10。路面、轮胎、车架不同，结果会差很多。</p>${srcLinks(['rcf24', 'rcfTune', 'rcfYear', 'dyFrame', 'dySkill', 'd24', 'marcus', 'ae', 'bmr'])}</details></section>`;
  $('#tGrid').onclick = e => { const b = e.target.closest('[data-k]'); if (b) { closePop(); selectParam(b.dataset.k, true); } };
  $('#resetBoard').onclick = () => { store.set('mineSet', false); board = { ...DEFAULT_BOARD }; boardCar = null; saveBoard(); syncTuner(); toast('已恢复默认'); };
  $('#undoBtn').onclick = undoBoard;
  $('#applyBase').onclick = () => { ANGLES.forEach(k => { board[k] = REF[k].start; }); saveBoard(); tuner.pos = board[focusK]; syncTuner(); toast('已套用起步值，不合适可以撤销'); };
  $('#contact').addEventListener('input', e => { if (e.target.id === 'steerIn') { board.steer = +e.target.value; saveBoard(); paintContact(true); } });
  $('#contact').addEventListener('click', e => { const b = e.target.closest('[data-flat]'); if (b) { board.frontCamber = +b.dataset.flat; if (b.dataset.ca) board.caster = +b.dataset.ca; saveBoard(); tuner.pos = board[focusK]; syncTuner(); } });
  $('#shellBox').onclick = e => { const b = e.target.closest('[data-sb]')?.dataset.sb; if (b === 'pick') openSpot('pick'); if (b === 'clear') { boardCar = null; saveBoard(); syncTuner(); } if (b === 'copy') { applyShellToChassis(BY_ID.get(boardCar)); tuner.pos = board[focusK]; syncTuner(); toast('底盘尺寸已设成车壳尺寸，可以撤销'); } };
  renderShellBox();
  $('#calBtn').onclick = calibrate;
  $('#boardStatus').onclick = () => { if (!isCal()) calibrate(); };
  renderGarageBar();
  bindTuner();
  bindBoardTap();
  bindRig();
  $('#fsBtn').onclick = toggleBoardFull;
  shownBoard = null; syncUndo();
  drawBoard();
  if (!isCal() && !sessionStorage.getItem('dou.calWarned')) setTimeout(calWarn, 450);
}
/* ---------- tap a line / wheel on the board → small adjust popover ---------- */
// −/+ : a tap counts on release, holding repeats; sliding off or scrolling the page never changes a value.
function holdBtn(b, nudge) {
  let t, n, held, x0, y0; const d = +b.dataset.d;
  const stop = () => { clearTimeout(t); b.classList.remove('hold'); };
  b.addEventListener('pointerdown', e => { e.stopPropagation(); n = 0; held = false; x0 = e.clientX; y0 = e.clientY; b.classList.add('hold');
    const rep = () => { held = true; n++; nudge(d * (n > 12 ? 4 : 1)); t = setTimeout(rep, n > 4 ? 45 : 110); }; t = setTimeout(rep, 380); });
  b.addEventListener('pointermove', e => { if (Math.hypot(e.clientX - x0, e.clientY - y0) > 10) stop(); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => b.addEventListener(ev, stop));
  b.addEventListener('contextmenu', e => e.preventDefault());
  b.addEventListener('click', e => { e.stopPropagation(); if (held) { held = false; return; } nudge(d); });
}
const hitAt = (x, y) => { for (let i = boardHits.length - 1; i >= 0; i--) { const h = boardHits[i]; if (x >= h.x1 && x <= h.x2 && y >= h.y1 && y <= h.y2) return h; } return null; };
function bindBoardTap() {
  const cv = $('#board'), pop = $('#bpop'); let down = null;
  const local = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.addEventListener('pointerdown', e => { down = local(e); });
  cv.addEventListener('pointerup', e => {
    if (!down) return; const [x, y] = local(e), moved = Math.hypot(x - down[0], y - down[1]) > 8; down = null; if (moved) return;
    const h = hitAt(x, y);
    if (!h) { closePop(); return; }
    selectParam(h.k, false); openPop(h, x, y);
  });
  cv.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') return; const [x, y] = local(e); cv.style.cursor = hitAt(x, y) ? 'pointer' : ''; });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closePop(); });
}
function openPop(h, x, y) {
  const pop = $('#bpop'), card = $('#boardCard'); if (!pop) return;
  pop.hidden = false; pop.dataset.k = focusK; syncPop();
  const W = card.clientWidth, H = card.clientHeight, pw = pop.offsetWidth, ph = pop.offsetHeight;
  // Sit beside the tapped line/wheel so it stays visible; fall back to below/above it.
  const clampY = t => Math.max(56, Math.min(H - ph - 8, t)), clampX = l => Math.max(8, Math.min(W - pw - 8, l));
  let left, top, tall = h.y2 - h.y1 > h.x2 - h.x1;
  const fitR = h.x2 + 14 + pw < W - 8, fitL = h.x1 - 14 - pw > 8;
  if ((tall || h.k.includes('Toe')) && (fitR || fitL)) {
    left = fitR && (x > W / 2 || !fitL) ? h.x2 + 14 : h.x1 - 14 - pw; top = clampY(y - ph / 2);
  } else {
    left = clampX(x - pw / 2); top = h.y2 + 10 + ph < H - 8 ? h.y2 + 10 : clampY(h.y1 - 10 - ph);
  }
  pop.style.left = left + 'px'; pop.style.top = top + 'px';
  pop.classList.remove('in'); void pop.offsetWidth; pop.classList.add('in');
}
function closePop() { const pop = $('#bpop'); if (pop && !pop.hidden) { pop.classList.remove('in'); pop.hidden = true; } }
function syncPop() {
  const pop = $('#bpop'); if (!pop || pop.hidden) return;
  if (pop.dataset.k !== focusK) { closePop(); return; }
  const k = focusK, c = CTL_BY[k], v = board[k], hint = hintOf(k, v);
  const quick = REF[k]?.start != null ? [[REF[k].start, '起步值'], ...(QUICK[k] || []).filter(x => x[0] !== REF[k].start)].slice(0, 3) : [[DEFAULT_BOARD[k], '默认']];
  const sc = boardCar && BY_ID.get(boardCar), sv = sc && c[5] === 'mm' ? { wheelbase: sc.wb, frontTrack: sc.ft, rearTrack: sc.rt }[k] : null;
  if (sv) quick.unshift([sv, '对齐车壳']);
  const fresh = !pop.firstChild;
  if (fresh || pop.dataset.built !== k) {
    pop.dataset.built = k;
    pop.innerHTML = `<div class="bp-head"><b>${TITLES[k]}</b><button class="bp-x" type="button" aria-label="关闭">×</button></div>
      <div class="bp-row"><button class="bp-step" data-d="-1" type="button" aria-label="减少">−</button><button class="bp-val" type="button" title="点一下直接输入"></button><button class="bp-step" data-d="1" type="button" aria-label="增加">+</button></div>
      <div class="bp-quick"></div>`;
    $('.bp-x', pop).onclick = closePop;
    $$('.bp-step', pop).forEach(b => holdBtn(b, d => { setVal(focusK, board[focusK] + d * CTL_BY[focusK][4]); tuner.pos = board[focusK]; drawRuler(); }));
    $('.bp-val', pop).onclick = () => $('#tBig').click();
    $('.bp-quick', pop).onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; setVal(focusK, +b.dataset.v); tuner.pos = board[focusK]; drawRuler(); };
  }
  $('.bp-val', pop).innerHTML = `${fmtVal(k, v)}${isUnset(k, v) ? '' : c[5] === '°' ? '°' : `<small>${c[5]}</small>`}${hint ? `<em>${hint}</em>` : ''}`;
  $('.bp-quick', pop).innerHTML = quick.map(([qv, l]) => `<button class="t-chip${qv === v ? ' on' : ''}" data-v="${qv}" type="button">${l}</button>`).join('');
}
function calWarn() {
  if (route().name !== 'setup' || isCal() || $('.cw')) return;
  sessionStorage.setItem('dou.calWarned', '1');
  const el = document.createElement('div'); el.className = 'cw';
  el.innerHTML = `<div class="cw-card" role="dialog" aria-modal="true" aria-labelledby="cwT">
    <div class="cw-ico">${I.ruler}</div>
    <h3 id="cwT">先校准一下屏幕</h3>
    <p>这块屏幕还没校准，画板上的车轮只是示意，大小和真车对不上，拿车壳来比会看错。</p>
    <p class="cw-sub">拿一张银行卡贴在屏幕上，拖一下滑块就好。每台设备只需要校准一次。</p>
    <div class="cw-btns"><button class="btn primary" id="cwGo">${I.ruler} 现在校准</button><button class="btn ghost" id="cwLater">先随便看看</button></div></div>`;
  document.body.appendChild(el); requestAnimationFrame(() => el.classList.add('in'));
  const close = () => { el.classList.remove('in'); setTimeout(() => el.remove(), 300); };
  $('#cwGo', el).onclick = () => { close(); calibrate(); };
  $('#cwLater', el).onclick = close;
  el.onclick = e => { if (e.target === el) close(); };
  addEventListener('hashchange', close, { once: true });
}
/* ---------- tuner: one parameter at a time + drag ruler ---------- */
const tuner = { pos: 0, drag: false, anim: 0 };
function selectParam(k, user) {
  focusK = k; store.set('focusK', k);
  const c = CTL_BY[k];
  $$('#tGrid .t-cell').forEach(b => { const on = b.dataset.k === k; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  $('#tName').textContent = TITLES[k];
  $('#tEn').textContent = c[8];
  const r = $('#tRuler'); r.setAttribute('aria-label', c[1]); r.setAttribute('aria-valuemin', c[2]); r.setAttribute('aria-valuemax', c[3]);
  tuner.pos = board[k];
  $('#tDial').classList.remove('swap'); void $('#tDial').offsetWidth; if (user) $('#tDial').classList.add('swap');
  syncTuner(); drawBoard();
  if (user && matchMedia('(max-width:900px)').matches) { const d = $('#tDial'), top = d.getBoundingClientRect().top; const lim = innerHeight * .44 + 60; if (top > innerHeight - 140 || top < lim) d.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
}
function setVal(k, v, quiet) {
  const c = CTL_BY[k]; if (!c) return false;
  v = Math.round(Math.max(c[2], Math.min(c[3], v)) * 10) / 10;
  if (v === board[k]) return true;
  board[k] = v; if (c[6] === 'size') store.set('mineSet', true); saveBoard();
  if (!quiet && k === focusK && !tuner.drag) tuner.pos = v;
  syncTuner();
  return true;
}
const setBoardValue = setVal;
function syncTuner() {
  if (!$('#tDial')) return;
  CTL.forEach(([k]) => { const o = $('#v-' + k); if (o) o.innerHTML = valHtml(k); });
  const k = focusK, c = CTL_BY[k], v = board[k], hint = hintOf(k, v);
  $('#tBig').innerHTML = `${fmtVal(k, v)}${isUnset(k, v) ? '' : c[5] === '°' ? '°' : `<small>${c[5]}</small>`}${hint ? `<em>${hint}</em>` : ''}`;
  $('#tRuler').setAttribute('aria-valuenow', v); $('#tRuler').setAttribute('aria-valuetext', fmtVal(k, v) + c[5]);
  const sc = boardCar && BY_ID.get(boardCar);
  let quick = QUICK[k] ? QUICK[k].slice() : c[6] === 'ride' ? [] : [[DEFAULT_BOARD[k], '默认 ' + DEFAULT_BOARD[k]]];
  const ref = REF[k]; if (ref?.start != null) quick = [[ref.start, '起步 ' + fullVal(k, ref.start)], ...quick.filter(x => x[0] !== ref.start)];
  if (sc && c[6] === 'size') { const sv = { wheelbase: sc.wb, frontTrack: sc.ft, rearTrack: sc.rt }[k]; if (sv) quick.unshift([sv, '对齐车壳 ' + sv]); }
  $('#tQuick').innerHTML = quick.map(([qv, l]) => `<button class="t-chip${qv === v ? ' on' : ''}" data-v="${qv}" type="button">${l}</button>`).join('')
    + (c[6] === 'size' && k !== 'wheelbase' ? `<button class="t-chip ghost" data-sync type="button">${k === 'frontTrack' ? '后轮距跟它一样' : '前轮距跟它一样'}</button>` : '');
  $('#tWhy').innerHTML = !ref ? '' : ref.note ? `<p>${ref.note}</p>` : `<p class="t-range${offRef(k) ? ' off' : ''}"><i></i>参考范围 ${fmtVal(k, ref.lo)}° 到 ${fmtVal(k, ref.hi)}°${offRef(k) ? '，你现在在范围外' : ''}</p><p><b>←</b> ${ref.less}</p><p><b>→</b> ${ref.more}</p><p class="t-tip">${ref.tip}</p>`;
  $$('#tGrid .t-cell').forEach(b => b.classList.toggle('off', offRef(b.dataset.k)));
  $('#startCard').hidden = !noAngles();
  paintContact(); syncPop();
  drawRuler();
}
/* front tyres at full steering: the picture that camber and caster are really tuned for */
function contactHtml() {
  const L = leadCamber(), T = camberAt(board.frontCamber, board.caster, -board.steer);
  const tyre = (a, x, side, col) => { const e = a * side, up = Math.sign(e || 1); return `<g transform="translate(${x} 66)"><g transform="rotate(${e} ${up > 0 ? 9 : -9} 0)"><rect x="-9" y="-50" width="18" height="50" rx="3" fill="#1c1f1e" stroke="#f5f5f7" stroke-width="1.6"/><path d="M-5 -44v38M0 -44v38M5 -44v38" stroke="rgba(255,255,255,.16)"/><path d="${Math.abs(a) <= 2 ? 'M-9 0H9' : up > 0 ? 'M3 0H9' : 'M-9 0H-3'}" stroke="${col}" stroke-width="4.5"/></g></g>`; };
  const flat = Math.abs(L) <= 2, col = flat ? '#00ff66' : '#ffc66d', fc = flatCamber();
  return { L, T, flat, fc, svg: `<svg viewBox="0 0 240 76" role="img" aria-label="前轮着地示意"><path d="M14 67H226" stroke="rgba(255,255,255,.35)"/>${tyre(L, 66, 1, col)}${tyre(T, 174, -1, '#8e8e93')}</svg>`,
    say: flat ? '领先轮基本放平，着地最好。' : L > 0 ? '领先轮翻到外侧边了。外倾再负一点，或者后倾减一点。' : '领先轮压在内侧边。外倾往 0 靠一点，或者后倾加一点。' };
}
function paintContact(keep) {
  const box = $('#contact'); if (!box) return;
  box.hidden = !['frontCamber', 'caster'].includes(focusK); if (box.hidden) return;
  const c = contactHtml();
  if (!keep || !$('#steerIn', box)) box.innerHTML = `<div class="ct-head"><b>方向打满时，前轮怎么着地</b></div><div class="ct-fig"></div><div class="ct-nums"><p><span>领先轮</span><b id="ctL"></b></p><p><span>拖后轮</span><b id="ctT"></b></p></div><p class="ct-say" id="ctSay"></p>
    <label class="ct-steer"><span>打角 <b id="ctD"></b></span><input type="range" id="steerIn" min="20" max="70" step="1" value="${board.steer}"></label><div id="ctBtn"></div>
    <p class="ct-note">按外倾、后倾和打角算的几何角度，没算主销内倾和车身侧倾，看趋势用。拖后轮越打越负是正常的。</p>`;
  $('.ct-fig', box).innerHTML = c.svg; $('#ctL', box).textContent = (c.L > 0 ? '+' : '') + c.L + '°'; $('#ctL', box).className = c.flat ? 'ok' : 'near'; $('#ctT', box).textContent = (c.T > 0 ? '+' : '') + c.T + '°';
  $('#ctSay', box).textContent = c.say; $('#ctD', box).textContent = board.steer + '°';
  // stay within −7°: past that some 1/24 front ends bind, so trade caster instead
  let btn = ''; if (!c.flat) { if (c.fc >= -7) btn = `<button class="t-chip" type="button" data-flat="${c.fc}">把前外倾设成 ${c.fc}°，领先轮最平</button>`; else { const ca = flatCaster(-7); btn = `<button class="t-chip" type="button" data-flat="-7" data-ca="${ca}">前外倾 −7°，后倾 ${ca}°，领先轮最平</button>`; } }
  $('#ctBtn', box).innerHTML = btn;
}
function drawRuler() {
  const box = $('#tRuler'); if (!box) return;
  const cv = $('canvas', box), w = box.clientWidth, h = box.clientHeight, dpr = devicePixelRatio || 1;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
  const c = CTL_BY[focusK], [, , min, max, step, u] = c, px = 10, pos = tuner.pos, mid = w / 2;
  const every = c[6] === 'size' ? 10 : 4;
  const rf = REF[focusK];
  if (rf?.lo != null) { const a = mid + (rf.lo - pos) / step * px, b = mid + (rf.hi - pos) / step * px; ctx.fillStyle = 'rgba(0,255,102,.2)'; ctx.fillRect(a, h - 26, b - a, 20); }
  const first = Math.ceil((pos - mid / px * step) / step) * step;
  ctx.font = '500 11px ' + getComputedStyle(document.body).fontFamily; ctx.textAlign = 'center';
  for (let v = first; v <= pos + mid / px * step + step; v = Math.round((v + step) * 10) / 10) {
    if (v < min - 1e-6 || v > max + 1e-6) continue;
    const x = mid + (v - pos) / step * px, n = Math.round(v / step), major = n % every === 0, medium = n % 2 === 0;
    const fade = Math.max(0, 1 - Math.abs(x - mid) / mid * .85);
    const zero = Math.abs(v) < 1e-6 && min < 0;
    ctx.fillStyle = zero ? `rgba(0,255,102,${.4 + fade * .6})` : `rgba(255,255,255,${(major ? .55 : medium ? .32 : .18) * (.25 + fade * .75)})`;
    const th = zero ? 26 : major ? 20 : medium ? 13 : 8;
    ctx.fillRect(Math.round(x) - (major || zero ? 1 : .5), h - th - 6, major || zero ? 2 : 1, th);
    if (major) { ctx.fillStyle = `rgba(255,255,255,${.25 + fade * .5})`; ctx.fillText((v > 0 && u === '°' && focusK !== 'caster' ? '+' : '') + v, x, 13); }
  }
  // range ends
  [min, max].forEach(e => { const x = mid + (e - pos) / step * px; if (x > 0 && x < w) { ctx.fillStyle = 'rgba(255,198,109,.5)'; ctx.fillRect(x - 1, 18, 2, h - 24); } });
}
function bindTuner() {
  const r = $('#tRuler');
  const step = () => CTL_BY[focusK][4], lim = () => [CTL_BY[focusK][2], CTL_BY[focusK][3]];
  const clampPos = p => { const [a, b] = lim(); return Math.max(a, Math.min(b, p)); };
  const commit = () => { const s = step(), v = Math.round(Math.round(tuner.pos / s) * s * 10) / 10; if (v !== board[focusK]) { setVal(focusK, v, true); if (navigator.vibrate && Math.abs(v) < 1e-6) navigator.vibrate(6); } else drawRuler(); };
  const settle = () => { // snap the ruler to the nearest step with a short ease
    cancelAnimationFrame(tuner.anim); const s = step(), target = Math.round(tuner.pos / s) * s;
    const go = () => { const d = target - tuner.pos; if (Math.abs(d) < .002) { tuner.pos = target; commit(); drawRuler(); return; } tuner.pos += d * .3; drawRuler(); tuner.anim = requestAnimationFrame(go); };
    go();
  };
  let x0 = 0, p0 = 0, lastX = 0, lastT = 0, vel = 0, lock = false;
  r.addEventListener('pointerdown', e => {
    cancelAnimationFrame(tuner.anim); tuner.drag = true; lock = false;
    x0 = lastX = e.clientX; p0 = tuner.pos; lastT = performance.now(); vel = 0;
  });
  r.addEventListener('pointermove', e => {
    if (!tuner.drag) return;
    if (!lock) { if (Math.abs(e.clientX - x0) < 8) return; lock = true; x0 = lastX = e.clientX; lastT = performance.now(); r.setPointerCapture(e.pointerId); r.classList.add('grab'); return; }
    const now = performance.now(), dt = Math.max(1, now - lastT);
    vel = vel * .6 + ((e.clientX - lastX) / dt) * .4; lastX = e.clientX; lastT = now;
    tuner.pos = clampPos(p0 - (e.clientX - x0) / 10 * step()); drawRuler(); commit();
  });
  const end = () => {
    if (!tuner.drag) return; tuner.drag = false; r.classList.remove('grab');
    if (performance.now() - lastT > 80) vel = 0;
    if (Math.abs(vel) < .15 || matchMedia('(prefers-reduced-motion: reduce)').matches) return settle();
    let v = vel * 16; // px per frame
    const fling = () => { v *= .93; tuner.pos = clampPos(tuner.pos - v / 10 * step()); drawRuler(); commit(); if (Math.abs(v) > .4) tuner.anim = requestAnimationFrame(fling); else settle(); };
    fling();
  };
  r.addEventListener('pointerup', end); r.addEventListener('pointercancel', end);
  r.addEventListener('wheel', e => { e.preventDefault(); cancelAnimationFrame(tuner.anim); const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY; tuner.pos = clampPos(tuner.pos + d / 30 * step()); drawRuler(); commit(); clearTimeout(r._t); r._t = setTimeout(settle, 120); }, { passive: false });
  r.addEventListener('keydown', e => { const m = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[e.key]; if (!m) return; e.preventDefault(); nudge(m * (e.shiftKey ? 10 : 1)); });
  const nudge = n => { const v = board[focusK] + n * step(); setVal(focusK, v); tuner.pos = board[focusK]; drawRuler(); };
  // −/+ : tap = one step, hold = repeat and speed up.
  $$('#tDial .t-step').forEach(b => holdBtn(b, nudge));
  $('#tQuick').onclick = e => {
    const s = e.target.closest('[data-sync]');
    if (s) { const other = focusK === 'frontTrack' ? 'rearTrack' : 'frontTrack'; setVal(other, board[focusK]); toast(`${CTL_BY[other][1]}已设为 ${board[focusK]} mm`); return; }
    const b = e.target.closest('[data-v]'); if (!b) return; setVal(focusK, +b.dataset.v); tuner.pos = board[focusK]; settle();
  };
  // Tap the big number to type an exact value (handy when you've just measured with calipers).
  $('#tBig').onclick = () => {
    const big = $('#tBig'); if (big.querySelector('input')) return;
    const c = CTL_BY[focusK];
    big.innerHTML = `<input type="text" inputmode="decimal" value="${board[focusK]}" aria-label="${c[1]}"><small>${c[5]}</small>`;
    const inp = $('input', big); inp.focus(); inp.select();
    const done = ok => { const v = parseFloat(String(inp.value).replace('−', '-').replace(',', '.')); if (ok && isFinite(v)) { setVal(focusK, v); tuner.pos = board[focusK]; } syncTuner(); };
    inp.onkeydown = e => { if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { inp.onblur = null; syncTuner(); } };
    inp.onblur = () => done(true);
  };
  selectParam(focusK, false);
}
/* ---------- 我的车库：每台车记住自己的调车板设置，登录后多设备同步 ---------- */
let garage = Object.assign({ cars: [], gone: [], active: null }, store.get('garage', {}));
const gCar = () => garage.cars.find(c => c.id === garage.active) || null;
const gSnap = () => ({ board: { ...board }, rig: { scale: rig.scale, tireD: rig.tireD, tireW: rig.tireW }, shell: boardCar || null });
let gPushT = 0;
function saveGarage(push = true) {
  store.set('garage', garage);
  if (push && sb && remote) { clearTimeout(gPushT); gPushT = setTimeout(() => sb.rpc('cs_garage_save', { p_token: TOKEN, p_data: garage }).then(() => {}), 1500); }
}
// Called whenever the board / tyres / overlaid shell change: keep the active car in step.
function garageTouch() {
  const c = gCar(); if (!c) return;
  Object.assign(c, gSnap(), { updated: Date.now() }); saveGarage();
}
async function pullGarage() {
  if (!sb || !remote) return;
  const { data, error } = await sb.rpc('cs_garage_get', { p_token: TOKEN });
  if (error) return;                                   // server not set up yet: stay local
  const srv = data && data.data && Array.isArray(data.data.cars) ? data.data : null;
  const before = JSON.stringify(garage.cars);
  if (srv) {
    const gone = new Set([...(garage.gone || []), ...(srv.gone || [])]);
    const map = new Map();
    [...srv.cars, ...garage.cars].forEach(c => { if (gone.has(c.id)) return; const o = map.get(c.id); if (!o || (c.updated || 0) >= (o.updated || 0)) map.set(c.id, c); });
    garage.cars = [...map.values()].sort((a, b) => (a.created || 0) - (b.created || 0));
    garage.gone = [...gone].slice(-200);
    if (!gCar()) garage.active = srv.active && map.has(srv.active) ? srv.active : garage.cars[0]?.id || null;
  }
  saveGarage(!srv || JSON.stringify(srv.cars) !== JSON.stringify(garage.cars));
  if (JSON.stringify(garage.cars) !== before) { const c = gCar(); if (c && route().name === 'setup') useCar(c.id, true); else if (route().name === 'me') { currentPage = null; render(); } }
}
function useCar(id, quiet) {
  const c = garage.cars.find(x => x.id === id); if (!c) return;
  garage.active = id; saveGarage();
  board = SetupBoard.validate(c.board || {}) || { ...DEFAULT_BOARD };
  if (c.rig && SCALES[c.rig.scale]) Object.assign(rig, c.rig);
  boardCar = c.shell && BY_ID.has(c.shell) ? c.shell : null;
  store.set('rig', rig); store.set('board', board); store.set('boardCar', boardCar); boardHist = []; histPrev = boardSnap(); syncUndo();
  if ($('#tDial')) {
    tuner.pos = board[focusK]; syncTuner(); drawBoard(); renderGarageBar(); renderShellBox();
    $('#tireD').value = rig.tireD; $('#tireW').value = rig.tireW;
    $$('#scaleSeg button').forEach(b => b.classList.toggle('on', b.dataset.scale === rig.scale)); moveSeg($('#scaleSeg'));
  }
  if (!quiet) toast(`已切换到「${c.name}」`);
}
function carDialog(car) {
  const el = document.createElement('div'); el.className = 'cal auth';
  el.innerHTML = `<form class="login-card"><h2>${car ? '修改车辆' : '加一台车'}</h2>
    <p class="muted">${car ? '' : '会把调车板现在的设置存进这台车。以后切到它，轴距、轮距、前束外倾、轮胎和叠加的车壳都会自动恢复。'}</p>
    <input id="gName" maxlength="20" placeholder="车名，比如 我的 S15" value="${esc(car?.name || '')}" required>
    <input id="gChassis" maxlength="30" placeholder="车架（选填），比如 BMR-X Pro" value="${esc(car?.chassis || '')}">
    <div class="login-btns"><button type="button" class="btn secondary" id="gCancel">取消</button><button class="btn primary">${car ? '保存' : '存为我的车'}</button></div></form>`;
  document.body.appendChild(el); $('#gName', el).focus();
  $('#gCancel', el).onclick = () => el.remove();
  el.onclick = e => { if (e.target === el) el.remove(); };
  $('form', el).onsubmit = e => {
    e.preventDefault(); const name = $('#gName', el).value.trim(), chassis = $('#gChassis', el).value.trim(); if (!name) return;
    if (car) { Object.assign(car, { name, chassis, updated: Date.now() }); }
    else { const now = Date.now(); car = { id: now.toString(36) + Math.random().toString(36).slice(2, 6), name, chassis, created: now, updated: now, ...gSnap() }; garage.cars.push(car); garage.active = car.id; }
    saveGarage(); el.remove(); window.DOU_I18N?.protect([name, chassis]);
    if ($('#gBar')) renderGarageBar(); if (route().name === 'me') { currentPage = null; render(); }
    toast(`已存为「${name}」，之后改动会自动保存`);
  };
}
function deleteGarageCar(id) {
  const c = garage.cars.find(x => x.id === id); if (!c || !confirm(`删除「${c.name}」？这台车存的调车设置会一起删掉。`)) return;
  garage.cars = garage.cars.filter(x => x.id !== id); garage.gone = [...(garage.gone || []), id];
  if (garage.active === id) garage.active = garage.cars[0]?.id || null;
  saveGarage(); if ($('#gBar')) { if (garage.active) useCar(garage.active, true); renderGarageBar(); }
  if (route().name === 'me') { currentPage = null; render(); }
}
function renderGarageBar() {
  const bar = $('#gBar'); if (!bar) return;
  window.DOU_I18N?.protect(garage.cars.flatMap(c => [c.name, c.chassis]));
  if (!garage.cars.length) {
    bar.innerHTML = `<div class="g-empty"><div><b>存成我的车</b><span>给这套设置起个名字，下次打开直接接着调，登录后换设备也在。</span></div><button class="btn small primary" id="gAdd" type="button">存为我的车</button></div>`;
  } else {
    const a = gCar();
    bar.innerHTML = `<div class="g-head"><span>我的车</span>${a ? `<small><i></i>改动自动保存</small>` : `<small class="g-off">现在的改动没存进哪台车</small>`}</div>
      <div class="g-cars">${garage.cars.map(c => { const s = c.shell && BY_ID.get(c.shell); return `<button class="g-car${c.id === garage.active ? ' on' : ''}" data-gcar="${esc(c.id)}" type="button">${s ? img(s.thumb, '') : '<i class="g-ico"></i>'}<span>${esc(c.name)}</span></button>`; }).join('')}
        <button class="g-car g-new" id="gAdd" type="button" aria-label="加一台车">＋</button></div>
      ${a ? `<div class="g-tools"><button type="button" id="gEdit">改名</button><button type="button" id="gDel">删除</button></div>` : ''}`;
  }
  bar.onclick = e => {
    const c = e.target.closest('[data-gcar]'); if (c) { if (c.dataset.gcar !== garage.active) useCar(c.dataset.gcar); return; }
    if (e.target.closest('#gAdd')) carDialog();
    if (e.target.closest('#gEdit')) carDialog(gCar());
    if (e.target.closest('#gDel')) deleteGarageCar(garage.active);
  };
}
function garageSection() {
  const spec = c => { const b = c.board || {}; return [`轴距 ${b.wheelbase}`, `前 ${b.frontTrack} / 后 ${b.rearTrack}`, `前束 ${b.frontToe > 0 ? '+' : ''}${b.frontToe}°`, `后束 ${b.rearToe > 0 ? '+' : ''}${b.rearToe}°`, `外倾 ${b.frontCamber}° / ${b.rearCamber}°`].join(' · '); };
  window.DOU_I18N?.protect(garage.cars.flatMap(c => [c.name, c.chassis]));
  return `<section class="wrap me-section reveal"><div class="section-head"><div><h2>我的车库</h2><p>每台车记住自己的调车设置，打开调车板就能接着调${remote && loggedIn() ? '，换设备登录也在' : ''}。</p></div></div>
    <div class="g-list">${garage.cars.map(c => { const s = c.shell && BY_ID.get(c.shell); return `<article class="g-card">
      <div class="g-card-top">${s ? img(s.thumb, '') : `<i class="g-ico big">${I.ruler}</i>`}<div><b>${esc(c.name)}</b><span>${esc(c.chassis || '未填车架')}${s ? ' · 壳：' + esc(s.name) : ''}</span></div></div>
      <p class="g-spec">${spec(c)}</p>
      <footer><span>${c.updated ? ago(c.updated) + '更新' : ''}</span><div><button class="btn small secondary" data-gdel="${esc(c.id)}">删除</button><button class="btn small primary" data-guse="${esc(c.id)}">去调车</button></div></footer></article>`; }).join('')}
      <button class="g-card g-add" id="gAddCard" type="button"><i>＋</i><b>加一台车</b><span>存下调车板现在的设置</span></button></div></section>`;
}
function bindGarageSection() {
  $$('[data-guse]').forEach(b => b.onclick = () => { garage.active = b.dataset.guse; saveGarage(); useCar(b.dataset.guse, true); location.hash = '#/setup'; });
  $$('[data-gdel]').forEach(b => b.onclick = () => deleteGarageCar(b.dataset.gdel));
  if ($('#gAddCard')) $('#gAddCard').onclick = () => carDialog();
}

/* ---------- 消息：别人在我的车壳下评论、点赞，或回复我评论过的车壳 ---------- */
let activity = [], seenAct = store.get('seenAct', 0), actLoaded = 0;
async function loadActivity() {
  if (!sb || !remote) return;
  const { data, error } = await sb.rpc('cs_my_activity', { p_token: TOKEN });
  if (error) return;
  actLoaded = Date.now();
  activity = (Array.isArray(data) ? data : []).filter(a => BY_ID.has(a.car_id)).map(a => ({ ...a, ms: Date.parse(a.at) }));
  window.DOU_I18N?.protect(activity.flatMap(a => [a.nickname, a.content]));
  actBadge();
  if (route().name === 'me' && $('#actList')) renderActivity();
}
const unreadAct = () => activity.filter(a => a.ms > seenAct).length;
function actBadge() {
  const n = unreadAct();
  $$('[data-nav="me"]').forEach(a => { if (n) a.dataset.badge = n > 9 ? '9+' : n; else delete a.dataset.badge; });
}
function activitySection() {
  if (!remote) return '';
  return `<section class="wrap me-section" id="actSec" hidden><div class="section-head"><div><h2>消息</h2></div></div><div class="act-list" id="actList"><p class="muted">加载中…</p></div></section>`;
}
function renderActivity() {
  const box = $('#actList'); if (!box) return;
  if (!actLoaded) return;
  const list = activity.slice(0, 30);
  $('#actSec').hidden = !list.length;
  box.innerHTML = list.length ? list.map(a => {
    const c = BY_ID.get(a.car_id), fresh = a.ms > seenAct;
    const sold = a.kind === 'gone' || a.kind === 'soldoff';
    const who = sold ? `<span class="act-heart act-tag">${I.tag}</span>` : a.kind === 'like' ? `<span class="act-heart">${I.heart}</span>` : avatarHtml(a.avatar, a.nickname, 'act-av');
    const line = a.kind === 'soldoff' ? `两位车友反馈「${esc(c.name)}」已经卖掉，在售信息已自动下架。还在卖的话可以重新挂上` : sold ? `有车友反馈「${esc(c.name)}」已经卖掉了。确实卖掉了请点下架` : a.kind === 'like' ? `「${esc(c.name)}」收到 <b>${a.n}</b> 个赞`
      : a.kind === 'reply' ? `<b>${esc(a.nickname)}</b> 也在「${esc(c.name)}」下评论了` : `<b>${esc(a.nickname)}</b> 评论了你的「${esc(c.name)}」`;
    return `<a class="act-item${fresh ? ' new' : ''}" href="#/car/${esc(c.id)}">${who}<div><p>${line}</p>${a.content ? `<q>${esc(a.content)}</q>` : ''}<span>${ago(a.ms)}</span></div>${img(c.thumb, '')}</a>`;
  }).join('') : `<div class="empty small"><b>还没有消息。</b>投稿一款车壳，有人评论或点赞时会提醒你。</div>`;
  // Opening 我的 counts as reading; highlight stays for this visit.
  if (unreadAct()) { seenAct = Date.now(); store.set('seenAct', seenAct); setTimeout(actBadge, 1200); }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && remote && Date.now() - actLoaded > 120000) loadActivity(); });
/* ---------- 比例 / 起步设定 / 症状诊断 / 车壳适配 ---------- */
const SRC = {
  rcf24: ['RCFans · 1/24 后驱漂移入坑记', 'https://bbs.rcfans.com/forum.php?mod=viewthread&tid=1127598'],
  rcfTune: ['RCFans · 漂移车就该这么去调', 'https://bbs.rcfans.com/thread-1207519-1-1.html'],
  rcfYear: ['RCFans · 帮朋友调了一年的车', 'https://rcfans.com/thread-1206165-1-1.html'],
  rcfJ2: ['RCFans · RWD 后驱漂移基本设定经验', 'https://rcfans.com/thread-752046-1-1.html'],
  rcfTable: ['RCFans · 漂移车架设定（闹仔调车表）', 'https://www.rcfans.com/thread-401862-1-1.html'],
  ae: ['1/10 RWD Drift Setup Guide', 'https://www.applianceelectronics.co.uk/blogs/rc-drift-setup-example'],
  d24: ['1/24 · DriftTracks 的 HPI D24 设定建议', 'https://drifttracks.de/hpi-stage-d24?lang=en'],
  marcus: ['Marcus RWD RC Drift · 前轮定位', 'https://ameblo.jp/marcus38060/entry-12351833320.html'],
  order: ['CompetitionX · 调校顺序', 'https://www.competitionx.com/rc-tuning-guide-set-up-order/'],
  dyFrame: ['抖音 · 漂移车架调试合集（空谷模研社等）', 'https://www.douyin.com/shipin/7327227030402287643'],
  dyGyro: ['抖音 · 陀螺仪防抖和优先级（kimi 龙等）', 'https://www.douyin.com/shipin/7371040863901861938'],
  dySkill: ['抖音 · RC 漂移技巧和感度', 'https://www.douyin.com/shipin/7314636327004309523'],
  rcfShake: ['RCFans · 感度 100 不抖舵', 'https://www.rcfans.com/thread-1058561-1-1.html'],
  rcfGyro: ['RCFans · 陀螺仪安装设置', 'https://www.rcfans.com/thread-1186889-1-1.html'],
  rcfFaq: ['RCFans · 陀螺仪常见问题', 'https://www.rcfans.com/thread-940711-1-1.html'],
  hw: ['好盈电调说明书 · 故障处理', 'https://www.hobbywing.com/uploads/file/20260317/5dca5bc9198a0a0cddac77024ed9df27.pdf'],
  rcfPos: ['RCFans · 陀螺仪位置引起的抖舵', 'https://rcfans.com/thread-931860-1-1.html'],
  rcfEpa: ['RCFans · 陀螺仪通道行程和抖舵', 'https://www.rcfans.com/forum.php?mod=viewthread&tid=1044685'],
  bmr: ['BMR-X Pro 1/24 后驱车架介绍', 'https://k.sina.cn/article_1760441023_68ee32bf00100zhnb.html'],
  angle: ['Why Drift Cars Run More Steering Angle', 'https://scarles.co.nz/blogs/news/why-drift-cars-run-more-steering-angle-and-how-to-get-it']
};
/* ---------- 试车：症状 → 先查 → 一次改一项 → 跑两圈 → 记下来 ---------- */
const leadStep = () => { const L = leadCamber(); return L > 2 ? [{ k: 'frontCamber', d: -1, why: `方向打满时领先轮大约 +${L}°，压在外侧边。外倾更负能让它放平。` }, { k: 'caster', d: -1, why: '后倾小一点，领先轮的负外倾被抵消得少，转向也更灵。' }]
  : L < -2 ? [{ k: 'frontCamber', d: 1, why: `方向打满时领先轮大约 ${L}°，压在内侧边。外倾往 0 靠能多一点着地面积。` }, { k: 'caster', d: 1, why: '后倾大一点，打满方向时领先轮更容易放平。' }] : []; };
const M = (id, title, why) => ({ id, title, why });   // a fix done on the car or the radio, not on the sheet
const SYMPTOMS = [
  { id: 'push', t: '推头', d: '车头往外跑，横不起来', src: ['dySkill', 'rcfYear', 'd24', 'marcus'], check: ['前胎有没有磨平、沾灰，左右是不是同一批', '方向能不能打到底，有没有被限位或遥控器行程挡住', '蚊车车头轻，前面能不能加点配重'],
    steps: () => [{ k: 'gyro', d: -10, why: '感度太高，陀螺仪一直帮你把车头拉直，就漂不出去。' }, ...leadStep(), { k: 'frontToe', d: -0.5, why: '前轮外八多一点，入弯反应更快。' }, { k: 'rearToe', d: -0.5, why: '后轮内八少一点，车尾更容易转起来。' }, { k: 'frontRide', d: -0.5, why: '车头低一点，重量更容易压到前轮。别低到刮地。' }] },
  { id: 'spin', t: '过甩', d: '一给油就转圈，接不住', src: ['rcf24', 'dySkill', 'd24', 'ae'], check: ['油门上限先降到 75% 试试，出弯慢慢给油', '后胎有没有沾灰、磨损，左右是不是一样', '车尾往左甩，前轮应该往左打。反了先去看「陀螺仪帮倒忙」'],
    steps: () => [{ k: 'gyro', d: 10, why: '感度低了，反打跟不上。开始抖就退回来。' }, { k: 'rearCamber', d: -0.5, why: '蚊车又轻又快，后轮趴一点能减甩。' }, { k: 'rearToe', d: 0.5, why: '后轮内八多一点，尾巴更稳，转得慢。' }, { k: 'frontTrack', d: 1, why: '前轮距比后轮距略宽，甩起来没那么突然。' }] },
  { id: 'slow', t: '换向慢', d: '左右甩过去时拖泥带水', src: ['marcus', 'ae', 'dyGyro'], check: ['舵机速度够不够，电压是不是低了', '悬架有没有发涩，摆臂能不能自己落下去', '遥控器有「优先级」的，把手轮优先调高一点'],
    steps: () => [{ k: 'gyro', d: -5, why: '感度太高会跟你抢方向。' }, { k: 'caster', d: -1, why: '后倾太大转向会变钝。' }, { k: 'frontToe', d: -0.5, why: '前轮外八多一点，初段反应更快。' }, { k: 'rearToe', d: -0.5, why: '后轮内八少一点，车尾过渡更快。' }] },
  { id: 'grab', t: '突然咬住', d: '滑着滑着一顿，或者跳一下', src: ['d24', 'ae'], check: ['底盘和前轮下摆臂有没有刮地，离地至少留 3 mm', '压一压四个角，悬架有没有卡', '地面有没有灰、接缝，胎面有没有粘东西'],
    steps: () => [{ k: 'frontRide', d: 0.5, why: '车头高一点，先排除刮地。' }, { k: 'rearRide', d: 0.5, why: '车尾高一点，先排除刮地。' }, ...(board.frontCamber < -7 ? [{ k: 'frontCamber', d: 1, why: '前外倾过了 −7°，有的车架前悬架会卡。' }] : [])] },
  { id: 'lift', t: '一松油就断', d: '收油的瞬间车头一沉，漂移断掉', src: ['dySkill', 'hw'], check: ['松开扳机时轮子是自己滑行，还是像被刹住', '电池是不是装得太靠前'],
    steps: () => [M('drag', '把电调的拖刹调小', '拖刹大，一松油就等于踩刹车，重量往前跑，车尾就乱了。先调到最小试。'), M('feather', '收油别收到底', '留一点点油门，让后轮一直转着。')] },
  { id: 'pull', t: '直线跑偏', d: '松手自己往一边走', src: ['marcus', 'dyFrame', 'd24'], check: ['左右前轮外倾量一遍，必须一样。会往外倾小的那边跑', '左右拉杆长度一样，前束左右一样', '左右轮距、左右胎是不是一样'],
    steps: () => [M('center', '先装正舵机臂，再调微调', '通电回中以后再装舵机臂，尽量居中。微调只用来修最后一点点，差得多会让一边打不满。')] },
  { id: 'shake', g: 'e', t: '抖舵', d: '前轮来回抖，松手走 S 形', src: ['rcfFaq', 'rcfEpa', 'rcfPos', 'rcfShake', 'rcf24'], check: ['车是不是太轻，尤其是车头', '陀螺仪有没有粘牢，有没有挨着电机', '拉杆、球头、舵机臂有没有松旷，转向顺不顺'],
    steps: () => [{ k: 'gyro', d: -10, why: '感度太大，陀螺仪修过头，前轮就来回抖。退到刚好不抖。' }, M('gyrolim', '设好陀螺仪自己的左右限位', '陀螺仪反打时不一定听遥控器的行程。限位没设，它会一直顶着打，也容易抖。让它和舵机能打到的位置一样。没有限位功能的，只能退感度。'), M('gyropos', '陀螺仪往车尾挪，重新粘牢', '离前轴太近，舵机一动它就误判，来回修正。粘平、粘紧，离电机远一点。'), M('weight', '车头加一点配重', '车太轻，前轮压不住地，一抖就停不下来。配重贴在前轴附近，左右一样重，一次加一点。'), { k: 'caster', d: 1, why: '后倾大一点，有车友靠这个压住了抖舵。' }, M('digi', '核对舵机模式和供电', '数字舵机选数字模式，模拟舵机选模拟模式。大油门才抖，多半是舵机供电不够。'), M('arm', '换短一点的舵机臂', '舵机臂孔位往里挪，舵机多转一点轮子才打满，抖动会小很多。遥控器行程跟着放大。')] },
  { id: 'rev', g: 'e', t: '陀螺仪帮倒忙', d: '一漂就掉头，越救越转', src: ['rcfGyro', 'rcfFaq'], check: ['拎起车，车尾往左摆，前轮应该自己往左打。往右打就是反了', '遥控器手轮往左，前轮也得往左。不对先改遥控器的舵机反向'],
    steps: () => [M('gyrorev', '把陀螺仪方向反过来', '陀螺仪上有正反开关，或者长按设置键。改完再拎起来摆一次车尾，确认方向对了。'), M('gainwire', '检查感度线插对没有', '单根的感度线一般插接收机 3 或 4 通道。插了这根线，陀螺仪上的旋钮就不管用了，要在遥控器上调。')] },
  { id: 'creep', g: 'e', t: '不给油自己走', d: '扳机没动，车慢慢往前或往后溜', src: ['hw'], check: ['遥控器油门微调是不是没归零', '最近是不是换过遥控器或电调'],
    steps: () => [M('thr', '重新校准电调的油门行程', '把中位、最大油门、最大刹车三个点重新存一遍。把车架空再做，别让轮子着地。'), M('fs', '顺手设好失控保护', '遥控器里把油门的失控保护设成中位，断信号时车会自己停。')] },
  { id: 'cut', g: 'e', t: '一给油就断电', d: '舵机一抽，灯灭一下又亮', src: ['rcfShake', 'hw', 'rcfFaq'], check: ['电池充满了没有，插头有没有松、发热', '焊点和电源线有没有虚焊，轻轻拨一下试试'],
    steps: () => [M('batt', '换一块满电的好电池试', '舵机和电机同时用电，旧电池会瞬间掉电压，接收机就重启了。'), M('cap', '在接收机上加一个电容', '专用的稳压电容插在空通道上，能顶住那一下掉压。电压要选对，插反会坏。'), M('bec', '看电调给舵机的供电够不够', '舵机太耗电、电调供电太小，也会这样。换省电的舵机，或者单独供电。')] },
  { id: 'asym', g: 'e', t: '左右打角不同', d: '一边打得满，另一边差一截', src: ['dyFrame', 'rcfGyro'], check: ['舵机臂回中时是不是正的', '左右拉杆长度一样吗', '打满时有没有哪边先顶到车架或车壳'],
    steps: () => [M('horn', '重装舵机臂', '通电回中，再把舵机臂装到最接近正中的齿上。'), M('epaLR', '左右行程分开设', '每边打到快碰到限位、还没碰到就停。左右数字不一样是正常的。'), M('epa', '陀螺仪限位跟着重设', '舵机行程改了，陀螺仪的左右限位也要重新存一次。')] },
  { id: 'weak', g: 'e', t: '跑着跑着没劲', d: '突然变慢或停住，歇会儿又好', src: ['hw'], check: ['电调指示灯在闪什么颜色，对照说明书看是低压还是过热', '摸一下电机和电调，烫不烫手', '轮子和齿轮用手转，顺不顺'],
    steps: () => [M('volt', '换满电电池，核对低压保护', '电压掉到设定值，电调会自己降功率保护电池。'), M('gear', '换小一齿的电机齿', '齿比太重电机会很烫。换小一齿，起步也更柔。'), M('mesh', '重新调齿轮间隙', '咬太紧会发烫、费电。放一张薄纸进去再锁紧，差不多正好。')] }
];
let trial = store.get('trial', null), symG = '';
const setTrial = t => { trial = t; store.set('trial', t); };
const stepWord = s => { if (!s.k) return s.title; const up = s.d > 0; return { frontCamber: up ? '前外倾往 0 靠' : '前外倾再负一点', rearCamber: up ? '后外倾往 0 靠' : '后外倾再负一点', caster: up ? '后倾加大' : '后倾减小', frontToe: up ? '前轮外八减少' : '前轮外八加多', rearToe: up ? '后轮内八加多' : '后轮内八减少', frontRide: up ? '车头升高' : '车头降低', rearRide: up ? '车尾升高' : '车尾降低', gyro: up ? '陀螺仪感度加一点' : '陀螺仪感度退一点', frontTrack: up ? '前轮距加宽' : '前轮距收窄' }[s.k] || TITLES[s.k]; };
const stepKey = s => s.k ? s.k + Math.sign(s.d) : s.id;
function nextStep(sym) {
  const done = new Set(trial.done || []);
  return sym.steps().find(s => { if (done.has(stepKey(s))) return false; if (!s.k || isUnset(s.k)) return true; const c = CTL_BY[s.k], v = board[s.k] + s.d, f = REF[s.k]; return v >= c[2] && v <= c[3] && (f.lo == null || (s.d < 0 ? v >= f.lo - 1 : v <= f.hi + 2)); });
}
function addLog(change, after, before = '', extra = {}) {
  const logs = store.get('toolLogs', []); const now = Date.now();
  logs.unshift({ id: now.toString(36) + Math.random().toString(36).slice(2, 6), ms: now, date: new Date(now).toLocaleDateString('zh-CN'), fields: { car: gCar()?.name || '', surface: '', tyre: `${rig.tireD} × ${rig.tireW} mm`, change, before, after }, board: { ...board }, car: boardCar, ...extra });
  store.set('toolLogs', logs.slice(0, 200));
}
function trialPage() {
  const sym = trial && SYMPTOMS.find(x => x.id === trial.sym);
  const head = `${setupTabs(1)}<h1 class="sr-only">试车</h1>`;
  if (!sym) {
    app.innerHTML = `${head}<section class="wrap trial"><div class="seg sym-seg" role="group" aria-label="哪类问题">${[['', '跑起来不对劲'], ['e', '电设不对劲']].map(([g, h]) => `<button type="button" data-symg="${g}" class="${symG === g ? 'on' : ''}" aria-pressed="${symG === g}">${h}</button>`).join('')}</div><div class="sym-grid">${SYMPTOMS.filter(x => (x.g || '') === symG).map(x => `<button type="button" class="sym" data-sym="${x.id}"><b>${x.t}</b><span>${x.d}</span></button>`).join('')}</div>
      <p class="trial-note">每次只改一项，跑两圈再说。每一步都会自动记下来，不行就改回去。</p>
      ${symG ? `<details class="e-order"><summary>新车第一次设电设，按这个顺序</summary><ol><li><b>电调</b><span>校准油门中位、最大油门、最大刹车。拖刹先调到最小。</span></li><li><b>舵机</b><span>通电回中再装舵机臂。左右行程分别打到快碰到、还没碰到。</span></li><li><b>陀螺仪</b><span>先对方向，再把左右限位设成和舵机一样。</span></li><li><b>感度</b><span>从 50% 开始，跑两圈再加减。</span></li></ol><p>动过前悬架、换过轮距，舵机和陀螺仪都要重设一遍。</p>${srcLinks(['dyFrame', 'rcfGyro', 'hw'])}</details>` : ''}</section>`;
    $$('[data-symg]').forEach(b => b.onclick = () => { symG = b.dataset.symg; trialPage(); $(`[data-symg="${symG}"]`)?.focus({ preventScroll: true }); });
    $$('[data-sym]').forEach(b => b.onclick = () => { setTrial({ sym: b.dataset.sym, done: [], cur: null, ok: false }); trialPage(); scrollTo({ top: 0, behavior: 'instant' }); });
    return;
  }
  const cur = trial.cur, st = cur || nextStep(sym), onCar = st && !st.k, from = cur ? cur.from : st && !onCar && board[st.k], to = cur ? cur.to : st && !onCar && mm1(board[st.k] + st.d), manual = st && (onCar || (cur ? cur.manual : isUnset(st.k)));
  const unit = st && !onCar && CTL_BY[st.k][5], amount = st && !onCar && `${st.d > 0 ? '加' : '减'} ${Math.abs(st.d)}${unit === 'mm' ? ' mm' : unit}`;
  const n = (trial.done || []).length + (cur ? 0 : 1);
  const change = st && (onCar ? '' : manual ? `<div class="ts-val one"><b>${amount}</b></div>` : `<div class="ts-val"><span>${fullVal(st.k, from)}</span>${I.arrow}<b>${fullVal(st.k, to)}</b></div>`);
  const card = trial.ok ? `<div class="ts ok"><h2>好了就停在这里</h2><p>这组设定已经记下来了。换场地、换胎之后可能要重新试。</p><div class="ts-btns"><button class="btn primary" data-t="more">还想再调一步</button><button class="btn secondary" data-t="quit">收工</button></div></div>`
    : cur ? `<div class="ts testing"><p class="ts-n">正在试</p><h2>${stepWord(st)}</h2>${change}${onCar ? `<p>${st.why}</p>` : ''}<p><b>跑两圈，比刚才怎么样？</b></p><div class="ts-res"><button type="button" data-r="ok">好了</button><button type="button" data-r="same">没变化</button><button type="button" data-r="bad">更糟</button></div><button class="link-btn" type="button" data-t="cancel">还没改，退回上一步</button></div>`
    : st ? `<div class="ts"><p class="ts-n">第 ${n} 个改法</p><h2>${stepWord(st)}</h2>${change}<p>${st.why}</p>${onCar && cur ? '' : manual && !onCar ? '<p class="ts-warn">调车表里还没填这项，按你车上的现值加减就行。</p>' : ''}<div class="ts-btns"><button class="btn primary" data-t="go">改好了，去试车</button><button class="btn secondary" data-t="skip">跳过</button></div></div>`
    : `<div class="ts"><h2>${sym.steps().length || (trial.done || []).length ? '能试的都试过了' : '这个不用调角度，先对左右'}</h2><p>${sym.steps().length || (trial.done || []).length ? '多半不是角度的问题。回头再查一遍上面几样，尤其是轮胎和陀螺仪。' : '左右不一样，调别的都没用。把上面几样量一遍，一般就好了。'}</p><div class="ts-btns"><button class="btn secondary" data-t="quit">换个症状</button></div></div>`;
  app.innerHTML = `${head}<section class="wrap trial"><div class="trial-top"><div><h2>${sym.t}</h2><p>${sym.d}</p></div><button class="btn small secondary" data-t="quit" type="button">换一个</button></div>
    ${noAngles() && !sym.g && sym.steps().some(x => ANGLES.includes(x.k)) ? `<div class="start-card"><div><b>调车表还没填角度</b><span>先填你车上现在的数，或者套用起步值，给出的改法才准。</span></div><a class="btn small primary" href="#/setup">去填</a></div>` : ''}
    <div class="trial-cols"><div class="tc"><h3>先查这几样</h3><ul>${sym.check.map((c, i) => `<li><label><input type="checkbox" data-ck="${i}"${(trial.ck || []).includes(i) ? ' checked' : ''}><i></i><span>${c}</span></label></li>`).join('')}</ul></div>${card}</div>
    <details class="fine"><summary>依据</summary><p>改法是方向，不是定量。来自国内车友的帖子和视频、电调说明书，个别参考 1/10。领先轮的角度是按外倾、后倾和打角算的，没算主销内倾和车身侧倾。</p>${srcLinks(sym.src)}</details></section>`;
  $$('[data-ck]').forEach(x => x.onchange = () => { const i = +x.dataset.ck, a = new Set(trial.ck || []); x.checked ? a.add(i) : a.delete(i); setTrial({ ...trial, ck: [...a] }); });
  const line = s => onCar ? s.title : manual ? `${stepWord(s)}（${amount}）` : `${TITLES[s.k]} ${fullVal(s.k, from)} → ${fullVal(s.k, to)}`;
  const put = (k, v) => { if (!manual) { board[k] = v; if (CTL_BY[k][6] === 'size') store.set('mineSet', true); saveBoard(); } };
  $$('[data-t]').forEach(b => b.onclick = () => {
    const a = b.dataset.t;
    if (a === 'quit') setTrial(null);
    if (a === 'more') setTrial({ ...trial, ok: false });
    if (a === 'skip') setTrial({ ...trial, done: [...trial.done, stepKey(st)] });
    if (a === 'go') { put(st.k, to); setTrial({ ...trial, cur: { k: st.k, d: st.d, id: st.id, title: st.title, why: st.why, from, to, manual } }); }
    if (a === 'cancel') { put(st.k, from); setTrial({ ...trial, cur: null }); }
    trialPage(); $('.ts')?.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
  });
  $$('[data-r]').forEach(b => b.onclick = () => {
    const res = b.dataset.r;
    addLog(line(st), { ok: '好了', same: '没变化', bad: '更糟' }[res], sym.t, { res });
    if (res !== 'ok') put(st.k, from);
    setTrial({ ...trial, cur: null, ok: res === 'ok', done: [...trial.done, stepKey(st)] });
    toast(res === 'ok' ? '记下了' : onCar ? '记下了，试下一个' : manual ? '记下了，记得在车上改回去' : `记下了，${TITLES[st.k]}已改回 ${fullVal(st.k, from)}，车上也要改回去`);
    trialPage();
  });
}
/* ---------- 记录 ---------- */
const SHEET = CTL.map(c => [c[0], TITLES[c[0]]]);
const sheetText = (b, name) => [`调车表${name ? '：' + name : ''}`, ...SHEET.filter(([k]) => b[k] != null && !isUnset(k, b[k])).map(([k, l]) => `${l} ${fullVal(k, b[k])}`), `轮胎 ${rig.tireD} × ${rig.tireW} mm，${rig.scale}`, '24cheke.com 调车板'].join('\n');
function logPage() {
  const logs = store.get('toolLogs', []);
  const diff = l => { const b = SetupBoard.validate(l.board || {}); if (!b) return null; return SHEET.filter(([k]) => b[k] !== board[k]).map(([k, n]) => `<li>${n} <b>${fullVal(k, b[k])}</b> <span>现在 ${fullVal(k, board[k])}</span></li>`).join(''); };
  window.DOU_I18N?.protect(logs.flatMap(l => l.res ? [l.fields.car] : Object.values(l.fields)));
  app.innerHTML = `${setupTabs(2)}<h1 class="sr-only">记录</h1><section class="wrap log-page"><div class="log-acts"><button class="btn primary" type="button" id="noteBtn">记一笔</button><button class="btn secondary" type="button" id="copySheet">复制现在的调车表</button></div>
    <form class="note-form" id="noteForm" hidden><textarea id="noteText" maxlength="300" rows="3" placeholder="比如：换了硬胎，地毯场地，尾巴稳多了" aria-label="记录内容" required></textarea><div class="ts-btns"><button class="btn primary small">保存</button><span class="muted">会连同现在的调车表一起存</span></div></form>
    ${logs.length ? `<ol class="tl">${logs.map(l => { const d = diff(l), r = l.res || ''; return `<li class="r-${r || 'note'}"><header><time>${esc(l.ms ? ago(l.ms) : l.date)}</time>${l.fields.car ? `<span>${esc(l.fields.car)}</span>` : ''}</header><p><b>${esc(l.fields.change)}</b></p>${r ? `<p class="tl-res">${esc(l.fields.before)}：<em>${esc(l.fields.after)}</em></p>` : l.fields.after ? `<p class="tl-res">${esc(l.fields.after)}</p>` : ''}
      ${d == null ? '' : `<details><summary>${d ? '和现在的设定比' : '和现在的设定一样'}</summary>${d ? `<ul>${d}</ul>` : ''}<div class="mini-actions">${d ? `<button class="btn small secondary" type="button" data-load="${esc(l.id)}">用回这组设定</button>` : ''}<button class="btn small danger" type="button" data-del="${esc(l.id)}">删除</button></div></details>`}</li>`; }).join('')}</ol>`
    : `<div class="empty small"><b>还没有记录。</b>去「试车」走一遍，每一步都会自动记在这里。<br><a class="btn secondary small" href="#/setup?tab=trial">去试车</a></div>`}
    <p class="muted small-note">记录存在这台设备的浏览器里，最多 200 条。</p></section>`;
  $('#noteBtn').onclick = () => { $('#noteForm').hidden = !$('#noteForm').hidden; if (!$('#noteForm').hidden) $('#noteText').focus(); };
  $('#noteForm').onsubmit = e => { e.preventDefault(); const t = $('#noteText').value.trim(); if (!t) return; addLog(t, ''); toast('记下了'); logPage(); };
  $('#copySheet').onclick = () => copy(sheetText(board, gCar()?.name));
  $$('[data-load]').forEach(b => b.onclick = () => { const l = logs.find(x => x.id === b.dataset.load), v = SetupBoard.validate(l.board); if (!v) return toast('这条记录的尺寸无效'); board = v; saveBoard(); toast('已用回这组设定，可以在调车页撤销'); logPage(); });
  $$('[data-del]').forEach(b => b.onclick = () => { if (!confirm('删除这条记录？')) return; store.set('toolLogs', logs.filter(x => x.id !== b.dataset.del)); logPage(); });
}
function bindRig() {
  const seg = $('#scaleSeg');
  const mark = () => { $$('#scaleSeg button').forEach(b => b.classList.toggle('on', b.dataset.scale === rig.scale)); moveSeg(seg); };
  seg.onclick = e => { const b = e.target.closest('[data-scale]'); if (!b) return; rig.scale = b.dataset.scale; rig.tireD = SCALES[rig.scale].d; rig.tireW = SCALES[rig.scale].w; $('#tireD').value = rig.tireD; $('#tireW').value = rig.tireW; mark(); saveRig(); };
  [['tireD', 10, 120], ['tireW', 3, 60]].forEach(([k, lo, hi]) => $('#' + k).oninput = e => { const v = parseFloat(e.target.value); if (v >= lo && v <= hi) { rig[k] = v; saveRig(); } });
  mark();
}
function srcLinks(keys) { return `<div class="src-row">${keys.map(k => `<a href="${esc(SRC[k][1])}" target="_blank" rel="noopener">${esc(SRC[k][0])} ↗</a>`).join('')}</div>`; }
function loadCarToBoard(c, rerender = true) {
  boardCar = c.id; rig.shellOn = true; store.set('rig', rig); saveBoard();
  if (rerender) { if (route().name === 'setup') setup(); else location.hash = '#/setup'; toast('已叠加「' + c.name + '」，黄色的是车壳'); }
}
function applyShellToChassis(c) {
  if (c.wb) board.wheelbase = Math.min(300, Math.max(50, c.wb));
  if (c.ft) board.frontTrack = Math.min(250, Math.max(30, c.ft));
  if (c.rt) board.rearTrack = Math.min(250, Math.max(30, c.rt));
  saveBoard();
}
let boardHist = [], histT = 0, histPrev = null;
const boardSnap = () => JSON.stringify([board, boardCar]);
function saveBoard() {
  const now = Date.now(), cur = boardSnap();
  if (histPrev == null) histPrev = JSON.stringify([store.get('board', DEFAULT_BOARD), store.get('boardCar', null)]);
  if (cur !== histPrev) { if (now - histT > 900) { boardHist.push(histPrev); if (boardHist.length > 40) boardHist.shift(); } histT = now; histPrev = cur; }
  store.set('board', board); store.set('boardCar', boardCar); drawBoard(); garageTouch(); renderShellBox(); syncUndo();
}
function syncUndo() { const b = $('#undoBtn'); if (b) b.hidden = !boardHist.length; }
function undoBoard() {
  const h = boardHist.pop(); if (!h) return; const [b, c] = JSON.parse(h);
  board = SetupBoard.validate(b) || { ...DEFAULT_BOARD }; boardCar = c && BY_ID.has(c) ? c : null; histPrev = boardSnap(); histT = 0;
  store.set('board', board); store.set('boardCar', boardCar); garageTouch();
  if ($('#tDial')) { tuner.pos = board[focusK]; syncTuner(); drawBoard(); renderShellBox(); } syncUndo(); toast('已撤销上一步');
}
function renderShellBox() {
  const box = $('#shellBox'); if (!box) return; const c = boardCar && BY_ID.get(boardCar);
  if (!c) { box.innerHTML = `<button class="pick-car" type="button" data-sb="pick"><div><b>叠一款车壳上来</b><span>看轮子和轮眉对不对得正</span></div>${I.arrow}</button>`; return; }
  const f = fitOf(c, pick3(board));
  box.innerHTML = `<div class="sb-top">${img(c.thumb, '')}<div><b>${esc(c.name)}</b><span class="g-${f.g}">${FIT_WORD[f.g]}</span></div><button type="button" class="sb-x" data-sb="clear" aria-label="移除车壳">${I.x}</button></div>${f.g === 'na' ? '' : fitRows(f)}
    <div class="sb-btns"><button type="button" class="t-chip" data-sb="copy">底盘设成车壳尺寸</button><button type="button" class="t-chip" data-sb="pick">换一款</button></div>`;
}
let shownBoard = null, boardRaf = 0, boardHits = [];
// Board redraws are eased: the drawn values glide toward the real ones, so wheels move smoothly.
function drawBoard() { if ($('#board') && !boardRaf) boardRaf = requestAnimationFrame(renderBoard); }
function renderBoard() {
  boardRaf = 0;
  const canvas = $('#board'); if (!canvas) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!shownBoard || reduce) shownBoard = { ...board };
  let moving = false;
  for (const k in board) { const d = board[k] - shownBoard[k]; if (Math.abs(d) > .02) { shownBoard[k] += d * .32; moving = true; } else shownBoard[k] = board[k]; }
  const vals = Object.fromEntries(Object.entries(shownBoard).map(([k, v]) => [k, Math.round(v * 10) / 10]));
  const rect = canvas.getBoundingClientRect(), dpr = devicePixelRatio || 1;
  if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) { canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr); }
  const ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const ok = isCal();
  const sc = boardCar && rig.shellOn && BY_ID.get(boardCar);
  // Uncalibrated: shrink the preview so the whole car (and the shell, if any) fits the board.
  const lenMm = Math.max(board.wheelbase + rig.tireD + 30, sc && sc.len ? sc.len + 10 : 0);
  const fit = Math.max(1.2, Math.min(3.78, (rect.height - 70) / lenMm, (rect.width - 90) / (Math.max(board.frontTrack, board.rearTrack) + rig.tireW * 2 + 40)));
  const g = SetupBoard.draw(ctx, rect.width, rect.height, ok ? cal.scale : { x: fit, y: fit }, vals, ok, null, null, false, null,
    { tire: { w: rig.tireW, d: rig.tireD }, focus: focusK, shell: sc && sc.wb ? { wb: sc.wb, ft: sc.ft, rt: sc.rt, len: sc.len, name: sc.name } : null });
  boardHits = g.hits || []; canvas.dataset.hits = JSON.stringify(boardHits.map(h => [h.k, Math.round((h.x1 + h.x2) / 2), Math.round((h.y1 + h.y2) / 2)]));
  const st = $('#boardStatus');
  if (st) { st.classList.toggle('ok', ok); st.classList.toggle('warn', !ok); st.innerHTML = '<i></i>' + (ok ? '已校准 · 1:1' : '未校准 · 尺寸仅示意') + (g.fits ? '' : ' · 超出屏幕'); $('#calBtn')?.classList.toggle('need', !ok); }
  const rs = $('#rigSum'); if (rs) rs.textContent = `${rig.scale} · ${rig.tireD} × ${rig.tireW} mm`;
  if (moving) boardRaf = requestAnimationFrame(renderBoard);
}
const CARD = [54, 85.6];   // every bank / ID card (ISO ID-1), mm
function calibrate() {
  let mode = 'card', x = cal?.scale.x || 5.2, y = cal?.scale.y || x;   // px per mm
  const el = document.createElement('div'); el.className = 'cal cal2';
  document.body.appendChild(el); document.body.classList.add('locked');
  const close = () => { el.remove(); document.body.classList.remove('locked'); };
  const upd = () => {
    if (mode === 'card') { const land = el.dataset.land === '1', c = $('.cc', el); c.style.width = CARD[land ? 1 : 0] * x + 'px'; c.style.height = CARD[land ? 0 : 1] * x + 'px'; $('#cs', el).value = x; }
    else { $('.cal-x', el).style.width = x * 50 + 'px'; $('.cal-y', el).style.height = y * 50 + 'px'; $('#calx', el).value = x; $('#caly', el).value = y; }
  };
  const step = (id, v, l) => `<div class="stepper"><button data-c="${id}" data-d="-.02" type="button" aria-label="${l}小一点">−</button><input type="range" id="${id}" min="1.6" max="12" step=".01" value="${v}" aria-label="${l}"><button data-c="${id}" data-d=".02" type="button" aria-label="${l}大一点">+</button></div>`;
  const draw = () => {
    el.dataset.land = innerHeight < 620 && innerWidth > 640 ? '1' : '0';
    el.innerHTML = mode === 'card' ? `<div class="cc-stage"><div class="cc"><p>把一张银行卡或身份证<br>贴着左上角放在屏幕上</p></div></div>
      <div class="cal-ctl"><p>拖滑块，让绿框和卡片一样大。</p>${step('cs', x, '卡片')}`
      : `<div class="cal-stage"><div class="cal-x"></div><div class="cal-y"></div><p>把尺子贴在屏幕上，让两条绿线都正好是 <b>5 cm</b>。</p></div><div class="cal-ctl"><p>横向</p>${step('calx', x, '横向')}<p>纵向</p>${step('caly', y, '纵向')}`;
    el.insertAdjacentHTML('beforeend', ''); const ctl = $('.cal-ctl', el);
    ctl.insertAdjacentHTML('beforeend', `<div class="cal-btns"><button class="link-btn" type="button" data-m>${mode === 'card' ? '手边没卡，用尺子' : '改用银行卡'}</button><span><button class="btn secondary" type="button" data-no>取消</button><button class="btn primary" type="button" data-yes>对齐了</button></span></div>`);
    upd();
  };
  el.addEventListener('input', e => { const v = +e.target.value; if (e.target.id === 'cs') x = y = v; if (e.target.id === 'calx') x = v; if (e.target.id === 'caly') y = v; upd(); });
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-c]'); if (b) { const d = +b.dataset.d, k = b.dataset.c, lim = v => Math.max(1.6, Math.min(12, v)); if (k !== 'caly') x = lim(x + d); if (k === 'cs') y = x; if (k === 'caly') y = lim(y + d); return upd(); }
    if (e.target.closest('[data-m]')) { mode = mode === 'card' ? 'ruler' : 'card'; if (mode === 'card') y = x; return draw(); }
    if (e.target.closest('[data-no]')) return close();
    if (e.target.closest('[data-yes]')) { const s = SetupBoard.calibration(x * 50, y * 50); if (!s) return toast('数值超出范围'); cal = { scale: s, key: screenKey() }; store.set('calibration', cal); close(); drawBoard(); toast('校准好了，画板现在是 1:1'); }
  });
  draw();
}

/* ---------- detail sheet ---------- */
const sheet = $('#sheet');
let sheetOpen = false;
function topView(c, m) {
  const wb = c.wb || 100, ft = c.ft || 80, rt = c.rt || 80, len = c.len || wb + 80;
  const bodyW = Math.max(ft, rt) + 8, W = Math.max(bodyW, m ? Math.max(m.frontTrack, m.rearTrack) + 12 : 0) + 64, H = len + 30;
  const fy = -wb / 2, ry = wb / 2, front = -len / 2, w2 = bodyW / 2, l2 = len / 2;
  const body = `M${-w2 + 16} ${front} Q0 ${front - 7} ${w2 - 16} ${front} Q${w2 - 2} ${front + 3} ${w2} ${front + 26} L${w2 - 3} -4 L${w2} ${ry - 20} L${w2} ${l2 - 14} Q${w2 - 1} ${l2} ${w2 - 13} ${l2} L${-w2 + 13} ${l2} Q${-w2 + 1} ${l2} ${-w2} ${l2 - 14} L${-w2} ${ry - 20} L${-w2 + 3} -4 L${-w2} ${front + 26} Q${-w2 + 2} ${front + 3} ${-w2 + 16} ${front}Z`;
  const arch = (x, y) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => `M${x + a * 7 - a * 4} ${y + b * 16}H${x + a * 7}V${y + b * 16 - b * 5}`).join('');
  const arches = [[-ft / 2, fy], [ft / 2, fy], [-rt / 2, ry], [rt / 2, ry]].map(p => arch(...p)).join('');
  const f = m && fitOf(c, m), col = (a) => a == null ? '#f5f5f7' : Math.abs(a) <= FIT_OK ? '#00ff66' : Math.abs(a) <= FIT_NEAR ? '#ffc66d' : '#8e8e93';
  const tire = (x, y, k) => `<rect x="${x - 5}" y="${y - 14}" width="10" height="28" rx="3" fill="${k}" fill-opacity="${m ? .85 : 1}"/>`;
  const wh = m ? [[-m.frontTrack / 2, -m.wheelbase / 2, f.f], [m.frontTrack / 2, -m.wheelbase / 2, f.f], [-m.rearTrack / 2, m.wheelbase / 2, f.r], [m.rearTrack / 2, m.wheelbase / 2, f.r]].map(([x, y, d]) => tire(x, y, col(d == null ? f.w : Math.max(Math.abs(d), Math.abs(f.w))))).join('')
    : [[-ft / 2, fy], [ft / 2, fy], [-rt / 2, ry], [rt / 2, ry]].map(([x, y]) => tire(x, y, '#f5f5f7')).join('');
  return `<svg class="topview" viewBox="${-W / 2} ${-H / 2} ${W} ${H}" role="img" aria-label="俯视尺寸示意">
    <path d="${body}" fill="rgba(255,255,255,.035)" stroke="rgba(255,255,255,.38)" stroke-width="1"/>
    ${wh}<path d="${arches}" stroke="#f5f5f7" stroke-width="1.2"/>
    <g stroke="rgba(255,255,255,.45)" stroke-width=".7"><path d="M${-ft / 2} ${fy}H${ft / 2}M${-rt / 2} ${ry}H${rt / 2}"/><path d="M${w2 + 11} ${fy}V${ry}M${w2 + 8} ${fy}h6M${w2 + 8} ${ry}h6"/></g>
    <text x="0" y="${fy - 5}" text-anchor="middle">${dim(c.ft)}</text><text x="0" y="${ry - 5}" text-anchor="middle">${dim(c.rt)}</text><text x="${w2 + 16}" y="3">${dim(c.wb)}</text>
  </svg>`;
}
function fitRows(f) {
  const row = (l, d, txt) => `<div class="fg"><span>${l}</span><div class="fg-bar"><i style="left:${d == null ? 50 : 50 + Math.max(-1, Math.min(1, d / 8)) * 48}%" class="${d == null ? 'na' : Math.abs(d) <= FIT_OK ? 'ok' : Math.abs(d) <= FIT_NEAR ? 'near' : 'far'}"></i></div><b>${txt}</b></div>`;
  const side = d => d == null ? '没数据' : d === 0 ? '对正' : `每边${d > 0 ? '凸' : '缩'} ${Math.abs(d)}`;
  return `<div class="fgs">${row('轴距', f.w, f.w === 0 ? '一样' : `你的车${f.w > 0 ? '长' : '短'} ${Math.abs(f.w)}`)}${row('前轮', f.f, side(f.f))}${row('后轮', f.r, side(f.r))}</div>`;
}
/* does this shell fit my car? verdict + three difference gauges + top view */
function fitPanel(c) {
  const m = mine(), f = fitOf(c, m);
  if (!m) return `<div class="fitp none"><div class="fitp-main"><h3>能上你的车吗？</h3><p>填一次你车的轴距和轮距，这里直接告诉你差几毫米。</p><button class="btn primary" data-mine>填我的车尺寸</button></div><div class="fitp-view">${topView(c)}</div></div>`;
  const say = { ok: '对得上你的车', near: '要微调才对得上', far: '和你的车差得多', na: '这款缺轴距，没法比' }[f.g];
  return `<div class="fitp g-${f.g}"><div class="fitp-main"><h3>${say}</h3>
    ${f.g === 'na' ? '' : fitRows(f)}
    <p class="fitp-note">单位 mm，按你的车 ${m.wheelbase} / ${m.frontTrack} / ${m.rearTrack} 比，差 ${FIT_OK} 以内算对得上。只是尺寸参考，装之前请实物核对。</p><button class="link-btn" data-mine>改我的车尺寸</button></div>
    <div class="fitp-view">${topView(c, m)}<p><i class="k1"></i>车壳轮眉 <i class="k2"></i>你的车轮</p></div></div>`;
}
/* ---------- similar shells ---------- */
function similarCars(c, n = 10) {
  const scored = [];
  for (const x of CARS) {
    if (x.id === c.id) continue;
    let score;
    if (c.wb && x.wb) {
      score = Math.abs(x.wb - c.wb) * 1.5;
      score += (c.ft && x.ft) ? Math.abs(x.ft - c.ft) * 0.6 : 3;
      score += (c.rt && x.rt) ? Math.abs(x.rt - c.rt) * 0.6 : 3;
      if (Math.abs(x.wb - c.wb) > 8) continue;           // too far to share a chassis setup
    } else if (c.model !== '其他' && x.model === c.model) score = 20;
    else continue;
    if (c.model !== '其他' && x.model === c.model) score -= 4;
    if (x.brand === c.brand) score -= 0.5;
    if (!!x.wide !== !!c.wide) score += 3;
    score -= Math.min(2, Math.log10(1 + (x.views || 0) + 3 * likeCount(x)) * 0.5); // light tie-break by popularity
    scored.push([score, x]);
  }
  scored.sort((a, b) => a[0] - b[0]);
  let out = scored.slice(0, n).map(s => s[1]);
  if (!out.length) out = [...CARS].filter(x => x.id !== c.id).sort((a, b) => b.views - a.views).slice(0, Math.min(n, 6));
  return out;
}
function simCard(c, x) {
  const f = (a, b) => { if (a == null || b == null) return null; const d = Math.round((b - a) * 10) / 10; return d === 0 ? '±0' : (d > 0 ? '+' : '−') + Math.abs(d); };
  const parts = [['轴距', f(c.wb, x.wb)], ['前', f(c.ft, x.ft)], ['后', f(c.rt, x.rt)]].filter(p => p[1] != null);
  const close = c.wb && x.wb && Math.abs(x.wb - c.wb) <= 1 && (!c.ft || !x.ft || Math.abs(x.ft - c.ft) <= 2);
  const same = c.model !== '其他' && x.model === c.model;
  return `<div class="sim-item">${card(x)}<div class="sim-diff">${close ? '<span class="pill sim-tag">几乎同尺寸</span>' : same ? '<span class="pill sim-tag soft">同车型</span>' : ''}${parts.length ? `<span>${parts.map(p => `${p[0]} <b>${p[1]}</b>`).join(' · ')} <small>mm</small></span>` : ''}</div></div>`;
}
function salePanel(c) {
  const mine = remote && (myCars.has(c.id) || isAdmin);
  if (!c.forSale) return mine ? `<div class="sale-own"><div><b>想出这款壳，或者接这款的代工？</b><span class="muted">在闲鱼挂好后填上链接，详情页会出现一键跳转按钮，并进在售或代工专区。</span></div><button class="btn secondary" data-sale-edit="${esc(c.id)}">挂到闲鱼</button></div>` : '';
  const K = kindOf(c), job = c.saleKind === 'commission';
  return `<div class="sale-panel${job ? ' job' : ''}" id="salePanel">
    <div class="sale-info"><span class="pill ${K.pill}">${K.tag}</span>${c.salePrice != null ? `<b class="sale-price">${job ? '<em>参考价</em>' : ''}<small>¥</small>${fmtPrice(c.salePrice)}</b>` : `<b class="sale-price nop">${K.priceNone}</b>`}
      <p class="muted">@${esc(c.by)} ${K.line}${c.saleMs ? `，${ago(c.saleMs)}挂出` : ''}。${job ? '价格和工期在闲鱼跟 TA 确认，' : ''}交易在闲鱼完成，本站不经手，请走闲鱼担保交易。</p>${goneCount?.get(c.id) ? `<p class="sale-gone-note">${mine ? '有车友反馈这条链接已经卖掉或失效。确实卖掉了，点下面的「' + K.off + '」就行。' : '有车友反馈这条链接可能已经卖掉或失效。'}</p>` : ''}</div>
    <div class="sale-btns"><button class="btn xianyu" data-go-sale="${esc(c.id)}">${I.fish}${K.btn}</button></div>
    ${remote && !myCars.has(c.id) ? `<div class="sale-fb">${goneCount ? `<button class="link-btn" data-gone="${esc(c.id)}">已经卖掉了？告诉大家</button>` : ''}<button class="link-btn" data-report-sale="${esc(c.id)}">链接有问题？举报</button></div>` : ''}
    ${mine ? `<div class="sale-manage"><button class="btn small secondary" data-sale-edit="${esc(c.id)}">${K.edit}</button><button class="btn small secondary" data-sale-off="${esc(c.id)}">${K.off}</button></div>` : ''}
  </div>`;
}
const IS_PHONE = /Android|iPhone|iPad|iPod|HarmonyOS/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
function goSaleDialog(id) {
  const c = BY_ID.get(id); if (!c || !c.forSale) return;
  const el = document.createElement('div'); el.className = 'cal';
  el.innerHTML = `<div class="login-card sale-card go-sale" role="dialog" aria-modal="true" aria-labelledby="goTitle"><h2 id="goTitle">注意提防诈骗</h2><p class="go-warn">你将离开本站去闲鱼。商品和链接由车友自行发布，交易由买卖双方自行负责。如遇诈骗或纠纷，与本网站无关，本站不承担责任。</p>
    <ul class="go-tips"><li>只在闲鱼 App 里付款，确认收货前钱由平台保管。</li><li>不加微信、QQ，不扫卖家发的收款码。</li><li>卖家在聊天里另外发来的付款链接，不要点。</li></ul>
    <div id="goActs" class="go-acts"><button type="button" class="btn xianyu" disabled>正在核对链接…</button></div>
    <p class="muted go-state" id="goState" role="status"></p>
    ${goneCount && remote && !myCars.has(id) ? `<button type="button" class="link-btn go-gone" id="goGone">打开后发现已经卖掉了？点这里反馈</button>` : ''}
    <button type="button" class="btn secondary" id="goClose">取消</button></div>`;
  document.body.appendChild(el);
  const close = () => { el.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  el.addEventListener('click', e => { if (e.target === el) close(); });
  $('#goClose', el).onclick = close; $('#goClose', el).focus();
  if ($('#goGone', el)) $('#goGone', el).onclick = () => { close(); reportGone(id); };
  checkSaleLink(c.saleUrl).then(d => {
    const acts = $('#goActs', el), state = $('#goState', el);
    if (d.ok === false) { acts.innerHTML = ''; state.textContent = '这条链接打开后不是闲鱼商品，已拦下。可以在车壳详情页举报它。'; return; }
    const web = d.id ? itemUrl(d.id) : c.saleUrl;
    const copyLink = () => (navigator.clipboard ? navigator.clipboard.writeText(web) : Promise.reject()).then(() => true, () => false);
    if (IS_PHONE && !IN_WECHAT) {
      acts.innerHTML = `<button type="button" class="btn xianyu" id="goApp">${I.fish}打开闲鱼 App</button><button type="button" class="btn secondary" id="goCopy">复制链接</button>`;
      $('#goApp', el).onclick = async () => {
        const copied = copyLink();                       // before leaving the page, so the fallback is ready
        location.href = d.id ? 'fleamarket://item?id=' + d.id : 'fleamarket://';
        const ok = await copied;
        setTimeout(() => { if (!document.hidden && el.isConnected) state.textContent = ok ? '没有自动打开？链接已复制，手动打开闲鱼 App，粘贴到搜索框。' : '没有自动打开？点「复制链接」，再手动打开闲鱼 App，粘贴到搜索框。'; }, 1800);
      };
    } else if (IN_WECHAT) {
      acts.innerHTML = `<button type="button" class="btn xianyu" id="goCopy">复制链接</button>`;
      state.textContent = '微信里不能直接打开闲鱼。复制链接后打开闲鱼 App，粘贴到搜索框；或者点右上角「…」用浏览器打开本页。';
    } else {
      acts.innerHTML = `<a class="btn xianyu" href="${esc(web)}" target="_blank" rel="noopener noreferrer nofollow">${I.fish}打开闲鱼官网</a><button type="button" class="btn secondary" id="goCopy">复制链接</button>`;
    }
    if (!d.id && !state.textContent) state.textContent = IS_PHONE ? '没能直接定位到商品：打开闲鱼后，把已复制的链接粘贴到搜索框。' : '没能核对这条链接，打开后请确认是闲鱼的商品页。';
    $('#goCopy', el).onclick = async () => toast(await copyLink() ? '已复制' : '复制失败');
    acts.firstElementChild.focus();
  });
}
// 「已经卖掉了」：闲鱼不对外提供商品状态，只能靠点进去的人反馈。第 2 位反馈时服务器自动下架，不封链接。
async function reportGone(id) {
  const c = BY_ID.get(id); if (!c || !sb) return;
  if (!loggedIn()) return authDialog('login', { stay: true });
  if (!confirm('确定这条闲鱼链接已经卖掉或失效了吗？')) return;
  const { data, error } = await sb.rpc('cs_sale_gone', { p_car: id, p_token: TOKEN });
  if (error) return toast(error.message || '反馈失败');
  if (data) { goneCount?.delete(id); Object.assign(c, { forSale: false, saleUrl: '', salePrice: null, saleKind: 'sale', saleMs: 0 }); }
  else goneCount?.set(id, (goneCount.get(id) || 0) + 1);
  toast(data ? '谢谢反馈，已自动下架' : '谢谢反馈，已经提醒卖家');
  if (sheetOpen && route().name === 'car') openDetail(id);
}
function reportDialog(id) {
  const c = BY_ID.get(id); if (!c || !sb) return;
  if (!loggedIn()) return authDialog('login', { stay: true });
  const el = document.createElement('div'); el.className = 'cal';
  el.innerHTML = `<form class="login-card sale-card" novalidate><h2>举报闲鱼链接</h2><p class="muted">满 3 位车友举报，链接会自动下架。</p>
    <div class="report-opts">${[['phishing', '钓鱼网站或假闲鱼页面'], ['offsite', '要求加微信、站外付款'], ['fake', '假货、盗图或货不对板'], ['other', '其他问题']].map(([k, t]) => `<label><input type="radio" name="why" value="${k}"><span>${t}</span></label>`).join('')}</div>
    <p class="login-err" id="rErr" role="alert"></p><div style="display:flex;gap:10px"><button type="button" class="btn secondary" id="rCancel">取消</button><button class="btn primary" type="submit">提交举报</button></div></form>`;
  document.body.appendChild(el);
  el.addEventListener('click', e => { if (e.target === el) el.remove(); });
  $('#rCancel', el).onclick = () => el.remove();
  $('.report-opts', el).onchange = () => { $('#rErr', el).textContent = ''; };
  $('form', el).onsubmit = async e => {
    e.preventDefault();
    const why = $('input[name=why]:checked', el)?.value, btn = $('[type=submit]', el);
    if (!why) { $('#rErr', el).textContent = '请选择举报原因'; return; }
    btn.disabled = true;
    const { data, error } = await sb.rpc('cs_report_sale', { p_car: id, p_token: TOKEN, p_reason: why });
    btn.disabled = false;
    if (error) { $('#rErr', el).textContent = error.message || '举报失败'; return; }
    el.remove(); toast(data ? '已举报，链接已自动下架' : '已收到举报，谢谢');
    if (data) { Object.assign(c, { forSale: false, saleUrl: '', salePrice: null, saleKind: 'sale', saleMs: 0 }); if (sheetOpen && route().name === 'car') openDetail(id); }
  };
}
function saleDialog(id) {
  const c = BY_ID.get(id); if (!c || !sb) return;
  let kind = c.forSale ? (c.saleKind || 'sale') : 'sale';
  const el = document.createElement('div'); el.className = 'cal';
  el.innerHTML = `<form class="login-card sale-card" novalidate><h2>${c.forSale ? KIND[kind].edit : '挂到闲鱼'}</h2><p class="muted">${esc(c.name)}</p>
    <div class="kind-pick" role="radiogroup" aria-label="挂单类型"><button type="button" data-kind="sale">在售<small>卖这款壳</small></button><button type="button" data-kind="commission">代工展示<small>这是我的作品，接代工</small></button></div>
    <label class="f"><span>闲鱼链接 <i>*</i></span><textarea id="sUrl" rows="2" placeholder="在闲鱼商品页点「分享 → 复制链接」，整段粘贴进来就行">${esc(c.saleUrl)}</textarea></label>
    <label class="f"><span id="sPriceLab">价格</span><div class="unit"><input id="sPrice" inputmode="decimal" value="${c.salePrice ?? ''}"><em>元</em></div></label>
    <p class="login-err" id="sErr"></p><div style="display:flex;gap:10px"><button type="button" class="btn secondary" id="sCancel">取消</button><button class="btn primary" type="submit">保存</button></div></form>`;
  document.body.appendChild(el);
  const paint = () => { $$('[data-kind]', el).forEach(b => { b.classList.toggle('on', b.dataset.kind === kind); b.setAttribute('aria-checked', b.dataset.kind === kind); });
    $('#sPriceLab', el).innerHTML = `${KIND[kind].priceLabel} <small class="muted">选填</small>`; $('#sPrice', el).placeholder = `不填就显示「${KIND[kind].priceNone}」`; };
  paint();
  $('.kind-pick', el).onclick = e => { const b = e.target.closest('[data-kind]'); if (b) { kind = b.dataset.kind; paint(); } };
  el.addEventListener('click', e => { if (e.target === el) el.remove(); });
  $('#sCancel', el).onclick = () => el.remove();
  $('form', el).onsubmit = async e => {
    e.preventDefault();
    const url = pickSaleUrl($('#sUrl', el).value), pr = $('#sPrice', el).value.trim(), err = $('#sErr', el);
    if (!url) { err.textContent = '没找到闲鱼链接，请在闲鱼商品页点「分享 → 复制链接」再粘贴'; return; }
    if (pr && !(parseFloat(pr) >= 0 && parseFloat(pr) <= 99999)) { err.textContent = '价格需要是 0–99999 的数字'; return; }
    const btn = $('[type=submit]', el); btn.disabled = true; btn.textContent = '正在核对链接…'; err.textContent = '';
    const safe = await vetSaleUrl(url); btn.disabled = false; btn.textContent = '保存';
    if (!safe) { err.textContent = NOT_ITEM; return; }
    if (await setSale(id, true, safe, pr ? +parseFloat(pr).toFixed(2) : null, kind)) { el.remove(); toast(KIND[kind].done); }
  };
  setTimeout(() => $('#sUrl', el).focus(), 50);
}
async function setSale(id, on, url = '', price = null, kind = 'sale') {
  const { error } = await sb.rpc('cs_set_sale', { p_id: id, p_token: TOKEN, p_on: on, p_url: url, p_price: price, p_kind: kind });
  if (error) { toast(error.message || '保存失败'); return false; }
  const c = BY_ID.get(id), was = c?.saleUrl;
  if (c) { if (on && !c.forSale) c.saleMs = Date.now(); Object.assign(c, { forSale: on, saleUrl: on ? url : '', salePrice: on ? price : null, saleKind: on ? kind : 'sale' }); if (!on) c.saleMs = 0; if (!on || url !== was) goneCount?.delete(id); }
  if (sheetOpen && route().name === 'car') { const sc = $('.sheet-body'), st = sc.scrollTop; openDetail(id); sc.scrollTop = st; }
  return true;
}
let openFrom = null;   // the card picture that was tapped: it grows into the detail photo
function openDetail(id) {
  const from = openFrom; openFrom = null;
  if (from && from.isConnected && !sheetOpen && document.startViewTransition && !reduceMotion) {
    const root = document.documentElement; root.classList.add('vt-car'); sheet.classList.add('instant'); from.style.viewTransitionName = 'carpic';
    const vt = document.startViewTransition(() => { from.style.viewTransitionName = ''; showDetail(id); const g = $('#gallery figure'); if (g) g.style.viewTransitionName = 'carpic'; });
    [vt.ready, vt.updateCallbackDone].forEach(p => p.catch(() => {}));
    vt.finished.catch(() => {}).then(() => { root.classList.remove('vt-car'); sheet.classList.remove('instant'); const g = $('#gallery figure'); if (g) g.style.viewTransitionName = ''; });
    return;
  }
  showDetail(id);
}
function showDetail(id) {
  const c = BY_ID.get(id); if (!c) { if (!carsReady) return; toast('这款车壳不存在'); return closeDetail(); }
  if (c.kit) {
    $('#sheetBody').innerHTML = kitDetail(c); openSheet(); if ($('#simShelf')) bindShelf($('#simShelf'));
    $('#gallery').onclick = e => { if (e.target.closest('[data-lb]')) openLightbox([c.img], 0); };
    detailFor = { id, auth: loggedIn() }; return;
  }
  const imgs = [c.cover, c.finished, c.scan, ...c.parts].filter(Boolean);
  const labels = [['封面', c.cover], ['成品照片', c.finished], ['宽体扫描图', c.scan]].filter(x => x[1]).map(x => x[0]).concat(c.parts.map((_, i) => `板件 ${i + 1}`));
  const related = similarCars(c, 10);
  $('#sheetBody').innerHTML = `
    <div class="d-hero"><div class="d-gallery" id="gallery">${imgs.map((s, i) => `<figure data-lb="${i}"${i ? '' : ` style="background-image:url('${esc(c.thumb)}')"`}><img src="${esc(s)}" alt="${esc(c.name)} ${labels[i]}" ${i ? 'loading="lazy"' : ''}><figcaption><span class="pill glass">${labels[i]}</span></figcaption></figure>`).join('')}</div>
      ${imgs.length > 1 ? `<div class="d-dots">${imgs.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div>` : ''}</div>
    <div class="d-content">
      <div class="d-title"><div><h2>${esc(c.name)}</h2><p class="d-kind">${[c.brand, c.model].filter(v => v !== '其他').map(esc).concat(c.wide ? '宽体' : []).join('，') || '其他'}</p></div>
        <div class="d-actions">
          <button class="btn secondary ic ${liked.has(id) ? 'liked' : ''}" data-like="${esc(id)}" aria-label="点赞">${I.heart}<span>${likeCount(c)}</span></button>
          <button class="btn secondary ic ${saved.has(id) ? 'saved' : ''}" data-save="${esc(id)}">${I.bookmark}<span>${saved.has(id) ? '已收藏' : '收藏'}</span></button>
          <button class="btn secondary ic" data-compare="${esc(id)}">${I.compare}<span>${compare.includes(id) ? '已在对比' : '加入对比'}</span></button>
          <button class="btn secondary ic" data-share="${esc(id)}">${I.share}<span>分享</span></button>
          <button class="btn primary" data-board="${esc(id)}">叠到调车板</button>
        </div></div>
      <div class="d-specs">${[['轴距', c.wb], ['前轮距', c.ft], ['后轮距', c.rt], ['车身长度', c.len]].filter(x => x[1]).map(([l, v]) => `<div><b>${v}<small>mm</small></b><span>${l}</span></div>`).join('') || '<div><span>这款还没有尺寸数据</span></div>'}</div>
      <div id="fitPanel">${fitPanel(c)}</div>
      ${salePanel(c)}
      ${c.note || c.wideLink ? `<div class="panel d-extra">
          ${c.note ? `<div><h3>备注</h3><p>${esc(c.note)}</p></div>` : ''}
          ${c.wideLink ? `<div><h3>宽体套件来源</h3><div class="linkrow"><span>${esc(c.wideLink)}</span><button class="btn small secondary" data-copy="${esc(c.wideLink)}">复制</button></div></div>` : ''}</div>` : ''}
      <a class="d-by" href="#/u/${encodeURIComponent(c.byId || c.by)}">${avatarHtml(c.avatar, c.by)}<span><b>@${esc(c.by)}</b> 量的，${fmtDate(c.time)}，${c.views} 次浏览</span></a>
      ${isAdmin || (remote && myCars.has(id)) ? `<div class="d-manage">${goneCount ? `<a class="btn small secondary" href="#/edit/${encodeURIComponent(id)}">修改资料</a>` : ''}${isAdmin ? `<button class="btn small secondary" data-hide-car="${esc(id)}">隐藏车壳</button>` : ''}${remote ? `<button class="btn small secondary danger" data-del-car="${esc(id)}">删除${isAdmin && !myCars.has(id) ? '车壳' : '我的投稿'}</button>` : ''}</div>` : ''}
      <div class="d-section" id="commentsBox"><h3>车友评论 <span class="muted" id="cmCount" style="font-size:17px;font-weight:500"></span></h3>
        ${!sb ? '' : !loggedIn() ? loginGate('登录后就能评论') : `<form class="composer" id="composer"><p class="composer-as">以 <b>${esc(myName())}</b> 的身份评论</p><div class="composer-row"><textarea id="cmText" maxlength="300" rows="1" placeholder="说点什么…" aria-label="评论内容" required></textarea><button class="btn primary small" type="submit">发送</button></div></form>`}
        <div class="comments" id="cmList"></div></div>
      ${related.length ? `<div class="d-section sim-section"><div class="sim-head"><h3>相似车壳推荐</h3><div class="shelf-btns"><button class="round" data-shelf="simShelf" data-dir="-1" aria-label="向左">${I.left}</button><button class="round" data-shelf="simShelf" data-dir="1" aria-label="向右">${I.arrow}</button></div></div><p class="muted sim-sub">${c.wb ? '按轴距、轮距和车型匹配，尺寸越接近越靠前，换壳基本不用改底盘。' : '这款车壳缺少尺寸数据，按同车型和热度推荐。'}</p><div class="shelf related sim-shelf" id="simShelf" style="padding-left:0;margin-left:0">${related.map(r => simCard(c, r)).join('')}</div></div>` : ''}
    </div>`;
  openSheet();
  if ($('#simShelf')) bindShelf($('#simShelf'));
  const gal = $('#gallery'), dots = $$('.d-dots i');
  gal.addEventListener('scroll', () => { const i = Math.round(gal.scrollLeft / gal.clientWidth); dots.forEach((d, j) => d.classList.toggle('on', i === j)); }, { passive: true });
  gal.addEventListener('click', e => { const f = e.target.closest('[data-lb]'); if (f) openLightbox(imgs, +f.dataset.lb); });
  detailFor = { id, auth: loggedIn() };
  renderComments(id, COMMENTS.filter(x => x.car === id));
  loadComments(id);
  bindComposer(id);
  store.set('seenCars', store.get('seenCars', 0) + 1);
  countView(id);
}
let detailFor = null;
const countView = id => { if (remote && !viewed.has(id) && !BY_ID.get(id)?.kit) { viewed.add(id); sb.rpc('cs_view', { p_car: id }).then(() => {}); } };
function openSheet() {
  sheet.classList.add('open'); sheet.setAttribute('aria-hidden', 'false'); document.body.classList.add('locked'); sheetOpen = true;
  $('.sheet-body').scrollTop = 0; $('.sheet', sheet).focus({ preventScroll: true });
}
function closeDetail() {
  if (!sheetOpen) return;
  sheet.classList.remove('open'); sheet.setAttribute('aria-hidden', 'true'); document.body.classList.remove('locked'); sheetOpen = false;
  if (route().name === 'car') history.replaceState(null, '', lastPage || '#/');
  setTimeout(() => { if (!sheetOpen) $('#sheetBody').innerHTML = ''; }, 600);
  scheduleBanner();
}
sheet.addEventListener('click', e => { if (e.target.closest('[data-close]')) closeDetail(); });
// drag down to dismiss (iOS style)
(() => {
  const el = $('.sheet', sheet); let y0 = null, dy = 0;
  el.addEventListener('pointerdown', e => { if (e.clientY - el.getBoundingClientRect().top > 60 && $('.sheet-body').scrollTop > 0) return; if (e.target.closest('button,a,input')) return; y0 = e.clientY; dy = 0; });
  addEventListener('pointermove', e => { if (y0 == null) return; dy = Math.max(0, e.clientY - y0); if (dy > 6) { el.classList.add('dragging'); el.style.transform = `translate(-50%,${dy}px)`; } });
  addEventListener('pointerup', () => { if (y0 == null) return; el.classList.remove('dragging'); el.style.transform = ''; if (dy > 120) closeDetail(); y0 = null; });
})();

/* ---------- lightbox ---------- */
const lb = $('#lightbox'); let lbList = [], lbI = 0;
function openLightbox(list, i) { lbList = list; lbI = i; showLb(); lb.classList.add('open'); lb.setAttribute('aria-hidden', 'false'); }
function showLb() { $('img', lb).src = lbList[lbI]; $('.lb-count', lb).textContent = `${lbI + 1} / ${lbList.length}`; $$('.lb-nav', lb).forEach(b => b.hidden = lbList.length < 2); }
function closeLb() { lb.classList.remove('open'); lb.setAttribute('aria-hidden', 'true'); }
lb.addEventListener('click', e => {
  if (e.target.closest('.prev')) { lbI = (lbI - 1 + lbList.length) % lbList.length; showLb(); }
  else if (e.target.closest('.next')) { lbI = (lbI + 1) % lbList.length; showLb(); }
  else if (e.target.closest('[data-close]') || e.target === lb) closeLb();
});

/* ---------- spotlight search / car picker ---------- */
const spot = $('#spotlight'), spotInput = $('#spotInput'), spotRes = $('#spotResults');
let spotMode = 'go', spotSel = 0, spotList = [];
function openSpot(mode = 'go') {
  spotMode = mode; spot.classList.add('open'); spot.setAttribute('aria-hidden', 'false');
  spotInput.placeholder = mode === 'pick' ? '选择一款车壳带入调车板' : '搜索车壳、品牌、车型、上传者';
  spotInput.value = ''; renderSpot(); setTimeout(() => spotInput.focus(), 50);
}
function closeSpot() { spot.classList.remove('open'); spot.setAttribute('aria-hidden', 'true'); spotInput.blur(); }
function renderSpot() {
  const q = spotInput.value.trim().toLowerCase();
  spotList = (q ? CARS.filter(c => [c.name, c.brand, c.model, c.by].join(' ').toLowerCase().includes(q)) : (spotMode === 'pick' ? CARS : [...CARS].sort((a, b) => b.views - a.views))).slice(0, 30);
  spotSel = 0;
  spotRes.innerHTML = spotList.length ? spotList.map((c, i) => `<div class="sr ${i ? '' : 'on'}" data-i="${i}">${img(c.thumb, '')}<div><b>${esc(c.name)}</b><span>${esc(c.brand)} · ${esc(c.model)} · 轴距 ${dim(c.wb)} · 轮距 ${dim(c.ft)}/${dim(c.rt)}</span></div></div>`).join('') : `<div class="sr-empty">没有找到「${esc(spotInput.value)}」</div>`;
}
function chooseSpot(i) {
  const c = spotList[i]; if (!c) return; closeSpot();
  if (spotMode === 'pick') loadCarToBoard(c); else location.hash = '#/car/' + c.id;
}
spotInput.addEventListener('input', renderSpot);
spotInput.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault(); spotSel = Math.max(0, Math.min(spotList.length - 1, spotSel + (e.key === 'ArrowDown' ? 1 : -1)));
    $$('.sr', spotRes).forEach((r, i) => r.classList.toggle('on', i === spotSel)); $$('.sr', spotRes)[spotSel]?.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter') chooseSpot(spotSel);
});
spotRes.addEventListener('click', e => { const r = e.target.closest('.sr'); if (r) chooseSpot(+r.dataset.i); });
spot.addEventListener('click', e => { if (e.target.closest('[data-close]')) closeSpot(); });
$('#openSearch').addEventListener('click', () => openSpot());

/* ---------- global actions ---------- */
function toggleSave(id, btn) {
  if (saved.has(id)) { saved.delete(id); toast('已取消收藏'); } else { saved.add(id); toast('已收藏'); }
  store.set('saved', [...saved]); updateBadge();
  $$(`[data-save="${CSS.escape(id)}"]`).forEach(b => {
    const on = saved.has(id); b.classList.toggle('on', on); b.classList.toggle('saved', on);
    if (b.classList.contains('save-btn')) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); }
    const s = $('span', b); if (s) s.textContent = on ? '已收藏' : '收藏';
  });
  if (route().name === 'saved' && !sheetOpen) savedPage();
}
function toggleCompare(id) {
  if (compare.includes(id)) compare = compare.filter(x => x !== id);
  else { if (compare.length >= 3) compare.shift(); compare.push(id); toast('已加入对比'); }
  store.set('compare', compare); renderDock();
  $$(`[data-compare="${CSS.escape(id)}"] span`).forEach(s => s.textContent = compare.includes(id) ? '已在对比' : '加入对比');
}
function renderDock() {
  const d = $('#compareDock');
  if (!compare.length || route().name === 'compare') { d.hidden = true; return; }
  d.hidden = false;
  d.innerHTML = compare.map(id => `<img src="${esc(BY_ID.get(id).thumb)}" alt="">`).join('') + `<span>${compare.length} 款待对比</span><a class="btn small primary" href="#/compare">开始对比</a><button class="round" style="width:30px;height:30px" id="clearCmp" aria-label="清空对比">${I.x}</button>`;
  $('#clearCmp').onclick = () => { compare = []; store.set('compare', compare); renderDock(); };
}
function updateBadge() { const b = $('#savedCount'); if (!b) return; b.hidden = !saved.size; b.textContent = saved.size; }
document.addEventListener('click', e => { const c = e.target.closest('[data-car]'); openFrom = c && !e.target.closest('button') ? $('.card-img', c) || $('img', c) : null; }, true);
document.addEventListener('click', e => {
  const mn = e.target.closest('[data-mine]'); if (mn) return mineDialog(() => { const id = decodeURIComponent(route().arg || ''), c = BY_ID.get(id); if (c && $('#fitPanel')) $('#fitPanel').innerHTML = fitPanel(c); });
  const save = e.target.closest('[data-save]'); if (save) { e.preventDefault(); e.stopPropagation(); return toggleSave(save.dataset.save, save); }
  const like = e.target.closest('[data-like]');
  if (like) {
    const id = like.dataset.like, car = BY_ID.get(id);
    if (remote) {
      const was = liked.has(id); was ? liked.delete(id) : liked.add(id); car.likes += was ? -1 : 1;
      sb.rpc('cs_toggle_like', { p_car: id, p_token: TOKEN }).then(({ data, error }) => {
        if (error) { was ? liked.add(id) : liked.delete(id); car.likes += was ? 1 : -1; toast('点赞失败，请重试'); }
        else { data.liked ? liked.add(id) : liked.delete(id); car.likes = data.count; }
        like.classList.toggle('liked', liked.has(id)); $('span', like).textContent = likeCount(car);
      });
    } else { liked.has(id) ? liked.delete(id) : liked.add(id); store.set('liked', [...liked]); }
    like.classList.toggle('liked', liked.has(id)); $('span', like).textContent = likeCount(car);
    like.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.15)' }, { transform: 'scale(1)' }], { duration: 400, easing: 'cubic-bezier(.34,1.56,.64,1)' });
    return;
  }
  const del = e.target.closest('[data-del-comment]'); if (del) return deleteComment(del.dataset.delComment, del);
  const dc = e.target.closest('[data-del-car]'); if (dc) return deleteCar(dc.dataset.delCar);
  const hide = e.target.closest('[data-hide-car]'); if (hide) return hideCar(hide.dataset.hideCar);
  const cmp = e.target.closest('[data-compare]'); if (cmp) return toggleCompare(cmp.dataset.compare);
  const un = e.target.closest('[data-uncompare]'); if (un) { toggleCompare(un.dataset.uncompare); return comparePage(); }
  const bd = e.target.closest('[data-board]'); if (bd) { closeDetail(); return loadCarToBoard(BY_ID.get(bd.dataset.board)); }
  const sh = e.target.closest('[data-share]'); if (sh) { const url = location.href.split('#')[0] + '#/car/' + sh.dataset.share; navigator.share ? navigator.share({ title: BY_ID.get(sh.dataset.share).name, url }).catch(() => {}) : copy(url); return; }
  const cp = e.target.closest('[data-copy]'); if (cp) return copy(cp.dataset.copy);
  const gs = e.target.closest('[data-go-sale]'); if (gs) return goSaleDialog(gs.dataset.goSale);
  const gn = e.target.closest('[data-gone]'); if (gn) return reportGone(gn.dataset.gone);
  const rs = e.target.closest('[data-report-sale]'); if (rs) return reportDialog(rs.dataset.reportSale);
  const se = e.target.closest('[data-sale-edit]'); if (se) return saleDialog(se.dataset.saleEdit);
  const so = e.target.closest('[data-sale-off]'); if (so) { const c = BY_ID.get(so.dataset.saleOff); if (confirm(kindOf(c || {}).offAsk)) setSale(so.dataset.saleOff, false); return; }
  const shelfBtn = e.target.closest('[data-shelf]'); if (shelfBtn) { const s = $('#' + shelfBtn.dataset.shelf); s.scrollBy({ left: shelfBtn.dataset.dir * s.clientWidth * .8, behavior: 'smooth' }); return; }
  const c = e.target.closest('[data-car]'); if (c && !e.target.closest('a')) { location.hash = '#/car/' + c.dataset.car; }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (lb.classList.contains('open')) closeLb(); else if (spot.classList.contains('open')) closeSpot(); else closeDetail(); }
  if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName))) { e.preventDefault(); openSpot(); }
  if (lb.classList.contains('open') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { lbI = (lbI + (e.key === 'ArrowLeft' ? -1 : 1) + lbList.length) % lbList.length; showLb(); }
  if (e.key === 'Enter' && document.activeElement.matches?.('.card,.pick-car')) document.activeElement.click();
});
function copy(text) { navigator.clipboard?.writeText(text).then(() => toast('已复制'), () => toast('复制失败')); }

/* ---------- effects ---------- */
let io;
function reveal() {
  io?.disconnect();
  $$('.shelf').forEach(sh => [...sh.children].forEach((c, i) => c.style.setProperty('--si', Math.min(i, 8))));
  io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
  $$('.reveal').forEach(el => io.observe(el));
}
function countUp() {
  $$('[data-count]').forEach(el => {
    const target = +el.dataset.count;
    if (reduceMotion) { el.textContent = target.toLocaleString(); return; }
    const o = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return; o.disconnect();
      const t0 = performance.now(), d = 1400;
      const tick = t => { const p = Math.min(1, (t - t0) / d), v = 1 - Math.pow(1 - p, 4); el.textContent = Math.round(target * v).toLocaleString(); if (p < 1) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    o.observe(el);
  });
}
function bindShelves() { $$('.shelf').forEach(bindShelf); }
function bindShelf(s) {
  if (s.dataset.bound) return; s.dataset.bound = '1';
  const btns = s.id ? $$(`[data-shelf="${s.id}"]`) : [];
  const upd = () => { if (!btns.length) return; btns[0].disabled = s.scrollLeft < 8; btns[1].disabled = s.scrollLeft + s.clientWidth >= s.scrollWidth - 8; };
  s.addEventListener('scroll', upd, { passive: true }); upd(); requestAnimationFrame(upd);
  // desktop: drag with the mouse to scroll sideways (touch/trackpad already scroll natively)
  let x0 = null, left0 = 0, moved = false;
  s.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || e.target.closest('button')) return;
    x0 = e.clientX; left0 = s.scrollLeft; moved = false;
  });
  addEventListener('pointermove', e => {
    if (x0 == null || !s.isConnected) return;
    const dx = e.clientX - x0;
    if (!moved && Math.abs(dx) > 5) { moved = true; s.classList.add('dragging'); }
    if (moved) { s.scrollLeft = left0 - dx; e.preventDefault(); }
  });
  addEventListener('pointerup', () => {
    if (x0 == null) return; x0 = null;
    if (moved) { s.classList.remove('dragging'); s._noClickUntil = Date.now() + 250; }
  });
  s.addEventListener('click', ev => { if (Date.now() < (s._noClickUntil || 0)) { ev.stopPropagation(); ev.preventDefault(); } }, true);
  s.addEventListener('dragstart', e => e.preventDefault());
}
function parallax() {
  const f = $('#featured'); if (!f || reduceMotion) return;
  const im = $('img', f);
  const on = () => { if (!document.body.contains(f)) return removeEventListener('scroll', on); const r = f.getBoundingClientRect(); const p = (r.top + r.height / 2 - innerHeight / 2) / innerHeight; im.style.setProperty('--py', (p * -40).toFixed(1) + 'px'); };
  addEventListener('scroll', on, { passive: true }); on();
}
addEventListener('scroll', () => $('#nav').classList.toggle('scrolled', scrollY > 8), { passive: true });
addEventListener('resize', () => { drawBoard(); drawRuler(); moveSeg($('#sortSeg')); moveNavInd(); });
// Board fullscreen: real Fullscreen API where it works (desktop, iPad Safari); otherwise — iPhone, and
// iPad/Android home-screen apps where the API is missing or refused — the card fills the screen with CSS.
const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
const boardIsFull = () => !!fsEl() || !!$('#boardCard')?.classList.contains('max');
function syncFsBtn() {
  const b = $('#fsBtn'); if (!b) return;
  const on = boardIsFull(); b.innerHTML = (on ? I.shrink : I.expand) + `<span>${on ? '退出全屏' : '全屏'}</span>`;
  setTimeout(drawBoard, 60);
}
function setBoardMax(on) {
  const el = $('#boardCard'); if (!el) return;
  el.classList.toggle('max', on); document.body.classList.toggle('board-max', on); document.body.classList.toggle('locked', on);
  syncFsBtn();
}
function toggleBoardFull() {
  const el = $('#boardCard'); if (!el) return;
  if (fsEl()) return (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  if (el.classList.contains('max')) return setBoardMax(false);
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  const can = req && (document.fullscreenEnabled || document.webkitFullscreenEnabled) && !matchMedia('(display-mode: standalone)').matches;
  if (!can) return setBoardMax(true);
  try { const p = req.call(el); p?.catch?.(() => setBoardMax(true)); } catch { setBoardMax(true); }
}
document.addEventListener('fullscreenchange', syncFsBtn);
document.addEventListener('webkitfullscreenchange', syncFsBtn);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#boardCard')?.classList.contains('max')) setBoardMax(false); });
addEventListener('hashchange', () => { if (document.body.classList.contains('board-max')) { document.body.classList.remove('board-max', 'locked'); } });

/* ---------- Supabase ---------- */
const viewed = new Set();
// Storage thumbs that also have a small copy in the repo (img/r/), see DATA.thumbs.
const smallThumb = u => { const n = u && u.startsWith('http') ? u.split('/').pop() : ''; return n && DATA.thumbs?.includes(n) ? 'img/r/' + n : u; };
const fromRow = r => ({
  id: r.id, name: r.name, brand: r.brand, model: r.model, scale: r.scale, wide: r.wide, wideLink: safeWide(r.wide_link),
  len: num(r.len), wb: num(r.wb), ft: num(r.ft), rt: num(r.rt), cover: r.cover, thumb: smallThumb(r.thumb || r.cover), ratio: +r.ratio || 1.33,
  finished: r.finished, scan: r.scan, parts: r.parts || [], note: r.note, by: r.by_name, byId: r.by_id, avatar: r.avatar,
  views: r.views, likes: r.like_count, week: r.week, weekKey: r.week_key, time: +r.created_ms, comments: 0, status: r.status,
  forSale: !!r.for_sale && !!r.sale_url, saleUrl: r.sale_url || '', salePrice: num(r.sale_price), saleMs: +r.sale_ms || 0, saleKind: r.sale_kind === 'commission' ? 'commission' : 'sale'
});
function num(v) { return v == null ? null : +v; }
const viewSig = l => JSON.stringify(l.map(c => [c.id, c.name, c.brand, c.model, c.wide, c.wb, c.ft, c.rt, c.len, c.thumb, c.likes, c.forSale, c.salePrice, c.saleKind]));
const under = () => { const r = route(); return r.name === 'car' ? (lastPage.replace(/^#\/?/, '').split(/[?/]/)[0]) || 'home' : r.name; };
// Redraw the current page in place: no transition, no jump to the top.
function redraw(name) {
  const y = scrollY; heroCleanup?.(); (PAGES[name] || home)(); reveal(); $$('.reveal').forEach(el => el.classList.add('in')); renderDock(); updateNav(name); scrollTo({ top: y, behavior: 'instant' });
}
const idle = async () => { while (rulerBusy && Date.now() - rulerBusy < 5000) await new Promise(ok => setTimeout(ok, 160)); };   // don't redraw under a finger
async function loadRemote() {
  if (!sb) return;
  try {
    const wasAuth = remote;
    const rest = Promise.all([
      sb.rpc('cs_my_likes', { p_token: TOKEN }),
      sb.auth.getSession(),
      sb.rpc('cs_my_cars', { p_token: TOKEN }).then(r => { myCars = new Set(r.data || []); }),
      sb.rpc('cs_gone_list').then(r => { goneCount = r.error ? null : new Map((r.data || []).map(x => [x.car_id, x.n])); }),
      sb.rpc('cs_week_top', { p_limit: 50 }).then(r => { weekTop = r.error ? null : (r.data || []); if (weekTop) store.set('weekTop', weekTop); }),
      sb.rpc('cs_get_profile', { p_token: TOKEN }).then(r => { if (r.data) { profile = r.data; if (profile.nickname) nickname = profile.nickname; store.set('profile', profile); } })
    ]);
    rest.catch(() => {});
    // 1. the shells, as soon as they arrive
    const { data: rows, error } = await sb.from('cs_cars').select(COLS).order('created_ms', { ascending: false }).limit(2000);
    if (error || !rows || !rows.length) throw error || new Error('empty');
    window.DOU_I18N?.protect(rows.flatMap(r => [r.name, r.by_name, r.note]).concat(profile?.nickname || ''));
    const list = rows.map(fromRow), changed = viewSig(list) !== viewSig(CARS), waited = !carsReady;
    CARS.length = 0; BY_ID.clear(); addKits();
    list.forEach(c => { CARS.push(c); BY_ID.set(c.id, c); });
    carsReady = true; store.set('cars', { v: 1, t: Date.now(), list });
    await idle();
    let page = under();
    if (page === 'library' && $('#grid')) { if (changed || waited) renderGrid(true, true); }
    else if (page === 'setup') { if (boardCar) { renderShellBox(); drawBoard(); } }
    else if (changed && ['home', 'rank', 'sale', 'saved', 'compare', 'u'].includes(page)) redraw(page);
    if (route().name === 'car' && !sheetOpen) openDetail(decodeURIComponent(route().arg || ''));
    // 2. everything about this visitor
    const [mine, sess] = await rest;
    liked = new Set(mine.data || []); remote = true;
    await checkAdmin(sess.data.session);
    footMeta(); loadActivity(); pullGarage();
    await idle();
    page = under();
    if (['me', 'submit', 'edit', 'u', 'compare', 'rank'].includes(page) || (wasAuth && page === 'saved')) redraw(page);
    else if (page === 'home' && !($('#featured')?.getAttribute('href') || '').endsWith(featuredCar().id)) redraw(page);
    if (route().name === 'car' && sheetOpen) {
      const id = decodeURIComponent(route().arg || ''), c = BY_ID.get(id);
      if (!c || c.kit) return;
      if (isAdmin || myCars.has(id) || liked.has(id) || c.forSale || detailFor?.auth !== loggedIn()) { const y = $('.sheet-body').scrollTop; showDetail(id); $('.sheet-body').scrollTop = y; }
      else { loadComments(id); countView(id); }
    }
  } catch (e) { console.warn('Supabase unavailable, using saved list', e); if (!carsReady) { carsReady = true; if (under() === 'library' && $('#grid')) renderGrid(true, true); } }
}
async function checkAdmin(session) {
  isAdmin = false;
  if (session) { const { data } = await sb.rpc('is_admin'); isAdmin = !!data; }
  document.body.classList.toggle('admin', isAdmin);
  $('#adminLink').textContent = isAdmin ? '退出管理' : '管理员';
  if (session && !acct && !authBusy) finishAccountLogin().then(d => afterAccountLogin(d, { stay: true }), e => console.warn(e)); // e.g. came back from the email-confirmation link
}
function renderComments(id, list) {
  const box = $('#cmList'); if (!box) return;
  $('#cmCount').textContent = list.length || '';
  box.innerHTML = list.length ? list.map(x => {
    const canDel = remote && x.uid && (isAdmin || myComments.has(x.uid));
    return `<div class="comment" data-cid="${esc(x.uid || '')}">${x.avatar ? `<img src="${esc(x.avatar)}" alt="" loading="lazy">` : `<span class="av">${esc((x.by || '?').slice(0, 1))}</span>`}<div class="comment-bubble"><small><b class="${x.admin ? 'tag-admin' : ''}">${esc(x.by)}${x.admin ? ' · 管理员' : ''}</b>${ago(x.time)}${canDel ? `<button class="cm-del" data-del-comment="${esc(x.uid)}">删除</button>` : ''}</small><p>${esc(x.text)}</p></div></div>`;
  }).join('') : `<p class="muted" style="font-size:15px">${sb ? '还没有评论，来说第一句吧。' : '还没有评论。'}</p>`;
}
async function loadComments(id) {
  if (!remote) return;
  const { data, error } = await sb.from('cs_comments').select('id,car_id,content,nickname,avatar,is_admin,created_at').eq('car_id', id).order('created_at').limit(500);
  if (error || !sheetOpen) return;
  window.DOU_I18N?.protect(data.flatMap(r => [r.content, r.nickname]));
  renderComments(id, data.map(r => ({ uid: r.id, car: r.car_id, text: r.content, by: r.nickname, avatar: r.avatar, admin: r.is_admin, time: Date.parse(r.created_at) })));
}
const myName = () => profile?.nickname || nickname || '车友';
const loginGate = msg => `<div class="login-gate"><p>${msg}</p><div class="gate-btns"><button type="button" class="btn primary small" data-gate="signup">注册</button><button type="button" class="btn secondary small" data-gate="login">登录</button></div></div>`;
document.addEventListener('click', e => { const b = e.target.closest('[data-gate]'); if (b) authDialog(b.dataset.gate, { stay: true }); });
function bindComposer(id) {
  const f = $('#composer'); if (!f) return;
  const ta = $('#cmText');
  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(160, ta.scrollHeight) + 'px'; });
  f.addEventListener('submit', async e => {
    e.preventDefault();
    if (!remote) return toast('评论服务暂时不可用');
    const text = ta.value.trim();
    if (!loggedIn()) return authDialog('login', { stay: true });
    if (!text) return ta.focus();
    const btn = $('button[type=submit]', f); btn.disabled = true;
    const { data, error } = await sb.rpc('cs_add_comment', { p_car: id, p_content: text, p_nickname: myName(), p_token: TOKEN });
    btn.disabled = false;
    if (error) return toast(error.message || '发送失败');
    myComments.add(data.id); store.set('myComments', [...myComments]);
    ta.value = ''; ta.style.height = 'auto';
    toast('评论已发布');
    loadComments(id);
  });
}
async function deleteComment(cid, btn) {
  if (!confirm('删除这条评论？')) return;
  btn.disabled = true;
  const { data, error } = await sb.rpc('cs_delete_comment', { p_id: cid, p_token: TOKEN });
  if (error || !data) { btn.disabled = false; return toast('删除失败'); }
  myComments.delete(cid); store.set('myComments', [...myComments]);
  $(`[data-cid="${CSS.escape(cid)}"]`)?.remove();
  const n = $$('#cmList .comment').length; $('#cmCount').textContent = n || '';
  toast('已删除');
}
async function hideCar(id) {
  if (!isAdmin || !confirm('从网站上隐藏这款车壳？（可在 Supabase 表里把 status 改回 active 恢复）')) return;
  const { error } = await sb.from('cs_cars').update({ status: 'hidden' }).eq('id', id);
  if (error) return toast('操作失败');
  const i = CARS.findIndex(c => c.id === id); if (i >= 0) CARS.splice(i, 1); BY_ID.delete(id);
  closeDetail(); currentPage = null; render(); toast('已隐藏');
}
function adminLogin() {
  if (isAdmin) { logout(); return; }
  if (!sb) return toast('未连接数据库');
  authDialog('login', { admin: true });
}
function footMeta() {
  $('#footMeta').innerHTML = remote
    ? `${CARS.length} 款车壳 · 数据实时来自车友 · <button id="adminLink" class="link-btn">${isAdmin ? '退出管理' : '管理员'}</button>`
    : `数据迁移自「头蚊字 Dou」小程序 · 快照 ${fmtDate(DATA.exportedAt)} · 共 ${CARS.length} 款车壳 · <button id="adminLink" class="link-btn">管理员</button>`;
  if (siteStats) $('#footMeta').insertAdjacentHTML('beforeend', ` · 累计 ${(+siteStats.visitors).toLocaleString()} 位访客 · 今日 ${(+siteStats.today).toLocaleString()}`);
  if (installMode()) { $('#footMeta').insertAdjacentHTML('beforeend', ` · <button id="installLink" class="link-btn">安装 App</button>`); $('#installLink').onclick = startInstall; }
  $('#adminLink').onclick = adminLogin;
}

/* ---------- profile ---------- */
function avatarHtml(src, name, cls = '') {
  return src ? `<img class="${cls}" src="${esc(src)}" alt="" loading="lazy">` : `<span class="av ${cls}">${esc((name || '车').slice(0, 1))}</span>`;
}
function statsOf(list) {
  return { n: list.length, likes: list.reduce((s, c) => s + likeCount(c), 0), views: list.reduce((s, c) => s + c.views, 0) };
}
function profileHead({ avatar, name, sub, stats, editable }) {
  return `<section class="wrap page-enter"><div class="profile-card">
    <div class="profile-top">
      <button class="profile-avatar ${editable ? 'editable' : ''}" ${editable ? 'id="avatarBtn" aria-label="更换头像"' : 'tabindex="-1"'}>${avatarHtml(avatar, name)}${editable ? '<i>更换</i>' : ''}</button>
      <div class="profile-name"><h1>${esc(name)}</h1><p class="muted">${sub}</p></div>
      ${editable ? `<div class="profile-actions"><button class="btn secondary small" id="editName">编辑昵称</button>${accountButtons()}</div>` : ''}
    </div>
    <div class="profile-stats"><div><b>${stats.n}</b><span>投稿</span></div><div><b>${stats.likes}</b><span>获赞</span></div><div><b>${stats.views}</b><span>浏览</span></div></div>
  </div></section>`;
}
let meTab = 'mine';
function mePage() {
  window.DOU_I18N?.protect([profile?.nickname, nickname]);
  const mine = CARS.filter(c => myCars.has(c.id));
  const savedList = CARS.filter(c => saved.has(c.id));
  const likedList = remote ? CARS.filter(c => liked.has(c.id)) : [];
  const name = profile?.nickname || nickname || '车友';
  app.innerHTML = profileHead({ avatar: profile?.avatar, name, editable: !!sb,
      sub: acct ? `已登录 ${esc(acct.email)}${wxLogged ? ' · 已绑定微信' : ''} · 换设备登录同一个账号，车壳、评论、点赞都会同步。` : wxLogged ? '已用微信登录 · 小程序里的车壳和评论都在这里，换设备再登录一次就能同步。' : remote ? (profile?.nickname ? '这台设备上的车库。换设备或清理浏览器数据后会变成新身份。' : '设置昵称和头像，评论和投稿都会带上。') : '连接服务器后可设置昵称和头像。',
      stats: statsOf(mine) }) + activitySection() + garageSection() + `
  <section class="wrap me-section"><div class="me-tabs" role="tablist" id="meTabs">${[['mine', '投稿', mine.length], ['saved', '收藏', savedList.length], ...(remote ? [['liked', '赞过', likedList.length], ['cm', '评论', '']] : [])].map(([k, l, n]) => `<button role="tab" data-mt="${k}">${l}${n ? `<small>${n}</small>` : ''}</button>`).join('')}</div>
    <div data-mp="mine">${remote && !loggedIn() ? `<div class="signup-nudge"><div><b>注册一个账号，换手机、换电脑都不丢</b><span>现在的投稿、点赞、评论都只存在这台设备的浏览器里。注册后会原样保存到账号下。</span></div><button class="btn primary small" id="nudgeSignup">免费注册</button></div>` : ''}
      ${mine.length ? `<div class="grid">${mine.map(card).join('')}</div>` : `<div class="empty small"><b>还没有上传过车壳。</b>量好轴距和轮距，拍张照就能投。${isAdmin ? '小程序时代传过的车壳，可以在对应上传者的主页点「认领到这台设备」。' : ''}<br><a class="btn secondary small" href="#/submit">投稿一款</a></div>`}</div>
    <div data-mp="saved" hidden>${savedList.length ? `<div class="grid">${savedList.map(card).join('')}</div>` : `<div class="empty small"><b>还没有收藏。</b>点车壳卡片右上角的书签即可收藏。</div>`}</div>
    ${remote ? `<div data-mp="liked" hidden>${likedList.length ? `<div class="grid">${likedList.map(card).join('')}</div>` : `<div class="empty small"><b>还没有点过赞。</b>在车壳详情里点爱心。</div>`}</div><div data-mp="cm" hidden><div id="myComments" class="my-comments"><p class="muted">加载中…</p></div></div>` : ''}</section>
  ${installMode() ? `<section class="wrap"><button class="install-row" id="meInstall" type="button"><img src="icons/icon-192.png" alt="" width="40" height="40"><span><b>把 Dou 装成 App</b><small>全屏打开，没网也能用调车板</small></span>${I.arrow}</button></section>` : ''}`;
  const showTab = k => { if (!$(`[data-mt="${k}"]`)) k = 'mine'; meTab = k; $$('[data-mt]').forEach(b => { const on = b.dataset.mt === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); }); $$('[data-mp]').forEach(p => p.hidden = p.dataset.mp !== k); };
  $('#meTabs').onclick = e => { const b = e.target.closest('[data-mt]'); if (b) showTab(b.dataset.mt); }; showTab(meTab);
  if ($('#meInstall')) $('#meInstall').onclick = startInstall;
  bindGarageSection(); renderActivity();
  if (!sb) return;
  $('#editName').onclick = () => editProfile();
  if ($('#wxLoginBtn')) $('#wxLoginBtn').onclick = () => wxLoginDialog();
  if ($('#signupBtn')) $('#signupBtn').onclick = () => authDialog('signup');
  if ($('#loginBtn')) $('#loginBtn').onclick = () => authDialog('login');
  if ($('#nudgeSignup')) $('#nudgeSignup').onclick = () => authDialog('signup');
  if ($('#bindEmail')) $('#bindEmail').onclick = () => authDialog('signup', { bind: true });
  if ($('#logoutBtn')) $('#logoutBtn').onclick = () => { if (confirm('退出登录？这台设备会变回一个新的匿名身份，数据都还在账号里。')) logout(); };
  $('#avatarBtn').onclick = () => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.onchange = () => i.files[0] && saveAvatar(i.files[0]); i.click(); };
  if (remote) sb.rpc('cs_my_comments', { p_token: TOKEN }).then(({ data }) => {
    const box = $('#myComments'); if (!box) return;
    const list = (data || []).filter(x => BY_ID.has(x.car_id));
    window.DOU_I18N?.protect(list.map(x => x.content));
    box.innerHTML = list.length ? list.map(x => { const c = BY_ID.get(x.car_id); return `<a class="my-comment" href="#/car/${esc(c.id)}">${img(c.thumb, '')}<div><p>${esc(x.content)}</p><span>${esc(c.name)} · ${ago(Date.parse(x.created_at))}</span></div></a>`; }).join('') : `<div class="empty small"><b>还没有发过评论。</b></div>`;
  });
}
async function saveProfile(nick, avatar) {
  const { data, error } = await sb.rpc('cs_save_profile', { p_token: TOKEN, p_nickname: nick, p_avatar: avatar || '' });
  if (error) { toast(error.message); return false; }
  profile = data; nickname = data.nickname; store.set('profile', profile); store.set('nick', nickname);
  CARS.forEach(c => { if (myCars.has(c.id)) { c.by = data.nickname; c.avatar = data.avatar; c.byId = data.public_id; } });
  return true;
}
function editProfile() {
  const el = document.createElement('div'); el.className = 'cal';
  el.innerHTML = `<form class="login-card"><h2>编辑昵称</h2><p class="muted">会同步到你发过的评论和投稿上。</p><input id="pNick" maxlength="20" value="${esc(profile?.nickname || nickname)}" placeholder="昵称" required><p class="login-err" id="pErr"></p><div style="display:flex;gap:10px"><button type="button" class="btn secondary" id="pCancel">取消</button><button class="btn primary" type="submit">保存</button></div></form>`;
  document.body.appendChild(el); $('#pNick', el).focus();
  $('#pCancel', el).onclick = () => el.remove();
  $('form', el).onsubmit = async e => { e.preventDefault(); const n = $('#pNick', el).value.trim(); if (!n) return; if (await saveProfile(n, profile?.avatar)) { el.remove(); toast('已保存'); currentPage = null; render(); } };
}
async function saveAvatar(file) {
  try {
    toast('正在上传头像…');
    const im = await loadImage(file), s = Math.min(im.naturalWidth, im.naturalHeight);
    const c = document.createElement('canvas'); c.width = c.height = 256;
    c.getContext('2d').drawImage(im, (im.naturalWidth - s) / 2, (im.naturalHeight - s) / 2, s, s, 0, 0, 256, 256);
    const url = await upload(await new Promise(r => c.toBlob(r, 'image/jpeg', .85)));
    if (await saveProfile(profile?.nickname || nickname || '车友', url)) { toast('头像已更新'); currentPage = null; render(); }
  } catch (e) { toast(e.message || '上传失败'); }
}
function userPage() {
  const id = decodeURIComponent(location.hash.split('/')[2] || '');
  const list = CARS.filter(c => (c.byId || c.by) === id);
  if (!list.length) { app.innerHTML = `<section class="wrap lib-head page-enter"><h1>车友车库</h1><p>没有找到这位车友的投稿。</p></section>`; return; }
  const latest = list[0];
  const isMe = list.some(c => myCars.has(c.id));
  app.innerHTML = profileHead({ avatar: latest.avatar, name: latest.by, sub: isMe ? '这是你的车库 · <a href="#/me" style="color:var(--accent)">去我的主页</a>' : `最近投稿 ${fmtDate(latest.time)}`, stats: statsOf(list) }) + `
  ${isAdmin && !isMe ? `<section class="wrap"><div class="admin-bar"><span>管理员：把这位车友小程序时代的车壳认领到当前设备（只对还没有设备归属的车壳生效）。</span><button class="btn small secondary" id="claimBtn">认领到这台设备</button></div></section>` : ''}
  <section class="wrap me-section"><div class="section-head"><div><h2>TA 的车壳</h2></div></div><div class="grid">${list.map(card).join('')}</div></section>`;
  const cb = $('#claimBtn');
  if (cb) cb.onclick = async () => {
    if (!confirm(`把「${latest.by}」名下的车壳归到这台设备？之后可在「我的」里管理它们。`)) return;
    const { data, error } = await sb.rpc('cs_claim', { p_by_id: id, p_token: TOKEN });
    if (error) return toast(error.message);
    toast(`已认领 ${data} 款`); loadRemote().then(() => { location.hash = '#/me'; });
  };
}

/* ---------- 调车工具与记录 ---------- */
const TOOL_SOURCES = [
  ['CompetitionX · 调校顺序', 'https://www.competitionx.com/rc-tuning-guide-set-up-order/'],
  ['DriftTracks · HPI D24（1/24）设定建议', 'https://drifttracks.de/hpi-stage-d24?lang=en'],
  ['Atomic：小比例 DRZ3 转向结构说明', 'https://www.rcatomic.com/atomic/index.php?cPath=47_330&main_page=product_info&products_id=6341'],
  ['GL Racing：小比例车架与工具官方手册', 'https://gl-racing.com/store/index.php?journal_blog_post_id=1&route=journal3%2Fblog%2Fpost'],
  ['Yokomo：转向与 Ackermann 实车调校', 'https://ameblo.jp/t-yokomo/entry-12239515532.html'],
  ['Marcus：RWD 漂移转向变化与调校记录', 'https://ameblo.jp/marcus38060/entry-12359289271.html'],
  ['Yokomo：漂移车官方设置表', 'https://teamyokomo.com/downloadfiles/%2101%21SETTING_SHEET/%21217%21MD1.0/MD1.0_Blank_Setup_sheet.pdf'],
  ['SkyRC：四角配重秤说明书', 'https://www.skyrc.com/files/65/Corner_Weight_System_Manual.pdf'],
  ['SkyRC：外倾角仪测量说明', 'https://www.skyrc.com/files/235/500042_DigitalCamberGauge_Instruction_Manual_En_1.0.pdf'],
  ['RC Maker：实测 Camber Gain 工具', 'https://www.rcmaker.com.au/products/3dx-carbon-digital-camber-gain-attachment-for-1-10th-onroad-offroad-4mm-axle']
];
let toolTab = 'measure', toolDraft = store.get('toolDraft', {});
function toolsPage() {
  const tabs = [['measure', '测量换算'], ['weight', '四角配重'], ['guide', '怎么测']];
  app.innerHTML = `${setupTabs(3)}<h1 class="sr-only">调车工具</h1>
  <section class="wrap tools"><div class="seg tools-seg" id="toolSeg"><i></i>${tabs.map(([k, l]) => `<button data-tab="${k}">${l}</button>`).join('')}</div><div id="toolBody"></div></section>`;
  $('#toolSeg').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) { toolTab = b.dataset.tab; renderTools(); } };
  renderTools();
}
function tField(group, key, label, unit = '') {
  const v = (toolDraft[group] || {})[key] ?? '';
  return `<label class="f"><span>${label}</span><div class="unit"><input data-g="${group}" data-k="${key}" inputmode="decimal" value="${esc(v)}">${unit ? `<em>${unit}</em>` : ''}</div></label>`;
}
function renderTools() {
  $$('#toolSeg button').forEach(b => b.classList.toggle('on', b.dataset.tab === toolTab)); moveSeg($('#toolSeg'));
  const body = $('#toolBody');
  if (toolTab === 'measure') body.innerHTML = `<div class="tool-grid">
    <div class="form-card"><h3>前束：毫米换角度</h3><p class="muted">适合左右对称的前束。用卡尺量两轮前、后相同高度的间距；测量基线是每个车轮前后两个测点之间的距离，不是轴距。</p>
      <div class="f-grid">${tField('toe', 'front', '两轮前侧间距', 'mm')}${tField('toe', 'rear', '两轮后侧间距', 'mm')}${tField('toe', 'diameter', '测量基线', 'mm')}</div><div class="result" id="toeRes"></div>
      <p class="muted small-note">左右不对称时，这个换算给不出各轮独立角度。轮胎鼓包、测点不同都会带来误差。</p><button class="btn small secondary" id="toeToBoard" hidden>把单侧前束带入调车板</button></div>
    <div class="form-card"><h3>压缩时的外倾变化</h3><p class="muted">用外倾尺分别实测正常车高和压缩后的角度。轮顶内收记负数；压缩量指车轮相对车身的垂向位移。</p>
      <div class="f-grid">${tField('gain', 'base', '正常车高 Camber', '°')}${tField('gain', 'compressed', '压缩后 Camber', '°')}${tField('gain', 'travel', '压缩量', 'mm')}</div><div class="result" id="gainRes"></div>
      <p class="muted small-note">这是两次实测的差值，不能外推整段悬架曲线，也不能代替打角时的外倾测量。</p></div></div>`;
  if (toolTab === 'weight') body.innerHTML = `<div class="form-card weight-card"><h3>四角称重</h3><p class="muted">装好日常行驶的电池和装备，四个秤在同一水平面归零后再放车，按实际读数填写。</p>
    <div class="corner-pad"><div class="car-outline"></div>${[['lf', '左前'], ['rf', '右前'], ['lr', '左后'], ['rr', '右后']].map(([k, l]) => `<div class="corner c-${k}">${tField('corner', k, l, 'g')}</div>`).join('')}</div>
    <div class="result" id="cornerRes"></div><p class="muted small-note">不同车型和玩法没有统一的最佳配重。这些数字用来比较你自己的两次调整，不判断「合格」。</p></div>`;
  if (toolTab === 'guide') body.innerHTML = `<div class="tool-grid">
    <div class="form-card"><h3>按这个顺序调</h3><ol class="guide-list"><li>先看轮胎：四个干净、左右同款，再量别的。</li><li>装好电池，放在平整水平的面上，先定<b>车高</b>。</li><li>再定<b>轮距</b>，左右一样。</li><li>然后<b>外倾</b>，再<b>后倾</b>，最后<b>前束</b>。改过外倾或后倾，前束都要重新核对。</li><li>机械的都定好了，再设电调、舵机，最后<b>陀螺仪</b>。</li></ol></div>
    <div class="form-card"><h3>量的时候注意</h3><ol class="guide-list"><li>车轮回中，检查前束和左右对称；从小打角、中段到满舵，分别看两轮实际朝向。</li><li>改过前束、连杆孔位或定位后，重新核对转向和机械干涉。不要把所有车型的垫片调整方向当成相同。</li><li>每次只改一项，在同一路面、同款轮胎上试车，记录前后差别。</li></ol></div>
    <div class="form-card"><h3>工具怎么配合</h3><ul class="guide-list"><li><b>平板</b>：实尺网格、俯视轮框、轮角刻度和对照记录。</li><li><b>卡尺 / 调车尺</b>：轮距、连杆长度及前后间距。</li><li><b>外倾尺 / 数字角度仪</b>：Camber；观察打角和压缩行程中的实测变化。</li><li><b>专用夹具或主销几何资料</b>：Caster。平放的屏幕测不出它。</li><li><b>车高尺 / 下垂尺</b>：车高和 Droop。<b>四角秤</b>：实际重量分布。</li></ul><p class="muted small-note">资料里的工具多是 1/10、1/8 尺寸，不能直接当成适合小比例车。先核对轮轴、量程和尺寸。</p></div>
    <div class="form-card span-all"><h3>来源与进一步阅读</h3><p class="muted">厂家资料与玩家经验分开参考；不提供「一套适合所有车」的漂移数值。</p><div class="source-list">${TOOL_SOURCES.map(([t, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)} <span>↗</span></a>`).join('')}</div></div></div>`;
  bindTools();
}
function bindTools() {
  const calc = () => {
    const t = SetupTools.toe(toolDraft.toe || {}), g = SetupTools.camberGain(toolDraft.gain || {}), c = SetupTools.corner(toolDraft.corner || {});
    if ($('#toeRes')) { $('#toeRes').innerHTML = t ? `<b>${t.relation}</b><div class="res-grid"><div><span>单侧</span>${t.side}°</div><div><span>总前束</span>${t.total}°</div><div><span>后 − 前</span>${t.delta} mm</div></div>` : ''; $('#toeToBoard').hidden = !t; }
    if ($('#gainRes')) $('#gainRes').innerHTML = g ? `<div class="res-grid"><div><span>变化</span>${g.difference}°</div><div><span>平均</span>${g.rate}°/mm</div></div>` : '';
    if ($('#cornerRes')) $('#cornerRes').innerHTML = c ? `<div class="res-grid five"><div><span>总重</span>${c.total} g</div><div><span>前 / 后</span>${c.front} / ${c.rear}</div><div><span>左 / 右</span>${c.left} / ${c.right}</div><div><span>左前＋右后</span>${c.cross}</div><div><span>右前＋左后</span>${c.otherCross}</div></div>` : '';
  };
  $$('#toolBody [data-g]').forEach(inp => inp.addEventListener('input', () => { const g = inp.dataset.g; toolDraft[g] = Object.assign({}, toolDraft[g], { [inp.dataset.k]: inp.value }); store.set('toolDraft', toolDraft); calc(); }));
  calc();
  const tb = $('#toeToBoard'); if (tb) tb.onclick = () => { const t = SetupTools.toe(toolDraft.toe || {}); const v = Math.max(-5, Math.min(5, Math.round(parseFloat(t.side) * 2) / 2)); board.frontToe = v; saveBoard(); toast(`已把前束 ${v}° 带入调车板（按 0.5° 取整）`); };
}

/* ---------- WeChat login (via the mini program's one-time wx.login code) ---------- */
const WX_ICON = '<svg viewBox="0 0 24 24" class="wx-ico"><path d="M9 4C5 4 2 6.7 2 10c0 1.9 1 3.6 2.6 4.7L4 17l2.6-1.3c.8.2 1.6.3 2.4.3h.4A5.6 5.6 0 0 1 9 14c0-3.3 3.1-6 7-6h.4C15.6 5.7 12.6 4 9 4z"/><path d="M22 14c0-2.8-2.7-5-6-5s-6 2.2-6 5 2.7 5 6 5c.7 0 1.3-.1 1.9-.3L20 20l-.5-2c1.5-1 2.5-2.4 2.5-4z"/></svg>';
function parseWxCode(text) {
  const t = String(text || '').trim(), m = t.match(/#\/wx\/([A-Za-z0-9_-]{10,128})/);
  return m ? m[1] : (/^[A-Za-z0-9_-]{10,128}$/.test(t) ? t : '');
}
async function wxLogin(code) {
  if (!sb) throw new Error('服务器暂时连不上');
  const r = await fetch(CFG.SUPABASE_URL + '/functions/v1/wx-login', {
    method: 'POST', headers: { 'Content-Type': 'application/json', apikey: CFG.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + (CFG.FUNCTIONS_JWT || CFG.SUPABASE_ANON_KEY) },
    body: JSON.stringify({ code, token: TOKEN })
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.token) throw new Error(data.error || '登录失败，请重试');
  TOKEN = data.token; store.set('token', TOKEN); store.set('wx', true); wxLogged = true;
  profile = data.profile; store.set('profile', profile); if (profile?.nickname) { nickname = profile.nickname; store.set('nick', nickname); }
  store.set('myComments', []); myComments = new Set();
  return data.profile;
}
function wxLoginDialog() {
  const el = document.createElement('div'); el.className = 'cal';
  el.innerHTML = `<form class="login-card wx-card"><div class="wx-badge">${WX_ICON}</div><h2>微信登录</h2>
    <ol class="wx-steps"><li>在微信里打开小程序 <b>「头蚊字 Dou」</b></li><li>点 <b>「登录网站」</b>，会复制一条登录链接</li><li>手机上：直接在浏览器打开这条链接<br>电脑上：发到「文件传输助手」后点开，或粘贴到下面</li></ol>
    <input id="wxCode" placeholder="粘贴登录链接" autocomplete="off"><p class="login-err" id="wxErr"></p>
    <div style="display:flex;gap:10px"><button type="button" class="btn secondary" id="wxCancel">取消</button><button class="btn primary" type="submit" id="wxGo">登录</button></div>
    <p class="muted" style="font-size:12px">登录后，你在小程序上传过的车壳和评论会自动回到你名下；这台设备之前的收藏、点赞、投稿也会一起合并。</p></form>`;
  document.body.appendChild(el);
  const inp = $('#wxCode', el); setTimeout(() => inp.focus(), 50);
  $('#wxCancel', el).onclick = () => el.remove();
  $('form', el).onsubmit = async e => {
    e.preventDefault();
    const code = parseWxCode(inp.value); if (!code) { $('#wxErr', el).textContent = '没认出登录链接，请重新复制'; return; }
    const btn = $('#wxGo', el); btn.disabled = true; btn.textContent = '登录中…';
    try { const p = await wxLogin(code); el.remove(); afterWxLogin(p); }
    catch (ex) { $('#wxErr', el).textContent = ex.message; btn.disabled = false; btn.textContent = '登录'; }
  };
}
function afterWxLogin(p) {
  const extra = (p?.claimed_cars || p?.claimed_comments) ? `，找回 ${p.claimed_cars} 款车壳、${p.claimed_comments} 条评论` : '';
  toast(`欢迎回来，${p?.nickname || '车友'}${extra}`);
  history.replaceState(null, '', '#/me'); lastPage = '#/me'; currentPage = null;
  loadRemote().then(() => { if (route().name !== 'me') location.hash = '#/me'; });
}
/* ---------- 网页版账号：邮箱 + 密码（Supabase Auth，见 supabase/account.sql） ---------- */
let authBusy = false;
const SITE_URL = () => location.origin + location.pathname;
const newToken = () => [...crypto.getRandomValues(new Uint8Array(20))].map(b => b.toString(16).padStart(2, '0')).join('');
function authErr(e) {
  const m = String(e?.message || e || '');
  if (/invalid login credentials/i.test(m)) return '邮箱或密码不对';
  if (/already registered|already been registered|user already exists/i.test(m)) return '这个邮箱已经注册过了，请直接登录';
  if (/email not confirmed/i.test(m)) return '邮箱还没验证：请先点验证邮件里的链接';
  if (/password should be at least|weak password/i.test(m)) return '密码太短，至少 6 位';
  if (/rate limit|too many|seconds/i.test(m)) return '操作太频繁，请过一会儿再试';
  if (/signups not allowed|signup is disabled/i.test(m)) return '网站暂时关闭了注册';
  if (/invalid.*email|unable to validate email/i.test(m)) return '邮箱格式不对';
  if (/same.*password|different from the old/i.test(m)) return '新密码不能和旧密码一样';
  if (/failed to fetch|network/i.test(m)) return '网络连不上，请稍后再试';
  return m || '出错了，请重试';
}
function accountButtons() {
  if (acct) return (wxLogged ? '' : `<button class="btn small wx-btn" id="wxLoginBtn">${WX_ICON} 绑定微信</button>`) + '<button class="btn small secondary" id="logoutBtn">退出登录</button>';
  if (wxLogged) return '<button class="btn small primary" id="bindEmail">绑定邮箱</button><button class="btn small secondary" id="logoutBtn">退出登录</button>';
  return `<button class="btn small primary" id="signupBtn">注册</button><button class="btn small secondary" id="loginBtn">登录</button><button class="btn small wx-btn" id="wxLoginBtn">${WX_ICON} 微信</button>`;
}
// After Supabase Auth has a session: swap this device onto the account's token.
async function finishAccountLogin(nick) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) throw new Error('登录状态丢失，请重新登录');
  const { data, error } = await sb.rpc('cs_account_login', { p_device_token: TOKEN, p_nickname: nick || store.get('pendingNick', '') || '' });
  if (error) throw error;
  store.set('pendingNick', '');
  TOKEN = data.token; store.set('token', TOKEN);
  acct = { email: session.user.email }; store.set('acct', acct);
  wxLogged = !!data.wx; store.set('wx', wxLogged);
  profile = { public_id: data.public_id, nickname: data.nickname, avatar: data.avatar }; store.set('profile', profile);
  if (profile.nickname) { nickname = profile.nickname; store.set('nick', nickname); }
  store.set('myComments', []); myComments = new Set();
  return data;
}
function afterAccountLogin(d, { stay } = {}) {
  toast(d.new ? (d.wx ? `注册成功，已和微信绑定 · 欢迎，${d.nickname}` : `注册成功，欢迎 ${d.nickname}`) : `欢迎回来，${d.nickname}`);
  currentPage = null;
  loadRemote().then(() => { if (!stay && route().name !== 'me') location.hash = '#/me'; else render(); });
}
function authDialog(mode = 'signup', opts = {}) {
  if (!sb) return toast('服务器暂时连不上');
  document.querySelector('.cal.auth')?.remove();
  const el = document.createElement('div'); el.className = 'cal auth';
  document.body.appendChild(el);
  const close = () => el.remove();
  el.addEventListener('click', e => { if (e.target === el) close(); });
  const draw = (m, msg = '') => {
    mode = m;
    const title = m === 'signup' ? (opts.bind ? '绑定邮箱' : '注册账号') : m === 'login' ? (opts.admin ? '管理员登录' : '登录') : '找回密码';
    const tip = m === 'signup'
      ? (wxLogged ? '绑定后，用邮箱或微信登录都是同一个账号。' : '这台设备上已有的投稿、点赞、评论会原样存进新账号；以后换手机、换电脑登录就能同步。')
      : m === 'login' ? (opts.admin ? '管理员账号登录后可删除评论、隐藏车壳。' : '登录后，这台设备上没登录时的投稿和点赞会合并进账号。')
      : '输入注册时的邮箱，我们会发一封重置密码的邮件。';
    el.innerHTML = `<form class="login-card auth-card" novalidate>
      ${m !== 'forgot' && !opts.bind ? `<div class="auth-tabs" role="tablist"><button type="button" role="tab" data-m="signup" class="${m === 'signup' ? 'on' : ''}">注册</button><button type="button" role="tab" data-m="login" class="${m === 'login' ? 'on' : ''}">登录</button></div>` : ''}
      <h2>${title}</h2><p class="muted auth-tip">${tip}</p>
      <input type="email" id="aEmail" placeholder="邮箱（QQ 邮箱、163 都可以）" autocomplete="${m === 'signup' ? 'email' : 'username'}" inputmode="email" required value="${esc(el.dataset.email || '')}">
      ${m !== 'forgot' ? `<div class="pw-field"><input type="password" id="aPass" placeholder="${m === 'signup' ? '设置密码（至少 6 位）' : '密码'}" autocomplete="${m === 'signup' ? 'new-password' : 'current-password'}" minlength="6" required><button type="button" class="pw-eye" id="aEye" aria-label="显示密码">显示</button></div>` : ''}
      ${m === 'signup' ? `<input id="aNick" maxlength="20" placeholder="昵称（投稿和评论时显示，之后可在「我的」里改）" required value="${esc(profile?.nickname || nickname || '')}">` : ''}
      <p class="login-err" id="aErr">${msg}</p>
      <button class="btn primary" type="submit" id="aGo">${m === 'signup' ? (opts.bind ? '绑定' : '注册') : m === 'login' ? '登录' : '发送重置邮件'}</button>
      <div class="auth-links">${m === 'login' ? '<button type="button" class="link-btn" data-m="forgot">忘记密码？</button>' : m === 'forgot' ? '<button type="button" class="link-btn" data-m="login">返回登录</button>' : opts.bind ? '<button type="button" class="link-btn" data-m="login">已有邮箱账号？登录</button>' : '<span></span>'}<button type="button" class="link-btn" id="aCancel">取消</button></div>
    </form>`;
    $$('[data-m]', el).forEach(b => b.onclick = () => { el.dataset.email = $('#aEmail', el).value.trim(); draw(b.dataset.m); });
    $('#aCancel', el).onclick = close;
    const eye = $('#aEye', el); if (eye) eye.onclick = () => { const p = $('#aPass', el); const show = p.type === 'password'; p.type = show ? 'text' : 'password'; eye.textContent = show ? '隐藏' : '显示'; };
    setTimeout(() => ($('#aEmail', el).value ? ($('#aPass', el) || $('#aEmail', el)) : $('#aEmail', el)).focus(), 50);
    $('form', el).onsubmit = submit;
  };
  const fail = m => { $('#aErr', el).textContent = m; const b = $('#aGo', el); b.disabled = false; if (b.dataset.t) b.textContent = b.dataset.t; };
  async function submit(e) {
    e.preventDefault();
    const email = $('#aEmail', el).value.trim().toLowerCase(), pass = $('#aPass', el)?.value || '';
    const nick = $('#aNick', el)?.value.trim() || '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('邮箱格式不对');
    if (mode !== 'forgot' && pass.length < 6) return fail('密码至少 6 位');
    if (mode === 'signup' && !opts.bind && !nick) { $('#aNick', el).focus(); return fail('请填写昵称'); }
    const btn = $('#aGo', el); btn.dataset.t = btn.textContent; btn.disabled = true; btn.textContent = '请稍候…';
    authBusy = true;
    try {
      if (mode === 'forgot') {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: SITE_URL() });
        if (error) throw error;
        el.dataset.email = email;
        return draw('login', `<span class="ok">重置邮件已发到 ${esc(email)}，点邮件里的链接后回到这里设置新密码。</span>`);
      }
      if (mode === 'signup') {
        const { data, error } = await sb.auth.signUp({ email, password: pass, options: { emailRedirectTo: SITE_URL(), data: { nickname: nick } } });
        if (error) throw error;
        if (data.user && Array.isArray(data.user.identities) && !data.user.identities.length) throw new Error('already registered');
        if (!data.session) { // 项目开着「Confirm email」
          store.set('pendingNick', nick);
          el.dataset.email = email;
          return draw('login', `<span class="ok">验证邮件已发到 ${esc(email)}（可能在垃圾箱）。点邮件里的链接后就自动登录了，也可以验证后回来这里登录。</span>`);
        }
        const d = await finishAccountLogin(nick);
        if (nick && d.nickname !== nick && await saveProfile(nick, d.avatar)) d.nickname = nick; // device already had a profile: use the name typed at signup
        close(); afterAccountLogin(d, { stay: opts.stay }); return;
      }
      const { error } = await sb.auth.signInWithPassword({ email, password: pass });
      if (error) throw error;
      const d = await finishAccountLogin();
      close();
      if (opts.admin) { const { data: { session } } = await sb.auth.getSession(); await checkAdmin(session); toast(isAdmin ? '已进入管理模式' : '已登录（这个账号不是管理员）'); currentPage = null; loadRemote(); if (sheetOpen) loadComments(route().arg); }
      else afterAccountLogin(d, { stay: opts.stay });
    } catch (ex) { fail(authErr(ex)); }
    finally { authBusy = false; }
  }
  draw(mode);
}
function newPasswordDialog() {
  document.querySelector('.cal.auth')?.remove();
  const el = document.createElement('div'); el.className = 'cal auth';
  el.innerHTML = `<form class="login-card auth-card"><h2>设置新密码</h2><p class="muted auth-tip">验证成功，给账号设一个新密码。</p>
    <input type="password" id="nPass" placeholder="新密码（至少 6 位）" autocomplete="new-password" minlength="6" required>
    <p class="login-err" id="nErr"></p><button class="btn primary" type="submit" id="nGo">保存新密码</button></form>`;
  document.body.appendChild(el);
  setTimeout(() => $('#nPass', el).focus(), 50);
  $('form', el).onsubmit = async e => {
    e.preventDefault();
    const pass = $('#nPass', el).value; if (pass.length < 6) { $('#nErr', el).textContent = '密码至少 6 位'; return; }
    const btn = $('#nGo', el); btn.disabled = true;
    const { error } = await sb.auth.updateUser({ password: pass });
    if (error) { btn.disabled = false; $('#nErr', el).textContent = authErr(error); return; }
    el.remove(); toast('新密码已保存');
    if (!acct) finishAccountLogin().then(d => afterAccountLogin(d), ex => toast(authErr(ex)));
  };
}
function logout() {
  if (sb) sb.auth.signOut().catch(() => {});
  TOKEN = newToken(); store.set('token', TOKEN);
  wxLogged = false; store.set('wx', false); acct = null; store.set('acct', null);
  profile = null; store.set('profile', null); store.set('myComments', []); myComments = new Set(); myCars = new Set(); liked = new Set();
  isAdmin = false; document.body.classList.remove('admin');
  toast('已退出登录'); currentPage = null; footMeta(); loadRemote().then(render);
}

/* ---------- submit (投稿) ---------- */
async function deleteCar(id) {
  if (!confirm('删除这款车壳？删除后无法恢复。')) return;
  const { data, error } = await sb.rpc('cs_delete_car', { p_id: id, p_token: TOKEN });
  if (error || !data) return toast('删除失败');
  const i = CARS.findIndex(c => c.id === id); if (i >= 0) CARS.splice(i, 1); BY_ID.delete(id); myCars.delete(id);
  closeDetail(); currentPage = null; render(); toast('已删除');
}
function loadImage(file) {
  return new Promise((res, rej) => { const url = URL.createObjectURL(file), im = new Image(); im.onload = () => { URL.revokeObjectURL(url); res(im); }; im.onerror = () => rej(new Error('图片读取失败，请换一张 JPG/PNG')); im.src = url; });
}
async function compress(file, max, q) {
  const im = await loadImage(file);
  const s = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
  const c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * s); c.height = Math.round(im.naturalHeight * s);
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', q));
  return { blob, w: c.width, h: c.height };
}
async function upload(blob) {
  const d = new Date(), path = `uploads/${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}.jpg`;
  const { error } = await sb.storage.from('carshell').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
  if (error) throw new Error('图片上传失败：' + error.message);
  return sb.storage.from('carshell').getPublicUrl(path).data.publicUrl;
}
// 修改投稿：和投稿共用一张表单，只把改动过的字段发给服务器。
function editPage() {
  const c = BY_ID.get(decodeURIComponent(route().arg || ''));
  const msg = !sb ? '服务器暂时连不上，请稍后再试。' : !remote ? '加载中…' : !c ? '这款车壳不存在' : !(myCars.has(c.id) || isAdmin) ? '只能修改自己发布的车壳。换过设备的话，先登录发布时用的账号。' : !goneCount ? '修改功能暂时不可用，请稍后再试。' : '';
  if (msg) { app.innerHTML = `<section class="wrap lib-head page-enter"><h1>修改车壳</h1><p>${msg}</p></section>${sb && remote && c && !loggedIn() ? `<section class="wrap">${loginGate('登录后就能修改自己的投稿')}</section>` : ''}`; return; }
  submitPage(c);
}
function submitPage(car = null) {
  if (!sb) { app.innerHTML = `<section class="wrap lib-head page-enter"><h1>投稿</h1><p>投稿服务暂时不可用，请稍后再试。</p></section>`; return; }
  if (!car && !loggedIn()) { app.innerHTML = `<section class="wrap lib-head page-enter"><h1>投稿车壳</h1><p>投稿需要先注册或登录，换手机、换电脑都能管理自己的车壳。</p></section><section class="wrap">${loginGate('注册只要邮箱和密码，一分钟就好')}</section>`; return; }
  const files = { cover: null, finished: null, scan: null, parts: car ? [...car.parts] : [] };   // parts: File = 新选的，字符串 = 原来就有的
  const numField = (k, l, ph, req) => `<label class="f"><span>${l}${req ? ' <i>*</i>' : ''}</span><div class="unit"><input id="f-${k}" inputmode="decimal" placeholder="${ph}" ${req ? 'required' : ''}><em>mm</em></div></label>`;
  app.innerHTML = `
  ${car ? `<section class="wrap lib-head page-enter"><h1>修改车壳</h1><p>改完保存就生效，点赞、评论和浏览数都会保留。</p></section>` : `<section class="wrap lib-head page-enter"><p class="eyebrow">BUILD YOUR GARAGE</p><h1>投稿车壳</h1><p>记录尺寸与细节，让下一位车友搭配更有把握。</p></section>`}
  <section class="wrap"><form class="submit-form" id="submitForm" novalidate>
    <div class="drop cover-drop" id="coverDrop" tabindex="0" role="button" aria-label="上传封面图"><input type="file" accept="image/*" id="fCover" hidden><div class="drop-empty"><b>＋</b><span>点击上传封面图 <i>*</i></span><small>建议横拍，能看清车壳整体</small></div></div>
    <div class="form-card">
      <label class="f"><span>车壳名称 <i>*</i></span><input id="f-name" maxlength="40" placeholder="如：尼桑400Z LBWK宽体" required></label>
      <div class="f"><span>生产公司</span><div class="chips" id="fBrand">${BRANDS.map((b, i) => `<button type="button" class="chip ${i ? '' : 'on'}" data-v="${b}">${b}</button>`).join('')}</div></div>
      <label class="f"><span>车型分类 <small class="muted" id="modelHint">按名称自动识别，可修改</small></span><select id="f-model">${MODEL_NAMES.map(m => `<option>${m}</option>`).join('')}</select></label>
    </div>
    <div class="form-card"><h3>尺寸</h3><p class="muted">用游标卡尺测量，精确到 0.1 mm，填写时取整数即可。</p>
      <details class="measure-guide"><summary>测量标准（第一次投稿请看）</summary>
        <img src="img/measure-guide.jpg" alt="车壳测量示意图" loading="lazy">
        <dl><dt style="--c:#ba68c8">车身长度</dt><dd>车头最前端到车尾最后端的总长度</dd><dt style="--c:#4fc3f7">轴距</dt><dd>前后轮眉中心点之间的纵向距离</dd>
        <dt style="--c:#e94560">前轮距</dt><dd>左右前轮眉中心点之间的距离（车壳前轮眉位置的宽度）</dd><dt style="--c:#66bb6a">后轮距</dt><dd>左右后轮眉中心点之间的距离（车壳后轮眉位置的宽度）</dd></dl></details>
      <div class="f-grid">${numField('wb', '轴距', '如 98', 1)}${numField('ft', '前轮距', '如 76', 1)}${numField('rt', '后轮距', '如 78', 1)}${numField('len', '车身长度', '选填', 0)}</div>
    </div>
    <div class="form-card">
      <label class="switch-row"><span>宽体车壳</span><input type="checkbox" id="f-wide"><i class="switch"></i></label>
      <div id="wideBox" hidden>
        <label class="f"><span>宽体购买链接</span><input id="f-link" maxlength="600" placeholder="闲鱼、淘宝或天猫链接（选填）"></label>
        <div class="f"><span>宽体 3D 扫描图</span><div class="drop small-drop" id="scanDrop" tabindex="0" role="button"><input type="file" accept="image/*" id="fScan" hidden><div class="drop-empty"><b>＋</b><span>上传扫描图</span></div></div></div>
      </div>
    </div>
    <div class="form-card"><h3>照片</h3>
      <div class="f"><span>成品照片</span><div class="drop small-drop" id="finDrop" tabindex="0" role="button"><input type="file" accept="image/*" id="fFin" hidden><div class="drop-empty"><b>＋</b><span>上传成品照片</span></div></div></div>
      <div class="f"><span>板件图 <small class="muted">最多 9 张</small></span><div class="parts-pick" id="partsPick"><label class="part-add"><input type="file" accept="image/*" multiple id="fParts" hidden><b>＋</b></label></div></div>
    </div>
    <div class="form-card"${car ? ' hidden' : ''}>
      <label class="switch-row"><span>挂到闲鱼 <small class="muted">在售，或者作为代工展示</small></span><input type="checkbox" id="f-sale"><i class="switch"></i></label>
      <div id="saleBox" hidden>
        <div class="kind-pick" id="f-kind" role="radiogroup" aria-label="挂单类型"><button type="button" data-kind="sale" class="on" aria-checked="true">在售<small>卖这款壳</small></button><button type="button" data-kind="commission" aria-checked="false">代工展示<small>这是我的作品，接代工</small></button></div>
        <label class="f"><span>闲鱼链接 <i>*</i></span><textarea id="f-saleurl" rows="2" maxlength="600" placeholder="在闲鱼商品页点「分享 → 复制链接」，整段粘贴进来就行"></textarea><small class="muted" id="saleHint">发布后详情页会有闲鱼跳转按钮，并进入在售或代工专区。</small></label>
        <label class="f"><span id="f-priceLab">价格 <small class="muted">选填</small></span><div class="unit"><input id="f-price" inputmode="decimal" placeholder="不填就显示「价格见闲鱼」"><em>元</em></div></label>
      </div>
    </div>
    <div class="form-card">
      <label class="f"><span>备注</span><textarea id="f-note" maxlength="200" rows="2" placeholder="涂装、改装、注意事项（选填）"></textarea></label>
    </div>
    <p class="form-err" id="formErr" role="alert"></p>
    <button class="btn primary submit-btn" type="submit" id="submitBtn">${car ? '保存修改' : '发布车壳'}</button>
    ${car ? `<a class="btn secondary edit-cancel" href="#/car/${encodeURIComponent(car.id)}">取消</a>` : ''}<p class="muted" style="font-size:13px;text-align:center;margin-top:12px">${car ? '闲鱼链接和价格在车壳详情页里改。' : `发布后立即上架，署名是 ${esc(myName())}，可以在「我的」里改昵称。`}</p>
  </form></section>`;
  const srcOf = f => typeof f === 'string' ? esc(f) : URL.createObjectURL(f);
  const preview = (drop, file) => { const u = srcOf(file); drop.classList.add('has'); drop.querySelector('.drop-empty').innerHTML = `<img src="${u}" alt=""><span class="drop-change">更换</span>`; };
  const bindDrop = (dropId, inputId, key) => {
    const d = $('#' + dropId), inp = $('#' + inputId);
    d.addEventListener('click', () => inp.click());
    d.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.click(); } });
    inp.addEventListener('change', () => { const f = inp.files[0]; if (f) { files[key] = f; preview(d, f); } });
  };
  bindDrop('coverDrop', 'fCover', 'cover'); bindDrop('scanDrop', 'fScan', 'scan'); bindDrop('finDrop', 'fFin', 'finished');
  const renderParts = () => {
    const box = $('#partsPick');
    $$('.part-thumb', box).forEach(n => n.remove());
    files.parts.forEach((f, i) => box.insertAdjacentHTML('beforeend', `<div class="part-thumb"><img src="${srcOf(f)}" alt=""><button type="button" data-rm="${i}" aria-label="移除">×</button></div>`));
    $('.part-add', box).hidden = files.parts.length >= 9;
  };
  $('#fParts').addEventListener('change', e => { files.parts = files.parts.concat([...e.target.files]).slice(0, 9); e.target.value = ''; renderParts(); });
  $('#partsPick').addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (b) { files.parts.splice(+b.dataset.rm, 1); renderParts(); } });
  let brand = BRANDS[0], modelTouched = false;
  $('#fBrand').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; brand = b.dataset.v; $$('#fBrand .chip').forEach(c => c.classList.toggle('on', c === b)); });
  $('#f-name').addEventListener('input', e => { if (!modelTouched) $('#f-model').value = inferModel(e.target.value); });
  $('#f-model').addEventListener('change', () => { modelTouched = true; });
  $('#f-wide').addEventListener('change', e => { $('#wideBox').hidden = !e.target.checked; });
  $('#f-sale').addEventListener('change', e => { $('#saleBox').hidden = !e.target.checked; if (e.target.checked) $('#f-saleurl').focus(); });
  let saleKind = 'sale';
  $('#f-kind').addEventListener('click', e => { const b = e.target.closest('[data-kind]'); if (!b) return; saleKind = b.dataset.kind;
    $$('#f-kind [data-kind]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
    $('#f-priceLab').innerHTML = `${KIND[saleKind].priceLabel} <small class="muted">选填</small>`; $('#f-price').placeholder = `不填就显示「${KIND[saleKind].priceNone}」`; });
  $('#f-saleurl').addEventListener('input', e => { const u = pickSaleUrl(e.target.value); $('#saleHint').textContent = u ? '识别到链接：' + u : (e.target.value.trim() ? '没识别到闲鱼链接' : '发布后详情页会有闲鱼跳转按钮，并进入在售或代工专区。'); $('#saleHint').classList.toggle('ok', !!u); });
  if (car) {
    const pick = (sel, val) => { if (![...sel.options].some(o => o.value === val)) sel.add(new Option(val, val)); sel.value = val; };
    for (const k of ['name', 'wb', 'ft', 'rt', 'len', 'note']) $('#f-' + k).value = car[k] ?? '';
    brand = car.brand; if (!BRANDS.includes(brand)) $('#fBrand').insertAdjacentHTML('beforeend', `<button type="button" class="chip" data-v="${esc(brand)}">${esc(brand)}</button>`);
    $$('#fBrand .chip').forEach(b => b.classList.toggle('on', b.dataset.v === brand));
    pick($('#f-model'), car.model); modelTouched = true; $('#modelHint').textContent = '';
    $('#f-wide').checked = car.wide; $('#wideBox').hidden = !car.wide; $('#f-link').value = car.wideLink || '';
    preview($('#coverDrop'), car.thumb || car.cover);
    if (car.finished) preview($('#finDrop'), car.finished); if (car.scan) preview($('#scanDrop'), car.scan);
    renderParts();
  }
  async function saveEdit({ v, wideOn, wideLink, keepLink, same, btn, fail, err }) {
    const p = {};
    for (const k of ['name', 'wb', 'ft', 'rt', 'len', 'note']) if (!same(k)) p[k] = v(k);
    if (brand !== car.brand) p.brand = brand;
    if ($('#f-model').value !== car.model) p.model = $('#f-model').value;
    if (wideOn !== car.wide) p.wide = wideOn;
    if (wideOn && !keepLink) p.wideLink = wideLink;   // 旧数据里的店名、口令：没动过就原样保留
    const partsChanged = files.parts.length !== car.parts.length || files.parts.some((f, i) => f !== car.parts[i]);
    const scan = wideOn && files.scan;
    if (!Object.keys(p).length && !files.cover && !files.finished && !scan && !partsChanged) return fail('还没有改动');
    err.textContent = ''; btn.disabled = true;
    try {
      if (files.cover || files.finished || scan || files.parts.some(f => typeof f !== 'string')) btn.textContent = '正在上传图片…';
      const one = async f => typeof f === 'string' ? f : upload((await compress(f, 1800, .82)).blob);
      if (files.cover) { const big = await compress(files.cover, 1800, .82), small = await compress(files.cover, 560, .76); p.cover = await upload(big.blob); p.thumb = await upload(small.blob); p.ratio = +(big.w / big.h).toFixed(3); }
      if (files.finished) p.finished = await one(files.finished);
      if (scan) p.scan = await one(files.scan);
      if (partsChanged) { p.parts = []; for (const f of files.parts) p.parts.push(await one(f)); }
      btn.textContent = '正在保存…';
      const { error } = await sb.rpc('cs_edit_car', { p_id: car.id, p_token: TOKEN, p });
      if (error) throw new Error(error.message);
      const { data: row } = await sb.from('cs_cars').select(COLS).eq('id', car.id).single();
      if (row) { window.DOU_I18N?.protect([row.name, row.note]); Object.assign(car, fromRow(row), { comments: car.comments }); }
      toast('已保存'); lastPage = '#/me'; currentPage = null; location.hash = '#/car/' + car.id;
    } catch (ex) { btn.disabled = false; btn.textContent = '保存修改'; fail(ex.message || '保存失败，请重试'); }
  }
  $('#submitForm').addEventListener('submit', async e => {
    e.preventDefault();
    const err = $('#formErr'), btn = $('#submitBtn'), v = id => $('#f-' + id).value.trim();
    const fail = (msg, el) => { err.textContent = msg; el?.scrollIntoView({ block: 'center', behavior: 'smooth' }); el?.focus?.(); };
    if (!car && !files.cover) return fail('请上传封面图', $('#coverDrop'));
    if (!v('name')) return fail('请填写车壳名称', $('#f-name'));
    const same = k => car && v(k) === String(car[k] ?? '');   // 旧数据缺尺寸时，没动过就不强制补
    for (const [k, l, lo, hi] of [['wb', '轴距', 50, 300], ['ft', '前轮距', 30, 250], ['rt', '后轮距', 30, 250]]) { if (same(k)) continue; const n = parseFloat(v(k)); if (!(n >= lo && n <= hi)) return fail(`${l}需要填 ${lo}–${hi} 之间的数字`, $('#f-' + k)); }
    if (v('len') && !(parseFloat(v('len')) >= 50 && parseFloat(v('len')) <= 500)) return fail('车身长度需要在 50–500 mm', $('#f-len'));
    const keepLink = car && v('link') === (car.wideLink || '').trim(), wideOn = $('#f-wide').checked, wideLink = wideOn ? pickSaleUrl(v('link')) : '';
    if (wideOn && v('link') && !wideLink && !keepLink) return fail('宽体链接只支持闲鱼、淘宝、天猫', $('#f-link'));
    if (car) return saveEdit({ v, brand, wideOn, wideLink, keepLink, same, files, btn, fail, err });
    const forSale = $('#f-sale').checked, rawSaleUrl = forSale ? pickSaleUrl(v('saleurl')) : '', price = v('price');
    if (forSale && !rawSaleUrl) return fail('没找到闲鱼链接，请在闲鱼商品页点「分享 → 复制链接」再粘贴', $('#f-saleurl'));
    if (forSale && price && !(parseFloat(price) >= 0 && parseFloat(price) <= 99999)) return fail('价格需要是 0–99999 的数字', $('#f-price'));
    err.textContent = ''; btn.disabled = true;
    let saleUrl = '';
    if (forSale) {
      const label = btn.textContent; btn.textContent = '正在核对链接…'; saleUrl = await vetSaleUrl(rawSaleUrl); btn.textContent = label;
      if (!saleUrl) { btn.disabled = false; return fail(NOT_ITEM, $('#f-saleurl')); }
    }
    const total = 2 + (files.finished ? 1 : 0) + ($('#f-wide').checked && files.scan ? 1 : 0) + files.parts.length; let done = 0;
    const step = () => { btn.textContent = `正在上传图片 ${++done}/${total}…`; };
    try {
      btn.textContent = '正在处理图片…';
      const big = await compress(files.cover, 1800, .82), small = await compress(files.cover, 560, .76);
      const cover = await upload(big.blob); step(); const thumb = await upload(small.blob); step();
      const one = async f => { const r = await upload((await compress(f, 1800, .82)).blob); step(); return r; };
      const finished = files.finished ? await one(files.finished) : '';
      const scan = $('#f-wide').checked && files.scan ? await one(files.scan) : '';
      const parts = []; for (const f of files.parts) parts.push(await one(f));
      btn.textContent = '正在发布…';
      const payload = { name: v('name'), brand, model: $('#f-model').value, wb: v('wb'), ft: v('ft'), rt: v('rt'), len: v('len'), wide: wideOn, wideLink, note: v('note'), by: myName(), forSale, saleUrl, saleKind, salePrice: forSale && price ? +parseFloat(price).toFixed(2) : '', cover, thumb, ratio: +(big.w / big.h).toFixed(3), finished, scan, parts };
      const { data: id, error } = await sb.rpc('cs_add_car', { p: payload, p_token: TOKEN });
      if (error) throw new Error(error.message);
      myCars.add(id);
      const { data: row } = await sb.from('cs_cars').select(COLS).eq('id', id).single();
      if (row) { const c = fromRow(row); CARS.unshift(c); BY_ID.set(c.id, c); }
      toast('发布成功，谢谢分享！');
      lastPage = '#/library'; currentPage = null; location.hash = '#/car/' + id;
    } catch (ex) { btn.disabled = false; btn.textContent = '发布车壳'; fail(ex.message || '发布失败，请重试'); }
  });
}

/* ---------- router ---------- */
let lastPage = '#/', currentPage = null;
function route() {
  const h = location.hash.replace(/^#\/?/, '').split('?')[0];
  const [name, arg] = h.split('/');
  return { name: name || 'home', arg };
}

/* ---------- site visitor counter ---------- */
let siteStats = null; // {visits, visitors, today}
const visitHTML = () => siteStats
  ? `今天有 <b>${(+siteStats.today).toLocaleString()}</b> 位来过，累计 <b>${(+siteStats.visitors).toLocaleString()}</b> 位。`
  : '';
function paintVisits() {
  const el = $('#visitStrip');
  if (el) { el.innerHTML = visitHTML(); el.hidden = !siteStats; requestAnimationFrame(() => el.classList.add('in')); }
  footMeta();
}
async function countVisit() {
  if (!sb) return;
  let counted = false; try { counted = sessionStorage.getItem('dou.counted') === '1'; } catch {}
  const { data, error } = await sb.rpc('cs_site_visit', { p_token: TOKEN, p_count: !counted });
  if (error || !data) return;
  try { sessionStorage.setItem('dou.counted', '1'); } catch {}
  siteStats = data; paintVisits();
}

/* ---------- PWA: service worker + install banner ---------- */
const UA = navigator.userAgent;
const IS_IOS = /iphone|ipad|ipod/i.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const IS_IPAD = /ipad/i.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const IS_WECHAT = /micromessenger/i.test(UA);
const IS_STANDALONE = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let installEvt = null;
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
const IS_ANDROID = /android/i.test(UA);
const IS_MAC_SAFARI = /macintosh/i.test(UA) && /safari/i.test(UA) && !/chrome|chromium|crios|edg|firefox|claude|electron/i.test(UA) && !IS_IPAD;
const installMode = () => IS_STANDALONE ? null : IS_WECHAT ? 'wechat' : installEvt ? 'prompt' : IS_IOS ? 'ios' : IS_ANDROID ? 'android' : IS_MAC_SAFARI ? 'macsafari' : 'desktop';
function syncInstallUI() {
  const mode = installMode();
  const nb = $('#navInstall'); if (nb) nb.hidden = !mode;
  const go = $('#installBar .ib-go'); if (go && mode) go.textContent = mode === 'prompt' ? '安装' : '怎么装';
}
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; footMeta(); syncInstallUI(); scheduleBanner(); });
addEventListener('appinstalled', () => { installEvt = null; hideBanner(); store.set('installed', true); toast('装好了，去桌面找 Dou 吧'); footMeta(); syncInstallUI(); });

function scheduleBanner() {
  clearTimeout(scheduleBanner.t);
  const mode = installMode();
  if (!mode || store.get('installed', false) || $('#installBar')) return;
  const snooze = store.get('installSnooze', 0);
  if (Date.now() < snooze) return;
  scheduleBanner.t = setTimeout(() => showBanner(), 1500);
}
function showBanner() {
  const mode = installMode();
  // only after someone has looked at a few shells, and never over the board or the upload form
  if (!mode || $('#installBar') || store.get('seenCars', 0) < 3 || sheetOpen || $('.cal') || ['setup', 'submit', 'compare'].includes(route().name)) return;
  const sub = mode === 'wechat' ? '微信里装不了，先用浏览器打开本页' : mode === 'prompt' ? '装到桌面后全屏打开，没网也能翻车壳、用调车板' : '全屏打开，没网也能翻车壳、用调车板';
  const btn = mode === 'prompt' ? '安装' : '怎么装';
  const el = document.createElement('div');
  el.id = 'installBar'; el.className = 'install-bar'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', '安装 App');
  el.innerHTML = `<img src="icons/icon-192.png" alt="" width="44" height="44">
    <div class="ib-text"><b>把 Dou 装成 App</b><span>${sub}</span></div>
    <button class="btn primary small ib-go">${btn}</button>
    <button class="ib-x" aria-label="不再提示">${I.x}</button>`;
  document.body.appendChild(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('show')));
  el.querySelector('.ib-go').onclick = () => startInstall();
  el.querySelector('.ib-x').onclick = () => { store.set('installSnooze', Date.now() + 7 * 864e5); hideBanner(); };
}
function hideBanner() {
  const el = $('#installBar'); if (!el) return;
  el.classList.remove('show'); setTimeout(() => el.remove(), 450);
}
async function startInstall() {
  const mode = installMode();
  if (mode === 'prompt') {
    hideBanner();
    installEvt.prompt();
    const { outcome } = await installEvt.userChoice.catch(() => ({}));
    installEvt = null;
    if (outcome !== 'accepted') store.set('installSnooze', Date.now() + 3 * 864e5);
    footMeta();
    return;
  }
  if (mode) { hideBanner(); installGuide(mode); return; }
  toast('你已经在用 App 版了');
}
function installGuide(mode) {
  const share = '<svg viewBox="0 0 24 24" class="ig-ico"><path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>';
  const plus = '<svg viewBox="0 0 24 24" class="ig-ico"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/></svg>';
  const dots = '<span class="ig-key">···</span>';
  const check = '<span class="ig-key">✓</span>';
  const inClaude = /claude|electron/i.test(UA);
  const STEPS = {
    wechat: ['先换到浏览器', [[dots, '点右上角的 <b>···</b>'], ['<span class="ig-key">⤴</span>', '选 <b>在浏览器打开</b>（安卓）或 <b>在 Safari 中打开</b>（苹果）'], [plus, '打开后会再弹出安装提示，照着点就行']]],
    ios: ['添加到主屏幕', [[share, `点${(IS_IPAD || /crios|fxios|edgios/i.test(UA)) ? '地址栏右边' : '屏幕底部'}的 <b>分享</b> 按钮`], [plus, '往下滑，选 <b>添加到主屏幕</b>'], [check, '右上角点 <b>添加</b>，桌面就有 Dou 了']]],
    android: ['添加到桌面', [[dots, '点浏览器右上角的 <b>⋮</b> 或底部的 <b>≡</b> 菜单'], [plus, '选 <b>安装应用</b> 或 <b>添加到主屏幕</b>'], [check, '确认后桌面就有 Dou 了（推荐用 Chrome 或 Edge）']]],
    macsafari: ['添加到程序坞', [['<span class="ig-key">⌘</span>', '点屏幕顶部菜单栏的 <b>文件</b>'], [plus, '选 <b>添加到程序坞</b>（需要 macOS 14 或更新）'], [check, '点 <b>添加</b>，程序坞和启动台里就有 Dou 了']]],
    desktop: [inClaude ? '换个浏览器来装' : '装到电脑上', [
      ['<span class="ig-key">1</span>', inClaude ? '这里是 Claude 的内置浏览器，装不了 App。复制链接，到 <b>Chrome</b>、<b>Edge</b> 或 Mac 的 <b>Safari</b> 里打开' : '这个浏览器不支持安装，请用 <b>Chrome</b>、<b>Edge</b> 或 Mac 的 <b>Safari</b> 打开本页'],
      ['<span class="ig-key">2</span>', 'Chrome / Edge：点地址栏右边的 <b>安装</b> 图标；Safari：<b>文件 → 添加到程序坞</b>'],
      ['<span class="ig-key">3</span>', '手机上更好用：用手机浏览器打开同一个网址，按提示添加到主屏幕']]]
  };
  const [title, steps] = STEPS[mode] || STEPS.desktop;
  const wrap = document.createElement('div');
  wrap.className = 'install-guide';
  wrap.innerHTML = `<div class="ig-backdrop"></div><div class="ig-panel" role="dialog" aria-modal="true" aria-label="安装方法">
    <img src="icons/icon-192.png" alt="" width="64" height="64">
    <h3>${title}</h3>
    <ol>${steps.map(([ico, t]) => `<li>${ico}<span>${t}</span></li>`).join('')}</ol>
    ${mode === 'desktop' || mode === 'wechat' ? '<button class="btn secondary ig-copy">复制网址</button>' : ''}<button class="btn primary ig-ok">知道了</button></div>
    ${mode === 'ios' && !IS_IPAD && !/crios|fxios|edgios/i.test(UA) ? '<div class="ig-arrow" aria-hidden="true"></div>' : ''}`;
  document.body.appendChild(wrap);
  requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('show')));
  const close = () => { wrap.classList.remove('show'); setTimeout(() => wrap.remove(), 400); };
  wrap.querySelector('.ig-ok').onclick = close;
  const cp = wrap.querySelector('.ig-copy'); if (cp) cp.onclick = () => { const u = location.origin + location.pathname; (navigator.clipboard?.writeText(u) || Promise.reject()).then(() => toast('网址已复制'), () => toast(u)); }; wrap.querySelector('.ig-backdrop').onclick = close;
}
const PAGES = { home, library, kits: kitsPage, rank, sale: salePage, setup, saved: savedPage, compare: comparePage, submit: () => submitPage(), edit: editPage, me: mePage, u: userPage, tools: toolsPage };
function render() {
  const r = route();
  if (r.name === 'wx') {
    const code = parseWxCode(location.hash);
    history.replaceState(null, '', '#/me'); lastPage = '#/me';
    renderPage('me'); currentPage = '#/me';
    if (!code) { toast('登录链接无效'); return; }
    toast('正在用微信登录…');
    const go = () => wxLogin(code).then(afterWxLogin, ex => { toast(ex.message); });
    sb ? go() : toast('服务器暂时连不上');
    return;
  }
  if (r.name === 'login' || r.name === 'signup') {
    history.replaceState(null, '', '#/me'); lastPage = '#/me';
    renderPage('me'); currentPage = '#/me';
    if (!acct && sb) authDialog(r.name);
    return;
  }
  if (r.name === 'car') {
    if (!currentPage) renderPage((lastPage.replace(/^#\/?/, '').split(/[?/]/)[0]) || 'home');
    openDetail(decodeURIComponent(r.arg || ''));
    return;
  }
  closeDetail(); closeSpot();
  const key = location.hash || '#/';
  if (key === currentPage) return;
  lastPage = key;
  renderPage(r.name);
}
function renderPage(name) {
  if (name === 'setup' || name === 'submit' || name === 'edit') hideBanner(); else scheduleBanner();
  heroCleanup?.();
  const fn = PAGES[name] || home;
  const go = () => { fn(); currentPage = location.hash || '#/'; if (route().name === 'car') currentPage = lastPage; reveal(); renderDock(); updateNav(name); };
  if (document.startViewTransition && !reduceMotion && currentPage && innerWidth > 900) {   // phones switch pages at once
    // A second navigation during the animation skips the first one; that's expected, so don't log it as an error.
    const vt = document.startViewTransition(go); [vt.ready, vt.finished, vt.updateCallbackDone].forEach(p => p && p.catch(() => {}));
  } else go();
  if (route().name !== 'car') scrollTo({ top: 0, behavior: 'instant' });
}
const NAV_HOME = { kits: 'library', rank: 'library', sale: 'library', saved: 'library', compare: 'library', tools: 'setup', edit: 'me' };
function updateNav(name) {
  $$('.nav-links, .tabbar').forEach(box => { const k = $(`[data-nav="${name}"]`, box) ? name : NAV_HOME[name]; $$('[data-nav]', box).forEach(a => { const on = a.dataset.nav === k; a.classList.toggle('on', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); }); });
  moveNavInd();
}
function moveNavInd() {
  const links = $('.nav-links'); if (!links) return;
  let ind = $('.nav-ind', links); if (!ind) { ind = document.createElement('i'); ind.className = 'nav-ind'; links.appendChild(ind); }
  const on = $('a.on', links);
  if (!on || !on.offsetWidth) { ind.style.opacity = '0'; return; }
  ind.style.opacity = '1'; ind.style.width = on.offsetWidth + 'px'; ind.style.transform = `translateX(${on.offsetLeft}px)`;
}
addEventListener('hashchange', render);
footMeta();
updateBadge();
render();
loadRemote();
syncInstallUI();
$('#navInstall').onclick = startInstall;
countVisit();
scheduleBanner();
if (sb) sb.auth.onAuthStateChange((event) => { if (event === 'PASSWORD_RECOVERY') setTimeout(() => newPasswordDialog(), 0); });
})();
