-- 클라우드 적용 필요 — TWINGS · core migration 0253 — Creator Trust v2 (Multi-Persona AI Influencers + Global Email/OAuth)
--
-- 1. Relax hard 1:1 `profiles_phone_sha256_unique` so an AI influencer operator / studio can
--    verify up to 5 TWINGS persona accounts with one domestic phone number, while enforcing
--    per-campaign anti-farming on `open_ugc` auto-selected campaigns (`campaign_applications.phone_sha256`)
--    and per-campaign unique SNS handle (`campaign_applications.normalized_sns_url`).
-- 2. Add `profiles.global_identity_verified_at` for non-KR creators verified via Google/Apple/Email
--    (eliminates international SMS pumping / bot toll-fraud attacks completely).
-- 3. Add `profiles.extra_sns_urls` so a creator or AI studio can register multiple Instagram persona handles.

drop index if exists public.profiles_phone_sha256_unique;

create index if not exists idx_profiles_phone_sha256
  on public.profiles (phone_sha256)
  where phone_sha256 is not null;

alter table public.profiles
  add column if not exists global_identity_verified_at timestamptz,
  add column if not exists extra_sns_urls text[] not null default '{}';

alter table public.campaign_applications
  add column if not exists phone_sha256 text,
  add column if not exists normalized_sns_url text;

create index if not exists idx_campaign_applications_campaign_phone
  on public.campaign_applications (campaign_id, phone_sha256)
  where phone_sha256 is not null;

create unique index if not exists idx_campaign_applications_campaign_sns_unique
  on public.campaign_applications (campaign_id, normalized_sns_url)
  where normalized_sns_url is not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'campaign_applications_phone_sha256_hex'
       and conrelid = 'public.campaign_applications'::regclass
  ) then
    alter table public.campaign_applications
      add constraint campaign_applications_phone_sha256_hex
      check (phone_sha256 is null or phone_sha256 ~ '^[0-9a-f]{64}$');
  end if;
end
$$;
