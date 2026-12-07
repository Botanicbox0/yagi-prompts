import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Viewer } from '@/lib/auth/identity';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { loadBrandInquiry, updateBrandInquiryStatus } from '@/lib/brands/repo';
import type { EmailBody } from '@/lib/brands/email';
import { tableExists } from '@/lib/brands/team-notice-outbox';
import type { Mailer, SendOutcome } from '@/lib/notify/mailer';
import {
  createWebPushSender,
  pushConfigFromEnv,
  sendPushToUser,
  type PushMessage,
  type PushSender,
} from '@/lib/notify/push';
import { loadRenderFeedbackById, updateRenderFeedbackStatus } from '@/lib/renders/feedback';
import { renderHref } from '@/lib/renders/share';
import { brandSiteUrl } from '@/lib/seo/site-url';
import {
  brandInquiryReplyEmail,
  renderFeedbackReplyEmail,
  supportReplyNotificationEmail,
  userDirectMessageEmail,
} from './email-templates';
import {
  buildInquiryReplyTo,
  isInboundReplyEnabled,
  parseEmailAddress,
  type InquiryTargetKind,
} from './reply-token';
import {
  hasInquiryRepliesTable,
  insertInquiryReply,
  latestMessageIdForTarget,
  loadInquiryReplyById,
  markInquiryReplyEmailResult,
  type InquiryReplyRow,
} from './repo';

export interface InquiryCommsDeps {
  sql: SqlRunner;
  mailer: Mailer | null;
  siteUrl: string;
  siteName?: string;
  env?: Record<string, string | undefined>;
  pushSender?: PushSender | null;
}

export type InquiryReplyOutcome =
  | {
      ok: true;
      reply: InquiryReplyRow;
      duplicate: boolean;
      emailSent: boolean;
      emailError: string | null;
      pushSentCount: number;
    }
  | { ok: false; code: 'invalid' | 'notFound' | 'unavailable'; detail: string };

const NON_DELIVERABLE_SUFFIXES = ['.invalid', '.local', '.localhost'] as const;

export function isDeliverableEmail(raw: string | null | undefined): string | null {
  const email = parseEmailAddress(raw);
  if (!email) return null;
  for (const suffix of NON_DELIVERABLE_SUFFIXES) {
    if (email.endsWith(suffix)) return null;
  }
  return email;
}

function normalizedOrigin(siteUrl: string): string {
  return siteUrl.replace(/\/+$/, '');
}

function resolvePushSender(
  deps: InquiryCommsDeps,
  env: Record<string, string | undefined>,
): PushSender | null {
  if (deps.pushSender !== undefined) return deps.pushSender;
  const cfg = pushConfigFromEnv(env);
  return cfg ? createWebPushSender(cfg) : null;
}

async function resolveActorProfileId(sql: SqlRunner, userId: string | null): Promise<string | null> {
  if (!userId || !z.uuid().safeParse(userId).success) return null;
  try {
    const { rows } = await sql.query<{ id: string }>('select id::text as id from profiles where id = $1::uuid limit 1', [
      userId,
    ]);
    return rows[0]?.id ?? null;
  } catch {
    return null;
  }
}

async function sendReplyEmail(args: {
  sql: SqlRunner;
  mailer: Mailer | null;
  env: Record<string, string | undefined>;
  targetKind: InquiryTargetKind;
  targetId: string;
  replyId: string;
  to: string;
  email: EmailBody;
  attemptKey: string;
}): Promise<{ emailSent: boolean; emailError: string | null }> {
  if (!args.mailer) {
    await markInquiryReplyEmailResult(args.sql, args.replyId, {
      emailStatus: 'failed',
      emailError: 'mailer_unconfigured',
    });
    return { emailSent: false, emailError: 'mailer_unconfigured' };
  }

  const prevMsgId = await latestMessageIdForTarget(args.sql, args.targetKind, args.targetId);
  const replyTo = buildInquiryReplyTo(args.targetKind, args.targetId, args.env);

  let outcome: SendOutcome;
  try {
    outcome = await args.mailer.send({
      to: args.to,
      subject: args.email.subject,
      html: args.email.html,
      text: args.email.text,
      replyTo,
      unsubscribeUrl: '',
      ...(prevMsgId ? { headers: { 'In-Reply-To': prevMsgId, References: prevMsgId } } : {}),
      idempotencyKey: args.attemptKey,
    });
  } catch (err) {
    outcome = { ok: false, retryable: true, error: err instanceof Error ? err.message : String(err) };
  }

  if (outcome.ok) {
    await markInquiryReplyEmailResult(args.sql, args.replyId, {
      emailStatus: 'sent',
      providerEmailId: outcome.id ?? null,
      emailError: null,
      sentAt: new Date(),
    });
    return { emailSent: true, emailError: null };
  }

  await markInquiryReplyEmailResult(args.sql, args.replyId, {
    emailStatus: 'failed',
    emailError: outcome.error,
  });
  return { emailSent: false, emailError: outcome.error };
}

