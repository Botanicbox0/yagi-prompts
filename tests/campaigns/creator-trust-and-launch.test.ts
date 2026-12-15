import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { billingDb, seedProfile, USER, type BillingHarness } from '@/tests/helpers/billing';
import {
  confirmPhoneVerificationOtp,
  loadCreatorTrustStatus,
  maskPhoneE164,
  normalizePhoneE164,
  saveUserCountry,
  sendPhoneVerificationOtp,
} from '@/lib/identity/phone-verify';
import { applyToCampaign } from '@/lib/campaigns/service';
import { launchCampaignFromBrandProject, listBrandProjectCampaigns } from '@/lib/campaigns/brand-launch';

describe('Phase 5: Creator Country + Phone OTP anti-sybil trust & Brand -> Consumer Campaign Bridge', () => {
  let h: BillingHarness;

  beforeEach(async () => {
    h = await billingDb();
    await seedProfile(h.sql, { id: USER.buyer });
    await seedProfile(h.sql, { id: USER.other });
  });

  afterEach(async () => h.close());

  it('normalizes KR/US/global phone numbers and masks them safely', () => {
    expect(normalizePhoneE164('010-1234-5678', 'KR')).toBe('+821012345678');
    expect(normalizePhoneE164('+82 010-9876-5432', 'KR')).toBe('+821098765432');
    expect(normalizePhoneE164('415-555-0199', 'US')).toBe('+14155550199');
    expect(normalizePhoneE164('abc', 'KR')).toBeNull();
    expect(maskPhoneE164('+821012345678')).toBe('+82-10-****-5678');
  });

  it('enforces mandatory country, 1-phone-per-account anti-sybil OTP, and snapshots onto campaign_applications', async () => {
    // 1. Seed a brand org + project, then launch an open_ugc 500-cap consumer campaign from it.
    const orgId = randomUUID();
    const projectId = randomUUID();
    await h.sql.query(
      `insert into brand_organizations (id, name, created_by, request_id) values ($1, 'Glow Lab', $2, $3)`,
      [orgId, USER.other, randomUUID()],
    );
    await h.sql.query(
      `insert into brand_projects (id, organization_id, title, objective, production_mode, status, created_by, request_id)
       values ($1, $2, 'Summer Tint Viral Drop', 'Launch 500-creator summer lip tint reels on Instagram.', 'creator', 'active', $3, $4)`,
      [projectId, orgId, USER.other, randomUUID()],
    );

    const launched = await launchCampaignFromBrandProject(h.sql, {
      brandProjectId: projectId,
      selectionMode: 'open_ugc',
      participantCap: 500,
      perPostKrw: 30_000,
      platforms: ['instagram'],
      publishImmediately: true,
    });
    expect(launched.ok).toBe(true);
    if (!launched.ok) throw new Error(launched.code);
    expect(launched.status).toBe('recruiting');
    expect(launched.participantCap).toBe(500);

    // 2. Creator without country or phone is refused when requireCreatorTrust is true.
    const buyerViewer = { userId: USER.buyer, email: 'buyer@twings.test', tier: 'free' as const, isAdmin: false, locale: 'ko' as const };
    const noCountry = await applyToCampaign({ sql: h.sql, requireCreatorTrust: true }, buyerViewer, launched.slug, {
      pitch: '여름 틴트 릴스 참여합니다. 데일리 룩으로 자연스럽게 찍을게요.',
      snsUrl: 'https://www.instagram.com/twings_creator_1/',
      followerCount: '4200',
      consent: true,
    });
    expect(noCountry).toEqual({ ok: false, code: 'country_required' });

    // 3. Save country -> now refused for missing phone verification.
    expect(await saveUserCountry(h.sql, USER.buyer, 'kr')).toEqual({ ok: true, countryCode: 'KR' });
    const noPhone = await applyToCampaign({ sql: h.sql, requireCreatorTrust: true }, buyerViewer, launched.slug, {
      pitch: '여름 틴트 릴스 참여합니다. 데일리 룩으로 자연스럽게 찍을게요.',
      snsUrl: 'https://www.instagram.com/twings_creator_1/',
      followerCount: '4200',
      consent: true,
    });
    expect(noPhone).toEqual({ ok: false, code: 'phone_verification_required' });

    // 4. Send OTP in local test mode, confirm it, and verify duplicate phone on USER.other is blocked.
    const sent = await sendPhoneVerificationOtp(
      h.sql,
      { userId: USER.buyer, rawPhone: '010-5555-7777', countryCode: 'KR', locale: 'ko' },
      { env: { PLAYBOOK_MODE: 'local', NODE_ENV: 'test' } },
    );
    expect(sent.ok).toBe(true);
    if (!sent.ok) throw new Error(sent.code);
    expect(sent.devPreviewCode).toMatch(/^\d{6}$/);

    const verified = await confirmPhoneVerificationOtp(h.sql, {
      userId: USER.buyer,
      challengeId: sent.challengeId,
      code: sent.devPreviewCode!,
      countryCode: 'KR',
    });
    expect(verified).toEqual({ ok: true, phoneMasked: '+82-10-****-7777', countryCode: 'KR' });

    const duplicate = await sendPhoneVerificationOtp(
      h.sql,
      { userId: USER.other, rawPhone: '010-5555-7777', countryCode: 'KR', locale: 'ko' },
      { env: { PLAYBOOK_MODE: 'local', NODE_ENV: 'test' } },
    );
    expect(duplicate).toEqual({ ok: false, code: 'phone_already_bound' });

    const status = await loadCreatorTrustStatus(h.sql, USER.buyer);
    expect(status).toMatchObject({ schemaReady: true, countryCode: 'KR', phoneVerified: true, phoneMasked: '+82-10-****-7777' });

    // 5. Verified creator applies to open_ugc campaign -> instant auto-selected & snapshots country/phone!
    const applied = await applyToCampaign({ sql: h.sql, requireCreatorTrust: true }, buyerViewer, launched.slug, {
      pitch: '여름 틴트 릴스 참여합니다. 데일리 룩으로 자연스럽게 찍을게요.',
      snsUrl: 'https://www.instagram.com/twings_creator_1/',
      followerCount: '4200',
      consent: true,
      rememberSns: true,
    });
    expect(applied.ok).toBe(true);

    const appRow = await h.sql.query<{ status: string; country_code: string; phone_verified: boolean }>(
      `select status, country_code, phone_verified from campaign_applications where campaign_id = $1 and creator_id = $2`,
      [launched.campaignId, USER.buyer],
    );
    expect(appRow.rows[0]).toEqual({ status: 'selected', country_code: 'KR', phone_verified: true });

    // 6. Brand campaign bridge reports live applied/selected counts!
    const linked = await listBrandProjectCampaigns(h.sql, [projectId]);
    expect(linked.get(projectId)).toMatchObject({
      campaignId: launched.campaignId,
      selectionMode: 'open_ugc',
      participantCap: 500,
      appliedCount: 1,
      selectedCount: 1,
      postedCount: 0,
    });
  });
});
