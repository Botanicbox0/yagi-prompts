-- 클라우드 적용 필요. 0226 다음, 0228(glue)과 연달아 적용한다. Personal subscriptions, step 2:
--   · creator_subscriptions: the payment provider of a row (`toss` by card, `apple` by the App Store),
--     the App Store chain it belongs to, and the Starter "image only" acknowledgement.
--   · creator_subscription_periods: the store transaction a period was paid by.
--   · creator_subscription_renders: the credits a make was quoted at, and on which basis.
--   · creator_subscription_plan_changes: one row per paid plan upgrade (the row id is the order id).
--   · store_subscription_transactions / store_server_notifications: the App Store ledger. Only the
--     fields the ledger needs and a hash are kept; a signed payload is never stored.
-- Safe to run twice. This file opens no sale: the code paths stay closed until their own switches.

alter table public.creator_subscriptions
  add column if not exists provider text not null default 'toss',
  add column if not exists store_original_transaction_id text,
  add column if not exists store_product_id text,
  add column if not exists store_auto_renew boolean,
  add column if not exists store_status_signed_at timestamptz,
  add column if not exists image_only_ack_at timestamptz,
  add column if not exists image_only_ack_version text,
  add column if not exists anchor_period_index integer not null default 0,
  add column if not exists scheduled_plan_id text,
  add column if not exists scheduled_plan_at timestamptz,
  add column if not exists scheduled_image_only_ack_at timestamptz,
  add column if not exists scheduled_image_only_ack_version text;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.creator_subscriptions'::regclass
      and conname = 'creator_subscriptions_provider_check') then
    alter table public.creator_subscriptions
      add constraint creator_subscriptions_provider_check check (provider in ('toss', 'apple'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.creator_subscriptions'::regclass
      and conname = 'creator_subscriptions_provider_shape') then
    alter table public.creator_subscriptions
      add constraint creator_subscriptions_provider_shape check (
        (provider = 'toss' and store_original_transaction_id is null)
        or (provider = 'apple' and store_original_transaction_id is not null
          and billing_key_ciphertext is null and next_billing_at is null));
  end if;
  -- A card-paid Starter row exists only with the "image only, no video" acknowledgement on record.
  if not exists (select 1 from pg_constraint where conrelid = 'public.creator_subscriptions'::regclass
      and conname = 'creator_subscriptions_starter_ack') then
    alter table public.creator_subscriptions
      add constraint creator_subscriptions_starter_ack check (
        plan_id <> 'starter' or provider <> 'toss' or image_only_ack_at is not null);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.creator_subscriptions'::regclass
      and conname = 'creator_subscriptions_anchor_period_index_nonneg') then
    alter table public.creator_subscriptions
      add constraint creator_subscriptions_anchor_period_index_nonneg check (anchor_period_index >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.creator_subscriptions'::regclass
      and conname = 'creator_subscriptions_scheduled_plan_known') then
    alter table public.creator_subscriptions
      add constraint creator_subscriptions_scheduled_plan_known check (
        scheduled_plan_id is null or scheduled_plan_id in ('starter', 'creator', 'pro', 'ultra'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.creator_subscriptions'::regclass
      and conname = 'creator_subscriptions_scheduled_plan_shape') then
    alter table public.creator_subscriptions
      add constraint creator_subscriptions_scheduled_plan_shape check (
        (scheduled_plan_id is null and scheduled_plan_at is null
          and scheduled_image_only_ack_at is null and scheduled_image_only_ack_version is null)
        or (scheduled_plan_id is not null and scheduled_plan_at is not null));
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.creator_subscriptions'::regclass
      and conname = 'creator_subscriptions_scheduled_starter_ack') then
    alter table public.creator_subscriptions
      add constraint creator_subscriptions_scheduled_starter_ack check (
        scheduled_plan_id is distinct from 'starter' or provider <> 'toss'
        or (scheduled_image_only_ack_at is not null and scheduled_image_only_ack_version is not null));
  end if;
end $$;

create unique index if not exists creator_subscriptions_store_chain_open
  on public.creator_subscriptions(provider, environment, store_original_transaction_id)
  where store_original_transaction_id is not null and status not in ('ended', 'refunded');

alter table public.creator_subscription_periods
  add column if not exists store_transaction_id text;
create unique index if not exists creator_subscription_periods_store_transaction
  on public.creator_subscription_periods(store_transaction_id)
  where store_transaction_id is not null;

