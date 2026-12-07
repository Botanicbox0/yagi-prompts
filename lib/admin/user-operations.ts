import { z } from 'zod';
import { sendDirectMessagesToUsers, USER_MESSAGE_MAX_BATCH } from '@/lib/inquiries/service';
import { siteUrl } from '@/lib/seo/site-url';
import { fail, ok } from './context';
import * as f from './form';
import type { AdminOperation } from './operations';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface UserMessageInput {
  userIds: string[];
  subject?: string;
  body: string;
  requestId?: string;
}

const UserMessageSchema = z.object({
  userIds: z.array(z.uuid()).min(1).max(USER_MESSAGE_MAX_BATCH),
  subject: z.string().trim().max(300).optional(),
  body: z.string().trim().min(1).max(10000),
  requestId: z.uuid().optional(),
});

function collectUserIds(form: FormData): string[] {
  const tokens: string[] = [];
  for (const raw of form.getAll('userIds')) {
    if (typeof raw !== 'string') continue;
    for (const part of raw.split(/[\s,]+/)) {
      const cleaned = part.trim().toLowerCase();
      if (cleaned) tokens.push(cleaned);
    }
  }
  return [...new Set(tokens)];
}

export function encodeUserMessageOutcomeDetail(res: {
  totalSelected: number;
  sentEmailCount: number;
  failedEmailCount: number;
  inAppOnlyCount: number;
  pushSentCount: number;
  duplicateCount: number;
  notFoundCount: number;
}): string {
  return [
    'user_message',
    res.totalSelected,
    res.sentEmailCount,
    res.failedEmailCount,
    res.inAppOnlyCount,
    res.pushSentCount,
    res.duplicateCount,
    res.notFoundCount,
  ].join(':');
}

const userMessage: AdminOperation<UserMessageInput> = {
  parse(form) {
    const userIds = collectUserIds(form);
    if (userIds.length === 0) {
      return { ok: false, detail: 'userIds: select at least one user' };
    }
    const invalidId = userIds.find((id) => !UUID_RE.test(id));
    if (invalidId) {
      return { ok: false, detail: `userIds: invalid UUID (${invalidId})` };
    }
    if (userIds.length > USER_MESSAGE_MAX_BATCH) {
      return {
        ok: false,
        detail: `userIds: at most ${USER_MESSAGE_MAX_BATCH} users per send`,
      };
    }

    const requestIdRaw = f.str(form, 'requestId');
    if (requestIdRaw && !UUID_RE.test(requestIdRaw)) {
      return { ok: false, detail: 'requestId: valid UUID required' };
    }

    const parsed = UserMessageSchema.safeParse({
      userIds,
      subject: f.str(form, 'subject') || undefined,
      body: f.text(form, 'body'),
      requestId: requestIdRaw || undefined,
    });
    if (!parsed.success) {
      const detail = parsed.error.issues
        .slice(0, 4)
        .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
        .join('; ');
      return { ok: false, detail };
    }
    return { ok: true, value: parsed.data };
  },
  async run(ctx, input) {
    const res = await sendDirectMessagesToUsers(
      {
        sql: ctx.sql,
        mailer: ctx.mail?.mailer ?? null,
        siteUrl: ctx.mail?.siteUrl ?? siteUrl(),
      },
      ctx.viewer,
      input,
    );
    if (!res.ok) {
      if (res.code === 'notFound') return fail('notFound', res.detail);
      if (res.code === 'unavailable') return fail('not_available_yet', res.detail);
      return fail('invalid', res.detail);
    }

    if (
      res.failedEmailCount > 0 &&
      res.sentEmailCount === 0 &&
      res.inAppOnlyCount === 0 &&
      res.pushSentCount === 0 &&
      res.duplicateCount === 0
    ) {
      return fail('unknown', res.errors[0]?.error ?? 'email delivery failed');
    }

    return ok('saved', { detail: encodeUserMessageOutcomeDetail(res) });
  },
};

export const USER_OPERATIONS = {
  'user.message': userMessage,
} as const;
