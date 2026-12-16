import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { adminHarness, expectOk, ADMIN_VIEWER, type AdminHarness } from '@/tests/helpers/admin';
import { runner } from '@/tests/helpers/pglite';
import { seedProfile } from '@/tests/helpers/billing';
import type { Viewer } from '@/lib/auth/identity';
import { loadApplication, loadCampaignBySlug } from '@/lib/campaigns/repo';
import {
  applyToCampaign,
  loadMyCampaigns,
  submitCampaignDraft,
  submitCampaignPost,
} from '@/lib/campaigns/service';
import { loadBrandProject } from '@/lib/brands/workspace/service';

const C1_ID = 'f0000000-0000-4000-8000-000000000011';
const C2_ID = 'f0000000-0000-4000-8000-000000000012';
const C3_ID = 'f0000000-0000-4000-8000-000000000013';

const creatorViewer = (id: string, email: string): Viewer => ({
  tier: 'free',
  userId: id,
  email,
  isAdmin: false,
  locale: 'ko',
});

describe('Campaign Ops v2 participation, Open UGC cap, pre-publish draft & crawl snapshots', () => {
  let h: AdminHarness;

  beforeEach(async () => {
    h = await adminHarness();
    const sql = runner(h.db);
    await seedProfile(sql, { id: ADMIN_VIEWER.userId!, email: ADMIN_VIEWER.email! });
    await sql.query(`update profiles set is_admin = true where id = $1`, [ADMIN_VIEWER.userId]);
    await seedProfile(sql, { id: C1_ID, email: 'c1@test.local' });
    await seedProfile(sql, { id: C2_ID, email: 'c2@test.local' });
    await seedProfile(sql, { id: C3_ID, email: 'c3@test.local' });
  });

  afterEach(async () => {
    await h.close();
  });

  it('enforces Open UGC participant_cap atomically with immediate selection', async () => {
    const sql = runner(h.db);
    expectOk(
      await h.run('campaign.create', {
        slug: 'open-ugc-cap',
        titleEn: 'Open UGC',
        titleKo: '오픈 UGC',
        summaryEn: 'Join immediately.',
        summaryKo: '즉시 참여.',
        hostName: 'BrandX',
        hostKind: 'brand',
        platforms: ['instagram'],
        deliverable: 'reel',
        slots: '2',
        applicationsCloseAt: '2030-01-10T00:00',
        postDeadlineAt: '2030-02-01T00:00',
        payoutModel: 'flat',
        payoutFlat: '20000',
        holdDays: '7',
        disclosure: 'on',
        campaignMode: 'freestyle',
        selectionMode: 'open_ugc',
        participantCap: '2',
        measurementMode: 'studio_crawl',
      }),
    );
    const camp = (await loadCampaignBySlug(sql, 'open-ugc-cap'))!;
    expectOk(await h.run('campaign.status', { id: camp.id, to: 'recruiting' }));

    const baseApply = {
      pitch: 'Participating in this freestyle campaign!',
      snsUrl: 'https://instagram.com/creator',
      followerCount: '1500',
      consent: true as const,
    };

    const r1 = await applyToCampaign({ sql }, creatorViewer(C1_ID, 'c1@test.local'), camp.slug, {
      ...baseApply,
      snsUrl: 'https://instagram.com/creator1',
    });
    expect(r1).toMatchObject({ ok: true, resubmitted: false });
    expect((await loadApplication(sql, camp.id, C1_ID))?.status).toBe('selected');

    const r2 = await applyToCampaign({ sql }, creatorViewer(C2_ID, 'c2@test.local'), camp.slug, {
      ...baseApply,
      snsUrl: 'https://instagram.com/creator2',
    });
    expect(r2).toMatchObject({ ok: true, resubmitted: false });
    expect((await loadApplication(sql, camp.id, C2_ID))?.status).toBe('selected');

    const r3 = await applyToCampaign({ sql }, creatorViewer(C3_ID, 'c3@test.local'), camp.slug, {
      ...baseApply,
      snsUrl: 'https://instagram.com/creator3',
    });
    expect(r3).toEqual({ ok: false, code: 'slots_full' });
  });

  it('enforces pre-publish draft gate, Branderzin post link D+7~14 lock, studio crawl sync & budget cap', async () => {
    const sql = runner(h.db);
    expectOk(
      await h.run('campaign.create', {
        slug: 'hybrid-studio-crawl',
        titleEn: 'Hybrid Studio',
        titleKo: '하이브리드 스튜디오',
        summaryEn: 'Pre-publish + view bonus.',
        summaryKo: '사전 검수 + 조회수 보너스.',
        hostName: 'BrandY',
        hostKind: 'brand',
        platforms: ['instagram'],
        deliverable: 'reel',
        slots: '5',
        applicationsCloseAt: '2030-01-10T00:00',
        postDeadlineAt: '2030-02-01T00:00',
        payoutModel: 'hybrid',
        payoutFlat: '50000',
        payoutPerK: '10000',
        payoutMax: '200000',
        holdDays: '7',
        disclosure: 'on',
        campaignMode: 'locked_format',
        selectionMode: 'open_ugc',
        participantCap: '5',
        reviewTiming: 'pre_publish',
        settlementWindowDays: '10',
        measurementMode: 'studio_crawl',
        budgetCapCents: '80000',
      }),
    );
    const camp = (await loadCampaignBySlug(sql, 'hybrid-studio-crawl'))!;
    expectOk(await h.run('campaign.status', { id: camp.id, to: 'recruiting' }));

    // Link an active brand_projects workspace so manual crawl syncs to brand_posts
    const orgId = randomUUID();
    const projectId = randomUUID();
    await sql.query(
      `insert into brand_organizations (id, name, created_by, request_id) values ($1, 'LinkedBrand', $2, $3)`,
      [orgId, ADMIN_VIEWER.userId, randomUUID()],
    );
    await sql.query(
      `insert into brand_memberships (id, organization_id, user_id, role) values ($1, $2, $3, 'owner')`,
      [randomUUID(), orgId, ADMIN_VIEWER.userId],
    );
    await sql.query(
      `insert into brand_projects (id, organization_id, title, objective, production_mode, status, client_visible, created_by, request_id)
       values ($1, $2, 'Hybrid Project', 'Launch', 'creator', 'active', true, $3, $4)`,
      [projectId, orgId, ADMIN_VIEWER.userId, randomUUID()],
    );
    await sql.query(
      `insert into campaign_collaboration_links (campaign_id, project_id, created_by) values ($1, $2, $3)`,
      [camp.id, projectId, ADMIN_VIEWER.userId],
    );

    const v1 = creatorViewer(C1_ID, 'c1@test.local');
    const applied = await applyToCampaign({ sql }, v1, camp.slug, {
      pitch: 'Pre-publish creator cut.',
      snsUrl: 'https://instagram.com/c1',
      followerCount: '5000',
      consent: true,
    });
    expect(applied.ok).toBe(true);
    const appId = applied.ok ? applied.id : '';

    expectOk(await h.run('campaign.status', { id: camp.id, to: 'selecting' }));
    expectOk(await h.run('campaign.status', { id: camp.id, to: 'running' }));

    // Pre-publish blocks social link until draft is submitted and approved
    const postUrl = 'https://www.instagram.com/reel/Cxyz12345/';
    expect(
      await submitCampaignPost({ sql }, v1, appId, { postUrl, disclosureConfirmed: true }),
    ).toEqual({ ok: false, code: 'draft_approval_required' });

    expect(
      await submitCampaignDraft({ sql }, v1, appId, { draftUrl: 'https://drive.google.com/file/d/draft/view' }),
    ).toEqual({ ok: true });

    expectOk(await h.run('campaign.draft.approve', { id: appId }));

    const postedAt = new Date('2030-01-12T00:00:00Z');
    const postRes = await submitCampaignPost(
      { sql, now: postedAt.getTime() },
      v1,
      appId,
      { postUrl, disclosureConfirmed: true },
    );
    expect(postRes).toEqual({ ok: true });

    const appAfterPost = (await loadApplication(sql, camp.id, C1_ID))!;
    expect(appAfterPost.disclosureConfirmed).toBe(true);
    expect(appAfterPost.settlementLockAt).toBe(new Date('2030-01-22T00:00:00Z').toISOString());

    // studio_crawl hides self-report views form on /campaigns/mine
    const mine = await loadMyCampaigns({ sql, now: postedAt.getTime() }, C1_ID);
    expect(mine[0]?.canReportViews).toBe(false);

    // Record batch crawl snapshot with 10,000 views: 50k flat + 100k bonus = 150k, capped by budgetCapCents = 80k!
    // computeCappedCampaignBonus caps total payout to 80,000 (flat 50,000 + bonus 30,000)
    expectOk(
      await h.run('campaign.snapshot.record', {
        campaignId: camp.id,
        batch: `${postUrl}, 10000, 320, 18, 9, 44`,
      }),
    );

    const appAfterCrawl = (await loadApplication(sql, camp.id, C1_ID))!;
    expect(appAfterCrawl.viewsSnapshot).toBe(10000);
    expect(appAfterCrawl.latestLikes).toBe(320);
    expect(appAfterCrawl.computedBonusCents).toBe(30000);

    const brandView = await loadBrandProject({ sql }, ADMIN_VIEWER, projectId);
    expect(brandView?.posts).toHaveLength(1);
    expect(brandView?.posts[0]?.views).toBe(10000);
    expect(brandView?.posts[0]?.metricsSource).toBe('studio_review');

    // Settlement lock rejects before D+10 unless overrideEarly is passed
    const earlyLock = await h.run('campaign.snapshot.lock', { id: appId });
    expect(earlyLock).toMatchObject({ ok: false, code: 'notReleasable' });

    expectOk(await h.run('campaign.snapshot.lock', { id: appId, overrideEarly: 'on' }));
    const snap = (
      await sql.query<{ locked_for_settlement: boolean; computed_payout_cents: number }>(
        `select locked_for_settlement, computed_payout_cents from campaign_post_snapshots where application_id = $1`,
        [appId],
      )
    ).rows[0]!;
    expect(snap.locked_for_settlement).toBe(true);
    expect(Number(snap.computed_payout_cents)).toBe(80000);
  });
});
