'use client';

import { useState, type ReactNode } from 'react';
import type { Locale } from '@/lib/i18n/config';

export interface HeroStageScene {
  id: string;
  capability: string;
  tag: string;
  title: string;
  video: string;
  poster: string;
  href: string;
}

export function CreatorHeroStage({
  locale,
  scenes,
  proofItems,
  featuredPreview,
  children,
}: {
  locale: Locale;
  scenes: readonly HeroStageScene[];
  proofItems: readonly string[];
  featuredPreview?: ReactNode;
  children: ReactNode;
}) {
  const [activeId, setActiveId] = useState<string>(scenes[0]?.id ?? 'runway');
  const activeScene = scenes.find((s) => s.id === activeId) ?? scenes[0]!;
  const isKo = locale === 'ko';

  return (
    <div
      data-creator-hero-stage
      className="relative overflow-hidden bg-[#08080A] text-[#EFEFF1]"
    >
      {/* Full-Bleed Live Autoplay Cinema Background */}
      <video
        key={activeScene.video}
        src={activeScene.video}
        poster={activeScene.poster}
        autoPlay
        muted
        loop
        playsInline
        preload="metadata"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-52 transition-opacity duration-500"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#08080A]/94 via-[#08080A]/64 to-[#08080A]/86"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#08080A] to-transparent"
      />

      {/* Main Hero Grid */}
      <div className="audience-shell relative z-10 pt-24 pb-10 lg:pt-28 lg:pb-14">
        <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1.18fr)_minmax(290px,0.82fr)] lg:gap-12">
          {/* Left Masthead Column (Server-rendered headline, subcopy, evidence, CTA, availability) */}
          <div className="min-w-0">
            <div className="mb-4 inline-flex max-w-full items-center gap-2 rounded-full border border-white/[0.14] bg-white/[0.06] px-3.5 py-1.5 text-xs text-[#E4E4E7] backdrop-blur-sm">
              <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-accent-pink" />
              <span className="truncate font-medium">{activeScene.tag}</span>
              <span aria-hidden="true" className="text-white/35">·</span>
              <a href={activeScene.href} className="truncate text-[#D4D4D8] hover:text-white">
                {activeScene.title} ↗
              </a>
            </div>
            {children}
          </div>

          {/* Right Magnific-Style Interactive Capability Rail */}
          <div className="space-y-1.5 lg:pl-6" data-hero-capability-rail>
            <p className="mb-2 text-[11px] font-semibold tracking-wide text-[#A1A1AA]">
              {isKo ? '장면을 선택해 바로 미리보기' : 'Hover or select a scene to preview'}
            </p>
            {scenes.map((scene) => {
              const active = scene.id === activeScene.id;
              return (
                <button
                  key={scene.id}
                  type="button"
                  data-hero-scene={scene.id}
                  aria-pressed={active}
                  onMouseEnter={() => setActiveId(scene.id)}
                  onFocus={() => setActiveId(scene.id)}
                  onClick={() => setActiveId(scene.id)}
                  className={`group flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-all ${
                    active ? 'bg-white/[0.09]' : 'hover:bg-white/[0.04]'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`text-xs transition-opacity ${
                      active ? 'text-[#FF58AE] opacity-100' : 'text-white/30 opacity-0 group-hover:opacity-65'
                    }`}
                  >
                    ▶
                  </span>
                  <span
                    className={`text-lg font-bold tracking-[-0.025em] transition-colors sm:text-2xl ${
                      active ? 'text-white' : 'text-white/40 group-hover:text-white/80'
                    }`}
                  >
                    {scene.capability}
                  </span>
                </button>
              );
            })}

            {featuredPreview ? <div className="pt-3">{featuredPreview}</div> : null}
          </div>
        </div>

        {/* Bottom Permitted Track-Record Proof Strip */}
        <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-5 text-xs text-[#A1A1AA]">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
            {proofItems.map((item) => (
              <span key={item} className="font-medium text-[#D4D4D8]">
                {item}
              </span>
            ))}
          </div>
          <span className="text-[11px] text-[#A1A1AA]">
            {isKo
              ? 'AI 영상은 완벽하지 않을 수 있어요 · 적법한 사용 권리가 있는 사진으로 제작'
              : 'AI video results may vary · Create only with photos you have the right to use'}
          </span>
        </div>
      </div>
    </div>
  );
}
