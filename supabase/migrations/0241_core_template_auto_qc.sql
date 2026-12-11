-- 클라우드 적용 필요 — TWINGS · core migration 0241 — automated 720p template QC, standard subjects & public multi-subject examples
--
-- 1. `template_qc_subjects`: admin-registered standard frontal portraits per `look` ('female' | 'male')
--    stored privately in `renders` (`storage_key`) with an optional public WebP thumbnail (`public_thumb_key`)
--    when `allow_public_example = true`.
-- 2. `template_qc_auto_jobs`: durable auto-QC queue connecting template create/revise/submit triggers
--    to staff 720p renders (`render_jobs`), local Hydrogen visual review leases, confidence scores,
--    auto-publish state, and `#templates-qc` Slack notifications.
-- 3. `template_public_examples`: approved multi-subject example renders copied to `public-content`
--    so consumers can inspect how the template turns out on additional standard faces.

set lock_timeout = '3s';

create table if not exists public.template_qc_subjects (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    constraint template_qc_subjects_slug_check check (slug ~ '^[a-z0-9][a-z0-9-]{1,48}$'),
  label text not null
    constraint template_qc_subjects_label_check check (char_length(btrim(label)) between 1 and 80),
  label_ko text not null
    constraint template_qc_subjects_label_ko_check check (char_length(btrim(label_ko)) between 1 and 80),
  look text not null
    constraint template_qc_subjects_look_check check (look in ('female', 'male')),
  storage_key text not null
    constraint template_qc_subjects_storage_key_check check (char_length(btrim(storage_key)) > 0),
  public_thumb_key text,
  mime text not null
    constraint template_qc_subjects_mime_check check (mime in ('image/jpeg', 'image/png', 'image/webp')),
  bytes integer not null
    constraint template_qc_subjects_bytes_check check (bytes > 0 and bytes <= 8388608),
  sha256 text not null
    constraint template_qc_subjects_sha256_check check (sha256 ~ '^[0-9a-f]{64}$'),
  is_default boolean not null default false,
  allow_public_example boolean not null default true,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_template_qc_subjects_default_look
  on public.template_qc_subjects (look)
  where is_default = true and active = true;

create index if not exists idx_template_qc_subjects_look_active
  on public.template_qc_subjects (look, active, created_at desc);

alter table public.template_qc_subjects enable row level security;
alter table public.template_qc_subjects force row level security;

create table if not exists public.template_qc_auto_jobs (
  id uuid primary key default gen_random_uuid(),
  prompt_id uuid not null references public.prompt_items(id) on delete cascade,
  version_number integer not null
    constraint template_qc_auto_jobs_version_check check (version_number >= 1),
  subject_id uuid references public.template_qc_subjects(id) on delete set null,
  render_id uuid references public.render_jobs(id) on delete set null,
  status text not null
    constraint template_qc_auto_jobs_status_check check (
      status in ('queued', 'rendering', 'awaiting_ai_review', 'ai_reviewing', 'passed', 'needs_human', 'failed', 'cancelled')
    ),
  trigger_source text not null
    constraint template_qc_auto_jobs_trigger_check check (
      trigger_source in ('prompt_create', 'prompt_revise', 'maker_submit', 'admin_manual')
    ),
  target_resolution text not null default '720p'
    constraint template_qc_auto_jobs_res_check check (target_resolution in ('480p', '720p', '1080p', 'image')),
  ai_model text,
  ai_verdict text
    constraint template_qc_auto_jobs_verdict_check check (ai_verdict is null or ai_verdict in ('pass', 'fail', 'hold')),
  ai_confidence numeric(4,3)
    constraint template_qc_auto_jobs_confidence_check check (ai_confidence is null or (ai_confidence >= 0 and ai_confidence <= 1)),
  ai_summary text not null default ''
    constraint template_qc_auto_jobs_summary_check check (char_length(ai_summary) <= 1000),
  ai_checks jsonb
    constraint template_qc_auto_jobs_checks_check check (ai_checks is null or jsonb_typeof(ai_checks) = 'object'),
  auto_publish_on_pass boolean not null default false,
  published_by_auto_qc boolean not null default false,
  lease_token text,
  lease_expires_at timestamptz,
  attempts integer not null default 0
    constraint template_qc_auto_jobs_attempts_check check (attempts >= 0),
  error_message text,
  slack_notified_status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create unique index if not exists idx_template_qc_auto_jobs_active
  on public.template_qc_auto_jobs (prompt_id, version_number, subject_id)
  where status in ('queued', 'rendering', 'awaiting_ai_review', 'ai_reviewing');

create index if not exists idx_template_qc_auto_jobs_status_created
  on public.template_qc_auto_jobs (status, created_at asc);

create index if not exists idx_template_qc_auto_jobs_prompt_created
  on public.template_qc_auto_jobs (prompt_id, created_at desc);

create index if not exists idx_template_qc_auto_jobs_render
  on public.template_qc_auto_jobs (render_id)
  where render_id is not null;

alter table public.template_qc_auto_jobs enable row level security;
alter table public.template_qc_auto_jobs force row level security;

create table if not exists public.template_public_examples (
  id uuid primary key default gen_random_uuid(),
  prompt_id uuid not null references public.prompt_items(id) on delete cascade,
  render_id uuid references public.render_jobs(id) on delete set null,
  subject_id uuid references public.template_qc_subjects(id) on delete set null,
  version_number integer not null default 1
    constraint template_public_examples_version_check check (version_number >= 1),
  medium text not null
    constraint template_public_examples_medium_check check (medium in ('image', 'video')),
  input_published_key text,
  result_published_key text not null
    constraint template_public_examples_result_key_check check (char_length(btrim(result_published_key)) > 0),
  poster_published_key text,
  aspect text not null default '9:16'
    constraint template_public_examples_aspect_check check (char_length(btrim(aspect)) between 1 and 16),
  is_visible boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_template_public_examples_prompt_render
  on public.template_public_examples (prompt_id, render_id)
  where render_id is not null;

create index if not exists idx_template_public_examples_visible
  on public.template_public_examples (prompt_id, sort_order asc, created_at desc)
  where is_visible = true;

alter table public.template_public_examples enable row level security;
alter table public.template_public_examples force row level security;
