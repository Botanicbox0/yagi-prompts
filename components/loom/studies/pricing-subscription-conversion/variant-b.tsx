'use client';

import { useState } from 'react';
import { TwingsLogo } from '@/components/brand/twings-mark';
import { STUDY_FIXTURE, type FilmSeconds } from './fixture';

export default function VariantB({ state }: { state: string }) {
  const [seconds, setSeconds] = useState<FilmSeconds>(10);
  const [consent, setConsent] = useState(true);
  const isIos = state === 'ios-app';
  const isCheckout = state === 'checkout';

  // Pure 3-Tier Unified Lineup: Starter (image-only) retired to eliminate confusion & maximize value clarity
  const plans = STUDY_FIXTURE.plans.filter((p) => p.allowsVideo);
  const flagship = plans[0]!;

  if (isCheckout) {
    return (
      <div className="min-h-screen bg-white text-[#09090B]">
        <div className="mx-auto max-w-[540px] px-5 py-14 sm:px-8">
          <div className="flex items-center justify-between">
            <TwingsLogo size={20} />
            <span className="rounded-full bg-[#F6F6F7] px-3 py-1 text-xs font-semibold text-[#52525B]">
              월간 구독 등록
            </span>
          </div>

          <div className="mt-8 rounded-3xl border border-[#09090B]/[0.1] bg-white p-6 sm:p-8">
            <p className="text-xs font-semibold text-[#63636B]">선택한 플랜</p>
            <div className="mt-1 flex items-baseline justify-between">
              <h1 className="text-2xl font-bold tracking-tight text-[#09090B]">{flagship.name}</h1>
              <span className="text-2xl font-bold text-[#09090B] tabular-nums">
                {isIos ? flagship.iosPrice : flagship.webPrice}
                <span className="ml-1 text-xs font-normal text-[#63636B]">/ 월</span>
              </span>
            </div>
            <p className="mt-2 text-xs text-[#52525B] tabular-nums">
              월 {flagship.monthlyCredits.toLocaleString('en-US')} 크레딧 · 10초 720p 최대 {flagship.films720p[10]}편 ·{' '}
              {flagship.imageMax}
            </p>

            <div className="mt-6 space-y-2 border-y border-[#09090B]/[0.08] py-4 text-xs text-[#52525B]">
              {STUDY_FIXTURE.legalGuarantees.map((item) => (
                <p key={item}>✓ {item}</p>
              ))}
            </div>

            <label className="mt-5 flex cursor-pointer items-start gap-3 text-xs leading-relaxed text-[#09090B]">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-0.5 size-4 shrink-0 accent-[#09090B]"
              />
              <span>매월 자동결제, 당월 크레딧 사용 및 이용약관·환불정책에 동의합니다.</span>
            </label>

            <button
              type="button"
              disabled={!consent}
              className="mt-6 inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[#FF58AE] px-6 text-sm font-bold text-[#09090B] transition-colors hover:bg-[#FF389F] disabled:opacity-35"
            >
              토스페이먼츠 카드 등록하고 시작하기 →
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      <div className="mx-auto max-w-[1260px] px-5 pt-12 pb-20 sm:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <span className="inline-flex items-center rounded-full bg-[#F6F6F7] px-3.5 py-1 text-xs font-semibold text-[#09090B]">
            모든 플랜 · 영상 + 2K 화보 + Twing Studio 통합 이용
          </span>
          <h1 className="mt-4 text-[clamp(2rem,3.8vw,3.1rem)] leading-[1.08] font-bold tracking-[-0.04em] text-[#09090B] break-keep">
            복잡한 제한 없이, 딱 3가지 크레딧 플랜
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[#52525B] break-keep sm:text-[15px]">
            이미지 전용 제한 플랜을 없애고 모든 구독자가 HappyWan 720p·1080p 영상과 2K 화보를 자유롭게 섞어 만들 수 있게 정리했습니다.
          </p>

          <div className="mt-6 inline-flex rounded-full border border-[#09090B]/[0.08] bg-[#F6F6F7] p-1">
            {STUDY_FIXTURE.durations.map((len) => (
              <button
                key={len}
                type="button"
                onClick={() => setSeconds(len)}
                className={`min-h-9 rounded-full px-4 text-xs font-semibold tabular-nums transition-colors ${
                  seconds === len ? 'bg-[#09090B] text-white' : 'text-[#52525B] hover:text-[#09090B]'
                }`}
              >
                {len}초 릴스 기준
              </button>
            ))}
          </div>
        </div>

        <div className="mt-10 grid gap-6 lg:grid-cols-3">
          {plans.map((plan) => (
            <article
              key={plan.id}
              className={`flex flex-col overflow-hidden rounded-3xl border bg-white ${
                plan.popular ? 'border-[#09090B] ring-1 ring-[#09090B]' : 'border-[#09090B]/[0.09]'
              }`}
            >
              {/* Visual Output Strip */}
              <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#101013]">
                {/* eslint-disable-next-line @next/next/no-img-element -- verified plan showcase */}
                <img
                  src={plan.samplePoster}
                  alt={plan.sampleTitle}
                  className="h-full w-full object-cover object-[50%_20%]"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                <div className="absolute inset-x-4 bottom-3 flex items-center justify-between text-white">
                  <span className="text-xs font-bold">{plan.name}</span>
                  <span className="rounded-full bg-black/65 px-2.5 py-0.5 text-[11px] font-semibold backdrop-blur-sm tabular-nums">
                    월 {plan.monthlyCredits.toLocaleString('en-US')} cr
                  </span>
                </div>
              </div>

              <div className="flex flex-1 flex-col p-6">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-3xl font-bold tracking-[-0.03em] text-[#09090B] tabular-nums">
                    {isIos ? plan.iosPrice : plan.webPrice}
                    <span className="ml-1 text-xs font-normal text-[#63636B]">/ 월</span>
                  </p>
                  {plan.popular ? (
                    <span className="rounded-full bg-[#09090B] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                      추천
                    </span>
                  ) : null}
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#52525B] break-keep">{plan.tagline}</p>

                <div className="mt-5 grid grid-cols-2 gap-2.5 rounded-2xl bg-[#F6F6F7] p-3.5 text-center">
                  <div>
                    <p className="text-[11px] text-[#63636B]">{seconds}초 720p 영상</p>
                    <p className="mt-0.5 text-lg font-bold text-[#09090B] tabular-nums">
                      최대 {plan.films720p[seconds]}편
                    </p>
                  </div>
                  <div className="border-l border-[#09090B]/[0.08]">
                    <p className="text-[11px] text-[#63636B]">2K 이미지 화보</p>
                    <p className="mt-0.5 text-lg font-bold text-[#09090B] tabular-nums">
                      {plan.imageMax.replace('2K 이미지 ', '')}
                    </p>
                  </div>
                </div>

                <ul className="mt-5 space-y-2 text-xs text-[#52525B]">
                  {plan.highlights.map((h) => (
                    <li key={h}>✓ {h}</li>
                  ))}
                </ul>

                <div className="mt-auto pt-6">
                  <button
                    type="button"
                    className={`inline-flex min-h-12 w-full items-center justify-center rounded-full px-5 text-sm font-bold transition-colors ${
                      plan.popular
                        ? 'bg-[#FF58AE] text-[#09090B] hover:bg-[#FF389F]'
                        : 'bg-[#09090B] text-white hover:bg-[#27272A]'
                    }`}
                  >
                    {plan.name} 구독 시작 →
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>

        <p className="mt-8 text-center text-xs text-[#63636B]">
          {isIos ? STUDY_FIXTURE.iosNotice : STUDY_FIXTURE.legalGuarantees.join(' · ')}
        </p>
      </div>
    </div>
  );
}
