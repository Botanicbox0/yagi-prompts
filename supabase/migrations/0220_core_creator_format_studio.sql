-- 클라우드 적용 필요 — TWINGS · core migration 0220 — creator format studio: audience look, post-process spec, & self-edit guard
--
-- Extends `platform_formats` and `platform_private_format()` so approved creators can:
--   1. pick target audience look (`any` | `female` | `male`, matching `prompt_items.look` from 0190);
--   2. configure safe video post-processing (`post_process_spec`, matching `prompt_items.post_process_spec` from 0216);
--   3. update their own published templates (`maker.updatePublished`) in the same audited, txid-stamped transaction
--      that preserves `0059`/`0192`/`0206` guarantees against un-audited recipe or disclosure swaps.
--
-- Safe to apply twice. Keeps `tests/creator-platform/format-revision-trigger.test.ts` invariants intact.

set lock_timeout = '3s';

-- 1. platform_formats.look (matching prompt_items_look_known from 0190) ---------------------------------------------

alter table public.platform_formats
  add column if not exists look text not null default 'any';

do $$ begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'platform_formats_look_check'
       and conrelid = 'public.platform_formats'::regclass
  ) then
    alter table public.platform_formats
      add constraint platform_formats_look_check check (look in ('any', 'female', 'male')) not valid;
  end if;
end $$;

alter table public.platform_formats validate constraint platform_formats_look_check;

-- 2. platform_formats.post_process_spec (matching prompt_items_post_process_spec_object from 0216) ------------------

alter table public.platform_formats
  add column if not exists post_process_spec jsonb;

do $$ begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'platform_formats_post_process_spec_object'
       and conrelid = 'public.platform_formats'::regclass
  ) then
    alter table public.platform_formats
      add constraint platform_formats_post_process_spec_object
      check (post_process_spec is null or jsonb_typeof(post_process_spec) = 'object');
  end if;
end $$;

-- 3. Extend 0206 platform_private_format() with owner self-edit door ('maker.updatePublished') ------------------------

create or replace function public.platform_private_format() returns trigger language plpgsql set search_path = public, pg_temp as $$
declare
  revision text;
begin
  if exists(
    select 1 from public.platform_formats f
     where f.template_id = new.id
       and (
         new.text_visibility::text <> 'hidden'
         or new.source::text <> 'yagi'
         or new.author_id is distinct from f.user_id
       )
  ) then
    raise exception 'platform private format contract';
  end if;

  if (new.recipe is distinct from old.recipe or new.disclosure is distinct from old.disclosure)
     and exists(select 1 from public.platform_formats f where f.template_id = new.id) then
    revision := nullif(current_setting('app.format_revision', true), '');
    if revision is null or revision !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'platform private format contract';
    end if;
    if not exists(
      select 1
        from public.platform_formats f
        join public.platform_creators c on c.user_id = f.user_id
        join public.platform_audit a on a.id = revision::uuid
       where f.template_id = new.id
         and f.status = 'accepted'
         and a.entity_id = new.id
         and a.created_at = transaction_timestamp()
         and a.txid = txid_current()
         and (
           (
             a.action = 'format.reviseRecipe'
             and c.payout = 'company'
             and new.disclosure is not distinct from old.disclosure
           )
           or (
             a.action = 'maker.updatePublished'
             and a.actor_id = f.user_id
             and c.active = true
           )
         )
         and (
           new.recipe is not distinct from old.recipe
           or exists(
             select 1
               from public.platform_format_revisions r
              where r.audit_id = a.id
                and r.template_id = new.id
                and r.format_id = f.id
                and r.created_at = transaction_timestamp()
                and r.txid = txid_current()
                and r.before = old.recipe
                and r.after = new.recipe
                and (a.action <> 'maker.updatePublished' or r.actor_id = f.user_id)
           )
         )
    ) then
      raise exception 'platform private format contract';
    end if;
  end if;
  return new;
end $$;
