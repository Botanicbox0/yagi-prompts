import type { Locale } from '@/lib/i18n/config';
import type { PromptCard } from '@/lib/prompts/catalog';
import { campaignHubEn, campaignHubKo, type CampaignHubCopy } from '@/messages/campaign-hub';
import { CampaignReelPreview } from './reel-preview';

export interface CreatorCampaignHubProps {
  locale: Locale;
  copy?: CampaignHubCopy;
  featuredFormats?: readonly PromptCard[];
  myCampaignsHref: string;
  directVideoHref?: string;
}

const HERO_REELS = [
  {
    key: 'lookbook' as const,
    videoSrc: '/reel/brands/house-runway-1080p.mp4',
    posterSrc: '/reel/brands/house-runway-1080p.jpg',
    offsetClass: 'mt-0',
  },
  {
    key: 'editorial' as const,
    videoSrc: '/reel/brands/studio-editorial-blue-1080p.mp4',
    posterSrc: '/reel/brands/studio-editorial-blue-1080p.jpg',
    offsetClass: 'sm:mt-6',
  },
  {
    key: 'trend' as const,
    videoSrc: '/reel/campaigns/retro-phone-01.mp4',
    posterSrc: '/reel/campaigns/retro-phone-01.jpg',
    offsetClass: 'mt-0',
  },
] as const;

const FORMAT_EXAMPLES = [
  {
    key: 'fashion' as const,
    videoSrc: '/reel/landing/v7/film-runway.mp4',
    posterSrc: '/reel/landing/v7/film-runway.jpg',
  },
  {
    key: 'beauty' as const,
    videoSrc: '/reel/landing/entry-zip.mp4',
    posterSrc: '/reel/landing/entry-zip.jpg',
  },
  {
    key: 'trend' as const,
    videoSrc: '/reel/campaigns/retro-phone-02.mp4',
    posterSrc: '/reel/campaigns/retro-phone-02.jpg',
  },
] as const;

/** Real 9:16 triptych shown beside the hero headline on `/{locale}/campaigns`. */
export function CampaignHeroShowcase({ copy }: { copy: CampaignHubCopy }) {
  return (
    <div
      data-campaign-hero-media
      className="grid grid-cols-3 items-start gap-2.5 sm:gap-3.5"
    >
      {HERO_REELS.map((item) => {
        const meta = copy.heroReels[item.key];
        return (
          <div key={item.key} className={item.offsetClass}>
            <CampaignReelPreview
              videoSrc={item.videoSrc}
              posterSrc={item.posterSrc}
              title={meta.title}
              badge={meta.badge}
              ratio="9 / 16"
            />
          </div>
        );
      })}
    </div>
  );
}

/**
 * Campaign explanation block below the live listing:
 * 1) 3 real 9:16 brand format examples (zero fake simulator)
 * 2) 2 truthful participation tracks aligned with `campaigns.audience` (`public` vs `influencer`/`invited`)
 */
