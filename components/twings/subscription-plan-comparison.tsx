'use client';

import { useState } from 'react';
import { formatCount, interpolate } from '@/lib/i18n/format';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import type { CreatorPlanId } from '@/lib/twings/subscription-plan';
import { useSubscriptionAvailability, type PublicSubscriptionAvailability } from './subscription-availability';

export const COMPARISON_LENGTHS = [10, 15, 30] as const;
type FilmLength = (typeof COMPARISON_LENGTHS)[number];
export interface PublicCreatorPlan {
  id: CreatorPlanId;
  price: string;
  filmCounts: Record<FilmLength, number>;
}
export type SubscriptionComparisonCopy = Pick<Dictionary['pricing'],
  'subscriptionDurationLabel' | 'subscriptionDuration' | 'subscriptionPlans' |
  'subscriptionPeriod' | 'subscriptionTax' | 'subscriptionFilmCount' | 'subscriptionFilmLength' |
  'subscriptionEditingTitle' | 'subscriptionEditingStatus' | 'subscriptionMore' |
  'subscriptionBrowse' | 'subscriptionCountBasis' | 'subscriptionTitle' | 'subscriptionStatus' |
  'subscriptionUnavailable' | 'subscriptionUnavailableSingleOpen' | 'subscriptionOpenTitle' | 'subscriptionOpenStatus' |
  'subscriptionOpenBody' | 'subscriptionPausedStatus' | 'subscriptionPausedBody' |
  'subscriptionStart' | 'subscriptionEditingOpenStatus' | 'subscriptionEditRequestLimit' | 'subscriptionEditCountNotice'>;

