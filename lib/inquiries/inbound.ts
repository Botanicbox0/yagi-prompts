import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { loadBrandInquiry, updateBrandInquiryStatus } from '@/lib/brands/repo';
import {
  deterministicNoticeSourceId,
  enqueueTeamNotice,
  inquiryReplyKindAllowed,
  runLiveTeamNoticeDeliveryPass,
  tableExists,
} from '@/lib/brands/team-notice-outbox';
import type { InboundEmailClient } from '@/lib/notify/mailer';
import { updateRenderFeedbackStatus } from '@/lib/renders/feedback';
import {
  inboundReplyDomainFromEnv,
  parseEmailAddress,
  parseInquiryReplyAddress,
} from './reply-token';
import {
  findInquiryReplyByProviderEmailId,
  findInquiryTargetByMessageIds,
  hasInquiryRepliesTable,
  insertInquiryReply,
} from './repo';

const SIGNATURE_TOLERANCE_SEC = 300;
const MAX_BODY_CHARS = 10_000;

export type HeaderBag =
  | Headers
  | Record<string, string | string[] | undefined>;

function readHeader(headers: HeaderBag, name: string): string | null {
  if (typeof (headers as Headers).get === 'function') {
    const val = (headers as Headers).get(name);
    return val ? val.trim() : null;
  }
  const target = name.toLowerCase();
  const record = headers as Record<string, string | string[] | undefined>;
  for (const [k, v] of Object.entries(record)) {
    if (k.toLowerCase() === target) {
      if (Array.isArray(v)) return v[0]?.trim() ?? null;
      return typeof v === 'string' ? v.trim() : null;
    }
  }
  return null;
}

function decodeWebhookSecret(secret: string): Buffer | null {
  const trimmed = secret.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('whsec_')) {
    const raw = trimmed.slice(6).trim();
    if (!raw) return null;
    try {
      const buf = Buffer.from(raw, 'base64');
      return buf.length > 0 ? buf : null;
    } catch {
      return null;
    }
  }
  return Buffer.from(trimmed, 'utf8');
}

export function verifyResendWebhookSignature(args: {
  rawBody: string;
  headers: HeaderBag;
  secret: string;
  nowSec?: number;
}): boolean {
  const id = readHeader(args.headers, 'svix-id') ?? readHeader(args.headers, 'webhook-id');
  const timestamp =
    readHeader(args.headers, 'svix-timestamp') ?? readHeader(args.headers, 'webhook-timestamp');
  const signatureHeader =
    readHeader(args.headers, 'svix-signature') ?? readHeader(args.headers, 'webhook-signature');
  if (!id || !timestamp || !signatureHeader) return false;

  if (!/^\d+$/.test(timestamp)) return false;
  const ts = Number(timestamp);
  const now = args.nowSec ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > SIGNATURE_TOLERANCE_SEC) return false;

  const key = decodeWebhookSecret(args.secret);
  if (!key || key.length === 0) return false;

  const expectedB64 = createHmac('sha256', key)
    .update(`${id}.${timestamp}.${args.rawBody}`)
    .digest('base64');
  const expectedBuf = Buffer.from(expectedB64, 'utf8');

  for (const token of signatureHeader.split(/\s+/)) {
    const trimmed = token.trim();
    if (!trimmed) continue;
    const comma = trimmed.indexOf(',');
    if (comma <= 0) continue;
    const version = trimmed.slice(0, comma);
    const sig = trimmed.slice(comma + 1);
    if (version !== 'v1' || !sig) continue;
    const sigBuf = Buffer.from(sig, 'utf8');
    if (sigBuf.length === expectedBuf.length && timingSafeEqual(sigBuf, expectedBuf)) {
      return true;
    }
  }
  return false;
}

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  '#39': "'",
};

function decodeHtmlEntities(input: string): string {
  return input.replace(/&([a-zA-Z0-9#]+);/g, (full, entity: string) => {
    const lower = entity.toLowerCase();
    if (NAMED_ENTITIES[lower] !== undefined) return NAMED_ENTITIES[lower]!;
    if (lower.startsWith('#x')) {
      const code = Number.parseInt(lower.slice(2), 16);
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) return String.fromCodePoint(code);
    } else if (lower.startsWith('#')) {
      const code = Number.parseInt(lower.slice(1), 10);
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) return String.fromCodePoint(code);
    }
    return full;
  });
}

