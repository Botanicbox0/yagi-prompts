'use client';

import { useEffect, useState } from 'react';
import { formatCount, interpolate } from '@/lib/i18n/format';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import type { CreatorPlanId } from '@/lib/twings/subscription-plan';
import { storeBridge, storeBridgeAvailable } from '@/lib/mobile/iap/bridge';
import { detectStorePlatform, type StorePlatform } from '@/lib/mobile/store-bridge';
import { useSubscriptionAvailability, type PublicSubscriptionAvailability } from './subscription-availability';

export const COMPARISON_LENGTHS = [10, 15, 30] as const;
type FilmLength = (typeof COMPARISON_LENGTHS)[number];
export interface PublicCreatorPlan {
  id: CreatorPlanId;
  /** The web price (card, VAT included). Never shown inside a store binary. */
  price: string;
  /**
   * The plan's own price in the iOS app (the store's Korean storefront price) and its store product: shown
   * inside the iOS shell until the store's localized price answers. Absent = no in-app price to show.
   */
  appStorePrice?: string;
  appStoreProductId?: string;
  monthlyCredits: number;
  allowsVideo: boolean;
  /**
   * How many image-template makes the month's credits cover: `min` with the costliest image template on sale,
   * `max` with the cheapest (the page reads the catalogue). Equal when there is one reference cost.
   */
  imageMakes: { min: number; max: number };
  draft10sCount: number;
  filmCounts: Record<FilmLength, number>;
}
export type SubscriptionComparisonCopy = Pick<Dictionary['pricing'],
  'subscriptionDurationLabel' | 'subscriptionDuration' | 'subscriptionPlans' |
  'subscriptionPeriod' | 'subscriptionTax' | 'subscriptionFilmCount' | 'subscriptionFilmLength' |
  'subscriptionCredits' | 'subscriptionImageOnlyBadge' | 'subscriptionStarterNoVideo' | 'subscriptionPopularBadge' |
  'subscriptionImageMakes' | 'subscriptionImageMakesRange' | 'subscriptionImageMakesNote' |
  'subscriptionImageBasisCatalog' | 'subscriptionImageBasisSingle' | 'subscriptionDraftFilmCount' |
  'subscriptionQualityNote' | 'subscriptionEditingTitle' | 'subscriptionEditingStatus' | 'subscriptionMore' |
  'subscriptionBrowse' | 'subscriptionCountBasis' | 'subscriptionTitle' | 'subscriptionStatus' |
  'subscriptionUnavailable' | 'subscriptionUnavailableSingleOpen' | 'subscriptionOpenTitle' | 'subscriptionOpenStatus' |
  'subscriptionOpenBody' | 'subscriptionOpenBodyApp' | 'subscriptionPausedStatus' | 'subscriptionPausedBody' |
  'subscriptionStart' | 'subscriptionEditingOpenStatus' | 'subscriptionEditRequestLimit' | 'subscriptionEditCountNotice'>;