async function trySendPush(args: {
  deps: InquiryCommsDeps;
  env: Record<string, string | undefined>;
  replyId: string;
  userId: string;
  message: PushMessage;
}): Promise<number> {
  const sender = resolvePushSender(args.deps, args.env);
  if (!sender) return 0;
  try {
    if (!(await tableExists(args.deps.sql, 'push_subscriptions'))) return 0;
    const fanout = await sendPushToUser({ sql: args.deps.sql, sender }, args.userId, args.message);
    if (fanout.sent > 0) {
      await args.deps.sql.query('update inquiry_replies set push_sent_count = $2 where id = $1::uuid', [
        args.replyId,
        fanout.sent,
      ]);
    }
    return fanout.sent;
  } catch {
    return 0;
  }
}

async function mirrorConsumerSupportMessage(
  sql: SqlRunner,
  args: { userId: string; actorUserId: string | null; requestId: string; body: string },
): Promise<boolean> {
  if (!(await tableExists(sql, 'consumer_support_messages'))) return false;
  try {
    await sql.query(
      `insert into consumer_support_messages (
         id, user_id, author_role, created_by, request_id, body
       ) values ($1::uuid, $2::uuid, 'studio', $3::uuid, $4::uuid, $5)
       on conflict (user_id, created_by, request_id) do nothing`,
      [randomUUID(), args.userId, args.actorUserId, args.requestId, args.body.trim().slice(0, 4000)],
    );
    return true;
  } catch {
    return false;
  }
}

const ReplyInputSchema = z.object({
  id: z.uuid(),
  subject: z.string().trim().max(300).optional(),
  body: z.string().trim().min(1).max(10000),
  requestId: z.uuid().optional(),
});

