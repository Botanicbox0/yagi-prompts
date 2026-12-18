import 'server-only';
import { randomUUID } from 'node:crypto';
import { oncePerDatabase } from '@/lib/db/schema-ready';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { marginSplit } from './economics';
import { encryptPayoutSecret, maskBankAccount, maskTaxId } from './payout-crypto';
import { COST_ASSUMPTIONS } from '@/lib/twings/cost-model';
import { CREDIT_NET_KRW, GLOBAL_SUBSCRIPTION_GUARDRAILS } from '@/lib/twings/template-price';
import { FREESTYLE_PACK_VALIDITY_DAYS } from '@/lib/freestyle/credit-packs';

/**
 * Self-serve Maker Payout & Subscription-Credit Royalty Ledger (0251/0252).
 *
 * - Accrues 80% of distributable margin on completed paid credit renders of external makers' templates
 *   (`platform_credit_royalties`). Studio-owned (`payout = 'company'`) accounts keep 100% studio margin.
 * - Supports 2 settlement paths:
 *   1. Cash withdrawal (`kind: 'cash'`): min 30,000 KRW (domestic) or $50 equivalent (70,000 KRW global),
 *      calculates exact 3.3% Korean withholding tax (`floor(3%/10)*10 + floor(0.3%/10)*10`) or 10% business VAT,
 *      and enters `'pending_review'` for founder approval in `/admin/payouts` (never auto-wires cash).
 *   2. Instant +10% Bonus Credit Conversion (`kind: 'credit_bonus'`): min 1,000 KRW, zero tax withholding,
 *      credits `Math.floor((grossKrw * 1.1) / 10)` directly into `user_credit_packs` inside one DB transaction.
 */

export type MakerPayoutTaxType = 'kr_individual_3_3' | 'kr_business_vat' | 'global_usd';
export type PayoutRequestKind = 'cash' | 'credit_bonus';
export type PayoutRequestStatus = 'pending_review' | 'approved' | 'paid' | 'rejected';

export const KR_MIN_CASH_PAYOUT_KRW = 30_000;
export const GLOBAL_MIN_CASH_PAYOUT_KRW = GLOBAL_SUBSCRIPTION_GUARDRAILS.globalMakerMinWithdrawalUsd * COST_ASSUMPTIONS.krwPerUsd;
export const MIN_CREDIT_BONUS_CONVERSION_KRW = 1_000;
export const CREDIT_BONUS_MULTIPLIER = GLOBAL_SUBSCRIPTION_GUARDRAILS.makerCreditConversionBonusMultiplier;

export interface MakerPayoutProfileView {
  taxType: MakerPayoutTaxType;
  countryCode: string;
  legalName: string;
  bankCode: string | null;
  bankName: string | null;
  accountNumberMasked: string | null;
  taxIdMasked: string | null;
  globalPayoutMethod: 'paypal' | 'wise' | 'stripe_connect' | null;
  globalPayoutHandle: string | null;
  verifiedAt: string | null;
  updatedAt: string;
}

export interface MakerPayoutRequestView {
  id: string;
  creatorId: string;
  handle: string | null;
  kind: PayoutRequestKind;
  taxType: MakerPayoutTaxType | 'credit_bonus';
  grossKrw: number;
  withholdingTaxKrw: number;
  vatInvoiceKrw: number;
  netPayoutKrw: number;
  bonusCreditsGranted: number;
  status: PayoutRequestStatus;
  destinationSummary: string;
  adminNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
  paidAt: string | null;
}

export interface MakerPayoutSummary {
  schemaReady: boolean;
  isCompanyAccount: boolean;
  profile: MakerPayoutProfileView | null;
  accruedKrw: number;
  reservedKrw: number;
  paidTotalKrw: number;
  convertedCreditsTotal: number;
  creditRoyaltyCount: number;
  minCashPayoutKrw: number;
  minCreditConversionKrw: number;
  bonusMultiplier: number;
  requests: MakerPayoutRequestView[];
}

