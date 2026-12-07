import { randomUUID } from 'node:crypto';
import { sqlCacheRoot, type SqlRunner } from '@/lib/db/sql-runner';
import type { InquiryTargetKind } from './reply-token';

export type ReplyDirection = 'outbound' | 'inbound';
export type ReplyChannel = 'email' | 'in_app' | 'email_and_in_app';
export type ReplyEmailStatus = 'not_applicable' | 'pending' | 'sent' | 'failed';

export interface InquiryReplyRow {
  id: string;
  targetKind: InquiryTargetKind;
  targetId: string;
  direction: ReplyDirection;
  channel: ReplyChannel;
  actorUserId: string | null;
  senderEmail: string | null;
  recipientEmail: string | null;
  subject: string;
  body: string;
  emailStatus: ReplyEmailStatus;
  emailError: string | null;
  pushSentCount: number;
  providerEmailId: string | null;
  messageIdHeader: string | null;
  requestId: string | null;
  createdAt: string;
  sentAt: string | null;
}

interface RawRow {
  id: string;
  target_kind: InquiryTargetKind;
  target_id: string;
  direction: ReplyDirection;
  channel: ReplyChannel;
  actor_user_id: string | null;
  sender_email: string | null;
  recipient_email: string | null;
  subject: string;
  body: string;
  email_status: ReplyEmailStatus;
  email_error: string | null;
  push_sent_count: number | string;
  provider_email_id: string | null;
  message_id_header: string | null;
  request_id: string | null;
  created_at: Date | string;
  sent_at: Date | string | null;
}

const COLUMNS = `id::text as id, target_kind, target_id::text as target_id, direction, channel,
  actor_user_id::text as actor_user_id, sender_email, recipient_email, subject, body,
  email_status, email_error, push_sent_count, provider_email_id, message_id_header,
  request_id::text as request_id, created_at, sent_at`;

const iso = (v: Date | string | null): string | null =>
  v === null ? null : v instanceof Date ? v.toISOString() : String(v);

function toRow(r: RawRow): InquiryReplyRow {
  return {
    id: r.id,
    targetKind: r.target_kind,
    targetId: r.target_id,
    direction: r.direction,
    channel: r.channel,
    actorUserId: r.actor_user_id,
    senderEmail: r.sender_email,
    recipientEmail: r.recipient_email,
    subject: r.subject,
    body: r.body,
    emailStatus: r.email_status,
    emailError: r.email_error,
    pushSentCount: Number(r.push_sent_count ?? 0),
    providerEmailId: r.provider_email_id,
    messageIdHeader: r.message_id_header,
    requestId: r.request_id,
    createdAt: iso(r.created_at) ?? '',
    sentAt: iso(r.sent_at),
  };
}

const POSITIVE_ROOTS = new WeakSet<object>();
const NEGATIVE_ROOTS = new WeakMap<object, number>();
const NEGATIVE_TTL_MS = 60_000;

/** Deploy-order safety: returns false cleanly before migration 0222 reaches Postgres. */
export async function hasInquiryRepliesTable(sql: SqlRunner): Promise<boolean> {
  if (!sql || typeof sql.query !== 'function') return false;
  const root = sqlCacheRoot(sql);
  if (POSITIVE_ROOTS.has(root)) return true;
  const neg = NEGATIVE_ROOTS.get(root);
  if (neg !== undefined && Date.now() - neg < NEGATIVE_TTL_MS) return false;
  try {
    const { rows } = await sql.query<{ t: string | null }>('select to_regclass($1)::text as t', ['public.inquiry_replies']);
    if (rows[0]?.t) {
      NEGATIVE_ROOTS.delete(root);
      POSITIVE_ROOTS.add(root);
      return true;
    }
    NEGATIVE_ROOTS.set(root, Date.now());
    return false;
  } catch {
    return false;
  }
}

export interface InsertInquiryReplyArgs {
  targetKind: InquiryTargetKind;
  targetId: string;
  direction: ReplyDirection;
  channel: ReplyChannel;
  actorUserId?: string | null;
  senderEmail?: string | null;
  recipientEmail?: string | null;
  subject?: string;
  body: string;
  emailStatus?: ReplyEmailStatus;
  emailError?: string | null;
  pushSentCount?: number;
  providerEmailId?: string | null;
  messageIdHeader?: string | null;
  requestId?: string | null;
  sentAt?: Date | null;
}

function trimNullable(raw: string | null | undefined, max: number): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

