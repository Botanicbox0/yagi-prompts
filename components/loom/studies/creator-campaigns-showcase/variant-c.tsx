'use client';

import { useState } from 'react';
import { STUDY_FIXTURE } from './fixture';

export default function VariantC({ state }: { state: string }) {
  const [activeStepIdx, setActiveStepIdx] = useState<number>(1);
  const isEmptyLive = state === 'empty-live';
  const isVirtualView = state === 'virtual-creator';

  const openCampaigns = STUDY_FIXTURE.campaigns.filter((c) => c.track === 'open');
  const seedingCampaigns = STUDY_FIXTURE.campaigns.filter((c) => c.track === 'seeding');
  const previewCampaign = STUDY_FIXTURE.campaigns[activeStepIdx] ?? STUDY_FIXTURE.campaigns[0]!;

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      <div className="mx-auto max-w-[1320px] px-5 pt-10 pb-20 sm:px-8">
        <header className="max-w-2xl space-y-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F6F6F7] px-3 py-1 text-xs font-semibold text-[#09090B]">
            <span className="size-1.5 rounded-full bg-[#FF58AE]" />
            배송 0일 · 촬영 0회 · 내 사진 1장 브랜드 협업
          </span>
          <h1 className="text-[clamp(1.9rem,3.6vw,2.85rem)] leading-[1.08] font-bold tracking-[-0.035em] break-keep">
            {STUDY_FIXTURE.heading}
          </h1>
          <p className="text-sm leading-relaxed text-[#63636B] break-keep">
            {STUDY_FIXTURE.subheading}
          </p>
        </header>

        {/* Interactive 3-Step Walkthrough (Magnific Illusion Style) */}
        <section className="mt-8 grid gap-6 rounded-3xl border border-[#09090B]/[0.08] bg-[#F6F6F7] p-5 sm:p-7 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.15fr)]">
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-[#63636B]">각 단계를 눌러 실제 진행 화면을 미리 보세요</p>
            {STUDY_FIXTURE.steps.map((st, idx) => {
              const active = idx === activeStepIdx;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setActiveStepIdx(idx)}
                  className={`w-full rounded-2xl border p-4 text-left transition-all ${
                    active
                      ? 'border-[#09090B] bg-white'
                      : 'border-transparent bg-white/55 hover:border-[#09090B]/20 hover:bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-mono text-[11px] font-bold ${
                        active ? 'text-[#FF58AE]' : 'text-[#63636B]'
                      }`}
                    >
                      {st.stepLabel}
                    </span>
                    <span className="text-[11px] font-medium text-[#63636B]">{st.highlightMetric}</span>
                  </div>
                  <h2 className="mt-1 text-sm font-bold text-[#09090B]">{st.title}</h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#52525B]">{st.summary}</p>
                </button>
              );
            })}
          </div>

          {/* Right Live Stage Synced to Active Step */}
          <div className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[#09090B]/[0.09] bg-[#08080A] text-[#EFEFF1]">
            <div className="relative aspect-[16/10] w-full">
              <video
                key={previewCampaign.outputVideo}
                src={previewCampaign.outputVideo}
                poster={previewCampaign.outputPoster}
                autoPlay
                muted
                loop
                playsInline
                className="h-full w-full object-cover"
              />
              <div className="absolute top-3.5 left-3.5 flex items-center gap-2 rounded-2xl bg-[#09090B]/80 p-2 pr-3.5 text-xs backdrop-blur-md">
                {/* eslint-disable-next-line @next/next/no-img-element -- step selfie */}
                <img
                  src={previewCampaign.creatorSelfie}
                  alt={previewCampaign.creatorName}
                  className="size-9 rounded-xl object-cover"
                />
                <div>
                  <p className="text-[10px] text-[#A1A1AA]">
                    {STUDY_FIXTURE.steps[activeStepIdx]!.stepLabel} · {previewCampaign.brandCategory}
                  </p>
                  <p className="font-semibold text-white">{previewCampaign.title}</p>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-xs">
              <div>
                <p className="font-bold text-white">{previewCampaign.rewardLabel}</p>
                <p className="text-[#A1A1AA]">{previewCampaign.deliverableSummary}</p>
              </div>
              <button
                type="button"
                className="rounded-full bg-[#FF58AE] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-[#FF389F]"
              >
                {isEmptyLive ? '오픈 알림 받기' : '내 사진으로 참여하기'}
              </button>
            </div>
          </div>
        </section>

        {/* Dual Rail: Open Campaigns (Anyone) vs Influencer Seeding (3,000+) */}
        <div className="mt-10 grid gap-8 lg:grid-cols-2">
          {/* Open Rail */}
          <section className="space-y-3.5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold tracking-tight text-[#09090B]">팔로워 무관 · 오픈 캠페인</h2>
                <p className="text-xs text-[#63636B]">누구나 내 사진으로 바로 챌린지에 참여하고 상금을 받아요.</p>
              </div>
              <span className="rounded-full bg-[#F6F6F7] px-3 py-1 text-xs font-semibold text-[#09090B]">
                {openCampaigns.length}건
              </span>
            </div>
            {openCampaigns.map((camp) => (
              <article
                key={camp.id}
                className="flex items-center gap-4 rounded-2xl border border-[#09090B]/[0.09] bg-white p-3.5"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- open thumb */}
                <img
                  src={camp.outputPoster}
                  alt={camp.title}
                  className="h-24 w-20 shrink-0 rounded-xl object-cover"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2 text-[11px] text-[#63636B]">
                    <span>{camp.formatLabel}</span>
                    <span>·</span>
                    <span className="font-semibold text-[#09090B]">
                      {isEmptyLive ? '예시 포맷' : camp.deadlineLabel}
                    </span>
                  </div>
                  <h3 className="truncate text-sm font-bold text-[#09090B]">{camp.title}</h3>
                  <p className="text-sm font-bold text-[#09090B]">{camp.rewardLabel}</p>
                  <p className="truncate text-xs text-[#63636B]">{camp.slotsLabel}</p>
                </div>
              </article>
            ))}
          </section>

          {/* Seeding Rail */}
          <section className="space-y-3.5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold tracking-tight text-[#09090B]">
                  인플루언서 원고료 시딩 {isVirtualView ? '· 버추얼 계정 환영' : ''}
                </h2>
                <p className="text-xs text-[#63636B]">
                  인스타그램 계정을 연결하면 실사·AI 버추얼 페르소나 모두 원고료 캠페인에 지원할 수 있어요.
                </p>
              </div>
              <span className="rounded-full bg-[#09090B] px-3 py-1 text-xs font-semibold text-white">
                {seedingCampaigns.length}건
              </span>
            </div>
            <div className="space-y-3">
              {seedingCampaigns.map((camp) => (
                <article
                  key={camp.id}
                  className="flex items-center gap-4 rounded-2xl border border-[#09090B]/[0.09] bg-white p-3.5"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- seeding thumb */}
                  <img
                    src={camp.outputPoster}
                    alt={camp.title}
                    className="h-20 w-16 shrink-0 rounded-xl object-cover"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#63636B]">
                      <span>{camp.brandCategory}</span>
                      <span className="font-semibold text-[#09090B]">
                        {isEmptyLive ? '예시 포맷' : camp.deadlineLabel}
                      </span>
                    </div>
                    <h3 className="truncate text-sm font-bold text-[#09090B]">{camp.title}</h3>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-[#09090B]">{camp.rewardLabel}</span>
                      <span className="text-[11px] text-[#63636B]">{camp.slotsLabel}</span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
