'use client';

import { useEffect, useRef, useState } from 'react';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import type { Locale } from '@/lib/i18n/config';
import { formatCount, formatKrw, interpolate } from '@/lib/i18n/format';
import { SUBSCRIPTION_TERMS_VERSION } from '@/lib/creator-subscriptions/legal';
import { downgradeTargets, normalizeSubscriptionPlanId, planAllowsVideo, SUBSCRIPTION_PLAN_IDS, SUBSCRIPTION_PLANS } from '@/lib/creator-subscriptions/plans';
import type { SubscriptionPlanId, SubscriptionSummary } from '@/lib/creator-subscriptions/types';
import { storeBridge, storeBridgeAvailable } from '@/lib/mobile/iap/bridge';
import { detectStorePlatform, isNativeStoreApp, type StorePlatform } from '@/lib/mobile/store-bridge';

export type SubscriptionCopy = Dictionary['creatorSubscription'];
/** The plan one step above, or `null` at the top. The upgrade screen offers every higher plan; this is where its link opens. */
export function nextPlanUp(planId: SubscriptionPlanId): SubscriptionPlanId | null {
  return SUBSCRIPTION_PLAN_IDS[SUBSCRIPTION_PLAN_IDS.indexOf(planId) + 1] ?? null;
}
export function subscriptionActionMessage(code: string | undefined, copy: SubscriptionCopy): string {
  if (code === 'store_managed') return copy.storeManagedNotice;
  if (code === 'refund_pending') return copy.refundPending;
  if (['authorization_pending', 'payment_pending'].includes(code ?? '')) return copy.paymentPending;
  if (['not_refundable', 'period_used', 'period_expired'].includes(code ?? '')) return copy.refundUnavailable;
  if (code === 'unavailable') return copy.preparing;
  if (code === 'authorization_failed') return copy.registrationFailed;
  if (code === 'expired') return copy.registrationExpired;
  if (code === 'rate_limited') return copy.rateLimited;
  if (code === 'payment_review_required') return copy.paymentReviewRequired;
  if (code === 'key_cleanup_pending') return copy.registrationCleanupPending;
  if (code === 'not_downgradable') return copy.downgradeNotDowngradable;
  if (code === 'starter_ack_required') return copy.starterAckRequired;
  if (code === 'cancel_scheduled') return copy.upgradeCancelScheduled;
  if (code === 'period_expired') return copy.upgradePeriodExpired;
  if (code === 'payment_failed') return copy.paymentFailed;
  return copy.error;
}

