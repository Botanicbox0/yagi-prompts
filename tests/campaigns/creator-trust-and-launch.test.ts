import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { billingDb, seedProfile, USER, type BillingHarness } from '@/tests/helpers/billing';
import {
  confirmGlobalAccountIdentity,
  confirmPhoneVerificationOtp,
  loadCreatorTrustStatus,
  maskPhoneE164,
  normalizePhoneE164,
  normalizeSnsIdentityUrl,
  saveCreatorSnsHandles,
  saveUserCountry,
  sendPhoneVerificationOtp,
} from '@/lib/identity/phone-verify';
import { applyToCampaign } from '@/lib/campaigns/service';
import { launchCampaignFromBrandProject, listBrandProjectCampaigns } from '@/lib/campaigns/brand-launch';
import { templateCredits } from '@/lib/twings/credits';
import { CREATOR_PLANS } from '@/lib/twings/subscription-plan';

describe('Creator Trust v2 (Multi-Persona AI Influencers + NHN Cloud Alimtalk/SMS + Global Email) & Brand Bridge', () => {
  let h: BillingHarness;

  beforeEach(async () => {
    h = await billingDb();
    await seedProfile(h.sql, { id: USER.buyer });
    await seedProfile(h.sql, { id: USER.other });
  });

  afterEach(async () => h.close());

  it('normalizes KR/US/global phone numbers, masks safely, and normalizes Instagram/SNS handles', () => {
    expect(normalizePhoneE164('010-1234-5678', 'KR')).toBe('+821012345678');
    expect(normalizePhoneE164('+82 010-9876-5432', 'KR')).toBe('+821098765432');
    expect(normalizePhoneE164('415-555-0199', 'US')).toBe('+14155550199');
    expect(normalizePhoneE164('abc', 'KR')).toBeNull();
    expect(maskPhoneE164('+821012345678')).toBe('+82-10-****-5678');
    expect(normalizeSnsIdentityUrl('@ai_yuna.studio')).toBe('https://instagram.com/ai_yuna.studio');
    expect(normalizeSnsIdentityUrl('https://www.Instagram.com/AI_Yuna.Studio/')).toBe('https://instagram.com/ai_yuna.studio');
  });

  it('calls NHN Cloud KakaoTalk Bizmessage v2.3 with automatic SMS fallback and blocks international SMS pumping', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ header: { isSuccessful: true, resultCode: 0 } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const intlRefused = await sendPhoneVerificationOtp(
      h.sql,
      { userId: USER.buyer, rawPhone: '+14155550199', countryCode: 'US', locale: 'en' },
      { env: { PLAYBOOK_MODE: 'local', NODE_ENV: 'test' }, fetch: fetchMock as unknown as typeof fetch },
    );
    expect(intlRefused).toEqual({ ok: false, code: 'international_sms_disabled' });
    expect(fetchMock).not.toHaveBeenCalled();

    const nhnSent = await sendPhoneVerificationOtp(
      h.sql,
      { userId: USER.buyer, rawPhone: '010-6599-4020', countryCode: 'KR', locale: 'ko' },
      {
        env: {
          NODE_ENV: 'production',
          NHN_ALIMTALK_APP_KEY: 'app_key_test',
          NHN_ALIMTALK_SECRET_KEY: 'secret_key_test',
          NHN_ALIMTALK_SENDER_KEY: 'sender_twings',
          NHN_ALIMTALK_TEMPLATE_CODE: 'TWINGS_OTP_V1',
          NHN_SMS_SEND_NO: '01065994020',
        },
        fetch: fetchMock as unknown as typeof fetch,
      },
    );
    expect(nhnSent.ok).toBe(true);
    if (!nhnSent.ok) throw new Error(nhnSent.code);
    expect(nhnSent.channel).toBe('nhn_alimtalk_sms_fallback');
    expect(nhnSent.devPreviewCode).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api-alimtalk.cloud.toast.com/alimtalk/v2.3/appkeys/app_key_test/messages');
    expect((init.headers as Record<string, string>)['X-Secret-Key']).toBe('secret_key_test');
    const body = JSON.parse(String(init.body));
    expect(body.senderKey).toBe('sender_twings');
    expect(body.templateCode).toBe('TWINGS_OTP_V1');
    expect(body.recipientList[0].recipientNo).toBe('01065994020');
    expect(body.recipientList[0].templateParameter.code).toMatch(/^\d{6}$/);
    expect(body.recipientList[0].resendParameter).toMatchObject({
      isResend: true,
      resendType: 'SMS',
      resendSendNo: '01065994020',
    });
  });

  it('allows multi-persona AI influencer accounts on 1 KR phone (up to 5), blocks open_ugc double-farming, allows brand_selects multi-persona, and verifies global creators via Email/OAuth', async () => {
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

    const openCampaign = await launchCampaignFromBrandProject(h.sql, {
      brandProjectId: projectId,
      selectionMode: 'open_ugc',
      participantCap: 500,
      perPostKrw: 30_000,
      platforms: ['instagram'],
      publishImmediately: true,
    });
    expect(openCampaign.ok).toBe(true);
    if (!openCampaign.ok) throw new Error(openCampaign.code);

    const projectId2 = randomUUID();
    await h.sql.query(
      `insert into brand_projects (id, organization_id, title, objective, production_mode, status, created_by, request_id)
       values ($1, $2, 'Editorial Virtual Muse Lookbook', 'Curated multi-persona virtual influencer showcase.', 'creator', 'active', $3, $4)`,
      [projectId2, orgId, USER.other, randomUUID()],
    );

    const brandSelectCampaign = await launchCampaignFromBrandProject(h.sql, {
      brandProjectId: projectId2,
      selectionMode: 'brand_selects',
      participantCap: 20,
      perPostKrw: 100_000,
      platforms: ['instagram'],
      publishImmediately: true,
    });
    expect(brandSelectCampaign.ok).toBe(true);
    if (!brandSelectCampaign.ok) throw new Error(brandSelectCampaign.code);

    const buyerViewer = { userId: USER.buyer, email: 'buyer@twings.test', tier: 'free' as const, isAdmin: false, locale: 'ko' as const };
    const otherViewer = { userId: USER.other, email: 'persona2@twings.test', tier: 'free' as const, isAdmin: false, locale: 'ko' as const };

    // 1. Missing country refused.
    expect(
      await applyToCampaign({ sql: h.sql, requireCreatorTrust: true }, buyerViewer, openCampaign.slug, {
        pitch: '여름 틴트 릴스 참여합니다. 데일리 룩으로 자연스럽게 찍을게요.',
        snsUrl: 'https://www.instagram.com/ai_persona_1/',
        followerCount: '4200',
        consent: true,
      }),
    ).toEqual({ ok: false, code: 'country_required' });

    // 2. Verify BOTH USER.buyer and USER.other (2 AI influencer accounts) with the SAME Korean phone number!
    expect(await saveUserCountry(h.sql, USER.buyer, 'KR')).toEqual({ ok: true, countryCode: 'KR' });
    expect(await saveUserCountry(h.sql, USER.other, 'KR')).toEqual({ ok: true, countryCode: 'KR' });

    const otp1 = await sendPhoneVerificationOtp(
      h.sql,
      { userId: USER.buyer, rawPhone: '010-5555-7777', countryCode: 'KR', locale: 'ko' },
      { env: { PLAYBOOK_MODE: 'local', NODE_ENV: 'test' } },
    );
    expect(otp1.ok).toBe(true);
    if (!otp1.ok) throw new Error(otp1.code);
    expect(
      await confirmPhoneVerificationOtp(h.sql, {
        userId: USER.buyer,
        challengeId: otp1.challengeId,
        code: otp1.devPreviewCode!,
        countryCode: 'KR',
      }),
    ).toEqual({ ok: true, phoneMasked: '+82-10-****-7777', countryCode: 'KR' });

    const otp2 = await sendPhoneVerificationOtp(
      h.sql,
      { userId: USER.other, rawPhone: '010-5555-7777', countryCode: 'KR', locale: 'ko' },
      { env: { PLAYBOOK_MODE: 'local', NODE_ENV: 'test' } },
    );
    expect(otp2.ok).toBe(true);
    if (!otp2.ok) throw new Error(otp2.code);
    expect(
      await confirmPhoneVerificationOtp(h.sql, {
        userId: USER.other,
        challengeId: otp2.challengeId,
        code: otp2.devPreviewCode!,
        countryCode: 'KR',
      }),
    ).toEqual({ ok: true, phoneMasked: '+82-10-****-7777', countryCode: 'KR' });

    // Multi-SNS handles saved cleanly on 1 account
    expect(
      await saveCreatorSnsHandles(h.sql, USER.buyer, ['@ai_persona_1', 'https://instagram.com/ai_persona_1b']),
    ).toEqual({
      ok: true,
      primarySnsUrl: 'https://instagram.com/ai_persona_1',
      extraSnsUrls: ['https://instagram.com/ai_persona_1b'],
    });

    const trustStatus = await loadCreatorTrustStatus(h.sql, USER.buyer);
    expect(trustStatus).toMatchObject({
      schemaReady: true,
      countryCode: 'KR',
      phoneVerified: true,
      identityVerified: true,
      linkedAccountCount: 2,
      maxAccountsPerPhone: 5,
      extraSnsUrls: ['https://instagram.com/ai_persona_1b'],
    });

    // 3. Account 1 enters open_ugc -> succeeds. Account 2 (same phone) blocked on open_ugc!
    const app1 = await applyToCampaign({ sql: h.sql, requireCreatorTrust: true }, buyerViewer, openCampaign.slug, {
      pitch: '여름 틴트 릴스 참여합니다. 데일리 룩으로 자연스럽게 찍을게요.',
      snsUrl: 'https://www.instagram.com/ai_persona_1/',
      followerCount: '4200',
      consent: true,
      rememberSns: true,
    });
    expect(app1.ok).toBe(true);

    const app2OpenBlocked = await applyToCampaign({ sql: h.sql, requireCreatorTrust: true }, otherViewer, openCampaign.slug, {
      pitch: '두 번째 페르소나 계정으로 오픈 캠페인 중복 지원 시도합니다.',
      snsUrl: 'https://www.instagram.com/ai_persona_2/',
      followerCount: '9100',
      consent: true,
    });
    expect(app2OpenBlocked).toEqual({ ok: false, code: 'duplicate_phone_in_open_campaign' });

    // 4. On brand_selects campaign, BOTH virtual-influencer personas under 1 phone CAN apply with distinct IG handles,
    //    while reusing the exact same IG handle is blocked.
    const bs1 = await applyToCampaign({ sql: h.sql, requireCreatorTrust: true }, buyerViewer, brandSelectCampaign.slug, {
      pitch: '버추얼 페르소나 1호로 브랜드 선발 캠페인에 지원합니다.',
      snsUrl: 'https://www.instagram.com/ai_persona_1/',
      followerCount: '4200',
      consent: true,
    });
    expect(bs1.ok).toBe(true);

    const bsDupSns = await applyToCampaign({ sql: h.sql, requireCreatorTrust: true }, otherViewer, brandSelectCampaign.slug, {
      pitch: '같은 인스타 계정으로 중복 지원 시도합니다.',
      snsUrl: 'https://instagram.com/AI_Persona_1',
      followerCount: '4200',
      consent: true,
    });
    expect(bsDupSns).toEqual({ ok: false, code: 'duplicate_sns_in_campaign' });

    const bs2 = await applyToCampaign({ sql: h.sql, requireCreatorTrust: true }, otherViewer, brandSelectCampaign.slug, {
      pitch: '버추얼 페르소나 2호(별도 인스타 계정)로 브랜드 선발 캠페인에 지원합니다.',
      snsUrl: 'https://www.instagram.com/ai_persona_2/',
      followerCount: '9100',
      consent: true,
    });
    expect(bs2.ok).toBe(true);

    // 5. Global (US) creator verifies via Google/Apple/Email (zero SMS) and enters open_ugc cleanly!
    const globalUserId = randomUUID();
    await seedProfile(h.sql, { id: globalUserId, email: 'global@twings.test' });
    const globalViewer = { userId: globalUserId, email: 'global@twings.test', tier: 'free' as const, isAdmin: false, locale: 'en' as const };
    expect(await saveUserCountry(h.sql, globalUserId, 'US')).toEqual({ ok: true, countryCode: 'US' });
    expect(
      await applyToCampaign({ sql: h.sql, requireCreatorTrust: true }, globalViewer, openCampaign.slug, {
        pitch: 'US creator applying before global email confirmation.',
        snsUrl: 'https://instagram.com/us_creator_99',
        followerCount: '12000',
        consent: true,
      }),
    ).toEqual({ ok: false, code: 'global_verification_required' });

    expect(
      await confirmGlobalAccountIdentity(h.sql, { userId: globalUserId, countryCode: 'US', emailVerified: true }),
    ).toEqual({ ok: true, countryCode: 'US' });

    const globalApp = await applyToCampaign({ sql: h.sql, requireCreatorTrust: true }, globalViewer, openCampaign.slug, {
      pitch: 'US creator verified with Google OAuth — zero SMS needed!',
      snsUrl: 'https://instagram.com/us_creator_99',
      followerCount: '12000',
      consent: true,
    });
    expect(globalApp.ok).toBe(true);

    const linked = await listBrandProjectCampaigns(h.sql, [projectId]);
    expect(linked.get(projectId)?.appliedCount).toBeGreaterThanOrEqual(2);
  });

  it('prices Starter (430 cr) at true 2K image engines (Seedream 5.5 = 7 cr -> 61 images, Nano Banana 3 = 8 cr -> 53 images)', () => {
    const starterCredits = CREATOR_PLANS.starter.monthlyCredits;
    expect(starterCredits).toBe(430);
    const seedream2k = templateCredits({ medium: 'image', engine: 'seedream-5.5', runtimeSeconds: null, aspectDefault: null, gallery: [] })!;
    const nanoBanana2k = templateCredits({ medium: 'image', engine: 'nano-banana-3', runtimeSeconds: null, aspectDefault: null, gallery: [] })!;
    expect(seedream2k).toBe(7);
    expect(nanoBanana2k).toBe(8);
    expect(Math.floor(starterCredits / seedream2k)).toBe(61);
    expect(Math.floor(starterCredits / nanoBanana2k)).toBe(53);
  });
});
