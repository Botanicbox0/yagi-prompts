'use client';

import { useEffect, useState } from 'react';
import { TwingsLogo } from '@/components/brand/twings-mark';
import { STUDY_FIXTURE } from './fixture';

export default function VariantB({ state }: { state: string }) {
  const [selectedId, setSelectedId] = useState<string>('runway');
  const [showSelfiePip, setShowSelfiePip] = useState<boolean>(true);
  const signedIn = state === 'signed-in';

  useEffect(() => {
    setSelectedId(state === 'campaign-focus' ? 'campaign' : 'runway');
  }, [state]);

  const lead = STUDY_FIXTURE.scenes.find((s) => s.id === selectedId) ?? STUDY_FIXTURE.scenes[0]!;
  const sideCards = STUDY_FIXTURE.scenes.filter((s) => s.id !== lead.id).slice(0, 2);

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      {/* Consumer White Magnific-Proportioned Navigation */}
      <header className="sticky top-0 z-20 border-b border-[#09090B]/[0.08] bg-white/88 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-5 sm:px-8">
          <div className="flex min-w-0 items-center gap-7 xl:gap-9">
            <a href="/ko" className="inline-flex shrink-0 items-center text-[#09090B]">
              <TwingsLogo size={20} />
            </a>
            <nav aria-label="주 메뉴" className="hidden items-center gap-6 lg:flex xl:gap-7">
              {STUDY_FIXTURE.navLinks.map((item) => (
                <span
                  key={item.label}
                  className={`inline-flex cursor-pointer items-center text-[13.5px] tracking-[-0.01em] whitespace-nowrap transition-colors ${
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
              <div className="flex items-center gap-2">
                <span className="inline-flex h-9 items-center rounded-full border border-[#09090B]/15 bg-[#F6F6F7] px-3.5 text-xs font-semibold text-[#09090B]">
                  내 결과물
                </span>
                <span className="flex size-8 items-center justify-center rounded-full bg-[#09090B] text-xs font-bold text-white">
                  병
                </span>
              </div>
            ) : (
              <span className="inline-flex h-9 items-center rounded-full bg-[#09090B] px-4 text-[13px] font-semibold text-white">
                로그인
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Editorial Asymmetric Split Hero */}
      <main className="mx-auto max-w-[1440px] px-5 pt-10 pb-14 sm:px-8 lg:pt-14">
        <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1.02fr)_minmax(0,1.15fr)] lg:gap-12">
          {/* Left Editorial Masthead */}
          <div className="space-y-5">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#09090B]/[0.09] bg-[#F6F6F7] px-3.5 py-1.5 text-xs font-medium text-[#09090B]">
              <span className="size-1.5 rounded-full bg-[#FF58AE]" />
              <span>개인 콘텐츠 제작 &amp; 브랜드 캠페인 협업</span>
            </div>

            <h1 className="text-[clamp(2rem,3.9vw,3.5rem)] leading-[1.08] font-bold tracking-[-0.04em] text-[#09090B] break-keep md:whitespace-nowrap">
              {STUDY_FIXTURE.headline}
            </h1>

            <p className="max-w-lg text-sm leading-relaxed text-[#63636B] break-keep sm:text-[15px]">
              {STUDY_FIXTURE.subcopy}
            </p>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                className="inline-flex min-h-11 items-center rounded-full bg-[#FF58AE] px-6 text-sm font-bold text-[#09090B] transition-colors hover:bg-[#FF389F]"
              >
                {STUDY_FIXTURE.primaryCta}
              </button>
              <button
                type="button"
                onClick={() => setSelectedId('campaign')}
                className="inline-flex min-h-11 items-center rounded-full border border-[#09090B]/15 bg-white px-5 text-sm font-semibold text-[#09090B] transition-colors hover:border-[#09090B]/40"
              >
                {STUDY_FIXTURE.secondaryCta}
              </button>
            </div>

            {/* Category Quick Switch + Selfie PIP Toggle */}
            <div className="space-y-3 border-t border-[#09090B]/[0.08] pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#09090B]">장면 바꿔보기</span>
                <button
                  type="button"
                  onClick={() => setShowSelfiePip((v) => !v)}
                  className="text-xs font-medium text-[#63636B] underline underline-offset-4 hover:text-[#09090B]"
                >
                  {showSelfiePip ? '원본 셀카 비교 숨기기' : '원본 셀카 비교 보기'}
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {STUDY_FIXTURE.scenes.map((scene) => (
                  <button
                    key={scene.id}
                    type="button"
                    onClick={() => setSelectedId(scene.id)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      lead.id === scene.id
                        ? 'bg-[#09090B] text-white'
                        : 'bg-[#F6F6F7] text-[#52525B] hover:text-[#09090B]'
                    }`}
                  >
                    {scene.tabLabel}
                  </button>
                ))}
              </div>
              <p className="text-xs leading-relaxed text-[#63636B]">{lead.note}</p>
            </div>
          </div>

          {/* Right 3-Card Portrait Showcase (Lead 9:16 + 2 Side Cards) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,0.9fr)]">
            <div className="relative aspect-[9/14] overflow-hidden rounded-3xl border border-[#09090B]/[0.08] bg-[#101013] sm:aspect-[4/5]">
              <video
                key={lead.video}
                src={lead.video}
                poster={lead.poster}
                autoPlay
                muted
                loop
                playsInline
                className="h-full w-full object-cover"
              />
              {showSelfiePip ? (
                <div className="absolute top-3.5 left-3.5 flex items-center gap-2 rounded-2xl border border-white/25 bg-[#09090B]/75 p-1.5 pr-3 text-white backdrop-blur-md">
                  {/* eslint-disable-next-line @next/next/no-img-element -- LOOM selfie pip */}
                  <img
                    src={lead.selfie}
                    alt="입력 사진"
                    className="size-10 rounded-xl object-cover"
                  />
                  <div>
                    <p className="text-[10px] font-medium text-[#D4D4D8]">내 사진 1장 입력</p>
                    <p className="text-[11px] font-semibold text-white">얼굴 그대로 반영</p>
                  </div>
                </div>
              ) : null}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent p-4 text-white">
                <p className="text-[11px] font-medium text-white/75">{lead.tag}</p>
                <p className="mt-0.5 text-base font-bold tracking-tight">{lead.title}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-1">
              {sideCards.map((scene) => (
                <button
                  key={scene.id}
                  type="button"
                  onClick={() => setSelectedId(scene.id)}
                  className="group relative overflow-hidden rounded-3xl border border-[#09090B]/[0.08] bg-[#101013] text-left"
                >
                  <div className="aspect-[4/5] w-full sm:aspect-auto sm:h-full">
                    {/* eslint-disable-next-line @next/next/no-img-element -- LOOM side poster */}
                    <img
                      src={scene.poster}
                      alt={scene.title}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  </div>
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-3.5 text-white">
                    <p className="text-[10px] text-white/75">{scene.tabLabel}</p>
                    <p className="truncate text-xs font-bold">{scene.title}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
