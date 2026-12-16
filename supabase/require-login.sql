-- =====================================================================
-- v8 (2026-12)：发布车壳、发表评论必须先注册或登录。
-- 「登录」= 这个设备 token 属于一个邮箱账号（cs_accounts）或微信账号（cs_wx_accounts）。
-- 署名不再由用户在表单里填写，统一取账号资料 cs_profiles.nickname。
-- 在 commission.sql、account.sql 之后运行一次（可重复运行）。
-- 这里直接修改线上函数定义里的对应语句；找不到要改的语句就报错，整段回滚。
-- =====================================================================

create or replace function public.cs_is_member(p_token text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p_token, '') <> '' and (
    exists (select 1 from cs_accounts where token = p_token) or
    exists (select 1 from cs_wx_accounts where token = p_token));
$$;
revoke execute on function public.cs_is_member(text) from public, anon, authenticated;

do $$
declare d text; o text;
begin
  -- 投稿
  o := pg_get_functiondef('public.cs_add_car(jsonb,text)'::regprocedure);
  if position('cs_is_member' in o) = 0 then
    d := replace(o, 'h := cs_hash(p_token);',
      'h := cs_hash(p_token);
  if not cs_is_member(p_token) then raise exception ''请先注册或登录再投稿''; end if;
  v_by := left(coalesce((select nickname from cs_profiles where owner_hash = h and nickname <> ''''), nullif(v_by, ''''), ''车友'' || right(h, 4)), 20);');
    if d = o then raise exception 'cs_add_car: 没找到要修改的语句'; end if;
    execute d;
  end if;

  -- 评论
  o := pg_get_functiondef('public.cs_add_comment(text,text,text,text)'::regprocedure);
  if position('cs_is_member' in o) = 0 then
    d := replace(o, 'n := btrim(coalesce(p_nickname,''''));',
      'if not cs_is_member(p_token) then raise exception ''请先注册或登录再评论''; end if;
  n := left(coalesce((select nickname from cs_profiles where owner_hash = h and nickname <> ''''), nullif(btrim(coalesce(p_nickname,'''')), ''''), ''车友'' || right(h, 4)), 20);');
    if d = o then raise exception 'cs_add_comment: 没找到要修改的语句'; end if;
    execute d;
  end if;
end $$;