export async function replyToBrandInquiry(
  deps: InquiryCommsDeps,
  viewer: Viewer,
  input: { inquiryId: string; subject?: string; body: string; requestId?: string },
): Promise<InquiryReplyOutcome> {
  const parsed = ReplyInputSchema.safeParse({
    id: input.inquiryId,
    subject: input.subject,
    body: input.body,
    requestId: input.requestId,
  });
  if (!parsed.success) return { ok: false, code: 'invalid', detail: 'invalid reply payload' };
  if (!(await hasInquiryRepliesTable(deps.sql))) {
    return { ok: false, code: 'unavailable', detail: 'inquiry_replies table unavailable' };
  }

  const inquiry = await loadBrandInquiry(deps.sql, parsed.data.id);
  if (!inquiry) return { ok: false, code: 'notFound', detail: 'brand inquiry not found' };

  const env = deps.env ?? process.env;
  const siteName = deps.siteName ?? 'TWINGS';
  const email = brandInquiryReplyEmail({
    inquiry,
    subject: parsed.data.subject,
    body: parsed.data.body,
    siteName,
    siteUrl: normalizedOrigin(deps.siteUrl),
    inboundEnabled: isInboundReplyEnabled(env),
  });
  const actorUserId = await resolveActorProfileId(deps.sql, viewer.userId);
  const recipientEmail = isDeliverableEmail(inquiry.email);

  const { row, duplicate } = await insertInquiryReply(deps.sql, {
    targetKind: 'brand_inquiry',
    targetId: inquiry.id,
    direction: 'outbound',
    channel: 'email',
    actorUserId,
    senderEmail: deps.mailer?.from ?? null,
    recipientEmail: recipientEmail ?? inquiry.email,
    subject: email.subject,
    body: parsed.data.body,
    emailStatus: 'pending',
    requestId: parsed.data.requestId ?? null,
  });

  if (duplicate) {
    return {
      ok: true,
      reply: row,
      duplicate: true,
      emailSent: row.emailStatus === 'sent',
      emailError: row.emailError,
      pushSentCount: row.pushSentCount,
    };
  }

  let emailSent = false;
  let emailError: string | null = null;
  if (!recipientEmail) {
    emailError = 'invalid_recipient_email';
    await markInquiryReplyEmailResult(deps.sql, row.id, {
      emailStatus: 'failed',
      emailError,
    });
  } else {
    const res = await sendReplyEmail({
      sql: deps.sql,
      mailer: deps.mailer,
      env,
      targetKind: 'brand_inquiry',
      targetId: inquiry.id,
      replyId: row.id,
      to: recipientEmail,
      email,
      attemptKey: `inquiry-reply:${row.id}:1`,
    });
    emailSent = res.emailSent;
    emailError = res.emailError;
  }

  if (emailSent && inquiry.status === 'new') {
    await updateBrandInquiryStatus(deps.sql, inquiry.id, 'contacted');
  }

  const latest = (await loadInquiryReplyById(deps.sql, row.id)) ?? row;
  return {
    ok: true,
    reply: latest,
    duplicate: false,
    emailSent,
    emailError,
    pushSentCount: latest.pushSentCount,
  };
}

export async function replyToRenderFeedback(
  deps: InquiryCommsDeps,
  viewer: Viewer,
  input: { feedbackId: string; subject?: string; body: string; requestId?: string },
): Promise<InquiryReplyOutcome> {
  const parsed = ReplyInputSchema.safeParse({
    id: input.feedbackId,
    subject: input.subject,
    body: input.body,
    requestId: input.requestId,
  });
  if (!parsed.success) return { ok: false, code: 'invalid', detail: 'invalid reply payload' };
  if (!(await hasInquiryRepliesTable(deps.sql))) {
    return { ok: false, code: 'unavailable', detail: 'inquiry_replies table unavailable' };
  }

  const feedback = await loadRenderFeedbackById(deps.sql, parsed.data.id);
  if (!feedback) return { ok: false, code: 'notFound', detail: 'render feedback not found' };

  const env = deps.env ?? process.env;
  const siteName = deps.siteName ?? 'TWINGS';
  const origin = normalizedOrigin(deps.siteUrl);
  const recipientEmail = isDeliverableEmail(feedback.email);
  const renderUrl = `${origin}${renderHref(feedback.renderId)}`;

  const email = renderFeedbackReplyEmail({
    locale: feedback.locale,
    recipientName: feedback.userName ?? null,
    templateTitle: feedback.templateTitle,
    renderUrl,
    subject: parsed.data.subject,
    body: parsed.data.body,
    siteName,
    inboundEnabled: isInboundReplyEnabled(env),
  });
  const actorUserId = await resolveActorProfileId(deps.sql, viewer.userId);

  const { row, duplicate } = await insertInquiryReply(deps.sql, {
    targetKind: 'render_feedback',
    targetId: feedback.id,
    direction: 'outbound',
    channel: recipientEmail ? 'email_and_in_app' : 'in_app',
    actorUserId,
    senderEmail: deps.mailer?.from ?? null,
    recipientEmail,
    subject: email.subject,
    body: parsed.data.body,
    emailStatus: recipientEmail ? 'pending' : 'not_applicable',
    requestId: parsed.data.requestId ?? null,
  });

  if (duplicate) {
    return {
      ok: true,
      reply: row,
      duplicate: true,
      emailSent: row.emailStatus === 'sent',
      emailError: row.emailError,
      pushSentCount: row.pushSentCount,
    };
  }

  const inAppSaved = await mirrorConsumerSupportMessage(deps.sql, {
    userId: feedback.userId,
    actorUserId,
    requestId: parsed.data.requestId ?? row.id,
    body: parsed.data.body,
  });

  let emailSent = false;
  let emailError: string | null = null;
  if (recipientEmail) {
    const res = await sendReplyEmail({
      sql: deps.sql,
      mailer: deps.mailer,
      env,
      targetKind: 'render_feedback',
      targetId: feedback.id,
      replyId: row.id,
      to: recipientEmail,
      email,
      attemptKey: `inquiry-reply:${row.id}:1`,
    });
    emailSent = res.emailSent;
    emailError = res.emailError;
  }

  const pushSentCount = await trySendPush({
    deps,
    env,
    replyId: row.id,
    userId: feedback.userId,
    message: {
      title:
        feedback.locale === 'ko'
          ? 'TWINGS 결과물 문의 답변이 도착했습니다'
          : 'New reply to your TWINGS feedback',
      body: parsed.data.body.trim().slice(0, 140),
      url: renderHref(feedback.renderId),
      tag: `inquiry-reply:${feedback.id}`,
      lang: feedback.locale,
    },
  });

  if (feedback.status === 'new' && (emailSent || !recipientEmail || inAppSaved)) {
    await updateRenderFeedbackStatus(deps.sql, feedback.id, 'replied');
  }

  const latest = (await loadInquiryReplyById(deps.sql, row.id)) ?? row;
  return {
    ok: true,
    reply: latest,
    duplicate: false,
    emailSent,
    emailError,
    pushSentCount,
  };
}

