'use client';

import { useState } from 'react';
import { STUDY_FIXTURE } from './fixture';

export default function VariantB({ state }: { state: string }) {
  const [selectedId, setSelectedId] = useState<string>('fashion-lookbook');
  const isEmptyLive = state === 'empty-live';
  const isVirtualView = state === 'virtual-creator';

  const selected = STUDY_FIXTURE.campaigns.find((c) => c.id === selectedId) ?? STUDY_FIXTURE.campaigns[0]!;

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      <div className="mx-auto max-w-[1380px] px-5 pt-10 pb-20 sm:px-8">
        {/* Visual-First Lookbook Header */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-2">
            <h1 className="text-[clamp(1.9rem,3.6vw,2.8rem)] leading-[1.08] font-bold tracking-[-0.035em] break-keep">
              내 사진 1장으로, 네 가지 브랜드 캠페인의 주인공
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-[#63636B] break-keep">
              {STUDY_FIXTURE.subheading}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="inline-flex min-h-10 items-center rounded-full bg-[#FF58AE] px-5 text-xs font-bold text-[#09090B] hover:bg-[#FF389F]"
            >
              {isEmptyLive ? '다음 캠페인 알림 받기' : '내 사진 등록하고 지원하기'}
            </button>
            <span className="rounded-full border border-[#09090B]/12 px-3.5 py-2 text-xs font-medium text-[#52525B]">
              {isVirtualView ? '버추얼·멀티 계정 참여 가능' : '제품 배송 대기 0일'}
            </span>
          </div>
        </div>

        {/* 4-Column Autoplay 9:16 Portrait Lookbook Wall */}
        <div className="mt-7 grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          {STUDY_FIXTURE.campaigns.map((camp) => {
            const active = camp.id === selected.id;
            return (
              <button
                key={camp.id}
                type="button"
                onClick={() => setSelectedId(camp.id)}
                className={`group relative overflow-hidden rounded-3xl border text-left transition-all ${
                  active
                    ? 'border-[#09090B] ring-2 ring-[#09090B]'
                    : 'border-[#09090B]/[0.08] hover:border-[#09090B]/40'
                }`}
              >
                <div className="relative aspect-[9/14] w-full bg-[#101013]">
                  <video
                    src={camp.outputVideo}
                    poster={camp.outputPoster}
                    autoPlay
                    muted
                    loop
                    playsInline
                    className="h-full w-full object-cover"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-black/25" />

                  {/* Top Selfie Input Chip */}
                  <div className="absolute top-3 left-3 flex items-center gap-1.5 rounded-full bg-black/70 p-1 pr-2.5 text-white backdrop-blur-md">
                    {/* eslint-disable-next-line @next/next/no-img-element -- selfie badge */}
                    <img
                      src={camp.creatorSelfie}
                      alt={camp.creatorName}
                      className="size-6 rounded-full object-cover"
                    />
                    <span className="text-[10px] font-semibold">사진 1장</span>
                  </div>

                  <span className="absolute top-3 right-3 rounded-full bg-white/95 px-2.5 py-1 text-[10px] font-bold text-[#09090B]">
                    {isEmptyLive ? '예시 포맷' : camp.deadlineLabel}
                  </span>

                  {/* Bottom Cash Payout + Title */}
                  <div className="absolute inset-x-0 bottom-0 p-4 text-white">
                    <span className="inline-block rounded-full bg-[#FF58AE] px-2.5 py-0.5 text-[10px] font-bold text-[#09090B]">
                      {camp.rewardLabel}
                    </span>
                    <p className="mt-2 text-sm font-bold leading-snug">{camp.title}</p>
                    <p className="mt-0.5 text-[11px] text-white/75">{camp.brandCategory} · {camp.formatLabel}</p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Inline "이 캠페인, 어떻게 작동하나요?" Interactive Drawer */}
        <section className="mt-6 rounded-3xl border border-[#09090B]/[0.09] bg-[#F6F6F7] p-5 sm:p-7">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-[#09090B] px-3 py-1 text-[11px] font-bold text-white">
                  선택한 캠페인 미리보기
                </span>
                <span className="text-xs font-semibold text-[#63636B]">{selected.trackBadge}</span>
              </div>
              <h2 className="text-xl font-bold tracking-tight text-[#09090B]">{selected.title}</h2>
              <p className="text-sm leading-relaxed text-[#52525B]">{selected.howItWorksNote}</p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {selected.hashtags.map((tag) => (
                  <span key={tag} className="rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-[#52525B]">
                    {tag}
                  </span>
                ))}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              {STUDY_FIXTURE.steps.map((st) => (
                <div key={st.id} className="rounded-2xl border border-[#09090B]/[0.07] bg-white p-4">
                  <p className="font-mono text-[10px] font-bold text-[#63636B]">{st.stepLabel}</p>
                  <p className="mt-1 text-xs font-bold text-[#09090B]">{st.title}</p>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-[#63636B]">{st.summary}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#09090B]/[0.08] pt-4 text-xs">
            <div className="flex flex-wrap items-center gap-3 text-[#52525B]">
              <strong className="text-[#09090B]">{selected.rewardLabel}</strong>
              <span>· {selected.slotsLabel}</span>
              <span>· {selected.deliverableSummary}</span>
            </div>
            <button
              type="button"
              className="rounded-full bg-[#09090B] px-5 py-2 text-xs font-bold text-white hover:bg-[#27272A]"
            >
              {isEmptyLive ? '오픈 알림 예약' : '이 캠페인에 바로 지원 →'}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
