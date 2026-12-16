-- 클라우드 적용 필요 — TWINGS · glue migration 0254 — pairs with 0253 (`creator_trust_v2`)
--
-- Re-affirm deny-all RLS + zero browser policies + service_role only on affected tables.

do $$
declare t text;
begin
  foreach t in array array[
    'profiles',
    'phone_verification_challenges',
    'campaign_applications',
    'campaigns'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end
$$;
