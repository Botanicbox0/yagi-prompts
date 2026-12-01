-- 클라우드 적용 필요 — TWINGS · glue migration 0219 — RLS/grants verification for render_jobs.is_internal_test (pairs with 0218)
--
-- render_jobs stays RLS-enabled deny-all (service_role only); no browser grant or permissive rule needed.

select 1;
