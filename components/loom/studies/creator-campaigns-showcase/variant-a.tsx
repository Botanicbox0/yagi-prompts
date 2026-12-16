'use client';

import { useEffect, useState } from 'react';
import { STUDY_FIXTURE } from './fixture';

export default function VariantA({ state }: { state: string }) {
  const [activeId, setActiveId] = useState<string>('beauty-lipgloss');
  const isEmptyLive = state !== 'recruiting';
  const isVirtualView = state === 'virtual-creator';

  useEffect(() => {
    if (state === 'virtual-creator') {
      setActiveId('fashion-arrival');
    } else {
      setActiveId('beauty-lipgloss');
    }
  }, [state]);

  const active = STUDY_FIXTURE.campaigns.find((c) => c.id === activeId) ?? STUDY_FIXTURE.campaigns[0]!;

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      <div className="mx-auto max-w-[1360px] px-5 pt-10 pb-20 sm:px-8">
        {/* Top Masthead + Moat Badges */}
        <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl space-y-2.5">
            <p className="font-mono text-[11px] font-semibold tracking-wider text-[#63636B] uppercase">
              {STUDY_FIXTURE.eyebrow}
            </p>
            <h1 className="text-[clamp(1.9rem,3.6vw,2.9rem)] leading-[1.08] font-bold tracking-[-0.035em] break-keep">
              {STUDY_FIXTURE.heading}
            </h1>
            <p className="text-sm leading-relaxed text-[#63636B] break-keep sm:text-[15px]">
              {STUDY_FIXTURE.subheading}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {STUDY_FIXTURE.moatBadges.map((badge) => (
              <span
                key={badge}
                className="rounded-full border border-[#09090B]/[0.09] bg-[#F6F6F7] px-3 py-1.5 text-xs font-semibold text-[#09090B]"
              >
                {badge}
              </span>
            ))}
          </div>
        </header>

        {/* Illusion-Style 3-Second Input → Output Interactive Transformation Stage */}
        <section className="mt-8 overflow-hidden rounded-3xl border border-[#09090B]/[0.08] bg-[#08080A] text-[#EFEFF1]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-3.5 sm:px-7">
            <div className="flex flex-wrap items-center gap-1.5">
              {STUDY_FIXTURE.campaigns.map((camp) => (
                <button
                  key={camp.id}
                  type="button"
                  onClick={() => setActiveId(camp.id)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                    active.id === camp.id
                      ? 'bg-[#FF58AE] text-[#09090B]'
                      : 'bg-white/[0.07] text-[#D4D4D8] hover:bg-white/[0.14] hover:text-white'
                  }`}
                >
                  {camp.genreLabel}
                </button>
              ))}
            </div>
            <span className="text-xs font-medium text-[#A1A1AA]">
              장르를 눌러 내 사진이 어떻게 브랜드 릴스로 바뀌는지 확인하세요
            </span>
          </div>

          <div className="grid items-center gap-6 p-5 sm:p-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            {/* Left: Input Equation (Creator Photo + Brand Format) */}
            <div className="space-y-5">
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                <div className="rounded-2xl border border-white/[0.1] bg-[#101013] p-3">
                  <p className="text-[11px] font-semibold text-[#A1A1AA]">1. 내 정면 사진 1장</p>
                  <div className="mt-2 aspect-[4/5] overflow-hidden rounded-xl bg-[#17171C]">
                    {/* eslint-disable-next-line @next/next/no-img-element -- creator ref */}
                    <img
                      src={active.creatorSelfie}
                      alt={active.creatorName}
                      className="h-full w-full object-cover object-top"
                    />
                  </div>
                  <p className="mt-2 truncate text-[11px] font-medium text-[#E4E4E7]">{active.creatorName}</p>
                </div>

                <span
                  aria-hidden="true"
                  className="flex size-8 items-center justify-center rounded-full border border-white/[0.14] bg-[#17171C] text-sm font-bold text-[#FF58AE]"
                >
                  +
                </span>

                <div className="rounded-2xl border border-white/[0.1] bg-[#101013] p-3">
                  <p className="text-[11px] font-semibold text-[#A1A1AA]">2. 브랜드 고정 포맷</p>
                  <div className="mt-2 aspect-[4/5] overflow-hidden rounded-xl bg-[#17171C]">
                    {/* eslint-disable-next-line @next/next/no-img-element -- brand format ref */}
                    <img
                      src={active.productRef}
                      alt={active.productLabel}
                      className="h-full w-full object-cover object-top"
                    />
                  </div>
                  <p className="mt-2 truncate text-[11px] font-medium text-[#E4E4E7]">{active.productLabel}</p>
                </div>
              </div>

              <div className="rounded-2xl border border-white/[0.08] bg-[#101013] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#FF8DC7]">{active.brandCategory}</span>
                  <span className="text-xs font-bold text-white">{active.rewardLabel}</span>
                </div>
                <p className="mt-1.5 text-sm font-bold text-white">{active.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-[#A1A1AA]">{active.howItWorksNote}</p>
              </div>
            </div>

            {/* Right: Live Autoplay Brand Output Video */}
            <div className="relative overflow-hidden rounded-2xl border border-white/[0.12] bg-[#101013]">
              <div className="aspect-[16/10] w-full sm:aspect-[16/11]">
                <video
                  key={active.outputVideo}
                  src={active.outputVideo}
                  poster={active.outputPoster}
                  autoPlay
                  muted
                  loop
                  playsInline
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] bg-[#101013] px-4 py-3 text-xs">
                <div className="flex items-center gap-2">
                  <span className="size-2 rounded-full bg-[#FF58AE]" />
                  <span className="font-semibold text-white">3. 내 얼굴로 완성된 브랜드 릴스</span>
                  <span className="text-[#A1A1AA]">· {active.formatLabel}</span>
                </div>
                <button
                  type="button"
                  className="rounded-full bg-[#FF58AE] px-4 py-1.5 text-xs font-bold text-[#09090B] hover:bg-[#FF389F]"
                >
                  {isEmptyLive ? '새 캠페인 오픈 알림 받기' : '내 사진으로 지원하기'}
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Virtual / Multi-Account Creator Notice (when active) */}
        {isVirtualView ? (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#09090B]/[0.1] bg-[#F6F6F7] px-5 py-4 text-xs">
            <div className="space-y-0.5">
              <p className="font-bold text-[#09090B]">AI 버추얼 인플루언서 · 멀티 인스타그램 계정 운영자 지원</p>
              <p className="text-[#52525B]">
                하나의 본인 인증 번호로 여러 페르소나 계정을 안전하게 연결하고, 각 계정에 맞는 브랜드 캠페인에 참여할 수 있습니다.
              </p>
            </div>
            <span className="rounded-full bg-[#09090B] px-3.5 py-1.5 font-semibold text-white">
              인스타 계정 추가하기
            </span>
          </div>
        ) : null}

        {/* Brandazine-Upgraded Transparent Campaign Brief Cards (No Login Blur) */}
        <section className="mt-10 space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold tracking-tight text-[#09090B]">
                {isEmptyLive ? '이렇게 열립니다 · 브랜드 협업 포맷 예시' : '지금 바로 지원할 수 있는 캠페인'}
              </h2>
              <p className="mt-1 text-xs text-[#63636B]">
                {isEmptyLive
                  ? '현재 공식 모집을 준비 중입니다. 알림을 켜두면 새 캠페인 오픈 시 가장 먼저 안내해 드려요.'
                  : '원고료·제출 규격·잔여 슬롯을 로그인 전에도 전부 공개합니다.'}
              </p>
            </div>
            <span className="text-xs font-medium text-[#63636B]">
              {STUDY_FIXTURE.trackRecord.clientLabel} · 영상 9편 · 200만 뷰+
            </span>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {STUDY_FIXTURE.campaigns.map((camp) => (
              <article
                key={camp.id}
                className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[#09090B]/[0.09] bg-white transition-colors hover:border-[#09090B]/35"
              >
                <div>
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#101013]">
                    {/* eslint-disable-next-line @next/next/no-img-element -- campaign poster */}
                    <img src={camp.outputPoster} alt={camp.title} className="h-full w-full object-cover object-top" />
                    <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
                      <span className="rounded-full bg-[#09090B]/80 px-2.5 py-0.5 text-[10px] font-bold text-white backdrop-blur-sm">
                        {isEmptyLive ? '협업 예시' : camp.deadlineLabel}
                      </span>
                      <span className="rounded-full bg-white/90 px-2.5 py-0.5 text-[10px] font-bold text-[#09090B]">
                        @yunseolfromseoul 예시
                      </span>
                    </div>
                  </div>
                  <div className="space-y-2 p-4">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-[#63636B]">{camp.brandCategory}</span>
                      <span className="font-medium text-[#52525B]">{camp.formatLabel}</span>
                    </div>
                    <h3 className="text-sm font-bold tracking-tight text-[#09090B]">{camp.title}</h3>
                    <p className="text-base font-bold tracking-tight text-[#09090B]">{camp.rewardLabel}</p>
                    <p className="text-xs text-[#63636B]">{camp.deliverableSummary}</p>
                  </div>
                </div>
                <div className="border-t border-[#09090B]/[0.07] px-4 py-3">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium text-[#52525B]">{camp.slotsLabel}</span>
                    <button
                      type="button"
                      onClick={() => setActiveId(camp.id)}
                      className="font-bold text-[#09090B] underline underline-offset-4 hover:text-[#FF58AE]"
                    >
                      {isEmptyLive ? '예시 보기' : '지원하기 →'}
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
