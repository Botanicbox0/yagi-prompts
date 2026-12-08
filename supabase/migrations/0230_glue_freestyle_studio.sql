-- CLOUD APPLICATION REQUIRED — TWINGS · glue migration 0230 — pairs with 0229
-- Deny-all RLS posture for Freestyle Studio and user credit pack ledger: no browser (anon/authenticated) access; service_role only.

do $$
declare t text;
begin
  foreach t in array array[
    'user_credit_pack_orders',
    'user_credit_packs',
    'user_credit_reservations',
    'freestyle_sessions',
    'freestyle_assets',
    'freestyle_messages',
    'freestyle_runs'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force  row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end
$$;
