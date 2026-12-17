-- =====================================================================
-- v20 (2026-12-17)：闲鱼链接防钓鱼（全自动，不需要人工审核）
--   1. 「宽体购买链接」也只收闲鱼 / 淘宝 / 天猫链接（原来任何网址都能填）
--   2. 举报：注册满一天的账号可举报；满 3 个不同账号 → 链接自动下架，
--      这款车壳和这条链接都不能再挂，管理员重新挂上即解除
-- 在 require-login.sql 之后运行一次（可重复运行）。cs_set_sale 以本文件为准。
-- =====================================================================

create table if not exists public.cs_sale_reports (
  car_id     text not null references public.cs_cars(id) on delete cascade,
  reporter   text not null,
  url        text not null,
  reason     text not null,
  created_at timestamptz not null default now(),
  primary key (car_id, reporter)
);
create table if not exists public.cs_sale_blocked (
  car_id     text primary key,             -- no FK: the block must survive deleting the car
  link_key   text not null,
  url        text not null,
  created_at timestamptz not null default now()
);
create index if not exists cs_sale_blocked_key on public.cs_sale_blocked(link_key);
alter table public.cs_sale_reports enable row level security;   -- no policies: only via functions
alter table public.cs_sale_blocked enable row level security;
revoke all on public.cs_sale_reports, public.cs_sale_blocked from anon, authenticated;

-- Same item = same key: the item number when the link has one, otherwise the link without its query.
create or replace function public.cs_sale_key(u text)
returns text language sql immutable as $$
  select coalesce(substring(u from '[?&]id=([0-9]{6,20})'), lower(regexp_replace(u, '^https?://|[?#].*$', '', 'gi')))
$$;

create or replace function public.cs_sale_is_blocked(p_car text, u text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from cs_sale_blocked where car_id = p_car or link_key = cs_sale_key(u))
$$;
revoke execute on function public.cs_sale_is_blocked(text,text) from public, anon, authenticated;

-- ---------- 投稿：修改线上定义里的对应语句；找不到就报错，整段回滚 ----------
do $$
declare d text; o text;
begin
  o := pg_get_functiondef('public.cs_add_car(jsonb,text)'::regprocedure);
  if position('cs_sale_is_blocked' in o) = 0 then
    d := replace(o, $a$if v_link <> '' and (char_length(v_link) > 300 or v_link !~* '^https?://') then raise exception '宽体链接需以 http 开头'; end if;$a$,
      $b$if v_wide and v_link <> '' and not cs_sale_url_ok(v_link) then raise exception '宽体链接只支持闲鱼、淘宝、天猫'; end if;$b$);
    if d = o then raise exception 'cs_add_car: 没找到宽体链接语句'; end if;
    o := d;
    d := replace(o, $a$raise exception '请填写闲鱼商品链接'; end if;$a$,
      $b$raise exception '请填写闲鱼商品链接'; end if;
  if v_sale and cs_sale_is_blocked('', v_sale_url) then raise exception '这条链接被多人举报，已停用'; end if;$b$);
    if d = o then raise exception 'cs_add_car: 没找到闲鱼链接语句'; end if;
    execute d;
  end if;
end $$;

-- ---------- 车主或管理员：挂上 / 修改 / 下架 ----------
create or replace function public.cs_set_sale(p_id text, p_token text, p_on boolean, p_url text, p_price numeric, p_kind text default 'sale')
returns boolean
language plpgsql security definer set search_path = public as $$
declare v_url text := btrim(coalesce(p_url, '')); v_kind text := coalesce(nullif(p_kind, ''), 'sale');
begin
  if not exists (select 1 from cs_cars where id = p_id
                 and ((owner_hash <> '' and owner_hash = cs_hash(p_token)) or public.is_admin())) then
    raise exception '只能修改自己发布的车壳';
  end if;
  if v_kind not in ('sale', 'commission') then raise exception '挂单类型不正确'; end if;
  if p_on and not cs_sale_url_ok(v_url) then raise exception '请填写闲鱼商品链接'; end if;
  if p_on and p_price is not null and p_price not between 0 and 99999 then raise exception '价格需在 0–99999 元'; end if;
  if p_on and public.is_admin() then
    delete from cs_sale_blocked where car_id = p_id or link_key = cs_sale_key(v_url);
    delete from cs_sale_reports where car_id = p_id;
  elsif p_on and cs_sale_is_blocked(p_id, v_url) then
    raise exception '这款车壳的链接被多人举报，已停用。有误会请联系站长';
  end if;
  update cs_cars set
    for_sale = p_on,
    sale_url = case when p_on then v_url else '' end,
    sale_price = case when p_on then p_price end,
    sale_kind = case when p_on then v_kind else 'sale' end,
    sale_ms = case when p_on then coalesce(case when for_sale then sale_ms end, (extract(epoch from now())*1000)::bigint) end
  where id = p_id;
  return true;
end $$;

-- ---------- 举报；返回 true = 已达到 3 人，链接自动下架 ----------
create or replace function public.cs_report_sale(p_car text, p_token text, p_reason text)
returns boolean
language plpgsql security definer set search_path = public as $$
declare h text; c record; n int;
begin
  if not cs_is_member(p_token) then raise exception '请先注册或登录再举报'; end if;
  if coalesce(p_reason, '') not in ('phishing', 'offsite', 'fake', 'other') then raise exception '请选择举报原因'; end if;
  if not exists (select 1 from cs_accounts where token = p_token and created_at < now() - interval '1 day')
     and not exists (select 1 from cs_wx_accounts where token = p_token and created_at < now() - interval '1 day') then
    raise exception '账号注册满一天后才能举报';
  end if;
  h := cs_hash(p_token);
  select id, owner_hash, sale_url into c from cs_cars where id = p_car and status = 'active' and for_sale for update;
  if c.id is null then raise exception '这条链接已经下架了'; end if;
  if c.owner_hash = h then raise exception '不能举报自己的链接'; end if;
  if (select count(*) from cs_sale_reports where reporter = h and created_at > now() - interval '1 day') >= 10 then
    raise exception '今天举报太多了，请明天再来';
  end if;
  insert into cs_sale_reports (car_id, reporter, url, reason) values (p_car, h, c.sale_url, p_reason)
    on conflict (car_id, reporter) do update set url = excluded.url, reason = excluded.reason, created_at = now();
  select count(*) into n from cs_sale_reports where car_id = p_car;
  if n < 3 then return false; end if;
  insert into cs_sale_blocked (car_id, link_key, url) values (p_car, cs_sale_key(c.sale_url), c.sale_url)
    on conflict (car_id) do update set link_key = excluded.link_key, url = excluded.url, created_at = now();
  update cs_cars set for_sale = false, sale_url = '', sale_price = null, sale_kind = 'sale', sale_ms = null where id = p_car;
  return true;
end $$;
revoke execute on function public.cs_report_sale(text,text,text) from public;
grant execute on function public.cs_report_sale(text,text,text) to anon, authenticated;
