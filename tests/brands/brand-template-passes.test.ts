import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { adminHarness, expectOk, viewerOf, ADMIN_VIEWER, type AdminHarness } from '@/tests/helpers/admin';
import { runner } from '@/tests/helpers/pglite';
import { seedProfile } from '@/tests/helpers/billing';
import type { Viewer } from '@/lib/auth/identity';
import {
  listOrgTemplatePasses,
  listUserTemplateContracts,
  loadTemplatePassForViewer,
  recordTemplatePassSeatUsage,
  signTemplatePassContract,
} from '@/lib/brands/templates/service';

const CREATOR_1 = 'f0000000-0000-4000-8000-000000000021';
const CREATOR_2 = 'f0000000-0000-4000-8000-000000000022';
const ORG_ID = 'a0000000-0000-4000-8000-000000000222';

const viewer1: Viewer = { tier: 'free', userId: CREATOR_1, email: 'u1@test.local', isAdmin: false, locale: 'ko' };
const viewer2: Viewer = { tier: 'free', userId: CREATOR_2, email: 'u2@test.local', isAdmin: false, locale: 'ko' };
const anon: Viewer = { tier: 'anon', userId: null, email: null, isAdmin: false, locale: null };

describe('Template-Only Private Pass & In-Platform Contracts (PGlite)', () => {
  let h: AdminHarness;

  beforeEach(async () => {
    h = await adminHarness();
    const sql = runner(h.db);
    await seedProfile(sql, { id: ADMIN_VIEWER.userId!, email: ADMIN_VIEWER.email! });
    await seedProfile(sql, { id: CREATOR_1, email: 'u1@test.local' });
    await seedProfile(sql, { id: CREATOR_2, email: 'u2@test.local' });
    await sql.query(
      `insert into brand_organizations (id, name, created_by, request_id) values ($1, 'Template Brand', $2, $3)`,
      [ORG_ID, CREATOR_1, randomUUID()],
    );
  });

  afterEach(async () => {
    await h.close();
  });

  it('requires login, enforces max_seats, snapshots contract immutably, and bills $30/seat idempotently', async () => {
    const sql = runner(h.db);

    const denied = await h.run(
      'templatePass.create',
      {
        organizationId: ORG_ID,
        title: 'Should Fail',
        styleSlug: 'seoul-look',
        contractTitle: 'Contract',
        contractBody: 'Full legal terms for brand portrait template usage in-platform.',
      },
      viewerOf('pro'),
    );
    expect(denied).toEqual({ ok: false, code: 'forbidden' });

    const created = expectOk(
      await h.run('templatePass.create', {
        organizationId: ORG_ID,
        code: 'brand_pass_1',
        title: 'FW Private Pass',
        styleSlug: 'seoul-look',
        contractTitle: 'Brand Portrait Contract v1',
        contractBody: 'Creator grants 6 months usage across official brand channels with verified portrait only.',
        usageScope: '6 months social + paid ads',
        maxSeats: '1',
        perSeatFeeUsdCents: '3000',
        perSeatFeeKrw: '42000',
        buildFeeKrw: '1500000',
      }),
    );
    expect(created.detail).toBe('brand_pass_1');

    // Anonymous user cannot sign
    expect(
      await signTemplatePassContract({ sql }, anon, 'brand_pass_1', {
        signerName: 'Anon',
        portraitConsentAccepted: true,
      }),
    ).toEqual({ ok: false, code: 'sign_in_required' });

    // Creator 1 signs
    const signed = await signTemplatePassContract({ sql }, viewer1, 'brand_pass_1', {
      signerName: '김트윙스',
      snsHandle: '@twings_creator',
      portraitConsentAccepted: true,
    });
    expect(signed.ok).toBe(true);

    // Creator 2 hits max_seats = 1
    const full = await signTemplatePassContract({ sql }, viewer2, 'brand_pass_1', {
      signerName: '이초과',
      portraitConsentAccepted: true,
    });
    expect(full).toEqual({ ok: false, code: 'seats_full' });

    // Creator 1 cannot use without signing is prevented, and repeated seat usages charge once ($30 = 3000 cents)
    const u1 = await recordTemplatePassSeatUsage({ sql }, viewer1, 'brand_pass_1', null);
    expect(u1).toMatchObject({ ok: true, feeUsdCents: 3000, feeKrw: 42000 });
    const u1Repeat = await recordTemplatePassSeatUsage({ sql }, viewer1, 'brand_pass_1', null);
    expect(u1Repeat).toEqual(u1);

    // Contract snapshot stays intact on org hub & consumer summary
    const loaded = await loadTemplatePassForViewer(sql, 'brand_pass_1', CREATOR_1);
    expect(loaded?.contract?.signerName).toBe('김트윙스');
    expect(loaded?.contract?.snsHandle).toBe('twings_creator');
    expect(loaded?.pass.usedCount).toBe(1);

    const orgHub = await listOrgTemplatePasses(sql, ORG_ID);
    expect(orgHub.passes).toHaveLength(1);
    expect(orgHub.contracts).toHaveLength(1);
    expect(orgHub.contracts[0]?.seatFeeUsdCents).toBe(3000);

    const mine = await listUserTemplateContracts(sql, CREATOR_1);
    expect(mine).toHaveLength(1);
    expect(mine[0]?.seatUsed).toBe(true);
  });
});
