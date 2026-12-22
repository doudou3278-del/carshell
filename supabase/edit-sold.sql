-- =====================================================================
-- v25 (2026-12-21)：车主修改自己的投稿 + 「已经卖掉了」反馈
--   1. cs_edit_car：车主（或管理员）改名称、尺寸、照片、备注；没传的字段保持原样
--   2. cs_sale_gone：登录的车友反馈「已经卖掉了」；第 1 位 → 页面提示买家，
--      第 2 位 → 自动下架（和举报不同：不封链接，车主可以重新挂上）
--   3. cs_my_activity：车主在「消息」里能看到反馈
-- 在 sale-safety.sql、activity-garage.sql 之后运行一次（可重复运行），不改已有数据。
-- =====================================================================

-- ---------- 修改投稿 ----------
create or replace function public.cs_edit_car(p_id text, p_token text, p jsonb)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  c cs_cars; u text; old_imgs text[];
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception '数据格式不对'; end if;
  select * into c from cs_cars where id = p_id
    and ((owner_hash <> '' and owner_hash = cs_hash(p_token)) or public.is_admin()) for update;
  if c.id is null then raise exception '只能修改自己发布的车壳'; end if;
  old_imgs := array[c.cover, c.thumb, c.finished, c.scan] || array(select jsonb_array_elements_text(c.parts));

  if p ? 'name' then c.name := btrim(coalesce(p->>'name', ''));
    if char_length(c.name) not between 1 and 40 then raise exception '车壳名称需要 1–40 个字'; end if; end if;
  if p ? 'brand' then c.brand := btrim(coalesce(p->>'brand', ''));
    if char_length(c.brand) not between 1 and 10 then raise exception '品牌或车型不正确'; end if; end if;
  if p ? 'model' then c.model := btrim(coalesce(p->>'model', ''));
    if char_length(c.model) not between 1 and 20 then raise exception '品牌或车型不正确'; end if; end if;
  if p ? 'wb' then c.wb := nullif(p->>'wb', '')::numeric;
    if c.wb is null or c.wb not between 50 and 300 then raise exception '轴距需在 50–300 mm'; end if; end if;
  if p ? 'ft' then c.ft := nullif(p->>'ft', '')::numeric;
    if c.ft is null or c.ft not between 30 and 250 then raise exception '前轮距需在 30–250 mm'; end if; end if;
  if p ? 'rt' then c.rt := nullif(p->>'rt', '')::numeric;
    if c.rt is null or c.rt not between 30 and 250 then raise exception '后轮距需在 30–250 mm'; end if; end if;
  if p ? 'len' then c.len := nullif(p->>'len', '')::numeric;
    if c.len is not null and c.len not between 50 and 500 then raise exception '车身长度需在 50–500 mm'; end if; end if;
  if p ? 'note' then c.note := btrim(coalesce(p->>'note', ''));
    if char_length(c.note) > 200 then raise exception '备注最多 200 字'; end if; end if;
  if p ? 'wide' then c.wide := coalesce((p->>'wide')::boolean, false); end if;
  if p ? 'wideLink' then c.wide_link := btrim(coalesce(p->>'wideLink', ''));
    if c.wide_link <> '' and not cs_sale_url_ok(c.wide_link) then raise exception '宽体链接只支持闲鱼、淘宝、天猫'; end if; end if;
  if p ? 'cover' then c.cover := coalesce(p->>'cover', ''); c.thumb := coalesce(p->>'thumb', '');
    c.ratio := coalesce(nullif(p->>'ratio', '')::numeric, 1.33);
    if c.cover = '' or c.thumb = '' then raise exception '请上传封面图'; end if; end if;
  if p ? 'finished' then c.finished := coalesce(p->>'finished', ''); end if;
  if p ? 'scan' then c.scan := coalesce(p->>'scan', ''); end if;
  if p ? 'parts' then c.parts := p->'parts';
    if jsonb_typeof(c.parts) <> 'array' or jsonb_array_length(c.parts) > 9 then raise exception '板件图最多 9 张'; end if; end if;

  -- 新图片必须是本站上传的；原来就有的图片可以留着
  for u in select unnest(array[c.cover, c.thumb, c.finished, c.scan]) union all select jsonb_array_elements_text(c.parts) loop
    if u is null or (u <> '' and u <> all (old_imgs)
       and u !~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/carshell/uploads/[A-Za-z0-9_./-]+$') then
      raise exception '图片地址不正确'; end if;
  end loop;

  update cs_cars set name = c.name, brand = c.brand, model = c.model, wb = c.wb, ft = c.ft, rt = c.rt, len = c.len,
    note = c.note, wide = c.wide, wide_link = c.wide_link, cover = c.cover, thumb = c.thumb, ratio = c.ratio,
    finished = c.finished, scan = c.scan, parts = c.parts
  where id = p_id;
  return true;
end $$;

-- ---------- 「已经卖掉了」反馈 ----------
create table if not exists public.cs_sale_gone (
  car_id     text not null references public.cs_cars(id) on delete cascade,
  reporter   text not null,
  link_key   text not null,
  auto_off   boolean not null default false,   -- true = 这一条触发了自动下架
  created_at timestamptz not null default now(),
  primary key (car_id, reporter, link_key)     -- 同一条链接每人只能反馈一次，重新挂上后也不能再反馈
);
alter table public.cs_sale_gone enable row level security;   -- only via functions
revoke all on public.cs_sale_gone from anon, authenticated;

-- 正在挂着的车壳里，这一次挂出之后收到的反馈数
create or replace function public.cs_gone_list()
returns table (car_id text, n int)
language sql stable security definer set search_path = public as $$
  select c.id, count(*)::int from cs_cars c join cs_sale_gone g on g.car_id = c.id and g.link_key = cs_sale_key(c.sale_url)
   where c.for_sale and c.status = 'active' and extract(epoch from g.created_at) * 1000 >= coalesce(c.sale_ms, 0)
   group by c.id
$$;

-- 返回 true = 已自动下架
create or replace function public.cs_sale_gone(p_car text, p_token text)
returns boolean
language plpgsql security definer set search_path = public as $$
declare h text; c record; k text; n int;
begin
  if not cs_is_member(p_token) then raise exception '请先注册或登录再反馈'; end if;
  h := cs_hash(p_token);
  select id, owner_hash, sale_url, sale_ms into c from cs_cars where id = p_car and status = 'active' and for_sale for update;
  if c.id is null then raise exception '这条链接已经下架了'; end if;
  if c.owner_hash = h then raise exception '这是你自己的车壳，直接点下架就行'; end if;
  if (select count(*) from cs_sale_gone where reporter = h and created_at > now() - interval '1 day') >= 10 then
    raise exception '今天反馈太多了，请明天再来';
  end if;
  k := cs_sale_key(c.sale_url);
  insert into cs_sale_gone (car_id, reporter, link_key) values (p_car, h, k) on conflict do nothing;
  if not found then raise exception '你已经反馈过这条链接了'; end if;
  select count(*) into n from cs_sale_gone where car_id = p_car and link_key = k
    and extract(epoch from created_at) * 1000 >= coalesce(c.sale_ms, 0);
  if n < 2 then return false; end if;
  update cs_sale_gone set auto_off = true where car_id = p_car and reporter = h and link_key = k;
  update cs_cars set for_sale = false, sale_url = '', sale_price = null, sale_kind = 'sale', sale_ms = null where id = p_car;
  return true;
end $$;

-- ---------- 消息：activity-garage.sql 的版本 + 「已经卖掉了」（以本文件为准） ----------
create or replace function public.cs_my_activity(p_token text)
returns json
language plpgsql stable security definer set search_path = public as $$
declare h text;
begin
  if p_token is null or char_length(p_token) < 24 then return '[]'::json; end if;
  h := cs_hash(p_token);
  return coalesce((
    select json_agg(x order by x.at desc) from (
      -- comments on my shells
      (select 'comment' as kind, c.car_id, c.nickname, c.avatar, c.content, c.created_at as at, 1 as n
         from cs_comments c join cs_cars k on k.id = c.car_id
        where k.owner_hash = h and c.token_hash <> h and c.created_at > now() - interval '60 days'
        order by c.created_at desc limit 60)
      union all
      -- replies under shells I commented on (not mine)
      (select 'reply', c.car_id, c.nickname, c.avatar, c.content, c.created_at, 1
         from cs_comments c join cs_cars k on k.id = c.car_id
        where k.owner_hash <> h and c.token_hash <> h and c.created_at > now() - interval '30 days'
          and c.created_at > (select min(m.created_at) from cs_comments m where m.car_id = c.car_id and m.token_hash = h)
        order by c.created_at desc limit 40)
      union all
      -- likes on my shells, grouped per shell per day (likers stay anonymous)
      (select 'like', l.car_id, '', '', '', max(l.created_at), count(*)::int
         from cs_likes l join cs_cars k on k.id = l.car_id
        where k.owner_hash = h and l.token_hash <> h and l.created_at > now() - interval '60 days'
        group by l.car_id, date_trunc('day', l.created_at)
        order by max(l.created_at) desc limit 60)
      union all
      -- "already sold" feedback on my shells (reporters stay anonymous)
      (select case when g.auto_off then 'soldoff' else 'gone' end, g.car_id, '', '', '', g.created_at, 1
         from cs_sale_gone g join cs_cars k on k.id = g.car_id
        where k.owner_hash = h and g.created_at > now() - interval '60 days'
          -- still listed under the same link, or this one took it down
          and (g.auto_off or (k.for_sale and g.link_key = cs_sale_key(k.sale_url) and extract(epoch from g.created_at) * 1000 >= coalesce(k.sale_ms, 0)))
        order by g.created_at desc limit 20)
    ) x
  ), '[]'::json);
end $$;

revoke execute on function public.cs_edit_car(text,text,jsonb), public.cs_gone_list(), public.cs_sale_gone(text,text), public.cs_my_activity(text) from public;
grant execute on function public.cs_edit_car(text,text,jsonb), public.cs_gone_list(), public.cs_sale_gone(text,text), public.cs_my_activity(text) to anon, authenticated;
notify pgrst, 'reload schema';
