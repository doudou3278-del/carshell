-- 消息提醒 + 我的车库同步（2026-12-18）
-- 在 Supabase SQL Editor 里整段运行一次即可。只新增，不改已有表。

-- ---------- 消息：别人在我的车壳下评论 / 点赞，以及在我评论过的车壳下回复 ----------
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
    ) x
  ), '[]'::json);
end $$;

-- ---------- 我的车库：每个账号 / 设备一份 JSON（车名、底盘设置、轮胎、叠加的车壳） ----------
create table if not exists public.cs_garage (
  owner_hash text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.cs_garage enable row level security;   -- only via functions
revoke all on public.cs_garage from anon, authenticated;

create or replace function public.cs_garage_get(p_token text)
returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('data', g.data, 'ms', (extract(epoch from g.updated_at) * 1000)::bigint)
  from cs_garage g where g.owner_hash = cs_hash(p_token) and char_length(coalesce(p_token, '')) >= 24
$$;

create or replace function public.cs_garage_save(p_token text, p_data jsonb)
returns bigint
language plpgsql security definer set search_path = public as $$
declare h text; t timestamptz := now();
begin
  if p_token is null or char_length(p_token) < 24 then raise exception '无效的设备标识'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then raise exception '数据格式不对'; end if;
  if octet_length(p_data::text) > 200000 then raise exception '车库数据太大'; end if;
  h := cs_hash(p_token);
  insert into cs_garage (owner_hash, data, updated_at) values (h, p_data, t)
  on conflict (owner_hash) do update set data = excluded.data, updated_at = t;
  return (extract(epoch from t) * 1000)::bigint;
end $$;

revoke execute on function public.cs_my_activity(text), public.cs_garage_get(text), public.cs_garage_save(text, jsonb) from public;
grant execute on function public.cs_my_activity(text), public.cs_garage_get(text), public.cs_garage_save(text, jsonb) to anon, authenticated;
