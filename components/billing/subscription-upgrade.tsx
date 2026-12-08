'use client';

import { useRef, useState } from 'react';
import type { Locale } from '@/lib/i18n/config';
import { formatCount, formatKrw, interpolate } from '@/lib/i18n/format';
import type { SubscriptionPlanId } from '@/lib/creator-subscriptions/types';
import { formattedDate, subscriptionActionMessage, type SubscriptionCopy } from './subscription-status';

export interface UpgradeOption {
  planId: SubscriptionPlanId;
  /** Today's payment after deducting remaining-day prorated credit, re-checked under locks on confirm. */
  amountKrw: number;
  amount: string;
  proratedCreditKrw?: number;
  proratedCredit?: string;
  remainingDays?: number;
  totalDays?: number;
  /** Full monthly credits granted for the fresh Cycle-Reset period. */
  unitsDelta: number;
  newPeriodEnd?: string | null;
  newMonthlyPrice: string;
}

/** What a refusal of the upgrade means, in the member's words. Codes with no upgrade-specific line fall back to the shared ones. */
export function upgradeMessage(code: string | undefined, copy: SubscriptionCopy): string {
  switch (code) {
    case 'not_upgradable': return copy.upgradeNotUpgradable;
    case 'cancel_scheduled': return copy.upgradeCancelScheduled;
    case 'period_expired': return copy.upgradePeriodExpired;
    case 'renewal_imminent': return copy.upgradeRenewalImminent;
    case 'price_changed': return copy.upgradePriceChanged;
    case 'store_managed': return copy.upgradeStoreManaged;
    case 'not_open': return copy.upgradeNotOpen;
    case 'upgrade_refunded': return copy.upgradeRefunded;
    case 'refund_pending': return copy.upgradeRefundPending;
    case 'already_processed': case 'conflict': return copy.upgradeAlreadyProcessed;
    default: return subscriptionActionMessage(code, copy);
  }
}

/**
 * The upgrade confirmation: what is charged now, what is added now, when the added credits end, and what the
 * next payment becomes — all four before the consent tick. Every number here came from the server's quote;
 * the server works them out again, under locks, when the member confirms.
 */
