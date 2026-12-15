-- =====================================================================
-- v13：在售（车友把自己的车壳挂到闲鱼，详情页一键跳转；在售专区 #/sale）
-- 在 submit.sql 之后运行一次。cs_add_car 以本文件为准（多了在售字段）。
-- =====================================================================

alter table public.cs_cars add column if not exists for_sale boolean not null default false;
alter table public.cs_cars add column if not exists sale_url text not null default '';
alter table public.cs_cars add column if not exists sale_price numeric;
alter table public.cs_cars add column if not exists sale_ms bigint;

grant select (for_sale, sale_url, sale_price, sale_ms) on public.cs_cars to anon, authenticated;

-- Only Xianyu / Taobao links (incl. the m.tb.cn share links) — no arbitrary sites.
create or replace function public.cs_sale_url_ok(u text)
returns boolean
language sql immutable as $$
  select char_length(u) <= 500
     and u ~* '^https?://([a-z0-9-]+\.)*(goofish\.com|taobao\.com|tb\.cn|xianyu\.com|tmall\.com)(:[0-9]+)?([/?#]|$)'
     and u !~ '[\s"''<>]'
$$;

-- ---------- Submit a car (same as submit.sql + sale fields) ----------
create or replace function public.cs_add_car(p jsonb, p_token text)
returns text
language plpgsql security definer set search_path = public as $$
declare
  h text; new_id text;
  v_name text := btrim(coalesce(p->>'name',''));
  v_brand text := btrim(coalesce(p->>'brand','其他'));
  v_model text := btrim(coalesce(p->>'model','其他'));
  v_by text := btrim(coalesce(p->>'by',''));
  v_note text := btrim(coalesce(p->>'note',''));
  v_link text := btrim(coalesce(p->>'wideLink',''));
  v_wide boolean := coalesce((p->>'wide')::boolean, false);
  v_wb numeric := nullif(p->>'wb','')::numeric;
  v_ft numeric := nullif(p->>'ft','')::numeric;
  v_rt numeric := nullif(p->>'rt','')::numeric;
  v_len numeric := nullif(p->>'len','')::numeric;
  v_cover text := coalesce(p->>'cover',''); v_thumb text := coalesce(p->>'thumb','');
  v_finished text := coalesce(p->>'finished',''); v_scan text := coalesce(p->>'scan','');
  v_parts jsonb := coalesce(p->'parts','[]'::jsonb);
  v_sale boolean := coalesce((p->>'forSale')::boolean, false);
  v_sale_url text := btrim(coalesce(p->>'saleUrl',''));
  v_price numeric := nullif(p->>'salePrice','')::numeric;
  u text;
begin
  if p_token is null or char_length(p_token) < 24 then raise exception '无效的设备标识'; end if;
  h := cs_hash(p_token);
  if char_length(v_name) not between 1 and 40 then raise exception '车壳名称需要 1–40 个字'; end if;
  if char_length(v_by) not between 1 and 20 then raise exception '昵称需要 1–20 个字'; end if;
  if char_length(v_brand) not between 1 and 10 or char_length(v_model) not between 1 and 20 then raise exception '品牌或车型不正确'; end if;
  if char_length(v_note) > 200 then raise exception '备注最多 200 字'; end if;
  if v_wb is null or v_wb not between 50 and 300 then raise exception '轴距需在 50–300 mm'; end if;
  if v_ft is null or v_ft not between 30 and 250 then raise exception '前轮距需在 30–250 mm'; end if;
  if v_rt is null or v_rt not between 30 and 250 then raise exception '后轮距需在 30–250 mm'; end if;
  if v_len is not null and v_len not between 50 and 500 then raise exception '车身长度需在 50–500 mm'; end if;
  if v_link <> '' and (char_length(v_link) > 300 or v_link !~* '^https?://') then raise exception '宽体链接需以 http 开头'; end if;
  if v_sale and not cs_sale_url_ok(v_sale_url) then raise exception '请填写闲鱼商品链接'; end if;
  if v_price is not null and v_price not between 0 and 99999 then raise exception '价格需在 0–99999 元'; end if;
  if jsonb_typeof(v_parts) <> 'array' or jsonb_array_length(v_parts) > 9 then raise exception '板件图最多 9 张'; end if;
  if v_cover = '' then raise exception '请上传封面图'; end if;
  for u in select unnest(array_remove(array[v_cover, v_thumb, v_finished, v_scan], ''))
           union all select jsonb_array_elements_text(v_parts) loop
    if u !~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/carshell/uploads/[A-Za-z0-9_./-]+$' then
      raise exception '图片地址不正确'; end if;
  end loop;
  if (select count(*) from cs_cars where owner_hash = h and created_ms > (extract(epoch from now() - interval '1 hour')*1000)) >= 3
    then raise exception '一小时最多投稿 3 款，请稍后再来'; end if;
  if (select count(*) from cs_cars where owner_hash <> '' and created_ms > (extract(epoch from now() - interval '1 hour')*1000)) >= 30
    then raise exception '投稿太多了，请稍后再试'; end if;

  new_id := 'w' || replace(gen_random_uuid()::text, '-', '');
  insert into cs_cars (id, name, brand, model, wide, wide_link, len, wb, ft, rt, cover, thumb, ratio,
                       finished, scan, parts, note, by_name, by_id, owner_hash,
                       for_sale, sale_url, sale_price, sale_ms)
  values (new_id, v_name, v_brand, v_model, v_wide, case when v_wide then v_link else '' end, v_len, v_wb, v_ft, v_rt,
          v_cover, v_thumb, coalesce(nullif(p->>'ratio','')::numeric, 1.33),
          v_finished, case when v_wide then v_scan else '' end, v_parts, v_note, v_by, left(h, 8), h,
          v_sale, case when v_sale then v_sale_url else '' end, case when v_sale then v_price end,
          case when v_sale then (extract(epoch from now())*1000)::bigint end);
  return new_id;
end $$;

-- ---------- Owner (same device / account) or admin: put on sale, edit, or take off sale ----------
create or replace function public.cs_set_sale(p_id text, p_token text, p_on boolean, p_url text, p_price numeric)
returns boolean
language plpgsql security definer set search_path = public as $$
declare v_url text := btrim(coalesce(p_url, ''));
begin
  if not exists (select 1 from cs_cars where id = p_id
                 and ((owner_hash <> '' and owner_hash = cs_hash(p_token)) or public.is_admin())) then
    raise exception '只能修改自己发布的车壳';
  end if;
  if p_on and not cs_sale_url_ok(v_url) then raise exception '请填写闲鱼商品链接'; end if;
  if p_on and p_price is not null and p_price not between 0 and 99999 then raise exception '价格需在 0–99999 元'; end if;
  update cs_cars set
    for_sale = p_on,
    sale_url = case when p_on then v_url else '' end,
    sale_price = case when p_on then p_price end,
    sale_ms = case when p_on then coalesce(case when for_sale then sale_ms end, (extract(epoch from now())*1000)::bigint) end
  where id = p_id;
  return true;
end $$;

revoke execute on function public.cs_add_car(jsonb,text), public.cs_set_sale(text,text,boolean,text,numeric) from public;
grant execute on function public.cs_add_car(jsonb,text), public.cs_set_sale(text,text,boolean,text,numeric) to anon, authenticated;
