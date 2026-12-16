'use client';

import { useState } from 'react';
import { TwingsLogo } from '@/components/brand/twings-mark';
import { STUDY_FIXTURE, type FilmSeconds, type PricingPlanId } from './fixture';

export default function VariantA({ state }: { state: string }) {
  const [seconds, setSeconds] = useState<FilmSeconds>(10);
  const [checkoutPlanId, setCheckoutPlanId] = useState<PricingPlanId>('creator');
  const [consent, setConsent] = useState(true);

  const isIos = state === 'ios-app';
  const isCheckout = state === 'checkout';

  const videoPlans = STUDY_FIXTURE.plans.filter((p) => p.allowsVideo);
  const starterPlan = STUDY_FIXTURE.plans.find((p) => p.id === 'starter')!;
  const selectedPlan =
    STUDY_FIXTURE.plans.find((p) => p.id === checkoutPlanId) ?? videoPlans[0]!;

  if (isCheckout) {
    return (
      <div className="min-h-screen bg-[#F6F6F7] text-[#09090B]">
        <header className="border-b border-[#09090B]/[0.08] bg-white">
          <div className="mx-auto flex h-16 max-w-[1120px] items-center justify-between px-5 sm:px-8">
            <div className="flex items-center gap-4">
              <TwingsLogo size={20} />
              <span className="h-4 w-px bg-[#09090B]/15" aria-hidden="true" />
              <span className="text-xs font-semibold text-[#52525B]">월간 구독 결제</span>
            </div>
            <span className="text-xs font-medium text-[#63636B]">토스페이먼츠 정기결제 보안 연결</span>
          </div>
        </header>

        <main className="mx-auto max-w-[1120px] px-5 py-10 sm:px-8">
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)] lg:items-start">
            {/* Left: Plan Switcher + Consent + Toss Card Registration */}
            <section className="rounded-3xl border border-[#09090B]/[0.08] bg-white p-6 sm:p-8">
              <p className="text-xs font-semibold text-[#63636B]">STEP 1 · 플랜 확인 및 정기결제 동의</p>
              <h1 className="mt-2 text-2xl font-bold tracking-[-0.03em] text-[#09090B] break-keep">
                {selectedPlan.name} 월간 멤버십 시작
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-[#52525B] break-keep">
                카드를 한 번 등록하면 매월 같은 날짜에 자동 갱신되며, 즉시 월간 크레딧이 충전됩니다.
              </p>

              <div className="mt-6 flex flex-wrap gap-2" role="radiogroup" aria-label="플랜 변경">
                {videoPlans.map((plan) => {
                  const active = plan.id === selectedPlan.id;
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => setCheckoutPlanId(plan.id)}
                      className={`min-h-10 rounded-full border px-4 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-[#09090B] bg-[#09090B] text-white'
                          : 'border-[#09090B]/12 bg-[#F6F6F7] text-[#52525B] hover:text-[#09090B]'
                      }`}
                    >
                      {plan.name} · {plan.webPrice}
                    </button>
                  );
                })}
              </div>

              <div className="mt-6 space-y-2.5 rounded-2xl bg-[#F6F6F7] p-4 text-xs leading-relaxed text-[#52525B]">
                <p className="font-semibold text-[#09090B]">정기결제 및 환불 핵심 안내</p>
                <ul className="space-y-1.5">
                  {STUDY_FIXTURE.legalGuarantees.map((line) => (
                    <li key={line} className="flex items-start gap-2">
                      <span aria-hidden="true" className="font-bold text-[#09090B]">·</span>
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <label className="mt-6 flex cursor-pointer items-start gap-3 rounded-2xl border border-[#09090B]/[0.1] p-4 text-sm leading-relaxed">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  className="mt-1 size-4 shrink-0 accent-[#09090B]"
                />
                <span className="text-[#09090B] break-keep">
                  월간 자동결제 조건, 크레딧 당월 사용(이월 없음) 및{' '}
                  <span className="underline underline-offset-4">이용약관·환불정책</span>을 확인했으며 이에 동의합니다.
                </span>
              </label>

              <button
                type="button"
                disabled={!consent}
                className="mt-6 inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[#FF58AE] px-6 text-sm font-bold text-[#09090B] transition-colors hover:bg-[#FF389F] disabled:opacity-35"
              >
                {selectedPlan.webPrice} / 월 · 카드 등록하고 바로 시작하기 →
              </button>
            </section>

            {/* Right: Crisp Order Summary Card */}
            <aside className="rounded-3xl border border-[#09090B]/[0.08] bg-white p-6">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#63636B]">선택한 멤버십 요약</span>
                {selectedPlan.popular ? (
                  <span className="rounded-full bg-[#09090B] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                    가장 많이 선택
                  </span>
                ) : null}
              </div>
              <div className="mt-3 flex items-baseline justify-between border-b border-[#09090B]/[0.08] pb-4">
                <div>
                  <h2 className="text-lg font-bold text-[#09090B]">{selectedPlan.name}</h2>
                  <p className="mt-0.5 text-xs text-[#63636B]">부가세 포함 · 매월 자동결제</p>
                </div>
                <p className="text-2xl font-bold tracking-tight text-[#09090B] tabular-nums">
                  {selectedPlan.webPrice}
                </p>
              </div>

              <dl className="mt-4 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <dt className="text-[#63636B]">매월 지급 크레딧</dt>
                  <dd className="font-bold text-[#09090B] tabular-nums">
                    {selectedPlan.monthlyCredits.toLocaleString('en-US')} 크레딧
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-[#63636B]">720p 10초 영상 기준</dt>
                  <dd className="font-semibold text-[#09090B] tabular-nums">
                    최대 {selectedPlan.films720p[10]}편 / 월
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-[#63636B]">480p 빠른 시안 기준</dt>
                  <dd className="font-semibold text-[#09090B] tabular-nums">
                    최대 {selectedPlan.draft480p10s}편 / 월
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-[#63636B]">2K 이미지 화보 환산</dt>
                  <dd className="font-semibold text-[#09090B] tabular-nums">{selectedPlan.imageMax}</dd>
                </div>
              </dl>

              <div className="mt-5 overflow-hidden rounded-2xl bg-[#101013]">
                {/* eslint-disable-next-line @next/next/no-img-element -- verified plan sample */}
                <img
                  src={selectedPlan.samplePoster}
                  alt={selectedPlan.sampleTitle}
                  className="aspect-[16/9] w-full object-cover object-[50%_20%]"
                />
              </div>
              <p className="mt-3 text-[11px] leading-relaxed text-[#63636B]">
                결제 즉시 모든 영상·이미지 템플릿과 Twing Studio에서 크레딧을 바로 사용할 수 있습니다.
              </p>
            </aside>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      <div className="mx-auto max-w-[1280px] px-5 pt-12 pb-20 sm:px-8">
        {/* Centered Clean Subscription Masthead */}
        <header className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl space-y-2.5">
            <p className="text-xs font-semibold tracking-wide text-[#63636B]">{STUDY_FIXTURE.eyebrow}</p>
            <h1 className="text-[clamp(1.9rem,3.6vw,2.9rem)] leading-[1.1] font-bold tracking-[-0.035em] text-[#09090B] break-keep">
              {STUDY_FIXTURE.heading}
            </h1>
            <p className="text-sm leading-relaxed text-[#52525B] break-keep sm:text-[15px]">
              {STUDY_FIXTURE.subheading}
            </p>
          </div>

          {/* 10s / 15s / 30s Film Length Comparison Pill */}
          <div className="flex flex-col items-start gap-1.5 lg:items-end">
            <span className="text-xs font-medium text-[#63636B]">영상 길이별 월 최대 편수 비교 (720p 기준)</span>
            <div className="inline-flex rounded-full border border-[#09090B]/[0.09] bg-[#F6F6F7] p-1">
              {STUDY_FIXTURE.durations.map((len) => (
                <button
                  key={len}
                  type="button"
                  onClick={() => setSeconds(len)}
                  className={`min-h-9 rounded-full px-4 text-xs font-semibold tabular-nums transition-colors ${
                    seconds === len ? 'bg-[#09090B] text-white' : 'text-[#52525B] hover:text-[#09090B]'
                  }`}
                >
                  {len}초
                </button>
              ))}
            </div>
          </div>
        </header>

        {isIos ? (
          <div className="mt-6 rounded-2xl border border-[#09090B]/[0.08] bg-[#F6F6F7] px-4 py-3 text-xs text-[#52525B]">
            {STUDY_FIXTURE.iosNotice}
          </div>
        ) : null}

        {/* 3-Column Flagship Video + Image Unified Tiers */}
        <section className="mt-8 grid gap-5 lg:grid-cols-3">
          {videoPlans.map((plan) => {
            const shownPrice = isIos ? plan.iosPrice : plan.webPrice;
            return (
              <article
                key={plan.id}
                className={`flex flex-col rounded-3xl border bg-white p-6 sm:p-7 ${
                  plan.popular ? 'border-[#09090B] ring-1 ring-[#09090B]' : 'border-[#09090B]/[0.09]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xl font-bold tracking-tight text-[#09090B]">{plan.name}</h2>
                  {plan.popular ? (
                    <span className="rounded-full bg-[#09090B] px-3 py-1 text-[11px] font-semibold text-white">
                      인기
                    </span>
                  ) : null}
                </div>
                <p className="mt-2 min-h-10 text-sm leading-relaxed text-[#52525B] break-keep">{plan.tagline}</p>

                <div className="mt-5 flex items-baseline gap-1.5">
                  <span className="text-[2.15rem] leading-none font-bold tracking-[-0.03em] text-[#09090B] tabular-nums">
                    {shownPrice}
                  </span>
                  <span className="text-xs font-medium text-[#63636B]">/ 월 · 부가세 포함</span>
                </div>

                <div className="mt-4 inline-flex self-start rounded-full bg-[#F6F6F7] px-3 py-1 text-xs font-semibold text-[#09090B] tabular-nums">
                  월 {plan.monthlyCredits.toLocaleString('en-US')} 크레딧
                </div>

                <div className="mt-5 rounded-2xl bg-[#F6F6F7] p-4">
                  <p className="text-2xl font-bold tracking-tight text-[#09090B] tabular-nums">
                    월 최대 {plan.films720p[seconds]}편
                  </p>
                  <p className="mt-1 text-xs text-[#52525B] tabular-nums">
                    {seconds}초 720p 기준 · 480p 빠른 시안 {plan.draft480p10s}편
                  </p>
                  <p className="mt-1.5 text-xs font-medium text-[#09090B] tabular-nums">
                    또는 {plan.imageMax}
                  </p>
                </div>

                <ul className="mt-5 space-y-2.5 text-xs leading-relaxed text-[#52525B]">
                  {plan.highlights.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <span aria-hidden="true" className="font-bold text-[#09090B]">✓</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-auto pt-7">
                  <button
                    type="button"
                    className={`inline-flex min-h-12 w-full items-center justify-center rounded-full px-5 text-sm font-bold transition-colors ${
                      plan.popular
                        ? 'bg-[#FF58AE] text-[#09090B] hover:bg-[#FF389F]'
                        : 'border border-[#09090B]/15 bg-white text-[#09090B] hover:border-[#09090B]'
                    }`}
                  >
                    {plan.name} 시작하기 →
                  </button>
                </div>
              </article>
            );
          })}
        </section>

        {/* Quiet Horizontal Starter Entry Bar (Keeps Image-Only Out of Flagship Grid) */}
        <aside className="mt-6 flex flex-col justify-between gap-4 rounded-2xl border border-[#09090B]/[0.08] bg-[#F6F6F7] p-5 sm:flex-row sm:items-center sm:px-6">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-[#09090B]">이미지 화보만 가볍게 쓰시나요? · {starterPlan.name}</span>
              <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#52525B]">
                이미지 전용 (영상 미지원)
              </span>
            </div>
            <p className="text-xs text-[#52525B] tabular-nums">
              월 {isIos ? starterPlan.iosPrice : starterPlan.webPrice} · {starterPlan.monthlyCredits} 크레딧 · 2K 이미지{' '}
              {starterPlan.imageRange} ({starterPlan.imageMax})
            </p>
          </div>
          <button
            type="button"
            className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-full border border-[#09090B]/15 bg-white px-4 text-xs font-semibold text-[#09090B] hover:border-[#09090B]"
          >
            스타터(이미지 전용) 선택 →
          </button>
        </aside>

        {/* Legal & Refund Reassurance Footer */}
        <div className="mt-8 grid gap-3 border-t border-[#09090B]/[0.08] pt-6 text-xs text-[#63636B] sm:grid-cols-2 lg:grid-cols-4">
          {STUDY_FIXTURE.legalGuarantees.map((line) => (
            <p key={line} className="leading-relaxed">
              ✓ {line}
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}
