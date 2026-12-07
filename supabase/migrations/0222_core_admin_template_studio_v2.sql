-- 클라우드 적용 필요 — TWINGS · core migration 0222 — admin template studio v2 reference caps
--
-- Expands per-template reference attachment limits (12 -> 24), AV file size ceiling
-- (25 MB -> 50 MB / 52,428,800 bytes), and external audio/BGM duration ceiling (60s -> 120s).

alter table public.prompt_item_references
  drop constraint if exists prompt_item_references_position_check;
alter table public.prompt_item_references
  add constraint prompt_item_references_position_check
  check (position between 1 and 24);

alter table public.render_job_references
  drop constraint if exists render_job_references_position_check;
alter table public.render_job_references
  add constraint render_job_references_position_check
  check (position between 1 and 24);

alter table public.studio_reference_assets
  drop constraint if exists studio_reference_assets_duration_check;
alter table public.studio_reference_assets
  add constraint studio_reference_assets_duration_check
  check (duration_seconds is null or (duration_seconds > 0 and duration_seconds <= 120));

alter table public.studio_reference_assets
  drop constraint if exists studio_reference_assets_bytes_check;
alter table public.studio_reference_assets
  add constraint studio_reference_assets_bytes_check
  check (bytes > 0 and bytes <= 52428800);
