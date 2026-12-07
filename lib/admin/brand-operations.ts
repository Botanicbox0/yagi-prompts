import { z } from 'zod';
import { updateBrandInquiryStatus } from '@/lib/brands/repo';
import { InquiryStatusChange } from '@/lib/brands/schemas';
import {
  replyToBrandInquiry,
  replyToRenderFeedback,
  retryInquiryReplyEmail,
  type InquiryReplyOutcome,
} from '@/lib/inquiries/service';
import { FeedbackStatusChange, updateRenderFeedbackStatus } from '@/lib/renders/feedback';
import { siteUrl } from '@/lib/seo/site-url';
import { fail, ok, type AdminOutcome } from './context';
import * as f from './form';
import type { AdminOperation, ParseResult } from './operations';

/**
 * Brand enquiries on the admin board (2026-09-11): one operation, the status. The studio replies by
 * email outside the product; here it only records that it did, and when the conversation ended.
 */
function parsed<T>(schema: z.ZodType<T>, value: unknown): ParseResult<T> {
  const result = schema.safeParse(value);
  if (result.success) return { ok: true, value: result.data };
  const detail = result.error.issues
    .slice(0, 4)
    .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('; ');
  return { ok: false, detail };
}

const status: AdminOperation<z.infer<typeof InquiryStatusChange>> = {
  parse: (form) => parsed(InquiryStatusChange, { id: f.str(form, 'id'), status: f.str(form, 'status') }),
  async run(ctx, input) {
    const moved = await updateBrandInquiryStatus(ctx.sql, input.id, input.status);
    if (!moved) return fail('notFound', 'the enquiry this form points at no longer exists');
    // Stay in the operator's validated queue, including its filters and result anchor.
    return ok('saved');
  },
};

/** Result feedback shares the inbox and the shape: reply outside, record the state here. */
const feedbackStatus: AdminOperation<z.infer<typeof FeedbackStatusChange>> = {
  parse: (form) => parsed(FeedbackStatusChange, { id: f.str(form, 'id'), status: f.str(form, 'status') }),
  async run(ctx, input) {
    const moved = await updateRenderFeedbackStatus(ctx.sql, input.id, input.status);
    if (!moved) return fail('notFound', 'the feedback this form points at no longer exists');
    return ok('saved');
  },
};

const ReplyBodySchema = z.object({
  id: z.uuid(),
  subject: z.string().trim().max(300).optional(),
  body: z.string().trim().min(1).max(10000),
  requestId: z.uuid().optional(),
});

const ReplyIdOnlySchema = z.object({ id: z.uuid() });

function toAdminOutcome(outcome: InquiryReplyOutcome, requireEmailSent: boolean): AdminOutcome {
  if (!outcome.ok) {
    if (outcome.code === 'notFound') return fail('notFound', outcome.detail);
    if (outcome.code === 'unavailable') return fail('not_available_yet', outcome.detail);
    return fail('invalid', outcome.detail);
  }
  if (requireEmailSent && !outcome.emailSent) {
    return fail('unknown', outcome.emailError ?? 'email delivery failed');
  }
  if (outcome.reply.recipientEmail && !outcome.emailSent) {
    return fail('unknown', outcome.emailError ?? 'email delivery failed');
  }
  return ok('saved');
}

const brandInquiryReply: AdminOperation<z.infer<typeof ReplyBodySchema>> = {
  parse: (form) =>
    parsed(ReplyBodySchema, {
      id: f.str(form, 'id'),
      subject: f.str(form, 'subject') || undefined,
      body: f.text(form, 'body'),
      requestId: f.str(form, 'requestId') || undefined,
    }),
  async run(ctx, input) {
    const res = await replyToBrandInquiry(
      {
        sql: ctx.sql,
        mailer: ctx.mail?.mailer ?? null,
        siteUrl: ctx.mail?.siteUrl ?? siteUrl(),
      },
      ctx.viewer,
      {
        inquiryId: input.id,
        subject: input.subject,
        body: input.body,
        requestId: input.requestId,
      },
    );
    return toAdminOutcome(res, true);
  },
};

const renderFeedbackReply: AdminOperation<z.infer<typeof ReplyBodySchema>> = {
  parse: (form) =>
    parsed(ReplyBodySchema, {
      id: f.str(form, 'id'),
      subject: f.str(form, 'subject') || undefined,
      body: f.text(form, 'body'),
      requestId: f.str(form, 'requestId') || undefined,
    }),
  async run(ctx, input) {
    const res = await replyToRenderFeedback(
      {
        sql: ctx.sql,
        mailer: ctx.mail?.mailer ?? null,
        siteUrl: ctx.mail?.siteUrl ?? siteUrl(),
      },
      ctx.viewer,
      {
        feedbackId: input.id,
        subject: input.subject,
        body: input.body,
        requestId: input.requestId,
      },
    );
    return toAdminOutcome(res, false);
  },
};

const inquiryReplyRetry: AdminOperation<z.infer<typeof ReplyIdOnlySchema>> = {
  parse: (form) => parsed(ReplyIdOnlySchema, { id: f.str(form, 'id') }),
  async run(ctx, input) {
    const res = await retryInquiryReplyEmail(
      {
        sql: ctx.sql,
        mailer: ctx.mail?.mailer ?? null,
        siteUrl: ctx.mail?.siteUrl ?? siteUrl(),
      },
      { replyId: input.id },
    );
    if (!res.ok) {
      if (res.code === 'notFound') return fail('notFound', res.detail);
      if (res.code === 'unavailable') return fail('not_available_yet', res.detail);
      return fail('invalid', res.detail);
    }
    if (!res.emailSent) return fail('unknown', res.emailError ?? 'email delivery failed');
    return ok('saved');
  },
};

export const BRAND_OPERATIONS = {
  'brandInquiry.status': status,
  'brandInquiry.reply': brandInquiryReply,
  'renderFeedback.status': feedbackStatus,
  'renderFeedback.reply': renderFeedbackReply,
  'inquiryReply.retry': inquiryReplyRetry,
} as const;

export type BrandOutcome = AdminOutcome;
