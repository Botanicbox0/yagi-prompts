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

export function CreatorHowItWorks({ dict, locale = 'ko' }: { dict: Dictionary; locale?: Locale }) {
  const t = dict.creatorJourney;
  const isKo = locale === 'ko';
  const steps = [
    {
      num: '01',
      title: t.step1Title,
      body: t.step1Body,
      poster: '/reel/brands/house-runway-1080p.jpg',
      video: '/reel/brands/house-runway-1080p.mp4',
    },
    {
      num: '02',
      title: t.step2Title,
      body: t.step2Body,
      poster: '/reel/campaigns/sakuranbo-yunseol.jpg',
      video: '/reel/campaigns/sakuranbo-yunseol.mp4',
    },
    {
      num: '03',
      title: t.step3Title,
      body: t.step3Body,
      poster: '/reel/campaigns/beauty-rose.jpg',
      video: '/reel/campaigns/beauty-rose.mp4',
    },
  ];
  return (
    <section
      id="how-it-works"
      data-section
      data-theme="light"
      data-creator-journey
      className="section scroll-mt-24 border-t border-[#09090B]/[0.08]"
    >
      <div className="audience-shell py-12 lg:py-16">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#63636B]">{t.how}</p>
            <h2 className="audience-heading mt-2 max-w-2xl break-keep text-[#09090B]">
              {isKo ? '사진 한 장에서 영상 완성까지' : t.stepsHeading}
            </h2>
          </div>
        </div>

        {/* Desktop A: Compact 3-Step Hairline Bar */}
        <ol className="mt-7 hidden gap-8 border-t border-[#09090B]/[0.08] pt-6 md:grid md:grid-cols-3">
          {steps.map((step) => (
            <li key={step.num} className="space-y-1.5">
              <span className="font-mono text-xs font-bold text-[#63636B] tabular-nums">{step.num}</span>
              <h3 className="text-base font-bold tracking-[-0.015em] break-keep text-[#09090B]">
                {step.title}
              </h3>
              <p className="text-sm leading-relaxed break-keep text-[#52525B]">{step.body}</p>
            </li>
          ))}
        </ol>

        {/* Mobile B: Ultra-Clean Visual 3-Film Strip (No Heavy Text Boxes) */}
        <div className="mt-6 grid gap-5 md:hidden">
          {steps.map((step) => (
            <article key={step.num} className="space-y-2.5">
              <div className="aspect-[16/10] overflow-hidden rounded-2xl bg-[#101013]">
                <video
                  src={step.video}
                  poster={step.poster}
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  className="h-full w-full object-cover object-[50%_20%]"
                />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold break-keep text-[#09090B]">{step.title}</h3>
                <p className="text-xs leading-relaxed break-keep text-[#52525B]">{step.body}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

/**
 * Promoted LOOM `home-below-fold-and-community` (Desktop A Visual Bento Duo · Mobile B Clean Closure):
 * Pairs Twing Studio & template monetization (dark video card) with Brand Campaigns (light visual card),
 * keeping the single `#FF58AE` CTA budget on `CreatorHero`.
 */
export function CreatorEcosystemBento({
  dict,
  locale,
  showCampaignCard = true,
}: {
  dict: Dictionary;
  locale: Locale;
  showCampaignCard?: boolean;
}) {
  const isKo = locale === 'ko';
  const t = dict.creatorJourney;
  return (
    <section
      data-section
      data-theme="light"
      data-creator-ecosystem-bento
      className="section"
    >
      <div className="audience-shell pb-14 lg:pb-20">
        <div className={showCampaignCard ? 'grid gap-5 lg:grid-cols-2' : 'grid gap-5'}>
          {/* Dark Video Card: Twing Studio & Maker Monetization */}
          <article
            data-maker-monetization-bento
            className="relative flex min-h-[320px] flex-col justify-between overflow-hidden rounded-3xl bg-[#08080A] p-7 text-[#EFEFF1]"
          >
            <video
              src="/reel/brands/house-runway-1080p.mp4"
              poster="/reel/brands/house-runway-1080p.jpg"
              muted
              loop
              playsInline
              preload="metadata"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[50%_20%] opacity-42"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08080A] via-[#08080A]/65 to-[#08080A]/50"
            />
            <div className="relative z-10 flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-white/[0.18] bg-white/[0.08] px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-sm">
                Twing Studio · AI 크리에이티브
              </span>
              <span className="rounded-full border border-white/[0.12] bg-[#101013]/75 px-3 py-1 text-[11px] font-medium text-[#D4D4D8]">
                {t.makerShowcase.payoutBadge}
              </span>
            </div>
            <div className="relative z-10 mt-10 space-y-3">
              <h2 className="max-w-lg text-2xl font-bold leading-snug tracking-[-0.025em] break-keep text-white">
                {isKo ? 'Twing Studio 연출과 수익화' : 'Direct in Twing Studio and publish'}
              </h2>
              <p className="max-w-md text-xs leading-relaxed break-keep text-[#D4D4D8] sm:text-sm">
                {isKo
                  ? '레퍼런스와 대화하며 초안을 만들고 세밀하게 다듬어 보세요. 내 얼굴을 제외한 포맷으로 공개해 수익을 낼 수 있습니다.'
                  : 'Create drafts with references in conversation, refine v2, and publish your format without your face to earn from every creation.'}
              </p>
              <div className="flex flex-wrap gap-2.5 pt-2">
                <a
                  href={`/${locale}/direct`}
                  className="inline-flex min-h-11 items-center rounded-full bg-white px-5 text-xs font-bold text-[#09090B] transition-colors hover:bg-[#EFEFF1]"
                >
                  {isKo ? 'Twing Studio 열기 →' : 'Open Twing Studio →'}
                </a>
                <a
                  href="/creators/workspace"
                  className="inline-flex min-h-11 items-center rounded-full border border-white/[0.24] px-4 text-xs font-semibold text-white transition-colors hover:border-white/55"
                >
                  {isKo ? '내 템플릿 올리기' : 'Publish a template'}
                </a>
              </div>
            </div>
          </article>

          {/* Light Visual Card: Brand Campaigns */}
          {showCampaignCard ? (
            <article
              data-creator-campaign-door
              className="flex flex-col justify-between overflow-hidden rounded-3xl border border-[#09090B]/[0.09] bg-[#F6F6F7] p-7"
            >
              <div className="grid items-center gap-5 sm:grid-cols-[minmax(0,1fr)_172px]">
                <div className="space-y-2.5">
                  <span className="inline-flex rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-[#52525B]">
                    {dict.nav.campaigns}
                  </span>
                  <h2 className="text-2xl font-bold leading-snug tracking-[-0.025em] break-keep text-[#09090B]">
                    {isKo ? '브랜드 캠페인' : 'Brand Campaigns'}
                  </h2>
                  <p className="text-xs leading-relaxed break-keep text-[#52525B] sm:text-sm">
                    {isKo
                      ? '글로벌 AI 플랫폼 협업으로 영상 9편, 200만 뷰 이상의 실적을 기록했습니다. 새로운 캠페인 오픈 알림을 받아 보세요.'
                      : 'Verified with a global AI platform across 9 campaign films and 2M+ views. Get notified when new creator campaigns open.'}
                  </p>
                </div>
                <div className="overflow-hidden rounded-2xl bg-[#101013]">
                  <video
                    src="/reel/campaigns/sakuranbo-yunseol.mp4"
                    poster="/reel/campaigns/sakuranbo-yunseol.jpg"
                    muted
                    loop
                    playsInline
                    preload="metadata"
                    className="aspect-[4/5] w-full object-cover object-[50%_20%]"
                  />
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#09090B]/[0.08] pt-4">
                <span className="text-xs font-medium text-[#63636B]">
                  {isKo
                    ? '글로벌 AI 플랫폼 협업 검증 · 영상 9편 · 200만 뷰+'
                    : 'Global AI platform verified · 9 films · 2M+ views'}
                </span>
                <a
                  href={campaignsHref(locale)}
                  className="inline-flex min-h-10 items-center rounded-full bg-[#09090B] px-5 text-xs font-bold text-white transition-colors hover:bg-[#27272A]"
                >
                  {isKo ? '새 캠페인 오픈 알림 받기 →' : `${t.campaignCta} →`}
                </a>
              </div>
            </article>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/** Kept exported for standalone/legacy consumers. */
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
