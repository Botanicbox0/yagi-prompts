-- 클라우드 적용 필요 — TWINGS · core migration 0243 — prompt_items async QC gate status & auto-close metadata (pairs with 0244)
--
-- Additive schema only: zero SQL functions, zero policies, lock-safe constraint validation.
-- Pairs with lib/prompts/qc-gate.ts, lib/prompts/auto-qc.ts, and lib/prompts/repo.ts:
--   - qc_status            ('pending' | 'passed' | 'needs_human' | 'closed')
--   - qc_closed_at         timestamp when async 720p auto-QC closed a live template (hourly circuit breaker window)
--   - qc_closed_reason     concise internal summary displayed on /admin/prompts/qc for one-click reopen
--   - qc_closed_auto_job_id  optional reference to the triggering template_qc_auto_jobs row

set lock_timeout = '3s';

do $$ declare had_qc_status boolean; begin
  select exists (
    select 1 from information_schema.columns
     where table_schema = 'public'
       and table_name = 'prompt_items'
       and column_name = 'qc_status'
  ) into had_qc_status;

  alter table public.prompt_items
    add column if not exists qc_status text not null default 'passed',
    add column if not exists qc_closed_at timestamptz,
    add column if not exists qc_closed_reason text,
    add column if not exists qc_closed_auto_job_id uuid references public.template_qc_auto_jobs(id) on delete set null;

  if not had_qc_status then
    update public.prompt_items
       set qc_status = 'pending'
     where status = 'pending'
       and qc_status = 'passed'
       and qc_closed_at is null;
  end if;
end $$;

do $$ begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'prompt_items_qc_status_check'
       and conrelid = 'public.prompt_items'::regclass
  ) then
    alter table public.prompt_items
      add constraint prompt_items_qc_status_check
        check (qc_status in ('pending', 'passed', 'needs_human', 'closed')) not valid;
  end if;
end $$;

alter table public.prompt_items validate constraint prompt_items_qc_status_check;

do $$ begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'prompt_items_qc_closed_reason_check'
       and conrelid = 'public.prompt_items'::regclass
  ) then
    alter table public.prompt_items
      add constraint prompt_items_qc_closed_reason_check
        check (qc_closed_reason is null or char_length(qc_closed_reason) <= 1000) not valid;
  end if;
end $$;

alter table public.prompt_items validate constraint prompt_items_qc_closed_reason_check;

create index if not exists idx_prompt_items_qc_closed_at
  on public.prompt_items (qc_closed_at desc)
  where qc_closed_at is not null;

create index if not exists idx_prompt_items_qc_status
  on public.prompt_items (qc_status, updated_at desc)
  where qc_status <> 'passed';
