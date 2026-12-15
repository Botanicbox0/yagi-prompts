-- 클라우드 적용 필요 — TWINGS · glue migration 0250 — pairs with 0249 (`identity_pets`)
--
-- Owner-only through authenticated server routes: deny-all RLS for browser roles and
-- soft-delete only (no hard DELETE grant on `identity_pets` so order lineage stays intact).

do $$
declare t text;
begin
  foreach t in array array['identity_pets', 'billing_payments', 'render_jobs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end
$$;

grant select, insert, update on public.identity_pets to service_role;
