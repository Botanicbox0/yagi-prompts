-- 클라우드 적용 필요 — TWINGS · core migration 0214 — studio fixed reference assets & render snapshots
--
-- Supports fixed template reference assets (image / video / audio) attached directly to
-- `prompt_items` and optionally marked `reusable = true` for cross-template reuse in the
-- shared admin asset library, plus immutable `render_job_references` snapshots captured at render start.

create table if not exists public.studio_reference_assets (
  id text primary key
    constraint studio_reference_assets_id_check check (id ~ '^ast_[0-9a-f]{32}$'),
  kind text not null
    constraint studio_reference_assets_kind_check check (kind in ('image', 'video', 'audio')),
  role text not null default 'product'
    constraint studio_reference_assets_role_check check (role in ('product', 'scene', 'look', 'motion', 'audio', 'prop')),
  label text not null
    constraint studio_reference_assets_label_check check (char_length(trim(label)) between 1 and 120),
  storage_key text not null unique
    constraint studio_reference_assets_key_check check (
      storage_key ~ '^[0-9a-f-]{36}/ast_[0-9a-f]{32}\.(jpg|png|webp|mp4|mov|mp3|wav|m4a|aac)$'
    ),
  mime text not null
    constraint studio_reference_assets_mime_check check (
      mime in (
        'image/jpeg', 'image/png', 'image/webp',
        'video/mp4', 'video/quicktime',
        'audio/mpeg', 'audio/wav', 'audio/mp4', 'audio/aac'
      )
    ),
  bytes integer not null
    constraint studio_reference_assets_bytes_check check (bytes > 0 and bytes <= 26214400),
  sha256 text not null
    constraint studio_reference_assets_sha256_check check (sha256 ~ '^[0-9a-f]{64}$'),
  duration_seconds numeric(6,2)
    constraint studio_reference_assets_duration_check check (
      duration_seconds is null or (duration_seconds > 0 and duration_seconds <= 60)
    ),
  width integer
    constraint studio_reference_assets_width_check check (width is null or width > 0),
  height integer
    constraint studio_reference_assets_height_check check (height is null or height > 0),
  contains_person boolean not null default false,
  reusable boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  archived_at timestamptz
);

create index if not exists idx_studio_reference_assets_sha256
  on public.studio_reference_assets (sha256)
  where archived_at is null;

create index if not exists idx_studio_reference_assets_reusable
  on public.studio_reference_assets (reusable, created_at desc)
  where archived_at is null;

create table if not exists public.prompt_item_references (
  prompt_id uuid not null references public.prompt_items(id) on delete cascade,
  asset_id text not null references public.studio_reference_assets(id) on delete restrict,
  position integer not null
    constraint prompt_item_references_position_check check (position between 1 and 12),
  slot_key text not null default ''
    constraint prompt_item_references_slot_key_check check (char_length(slot_key) <= 40),
  mode text not null default 'reference'
    constraint prompt_item_references_mode_check check (mode in ('reference', 'edit')),
  usage_note text not null default ''
    constraint prompt_item_references_note_check check (char_length(usage_note) <= 240),
  created_at timestamptz not null default now(),
  primary key (prompt_id, position),
  unique (prompt_id, asset_id)
);

create index if not exists idx_prompt_item_references_asset
  on public.prompt_item_references (asset_id);

create table if not exists public.render_job_references (
  render_id uuid not null references public.render_jobs(id) on delete cascade,
  position integer not null
    constraint render_job_references_position_check check (position between 1 and 12),
  asset_id text references public.studio_reference_assets(id) on delete set null,
  kind text not null
    constraint render_job_references_kind_check check (kind in ('image', 'video', 'audio')),
  role text not null,
  label text not null,
  storage_key text not null,
  mime text not null,
  duration_seconds numeric(6,2),
  mode text not null default 'reference'
    constraint render_job_references_mode_check check (mode in ('reference', 'edit')),
  created_at timestamptz not null default now(),
  primary key (render_id, position)
);