export function calculateCashTaxBreakdown(grossKrw: number, taxType: MakerPayoutTaxType): {
  withholdingTaxKrw: number;
  vatInvoiceKrw: number;
  netPayoutKrw: number;
} {
  const gross = Math.max(0, Math.floor(grossKrw));
  if (taxType === 'kr_business_vat') {
    const vatInvoiceKrw = Math.floor(gross * 0.1);
    return { withholdingTaxKrw: 0, vatInvoiceKrw, netPayoutKrw: gross + vatInvoiceKrw };
  }
  if (taxType === 'global_usd') {
    return { withholdingTaxKrw: 0, vatInvoiceKrw: 0, netPayoutKrw: gross };
  }
  // Korean 3.3% withholding tax: 3.0% income tax + 0.3% local income tax, each truncated to 10 KRW per 국세기본법.
  const incomeTax = Math.floor((gross * 0.03) / 10) * 10;
  const localTax = Math.floor((gross * 0.003) / 10) * 10;
  const withholdingTaxKrw = incomeTax + localTax;
  return { withholdingTaxKrw, vatInvoiceKrw: 0, netPayoutKrw: Math.max(0, gross - withholdingTaxKrw) };
}

export const payoutOpsSchemaReady = oncePerDatabase(async (sql: SqlRunner): Promise<boolean> => {
  try {
    const { rows } = await sql.query<{ ok: boolean }>(
      `select (
        to_regclass('public.platform_payout_profiles') is not null
        and to_regclass('public.platform_payout_requests') is not null
        and to_regclass('public.platform_credit_royalties') is not null
      ) as ok`,
    );
    return Boolean(rows[0]?.ok);
  } catch {
    return false;
  }
});

export interface TemplateMakerRoyaltyMeta {
  formatId: string;
  creatorId: string;
  royaltyKrw: number;
  isCompany: boolean;
}

export async function loadTemplateMakerRoyaltyMeta(
  sql: SqlRunner,
  promptId: string | null | undefined,
): Promise<TemplateMakerRoyaltyMeta | null> {
  if (!promptId) return null;
  try {
    const { rows } = await sql.query<{
      format_id: string;
      creator_id: string;
      royalty_krw: number | null;
      payout: string | null;
    }>(
      `select f.id as format_id, f.user_id as creator_id, f.royalty_krw, c.payout
         from platform_formats f
         join platform_creators c on c.user_id = f.user_id
        where f.template_id = $1 and f.status = 'accepted' and c.active = true
        limit 1`,
      [promptId],
    );
    const row = rows[0];
    if (!row) return null;
    const isCompany = row.payout === 'company';
    return {
      formatId: row.format_id,
      creatorId: row.creator_id,
      royaltyKrw: isCompany ? 0 : Math.max(0, Number(row.royalty_krw ?? 0)),
      isCompany,
    };
  } catch {
    return null;
  }
}

export async function recordCreditRenderRoyalty(
  sql: SqlRunner,
  input: {
    renderId: string;
    creatorId: string;
    formatId?: string | null;
    promptId?: string | null;
    sourceChannel: 'subscription' | 'credit_pack' | 'store_iap' | 'one_time';
    creditsCharged: number;
    baseCredits: number;
    raiseCredits: number;
    providerUsd: number;
  },
): Promise<{ recorded: boolean; creatorShareKrw: number }> {
  if (!(await payoutOpsSchemaReady(sql))) return { recorded: false, creatorShareKrw: 0 };
  if (!Number.isSafeInteger(input.creditsCharged) || input.creditsCharged <= 0) {
    return { recorded: false, creatorShareKrw: 0 };
  }
  const creatorRow = await sql.query<{ payout: string | null }>(
    `select payout from platform_creators where user_id = $1 and active = true limit 1`,
    [input.creatorId],
  );
  if (creatorRow.rows.length === 0) return { recorded: false, creatorShareKrw: 0 };
  const isCompany = creatorRow.rows[0]!.payout === 'company';

  const netRevenueKrw = Math.round(input.creditsCharged * CREDIT_NET_KRW);
  const providerCostKrw = Math.round(Math.max(0, input.providerUsd) * COST_ASSUMPTIONS.krwPerUsd);
  const split = marginSplit({
    revenue: netRevenueKrw,
    tax: 0,
    fees: 0,
    providerCost: providerCostKrw,
    creator: !isCompany,
  });
  const distributableMarginKrw = split.margin;

  const inserted = await sql.query<{ id: string }>(
    `insert into platform_credit_royalties (
       render_id, creator_id, format_id, prompt_id, source_channel,
       credits_charged, base_credits, raise_credits,
       net_revenue_krw, provider_cost_krw, distributable_margin_krw,
       creator_share_krw, studio_share_krw, status
     ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'accrued')
     on conflict (render_id) do nothing
     returning id`,
    [
      input.renderId,
      input.creatorId,
      input.formatId ?? null,
      input.promptId ?? null,
      input.sourceChannel,
      input.creditsCharged,
      Math.max(1, input.baseCredits),
      Math.max(0, input.raiseCredits),
      netRevenueKrw,
      providerCostKrw,
      distributableMarginKrw,
      split.creator,
      split.platform,
    ],
  );
  return { recorded: inserted.rows.length > 0, creatorShareKrw: split.creator };
}

