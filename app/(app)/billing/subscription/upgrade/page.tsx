import { redirect } from 'next/navigation';
import { getViewer } from '@/lib/auth/viewer';
import { getRequestLocale } from '@/lib/i18n/server';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { formatKrw } from '@/lib/i18n/format';
import { subscriptionQaAllowed } from '@/lib/creator-subscriptions/access';
import { SUBSCRIPTION_TERMS_VERSION } from '@/lib/creator-subscriptions/legal';
import { isSubscriptionPlan } from '@/lib/creator-subscriptions/plans';
import { getSubscriptionSummary, planChangeSchemaReady } from '@/lib/creator-subscriptions/repo';
import { getSubscriptionContext } from '@/lib/creator-subscriptions/runtime';
import { quoteUpgrade, upgradeTargets } from '@/lib/creator-subscriptions/upgrade';
import { NativeStoreSubscription } from '@/components/billing/native-store-subscription';
import { SubscriptionUpgrade, type UpgradeOption } from '@/components/billing/subscription-upgrade';
import { isNativeStoreApp } from '@/lib/mobile/store-bridge';
import { requestStorePlatform } from '@/lib/mobile/store-platform-server';
import { PersonalIdentity } from '@/components/audience/personal-identity';

/**
 * `/billing/subscription/upgrade?to=creator` — a card subscriber moves to a higher plan. The page shows the
 * server's own quote for every higher plan; nothing is charged until the member confirms, and the confirm
 * request is checked again under locks (lib/creator-subscriptions/upgrade.ts).
 */
export const dynamic = 'force-dynamic';

export default async function SubscriptionUpgradePage({ searchParams }: { searchParams: Promise<{ to?: string }> }) {
  const params = await searchParams;
  const to = isSubscriptionPlan(params.to) ? params.to : null;
  const viewer = await getViewer();
  if (!viewer.userId) redirect(`/auth/choose?next=${encodeURIComponent(`/billing/subscription/upgrade${to ? `?to=${to}` : ''}`)}`);
  const locale = viewer.locale ?? await getRequestLocale();
  // A store binary changes plans in the store, not here: the in-app paywall (iOS) or a neutral notice (Android).
  const platform = await requestStorePlatform();
  if (isNativeStoreApp(platform)) return <PersonalIdentity><NativeStoreSubscription platform={platform} viewer={viewer} locale={locale} planId={to} /></PersonalIdentity>;

  const copy = getDictionary(locale).creatorSubscription;
  const deps = await getSubscriptionContext();
  const allowed = Boolean(deps && (deps.environment !== 'test' || subscriptionQaAllowed(viewer)) && await planChangeSchemaReady(deps.sql));
  const summary = deps && allowed ? await getSubscriptionSummary(deps.sql, viewer.userId, { environment: deps.environment }).catch(() => null) : null;
  // No plan to move up from: the ordinary enrollment for the plan they asked about.
  if (deps && allowed && (!summary || ['ended', 'refunded'].includes(summary.status))) redirect(`/billing/subscription${to ? `?plan=${to}` : ''}`);

  const options: UpgradeOption[] = [];
  let periodEnd: string | null = summary?.periodEnd ?? null;
  let nextBillingAt: string | null = summary?.nextBillingAt ?? null;
  let refusal: string | null = deps && allowed ? null : 'unavailable';
  if (deps && allowed && summary) {
    for (const planId of upgradeTargets(summary.planId)) {
      const quoted = await quoteUpgrade(deps, viewer, { subscriptionId: summary.id, toPlanId: planId });
      if (!quoted.ok) { refusal ??= quoted.code; continue; }
      periodEnd = quoted.quote.periodEnd;
      nextBillingAt = quoted.quote.nextBillingAt;
      options.push({
        planId,
        amountKrw: quoted.quote.amountKrw,
        amount: formatKrw(quoted.quote.amountKrw, locale),
        proratedCreditKrw: quoted.quote.proratedCreditKrw,
        proratedCredit: formatKrw(quoted.quote.proratedCreditKrw, locale),
        remainingDays: quoted.quote.remainingDays,
        totalDays: quoted.quote.totalDays,
        unitsDelta: quoted.quote.unitsDelta,
        newPeriodEnd: quoted.quote.newPeriodEnd,
        newMonthlyPrice: formatKrw(quoted.quote.newMonthlyAmountKrw, locale),
      });
    }
  }
  return <PersonalIdentity><main id="main" data-subscription-upgrade-page className="mx-auto min-h-screen max-w-2xl px-5 py-24 sm:px-8">
    <p className="text-sm font-semibold text-[#CC1573]">TWINGS</p>
    <h1 className="mt-4 text-3xl font-semibold tracking-tight">{copy.upgradeTitle}</h1>
    <p className="mt-4 text-sm leading-relaxed opacity-70">{copy.upgradeBody}</p>
    {summary
      ? <SubscriptionUpgrade subscriptionId={summary.id} locale={locale} copy={copy} currentPlanId={summary.planId} options={options} initialPlanId={to}
          periodEnd={periodEnd} nextBillingAt={nextBillingAt} consentVersion={SUBSCRIPTION_TERMS_VERSION} refusal={options.length ? null : refusal}
          testMode={deps?.environment === 'test'} />
      : <p role="status" className="mt-7 max-w-xl rounded-2xl border border-hairline p-5 text-sm leading-relaxed">{copy.preparing}</p>}
    <a href="/account" className="mt-7 inline-flex min-h-11 items-center text-sm underline underline-offset-4">{copy.account}</a>
  </main></PersonalIdentity>;
}
