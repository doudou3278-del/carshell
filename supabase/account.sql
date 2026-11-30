-- =====================================================================
-- v5：网页版注册 / 登录（邮箱 + 密码，Supabase Auth）
-- 在 wechat.sql 之后运行一次（可重复运行）。
--
-- 思路：网站的身份一直是「设备 token」（评论、点赞、投稿、昵称都挂在 sha256(token) 上）。
-- 邮箱账号 = 把一个 token 存在服务器上，和 auth.users 绑定：
--   · 注册：直接把「这台设备现在的 token」收进账号 → 之前的投稿、点赞、评论原样保留；
--          如果这台设备已经用微信登录，token 就是微信账号的 token → 邮箱和微信自动绑定成同一个账号。
--   · 在别的设备登录：拿回账号 token，并把那台设备匿名期间的数据合并进来。
-- =====================================================================

create table if not exists public.cs_accounts (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  token      text not null unique,
  created_at timestamptz not null default now(),
  last_login timestamptz not null default now()
);
alter table public.cs_accounts enable row level security;   -- no policies: only security-definer functions touch it
revoke all on public.cs_accounts from anon, authenticated;

-- Move everything a device identity owns into another identity (shared by WeChat and email login).
-- Skips when the old token already belongs to a WeChat or email account (never swallow another account).
create or replace function public.cs_merge_device(p_old_token text, p_new_token text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  nh text := cs_hash(p_new_token);
  oh text := case when char_length(coalesce(p_old_token,'')) >= 24 then cs_hash(p_old_token) else '' end;
begin
  if oh = '' or oh = nh then return; end if;
  if exists (select 1 from cs_wx_accounts where cs_hash(token) = oh)
     or exists (select 1 from cs_accounts where cs_hash(token) = oh) then return; end if;

  update cs_cars set owner_hash = nh, by_id = left(nh, 8) where owner_hash = oh;
  update cs_comments set token_hash = nh where token_hash = oh;
  insert into cs_likes (car_id, token_hash) select car_id, nh from cs_likes where token_hash = oh on conflict do nothing;
  delete from cs_likes where token_hash = oh;
  if not exists (select 1 from cs_profiles where owner_hash = nh) then
    update cs_profiles set owner_hash = nh, public_id = left(nh, 8) where owner_hash = oh;
  else
    delete from cs_profiles where owner_hash = oh;
  end if;
  -- chassis editor permission follows the person
  if not exists (select 1 from cs_chassis_members where owner_hash = nh) then
    update cs_chassis_members set owner_hash = nh where owner_hash = oh;
  end if;

  update cs_cars c set by_name = p.nickname, avatar = p.avatar from cs_profiles p where p.owner_hash = nh and c.owner_hash = nh;
  update cs_cars c set like_count = c.base_likes + (select count(*) from cs_likes l where l.car_id = c.id)
    where c.id in (select car_id from cs_likes where token_hash = nh);
end $$;
revoke execute on function public.cs_merge_device(text,text) from public, anon, authenticated;
grant execute on function public.cs_merge_device(text,text) to service_role;

-- Called by the site right after sign-up / sign-in (the caller's Supabase Auth JWT identifies the user).
-- Returns the account token the site should use from now on, plus the profile.
create or replace function public.cs_account_login(p_device_token text, p_nickname text default '')
returns json
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  dev text := coalesce(p_device_token, '');
  tok text; is_new boolean := false; via_wx boolean := false; h text; n text;
begin
  if uid is null then raise exception '请先登录'; end if;
  select token into tok from cs_accounts where user_id = uid;

  if tok is null then
    is_new := true;
    -- adopt this device's identity unless it already belongs to another email account
    if char_length(dev) >= 24 and not exists (select 1 from cs_accounts where token = dev) then
      tok := dev;
      via_wx := exists (select 1 from cs_wx_accounts where token = dev);
    else
      tok := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
    end if;
    insert into cs_accounts (user_id, token) values (uid, tok);
  else
    update cs_accounts set last_login = now() where user_id = uid;
    perform cs_merge_device(dev, tok);
  end if;

  h := cs_hash(tok);
  if not exists (select 1 from cs_profiles where owner_hash = h) then
    n := left(btrim(coalesce(nullif(btrim(p_nickname), ''),
                              split_part((select email from auth.users where id = uid), '@', 1),
                              '车友' || right(h, 4))), 20);
    if n = '' then n := '车友' || right(h, 4); end if;
    insert into cs_profiles (owner_hash, public_id, nickname, avatar) values (h, left(h, 8), n, '');
    update cs_cars set by_name = n where owner_hash = h;
    update cs_comments set nickname = n where token_hash = h;
  end if;

  return (select json_build_object('token', tok, 'new', is_new,
            'wx', via_wx or exists (select 1 from cs_wx_accounts where token = tok),
            'public_id', p.public_id, 'nickname', p.nickname, 'avatar', p.avatar)
          from cs_profiles p where p.owner_hash = h);
end $$;
revoke execute on function public.cs_account_login(text,text) from public, anon;
grant execute on function public.cs_account_login(text,text) to authenticated;

-- WeChat merge now reuses cs_merge_device (also carries chassis permission, never swallows an email account).
create or replace function public.cs_wx_merge(p_openid text, p_old_token text, p_new_token text)
returns json
language plpgsql security definer set search_path = public as $$
declare
  nh text := cs_hash(p_new_token);
  sfx text := right(p_openid, 8);
  cars_n int := 0; comments_n int := 0; legacy_name text; legacy_avatar text;
begin
  perform cs_merge_device(p_old_token, p_new_token);

  select by_name, avatar into legacy_name, legacy_avatar
    from cs_cars where by_id = sfx and owner_hash = '' order by created_ms desc limit 1;
  update cs_cars set owner_hash = nh, by_id = left(nh, 8) where by_id = sfx and owner_hash = '';
  get diagnostics cars_n = row_count;
  update cs_comments set token_hash = nh where wx_suffix = sfx and token_hash = '';
  get diagnostics comments_n = row_count;

  if not exists (select 1 from cs_profiles where owner_hash = nh) then
    select nickname, avatar into legacy_name, legacy_avatar from (
      select legacy_name as nickname, legacy_avatar as avatar where legacy_name is not null
      union all select c.nickname, c.avatar from cs_comments c where c.token_hash = nh
      union all select '车友' || right(nh, 4), ''
    ) s limit 1;
    insert into cs_profiles (owner_hash, public_id, nickname, avatar)
    values (nh, left(nh, 8), left(legacy_name, 20), coalesce(legacy_avatar, ''));
  end if;
  update cs_cars c set by_name = p.nickname, avatar = p.avatar from cs_profiles p where p.owner_hash = nh and c.owner_hash = nh;
  update cs_cars c set like_count = c.base_likes + (select count(*) from cs_likes l where l.car_id = c.id)
    where c.id in (select car_id from cs_likes where token_hash = nh);

  return (select json_build_object('public_id', p.public_id, 'nickname', p.nickname, 'avatar', p.avatar,
          'claimed_cars', cars_n, 'claimed_comments', comments_n) from cs_profiles p where p.owner_hash = nh);
end $$;
revoke execute on function public.cs_wx_merge(text,text,text) from public, anon, authenticated;
grant execute on function public.cs_wx_merge(text,text,text) to service_role;