export async function loadMakerPayoutSummary(
  sql: SqlRunner,
  creatorId: string,
): Promise<MakerPayoutSummary> {
  const ready = await payoutOpsSchemaReady(sql);
  const creatorRes = await sql
    .query<{ payout: string | null }>(`select payout from platform_creators where user_id = $1 limit 1`, [creatorId])
    .catch(() => ({ rows: [] as Array<{ payout: string | null }> }));
  const isCompanyAccount = creatorRes.rows[0]?.payout === 'company';

  if (!ready) {
    return {
      schemaReady: false,
      isCompanyAccount,
      profile: null,
      accruedKrw: 0,
      reservedKrw: 0,
      paidTotalKrw: 0,
      convertedCreditsTotal: 0,
      creditRoyaltyCount: 0,
      minCashPayoutKrw: KR_MIN_CASH_PAYOUT_KRW,
      minCreditConversionKrw: MIN_CREDIT_BONUS_CONVERSION_KRW,
      bonusMultiplier: CREDIT_BONUS_MULTIPLIER,
      requests: [],
    };
  }

  const [profileRes, totalsRes, reqRes] = await Promise.all([
    sql.query<{
      tax_type: MakerPayoutTaxType;
      country_code: string;
      legal_name: string;
      bank_code: string | null;
      bank_name: string | null;
      account_number_masked: string | null;
      tax_id_masked: string | null;
      global_payout_method: 'paypal' | 'wise' | 'stripe_connect' | null;
      global_payout_handle: string | null;
      verified_at: Date | string | null;
      updated_at: Date | string;
    }>(`select tax_type, country_code, legal_name, bank_code, bank_name, account_number_masked, tax_id_masked, global_payout_method, global_payout_handle, verified_at, updated_at from platform_payout_profiles where creator_id = $1`, [creatorId]),
    sql.query<{
      accrued_krw: string;
      reserved_krw: string;
      paid_krw: string;
      royalty_count: string;
    }>(
      `select
         coalesce(sum(creator_share_krw) filter (where status = 'accrued'), 0)::text as accrued_krw,
         coalesce(sum(creator_share_krw) filter (where status = 'reserved_for_payout'), 0)::text as reserved_krw,
         coalesce(sum(creator_share_krw) filter (where status = 'paid'), 0)::text as paid_krw,
         count(*)::text as royalty_count
       from platform_credit_royalties
       where creator_id = $1`,
      [creatorId],
    ),
    sql.query<{
      id: string;
      creator_id: string;
      kind: PayoutRequestKind;
      tax_type: MakerPayoutTaxType | 'credit_bonus';
      gross_krw: number;
      withholding_tax_krw: number;
      vat_invoice_krw: number;
      net_payout_krw: number;
      bonus_credits_granted: number;
      status: PayoutRequestStatus;
      destination_summary: string;
      admin_note: string | null;
      created_at: Date | string;
      reviewed_at: Date | string | null;
      paid_at: Date | string | null;
    }>(
      `select id, creator_id, kind, tax_type, gross_krw, withholding_tax_krw, vat_invoice_krw,
              net_payout_krw, bonus_credits_granted, status, destination_summary, admin_note,
              created_at, reviewed_at, paid_at
         from platform_payout_requests
        where creator_id = $1
        order by created_at desc
        limit 25`,
      [creatorId],
    ),
  ]);

  const prof = profileRes.rows[0] ?? null;
  const profile: MakerPayoutProfileView | null = prof
    ? {
        taxType: prof.tax_type,
        countryCode: prof.country_code,
        legalName: prof.legal_name,
        bankCode: prof.bank_code,
        bankName: prof.bank_name,
        accountNumberMasked: prof.account_number_masked,
        taxIdMasked: prof.tax_id_masked,
        globalPayoutMethod: prof.global_payout_method,
        globalPayoutHandle: prof.global_payout_handle,
        verifiedAt: prof.verified_at ? new Date(prof.verified_at).toISOString() : null,
        updatedAt: new Date(prof.updated_at).toISOString(),
      }
    : null;

  const minCashPayoutKrw =
    profile?.taxType === 'global_usd' ? GLOBAL_MIN_CASH_PAYOUT_KRW : KR_MIN_CASH_PAYOUT_KRW;
  const convertedCreditsTotal = reqRes.rows
    .filter((r) => r.kind === 'credit_bonus' && r.status === 'paid')
    .reduce((sum, r) => sum + Number(r.bonus_credits_granted || 0), 0);

  return {
    schemaReady: true,
    isCompanyAccount,
    profile,
    accruedKrw: Number(totalsRes.rows[0]?.accrued_krw ?? 0),
    reservedKrw: Number(totalsRes.rows[0]?.reserved_krw ?? 0),
    paidTotalKrw: Number(totalsRes.rows[0]?.paid_krw ?? 0),
    convertedCreditsTotal,
    creditRoyaltyCount: Number(totalsRes.rows[0]?.royalty_count ?? 0),
    minCashPayoutKrw,
    minCreditConversionKrw: MIN_CREDIT_BONUS_CONVERSION_KRW,
    bonusMultiplier: CREDIT_BONUS_MULTIPLIER,
    requests: reqRes.rows.map((r) => ({
      id: r.id,
      creatorId: r.creator_id,
      handle: null,
      kind: r.kind,
      taxType: r.tax_type,
      grossKrw: Number(r.gross_krw),
      withholdingTaxKrw: Number(r.withholding_tax_krw),
      vatInvoiceKrw: Number(r.vat_invoice_krw),
      netPayoutKrw: Number(r.net_payout_krw),
      bonusCreditsGranted: Number(r.bonus_credits_granted),
      status: r.status,
      destinationSummary: r.destination_summary,
      adminNote: r.admin_note,
      createdAt: new Date(r.created_at).toISOString(),
      reviewedAt: r.reviewed_at ? new Date(r.reviewed_at).toISOString() : null,
      paidAt: r.paid_at ? new Date(r.paid_at).toISOString() : null,
    })),
  };
}

