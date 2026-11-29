-- 클라우드 적용 필요 — TWINGS · core migration 0212 — Campaign Ops v2
--
-- Additive schema for TWINGS Campaign Operations v2:
--   1. `campaigns` extensions: campaign_mode (locked_format | freestyle | contest),
--      selection_mode (brand_selects | studio_selects | open_ugc), participant_cap,
--      review_timing (pre_publish | post_publish), settlement_window_days (7..14),
--      measurement_mode (creator_self | studio_crawl | platform_api), guidelines,
--      contest_id, budget_cap_cents.
--   2. `campaign_applications` extensions: draft review fields, disclosure_confirmed,
--      latest likes/comments/shares/saves, metrics_measured_at, computed_bonus_cents,
--      settlement_lock_at.
--   3. `campaign_post_snapshots`: immutable crawl / future API measurement snapshots.
--   4. Template-Only Pass & In-Platform Contracts: `brand_template_passes`,
--      `brand_template_contracts`, `brand_template_seat_usages`.
--   5. Integrated Meeting Scheduler: `brand_meeting_bookings` (with DB CHECK enforcing
--      outside-Seoul/overseas => online only, and partial unique active slot lock),
--      `studio_meeting_availability`.
--
-- Pairs with glue 0213. Re-runnable (`if not exists` / guarded constraints).

-- ---------------------------------------------------------------------------
-- 1. campaigns extensions
-- ---------------------------------------------------------------------------

alter table campaigns add column if not exists campaign_mode text not null default 'locked_format';
alter table campaigns add column if not exists selection_mode text not null default 'brand_selects';
alter table campaigns add column if not exists participant_cap int;
alter table campaigns add column if not exists review_timing text not null default 'post_publish';
alter table campaigns add column if not exists settlement_window_days int not null default 7;
alter table campaigns add column if not exists measurement_mode text not null default 'creator_self';
alter table campaigns add column if not exists guidelines jsonb not null default '[]'::jsonb;
alter table campaigns add column if not exists contest_id uuid references contests(id) on delete set null;
alter table campaigns add column if not exists budget_cap_cents bigint;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'campaigns_campaign_mode_check' and conrelid = 'campaigns'::regclass) then
    alter table campaigns add constraint campaigns_campaign_mode_check
      check (campaign_mode in ('locked_format', 'freestyle', 'contest'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'campaigns_selection_mode_check' and conrelid = 'campaigns'::regclass) then
    alter table campaigns add constraint campaigns_selection_mode_check
      check (selection_mode in ('brand_selects', 'studio_selects', 'open_ugc'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'campaigns_participant_cap_range' and conrelid = 'campaigns'::regclass) then
    alter table campaigns add constraint campaigns_participant_cap_range
      check (participant_cap is null or participant_cap between 1 and 5000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'campaigns_open_ugc_requires_cap' and conrelid = 'campaigns'::regclass) then
    alter table campaigns add constraint campaigns_open_ugc_requires_cap
      check (selection_mode <> 'open_ugc' or participant_cap is not null);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'campaigns_review_timing_check' and conrelid = 'campaigns'::regclass) then
    alter table campaigns add constraint campaigns_review_timing_check
      check (review_timing in ('pre_publish', 'post_publish'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'campaigns_settlement_window_range' and conrelid = 'campaigns'::regclass) then
    alter table campaigns add constraint campaigns_settlement_window_range
      check (settlement_window_days between 7 and 14);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'campaigns_measurement_mode_check' and conrelid = 'campaigns'::regclass) then
    alter table campaigns add constraint campaigns_measurement_mode_check
      check (measurement_mode in ('creator_self', 'studio_crawl', 'platform_api'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'campaigns_guidelines_array' and conrelid = 'campaigns'::regclass) then
    alter table campaigns add constraint campaigns_guidelines_array
      check (jsonb_typeof(guidelines) = 'array');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'campaigns_budget_cap_nonneg' and conrelid = 'campaigns'::regclass) then
    alter table campaigns add constraint campaigns_budget_cap_nonneg
      check (budget_cap_cents is null or budget_cap_cents >= 0);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. campaign_applications extensions
-- ---------------------------------------------------------------------------

alter table campaign_applications add column if not exists draft_url text;
alter table campaign_applications add column if not exists draft_submitted_at timestamptz;
alter table campaign_applications add column if not exists draft_approved_at timestamptz;
alter table campaign_applications add column if not exists draft_approved_by uuid references profiles(id) on delete set null;
alter table campaign_applications add column if not exists disclosure_confirmed boolean not null default false;
alter table campaign_applications add column if not exists latest_likes bigint;
alter table campaign_applications add column if not exists latest_comments bigint;
alter table campaign_applications add column if not exists latest_shares bigint;
alter table campaign_applications add column if not exists latest_saves bigint;
alter table campaign_applications add column if not exists metrics_measured_at timestamptz;
alter table campaign_applications add column if not exists computed_bonus_cents bigint;
alter table campaign_applications add column if not exists settlement_lock_at timestamptz;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'campaign_applications_draft_url_http' and conrelid = 'campaign_applications'::regclass) then
    alter table campaign_applications add constraint campaign_applications_draft_url_http
      check (draft_url is null or draft_url ~ '^https?://');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'campaign_applications_latest_metrics_nonneg' and conrelid = 'campaign_applications'::regclass) then
    alter table campaign_applications add constraint campaign_applications_latest_metrics_nonneg
      check (
        (latest_likes is null or latest_likes >= 0)
        and (latest_comments is null or latest_comments >= 0)
        and (latest_shares is null or latest_shares >= 0)
        and (latest_saves is null or latest_saves >= 0)
        and (computed_bonus_cents is null or computed_bonus_cents >= 0)
      );
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3. campaign_post_snapshots — immutable crawl / API measurement ledger
-- ---------------------------------------------------------------------------

