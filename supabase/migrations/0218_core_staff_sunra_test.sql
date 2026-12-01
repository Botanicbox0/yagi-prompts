-- 클라우드 적용 필요 — TWINGS · core migration 0218 — internal @yagiworkshop.xyz Sunra test marker (pairs with 0219)
--
-- Marks renders started through the verified @yagiworkshop.xyz internal test lane so they remain
-- cleanly isolated from consumer revenue metrics while reusing the personal render pipeline.

set lock_timeout = '3s';

alter table render_jobs
  add column if not exists is_internal_test boolean not null default false;

create index if not exists render_jobs_internal_test_idx
  on render_jobs (created_at desc)
  where is_internal_test = true;
