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
import { OPEN_CAMPAIGNS_PATH, influencersOpen } from '@/lib/influencers/rules';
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
  const heroPrimaryHref = catalog.totals.live > 0 ? '#creators' : OPEN_CAMPAIGNS_PATH;
  const influencersReady = influencersOpen();

  return (
    <PersonalIdentity>
      <MarketingNav locale={locale} dict={dict} rest="/campaigns" />
      <main id="main" data-campaigns>
        <section data-section data-theme="light" className="section">
          <div className="audience-shell pt-24 pb-16 lg:pt-32 lg:pb-24">
            {/* 1. Hero: 3-second value proposition + real 9:16 brand campaign reels */}
            <header
              data-campaigns-hero
              className="grid items-center gap-10 lg:grid-cols-[1.06fr_0.94fr] lg:gap-12"
            >
              <div className="min-w-0">
                <p className="audience-eyebrow text-[#52525B]">{hub.heroEyebrow}</p>
                <h1 className="audience-title mt-3 whitespace-pre-line text-[#09090B]">
                  {hub.heroTitle}
                </h1>
                <p className="mt-4 max-w-xl text-base leading-relaxed text-[#52525B]">
                  {hub.heroBody}
                </p>

                <div className="mt-7 flex flex-wrap items-center gap-3">
                  <a href={heroPrimaryHref} className="audience-button text-sm">
                    {hub.heroPrimaryCta}
                  </a>
                  <a
                    href="/campaigns/mine"
                    data-my-campaigns
                    className="audience-button-quiet text-sm"
                  >
                    {hub.heroSecondaryCta}
                  </a>
                </div>

                <ul className="mt-7 flex flex-wrap gap-2" aria-label={hub.heroEyebrow}>
                  <li className="rounded-full bg-[#F4F4F5] px-3.5 py-1.5 text-xs font-medium text-[#09090B]">
                    {hub.heroChips.selfie}
                  </li>
                  <li className="rounded-full bg-[#F4F4F5] px-3.5 py-1.5 text-xs font-medium text-[#09090B]">
                    {hub.heroChips.channel}
                  </li>
                  <li className="rounded-full bg-[#F4F4F5] px-3.5 py-1.5 text-xs font-medium text-[#09090B]">
                    {hub.heroChips.proof}
                  </li>
                </ul>
              </div>

              <CampaignHeroShowcase copy={hub} />
            </header>

            {/* 2. Live campaigns (immediately visible when active, or quiet readiness banner) */}
            <section id="creators" data-creators className="mt-14 scroll-mt-24 lg:mt-18">
              {catalog.totals.live === 0 ? (
                <CampaignsEmptyState
                  title={c.emptyTitle}
                  body={c.emptyBody}
                  cta={c.emptyCta}
                  href="/account"
                />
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
                  />
                </>
              )}
            </section>

            {/* 3. Real 9:16 format showcase + 2 truthful audience tracks */}
            <CreatorCampaignHub
              locale={locale}
              copy={hub}
              influencersReady={influencersReady}
            />

            {/* 4. Single unified 4-step process */}
            <CampaignSteps
              heading={hub.stepsHeading}
              steps={[hub.steps.step1, hub.steps.step2, hub.steps.step3, hub.steps.step4]}
            />

            {/* 5. Quiet brand entry */}
            <aside
              id="brands"
              data-legacy-brand-entry
              className="mt-14 flex flex-col justify-between gap-4 rounded-[20px] border border-[#09090B]/[0.08] bg-[#F4F4F5] p-6 sm:flex-row sm:items-center sm:p-8 lg:mt-18"
            >
              <p className="text-sm font-medium text-[#09090B]">{dict.brandLanding.legacyBrandLink}</p>
              <a href={brandsHref(locale)} className="audience-button-quiet shrink-0 text-sm">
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
