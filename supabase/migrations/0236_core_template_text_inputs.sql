-- 클라우드 적용 필요 — TWINGS · core migration 0236 — template custom text input slots
--
-- Adds nullable `prompt_items.text_inputs` (jsonb array of TemplateTextInputSpec),
-- `render_jobs.custom_text_inputs` (jsonb object of sanitized customer values), and
-- `billing_payments.custom_text_inputs` (jsonb object preserved across Toss checkout -> fulfillment).

set lock_timeout = '3s';

alter table public.prompt_items
  add column if not exists text_inputs jsonb;

do $$ begin
  alter table public.prompt_items
    add constraint prompt_items_text_inputs_check
    check (text_inputs is null or jsonb_typeof(text_inputs) = 'array') not valid;
exception when duplicate_object then null; end $$;
alter table public.prompt_items validate constraint prompt_items_text_inputs_check;

alter table public.render_jobs
  add column if not exists custom_text_inputs jsonb;

do $$ begin
  alter table public.render_jobs
    add constraint render_jobs_custom_text_inputs_check
    check (custom_text_inputs is null or jsonb_typeof(custom_text_inputs) = 'object') not valid;
exception when duplicate_object then null; end $$;
alter table public.render_jobs validate constraint render_jobs_custom_text_inputs_check;

alter table public.billing_payments
  add column if not exists custom_text_inputs jsonb;

do $$ begin
  alter table public.billing_payments
    add constraint billing_payments_custom_text_inputs_check
    check (custom_text_inputs is null or jsonb_typeof(custom_text_inputs) = 'object') not valid;
exception when duplicate_object then null; end $$;
alter table public.billing_payments validate constraint billing_payments_custom_text_inputs_check;
