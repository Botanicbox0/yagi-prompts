import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { BUSINESS } from '@/lib/legal/documents';

/**
 * Signed per-thread `Reply-To` addresses (`r+<kindCode>-<idHex32>-<hmac12>@<domain>`) so
 * customer email replies route back to the exact inquiry/feedback/support thread via Resend
 * inbound webhooks while falling back cleanly to `BUSINESS.email` when inbound is unconfigured.
 */

export const INQUIRY_TARGET_KINDS = [
  'brand_inquiry',
  'render_feedback',
  'consumer_support',
  'brand_support',
] as const;

export type InquiryTargetKind = (typeof INQUIRY_TARGET_KINDS)[number];

type KindCode = 'b' | 'f' | 'c' | 's';

const KIND_TO_CODE: Record<InquiryTargetKind, KindCode> = {
  brand_inquiry: 'b',
  render_feedback: 'f',
  consumer_support: 'c',
  brand_support: 's',
};

const CODE_TO_KIND: Record<KindCode, InquiryTargetKind> = {
  b: 'brand_inquiry',
  f: 'render_feedback',
  c: 'consumer_support',
  s: 'brand_support',
};

const HOSTNAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const REPLY_LOCAL_RE = /^r\+([bfcs])-([0-9a-f]{32})-([0-9a-f]{12})$/;
const EMAIL_SHAPE_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

export function inboundReplyDomainFromEnv(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const raw = env.INBOUND_REPLY_DOMAIN?.trim().replace(/^@+/, '').toLowerCase() ?? '';
  if (!raw || raw.length > 253 || !HOSTNAME_RE.test(raw)) return null;
  return raw;
}

export function inboundReplySecretFromEnv(
  env: Record<string, string | undefined> = process.env,
): string | null {
  for (const raw of [
    env.INBOUND_REPLY_SECRET,
    env.RESEND_INBOUND_WEBHOOK_SECRET,
    env.NOTIFY_TOKEN_SECRET,
  ]) {
    const val = raw?.trim() ?? '';
    if (val.length >= 16 && !val.endsWith('...') && !val.startsWith('YOUR-')) {
      return val;
    }
  }
  return null;
}

export function isInboundReplyEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return inboundReplyDomainFromEnv(env) !== null && inboundReplySecretFromEnv(env) !== null;
}

function signToken(code: KindCode, idHex32: string, secret: string): string {
  return createHmac('sha256', secret)
    .update(`inquiry-reply:${code}:${idHex32}`)
    .digest('hex')
    .slice(0, 12);
}

export function buildInquiryReplyTo(
  targetKind: InquiryTargetKind,
  targetId: string,
  env: Record<string, string | undefined> = process.env,
): string {
  if (!z.string().uuid().safeParse(targetId).success) return BUSINESS.email;
  const domain = inboundReplyDomainFromEnv(env);
  const secret = inboundReplySecretFromEnv(env);
  if (domain === null || secret === null) return BUSINESS.email;
  const code = KIND_TO_CODE[targetKind];
  const idHex32 = targetId.replace(/-/g, '').toLowerCase();
  const sig = signToken(code, idHex32, secret);
  return `r+${code}-${idHex32}-${sig}@${domain}`;
}

export function parseEmailAddress(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const bracketed = raw.match(/<([^<>]+)>/);
  const candidate = (bracketed ? bracketed[1]! : raw).trim().toLowerCase();
  if (!candidate || candidate.length > 320 || !EMAIL_SHAPE_RE.test(candidate)) return null;
  return candidate;
}

export interface ParsedInquiryReplyAddress {
  targetKind: InquiryTargetKind;
  targetId: string;
  address: string;
}

export function parseInquiryReplyAddress(
  addresses: string | readonly string[],
  env: Record<string, string | undefined> = process.env,
): ParsedInquiryReplyAddress | null {
  const domain = inboundReplyDomainFromEnv(env);
  const secret = inboundReplySecretFromEnv(env);
  if (domain === null || secret === null) return null;

  const list = typeof addresses === 'string' ? [addresses] : addresses;
  for (const raw of list) {
    const email = parseEmailAddress(raw);
    if (!email) continue;
    const at = email.lastIndexOf('@');
    const local = email.slice(0, at);
    const host = email.slice(at + 1);
    if (host !== domain) continue;
    const match = REPLY_LOCAL_RE.exec(local);
    if (!match) continue;
    const code = match[1] as KindCode;
    const idHex32 = match[2]!;
    const sig = match[3]!;
    const expected = signToken(code, idHex32, secret);
    if (sig.length !== expected.length) continue;
    if (!timingSafeEqual(Buffer.from(sig, 'utf8'), Buffer.from(expected, 'utf8'))) continue;
    const uuid = `${idHex32.slice(0, 8)}-${idHex32.slice(8, 12)}-${idHex32.slice(12, 16)}-${idHex32.slice(16, 20)}-${idHex32.slice(20)}`;
    return {
      targetKind: CODE_TO_KIND[code],
      targetId: uuid,
      address: email,
    };
  }
  return null;
}
