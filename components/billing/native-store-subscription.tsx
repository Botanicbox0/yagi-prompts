import type { Viewer } from '@/lib/auth/identity';
import { getSqlRunner } from '@/lib/db/connect';
import type { Locale } from '@/lib/i18n/config';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { formatKrw } from '@/lib/i18n/format';
import { getSubscriptionSummary, storeSubscriptionSchemaReady } from '@/lib/creator-subscriptions/repo';
import type { SubscriptionPlanId, SubscriptionSummary } from '@/lib/creator-subscriptions/types';
import { appleBlockedReason, appleSubscriptionsEnabled, resolveLedgerEnvironment } from '@/lib/mobile/iap/apple-subscriptions';
import { APPLE_SUBSCRIPTION_PRODUCTS } from '@/lib/mobile/iap/subscription-catalog';
import { StoreSubscriptionPaywall } from './store-subscription-paywall';

/**
 * What every subscription billing page renders inside a store binary, in place of the web card checkout
 * (server component; the caller has already decided the request came from a store shell):
 *
 *   · iOS — the in-app paywall. Plans are bought through the store's own sheet.
 *   · Android — a plain "being prepared" notice. Nothing is sold in that app yet, and nothing on the screen
 *     leads to a purchase anywhere else.
 *
 * Neither branch sends the card SDK script, a card form, or a link to the web checkout.
 */
export async function NativeStoreSubscription({ platform, viewer, locale, planId = null }: {
  platform: 'ios-store' | 'android-store'; viewer: Viewer; locale: Locale; planId?: SubscriptionPlanId | null;
}) {
  const copy = getDictionary(locale).creatorSubscription;
  if (platform === 'android-store' || !viewer.userId) {
    return <main id="main" data-subscription-enrollment data-store-platform={platform} className="mx-auto min-h-screen max-w-2xl px-5 py-24 sm:px-8">
      <p className="text-sm font-semibold text-accent">TWINGS</p>
      <h1 className="mt-4 text-3xl font-semibold tracking-tight">{copy.title}</h1>
      <p role="status" data-store-preparing className="mt-5 max-w-xl rounded-2xl border border-hairline p-5 text-sm leading-relaxed">{copy.storePreparing}</p>
      <a href="/account" className="mt-7 inline-flex min-h-11 items-center text-sm underline underline-offset-4">{copy.account}</a>
    </main>;
  }
  let enabled = appleSubscriptionsEnabled(viewer);
  let subscription: SubscriptionSummary | null = null;
  let blockedReason: 'toss_subscription_exists' | null = null;
  try {
    const sql = await getSqlRunner();
    if (sql && await storeSubscriptionSchemaReady(sql)) {
      subscription = await getSubscriptionSummary(sql, viewer.userId, { environment: await resolveLedgerEnvironment(viewer, sql, 'live') });
      blockedReason = await appleBlockedReason(sql, viewer.userId, 'live');
    } else enabled = false;
  } catch { enabled = false; }
  return <main id="main" data-subscription-enrollment data-store-platform={platform} className="mx-auto min-h-screen max-w-2xl px-5 py-24 sm:px-8">
    <p className="text-sm font-semibold text-accent">TWINGS</p>
    <h1 className="mt-4 text-3xl font-semibold tracking-tight">{copy.enrollTitle}</h1>
    <StoreSubscriptionPaywall copy={copy} locale={locale} appAccountToken={viewer.userId.toLowerCase()} enabled={enabled} blockedReason={blockedReason}
      subscription={subscription} initialPlanId={planId}
      products={APPLE_SUBSCRIPTION_PRODUCTS.map(product => ({ planId: product.planId, productId: product.productId, monthlyCredits: product.monthlyCredits,
        allowsVideo: product.allowsVideo, fallbackPrice: formatKrw(product.fallbackPriceKrw, locale) }))} />
    <a href="/account" className="mt-7 inline-flex min-h-11 items-center text-sm underline underline-offset-4">{copy.account}</a>
  </main>;
}
