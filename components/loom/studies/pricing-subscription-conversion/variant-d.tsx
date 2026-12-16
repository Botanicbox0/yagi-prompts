'use client';

import { useState } from 'react';
import { TwingsLogo } from '@/components/brand/twings-mark';
import { STUDY_FIXTURE, type FilmSeconds } from './fixture';

export default function VariantD({ state }: { state: string }) {
  const [seconds, setSeconds] = useState<FilmSeconds>(10);
  const [consent, setConsent] = useState(true);
  const isIos = state === 'ios-app';
  const isCheckout = state === 'checkout';

  const videoPlans = STUDY_FIXTURE.plans.filter((p) => p.allowsVideo);
  const starterPlan = STUDY_FIXTURE.plans.find((p) => p.id === 'starter')!;
  const creatorPlan = videoPlans[0]!;

  return (
    <div className="min-h-screen bg-[#08080A] text-[#EFEFF1]">
      <div className="mx-auto max-w-[1320px] px-5 pt-10 pb-20 sm:px-8">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-5">
          <div className="flex items-center gap-3 text-white">
            <TwingsLogo size={20} />
            <span className="text-xs font-medium text-[#A1A1AA]">
              {isCheckout ? '월간 멤버십 정기결제' : 'TWINGS 크레딧 멤버십'}
            </span>
          </div>
          {!isCheckout ? (
            <div className="inline-flex rounded-full border border-white/[0.12] bg-[#101013] p-1">
              {STUDY_FIXTURE.durations.map((len) => (
                <button
                  key={len}
                  type="button"
                  onClick={() => setSeconds(len)}
                  className={`min-h-8 rounded-full px-3.5 text-xs font-semibold tabular-nums transition-colors ${
                    seconds === len ? 'bg-[#EFEFF1] text-[#09090B]' : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  {len}초
                </button>
              ))}
            </div>
          ) : null}
        </header>

        {isCheckout ? (
          <div className="mx-auto mt-10 grid max-w-[960px] gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(290px,0.85fr)]">
            <section className="rounded-3xl border border-white/[0.1] bg-[#101013] p-6 sm:p-8">
              <p className="text-xs font-semibold text-[#A1A1AA]">토스페이먼츠 정기결제 등록</p>
              <h1 className="mt-2 text-2xl font-bold text-white">{creatorPlan.name} 멤버십 시작</h1>
              <p className="mt-2 text-sm text-[#D4D4D8]">
                매월 {creatorPlan.monthlyCredits.toLocaleString('en-US')} 크레딧이 자동 지급되며, 모든 영상·2K 화보·Twing Studio에서 바로 쓸 수 있습니다.
              </p>

              <div className="mt-6 space-y-2 rounded-2xl border border-white/[0.08] bg-[#17171C] p-4 text-xs text-[#D4D4D8]">
                {STUDY_FIXTURE.legalGuarantees.map((line) => (
                  <p key={line}>✓ {line}</p>
                ))}
              </div>

              <label className="mt-6 flex cursor-pointer items-start gap-3 text-xs leading-relaxed text-[#EFEFF1]">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  className="mt-0.5 size-4 shrink-0 accent-[#FF58AE]"
                />
                <span>월간 자동결제 및 이용약관·환불정책을 확인했으며 이에 동의합니다.</span>
              </label>

              <button
                type="button"
                disabled={!consent}
                className="mt-6 inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[#FF58AE] px-6 text-sm font-bold text-[#09090B] transition-colors hover:bg-[#FF389F] disabled:opacity-35"
              >
                {creatorPlan.webPrice} / 월 · 카드 등록하고 시작하기 →
              </button>
            </section>

            <aside className="overflow-hidden rounded-3xl border border-white/[0.1] bg-[#101013]">
              <div className="aspect-[4/5] w-full bg-[#08080A]">
                <video
                  src="/reel/brands/house-runway-1080p.mp4"
                  poster="/reel/brands/house-runway-1080p.jpg"
                  autoPlay
                  muted
                  loop
                  playsInline
                  className="h-full w-full object-cover object-[50%_15%]"
                />
              </div>
              <div className="p-4 text-xs text-[#D4D4D8]">
                <p className="font-bold text-white">즉시 제작 가능 · 720p 기본 · 1080p 선택</p>
                <p className="mt-1 text-[#A1A1AA]">10초 720p 최대 {creatorPlan.films720p[10]}편 / 월</p>
              </div>
            </aside>
          </div>
        ) : (
          <>
            <div className="mt-10 grid items-center gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(280px,0.85fr)]">
              <div className="space-y-3">
                <h1 className="text-[clamp(2rem,3.8vw,3.2rem)] leading-[1.08] font-bold tracking-[-0.04em] text-white break-keep">
                  하나의 크레딧으로,<br />릴스부터 스튜디오 연출까지.
                </h1>
                <p className="max-w-xl text-sm leading-relaxed text-[#D4D4D8] break-keep">
                  {STUDY_FIXTURE.subheading}
                </p>
                {isIos ? <p className="text-xs text-[#A1A1AA]">{STUDY_FIXTURE.iosNotice}</p> : null}
              </div>

              <div className="flex items-center gap-3 overflow-hidden rounded-2xl border border-white/[0.1] bg-[#101013] p-3">
                <video
                  src="/reel/brands/house-runway-1080p.mp4"
                  poster="/reel/brands/house-runway-1080p.jpg"
                  autoPlay
                  muted
                  loop
                  playsInline
                  className="h-24 w-16 shrink-0 rounded-xl object-cover object-[50%_15%]"
                />
                <div className="min-w-0 text-xs">
                  <p className="font-bold text-white">HappyWan 720p · 1080p 마스터</p>
                  <p className="mt-1 leading-relaxed text-[#A1A1AA]">
                    480p 빠른 시안으로 구도를 확인하고, 마음에 든 장면만 720p·1080p로 완성해 크레딧 효율을 높이세요.
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-8 grid gap-5 lg:grid-cols-3">
              {videoPlans.map((plan) => (
                <article
                  key={plan.id}
                  className={`flex flex-col rounded-3xl border p-6 sm:p-7 ${
                    plan.popular
                      ? 'border-white/30 bg-[#17171C]'
                      : 'border-white/[0.08] bg-[#101013]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-bold text-white">{plan.name}</h2>
                    {plan.popular ? (
                      <span className="rounded-full bg-[#EFEFF1] px-2.5 py-0.5 text-[11px] font-bold text-[#09090B]">
                        가장 많이 선택
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-2 min-h-10 text-xs leading-relaxed text-[#A1A1AA]">{plan.tagline}</p>

                  <p className="mt-5 text-3xl font-bold tracking-tight text-white tabular-nums">
                    {isIos ? plan.iosPrice : plan.webPrice}
                    <span className="ml-1.5 text-xs font-normal text-[#A1A1AA]">/ 월</span>
                  </p>
                  <p className="mt-2 text-xs font-semibold text-[#D4D4D8] tabular-nums">
                    월 {plan.monthlyCredits.toLocaleString('en-US')} 크레딧
                  </p>

                  <div className="mt-5 rounded-2xl border border-white/[0.08] bg-[#08080A] p-4">
                    <p className="text-xl font-bold text-white tabular-nums">
                      {seconds}초 720p 최대 {plan.films720p[seconds]}편
                    </p>
                    <p className="mt-1 text-xs text-[#A1A1AA] tabular-nums">
                      480p 시안 {plan.draft480p10s}편 · {plan.imageMax}
                    </p>
                  </div>

                  <ul className="mt-5 space-y-2 text-xs text-[#D4D4D8]">
                    {plan.highlights.map((h) => (
                      <li key={h}>✓ {h}</li>
                    ))}
                  </ul>

                  <div className="mt-auto pt-7">
                    <button
                      type="button"
                      className={`inline-flex min-h-12 w-full items-center justify-center rounded-full px-5 text-sm font-bold transition-colors ${
                        plan.popular
                          ? 'bg-[#FF58AE] text-[#09090B] hover:bg-[#FF389F]'
                          : 'border border-white/[0.18] bg-white/[0.04] text-white hover:border-white/40'
                      }`}
                    >
                      {plan.name} 시작하기 →
                    </button>
                  </div>
                </article>
              ))}
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#101013] px-5 py-4 text-xs text-[#D4D4D8]">
              <span>
                이미지 화보 전용 <strong className="text-white">{starterPlan.name}</strong> · 월{' '}
                {isIos ? starterPlan.iosPrice : starterPlan.webPrice} ({starterPlan.monthlyCredits} cr ·{' '}
                {starterPlan.imageMax} · 영상 미지원)
              </span>
              <span className="font-semibold text-white underline underline-offset-4">스타터 보기 →</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
