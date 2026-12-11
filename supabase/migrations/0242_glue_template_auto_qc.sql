-- 클라우드 적용 필요 — TWINGS · glue migration 0242 — pairs with 0241 (automated 720p template QC & public examples)
--
-- Enforces deny-all RLS posture for browser roles on `template_qc_subjects`, `template_qc_auto_jobs`,
-- and `template_public_examples` (`service_role` only).

set lock_timeout = '3s';

do $$ declare t text; begin
  foreach t in array array['template_qc_subjects', 'template_qc_auto_jobs', 'template_public_examples'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;
