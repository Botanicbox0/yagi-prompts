-- 클라우드 적용 필요 — TWINGS · glue migration 0223 — pairs with 0222 (admin template studio v2)
--
-- Re-asserts deny-all RLS posture for browser roles on `studio_reference_assets`,
-- `prompt_item_references`, and `render_job_references`.

do $$ declare t text; begin
  foreach t in array array['studio_reference_assets', 'prompt_item_references', 'render_job_references'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;
