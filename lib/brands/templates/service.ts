import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Viewer } from '@/lib/auth/identity';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { campaignOpsV2Ready } from '@/lib/campaigns/ops-v2-schema';

export type TemplatePassStatus = 'draft' | 'active' | 'paused' | 'closed';

export interface TemplatePassView {
  id: string;
  organizationId: string;
  organizationName: string;
  projectId: string | null;
  code: string;
  title: string;
  styleSlug: string;
  contractTitle: string;
  contractBody: string;
  contractVersion: string;
  usageScope: string;
  maxSeats: number;
  perSeatFeeUsdCents: number;
  perSeatFeeKrw: number;
  buildFeeKrw: number | null;
  expiresAt: string | null;
  status: TemplatePassStatus;
  signedCount: number;
  usedCount: number;
  createdAt: string;
}

export interface SignedTemplateContractView {
  id: string;
  passId: string;
  organizationId: string;
  userId: string;
  signerName: string;
  snsHandle: string | null;
  contractVersion: string;
  portraitConsentAccepted: boolean;
  signedAt: string;
  seatUsageId: string | null;
  seatFeeUsdCents: number | null;
  seatBillingStatus: string | null;
  renderJobId: string | null;
}

export interface UserTemplateContractSummary {
  contractId: string;
  passCode: string;
  passTitle: string;
  styleSlug: string;
  organizationName: string;
  contractTitle: string;
  signedAt: string;
  seatUsed: boolean;
}

export type TemplatePassOutcome<T> =
  | ({ ok: true } & T)
  | {
      ok: false;
      code:
        | 'unavailable'
        | 'sign_in_required'
        | 'not_found'
        | 'expired'
        | 'seats_full'
        | 'invalid'
        | 'forbidden'
        | 'contract_required';
      detail?: string;
    };

export const SignTemplateContractSchema = z
  .object({
    signerName: z.string().trim().min(1).max(80),
    snsHandle: z
      .string()
      .trim()
      .max(80)
      .transform((v) => v.replace(/^@+/, '').trim())
      .optional(),
    portraitConsentAccepted: z.literal(true),
  })
  .strict();

export const CreateTemplatePassSchema = z
  .object({
    organizationId: z.string().uuid(),
    projectId: z.string().uuid().nullable().optional(),
    code: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{8,48}$/)
      .optional(),
    title: z.string().trim().min(2).max(120),
    styleSlug: z.string().trim().min(1).max(80),
    contractTitle: z.string().trim().min(2).max(160),
    contractBody: z.string().trim().min(20).max(20000),
    usageScope: z.string().trim().max(500).default(''),
    maxSeats: z.number().int().min(1).max(5000).default(30),
    perSeatFeeUsdCents: z.number().int().min(0).max(1_000_000).default(3000),
    perSeatFeeKrw: z.number().int().min(0).max(100_000_000).default(42000),
    buildFeeKrw: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
    expiresAt: z.string().datetime().nullable().optional(),
  })
  .strict();

function toIso(v: unknown): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString();
}

export function hashContractBody(body: string): string {
  return createHash('sha256').update(body).digest('hex').slice(0, 12);
}

function mapPassRow(r: Record<string, unknown>): TemplatePassView {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    organizationName: String(r.organization_name ?? ''),
    projectId: r.project_id ? String(r.project_id) : null,
    code: String(r.code),
    title: String(r.title),
    styleSlug: String(r.style_slug),
    contractTitle: String(r.contract_title),
    contractBody: String(r.contract_body),
    contractVersion: String(r.contract_version),
    usageScope: String(r.usage_scope ?? ''),
    maxSeats: Number(r.max_seats),
    perSeatFeeUsdCents: Number(r.per_seat_fee_usd_cents),
    perSeatFeeKrw: Number(r.per_seat_fee_krw),
    buildFeeKrw: r.build_fee_krw == null ? null : Number(r.build_fee_krw),
    expiresAt: toIso(r.expires_at),
    status: r.status as TemplatePassStatus,
    signedCount: Number(r.signed_count ?? 0),
    usedCount: Number(r.used_count ?? 0),
    createdAt: toIso(r.created_at) ?? '',
  };
}

