'use client';

import { useState } from 'react';
import type { Locale } from '@/lib/i18n/config';
import { templateHref } from '@/lib/prompts/links';
import type { CampaignHubCopy } from '@/messages/campaign-hub';

type ShowcaseKey = 'beauty' | 'music' | 'fashion';

const SHOWCASE_MEDIA: ReadonlyArray<{
  key: ShowcaseKey;
  faceSrc: string;
  refSrc: string;
  videoSrc: string;
  posterSrc: string;
  templateSlug: string | null;
}> = [
  {
    key: 'beauty',
    faceSrc: '/reel/campaigns/yunseol-face-ref.jpg',
    refSrc: '/reel/campaigns/yagi-lipgloss-ref.jpg',
    videoSrc: '/reel/campaigns/beauty-rose.mp4',
    posterSrc: '/reel/campaigns/beauty-rose.jpg',
    templateSlug: null,
  },
  {
    key: 'music',
    faceSrc: '/reel/campaigns/yunseol-face-ref.jpg',
    refSrc: '/reel/campaigns/sakuranbo-stage-ref.jpg',
    videoSrc: '/reel/campaigns/sakuranbo-yunseol.mp4',
    posterSrc: '/reel/campaigns/sakuranbo-yunseol.jpg',
    templateSlug: 'sakuranbo-pixel-cherry-cube',
  },
  {
    key: 'fashion',
    faceSrc: '/reel/campaigns/yunseol-face-ref.jpg',
    refSrc: '/reel/campaigns/fashion-garment-ref.jpg',
    videoSrc: '/reel/brands/house-runway-1080p.mp4',
    posterSrc: '/reel/brands/house-runway-1080p.jpg',
    templateSlug: 'fashion-show-arrival',
  },
];

const NOTIFY_HREF = '/account?tab=settings#campaign-notifications';

/**
 * Promoted from TWINGS LOOM `creator-campaigns-showcase` (Variant A · Illusion × Brandazine Hybrid, 2026-12-16):
 * Shows how @yunseolfromseoul's portrait + authentic campaign reference image become the finished film.
 * Keeps notification-only CTA while no live paid campaign is open.
 */
