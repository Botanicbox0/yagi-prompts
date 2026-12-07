import { after, NextResponse } from 'next/server';
import { getSqlRunner } from '@/lib/db/connect';
import {
  processInboundEmailWebhook,
  verifyResendWebhookSignature,
  type ResendEmailReceivedEvent,
} from '@/lib/inquiries/inbound';
import {
  InboundEmailFetchError,
  inboundEmailClientFromEnv,
} from '@/lib/notify/mailer-live';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_WEBHOOK_BYTES = 262_144;
const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' };

function json(body: Record<string, unknown>, status: number) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

function readInboundWebhookSecret(env: NodeJS.ProcessEnv = process.env): string | null {
  const val = env.RESEND_INBOUND_WEBHOOK_SECRET?.trim() ?? '';
  if (val.length < 16 || val.endsWith('...') || val.startsWith('YOUR-')) return null;
  return val;
}

export async function POST(request: Request) {
  const secret = readInboundWebhookSecret(process.env);
  if (!secret) {
    return json({ ok: false, error: 'not_configured' }, 404);
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return json({ ok: false, error: 'invalid_body' }, 400);
  }

  if (Buffer.byteLength(rawBody, 'utf8') > MAX_WEBHOOK_BYTES) {
    return json({ ok: false, error: 'payload_too_large' }, 413);
  }

  if (!verifyResendWebhookSignature({ rawBody, headers: request.headers, secret })) {
    return json({ ok: false, error: 'invalid_signature' }, 401);
  }

  let event: ResendEmailReceivedEvent;
  try {
    event = JSON.parse(rawBody) as ResendEmailReceivedEvent;
  } catch {
    return json({ ok: false, error: 'invalid_json' }, 400);
  }

  if (event?.type !== 'email.received') {
    return json({ ok: true, status: 'ignored' }, 200);
  }

  const inboundClient = inboundEmailClientFromEnv(process.env);
  if (!inboundClient) {
    return json({ ok: false, error: 'provider_unconfigured' }, 503);
  }

  try {
    const sql = await getSqlRunner();
    if (!sql) {
      return json({ ok: false, error: 'database_unavailable' }, 503);
    }
    const outcome = await processInboundEmailWebhook(
      {
        sql,
        inboundClient,
        env: process.env,
        defer: (task) =>
          after(async () => {
            try {
              await task();
            } catch (err) {
              console.error('[inbound-email] deferred notice failed', err);
            }
          }),
      },
      event,
    );
    return json({ ok: true, ...outcome }, 200);
  } catch (err) {
    if (err instanceof InboundEmailFetchError) {
      if (err.retryable) {
        return json({ ok: false, error: 'upstream_retryable' }, 503);
      }
      return json({ ok: false, status: 'failed' }, 200);
    }
    console.error('[inbound-email] webhook failed', err);
    return json({ ok: false, error: 'internal_error' }, 503);
  }
}

export function GET() {
  return new NextResponse(null, { status: 405, headers: { ...NO_STORE_HEADERS, Allow: 'POST' } });
}
