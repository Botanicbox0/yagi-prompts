'use client';

import { useEffect, useState } from 'react';
import { TwingsLogo } from '@/components/brand/twings-mark';
import { STUDY_FIXTURE } from './fixture';

export default function VariantD({ state }: { state: string }) {
  const [track, setTrack] = useState<'create' | 'campaign'>('create');
  const signedIn = state === 'signed-in';

  useEffect(() => {
    setTrack(state === 'campaign-focus' ? 'campaign' : 'create');
  }, [state]);

  const activeScene =
    track === 'campaign' ? STUDY_FIXTURE.scenes[3]! : STUDY_FIXTURE.scenes[0]!;

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      {/* Magnific-Inspired Left-Aligned Nav Bar */}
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
            <span className="hidden text-xs font-medium text-[#63636B] md:inline">EN | KO</span>
            {signedIn ? (
              <span className="inline-flex h-9 items-center rounded-full border border-[#09090B]/15 bg-[#F6F6F7] px-3.5 text-xs font-semibold">
                내 결과물
              </span>
            ) : (
              <span className="inline-flex h-9 items-center rounded-full bg-[#09090B] px-4 text-[13px] font-semibold text-white">
                시작하기
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Dual-Track Editorial Masthead + Bento Showcase */}
      <main className="mx-auto max-w-[1440px] px-5 pt-9 pb-14 sm:px-8">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-3">
            <h1 className="text-[clamp(2rem,4vw,3.4rem)] leading-[1.06] font-bold tracking-[-0.04em] text-[#09090B] break-keep md:whitespace-nowrap">
              {STUDY_FIXTURE.headline}
            </h1>
            <p className="max-w-xl text-sm leading-relaxed text-[#63636B] break-keep sm:text-[15px]">
              {STUDY_FIXTURE.subcopy}
            </p>
          </div>

          {/* 2-Track Interactive Dock */}
          <div
            role="tablist"
            aria-label="경험 트랙 전환"
            className="inline-flex self-start rounded-full border border-[#09090B]/[0.09] bg-[#F6F6F7] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={track === 'create'}
              onClick={() => setTrack('create')}
              className={`min-h-9 rounded-full px-4 text-xs font-bold transition-colors ${
                track === 'create' ? 'bg-[#09090B] text-white' : 'text-[#52525B] hover:text-[#09090B]'
              }`}
            >
              내 콘텐츠 만들기
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={track === 'campaign'}
              onClick={() => setTrack('campaign')}
              className={`min-h-9 rounded-full px-4 text-xs font-bold transition-colors ${
                track === 'campaign' ? 'bg-[#09090B] text-white' : 'text-[#52525B] hover:text-[#09090B]'
              }`}
            >
              브랜드와 협업하기
            </button>
          </div>
        </div>

        {/* Live Bento Showcase */}
        <div className="mt-7 grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.95fr)]">
          {/* Primary Cinema Card */}
          <div className="relative min-h-[340px] overflow-hidden rounded-3xl border border-[#09090B]/[0.08] bg-[#08080A] text-white sm:min-h-[420px]">
            <video
              key={activeScene.video}
              src={activeScene.video}
              poster={activeScene.poster}
              autoPlay
              muted
              loop
              playsInline
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08080A]/88 via-[#08080A]/20 to-transparent" />

            <div className="relative z-10 flex h-full flex-col justify-between p-5 sm:p-7">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#09090B]/70 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-md">
                  <span className="size-1.5 rounded-full bg-[#FF58AE]" />
                  {activeScene.tag}
                </span>
                <div className="flex items-center gap-2 rounded-full bg-[#09090B]/70 p-1 pr-3 text-[11px] text-white backdrop-blur-md">
                  {/* eslint-disable-next-line @next/next/no-img-element -- LOOM creator face */}
                  <img
                    src={activeScene.selfie}
                    alt="크리에이터 얼굴"
                    className="size-6 rounded-full object-cover"
                  />
                  <span>사진 1장 반영</span>
                </div>
              </div>

              <div className="space-y-3">
                <h2 className="text-xl font-bold tracking-tight sm:text-2xl">{activeScene.title}</h2>
                <p className="max-w-md text-xs leading-relaxed text-[#E4E4E7] sm:text-sm">{activeScene.note}</p>
                <button
                  type="button"
                  className="inline-flex min-h-10 items-center rounded-full bg-[#FF58AE] px-5 text-xs font-bold text-[#09090B] hover:bg-[#FF389F] sm:text-sm"
                >
                  {activeScene.ctaLabel}
                </button>
              </div>
            </div>
          </div>

          {/* Right Dual Value Stack */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
            <div className="flex flex-col justify-between rounded-3xl border border-[#09090B]/[0.08] bg-[#F6F6F7] p-5 sm:p-6">
              <div>
                <p className="text-[11px] font-semibold text-[#63636B]">개인 크리에이터 제작</p>
                <h3 className="mt-1.5 text-lg font-bold tracking-tight text-[#09090B]">
                  트렌드 릴스 · 5컷 화보 · Twing Studio
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-[#52525B]">
                  검증된 숏폼 템플릿에 내 얼굴을 바로 넣거나, 레퍼런스 영상·의상으로 나만의 장면을 연출합니다.
                </p>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2">
                {STUDY_FIXTURE.scenes.slice(0, 3).map((scene) => (
                  <div key={scene.id} className="overflow-hidden rounded-xl bg-[#101013]">
                    {/* eslint-disable-next-line @next/next/no-img-element -- LOOM mini thumb */}
                    <img src={scene.poster} alt={scene.title} className="aspect-[4/5] w-full object-cover" />
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-3xl border border-[#09090B]/[0.08] bg-[#09090B] p-5 text-[#EFEFF1] sm:p-6">
              <div>
                <p className="text-[11px] font-semibold text-[#FF8DC7]">브랜드 AI 콘텐츠 협업</p>
                <h3 className="mt-1.5 text-lg font-bold tracking-tight text-white">
                  택배·촬영 없이 사진 1장으로 브랜드 캠페인 참여
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-[#A1A1AA]">
                  모집 중인 브랜드 캠페인을 고르고 내 얼굴로 브랜드 릴스를 완성해 게시하면 원고료를 정산받습니다.
                </p>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-3.5 text-[11px] text-[#D4D4D8]">
                <span>글로벌 AI 플랫폼 · 영상 9편 · 200만 뷰+</span>
                <button
                  type="button"
                  onClick={() => setTrack('campaign')}
                  className="font-semibold text-white underline underline-offset-4"
                >
                  협업 장면 보기 →
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
