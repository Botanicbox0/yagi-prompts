-- 클라우드 적용 필요 — TWINGS · core migration 0216 — admin MCP tokens & template post-process specs
--
-- 1. `admin_mcp_tokens`: Personal Bearer tokens (`twadm_<48 hex>`) for admin operators connecting
--    local Claude Code / Codex / Antigravity sessions to `https://admin.twings.app/api/mcp`.
--    Only SHA-256 `token_hash` and `token_prefix` are stored; raw secrets are shown once.
-- 2. `studio_reference_assets.role`: adds `'logo'` for transparent PNG/WebP overlay assets.
-- 3. `prompt_items.post_process_spec`: nullable JSONB configuration for deterministic logo & subtitle
--    compositing and audio loudness normalization executed by the 24/7 Cloud Run media-renderer.
-- 4. `render_job_post_processes`: per-render execution ledger for post-processing runs.

create table if not exists public.admin_mcp_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  client_id text not null default 'claude'
    constraint admin_mcp_tokens_client_id_check check (char_length(trim(client_id)) between 1 and 40),
  label text not null
    constraint admin_mcp_tokens_label_check check (char_length(trim(label)) between 1 and 80),
  token_prefix text not null
    constraint admin_mcp_tokens_prefix_check check (token_prefix ~ '^twadm_[0-9a-f]{8}$'),
  token_hash text not null unique
    constraint admin_mcp_tokens_hash_check check (token_hash ~ '^[0-9a-f]{64}$'),
  scopes text[] not null default array['templates:draft', 'references:write'],
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_admin_mcp_tokens_user_active
  on public.admin_mcp_tokens (user_id, created_at desc)
  where revoked_at is null;

alter table public.studio_reference_assets
  drop constraint if exists studio_reference_assets_role_check;
alter table public.studio_reference_assets
  add constraint studio_reference_assets_role_check
  check (role in ('product', 'scene', 'look', 'motion', 'audio', 'prop', 'logo'));

alter table public.prompt_items
  add column if not exists post_process_spec jsonb;
alter table public.prompt_items
  drop constraint if exists prompt_items_post_process_spec_object;
alter table public.prompt_items
  add constraint prompt_items_post_process_spec_object
  check (post_process_spec is null or jsonb_typeof(post_process_spec) = 'object');

create table if not exists public.render_job_post_processes (
  render_id uuid primary key references public.render_jobs(id) on delete cascade,
  spec jsonb not null
    constraint render_job_post_processes_spec_object check (jsonb_typeof(spec) = 'object'),
  renderer text not null default 'cloud_run'
    constraint render_job_post_processes_renderer_check check (renderer in ('cloud_run', 'local_ffmpeg', 'hyperframes')),
  status text not null default 'pending'
    constraint render_job_post_processes_status_check check (status in ('pending', 'running', 'succeeded', 'failed', 'skipped')),
  source_key text,
  output_key text,
  error_message text,
  duration_ms integer
    constraint render_job_post_processes_duration_check check (duration_ms is null or duration_ms >= 0),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