export async function saveMakerPayoutProfile(
  sql: SqlRunner,
  creatorId: string,
  input: {
    taxType: MakerPayoutTaxType;
    countryCode: string;
    legalName: string;
    bankCode?: string | null;
    bankName?: string | null;
    accountNumber?: string | null;
    taxId?: string | null;
    globalPayoutMethod?: 'paypal' | 'wise' | 'stripe_connect' | null;
    globalPayoutHandle?: string | null;
  },
): Promise<{ ok: true; profile: MakerPayoutProfileView } | { ok: false; code: string }> {
  if (!(await payoutOpsSchemaReady(sql))) return { ok: false, code: 'schema_not_ready' };
  const legalName = input.legalName.trim();
  const countryCode = input.countryCode.trim().toUpperCase();
  if (!legalName || legalName.length > 80) return { ok: false, code: 'invalid_legal_name' };
  if (!/^[A-Z]{2}$/.test(countryCode)) return { ok: false, code: 'invalid_country' };

  const isGlobal = input.taxType === 'global_usd';
  const bankName = input.bankName?.trim() || null;
  const bankCode = input.bankCode?.trim() || null;
  const rawAccount = input.accountNumber?.trim() || null;
  const rawTaxId = input.taxId?.trim() || null;
  const globalMethod = input.globalPayoutMethod ?? null;
  const globalHandle = input.globalPayoutHandle?.trim() || null;

  if (!isGlobal && (!bankName || !rawAccount)) {
    return { ok: false, code: 'bank_details_required' };
  }
  if (isGlobal && (!globalMethod || !globalHandle)) {
    return { ok: false, code: 'global_payout_required' };
  }

  const accountMasked = rawAccount ? maskBankAccount(rawAccount) : null;
  const accountEnc = rawAccount ? encryptPayoutSecret(rawAccount) : null;
  const taxIdMasked = rawTaxId ? maskTaxId(rawTaxId) : null;
  const taxIdEnc = rawTaxId ? encryptPayoutSecret(rawTaxId) : null;

  await sql.query(
    `insert into platform_payout_profiles (
       creator_id, tax_type, country_code, legal_name,
       bank_code, bank_name, account_number_masked, account_number_enc,
       tax_id_masked, tax_id_enc, global_payout_method, global_payout_handle, updated_at
     ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now())
     on conflict (creator_id) do update set
       tax_type = excluded.tax_type,
       country_code = excluded.country_code,
       legal_name = excluded.legal_name,
       bank_code = excluded.bank_code,
       bank_name = excluded.bank_name,
       account_number_masked = coalesce(excluded.account_number_masked, platform_payout_profiles.account_number_masked),
       account_number_enc = coalesce(excluded.account_number_enc, platform_payout_profiles.account_number_enc),
       tax_id_masked = coalesce(excluded.tax_id_masked, platform_payout_profiles.tax_id_masked),
       tax_id_enc = coalesce(excluded.tax_id_enc, platform_payout_profiles.tax_id_enc),
       global_payout_method = excluded.global_payout_method,
       global_payout_handle = excluded.global_payout_handle,
       updated_at = now()`,
    [
      creatorId,
      input.taxType,
      countryCode,
      legalName,
      bankCode,
      bankName,
      accountMasked,
      accountEnc,
      taxIdMasked,
      taxIdEnc,
      globalMethod,
      globalHandle,
    ],
  );
  const summary = await loadMakerPayoutSummary(sql, creatorId);
  return { ok: true, profile: summary.profile! };
}

