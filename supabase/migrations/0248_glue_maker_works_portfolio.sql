-- 클라우드 적용 필요 — TWINGS · glue migration 0248 — pairs with 0247 (maker_works.portfolio_visible)
--
-- Re-asserts deny-all RLS posture for browser roles on `maker_works`.

alter table public.maker_works enable row level security;
alter table public.maker_works force row level security;
revoke all on public.maker_works from public, anon, authenticated;
grant select, insert, update, delete on public.maker_works to service_role;
