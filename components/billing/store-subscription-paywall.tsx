'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Locale } from '@/lib/i18n/config';
import { formatCount, interpolate } from '@/lib/i18n/format';
import type { SubscriptionPlanId, SubscriptionSummary } from '@/lib/creator-subscriptions/types';
import { onStoreTransaction, storeBridge, storeBridgeAvailable, syncStoreTransactions, type StoreProduct } from '@/lib/mobile/iap/bridge';
import type { SubscriptionCopy } from './subscription-status';

export interface StorePaywallProduct {
  planId: SubscriptionPlanId;
  productId: string;
  monthlyCredits: number;
  allowsVideo: boolean;
  /** The Korean storefront price, formatted; replaced by the store's own localized price once it answers. */
  fallbackPrice: string;
}

/**
 * The monthly plans inside the iOS app. The store sells them, so nothing on this screen leads to the web:
 * a plan is bought in the store's own sheet, the signed transaction it returns is sent to the server, and
 * the purchase is finished with the store only after the server recorded it.
 *
 * The image-only plan carries the same notice as on the web ("이미지 전용 · 영상 생성 불가") and its own
 * confirmation tick: without it the Starter button stays disabled.
 */
export function StoreSubscriptionPaywall({ copy, locale, products, appAccountToken, enabled, blockedReason = null, subscription, initialPlanId = null }: {
  copy: SubscriptionCopy; locale: Locale; products: StorePaywallProduct[];
  /** The signed-in member's id: the store signs it into the transaction, and the server grants to nobody else. */
  appAccountToken: string;
  /** In-app plans are on sale to this viewer (server decision). */
  enabled: boolean;
  blockedReason?: 'toss_subscription_exists' | null;
  subscription: SubscriptionSummary | null;
  initialPlanId?: SubscriptionPlanId | null;
}) {
  const [bridge, setBridge] = useState(false);
  const [prices, setPrices] = useState<Record<string, StoreProduct>>({});
  const [summary, setSummary] = useState(subscription);
  const [starterAck, setStarterAck] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'status' | 'alert'; text: string } | null>(null);
  const inFlight = useRef(false);
  const productIds = products.map(product => product.productId);
  const productKey = productIds.join(',');

  const refresh = useCallback(async () => {
    try {
      const response = await fetch('/api/mobile/iap/subscriptions', { cache: 'no-store', credentials: 'same-origin' });
      const data = await response.json().catch(() => ({})) as { ok?: boolean; subscription?: SubscriptionSummary | null };
      if (response.ok && data.ok === true) setSummary(data.subscription ?? null);
    } catch { /* Keep the last confirmed plan when a read fails. */ }
  }, []);

  /** What the store says this device holds → the server. Finishes each transaction the server took. */
  const restore = useCallback(async (announce: boolean) => {
    if (!storeBridgeAvailable() || inFlight.current) return;
    inFlight.current = true;
    if (announce) { setBusy('restore'); setNotice(null); }
    try {
      const signed = await storeBridge.entitlements();
      const synced = await syncStoreTransactions(signed);
      if (synced.ok) await refresh();
      if (announce) setNotice(synced.ok ? { tone: 'status', text: copy.storeRestored }
        : { tone: 'alert', text: synced.code === 'account_mismatch' ? copy.storeAccountMismatch : copy.storeSyncFailed });
    } catch { if (announce) setNotice({ tone: 'alert', text: copy.storeFailed }); }
    finally { inFlight.current = false; if (announce) setBusy(null); }
  }, [copy, refresh]);

  useEffect(() => {
    const available = storeBridgeAvailable();
    setBridge(available);
    if (!available || !enabled) return;
    let active = true;
    void storeBridge.products(productKey.split(',')).then(list => {
      if (active) setPrices(Object.fromEntries(list.map(product => [product.productId, product])));
    }).catch(() => { /* The fallback price stays. */ });
    // On opening and on coming back to the foreground: whatever the store holds is brought to the server.
    void restore(false);
    const onVisible = () => { if (document.visibilityState === 'visible') void restore(false); };
    document.addEventListener('visibilitychange', onVisible);
    // A renewal, or a purchase approved later, pushed by the store while this screen is open.
    const stop = onStoreTransaction(jws => { void syncStoreTransactions([jws]).then(result => { if (result.ok) void refresh(); }).catch(() => {}); });
    return () => { active = false; document.removeEventListener('visibilitychange', onVisible); stop(); };
  }, [enabled, productKey, refresh, restore]);

  async function buy(product: StorePaywallProduct) {
    if (inFlight.current || !bridge) return;
    if (!product.allowsVideo && !starterAck) return;
    inFlight.current = true;
    setBusy(product.productId);
    setNotice(null);
    try {
      const purchase = await storeBridge.purchase(product.productId, appAccountToken);
      if (purchase.status !== 'purchased') {
        // `pending` waits for someone's approval: it is not a purchase, and nothing is granted for it.
        if (purchase.status === 'pending') setNotice({ tone: 'status', text: copy.storePending });
        if (purchase.status === 'failed') setNotice({ tone: 'alert', text: copy.storeFailed });
        return;
      }
      const synced = await syncStoreTransactions([purchase.jws], { starterImageOnlyAck: !product.allowsVideo && starterAck });
      if (!synced.ok) {
        // Not finished with the store: the same purchase is delivered again by "restore" or the next launch.
        setNotice({ tone: 'alert', text: synced.code === 'account_mismatch' ? copy.storeAccountMismatch : synced.code === 'subscription_exists' ? copy.storeBlockedExisting : copy.storeSyncFailed });
        return;
      }
      await storeBridge.finish(purchase.transactionId).catch(() => { /* The store offers it again; the server answers "duplicate". */ });
      await refresh();
      setNotice({ tone: 'status', text: copy.confirmedTitle });
    } catch { setNotice({ tone: 'alert', text: copy.storeFailed }); }
    finally { inFlight.current = false; setBusy(null); }
  }

  const current = summary && summary.provider === 'apple' && summary.hasAccess ? summary.planId : null;
  const sellable = enabled && bridge && !blockedReason;
  return <section data-store-paywall={sellable ? 'open' : blockedReason ? 'blocked' : 'preparing'} className="mt-7 max-w-xl">
    <p className="text-sm leading-relaxed opacity-75">{copy.storeBody}</p>
    {blockedReason && <p role="status" data-store-paywall-blocked className="mt-5 rounded-2xl border border-hairline p-5 text-sm leading-relaxed">{copy.storeBlockedExisting}</p>}
    {!blockedReason && !sellable && <p role="status" className="mt-5 rounded-2xl border border-hairline p-5 text-sm leading-relaxed">{copy.storePreparing}</p>}
    <ul className="mt-5 space-y-4">
      {products.map(product => {
        const isCurrent = current === product.planId;
        const imageOnly = !product.allowsVideo;
        return <li key={product.productId} data-store-plan={product.planId} data-store-plan-current={isCurrent ? '' : undefined}
          className={`rounded-2xl border p-5 sm:p-6 ${isCurrent || (!current && initialPlanId === product.planId) ? 'border-black' : 'border-hairline'}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">{copy.planNames[product.planId]}</h2>
            {isCurrent && <span className="rounded-full border border-hairline px-3 py-1 text-xs">{copy.storeCurrent}</span>}
          </div>
          <p data-store-price className="mt-2 text-2xl font-semibold tabular-nums">{interpolate(copy.monthlyPrice, { price: prices[product.productId]?.displayPrice ?? product.fallbackPrice })}</p>
          <p className="mt-1 text-sm font-medium tabular-nums">{interpolate(copy.monthlyCredits, { credits: formatCount(product.monthlyCredits, locale) })}</p>
          {imageOnly && <div data-starter-image-only="store" role="note" className="mt-4 rounded-xl border border-black/25 p-4">
            <p className="text-sm leading-relaxed font-medium">{copy.starterNoVideoNotice}</p>
            {sellable && !isCurrent && <label className="mt-3 flex cursor-pointer items-start gap-3 text-sm leading-relaxed">
              <input data-starter-ack type="checkbox" checked={starterAck} disabled={busy !== null} onChange={event => setStarterAck(event.target.checked)} className="mt-1 size-4 shrink-0 accent-black" />
              <span>{copy.starterAck}</span>
            </label>}
          </div>}
          {sellable && !isCurrent && <button data-store-buy={product.planId} type="button" disabled={busy !== null || (imageOnly && !starterAck)} onClick={() => void buy(product)}
            className="mt-5 min-h-12 w-full rounded-full bg-black px-5 py-3 text-sm font-semibold text-white disabled:opacity-35">
            {busy === product.productId ? copy.busy : interpolate(current ? copy.storeChange : copy.storeSubscribe, { plan: copy.planNames[product.planId] })}
          </button>}
        </li>;
      })}
    </ul>
    {notice && <p role={notice.tone} className={`mt-5 text-sm leading-relaxed ${notice.tone === 'alert' ? 'text-accent' : ''}`}>{notice.text}</p>}
    <p className="mt-6 text-xs leading-relaxed opacity-70">{copy.storeRenewalNotice}</p>
    <p className="mt-2 text-xs leading-relaxed opacity-70">{copy.noRollover}</p>
    <p className="mt-2 text-xs leading-relaxed opacity-70">{copy.storeUpgradeUsageNotice}</p>
    <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1">
      {bridge && enabled && <button data-store-restore type="button" disabled={busy !== null} onClick={() => void restore(true)} className="min-h-11 text-sm underline underline-offset-4 disabled:opacity-40">{busy === 'restore' ? copy.busy : copy.storeRestore}</button>}
      {bridge && current && <button data-store-manage type="button" onClick={() => { void storeBridge.manage().catch(() => {}); }} className="min-h-11 text-sm underline underline-offset-4">{copy.storeManage}</button>}
      <a href="/billing/subscription/terms" className="inline-flex min-h-11 items-center text-sm underline underline-offset-4">{copy.termsLink}</a>
    </div>
  </section>;
}