function brandOriginForEnv(
  env: Record<string, string | undefined>,
  origin: string,
): string {
  return brandSiteUrl({
    ...process.env,
    ...env,
    NEXT_PUBLIC_APP_URL: env.NEXT_PUBLIC_APP_URL ?? origin,
  });
}

async function rebuildEmailForReply(
  deps: InquiryCommsDeps,
  reply: InquiryReplyRow,
  env: Record<string, string | undefined>,
): Promise<EmailBody | null> {
  const siteName = deps.siteName ?? 'TWINGS';
  const origin = normalizedOrigin(deps.siteUrl);
  const inboundEnabled = isInboundReplyEnabled(env);

  if (reply.targetKind === 'brand_inquiry') {
    const inquiry = await loadBrandInquiry(deps.sql, reply.targetId);
    if (!inquiry) return null;
    return brandInquiryReplyEmail({
      inquiry,
      subject: reply.subject || undefined,
      body: reply.body,
      siteName,
      siteUrl: origin,
      inboundEnabled,
    });
  }

  if (reply.targetKind === 'render_feedback') {
    const feedback = await loadRenderFeedbackById(deps.sql, reply.targetId);
    if (!feedback) return null;
    return renderFeedbackReplyEmail({
      locale: feedback.locale,
      recipientName: feedback.userName ?? null,
      templateTitle: feedback.templateTitle,
      renderUrl: `${origin}${renderHref(feedback.renderId)}`,
      subject: reply.subject || undefined,
      body: reply.body,
      siteName,
      inboundEnabled,
    });
  }

  if (reply.targetKind === 'brand_support') {
    const { rows } = await deps.sql.query<{ name: string | null }>(
      'select name from brand_organizations where id = $1::uuid limit 1',
      [reply.targetId],
    );
    if (!rows[0]) return null;
    return supportReplyNotificationEmail({
      locale: 'ko',
      targetType: 'brand',
      organizationName: rows[0].name ?? null,
      subject: reply.subject || undefined,
      body: reply.body,
      openUrl: `${brandOriginForEnv(env, origin)}/brand`,
      siteName,
      inboundEnabled,
    });
  }

  const { rows } = await deps.sql.query<{ display_name: string | null; locale: string | null }>(
    'select display_name, locale from profiles where id = $1::uuid limit 1',
    [reply.targetId],
  );
  if (!rows[0]) return null;
  const locale: 'ko' | 'en' = rows[0].locale === 'en' ? 'en' : 'ko';
  const supportSubjects = new Set([
    `[${siteName}] 문의하신 내용에 답변이 도착했습니다`,
    `[${siteName}] You have a new reply from TWINGS`,
  ]);
  const templateFn =
    reply.subject && !supportSubjects.has(reply.subject)
      ? userDirectMessageEmail
      : supportReplyNotificationEmail;
  return templateFn({
    locale,
    targetType: 'consumer',
    recipientName: rows[0].display_name ?? null,
    subject: reply.subject || undefined,
    body: reply.body,
    openUrl: `${origin}/${locale}/studio`,
    siteName,
    inboundEnabled,
  });
}

