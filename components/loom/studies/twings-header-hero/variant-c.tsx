'use client';

import { useEffect, useState } from 'react';
import { TwingsLogo } from '@/components/brand/twings-mark';
import { STUDY_FIXTURE } from './fixture';

export default function VariantC({ state }: { state: string }) {
  const [activeId, setActiveId] = useState<string>('runway');
  const signedIn = state === 'signed-in';

  useEffect(() => {
    setActiveId(state === 'campaign-focus' ? 'campaign' : 'runway');
  }, [state]);

  const activeScene = STUDY_FIXTURE.scenes.find((s) => s.id === activeId) ?? STUDY_FIXTURE.scenes[0]!;
  const featuredTabs = [
    STUDY_FIXTURE.scenes[0]!,
    STUDY_FIXTURE.scenes[2]!,
    STUDY_FIXTURE.scenes[3]!,
    STUDY_FIXTURE.scenes[4]!,
  ];

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      {/* Magnific-Style Clean White Top Bar */}
      <header className="border-b border-[#09090B]/[0.08] bg-white">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-5 sm:px-8">
          <div className="flex min-w-0 items-center gap-7 xl:gap-9">
            <a href="/ko" className="inline-flex shrink-0 items-center text-[#09090B]">
              <TwingsLogo size={20} />
            </a>
            <nav aria-label="주 메뉴" className="hidden items-center gap-6 lg:flex xl:gap-7">
              {STUDY_FIXTURE.navLinks.map((item) => (
                <span
                  key={item.label}
                  className={`inline-flex cursor-pointer items-center text-[13.5px] tracking-[-0.01em] whitespace-nowrap ${
                    item.active ? 'font-semibold text-[#09090B]' : 'font-medium text-[#52525B] hover:text-[#09090B]'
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
            {!signedIn ? (
              <div className="hidden items-center gap-0.5 rounded-full border border-[#09090B]/[0.08] bg-[#F4F4F5] p-0.5 text-[11px] font-semibold sm:flex">
                <span className="inline-flex h-7 items-center rounded-full bg-[#09090B] px-2.5 text-white">개인</span>
                <span className="inline-flex h-7 items-center rounded-full px-2.5 text-[#52525B]">브랜드</span>
              </div>
            ) : null}
            <span className="hidden text-xs font-medium text-[#63636B] md:inline">KO</span>
            {signedIn ? (
              <span className="inline-flex h-9 items-center rounded-full border border-[#09090B]/15 bg-[#F6F6F7] px-3.5 text-xs font-semibold">
                내 결과물
              </span>
            ) : (
              <span className="inline-flex h-9 items-center rounded-full bg-[#09090B] px-4 text-[13px] font-semibold text-white">
                로그인
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Centered Single-Line Atelier Masthead (Inspired by Magnific Subpages) */}
      <main className="mx-auto max-w-[1220px] px-5 pt-11 pb-16 sm:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <h1 className="text-[clamp(2rem,4.3vw,3.6rem)] leading-[1.06] font-bold tracking-[-0.04em] text-[#09090B] break-keep md:whitespace-nowrap">
            {STUDY_FIXTURE.headline}
          </h1>
          <p className="mx-auto mt-3.5 max-w-xl text-sm leading-relaxed text-[#63636B] break-keep sm:text-[15px]">
            {STUDY_FIXTURE.subcopy}
          </p>

          {/* 4-Tab Interactive Mode Switcher */}
          <div className="mt-6 inline-flex flex-wrap items-center justify-center gap-1.5 rounded-2xl bg-[#F6F6F7] p-1.5">
            {featuredTabs.map((scene) => {
              const active = scene.id === activeScene.id;
              return (
                <button
                  key={scene.id}
                  type="button"
                  onClick={() => setActiveId(scene.id)}
                  className={`rounded-xl px-4 py-2 text-xs font-semibold transition-colors sm:text-[13px] ${
                    active ? 'bg-[#09090B] text-white' : 'text-[#52525B] hover:text-[#09090B]'
                  }`}
                >
                  {scene.tabLabel}
                </button>
              );
            })}
          </div>
        </div>

        {/* Interactive Input → Live Output Cinema Stage */}
        <section className="mt-7 overflow-hidden rounded-3xl border border-[#09090B]/[0.08] bg-[#08080A] text-[#EFEFF1]">
          <div className="grid lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.45fr)]">
            <div className="flex flex-col justify-between gap-6 p-6 sm:p-8">
              <div className="space-y-4">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3 py-1 text-[11px] font-semibold text-[#E4E4E7]">
                  <span className="size-1.5 rounded-full bg-[#FF58AE]" />
                  {activeScene.tag}
                </span>
                <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
                  {activeScene.title}
                </h2>
                <p className="text-xs leading-relaxed text-[#A1A1AA] sm:text-sm">
                  {activeScene.note}
                </p>

                {/* Input Card */}
                <div className="rounded-2xl border border-white/[0.08] bg-[#101013] p-3.5">
                  <p className="text-[11px] font-semibold text-[#A1A1AA]">입력 · 정면 사진 1장</p>
                  <div className="mt-2.5 flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element -- LOOM selfie input */}
                    <img
                      src={activeScene.selfie}
                      alt="참여 크리에이터 정면 사진"
                      className="size-14 rounded-xl object-cover"
                    />
                    <div className="min-w-0 text-xs">
                      <p className="font-semibold text-white">{activeScene.creatorHandle}</p>
                      <p className="mt-0.5 text-[11px] text-[#A1A1AA]">
                        {activeScene.rewardHint ?? '얼굴·피부톤 유지 · 720p 기본 완성'}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center rounded-full bg-[#FF58AE] px-5 text-xs font-bold text-[#09090B] transition-colors hover:bg-[#FF389F] sm:text-sm"
                >
                  {activeScene.ctaLabel}
                </button>
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center rounded-full border border-white/[0.16] px-4 text-xs font-semibold text-white hover:border-white/40"
                >
                  다른 포맷 둘러보기
                </button>
              </div>
            </div>

            <div className="relative min-h-[300px] bg-[#101013] sm:min-h-[380px]">
              <video
                key={activeScene.video}
                src={activeScene.video}
                poster={activeScene.poster}
                autoPlay
                muted
                loop
                playsInline
                className="h-full w-full object-cover"
              />
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
