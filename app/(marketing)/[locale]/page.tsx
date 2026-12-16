import type { Metadata } from 'next';
import { DEFAULT_LOCALE, isLocale, type Locale } from '@/lib/i18n/config';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { getPromptCatalog } from '@/lib/prompts/public-catalog';
import { CAST_SECTIONS, castShelf, castShelfSize, soloCatalog } from '@/lib/prompts/catalog';
import { CastShelfSection, HOME_CAST_CARDS } from '@/components/templates/cast-shelf';
import { getCampaignCatalog } from '@/lib/campaigns/public-catalog';
import { USE_CASES } from '@/lib/prompts/schemas';
import { templatesHref } from '@/lib/prompts/links';
import { campaignsHref } from '@/lib/campaigns/links';
import { promptLabels, useCaseLabel } from '@/components/prompts/labels';
import { campaignLabels } from '@/components/campaigns/labels';
import { SITE_TWITTER_CARD, siteOgImage } from '@/lib/seo/og';
import { MarketingFooter, MarketingNav } from '@/components/marketing/chrome';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { DirectSceneDoor, SequenceDispatchSection } from '@/components/audience/sequence-dispatch';
import { inferImageSeriesShotCount, pickHeroFeaturedTemplate } from '@/lib/prompts/sequence-curation';
import { FaqSection } from '@/lib/seo/faq-section';
import { PromptRail } from '@/components/prompts/rails';
import { railOrder } from '@/components/prompts/card-frame';
import { CampaignRail } from '@/components/campaigns/rails';
import { CreatorHero, CreatorHowItWorks, CreatorCampaignDoor, BrandDoor } from '@/components/audience/creator-home';
import { MakerMonetizationShowcase } from '@/components/audience/maker-monetization-showcase';
import { cachedSubscriptionAvailability } from '@/lib/creator-subscriptions/cached-availability';
import { SubscriptionAvailabilityProvider } from '@/components/twings/subscription-availability';
import { DEFAULT_HERO_EVIDENCE, heroEvidence } from '@/lib/content/slots';
import { evidenceWithMedia } from '@/lib/content/landing-media';
import { getLandingMedia } from '@/lib/content/landing-media-server';
import { templateLookOpen } from '@/lib/flags';
import { TemplateLookIsland } from '@/components/template-look/look-island';
export const revalidate = 3600;
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  return {
    title: dict.meta.siteName, description: dict.meta.landingDescription,
    alternates: { canonical: `/${locale}`, languages: { en: '/en', ko: '/ko', 'x-default': '/en' } },
    openGraph: { type: 'website', locale: locale === 'ko' ? 'ko_KR' : 'en_US', url: `/${locale}`,
      title: `${dict.meta.siteName} — ${dict.meta.tagline}`, description: dict.meta.landingDescription,
      siteName: dict.meta.siteName, images: [siteOgImage(locale)] },
    twitter: { card: SITE_TWITTER_CARD },
  };
}
export default async function LandingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale), t = dict.templates;
  const [catalog, campaigns, availability, media] = await Promise.all([getPromptCatalog(), getCampaignCatalog(), cachedSubscriptionAvailability(), getLandingMedia()]);
  // docs/CAST-CATEGORIES.md §5: the gallery is the solo catalogue; pets and couples get their own sections
  // below it, each only when it has a published template (couples only while their flag is on).
  const templates = soloCatalog(catalog);
  const castShelves = CAST_SECTIONS.map((cast) => ({ cast, shelf: castShelf(catalog, cast) })).filter(({ shelf }) => castShelfSize(shelf) > 0);
  const hasPetTemplates = castShelves.some(({ cast }) => cast === 'pet');
  const hasCoupleTemplates = castShelves.some(({ cast }) => cast === 'couple');
  const petShelf = castShelves.find((item) => item.cast === 'pet')?.shelf;
  const coupleShelf = castShelves.find((item) => item.cast === 'couple')?.shelf;
  const castCounts = {
    pet: {
      video: Math.min(petShelf?.video.length ?? 0, HOME_CAST_CARDS),
      image: Math.min(petShelf?.image.length ?? 0, HOME_CAST_CARDS),
    },
    couple: {
      video: Math.min(coupleShelf?.video.length ?? 0, HOME_CAST_CARDS),
      image: Math.min(coupleShelf?.image.length ?? 0, HOME_CAST_CARDS),
    },
  };
  const hasAnyImageTemplates = templates.image.length > 0 || castCounts.pet.image + castCounts.couple.image > 0;
  const labels = promptLabels(dict);
  const useCaseLabels = Object.fromEntries(USE_CASES.map(value => [value, useCaseLabel(dict, value)]));
  const recruiting = campaigns.campaigns.filter(campaign => campaign.status === 'recruiting');
  const styles = new Map([...catalog.video, ...catalog.image].map(card => [card.slug, card]));
  // §7.5 (founder 2026-10-30 & 2026-11-04): one feed per medium — originals and AI creatives' templates mixed by `railOrder`.
  // The hero showcases the top editorial studio original (`giant-daydream` / `city-fashion-montage` / `aquarium-goldfish` / `fashion-show-arrival`).
  const featured = pickHeroFeaturedTemplate(templates.video);
  const lookOpen = templateLookOpen();
  const clientSafeCard = (card: (typeof templates.video)[number]) => ({ ...card, models: [], modelLabels: [] });
  const orderedVideos = railOrder(templates.video).map(clientSafeCard);
  const orderedImages = railOrder(templates.image).map(clientSafeCard);
  return <PersonalIdentity>
    <MarketingNav locale={locale} dict={dict} rest="/" initialTheme="dark" scrollToLight />
    <SubscriptionAvailabilityProvider initialAvailability={availability}>
    <main id="main" data-creator-home>
      <CreatorHero locale={locale} dict={dict} featured={featured} evidence={evidenceWithMedia({ ...DEFAULT_HERO_EVIDENCE, ...heroEvidence() }, media)} />
      <section id="gallery" data-section data-theme="light" className="section">
        <div className="audience-shell border-t border-hairline pt-8 pb-12 lg:pb-16">
          <h2 className="sr-only">{dict.creatorJourney.libraryHeading}</h2>
          <SequenceDispatchSection
            locale={locale}
            hotVideos={orderedVideos}
            imageSeries={orderedImages}
            cardSecondsPattern={labels.cardSeconds}
            cardAuthorPattern={labels.cardAuthor}
            cardAuthorAnonymous={labels.cardAuthorAnonymous}
            copy={dict.creatorJourney.sequenceDispatch}
            hasPetTemplates={hasPetTemplates}
            hasCoupleTemplates={hasCoupleTemplates}
            castCounts={castCounts}
            filteredEmptyLabel={dict.prompts.filterEmpty}
            showDirectDoor={false}
            {...(lookOpen ? { look: true } : {})}
          />
          <PromptRail id="video" heading={t.video.rail} lede={t.video.railLede} cards={templates.video} locale={locale} labels={labels} useCaseLabels={useCaseLabels} emptyLabel={t.video.emptyTitle} filteredEmptyLabel={dict.prompts.filterEmpty} topClassName="mt-0" />
          <div className="mt-8 flex flex-wrap items-center gap-6">
            <a href={templatesHref(locale,'video')} data-all-video className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">{t.allVideo} ↗</a>
            {templates.image.length > 0 && (
              <a href="#image" data-jump-image-rail className="inline-flex min-h-11 items-center text-sm font-semibold text-[#09090B] underline underline-offset-4 transition-colors hover:opacity-70">
                {(() => {
                  const maxShots = templates.image.reduce((acc, c) => Math.max(acc, inferImageSeriesShotCount(c)), 0);
                  return dict.creatorJourney.jumpImages.replace('{count}', String(maxShots || 5));
                })()}
              </a>
            )}
          </div>
          {templates.image.length > 0 ? <div id="image" className="scroll-mt-24"><PromptRail id="image" heading={t.image.rail} lede={t.image.railLede} cards={templates.image} locale={locale} labels={labels} useCaseLabels={useCaseLabels} emptyLabel={t.image.emptyTitle} filteredEmptyLabel={dict.prompts.filterEmpty} /></div>
            : !hasAnyImageTemplates ? <aside data-image-soon className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-hairline pt-6"><p className="max-w-xl text-sm opacity-55">{t.imageSoonTitle}</p><a href={templatesHref(locale,'image')} className="text-sm underline underline-offset-4">{t.ctaImage} ↗</a></aside> : null}
        </div>
      </section>
      {castShelves.length > 0 && <section data-cast-home data-section data-theme="light" className="section"><div className="audience-shell pb-12 lg:pb-16">{castShelves.map(({ cast, shelf }) => <CastShelfSection key={cast} locale={locale} dict={dict} cast={cast} shelf={shelf} mode="home" />)}</div></section>}
      <section data-section data-theme="light" className="section">
        <div className="audience-shell pb-16 lg:pb-24">
          <DirectSceneDoor locale={locale} copy={dict.creatorJourney.sequenceDispatch} className="flex flex-wrap items-center justify-between gap-4 border-t border-hairline pt-6" />
        </div>
      </section>
      <CreatorHowItWorks dict={dict} />
      <MakerMonetizationShowcase dict={dict} locale={locale} />
      {recruiting.length > 0 ? <section data-section data-theme="light" className="section"><div className="audience-shell py-16"><CampaignRail id="campaigns" heading={dict.campaigns.railRecruiting} lede={dict.campaigns.railRecruitingLede} cards={recruiting} styles={styles} locale={locale} labels={campaignLabels(dict)} now={Date.now()} /><a href={campaignsHref(locale)} className="mt-8 inline-flex min-h-11 items-center text-sm underline underline-offset-4">{dict.creatorJourney.campaignCta} ↗</a></div></section> : <CreatorCampaignDoor dict={dict} locale={locale} />}
      <FaqSection dict={dict} locale={locale} placement="landing" path={`/${locale}`} availability={availability} />
      <BrandDoor dict={dict} locale={locale} />
      {/* docs/PERSONAL-STUDIO.md §3.4.10 — the curation above owns every card's `hidden` here, so only the question. */}
      {lookOpen && <TemplateLookIsland copy={dict.templateLook} scope={null} />}
    </main>
    </SubscriptionAvailabilityProvider>
    <MarketingFooter locale={locale} dict={dict} />
  </PersonalIdentity>;
}
