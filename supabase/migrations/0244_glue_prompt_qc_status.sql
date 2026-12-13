-- 클라우드 적용 필요 — TWINGS · glue migration 0244 — pairs with 0243 (prompt_items async QC gate status)
--
-- Re-asserts deny-all RLS posture for browser roles (`public`, `anon`, `authenticated`) on `prompt_items`
-- and grants full server access (`select, insert, update, delete`) to `service_role` only. Zero policies.

set lock_timeout = '3s';

do $$ declare t text; begin
  foreach t in array array['prompt_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;