export function CampaignIllusionStage({
  locale,
  copy,
}: {
  locale: Locale;
  copy: CampaignHubCopy;
}) {
  const [activeKey, setActiveKey] = useState<ShowcaseKey>('beauty');
  const activeMedia = SHOWCASE_MEDIA.find((item) => item.key === activeKey) ?? SHOWCASE_MEDIA[0]!;
  const activeCopy = copy.showcase[activeMedia.key];

  return (
    <article
      data-campaign-hero-media
      data-campaign-example="sakuranbo-yunseol"
      className="mt-8 overflow-hidden rounded-3xl border border-[#09090B]/[0.08] bg-[#08080A] text-[#EFEFF1]"
    >
      {/* Top Genre Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-3.5 sm:px-7">
        <div role="tablist" aria-label={copy.formatsHeading} className="flex flex-wrap items-center gap-1.5">
          {SHOWCASE_MEDIA.map((item) => {
            const itemCopy = copy.showcase[item.key];
            const selected = item.key === activeMedia.key;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={selected}
                data-campaign-showcase-tab={item.key}
                onClick={() => setActiveKey(item.key)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  selected
                    ? 'bg-[#EFEFF1] text-[#09090B]'
                    : 'bg-white/[0.08] text-[#D4D4D8] hover:bg-white/[0.15] hover:text-white'
                }`}
              >
                {itemCopy.tabLabel}
              </button>
            );
          })}
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A1A1AA]">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-accent-pink" />
          {copy.stageStatusBadge}
        </span>
      </div>

      {/* Main Transformation Grid */}
      <div className="grid items-center gap-6 p-5 sm:p-7 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.25fr)]">
        {/* Left: Input Equation (Yunseol Face + Matched Campaign Reference) */}
        <div className="min-w-0 space-y-4">
          <p className="text-xs leading-relaxed text-[#A1A1AA]">{copy.stageNote}</p>

          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-3">
            <div className="min-w-0 rounded-2xl border border-white/[0.1] bg-[#101013] p-2.5 sm:p-3">
              <p className="truncate text-[11px] font-semibold text-[#A1A1AA]">{copy.stageInputFaceLabel}</p>
              <div className="mt-2 aspect-[4/5] overflow-hidden rounded-xl bg-[#17171C]">
                {/* eslint-disable-next-line @next/next/no-img-element -- official @yunseolfromseoul face ref */}
                <img
                  src={activeMedia.faceSrc}
                  alt={activeCopy.faceCaption}
                  className="h-full w-full object-cover object-top"
                />
              </div>
              <p className="mt-2 truncate text-[11px] font-medium text-[#E4E4E7]">{activeCopy.faceCaption}</p>
            </div>

            <span
              aria-hidden="true"
              className="flex size-7 shrink-0 items-center justify-center rounded-full border border-white/[0.14] bg-[#17171C] text-sm font-bold text-[#FF58AE] sm:size-8"
            >
              +
            </span>

            <div className="min-w-0 rounded-2xl border border-white/[0.1] bg-[#101013] p-2.5 sm:p-3">
              <p className="truncate text-[11px] font-semibold text-[#A1A1AA]">{copy.stageInputRefLabel}</p>
              <div className="mt-2 aspect-[4/5] overflow-hidden rounded-xl bg-[#17171C]">
                {/* eslint-disable-next-line @next/next/no-img-element -- authentic matched product/stage/garment ref */}
                <img
                  src={activeMedia.refSrc}
                  alt={activeCopy.refCaption}
                  className="h-full w-full object-cover object-center"
                />
              </div>
              <p className="mt-2 truncate text-[11px] font-medium text-[#E4E4E7]">{activeCopy.refCaption}</p>
            </div>
          </div>

          <div className="rounded-2xl border border-white/[0.08] bg-[#101013] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#FF8DC7]">{activeCopy.category}</span>
              <span className="text-[11px] font-medium text-[#A1A1AA]">{activeCopy.formatMeta}</span>
            </div>
            <h3 className="mt-1.5 text-base font-bold tracking-tight text-white">{activeCopy.title}</h3>
            <p className="mt-1 text-xs leading-relaxed text-[#D4D4D8]">{activeCopy.summary}</p>
            <p className="mt-2.5 border-t border-white/[0.07] pt-2.5 text-[11px] text-[#A1A1AA]">
              {activeCopy.requirementsLine}
            </p>
          </div>
        </div>

        {/* Right: Matched Live Autoplay Output Film + Notification CTA */}
        <div className="min-w-0 overflow-hidden rounded-2xl border border-white/[0.12] bg-[#101013]">
          <div className="aspect-[16/10] w-full bg-[#08080A] sm:aspect-[16/11]">
            <video
              key={activeMedia.videoSrc}
              src={activeMedia.videoSrc}
              poster={activeMedia.posterSrc}
              autoPlay
              muted
              loop
              playsInline
              preload="metadata"
              aria-label={activeCopy.title}
              className="h-full w-full object-cover object-[50%_20%]"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] bg-[#101013] px-4 py-3.5 text-xs">
            <div className="flex items-center gap-2">
              <span aria-hidden="true" className="size-2 rounded-full bg-accent-pink" />
              <span className="font-semibold text-white">{copy.stageOutputLabel}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {activeMedia.templateSlug ? (
                <a
                  href={templateHref(locale, activeMedia.templateSlug)}
                  className="inline-flex min-h-9 items-center rounded-full border border-white/[0.18] px-3.5 text-xs font-semibold text-white transition-colors hover:border-white/45"
                >
                  {copy.stagePreviewFormatCta} ↗
                </a>
              ) : null}
              <a
                href={NOTIFY_HREF}
                data-campaign-stage-notify
                className="inline-flex min-h-9 items-center rounded-full bg-[#EFEFF1] px-4 text-xs font-bold text-[#09090B] transition-colors hover:bg-white"
              >
                {copy.stageNotifyCta}
              </a>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
