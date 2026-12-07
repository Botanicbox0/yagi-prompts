import type { CampaignCard } from '@/lib/campaigns/catalog';
import { campaignHref } from '@/lib/campaigns/links';
import { formatCampaignDateTime } from '@/lib/campaigns/dates';
import { interpolate, localize } from '@/lib/i18n/format';
import type { PromptCard } from '@/lib/prompts/catalog';
import { RevealGrid } from '@/components/motion/reveal-grid';
import { TypographicPoster } from '@/components/prompts/poster';
import { CampaignCardView, campaignDDay, resolveCampaignMediaAspect } from './card';
import { CampaignReelPreview } from './reel-preview';
import type { CampaignLabels } from './labels';

/**
 * Featured spotlight card for the #1 recruiting campaign.
 * Preserves native 16:9 widescreen or 4:5 portrait framing without overlaying pills on the video.
 */
function CampaignLeadCard({
  card,
  style,
  locale,
  labels,
  now,
}: {
  card: CampaignCard;
  style: PromptCard | null;
  locale: string;
  labels: CampaignLabels;
  now: Date | number;
}) {
  const title = localize(card.title, locale);
  const summary = localize(card.summary, locale);
  const recruiting = card.status === 'recruiting';
  const dDay = campaignDDay(card, now);
  const slotsLeft = Math.max(0, card.slots - card.slotsTaken);
  const { isLandscape, ratioClass, aspectRatio } = resolveCampaignMediaAspect(style);
  const closeDate = formatCampaignDateTime(card.applicationsCloseAt, locale);
  const mediaCol = isLandscape ? 'lg:col-span-7' : 'lg:col-span-5 lg:max-w-[400px]';
  const copyCol = isLandscape ? 'lg:col-span-5' : 'lg:col-span-7';
  const detailHref = campaignHref(locale, card.slug);

  return (
    <article
      data-campaign-card={card.slug}
      data-campaign-lead
      data-status={card.status}
      className="mt-6 grid items-center gap-8 lg:grid-cols-12 lg:gap-10"
    >
      <a
        href={detailHref}
        className={`block w-full overflow-hidden rounded-[16px] bg-[#F4F4F5] ${mediaCol}`}
        aria-label={title}
      >
        {style?.video ? (
          <CampaignReelPreview
            videoSrc={style.video.src}
            posterSrc={style.poster?.src ?? ''}
            title={title}
            ratio={aspectRatio}
            autoPlay
            className="rounded-[16px]"
          />
        ) : style?.poster ? (
          <div className={`w-full overflow-hidden ${ratioClass}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- public bucket object */}
            <img
              src={style.poster.src}
              alt={title}
              className="h-full w-full object-cover object-[50%_20%]"
            />
          </div>
        ) : (
          <TypographicPoster title={title} slug={card.slug} kicker={card.hostName} ratio={aspectRatio} />
        )}
      </a>

      <div className={`min-w-0 ${copyCol}`}>
        <p className="flex flex-wrap items-center gap-x-2 text-[13px] leading-[1.4] tabular-nums text-[#71717A]">
          <span
            data-status-chip={card.status}
            className={recruiting ? 'font-semibold text-[#CC1573]' : 'font-semibold text-[#09090B]'}
          >
            {labels.status[card.status]}
          </span>
          {dDay ? (
            <>
              <span aria-hidden="true">·</span>
              <span data-dday className="font-semibold text-[#09090B]">
                {dDay}
              </span>
            </>
          ) : null}
          <span aria-hidden="true">·</span>
          <span>{card.hostName}</span>
          <span aria-hidden="true">·</span>
          <span>{labels.hostKind[card.hostKind]}</span>
        </p>

        <h3 className="mt-2.5 text-[clamp(1.5rem,2.4vw,1.875rem)] leading-[1.22] font-semibold tracking-[-0.025em] text-[#09090B] [text-wrap:balance]">
          <a href={detailHref} className="transition-opacity duration-[160ms] hover:opacity-75">
            {title}
          </a>
        </h3>

        <p className="mt-3 max-w-[52ch] text-[15px] leading-[1.55] text-[#52525B]">{summary}</p>

        <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-[#09090B]/[0.08] pt-4 text-[13px] tabular-nums">
          <div>
            <dt className="text-[#71717A]">{labels.platform[card.platforms[0] ?? 'instagram'] ? card.platforms.map((p) => labels.platform[p]).join(' · ') : ''}</dt>
            <dd className="mt-1 font-medium text-[#09090B]">{labels.deliverable[card.deliverable]}</dd>
          </div>
          <div>
            <dt className="text-[#71717A]">{closeDate ? interpolate(labels.applyBy, { date: closeDate }) : '—'}</dt>
            <dd data-card-slots className="mt-1 font-semibold text-[#09090B]">
              {interpolate(labels.slotsLine, {
                left: String(slotsLeft),
                slots: String(card.slots),
              })}
            </dd>
          </div>
        </dl>

        <div className="mt-6">
          <a href={detailHref} className="audience-button-quiet text-[15px]">
            {recruiting && slotsLeft > 0 ? labels.applyCta : labels.seeStyle}
          </a>
        </div>
      </div>
    </article>
  );
}

/**
 * Campaign rail ordered by soonest application close.
 * When `id === 'recruiting'`, promotes the #1 campaign into a wide lead spotlight above remaining cards.
 */
export function CampaignRail({
  id,
  heading,
  lede,
  cards,
  styles,
  locale,
  labels,
  now,
  headerAction,
}: {
  id: string;
  heading: string;
  lede: string;
  cards: CampaignCard[];
  styles: Map<string, PromptCard>;
  locale: string;
  labels: CampaignLabels;
  now: Date | number;
  headerAction?: { href: string; label: string };
}) {
  if (cards.length === 0) return null;
  const lead = id === 'recruiting' ? cards[0] : null;
  const gridCards = lead ? cards.slice(1) : cards;

  return (
    <section data-campaign-rail={id} className="mt-12 first:mt-0 lg:mt-16">
      <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2 border-b border-[#09090B]/[0.08] pb-4">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 className="text-[clamp(1.5rem,2.4vw,1.875rem)] leading-[1.22] font-semibold tracking-[-0.025em] text-[#09090B]">
            {heading}
          </h2>
          <p className="text-[15px] text-[#52525B]">{lede}</p>
        </div>
        {headerAction ? (
          <a
            href={headerAction.href}
            data-my-campaigns
            className="text-[13px] font-semibold text-[#CC1573] underline-offset-4 hover:underline"
          >
            {headerAction.label}
          </a>
        ) : null}
      </div>

      {lead ? (
        <CampaignLeadCard
          card={lead}
          style={lead.styleSlug ? (styles.get(lead.styleSlug) ?? null) : null}
          locale={locale}
          labels={labels}
          now={now}
        />
      ) : null}

      {gridCards.length > 0 ? (
        <RevealGrid itemSelector="[data-campaign-item]" className="mt-8 grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {gridCards.map((card) => (
            <li key={card.slug} data-campaign-item className="flex">
              <CampaignCardView
                card={card}
                style={card.styleSlug ? (styles.get(card.styleSlug) ?? null) : null}
                locale={locale}
                labels={labels}
                now={now}
              />
            </li>
          ))}
        </RevealGrid>
      ) : null}
    </section>
  );
}

/**
 * Quiet borderless readiness surface shown when zero public campaigns are recruiting right now.
 */
export function CampaignsEmptyState({
  title,
  body,
  cta,
  href,
  secondaryHref,
  secondaryLabel,
}: {
  title: string;
  body: string;
  cta: string;
  href: string;
  secondaryHref?: string;
  secondaryLabel?: string;
}) {
  return (
    <section
      data-campaigns-empty
      className="flex flex-col justify-between gap-5 rounded-[16px] bg-[#F4F4F5] p-6 sm:flex-row sm:items-center sm:p-7"
    >
      <div className="max-w-xl">
        <h2 className="text-[15px] leading-[1.4] font-semibold tracking-[-0.015em] text-[#09090B]">
          {title.replace(/\n+/g, ' ')}
        </h2>
        <p className="mt-1.5 text-[15px] leading-[1.55] text-[#52525B]">{body}</p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-4">
        <a
          href={href}
          data-campaigns-empty-cta
          className="audience-button-quiet text-[15px]"
        >
          {cta}
        </a>
        {secondaryHref && secondaryLabel ? (
          <a
            href={secondaryHref}
            data-my-campaigns
            className="text-[13px] font-semibold text-[#CC1573] underline-offset-4 hover:underline"
          >
            {secondaryLabel}
          </a>
        ) : null}
      </div>
    </section>
  );
}

/** Architectural top-hairline step sequence shared between the listing and campaign detail pages. */
export function CampaignSteps({ heading, steps }: { heading: string; steps: string[] }) {
  const colsClass = steps.length === 4 ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-2 lg:grid-cols-5';
  return (
    <section data-campaign-steps className="mt-16 border-t border-[#09090B]/[0.08] pt-12 lg:mt-20 lg:pt-14">
      <h2 className="text-[clamp(1.5rem,2.4vw,1.875rem)] leading-[1.22] font-semibold tracking-[-0.025em] text-[#09090B]">
        {heading}
      </h2>
      <ol className={`mt-8 grid gap-x-6 gap-y-8 ${colsClass}`}>
        {steps.map((raw, index) => {
          const match = /\s[·—]\s/.exec(raw);
          const stepTitle = match ? raw.slice(0, match.index) : null;
          const rawBody = match ? raw.slice(match.index + match[0].length) : raw;
          const stepBody =
            stepTitle && rawBody.length > 0 ? rawBody.charAt(0).toUpperCase() + rawBody.slice(1) : rawBody;
          return (
            <li
              key={raw}
              className="flex flex-col border-t border-[#09090B]/15 pt-4"
            >
              <span className="text-[13px] font-semibold tabular-nums text-[#71717A]">
                {index + 1}
              </span>
              {stepTitle ? (
                <p className="mt-2 text-[15px] font-semibold tracking-[-0.015em] text-[#09090B]">
                  {stepTitle}
                </p>
              ) : null}
              <p className="mt-1.5 text-[15px] leading-[1.55] text-[#52525B]">
                {stepBody}
              </p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
