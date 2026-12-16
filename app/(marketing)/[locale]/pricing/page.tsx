import type { Metadata } from 'next';
import { DEFAULT_LOCALE, isLocale, type Locale } from '@/lib/i18n/config';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { interpolate } from '@/lib/i18n/format';
import { getPromptCatalog } from '@/lib/prompts/public-catalog';
import { templateHref, templatesHref } from '@/lib/prompts/links';
import { SITE_TWITTER_CARD, siteOgImage } from '@/lib/seo/og';
import { MarketingFooter, MarketingNav } from '@/components/marketing/chrome';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { FaqSection } from '@/lib/seo/faq-section';
import { CREATOR_PLANS, CREATOR_PLAN_IDS, quoteSubscriptionVideo } from '@/lib/twings/subscription-plan';
import { SubscriptionPlanComparison, SubscriptionPricingText, SubscriptionEditingPreview, type PublicCreatorPlan } from '@/components/twings/subscription-plan-comparison';
import { SubscriptionAvailabilityProvider } from '@/components/twings/subscription-availability';
import { CreatorPreview } from '@/components/audience/creator-preview';
import { formatKrw, isForSale } from '@/lib/twings/products';
import { engineOrdersOpen } from '@/lib/twings/resolution';
import { templateCredits } from '@/lib/twings/credits';
import { cachedSubscriptionAvailability } from '@/lib/creator-subscriptions/cached-availability';
import { storefrontOpen } from '@/lib/auth/purchase-gate';
import { singlePurchaseOpen } from '@/lib/flags';
import { resolveAppleStoreFeeTier, SUBSCRIPTION_PLANS } from '@/lib/creator-subscriptions/plans';

/**
 * Single purchases plus the upcoming Creator and Premium subscription designs.
 * No enrollment or billing authorization until the separate launch requirements are met.
 *
 * Static, like the landing. What is actually sold comes first (docs/PLATFORM-2.0.md §15.3-3): single
 * films while `storefrontOpen()`, with the monthly plans below as a "준비 중" teaser — and the monthly
 * comparison first only when it is the one that is open. Individual prices stay on the template pages.
 * The comparison receives display counts only, never an account allowance.
 */
/** Must stay equal to CATALOG_TTL_SECONDS — Next requires a literal here (tests pin the pair). */
export const revalidate = 3600;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  return {
    title: dict.meta.pricingTitle,
    description: dict.meta.pricingDescription,
    alternates: {
      canonical: `/${locale}/pricing`,
      languages: { en: '/en/pricing', ko: '/ko/pricing', 'x-default': '/en/pricing' },
    },
    openGraph: {
      type: 'website',
      locale: locale === 'ko' ? 'ko_KR' : 'en_US',
      url: `/${locale}/pricing`,
      title: `${dict.meta.pricingTitle} — ${dict.meta.siteName}`,
      description: dict.meta.pricingDescription,
      siteName: dict.meta.siteName,
      images: [siteOgImage(locale)],
    },
    twitter: { card: SITE_TWITTER_CARD },
  };
}