export function SubscriptionUpgrade({ subscriptionId, locale, copy, currentPlanId, options, initialPlanId, periodEnd, nextBillingAt, consentVersion, refusal = null, testMode = false }: {
  subscriptionId: string; locale: Locale; copy: SubscriptionCopy; currentPlanId: SubscriptionPlanId;
  options: UpgradeOption[]; initialPlanId: SubscriptionPlanId | null; periodEnd: string | null; nextBillingAt: string | null;
  consentVersion: string;
  /** Why no upgrade is offered at all (the server's code), when none is. */
  refusal?: string | null; testMode?: boolean;
}) {
  const [list, setList] = useState(options);
  const [planId, setPlanId] = useState<SubscriptionPlanId | null>(options.find(option => option.planId === initialPlanId)?.planId ?? options[0]?.planId ?? null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const inFlight = useRef(false);
  // One request id per plan chosen: pressing twice, or again after a lost answer, is the same request to the server.
  const requestIds = useRef<Partial<Record<SubscriptionPlanId, string>>>({});
  const chosen = list.find(option => option.planId === planId) ?? null;

  /** The server refused the amount shown: read its quote again so the next press agrees to the amount it names. */
  async function requote(target: SubscriptionPlanId) {
    try {
      const response = await fetch(`/api/creator-subscriptions/${encodeURIComponent(subscriptionId)}/upgrade?to=${target}`, { cache: 'no-store', credentials: 'same-origin' });
      const data = await response.json().catch(() => ({})) as { ok?: boolean; quote?: { amountKrw?: unknown; proratedCreditKrw?: unknown; remainingDays?: unknown; totalDays?: unknown; unitsDelta?: unknown; newPeriodEnd?: unknown; newMonthlyAmountKrw?: unknown } };
      const quote = data.quote;
      if (!response.ok || data.ok !== true || !quote || typeof quote.amountKrw !== 'number' || typeof quote.unitsDelta !== 'number' || typeof quote.newMonthlyAmountKrw !== 'number') return;
      const { amountKrw, proratedCreditKrw, remainingDays, totalDays, unitsDelta, newPeriodEnd, newMonthlyAmountKrw } = quote as {
        amountKrw: number; proratedCreditKrw?: number; remainingDays?: number; totalDays?: number;
        unitsDelta: number; newPeriodEnd?: string; newMonthlyAmountKrw: number;
      };
      setList(current => current.map(option => option.planId === target
        ? {
            ...option,
            amountKrw,
            amount: formatKrw(amountKrw, locale),
            proratedCreditKrw: typeof proratedCreditKrw === 'number' ? proratedCreditKrw : option.proratedCreditKrw,
            proratedCredit: typeof proratedCreditKrw === 'number' ? formatKrw(proratedCreditKrw, locale) : option.proratedCredit,
            remainingDays: typeof remainingDays === 'number' ? remainingDays : option.remainingDays,
            totalDays: typeof totalDays === 'number' ? totalDays : option.totalDays,
            unitsDelta,
            newPeriodEnd: typeof newPeriodEnd === 'string' ? newPeriodEnd : option.newPeriodEnd,
            newMonthlyPrice: formatKrw(newMonthlyAmountKrw, locale),
          }
        : option));
      setConsent(false);
    } catch { /* The message already asks the member to check again. */ }
  }

  async function confirm() {
    if (!chosen || !consent || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const requestId = requestIds.current[chosen.planId] ??= crypto.randomUUID();
      const response = await fetch(`/api/creator-subscriptions/${encodeURIComponent(subscriptionId)}/upgrade`, {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toPlanId: chosen.planId, requestId, consent: true, consentVersion, expectedAmountKrw: chosen.amountKrw }),
      });
      const data = await response.json().catch(() => ({})) as { ok?: boolean; code?: string };
      if (response.ok && data.ok === true) { setDone(true); return; }
      if (data.code === 'sign_in_required') { window.location.assign(`/auth/choose?next=${encodeURIComponent(`/billing/subscription/upgrade?to=${chosen.planId}`)}`); return; }
      // A request the server settled (refused, declined, returned) is over: the next press is a new request.
      if (!['payment_pending', 'unavailable'].includes(data.code ?? '')) delete requestIds.current[chosen.planId];
      setError(upgradeMessage(data.code, copy));
      if (data.code === 'price_changed') await requote(chosen.planId);
    } catch { setError(copy.error); }
    finally { inFlight.current = false; setBusy(false); }
  }

  if (done) return <section data-subscription-upgrade="done" role="status" className="mt-7 max-w-xl rounded-2xl border border-hairline p-5 sm:p-7">
    <h2 className="text-xl font-semibold">{copy.upgradeDoneTitle}</h2>
    <p className="mt-3 text-sm leading-relaxed opacity-75">{copy.upgradeDoneBody}</p>
    <a href="/account" className="mt-5 inline-flex min-h-12 items-center rounded-full bg-black px-5 py-3 text-sm font-semibold text-white">{copy.account}</a>
  </section>;

  if (!chosen) return <section data-subscription-upgrade="unavailable" className="mt-7 max-w-xl rounded-2xl border border-hairline p-5 sm:p-7">
    <p role="status" className="text-sm leading-relaxed">{refusal ? upgradeMessage(refusal, copy) : copy.upgradeNone}</p>
  </section>;

  const resetEndDate = formattedDate(chosen.newPeriodEnd ?? nextBillingAt ?? periodEnd, locale, copy.datePending);
  return <section data-subscription-upgrade="ready" data-subscription-upgrade-plan={chosen.planId} className="mt-7 max-w-xl rounded-2xl border border-hairline p-5 sm:p-7">
    <p className="text-sm opacity-70">{interpolate(copy.upgradeCurrent, { plan: copy.planNames[currentPlanId] })}</p>
    {testMode && <p className="mt-3 text-sm text-accent">{copy.testMode}</p>}
    <fieldset className="mt-5">
      <legend className="text-sm font-medium">{copy.upgradeChoose}</legend>
      <div className="mt-3 flex flex-wrap gap-2">
        {list.map(option => <label key={option.planId} className="relative cursor-pointer">
          <input type="radio" name="upgrade-plan" value={option.planId} checked={option.planId === chosen.planId} disabled={busy}
            onChange={() => { setPlanId(option.planId); setConsent(false); setError(''); }} className="peer sr-only" />
          <span className="flex min-h-11 items-center rounded-full border border-hairline px-4 text-sm font-medium peer-checked:border-black peer-checked:bg-black peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2">{copy.planNames[option.planId]}</span>
        </label>)}
      </div>
    </fieldset>
    <dl className="mt-6 space-y-3 border-t border-hairline pt-5 text-sm leading-relaxed" aria-live="polite">
      <div><dt className="sr-only">{copy.upgradeChoose}</dt><dd data-upgrade-amount className="text-2xl font-semibold tabular-nums">{interpolate(copy.upgradePayNow, { price: chosen.amount })}</dd></div>
      {typeof chosen.proratedCredit === 'string' && typeof chosen.remainingDays === 'number' && (chosen.proratedCreditKrw ?? 0) > 0 && (
        <div><dd data-upgrade-proration className="text-xs opacity-70 tabular-nums">{interpolate(copy.upgradeProration, { credit: chosen.proratedCredit, days: String(chosen.remainingDays) })}</dd></div>
      )}
      <div><dd data-upgrade-credits className="font-medium tabular-nums">{interpolate(copy.upgradeCreditsAdded, { credits: formatCount(chosen.unitsDelta, locale) })}</dd></div>
      <div><dd data-upgrade-expiry className="opacity-75">{interpolate(copy.upgradeExpiry, { date: resetEndDate })}</dd></div>
      <div><dd data-upgrade-next className="opacity-75">{interpolate(copy.upgradeNextBilling, { date: resetEndDate, price: chosen.newMonthlyPrice })}</dd></div>
    </dl>
    <a href="/billing/subscription/terms" target="_blank" rel="noreferrer" className="mt-4 inline-flex min-h-11 items-center text-sm underline underline-offset-4">{copy.termsLink}</a>
    <label className="mt-4 flex cursor-pointer items-start gap-3 text-sm leading-relaxed"><input data-upgrade-consent type="checkbox" checked={consent} disabled={busy} onChange={event => setConsent(event.target.checked)} className="mt-1 size-4 shrink-0 accent-black" /><span>{copy.upgradeConsent}</span></label>
    <button data-upgrade-confirm type="button" disabled={!consent || busy} onClick={() => void confirm()} className="mt-6 min-h-12 w-full rounded-full bg-black px-5 py-3 text-sm font-semibold text-white disabled:opacity-35">{busy ? copy.busy : interpolate(copy.upgradeConfirm, { price: chosen.amount })}</button>
    {error && <p role="alert" className="mt-4 text-sm text-accent">{error}</p>}
  </section>;
}
