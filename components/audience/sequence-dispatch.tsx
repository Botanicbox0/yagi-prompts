'use client';

import ds from '@/components/ui/tokens.module.css';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PromptCard } from '@/lib/prompts/catalog';
import { cardVisible, facetsFromDataset, hiddenByLook } from '@/lib/prompts/facets';
import { observeCardArming } from '@/lib/media/card-arming';
import { useViewerLook } from '@/components/template-look/use-viewer-look';
import { templateHref, templatesHref } from '@/lib/prompts/links';
import type { Locale } from '@/lib/i18n/config';
import { getDictionary, type Dictionary } from '@/lib/i18n/dictionaries';
import { isForSale } from '@/lib/twings/products';
import { TypographicPoster } from '@/components/prompts/poster';
import { cardAuthor, cardRatio } from '@/components/prompts/card-frame';
import {
  EDITORIAL_MOOD_OPTIONS,
  HERO_EDITORIAL_PRIORITY,
  inferImageSeriesShotCount,
  matchesDispatchFilter,
  pickHeroFeaturedTemplate,
  resolveDefaultMediumForPlan,
  resolveTemplateMoods,
  visibleMoodOptionsFor,
  type CastMediumCounts,
  type EditorialMoodId,
  type EditorialMoodOption,
  type GalleryMediumTab,
  type ResolveTemplateMoodOptions,
  type ViewerPlanTier,
} from '@/lib/prompts/sequence-curation';

export {
  EDITORIAL_MOOD_OPTIONS,
  HERO_EDITORIAL_PRIORITY,
  inferImageSeriesShotCount,
  matchesDispatchFilter,
  pickHeroFeaturedTemplate,
  resolveDefaultMediumForPlan,
  resolveTemplateMoods,
  visibleMoodOptionsFor,
  type CastMediumCounts,
  type EditorialMoodId,
  type EditorialMoodOption,
  type GalleryMediumTab,
  type ResolveTemplateMoodOptions,
  type ViewerPlanTier,
};

export interface SequenceDispatchProps {
  locale: Locale;
  hotVideos: readonly PromptCard[];
  imageSeries: readonly PromptCard[];
  cardSecondsPattern: string;
  cardAuthorPattern: string;
  cardAuthorAnonymous: string;
  initialPlanTier?: ViewerPlanTier;
  copy?: Dictionary['creatorJourney']['sequenceDispatch'];
  /**
   * docs/PERSONAL-STUDIO.md §3.4.10 — true only with `TWINGS_TEMPLATE_LOOK=on`. This curation already sets `hidden` on
   * every card of the home page, so the viewer's template style joins ITS pass (through `cardVisible`) instead of a
   * second island fighting over the attribute, and the three films and the photo series above skip the other style.
   */
  look?: boolean;
  /** True when the pet shelf has at least one published template on the home page. */
  hasPetTemplates?: boolean;
  /** True when the couple shelf is enabled and has at least one published template on the home page. */
  hasCoupleTemplates?: boolean;
  /** Home-rendered cast card counts per medium so tab totals and pills stay synchronized. */
  castCounts?: CastMediumCounts;
  /** Localized message shown when a chosen filter combination matches zero templates. */
  filteredEmptyLabel?: string;
  /** Render the maker entry door inline below the mood curator (home passes `false` and renders it after the rails). */
  showDirectDoor?: boolean;
}

/**
 * Editorial curation & mood discovery for personal TWINGS:
 * 1. Weekly dispatch strip with auto-playing looping films alongside the 5-shot editorial photo series spotlight.
 * 2. Instant Medium Switcher (`전체` / `영상` / `이미지`) so users can flip directly to Image Templates at the top.
 * 3. Meaningful Editorial Mood Curator + `나만의 영상 만들기` entry door.
 */
