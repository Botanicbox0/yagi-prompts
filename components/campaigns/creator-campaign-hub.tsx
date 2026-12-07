import type { Locale } from '@/lib/i18n/config';
import { OPEN_CAMPAIGNS_PATH, SOCIAL_PATH } from '@/lib/influencers/rules';
import { templateHref } from '@/lib/prompts/links';
import { campaignHubEn, campaignHubKo, type CampaignHubCopy } from '@/messages/campaign-hub';
import { CampaignReelPreview } from './reel-preview';

export interface CreatorCampaignHubProps {
  locale: Locale;
  copy?: CampaignHubCopy;
  influencersReady?: boolean;
}

const EXAMPLE_CAMPAIGN_TEMPLATE_SLUG = 'sakuranbo-pixel-cherry-cube';
const EXAMPLE_CAMPAIGN_MEDIA = {
  videoSrc: '/reel/campaigns/sakuranbo-yunseol.mp4',
  posterSrc: '/reel/campaigns/sakuranbo-yunseol.jpg',
};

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
    videoSrc: '/reel/campaigns/retro-phone-01.mp4',
    posterSrc: '/reel/campaigns/retro-phone-01.jpg',
  },
] as const;

/**
 * Sample TWINGS promotion campaign stage (`사쿠란보 픽셀 체리 큐브` · `@yunseolfromseoul`) shown
 * when no live public campaign is recruiting, keeping honest `sample` labeling and true 16:9 ratio.
 */
export function CampaignHeroShowcase({
  locale = 'ko',
  copy,
}: {
  locale?: Locale;
  copy: CampaignHubCopy;
}) {
  const ex = copy.exampleCampaign;
  return (
    <article
      data-campaign-hero-media
      data-campaign-example="sakuranbo-yunseol"
      className="mt-8 grid items-center gap-8 lg:grid-cols-12 lg:gap-10"
    >
      <div className="lg:col-span-7">
        <CampaignReelPreview
          videoSrc={EXAMPLE_CAMPAIGN_MEDIA.videoSrc}
          posterSrc={EXAMPLE_CAMPAIGN_MEDIA.posterSrc}
          title={ex.title}
          ratio="16 / 9"
          autoPlay
          objectPosition="50% 25%"
          className="rounded-[16px]"
        />
      </div>

      <div className="min-w-0 lg:col-span-5">
        <p className="text-[13px] font-semibold text-[#CC1573]">{ex.label}</p>
        <h3 className="mt-2.5 text-[clamp(1.5rem,2.4vw,1.875rem)] leading-[1.22] font-semibold tracking-[-0.025em] text-[#09090B] [text-wrap:balance]">
          {ex.title}
        </h3>
        <p className="mt-3 max-w-[50ch] text-[15px] leading-[1.55] text-[#52525B]">
          {ex.summary}
        </p>

        <div className="mt-5 space-y-1.5 border-t border-[#09090B]/[0.08] pt-4 text-[13px] tabular-nums text-[#52525B]">
          <p className="font-medium text-[#09090B]">{ex.creatorLine}</p>
          <p>{ex.requirementsLine}</p>
        </div>

        <div className="mt-6">
          <a
            href={templateHref(locale, EXAMPLE_CAMPAIGN_TEMPLATE_SLUG)}
            className="audience-button-quiet text-[15px]"
          >
            {ex.cta}
          </a>
        </div>
      </div>
    </article>
  );
}

/**
 * Campaign guide below the active/sample stage:
 * 1) 3 pure 4:5 portrait format tiles (zero card-in-card borders, zero overlay chips)
 * 2) 2 architectural hairline participation tracks (`open` vs `influencer`/`invited`)
 */
