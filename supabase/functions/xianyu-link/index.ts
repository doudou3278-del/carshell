// Supabase Edge Function: xianyu-link
// POST { url } → { ok: true, id }   the link leads to this Xianyu item
//              → { ok: false }       the link opened fine but is not a Xianyu item
//              → { ok: null }        could not tell (network / risk control) — the site then keeps the original link
// Only ever requests Xianyu / Taobao hosts, checks every redirect hop, and never returns page content.
const HOST = /^([a-z0-9-]+\.)*(goofish\.com|taobao\.com|tb\.cn|xianyu\.com|tmall\.com)$/i;
const ITEM_HOST = /^([a-z0-9-]+\.)*(goofish\.com|xianyu\.com)$|^2\.taobao\.com$/i;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, apikey, authorization, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

function allowed(s: string): URL | null {
  try {
    const u = new URL(s);
    if (u.protocol === 'http:') u.protocol = 'https:';
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && HOST.test(u.hostname) ? u : null;
  } catch { return null; }
}
function itemId(u: URL): string {
  if (!ITEM_HOST.test(u.hostname) || !/item|detail/i.test(u.pathname)) return '';
  const id = u.searchParams.get('id') ?? u.searchParams.get('itemId') ?? '';
  return /^\d{6,20}$/.test(id) ? id : '';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return reply({ error: 'method not allowed' }, 405);
  let raw = '';
  try { raw = String((await req.json()).url ?? '').slice(0, 500); } catch { return reply({ error: 'bad request' }, 400); }
  let u = allowed(raw);
  if (!u) return reply({ ok: false });

  const stop = AbortSignal.timeout(8000);
  try {
    for (let hop = 0; hop < 5; hop++) {
      const id = itemId(u);
      if (id) return reply({ ok: true, id });
      const res: Response = await fetch(u, { redirect: 'manual', signal: stop, headers: {
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        'Accept-Language': 'zh-CN,zh;q=0.9' } });
      let next = res.headers.get('location') ?? '';
      if (next) await res.body?.cancel();
      else {
        if (!res.ok || !/(^|\.)tb\.cn$/i.test(u.hostname)) { await res.body?.cancel(); return reply({ ok: null }); }
        // m.tb.cn answers with a small page that jumps by script: var url = '…'
        const html = (await res.text()).slice(0, 200_000);
        next = html.match(/\burl\s*=\s*['"](https?:\/\/[^'"]+)['"]/)?.[1]?.replaceAll('&amp;', '&') ?? '';
        if (!next) return reply({ ok: null });
      }
      const n = allowed(new URL(next, u).href);
      if (!n) return reply({ ok: false });
      u = n;
      // a Taobao / Tmall product page: a real destination, just not Xianyu
      if (/^(item|detail|m)\.(taobao|tmall)\.com$|^(detail|item)\.m\.(taobao|tmall)\.com$/i.test(u.hostname)) return reply({ ok: false });
    }
  } catch (e) { console.warn('xianyu-link', e); }
  return reply({ ok: null });
});
