-- 클라우드 적용 필요 — TWINGS · core migration 0234 — template versioning & staff QC reviews
--
-- Adds automatic semantic version snapshots (`prompt_item_versions`), `prompt_items.version_number`,
-- `render_jobs.template_version`, and per-render staff QC verdicts (`template_qc_reviews`).

set lock_timeout = '3s';

alter table public.prompt_items
  add column if not exists version_number integer not null default 1;

do $$ begin
  alter table public.prompt_items
    add constraint prompt_items_version_number_check check (version_number >= 1) not valid;
exception when duplicate_object then null; end $$;
alter table public.prompt_items validate constraint prompt_items_version_number_check;

alter table public.render_jobs
  add column if not exists template_version integer;

do $$ begin
  alter table public.render_jobs
    add constraint render_jobs_template_version_check check (template_version is null or template_version >= 1) not valid;
exception when duplicate_object then null; end $$;
alter table public.render_jobs validate constraint render_jobs_template_version_check;

create index if not exists idx_render_jobs_qc_internal
  on public.render_jobs (template_id, template_version, created_at desc)
  where is_internal_test = true;

create table if not exists public.prompt_item_versions (
  id uuid primary key default gen_random_uuid(),
  prompt_id uuid not null references public.prompt_items(id) on delete cascade,
  version_number integer not null
    constraint prompt_item_versions_version_check check (version_number >= 1),
  title text not null,
  title_ko text,
  prompt_text text not null,
  medium text not null
    constraint prompt_item_versions_medium_check check (medium in ('video', 'image')),
  engine text,
  runtime_seconds integer,
  aspect_default text,
  recipe jsonb,
  fixed_references jsonb,
  post_process_spec jsonb,
  spec_hash text not null
    constraint prompt_item_versions_spec_hash_check check (char_length(trim(spec_hash)) between 16 and 128),
  change_note text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (prompt_id, version_number)
);

create index if not exists idx_prompt_item_versions_prompt
  on public.prompt_item_versions (prompt_id, version_number desc);

create table if not exists public.template_qc_reviews (
  render_id uuid primary key references public.render_jobs(id) on delete cascade,
  prompt_id uuid not null references public.prompt_items(id) on delete cascade,
  version_number integer not null
    constraint template_qc_reviews_version_check check (version_number >= 1),
  verdict text not null
    constraint template_qc_reviews_verdict_check check (verdict in ('pass', 'fail', 'hold')),
  note text not null default ''
    constraint template_qc_reviews_note_check check (char_length(note) <= 1000),
  reviewer_id uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_template_qc_reviews_prompt_ver
  on public.template_qc_reviews (prompt_id, version_number desc, reviewed_at desc);

create index if not exists idx_template_qc_reviews_verdict
  on public.template_qc_reviews (verdict, reviewed_at desc);
