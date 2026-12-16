-- 修复（2026-12-15）：投稿报错 record "new" has no field "token_hash"
-- cs_fill_avatar 同时挂在 cs_comments（列名 token_hash）和 cs_cars（列名 owner_hash）上。
-- 原来用一个 CASE 表达式取值，PL/pgSQL 会把两个分支都按当前表解析，cs_cars 没有 token_hash 就报错，
-- 导致网站投稿全部失败。改成 if/else：每个分支只在对应的表上执行、才会被解析。
create or replace function public.cs_fill_avatar() returns trigger
language plpgsql security definer set search_path = public as $$
declare h text;
begin
  if tg_table_name = 'cs_comments' then
    h := new.token_hash;
  else
    h := new.owner_hash;
  end if;
  if coalesce(h, '') <> '' then
    new.avatar := coalesce((select avatar from cs_profiles where owner_hash = h and avatar <> ''), new.avatar);
  end if;
  return new;
end $$;

-- 自测要单独运行（和上面的修复放在一次里跑，故意抛的错会把修复也一起回滚）：
-- do $$ begin
--   insert into public.cs_cars (id, name, brand, model, wb, ft, rt, cover, by_name, by_id, owner_hash)
--   values ('selftest-avatar', '自测', '其他', '其他', 100, 80, 80, 'x', '自测', 'selftest', 'selftest-hash');
--   raise exception 'self-test passed';
-- end $$;
-- 2026-12-15 已在线上运行：修复已生效，自测返回 self-test passed，没有留下测试数据。
