# TWINGS Campaign Operations v2 (`docs/CAMPAIGN-OPS-V2.md`)

`brand.twings.app`, consumer `twings.app`, and `/admin` end-to-end architecture for Campaign Operations v2.

## 1. Mode Switch & Krea-Style Action Home (`/brand/home`)

- Clicking the left rail switch (`캠페인 운영` / `team` mode) navigates to `/brand/home` (instead of `/brand/projects`) when `BRAND_STUDIO_V2=on`, `BRAND_ROOMS=on`, and `BRAND_CAMPAIGN_OPS` includes the organization (default open for eligible orgs; closed for sandboxed/Morphic/denied orgs).
- `components/brand-workspace/home/campaign-ops-home.tsx` renders 3 Primary Action Doors:
  1. **Creator Campaign (`크리에이터 캠페인`)**: sub-modes `locked_format` (고정 포맷 확산), `freestyle` (자유 제작), and `contest` (공모전).
  2. **Single Film Production (`영상 단건 제작 의뢰`)**: studio collaboration workflow (storyboard sign-off, side-by-side cut comparison, timecode notes & frame drawing, stakeholder share links).
  3. **Template-Only Build (`인플루언서 템플릿 단독 제작`)**: separate build quote + `/t/{code}` invite pass + in-platform creator contract (`$30` / seat usage fee).
- Live content & performance wall (`brand_posts`) or ready-to-launch showcase reels when no posts exist yet, plus upcoming `brand_meeting_bookings` and active projects strip.
- Closed-switch parity: organizations outside `campaignOpsOpenForViewer(...)` receive zero v2 DOM markers, zero v2 props on `ProjectDetail`, and exact legacy CSS/strings.

## 2. Integrated Meeting Scheduler (`/brand/meetings`, Intake Step 3, `/admin/meetings`)

- **Region vs Format Rule**:
  - `seoul` allows `in_person` (Seoul Studio) or `online`.
  - `outside_seoul` and `overseas` strictly enforce `format = 'online'` (UI lock, Zod refine, `createMeetingBooking` guard `online_only_outside_seoul`, and PostgreSQL `CHECK (region = 'seoul' or format = 'online')`).
- **Double-Booking Prevention**: partial unique index `idx_brand_meeting_bookings_slot_lock` on `brand_meeting_bookings (starts_at) where status in ('requested', 'confirmed')` + transactional conflict guard (`slot_taken`).
- **Google Calendar v3 Adapter (`lib/brands/meetings/google-calendar.ts`)**:
  - Optional environment variables (never expose values):
    - `GOOGLE_CALENDAR_ID` (defaults to `'primary'`)
    - OAuth2 refresh mode: `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET`, `GOOGLE_CALENDAR_REFRESH_TOKEN`
    - OR Service Account JWT mode: `GOOGLE_CALENDAR_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_CALENDAR_PRIVATE_KEY`
  - Gracefully degrades to `studio_meeting_availability` + DB bookings when unset.

## 3. Campaign Structures, Open UGC Cap, Pre-Publish Drafts & D+7~14 Measurement

- **Schema (`supabase/migrations/0212_core_campaign_ops_v2.sql` + `0213_glue_campaign_ops_v2.sql`)**:
  - `campaigns`: `campaign_mode`, `selection_mode`, `participant_cap`, `review_timing`, `settlement_window_days` (7..14), `measurement_mode` (`creator_self | studio_crawl | platform_api`), `guidelines`, `contest_id`, `budget_cap_cents`.
  - `campaign_applications`: `draft_url`, `draft_submitted_at`, `draft_approved_at`, `draft_approved_by`, `disclosure_confirmed`, `latest_likes/comments/shares/saves`, `metrics_measured_at`, `computed_bonus_cents`, `settlement_lock_at`.
  - `campaign_post_snapshots`: immutable measurement ledger synced to active `brand_posts` / `brand_post_measurements` (`verification = 'manual'`, `metrics_source = 'studio_review'`).
- **Open UGC Cap**: atomic `SELECT ... FOR UPDATE` on `campaigns` checks active slot holders (`selected | rejected | posted | verified | paid`) against `participant_cap` and selects participants immediately (`initialStatus: 'selected'`) or returns `slots_full`.
- **Consumer Flow (`/campaigns/[slug]/apply`, `/campaigns/mine`, `/campaigns/participations/[id]`)**:
  - Pre-publish review (`reviewTiming === 'pre_publish'`): creator submits unlisted draft via `draft_url`; admin approves via `campaign.draft.approve` before social post link submission is unlocked.
  - Branderzin-style social post link submission records `disclosureConfirmed` and sets `settlement_lock_at = posted_at + settlement_window_days` (clamped 7–14 days).
  - Self-reported view input is hidden when `measurementMode !== 'creator_self'`.

## 4. Template-Only Private Pass (`/t/[code]`, `/brand/templates`)

- Issuing a pass (`templatePass.create` on `/admin/brand-workspace/templates`) generates `/t/{code}` with brand contract terms, `max_seats`, and `$30`/seat (`3000` USD cents / KRW equivalent).
- Creators must sign in with a personal TWINGS account (`sign_in_required`), accept portrait consent + contract inside the platform (`brand_template_contracts` storing immutable `contract_snapshot` & `contract_version`), and proceed to verified portrait studio generation (`brand_template_seat_usages`, unique `(pass_id, user_id)` preventing double-charging). All existing face verification and moderation gates remain enforced.

## 5. Admin Operations & Consoles

- Registered in `lib/admin/operations.ts` (`ADMIN_OPERATIONS`) and protected by `requireAdmin()` + `tests/admin/auth.test.ts`:
  - `brandMeeting.confirm`, `brandMeeting.reschedule`, `brandMeeting.cancel`, `brandMeeting.complete`, `brandMeeting.availability.save` (`/admin/meetings`)
  - `campaign.snapshot.record`, `campaign.snapshot.lock`, `campaign.draft.approve` (`/admin/campaigns/[id]`)
  - `templatePass.create`, `templatePass.status` (`/admin/brand-workspace/templates`)
