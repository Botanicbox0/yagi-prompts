import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DEFAULT_LOCALE, isLocale, type Locale } from '@/lib/i18n/config';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { interpolate, localize } from '@/lib/i18n/format';
import { formatCampaignDateTime } from '@/lib/campaigns/dates';
import { getCampaignCatalog } from '@/lib/campaigns/public-catalog';
import { campaignApplyPath, campaignsHref } from '@/lib/campaigns/links';
import { acceptsApplications } from '@/lib/campaigns/state';
import { getPromptCatalog } from '@/lib/prompts/public-catalog';
import { templateHref } from '@/lib/prompts/links';
import { RENDER_PIPELINE_PUBLIC } from '@/lib/flags';
import { campaignMetadata, unresolvedCampaignMetadata } from '@/lib/seo/campaign-metadata';
import { MarketingFooter, MarketingNav } from '@/components/marketing/chrome';
import { Markdown } from '@/components/playbook/markdown';
import { CampaignSteps } from '@/components/campaigns/rails';
import { CampaignReelPreview } from '@/components/campaigns/reel-preview';
import { campaignLabels } from '@/components/campaigns/labels';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { FaqSection } from '@/lib/seo/faq-section';
import { JsonLd } from '@/lib/seo/json-ld';
import { siteUrl } from '@/lib/seo/site-url';
import { campaignServiceStructuredData } from '@/lib/seo/structured-data';

/**
 * `/[locale]/campaigns/[slug]` — docs/CAMPAIGNS.md §6, the detail: brief, the format's example
 * film, posting requirements, timeline, and one primary door ("apply").
 */
export const revalidate = 3600;

interface RouteParams {
  params: Promise<{ locale: string; slug: string }>;
}

function localeOf(raw: string): Locale {
  return isLocale(raw) ? raw : DEFAULT_LOCALE;
}

async function resolve(slug: string) {
  const [catalog, prompts] = await Promise.all([getCampaignCatalog(), getPromptCatalog()]);
  const campaign = catalog.campaigns.find((card) => card.slug === slug) ?? null;
  const style = campaign?.styleSlug
    ? ([...prompts.yagi, ...prompts.community].find((card) => card.slug === campaign.styleSlug) ?? null)
    : null;
  return { campaign, style };
}

export async function generateMetadata({ params }: RouteParams): Promise<Metadata> {
  const { locale: raw, slug } = await params;
  const locale = localeOf(raw);
  const dict = getDictionary(locale);
  const { campaign, style } = await resolve(slug);
  if (campaign === null) return unresolvedCampaignMetadata(dict.meta.siteName);
  return campaignMetadata({ campaign, posterSrc: style?.poster?.src ?? null, locale, siteName: dict.meta.siteName });
}

