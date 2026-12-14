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
import ds from '@/components/ui/tokens.module.css';
import { CampaignExampleRail, CampaignReelPreview } from '@/components/campaigns/reel-preview';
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
  const frames = [...new Set([style?.poster?.src, ...(style?.gallery ?? []).map((item) => item.src)].filter((src): src is string => !!src))];
  const exampleCount = frames.length + (style?.video ? 1 : 0);
  const exampleTitle = locale === 'ko' && style?.titleKo ? style.titleKo : style?.title ?? title;
  const frame = [style?.poster, style?.video, ...(style?.gallery ?? [])].find((media) => media?.w && media.h);
  const dims = frame?.w && frame.h ? { w: frame.w, h: frame.h } : null;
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

      <main id="main" data-section data-theme="light" className={`section ${ds.dsRoot}`}>
        <div className="audience-shell pt-24 pb-20 lg:pt-30 lg:pb-28">
          <a
            href={campaignsHref(locale)}
            className="inline-flex min-h-11 items-center text-[13px] font-medium text-[#52525B] transition-colors duration-[160ms] hover:text-[#09090B]"
          >
            ← {c.eyebrow}
          </a>

          <p className="mt-4 flex flex-wrap items-center gap-x-2 text-[13px] tabular-nums text-[var(--ds-text-muted)]">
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

          <dl data-campaign-facts className="mt-7 grid gap-y-4 border-y border-hairline py-5 text-[var(--ds-text-primary)] md:grid-cols-[1.2fr_0.9fr_1fr] md:divide-x md:divide-black/10 [&_dt]:text-[13px] [&_dt]:font-medium [&_dt]:text-[var(--ds-text-muted)]">
            <div className="md:pr-6">
              <dt>{c.detailDeadline}</dt>
              <dd className="mt-1 text-lg leading-snug font-semibold tracking-tight tabular-nums lg:text-xl">
                {closeDate ? <time dateTime={campaign.applicationsCloseAt ?? undefined}>{closeDate}</time> : c.detailNotSet}
              </dd>
              {postDate && <dd className="mt-1 text-[13px] text-[var(--ds-text-muted)] tabular-nums">{interpolate(labels.postBy, { date: postDate })}</dd>}
            </div>
            <div className="flex items-center justify-between gap-3 md:block md:px-6 lg:px-8">
              <dt>{c.detailSlots}</dt>
              <dd className="flex items-center gap-2 text-base font-semibold tracking-tight tabular-nums md:mt-1.5 lg:text-lg">
                <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${open && slotsLeft > 0 ? 'bg-[var(--ds-status-success)]' : 'bg-zinc-400'}`} />
                {interpolate(labels.slotsLine, { left: String(slotsLeft), slots: String(campaign.slots) })}
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 md:block md:pl-6 lg:pl-8">
              <dt>{c.detailChannels}</dt>
              <dd className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold md:mt-1.5">
                {campaign.platforms.map((p) => <span key={p} className="rounded-md border border-black/15 px-2 py-1">{labels.platform[p]}</span>)}
                <span className="rounded-md bg-[var(--ds-bg-surface)] px-2.5 py-1">{labels.deliverable[campaign.deliverable]}</span>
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
                className="inline-flex min-h-11 items-center rounded-full bg-[var(--ds-bg-surface)] px-5 py-2.5 text-[15px] font-medium text-[var(--ds-text-muted)]"
              >
                {slotsLeft === 0 && open ? c.slotsFullNotice : labels.applyClosed}
              </span>
            )}
          </div>

          {style && (
            <section data-campaign-format className="mt-10 border-t border-hairline pt-8">
              <h2 className="text-[clamp(1.5rem,2.4vw,1.875rem)] leading-[1.22] font-semibold tracking-[-0.025em] text-[#09090B]">
                {c.formatHeading}
              </h2>
              <p className="mt-2.5 max-w-[58ch] text-[15px] leading-[1.55] text-[#52525B]">
                {RENDER_PIPELINE_PUBLIC ? c.formatBody : c.formatBodyClosed}
              </p>
              <div className="mt-6 grid items-center gap-6 lg:grid-cols-12 lg:gap-12">
                {exampleCount > 0 && (
                  <div className={isPortraitFormat ? 'min-w-0 lg:col-span-5 lg:max-w-[440px]' : 'min-w-0 lg:col-span-8'}>
                    <CampaignExampleRail label={c.detailExamples} previous={c.detailPrevious} next={c.detailNext} count={exampleCount}>
                      {style.video && (
                        <figure className="relative w-[88%] shrink-0 snap-start overflow-hidden rounded-[20px] only:w-full">
                          <CampaignReelPreview videoSrc={style.video.src} posterSrc={style.poster?.src ?? ''} title={exampleTitle}
                            ratio={formatRatio} autoPlay className="rounded-[20px]" />
                        </figure>
                      )}
                      {frames.map((src, index) => (
                        <figure key={src} className="relative w-[88%] shrink-0 snap-start overflow-hidden rounded-[20px] last:snap-end only:w-full" style={{ aspectRatio: formatRatio }}>
                          {/* eslint-disable-next-line @next/next/no-img-element -- existing campaign asset */}
                          <img src={src} loading="lazy" alt={`${exampleTitle} · ${index + 1}`} className="absolute inset-0 h-full w-full object-cover object-[50%_15%]" />
                        </figure>
                      ))}
                    </CampaignExampleRail>
                  </div>
                )}
                <div className={isPortraitFormat ? 'lg:col-span-7' : 'lg:col-span-4'}>
                  <p className="text-[13px] font-medium text-[var(--ds-text-muted)]">{c.detailExamples}</p>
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
                  <dt className="text-[13px] font-medium text-[var(--ds-text-muted)]">{c.reqDisclosureLabel}</dt>
                  <dd className="mt-1.5 text-[15px] font-semibold text-[#09090B]">{c.reqDisclosure}</dd>
                </div>
              )}
              <div className="border-t border-[#09090B]/15 pt-4">
                <dt className="text-[13px] font-medium text-[var(--ds-text-muted)]">{c.reqPlatforms}</dt>
                <dd className="mt-1.5 text-[15px] font-medium text-[#09090B]">
                  {campaign.platforms.map((p) => labels.platform[p]).join(', ')}
                </dd>
              </div>
              {campaign.requirements.hashtags.length > 0 && (
                <div className="border-t border-[#09090B]/15 pt-4">
                  <dt className="text-[13px] font-medium text-[var(--ds-text-muted)]">{c.reqHashtags}</dt>
                  <dd className="mt-1.5 text-[15px] font-medium text-[#09090B]">
                    {campaign.requirements.hashtags.map((tag) => `#${tag}`).join(' ')}
                  </dd>
                </div>
              )}
              {campaign.requirements.mentions.length > 0 && (
                <div className="border-t border-[#09090B]/15 pt-4">
                  <dt className="text-[13px] font-medium text-[var(--ds-text-muted)]">{c.reqMentions}</dt>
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
