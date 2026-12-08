import { NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { getSubscriptionSummary, storeSubscriptionSchemaReady } from '@/lib/creator-subscriptions/repo';
import { appleBlockedReason, appleSubscriptionsEnabled, resolveLedgerEnvironment } from '@/lib/mobile/iap/apple-subscriptions';
import { APPLE_SUBSCRIPTION_PRODUCTS } from '@/lib/mobile/iap/subscription-catalog';
import { detectStorePlatformFromRequest } from '@/lib/mobile/store-bridge';
import { sameOriginMutation } from '@/lib/routing/surfaces';

/**
 * `GET /api/mobile/iap/subscriptions` — what the in-app paywall needs: the four products, the member's own
 * id to sign into a purchase, their current subscription, and whether a purchase is offered at all.
 * The iOS store shell only; never cached.
 */
export const dynamic = 'force-dynamic';

const HEADERS: Record<string, string> = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};
const json = (body: unknown, status: number) => NextResponse.json(body, { status, headers: HEADERS });

export async function GET(request: Request): Promise<NextResponse> {
  const platform = detectStorePlatformFromRequest(request);
  if (platform !== 'ios-store') return json({ ok: false, code: 'native_store_only' }, 403);
  if (!sameOriginMutation(new URL(request.url), request.headers)) return json({ ok: false, code: 'forbidden' }, 403);
  const viewer = await getViewer();
  if (viewer.userId === null) return json({ ok: false, code: 'sign_in_required' }, 401);
  if (!appleSubscriptionsEnabled(viewer)) return json({ ok: false, code: 'not_open' }, 403);
  try {
    const sql = await getSqlRunner();
    if (sql === null || !await storeSubscriptionSchemaReady(sql)) return json({ ok: false, code: 'unavailable' }, 503);
    const environment = await resolveLedgerEnvironment(viewer, sql, 'live');
    return json({
      ok: true,
      platform,
      enabled: true,
      appAccountToken: viewer.userId.toLowerCase(),
      products: APPLE_SUBSCRIPTION_PRODUCTS.map(({ planId, productId, monthlyCredits, allowsVideo, fallbackPriceKrw }) => ({ planId, productId, monthlyCredits, allowsVideo, fallbackPriceKrw })),
      subscription: await getSubscriptionSummary(sql, viewer.userId, { environment }),
      blockedReason: await appleBlockedReason(sql, viewer.userId, 'live'),
    }, 200);
  } catch {
    return json({ ok: false, code: 'unavailable' }, 503);
  }
}
