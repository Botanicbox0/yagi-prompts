-- 클라우드 적용 필요 — TWINGS · glue migration 0217 — pairs with 0216 (admin MCP & post-process)
--
-- Enforces deny-all RLS posture for browser roles on `admin_mcp_tokens` and
-- `render_job_post_processes`.

do $$ declare t text; begin
  foreach t in array array['admin_mcp_tokens', 'render_job_post_processes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;
