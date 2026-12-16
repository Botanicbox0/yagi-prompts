'use client';

import { useEffect, useState } from 'react';
import { TwingsLogo } from '@/components/brand/twings-mark';
import { STUDY_FIXTURE } from './fixture';

export default function VariantA({ state }: { state: string }) {
  const [activeId, setActiveId] = useState<string>('runway');
  const signedIn = state === 'signed-in';

  useEffect(() => {
    if (state === 'campaign-focus') {
      setActiveId('campaign');
    } else {
      setActiveId('runway');
    }
  }, [state]);

  const activeScene = STUDY_FIXTURE.scenes.find((s) => s.id === activeId) ?? STUDY_FIXTURE.scenes[0]!;

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      {/* Obsidian Full-Bleed Cinema Hero Stage (Magnific-inspired) */}
      <div className="relative overflow-hidden bg-[#08080A] text-[#EFEFF1]">
        {/* Live Autoplay Video Canvas */}
        <video
          key={activeScene.video}
          src={activeScene.video}
          poster={activeScene.poster}
          autoPlay
          muted
          loop
          playsInline
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-55 transition-opacity duration-500"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#08080A]/92 via-[#08080A]/60 to-[#08080A]/84"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#08080A] to-transparent"
        />

        {/* Magnific-Proportioned Navigation Bar */}
        <header className="relative z-20 border-b border-white/[0.08] bg-[#08080A]/65 backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-5 sm:px-8">
            <div className="flex min-w-0 items-center gap-7 xl:gap-9">
              <a href="/ko" className="inline-flex shrink-0 items-center text-white">
                <TwingsLogo size={20} />
              </a>
              <nav aria-label="주 메뉴" className="hidden items-center gap-6 lg:flex xl:gap-7">
                {STUDY_FIXTURE.navLinks.map((item) => (
                  <span
                    key={item.label}
                    className={`inline-flex cursor-pointer items-center text-[13.5px] tracking-[-0.01em] whitespace-nowrap transition-colors ${
                      item.active ? 'font-semibold text-white' : 'font-medium text-[#EFEFF1]/72 hover:text-white'
                    }`}
                  >
                    {item.label}
                    {'isStudio' in item && item.isStudio ? (
                      <span aria-hidden="true" className="ml-1.5 inline-block size-1.5 rounded-full bg-[#FF58AE]" />
                    ) : null}
                  </span>
                ))}
              </nav>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              <div className="hidden items-center gap-2 rounded-full border border-white/[0.14] bg-white/[0.05] px-3.5 py-1.5 text-xs text-[#D4D4D8] xl:flex">
                <span aria-hidden="true" className="text-[#A1A1AA]">⌕</span>
                <span>{STUDY_FIXTURE.searchPlaceholder}</span>
              </div>
              {!signedIn ? (
                <div className="hidden items-center gap-0.5 rounded-full border border-white/[0.12] bg-[#17171C]/90 p-0.5 text-[11px] font-semibold sm:flex">
                  <span className="inline-flex h-7 items-center rounded-full bg-[#EFEFF1] px-2.5 text-[#09090B]">
                    개인
                  </span>
                  <span className="inline-flex h-7 items-center rounded-full px-2.5 text-[#EFEFF1]/65">
                    브랜드
                  </span>
                </div>
              ) : null}
              <span className="hidden text-xs font-medium text-[#A1A1AA] md:inline">KO</span>
              {signedIn ? (
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-9 items-center rounded-full border border-white/[0.14] bg-[#17171C] px-3.5 text-xs font-semibold text-white">
                    내 결과물
                  </span>
                  <span className="flex size-8 items-center justify-center rounded-full bg-[#EFEFF1] text-xs font-bold text-[#09090B]">
                    병
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="hidden text-[13px] font-medium text-[#EFEFF1]/85 sm:inline">로그인</span>
                  <span className="inline-flex h-9 items-center rounded-full bg-white px-4 text-[13px] font-semibold text-[#09090B]">
                    시작하기
                  </span>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Hero Content + Interactive Right Capability Rail */}
        <div className="relative z-10 mx-auto max-w-[1440px] px-5 pt-14 pb-12 sm:px-8 lg:pt-20 lg:pb-16">
          <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1.2fr)_minmax(290px,0.8fr)] lg:gap-12">
            {/* Left Copy Block */}
            <div className="space-y-5">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.14] bg-white/[0.06] px-3.5 py-1.5 text-xs text-[#E4E4E7] backdrop-blur-sm">
                <span className="size-1.5 rounded-full bg-[#FF58AE]" />
                <span>{activeScene.tag}</span>
                <span className="text-white/35">·</span>
                <span className="text-[#A1A1AA]">{activeScene.title}</span>
              </div>

              <h1 className="text-[clamp(2rem,4.2vw,3.75rem)] leading-[1.06] font-bold tracking-[-0.04em] text-white break-keep md:whitespace-nowrap">
                {STUDY_FIXTURE.headline}
              </h1>

              <p className="max-w-xl text-sm leading-relaxed text-[#D4D4D8] break-keep sm:text-[15px]">
                {STUDY_FIXTURE.subcopy}
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center rounded-full bg-[#FF58AE] px-6 text-sm font-bold text-[#09090B] transition-colors hover:bg-[#FF389F]"
                >
                  {STUDY_FIXTURE.primaryCta}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveId('campaign')}
                  className="inline-flex min-h-11 items-center rounded-full border border-white/[0.2] bg-white/[0.06] px-5 text-sm font-semibold text-white backdrop-blur-sm transition-colors hover:border-white/45"
                >
                  {STUDY_FIXTURE.secondaryCta}
                </button>
              </div>

              {/* Compact Selfie → Live Scene Proof Pill */}
              <div className="inline-flex max-w-lg items-center gap-3 rounded-2xl border border-white/[0.12] bg-[#101013]/85 p-2.5 pr-4 backdrop-blur-md">
                {/* eslint-disable-next-line @next/next/no-img-element -- LOOM study asset */}
                <img
                  src={activeScene.selfie}
                  alt="참여 크리에이터 정면 사진"
                  className="size-11 shrink-0 rounded-xl object-cover"
                />
                <span aria-hidden="true" className="text-xs font-bold text-[#FF58AE]">→</span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-white">
                    정면 사진 1장 · {activeScene.title}
                  </p>
                  <p className="line-clamp-1 text-[11px] text-[#A1A1AA]">{activeScene.note}</p>
                </div>
              </div>
            </div>

            {/* Right Interactive Capability Rail (Magnific-style, upgraded to live-swap video) */}
            <div className="space-y-2 lg:pl-6">
              <p className="mb-2 text-[11px] font-semibold tracking-wide text-[#A1A1AA]">
                장면을 선택해 바로 미리보기
              </p>
              {STUDY_FIXTURE.scenes.map((scene) => {
                const active = scene.id === activeScene.id;
                return (
                  <button
                    key={scene.id}
                    type="button"
                    onMouseEnter={() => setActiveId(scene.id)}
                    onClick={() => setActiveId(scene.id)}
                    className={`group flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-all ${
                      active ? 'bg-white/[0.09]' : 'hover:bg-white/[0.04]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`text-xs transition-opacity ${
                        active ? 'text-[#FF58AE] opacity-100' : 'text-white/30 opacity-0 group-hover:opacity-60'
                      }`}
                    >
                      ▶
                    </span>
                    <span
                      className={`text-lg font-bold tracking-[-0.025em] transition-colors sm:text-2xl ${
                        active ? 'text-white' : 'text-white/38 group-hover:text-white/75'
                      }`}
                    >
                      {scene.capability}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Bottom Proof Strip (Permitted Track Record ONLY) */}
          <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-5 text-xs text-[#A1A1AA]">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
              {STUDY_FIXTURE.proofStrip.map((item) => (
                <span key={item} className="font-medium text-[#D4D4D8]">
                  {item}
                </span>
              ))}
            </div>
            <span className="text-[11px] text-[#A1A1AA]">
              AI 영상은 완벽하지 않을 수 있어요 · 본인 권리가 있는 사진으로 제작
            </span>
          </div>
        </div>
      </div>

      {/* Seamless Transition into Consumer White Format Wall */}
      <section className="mx-auto max-w-[1440px] px-5 py-8 sm:px-8">
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold text-[#09090B]">지금 바로 내 얼굴로 만들 수 있는 인기 장면</p>
          <span className="text-xs font-medium text-[#63636B]">전체 포맷 보기 →</span>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {STUDY_FIXTURE.scenes.slice(0, 4).map((scene) => (
            <button
              key={scene.id}
              type="button"
              onClick={() => setActiveId(scene.id)}
              className={`group overflow-hidden rounded-2xl border text-left transition-colors ${
                activeScene.id === scene.id
                  ? 'border-[#09090B] bg-[#F6F6F7]'
                  : 'border-[#09090B]/[0.08] bg-white hover:border-[#09090B]/30'
              }`}
            >
              <div className="aspect-[16/10] w-full overflow-hidden bg-[#101013]">
                {/* eslint-disable-next-line @next/next/no-img-element -- LOOM study poster */}
                <img
                  src={scene.poster}
                  alt={scene.title}
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
              </div>
              <div className="p-3">
                <p className="truncate text-xs font-semibold text-[#09090B]">{scene.title}</p>
                <p className="mt-0.5 truncate text-[11px] text-[#63636B]">{scene.tag}</p>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