export default async function PricingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  const p = dict.pricing;

  const [catalog, availability] = await Promise.all([getPromptCatalog(), cachedSubscriptionAvailability()]);
  // Image counts are expressed as individual 2K image sheets (장) rather than multi-shot template packages:
  // exclude retired legacy `gpt-image-2` fixtures so plan cards reflect active 2K engines (Seedream 5.5 = 7 cr,
  // Nano Banana 3 = 8 cr, GPT Image 2.6 Flare = 15 cr, Nano Banana Pro = 21 cr).
  const imageCredits = catalog.image
    .filter((card) => isForSale(card) && engineOrdersOpen(card) && card.engine !== 'gpt-image-2')
    .map((card) => {
      const total = card.subscriptionCredits?.default ?? templateCredits(card);
      if (typeof total !== 'number' || !Number.isSafeInteger(total) || total <= 0) return null;
      const frames = card.gallery && card.gallery.length > 1 ? card.gallery.length : 1;
      return Math.max(1, Math.ceil(total / frames));
    })
    .filter((credits): credits is number => credits !== null);
  const imageBasis = imageCredits.length > 0 ? 'catalog' as const : 'single' as const;
  const standard2kSeedreamCredits =
    templateCredits({ medium: 'image', engine: 'seedream-5.5', runtimeSeconds: null, aspectDefault: null, gallery: [] }) ?? 7;
  const standard2kNanoBananaCredits =
    templateCredits({ medium: 'image', engine: 'nano-banana-3', runtimeSeconds: null, aspectDefault: null, gallery: [] }) ?? 8;
  const cheapestImage = imageCredits.length > 0 ? Math.min(standard2kSeedreamCredits, ...imageCredits) : standard2kSeedreamCredits;
  const costliestImage = imageCredits.length > 0 ? Math.max(...imageCredits) : standard2kNanoBananaCredits;
  const appleFeeTier = resolveAppleStoreFeeTier();
  const plans: PublicCreatorPlan[] = CREATOR_PLAN_IDS.map((id) => {
    const plan = CREATOR_PLANS[id];
    const subPlan = SUBSCRIPTION_PLANS[id];
    const monthlyCredits = plan.monthlyCredits;
    const activeAppStoreKrw =
      appleFeeTier === 'standard_30' ? subPlan.appStoreStandard30AmountKrw : subPlan.appStoreAmountKrw;
    const activeAppStoreProductId =
      appleFeeTier === 'standard_30' ? subPlan.appStoreStandard30ProductId : subPlan.appStoreProductId;
    return {
      id,
      price: locale === 'ko' ? formatKrw(plan.priceKrw) : `₩${plan.priceKrw.toLocaleString('en-US')}`,
      // Shown only inside the iOS app, where the web price and the web checkout are never offered.
      appStorePrice: locale === 'ko' ? formatKrw(activeAppStoreKrw) : `₩${activeAppStoreKrw.toLocaleString('en-US')}`,
      appStoreProductId: activeAppStoreProductId,
      monthlyCredits,
      allowsVideo: plan.allowsVideo,
      imageMakes: { min: Math.floor(monthlyCredits / costliestImage), max: Math.floor(monthlyCredits / cheapestImage) },
      draft10sCount: plan.allowsVideo ? quoteSubscriptionVideo({ seconds: 10, resolution: '480p', aspect: '9:16' }, id)!.maxPerMonth : 0,
      filmCounts: {
        10: plan.allowsVideo ? quoteSubscriptionVideo({ seconds: 10, resolution: '720p', aspect: '9:16' }, id)!.maxPerMonth : 0,
        15: plan.allowsVideo ? quoteSubscriptionVideo({ seconds: 15, resolution: '720p', aspect: '9:16' }, id)!.maxPerMonth : 0,
        30: plan.allowsVideo ? quoteSubscriptionVideo({ seconds: 30, resolution: '720p', aspect: '9:16' }, id)!.maxPerMonth : 0,
      },
    };
  });
  const examples = catalog.video.filter(card => card.poster && card.video).slice(0, 3);
  // Deliberately exclude legacy dictionary entries from the public client payload.
  const comparisonCopy = {
    subscriptionDurationLabel: p.subscriptionDurationLabel, subscriptionDuration: p.subscriptionDuration,
    subscriptionPlans: p.subscriptionPlans, subscriptionPeriod: p.subscriptionPeriod,
    subscriptionTax: p.subscriptionTax, subscriptionFilmCount: p.subscriptionFilmCount,
    subscriptionFilmLength: p.subscriptionFilmLength, subscriptionCredits: p.subscriptionCredits,
    subscriptionImageOnlyBadge: p.subscriptionImageOnlyBadge, subscriptionStarterNoVideo: p.subscriptionStarterNoVideo,
    subscriptionPopularBadge: p.subscriptionPopularBadge,
    subscriptionImageMakes: p.subscriptionImageMakes, subscriptionImageMakesRange: p.subscriptionImageMakesRange,
    subscriptionImageMakesNote: p.subscriptionImageMakesNote,
    subscriptionImageBasisCatalog: p.subscriptionImageBasisCatalog, subscriptionImageBasisSingle: p.subscriptionImageBasisSingle,
    subscriptionDraftFilmCount: p.subscriptionDraftFilmCount, subscriptionQualityNote: p.subscriptionQualityNote,
    subscriptionEditingTitle: p.subscriptionEditingTitle,
    subscriptionEditingStatus: p.subscriptionEditingStatus, subscriptionMore: p.subscriptionMore,
    subscriptionBrowse: p.subscriptionBrowse, subscriptionCountBasis: p.subscriptionCountBasis,
    subscriptionTitle: p.subscriptionTitle, subscriptionStatus: p.subscriptionStatus,
    subscriptionUnavailable: p.subscriptionUnavailable, subscriptionUnavailableSingleOpen: p.subscriptionUnavailableSingleOpen, subscriptionOpenTitle: p.subscriptionOpenTitle,
    subscriptionOpenStatus: p.subscriptionOpenStatus, subscriptionOpenBody: p.subscriptionOpenBody, subscriptionOpenBodyApp: p.subscriptionOpenBodyApp,
    subscriptionPausedStatus: p.subscriptionPausedStatus, subscriptionPausedBody: p.subscriptionPausedBody,
    subscriptionStart: p.subscriptionStart, subscriptionEditingOpenStatus: p.subscriptionEditingOpenStatus,
    subscriptionEditRequestLimit: p.subscriptionEditRequestLimit, subscriptionEditCountNotice: p.subscriptionEditCountNotice,
  };
  const textCopy = { lede: p.lede, subscriptionOpenLede: p.subscriptionOpenLede, singleLede: p.singleLede, filmsBody: p.filmsBody, filmsOpenBody: p.filmsOpenBody, singleOpenBody: p.singleOpenBody };
  const singleAvailable = singlePurchaseOpen();
  const shopOpen = storefrontOpen();
  const singleFirst = shopOpen;
  const editingCopy = { subscriptionEditingStatus: p.subscriptionEditingStatus, subscriptionEditingOpenStatus: p.subscriptionEditingOpenStatus, subscriptionEditingTitle: p.subscriptionEditingTitle, subscriptionPromptEditingSoon: p.subscriptionPromptEditingSoon, subscriptionEditingOpenBody: p.subscriptionEditingOpenBody, subscriptionEditingExample: p.subscriptionEditingExample, subscriptionEditingBoundary: p.subscriptionEditingBoundary };

  // Single films: what a reader can buy today when the storefront is open — a card on top, then.
  const singleBlock = (
    <aside data-pricing-films data-pricing-films-open={shopOpen ? 'true' : 'false'} className={singleFirst ? 'rounded-[20px] border border-[#09090B]/[0.08] bg-white p-6 sm:p-8' : 'mt-9 flex flex-wrap items-center justify-between gap-5'}>
      <div className="max-w-2xl">
        <h2 className={singleFirst ? 'audience-subheading text-xl text-[#09090B] sm:text-2xl' : 'audience-subheading text-lg text-[#09090B]'}>{singleFirst ? p.singleTitle : p.filmsTitle}</h2>
        <p className="mt-2 text-sm leading-relaxed text-[#52525B]"><SubscriptionPricingText copy={textCopy} field="single" oneTimeAvailable={shopOpen} /></p>
        {singleFirst && shopOpen && <p data-pricing-refund className="mt-2 text-sm leading-relaxed text-[#52525B]">{dict.renders.notCharged}</p>}
      </div>
      <a href={templatesHref(locale)} className={singleFirst ? 'audience-button mt-5' : 'inline-flex min-h-12 items-center gap-3 text-sm font-medium text-[#09090B] underline underline-offset-4'}>{p.filmsCta}<span aria-hidden="true">↗</span></a>
    </aside>
  );
  // Monthly plans: below as a "준비 중" teaser while preparing; first only when they are the open offer.
  const monthlyBlock = (
    <section id="monthly" className={`${singleFirst ? 'mt-10' : ''} scroll-mt-24`}>
      <SubscriptionPlanComparison plans={plans} copy={comparisonCopy} browseHref={templatesHref(locale)} imageBrowseHref={templatesHref(locale, 'image')} locale={locale} oneTimeAvailable={shopOpen} imageBasis={imageBasis} />
      {/* Only the face line is common to every plan. Video is named by plan, and Starter's absence of it is its own line. */}
      <div data-starter-image-only="features" className="mt-6 space-y-2 text-sm text-[#09090B]">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <p className="font-semibold">{p.subscriptionShared}</p>
          <p data-plan-feature="all"><span aria-hidden="true" className="mr-2 text-[#09090B]">✓</span>{p.subscriptionFeatureFace}</p>
        </div>
        <p data-plan-feature="video-plans"><span aria-hidden="true" className="mr-2 text-[#09090B]">✓</span>{p.subscriptionFeatureVideoPlans}</p>
        <p data-plan-feature="starter" className="font-medium"><span aria-hidden="true" className="mr-2">–</span>{p.subscriptionFeatureStarterNoVideo}</p>
      </div>
      <details className="group mt-6 border-y border-[#09090B]/[0.08] py-1">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 text-sm font-medium text-[#09090B] [&::-webkit-details-marker]:hidden">{p.subscriptionMixedLabel}<span aria-hidden="true" className="text-[#09090B] group-open:hidden">+</span><span aria-hidden="true" className="hidden text-[#09090B] group-open:block">−</span></summary>
        <p className="max-w-3xl pb-5 text-sm leading-relaxed text-[#52525B]">{p.subscriptionMixed}</p>
      </details>
    </section>
  );

  return (
    <PersonalIdentity>
      <MarketingNav locale={locale} dict={dict} rest="/pricing" initialTheme="light" />

      <SubscriptionAvailabilityProvider initialAvailability={availability}>
      <main id="main" data-creator-pricing>
        <section data-section data-theme="light" className="section">
          <div className="audience-shell pt-24 pb-14 lg:pt-28 lg:pb-20">
            <header className="max-w-3xl">
              <p className="audience-eyebrow text-[#63636B]">{p.eyebrow}</p>
              <h1 className="audience-title mt-3 break-keep text-[#09090B]">{p.line1}<br />{shopOpen && availability.status !== 'open' ? p.singleLine2 : p.line2}</h1>
              <p data-service-definition className="mt-3 max-w-2xl break-keep text-sm leading-relaxed text-[#52525B] sm:text-[15px]"><SubscriptionPricingText copy={textCopy} field="lede" oneTimeAvailable={shopOpen} /></p>
            </header>
            {/* Reading order is selling order: what can be bought first (docs/PLATFORM-2.0.md §15.3-3). */}
            <div data-pricing-order={singleFirst ? 'single-first' : 'monthly-first'} className="mt-6">
              {singleFirst ? <>{singleBlock}{monthlyBlock}</> : singleAvailable ? <>{monthlyBlock}{singleBlock}</> : monthlyBlock}
            </div>
          </div>
        </section>

        <SubscriptionEditingPreview copy={editingCopy} />

        <section data-section data-theme="light" data-pricing-examples className="section">
          <div className="audience-shell py-14 lg:py-20">
            <div className="flex flex-wrap items-end justify-between gap-5"><div><h2 className="audience-subheading text-2xl text-[#09090B] sm:text-3xl">{p.examplesTitle}</h2><p className="mt-3 text-sm leading-relaxed text-[#52525B]">{p.examplesBody}</p></div><a href={templatesHref(locale)} className="inline-flex min-h-11 items-center gap-3 text-sm font-medium text-[#09090B] underline underline-offset-4">{p.filmsCta}<span aria-hidden="true">↗</span></a></div>
            {examples.length ? <div className="mt-7 grid gap-6 sm:grid-cols-3">{examples.map(card => {
              const title = locale === 'ko' ? card.titleKo || card.title : card.title;
              return <article key={card.slug} data-pricing-example={card.slug} className="min-w-0">
                <CreatorPreview poster={card.poster} video={card.video} title={title} href={templateHref(locale, card.slug)} ratio="4 / 5" priority={false} fallback={null} labels={{ play: dict.creatorJourney.playPreview, pause: dict.creatorJourney.pausePreview }} />
                <div className="mt-3 flex items-start justify-between gap-4"><a href={templateHref(locale, card.slug)} className="min-w-0 text-sm leading-relaxed font-medium text-[#09090B]">{title} ↗</a>{card.runtimeSeconds && <span className="shrink-0 text-xs leading-6 text-[#63636B] tabular-nums">{interpolate(dict.studio.runtimeLabel, { seconds: String(card.runtimeSeconds) })}</span>}</div>
              </article>;
            })}</div> : <p className="mt-7 text-sm text-[#52525B]">{p.examplesEmpty}</p>}
            <aside data-pricing-photo-guide className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-[#09090B]/[0.08] pt-6">
              <div>
                <h3 className="text-base font-semibold text-[#09090B]">{p.photoTitle}</h3>
                <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[#52525B]">{p.photoBody}</p>
              </div>
              <a href="/identity/selfie" className="audience-button-quiet shrink-0 text-xs">{p.photoGuideCta} →</a>
            </aside>
          </div>
        </section>

        <FaqSection dict={dict} locale={locale} placement="pricing" path={`/${locale}/pricing`} availability={availability} />
      </main>
      </SubscriptionAvailabilityProvider>

      <MarketingFooter locale={locale} dict={dict} />
    </PersonalIdentity>
  );
}
