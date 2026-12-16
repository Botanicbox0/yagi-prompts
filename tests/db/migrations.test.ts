import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, coreMigrationFiles, freshDb, glueMigrationFiles } from '../helpers/pglite';

describe('migrations apply on a fresh database (PLAN §6)', () => {
  it('has a unique migration version for cloud application', () => {
    const versions = [...coreMigrationFiles(), ...glueMigrationFiles()].map(file => file.split('_')[0]);
    expect(new Set(versions).size).toBe(versions.length);
  });

  it('splits into core (PGlite-testable) and supabase-glue files', () => {
    expect(coreMigrationFiles().length).toBeGreaterThan(0);
    expect(glueMigrationFiles().length).toBeGreaterThan(0);
    // Nothing may be both; nothing may be neither.
    expect(coreMigrationFiles().filter((f) => glueMigrationFiles().includes(f))).toEqual([]);
  });

  it('creates every §6 table', async () => {
    const db = await freshDb();
    const { rows } = await db.query<{ table_name: string }>(
      `select table_name from information_schema.tables
        where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`,
    );
    expect(rows.map((r) => r.table_name)).toEqual([
      // docs/RUNBOOK-deletion.md (2026-11-11) — self-serve account deletion: the request, its queue and its 7-day record.
      'account_deletion_requests',
      'admin_mcp_tokens',
      // docs/PERSONAL-STUDIO.md §6.1 (0188) — one birth-year / 19+ answer per account, server only.
      'adult_confirmations',
      'billing_payments',
      'blocks',
      'brand_allowance_grants',
      // docs/BRAND-PROJECT-SPINE.md §6 (0196) — the home's news slot: announcements and who closed them, server only.
      'brand_announcement_dismissals',
      'brand_announcements',
      'brand_attachments',
      'brand_billing_profiles',
      'brand_content_decisions',
      'brand_content_versions',
      'brand_contract_documents',
      'brand_contract_sharing_events',
      'brand_discount_code_attempts',
      'brand_discount_codes',
      'brand_discount_redemptions',
      'brand_discounts',
      // 2026-11-03 — per-brand feature policy (deny-list; no row = everything open) and its history.
      'brand_feature_policies',
      'brand_feature_policy_events',
      // 2026-11-03 — S2 fixed brand identity layer, memory events, and deterministic colour looks.
      'brand_identities',
      'brand_identity_events',
      // 2026-09-11 — the brand enquiry form on the campaigns page: one row per enquiry, studio-only.
      'brand_inquiries',
      'brand_inquiry_deliveries',
      'brand_invites',
      'brand_invoice_events',
      'brand_invoices',
      'brand_looks',
      // 2026-11-29 — Campaign Ops v2 meeting scheduler (0212).
      'brand_meeting_bookings',
      'brand_memberships',
      'brand_memory_events',
      'brand_messages',
      // 2026-09-23 — a brand's own logo history; the organization points at the current one.
      'brand_organization_logos',
      'brand_organizations',
      // 2026-11-03 — the brand's B2B plan (390k/690k/990k KRW per month) and its history.
      'brand_plan_allowance_default_events',
      'brand_plan_allowance_defaults',
      'brand_plan_assignments',
      'brand_plan_events',
      // 2026-09-22 — one ledger row per studio collection-console save (idempotency + batch time).
      'brand_post_collection_batches',
      'brand_post_measurements',
      'brand_posts',
      'brand_production_contracts',
      'brand_production_reservations',
      'brand_production_templates',
      'brand_project_members',
      'brand_projects',
      'brand_reports',
      // 2026-11-11 — project room conversations (docs/BRAND-ROOMS.md §4, slice M).
      'brand_room_messages',
      // 2026-11-18 — project room notices: mail switch and queue (docs/BRAND-ROOMS-FEEDBACK.md §2.3, 0094).
      'brand_room_notice_prefs',
      'brand_room_notices',
      // docs/BRAND-PROJECT-SPINE.md §8.5 (0202) — 초대하고 보내기: a members line waiting for an invitation, server only.
      'brand_room_pending_mentions',
      'brand_room_reactions',
      'brand_room_reads',
      'brand_room_share_visits',
      'brand_room_shares',
      // docs/BRAND-PROJECT-SPINE.md §8.4 (0200) — 보내기: where each person stopped reading each members thread, server only.
      'brand_room_thread_reads',
      'brand_shortlist_candidates',
      // 2026-11-11 — per-organization storage quotas and audit log (docs/BRAND-STORAGE-QUOTAS-F.md).
      'brand_storage_quota_events',
      'brand_storage_quotas',
      // 2026-11-10 — brand studio v2 (docs/BRAND-STUDIO-V2.md §6).
      'brand_storyboard_frames',
      'brand_storyboards',
      'brand_studio_allowances',
      'brand_studio_assets',
      'brand_studio_folder_items',
      'brand_studio_folders',
      'brand_studio_jobs',
      'brand_studio_lanes',
      'brand_studio_likes',
      'brand_studio_mcp_tokens',
      'brand_studio_outputs',
      'brand_studio_playbooks',
      'brand_studio_review_comments',
      'brand_studio_reviews',
      'brand_studio_video_projects',
      'brand_studio_workflows',
      'brand_subscription_events',
      'brand_subscriptions',
      'brand_support_messages',
      // 2026-11-29 — Campaign Ops v2 template-only passes & in-platform contracts (0212).
      'brand_template_contracts',
      'brand_template_passes',
      'brand_template_seat_usages',
      // 2026-09-23 — secondary usage (docs/SECONDARY-USAGE.md): inquiry case → studio scope, creator
      // compensation and consent (studio-only) → brand quote → payment → grants, plus history/outcomes.
      'brand_usage_buyers',
      'brand_usage_case_items',
      'brand_usage_cases',
      'brand_usage_compensations',
      'brand_usage_consents',
      'brand_usage_events',
      'brand_usage_grant_events',
      'brand_usage_grants',
      'brand_usage_messages',
      'brand_usage_outcomes',
      'brand_usage_payments',
      'brand_usage_quotes',
      'brand_usage_scope_revisions',
      // docs/BRAND-RECURRING-BILLING.md §6.5 (0184) — the admin's explicit workspace approval and its trial grant.
      'brand_workspace_approvals',
      'brand_workspace_events',
      // docs/CAMPAIGNS.md (2026-09-03) — the paid cousin of contests: the campaign, one application per
      // creator walked through the state machine, and the same append-only write ledger the contest
      // entries use for the daily cap.
      'campaign_application_writes',
      'campaign_applications',
      'campaign_collaboration_links',
      'campaign_funding_cases',
      'campaign_funding_events',
      'campaign_funding_payments',
      'campaign_funding_quotes',
      'campaign_funding_reward_proposals',
      'campaign_participant_access_audit',
      'campaign_participant_files',
      'campaign_participant_invites',
      'campaign_participant_messages',
      'campaign_post_snapshots',
      'campaign_productions',
      'campaign_render_jobs',
      'campaign_risk_access',
      'campaign_risk_flags',
      'campaign_risk_jobs',
      'campaign_risk_reviews',
      'campaign_risk_slack_outbox',
      'campaign_risk_workers',
      'campaign_targets',
      'campaigns',
      // 2026-11-23 — consumer AI concierge escalations and studio replies (0178).
      'consumer_support_messages',
      // §14.1 (M9) — the contests pivot's three new tables. Atomic like `prompt_items`: no
      // revisions, no manifest, no constraint triggers. `contest_entry_writes` is the append-only
      // rate-limit ledger, because "≤10 entry writes/day/user" counts WRITES and an upserted entry
      // row cannot.
      'contest_entries',
      'contest_entry_writes',
      'contests',
      // §15.2 (M10) — the cookies pivot's three new tables. `prompt_unlocks` is the permanent
      // per-(account, prompt) unlock; `cookie_ledger` is the append-only audit whose sum the
      // `profiles.cookie_balance` column caches for the fast read; `cookie_purchase_events`
      // claims each provider payment id exactly once so a redelivered M8 webhook cannot credit
      // one $4 pack twice (M10 review R1, finding 2).
      'cookie_ledger',
      'cookie_purchase_events',
      'creator_post_templates',
      'creator_posts',
      'creator_subscription_key_cleanup',
      'creator_subscription_launch_evidence',
      'creator_subscription_periods',
      // 0227 — one row per paid plan upgrade; the row id is the provider order id.
      'creator_subscription_plan_changes',
      'creator_subscription_renders',
      'creator_subscription_usage',
      'creator_subscriptions',
      'default_policy',
      'events',
      // 2026-12-08 — Freestyle Studio sessions, multimodal assets, chat messages, and runs (0228).
      'freestyle_assets',
      'freestyle_messages',
      'freestyle_runs',
      'freestyle_sessions',
      'freestyle_studio_presets',
      // docs/TEMPLATES-IA.md §8.2 (2026-09-10) — the real-person identity: one group per person, one asset per photo.
      'identity_assets',
      'identity_groups',
      // 2026-12-16 (0249) — permanent owner-bound pet profile vault (`name` + `gender` + one-time pet check).
      'identity_pets',
      // docs/IDENTITY-SELFIE.md (2026-10-22) — the generated-portrait tables stay for paid lineage; `identity_selfies` is the one photo.
      'identity_portrait_attempts',
      'identity_portrait_selections',
      'identity_selfies',
      // 2026-12-07 — bidirectional /admin/inquiries outbound replies & Resend inbound customer email replies (0222).
      'inquiry_replies',
      // 2026-10-29 — replaced landing images (lib/content/landing-media.ts), one row per slot.
      'landing_media',
      // docs/PLATFORM-2.0.md §20 (2026-10-28) — an AI creative's agent tokens and representative works.
      'maker_tokens',
      'maker_work_uploads',
      'maker_works',
      'notification_deliveries',
      'notification_jobs',
      // 2026-12-16 (0251) — anti-sybil phone OTP challenges, maker credit royalties, payout KYC & withdrawals.
      'phone_verification_challenges',
      'platform_audit',
      'platform_claims',
      'platform_creator_applications',
      'platform_creators',
      'platform_credit_ledger',
      'platform_credit_royalties',
      'platform_format_assets',
      // docs/CREATOR-PLATFORM.md (0192, 2026-11-25) — the studio's own formats' recipe revisions, append-only, server only.
      'platform_format_revisions',
      'platform_formats',
      'platform_image_offers',
      'platform_messages',
      'platform_payout_profiles',
      'platform_payout_requests',
      'platform_quality',
      'platform_rate_limits',
      'platform_ratings',
      'platform_redemptions',
      'platform_reward_policy',
      'platform_settlements',
      'platform_threads',
      'playbook_revisions',
      'playbooks',
      'profiles',
      // §13.1 (M6) — the prompts pivot's one new table. Atomic by design: no revisions, no
      // manifest, no constraint triggers; the machinery above still guards playbooks only.
      'prompt_item_references',
      'prompt_item_versions',
      'prompt_items',
      'prompt_unlocks',
      'publish_assets',
      // docs/PLATFORM-2.0.md §5.3 (2026-10-22) — one row per device that said yes to the completion push.
      'push_subscriptions',
      // §20.3 — one row per (template, member) who opened a full recipe.
      'recipe_unlocks',
      // 2026-09-11 — the owner's complaint about a result, one per render, worked from the admin inbox.
      'render_feedback',
      // docs/TEMPLATES-IA.md §8 (2026-09-06) — the render queue: one row per make, from photo to link.
      'render_job_outputs',
      'render_job_post_processes',
      'render_job_recipes',
      'render_job_references',
      'render_jobs',
      // docs/PERSONAL-STUDIO.md §5.1 (0188) — the Sunra circuit in one row (the router's memory does not survive serverless).
      'render_provider_state',
      // docs/CAST-CATEGORIES.md §3 (2026-11-11) — a render's pet or partner photo, deleted once the render is finished.
      'render_slot_inputs',
      // docs/PLATFORM-2.0.md §17.1 (2026-10-23) — linked SNS accounts, their write ledger, the local worker's heartbeat.
      'social_account_writes',
      'social_accounts',
      'social_verify_workers',
      'steps',
      'store_iap_transactions',
      'store_iap_wallets',
      // 0227 — the App Store subscription ledger: hashed notifications and the transactions they carry.
      'store_server_notifications',
      'store_subscription_transactions',
      'stripe_events',
      'studio_meeting_availability',
      'studio_reference_assets',
      'subscriptions',
      // 2026-11-23 — durable team notice outbox (0178).
      'support_synced_replies',
      'team_notice_deliveries',
      'template_public_examples',
      'template_qc_auto_jobs',
      'template_qc_review_notes',
      'template_qc_reviews',
      'template_qc_subjects',
      // 2026-12-08 — Freestyle Studio user credit pack orders, packs, and unified reservations (0229).
      'user_credit_pack_orders',
      'user_credit_packs',
      'user_credit_reservations',
    ]);
    await db.close();
  });

  it('declares the visibility enum in gating order public < free < pro < hidden', async () => {
    const db = await freshDb();
    const { rows } = await db.query<{ label: string }>(
      `select enumlabel as label from pg_enum e
         join pg_type t on t.oid = e.enumtypid
        where t.typname = 'visibility' order by e.enumsortorder`,
    );
    expect(rows.map((r) => r.label)).toEqual(['public', 'free', 'pro', 'hidden']);

    const { rows: cmp } = await db.query<{ ok: boolean }>(
      `select ('public'::visibility < 'free'::visibility
           and 'free'::visibility   < 'pro'::visibility
           and 'pro'::visibility    < 'hidden'::visibility) as ok`,
    );
    expect(cmp[0]?.ok).toBe(true);
    await db.close();
  });

  it('seeds the default visibility policy per kind (§3.8 /admin/policy)', async () => {
    const db = await freshDb();
    const { rows } = await db.query<{ kind: string; visibility: string }>(
      'select kind, visibility from default_policy order by kind',
    );
    expect(rows).toEqual([
      { kind: 'asset', visibility: 'free' },
      { kind: 'link', visibility: 'public' },
      { kind: 'note', visibility: 'free' },
      { kind: 'params', visibility: 'pro' },
      { kind: 'prompt', visibility: 'pro' },
      { kind: 'workflow_file', visibility: 'pro' },
    ]);
    await db.close();
  });

  it('installs the same-playbook composite FK and the block content CHECK', async () => {
    const db = await freshDb();
    const { rows } = await db.query<{ conname: string; contype: string }>(
      `select conname, contype from pg_constraint
        where conname in ('fk_published_revision_same_playbook','blocks_content_min')
        order by conname`,
    );
    expect(rows).toEqual([
      { conname: 'blocks_content_min', contype: 'c' },
      { conname: 'fk_published_revision_same_playbook', contype: 'f' },
    ]);
    await db.close();
  });

  it('owns both publish RPCs with the publisher role and marks them SECURITY DEFINER', async () => {
    const db = await freshDb();
    const { rows } = await db.query<{ proname: string; owner: string; secdef: boolean }>(
      `select p.proname, r.rolname as owner, p.prosecdef as secdef
         from pg_proc p
         join pg_roles r on r.oid = p.proowner
        where p.proname in ('prepare_publish','publish_revision') order by p.proname`,
    );
    expect(rows).toEqual([
      { proname: 'prepare_publish', owner: 'publisher', secdef: true },
      { proname: 'publish_revision', owner: 'publisher', secdef: true },
    ]);
    await db.close();
  });

  it('0188/0189 — the personal Sunra lane schema: provider sunra, the two server-only tables, the photo check pair', async () => {
    const db = await freshDb();
    const user = '00000000-0000-4000-8000-000000000188';
    await db.query('insert into auth.users (id) values ($1)', [user]);
    // render_jobs.provider: the old four and 'sunra' are accepted, anything else is not.
    const { rows: def } = await db.query<{ def: string; valid: boolean }>(
      `select pg_get_constraintdef(oid) as def, convalidated as valid from pg_constraint
        where conname = 'render_jobs_provider_check' and conrelid = 'public.render_jobs'::regclass`,
    );
    expect(def).toHaveLength(1);
    expect(def[0]!.valid).toBe(true);
    for (const provider of ['openai', 'modelark', 'kling', 'google', 'sunra']) expect(def[0]!.def).toContain(`'${provider}'`);
    expect(def[0]!.def).not.toContain("'junk'");

    // adult_confirmations: one row per account, a sane birth year, a false answer kept like a true one.
    await db.query('insert into adult_confirmations (user_id, birth_year, attested) values ($1, 2001, false)', [user]);
    await expect(db.query('insert into adult_confirmations (user_id, birth_year, attested) values ($1, 1990, true)', [user])).rejects.toThrow();
    await expect(db.query("insert into adult_confirmations (user_id, birth_year, attested) values ('00000000-0000-4000-8000-000000000999', 1890, true)")).rejects.toThrow();

    // render_slot_inputs: the verdict and its time come together, and the verdict is an object.
    const { rows: columns } = await db.query<{ column_name: string; data_type: string; is_nullable: string }>(
      `select column_name, data_type, is_nullable from information_schema.columns
        where table_schema = 'public' and table_name = 'render_slot_inputs' and column_name in ('photo_check', 'photo_checked_at')
        order by column_name`,
    );
    expect(columns).toEqual([
      { column_name: 'photo_check', data_type: 'jsonb', is_nullable: 'YES' },
      { column_name: 'photo_checked_at', data_type: 'timestamp with time zone', is_nullable: 'YES' },
    ]);
    const slot = (check: string | null, checkedAt: Date | null) => db.query(
      `insert into render_slot_inputs (render_id, slot, user_id, template_id, storage_key, mime, partner_consent_at, expires_at, photo_check, photo_checked_at)
       values (gen_random_uuid(), 'partner', $1, gen_random_uuid(), 'k', 'image/jpeg', now(), now() + interval '7 days', $2::jsonb, $3::timestamptz)`,
      [user, check, checkedAt?.toISOString() ?? null],
    );
    const at = new Date('2026-11-24T06:00:00.000Z');
    await expect(slot(null, null)).resolves.toBeDefined();
    await expect(slot('{"ok":true}', at)).resolves.toBeDefined();
    await expect(slot('{"ok":true}', null)).rejects.toThrow();
    await expect(slot(null, at)).rejects.toThrow();
    await expect(slot('[1]', at)).rejects.toThrow();

    // render_provider_state: one row for 'sunra', the router's four states, an open state carries its time.
    await db.query(`insert into render_provider_state (provider) values ('sunra')`);
    await expect(db.query(`insert into render_provider_state (provider) values ('modelark')`)).rejects.toThrow();
    await expect(db.query(`update render_provider_state set circuit_state = 'half_open'`)).rejects.toThrow();
    await expect(db.query(`update render_provider_state set circuit_state = 'open_price_drift'`)).rejects.toThrow();
    await db.query(`update render_provider_state set circuit_state = 'open_price_drift', opened_at = now()`);
    // Safe to apply twice: nothing is dropped or rewritten the second time.
    await db.exec(readFileSync(join(MIGRATIONS_DIR, '0188_core_personal_sunra_lane.sql'), 'utf8'));
    expect((await db.query<{ n: number }>('select count(*)::int as n from adult_confirmations')).rows[0]!.n).toBe(1);
    expect((await db.query<{ n: number }>(`select count(*)::int as n from pg_constraint where conname in ('render_jobs_provider_check', 'render_slot_inputs_photo_check_shape') and convalidated`)).rows[0]!.n).toBe(2);
    await db.close();

    // 0189 names both new tables in the 0153 deny-all shape; no policy anywhere.
    const glue = readFileSync(join(MIGRATIONS_DIR, '0189_glue_personal_sunra_lane.sql'), 'utf8');
    for (const table of ['adult_confirmations', 'render_provider_state']) expect(glue, `0189 covers ${table}`).toContain(`'${table}'`);
    expect(glue).toContain('enable row level security');
    expect(glue).toContain('force row level security');
    expect(glue).toContain('revoke all on public.%I from public,anon,authenticated');
    expect(glue).not.toMatch(/create\s+policy/i);
  });

  it('0190/0191 — the template style: prompt_items.look (any by default), profiles.template_look + its time, server only', async () => {
    const db = await freshDb();
    const user = '00000000-0000-4000-8000-000000000190';
    await db.query('insert into auth.users (id) values ($1)', [user]);
    await db.query(`insert into profiles (id, email, locale) values ($1, 'look@twings.test', 'ko')`, [user]);
    const { rows: columns } = await db.query<{ table_name: string; column_name: string; data_type: string; is_nullable: string; column_default: string | null }>(
      `select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns
        where table_schema = 'public'
          and ((table_name = 'prompt_items' and column_name = 'look')
            or (table_name = 'profiles' and column_name in ('template_look', 'template_look_set_at')))
        order by table_name, column_name`,
    );
    expect(columns).toEqual([
      { table_name: 'profiles', column_name: 'template_look', data_type: 'text', is_nullable: 'YES', column_default: null },
      { table_name: 'profiles', column_name: 'template_look_set_at', data_type: 'timestamp with time zone', is_nullable: 'YES', column_default: null },
      { table_name: 'prompt_items', column_name: 'look', data_type: 'text', is_nullable: 'NO', column_default: "'any'::text" },
    ]);
    // A new profile has not chosen; the two styles are the only values; NULL clears it.
    expect((await db.query<{ template_look: string | null }>('select template_look from profiles where id = $1', [user])).rows[0]!.template_look).toBeNull();
    for (const look of ['female', 'male']) await db.query('update profiles set template_look = $2 where id = $1', [user, look]);
    await db.query('update profiles set template_look = null where id = $1', [user]);
    for (const bad of ['any', 'Female', '']) await expect(db.query('update profiles set template_look = $2 where id = $1', [user, bad])).rejects.toThrow();
    // Both checks exist and are validated.
    const { rows: checks } = await db.query<{ conname: string; valid: boolean }>(
      `select conname, convalidated as valid from pg_constraint where conname in ('prompt_items_look_known', 'profiles_template_look_known') order by conname`,
    );
    expect(checks).toEqual([{ conname: 'profiles_template_look_known', valid: true }, { conname: 'prompt_items_look_known', valid: true }]);
    const { rows: lookDef } = await db.query<{ def: string }>(`select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'prompt_items_look_known'`);
    for (const value of ['any', 'female', 'male']) expect(lookDef[0]!.def).toContain(`'${value}'`);
    expect(lookDef[0]!.def).not.toContain("'unisex'");
    // Safe to apply twice.
    await db.exec(readFileSync(join(MIGRATIONS_DIR, '0190_core_template_look.sql'), 'utf8'));
    expect((await db.query<{ n: number }>(`select count(*)::int as n from pg_constraint where conname in ('prompt_items_look_known', 'profiles_template_look_known') and convalidated`)).rows[0]!.n).toBe(2);
    await db.close();

    // 0191 re-asserts the deny-all posture of both tables; nothing is opened, no policy anywhere.
    const glue = readFileSync(join(MIGRATIONS_DIR, '0191_glue_template_look.sql'), 'utf8');
    for (const table of ['profiles', 'prompt_items']) expect(glue, `0191 covers ${table}`).toContain(`'${table}'`);
    expect(glue).toContain('enable row level security');
    expect(glue).toContain('force  row level security');
    expect(glue).toContain('revoke all on public.%I from anon, authenticated');
    expect(glue).not.toMatch(/create\s+policy|grant\s+(select|insert|update|delete|all)/i);
    expect(readFileSync(join(MIGRATIONS_DIR, '0190_core_template_look.sql'), 'utf8').startsWith('-- 클라우드 적용 필요')).toBe(true);
  });

  it('0192/0193 — the format recipe revision: the guard keeps its name, the record is append-only and server-only, twice is safe', async () => {
    const db = await freshDb();
    // The trigger still calls the one function, which now reads the transaction-local setting.
    const { rows: guard } = await db.query<{ tgname: string; src: string }>(
      `select t.tgname, p.prosrc as src from pg_trigger t join pg_proc p on p.oid = t.tgfoid
        where t.tgrelid = 'public.prompt_items'::regclass and p.proname = 'platform_private_format'`,
    );
    expect(guard.map((g) => g.tgname)).toEqual(['platform_private_format_guard']);
    expect(guard[0]!.src).toContain("current_setting('app.format_revision', true)");
    expect(guard[0]!.src).toContain("c.payout = 'company'");
    // 0206 keeps 0192's `a.created_at = transaction_timestamp()` and adds the stamped transaction id.
    expect(guard[0]!.src).toContain('a.created_at = transaction_timestamp()');
    expect(guard[0]!.src).toContain('a.txid = txid_current()');
    const { rows: immutable } = await db.query<{ n: number }>(
      "select count(*)::int as n from pg_trigger where tgrelid = 'public.platform_format_revisions'::regclass and tgname = 'platform_format_revisions_immutable'",
    );
    expect(immutable[0]!.n).toBe(1);
    await db.exec(readFileSync(join(MIGRATIONS_DIR, '0192_core_format_revision.sql'), 'utf8'));
    // The immutability trigger and 0206's txid stamp.
    expect((await db.query<{ n: number }>("select count(*)::int as n from pg_trigger where tgrelid = 'public.platform_format_revisions'::regclass and not tgisinternal")).rows[0]!.n).toBe(2);
    await db.close();

    const glue = readFileSync(join(MIGRATIONS_DIR, '0193_glue_format_revision.sql'), 'utf8');
    expect(glue).toContain("'platform_format_revisions'");
    expect(glue).toContain('enable row level security');
    expect(glue).toContain('force row level security');
    expect(glue).toContain('revoke all on public.%I from public,anon,authenticated');
    expect(glue).toContain('revoke all on function platform_private_format() from public,anon,authenticated');
    expect(glue).toContain('alter function platform_private_format() set search_path=public,pg_temp');
    expect(glue).not.toMatch(/grant[^;]*(update|delete)[^;]*platform_format_revisions/i);
    expect(glue).not.toMatch(/create\s+policy/i);
    for (const file of ['0192_core_format_revision.sql', '0193_glue_format_revision.sql']) {
      expect(readFileSync(join(MIGRATIONS_DIR, file), 'utf8').startsWith('-- 클라우드 적용 필요'), file).toBe(true);
    }
  });

  it('0206/0207 — the evidence rows carry a stamped transaction id: nullable, no default, one stamp each, twice is safe', async () => {
    const db = await freshDb();
    const columns = async () =>
      (await db.query<{ table_name: string; data_type: string; is_nullable: string; column_default: string | null }>(
        `select table_name, data_type, is_nullable, column_default from information_schema.columns
          where table_schema = 'public' and column_name = 'txid' order by table_name`,
      )).rows;
    const stamps = async () =>
      (await db.query<{ tgname: string; rel: string; fn: string }>(
        `select t.tgname, t.tgrelid::regclass::text as rel, p.proname as fn from pg_trigger t join pg_proc p on p.oid = t.tgfoid
          where not t.tgisinternal and p.proname = 'platform_stamp_txid' order by t.tgname`,
      )).rows;
    const expectedColumns = [
      { table_name: 'platform_audit', data_type: 'bigint', is_nullable: 'YES', column_default: null },
      { table_name: 'platform_format_revisions', data_type: 'bigint', is_nullable: 'YES', column_default: null },
    ];
    const expectedStamps = [
      { tgname: 'platform_audit_txid', rel: 'platform_audit', fn: 'platform_stamp_txid' },
      { tgname: 'platform_format_revisions_txid', rel: 'platform_format_revisions', fn: 'platform_stamp_txid' },
    ];
    expect(await columns()).toEqual(expectedColumns);
    expect(await stamps()).toEqual(expectedStamps);
    const guardSource = async () =>
      (await db.query<{ src: string }>("select prosrc as src from pg_proc where proname = 'platform_private_format'")).rows[0]!.src;
    for (const line of [
      'a.txid = txid_current()',
      'r.txid = txid_current()',
      // 0192's two lines stay: never weaker than 0192 (a restored dump can repeat a transaction id, not a start time too).
      'a.created_at = transaction_timestamp()',
      'r.created_at = transaction_timestamp()',
      "current_setting('app.format_revision', true)",
      "c.payout = 'company'",
    ]) {
      expect(await guardSource()).toContain(line);
    }
    await db.exec(readFileSync(join(MIGRATIONS_DIR, '0206_core_format_revision_txid.sql'), 'utf8'));
    expect(await columns()).toEqual(expectedColumns);
    expect(await stamps()).toEqual(expectedStamps);
    await db.close();

    const glue = readFileSync(join(MIGRATIONS_DIR, '0207_glue_format_revision_txid.sql'), 'utf8');
    for (const fn of ['platform_stamp_txid()', 'platform_private_format()']) {
      expect(glue).toContain(`revoke all on function ${fn} from public,anon,authenticated`);
      expect(glue).toContain(`alter function ${fn} set search_path=public,pg_temp`);
    }
    expect(glue.replace(/--[^\n]*/g, '')).not.toMatch(/\bgrant\b|create\s+policy/i);
    for (const file of ['0206_core_format_revision_txid.sql', '0207_glue_format_revision_txid.sql']) {
      expect(readFileSync(join(MIGRATIONS_DIR, file), 'utf8').startsWith('-- 클라우드 적용 필요'), file).toBe(true);
    }
  });

  it('0210/0211 — maker_work_uploads presign lease ledger: id/mime/bytes constraints, idempotent, server-only', async () => {
    const db = await freshDb();
    const user = '00000000-0000-4000-8000-000000000210';
    await db.query('insert into auth.users (id) values ($1)', [user]);
    await db.query(`insert into profiles (id, email, locale) values ($1, 'upl@twings.test', 'ko')`, [user]);

    const validId = `upl_${'a'.repeat(32)}`;
    await db.query(
      `insert into maker_work_uploads (upload_id, user_id, storage_key, mime, bytes, expires_at)
       values ($1, $2, $3, 'video/mp4', 1048576, now() + interval '5 minutes')`,
      [validId, user, `${user}/${validId}.mp4`],
    );
    await expect(
      db.query(
        `insert into maker_work_uploads (upload_id, user_id, storage_key, mime, bytes, expires_at)
         values ($1, $2, $3, 'video/mp4', 1024, now() + interval '5 minutes')`,
        [`wrk_${'b'.repeat(32)}`, user, `${user}/bad1.mp4`],
      ),
    ).rejects.toThrow();
    await expect(
      db.query(
        `insert into maker_work_uploads (upload_id, user_id, storage_key, mime, bytes, expires_at)
         values ($1, $2, $3, 'text/plain', 1024, now() + interval '5 minutes')`,
        [`upl_${'c'.repeat(32)}`, user, `${user}/bad2.txt`],
      ),
    ).rejects.toThrow();
    await expect(
      db.query(
        `insert into maker_work_uploads (upload_id, user_id, storage_key, mime, bytes, expires_at)
         values ($1, $2, $3, 'video/mp4', 209715201, now() + interval '5 minutes')`,
        [`upl_${'d'.repeat(32)}`, user, `${user}/upl_${'d'.repeat(32)}.mp4`],
      ),
    ).rejects.toThrow();
    const audioId = `upl_${'1'.repeat(32)}`;
    await db.query(
      `insert into maker_work_uploads (upload_id, user_id, storage_key, mime, bytes, expires_at)
       values ($1, $2, $3, 'audio/mpeg', 209715200, now() + interval '5 minutes')`,
      [audioId, user, `${user}/${audioId}.mp3`],
    );
    await expect(
      db.query(
        `insert into maker_work_uploads (upload_id, user_id, storage_key, mime, bytes, expires_at)
         values ($1, $2, $3, 'video/mp4', 1024, now() + interval '5 minutes')`,
        [`upl_${'e'.repeat(32)}`, user, `${user}/wrk_${'e'.repeat(32)}.mp4`],
      ),
    ).rejects.toThrow();
    await expect(
      db.query(
        `insert into maker_work_uploads (upload_id, user_id, storage_key, mime, bytes, expires_at)
         values ($1, $2, $3, 'video/mp4', 1024, now() + interval '5 minutes')`,
        [`upl_${'f'.repeat(32)}`, user, `00000000-0000-4000-8000-000000009999/upl_${'f'.repeat(32)}.mp4`],
      ),
    ).rejects.toThrow();

    await db.exec(readFileSync(join(MIGRATIONS_DIR, '0210_core_maker_work_uploads.sql'), 'utf8'));
    await db.exec(readFileSync(join(MIGRATIONS_DIR, '0246_core_format_av_200mb.sql'), 'utf8'));
    expect((await db.query<{ n: number }>('select count(*)::int as n from maker_work_uploads')).rows[0]!.n).toBe(2);
    await db.close();

    const glue = readFileSync(join(MIGRATIONS_DIR, '0211_glue_maker_work_uploads.sql'), 'utf8');
    expect(glue).toContain("'maker_work_uploads'");
    expect(glue).toContain('enable row level security');
    expect(glue).toContain('force row level security');
    expect(glue).toContain('revoke all on public.%I from public, anon, authenticated');
    expect(glue).not.toMatch(/create\s+policy/i);
    for (const file of ['0210_core_maker_work_uploads.sql', '0211_glue_maker_work_uploads.sql', '0246_core_format_av_200mb.sql']) {
      expect(readFileSync(join(MIGRATIONS_DIR, file), 'utf8').startsWith('-- 클라우드 적용 필요'), file).toBe(true);
    }
  });

  it('0214/0215 — studio fixed reference assets schema, constraints, idempotency, and deny-all glue', async () => {
    const db = await freshDb();
    const { rows: tbls } = await db.query<{ table_name: string }>(
      `select table_name from information_schema.tables
        where table_schema = 'public' and table_name in ('studio_reference_assets','prompt_item_references','render_job_references')
        order by table_name`,
    );
    expect(tbls.map((r) => r.table_name)).toEqual([
      'prompt_item_references',
      'render_job_references',
      'studio_reference_assets',
    ]);

    const id = `ast_${'a'.repeat(32)}`;
    const folder = '11111111-1111-4111-8111-111111111111';
    const sha = 'b'.repeat(64);
    await db.query(
      `insert into studio_reference_assets (id, kind, role, label, storage_key, mime, bytes, sha256, duration_seconds, reusable)
       values ($1, 'video', 'motion', 'Dance motion clip', $2, 'video/mp4', 102400, $3, 8.50, true)`,
      [id, `${folder}/${id}.mp4`, sha],
    );
    await expect(
      db.query(
        `insert into studio_reference_assets (id, kind, role, label, storage_key, mime, bytes, sha256)
         values ('bad_id', 'image', 'product', 'x', $1, 'image/jpeg', 100, $2)`,
        [`${folder}/ast_${'c'.repeat(32)}.jpg`, sha],
      ),
    ).rejects.toThrow();
    // 0222 widened `duration_seconds` cap from 60 to 120 seconds.
    await expect(
      db.query(
        `insert into studio_reference_assets (id, kind, role, label, storage_key, mime, bytes, sha256, duration_seconds)
         values ($1, 'video', 'motion', 'Too long', $2, 'video/mp4', 100, $3, 121.0)`,
        [`ast_${'d'.repeat(32)}`, `${folder}/ast_${'d'.repeat(32)}.mp4`, sha],
      ),
    ).rejects.toThrow();

    await db.exec(readFileSync(join(MIGRATIONS_DIR, '0214_core_studio_references.sql'), 'utf8'));
    expect((await db.query<{ n: number }>('select count(*)::int as n from studio_reference_assets')).rows[0]!.n).toBe(1);
    await db.close();

    const glue = readFileSync(join(MIGRATIONS_DIR, '0215_glue_studio_references.sql'), 'utf8');
    for (const table of ['studio_reference_assets', 'prompt_item_references', 'render_job_references']) {
      expect(glue).toContain(`'${table}'`);
    }
    expect(glue).toContain('enable row level security');
    expect(glue).toContain('force row level security');
    expect(glue).toContain('revoke all on public.%I from public, anon, authenticated');
    expect(glue).not.toMatch(/create\s+policy/i);
    for (const file of ['0214_core_studio_references.sql', '0215_glue_studio_references.sql']) {
      expect(readFileSync(join(MIGRATIONS_DIR, file), 'utf8').startsWith('-- 클라우드 적용 필요'), file).toBe(true);
    }
  });

  it('0216/0217 — admin MCP tokens, logo asset role, template post_process_spec, and render_job_post_processes', async () => {
    const db = await freshDb();
    const { rows: tbls } = await db.query<{ table_name: string }>(
      `select table_name from information_schema.tables
        where table_schema = 'public' and table_name in ('admin_mcp_tokens','render_job_post_processes')
        order by table_name`,
    );
    expect(tbls.map((r) => r.table_name)).toEqual(['admin_mcp_tokens', 'render_job_post_processes']);

    const { rows: colRows } = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns
        where table_schema = 'public' and table_name = 'prompt_items' and column_name = 'post_process_spec'`,
    );
    expect(colRows.map((r) => r.column_name)).toEqual(['post_process_spec']);

    const userId = '11111111-1111-4111-8111-111111111111';
    await db.query(`insert into auth.users (id) values ($1) on conflict do nothing`, [userId]);
    await db.query(
      `insert into profiles (id, email, plan, is_admin) values ($1, 'admin@example.com', 'pro', true) on conflict do nothing`,
      [userId],
    );
    await db.query(
      `insert into admin_mcp_tokens (user_id, client_id, label, token_prefix, token_hash)
       values ($1, 'claude', 'Dana Mac', 'twadm_01234567', $2)`,
      [userId, 'a'.repeat(64)],
    );
    await expect(
      db.query(
        `insert into admin_mcp_tokens (user_id, client_id, label, token_prefix, token_hash)
         values ($1, 'claude', 'Bad prefix', 'bad_01234567', $2)`,
        [userId, 'b'.repeat(64)],
      ),
    ).rejects.toThrow();

    const logoId = `ast_${'e'.repeat(32)}`;
    await db.query(
      `insert into studio_reference_assets (id, kind, role, label, storage_key, mime, bytes, sha256, reusable)
       values ($1, 'image', 'logo', 'Brand Logo PNG', $2, 'image/png', 4096, $3, true)`,
      [logoId, `${userId}/${logoId}.png`, 'c'.repeat(64)],
    );

    const promptId = '22222222-2222-4222-8222-222222222222';
    await expect(
      db.query(
        `insert into prompt_items (id, slug, source, status, title, prompt_text, text_visibility, medium, post_process_spec)
         values ($1, 'bad-spec', 'yagi', 'pending', 'Bad', 'prompt text ok', 'pro', 'video', '"not-an-object"'::jsonb)`,
        [promptId],
      ),
    ).rejects.toThrow();

    await db.exec(readFileSync(join(MIGRATIONS_DIR, '0216_core_admin_mcp_and_post_process.sql'), 'utf8'));
    expect((await db.query<{ n: number }>('select count(*)::int as n from admin_mcp_tokens')).rows[0]!.n).toBe(1);
    await db.close();

    const glue = readFileSync(join(MIGRATIONS_DIR, '0217_glue_admin_mcp_and_post_process.sql'), 'utf8');
    for (const table of ['admin_mcp_tokens', 'render_job_post_processes']) {
      expect(glue).toContain(`'${table}'`);
    }
    expect(glue).toContain('enable row level security');
    expect(glue).toContain('force row level security');
    expect(glue).toContain('revoke all on public.%I from public, anon, authenticated');
    expect(glue).not.toMatch(/create\s+policy/i);
    for (const file of ['0216_core_admin_mcp_and_post_process.sql', '0217_glue_admin_mcp_and_post_process.sql']) {
      expect(readFileSync(join(MIGRATIONS_DIR, file), 'utf8').startsWith('-- 클라우드 적용 필요'), file).toBe(true);
    }
  });

  it('0222/0223 — expanded studio reference caps (24 refs, 50 MB AV, 120s audio) & idempotent deny-all glue', async () => {
    const db = await freshDb();
    const audioId = `ast_${'f'.repeat(32)}`;
    const promptId = '33333333-3333-4333-8333-333333333333';
    await db.query(
      `insert into studio_reference_assets (id, kind, role, label, storage_key, mime, bytes, sha256, duration_seconds, reusable)
       values ($1, 'audio', 'audio', 'Long BGM Track', $2, 'audio/mpeg', 52428800, $3, 120, true)`,
      [audioId, `11111111-1111-4111-8111-111111111111/${audioId}.mp3`, 'd'.repeat(64)],
    );
    await expect(
      db.query(
        `insert into studio_reference_assets (id, kind, role, label, storage_key, mime, bytes, sha256, duration_seconds, reusable)
         values ($1, 'audio', 'audio', 'Over 120s BGM', $2, 'audio/mpeg', 1024, $3, 121, true)`,
        [`ast_${'e'.repeat(32)}`, `11111111-1111-4111-8111-111111111111/ast_${'e'.repeat(32)}.mp3`, 'e'.repeat(64)],
      ),
    ).rejects.toThrow();
    await expect(
      db.query(
        `insert into studio_reference_assets (id, kind, role, label, storage_key, mime, bytes, sha256, reusable)
         values ($1, 'video', 'motion', 'Over 50MB Clip', $2, 'video/mp4', 52428801, $3, true)`,
        [`ast_${'0'.repeat(32)}`, `11111111-1111-4111-8111-111111111111/ast_${'0'.repeat(32)}.mp4`, '0'.repeat(64)],
      ),
    ).rejects.toThrow();
    await db.query(
      `insert into prompt_items (id, slug, source, status, models, title, prompt_text, text_visibility, medium)
       values ($1, 'cap-24-check', 'yagi', 'pending', array['seedance-2.5'], 'Cap 24', 'prompt text ok', 'pro', 'video')`,
      [promptId],
    );
    await db.query(
      `insert into prompt_item_references (prompt_id, asset_id, position, slot_key, mode)
       values ($1, $2, 24, '@Audio1', 'reference')`,
      [promptId, audioId],
    );
    await expect(
      db.query(
        `insert into prompt_item_references (prompt_id, asset_id, position, slot_key, mode)
         values ($1, $2, 25, '@Audio2', 'reference')`,
        [promptId, audioId],
      ),
    ).rejects.toThrow();

    await db.exec(readFileSync(join(MIGRATIONS_DIR, '0222_core_admin_template_studio_v2.sql'), 'utf8'));
    await db.close();

    const glue = readFileSync(join(MIGRATIONS_DIR, '0223_glue_admin_template_studio_v2.sql'), 'utf8');
    for (const table of ['studio_reference_assets', 'prompt_item_references', 'render_job_references']) {
      expect(glue).toContain(`'${table}'`);
    }
    expect(glue).toContain('enable row level security');
    expect(glue).toContain('force row level security');
    expect(glue).toContain('revoke all on public.%I from public, anon, authenticated');
    expect(glue).not.toMatch(/create\s+policy/i);
    for (const file of ['0222_core_admin_template_studio_v2.sql', '0223_glue_admin_template_studio_v2.sql']) {
      expect(readFileSync(join(MIGRATIONS_DIR, file), 'utf8').startsWith('-- 클라우드 적용 필요'), file).toBe(true);
    }
  });

  it('0226/0227/0228 — 4-tier plans, the Starter acknowledgement, the provider shape, quote columns and three server-only tables', async () => {
    const db = await freshDb();
    const user = '44444444-4444-4444-8444-444444444444';
    await db.query('insert into auth.users(id) values($1)', [user]);
    await db.query('insert into profiles(id) values($1) on conflict do nothing', [user]);
    const insertSubscription = (plan: string, extra: Record<string, unknown> = {}) => {
      const row: Record<string, unknown> = {
        id: crypto.randomUUID(), user_id: user, environment: 'test', plan_id: plan, plan_version: 'v', amount_krw: 4900,
        monthly_units: 430, consent_version: 'c', consent_at: new Date(), locale: 'ko', customer_key: crypto.randomUUID(),
        expires_at: new Date(Date.now() + 60_000), status: 'ended', ...extra,
      };
      const keys = Object.keys(row);
      return db.query(`insert into creator_subscriptions(${keys.join(',')}) values(${keys.map((_, i) => `$${i + 1}`).join(',')})`, keys.map((key) => row[key]) as never[]);
    };

    // 0226: the four plans (and the legacy `premium`) are accepted, an unknown plan is not.
    for (const plan of ['creator', 'pro', 'ultra', 'premium']) await insertSubscription(plan);
    await expect(insertSubscription('enterprise')).rejects.toThrow();
    // 0227: a card-paid Starter row needs the image-only acknowledgement; an App Store row does not.
    await expect(insertSubscription('starter')).rejects.toThrow(/creator_subscriptions_starter_ack/);
    await insertSubscription('starter', { image_only_ack_at: new Date(), image_only_ack_version: 'c' });
    await insertSubscription('starter', { provider: 'apple', store_original_transaction_id: 'otx-1' });
    // The provider shape: a card row carries no store chain; an App Store row carries one and no billing key.
    await expect(insertSubscription('creator', { provider: 'paypal' })).rejects.toThrow();
    await expect(insertSubscription('creator', { store_original_transaction_id: 'otx-2' })).rejects.toThrow(/creator_subscriptions_provider_shape/);
    await expect(insertSubscription('creator', { provider: 'apple' })).rejects.toThrow(/creator_subscriptions_provider_shape/);
    await expect(insertSubscription('creator', { provider: 'apple', store_original_transaction_id: 'otx-3', billing_key_ciphertext: 'x' })).rejects.toThrow(/creator_subscriptions_provider_shape/);
    const { rows: defaults } = await db.query<{ provider: string }>(`select provider from creator_subscriptions where plan_id='creator' limit 1`);
    expect(defaults[0]?.provider).toBe('toss');
    // One open App Store chain per environment.
    await insertSubscription('creator', { provider: 'apple', store_original_transaction_id: 'otx-open', status: 'active', user_id: user });
    const second = '55555555-5555-4555-8555-555555555555';
    await db.query('insert into auth.users(id) values($1)', [second]);
    await db.query('insert into profiles(id) values($1) on conflict do nothing', [second]);
    await expect(insertSubscription('creator', { provider: 'apple', store_original_transaction_id: 'otx-open', status: 'active', user_id: second })).rejects.toThrow();

    const { rows: columns } = await db.query<{ table_name: string; column_name: string }>(
      `select table_name, column_name from information_schema.columns where table_schema='public'
        and ((table_name='creator_subscription_renders' and column_name in ('quoted_credits','quoted_provider_usd','quote_basis'))
          or (table_name='creator_subscription_periods' and column_name='store_transaction_id'))
        order by table_name, column_name`,
    );
    expect(columns.map((c) => `${c.table_name}.${c.column_name}`)).toEqual([
      'creator_subscription_periods.store_transaction_id',
      'creator_subscription_renders.quote_basis',
      'creator_subscription_renders.quoted_credits',
      'creator_subscription_renders.quoted_provider_usd',
    ]);
    const { rows: checks } = await db.query<{ conname: string }>(
      `select conname from pg_constraint where conrelid='public.creator_subscription_renders'::regclass and conname like 'creator_subscription_renders_quot%' order by conname`,
    );
    expect(checks.map((c) => c.conname)).toEqual([
      'creator_subscription_renders_quote_basis_check',
      'creator_subscription_renders_quoted_credits_check',
      'creator_subscription_renders_quoted_usd_check',
    ]);

    // The three new tables: row security on and forced by the core file alone, and the shape checks hold.
    const { rows: secured } = await db.query<{ relname: string; on: boolean; forced: boolean }>(
      `select relname, relrowsecurity as on, relforcerowsecurity as forced from pg_class
        where relnamespace='public'::regnamespace and relname in ('creator_subscription_plan_changes','store_subscription_transactions','store_server_notifications') order by relname`,
    );
    expect(secured).toEqual([
      { relname: 'creator_subscription_plan_changes', on: true, forced: true },
      { relname: 'store_server_notifications', on: true, forced: true },
      { relname: 'store_subscription_transactions', on: true, forced: true },
    ]);
    await expect(db.query(
      `insert into store_subscription_transactions(store,environment,transaction_id,original_transaction_id,product_id,plan_id,purchase_at,expires_at,status,signed_at)
       values('apple','test','t1','o1','p','creator',now(),now() - interval '1 day','applied',now())`,
    )).rejects.toThrow();
    await db.query(
      `insert into store_subscription_transactions(store,environment,transaction_id,original_transaction_id,product_id,plan_id,purchase_at,expires_at,status,signed_at)
       values('apple','test','t1','o1','p','creator',now(),now() + interval '1 month','applied',now())`,
    );
    await expect(db.query(
      `insert into store_subscription_transactions(store,environment,transaction_id,original_transaction_id,product_id,plan_id,purchase_at,expires_at,status,signed_at)
       values('apple','test','t1','o1','p','creator',now(),now() + interval '1 month','applied',now())`,
    )).rejects.toThrow();
    await expect(db.query(
      `insert into store_server_notifications(notification_uuid,store,notification_type,signed_at,payload_sha256) values('n1','apple','TEST',now(),'not-a-hash')`,
    )).rejects.toThrow();
    await db.query(
      `insert into store_server_notifications(notification_uuid,store,notification_type,signed_at,payload_sha256) values('n1','apple','TEST',now(),$1)`,
      ['a'.repeat(64)],
    );

    // Twice is safe.
    await db.exec(readFileSync(join(MIGRATIONS_DIR, '0226_core_creator_subscriptions_4tier.sql'), 'utf8'));
    await db.exec(readFileSync(join(MIGRATIONS_DIR, '0227_core_subscription_upgrade_store_iap.sql'), 'utf8'));
    await db.close();

    const glue = readFileSync(join(MIGRATIONS_DIR, '0228_glue_subscription_upgrade_store_iap.sql'), 'utf8');
    for (const table of ['creator_subscription_plan_changes', 'store_subscription_transactions', 'store_server_notifications']) {
      expect(glue).toContain(`'${table}'`);
    }
    expect(glue).toContain('enable row level security');
    expect(glue).toContain('force row level security');
    expect(glue).toContain('revoke all on public.%I from public, anon, authenticated');
    expect(glue).toContain('to service_role');
    expect(glue).not.toMatch(/create\s+policy/i);
    for (const file of ['0226_core_creator_subscriptions_4tier.sql', '0227_core_subscription_upgrade_store_iap.sql', '0228_glue_subscription_upgrade_store_iap.sql']) {
      expect(readFileSync(join(MIGRATIONS_DIR, file), 'utf8').startsWith('-- 클라우드 적용 필요'), file).toBe(true);
    }
  });

  it('forces deny-all RLS on EVERY table in the glue migration (§6 security posture)', async () => {
    const db = await freshDb();
    const { rows } = await db.query<{ table_name: string }>(
      `select table_name from information_schema.tables
        where table_schema = 'public' and table_type = 'BASE TABLE'`,
    );
    await db.close();

    /**
     * Every `*_glue_*` file, concatenated.
     *
     * M6 added `prompt_items` in `0102_glue_prompts_rls.sql` rather than editing `0100` — migrations
     * are append-only. The PROPERTY under test is unchanged and is what matters: every table in the
     * database is named by the deny-all posture somewhere, and no file anywhere creates a policy.
     */
    const glue = glueMigrationFiles()
      .map((file) => readFileSync(join(MIGRATIONS_DIR, file), 'utf8'))
      .join('\n');
    for (const { table_name } of rows) {
      expect(glue, `RLS coverage for ${table_name}`).toContain(`'${table_name}'`);
    }
    expect(glue).toContain('enable row level security');
    expect(glue).toContain('force  row level security');
    expect(glue).toContain('revoke all on public.%I from anon, authenticated');

    /**
     * M9 review, finding 7 — name the §14 tables explicitly rather than relying on the loop above.
     *
     * The loop asserts coverage for whatever tables the migrations happen to create, which is the
     * right general property but would go quiet if a table were dropped from BOTH the schema and
     * the posture at once. `contest_entries` is the second table a non-admin can cause rows to
     * appear in and the first that stores a personal link, so its deny-all is spelled out here and
     * probed for real against the cloud in `npm run cloud:smoke`.
     */
    const contests = readFileSync(join(MIGRATIONS_DIR, '0104_glue_contests_rls.sql'), 'utf8');
    for (const table of ['contests', 'contest_entries', 'contest_entry_writes']) {
      expect(contests, `0104 covers ${table}`).toContain(`'${table}'`);
    }
    expect(contests).toContain('enable row level security');
    expect(contests).toContain('force  row level security');
    expect(contests).toContain('revoke all on public.%I from anon, authenticated');
    expect(contests).not.toMatch(/create\s+policy/i);

    /**
     * M10 §15.2 — same explicitness for the cookies tables. `cookie_ledger` records what every
     * account spent and on which prompt, and `prompt_unlocks` is a per-person reading history;
     * both are exactly the kind of row PostgREST must never hand to a browser key. Probed for
     * real against the cloud in `npm run cloud:smoke`.
     */
    const cookies = readFileSync(join(MIGRATIONS_DIR, '0105_glue_cookies_rls.sql'), 'utf8');
    for (const table of ['prompt_unlocks', 'cookie_ledger', 'cookie_purchase_events']) {
      expect(cookies, `0105 covers ${table}`).toContain(`'${table}'`);
    }
    expect(cookies).toContain('enable row level security');
    expect(cookies).toContain('force  row level security');
    expect(cookies).toContain('revoke all on public.%I from anon, authenticated');
    expect(cookies).not.toMatch(/create\s+policy/i);
    // no policies anywhere — deny-all means the absence of policies, not a permissive one
    expect(glue).not.toMatch(/create\s+policy/i);
    for (const file of [...coreMigrationFiles(), ...glueMigrationFiles()]) {
      expect(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'), file).not.toMatch(/create\s+policy/i);
    }
  });

  /**
   * M10 §15.2 — the 0103 lesson as a standing rule: a new `public` function is a new PostgREST
   * `/rpc` surface handed to anon/authenticated by Supabase's default privileges. The cookies
   * migration therefore creates NONE — every wallet decision lives in `lib/cookies/repo.ts`
   * inside `transaction()`, which is also what makes it testable here.
   */
  it('adds the cookie schema without creating a single SQL function', () => {
    const migration = readFileSync(join(MIGRATIONS_DIR, '0008_core_cookies.sql'), 'utf8');
    expect(migration).not.toMatch(/create\s+(or\s+replace\s+)?function/i);
    expect(migration).toContain('cookie_balance');
    expect(migration).toContain('cookies_granted_at');
  });

  it('exposes the publish RPCs to service_role only', () => {
    const glue = readFileSync(join(MIGRATIONS_DIR, '0100_glue_rls.sql'), 'utf8');
    expect(glue).toContain('revoke execute on function prepare_publish(uuid)              from public');
    expect(glue).toContain('revoke execute on function publish_revision(uuid, uuid, text) from public');
    expect(glue).toContain('grant execute on function prepare_publish(uuid)              to service_role');
    expect(glue).toContain('grant execute on function publish_revision(uuid, uuid, text) to service_role');
    expect(glue).toContain('alter role publisher with bypassrls');
  });

  it('0249/0250 — identity_pets permanent pet vault & snapshot columns: constraints, idempotency, deny-all glue', async () => {
    const db = await freshDb();
    const user = '00000000-0000-4000-8000-000000000249';
    const pet1 = '10000000-0000-4000-8000-000000000249';
    const pet2 = '20000000-0000-4000-8000-000000000249';
    await db.query('insert into auth.users (id) values ($1)', [user]);
    await db.query(`insert into profiles (id, email, locale) values ($1, 'pet@twings.test', 'ko')`, [user]);

    await db.query(
      `insert into identity_pets (id, user_id, input_key, sha256, width, height, name, gender, photo_check, photo_checked_at, is_default)
       values ($1, $2, $3, $4, 512, 512, '보리', 'female', '{"ok":true}'::jsonb, now(), true)`,
      [pet1, user, `${pet1}/pet.png`, 'a'.repeat(64)],
    );
    // Reject invalid gender, blank name, second active default, and mismatched photo_check pair.
    await expect(
      db.query(
        `insert into identity_pets (id, user_id, input_key, sha256, width, height, name, gender)
         values ($1, $2, $3, $4, 512, 512, '보리', 'other')`,
        [pet2, user, `${pet2}/pet.png`, 'b'.repeat(64)],
      ),
    ).rejects.toThrow();
    await expect(
      db.query(
        `insert into identity_pets (id, user_id, input_key, sha256, width, height, name, gender)
         values ($1, $2, $3, $4, 512, 512, '   ', 'male')`,
        [pet2, user, `${pet2}/pet.png`, 'b'.repeat(64)],
      ),
    ).rejects.toThrow();
    await expect(
      db.query(
        `insert into identity_pets (id, user_id, input_key, sha256, width, height, name, gender, is_default)
         values ($1, $2, $3, $4, 512, 512, '몽실', 'male', true)`,
        [pet2, user, `${pet2}/pet.png`, 'b'.repeat(64)],
      ),
    ).rejects.toThrow();
    await expect(
      db.query(
        `insert into identity_pets (id, user_id, input_key, sha256, width, height, name, gender, photo_check)
         values ($1, $2, $3, $4, 512, 512, '몽실', 'male', '{"ok":true}'::jsonb)`,
        [pet2, user, `${pet2}/pet.png`, 'b'.repeat(64)],
      ),
    ).rejects.toThrow();

    // Snapshot columns exist on both billing_payments and render_jobs.
    const { rows: snapCols } = await db.query<{ table_name: string; column_name: string }>(
      `select table_name, column_name from information_schema.columns
        where table_schema = 'public'
          and table_name in ('billing_payments', 'render_jobs')
          and column_name in ('identity_pet_id', 'pet_name', 'pet_gender')
        order by table_name, column_name`,
    );
    expect(snapCols).toEqual([
      { table_name: 'billing_payments', column_name: 'identity_pet_id' },
      { table_name: 'billing_payments', column_name: 'pet_gender' },
      { table_name: 'billing_payments', column_name: 'pet_name' },
      { table_name: 'render_jobs', column_name: 'identity_pet_id' },
      { table_name: 'render_jobs', column_name: 'pet_gender' },
      { table_name: 'render_jobs', column_name: 'pet_name' },
    ]);

    // Safe to apply twice.
    await db.exec(readFileSync(join(MIGRATIONS_DIR, '0249_core_identity_pets.sql'), 'utf8'));
    expect((await db.query<{ n: number }>('select count(*)::int as n from identity_pets')).rows[0]!.n).toBe(1);
    await db.close();

    const glue = readFileSync(join(MIGRATIONS_DIR, '0250_glue_identity_pets.sql'), 'utf8');
    expect(glue).toContain("'identity_pets'");
    expect(glue).toContain('enable row level security');
    expect(glue).toContain('force row level security');
    expect(glue).toContain('revoke all on public.%I from public, anon, authenticated');
    expect(glue).not.toMatch(/create\s+policy/i);
    for (const file of ['0249_core_identity_pets.sql', '0250_glue_identity_pets.sql']) {
      expect(readFileSync(join(MIGRATIONS_DIR, file), 'utf8').startsWith('-- 클라우드 적용 필요'), file).toBe(true);
    }
  });

  it('0251/0252 — maker payout profiles, credit royalties, payout requests, phone OTP, country & brand campaign link', async () => {
    const db = await freshDb();
    const user = '11111111-1111-4111-8111-111111110251';
    const other = '11111111-1111-4111-8111-111111110252';
    await db.query(`insert into auth.users (id) values ($1), ($2)`, [user, other]);
    await db.query(`insert into profiles (id, country_code, phone_e164_masked, phone_sha256, phone_verified_at) values ($1, 'KR', '+82-10-****-1234', $2, now())`, [user, 'a'.repeat(64)]);
    // Migration 0253 relaxes 1:1 phone_sha256 uniqueness so AI influencer studios may verify up to 5 accounts per phone,
    // while adding global_identity_verified_at and extra_sns_urls.
    await db.query(
      `insert into profiles (id, country_code, phone_sha256, global_identity_verified_at, extra_sns_urls)
       values ($1, 'US', $2, now(), array['https://instagram.com/ai_persona_b'])`,
      [other, 'a'.repeat(64)],
    );

    // Payout profile + payout request constraints.
    await db.query(
      `insert into platform_payout_profiles (creator_id, tax_type, country_code, legal_name, bank_name, account_number_masked, account_number_enc)
       values ($1, 'kr_individual_3_3', 'KR', '홍길동', '카카오뱅크', '******1234', 'v1:enc')`,
      [user],
    );
    await db.query(
      `insert into platform_payout_requests (creator_id, kind, tax_type, gross_krw, withholding_tax_krw, net_payout_krw, destination_summary)
       values ($1, 'cash', 'kr_individual_3_3', 50000, 1650, 48350, '카카오뱅크 ******1234')`,
      [user],
    );
    // Safe to apply 0253 twice.
    await db.exec(readFileSync(join(MIGRATIONS_DIR, '0253_core_creator_trust_v2.sql'), 'utf8'));
    expect((await db.query<{ n: number }>('select count(*)::int as n from platform_payout_requests')).rows[0]!.n).toBe(1);
    await db.close();

    const glue = readFileSync(join(MIGRATIONS_DIR, '0252_glue_launch_ops.sql'), 'utf8');
    const glue254 = readFileSync(join(MIGRATIONS_DIR, '0254_glue_creator_trust_v2.sql'), 'utf8');
    for (const table of ['platform_payout_profiles', 'platform_payout_requests', 'platform_credit_royalties', 'phone_verification_challenges']) {
      expect(glue).toContain(`'${table}'`);
    }
    expect(glue).toContain('enable row level security');
    expect(glue).toContain('force row level security');
    expect(glue).not.toMatch(/create\s+policy/i);
    expect(glue254).toContain('enable row level security');
    expect(glue254).toContain('force row level security');
    expect(glue254).not.toMatch(/create\s+policy/i);
    for (const file of ['0251_core_launch_ops.sql', '0252_glue_launch_ops.sql', '0253_core_creator_trust_v2.sql', '0254_glue_creator_trust_v2.sql']) {
      expect(readFileSync(join(MIGRATIONS_DIR, file), 'utf8').startsWith('-- 클라우드 적용 필요'), file).toBe(true);
    }
  });

  it('registers the immutability constraint triggers', async () => {
    const db = await freshDb();
    const { rows } = await db.query<{ tgname: string }>(
      `select tgname from pg_trigger where not tgisinternal and tgname like 'trg_guard_%' order by tgname`,
    );
    expect(rows.map((r) => r.tgname)).toEqual([
      'trg_guard_blocks',
      'trg_guard_playbook_revisions',
      'trg_guard_playbooks',
      'trg_guard_publish_assets',
      'trg_guard_steps',
    ]);
    await db.close();
  });
});