alter table public.creator_subscription_renders
  add column if not exists quoted_credits integer,
  add column if not exists quoted_provider_usd numeric(10,4),
  add column if not exists quote_basis text;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.creator_subscription_renders'::regclass
      and conname = 'creator_subscription_renders_quoted_credits_check') then
    alter table public.creator_subscription_renders
      add constraint creator_subscription_renders_quoted_credits_check
        check (quoted_credits is null or quoted_credits > 0);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.creator_subscription_renders'::regclass
      and conname = 'creator_subscription_renders_quoted_usd_check') then
    alter table public.creator_subscription_renders
      add constraint creator_subscription_renders_quoted_usd_check
        check (quoted_provider_usd is null or quoted_provider_usd >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.creator_subscription_renders'::regclass
      and conname = 'creator_subscription_renders_quote_basis_check') then
    alter table public.creator_subscription_renders
      add constraint creator_subscription_renders_quote_basis_check
        check (quote_basis is null or quote_basis in ('recipe', 'template'));
  end if;
end $$;

-- One paid plan upgrade. No payment network call runs inside a database transaction.
create table if not exists public.creator_subscription_plan_changes (
  id uuid primary key,
  subscription_id uuid not null references public.creator_subscriptions(id),
  period_id uuid not null references public.creator_subscription_periods(id),
  environment text not null check (environment in ('test','live')),
  request_id uuid not null,
  from_plan_id text not null check (from_plan_id in ('starter','creator','pro')),
  to_plan_id text not null check (to_plan_id in ('creator','pro','ultra')),
  check (from_plan_id <> to_plan_id),
  amount_krw integer not null check (amount_krw > 0),
  units_delta integer not null check (units_delta > 0),
  new_amount_krw integer not null check (new_amount_krw > 0),
  new_monthly_units integer not null check (new_monthly_units > 0),
  plan_version text not null,
  consent_version text not null,
  consent_at timestamptz not null,
  premium_edit_limit integer check (premium_edit_limit between 1 and 1000),
  status text not null default 'pending' check (status in ('pending','charging','paid','failed','refund_pending','refunded')),
  payment_key text unique,
  lease_until timestamptz,
  charge_started_at timestamptz,
  attempts integer not null default 0 check (attempts >= 0),
  failure_code text,
  paid_at timestamptz,
  refunded_at timestamptz,
  created_at timestamptz not null default now(),
  unique (subscription_id, request_id)
);

-- Cycle Reset proration snapshot & period link: upgrades credit unused remaining days toward a fresh 1-month cycle.
alter table public.creator_subscription_plan_changes
  add column if not exists prorated_credit_krw integer not null default 0 check (prorated_credit_krw >= 0),
  add column if not exists remaining_days integer not null default 0 check (remaining_days >= 0),
  add column if not exists total_days integer not null default 30 check (total_days >= 1),
  add column if not exists new_period_starts_at timestamptz,
  add column if not exists new_period_ends_at timestamptz;

alter table public.creator_subscription_periods
  add column if not exists plan_change_id uuid references public.creator_subscription_plan_changes(id) on delete set null;

create index if not exists creator_subscription_periods_plan_change_idx
  on public.creator_subscription_periods (plan_change_id)
  where plan_change_id is not null;
create unique index if not exists creator_subscription_plan_changes_one_open
  on public.creator_subscription_plan_changes(subscription_id)
  where status in ('pending','charging','refund_pending');
create index if not exists creator_subscription_plan_changes_recovery
  on public.creator_subscription_plan_changes(environment, status, lease_until);

create table if not exists public.store_subscription_transactions (
  id uuid primary key default gen_random_uuid(),
  store text not null check (store in ('apple')),
  environment text not null check (environment in ('test','live')),
  transaction_id text not null,
  original_transaction_id text not null,
  product_id text not null,
  plan_id text not null check (plan_id in ('starter','creator','pro','ultra')),
  user_id uuid references public.profiles(id),
  subscription_id uuid references public.creator_subscriptions(id),
  period_id uuid references public.creator_subscription_periods(id),
  purchase_at timestamptz not null,
  expires_at timestamptz not null,
  check (expires_at > purchase_at),
  price_milli bigint,
  currency text,
  storefront text,
  transaction_reason text,
  status text not null check (status in ('applied','unapplied','superseded','refunded','revoked')),
  unapplied_reason text,
  signed_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store, transaction_id)
);
create index if not exists store_subscription_transactions_chain
  on public.store_subscription_transactions(store, original_transaction_id);

create table if not exists public.store_server_notifications (
  notification_uuid text primary key,
  store text not null check (store in ('apple')),
  notification_type text not null,
  subtype text,
  environment text,
  original_transaction_id text,
  transaction_id text,
  signed_at timestamptz not null,
  status text not null default 'received' check (status in ('received','processed','ignored','failed')),
  attempts integer not null default 0 check (attempts >= 0),
  failure_code text,
  payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

-- Protect the interval before the glue migration too (the 0042 way).
alter table public.creator_subscription_plan_changes enable row level security;
alter table public.creator_subscription_plan_changes force row level security;
alter table public.store_subscription_transactions enable row level security;
alter table public.store_subscription_transactions force row level security;
alter table public.store_server_notifications enable row level security;
alter table public.store_server_notifications force row level security;
