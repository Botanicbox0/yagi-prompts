-- CLOUD APPLICATION REQUIRED — TWINGS · glue migration 0225 — pairs with 0224
-- Deny-all RLS posture for inquiry_replies: no browser (anon/authenticated) access; service_role only.

do $$
declare t text;
begin
  foreach t in array array['inquiry_replies'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force  row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
  end loop;
end
$$;

grant select, insert, update on public.inquiry_replies to service_role;
