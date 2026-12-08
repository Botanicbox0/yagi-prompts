import { NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { isSameOrigin } from '@/lib/billing/toss-runtime';
import { getSqlRunner } from '@/lib/db/connect';
import { readBoundedBody } from '@/lib/creator-subscriptions/http';
import { getSubscriptionSummary, storeSubscriptionSchemaReady } from '@/lib/creator-subscriptions/repo';
import { appleSubscriptionsEnabled, syncAppleTransactions } from '@/lib/mobile/iap/apple-subscriptions';
import { detectStorePlatformFromRequest } from '@/lib/mobile/store-bridge';
import { configuredPremiumEditLimit } from '@/lib/premium-editing/budget';

/**
 * `POST /api/mobile/iap/subscriptions/sync` — the app hands over the signed transactions the store gave it
 * (after a purchase, a restore, or coming back to the foreground). Each is verified against Apple's
 * certificate chain and applied to the ledger; the app finishes a transaction with the store only on 200.
 * Nothing in the body is trusted: the plan, the dates and the member all come from inside the signature.
 */
export const dynamic = 'force-dynamic';

const HEADERS: Record<string, string> = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};
const json = (body: unknown, status: number) => NextResponse.json(body, { status, headers: HEADERS });
/** Ten signed transactions of at most 16 KB each, plus the JSON around them. */
const MAX_BODY_BYTES = 200 * 1024;
const FAILURE_STATUS: Record<string, number> = {
  bad_request: 400, invalid_receipt: 400, account_mismatch: 403, subscription_exists: 409, sign_in_required: 401,
};

export async function POST(request: Request): Promise<NextResponse> {
  const platform = detectStorePlatformFromRequest(request);
  if (platform !== 'ios-store') return json({ ok: false, code: 'native_store_only' }, 403);
  if (!isSameOrigin(request)) return json({ ok: false, code: 'forbidden' }, 403);
  const viewer = await getViewer();
  if (viewer.userId === null) return json({ ok: false, code: 'sign_in_required' }, 401);
  if (!appleSubscriptionsEnabled(viewer)) return json({ ok: false, code: 'not_open' }, 403);
  let body: Record<string, unknown>;
  try {
    const bytes = await readBoundedBody(request, MAX_BODY_BYTES);
    const parsed: unknown = bytes ? JSON.parse(new TextDecoder().decode(bytes)) : null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return json({ ok: false, code: 'bad_request' }, 400);
    body = parsed as Record<string, unknown>;
  } catch {
    return json({ ok: false, code: 'bad_request' }, 400);
  }
  try {
    const sql = await getSqlRunner();
    if (sql === null || !await storeSubscriptionSchemaReady(sql)) return json({ ok: false, code: 'unavailable' }, 503);
    const result = await syncAppleTransactions({ sql, premiumEditLimit: configuredPremiumEditLimit() }, viewer, {
      signedTransactions: body.signedTransactions,
      starterImageOnlyAck: body.starterImageOnlyAck === true,
    });
    if (!result.ok) return json({ ok: false, code: result.code }, FAILURE_STATUS[result.code] ?? 400);
    return json({
      ok: true,
      subscription: await getSubscriptionSummary(sql, viewer.userId, { environment: result.environment }),
      applied: result.applied,
    }, 200);
  } catch {
    // Nothing is finished with the store on this answer: the app sends the same transactions again.
    return json({ ok: false, code: 'unavailable' }, 503);
  }
}
