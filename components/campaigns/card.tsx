import type { CampaignCard } from '@/lib/campaigns/catalog';
import { campaignHref } from '@/lib/campaigns/links';
import { interpolate, localize } from '@/lib/i18n/format';
import { formatCampaignDateTime } from '@/lib/campaigns/dates';
import type { PromptCard } from '@/lib/prompts/catalog';
import { TypographicPoster } from '@/components/prompts/poster';
import type { CampaignLabels } from './labels';

export function resolveCampaignMediaAspect(style: PromptCard | null): {
  isLandscape: boolean;
  ratioClass: string;
  aspectRatio: string;
} {
  const dims =
    style?.poster?.w && style.poster.h
      ? { w: style.poster.w, h: style.poster.h }
      : style?.video?.w && style.video.h
        ? { w: style.video.w, h: style.video.h }
        : null;
  const isLandscape = dims ? dims.w > dims.h : false;
  if (isLandscape && dims) {
    return { isLandscape: true, ratioClass: 'aspect-video', aspectRatio: `${dims.w} / ${dims.h}` };
  }
  return { isLandscape: false, ratioClass: 'aspect-[4/5]', aspectRatio: '4 / 5' };
}

export function campaignDDay(card: CampaignCard, now: Date | number): string | null {
  if (card.status !== 'recruiting' || !card.applicationsCloseAt) return null;
  const closesIn = Math.ceil((Date.parse(card.applicationsCloseAt) - new Date(now).getTime()) / 86_400_000);
  if (closesIn < 0) return null;
  return closesIn === 0 ? 'D-DAY' : `D-${closesIn}`;
}

/**
 * Campaign card (`/{locale}/campaigns`, `/campaigns/open`).
 * Pure media frame (zero floating badge clutter over portraits/scenes), native landscape/portrait
 * proportion, and clean 3-tier typographic hierarchy underneath.
 */
export function CampaignCardView({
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
  const { ratioClass } = resolveCampaignMediaAspect(style);

  return (
    <article
      data-campaign-card={card.slug}
      data-status={card.status}
      className="group relative flex h-full w-full flex-col"
    >
      <div className={`relative w-full overflow-hidden rounded-[12px] bg-[#F4F4F5] ${ratioClass}`}>
        {style?.poster ? (
          // eslint-disable-next-line @next/next/no-img-element -- public bucket object, no loader
          <img
            src={style.poster.src}
            alt={title}
            className="h-full w-full object-cover object-[50%_20%] transition-transform duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.02] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
            loading="lazy"
          />
        ) : (
          <TypographicPoster
            title={title}
            slug={card.slug}
            kicker={card.hostName}
            ratio={ratioClass === 'aspect-video' ? '16 / 9' : '4 / 5'}
          />
        )}
      </div>

      <div className="flex flex-1 flex-col pt-3.5">
        <p className="flex flex-wrap items-center gap-x-1.5 text-[13px] leading-[1.4] tabular-nums text-[#71717A]">
          <span
            data-status-chip={card.status}
            className={recruiting ? 'font-semibold text-[#CC1573]' : 'font-semibold text-[#09090B]'}
          >
            {labels.status[card.status]}
          </span>
          {dDay ? (
            <>
              <span aria-hidden="true">·</span>
              <span data-dday className="font-medium text-[#09090B]">
                {dDay}
              </span>
            </>
          ) : null}
          <span aria-hidden="true">·</span>
          <span>{card.hostName}</span>
          <span aria-hidden="true">·</span>
          <span>{labels.hostKind[card.hostKind]}</span>
        </p>

        <h3 className="mt-1.5 text-[15px] leading-[1.4] font-semibold tracking-[-0.015em] text-[#09090B]">
          <a
            href={campaignHref(locale, card.slug)}
            className="after:absolute after:inset-0 after:content-['']"
          >
            {title}
          </a>
        </h3>

        <p className="mt-1 line-clamp-2 text-[15px] leading-[1.55] text-[#52525B]">{summary}</p>

        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[#09090B]/[0.08] pt-3 text-[13px] tabular-nums text-[#52525B]">
          <span data-card-slots className="font-medium text-[#09090B]">
            {interpolate(labels.slotsLine, {
              left: String(slotsLeft),
              slots: String(card.slots),
            })}
          </span>
          <span>
            {card.applicationsCloseAt && recruiting
              ? interpolate(labels.applyBy, {
                  date: formatCampaignDateTime(card.applicationsCloseAt, locale) ?? '',
                })
              : `${card.platforms.map((p) => labels.platform[p]).join(' · ')} · ${labels.deliverable[card.deliverable]}`}
          </span>
        </div>
      </div>
    </article>
  );
}
