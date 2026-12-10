-- 클라우드 적용 필요 — TWINGS · glue migration 0239 — pairs with 0238 (compiled prompts & QC review notes)
--
-- Enforces deny-all RLS posture for browser roles on `template_qc_review_notes` and `render_jobs`
-- (`service_role` only).

set lock_timeout = '3s';

do $$ declare t text; begin
  foreach t in array array['template_qc_review_notes', 'render_jobs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;
