import type { Metadata } from 'next';
import { DEFAULT_LOCALE, isLocale } from '@/lib/i18n/config';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { getCampaignCatalog } from '@/lib/campaigns/public-catalog';
import { splitCampaigns } from '@/lib/campaigns/catalog';
import { getPromptCatalog } from '@/lib/prompts/public-catalog';
import { campaignsListingMetadata } from '@/lib/seo/campaign-metadata';
import { MarketingFooter, MarketingNav } from '@/components/marketing/chrome';
import { CampaignRail, CampaignSteps, CampaignsEmptyState } from '@/components/campaigns/rails';
import { CampaignHeroShowcase, CreatorCampaignHub } from '@/components/campaigns/creator-campaign-hub';
import { campaignLabels } from '@/components/campaigns/labels';
import { brandsHref } from '@/lib/campaigns/links';
import { influencersOpen } from '@/lib/influencers/rules';
import { FaqSection } from '@/lib/seo/faq-section';
import { PersonalIdentity } from '@/components/audience/personal-identity';

export const revalidate = 3600;
type RouteParams = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: RouteParams): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  return campaignsListingMetadata({
    locale,
    title: dict.meta.campaignsTitle,
    description: dict.meta.campaignsDescription,
    siteName: dict.meta.siteName,
  });
}

/** Creator campaigns hub. Public listing surfaces `public` campaigns; signed-in eligible campaigns live at `/campaigns/open`. */
export default async function CampaignsListingPage({ params }: RouteParams) {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  const c = dict.campaigns;
  const hub = c.hub;
  const [catalog, prompts] = await Promise.all([getCampaignCatalog(), getPromptCatalog()]);
  const split = splitCampaigns(catalog);
  const labels = campaignLabels(dict);
  const styles = new Map([...prompts.yagi, ...prompts.community].map((card) => [card.slug, card]));
  const now = Date.now();
  const hasLive = catalog.totals.live > 0;
  const influencersReady = influencersOpen();

  return (
    <PersonalIdentity>
      <MarketingNav locale={locale} dict={dict} rest="/campaigns" />
      <main id="main" data-campaigns>
        <section data-section data-theme="light" className="section">
          <div className="audience-shell pt-24 pb-16 lg:pt-30 lg:pb-24">
            {/* 1. Wide editorial masthead: zero eyebrow, concise copy, single primary pink CTA */}
            <header data-campaigns-hero className="max-w-4xl">
              <h1 className="audience-title whitespace-pre-line text-[#09090B]">
                {hub.heroTitle}
              </h1>
              <p className="mt-4 max-w-[54ch] text-[15px] leading-[1.55] text-[#52525B]">
                {hub.heroBody}
              </p>

              <div className="mt-6">
                <a
                  href={hasLive ? '#creators' : '/account?tab=settings#campaign-notifications'}
                  className="audience-button text-[15px]"
                >
                  {hasLive ? hub.heroPrimaryCta : hub.heroEmptyCta}
                </a>
              </div>
            </header>

            {/* 2. Active campaigns OR interactive Yunseol showcase + quiet launch-alert banner */}
            <section id="creators" data-creators className="mt-10 scroll-mt-24 lg:mt-12">
              {!hasLive ? (
                <>
                  <CampaignHeroShowcase locale={locale} copy={hub} />
                  <div className="mt-8">
                    <CampaignsEmptyState
                      title={c.emptyTitle}
                      body={c.emptyBody}
                      cta={c.emptyCta}
                      href="/account?tab=settings#campaign-notifications"
                      secondaryHref="/campaigns/mine"
                      secondaryLabel={hub.heroSecondaryCta}
                    />
                  </div>
                </>
              ) : (
                <>
                  <CampaignRail
                    id="recruiting"
                    heading={c.railRecruiting}
                    lede={c.railRecruitingLede}
                    cards={split.recruiting}
                    styles={styles}
                    locale={locale}
                    labels={labels}
                    now={now}
                    headerAction={{ href: '/campaigns/mine', label: hub.heroSecondaryCta }}
                  />
                  <CampaignRail
                    id="running"
                    heading={c.railRunning}
                    lede={c.railRunningLede}
                    cards={split.running}
                    styles={styles}
                    locale={locale}
                    labels={labels}
                    now={now}
                    headerAction={
                      split.recruiting.length === 0
                        ? { href: '/campaigns/mine', label: hub.heroSecondaryCta }
                        : undefined
                    }
                  />
                </>
              )}
            </section>

            {/* 3. Pure 4:5 format showcase + 2 hairline audience tracks */}
            <CreatorCampaignHub
              locale={locale}
              copy={hub}
              influencersReady={influencersReady}
            />

            {/* 4. 4-step editorial sequence */}
            <CampaignSteps
              heading={hub.stepsHeading}
              steps={[hub.steps.step1, hub.steps.step2, hub.steps.step3, hub.steps.step4]}
            />

            {/* 5. Quiet brand referral divider */}
            <aside
              id="brands"
              data-legacy-brand-entry
              className="mt-16 flex flex-col justify-between gap-4 border-t border-[#09090B]/[0.08] pt-8 sm:flex-row sm:items-center lg:mt-20"
            >
              <p className="text-[15px] font-medium text-[#09090B]">{dict.brandLanding.legacyBrandLink}</p>
              <a href={brandsHref(locale)} className="audience-button-quiet shrink-0 text-[15px]">
                {dict.brandLanding.legacyBrandCta}
              </a>
            </aside>
          </div>
        </section>
        <FaqSection dict={dict} locale={locale} placement="campaign" path={`/${locale}/campaigns`} />
      </main>
      <MarketingFooter locale={locale} dict={dict} />
    </PersonalIdentity>
  );
}
