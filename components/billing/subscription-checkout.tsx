'use client';

import Script from 'next/script';
import { useRef, useState } from 'react';
import type { Locale } from '@/lib/i18n/config';
import { formatCount, interpolate } from '@/lib/i18n/format';
import type { SubscriptionPlanId } from '@/lib/creator-subscriptions/types';
import { subscriptionActionMessage, type SubscriptionCopy } from './subscription-status';

function SubscriptionEditLimit({ limit, locale, copy }: { limit?: number | null; locale: Locale; copy: SubscriptionCopy }) {
  if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 1 || limit > 1000) return null;
  return <div data-subscription-edit-limit className="mt-4 space-y-2 rounded-xl border border-hairline p-4">
    <p className="text-sm font-medium">{interpolate(copy.premiumEditRequestLimit, { limit: formatCount(limit, locale) })}</p>
    <p className="text-xs leading-relaxed opacity-75">{copy.premiumEditCountNotice}</p>
  </div>;
}

/**
 * The image-only plan's notice (docs: "이미지 전용 · 영상 생성 불가"), shown at both checkout steps with the way
 * out: the same checkout for a plan that makes video.
 */
function StarterImageOnlyNotice({ step, locale, copy }: { step: 'checkout' | 'authorize'; locale: Locale; copy: SubscriptionCopy }) {
  return <div data-starter-image-only={step} role="note" className="mt-4 rounded-xl border border-black/25 p-4">
    <p className="text-sm leading-relaxed font-medium">{copy.starterNoVideoNotice}</p>
    <a data-starter-switch href={`/billing/subscription?plan=creator&locale=${locale}`} className="mt-2 inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">{copy.starterSwitchToCreator}</a>
  </div>;
}

