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
import { promptHref, templateHref } from '@/lib/prompts/links';
import { RENDER_PIPELINE_PUBLIC } from '@/lib/flags';
import { campaignMetadata, unresolvedCampaignMetadata } from '@/lib/seo/campaign-metadata';
import { MarketingFooter, MarketingNav } from '@/components/marketing/chrome';
import { Markdown } from '@/components/playbook/markdown';
import { CampaignSteps } from '@/components/campaigns/rails';
import { campaignLabels } from '@/components/campaigns/labels';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { FaqSection } from '@/lib/seo/faq-section';
import { JsonLd } from '@/lib/seo/json-ld';
import { siteUrl } from '@/lib/seo/site-url';
import { campaignServiceStructuredData } from '@/lib/seo/structured-data';

/**
 * `/[locale]/campaigns/[slug]` — docs/CAMPAIGNS.md §6, the detail: brief, the format's example
 * film, the payout rule as a sentence, the posting requirements, the timeline, and one door —
 * "apply", which is the login-gated (app) route.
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
        <div className="audience-shell pt-24 pb-20 lg:pt-32 lg:pb-28">
          <a
            href={campaignsHref(locale)}
            className="inline-flex min-h-11 items-center text-sm font-medium text-[#52525B] transition-colors hover:text-[#09090B]"
          >
            ← {c.eyebrow}
          </a>

          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
            <span
              data-status-chip={campaign.status}
              className={
                open
                  ? 'rounded-full bg-[#FFE0F1] px-3 py-1 font-semibold text-[#09090B]'
                  : 'rounded-full bg-[#F4F4F5] px-3 py-1 font-medium text-[#52525B]'
              }
            >
              {labels.status[campaign.status]}
            </span>
            <span className="rounded-full border border-[#09090B]/[0.08] bg-white px-3 py-1 font-medium text-[#09090B]">
              {labels.hostedBy} · {campaign.hostName}
            </span>
            <span className="rounded-full bg-[#F4F4F5] px-3 py-1 font-medium text-[#52525B]">
              {labels.hostKind[campaign.hostKind]}
            </span>
          </div>

          <h1 className="audience-title mt-5 max-w-3xl whitespace-pre-line text-[#09090B]">
            {title}
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-[#52525B]">{summary}</p>

          <div data-campaign-facts className="mt-8 grid gap-4 sm:grid-cols-3">
            <div className="rounded-[16px] bg-[#F4F4F5] p-5">
              <p className="text-xs font-medium text-[#71717A]">{c.slotsLabel}</p>
              <p className="mt-2 text-xl font-semibold tracking-[-0.02em] tabular-nums text-[#09090B]">
                {interpolate(labels.slotsLine, { left: String(slotsLeft), slots: String(campaign.slots) })}
              </p>
            </div>
            <div className="rounded-[16px] bg-[#F4F4F5] p-5">
              <p className="text-xs font-medium text-[#71717A]">{c.timelineHeading}</p>
              <p className="mt-2 text-sm font-medium tabular-nums text-[#09090B]">
                {closeDate ? interpolate(labels.applyBy, { date: closeDate }) : '—'}
              </p>
              <p className="mt-1 text-sm tabular-nums text-[#52525B]">
                {postDate ? interpolate(labels.postBy, { date: postDate }) : '—'}
              </p>
            </div>
            <div className="rounded-[16px] bg-[#F4F4F5] p-5">
              <p className="text-xs font-medium text-[#71717A]">{c.reqPlatforms}</p>
              <p className="mt-2 text-sm font-medium text-[#09090B]">
                {campaign.platforms.map((p) => labels.platform[p]).join(' · ')} · {labels.deliverable[campaign.deliverable]}
              </p>
            </div>
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            {open && slotsLeft > 0 ? (
              <a
                href={campaignApplyPath(campaign.slug)}
                data-campaign-apply
                className="audience-button text-sm"
              >
                {labels.applyCta}
              </a>
            ) : (
              <span
                data-campaign-apply="closed"
                className="inline-flex min-h-11 items-center rounded-full border border-[#09090B]/[0.08] bg-[#F4F4F5] px-5 py-2.5 text-sm font-medium text-[#71717A]"
              >
                {slotsLeft === 0 && open ? c.slotsFullNotice : labels.applyClosed}
              </span>
            )}
          </div>

          {style && (
            <section data-campaign-format className="mt-14 border-t border-[#09090B]/[0.08] pt-12">
              <h2 className="audience-heading text-[#09090B]">{c.formatHeading}</h2>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#52525B] sm:text-base">
                {RENDER_PIPELINE_PUBLIC ? c.formatBody : c.formatBodyClosed}
              </p>
              <div className="mt-6 grid gap-6 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-start">
                <div
                  className={`w-full overflow-hidden rounded-[20px] border border-[#09090B]/[0.08] bg-[#F4F4F5] ${
                    isPortraitFormat ? 'max-w-[320px]' : 'max-w-[560px]'
                  }`}
                  style={{ aspectRatio: formatRatio }}
                >
                  {style.video ? (
                    <video
                      src={style.video.src}
                      {...(style.poster ? { poster: style.poster.src } : {})}
                      controls
                      muted
                      loop
                      playsInline
                      preload="metadata"
                      className="h-full w-full object-cover"
                    />
                  ) : style.poster ? (
                    // eslint-disable-next-line @next/next/no-img-element -- public bucket object
                    <img
                      src={style.poster.src}
                      alt={localize({ en: style.title, ko: style.titleKo ?? style.title }, locale)}
                      className="h-full w-full object-cover"
                    />
                  ) : null}
                </div>
                <div className="rounded-[20px] border border-[#09090B]/[0.08] bg-white p-6">
                  <p className="text-xs font-medium text-[#71717A]">{c.seeStyle}</p>
                  <p className="audience-subheading mt-2 text-xl text-[#09090B]">
                    {locale === 'ko' && style.titleKo ? style.titleKo : style.title}
                  </p>
                  <div className="mt-6 flex flex-wrap gap-3">
                    <a
                      href={`${templateHref(locale, style.slug)}#make`}
                      data-campaign-make
                      className="audience-button-quiet text-sm"
                    >
                      {RENDER_PIPELINE_PUBLIC ? c.makeItCta : c.makeItCtaClosed}
                    </a>
                    <a
                      href={promptHref(locale, style.slug)}
                      className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-[#52525B] underline underline-offset-4 hover:text-[#09090B]"
                    >
                      {dict.studio.seePrompt}
                    </a>
                  </div>
                </div>
              </div>
            </section>
          )}

          {brief && (
            <section data-campaign-brief className="mt-14 border-t border-[#09090B]/[0.08] pt-12">
              <h2 className="audience-heading text-[#09090B]">{c.briefHeading}</h2>
              <article className="mt-5 max-w-2xl text-sm leading-relaxed text-[#52525B] sm:text-base">
                <Markdown source={brief} />
              </article>
            </section>
          )}

          <section data-campaign-requirements className="mt-14 border-t border-[#09090B]/[0.08] pt-12">
            <h2 className="audience-heading text-[#09090B]">{c.requirementsHeading}</h2>
            <dl className="mt-6 grid max-w-2xl gap-3 sm:grid-cols-2">
              {campaign.requirements.disclosure && (
                <div className="rounded-[16px] bg-[#F4F4F5] p-4">
                  <dt className="text-xs font-medium text-[#71717A]">{c.reqDisclosureLabel}</dt>
                  <dd className="mt-1.5 text-sm font-semibold text-[#09090B]">{c.reqDisclosure}</dd>
                </div>
              )}
              <div className="rounded-[16px] bg-[#F4F4F5] p-4">
                <dt className="text-xs font-medium text-[#71717A]">{c.reqPlatforms}</dt>
                <dd className="mt-1.5 text-sm font-medium text-[#09090B]">
                  {campaign.platforms.map((p) => labels.platform[p]).join(', ')}
                </dd>
              </div>
              {campaign.requirements.hashtags.length > 0 && (
                <div className="rounded-[16px] bg-[#F4F4F5] p-4">
                  <dt className="text-xs font-medium text-[#71717A]">{c.reqHashtags}</dt>
                  <dd className="mt-1.5 text-sm font-medium text-[#09090B]">
                    {campaign.requirements.hashtags.map((tag) => `#${tag}`).join(' ')}
                  </dd>
                </div>
              )}
              {campaign.requirements.mentions.length > 0 && (
                <div className="rounded-[16px] bg-[#F4F4F5] p-4">
                  <dt className="text-xs font-medium text-[#71717A]">{c.reqMentions}</dt>
                  <dd className="mt-1.5 text-sm font-medium text-[#09090B]">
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
