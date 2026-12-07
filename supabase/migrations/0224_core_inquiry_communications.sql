-- CLOUD APPLICATION REQUIRED — TWINGS · core migration 0224 — bidirectional inquiry replies ledger & 'inquiry_reply' notice kind (pairs with 0225)
--
-- Adds `inquiry_replies` to track outbound studio responses and inbound customer email replies
-- across brand inquiries, render feedback, consumer concierge threads, and brand workspace support.
-- Also extends `team_notice_deliveries_kind_check` with `'inquiry_reply'`.
-- Safe to deploy in either order: application code checks `to_regclass` / constraint checks before reading or writing.

set lock_timeout = '3s';

create table if not exists inquiry_replies (
  id uuid primary key default gen_random_uuid(),
  target_kind text not null check (target_kind in ('brand_inquiry', 'render_feedback', 'consumer_support', 'brand_support')),
  target_id uuid not null,
  direction text not null check (direction in ('outbound', 'inbound')),
  channel text not null check (channel in ('email', 'in_app', 'email_and_in_app')),
  actor_user_id uuid references profiles(id) on delete set null,
  sender_email text check (sender_email is null or char_length(sender_email) <= 320),
  recipient_email text check (recipient_email is null or char_length(recipient_email) <= 320),
  subject text not null default '' check (char_length(subject) <= 300),
  body text not null check (char_length(btrim(body)) between 1 and 10000),
  email_status text not null default 'not_applicable' check (email_status in ('not_applicable', 'pending', 'sent', 'failed')),
  email_error text check (email_error is null or char_length(email_error) <= 300),
  push_sent_count integer not null default 0 check (push_sent_count >= 0),
  provider_email_id text check (provider_email_id is null or char_length(provider_email_id) <= 160),
  message_id_header text check (message_id_header is null or char_length(message_id_header) <= 320),
  request_id uuid,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create index if not exists inquiry_replies_target_idx
  on inquiry_replies (target_kind, target_id, created_at asc, id asc);

create unique index if not exists inquiry_replies_provider_email_uidx
  on inquiry_replies (direction, provider_email_id)
  where provider_email_id is not null;

create unique index if not exists inquiry_replies_request_uidx
  on inquiry_replies (target_kind, target_id, request_id)
  where request_id is not null;

create index if not exists inquiry_replies_message_id_idx
  on inquiry_replies (message_id_header)
  where message_id_header is not null;

alter table inquiry_replies enable row level security;
alter table inquiry_replies force row level security;
revoke all on inquiry_replies from public;

do $$
declare
  c record;
begin
  if to_regclass('public.team_notice_deliveries') is null then
    return;
  end if;

  for c in
    select con.conname
      from pg_constraint con
     where con.conrelid = 'public.team_notice_deliveries'::regclass
       and con.contype = 'c'
       and exists (
         select 1
           from pg_attribute a
          where a.attrelid = con.conrelid
            and a.attnum = any (con.conkey)
            and a.attname = 'kind'
       )
  loop
    execute format('alter table public.team_notice_deliveries drop constraint %I', c.conname);
  end loop;

  alter table public.team_notice_deliveries
    add constraint team_notice_deliveries_kind_check check (kind in (
      'support_message',
      'concierge_escalation',
      'project_request',
      'room_message',
      'storyboard_approval',
      'review_comment',
      'share_guest_note',
      'org_created',
      'allowance_request',
      'plan_request',
      'ops_alert',
      'inquiry_reply'
    ));
end
$$;
