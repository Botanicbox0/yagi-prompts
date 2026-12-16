import type { Dictionary } from '@/lib/i18n/dictionaries';
import type { Locale } from '@/lib/i18n/config';
import type { PromptCard } from '@/lib/prompts/catalog';
import { templateHref, templatesHref } from '@/lib/prompts/links';
import { brandsHref, campaignsHref } from '@/lib/campaigns/links';
import { storefrontOpen } from '@/lib/auth/purchase-gate';
import type { EvidencePair } from '@/lib/content/slots';
import { CreatorPreview } from './creator-preview';
import { HeroEvidence } from './hero-evidence';
import { CreatorHeroStage, type HeroStageScene } from './creator-hero-stage';
import { TypographicPoster } from '@/components/prompts/poster';
import { CreatorAvailabilityNotice } from '@/components/twings/subscription-public-notices';

/**
 * Promoted from TWINGS LOOM `twings-header-hero` (Variant A · Magnific Obsidian Stage, 2026-12-16):
 * Full-bleed dark editorial hero stage with single-line headline, refined brand-collaboration subcopy,
 * selfie → scene proof (`<HeroEvidence>`), one primary `#FF58AE` CTA (`data-hero-video`), and the
 * right-hand interactive capability rail that live-swaps official `@yunseolfromseoul` films.
 */
export function CreatorHero({
  dict,
  locale,
  featured,
  evidence = null,
}: {
  dict: Dictionary;
  locale: Locale;
  featured?: PromptCard;
  evidence?: EvidencePair | null;
}) {
  const t = dict.creatorJourney;
  const isKo = locale === 'ko';
  const featuredTitle = featured && (isKo ? featured.titleKo || featured.title : featured.title);
  const featuredHref = featured ? templateHref(locale, featured.slug) : undefined;
  const measured = [featured?.video, featured?.poster].find(
    (media) => media?.w && media?.h && media.w > 0 && media.h > 0,
  );
  // Generation's aspectDefault is not the uploaded example's framing. Unknown media keeps 16:9.
  const ratio = measured ? `${measured.w} / ${measured.h}` : '16 / 9';
  const [ratioWidth, ratioHeight] = ratio.split('/').map(Number);
  const portrait = (ratioWidth ?? 16) < (ratioHeight ?? 9);
  const videoCatalogHref = templatesHref(locale, 'video');
  const campaignHubHref = campaignsHref(locale);

  const scenes: HeroStageScene[] = [
    {
      id: 'runway',
      capability: isKo ? '트렌드 릴스 주인공 되기' : 'Star in trend reels',
      tag: isKo ? '트렌드 릴스 · 9:16' : 'Trend Reel · 9:16',
      title: isKo ? '나이트 패션쇼 셀럽 등장' : 'Night Fashion Show Arrival',
      video: '/reel/brands/house-runway-1080p.mp4',
      poster: '/reel/brands/house-runway-1080p.jpg',
      href: templateHref(locale, 'fashion-show-arrival'),
    },
    {
      id: 'music',
      capability: isKo ? '음원 홍보 숏폼 만들기' : 'Join music promo shorts',
      tag: isKo ? '음악 홍보 캠페인 · 16:9' : 'Music Promotion · 16:9',
      title: isKo ? '사쿠란보 음악 홍보 캠페인' : 'Sakuranbo Music Promo',
      video: '/reel/campaigns/sakuranbo-yunseol.mp4',
      poster: '/reel/campaigns/sakuranbo-yunseol.jpg',
      href: templateHref(locale, 'sakuranbo-pixel-cherry-cube'),
    },
    {
      id: 'beauty',
      capability: isKo ? '브랜드 캠페인 협업하기' : 'Collaborate with brands',
      tag: isKo ? '브랜드 뷰티 필름 · 16:9' : 'Brand Beauty Film · 16:9',
      title: isKo ? '로즈 글로우 뷰티 캠페인' : 'Rose Glow Beauty Film',
      video: '/reel/campaigns/beauty-rose.mp4',
      poster: '/reel/campaigns/beauty-rose.jpg',
      href: campaignHubHref,
    },
    {
      id: 'studio',
      capability: isKo ? 'Twing Studio에서 직접 연출' : 'Direct in Twing Studio',
      tag: isKo ? '에디토리얼 필름 · 9:16' : 'Editorial Film · 9:16',
      title: isKo ? '레드 런웨이 퍼 룩북' : 'Red Runway Fur Lookbook',
      video: '/reel/landing/v7/film-runway.mp4',
      poster: '/reel/landing/v7/film-runway.jpg',
      href: `/${locale}/direct`,
    },
  ];

  const proofItems = isKo
    ? ['글로벌 AI 플랫폼 협업 검증', '캠페인 영상 9편', '누적 200만 뷰+', '파생 오가닉 콘텐츠 300건+']
    : ['Verified with global AI platform', '9 campaign films', '2M+ cumulative views', '300+ derived organic posts'];

  return (
    <section
      data-section
      data-theme="dark"
      data-creator-hero
      data-hero-has-evidence={evidence === null ? undefined : ''}
      className="section relative isolate"
    >
      <CreatorHeroStage
        locale={locale}
        scenes={scenes}
        proofItems={proofItems}
        featuredPreview={
          featured && featuredTitle && featuredHref ? (
            <article
              data-featured-template={featured.slug}
              data-media-host
              className="overflow-hidden rounded-2xl border border-white/[0.12] bg-[#101013]/85 p-3 backdrop-blur-md"
            >
              <div className="flex items-center justify-between gap-2 pb-2 text-[11px]">
                <span className="font-semibold text-[#A1A1AA]">
                  {isKo ? '추천 포맷 바로 보기' : 'Featured format'}
                </span>
                <a
                  href={featuredHref}
                  className="truncate font-semibold text-white hover:underline"
                >
                  {featuredTitle} ↗
                </a>
              </div>
              <div className={portrait ? 'mx-auto max-w-[168px]' : 'w-full max-w-[320px]'}>
                <CreatorPreview
                  poster={featured.poster}
                  video={featured.video}
                  title={featuredTitle}
                  href={featuredHref}
                  ratio={ratio}
                  labels={{ play: t.playPreview, pause: t.pausePreview }}
                  fallback={<TypographicPoster title={featuredTitle} slug={featured.slug} kicker="" ratio={ratio} />}
                />
              </div>
            </article>
          ) : undefined
        }
      >
        <h1 className="text-[clamp(2rem,4.1vw,3.75rem)] leading-[1.06] font-bold tracking-[-0.04em] text-white break-keep md:whitespace-nowrap">
          {t.title}
        </h1>
        <p
          data-service-definition
          className="mt-4 max-w-xl text-sm leading-relaxed text-[#D4D4D8] break-keep sm:text-[15px]"
        >
          {t.body}
        </p>

        <HeroEvidence pair={evidence} copy={t} theme="dark" />

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <a
            href={videoCatalogHref}
            data-hero-video
            className="inline-flex min-h-11 items-center rounded-full bg-[#FF58AE] px-6 text-sm font-bold text-[#09090B] transition-colors hover:bg-[#FF389F]"
          >
            {t.browse} ↗
          </a>
          <a
            href={campaignHubHref}
            className="inline-flex min-h-11 items-center rounded-full border border-white/[0.2] bg-white/[0.06] px-5 text-sm font-semibold text-white backdrop-blur-sm transition-colors hover:border-white/45"
          >
            {t.campaignCta}
          </a>
          <a
            href="#how-it-works"
            className="inline-flex min-h-11 items-center px-2 text-xs font-medium text-[#D4D4D8] underline underline-offset-4 hover:text-white"
          >
            {t.how}
          </a>
        </div>

        <p data-creator-availability className="mt-4 max-w-md text-xs leading-relaxed text-[#A1A1AA]">
          <CreatorAvailabilityNotice
            copy={{
              ready: t.ready,
              preparing: t.preparing,
              subscriptionReady: t.subscriptionReady,
              subscriptionPaused: t.subscriptionPaused,
            }}
            oneTimeAvailable={storefrontOpen()}
          />
        </p>
      </CreatorHeroStage>
    </section>
  );
}

