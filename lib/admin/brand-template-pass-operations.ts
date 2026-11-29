import { z } from 'zod';
import { campaignOpsV2Ready } from '@/lib/campaigns/ops-v2-schema';
import { createTemplatePass, type TemplatePassStatus } from '@/lib/brands/templates/service';
import { fail, ok, type AdminContext } from './context';
import * as f from './form';
import type { AdminOperation, ParseResult } from './operations';

function parsed<T>(schema: z.ZodType<T>, value: unknown): ParseResult<T> {
  const res = schema.safeParse(value);
  if (res.success) return { ok: true, value: res.data };
  return {
    ok: false,
    detail: res.error.issues.slice(0, 4).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; '),
  };
}

function intOrUndefined(raw: string): number | undefined {
  const cleaned = raw.trim().replace(/[,\s]/g, '');
  if (!cleaned) return undefined;
  const v = Number.parseInt(cleaned, 10);
  return Number.isFinite(v) ? v : undefined;
}

const CreatePassInputSchema = z.object({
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
});

const createPass: AdminOperation<z.infer<typeof CreatePassInputSchema>> = {
  parse(form) {
    const rawExpires = f.str(form, 'expiresAt');
    let expiresAt: string | null | undefined = undefined;
    if (rawExpires) {
      const ms = Date.parse(rawExpires);
      if (!Number.isFinite(ms)) return { ok: false, detail: 'expiresAt: valid ISO datetime required' };
      expiresAt = new Date(ms).toISOString();
    }
    const rawProjectId = f.str(form, 'projectId');
    return parsed(CreatePassInputSchema, {
      organizationId: f.str(form, 'organizationId'),
      projectId: rawProjectId || null,
      code: f.str(form, 'code') || undefined,
      title: f.str(form, 'title'),
      styleSlug: f.str(form, 'styleSlug'),
      contractTitle: f.str(form, 'contractTitle'),
      contractBody: f.text(form, 'contractBody'),
      usageScope: f.text(form, 'usageScope'),
      maxSeats: intOrUndefined(f.str(form, 'maxSeats')) ?? 30,
      perSeatFeeUsdCents: intOrUndefined(f.str(form, 'perSeatFeeUsdCents')) ?? 3000,
      perSeatFeeKrw: intOrUndefined(f.str(form, 'perSeatFeeKrw')) ?? 42000,
      buildFeeKrw: intOrUndefined(f.str(form, 'buildFeeKrw')) ?? null,
      expiresAt,
    });
  },
  async run(ctx: AdminContext, input) {
    if (!(await campaignOpsV2Ready(ctx.sql))) return fail('not_available_yet');
    const res = await createTemplatePass(ctx.sql, ctx.viewer.userId!, input);
    if (!res.ok) {
      if (res.code === 'unavailable') return fail('not_available_yet');
      return fail('invalid', res.detail);
    }
    return ok('created', { detail: res.pass.code, to: '/admin/brand-workspace/templates' });
  },
};

const StatusPassSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(['draft', 'active', 'paused', 'closed'] as const satisfies readonly TemplatePassStatus[]),
});

const statusPass: AdminOperation<z.infer<typeof StatusPassSchema>> = {
  parse(form) {
    return parsed(StatusPassSchema, {
      id: f.str(form, 'id'),
      status: f.str(form, 'status'),
    });
  },
  async run(ctx: AdminContext, input) {
    if (!(await campaignOpsV2Ready(ctx.sql))) return fail('not_available_yet');
    const { rows } = await ctx.sql.query<{ id: string }>(
      `update brand_template_passes set status = $2 where id = $1 returning id`,
      [input.id, input.status],
    );
    if (!rows[0]) return fail('notFound');
    return ok('saved', { to: '/admin/brand-workspace/templates' });
  },
};

export const BRAND_TEMPLATE_PASS_OPERATIONS = {
  'templatePass.create': createPass,
  'templatePass.status': statusPass,
} as const;