export function CreatorCampaignHub({
  locale,
  copy: providedCopy,
  influencersReady = false,
}: CreatorCampaignHubProps) {
  const copy = providedCopy ?? (locale === 'en' ? campaignHubEn : campaignHubKo);

  return (
    <div data-creator-campaign-hub className="mt-16 space-y-16 lg:mt-20 lg:space-y-20">
      {/* 1. Pure 4:5 Portrait Format Examples */}
      <section
        data-campaign-format-preview
        aria-labelledby="campaign-formats-heading"
        className="border-t border-[#09090B]/[0.08] pt-12 lg:pt-14"
      >
        <div className="max-w-2xl">
          <h2
            id="campaign-formats-heading"
            className="text-[clamp(1.5rem,2.4vw,1.875rem)] leading-[1.22] font-semibold tracking-[-0.025em] text-[#09090B]"
          >
            {copy.formatsHeading}
          </h2>
          <p className="mt-2.5 max-w-[58ch] text-[15px] leading-[1.55] text-[#52525B]">
            {copy.formatsSubcopy}
          </p>
        </div>

        <div className="mt-8 grid gap-x-5 gap-y-8 sm:grid-cols-3">
          {FORMAT_EXAMPLES.map((item) => {
            const detail = copy.formats[item.key];
            return (
              <figure
                key={item.key}
                data-campaign-format-card={item.key}
                className="flex flex-col"
              >
                <CampaignReelPreview
                  videoSrc={item.videoSrc}
                  posterSrc={item.posterSrc}
                  title={detail.title}
                  ratio="4 / 5"
                  autoPlay={false}
                />
                <figcaption className="pt-3.5">
                  <h3 className="text-[15px] leading-[1.4] font-semibold tracking-[-0.015em] text-[#09090B]">
                    {detail.title}
                  </h3>
                  <p className="mt-1 text-[15px] leading-[1.55] text-[#52525B]">
                    {detail.line}
                  </p>
                </figcaption>
              </figure>
            );
          })}
        </div>
      </section>

      {/* 2. Two Participation Tracks (Hairline Editorial Split, Zero Box Cages / Dead Buttons) */}
      <section
        data-campaign-tracks
        aria-labelledby="campaign-tracks-heading"
        className="border-t border-[#09090B]/[0.08] pt-12 lg:pt-14"
      >
        <div className="max-w-2xl">
          <h2
            id="campaign-tracks-heading"
            className="text-[clamp(1.5rem,2.4vw,1.875rem)] leading-[1.22] font-semibold tracking-[-0.025em] text-[#09090B]"
          >
            {copy.tracksHeading}
          </h2>
          <p className="mt-2.5 max-w-[56ch] text-[15px] leading-[1.55] text-[#52525B]">
            {copy.tracksSubcopy}
          </p>
        </div>

        <div className="mt-8 grid gap-x-10 gap-y-10 lg:grid-cols-2">
          <article
            data-campaign-track="open"
            className="flex flex-col justify-between border-t border-[#09090B]/15 pt-6"
          >
            <div>
              <p className="text-[13px] font-medium tabular-nums text-[#71717A]">
                {copy.tracks.open.meta}
              </p>
              <h3 className="mt-2 text-[15px] leading-[1.4] font-semibold tracking-[-0.015em] text-[#09090B]">
                {copy.tracks.open.title}
              </h3>
              <p className="mt-2 max-w-[54ch] text-[15px] leading-[1.55] text-[#52525B]">
                {copy.tracks.open.body}
              </p>
              <ul className="mt-4 space-y-1.5 text-[15px] leading-[1.55] text-[#09090B]">
                <li className="flex items-start gap-2.5">
                  <span aria-hidden="true" className="mt-[9px] size-1.5 shrink-0 rounded-full bg-[#09090B]" />
                  <span>{copy.tracks.open.point1}</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span aria-hidden="true" className="mt-[9px] size-1.5 shrink-0 rounded-full bg-[#09090B]" />
                  <span>{copy.tracks.open.point2}</span>
                </li>
              </ul>
            </div>
            <div className="mt-6">
              <a
                href="/identity/selfie"
                className="audience-button-quiet text-[15px]"
              >
                {copy.tracks.open.cta}
              </a>
            </div>
          </article>

          <article
            data-campaign-track="influencer"
            className="flex flex-col justify-between border-t border-[#09090B]/15 pt-6"
          >
            <div>
              <p className="flex flex-wrap items-center gap-x-2 text-[13px] font-medium tabular-nums text-[#71717A]">
                <span>{copy.tracks.influencer.meta}</span>
                {!influencersReady ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span data-influencer-soon className="font-semibold text-[#CC1573]">
                      {copy.tracks.influencer.soonBadge}
                    </span>
                  </>
                ) : null}
              </p>
              <h3 className="mt-2 text-[15px] leading-[1.4] font-semibold tracking-[-0.015em] text-[#09090B]">
                {copy.tracks.influencer.title}
              </h3>
              <p className="mt-2 max-w-[54ch] text-[15px] leading-[1.55] text-[#52525B]">
                {copy.tracks.influencer.body}
              </p>
              <ul className="mt-4 space-y-1.5 text-[15px] leading-[1.55] text-[#09090B]">
                <li className="flex items-start gap-2.5">
                  <span aria-hidden="true" className="mt-[9px] size-1.5 shrink-0 rounded-full bg-[#09090B]" />
                  <span>{copy.tracks.influencer.point1}</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span aria-hidden="true" className="mt-[9px] size-1.5 shrink-0 rounded-full bg-[#09090B]" />
                  <span>{copy.tracks.influencer.point2}</span>
                </li>
              </ul>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-4">
              {influencersReady ? (
                <a
                  href={SOCIAL_PATH}
                  data-social-connect-cta
                  className="audience-button-quiet text-[15px]"
                >
                  {copy.tracks.influencer.cta}
                </a>
              ) : (
                <a
                  href={OPEN_CAMPAIGNS_PATH}
                  className="audience-button-quiet text-[15px]"
                >
                  {copy.tracks.influencer.secondaryCta}
                </a>
              )}
              {!influencersReady ? (
                <span data-social-coming-soon className="text-[13px] font-medium text-[#71717A]">
                  {copy.tracks.influencer.comingSoonNote}
                </span>
              ) : (
                <a
                  href={OPEN_CAMPAIGNS_PATH}
                  className="text-[13px] font-semibold text-[#CC1573] underline-offset-4 hover:underline"
                >
                  {copy.tracks.influencer.secondaryCta}
                </a>
              )}
            </div>
          </article>
        </div>

        <p className="mt-8 text-[13px] tabular-nums text-[#71717A]">{copy.proofFootnote}</p>
      </section>
    </div>
  );
}