export function CreatorCampaignHub({
  locale,
  copy: providedCopy,
}: CreatorCampaignHubProps) {
  const copy = providedCopy ?? (locale === 'en' ? campaignHubEn : campaignHubKo);

  return (
    <div data-creator-campaign-hub className="mt-16 space-y-16 lg:mt-20 lg:space-y-20">
      {/* 1. Real 9:16 Brand Format Showcase */}
      <section
        data-campaign-format-preview
        aria-labelledby="campaign-formats-heading"
        className="border-t border-[#09090B]/[0.08] pt-12 lg:pt-14"
      >
        <div className="max-w-2xl">
          <p className="audience-eyebrow text-[#52525B]">{copy.formatsEyebrow}</p>
          <h2
            id="campaign-formats-heading"
            className="audience-heading mt-3 text-[#09090B]"
          >
            {copy.formatsHeading}
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-[#52525B] sm:text-base">
            {copy.formatsSubcopy}
          </p>
        </div>

        <div className="mt-8 grid gap-5 sm:grid-cols-3">
          {FORMAT_EXAMPLES.map((item) => {
            const detail = copy.formats[item.key];
            return (
              <article
                key={item.key}
                data-campaign-format-card={item.key}
                className="flex flex-col overflow-hidden rounded-[20px] border border-[#09090B]/[0.08] bg-white p-3.5"
              >
                <CampaignReelPreview
                  videoSrc={item.videoSrc}
                  posterSrc={item.posterSrc}
                  title={detail.title}
                  badge={detail.tag}
                  ratio="4 / 5"
                />
                <div className="px-1.5 pt-4 pb-1.5">
                  <h3 className="audience-subheading text-base text-[#09090B] sm:text-lg">
                    {detail.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#52525B]">
                    {detail.line}
                  </p>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* 2. Two Truthful Audience Tracks (mirrored with brand.twings.app & DB audience) */}
      <section
        data-campaign-tracks
        aria-labelledby="campaign-tracks-heading"
        className="border-t border-[#09090B]/[0.08] pt-12 lg:pt-14"
      >
        <div className="max-w-2xl">
          <p className="audience-eyebrow text-[#52525B]">{copy.tracksEyebrow}</p>
          <h2
            id="campaign-tracks-heading"
            className="audience-heading mt-3 text-[#09090B]"
          >
            {copy.tracksHeading}
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-[#52525B] sm:text-base">
            {copy.tracksSubcopy}
          </p>
        </div>

        <div className="mt-8 grid gap-5 lg:grid-cols-2">
          <article
            data-campaign-track="open"
            className="flex flex-col justify-between rounded-[20px] border border-[#09090B]/[0.08] bg-[#F4F4F5] p-6 sm:p-8"
          >
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#09090B]">
                  {copy.tracks.open.badge}
                </span>
                <span className="text-xs font-medium text-[#52525B]">
                  {copy.tracks.open.limit}
                </span>
              </div>
              <h3 className="audience-subheading mt-5 text-xl text-[#09090B] sm:text-2xl">
                {copy.tracks.open.title}
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-[#52525B]">
                {copy.tracks.open.body}
              </p>
              <ul className="mt-5 space-y-2 border-t border-[#09090B]/[0.08] pt-4 text-sm text-[#09090B]">
                <li className="flex items-start gap-2.5">
                  <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-[#09090B]" />
                  <span>{copy.tracks.open.point1}</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-[#09090B]" />
                  <span>{copy.tracks.open.point2}</span>
                </li>
              </ul>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <a
                href="/identity/selfie"
                className="audience-button-quiet text-sm"
              >
                {copy.tracks.open.cta}
              </a>
            </div>
          </article>

          <article
            data-campaign-track="influencer"
            className="flex flex-col justify-between rounded-[20px] border border-[#09090B]/[0.08] bg-white p-6 sm:p-8"
          >
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full bg-[#F4F4F5] px-3 py-1 text-xs font-semibold text-[#09090B]">
                  {copy.tracks.influencer.badge}
                </span>
                <span className="text-xs font-medium text-[#52525B]">
                  {copy.tracks.influencer.limit}
                </span>
              </div>
              <h3 className="audience-subheading mt-5 text-xl text-[#09090B] sm:text-2xl">
                {copy.tracks.influencer.title}
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-[#52525B]">
                {copy.tracks.influencer.body}
              </p>
              <ul className="mt-5 space-y-2 border-t border-[#09090B]/[0.08] pt-4 text-sm text-[#09090B]">
                <li className="flex items-start gap-2.5">
                  <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-[#09090B]" />
                  <span>{copy.tracks.influencer.point1}</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-[#09090B]" />
                  <span>{copy.tracks.influencer.point2}</span>
                </li>
              </ul>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <a
                href="/identity/social"
                className="audience-button-quiet text-sm"
              >
                {copy.tracks.influencer.cta}
              </a>
              <a
                href="/campaigns/open"
                className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-[#09090B] underline underline-offset-4 transition-opacity hover:opacity-70"
              >
                {copy.tracks.influencer.secondaryCta}
              </a>
            </div>
          </article>
        </div>

        <p className="mt-6 text-xs text-[#71717A]">{copy.proofFootnote}</p>
      </section>
    </div>
  );
}