export async function createTemplatePass(
  sql: SqlRunner,
  actorId: string,
  rawInput: unknown,
): Promise<TemplatePassOutcome<{ pass: TemplatePassView }>> {
  if (!(await campaignOpsV2Ready(sql))) return { ok: false, code: 'unavailable' };
  const parsed = CreateTemplatePassSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, code: 'invalid', detail: parsed.error.issues[0]?.message ?? 'invalid' };
  }
  const v = parsed.data;
  const code = v.code || randomBytes(9).toString('base64url');
  const id = randomUUID();
  const version = hashContractBody(v.contractBody);

  await sql.query(
    `insert into brand_template_passes
       (id, organization_id, project_id, code, title, style_slug, contract_title, contract_body,
        contract_version, usage_scope, max_seats, per_seat_fee_usd_cents, per_seat_fee_krw,
        build_fee_krw, expires_at, status, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::timestamptz, 'active', $16)`,
    [
      id,
      v.organizationId,
      v.projectId ?? null,
      code,
      v.title,
      v.styleSlug,
      v.contractTitle,
      v.contractBody,
      version,
      v.usageScope,
      v.maxSeats,
      v.perSeatFeeUsdCents,
      v.perSeatFeeKrw,
      v.buildFeeKrw ?? null,
      v.expiresAt ?? null,
      actorId,
    ],
  );
  const { rows } = await sql.query<Record<string, unknown>>(
    `select p.*, o.name as organization_name, 0::int as signed_count, 0::int as used_count
       from brand_template_passes p
       join brand_organizations o on o.id = p.organization_id
      where p.id = $1`,
    [id],
  );
  return { ok: true, pass: mapPassRow(rows[0]!) };
}

export async function listOrgTemplatePasses(
  sql: SqlRunner,
  organizationId: string,
): Promise<{ passes: TemplatePassView[]; contracts: SignedTemplateContractView[] }> {
  if (!(await campaignOpsV2Ready(sql))) return { passes: [], contracts: [] };
  const [passRes, contractRes] = await Promise.all([
    sql.query<Record<string, unknown>>(
      `select p.*,
              o.name as organization_name,
              (select count(*)::int from brand_template_contracts c where c.pass_id = p.id) as signed_count,
              (select count(*)::int from brand_template_seat_usages u where u.pass_id = p.id) as used_count
         from brand_template_passes p
         join brand_organizations o on o.id = p.organization_id
        where p.organization_id = $1
        order by p.created_at desc`,
      [organizationId],
    ),
    sql.query<Record<string, unknown>>(
      `select c.*,
              u.id as seat_usage_id,
              u.fee_usd_cents as seat_fee_usd_cents,
              u.billing_status as seat_billing_status,
              u.render_job_id
         from brand_template_contracts c
         left join brand_template_seat_usages u
           on u.pass_id = c.pass_id and u.user_id = c.user_id
        where c.organization_id = $1
        order by c.signed_at desc
        limit 200`,
      [organizationId],
    ),
  ]);

  return {
    passes: passRes.rows.map(mapPassRow),
    contracts: contractRes.rows.map((r) => ({
      id: String(r.id),
      passId: String(r.pass_id),
      organizationId: String(r.organization_id),
      userId: String(r.user_id),
      signerName: String(r.signer_name),
      snsHandle: r.sns_handle ? String(r.sns_handle) : null,
      contractVersion: String(r.contract_version),
      portraitConsentAccepted: r.portrait_consent_accepted === true,
      signedAt: toIso(r.signed_at) ?? '',
      seatUsageId: r.seat_usage_id ? String(r.seat_usage_id) : null,
      seatFeeUsdCents: r.seat_fee_usd_cents == null ? null : Number(r.seat_fee_usd_cents),
      seatBillingStatus: r.seat_billing_status ? String(r.seat_billing_status) : null,
      renderJobId: r.render_job_id ? String(r.render_job_id) : null,
    })),
  };
}

