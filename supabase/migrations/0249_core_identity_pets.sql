-- 클라우드 적용 필요 — TWINGS · core migration 0249 — permanent pet profile vault (`identity_pets`)
--
-- Symmetric with `identity_selfies` (0050): stores owner-bound pet photos that passed the fail-closed
-- Gemini pet check (`lib/renders/pet-photo-check.ts`) ONCE at registration, together with required
-- `name` (1..30 chars) and `gender` ('male' | 'female'). Selecting a saved pet on any `cast='pet'`
-- template automatically binds its name & gender and snapshots them onto `billing_payments` and
-- `render_jobs` so later edits or deletions never mutate already-ordered renders.

create table if not exists public.identity_pets (
  id uuid primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  -- Private `renders` bucket key: `{id}/pet.png` (EXIF stripped, orientation applied).
  input_key text not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  width integer not null check (width > 0),
  height integer not null check (height > 0),
  name text not null check (char_length(btrim(name)) between 1 and 30),
  gender text not null check (gender in ('male', 'female')),
  photo_check jsonb,
  photo_checked_at timestamptz,
  is_default boolean not null default false,
  last_used_at timestamptz,
  replaced_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, id),
  constraint identity_pets_default_active
    check (not is_default or (deleted_at is null and replaced_at is null)),
  constraint identity_pets_photo_check_shape
    check (
      (photo_check is null) = (photo_checked_at is null)
      and (photo_check is null or jsonb_typeof(photo_check) = 'object')
    )
);

create unique index if not exists identity_pet_default
  on public.identity_pets (user_id)
  where is_default and deleted_at is null and replaced_at is null;

create index if not exists identity_pet_owner
  on public.identity_pets (user_id, created_at desc);

-- Lineage & immutable snapshot columns on orders and render jobs.
alter table public.billing_payments
  add column if not exists identity_pet_id uuid references public.identity_pets(id) on delete set null,
  add column if not exists pet_name text,
  add column if not exists pet_gender text;

alter table public.render_jobs
  add column if not exists identity_pet_id uuid references public.identity_pets(id) on delete set null,
  add column if not exists pet_name text,
  add column if not exists pet_gender text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'billing_payments_pet_name_len'
       and conrelid = 'public.billing_payments'::regclass
  ) then
    alter table public.billing_payments
      add constraint billing_payments_pet_name_len
      check (pet_name is null or char_length(btrim(pet_name)) between 1 and 30);
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'billing_payments_pet_gender_known'
       and conrelid = 'public.billing_payments'::regclass
  ) then
    alter table public.billing_payments
      add constraint billing_payments_pet_gender_known
      check (pet_gender is null or pet_gender in ('male', 'female'));
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'render_jobs_pet_name_len'
       and conrelid = 'public.render_jobs'::regclass
  ) then
    alter table public.render_jobs
      add constraint render_jobs_pet_name_len
      check (pet_name is null or char_length(btrim(pet_name)) between 1 and 30);
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'render_jobs_pet_gender_known'
       and conrelid = 'public.render_jobs'::regclass
  ) then
    alter table public.render_jobs
      add constraint render_jobs_pet_gender_known
      check (pet_gender is null or pet_gender in ('male', 'female'));
  end if;
end
$$;
