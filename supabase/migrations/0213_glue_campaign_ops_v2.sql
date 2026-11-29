-- 클라우드 적용 필요 — TWINGS · glue migration 0213 — pairs with 0212 (Campaign Ops v2)
--
-- Enforces deny-all RLS posture for browser roles across all Campaign Ops v2 tables,
-- restricting table privileges to `service_role` only.

do $$ declare t text; begin
  foreach t in array array[
    'campaign_post_snapshots',
    'brand_template_passes',
    'brand_template_contracts',
    'brand_template_seat_usages',
    'brand_meeting_bookings',
    'studio_meeting_availability'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;