export function formattedDate(value: string | null, locale: Locale, fallback: string) {
  if (!value || !Number.isFinite(new Date(value).getTime())) return fallback;
  return new Intl.DateTimeFormat(locale === 'ko' ? 'ko-KR' : 'en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'Asia/Seoul' }).format(new Date(value));
}

/** Only server ledger percentages enter this component; public plan examples are never reused. */
export function SubscriptionStatus({ initial, copy, locale, unavailable = false, storePlatform, theme = 'light' }: {
  initial: SubscriptionSummary | null; copy: SubscriptionCopy; locale: Locale; unavailable?: boolean; storePlatform?: StorePlatform; theme?: 'light' | 'dark';
}) {
  const dark = theme === 'dark';
  const [summary, setSummary] = useState(initial);
  const [action, setAction] = useState<'cancel' | 'refund' | 'downgrade' | null>(null);
  const [downgradePlan, setDowngradePlan] = useState<SubscriptionPlanId | null>(null);
  const [downgradeConsent, setDowngradeConsent] = useState(false);
  const [downgradeStarterAck, setDowngradeStarterAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const id = summary?.id ?? null;
  // Known on the server when `storePlatform` is passed, or read in the browser: a store binary never shows a
  // link into the web pricing/card checkout, and only a shell with the bridge can open the store's sheet.
  const [platform, setPlatform] = useState<StorePlatform>(storePlatform ?? 'web');
  const [storeSheet, setStoreSheet] = useState(false);
  useEffect(() => {
    if (!storePlatform) setPlatform(detectStorePlatform({ userAgent: navigator.userAgent }));
    setStoreSheet(storeBridgeAvailable());
  }, [storePlatform]);
  const nativeShell = isNativeStoreApp(platform);

  async function refresh() {
    if (!id) return;
    const response = await fetch(`/api/creator-subscriptions/${encodeURIComponent(id)}`, { cache: 'no-store', credentials: 'same-origin' });
    const data = await response.json().catch(() => ({})) as { subscription?: SubscriptionSummary | null };
    if (!response.ok || !data.subscription) throw new Error('summary unavailable');
    setSummary(data.subscription);
  }
  useEffect(() => {
    if (!id) return;
    let active = true;
    const reload = async () => {
      try {
        const response = await fetch(`/api/creator-subscriptions/${encodeURIComponent(id)}`, { cache: 'no-store', credentials: 'same-origin' });
        const data = await response.json().catch(() => ({})) as { subscription?: SubscriptionSummary | null };
        if (active && response.ok && data.subscription) setSummary(data.subscription);
      } catch { /* Keep the last confirmed record when a read fails. */ }
    };
    const onFocus = () => { void reload(); };
    window.addEventListener('focus', onFocus);
    window.addEventListener('pageshow', onFocus);
    return () => { active = false; window.removeEventListener('focus', onFocus); window.removeEventListener('pageshow', onFocus); };
  }, [id]);

  async function confirmAction() {
    if (!id || !action || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      let response: Response;
      if (action === 'downgrade') {
        if (!downgradePlan) return;
        response = await fetch(`/api/creator-subscriptions/${encodeURIComponent(id)}/downgrade`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            toPlanId: downgradePlan,
            consent: downgradeConsent,
            consentVersion: SUBSCRIPTION_TERMS_VERSION,
            starterImageOnlyAck: planAllowsVideo(downgradePlan) ? undefined : downgradeStarterAck,
          }),
        });
      } else {
        response = await fetch(`/api/creator-subscriptions/${encodeURIComponent(id)}/${action}`, { method: 'POST', credentials: 'same-origin' });
      }
      const data = await response.json().catch(() => ({})) as { ok?: boolean; code?: string };
      if (!response.ok || data.ok !== true) {
        setError(subscriptionActionMessage(data.code, copy));
        await refresh().catch(() => {});
        return;
      }
      await refresh();
      setAction(null);
      setDowngradeConsent(false);
      setDowngradeStarterAck(false);
    } catch { setError(copy.error); }
    finally { inFlight.current = false; setBusy(false); }
  }

  async function cancelDowngradeSchedule() {
    if (!id || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`/api/creator-subscriptions/${encodeURIComponent(id)}/downgrade`, { method: 'DELETE', credentials: 'same-origin' });
      const data = await response.json().catch(() => ({})) as { ok?: boolean; code?: string };
      if (!response.ok || data.ok !== true) {
        setError(subscriptionActionMessage(data.code, copy));
        await refresh().catch(() => {});
        return;
      }
      await refresh();
    } catch { setError(copy.error); }
    finally { inFlight.current = false; setBusy(false); }
  }

  if (!summary) return <section data-subscription-status={unavailable ? 'unavailable' : 'none'} className={dark ? 'rounded-[20px] border border-[#27272A] bg-[#101013] p-5 sm:p-6' : 'mt-10 max-w-detail border-t border-hairline pt-6'}>
    <h2 className="text-lg font-semibold">{copy.title}</h2><p className="mt-3 text-sm opacity-70">{unavailable ? copy.statusUnavailable : copy.noSubscription}</p>
    {platform !== 'android-store' && <a className="mt-4 inline-flex min-h-11 items-center text-sm underline underline-offset-4" href={platform === 'ios-store' ? '/billing/subscription' : `/${locale}/pricing#monthly`}>{copy.browsePlans}</a>}
  </section>;

  const percent = Math.max(0, Math.min(100, Math.round(summary.remainingPercent)));
  const planId = normalizeSubscriptionPlanId(summary.planId);
  // A plan the App Store sells is changed and cancelled there: none of the card-side controls apply to it.
  const storeManaged = summary.provider === 'apple';
  const manageable = !storeManaged && ['active', 'past_due'].includes(summary.status);
  const upgradeTo = !storeManaged && !nativeShell && summary.status === 'active' && summary.hasAccess && !summary.cancelAtPeriodEnd ? nextPlanUp(planId) : null;
  const downgradeOptions = !storeManaged && !nativeShell && summary.status === 'active' && summary.hasAccess && !summary.cancelAtPeriodEnd ? [...downgradeTargets(planId)].reverse() : [];
  const selectedDowngrade = downgradePlan && downgradeOptions.includes(downgradePlan) ? downgradePlan : (downgradeOptions[0] ?? null);
  const scheduledPlanId = summary.scheduledPlanId ? normalizeSubscriptionPlanId(summary.scheduledPlanId) : null;
  const periodDate = formattedDate(summary.periodEnd, locale, copy.datePending);
  const effectiveNextDate = formattedDate(summary.nextBillingAt ?? summary.periodEnd, locale, periodDate);
  return <section data-subscription-status={summary.status} data-subscription-environment={summary.environment} className={dark ? 'rounded-[20px] border border-[#27272A] bg-[#101013] p-5 sm:p-7' : 'mt-10 max-w-detail rounded-2xl border border-hairline p-5 sm:p-7'}>
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">{copy.title}</h2><span className={`rounded-full border px-3 py-1 text-xs ${dark ? 'border-[#27272A] bg-[#18181C] text-[#EFEFF1]' : 'border-hairline'}`}>{copy.statusLabels[summary.status]}</span></div>
    <p className="mt-4 text-xl font-semibold">{copy.planNames[planId]}</p>
    {summary.environment === 'test' && <p className="mt-3 text-sm text-accent">{copy.testMode}</p>}
    {summary.hasAccess && <div className="mt-5" data-subscription-usage>
      <p className="text-sm font-medium">
        {typeof summary.remainingCredits === 'number' && typeof summary.monthlyCredits === 'number'
          ? interpolate(copy.remainingCredits, {
              remaining: formatCount(summary.remainingCredits, locale),
              total: formatCount(summary.monthlyCredits, locale),
            })
          : interpolate(copy.remaining, { percent: String(percent) })}
      </p>
      <div role="meter" aria-label={copy.usageLabel} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="mt-3 h-2 overflow-hidden rounded-full bg-black/10"><div className="h-full bg-accent" style={{ width: `${percent}%` }} /></div>
    </div>}
    <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2">
      {summary.periodStart && <div><dt className="opacity-60">{copy.period}</dt><dd className="mt-1">{formattedDate(summary.periodStart, locale, copy.datePending)} – {periodDate}</dd></div>}
      <div><dt className="opacity-60">{summary.cancelAtPeriodEnd || !summary.nextBillingAt ? copy.periodEnd : copy.nextBilling}</dt><dd className="mt-1">{summary.cancelAtPeriodEnd || !summary.nextBillingAt ? periodDate : formattedDate(summary.nextBillingAt, locale, copy.datePending)}</dd></div>
    </dl>
    {summary.cancelAtPeriodEnd && <p data-subscription-cancellation-scheduled className="mt-5 text-sm leading-relaxed">{summary.hasAccess ? copy.cancellationScheduled : copy.renewalStopped}</p>}
    {!summary.cancelAtPeriodEnd && scheduledPlanId && (
      <div data-subscription-downgrade-scheduled={scheduledPlanId} className="mt-5 rounded-xl border border-hairline p-4 text-sm leading-relaxed">
        <p>{interpolate(copy.downgradeScheduledBadge, {
          date: effectiveNextDate,
          plan: copy.planNames[scheduledPlanId],
          price: formatKrw(SUBSCRIPTION_PLANS[scheduledPlanId].amountKrw, locale),
        })}</p>
        {manageable && (
          <button data-subscription-downgrade-cancel type="button" disabled={busy} onClick={() => void cancelDowngradeSchedule()}
            className="mt-2 inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4 disabled:opacity-40">
            {busy ? copy.busy : copy.downgradeCancel}
          </button>
        )}
      </div>
    )}
    {summary.status === 'past_due' && <p className="mt-5 text-sm leading-relaxed">{copy.pastDue}</p>}
    {storeManaged && <div data-subscription-store-managed className="mt-6 border-t border-hairline pt-4">
      <p className="text-sm leading-relaxed opacity-75">{copy.storeManagedNotice}</p>
      {storeSheet && <button data-subscription-store-manage type="button" onClick={() => { void storeBridge.manage().catch(() => {}); }} className="mt-2 min-h-11 text-sm underline underline-offset-4">{copy.storeManage}</button>}
    </div>}
    {!action && manageable && <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 border-t border-hairline pt-4">
      {upgradeTo && <a data-subscription-upgrade href={`/billing/subscription/upgrade?to=${upgradeTo}`} className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">{copy.upgradeLink}</a>}
      {downgradeOptions.length > 0 && <button data-subscription-downgrade-open type="button" onClick={() => { setDowngradePlan(scheduledPlanId && downgradeOptions.includes(scheduledPlanId) ? scheduledPlanId : downgradeOptions[0]!); setDowngradeConsent(false); setDowngradeStarterAck(false); setAction('downgrade'); setError(''); }} className="min-h-11 text-sm underline underline-offset-4">{copy.downgradeLink}</button>}
      {!summary.cancelAtPeriodEnd && <button data-subscription-cancel type="button" onClick={() => { setAction('cancel'); setError(''); }} className="min-h-11 text-sm underline underline-offset-4">{copy.cancel}</button>}
      {summary.periodStart && <button data-subscription-refund type="button" onClick={() => { setAction('refund'); setError(''); }} className="min-h-11 text-sm underline underline-offset-4">{copy.refund}</button>}
    </div>}
    {action === 'downgrade' && selectedDowngrade && <div data-subscription-action="downgrade" className="mt-6 border-t border-hairline pt-5">
      <h3 className="font-semibold">{copy.downgradeTitle}</h3>
      <p className="mt-2 text-sm leading-relaxed opacity-75">{interpolate(copy.downgradeBody, { date: effectiveNextDate })}</p>
      <fieldset className="mt-4">
        <legend className="text-sm font-medium">{copy.downgradeChoose}</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {downgradeOptions.map(target => {
            const p = SUBSCRIPTION_PLANS[target];
            return <label key={target} className="relative cursor-pointer">
              <input type="radio" name="downgrade-plan" value={target} checked={target === selectedDowngrade} disabled={busy}
                onChange={() => { setDowngradePlan(target); setDowngradeConsent(false); setDowngradeStarterAck(false); setError(''); }} className="peer sr-only" />
              <span className="flex min-h-11 items-center rounded-full border border-hairline px-4 text-sm font-medium peer-checked:border-black peer-checked:bg-black peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2">
                {copy.planNames[target]} · {formatKrw(p.amountKrw, locale)} ({formatCount(p.monthlyUnits, locale)})
              </span>
            </label>;
          })}
        </div>
      </fieldset>
      {!planAllowsVideo(selectedDowngrade) && (
        <label className="mt-4 flex cursor-pointer items-start gap-3 text-sm leading-relaxed">
          <input data-downgrade-starter-ack type="checkbox" checked={downgradeStarterAck} disabled={busy} onChange={e => setDowngradeStarterAck(e.target.checked)} className="mt-1 size-4 shrink-0 accent-black" />
          <span>{copy.starterAck}</span>
        </label>
      )}
      <label className="mt-3 flex cursor-pointer items-start gap-3 text-sm leading-relaxed">
        <input data-downgrade-consent type="checkbox" checked={downgradeConsent} disabled={busy} onChange={e => setDowngradeConsent(e.target.checked)} className="mt-1 size-4 shrink-0 accent-black" />
        <span>{interpolate(copy.downgradeConsent, { date: effectiveNextDate, plan: copy.planNames[selectedDowngrade], price: formatKrw(SUBSCRIPTION_PLANS[selectedDowngrade].amountKrw, locale) })}</span>
      </label>
      <div className="mt-4 flex flex-wrap gap-3">
        <button data-downgrade-confirm type="button" disabled={busy || !downgradeConsent || (!planAllowsVideo(selectedDowngrade) && !downgradeStarterAck)} onClick={() => void confirmAction()}
          className="min-h-12 rounded-full bg-black px-5 py-3 text-sm font-medium text-white disabled:opacity-40">{busy ? copy.busy : copy.downgradeConfirm}</button>
        <button type="button" disabled={busy} onClick={() => { setAction(null); setError(''); }} className="min-h-12 px-4 text-sm underline underline-offset-4">{copy.back}</button>
      </div>
    </div>}
    {(action === 'cancel' || action === 'refund') && <div data-subscription-action={action} className="mt-6 border-t border-hairline pt-5">
      <h3 className="font-semibold">{action === 'cancel' ? copy.cancelConfirmTitle : copy.refundConfirmTitle}</h3>
      <p className="mt-3 text-sm leading-relaxed opacity-75">{action === 'cancel' ? summary.hasAccess ? copy.cancelConfirmBody : copy.cancelNoAccessBody : copy.refundConfirmBody}</p>
      <div className="mt-4 flex flex-wrap gap-3"><button type="button" disabled={busy} onClick={() => void confirmAction()} className="min-h-12 rounded-full bg-black px-5 py-3 text-sm font-medium text-white disabled:opacity-40">{busy ? copy.busy : action === 'cancel' ? copy.confirmCancel : copy.confirmRefund}</button><button type="button" disabled={busy} onClick={() => { setAction(null); setError(''); }} className="min-h-12 px-4 text-sm underline underline-offset-4">{action === 'cancel' ? copy.keepSubscription : copy.back}</button></div>
    </div>}
    {error && <p role="alert" className="mt-4 text-sm text-accent">{error}</p>}
    <a href="/billing/subscription/terms" className="mt-5 inline-flex min-h-11 items-center text-xs underline underline-offset-4">{copy.termsLink}</a>
  </section>;
}
