/* 头蚊字 Dou — service worker
 * 页面：先走网络，2 秒没回来就先用上次的
 * 脚本和样式：文件名带 ?v= 版本号，存过就直接用，改了版本号才重新下载
 * 车壳图片：先用缓存，没有再下载（翻过的车壳断网也能看）
 * Supabase 接口（评论、点赞、登录）：不缓存，直接走网络
 */
const VERSION = 'dou-v32';
const SHELL = `${VERSION}-shell`;
const IMGS = 'dou-img-2';   // 换版本时不清空，访客存好的图能一直用
const IMG_LIMIT = 700;
const CORE = [
  './',
  './index.html',
  './style.css?v=42',
  './app.js?v=43',
  './fx.js?v=2',
  './board.js?v=8',
  './steering.js?v=1',
  './data.js?v=5',
  './kits.js?v=2',
  './i18n.js?v=21',
  './config.js?v=3',
  './vendor-supabase.js?v=2.121.0',
  './manifest.webmanifest',
  './icon.png',
  './icons/icon-192.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (!k.startsWith(VERSION) && k !== IMGS) await caches.delete(k);
    await self.clients.claim();
  })());
});

const isImg = (req, url) => req.destination === 'image' || /\.(jpe?g|png|webp|gif|avif)$/i.test(url.pathname);

async function trim(name, max) {
  const c = await caches.open(name);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
}

async function networkFirst(req, cacheKey) {
  const c = await caches.open(SHELL);
  try {
    const res = await fetch(req);
    if (res.ok) c.put(cacheKey || req, res.clone());
    return res;
  } catch (err) {
    const hit = await c.match(cacheKey || req, { ignoreSearch: false }) || await c.match(cacheKey || req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') return (await c.match('./index.html')) || (await c.match('./'));
    throw err;
  }
}

// 页面本身：网慢就先给上次的，新的下好了存起来下次用
async function pageFirst(req) {
  const c = await caches.open(SHELL), hit = await c.match('./index.html');
  const net = networkFirst(req, './index.html');
  if (!hit) return net;
  return Promise.race([net, new Promise(ok => setTimeout(() => ok(hit.clone()), 2000))]);
}

let puts = 0;
async function cacheFirst(req, name = IMGS) {
  const c = await caches.open(name);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') { c.put(req, res.clone()); if (name === IMGS && ++puts % 20 === 0) trim(IMGS, IMG_LIMIT); }
  return res;
}

async function staleWhileRevalidate(req) {
  const c = await caches.open(SHELL);
  const hit = await c.match(req);
  const net = fetch(req).then(res => { if (res.ok) c.put(req, res.clone()); return res; }).catch(() => hit);
  return hit || net;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Supabase 存储里的车壳图片 → 缓存优先
  if (url.hostname.endsWith('.supabase.co')) {
    if (url.pathname.startsWith('/storage/v1/object/public/') && isImg(req, url)) e.respondWith(cacheFirst(req));
    return; // 数据接口不缓存
  }
  // supabase-js 等 CDN 脚本，以及 jsDelivr 上的车壳图
  if (url.hostname === 'cdn.jsdelivr.net') {
    e.respondWith(isImg(req, url) ? cacheFirst(req) : staleWhileRevalidate(req));
    return;
  }
  if (url.origin !== location.origin) return;

  if (req.mode === 'navigate') { e.respondWith(pageFirst(req)); return; }
  if (isImg(req, url) && url.pathname.includes('/img/')) { e.respondWith(cacheFirst(req)); return; }
  if (url.searchParams.has('v')) { e.respondWith(cacheFirst(req, SHELL)); return; }
  e.respondWith(networkFirst(req));
});
