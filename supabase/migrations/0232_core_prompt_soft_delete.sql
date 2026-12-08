-- 클라우드 적용 필요 — TWINGS · core migration 0232 — prompt soft delete (30-day trash recovery) & purge metadata (pairs with 0233)
--
-- Additive schema only: zero table rewrite, safe before/after code deploy, no SQL functions, no policies.
-- Pairs with lib/prompts/trash.ts, lib/prompts/repo.ts, and app/api/renders/tick/route.ts:
--   - deleted_at           when an admin moved the template to trash (starts 30-day recovery window)
--   - purge_after          timestamp when permanent purge becomes eligible (`deleted_at + interval '30 days'`)
--   - deleted_from_status  prior status (`pending`/`published`/`rejected`/`archived`) restored on recovery
--   - deleted_by           admin profile UUID who initiated deletion (nullable on account removal)
--   - purged_at            stamped only when FK-preserving scrub tombstone permanently removes template data

set lock_timeout = '3s';

alter table public.prompt_items
  add column if not exists deleted_at timestamptz,
  add column if not exists purge_after timestamptz,
  add column if not exists deleted_from_status text,
  add column if not exists deleted_by uuid references public.profiles(id) on delete set null,
  add column if not exists purged_at timestamptz;

do $$ begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'prompt_items_deleted_from_status_check'
       and conrelid = 'public.prompt_items'::regclass
  ) then
    alter table public.prompt_items
      add constraint prompt_items_deleted_from_status_check
        check (deleted_from_status is null or deleted_from_status in ('pending', 'published', 'rejected', 'archived')) not valid;
  end if;
end $$;

alter table public.prompt_items validate constraint prompt_items_deleted_from_status_check;

do $$ begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'prompt_items_soft_delete_coherent'
       and conrelid = 'public.prompt_items'::regclass
  ) then
    alter table public.prompt_items
      add constraint prompt_items_soft_delete_coherent
        check (
          (deleted_at is null and purge_after is null and deleted_from_status is null and purged_at is null)
          or (deleted_at is not null and purge_after is not null and purge_after > deleted_at)
        ) not valid;
  end if;
end $$;

alter table public.prompt_items validate constraint prompt_items_soft_delete_coherent;

create index if not exists idx_prompt_items_pending_purge
  on public.prompt_items (purge_after)
  where deleted_at is not null and purged_at is null;

create index if not exists idx_prompt_items_deleted_at
  on public.prompt_items (deleted_at desc)
  where deleted_at is not null and purged_at is null;