export function CreatorHowItWorks({ dict }: { dict: Dictionary }) {
  const t = dict.creatorJourney;
  const steps = [[t.step1Title,t.step1Body],[t.step2Title,t.step2Body],[t.step3Title,t.step3Body]];
  return <section id="how-it-works" data-section data-theme="light" data-creator-journey className="section scroll-mt-24 border-y border-hairline">
    <div className="audience-shell py-16 lg:py-24">
      <p className="audience-eyebrow">{t.how}</p>
      <h2 className="audience-heading mt-4 max-w-2xl">{t.stepsHeading}</h2>
      {/* Step numbers are spec labels, the one place mono belongs (docs/design/IDENTITY.md §3). */}
      <ol className="mt-10 grid gap-8 md:grid-cols-3">{steps.map(([title,body],index) => <li key={title} className="border-t border-hairline pt-5"><span className="font-mono text-xs tabular-nums text-muted">0{index+1}</span><h3 className="audience-subheading mt-4 text-xl">{title}</h3><p className="mt-3 text-sm leading-relaxed opacity-65">{body}</p></li>)}</ol>
    </div>
  </section>;
}

/** A white card on the canvas, like the brand side's blocks; the page keeps one blue button, so the door is quiet. */
export function CreatorCampaignDoor({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  const t = dict.creatorJourney;
  return <section data-section data-theme="light" data-creator-campaign-door className="section">
    <div className="audience-shell py-12 lg:py-16">
      <div className="flex flex-wrap items-end justify-between gap-8 rounded-3xl border border-hairline bg-white p-8 lg:p-12">
        <div className="max-w-2xl"><p className="audience-eyebrow">{dict.nav.campaigns}</p><h2 className="audience-heading mt-4">{t.campaignHeading}</h2><p className="mt-5 text-sm leading-relaxed opacity-65">{t.campaignBody}</p></div>
        <a href={campaignsHref(locale)} className="audience-button-quiet">{t.campaignCta} ↗</a>
      </div>
    </div>
  </section>;
}

export function BrandDoor({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  return <aside data-brand-door className="audience-shell my-16 grid gap-6 border-t border-hairline pt-8 sm:grid-cols-[1fr_auto] sm:items-center"><div><h2 className="audience-subheading text-lg">{dict.audience.brandDoor}</h2><p className="mt-2 max-w-xl text-sm opacity-60">{dict.audience.brandDoorBody}</p></div><a href={brandsHref(locale)} className="text-sm font-medium underline underline-offset-4">{dict.audience.brandDoorCta} ↗</a></aside>;
}
