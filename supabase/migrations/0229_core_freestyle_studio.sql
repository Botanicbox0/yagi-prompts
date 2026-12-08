-- CLOUD APPLICATION REQUIRED — TWINGS · core migration 0229 — Freestyle Studio & User Credit Pack Ledger (pairs with 0230)
--
-- Adds:
--   - `user_credit_pack_orders`, `user_credit_packs`, `user_credit_reservations` (flexible 1,000-credit increments: pack_1k..pack_100k, 11,500 KRW / 1,000 cr VAT incl. + unified reservation ledger)
--   - `freestyle_sessions`, `freestyle_assets`, `freestyle_messages`, `freestyle_runs` (Chat-First Freestyle Studio)
--
-- Depends on `profiles` and `creator_subscriptions` (already applied, including 0226–0228). Numbered 0229/0230 after 0226–0228.

set lock_timeout = '3s';

create table if not exists user_credit_pack_orders (
  id uuid primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  environment text not null check (environment in ('test', 'live')),
  pack_id text not null check (pack_id ~ '^pack_([1-9]|[1-9][0-9]|100)k$'),
  amount_krw integer not null check (amount_krw >= 11500 and amount_krw % 11500 = 0),
  credits integer not null check (credits between 1000 and 100000 and credits % 1000 = 0),
  customer_key text not null,
  locale text not null default 'ko' check (locale in ('ko', 'en')),
  return_session_id uuid,
  status text not null check (status in ('pending', 'paid', 'cancelled', 'refunded', 'failed')),
  consent_at timestamptz,
  payment_key text unique,
  provider_status text,
  paid_at timestamptz,
  refunded_at timestamptz,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists user_credit_pack_orders_user_idx
  on user_credit_pack_orders (user_id, created_at desc);

create index if not exists user_credit_pack_orders_env_status_idx
  on user_credit_pack_orders (environment, status);

create table if not exists user_credit_packs (
  id uuid primary key,
  order_id uuid not null unique references user_credit_pack_orders(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  environment text not null check (environment in ('test', 'live')),
  credits_total integer not null check (credits_total > 0),
  credits_reserved integer not null default 0 check (credits_reserved >= 0),
  credits_consumed integer not null default 0 check (credits_consumed >= 0),
  status text not null check (status in ('active', 'exhausted', 'refunded', 'expired')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_credit_packs_balance_check check (credits_reserved + credits_consumed <= credits_total)
);

create index if not exists user_credit_packs_active_idx
  on user_credit_packs (user_id, environment, status, expires_at);

create table if not exists user_credit_reservations (
  id uuid primary key,
  run_ref uuid not null unique,
  user_id uuid not null references profiles(id) on delete cascade,
  environment text not null check (environment in ('test', 'live')),
  total_credits integer not null check (total_credits > 0),
  subscription_credits integer not null default 0 check (subscription_credits >= 0),
  pack_credits integer not null default 0 check (pack_credits >= 0),
  pack_allocations jsonb not null default '[]'::jsonb,
  settled_credits integer,
  state text not null check (state in ('reserved', 'consumed', 'released')),
  reason text not null,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  constraint user_credit_reservations_sum_check check (subscription_credits + pack_credits = total_credits)
);

create index if not exists user_credit_reservations_user_idx
  on user_credit_reservations (user_id, created_at desc);

create table if not exists freestyle_sessions (
  id uuid primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  title text not null default '',
  locale text not null default 'ko' check (locale in ('ko', 'en')),
  settings jsonb not null default '{}'::jsonb,
  promoted_format_id uuid,
  promoted_post_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists freestyle_sessions_user_idx
  on freestyle_sessions (user_id, updated_at desc);

create table if not exists freestyle_assets (
  id uuid primary key,
  session_id uuid not null references freestyle_sessions(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  kind text not null check (kind in ('image', 'video', 'pdf', 'audio')),
  role text not null default 'reference' check (role in ('person', 'outfit', 'backdrop', 'prop', 'reference', 'video_ref', 'brief_pdf', 'audio_bgm')),
  filename text not null,
  mime text not null,
  size_bytes integer not null check (size_bytes > 0),
  storage_key text not null,
  duration_seconds numeric(6,2),
  rights_confirmed_at timestamptz,
  analysis jsonb,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists freestyle_assets_session_idx
  on freestyle_assets (session_id, created_at asc);

create table if not exists freestyle_messages (
  id uuid primary key,
  session_id uuid not null references freestyle_sessions(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  asset_ids jsonb not null default '[]'::jsonb,
  director_plan jsonb,
  run_ids jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists freestyle_messages_session_idx
  on freestyle_messages (session_id, created_at asc);

create table if not exists freestyle_runs (
  id uuid primary key,
  session_id uuid not null references freestyle_sessions(id) on delete cascade,
  message_id uuid references freestyle_messages(id) on delete set null,
  batch_id uuid,
  user_id uuid not null references profiles(id) on delete cascade,
  medium text not null check (medium in ('image', 'video')),
  kind text not null check (kind in ('image_gen', 'image_edit', 'video_text', 'video_image', 'video_reference', 'video_final')),
  model_id text not null,
  video_mode text check (video_mode is null or video_mode in ('direct_reference', 'blueprint', 'image_to_video', 'text_to_video', 'finalize')),
  aspect text not null,
  resolution text not null,
  duration_seconds integer,
  user_prompt text not null,
  compiled_prompt text not null,
  input_asset_ids jsonb not null default '[]'::jsonb,
  source_run_id uuid references freestyle_runs(id) on delete set null,
  provider text not null default 'sunra',
  provider_task_id text,
  draft_task_id text,
  draft_expires_at timestamptz,
  status text not null check (status in ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  error_code text,
  error_detail text,
  estimated_credits integer not null check (estimated_credits >= 0),
  billed_usd numeric(10,4),
  provider_billed boolean not null default false,
  output_storage_key text,
  output_mime text,
  output_duration_seconds numeric(6,2),
  selected boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists freestyle_runs_session_idx
  on freestyle_runs (session_id, created_at asc);

create index if not exists freestyle_runs_user_status_idx
  on freestyle_runs (user_id, status);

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
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('revoke all on %I from public', t);
  end loop;
end
$$;