export function SubscriptionCheckout({ planId, locale, copy, price, monthlyCredits, allowsVideo = true, consentVersion, available, testMode = false, liveQa = false, premiumEditLimit }: {
  planId: SubscriptionPlanId; locale: Locale; copy: SubscriptionCopy; price: string; monthlyCredits?: number; allowsVideo?: boolean;
  consentVersion: string; available: boolean; testMode?: boolean; liveQa?: boolean; premiumEditLimit?: number | null;
}) {
  const [consent, setConsent] = useState(false);
  // Starter only: the member confirms, in their own tick, that this plan makes no video. The server requires it too.
  const imageOnly = allowsVideo === false;
  const [imageOnlyAck, setImageOnlyAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const ready = consent && (!imageOnly || imageOnlyAck);
  async function begin() {
    if (!available || !ready || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/creator-subscriptions', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId, locale, consent: true, consentVersion, ...(imageOnly ? { starterImageOnlyAck: imageOnlyAck } : {}) }),
      });
      const data = await response.json().catch(() => ({})) as { ok?: boolean; href?: string; code?: string };
      if (response.ok && data.ok === true && typeof data.href === 'string' && /^\/billing\/subscription\/[a-zA-Z0-9-]+$/.test(data.href)) {
        window.location.assign(data.href);
        return;
      }
      if (data.code === 'sign_in_required') { window.location.assign(`/auth/choose?next=${encodeURIComponent(`/billing/subscription?plan=${planId}`)}`); return; }
      if (data.code === 'subscription_exists') { window.location.assign('/account'); return; }
      setError(data.code === 'starter_ack_required' ? copy.starterAckRequired : subscriptionActionMessage(data.code, copy));
    } catch { setError(copy.error); }
    inFlight.current = false;
    setBusy(false);
  }
  return <section data-subscription-checkout data-subscription-plan={planId} className="mt-6 rounded-2xl border border-[#09090B]/[0.08] bg-[#F6F6F7]/70 p-5 sm:p-6">
    <h2 className="text-lg font-bold text-[#09090B]">{copy.planNames[planId]}</h2>
    <p className="mt-2 text-2xl font-bold tracking-tight text-[#09090B] tabular-nums">{interpolate(copy.monthlyPrice, { price })}</p>
    {typeof monthlyCredits === 'number' && <p className="mt-1.5 text-sm font-semibold text-[#09090B] tabular-nums">{interpolate(copy.monthlyCredits, { credits: formatCount(monthlyCredits, locale) })}</p>}
    {imageOnly && <StarterImageOnlyNotice step="checkout" locale={locale} copy={copy} />}
    {liveQa ? <p data-subscription-live-qa className="mt-4 text-sm font-medium text-[#CC1573]">{copy.liveQaMode}</p> : testMode && <p className="mt-4 text-sm text-[#CC1573]">{copy.testMode}</p>}
    {(planId === 'pro' || planId === 'ultra') && <SubscriptionEditLimit limit={premiumEditLimit} locale={locale} copy={copy} />}
    <div className="mt-4 space-y-2 rounded-2xl bg-white p-4 text-xs leading-relaxed text-[#52525B]">
      <p>{copy.renewalNotice}</p>
      <p>{copy.noRollover}</p>
      <a href="/billing/subscription/terms" target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center font-semibold text-[#09090B] underline underline-offset-4">{copy.termsLink}</a>
    </div>
    {!available ? <p role="status" className="mt-4 text-sm leading-relaxed text-[#52525B]">{copy.preparing}</p> : <>
      {imageOnly && <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-2xl border border-[#09090B]/[0.1] bg-white p-3.5 text-sm leading-relaxed"><input data-starter-ack type="checkbox" checked={imageOnlyAck} disabled={busy} onChange={event => setImageOnlyAck(event.target.checked)} className="mt-1 size-4 shrink-0 accent-[#09090B]" /><span>{copy.starterAck}</span></label>}
      <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-2xl border border-[#09090B]/[0.1] bg-white p-3.5 text-sm leading-relaxed"><input data-subscription-consent type="checkbox" checked={consent} disabled={busy} onChange={event => setConsent(event.target.checked)} className="mt-1 size-4 shrink-0 accent-[#09090B]" /><span>{copy.consent}</span></label>
      <button data-subscription-enroll type="button" disabled={!ready || busy} onClick={() => void begin()} className="mt-5 min-h-12 w-full rounded-full bg-[#FF58AE] px-5 py-3 text-sm font-bold text-[#09090B] transition-colors hover:bg-[#FF389F] disabled:opacity-35">{busy ? copy.busy : copy.start}</button>
    </>}
    {error && <p role="alert" className="mt-4 text-sm text-[#CC1573]">{error}</p>}
  </section>;
}

interface BillingPayment {
  requestBillingAuth(input: { method: 'CARD'; successUrl: string; failUrl: string }): Promise<void>;
}
type BillingWindow = Window & { TossPayments?: (key: string) => { payment(input: { customerKey: string }): BillingPayment } };

/** The public SDK client key is supplied by the server; secret keys and billing keys stay there. */
export function SubscriptionAuthorization({ subscriptionId, clientKey, customerKey, locale, copy, price, planName, testMode = false, liveQa = false, premiumEditLimit, imageOnly = false }: {
  subscriptionId: string; clientKey: string; customerKey: string; locale: Locale; copy: SubscriptionCopy;
  price: string; planName: string; testMode?: boolean; liveQa?: boolean; premiumEditLimit?: number | null;
  /** `!planAllowsVideo(plan)`: the image-only notice and the way to a video plan are shown again before the card is registered. */
  imageOnly?: boolean;
}) {
  const payment = useRef<BillingPayment | null>(null);
  const inFlight = useRef(false);
  const [ready, setReady] = useState(false);
  const [widgetUnavailable, setWidgetUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function initialize() {
    try {
      const sdk = (window as BillingWindow).TossPayments;
      if (!sdk || !clientKey || !customerKey) throw new Error('sdk unavailable');
      payment.current = sdk(clientKey).payment({ customerKey });
      setWidgetUnavailable(false);
      setReady(true);
    } catch {
      setWidgetUnavailable(true);
    }
  }
  async function register() {
    if (!payment.current || !ready || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const success = new URL('/billing/subscription/return', window.location.origin);
      success.searchParams.set('state', subscriptionId);
      success.searchParams.set('locale', locale);
      const failure = new URL(`/billing/subscription/${encodeURIComponent(subscriptionId)}`, window.location.origin);
      failure.searchParams.set('failed', '1');
      await payment.current.requestBillingAuth({ method: 'CARD', successUrl: success.href, failUrl: failure.href });
    } catch { setError(copy.error); inFlight.current = false; setBusy(false); }
  }
  return <section data-subscription-authorization className="mt-7 max-w-xl rounded-2xl border border-hairline p-5 sm:p-7">
    <Script src="https://js.tosspayments.com/v2/standard" onReady={initialize} onError={() => setWidgetUnavailable(true)} />
    <h2 className="text-xl font-semibold">{planName}</h2><p className="mt-3 text-2xl font-semibold">{interpolate(copy.monthlyPrice, { price })}</p>
    {imageOnly && <StarterImageOnlyNotice step="authorize" locale={locale} copy={copy} />}
    {liveQa ? <p data-subscription-live-qa className="mt-4 text-sm font-medium text-accent">{copy.liveQaMode}</p> : testMode && <p className="mt-4 text-sm text-accent">{copy.testMode}</p>}
    <SubscriptionEditLimit limit={premiumEditLimit} locale={locale} copy={copy} />
    <p className="mt-5 text-sm leading-relaxed opacity-75">{copy.registerBody}</p>
    {!ready && !widgetUnavailable && !error && <p role="status" className="mt-4 text-sm">{copy.sdkLoading}</p>}
    {widgetUnavailable && (
      <div className="mt-4 rounded-xl border border-[#E4E4E7] bg-[#F4F4F5] p-4 text-sm text-[#52525B]">
        <p>{copy.sdkLoading}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-3 inline-flex min-h-10 items-center rounded-full border border-[#09090B]/20 bg-white px-4 text-xs font-semibold text-[#09090B]"
        >
          {copy.retryConfirm}
        </button>
      </div>
    )}
    <button data-subscription-register type="button" disabled={!ready || busy} onClick={() => void register()} className="mt-6 min-h-12 w-full rounded-full bg-black px-5 py-3 text-sm font-semibold text-white disabled:opacity-35">{busy ? copy.busy : copy.register}</button>
    {error && <p role="alert" className="mt-4 text-sm text-accent">{error}</p>}
  </section>;
}