/** Only display values cross this boundary. This comparison cannot enroll or authorize a render. */
export function SubscriptionPlanComparison({ plans, copy, browseHref, imageBrowseHref, locale, initialAvailability, oneTimeAvailable = false, imageBasis = 'catalog', storePlatform }: {
  plans: PublicCreatorPlan[];
  copy: SubscriptionComparisonCopy;
  browseHref: string;
  imageBrowseHref?: string;
  locale?: string;
  initialAvailability?: PublicSubscriptionAvailability;
  /** `storefrontOpen()`: while monthly plans are preparing, say single films can be bought now — not that generation is closed. */
  oneTimeAvailable?: boolean;
  /** What the image counts were computed from: the image templates on sale, or (none on sale) one image at the base cost. */
  imageBasis?: 'catalog' | 'single';
  /** The shell this page runs in. Left out, it is read from the browser (the page itself is static). */
  storePlatform?: StorePlatform;
}) {
  const [seconds, setSeconds] = useState<FilmLength>(15);
  const availability = useSubscriptionAvailability(initialAvailability);
  const open = availability.status === 'open';
  const paused = availability.status === 'paused';
  /**
   * Inside a store binary this table never shows the web price or a way to the web card checkout:
   *   · iOS — the plan's in-app price (the store's own localized price once it answers) and a button to the
   *     in-app paywall;
   *   · Android — no price and no purchase button: nothing is sold in that app yet.
   */
  const [platform, setPlatform] = useState<StorePlatform>(storePlatform ?? 'web');
  const [storePrices, setStorePrices] = useState<Record<string, string>>({});
  const productKey = plans.map(plan => plan.appStoreProductId ?? '').filter(Boolean).join(',');
  useEffect(() => {
    const detected = storePlatform ?? detectStorePlatform({ userAgent: navigator.userAgent });
    setPlatform(detected);
    if (detected !== 'ios-store' || !productKey || !storeBridgeAvailable()) return;
    let active = true;
    void storeBridge.products(productKey.split(',')).then(list => {
      if (active) setStorePrices(Object.fromEntries(list.map(product => [product.productId, product.displayPrice])));
    }).catch(() => { /* The fallback in-app price stays. */ });
    return () => { active = false; };
  }, [storePlatform, productKey]);
  const inApp = platform === 'ios-store';
  const noSale = platform === 'android-store';
  const imageMakes = (plan: PublicCreatorPlan) => interpolate(copy.subscriptionImageMakes, {
    count: plan.imageMakes.min === plan.imageMakes.max
      ? formatCount(plan.imageMakes.max, 'en')
      : interpolate(copy.subscriptionImageMakesRange, { min: formatCount(plan.imageMakes.min, 'en'), max: formatCount(plan.imageMakes.max, 'en') }),
  });
  return <div data-subscription-preview data-pricing-subscription={availability.status} data-subscription-version={availability.version} data-store-platform={platform}>
    <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 border-y border-[#09090B]/[0.08] py-3">
      <h2 className="text-sm font-semibold text-[#09090B]">{open ? copy.subscriptionOpenTitle : copy.subscriptionTitle}</h2>
      {/* Whether the in-app sale is on is the paywall's answer, not this static page's: no web status inside a shell. */}
      {!inApp && !noSale && <span className="rounded-full border border-[#09090B]/15 px-3 py-1 text-xs font-medium text-[#52525B]">{open ? copy.subscriptionOpenStatus : paused ? copy.subscriptionPausedStatus : copy.subscriptionStatus}</span>}
      <p data-subscription-unavailable={open ? undefined : ''} data-generation-availability className="w-full text-xs leading-relaxed text-[#52525B] lg:w-auto">{inApp ? copy.subscriptionOpenBodyApp : noSale ? copy.subscriptionUnavailable : open ? copy.subscriptionOpenBody : paused ? copy.subscriptionPausedBody : oneTimeAvailable ? copy.subscriptionUnavailableSingleOpen : copy.subscriptionUnavailable}</p>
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

    <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
      {plans.map(plan => {
        const isPopular = plan.id === 'creator';
        const supportsEditing = plan.id === 'pro' || plan.id === 'ultra';
        const t = copy.subscriptionPlans[plan.id];
        const planAvailability = availability.plans[plan.id];
        const planOpen = open && planAvailability.status === 'open';
        const editingOpen = planOpen && supportsEditing && availability.editing === 'open';
        // In the iOS app the price is the store's; on the web it is the card price; in the Android app none is shown.
        const shownPrice = inApp ? (plan.appStoreProductId ? storePrices[plan.appStoreProductId] : undefined) ?? plan.appStorePrice ?? null : noSale ? null : plan.price;
        const enrollHref = noSale
          ? null
          : inApp || planOpen
            ? `/billing/subscription?plan=${plan.id}${locale ? `&locale=${encodeURIComponent(locale)}` : ''}`
            : null;
        const planBrowseHref = plan.allowsVideo ? browseHref : (imageBrowseHref ?? browseHref);
        return <article key={plan.id} data-subscription-plan={plan.id} data-subscription-plan-status={planOpen ? 'open' : planAvailability.status === 'paused' ? 'paused' : 'preparing'} className={`flex min-w-0 flex-col rounded-[20px] border bg-white p-6 ${isPopular ? 'border-[#09090B] ring-1 ring-[#09090B]' : 'border-[#09090B]/[0.08]'}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="audience-subheading text-lg text-[#09090B]">{t.name}</h3>
            {!plan.allowsVideo && (
              <span className="rounded-full bg-[#F4F4F5] px-2.5 py-1 text-[11px] font-medium text-[#52525B]">
                {copy.subscriptionImageOnlyBadge}
              </span>
            )}
            {isPopular && (
              <span className="rounded-full bg-[#09090B] px-2.5 py-1 text-[11px] font-medium text-white">
                {copy.subscriptionPopularBadge}
              </span>
            )}
          </div>
          <p className="mt-2 min-h-10 text-sm leading-relaxed text-[#52525B]">{t.headline}</p>
          {shownPrice !== null && <p data-subscription-price={inApp ? 'app' : 'web'} className="mt-5 font-display text-[clamp(1.75rem,3vw,2.5rem)] leading-tight font-bold tracking-tight text-[#09090B] tabular-nums">{shownPrice}<span className="ml-1.5 text-sm font-normal tracking-normal text-[#71717A]">{copy.subscriptionPeriod}</span></p>}
          {!inApp && !noSale && <p className="mt-1 text-xs text-[#71717A]">{copy.subscriptionTax}</p>}
          <p data-plan-credit-count={plan.id} className="mt-4 inline-flex self-start rounded-full border border-[#09090B]/12 bg-[#FAFAFA] px-3 py-1 text-xs font-semibold text-[#09090B] tabular-nums">
            {interpolate(copy.subscriptionCredits, { credits: formatCount(plan.monthlyCredits, 'en') })}
          </p>

          <div className="mt-5 border-t border-[#09090B]/[0.08] pt-5" aria-live="polite" aria-atomic="true">
            {plan.allowsVideo ? (
              <>
                <p data-plan-film-count={plan.id} className="text-[clamp(1.4rem,2.4vw,1.9rem)] leading-tight font-semibold tracking-tight text-[#09090B] tabular-nums">{interpolate(copy.subscriptionFilmCount, { count: formatCount(plan.filmCounts[seconds], 'en') })}</p>
                <p className="mt-1.5 text-xs text-[#52525B] tabular-nums">{interpolate(copy.subscriptionFilmLength, { seconds: String(seconds) })}</p>
                <p className="mt-2 text-xs text-[#71717A] tabular-nums">{interpolate(copy.subscriptionDraftFilmCount, { count: formatCount(plan.draft10sCount, 'en') })} · {imageMakes(plan)}</p>
              </>
            ) : (
              <>
                <p data-plan-film-count={plan.id} className="text-[clamp(1.4rem,2.4vw,1.9rem)] leading-tight font-semibold tracking-tight text-[#09090B] tabular-nums">{imageMakes(plan)}</p>
                <p className="mt-1.5 text-xs text-[#52525B]">{copy.subscriptionImageMakesNote}</p>
                {/* Said on the card itself, not only by the badge: this plan makes no video. */}
                <p data-starter-image-only="card" className="mt-2 text-xs font-semibold text-[#09090B]">{copy.subscriptionStarterNoVideo}</p>
              </>
            )}
          </div>
          <p className="mt-5 text-sm leading-relaxed text-[#09090B]">{supportsEditing ? copy.subscriptionEditingTitle : t.description}</p>
          {plan.allowsVideo && <p className="mt-2 text-xs text-[#52525B]">{copy.subscriptionQualityNote}</p>}
          {supportsEditing && <p className="mt-2 text-xs text-[#71717A]">{editingOpen ? copy.subscriptionEditingOpenStatus : copy.subscriptionEditingStatus}</p>}
          {editingOpen && availability.premiumEditRequestsPerPeriod != null && <div data-premium-edit-request-limit className="mt-3 space-y-2">
            <p className="text-sm font-medium text-[#09090B] tabular-nums">{interpolate(copy.subscriptionEditRequestLimit, { limit: formatCount(availability.premiumEditRequestsPerPeriod, 'en') })}</p>
            <p className="text-xs leading-relaxed text-[#71717A]">{copy.subscriptionEditCountNotice}</p>
          </div>}
          {supportsEditing && <a href="#customization" className="mt-1 inline-flex min-h-11 items-center self-start text-sm font-medium text-[#09090B] underline underline-offset-4">{copy.subscriptionMore}</a>}
          <div className="mt-auto pt-7">
            <a href={enrollHref ?? planBrowseHref} className={`${isPopular ? 'audience-button' : 'audience-button-quiet'} w-full`}>{enrollHref ? interpolate(copy.subscriptionStart, { plan: t.name }) : copy.subscriptionBrowse}<span aria-hidden="true">↗</span></a>
          </div>
        </article>;
      })}
    </div>
    <p data-subscription-count-basis={imageBasis} className="mt-5 max-w-3xl text-xs leading-relaxed text-[#71717A]">{copy.subscriptionCountBasis} {imageBasis === 'catalog' ? copy.subscriptionImageBasisCatalog : copy.subscriptionImageBasisSingle}</p>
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