export async function retryInquiryReplyEmail(
  deps: InquiryCommsDeps,
  input: { replyId: string },
): Promise<
  | { ok: true; reply: InquiryReplyRow; emailSent: boolean; emailError: string | null }
  | { ok: false; code: 'invalid' | 'notFound' | 'unavailable'; detail: string }
> {
  if (!z.uuid().safeParse(input.replyId).success) {
    return { ok: false, code: 'invalid', detail: 'invalid replyId' };
  }
  if (!(await hasInquiryRepliesTable(deps.sql))) {
    return { ok: false, code: 'unavailable', detail: 'inquiry_replies table unavailable' };
  }

  const reply = await loadInquiryReplyById(deps.sql, input.replyId);
  if (!reply) return { ok: false, code: 'notFound', detail: 'reply not found' };
  if (reply.direction !== 'outbound' || reply.emailStatus !== 'failed') {
    return { ok: false, code: 'invalid', detail: 'only failed outbound emails can be retried' };
  }

  const recipientEmail = isDeliverableEmail(reply.recipientEmail);
  if (!recipientEmail) {
    return { ok: false, code: 'invalid', detail: 'reply has no deliverable recipient email' };
  }

  const env = deps.env ?? process.env;
  const email = await rebuildEmailForReply(deps, reply, env);
  if (!email) {
    return { ok: false, code: 'notFound', detail: 'underlying inquiry target no longer exists' };
  }

  const { emailSent, emailError } = await sendReplyEmail({
    sql: deps.sql,
    mailer: deps.mailer,
    env,
    targetKind: reply.targetKind,
    targetId: reply.targetId,
    replyId: reply.id,
    to: recipientEmail,
    email,
    attemptKey: `inquiry-reply:${reply.id}:retry:${Date.now()}-${randomUUID().slice(0, 8)}`,
  });

  if (emailSent) {
    if (reply.targetKind === 'brand_inquiry') {
      const inquiry = await loadBrandInquiry(deps.sql, reply.targetId);
      if (inquiry?.status === 'new') await updateBrandInquiryStatus(deps.sql, inquiry.id, 'contacted');
    } else if (reply.targetKind === 'render_feedback') {
      const fb = await loadRenderFeedbackById(deps.sql, reply.targetId);
      if (fb?.status === 'new') await updateRenderFeedbackStatus(deps.sql, fb.id, 'replied');
    }
  }

  const latest = (await loadInquiryReplyById(deps.sql, reply.id)) ?? reply;
  return { ok: true, reply: latest, emailSent, emailError };
}

export async function notifyCustomerOfSupportReply(
  deps: InquiryCommsDeps,
  viewer: Viewer,
  input: { targetType: 'brand' | 'consumer'; targetId: string; body: string; requestId?: string },
): Promise<
  | { ok: true; available: false }
  | {
      ok: true;
      available: true;
      reply: InquiryReplyRow;
      duplicate: boolean;
      emailSent: boolean;
      emailError: string | null;
      pushSentCount: number;
    }
  | { ok: false; code: 'invalid' | 'notFound'; detail: string }
