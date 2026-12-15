-- 클라우드 적용 필요 — TWINGS · core migration 0251 — Launch Readiness Ops
--
-- 1. Maker self-serve payout profiles (encrypted KYC/bank), subscription/IAP credit royalty accrual
--    ledger (`platform_credit_royalties`), and cash / +10% bonus-credit withdrawal requests
--    (`platform_payout_requests`).
-- 2. User profile mandatory country (`profiles.country_code`), unique verified phone anti-sybil columns
--    (`phone_e164_masked`, `phone_sha256`, `phone_verified_at`), and OTP challenge ledger
--    (`phone_verification_challenges`).
-- 3. Campaign application country/phone snapshots and Brand Project -> Campaign direct lineage
--    (`campaigns.brand_project_id`).

create table if not exists public.platform_payout_profiles (
  creator_id uuid primary key references public.profiles(id) on delete cascade,
  tax_type text not null default 'kr_individual_3_3'
    check (tax_type in ('kr_individual_3_3', 'kr_business_vat', 'global_usd')),
  country_code text not null default 'KR'
    check (country_code ~ '^[A-Z]{2}$'),
  legal_name text not null check (char_length(btrim(legal_name)) between 1 and 80),
  bank_code text check (bank_code is null or char_length(btrim(bank_code)) between 1 and 32),
  bank_name text check (bank_name is null or char_length(btrim(bank_name)) between 1 and 60),
  account_number_masked text check (account_number_masked is null or char_length(btrim(account_number_masked)) between 2 and 40),
  account_number_enc text,
  tax_id_masked text check (tax_id_masked is null or char_length(btrim(tax_id_masked)) between 2 and 40),
  tax_id_enc text,
  global_payout_method text check (global_payout_method is null or global_payout_method in ('paypal', 'wise', 'stripe_connect')),
  global_payout_handle text check (global_payout_handle is null or char_length(btrim(global_payout_handle)) between 3 and 160),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.platform_payout_requests (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('cash', 'credit_bonus')),
  tax_type text not null check (tax_type in ('kr_individual_3_3', 'kr_business_vat', 'global_usd', 'credit_bonus')),
  gross_krw integer not null check (gross_krw > 0),
  withholding_tax_krw integer not null default 0 check (withholding_tax_krw >= 0),
  vat_invoice_krw integer not null default 0 check (vat_invoice_krw >= 0),
  net_payout_krw integer not null default 0 check (net_payout_krw >= 0),
  bonus_credits_granted integer not null default 0 check (bonus_credits_granted >= 0),
  status text not null default 'pending_review'
    check (status in ('pending_review', 'approved', 'paid', 'rejected')),
  destination_summary text not null default '' check (char_length(destination_summary) <= 240),
  admin_note text check (admin_note is null or char_length(admin_note) <= 400),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_platform_payout_requests_creator
  on public.platform_payout_requests (creator_id, created_at desc);

create index if not exists idx_platform_payout_requests_status
  on public.platform_payout_requests (status, created_at desc);

create table if not exists public.platform_credit_royalties (
  id uuid primary key default gen_random_uuid(),
  render_id uuid not null unique references public.render_jobs(id) on delete cascade,
  creator_id uuid not null references public.profiles(id) on delete cascade,
  format_id uuid references public.platform_formats(id) on delete set null,
  prompt_id uuid references public.prompt_items(id) on delete set null,
  source_channel text not null default 'subscription'
    check (source_channel in ('subscription', 'credit_pack', 'store_iap', 'one_time')),
  credits_charged integer not null check (credits_charged > 0),
  base_credits integer not null check (base_credits > 0),
  raise_credits integer not null default 0 check (raise_credits >= 0),
  net_revenue_krw integer not null check (net_revenue_krw >= 0),
  provider_cost_krw integer not null check (provider_cost_krw >= 0),
  distributable_margin_krw integer not null check (distributable_margin_krw >= 0),
  creator_share_krw integer not null check (creator_share_krw >= 0),
  studio_share_krw integer not null check (studio_share_krw >= 0),
  status text not null default 'accrued'
    check (status in ('accrued', 'reserved_for_payout', 'paid', 'converted_to_credits', 'reversed')),
  payout_request_id uuid references public.platform_payout_requests(id) on delete set null,
  created_at timestamptz not null default now(),
  settled_at timestamptz
);

create index if not exists idx_platform_credit_royalties_creator_status
  on public.platform_credit_royalties (creator_id, status, created_at desc);

create table if not exists public.phone_verification_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  phone_sha256 text not null check (phone_sha256 ~ '^[0-9a-f]{64}$'),
  phone_masked text not null check (char_length(btrim(phone_masked)) between 4 and 40),
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  attempts integer not null default 0 check (attempts between 0 and 10),
  expires_at timestamptz not null,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_phone_verification_challenges_user
  on public.phone_verification_challenges (user_id, created_at desc);

-- User country & verified phone anti-sybil columns on `profiles`.
alter table public.profiles
  add column if not exists country_code text,
  add column if not exists phone_e164_masked text,
  add column if not exists phone_sha256 text,
  add column if not exists phone_verified_at timestamptz;

create unique index if not exists profiles_phone_sha256_unique
  on public.profiles (phone_sha256)
  where phone_sha256 is not null;

-- Campaign application country/phone snapshots + Brand Project direct link on `campaigns`.
alter table public.campaign_applications
  add column if not exists country_code text,
  add column if not exists phone_verified boolean not null default false;

alter table public.campaigns
  add column if not exists brand_project_id uuid references public.brand_projects(id) on delete set null;

create index if not exists idx_campaigns_brand_project
  on public.campaigns (brand_project_id)
  where brand_project_id is not null;

-- Allow maker royalty +10% credit conversions (and future store IAP / promo grants) to mint `user_credit_packs` without a Toss pack order.
alter table public.user_credit_packs
  alter column order_id drop not null;
alter table public.user_credit_packs
  add column if not exists source text not null default 'pack_order',
  add column if not exists payout_request_id uuid references public.platform_payout_requests(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'user_credit_packs_source_check'
       and conrelid = 'public.user_credit_packs'::regclass
  ) then
    alter table public.user_credit_packs
      add constraint user_credit_packs_source_check
      check (source in ('pack_order', 'maker_royalty_bonus', 'store_iap', 'promo'));
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'profiles_country_code_iso2'
       and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_country_code_iso2
      check (country_code is null or country_code ~ '^[A-Z]{2}$');
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'profiles_phone_sha256_hex'
       and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_phone_sha256_hex
      check (phone_sha256 is null or phone_sha256 ~ '^[0-9a-f]{64}$');
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'campaign_applications_country_code_iso2'
       and conrelid = 'public.campaign_applications'::regclass
  ) then
    alter table public.campaign_applications
      add constraint campaign_applications_country_code_iso2
      check (country_code is null or country_code ~ '^[A-Z]{2}$');
  end if;
end
$$;
