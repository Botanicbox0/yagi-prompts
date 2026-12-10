-- 클라우드 적용 필요 — TWINGS · core migration 0238 — render compiled prompt snapshot & cumulative QC review notes
--
-- 1. Adds nullable `render_jobs.compiled_prompt` (jsonb) so `/admin/renders/[id]` displays the
--    exact prompt(s) finally dispatched to providers (single-prompt or per-step recipe).
-- 2. Adds `template_qc_review_notes` for append-only review note & author attribution (`human` | `ai`)
--    preserving reviewer display names and verdicts across edits without overwriting history.

set lock_timeout = '3s';

alter table public.render_jobs
  add column if not exists compiled_prompt jsonb;

do $$ begin
  alter table public.render_jobs
    add constraint render_jobs_compiled_prompt_check
    check (compiled_prompt is null or jsonb_typeof(compiled_prompt) = 'object') not valid;
exception when duplicate_object then null; end $$;
alter table public.render_jobs validate constraint render_jobs_compiled_prompt_check;

create table if not exists public.template_qc_review_notes (
  id uuid primary key default gen_random_uuid(),
  render_id uuid not null references public.render_jobs(id) on delete cascade,
  prompt_id uuid not null references public.prompt_items(id) on delete cascade,
  version_number integer not null
    constraint template_qc_review_notes_version_check check (version_number >= 1),
  verdict text not null
    constraint template_qc_review_notes_verdict_check check (verdict in ('pass', 'fail', 'hold')),
  note text not null default ''
    constraint template_qc_review_notes_note_check check (char_length(note) <= 1000),
  author_type text not null default 'human'
    constraint template_qc_review_notes_author_type_check check (author_type in ('human', 'ai')),
  author_id uuid references public.profiles(id) on delete set null,
  author_label text,
  created_at timestamptz not null default now()
);

create index if not exists idx_template_qc_review_notes_render
  on public.template_qc_review_notes (render_id, created_at desc);

create index if not exists idx_template_qc_review_notes_prompt
  on public.template_qc_review_notes (prompt_id, created_at desc);

alter table public.template_qc_review_notes enable row level security;
alter table public.template_qc_review_notes force row level security;

insert into public.template_qc_review_notes (
  render_id,
  prompt_id,
  version_number,
  verdict,
  note,
  author_type,
  author_id,
  author_label,
  created_at
)
select
  r.render_id,
  r.prompt_id,
  r.version_number,
  r.verdict,
  r.note,
  'human',
  r.reviewer_id,
  coalesce(nullif(btrim(p.display_name), ''), p.email),
  coalesce(r.updated_at, r.reviewed_at, now())
from public.template_qc_reviews r
left join public.profiles p on p.id = r.reviewer_id
where not exists (
  select 1 from public.template_qc_review_notes n where n.render_id = r.render_id
);