export async function insertInquiryReply(
  sql: SqlRunner,
  args: InsertInquiryReplyArgs,
): Promise<{ row: InquiryReplyRow; duplicate: boolean }> {
  const id = randomUUID();
  const conflictClause = args.requestId
    ? 'on conflict (target_kind, target_id, request_id) where request_id is not null do nothing'
    : args.providerEmailId
      ? 'on conflict (direction, provider_email_id) where provider_email_id is not null do nothing'
      : '';

  const { rows } = await sql.query<RawRow>(
    `insert into inquiry_replies (
       id, target_kind, target_id, direction, channel, actor_user_id,
       sender_email, recipient_email, subject, body, email_status, email_error,
       push_sent_count, provider_email_id, message_id_header, request_id, sent_at
     ) values (
       $1::uuid, $2, $3::uuid, $4, $5, $6::uuid,
       $7, $8, $9, $10, $11, $12,
       $13::int, $14, $15, $16::uuid, $17::timestamptz
     )
     ${conflictClause}
     returning ${COLUMNS}`,
    [
      id,
      args.targetKind,
      args.targetId,
      args.direction,
      args.channel,
      args.actorUserId ?? null,
      trimNullable(args.senderEmail, 320),
      trimNullable(args.recipientEmail, 320),
      (args.subject ?? '').trim().slice(0, 300),
      args.body.trim().slice(0, 10000),
      args.emailStatus ?? 'not_applicable',
      trimNullable(args.emailError, 300),
      Math.max(0, Math.floor(args.pushSentCount ?? 0)),
      trimNullable(args.providerEmailId, 160),
      trimNullable(args.messageIdHeader, 320),
      args.requestId ?? null,
      args.sentAt ? args.sentAt.toISOString() : null,
    ],
  );
  if (rows[0]) return { row: toRow(rows[0]), duplicate: false };

  if (args.requestId) {
    const existing = await sql.query<RawRow>(
      `select ${COLUMNS} from inquiry_replies
        where target_kind = $1 and target_id = $2::uuid and request_id = $3::uuid
        limit 1`,
      [args.targetKind, args.targetId, args.requestId],
    );
    if (existing.rows[0]) return { row: toRow(existing.rows[0]), duplicate: true };
  }
  if (args.providerEmailId) {
    const existing = await sql.query<RawRow>(
      `select ${COLUMNS} from inquiry_replies
        where direction = $1 and provider_email_id = $2
        limit 1`,
      [args.direction, trimNullable(args.providerEmailId, 160)],
    );
    if (existing.rows[0]) return { row: toRow(existing.rows[0]), duplicate: true };
  }
  throw new Error('inquiry_replies insert returned no row');
}

export async function markInquiryReplyEmailResult(
  sql: SqlRunner,
  replyId: string,
  args: {
    emailStatus: 'sent' | 'failed';
    providerEmailId?: string | null;
    emailError?: string | null;
    pushSentCount?: number;
    sentAt?: Date | null;
  },
): Promise<void> {
  await sql.query(
    `update inquiry_replies
        set email_status = $2,
            provider_email_id = coalesce($3, provider_email_id),
            email_error = $4,
            push_sent_count = coalesce($5::int, push_sent_count),
            sent_at = case when $2 = 'sent' then coalesce($6::timestamptz, now()) else sent_at end
      where id = $1::uuid`,
    [
      replyId,
      args.emailStatus,
      trimNullable(args.providerEmailId, 160),
      trimNullable(args.emailError, 300),
      args.pushSentCount ?? null,
      args.sentAt ? args.sentAt.toISOString() : null,
    ],
  );
}

export async function loadInquiryReplyById(sql: SqlRunner, id: string): Promise<InquiryReplyRow | null> {
  if (!(await hasInquiryRepliesTable(sql))) return null;
  const { rows } = await sql.query<RawRow>(`select ${COLUMNS} from inquiry_replies where id = $1::uuid`, [id]);
  return rows[0] ? toRow(rows[0]) : null;
}

export async function loadInquiryRepliesByTargets(
  sql: SqlRunner,
  targets: ReadonlyArray<{ targetKind: InquiryTargetKind; targetId: string }>,
): Promise<Map<string, InquiryReplyRow[]>> {
  const map = new Map<string, InquiryReplyRow[]>();
  if (targets.length === 0 || !(await hasInquiryRepliesTable(sql))) return map;
  const kinds: InquiryTargetKind[] = [];
  const ids: string[] = [];
  for (const t of targets) {
    kinds.push(t.targetKind);
    ids.push(t.targetId);
  }
  const { rows } = await sql.query<RawRow>(
    `select ${COLUMNS}
       from inquiry_replies
      where (target_kind, target_id) in (select * from unnest($1::text[], $2::uuid[]))
      order by created_at asc, id asc`,
    [kinds, ids],
  );
  for (const row of rows.map(toRow)) {
    const key = `${row.targetKind}:${row.targetId}`;
    const list = map.get(key);
    if (list) list.push(row);
    else map.set(key, [row]);
  }
  return map;
}

export async function findInquiryReplyByProviderEmailId(
  sql: SqlRunner,
  direction: ReplyDirection,
  providerEmailId: string,
): Promise<InquiryReplyRow | null> {
  if (!(await hasInquiryRepliesTable(sql))) return null;
  const { rows } = await sql.query<RawRow>(
    `select ${COLUMNS} from inquiry_replies where direction = $1 and provider_email_id = $2 limit 1`,
    [direction, providerEmailId],
  );
  return rows[0] ? toRow(rows[0]) : null;
}

export async function latestMessageIdForTarget(
  sql: SqlRunner,
  targetKind: InquiryTargetKind,
  targetId: string,
): Promise<string | null> {
  if (!(await hasInquiryRepliesTable(sql))) return null;
  const { rows } = await sql.query<{ message_id_header: string }>(
    `select message_id_header
       from inquiry_replies
      where target_kind = $1
        and target_id = $2::uuid
        and message_id_header is not null
      order by created_at desc, id desc
      limit 1`,
    [targetKind, targetId],
  );
  return rows[0]?.message_id_header ?? null;
}

export async function findInquiryTargetByMessageIds(
  sql: SqlRunner,
  messageIds: readonly string[],
): Promise<{ targetKind: InquiryTargetKind; targetId: string } | null> {
  const clean = messageIds.map((m) => m.trim()).filter((m) => m.length > 0 && m.length <= 320);
  if (clean.length === 0 || !(await hasInquiryRepliesTable(sql))) return null;
  const { rows } = await sql.query<{ target_kind: InquiryTargetKind; target_id: string }>(
    `select target_kind, target_id::text as target_id
       from inquiry_replies
      where message_id_header = any($1::text[])
      order by created_at desc, id desc
      limit 1`,
    [clean],
  );
  return rows[0] ? { targetKind: rows[0].target_kind, targetId: rows[0].target_id } : null;
}