> {
  if (!z.uuid().safeParse(input.targetId).success || !input.body.trim()) {
    return { ok: false, code: 'invalid', detail: 'invalid support notification target or body' };
  }
  if (!(await hasInquiryRepliesTable(deps.sql))) {
    return { ok: true, available: false };
  }

  const env = deps.env ?? process.env;
  const siteName = deps.siteName ?? 'TWINGS';
  const origin = normalizedOrigin(deps.siteUrl);
  const inboundEnabled = isInboundReplyEnabled(env);
  const actorUserId = await resolveActorProfileId(deps.sql, viewer.userId);
  const body = input.body.trim();

  if (input.targetType === 'brand') {
    const orgRes = await deps.sql.query<{ name: string | null }>(
      'select name from brand_organizations where id = $1::uuid limit 1',
      [input.targetId],
    );
    if (!orgRes.rows[0]) return { ok: false, code: 'notFound', detail: 'organization not found' };
    const orgName = orgRes.rows[0].name ?? null;

    const membersRes = await deps.sql.query<{ email: string | null; display_name: string | null; locale: string | null }>(
      `select p.email, p.display_name, p.locale
         from brand_memberships bm
         join profiles p on p.id = bm.user_id
        where bm.organization_id = $1::uuid
          and bm.status = 'active'
        order by case bm.role when 'owner' then 0 when 'editor' then 1 else 2 end,
                 bm.created_at asc
        limit 5`,
      [input.targetId],
    );
    const chosen = membersRes.rows.find((m) => isDeliverableEmail(m.email) !== null) ?? membersRes.rows[0] ?? null;
    const recipientEmail = isDeliverableEmail(chosen?.email ?? null);
    const locale: 'ko' | 'en' = chosen?.locale === 'en' ? 'en' : 'ko';

    const email = supportReplyNotificationEmail({
      locale,
      targetType: 'brand',
      recipientName: chosen?.display_name ?? null,
      organizationName: orgName,
      body,
      openUrl: `${brandOriginForEnv(env, origin)}/brand`,
      siteName,
      inboundEnabled,
    });

    const { row, duplicate } = await insertInquiryReply(deps.sql, {
      targetKind: 'brand_support',
      targetId: input.targetId,
      direction: 'outbound',
      channel: recipientEmail ? 'email_and_in_app' : 'in_app',
      actorUserId,
      senderEmail: deps.mailer?.from ?? null,
      recipientEmail,
      subject: email.subject,
      body,
      emailStatus: recipientEmail ? 'pending' : 'not_applicable',
      requestId: input.requestId ?? null,
    });

    if (duplicate) {
      return {
        ok: true,
        available: true,
        reply: row,
        duplicate: true,
        emailSent: row.emailStatus === 'sent',
        emailError: row.emailError,
        pushSentCount: row.pushSentCount,
      };
    }

    let emailSent = false;
    let emailError: string | null = null;
    if (recipientEmail) {
      const res = await sendReplyEmail({
        sql: deps.sql,
        mailer: deps.mailer,
        env,
        targetKind: 'brand_support',
        targetId: input.targetId,
        replyId: row.id,
        to: recipientEmail,
        email,
        attemptKey: `inquiry-reply:${row.id}:1`,
      });
      emailSent = res.emailSent;
      emailError = res.emailError;
    }

    const latest = (await loadInquiryReplyById(deps.sql, row.id)) ?? row;
    return {
      ok: true,
      available: true,
      reply: latest,
      duplicate: false,
      emailSent,
      emailError,
      pushSentCount: latest.pushSentCount,
    };
  }

  const profRes = await deps.sql.query<{ email: string | null; display_name: string | null; locale: string | null }>(
    'select email, display_name, locale from profiles where id = $1::uuid limit 1',
    [input.targetId],
  );
  if (!profRes.rows[0]) return { ok: false, code: 'notFound', detail: 'profile not found' };
  const prof = profRes.rows[0];
  const recipientEmail = isDeliverableEmail(prof.email);
  const locale: 'ko' | 'en' = prof.locale === 'en' ? 'en' : 'ko';

  const email = supportReplyNotificationEmail({
    locale,
    targetType: 'consumer',
    recipientName: prof.display_name ?? null,
    body,
    openUrl: `${origin}/${locale}/studio`,
    siteName,
    inboundEnabled,
  });

  const { row, duplicate } = await insertInquiryReply(deps.sql, {
    targetKind: 'consumer_support',
    targetId: input.targetId,
    direction: 'outbound',
    channel: recipientEmail ? 'email_and_in_app' : 'in_app',
    actorUserId,
    senderEmail: deps.mailer?.from ?? null,
    recipientEmail,
    subject: email.subject,
    body,
    emailStatus: recipientEmail ? 'pending' : 'not_applicable',
    requestId: input.requestId ?? null,
  });

  if (duplicate) {
    return {
      ok: true,
      available: true,
      reply: row,
      duplicate: true,
      emailSent: row.emailStatus === 'sent',
      emailError: row.emailError,
      pushSentCount: row.pushSentCount,
    };
  }

  let emailSent = false;
  let emailError: string | null = null;
  if (recipientEmail) {
    const res = await sendReplyEmail({
      sql: deps.sql,
      mailer: deps.mailer,
      env,
      targetKind: 'consumer_support',
      targetId: input.targetId,
      replyId: row.id,
      to: recipientEmail,
      email,
      attemptKey: `inquiry-reply:${row.id}:1`,
    });
    emailSent = res.emailSent;
    emailError = res.emailError;
  }

  const pushSentCount = await trySendPush({
    deps,
    env,
    replyId: row.id,
    userId: input.targetId,
    message: {
      title: locale === 'ko' ? 'TWINGS 답변이 도착했습니다' : 'New reply from TWINGS',
      body: body.slice(0, 140),
      url: `/${locale}/studio`,
      tag: `inquiry-reply:${input.targetId}`,
      lang: locale,
    },
  });

  const latest = (await loadInquiryReplyById(deps.sql, row.id)) ?? row;
  return {
    ok: true,
    available: true,
    reply: latest,
    duplicate: false,
    emailSent,
    emailError,
    pushSentCount,
  };
}