export async function requestMakerPayout(
  sql: SqlRunner,
  creatorId: string,
  kind: PayoutRequestKind,
  now = new Date(),
): Promise<{ ok: true; requestId: string; grossKrw: number; netPayoutKrw: number; bonusCreditsGranted: number } | { ok: false; code: string }> {
  if (!(await payoutOpsSchemaReady(sql))) return { ok: false, code: 'schema_not_ready' };

  return sql.transaction(async (tx) => {
    const creatorRes = await tx.query<{ payout: string | null }>(
      `select payout from platform_creators where user_id = $1 and active = true for update`,
      [creatorId],
    );
    if (creatorRes.rows.length === 0) return { ok: false, code: 'not_a_maker' };
    if (creatorRes.rows[0]!.payout === 'company') return { ok: false, code: 'company_account' };

    const accruedRes = await tx.query<{ id: string; creator_share_krw: number }>(
      `select id, creator_share_krw from platform_credit_royalties
        where creator_id = $1 and status = 'accrued'
        for update`,
      [creatorId],
    );
    const grossKrw = accruedRes.rows.reduce((sum, r) => sum + Number(r.creator_share_krw), 0);
    const royaltyIds = accruedRes.rows.map((r) => r.id);

    if (kind === 'credit_bonus') {
      if (grossKrw < MIN_CREDIT_BONUS_CONVERSION_KRW) {
        return { ok: false, code: 'below_minimum' };
      }
      const bonusCredits = Math.floor((grossKrw * CREDIT_BONUS_MULTIPLIER) / CREDIT_NET_KRW);
      if (bonusCredits <= 0) return { ok: false, code: 'below_minimum' };
      const reqId = randomUUID();
      await tx.query(
        `insert into platform_payout_requests (
           id, creator_id, kind, tax_type, gross_krw, withholding_tax_krw, vat_invoice_krw,
           net_payout_krw, bonus_credits_granted, status, destination_summary, reviewed_at, paid_at
         ) values ($1, $2, 'credit_bonus', 'credit_bonus', $3, 0, 0, 0, $4, 'paid', 'TWINGS +10% 크레딧 전환', $5, $5)`,
        [reqId, creatorId, grossKrw, bonusCredits, now],
      );
      await tx.query(
        `update platform_credit_royalties
            set status = 'converted_to_credits', payout_request_id = $2, settled_at = $3
          where id = any($1::uuid[])`,
        [royaltyIds, reqId, now],
      );
      // Credit directly into `user_credit_packs` (usable immediately in Twing Studio & template renders).
      const packsReady = await tx.query<{ ok: boolean }>(`select to_regclass('public.user_credit_packs') is not null as ok`);
      if (packsReady.rows[0]?.ok) {
        const expiresAt = new Date(now.getTime() + FREESTYLE_PACK_VALIDITY_DAYS * 86_400_000);
        await tx.query(
          `insert into user_credit_packs (
             id, order_id, user_id, environment, credits_total, credits_reserved, credits_consumed,
             status, source, payout_request_id, expires_at, created_at, updated_at
           ) values ($1, null, $2, 'live', $3, 0, 0, 'active', 'maker_royalty_bonus', $4, $5, $6, $6)`,
          [randomUUID(), creatorId, bonusCredits, reqId, expiresAt, now],
        );
      }
      return { ok: true, requestId: reqId, grossKrw, netPayoutKrw: 0, bonusCreditsGranted: bonusCredits };
    }

    // Cash withdrawal: requires saved payout profile & minimum threshold.
    const profRes = await tx.query<{
      tax_type: MakerPayoutTaxType;
      bank_name: string | null;
      account_number_masked: string | null;
      global_payout_method: string | null;
      global_payout_handle: string | null;
    }>(
      `select tax_type, bank_name, account_number_masked, global_payout_method, global_payout_handle
         from platform_payout_profiles where creator_id = $1`,
      [creatorId],
    );
    const prof = profRes.rows[0];
    if (!prof) return { ok: false, code: 'payout_profile_required' };
    const minKrw = prof.tax_type === 'global_usd' ? GLOBAL_MIN_CASH_PAYOUT_KRW : KR_MIN_CASH_PAYOUT_KRW;
    if (grossKrw < minKrw) return { ok: false, code: 'below_minimum' };

    const tax = calculateCashTaxBreakdown(grossKrw, prof.tax_type);
    const dest =
      prof.tax_type === 'global_usd'
        ? `${prof.global_payout_method ?? 'global'} · ${prof.global_payout_handle ?? ''}`
        : `${prof.bank_name ?? ''} ${prof.account_number_masked ?? ''}`.trim();

    const reqId = randomUUID();
    await tx.query(
      `insert into platform_payout_requests (
         id, creator_id, kind, tax_type, gross_krw, withholding_tax_krw, vat_invoice_krw,
         net_payout_krw, bonus_credits_granted, status, destination_summary, created_at, updated_at
       ) values ($1, $2, 'cash', $3, $4, $5, $6, $7, 0, 'pending_review', $8, $9, $9)`,
      [reqId, creatorId, prof.tax_type, grossKrw, tax.withholdingTaxKrw, tax.vatInvoiceKrw, tax.netPayoutKrw, dest, now],
    );
    await tx.query(
      `update platform_credit_royalties
          set status = 'reserved_for_payout', payout_request_id = $2
        where id = any($1::uuid[])`,
      [royaltyIds, reqId],
    );
    return { ok: true, requestId: reqId, grossKrw, netPayoutKrw: tax.netPayoutKrw, bonusCreditsGranted: 0 };
  });
}

