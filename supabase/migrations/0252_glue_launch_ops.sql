-- 클라우드 적용 필요 — TWINGS · glue migration 0252 — pairs with 0251 (`launch_ops`)
--
-- Deny-all RLS + zero browser policies + service_role only across maker payouts,
-- credit royalties, phone verification challenges, profiles, and campaigns.

do $$
declare t text;
begin
  foreach t in array array[
    'platform_payout_profiles',
    'platform_payout_requests',
    'platform_credit_royalties',
    'phone_verification_challenges',
    'profiles',
    'campaign_applications',
    'campaigns'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end
$$;

grant select, insert, update on public.platform_payout_profiles to service_role;
grant select, insert, update on public.platform_payout_requests to service_role;
grant select, insert, update on public.platform_credit_royalties to service_role;
grant select, insert, update on public.phone_verification_challenges to service_role;
