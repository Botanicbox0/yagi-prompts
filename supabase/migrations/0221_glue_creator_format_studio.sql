-- 클라우드 적용 필요 — TWINGS · glue migration 0221 — pairs with 0220 (creator format studio)
--
-- Re-asserts private trigger search_path and deny-all RLS posture for browser roles across
-- `platform_formats`, `platform_format_assets`, and `platform_format_revisions`.

revoke all on function public.platform_private_format() from public, anon, authenticated;
alter function public.platform_private_format() set search_path = public, pg_temp;

do $$ declare t text; begin
  foreach t in array array['platform_formats', 'platform_format_assets'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

-- Append-only revision history stays select/insert only for service_role.
alter table public.platform_format_revisions enable row level security;
alter table public.platform_format_revisions force row level security;
revoke all on public.platform_format_revisions from public, anon, authenticated;
grant select, insert on public.platform_format_revisions to service_role;