export async function listPendingPayoutRequestsForAdmin(sql: SqlRunner): Promise<MakerPayoutRequestView[]> {
  if (!(await payoutOpsSchemaReady(sql))) return [];
  const { rows } = await sql.query<{
    id: string;
    creator_id: string;
    handle: string | null;
    kind: PayoutRequestKind;
    tax_type: MakerPayoutTaxType | 'credit_bonus';
    gross_krw: number;
    withholding_tax_krw: number;
    vat_invoice_krw: number;
    net_payout_krw: number;
    bonus_credits_granted: number;
    status: PayoutRequestStatus;
    destination_summary: string;
    admin_note: string | null;
    created_at: Date | string;
    reviewed_at: Date | string | null;
    paid_at: Date | string | null;
  }>(
    `select r.id, r.creator_id, c.handle, r.kind, r.tax_type, r.gross_krw, r.withholding_tax_krw,
            r.vat_invoice_krw, r.net_payout_krw, r.bonus_credits_granted, r.status,
            r.destination_summary, r.admin_note, r.created_at, r.reviewed_at, r.paid_at
       from platform_payout_requests r
       left join platform_creators c on c.user_id = r.creator_id
      order by case r.status when 'pending_review' then 0 when 'approved' then 1 else 2 end, r.created_at desc
      limit 100`,
  );
  return rows.map((r) => ({
    id: r.id,
    creatorId: r.creator_id,
    handle: r.handle,
    kind: r.kind,
    taxType: r.tax_type,
    grossKrw: Number(r.gross_krw),
    withholdingTaxKrw: Number(r.withholding_tax_krw),
    vatInvoiceKrw: Number(r.vat_invoice_krw),
    netPayoutKrw: Number(r.net_payout_krw),
    bonusCreditsGranted: Number(r.bonus_credits_granted),
    status: r.status,
    destinationSummary: r.destination_summary,
    adminNote: r.admin_note,
    createdAt: new Date(r.created_at).toISOString(),
    reviewedAt: r.reviewed_at ? new Date(r.reviewed_at).toISOString() : null,
    paidAt: r.paid_at ? new Date(r.paid_at).toISOString() : null,
  }));
}