export default async function CampaignDetailPage({ params }: RouteParams) {
  const { locale: raw, slug } = await params;
  const locale = localeOf(raw);
  const dict = getDictionary(locale);
  const { campaign, style } = await resolve(slug);
  if (campaign === null) notFound();

  const c = dict.campaigns;
  const labels = campaignLabels(dict);
  const now = Date.now();
  const open = acceptsApplications(campaign, now);
  const slotsLeft = Math.max(0, campaign.slots - campaign.slotsTaken);
  const title = localize(campaign.title, locale);
  const summary = localize(campaign.summary, locale);
  const brief = campaign.brief ? localize(campaign.brief, locale) : '';
  const closeDate = formatCampaignDateTime(campaign.applicationsCloseAt, locale);
  const postDate = formatCampaignDateTime(campaign.postDeadlineAt, locale);
  const dims = style?.poster?.w && style?.poster?.h
    ? { w: style.poster.w, h: style.poster.h }
    : style?.video?.w && style?.video?.h
      ? { w: style.video.w, h: style.video.h }
      : null;
  const isPortraitFormat = dims ? dims.w <= dims.h : true;
  const formatRatio = dims ? `${dims.w} / ${dims.h}` : '9 / 16';

  return (
    <PersonalIdentity>
      <MarketingNav locale={locale} dict={dict} rest={`/campaigns/${slug}`} initialTheme="light" />
      <JsonLd
        id="campaign-service-structured-data"
        data={campaignServiceStructuredData({
          origin: siteUrl(),
          path: `/${locale}/campaigns/${slug}`,
          locale,
          name: title,
          description: summary,
          serviceType: dict.seo.serviceType,
          offer: open,
        })}
      />

      <main id="main" data-section data-theme="light" className="section">
        <div className="audience-shell pt-24 pb-20 lg:pt-30 lg:pb-28">
          <a
            href={campaignsHref(locale)}
            className="inline-flex min-h-11 items-center text-[13px] font-medium text-[#52525B] transition-colors duration-[160ms] hover:text-[#09090B]"
          >
            ← {c.eyebrow}
          </a>

          <p className="mt-4 flex flex-wrap items-center gap-x-2 text-[13px] tabular-nums text-[#71717A]">
            <span
              data-status-chip={campaign.status}
              className={open ? 'font-semibold text-[#CC1573]' : 'font-semibold text-[#09090B]'}
            >
              {labels.status[campaign.status]}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-[#09090B]">{campaign.hostName}</span>
            <span aria-hidden="true">·</span>
            <span>{labels.hostKind[campaign.hostKind]}</span>
          </p>

          <h1 className="audience-title mt-3 max-w-3xl whitespace-pre-line text-[#09090B]">
            {title}
          </h1>
          <p className="mt-4 max-w-[58ch] text-[15px] leading-[1.55] text-[#52525B]">{summary}</p>

          <dl data-campaign-facts className="mt-8 grid gap-6 border-y border-[#09090B]/[0.08] py-5 sm:grid-cols-3">
            <div>
              <dt className="text-[13px] font-medium text-[#71717A]">{c.slotsLabel}</dt>
              <dd className="mt-1.5 text-[15px] font-semibold tabular-nums text-[#09090B]">
                {interpolate(labels.slotsLine, { left: String(slotsLeft), slots: String(campaign.slots) })}
              </dd>
            </div>
            <div>
              <dt className="text-[13px] font-medium text-[#71717A]">{c.timelineHeading}</dt>
              <dd className="mt-1.5 text-[15px] font-medium tabular-nums text-[#09090B]">
                {closeDate ? interpolate(labels.applyBy, { date: closeDate }) : '—'}
              </dd>
              {postDate ? (
                <dd className="mt-0.5 text-[13px] tabular-nums text-[#52525B]">
                  {interpolate(labels.postBy, { date: postDate })}
                </dd>
              ) : null}
            </div>
            <div>
              <dt className="text-[13px] font-medium text-[#71717A]">{c.reqPlatforms}</dt>
              <dd className="mt-1.5 text-[15px] font-medium text-[#09090B]">
                {campaign.platforms.map((p) => labels.platform[p]).join(' · ')} · {labels.deliverable[campaign.deliverable]}
              </dd>
            </div>
          </dl>

          <div className="mt-8">
            {open && slotsLeft > 0 ? (
              <a
                href={campaignApplyPath(campaign.slug)}
                data-campaign-apply
                className="audience-button text-[15px]"
              >
                {labels.applyCta}
              </a>
            ) : (
              <span
                data-campaign-apply="closed"
                className="inline-flex min-h-11 items-center rounded-full bg-[#F4F4F5] px-5 py-2.5 text-[15px] font-medium text-[#71717A]"
              >
                {slotsLeft === 0 && open ? c.slotsFullNotice : labels.applyClosed}
              </span>
            )}
          </div>

          {style && (
            <section data-campaign-format className="mt-16 border-t border-[#09090B]/[0.08] pt-12">
              <h2 className="text-[clamp(1.5rem,2.4vw,1.875rem)] leading-[1.22] font-semibold tracking-[-0.025em] text-[#09090B]">
                {c.formatHeading}
              </h2>
              <p className="mt-2.5 max-w-[58ch] text-[15px] leading-[1.55] text-[#52525B]">
                {RENDER_PIPELINE_PUBLIC ? c.formatBody : c.formatBodyClosed}
              </p>
              <div className="mt-8 grid items-center gap-8 lg:grid-cols-12 lg:gap-10">
                <div
                  className={`w-full overflow-hidden rounded-[16px] bg-[#F4F4F5] ${
                    isPortraitFormat ? 'lg:col-span-5 lg:max-w-[360px]' : 'lg:col-span-7'
                  }`}
                  style={{ aspectRatio: formatRatio }}
                >
                  {style.video ? (
                    <CampaignReelPreview
                      videoSrc={style.video.src}
                      posterSrc={style.poster?.src ?? ''}
                      title={localize({ en: style.title, ko: style.titleKo ?? style.title }, locale)}
                      ratio={formatRatio}
                      autoPlay
                      className="rounded-[16px]"
                    />
                  ) : style.poster ? (
                    // eslint-disable-next-line @next/next/no-img-element -- public bucket object
                    <img
                      src={style.poster.src}
                      alt={localize({ en: style.title, ko: style.titleKo ?? style.title }, locale)}
                      className="h-full w-full object-cover object-[50%_20%]"
                    />
                  ) : null}
                </div>
                <div className={isPortraitFormat ? 'lg:col-span-7' : 'lg:col-span-5'}>
                  <p className="text-[13px] font-medium text-[#71717A]">{c.seeStyle}</p>
                  <p className="mt-2 text-[clamp(1.5rem,2.4vw,1.875rem)] leading-[1.22] font-semibold tracking-[-0.025em] text-[#09090B]">
                    {locale === 'ko' && style.titleKo ? style.titleKo : style.title}
                  </p>
                  <div className="mt-6">
                    <a
                      href={`${templateHref(locale, style.slug)}#make`}
                      data-campaign-make
                      className="audience-button-quiet text-[15px]"
                    >
                      {RENDER_PIPELINE_PUBLIC ? c.makeItCta : c.makeItCtaClosed}
                    </a>
                  </div>
                </div>
              </div>
            </section>
          )}

          {brief && (
            <section data-campaign-brief className="mt-16 border-t border-[#09090B]/[0.08] pt-12">
              <h2 className="text-[clamp(1.5rem,2.4vw,1.875rem)] leading-[1.22] font-semibold tracking-[-0.025em] text-[#09090B]">
                {c.briefHeading}
              </h2>
              <article className="mt-5 max-w-[60ch] text-[15px] leading-[1.55] text-[#52525B]">
                <Markdown source={brief} />
              </article>
            </section>
          )}

          <section data-campaign-requirements className="mt-16 border-t border-[#09090B]/[0.08] pt-12">
            <h2 className="text-[clamp(1.5rem,2.4vw,1.875rem)] leading-[1.22] font-semibold tracking-[-0.025em] text-[#09090B]">
              {c.requirementsHeading}
            </h2>
            <dl className="mt-8 grid max-w-3xl gap-x-10 gap-y-6 sm:grid-cols-2">
              {campaign.requirements.disclosure && (
                <div className="border-t border-[#09090B]/15 pt-4">
                  <dt className="text-[13px] font-medium text-[#71717A]">{c.reqDisclosureLabel}</dt>
                  <dd className="mt-1.5 text-[15px] font-semibold text-[#09090B]">{c.reqDisclosure}</dd>
                </div>
              )}
              <div className="border-t border-[#09090B]/15 pt-4">
                <dt className="text-[13px] font-medium text-[#71717A]">{c.reqPlatforms}</dt>
                <dd className="mt-1.5 text-[15px] font-medium text-[#09090B]">
                  {campaign.platforms.map((p) => labels.platform[p]).join(', ')}
                </dd>
              </div>
              {campaign.requirements.hashtags.length > 0 && (
                <div className="border-t border-[#09090B]/15 pt-4">
                  <dt className="text-[13px] font-medium text-[#71717A]">{c.reqHashtags}</dt>
                  <dd className="mt-1.5 text-[15px] font-medium text-[#09090B]">
                    {campaign.requirements.hashtags.map((tag) => `#${tag}`).join(' ')}
                  </dd>
                </div>
              )}
              {campaign.requirements.mentions.length > 0 && (
                <div className="border-t border-[#09090B]/15 pt-4">
                  <dt className="text-[13px] font-medium text-[#71717A]">{c.reqMentions}</dt>
                  <dd className="mt-1.5 text-[15px] font-medium text-[#09090B]">
                    {campaign.requirements.mentions.map((m) => `@${m}`).join(' ')}
                  </dd>
                </div>
              )}
            </dl>
          </section>

          <CampaignSteps
            heading={c.stepsHeading}
            steps={[c.step1, c.step2, c.step3, c.step4, c.step5]}
          />
        </div>
      </main>
      <FaqSection dict={dict} locale={locale} placement="campaign" path={`/${locale}/campaigns/${slug}`} />
      <MarketingFooter locale={locale} dict={dict} />
    </PersonalIdentity>
  );
}
