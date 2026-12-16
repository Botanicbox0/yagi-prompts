-- CLOUD APPLICATION REQUIRED — TWINGS · core migration 0255 — Blog -> Twing Studio Direct Presets (pairs with 0256)
--
-- Adds:
--   - `freestyle_assets.slot_index` integer (nullable) + deterministic `(session_id, coalesce(slot_index, 999), created_at)` index
--     so a user's face uploaded after preset preload always binds to `@image1` (Guard 1).
--   - `freestyle_studio_presets`: explicit opt-in presets embedded in maker blog posts (`studio_preset` block)
--     that preload Twing Studio (`/[locale]/direct?preset=<slug>`) without exposing creator face photos or hidden paid recipes.

set lock_timeout = '3s';

alter table freestyle_assets
  add column if not exists slot_index integer check (slot_index is null or (slot_index between 1 and 20));

create index if not exists freestyle_assets_session_slot_idx
  on freestyle_assets (session_id, coalesce(slot_index, 999) asc, created_at asc);

create table if not exists freestyle_studio_presets (
  id uuid primary key,
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(slug) <= 120),
  author_id uuid not null references profiles(id) on delete cascade,
  post_id uuid references creator_posts(id) on delete set null,
  title text not null check (char_length(title) between 1 and 160),
  summary text check (summary is null or char_length(summary) <= 400),
  medium text not null check (medium in ('image', 'video')),
  model_id text not null check (char_length(model_id) between 1 and 60),
  aspect text not null check (aspect in ('9:16', '3:4', '1:1', '4:3', '16:9')),
  duration_seconds integer check (duration_seconds is null or (duration_seconds between 2 and 45)),
  default_resolution text not null default '480p' check (default_resolution in ('480p', '720p', '1080p', '1K', '2K')),
  prompt_template text not null check (char_length(prompt_template) between 4 and 20000),
  slots jsonb not null default '[]'::jsonb,
  preview_poster_url text,
  preview_video_url text,
  rights_agreed_at timestamptz not null,
  status text not null default 'published' check (status in ('draft', 'published', 'hidden')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists freestyle_studio_presets_author_idx
  on freestyle_studio_presets (author_id, created_at desc);

create index if not exists freestyle_studio_presets_post_idx
  on freestyle_studio_presets (post_id);

create index if not exists freestyle_studio_presets_status_idx
  on freestyle_studio_presets (status, created_at desc);

alter table freestyle_studio_presets enable row level security;
