-- CLOUD APPLICATION REQUIRED — TWINGS · glue migration 0256 — pairs with 0255 (`studio_blog_presets`)
-- Deny-all RLS posture for `freestyle_studio_presets`: no browser (anon/authenticated) access; service_role only.

do $$
declare t text;
begin
  foreach t in array array[
    'freestyle_studio_presets',
    'freestyle_assets'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force  row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end
$$;