export const USER_MESSAGE_MAX_BATCH = 50;
const DIRECT_MESSAGE_CHUNK_SIZE = 5;

const DirectMessagesInputSchema = z.object({
  userIds: z.array(z.uuid()).min(1).max(USER_MESSAGE_MAX_BATCH),
  subject: z.string().trim().max(300).optional(),
  body: z.string().trim().min(1).max(10000),
  requestId: z.uuid().optional(),
});

export type DirectMessagesOutcome =
  | {
      ok: true;
      totalSelected: number;
      sentEmailCount: number;
      failedEmailCount: number;
      inAppOnlyCount: number;
      pushSentCount: number;
      duplicateCount: number;
      notFoundCount: number;
      errors: Array<{ userId: string; error: string }>;
    }
  | { ok: false; code: 'invalid' | 'unavailable' | 'notFound'; detail: string };

interface DirectRecipientResult {
  kind: 'not_found' | 'duplicate' | 'delivered';
  emailSent?: boolean;
  emailFailed?: boolean;
  inAppOnly?: boolean;
  pushSent?: number;
  error?: string;
}

export async function sendDirectMessagesToUsers(
  deps: InquiryCommsDeps,
  viewer: Viewer,
  input: { userIds: string[]; subject?: string; body: string; requestId?: string },
): Promise<DirectMessagesOutcome> {
  const uniqueIds = [...new Set(input.userIds.map((id) => id.trim().toLowerCase()).filter(Boolean))];
  const parsed = DirectMessagesInputSchema.safeParse({
    userIds: uniqueIds,
    subject: input.subject?.trim() || undefined,
    body: input.body,
    requestId: input.requestId || undefined,
  });
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
    return { ok: false, code: 'invalid', detail };
  }

  if (!(await hasInquiryRepliesTable(deps.sql))) {
    return { ok: false, code: 'unavailable', detail: 'inquiry_replies table is not available yet' };
  }

  const { userIds, subject, body, requestId } = parsed.data;
  const { rows: profileRows } = await deps.sql.query<{
    id: string;
    email: string | null;
    display_name: string | null;
    locale: string | null;
  }>(
    'select id::text as id, email, display_name, locale from profiles where id = any($1::uuid[])',
    [userIds],
  );
  if (profileRows.length === 0) {
    return { ok: false, code: 'notFound', detail: 'no matching user profile found' };
  }

  const profileMap = new Map(profileRows.map((p) => [p.id.toLowerCase(), p]));
  const env = deps.env ?? process.env;
  const siteName = deps.siteName ?? 'TWINGS';
  const origin = normalizedOrigin(deps.siteUrl);
  const inboundEnabled = isInboundReplyEnabled(env);
  const actorUserId = await resolveActorProfileId(deps.sql, viewer.userId);

  const deliverOne = async (userId: string): Promise<{ userId: string; res: DirectRecipientResult }> => {
    const prof = profileMap.get(userId);
    if (!prof) return { userId, res: { kind: 'not_found' } };

    const recipientEmail = isDeliverableEmail(prof.email);
    const locale: 'ko' | 'en' = prof.locale === 'en' ? 'en' : 'ko';
    const email = userDirectMessageEmail({
      locale,
      recipientName: prof.display_name ?? null,
      subject,
      body,
      openUrl: `${origin}/${locale}/studio`,
      siteName,
      inboundEnabled,
    });

    const { row, duplicate } = await insertInquiryReply(deps.sql, {
      targetKind: 'consumer_support',
      targetId: prof.id,
      direction: 'outbound',
      channel: recipientEmail ? 'email_and_in_app' : 'in_app',
      actorUserId,
      senderEmail: deps.mailer?.from ?? null,
      recipientEmail,
      subject: email.subject,
      body,
      emailStatus: recipientEmail ? 'pending' : 'not_applicable',
      requestId: requestId ?? null,
    });

    if (duplicate) {
      return { userId, res: { kind: 'duplicate' } };
    }

    await mirrorConsumerSupportMessage(deps.sql, {
      userId: prof.id,
      actorUserId,
      requestId: requestId ?? row.id,
      body,
    });

    let emailSent = false;
    let emailFailed = false;
    let emailError: string | undefined;
    if (recipientEmail) {
      const outcome = await sendReplyEmail({
        sql: deps.sql,
        mailer: deps.mailer,
        env,
        targetKind: 'consumer_support',
        targetId: prof.id,
        replyId: row.id,
        to: recipientEmail,
        email,
        attemptKey: `inquiry-reply:${row.id}:1`,
      });
      emailSent = outcome.emailSent;
      emailFailed = !outcome.emailSent;
      emailError = outcome.emailError ?? undefined;
    }

    const pushSent = await trySendPush({
      deps,
      env,
      replyId: row.id,
      userId: prof.id,
      message: {
        title:
          subject || (locale === 'ko' ? 'TWINGS에서 메시지가 도착했습니다' : 'New message from TWINGS'),
        body: body.slice(0, 140),
        url: `/${locale}/studio`,
        tag: `inquiry-reply:${prof.id}`,
        lang: locale,
      },
    });

    return {
      userId,
      res: {
        kind: 'delivered',
        emailSent,
        emailFailed,
        inAppOnly: !recipientEmail,
        pushSent,
        error: emailError,
      },
    };
  };

  let sentEmailCount = 0;
  let failedEmailCount = 0;
  let inAppOnlyCount = 0;
  let pushSentCount = 0;
  let duplicateCount = 0;
  let notFoundCount = 0;
  const errors: Array<{ userId: string; error: string }> = [];

  for (let i = 0; i < userIds.length; i += DIRECT_MESSAGE_CHUNK_SIZE) {
    const chunk = userIds.slice(i, i + DIRECT_MESSAGE_CHUNK_SIZE);
    const settled = await Promise.all(chunk.map((id) => deliverOne(id)));
    for (const { userId, res } of settled) {
      if (res.kind === 'not_found') {
        notFoundCount += 1;
      } else if (res.kind === 'duplicate') {
        duplicateCount += 1;
      } else {
        if (res.emailSent) sentEmailCount += 1;
        if (res.emailFailed) {
          failedEmailCount += 1;
          if (res.error) errors.push({ userId, error: res.error });
        }
        if (res.inAppOnly) inAppOnlyCount += 1;
        pushSentCount += res.pushSent ?? 0;
      }
    }
  }

  return {
    ok: true,
    totalSelected: userIds.length,
    sentEmailCount,
    failedEmailCount,
    inAppOnlyCount,
    pushSentCount,
    duplicateCount,
    notFoundCount,
    errors,
  };
}
