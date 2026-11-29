import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID, createHash } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import type { SqlRunner } from '@/lib/db/sql-runner';
import type { Viewer } from '@/lib/auth/identity';
import { freshDb, runner } from '@/tests/helpers/pglite';
import { seedProfile } from '@/tests/helpers/billing';
import { readMigration } from '@/lib/db/migrations';
import { normalizeBrandPostUrl, BrandCriteriaSchema } from '@/lib/brands/workspace/schemas';
import { createBrandOrganization, createBrandInvitation, acceptBrandInvitation, loadBrandMembers, revokeBrandMember,
  createBrandProject, sendBrandMessage, loadBrandProject, reserveBrandAttachment, completeBrandAttachment, loadBrandAttachmentAccess,
} from '@/lib/brands/workspace/service';

const A = 'f0000000-0000-4000-8000-000000000001', B = 'f0000000-0000-4000-8000-000000000002';
const a: Viewer = { userId: A, email: 'owner@example.com', tier: 'free', isAdmin: false, locale: 'ko' };
const b: Viewer = { ...a, userId: B, email: 'member@example.com' };
describe('brand invitations, attachment bytes and database boundary', () => {
  let db: PGlite, sql: SqlRunner, orgId: string;
  beforeEach(async () => {
    db = await freshDb(); sql = runner(db);
    await seedProfile(sql, { id: A, email: a.email! }); await seedProfile(sql, { id: B, email: b.email! });
    const org = await createBrandOrganization({ sql }, a, { name: 'Owner organization', requestId: randomUUID() });
    if (!org.ok) throw Error(org.code); orgId = org.id;
  });
  afterEach(async () => db?.close());
  const invite = async (role: 'editor' | 'viewer' = 'editor') => {
    const result = await createBrandInvitation({ sql }, a, { organizationId: orgId, email: b.email, role, requestId: randomUUID() });
    if (!result.ok) throw Error(result.code); return result;
  };
  const createProject = async () => {
    const p = await createBrandProject({ sql }, a, { organizationId: orgId, requestId: randomUUID(), title: 'Project test', objective: 'Measure the launch', audience: '', budgetKrw: null, productionMode: 'creator' });
    if (!p.ok) throw Error(p.code); return p.id;
  };
  it('stores invite hashes only and requires both verified session and matching profile email', async () => {
    const i = await invite();
    expect(JSON.stringify((await sql.query('select * from brand_invites')).rows)).not.toContain(i.token);
    expect((await sql.query('select token_hash from brand_invites')).rows[0]?.token_hash).toBe(createHash('sha256').update(i.token).digest('hex'));
    expect(await acceptBrandInvitation({ sql }, b, { token: i.token })).toMatchObject({ ok: false, code: 'forbidden' });
    expect(await acceptBrandInvitation({ sql, verifiedEmail: 'someone@example.com' }, b, { token: i.token })).toMatchObject({ ok: false });
    expect(await acceptBrandInvitation({ sql, verifiedEmail: b.email! }, b, { token: i.token })).toEqual({ ok: true, organizationId: orgId });
    expect(await acceptBrandInvitation({ sql, verifiedEmail: b.email! }, b, { token: i.token })).toEqual({ ok: true, organizationId: orgId });
    await revokeBrandMember({ sql }, a, { organizationId: orgId, userId: B });
    expect(await acceptBrandInvitation({ sql, verifiedEmail: b.email! }, b, { token: i.token })).toMatchObject({ ok: false, code: 'not_found' });
  });
  it('rejects expired invitations, invite escalation and nonowner member lists', async () => {
    const i = await invite('viewer');
    await sql.query("update brand_invites set created_at=now()-interval '8 days',expires_at=now()-interval '1 day' where id=$1", [i.id]);
    expect(await acceptBrandInvitation({ sql, verifiedEmail: b.email! }, b, { token: i.token })).toMatchObject({ ok: false, code: 'not_found' });
    expect(await createBrandInvitation({ sql }, a, { organizationId: orgId, email: b.email, role: 'owner', requestId: randomUUID() })).toMatchObject({ ok: false, code: 'invalid' });
    expect(await loadBrandMembers({ sql }, b, orgId)).toBeNull();
    const next = await invite('viewer'); await acceptBrandInvitation({ sql, verifiedEmail: b.email! }, b, { token: next.token });
    expect(await loadBrandMembers({ sql }, b, orgId)).toBeNull();
    const projectId = await createProject();
    expect(await loadBrandProject({ sql }, b, projectId)).not.toBeNull();
    expect(await sendBrandMessage({ sql }, b, { projectId, body: 'Not allowed', requestId: randomUUID() })).toMatchObject({ ok: false, code: 'forbidden' });
  });
  it('owner revocation takes effect immediately and the last owner cannot be removed', async () => {
    const i = await invite(); await acceptBrandInvitation({ sql, verifiedEmail: b.email! }, b, { token: i.token });
    const projectId = await createProject();
    expect((await loadBrandMembers({ sql }, a, orgId))?.members.find(m => m.userId === B)?.email).toBe(b.email);
    expect(await revokeBrandMember({ sql }, b, { organizationId: orgId, userId: A })).toMatchObject({ ok: false, code: 'forbidden' });
    expect(await revokeBrandMember({ sql }, a, { organizationId: orgId, userId: A })).toMatchObject({ ok: false, code: 'forbidden' });
    expect(await revokeBrandMember({ sql }, a, { organizationId: orgId, userId: B })).toMatchObject({ ok: true });
    expect(await loadBrandProject({ sql }, b, projectId)).toBeNull();
  });
  it('does not expose pending files and verifies real MIME/size before marking ready', async () => {
    const projectId = await createProject();
    const input = { projectId, requestId: randomUUID(), name: 'brief.pdf', mime: 'application/pdf', sizeBytes: 8 };
    const file = await reserveBrandAttachment({ sql }, a, input); if (!file.ok) throw Error(file.code);
    expect(await loadBrandAttachmentAccess({ sql }, a, file.id)).toBeNull();
    expect(await completeBrandAttachment({ sql, storage: { read: async () => Buffer.from('notapdf!') } }, a, file.id)).toMatchObject({ ok: false, code: 'invalid' });
    expect(await completeBrandAttachment({ sql, storage: { read: async () => Buffer.from('%PDF-1.7 too long') } }, a, file.id)).toMatchObject({ ok: false, code: 'invalid' });
    expect(await completeBrandAttachment({ sql, storage: { read: async () => Buffer.from('%PDF-1.7') } }, a, file.id)).toMatchObject({ ok: true });
    expect(await reserveBrandAttachment({ sql }, a, input)).toMatchObject({ ok: false, code: 'conflict' });
    expect(await reserveBrandAttachment({ sql }, a, { ...input, requestId: randomUUID(), mime: 'video/mp4', sizeBytes: 50_000_001 })).toMatchObject({ ok: false, code: 'invalid' });
  });
  it('forces RLS and denies all direct browser table access while granting minimal server writes', async () => {
    await db.exec('create role anon; create role authenticated; create role service_role bypassrls; grant usage on schema public to anon,authenticated,service_role;');
    await db.exec(readMigration('0113_glue_brand_workspace.sql'));
    await db.exec(readMigration('0116_glue_brand_post_collection.sql'));
    await db.exec(readMigration('0117_glue_brand_managed_workspace.sql'));
    await db.exec(readMigration('0118_glue_brand_profile_support.sql'));
    await db.exec(readMigration('0119_glue_brand_production.sql'));
    await db.exec(readMigration('0121_glue_brand_organization_logo.sql'));
    await db.exec(readMigration('0146_glue_brand_shortlist.sql'));
    await db.exec(readMigration('0150_glue_brand_entitlements.sql'));
    await db.exec(readMigration('0151_glue_brand_identity.sql'));
    await db.exec(readMigration('0152_glue_brand_studio.sql'));
    await db.exec(readMigration('0154_glue_brand_studio_library.sql'));
    await db.exec(readMigration('0155_glue_brand_studio_review.sql'));
    await db.exec(readMigration('0156_glue_brand_room_messages.sql'));
    await db.exec(readMigration('0157_glue_brand_storyboards.sql'));
    await db.exec(readMigration('0158_glue_brand_room_review.sql'));
    await db.exec(readMigration('0161_glue_brand_storage_quotas.sql'));
    await db.exec(readMigration('0162_glue_brand_studio_projects_workflows_mcp.sql'));
    await db.exec(readMigration('0167_glue_brand_room_notices.sql'));
    await db.exec(readMigration('0170_glue_brand_room_guest_invites.sql'));
    await db.exec(readMigration('0171_glue_brand_studio_asset_role_source.sql'));
    await db.exec(readMigration('0177_glue_brand_billing.sql'));
    await db.exec(readMigration('0183_glue_brand_subscriptions.sql'));
    await db.exec(readMigration('0185_glue_brand_workspace_approval.sql'));
    await db.exec(readMigration('0197_glue_brand_news.sql'));
    await db.exec(readMigration('0201_glue_brand_send.sql'));
    await db.exec(readMigration('0203_glue_brand_send_invite.sql'));
    await db.exec(readMigration('0205_glue_brand_news_slots.sql'));
    await db.exec(readMigration('0213_glue_campaign_ops_v2.sql'));
    const tables =(await sql.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>("select relname,relrowsecurity,relforcerowsecurity from pg_class where relkind='r' and relname like 'brand_%' and relname not in ('brand_inquiries', 'brand_inquiry_deliveries') and relname not like 'brand_usage_%'")).rows; // Inquiry delivery and brand_usage_* have their own RLS tests.
    expect(tables.map(t=>t.relname)).toEqual(expect.arrayContaining(['brand_project_members','brand_contract_documents','brand_contract_sharing_events','brand_support_messages','brand_shortlist_candidates','brand_feature_policies','brand_feature_policy_events','brand_plan_assignments','brand_plan_events','brand_identities','brand_identity_events','brand_memory_events','brand_looks','brand_studio_assets','brand_studio_jobs','brand_studio_outputs','brand_studio_allowances','brand_studio_lanes','brand_studio_folders','brand_studio_folder_items','brand_studio_likes','brand_studio_reviews','brand_studio_review_comments','brand_room_messages','brand_room_reactions','brand_room_reads','brand_storage_quotas','brand_storage_quota_events','brand_studio_video_projects','brand_studio_workflows','brand_studio_playbooks','brand_studio_mcp_tokens','brand_room_notice_prefs','brand_room_notices','brand_plan_allowance_defaults','brand_plan_allowance_default_events','brand_discount_codes','brand_discounts','brand_discount_redemptions','brand_discount_code_attempts','brand_billing_profiles','brand_invoices','brand_invoice_events','brand_allowance_grants','brand_subscriptions','brand_subscription_events','brand_workspace_approvals','brand_announcements','brand_announcement_dismissals','brand_room_thread_reads','brand_room_pending_mentions','brand_template_passes','brand_template_contracts','brand_template_seat_usages','brand_meeting_bookings']));
    expect(tables.length).toBe(76); // + rooms (0082..0084) + storage quotas (0086/0161) + studio v5 projects/workflows/mcp (0087/0162) + room notices (0094/0167) + billing core (0176/0177) + brand subscriptions (0182/0183) + workspace approvals (0184/0185) + news slot (0196/0197) + 보내기 thread reads (0200/0201) + 초대하고 보내기 waiting lines (0202/0203) + campaign ops v2 (0212/0213)
    for (const table of tables) {
      expect(table.relrowsecurity && table.relforcerowsecurity).toBe(true);
      for (const role of ['anon', 'authenticated']) {
        expect((await sql.query<{ allowed: boolean }>('select has_table_privilege($1,$2,\'SELECT,INSERT,UPDATE,DELETE\') as allowed', [role, table.relname])).rows[0]?.allowed).toBe(false);
      }
    }
    expect((await sql.query<{ allowed: boolean }>("select has_table_privilege('service_role','brand_reports','UPDATE,DELETE') as allowed")).rows[0]?.allowed).toBe(false);
    for (const history of ['brand_post_measurements', 'brand_post_collection_batches', 'brand_organization_logos']) {
      expect((await sql.query<{ allowed: boolean }>('select has_table_privilege(\'service_role\',$1,\'UPDATE,DELETE\') as allowed', [history])).rows[0]?.allowed).toBe(false);
      expect((await sql.query<{ allowed: boolean }>('select has_table_privilege(\'service_role\',$1,\'SELECT\') and has_table_privilege(\'service_role\',$1,\'INSERT\') as allowed', [history])).rows[0]?.allowed).toBe(true);
    }
    // Room notices (0094/0167): the notice pass, the tick and the unsubscribe link write both tables on the server role.
    for (const notices of ['brand_room_notice_prefs', 'brand_room_notices']) {
      for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
        expect((await sql.query<{ allowed: boolean }>('select has_table_privilege(\'service_role\',$1,$2) as allowed', [notices, privilege])).rows[0]?.allowed, `${notices} ${privilege}`).toBe(true);
      }
    }
    // Room guest invitations (0097/0170): exactly the mail outcome and the accepting account's e-mail are
    // writable on the server role; the token and the scope never are.
    for (const [column, allowed] of [['mail_state', true], ['mail_sent_at', true], ['accepted_email', true], ['revoked_at', true], ['token_hash', false], ['email', false], ['project_id', false], ['can_comment', false], ['target_id', false]] as const) {
      expect((await sql.query<{ allowed: boolean }>("select has_column_privilege('service_role','brand_invites',$1,'UPDATE') as allowed", [column])).rows[0]?.allowed, column).toBe(allowed);
    }
    expect((await sql.query<{ allowed: boolean }>("select has_table_privilege('service_role','brand_invites','DELETE') as allowed")).rows[0]?.allowed).toBe(false);
    // The home's news slot (0196/0197 + 0204/0205): both tables are read and inserted on the server role; an announcement
    // is updated column by column (never its id, slot, author or creation time) and drafts may be deleted (0205); no
    // dismissal is ever changed or deleted.
    const allowedOn = async (table: string, privilege: string) =>
      (await sql.query<{ allowed: boolean }>('select has_table_privilege(\'service_role\',$1,$2) as allowed', [table, privilege])).rows[0]?.allowed;
    for (const news of ['brand_announcements', 'brand_announcement_dismissals']) {
      expect(await allowedOn(news, 'SELECT'), news).toBe(true);
      expect(await allowedOn(news, 'INSERT'), news).toBe(true);
    }
    expect(await allowedOn('brand_announcements', 'DELETE')).toBe(true);
    expect(await allowedOn('brand_announcement_dismissals', 'DELETE')).toBe(false);
    expect(await allowedOn('brand_announcement_dismissals', 'UPDATE')).toBe(false);
    for (const [column, allowed] of [['title_ko', true], ['status', true], ['audience', true], ['ended_at', true], ['id', false], ['slot', false], ['created_by', false], ['created_at', false]] as const) {
      expect((await sql.query<{ allowed: boolean }>("select has_column_privilege('service_role','brand_announcements',$1,'UPDATE') as allowed", [column])).rows[0]?.allowed, column).toBe(allowed);
    }
    // 보내기 (0200/0201): a thread read mark is read, written and moved forward on the server role, never deleted by it;
    // the conversation tables 0200 changed keep their 0156/0167 grants.
    expect(await allowedOn('brand_room_thread_reads', 'SELECT')).toBe(true);
    expect(await allowedOn('brand_room_thread_reads', 'INSERT')).toBe(true);
    expect(await allowedOn('brand_room_thread_reads', 'UPDATE')).toBe(true);
    expect(await allowedOn('brand_room_thread_reads', 'DELETE')).toBe(false);
    for (const table of ['brand_room_messages', 'brand_room_reads', 'brand_room_notices']) {
      for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) expect(await allowedOn(table, privilege), `${table} ${privilege}`).toBe(true);
    }
    // 초대하고 보내기 (0202/0203): a waiting line is written, read and deleted (at acceptance) on the server role, never updated;
    // its guard runs only as the table's trigger.
    expect(await allowedOn('brand_room_pending_mentions', 'SELECT')).toBe(true);
    expect(await allowedOn('brand_room_pending_mentions', 'INSERT')).toBe(true);
    expect(await allowedOn('brand_room_pending_mentions', 'DELETE')).toBe(true);
    expect(await allowedOn('brand_room_pending_mentions', 'UPDATE')).toBe(false);
    expect((await sql.query<{ allowed: boolean }>("select has_function_privilege('service_role','brand_room_pending_mentions_guard()','EXECUTE') as allowed")).rows[0]?.allowed).toBe(false);
    await db.exec('set role authenticated');
    await expect(sql.query('select * from brand_projects')).rejects.toThrow(/permission denied/i);
    await expect(sql.query('select * from brand_room_thread_reads')).rejects.toThrow(/permission denied/i);
    await expect(sql.query('select * from brand_room_pending_mentions')).rejects.toThrow(/permission denied/i);
    await expect(sql.query('select * from brand_invites')).rejects.toThrow(/permission denied/i);
    await expect(sql.query('select * from brand_room_notices')).rejects.toThrow(/permission denied/i);
    await db.exec('reset role');
  });
  it('validates campaign aspirations separately from measured results', () => {
    expect(BrandCriteriaSchema.safeParse({ minFollowers: 200, maxFollowers: 100 }).success).toBe(false);
    expect(BrandCriteriaSchema.safeParse({ platforms: ['linkedin'] }).success).toBe(false);
    expect(BrandCriteriaSchema.parse({ platforms: ['instagram','instagram'], primaryMetric: 'content_count', targetValue: 5 })).toMatchObject({ platforms: ['instagram'], targetValue: 5 });
  });
  it('normalizes alternate social URLs to one actual platform post identity', () => {
    expect(normalizeBrandPostUrl('https://youtu.be/abcdefghijk')).toEqual(normalizeBrandPostUrl('https://www.youtube.com/watch?v=abcdefghijk'));
    expect(normalizeBrandPostUrl('https://youtube.com/shorts/abcdefghijk')).toEqual(normalizeBrandPostUrl('https://youtu.be/abcdefghijk'));
    expect(normalizeBrandPostUrl('https://x.com/one/status/12345')).toEqual(normalizeBrandPostUrl('https://twitter.com/two/status/12345'));
  });
});