export async function loadTemplatePassForViewer(
  sql: SqlRunner,
  code: string,
  userId: string | null,
  now = new Date(),
): Promise<{
  pass: TemplatePassView;
  expired: boolean;
  seatsFull: boolean;
  contract: SignedTemplateContractView | null;
} | null> {
  if (!(await campaignOpsV2Ready(sql))) return null;
  if (!/^[A-Za-z0-9_-]{8,48}$/.test(code)) return null;

  const row = (
    await sql.query<Record<string, unknown>>(
      `select p.*,
              o.name as organization_name,
              (select count(*)::int from brand_template_contracts c where c.pass_id = p.id) as signed_count,
              (select count(*)::int from brand_template_seat_usages u where u.pass_id = p.id) as used_count
         from brand_template_passes p
         join brand_organizations o on o.id = p.organization_id
        where p.code = $1`,
      [code],
    )
  ).rows[0];
  if (!row) return null;
  const pass = mapPassRow(row);
  const expired =
    pass.status !== 'active' || (pass.expiresAt !== null && Date.parse(pass.expiresAt) <= now.getTime());

  let contract: SignedTemplateContractView | null = null;
  if (userId) {
    const cRow = (
      await sql.query<Record<string, unknown>>(
        `select c.*,
                u.id as seat_usage_id,
                u.fee_usd_cents as seat_fee_usd_cents,
                u.billing_status as seat_billing_status,
                u.render_job_id
           from brand_template_contracts c
           left join brand_template_seat_usages u
             on u.pass_id = c.pass_id and u.user_id = c.user_id
          where c.pass_id = $1 and c.user_id = $2`,
        [pass.id, userId],
      )
    ).rows[0];
    if (cRow) {
      contract = {
        id: String(cRow.id),
        passId: String(cRow.pass_id),
        organizationId: String(cRow.organization_id),
        userId: String(cRow.user_id),
        signerName: String(cRow.signer_name),
        snsHandle: cRow.sns_handle ? String(cRow.sns_handle) : null,
        contractVersion: String(cRow.contract_version),
        portraitConsentAccepted: cRow.portrait_consent_accepted === true,
        signedAt: toIso(cRow.signed_at) ?? '',
        seatUsageId: cRow.seat_usage_id ? String(cRow.seat_usage_id) : null,
        seatFeeUsdCents: cRow.seat_fee_usd_cents == null ? null : Number(cRow.seat_fee_usd_cents),
        seatBillingStatus: cRow.seat_billing_status ? String(cRow.seat_billing_status) : null,
        renderJobId: cRow.render_job_id ? String(cRow.render_job_id) : null,
      };
    }
  }

  return {
    pass,
    expired,
    seatsFull: !contract && pass.signedCount >= pass.maxSeats,
    contract,
  };
}

export async function signTemplatePassContract(
  deps: { sql: SqlRunner; now?: Date },
  viewer: Viewer,
  code: string,
  rawInput: unknown,
): Promise<TemplatePassOutcome<{ contractId: string }>> {
  if (!viewer.userId) return { ok: false, code: 'sign_in_required' };
  if (!(await campaignOpsV2Ready(deps.sql))) return { ok: false, code: 'unavailable' };
  const parsed = SignTemplateContractSchema.safeParse(rawInput);
  if (!parsed.success) return { ok: false, code: 'invalid' };
  const userId = viewer.userId;
  const now = deps.now ?? new Date();

  try {
    return await deps.sql.transaction(async (tx) => {
      const pass = (
        await tx.query<Record<string, unknown>>(
          `select * from brand_template_passes where code = $1 for update`,
          [code],
        )
      ).rows[0];
      if (!pass) return { ok: false as const, code: 'not_found' as const };
      if (
        pass.status !== 'active' ||
        (pass.expires_at && Date.parse(toIso(pass.expires_at)!) <= now.getTime())
      ) {
        return { ok: false as const, code: 'expired' as const };
      }

      const existing = (
        await tx.query<{ id: string }>(
          `select id from brand_template_contracts where pass_id = $1 and user_id = $2`,
          [pass.id, userId],
        )
      ).rows[0];
      if (existing) {
        return { ok: true as const, contractId: existing.id };
      }

      const count = (
        await tx.query<{ n: number }>(
          `select count(*)::int as n from brand_template_contracts where pass_id = $1`,
          [pass.id],
        )
      ).rows[0]!.n;
      if (count >= Number(pass.max_seats)) {
        return { ok: false as const, code: 'seats_full' as const };
      }

      const contractId = randomUUID();
      await tx.query(
        `insert into brand_template_contracts
           (id, pass_id, organization_id, user_id, signer_name, sns_handle, contract_version,
            contract_snapshot, portrait_consent_accepted, signed_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, true, $9::timestamptz)`,
        [
          contractId,
          pass.id,
          pass.organization_id,
          userId,
          parsed.data.signerName,
          parsed.data.snsHandle ? parsed.data.snsHandle : null,
          pass.contract_version,
          pass.contract_body,
          now.toISOString(),
        ],
      );
      return { ok: true as const, contractId };
    });
  } catch (err) {
    if ((err as { code?: string }).code === '23505') {
      const retry = (
        await deps.sql.query<{ id: string }>(
          `select c.id
             from brand_template_contracts c
             join brand_template_passes p on p.id = c.pass_id
            where p.code = $1 and c.user_id = $2`,
          [code, userId],
        )
      ).rows[0];
      if (retry) return { ok: true, contractId: retry.id };
    }
    throw err;
  }
}

