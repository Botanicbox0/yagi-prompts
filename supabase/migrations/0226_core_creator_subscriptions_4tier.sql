-- 클라우드 적용 필요. Widens personal creator subscriptions to the 4-tier unified credit model
-- (starter image-only 4,900 KRW, creator 24,900 KRW, pro 49,000 KRW, ultra 99,000 KRW), allows
-- subscription image/recipe renders in creator_subscription_renders, and adds 480p Draft video
-- support to render_jobs / billing_payments.
-- No new tables are added, so existing RLS policies and grants remain untouched.

do $$
declare
  con_name text;
begin
  for con_name in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.creator_subscriptions'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ~ '\yplan_id\y'
  loop
    execute format('alter table public.creator_subscriptions drop constraint %I', con_name);
  end loop;
end $$;

alter table public.creator_subscriptions
  add constraint creator_subscriptions_plan_id_check
    check (plan_id in ('starter', 'creator', 'pro', 'ultra', 'premium')),
  add constraint creator_subscriptions_edit_limit_plan_check
    check (plan_id in ('pro', 'ultra', 'premium') or premium_edit_limit is null);

alter table public.creator_subscription_renders
  alter column runtime_seconds drop not null;

do $$
declare
  con_name text;
begin
  for con_name in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.creator_subscription_renders'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ~ '\y(runtime_seconds|base_prompt)\y'
  loop
    execute format('alter table public.creator_subscription_renders drop constraint %I', con_name);
  end loop;
end $$;

alter table public.creator_subscription_renders
  add constraint creator_subscription_renders_runtime_check
    check (runtime_seconds is null or runtime_seconds between 4 and 30),
  add constraint creator_subscription_renders_prompt_check
    check (length(base_prompt) between 0 and 30000);

do $$
declare
  con_name text;
begin
  for con_name in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.render_jobs'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ~ '\yresolution\y'
  loop
    execute format('alter table public.render_jobs drop constraint %I', con_name);
  end loop;
end $$;

alter table public.render_jobs
  add constraint render_jobs_resolution_check
    check (resolution is null or resolution in ('480p', '720p', '1080p'));

do $$
declare
  con_name text;
begin
  for con_name in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.billing_payments'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ~ '\yresolution\y'
  loop
    execute format('alter table public.billing_payments drop constraint %I', con_name);
  end loop;
end $$;

alter table public.billing_payments
  add constraint billing_payments_resolution_check
    check (resolution is null or resolution in ('480p', '720p', '1080p'));
