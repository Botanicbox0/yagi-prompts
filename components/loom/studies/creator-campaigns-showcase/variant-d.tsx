'use client';

import { useState } from 'react';
import { STUDY_FIXTURE } from './fixture';

export default function VariantD({ state }: { state: string }) {
  const [genreFilter, setGenreFilter] = useState<string>('all');
  const [previewId, setPreviewId] = useState<string>('beauty-lipgloss');
  const isEmptyLive = state !== 'recruiting';
  const isVirtualView = state === 'virtual-creator';

  const preview = STUDY_FIXTURE.campaigns.find((c) => c.id === previewId) ?? STUDY_FIXTURE.campaigns[0]!;
  const filtered =
    genreFilter === 'all'
      ? STUDY_FIXTURE.campaigns
      : STUDY_FIXTURE.campaigns.filter((c) => c.track === genreFilter);

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      {/* Dark Cinema Header with Permitted Track-Record Proof */}
      <section className="bg-[#08080A] text-[#EFEFF1]">
        <div className="mx-auto max-w-[1360px] px-5 pt-11 pb-12 sm:px-8">
          <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1.15fr)]">
            <div className="space-y-4">
              <p className="font-mono text-[11px] font-semibold tracking-wider text-[#FF8DC7] uppercase">
                {STUDY_FIXTURE.trackRecord.clientLabel}
              </p>
              <h1 className="text-[clamp(1.9rem,3.6vw,3rem)] leading-[1.08] font-bold tracking-[-0.04em] text-white break-keep">
                {STUDY_FIXTURE.heading}
              </h1>
              <p className="max-w-lg text-sm leading-relaxed text-[#A1A1AA] break-keep">
                {STUDY_FIXTURE.subheading}
              </p>

              {/* Permitted Track-Record Proof Grid */}
              <dl className="grid grid-cols-3 gap-3 border-y border-white/[0.08] py-4">
                {STUDY_FIXTURE.trackRecord.metrics.map((m) => (
                  <div key={m.label}>
                    <dt className="text-[11px] text-[#A1A1AA]">{m.label}</dt>
                    <dd className="mt-0.5 text-lg font-bold tracking-tight text-white sm:text-xl">{m.value}</dd>
                  </div>
                ))}
              </dl>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center rounded-full bg-[#FF58AE] px-6 text-xs font-bold text-[#09090B] hover:bg-[#FF389F] sm:text-sm"
                >
                  {isEmptyLive ? '새 캠페인 오픈 알림 신청' : '내 사진으로 캠페인 지원하기'}
                </button>
                <span className="text-xs text-[#A1A1AA]">
                  {isVirtualView
                    ? 'AI 버추얼 인플루언서 · 멀티 인스타 계정 지원'
                    : '새 캠페인 오픈 시 알림으로 먼저 안내'}
                </span>
              </div>
            </div>

            {/* Live Selected Preview Cinema */}
            <div className="overflow-hidden rounded-3xl border border-white/[0.1] bg-[#101013]">
              <div className="relative aspect-[16/10] w-full">
                <video
                  key={preview.outputVideo}
                  src={preview.outputVideo}
                  poster={preview.outputPoster}
                  autoPlay
                  muted
                  loop
                  playsInline
                  className="h-full w-full object-cover"
                />
                <div className="absolute bottom-3 left-3 flex items-center gap-2 rounded-2xl border border-white/15 bg-[#08080A]/80 p-2 pr-3.5 backdrop-blur-md">
                  {/* eslint-disable-next-line @next/next/no-img-element -- preview face */}
                  <img
                    src={preview.creatorSelfie}
                    alt={preview.creatorName}
                    className="size-9 rounded-xl object-cover"
                  />
                  <span aria-hidden="true" className="text-xs font-bold text-[#FF58AE]">+</span>
                  {/* eslint-disable-next-line @next/next/no-img-element -- preview product */}
                  <img
                    src={preview.productRef}
                    alt={preview.productLabel}
                    className="size-9 rounded-xl object-cover"
                  />
                  <div className="pl-1 text-xs">
                    <p className="font-bold text-white">{preview.title}</p>
                    <p className="text-[11px] text-[#D4D4D8]">{preview.rewardLabel}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* High-Density Scannable Brief Board */}
      <section className="mx-auto max-w-[1360px] px-5 py-10 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#09090B]/[0.08] pb-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', `전체 (${STUDY_FIXTURE.campaigns.length})`],
                ['seeding', '원고료 인플루언서 시딩'],
                ['open', '팔로워 무관 오픈 챌린지'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setGenreFilter(key)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  genreFilter === key
                    ? 'bg-[#09090B] text-white'
                    : 'bg-[#F6F6F7] text-[#52525B] hover:text-[#09090B]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="text-xs text-[#63636B]">
            항목을 클릭하면 상단 시네마에서 완성본 릴스를 바로 재생합니다
          </span>
        </div>

        <div className="divide-y divide-[#09090B]/[0.08]">
          {filtered.map((camp) => {
            const active = camp.id === preview.id;
            return (
              <div
                key={camp.id}
                className={`grid items-center gap-4 py-4 transition-colors md:grid-cols-[minmax(0,1.5fr)_minmax(0,0.8fr)_minmax(0,0.9fr)_auto] ${
                  active ? 'bg-[#F6F6F7]/70 px-3 -mx-3 rounded-2xl' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => setPreviewId(camp.id)}
                  className="flex items-center gap-3.5 text-left"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- brief thumb */}
                  <img
                    src={camp.outputPoster}
                    alt={camp.title}
                    className="h-16 w-14 shrink-0 rounded-xl object-cover"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#63636B]">
                      <span>{camp.brandCategory}</span>
                      <span>·</span>
                      <span>{camp.trackBadge}</span>
                    </div>
                    <h2 className="mt-0.5 truncate text-sm font-bold text-[#09090B]">{camp.title}</h2>
                    <p className="mt-0.5 truncate text-xs text-[#63636B]">{camp.deliverableSummary}</p>
                  </div>
                </button>

                <div className="text-xs">
                  <p className="font-semibold text-[#09090B]">{camp.formatLabel}</p>
                  <p className="text-[#63636B]">{camp.slotsLabel}</p>
                </div>

                <div className="text-xs">
                  <p className="text-sm font-bold text-[#09090B]">{camp.rewardLabel}</p>
                  <p className="text-[#63636B]">{isEmptyLive ? '협업 예시 포맷' : `마감 ${camp.deadlineLabel}`}</p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewId(camp.id)}
                    className="rounded-full border border-[#09090B]/15 bg-white px-3.5 py-2 text-xs font-semibold text-[#09090B] hover:border-[#09090B]/40"
                  >
                    시안 보기
                  </button>
                  <button
                    type="button"
                    className="rounded-full bg-[#09090B] px-4 py-2 text-xs font-bold text-white hover:bg-[#27272A]"
                  >
                    {isEmptyLive ? '알림 신청' : '지원'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