export async function reviewPayoutRequestByAdmin(
  sql: SqlRunner,
  input: {
    requestId: string;
    adminUserId: string | null;
    decision: 'approved' | 'paid' | 'rejected';
    adminNote?: string | null;
  },
  now = new Date(),
): Promise<{ ok: true } | { ok: false; code: string }> {
  if (!(await payoutOpsSchemaReady(sql))) return { ok: false, code: 'schema_not_ready' };
  return sql.transaction(async (tx) => {
    const cur = await tx.query<{ id: string; status: PayoutRequestStatus; kind: PayoutRequestKind }>(
      `select id, status, kind from platform_payout_requests where id = $1 for update`,
      [input.requestId],
    );
    const row = cur.rows[0];
    if (!row) return { ok: false, code: 'not_found' };
    if (row.kind !== 'cash' || row.status === 'paid' || row.status === 'rejected') {
      return { ok: false, code: 'not_transitionable' };
    }
    const note = input.adminNote?.trim().slice(0, 400) || null;
    await tx.query(
      `update platform_payout_requests
          set status = $2,
              admin_note = coalesce($3, admin_note),
              reviewed_by = coalesce($4, reviewed_by),
              reviewed_at = coalesce(reviewed_at, $5),
              paid_at = case when $2 = 'paid' then $5 else paid_at end,
              updated_at = $5
        where id = $1`,
      [row.id, input.decision, note, input.adminUserId, now],
    );
    if (input.decision === 'paid') {
      await tx.query(
        `update platform_credit_royalties
            set status = 'paid', settled_at = $2
          where payout_request_id = $1`,
        [row.id, now],
      );
    } else if (input.decision === 'rejected') {
      // Automatically release reserved royalties back to maker's withdrawable balance.
      await tx.query(
        `update platform_credit_royalties
            set status = 'accrued', payout_request_id = null
          where payout_request_id = $1`,
        [row.id],
      );
    }
    return { ok: true };
  });
}