create table if not exists campaign_post_snapshots (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  application_id uuid references campaign_applications(id) on delete cascade,
  brand_post_id uuid references brand_posts(id) on delete set null,
  post_url text not null check (post_url ~ '^https?://'),
  platform text not null check (platform in ('instagram', 'tiktok', 'youtube')),
  views bigint not null check (views >= 0),
  likes bigint check (likes is null or likes >= 0),
  comments bigint check (comments is null or comments >= 0),
  shares bigint check (shares is null or shares >= 0),
  saves bigint check (saves is null or saves >= 0),
  views_approximate boolean not null default false,
  source text not null default 'manual_crawl' check (source in ('manual_crawl', 'meta_api', 'tiktok_api', 'youtube_api', 'self')),
  evidence_url text check (evidence_url is null or evidence_url ~ '^https?://'),
  computed_payout_cents bigint check (computed_payout_cents is null or computed_payout_cents >= 0),
  locked_for_settlement boolean not null default false,
  measured_at timestamptz not null default now(),
  recorded_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_campaign_post_snapshots_app_measured
  on campaign_post_snapshots (application_id, measured_at desc);
create index if not exists idx_campaign_post_snapshots_campaign_measured
  on campaign_post_snapshots (campaign_id, measured_at desc);
create index if not exists idx_campaign_post_snapshots_brand_post
  on campaign_post_snapshots (brand_post_id, measured_at desc);

-- ---------------------------------------------------------------------------
-- 4. Template-only passes, in-platform contracts & per-seat billing ledger
-- ---------------------------------------------------------------------------

create table if not exists brand_template_passes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references brand_organizations(id) on delete cascade,
  project_id uuid references brand_projects(id) on delete set null,
  code text unique not null check (code ~ '^[A-Za-z0-9_-]{8,48}$'),
  title text not null check (char_length(btrim(title)) between 2 and 120),
  style_slug text not null,
  contract_title text not null check (char_length(btrim(contract_title)) between 2 and 160),
  contract_body text not null check (char_length(btrim(contract_body)) between 20 and 20000),
  contract_version text not null,
  usage_scope text not null default '' check (char_length(usage_scope) <= 500),
  max_seats int not null default 30 check (max_seats between 1 and 5000),
  per_seat_fee_usd_cents int not null default 3000 check (per_seat_fee_usd_cents >= 0),
  per_seat_fee_krw int not null default 42000 check (per_seat_fee_krw >= 0),
  build_fee_krw bigint check (build_fee_krw is null or build_fee_krw >= 0),
  expires_at timestamptz,
  status text not null default 'active' check (status in ('draft', 'active', 'paused', 'closed')),
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_brand_template_passes_org_status
  on brand_template_passes (organization_id, status, created_at desc);

drop trigger if exists trg_brand_template_passes_updated_at on brand_template_passes;
create trigger trg_brand_template_passes_updated_at before update on brand_template_passes
  for each row execute function set_updated_at();

create table if not exists brand_template_contracts (
  id uuid primary key default gen_random_uuid(),
  pass_id uuid not null references brand_template_passes(id) on delete cascade,
  organization_id uuid not null references brand_organizations(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  signer_name text not null check (char_length(btrim(signer_name)) between 1 and 80),
  sns_handle text check (sns_handle is null or char_length(btrim(sns_handle)) <= 80),
  contract_version text not null,
  contract_snapshot text not null,
  portrait_consent_accepted boolean not null check (portrait_consent_accepted = true),
  signed_at timestamptz not null default now(),
  unique (pass_id, user_id)
);

create index if not exists idx_brand_template_contracts_org_signed
  on brand_template_contracts (organization_id, signed_at desc);
create index if not exists idx_brand_template_contracts_user
  on brand_template_contracts (user_id, signed_at desc);

create table if not exists brand_template_seat_usages (
  id uuid primary key default gen_random_uuid(),
  pass_id uuid not null references brand_template_passes(id) on delete cascade,
  organization_id uuid not null references brand_organizations(id) on delete cascade,
  contract_id uuid not null references brand_template_contracts(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  render_job_id uuid references render_jobs(id) on delete set null,
  fee_usd_cents int not null check (fee_usd_cents >= 0),
  fee_krw int not null check (fee_krw >= 0),
  billing_status text not null default 'pending' check (billing_status in ('pending', 'invoiced', 'paid', 'waived')),
  created_at timestamptz not null default now(),
  unique (pass_id, user_id)
);

create index if not exists idx_brand_template_seat_usages_org_created
  on brand_template_seat_usages (organization_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 5. Integrated Meeting Scheduler
-- ---------------------------------------------------------------------------

create table if not exists brand_meeting_bookings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references brand_organizations(id) on delete cascade,
  project_id uuid references brand_projects(id) on delete set null,
  requester_user_id uuid not null references profiles(id) on delete cascade,
  contact_name text not null check (char_length(btrim(contact_name)) between 1 and 80),
  contact_email text not null check (char_length(btrim(contact_email)) between 3 and 254),
  contact_phone text not null default '' check (char_length(contact_phone) <= 40),
  region text not null check (region in ('seoul', 'outside_seoul', 'overseas')),
  format text not null check (format in ('in_person', 'online')),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  timezone text not null default 'Asia/Seoul',
  topic text not null default '' check (char_length(topic) <= 500),
  budget_hint text not null default '' check (char_length(budget_hint) <= 120),
  status text not null default 'requested' check (status in ('requested', 'confirmed', 'rescheduled', 'cancelled', 'completed')),
  google_calendar_event_id text,
  meet_url text check (meet_url is null or meet_url ~ '^https?://'),
  office_location text check (office_location is null or char_length(office_location) <= 200),
  admin_note text not null default '' check (char_length(admin_note) <= 1000),
  confirmed_by uuid references profiles(id) on delete set null,
  confirmed_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint brand_meeting_bookings_region_format check (region = 'seoul' or format = 'online')
);

create index if not exists idx_brand_meeting_bookings_org_starts
  on brand_meeting_bookings (organization_id, starts_at desc);
create index if not exists idx_brand_meeting_bookings_status_starts
  on brand_meeting_bookings (status, starts_at asc);
create unique index if not exists idx_brand_meeting_bookings_slot_lock
  on brand_meeting_bookings (starts_at)
  where status in ('requested', 'confirmed');

drop trigger if exists trg_brand_meeting_bookings_updated_at on brand_meeting_bookings;
create trigger trg_brand_meeting_bookings_updated_at before update on brand_meeting_bookings
  for each row execute function set_updated_at();

create table if not exists studio_meeting_availability (
  id uuid primary key default gen_random_uuid(),
  weekday int not null unique check (weekday between 0 and 6),
  start_minute int not null check (start_minute between 0 and 1410),
  end_minute int not null check (end_minute between 30 and 1440 and end_minute > start_minute),
  lunch_start_minute int not null default 720 check (lunch_start_minute between 0 and 1440),
  lunch_end_minute int not null default 780 check (lunch_end_minute between 0 and 1440 and lunch_end_minute >= lunch_start_minute),
  slot_minutes int not null default 30 check (slot_minutes in (30, 45, 60)),
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_studio_meeting_availability_updated_at on studio_meeting_availability;
create trigger trg_studio_meeting_availability_updated_at before update on studio_meeting_availability
  for each row execute function set_updated_at();

-- Closed from the moment they exist (glue 0213 enforces full role grants).
alter table campaign_post_snapshots enable row level security;
alter table campaign_post_snapshots force row level security;
revoke all on campaign_post_snapshots from public;

alter table brand_template_passes enable row level security;
alter table brand_template_passes force row level security;
revoke all on brand_template_passes from public;

alter table brand_template_contracts enable row level security;
alter table brand_template_contracts force row level security;
revoke all on brand_template_contracts from public;

alter table brand_template_seat_usages enable row level security;
alter table brand_template_seat_usages force row level security;
revoke all on brand_template_seat_usages from public;

alter table brand_meeting_bookings enable row level security;
alter table brand_meeting_bookings force row level security;
revoke all on brand_meeting_bookings from public;

alter table studio_meeting_availability enable row level security;
alter table studio_meeting_availability force row level security;
revoke all on studio_meeting_availability from public;
