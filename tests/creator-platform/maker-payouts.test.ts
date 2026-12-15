import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { billingDb, seedProfile, USER, type BillingHarness } from '@/tests/helpers/billing';
import {
  decryptPayoutSecret,
  encryptPayoutSecret,
  maskBankAccount,
  maskTaxId,
} from '@/lib/creator-platform/payout-crypto';
import {
  calculateCashTaxBreakdown,
  listPendingPayoutRequestsForAdmin,
  loadMakerPayoutSummary,
  recordCreditRenderRoyalty,
  requestMakerPayout,
  reviewPayoutRequestByAdmin,
  saveMakerPayoutProfile,
} from '@/lib/creator-platform/payouts-service';
import { subscriptionCreditQuote } from '@/lib/twings/subscription-credits';
import { parseRecipe } from '@/lib/recipes/schema';

describe('Maker custom credit pricing & self-serve payout system (0251/0252)', () => {
  let h: BillingHarness;

  beforeEach(async () => {
    h = await billingDb();
    await seedProfile(h.sql, { id: USER.buyer });
    await seedProfile(h.sql, { id: USER.other });
    await h.sql.query(
      `insert into platform_creators (user_id, active, contract_version, payout, handle)
       values ($1, true, 'owl-p-v1', 'external', 'maker_one'),
              ($2, true, 'owl-p-v1', 'company', 'studio_house')`,
      [USER.buyer, USER.other],
    );
  });

  afterEach(async () => h.close());

  it('honors maker royaltyKrw on subscriptionCreditQuote while keeping 8% base floor intact', () => {
    const parsed = parseRecipe(
      {
        version: 2,
        slots: { selfie: { kind: 'image', source: 'user', required: true } },
        steps: [
          {
            id: 'clip',
            kind: 'video',
            engine: 'happywan',
            inputs: ['selfie'],
            prompt: 'Editorial film starring {{selfie}} in Seoul.',
            params: { aspect: '9:16', duration: 10, resolution: '720p' },
          },
        ],
        output: { from: 'clip' },
      },
      { studio: true },
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const template = {
      medium: 'video' as const,
      engine: 'happywan',
      runtimeSeconds: 10,
      aspectDefault: '9:16',
      priceKrw: 2900,
      royaltyKrw: 1000,
    };
    const baseOnly = subscriptionCreditQuote({ template: { ...template, royaltyKrw: 0 }, recipe: parsed.recipe, resolution: '720p' });
    const withRaise = subscriptionCreditQuote({ template, recipe: parsed.recipe, resolution: '720p' });

    expect(baseOnly?.credits).toBe(160);
    expect(baseOnly?.raiseCredits).toBe(0);
    expect(withRaise?.baseCredits).toBe(160);
    expect(withRaise?.raiseCredits).toBeGreaterThan(80);
    expect(withRaise?.credits).toBe((withRaise?.baseCredits ?? 0) + (withRaise?.raiseCredits ?? 0));
  });

  it('encrypts sensitive bank/tax IDs with AES-256-GCM and never returns plaintext', () => {
    const cipher = encryptPayoutSecret('3333-01-1234567');
    expect(cipher.startsWith('v1:')).toBe(true);
    expect(cipher).not.toContain('1234567');
    expect(decryptPayoutSecret(cipher)).toBe('3333-01-1234567');
    expect(maskBankAccount('3333-01-1234567')).toBe('*********4567');
    expect(maskTaxId('900101-1234567')).toBe('900101-*******');
  });

  it('calculates exact Korean 3.3% withholding tax (10 KRW truncation), business +10% VAT, and global USD', () => {
    expect(calculateCashTaxBreakdown(50_000, 'kr_individual_3_3')).toEqual({
      withholdingTaxKrw: 1650,
      vatInvoiceKrw: 0,
      netPayoutKrw: 48_350,
    });
    expect(calculateCashTaxBreakdown(50_000, 'kr_business_vat')).toEqual({
      withholdingTaxKrw: 0,
      vatInvoiceKrw: 5000,
      netPayoutKrw: 55_000,
    });
    expect(calculateCashTaxBreakdown(70_000, 'global_usd')).toEqual({
      withholdingTaxKrw: 0,
      vatInvoiceKrw: 0,
      netPayoutKrw: 70_000,
    });
  });

  it('accrues 80% credit royalties, supports +10% instant credit bonus, cash withdrawal, and admin reject balance restore', async () => {
    const templateId = randomUUID();
    await h.sql.query(
      `insert into prompt_items (id, slug, source, status, models, title, prompt_text, text_visibility, use_case, featured, medium, published_at)
       values ($1, 'maker-payout-test-slug', 'yagi', 'published', array['happywan'], 'Payout Test', 'test prompt', 'public', array['short-film'], false, 'video', now())`,
      [templateId],
    );
    const seedRender = async () => {
      const id = randomUUID();
      await h.sql.query(
        `insert into render_jobs (id, user_id, template_id, template_slug, medium, engine, aspect, locale, status, input_key, input_mime, provider)
         values ($1, $2, $3, 'maker-payout-test-slug', 'video', 'happywan', '9:16', 'ko', 'queued', 'in.png', 'image/png', 'sunra')`,
        [id, USER.buyer, templateId],
      );
      return id;
    };

    // Company account keeps 0 creator share.
    const rCompany = await seedRender();
    const companyRes = await recordCreditRenderRoyalty(h.sql, {
      renderId: rCompany,
      creatorId: USER.other,
      sourceChannel: 'subscription',
      creditsCharged: 248,
      baseCredits: 160,
      raiseCredits: 88,
      providerUsd: 1.05,
    });
    expect(companyRes).toEqual({ recorded: true, creatorShareKrw: 0 });

    // External maker accrues 80% of distributable margin: 2480 net - 1470 cost = 1010 margin -> 808 KRW per render.
    const r1 = await seedRender();
    const res1 = await recordCreditRenderRoyalty(h.sql, {
      renderId: r1,
      creatorId: USER.buyer,
      sourceChannel: 'subscription',
      creditsCharged: 248,
      baseCredits: 160,
      raiseCredits: 88,
      providerUsd: 1.05,
    });
    expect(res1.recorded).toBe(true);
    expect(res1.creatorShareKrw).toBe(808);

    // Add 2nd render so accrued = 1,616 KRW -> instant +10% bonus credit conversion grants floor(1616*1.1/10) = 177 cr!
    const r2 = await seedRender();
    await recordCreditRenderRoyalty(h.sql, {
      renderId: r2,
      creatorId: USER.buyer,
      sourceChannel: 'subscription',
      creditsCharged: 248,
      baseCredits: 160,
      raiseCredits: 88,
      providerUsd: 1.05,
    });
    const conv = await requestMakerPayout(h.sql, USER.buyer, 'credit_bonus');
    expect(conv).toMatchObject({ ok: true, grossKrw: 1616, bonusCreditsGranted: 177 });
    const packs = await h.sql.query<{ credits_total: number; source: string; status: string }>(
      `select credits_total, source, status from user_credit_packs where user_id = $1`,
      [USER.buyer],
    );
    expect(packs.rows[0]).toEqual({ credits_total: 177, source: 'maker_royalty_bonus', status: 'active' });

    // Accrue 40,000 KRW -> save profile -> cash withdrawal -> admin reject restores balance -> re-request -> admin paid.
    const rBig = await seedRender();
    await recordCreditRenderRoyalty(h.sql, {
      renderId: rBig,
      creatorId: USER.buyer,
      sourceChannel: 'subscription',
      creditsCharged: 5500,
      baseCredits: 500,
      raiseCredits: 5000,
      providerUsd: 3.57,
    });
    expect(await requestMakerPayout(h.sql, USER.buyer, 'cash')).toEqual({ ok: false, code: 'payout_profile_required' });
    const prof = await saveMakerPayoutProfile(h.sql, USER.buyer, {
      taxType: 'kr_individual_3_3',
      countryCode: 'KR',
      legalName: '김메이커',
      bankName: '카카오뱅크',
      accountNumber: '3333011234567',
      taxId: '9201011234567',
    });
    expect(prof.ok).toBe(true);
    if (prof.ok) {
      expect(prof.profile.accountNumberMasked).toBe('*********4567');
    }

    const cashReq = await requestMakerPayout(h.sql, USER.buyer, 'cash');
    expect(cashReq.ok).toBe(true);
    if (!cashReq.ok) throw new Error(cashReq.code);
    expect(cashReq.grossKrw).toBeGreaterThanOrEqual(30_000);
    expect(cashReq.netPayoutKrw).toBeLessThan(cashReq.grossKrw);

    const queue = await listPendingPayoutRequestsForAdmin(h.sql);
    expect(queue.some((r) => r.id === cashReq.requestId && r.status === 'pending_review')).toBe(true);

    // Reject releases accrued balance back to the maker!
    expect(await reviewPayoutRequestByAdmin(h.sql, { requestId: cashReq.requestId, adminUserId: null, decision: 'rejected', adminNote: '계좌 재확인' })).toEqual({ ok: true });
    const afterReject = await loadMakerPayoutSummary(h.sql, USER.buyer);
    expect(afterReject.accruedKrw).toBe(cashReq.grossKrw);
    expect(afterReject.reservedKrw).toBe(0);

    // Re-request & mark paid.
    const cashReq2 = await requestMakerPayout(h.sql, USER.buyer, 'cash');
    expect(cashReq2.ok).toBe(true);
    if (!cashReq2.ok) throw new Error(cashReq2.code);
    expect(await reviewPayoutRequestByAdmin(h.sql, { requestId: cashReq2.requestId, adminUserId: null, decision: 'paid' })).toEqual({ ok: true });
    const afterPaid = await loadMakerPayoutSummary(h.sql, USER.buyer);
    expect(afterPaid.accruedKrw).toBe(0);
    expect(afterPaid.paidTotalKrw).toBe(cashReq2.grossKrw);
  });
});