/** Only display values cross this boundary. This comparison cannot enroll or authorize a render. */
export function SubscriptionPlanComparison({ plans, copy, browseHref, initialAvailability, oneTimeAvailable = false }: {
  plans: PublicCreatorPlan[];
  copy: SubscriptionComparisonCopy;
  browseHref: string;
  initialAvailability?: PublicSubscriptionAvailability;
  /** `storefrontOpen()`: while monthly plans are preparing, say single films can be bought now — not that generation is closed. */
  oneTimeAvailable?: boolean;
}) {
  const [seconds, setSeconds] = useState<FilmLength>(15);
  const availability = useSubscriptionAvailability(initialAvailability);
  const open = availability.status === 'open';
  const paused = availability.status === 'paused';
  return <div data-subscription-preview data-pricing-subscription={availability.status} data-subscription-version={availability.version}>
    <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 border-y border-[#09090B]/[0.08] py-3">
      <h2 className="text-sm font-semibold text-[#09090B]">{open ? copy.subscriptionOpenTitle : copy.subscriptionTitle}</h2>
      <span className="rounded-full border border-[#09090B]/15 px-3 py-1 text-xs font-medium text-[#52525B]">{open ? copy.subscriptionOpenStatus : paused ? copy.subscriptionPausedStatus : copy.subscriptionStatus}</span>
      <p data-subscription-unavailable={open ? undefined : ''} data-generation-availability className="w-full text-xs leading-relaxed text-[#52525B] lg:w-auto">{open ? copy.subscriptionOpenBody : paused ? copy.subscriptionPausedBody : oneTimeAvailable ? copy.subscriptionUnavailableSingleOpen : copy.subscriptionUnavailable}</p>
    </div>
    <fieldset className="mb-5 flex min-w-0 flex-wrap items-center justify-between gap-4">
      <legend className="sr-only">{copy.subscriptionDurationLabel}</legend>
      <p aria-hidden="true" className="text-sm font-medium text-[#09090B]">{copy.subscriptionDurationLabel}</p>
      <div className="inline-flex max-w-full rounded-full border border-[#09090B]/[0.08] bg-white p-1">
        {COMPARISON_LENGTHS.map(length => <label key={length} className="relative cursor-pointer">
          <input type="radio" name="subscription-length" value={length} checked={seconds === length} onChange={() => setSeconds(length)} className="peer sr-only" />
          <span className="flex min-h-11 min-w-19 items-center justify-center rounded-full px-4 text-sm font-medium tabular-nums transition-colors peer-checked:bg-[#09090B] peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#FF58AE] motion-reduce:transition-none">
            {interpolate(copy.subscriptionDuration, { seconds: String(length) })}
          </span>
        </label>)}
      </div>
    </fieldset>

    <div className="grid gap-5 md:grid-cols-2">
      {plans.map(plan => {
        const premium = plan.id === 'premium';
        const t = copy.subscriptionPlans[plan.id];
        const planOpen = open && availability.plans[plan.id].status === 'open' && (!premium || availability.editing === 'open');
        return <article key={plan.id} data-subscription-plan={plan.id} data-subscription-plan-status={planOpen ? 'open' : availability.plans[plan.id].status === 'paused' ? 'paused' : 'preparing'} className={`flex min-w-0 flex-col rounded-[20px] border bg-white p-6 sm:p-8 ${premium ? 'border-[#09090B]' : 'border-[#09090B]/[0.08]'}`}>
          <h3 className={`audience-subheading text-lg ${premium ? 'text-[#09090B]' : 'text-[#09090B]'}`}>{t.name}</h3>
          <p className="mt-2 min-h-10 text-sm leading-relaxed text-[#52525B]">{t.headline}</p>
          <p data-subscription-price className="mt-5 font-display text-[clamp(2rem,4.5vw,3.5rem)] leading-tight font-bold tracking-tight text-[#09090B] tabular-nums">{plan.price}<span className="ml-2 text-sm font-normal tracking-normal text-[#71717A]">{copy.subscriptionPeriod}</span></p>
          <p className="mt-1 text-xs text-[#71717A]">{copy.subscriptionTax}</p>

          <div className="mt-7 border-t border-[#09090B]/[0.08] pt-6" aria-live="polite" aria-atomic="true">
            <p data-plan-film-count={plan.id} className="text-[clamp(1.75rem,3vw,2.5rem)] leading-tight font-semibold tracking-tight text-[#09090B] tabular-nums">{interpolate(copy.subscriptionFilmCount, { count: String(plan.filmCounts[seconds]) })}</p>
            <p className="mt-2 text-sm text-[#52525B] tabular-nums">{interpolate(copy.subscriptionFilmLength, { seconds: String(seconds) })}</p>
          </div>
          <p className="mt-6 text-sm leading-relaxed text-[#09090B]">{premium ? copy.subscriptionEditingTitle : t.description}</p>
          {premium && <p className="mt-2 text-xs text-[#71717A]">{availability.editing === 'open' ? copy.subscriptionEditingOpenStatus : copy.subscriptionEditingStatus}</p>}
          {premium && planOpen && availability.premiumEditRequestsPerPeriod != null && <div data-premium-edit-request-limit className="mt-3 space-y-2">
            <p className="text-sm font-medium text-[#09090B] tabular-nums">{interpolate(copy.subscriptionEditRequestLimit, { limit: formatCount(availability.premiumEditRequestsPerPeriod, 'en') })}</p>
            <p className="text-xs leading-relaxed text-[#71717A]">{copy.subscriptionEditCountNotice}</p>
          </div>}
          {premium && <a href="#customization" className="mt-1 inline-flex min-h-11 items-center self-start text-sm font-medium text-[#09090B] underline underline-offset-4">{copy.subscriptionMore}</a>}
          <div className="mt-auto pt-7">
            <a href={planOpen ? `/billing/subscription?plan=${plan.id}` : browseHref} className={`${premium ? 'audience-button' : 'audience-button-quiet'} w-full`}>{planOpen ? interpolate(copy.subscriptionStart, { plan: t.name }) : copy.subscriptionBrowse}<span aria-hidden="true">↗</span></a>
          </div>
        </article>;
      })}
    </div>
    <p className="mt-5 max-w-3xl text-xs leading-relaxed text-[#71717A]">{copy.subscriptionCountBasis}</p>
  </div>;
}

/**
 * The pricing page's sale-state sentences. `oneTimeAvailable` is `storefrontOpen()` — the same value the
 * home hero and the template page read — so "can I buy one film now?" has one answer site-wide.
 */
export function SubscriptionPricingText({ copy, field, oneTimeAvailable = false }: {
  copy: Pick<Dictionary['pricing'], 'lede' | 'subscriptionOpenLede' | 'singleLede' | 'filmsOpenBody' | 'filmsBody' | 'singleOpenBody'>;
  field: 'lede' | 'single';
  oneTimeAvailable?: boolean;
}) {
  const availability = useSubscriptionAvailability();
  const monthlyOpen = availability.status === 'open';
  if (field === 'lede') return <>{monthlyOpen ? copy.subscriptionOpenLede : oneTimeAvailable ? copy.singleLede : copy.lede}</>;
  return <>{monthlyOpen ? copy.filmsOpenBody : oneTimeAvailable ? copy.singleOpenBody : copy.filmsBody}</>;
}

export function SubscriptionEditingPreview({ copy }: { copy: Pick<Dictionary['pricing'], 'subscriptionEditingStatus' | 'subscriptionEditingOpenStatus' | 'subscriptionEditingTitle' | 'subscriptionPromptEditingSoon' | 'subscriptionEditingOpenBody' | 'subscriptionEditingExample' | 'subscriptionEditingBoundary'> }) {
  const availability = useSubscriptionAvailability();
  const open = availability.editing === 'open';
  return <section id="customization" data-section data-theme="light" data-prompt-editing={open ? 'open' : 'planned'} className="section scroll-mt-24 border-y border-[#09090B]/[0.08]">
    <div className="audience-shell grid gap-8 py-12 md:grid-cols-2 md:items-center lg:py-16">
      <div><p className="text-xs font-semibold text-[#CC1573]">{open ? copy.subscriptionEditingOpenStatus : copy.subscriptionEditingStatus}</p><h2 className="audience-heading mt-4 max-w-lg text-[#09090B]">{copy.subscriptionEditingTitle}</h2><p className="mt-4 max-w-lg text-sm leading-relaxed text-[#52525B]">{open ? copy.subscriptionEditingOpenBody : copy.subscriptionPromptEditingSoon}</p></div>
      <div><blockquote className="border-l-2 border-[#FF58AE] pl-5 text-xl leading-relaxed font-medium text-[#09090B] sm:text-2xl">“{copy.subscriptionEditingExample}”</blockquote><p className="mt-5 max-w-lg text-xs leading-relaxed text-[#71717A]">{copy.subscriptionEditingBoundary}</p></div>
    </div>
  </section>;
}