export async function recordTemplatePassSeatUsage(
  deps: { sql: SqlRunner },
  viewer: Viewer,
  code: string,
  renderJobId: string | null,
): Promise<TemplatePassOutcome<{ usageId: string; feeUsdCents: number; feeKrw: number }>> {
  if (!viewer.userId) return { ok: false, code: 'sign_in_required' };
  if (!(await campaignOpsV2Ready(deps.sql))) return { ok: false, code: 'unavailable' };
  const userId = viewer.userId;

  return deps.sql.transaction(async (tx) => {
    const pass = (
      await tx.query<Record<string, unknown>>(
        `select * from brand_template_passes where code = $1 for update`,
        [code],
      )
    ).rows[0];
    if (!pass) return { ok: false as const, code: 'not_found' as const };

    const contract = (
      await tx.query<{ id: string }>(
        `select id from brand_template_contracts where pass_id = $1 and user_id = $2`,
        [pass.id, userId],
      )
    ).rows[0];
    if (!contract) return { ok: false as const, code: 'contract_required' as const };

    if (renderJobId) {
      if (!z.string().uuid().safeParse(renderJobId).success) {
        return { ok: false as const, code: 'invalid' as const };
      }
      const job = (
        await tx.query<{ id: string; user_id: string }>(
          `select id, user_id from render_jobs where id = $1`,
          [renderJobId],
        )
      ).rows[0];
      if (!job || job.user_id !== userId) {
        return { ok: false as const, code: 'forbidden' as const };
      }
    }

    const existing = (
      await tx.query<{ id: string; fee_usd_cents: number; fee_krw: number }>(
        `select id, fee_usd_cents, fee_krw from brand_template_seat_usages
          where pass_id = $1 and user_id = $2`,
        [pass.id, userId],
      )
    ).rows[0];
    if (existing) {
      return {
        ok: true as const,
        usageId: existing.id,
        feeUsdCents: Number(existing.fee_usd_cents),
        feeKrw: Number(existing.fee_krw),
      };
    }

    const usageId = randomUUID();
    const feeUsdCents = Number(pass.per_seat_fee_usd_cents);
    const feeKrw = Number(pass.per_seat_fee_krw);
    await tx.query(
      `insert into brand_template_seat_usages
         (id, pass_id, organization_id, contract_id, user_id, render_job_id, fee_usd_cents, fee_krw)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [usageId, pass.id, pass.organization_id, contract.id, userId, renderJobId, feeUsdCents, feeKrw],
    );
    return { ok: true as const, usageId, feeUsdCents, feeKrw };
  });
}

export async function listUserTemplateContracts(
  sql: SqlRunner,
  userId: string,
): Promise<UserTemplateContractSummary[]> {
  if (!(await campaignOpsV2Ready(sql))) return [];
  const { rows } = await sql.query<Record<string, unknown>>(
    `select c.id as contract_id,
            c.signed_at,
            p.code as pass_code,
            p.title as pass_title,
            p.style_slug,
            p.contract_title,
            o.name as organization_name,
            exists(
              select 1 from brand_template_seat_usages u
               where u.pass_id = p.id and u.user_id = c.user_id
            ) as seat_used
       from brand_template_contracts c
       join brand_template_passes p on p.id = c.pass_id
       join brand_organizations o on o.id = c.organization_id
      where c.user_id = $1
      order by c.signed_at desc
      limit 30`,
    [userId],
  );
  return rows.map((r) => ({
    contractId: String(r.contract_id),
    passCode: String(r.pass_code),
    passTitle: String(r.pass_title),
    styleSlug: String(r.style_slug),
    organizationName: String(r.organization_name),
    contractTitle: String(r.contract_title),
    signedAt: toIso(r.signed_at) ?? '',
    seatUsed: r.seat_used === true,
  }));
}