export function SequenceDispatchSection({
  locale,
  hotVideos,
  imageSeries,
  cardSecondsPattern,
  cardAuthorPattern,
  cardAuthorAnonymous,
  initialPlanTier = 'standard',
  copy: copyProp,
  look = false,
  hasPetTemplates = false,
  hasCoupleTemplates = false,
  castCounts,
  filteredEmptyLabel,
  showDirectDoor = true,
}: SequenceDispatchProps) {
  const copy = copyProp ?? getDictionary(locale).creatorJourney.sequenceDispatch;
  const viewer = useViewerLook(look);
  const viewerStyle = viewer?.look ?? null;
  const viewerShowAll = viewer?.showAll ?? false;
  const [planTier, setPlanTier] = useState<ViewerPlanTier>(initialPlanTier);
  const [activeMedium, setActiveMedium] = useState<GalleryMediumTab>(() =>
    resolveDefaultMediumForPlan(initialPlanTier),
  );
  const [activeMood, setActiveMood] = useState<EditorialMoodId>('all');
  const [visibleCount, setVisibleCount] = useState<number | null>(null);

  const handleSelectMedium = (medium: GalleryMediumTab) => {
    setActiveMedium(medium);
    if (activeMood === 'all') return;
    const nextVisible = visibleMoodOptionsFor({
      hasPetTemplates,
      hasCoupleTemplates,
      activeMedium: medium,
      ...(castCounts ? { castCounts } : {}),
    });
    if (!nextVisible.some((opt) => opt.id === activeMood)) {
      setActiveMood('all');
      return;
    }
    if (
      medium === 'image' &&
      activeMood !== 'pet' &&
      activeMood !== 'couple' &&
      !imageSeries.some((card) =>
        matchesDispatchFilter({
          slug: card.slug,
          medium: 'image',
          cast: card.cast ?? 'solo',
          useCases: card.useCase,
          activeMedium: 'image',
          activeMood,
        }),
      )
    ) {
      setActiveMood('all');
    } else if (
      medium === 'video' &&
      activeMood !== 'pet' &&
      activeMood !== 'couple' &&
      !hotVideos.some((card) =>
        matchesDispatchFilter({
          slug: card.slug,
          medium: 'video',
          cast: card.cast ?? 'solo',
          useCases: card.useCase,
          activeMedium: 'video',
          activeMood,
        }),
      )
    ) {
      setActiveMood('all');
    }
  };

  const handleSelectMood = (mood: EditorialMoodId) => {
    setActiveMood(mood);
  };

  // A layout effect so a chosen template style is applied before the hydrated page paints (§3.4.10).
  useLayoutEffect(() => {
    const galleryRoot = document.getElementById('gallery');
    const castHome = document.querySelector<HTMLElement>('[data-cast-home]');
    const videoRail =
      galleryRoot?.querySelector<HTMLElement>('[data-rail="video"]') ??
      document.querySelector<HTMLElement>('[data-rail="video"]');
    const imageRail =
      galleryRoot?.querySelector<HTMLElement>('[data-rail="image"]') ??
      document.querySelector<HTMLElement>('[data-rail="image"]');
    const imageSoon = galleryRoot?.querySelector<HTMLElement>('[data-image-soon]') ?? null;
    const allVideoScope = galleryRoot ?? document;
    const allVideoLink =
      allVideoScope.querySelector<HTMLElement>('[data-all-video]')?.parentElement ??
      allVideoScope.querySelector<HTMLElement>('[data-all-video]');
    const items =
      galleryRoot || castHome
        ? document.querySelectorAll<HTMLElement>('#gallery [data-prompt-item], [data-cast-home] [data-prompt-item]')
        : document.querySelectorAll<HTMLElement>('[data-prompt-item]');
    const castSections = castHome ? castHome.querySelectorAll<HTMLElement>('[data-cast-section]') : [];
    const castRails = castHome ? castHome.querySelectorAll<HTMLElement>('[data-cast-rail]') : [];

    const effectiveImageOnly = activeMedium === 'image';
    const effectiveVideoOnly = activeMedium === 'video';
    const isCastMood = activeMood === 'pet' || activeMood === 'couple';
    // §3.4.10: per rail, what the style alone took away (drives each rail's "다른 스타일도 보기").
    const styleState = look ? { look: viewerStyle, showAll: viewerShowAll } : null;
    const perRail = new Map<HTMLElement, { visible: number; lookHidden: number }>();

    let matched = 0;
    for (const item of items) {
      const cardEl = item.querySelector<HTMLElement>('[data-prompt-card]');
      const slug = cardEl?.dataset.promptCard ?? '';
      const medium = (cardEl?.dataset.medium === 'image' ? 'image' : 'video') as 'video' | 'image';
      const facets = facetsFromDataset(item.dataset);

      const curated = matchesDispatchFilter({
        slug,
        medium,
        cast: facets.cast,
        useCases: facets.useCase,
        activeMedium,
        activeMood,
      });
      // The one visibility rule (lib/prompts/facets.ts): no chips here, the viewer's style only. Without the switch the
      // style state is null and this is `curated` exactly as before.
      const show = curated && cardVisible(facets, {}, styleState);
      item.hidden = !show;
      if (show) matched += 1;
      if (styleState) {
        const rail = item.closest<HTMLElement>('[data-rail]');
        if (rail) {
          const counts = perRail.get(rail) ?? { visible: 0, lookHidden: 0 };
          if (show) counts.visible += 1;
          else if (curated) counts.lookHidden += 1;
          perRail.set(rail, counts);
        }
      }
    }
    if (styleState) {
      for (const [rail, counts] of perRail) {
        const reveal = rail.querySelector<HTMLElement>('[data-look-reveal]');
        if (reveal) reveal.hidden = !(counts.visible === 0 && counts.lookHidden > 0);
        // The video and image rails' own lines are handled below; the cast shelves' here.
        if (rail !== videoRail && rail !== imageRail) {
          const emptyLine = rail.querySelector<HTMLElement>('[data-rail-filtered-empty]');
          if (emptyLine) emptyLine.hidden = counts.visible > 0 || counts.lookHidden === 0;
        }
      }
    }

    if (videoRail) {
      const videoMatches = videoRail.querySelectorAll<HTMLElement>('[data-prompt-item]:not([hidden])').length;
      const emptyLine = videoRail.querySelector<HTMLElement>('[data-rail-filtered-empty]');
      if (emptyLine) emptyLine.hidden = videoMatches > 0 || effectiveImageOnly || isCastMood;
      if (effectiveImageOnly || isCastMood) {
        videoRail.style.display = 'none';
        if (allVideoLink) allVideoLink.style.display = 'none';
      } else {
        videoRail.style.display = '';
        if (allVideoLink) allVideoLink.style.display = '';
      }
    }

    if (imageRail) {
      const imageMatches = imageRail.querySelectorAll<HTMLElement>('[data-prompt-item]:not([hidden])').length;
      const emptyLine = imageRail.querySelector<HTMLElement>('[data-rail-filtered-empty]');
      if (emptyLine) emptyLine.hidden = imageMatches > 0 || effectiveVideoOnly || isCastMood;
      if (effectiveVideoOnly || isCastMood) {
        imageRail.style.display = 'none';
      } else {
        imageRail.style.display = '';
      }
    }

    if (imageSoon) {
      imageSoon.style.display = effectiveVideoOnly || isCastMood ? 'none' : '';
    }

    if (castHome) {
      for (const rail of castRails) {
        const key = rail.dataset.castRail ?? '';
        const hideByMedium =
          (effectiveImageOnly && key.endsWith('-video')) ||
          (effectiveVideoOnly && key.endsWith('-image'));
        const railVisibleItems = rail.querySelectorAll<HTMLElement>('[data-prompt-item]:not([hidden])').length;
        rail.style.display = hideByMedium || railVisibleItems === 0 ? 'none' : '';
      }
      let visibleCastSections = 0;
      for (const section of castSections) {
        const sectionCast = section.dataset.castSection;
        const visibleInSection = section.querySelectorAll<HTMLElement>('[data-prompt-item]:not([hidden])').length;
        const sectionVisible = (!isCastMood || sectionCast === activeMood) && visibleInSection > 0;
        section.style.display = sectionVisible ? '' : 'none';
        if (sectionVisible) visibleCastSections += 1;
      }
      const showCastHome = (activeMood === 'all' || isCastMood) && visibleCastSections > 0;
      castHome.style.display = showCastHome ? '' : 'none';
    }

    setVisibleCount(activeMood === 'all' && activeMedium === 'all' ? null : matched);

    const jumpLink = document.querySelector<HTMLAnchorElement>('[data-jump-image-rail]');
    const onJumpClick = (event: Event) => {
      event.preventDefault();
      setActiveMedium('image');
      setActiveMood('all');
      requestAnimationFrame(() => {
        const target = document.getElementById('image') ?? document.querySelector('[data-rail="image"]');
        target?.scrollIntoView({
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
          block: 'start',
        });
      });
    };
    jumpLink?.addEventListener('click', onJumpClick);

    return () => {
      jumpLink?.removeEventListener('click', onJumpClick);
      for (const item of items) item.hidden = false;
      for (const rail of perRail.keys()) {
        const reveal = rail.querySelector<HTMLElement>('[data-look-reveal]');
        if (reveal) reveal.hidden = true;
        const emptyLine = rail.querySelector<HTMLElement>('[data-rail-filtered-empty]');
        if (emptyLine) emptyLine.hidden = true;
      }
      if (videoRail) videoRail.style.display = '';
      if (imageRail) imageRail.style.display = '';
      if (imageSoon) imageSoon.style.display = '';
      if (allVideoLink) allVideoLink.style.display = '';
      if (castHome) castHome.style.display = '';
      for (const section of castSections) section.style.display = '';
      for (const rail of castRails) rail.style.display = '';
    };
  }, [activeMood, activeMedium, look, viewerStyle, viewerShowAll]);

  // §3.4.10: the three films and the photo series above the rails skip the other style too (the server markup, which
  // is the same for everyone, still lists them all; the switch off changes nothing here).
  const styled = (card: PromptCard) => !look || !hiddenByLook(card, { look: viewerStyle, showAll: viewerShowAll });
  const topVideos = hotVideos.filter(styled).slice(0, 3);
  const sortedImageSeries = [...imageSeries].filter(styled).sort((a, b) => {
    const hasFiveA = inferImageSeriesShotCount(a) >= 5 ? 1 : 0;
    const hasFiveB = inferImageSeriesShotCount(b) >= 5 ? 1 : 0;
    if (hasFiveA !== hasFiveB) return hasFiveB - hasFiveA;
    return Number(isForSale(b)) - Number(isForSale(a));
  });
  const featuredImageSet = sortedImageSeries[0] ?? null;
  const featuredShotCount = inferImageSeriesShotCount(featuredImageSet);
  const formatSpotlightText = (text: string) => {
    if (featuredShotCount <= 0 || featuredShotCount === 5) return text;
    return text
      .replace(/5장/g, `${featuredShotCount}장`)
      .replace(/5컷/g, `${featuredShotCount}컷`)
      .replace(/5-shot/gi, `${featuredShotCount}-shot`)
      .replace(/5-frame/gi, `${featuredShotCount}-frame`)
      .replace(/\b5\s+frames?\b/gi, (match) => {
        const upper = match.includes('F');
        const noun = featuredShotCount === 1 ? (upper ? 'Frame' : 'frame') : upper ? 'Frames' : 'frames';
        return `${featuredShotCount} ${noun}`;
      })
      .replace(/\b5 photos\b/gi, `${featuredShotCount} photos`)
      .replace(/\b5 images\b/gi, `${featuredShotCount} images`);
  };
  const secondarySeries = sortedImageSeries.filter((s) => s.slug !== featuredImageSet?.slug);
  const visibleMoodOptions = visibleMoodOptionsFor({
    hasPetTemplates,
    hasCoupleTemplates,
    activeMedium,
    ...(castCounts ? { castCounts } : {}),
  });
  const activeMoodObj =
    visibleMoodOptions.find((opt) => opt.id === activeMood) ?? visibleMoodOptions[0] ?? EDITORIAL_MOOD_OPTIONS[0]!;
  const moodDescriptionRaw =
    imageSeries.length === 0 && activeMoodObj.id === 'all'
      ? locale === 'en'
        ? (activeMoodObj.descVideoOnlyEn ?? activeMoodObj.descEn)
        : (activeMoodObj.descVideoOnlyKo ?? activeMoodObj.descKo)
      : locale === 'en'
        ? activeMoodObj.descEn
        : activeMoodObj.descKo;
  const moodDescription = imageSeries.length > 0 ? formatSpotlightText(moodDescriptionRaw) : moodDescriptionRaw;
  const frames = [
    ...new Set(
      [...(featuredImageSet?.gallery ?? []).map((item) => item.src), featuredImageSet?.poster?.src].filter(
        (src): src is string => !!src,
      ),
    ),
  ].slice(0, 3);
  const castVideoCount = (castCounts?.pet.video ?? 0) + (castCounts?.couple.video ?? 0);
  const castImageCount = (castCounts?.pet.image ?? 0) + (castCounts?.couple.image ?? 0);
  const totalVideoCount = hotVideos.length + castVideoCount;
  const totalImageCount = imageSeries.length + castImageCount;
  const tabs: readonly { id: GalleryMediumTab; label: string; count: number }[] = [
    { id: 'all', label: copy.tabAll, count: totalVideoCount + totalImageCount },
    { id: 'video', label: copy.tabVideo, count: totalVideoCount },
    ...(totalImageCount > 0 ? [{ id: 'image' as const, label: copy.tabImage, count: totalImageCount }] : []),
  ];
  const filterStyle =
    'inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-medium text-[var(--ds-text-muted)] transition-colors hover:text-zinc-950 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ds-accent-focus)] aria-selected:font-bold aria-selected:text-zinc-950 aria-pressed:font-bold aria-pressed:text-zinc-950 aria-pressed:shadow-[inset_0_-2px_currentColor]';
  const imageFirst = planTier === 'image_only' || activeMedium === 'image';

  const hasWeeklyDispatch = topVideos.length > 0 || featuredImageSet !== null;

  return (
    <div data-sequence-editorial data-plan-tier={planTier} className={`${ds.dsRoot} mb-10 space-y-10`}>
      {/* 1. THIS WEEK IN TWINGS — Editorial Dispatch (Auto-playing films, clean frameless top) */}
      {hasWeeklyDispatch && (
      <section data-weekly-dispatch aria-labelledby="weekly-dispatch-heading" className="bg-white">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div>
            <p className="text-[13px] font-medium text-[var(--ds-text-muted)]">{copy.weeklyEyebrow}</p>
            <h2
              id="weekly-dispatch-heading"
              className="mt-1.5 text-2xl leading-tight font-bold tracking-[-0.028em] sm:text-[28px] lg:whitespace-nowrap text-[#09090B]"
            >
              {copy.weeklyHeading}
            </h2>
          </div>
          <p className="max-w-md text-xs leading-relaxed text-[#63636B]">
            {imageSeries.length === 0
              ? (copy.weeklySubcopyVideoOnly ?? copy.weeklySubcopy)
              : formatSpotlightText(copy.weeklySubcopy)}
          </p>
        </div>

        {/* Asymmetric Sequence Magazine Spread: 3 Video Dispatches (capped at 2 autoplay) + 1 Photo Series Spotlight */}
        <div className="mt-6 grid items-start gap-5 lg:grid-cols-12">
          {/* Featured Video Formats — horizontal snap rail on mobile, 3-col grid on desktop */}
          {topVideos.length > 0 && (
          <div
            className={[
              'flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain pb-1 [scrollbar-width:none] sm:grid sm:grid-cols-3 sm:gap-4 sm:overflow-visible sm:pb-0',
              featuredImageSet ? 'lg:col-span-7' : 'lg:col-span-12',
              imageFirst && featuredImageSet ? 'order-2' : 'order-1',
            ].join(' ')}
          >
            {topVideos.map((card) => {
              const title = locale === 'ko' && card.titleKo ? card.titleKo : card.title;
              const author = cardAuthor(card);
              const seconds =
                card.medium === 'video' && card.runtimeSeconds && card.runtimeSeconds > 0 ? card.runtimeSeconds : null;
              return (
                <article
                  key={card.slug}
                  data-dispatch-card={card.slug}
                  data-dispatch-kind="video"
                  className="group relative flex w-[152px] shrink-0 snap-start flex-col sm:w-auto"
                >
                  <div>
                    <div className="relative aspect-[4/5] w-full overflow-hidden rounded-[20px] bg-[#F6F6F7]">
                      {card.video ? (
                        <DispatchVideoPreview
                          slug={card.slug}
                          src={card.video.src}
                          poster={card.poster?.src}
                          alt={title}
                        />
                      ) : card.poster ? (
                        // eslint-disable-next-line @next/next/no-img-element -- public catalog poster
                        <img
                          src={card.poster.src}
                          alt={title}
                          width={card.poster.w}
                          height={card.poster.h}
                          loading="lazy"
                          className="h-full w-full object-cover object-[50%_15%] transition-transform duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-safe:group-hover:scale-[1.02]"
                        />
                      ) : (
                        <TypographicPoster
                          title={card.title}
                          slug={card.slug}
                          kicker=""
                          ratio={String(cardRatio(card))}
                        />
                      )}
                    </div>
                    <h3 className="mt-2.5 line-clamp-2 text-sm font-semibold tracking-[-0.01em] text-[#09090B]">
                      <a
                        href={templateHref(locale, card.slug)}
                        className="outline-none after:absolute after:inset-0 after:rounded-[12px] after:content-[''] focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-[#09090B]"
                      >
                        {title}
                      </a>
                    </h3>
                  </div>
                  <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-[#63636B] tabular-nums">
                    {seconds !== null && <span>{cardSecondsPattern.replace('{seconds}', String(seconds))}</span>}
                    {author && (
                      <span>
                        · {author.handle ? cardAuthorPattern.replace('{handle}', author.handle) : cardAuthorAnonymous}
                      </span>
                    )}
                  </p>
                </article>
              );
            })}
          </div>
          )}

          {/* 5-Shot Photo Series Spotlight (Moves to Left #1 position when Image-Only plan or Image tab is active) */}
          {featuredImageSet && (
          <div
            data-dispatch-image-spotlight
            data-image-priority={imageFirst ? 'first' : 'second'}
            className={`min-w-0 ${topVideos.length > 0 ? 'lg:col-span-5' : 'lg:col-span-12'} ${imageFirst ? 'order-1' : 'order-2'}`}
          >
                <a
                  href={templateHref(locale, featuredImageSet.slug)}
                  data-dispatch-image-featured={featuredImageSet.slug}
                  className="group block rounded-[var(--ds-radius-lg)]"
                >
                  {frames.length > 0 ? (
                    <div
                      data-dispatch-collage
                      className="relative grid aspect-[16/9] grid-flow-col auto-cols-fr gap-px overflow-hidden rounded-[var(--ds-radius-lg)] ring-1 ring-black/10 ring-inset lg:aspect-[1.76]"
                    >
                      {frames.map((src) => (
                        <div key={src} className="min-w-0 overflow-hidden">
                          {/* eslint-disable-next-line @next/next/no-img-element -- catalog media */}
                          <img
                            src={src}
                            alt=""
                            loading="lazy"
                            className="h-full w-full object-cover object-[50%_15%] motion-safe:transition-transform motion-safe:duration-[280ms] motion-safe:group-hover:scale-[1.02]"
                          />
                        </div>
                      ))}
                      <span className="absolute bottom-3 left-3 rounded-md bg-zinc-950/75 px-2 py-1 text-xs font-medium text-zinc-50 tabular-nums">
                        {formatSpotlightText(copy.spotlightCountLabel)}
                      </span>
                    </div>
                  ) : (
                    <TypographicPoster
                      title={
                        featuredImageSet.titleKo && locale === 'ko' ? featuredImageSet.titleKo : featuredImageSet.title
                      }
                      slug={featuredImageSet.slug}
                      kicker={formatSpotlightText(copy.spotlightCountLabel)}
                      ratio="16 / 9"
                    />
                  )}
                  <h3 className="mt-2.5 flex items-baseline justify-between gap-3 text-[15px] font-semibold tracking-tight">
                    {locale === 'ko' && featuredImageSet.titleKo ? featuredImageSet.titleKo : featuredImageSet.title}
                    <span className="shrink-0 text-xs font-medium">{copy.spotlightOpenCta} ↗</span>
                  </h3>
                </a>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-[var(--ds-text-muted)]">
                  <span>
                    {formatSpotlightText(copy.spotlightBadge)}
                    {!isForSale(featuredImageSet) && <> · {copy.spotlightSoonBadge}</>}
                  </span>
                  <button
                    type="button"
                    data-dispatch-image-switch
                    onClick={() => {
                      setActiveMedium('image');
                      setActiveMood('all');
                      document.querySelector('[data-editorial-mood-curator]')?.scrollIntoView({ block: 'start' });
                    }}
                    className="min-h-11 font-medium underline-offset-4 hover:underline"
                  >
                    {copy.spotlightSwitchCta} ↓
                  </button>
                </div>
                {secondarySeries.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-4 text-xs">
                    <span className="text-[var(--ds-text-muted)]">{copy.moreSeriesLabel}</span>
                    {secondarySeries.slice(0, 2).map((series) => (
                      <a
                        key={series.slug}
                        href={templateHref(locale, series.slug)}
                        className="inline-flex min-h-11 items-center font-medium hover:underline"
                      >
                        {locale === 'ko' && series.titleKo ? series.titleKo : series.title} ↗
                      </a>
                    ))}
                  </div>
                )}
          </div>
          )}
        </div>
      </section>
      )}

      <div data-editorial-mood-curator className="scroll-mt-20 border-t border-hairline pt-6">
        <div
          data-gallery-medium-switcher
          className="flex flex-col items-start justify-between gap-x-6 gap-y-1 sm:flex-row sm:items-center"
        >
          <h3 className="text-xl font-semibold tracking-tight sm:text-2xl">{copy.moodEyebrow}</h3>
          <div
            className="flex gap-5"
            role="tablist"
            aria-label={copy.tabAriaLabel}
            onKeyDown={(event) => {
              const index = tabs.findIndex((tab) => tab.id === activeMedium);
              let target: number;
              switch (event.key) {
                case 'ArrowLeft':
                  target = (index + tabs.length - 1) % tabs.length;
                  break;
                case 'ArrowRight':
                  target = (index + 1) % tabs.length;
                  break;
                case 'Home':
                  target = 0;
                  break;
                case 'End':
                  target = tabs.length - 1;
                  break;
                default:
                  return;
              }
              event.preventDefault();
              handleSelectMedium(tabs[target]!.id);
              event.currentTarget.querySelectorAll('button')[target]?.focus();
            }}
          >
            {tabs.map(({ id, label, count }) => (
              <button
                key={id}
                type="button"
                role="tab"
                data-medium-tab={id}
                aria-selected={activeMedium === id}
                tabIndex={activeMedium === id ? 0 : -1}
                onClick={() => handleSelectMedium(id)}
                className={`${filterStyle} aria-selected:underline aria-selected:decoration-2 aria-selected:underline-offset-[6px]`}
              >
                {label}
                <span className="text-xs font-normal tabular-nums">{count}</span>
              </button>
            ))}
          </div>
        </div>
        <div
          role="group"
          aria-label={copy.moodGroupLabel}
          className="mt-3 flex h-10 items-center gap-6 overflow-x-auto overscroll-x-contain pr-8 [mask-image:linear-gradient(to_right,black_calc(100%_-_24px),transparent)] [scrollbar-width:none] sm:gap-8"
        >
          {visibleMoodOptions.map((option) => (
            <button
              key={option.id}
              type="button"
              data-mood-pill={option.id}
              aria-pressed={activeMood === option.id}
              onClick={(event) => {
                handleSelectMood(option.id);
                event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
              }}
              className={`${filterStyle} scroll-mx-8`}
            >
              {formatSpotlightText(locale === 'en' ? option.labelEn : option.labelKo)}
            </button>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-5 text-[13px] leading-relaxed text-[var(--ds-text-muted)]">
          <p data-mood-description={activeMood}>{moodDescription}</p>
          {visibleCount !== null && (
            <div className="flex items-center gap-4">
              <span data-mood-count role="status" className="tabular-nums">
                {copy.moodCountPattern.replace('{count}', String(visibleCount))}
              </span>
              <button
                type="button"
                data-mood-reset
                onClick={(event) => {
                  setActiveMood('all');
                  setActiveMedium('all');
                  setPlanTier(initialPlanTier);
                  event.currentTarget
                    .closest('[data-editorial-mood-curator]')
                    ?.querySelector<HTMLButtonElement>('[data-mood-pill="all"]')
                    ?.focus();
                }}
                className="min-h-10 font-medium text-zinc-950 underline underline-offset-4"
              >
                {copy.moodReset}
              </button>
            </div>
          )}
        </div>
        {visibleCount === 0 && (activeMood === 'pet' || activeMood === 'couple') && filteredEmptyLabel && (
          <p data-dispatch-filtered-empty className="mt-3 text-sm text-[var(--ds-text-muted)]">
            {filteredEmptyLabel}
          </p>
        )}
        {/* 3. Make Your Own Video & Publish as a Template Maker */}
        {showDirectDoor && <DirectSceneDoor locale={locale} copy={copy} />}
      </div>
    </div>
  );
}

export function DirectSceneDoor({
  locale,
  copy,
  className = 'mt-6 flex flex-wrap items-center justify-between gap-4 border-y border-hairline py-4',
}: {
  locale: Locale;
  copy: Pick<Dictionary['creatorJourney']['sequenceDispatch'], 'directDoorEyebrow' | 'directDoorBody' | 'directDoorCta'>;
  className?: string;
}) {
  return (
    <div data-direct-scene-door className={className}>
      <div className="max-w-2xl">
        <p className="text-[13px] font-medium text-[var(--ds-text-muted)]">{copy.directDoorEyebrow}</p>
        <p className="mt-1 text-sm font-bold tracking-[-0.01em] text-[#09090B]" style={{ wordBreak: 'keep-all' }}>
          {copy.directDoorBody}
        </p>
      </div>
      <a
        href={`/${locale}/direct`}
        data-direct-scene-link
        className="audience-button-quiet shrink-0 min-h-10 px-4 text-xs"
      >
        {copy.directDoorCta}
      </a>
    </div>
  );
}

function DispatchVideoPreview({
  slug,
  src,
  poster,
  alt,
}: {
  slug: string;
  src: string;
  poster?: string;
  alt: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [armed, setArmed] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    setReducedMotion(Boolean(mediaQuery?.matches));
    const onMotionChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    mediaQuery?.addEventListener?.('change', onMotionChange);
    const root = rootRef.current;
    const stopObserving =
      root && typeof IntersectionObserver !== 'undefined' ? observeCardArming(root, setArmed) : undefined;
    return () => {
      mediaQuery?.removeEventListener?.('change', onMotionChange);
      stopObserving?.();
    };
  }, []);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (armed && !reducedMotion) {
      el.muted = true;
      el.play()?.catch?.(() => {});
    } else {
      el.pause();
    }
  }, [armed, reducedMotion, src]);

  return (
    <div ref={rootRef} className="h-full w-full">
      <video
        ref={videoRef}
        data-dispatch-video={slug}
        data-dispatch-arming="pool"
        src={src}
        poster={poster}
        muted
        loop
        playsInline
        preload="none"
        aria-label={alt}
        className="h-full w-full object-cover object-[50%_15%] transition-transform duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-safe:group-hover:scale-[1.02]"
      />
    </div>
  );
}