function htmlToPlainText(html: string): string {
  let clean = html
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');

  for (let pass = 0; pass < 5; pass++) {
    const next = clean.replace(/<blockquote\b(?:(?!(?:<\/?blockquote\b))[\s\S])*<\/blockquote>/gi, '\n');
    if (next === clean) break;
    clean = next;
  }

  clean = clean
    .replace(/<div\b[^>]*class=["'][^"']*gmail_quote[^"']*["'][^>]*>[\s\S]*$/i, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6]|section|article|header|footer)>/gi, '\n')
    .replace(/<[^>]+>/g, '');

  return decodeHtmlEntities(clean)
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function stripQuotedReplyLines(text: string): string {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return '';

  const lines = normalized.split('\n');
  let cutIndex = lines.length;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    const next = lines[i + 1]?.trim() ?? '';

    if (/^On .+ wrote:\s*$/i.test(line)) {
      cutIndex = i;
      break;
    }
    if (/^On .+/i.test(line) && /^.*wrote:\s*$/i.test(next)) {
      cutIndex = i;
      break;
    }
    if (/^\d{4}년\s*\d{1,2}월\s*\d{1,2}일[\s\S]*작성:\s*$/.test(line)) {
      cutIndex = i;
      break;
    }
    if (/^-{2,}\s*(Original Message|원본 메시지|Forwarded message)\s*-{2,}$/i.test(line)) {
      cutIndex = i;
      break;
    }
    if (/^(From|보낸\s*사람)\s*:\s*.+/i.test(line)) {
      const lookahead = lines.slice(i + 1, i + 5).some((l) => /^(Sent|Date|날짜|보낸\s*날짜|Subject|제목)\s*:/i.test(l.trim()));
      if (lookahead) {
        cutIndex = i;
        break;
      }
    }
  }

  const kept = lines.slice(0, cutIndex);
  while (kept.length > 0) {
    const tail = kept[kept.length - 1]!.trim();
    if (!tail || tail.startsWith('>')) {
      kept.pop();
    } else {
      break;
    }
  }

  const stripped = kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return stripped || normalized;
}

export function extractReplyText(args: {
  text?: string | null;
  html?: string | null;
  subject?: string | null;
}): string {
  const rawText = args.text?.trim() ?? '';
  if (rawText) {
    return stripQuotedReplyLines(rawText).slice(0, MAX_BODY_CHARS);
  }
  const rawHtml = args.html?.trim() ?? '';
  if (rawHtml) {
    const plain = htmlToPlainText(rawHtml);
    if (plain) {
      return stripQuotedReplyLines(plain).slice(0, MAX_BODY_CHARS);
    }
  }
  const subjectFallback = args.subject?.trim() || '(본문 없음)';
  return subjectFallback.slice(0, MAX_BODY_CHARS);
}

function collectMessageIdCandidates(headers: Record<string, string> | null | undefined): string[] {
  if (!headers) return [];
  const rawValues: string[] = [];
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (lower === 'in-reply-to' || lower === 'references') {
      if (typeof value === 'string' && value.trim()) rawValues.push(value.trim());
    }
  }
  const ids: string[] = [];
  for (const val of rawValues) {
    const bracketed = [...val.matchAll(/<[^<>\s]+>/g)].map((m) => m[0]);
    if (bracketed.length > 0) {
      ids.push(...bracketed);
    } else {
      for (const part of val.split(/\s+/)) {
        const clean = part.trim();
        if (clean) ids.push(clean);
      }
    }
  }
  return [...new Set(ids)];
}

export interface ResendEmailReceivedEvent {
  type?: string;
  created_at?: string;
  data?: {
    email_id?: string;
    from?: string;
    to?: string[];
    subject?: string;
    message_id?: string;
  };
}

export type InboundWebhookResult =
  | { status: 'recorded'; replyId: string; targetKind: string; targetId: string; noticeId: string | null }
  | { status: 'duplicate'; replyId: string }
  | { status: 'unavailable' }
  | {
      status: 'ignored';
      reason: 'unsupported_event' | 'email_not_found' | 'self_sender' | 'unmatched_target' | 'target_not_found';
    };

export async function processInboundEmailWebhook(
  deps: {
    sql: SqlRunner;
    inboundClient: InboundEmailClient;
    env?: Record<string, string | undefined>;
    fetcher?: typeof fetch;
    defer?: (task: () => Promise<void>) => void;
  },
  event: ResendEmailReceivedEvent,
): Promise<InboundWebhookResult> {
  if (event.type !== 'email.received' || !event.data?.email_id?.trim()) {
    return { status: 'ignored', reason: 'unsupported_event' };
  }
  if (!(await hasInquiryRepliesTable(deps.sql))) {
    return { status: 'unavailable' };
  }

  const emailId = event.data.email_id.trim();
  const existing = await findInquiryReplyByProviderEmailId(deps.sql, 'inbound', emailId);
  if (existing) {
    return { status: 'duplicate', replyId: existing.id };
  }

  const received = await deps.inboundClient.get(emailId);
  if (!received) {
    return { status: 'ignored', reason: 'email_not_found' };
  }

  const env = deps.env ?? process.env;
  const fromEmail = parseEmailAddress(received.from);
  const configuredFrom = parseEmailAddress(env.NOTIFY_FROM_EMAIL);
  const replyDomain = inboundReplyDomainFromEnv(env);
  if (
    fromEmail &&
    ((configuredFrom && fromEmail === configuredFrom) ||
      (replyDomain && fromEmail.endsWith(`@${replyDomain}`)))
  ) {
    return { status: 'ignored', reason: 'self_sender' };
  }

  const candidateAddresses = [
    ...received.to,
    ...received.receivedFor,
    ...received.replyTo,
    ...(event.data.to ?? []),
  ];
  const target =
    parseInquiryReplyAddress(candidateAddresses, env) ??
    (await findInquiryTargetByMessageIds(deps.sql, collectMessageIdCandidates(received.headers)));

  if (!target) {
    return { status: 'ignored', reason: 'unmatched_target' };
  }

  const body = extractReplyText({
    text: received.text,
    html: received.html,
    subject: received.subject,
  });
  const sideEffectReqId = deterministicNoticeSourceId('inbound-email', received.id);

  let organizationId: string | null = null;
  let actorUserId: string | null = null;
  let adminPath = '/admin/inquiries';

  if (target.targetKind === 'brand_inquiry') {
    const inquiry = await loadBrandInquiry(deps.sql, target.targetId);
    if (!inquiry) return { status: 'ignored', reason: 'target_not_found' };
    if (inquiry.status !== 'new') {
      await updateBrandInquiryStatus(deps.sql, inquiry.id, 'new');
    }
    adminPath = `/admin/inquiries#inquiry-${inquiry.id}`;
  } else if (target.targetKind === 'render_feedback') {
    const { rows } = await deps.sql.query<{ id: string; user_id: string; status: string }>(
      'select id::text as id, user_id::text as user_id, status from render_feedback where id = $1::uuid limit 1',
      [target.targetId],
    );
    const fb = rows[0];
    if (!fb) return { status: 'ignored', reason: 'target_not_found' };
    if (fb.status !== 'new') {
      await updateRenderFeedbackStatus(deps.sql, fb.id, 'new');
    }
    actorUserId = fb.user_id;
    adminPath = `/admin/inquiries#feedback-${fb.id}`;
    if (await tableExists(deps.sql, 'consumer_support_messages')) {
      await deps.sql.query(
        `insert into consumer_support_messages (
           id, user_id, author_role, created_by, request_id, body
         ) values ($1::uuid, $2::uuid, 'customer', $2::uuid, $3::uuid, $4)
         on conflict (user_id, created_by, request_id) do nothing`,
        [randomUUID(), fb.user_id, sideEffectReqId, body.slice(0, 4000)],
      );
    }
  } else if (target.targetKind === 'consumer_support') {
    const { rows } = await deps.sql.query<{ id: string }>(
      'select id::text as id from profiles where id = $1::uuid limit 1',
      [target.targetId],
    );
    if (!rows[0]) return { status: 'ignored', reason: 'target_not_found' };
    actorUserId = target.targetId;
    adminPath = '/admin/inquiries?kind=team&noticeKind=inquiry_reply#team-inbox';
    if (await tableExists(deps.sql, 'consumer_support_messages')) {
      await deps.sql.query(
        `insert into consumer_support_messages (
           id, user_id, author_role, created_by, request_id, body
         ) values ($1::uuid, $2::uuid, 'customer', $2::uuid, $3::uuid, $4)
         on conflict (user_id, created_by, request_id) do nothing`,
        [randomUUID(), target.targetId, sideEffectReqId, body.slice(0, 4000)],
      );
    }
  } else {
    const orgRes = await deps.sql.query<{ id: string }>(
      'select id::text as id from brand_organizations where id = $1::uuid limit 1',
      [target.targetId],
    );
    if (!orgRes.rows[0]) return { status: 'ignored', reason: 'target_not_found' };
    organizationId = target.targetId;
    adminPath = `/admin/brand-workspace/organizations/${target.targetId}`;

    let senderUserId: string | null = null;
    if (fromEmail) {
      const matched = await deps.sql.query<{ user_id: string }>(
        `select bm.user_id::text as user_id
           from brand_memberships bm
           join profiles p on p.id = bm.user_id
          where bm.organization_id = $1::uuid
            and bm.status = 'active'
            and lower(p.email) = $2
          limit 1`,
        [target.targetId, fromEmail],
      );
      senderUserId = matched.rows[0]?.user_id ?? null;
    }
    if (!senderUserId) {
      const ownerRes = await deps.sql.query<{ user_id: string }>(
        `select user_id::text as user_id
           from brand_memberships
          where organization_id = $1::uuid
            and status = 'active'
          order by case role when 'owner' then 0 when 'editor' then 1 else 2 end,
                   created_at asc
          limit 1`,
        [target.targetId],
      );
      senderUserId = ownerRes.rows[0]?.user_id ?? null;
    }
    actorUserId = senderUserId;
    if (senderUserId && (await tableExists(deps.sql, 'brand_support_messages'))) {
      await deps.sql.query(
        `insert into brand_support_messages (
           id, organization_id, body, author_role, created_by, request_id
         ) values ($1::uuid, $2::uuid, $3, 'brand', $4::uuid, $5::uuid)
         on conflict (organization_id, created_by, request_id) do nothing`,
        [randomUUID(), target.targetId, body.slice(0, 4000), senderUserId, sideEffectReqId],
      );
    }
  }

  const recipientAddress =
    candidateAddresses.map((addr) => parseEmailAddress(addr)).find(Boolean) ?? null;

  const { row, duplicate } = await insertInquiryReply(deps.sql, {
    targetKind: target.targetKind,
    targetId: target.targetId,
    direction: 'inbound',
    channel: 'email',
    actorUserId,
    senderEmail: fromEmail ?? received.from,
    recipientEmail: recipientAddress,
    subject: received.subject,
    body,
    emailStatus: 'not_applicable',
    providerEmailId: received.id,
    messageIdHeader: received.messageId || null,
  });

  if (duplicate) {
    return { status: 'duplicate', replyId: row.id };
  }

  let noticeId: string | null = null;
  if (await inquiryReplyKindAllowed(deps.sql)) {
    const enqueued = await enqueueTeamNotice(deps.sql, 'inquiry_reply', {
      organizationId,
      sourceTable: 'inquiry_replies',
      sourceId: row.id,
      actorUserId,
      actorLabel: fromEmail ?? received.from,
      surface: target.targetKind,
      preview: body.slice(0, 800),
      adminPath,
    });
    noticeId = enqueued.id;
    if (noticeId) {
      const dispatch = async () => {
        await runLiveTeamNoticeDeliveryPass(deps.sql, {
          deliveryId: noticeId!,
          limit: 1,
          env,
          ...(deps.fetcher ? { fetcher: deps.fetcher } : {}),
        });
      };
      if (deps.defer) deps.defer(dispatch);
      else await dispatch();
    }
  }

  return {
    status: 'recorded',
    replyId: row.id,
    targetKind: target.targetKind,
    targetId: target.targetId,
    noticeId,
  };
}
