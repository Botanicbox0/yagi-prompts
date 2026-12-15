import { z } from "zod";
import type { AdminOperation } from "./operations";
import { fail, ok } from "./context";
import { str } from "./form";
import { PAYOUT_TAX_TYPES, loadAdminPayouts, payoutHref, type PayoutTaxType } from "./payouts";
import { reviewPayoutRequestByAdmin } from "@/lib/creator-platform/payouts-service";

/**
 * `payout.export` — records an operator's monthly settlement check/export and redirects to the
 * filtered `/admin/payouts` view (docs/ADMIN.md §6 & §7.4).
 */
const ExportPayoutsSchema = z.object({
  month: z
    .string()
    .trim()
    .regex(/^(\d{4}-(0[1-9]|1[0-2]))?$/)
    .default(""),
  taxType: z.enum(PAYOUT_TAX_TYPES).nullable().default(null),
});

const exportPayouts: AdminOperation<z.infer<typeof ExportPayoutsSchema>> = {
  parse(form) {
    const rawTax = str(form, "taxType").trim();
    const parsed = ExportPayoutsSchema.safeParse({
      month: str(form, "month").trim(),
      taxType: (PAYOUT_TAX_TYPES as readonly string[]).includes(rawTax)
        ? (rawTax as PayoutTaxType)
        : null,
    });
    return parsed.success
      ? { ok: true, value: parsed.data }
      : { ok: false, detail: "invalid payout export filter" };
  },
  async run(ctx, input) {
    const report = await loadAdminPayouts(ctx.sql, input);
    return ok("saved", {
      to: payoutHref(input),
      detail: `${report.rows.length} rows`,
    });
  },
};

const ReviewPayoutRequestSchema = z.object({
  requestId: z.string().uuid(),
  decision: z.enum(["approved", "paid", "rejected"]),
  adminNote: z.string().trim().max(400).optional(),
});

const reviewPayoutRequest: AdminOperation<z.infer<typeof ReviewPayoutRequestSchema>> = {
  parse(form) {
    const parsed = ReviewPayoutRequestSchema.safeParse({
      requestId: str(form, "requestId").trim(),
      decision: str(form, "decision").trim(),
      adminNote: str(form, "adminNote").trim() || undefined,
    });
    return parsed.success
      ? { ok: true, value: parsed.data }
      : { ok: false, detail: "invalid payout request review payload" };
  },
  async run(ctx, input) {
    const res = await reviewPayoutRequestByAdmin(ctx.sql, {
      requestId: input.requestId,
      adminUserId: ctx.viewer.userId,
      decision: input.decision,
      adminNote: input.adminNote,
    });
    if (!res.ok) {
      return fail("invalid", res.code);
    }
    return ok("saved", {
      to: "/admin/payouts",
      detail: `${input.decision}:${input.requestId}`,
    });
  },
};

export const PAYOUT_OPERATIONS = {
  "payout.export": exportPayouts,
  "payout.reviewRequest": reviewPayoutRequest,
};
