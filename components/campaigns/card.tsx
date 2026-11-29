import type { CampaignCard } from '@/lib/campaigns/catalog';
import { campaignHref } from '@/lib/campaigns/links';
import { interpolate, localize } from '@/lib/i18n/format';
import { formatCampaignDateTime } from '@/lib/campaigns/dates';
import type { PromptCard } from '@/lib/prompts/catalog';
import { TypographicPoster } from '@/components/prompts/poster';
import type { CampaignLabels } from './labels';

/**
 * Campaign card (`/{locale}/campaigns`, `/campaigns/open`, `/`).
 * Follows TWINGS v2 PersonalIdentity (`docs/design/IDENTITY.md`): crisp portrait media, monochrome ink,
 * zero price exposure on cards, and accessible soft-pink tint for recruiting badges.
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
  const closesIn = card.applicationsCloseAt
    ? Math.ceil((Date.parse(card.applicationsCloseAt) - new Date(now).getTime()) / 86_400_000)
    : null;
  const dDay =
    recruiting && closesIn !== null && closesIn >= 0
      ? closesIn === 0
        ? 'D-DAY'
        : `D-${closesIn}`
      : null;
  const slotsLeft = Math.max(0, card.slots - card.slotsTaken);

  return (
    <article
      data-campaign-card={card.slug}
      data-status={card.status}
      className="group relative flex h-full w-full flex-col overflow-hidden rounded-[20px] border border-[#09090B]/[0.08] bg-white transition-colors duration-[160ms] hover:border-[#09090B]/20"
    >
      <div className="relative overflow-hidden bg-[#F4F4F5]">
        <div className="aspect-[4/5] w-full overflow-hidden">
          {style?.poster ? (
            // eslint-disable-next-line @next/next/no-img-element -- public bucket object, no loader
            <img
              src={style.poster.src}
              alt={title}
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
              loading="lazy"
            />
          ) : (
            <TypographicPoster
              title={title}
              slug={card.slug}
              kicker={card.hostName}
              ratio="4 / 5"
            />
          )}
        </div>

        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
          <span
            data-status-chip={card.status}
            className={[
              'rounded-full px-3 py-1 text-xs font-semibold leading-none',
              recruiting
                ? 'bg-[#FFE0F1] text-[#09090B]'
                : 'bg-[#09090B]/75 text-white backdrop-blur-sm',
            ].join(' ')}
          >
            {labels.status[card.status]}
          </span>
          {dDay && (
            <span
              data-dday
              className="rounded-full bg-[#09090B]/75 px-2.5 py-1 text-xs font-medium leading-none tabular-nums text-white backdrop-blur-sm"
            >
              {dDay}
            </span>
          )}
        </div>

        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-end gap-1.5 bg-gradient-to-t from-black/55 via-black/15 to-transparent p-3 pt-8">
          <span className="rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-semibold leading-none text-[#09090B]">
            {card.hostName}
          </span>
          <span className="rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-medium leading-none text-white backdrop-blur-sm">
            {labels.hostKind[card.hostKind]}
          </span>
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-2.5 p-5">
        <p className="text-xs font-medium text-[#71717A]">
          {card.platforms.map((p) => labels.platform[p]).join(' · ')} ·{' '}
          {labels.deliverable[card.deliverable]}
        </p>
        <h3 className="audience-subheading text-lg text-[#09090B]">
          <a
            href={campaignHref(locale, card.slug)}
            className="after:absolute after:inset-0 after:content-['']"
          >
            {title}
          </a>
        </h3>
        <p className="line-clamp-2 text-sm leading-relaxed text-[#52525B]">{summary}</p>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[#09090B]/[0.06] pt-3 text-xs tabular-nums text-[#52525B]">
          <span data-card-slots className="font-medium text-[#09090B]">
            {interpolate(labels.slotsLine, {
              left: String(slotsLeft),
              slots: String(card.slots),
            })}
          </span>
          {card.applicationsCloseAt && recruiting && (
            <span>
              {interpolate(labels.applyBy, {
                date: formatCampaignDateTime(card.applicationsCloseAt, locale) ?? '',
              })}
            </span>
          )}
        </div>
      </div>
    </article>
  );
}
