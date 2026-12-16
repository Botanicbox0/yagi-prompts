'use client';

import { useState } from 'react';
import { TwingsLogo } from '@/components/brand/twings-mark';
import { STUDY_FIXTURE, type PricingPlanId } from './fixture';

const VOLUME_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  detail: string;
  recommended: PricingPlanId;
}> = [
  { id: 'img', label: '2K 화보 30~60장', detail: '영상 없이 화보·프로필 사진만', recommended: 'starter' },
  { id: 'weekly', label: '주 3편 릴스 (월 13편)', detail: '720p 10초 릴스 + 2K 화보 혼합', recommended: 'creator' },
  { id: 'active', label: '격일 릴스 (월 26편)', detail: '1080p 마스터 · 영상 추가 수정 포함', recommended: 'pro' },
  { id: 'studio', label: '매일 시리즈 (월 54편)', detail: '대량 제작 · Twing Studio 집중 연출', recommended: 'ultra' },
];

export default function VariantC({ state }: { state: string }) {
  const [presetId, setPresetId] = useState<string>('weekly');
  const isIos = state === 'ios-app';
  const isCheckout = state === 'checkout';

  const preset = VOLUME_PRESETS.find((v) => v.id === presetId) ?? VOLUME_PRESETS[1]!;
  const recommendedPlan =
    STUDY_FIXTURE.plans.find((p) => p.id === preset.recommended) ?? STUDY_FIXTURE.plans[1]!;

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      <div className="mx-auto max-w-[1220px] px-5 pt-11 pb-20 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#09090B]/[0.08] pb-5">
          <div className="flex items-center gap-3">
            <TwingsLogo size={20} />
            <span className="text-xs font-semibold text-[#63636B]">
              {isCheckout ? '정기결제 확인' : '월간 크레딧 플랜 계산기'}
            </span>
          </div>
          <span className="text-xs font-medium text-[#52525B]">
            7일 미사용 전액 환불 · 실패 시 크레딧 자동 복구
          </span>
        </div>

        {/* Interactive Volume Recommender */}
        <section className="mt-8 rounded-3xl border border-[#09090B]/[0.09] bg-[#F6F6F7] p-6 sm:p-8">
          <p className="text-xs font-semibold text-[#63636B]">한 달에 어느 정도 만드시나요?</p>
          <h1 className="mt-2 text-2xl font-bold tracking-[-0.03em] text-[#09090B] break-keep sm:text-3xl">
            목표 제작량을 고르면 가장 합리적인 플랜을 추천합니다
          </h1>

          <div className="mt-5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {VOLUME_PRESETS.map((item) => {
              const active = item.id === preset.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPresetId(item.id)}
                  className={`rounded-2xl border p-4 text-left transition-colors ${
                    active
                      ? 'border-[#09090B] bg-[#09090B] text-white'
                      : 'border-[#09090B]/[0.08] bg-white text-[#09090B] hover:border-[#09090B]/35'
                  }`}
                >
                  <p className="text-sm font-bold">{item.label}</p>
                  <p className={`mt-1 text-xs ${active ? 'text-[#D4D4D8]' : 'text-[#63636B]'}`}>{item.detail}</p>
                </button>
              );
            })}
          </div>

          {/* Highlighted Recommendation Strip */}
          <div className="mt-6 flex flex-col justify-between gap-5 rounded-2xl border border-[#09090B]/[0.1] bg-white p-5 lg:flex-row lg:items-center">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-[#09090B] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                  추천 플랜
                </span>
                <span className="text-base font-bold text-[#09090B]">{recommendedPlan.name}</span>
                <span className="text-xs font-semibold text-[#52525B] tabular-nums">
                  ({recommendedPlan.perFilm10sWeb})
                </span>
              </div>
              <p className="text-xs text-[#52525B] tabular-nums">
                월 {recommendedPlan.monthlyCredits.toLocaleString('en-US')} 크레딧 ·{' '}
                {recommendedPlan.allowsVideo
                  ? `720p 10초 최대 ${recommendedPlan.films720p[10]}편 · 480p 시안 ${recommendedPlan.draft480p10s}편 · ${recommendedPlan.imageMax}`
                  : `이미지 화보 전용 · ${recommendedPlan.imageRange} (${recommendedPlan.imageMax})`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <div className="text-right">
                <p className="text-2xl font-bold text-[#09090B] tabular-nums">
                  {isIos ? recommendedPlan.iosPrice : recommendedPlan.webPrice}
                  <span className="ml-1 text-xs font-normal text-[#63636B]">/ 월</span>
                </p>
                <p className="text-[11px] text-[#63636B]">부가세 포함 · 언제든 해지</p>
              </div>
              <button
                type="button"
                className="inline-flex min-h-12 items-center justify-center rounded-full bg-[#FF58AE] px-6 text-sm font-bold text-[#09090B] transition-colors hover:bg-[#FF389F]"
              >
                {isCheckout ? '약관 동의 후 카드 등록 →' : `${recommendedPlan.name} 바로 시작 →`}
              </button>
            </div>
          </div>
        </section>

        {/* Clean Scannable Spec Matrix */}
        <section className="mt-8 overflow-hidden rounded-3xl border border-[#09090B]/[0.08]">
          <div className="grid divide-y divide-[#09090B]/[0.08] md:grid-cols-4 md:divide-x md:divide-y-0">
            {STUDY_FIXTURE.plans.map((plan) => {
              const isRec = plan.id === recommendedPlan.id;
              return (
                <div key={plan.id} className={`p-5 ${isRec ? 'bg-[#F6F6F7]' : 'bg-white'}`}>
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-[#09090B]">{plan.name}</h2>
                    {isRec ? (
                      <span className="rounded-full bg-[#09090B] px-2 py-0.5 text-[10px] font-semibold text-white">
                        선택됨
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-2 text-xl font-bold text-[#09090B] tabular-nums">
                    {isIos ? plan.iosPrice : plan.webPrice}
                  </p>
                  <p className="mt-1 text-xs font-semibold text-[#52525B] tabular-nums">
                    월 {plan.monthlyCredits.toLocaleString('en-US')} 크레딧
                  </p>
                  <div className="mt-4 space-y-1.5 border-t border-[#09090B]/[0.08] pt-3 text-xs text-[#52525B] tabular-nums">
                    <p>{plan.allowsVideo ? `720p 10초 최대 ${plan.films720p[10]}편` : '영상 생성 미지원'}</p>
                    <p>{plan.allowsVideo ? `480p 시안 최대 ${plan.draft480p10s}편` : '2K 이미지 화보 전용'}</p>
                    <p>{plan.imageMax}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
