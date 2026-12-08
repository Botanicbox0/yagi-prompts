import { NextResponse } from 'next/server';
import { getSqlRunner } from '@/lib/db/connect';
import { readBoundedBody } from '@/lib/creator-subscriptions/http';
import { storeSubscriptionSchemaReady } from '@/lib/creator-subscriptions/repo';
import { APPLE_NOTIFICATION_MAX_BYTES } from '@/lib/mobile/iap/apple-jws';
import { processAppleNotification } from '@/lib/mobile/iap/apple-subscriptions';
import { configuredPremiumEditLimit } from '@/lib/premium-editing/budget';

/**
 * `POST /api/mobile/iap/apple/notifications` — App Store Server Notifications V2.
 *
 * Called by the store's servers, so there is no session and no origin to check: the signed payload is the
 * authentication. It is verified against the pinned Apple root before a single field is read, and so is each
 * signed part inside it (lib/mobile/iap/apple-subscriptions.ts `processAppleNotification`).
 *
 *   200  taken — processed, seen before, or kept on record only
 *   400  not a payload Apple signed for this app
 *   413  larger than a notification can be
 *   500  our side failed — the store delivers the same notification again
 *   503  the ledger is not ready on this deployment — likewise retried
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const HEADERS: Record<string, string> = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};
const json = (body: unknown, status: number) => NextResponse.json(body, { status, headers: HEADERS });

export async function POST(request: Request): Promise<NextResponse> {
  let signedPayload: unknown;
  try {
    const bytes = await readBoundedBody(request, APPLE_NOTIFICATION_MAX_BYTES);
    if (!bytes) return json({ ok: false, code: 'too_large' }, 413);
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    signedPayload = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>).signedPayload : undefined;
  } catch {
    return json({ ok: false, code: 'invalid_receipt' }, 400);
  }
  if (typeof signedPayload !== 'string') return json({ ok: false, code: 'invalid_receipt' }, 400);
  let sql;
  try {
    sql = await getSqlRunner();
    if (sql === null || !await storeSubscriptionSchemaReady(sql)) return json({ ok: false, code: 'unavailable' }, 503);
  } catch {
    return json({ ok: false, code: 'unavailable' }, 503);
  }
  try {
    const outcome = await processAppleNotification({ sql, premiumEditLimit: configuredPremiumEditLimit() }, signedPayload);
    return outcome.status === 200 ? json({ ok: true, result: outcome.result }, 200) : json({ ok: false, code: outcome.code }, 400);
  } catch {
    // No detail leaves: not the payload, not the statement, not the member.
    return json({ ok: false, code: 'processing_failed' }, 500);
  }
}
