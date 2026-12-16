'use client';

import { useState } from 'react';
import { TwingsLogo } from '@/components/brand/twings-mark';
import { STUDY_FIXTURE } from './fixture';

export default function VariantC({ state }: { state: string }) {
  const [consent, setConsent] = useState(state === 'selfie-ready');
  const isAuth = state === 'auth-door';
  const isReady = state === 'selfie-ready';

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      {/* Connected 2-Step Onboarding Progress Header */}
      <header className="border-b border-[#09090B]/[0.08] bg-white">
        <div className="mx-auto flex h-16 max-w-[1060px] items-center justify-between gap-4 px-5 sm:px-8">
          <TwingsLogo size={20} />
          <ol className="flex items-center gap-4 text-xs">
            <li className={`flex items-center gap-1.5 font-semibold ${isAuth ? 'text-[#09090B]' : 'text-[#63636B]'}`}>
              <span
                className={`inline-flex size-5 items-center justify-center rounded-full text-[10px] font-bold ${
                  isAuth ? 'bg-[#09090B] text-white' : 'bg-[#F6F6F7] text-[#09090B]'
                }`}
              >
                {isAuth ? '1' : '✓'}
              </span>
              계정 연결
            </li>
            <span aria-hidden="true" className="h-px w-6 bg-[#09090B]/15" />
            <li className={`flex items-center gap-1.5 font-semibold ${!isAuth ? 'text-[#09090B]' : 'text-[#63636B]'}`}>
              <span
                className={`inline-flex size-5 items-center justify-center rounded-full text-[10px] font-bold ${
                  !isAuth ? 'bg-[#09090B] text-white' : 'bg-[#F6F6F7] text-[#63636B]'
                }`}
              >
                2
              </span>
              정면 · 전신 프로필
            </li>
          </ol>
        </div>
      </header>

      <main className="mx-auto max-w-[1060px] px-5 py-10 sm:px-8">
        {isAuth ? (
          <div className="mx-auto max-w-lg rounded-3xl border border-[#09090B]/[0.08] bg-[#F6F6F7] p-7 sm:p-9">
            <p className="text-xs font-semibold text-[#63636B]">STEP 01 · 소셜 계정 연결</p>
            <h1 className="mt-2 text-2xl font-bold tracking-[-0.03em] text-[#09090B]">
              1분 만에 내 TWINGS 프로필 만들기
            </h1>
            <p className="mt-2 text-sm text-[#52525B] break-keep">{STUDY_FIXTURE.authLede}</p>

            <div className="mt-6 space-y-2.5">
              <button
                type="button"
                className="flex min-h-12 w-full items-center justify-center rounded-full bg-[#FEE500] px-5 text-sm font-semibold text-[#09090B]"
              >
                카카오로 시작하기
              </button>
              <button
                type="button"
                className="flex min-h-12 w-full items-center justify-center rounded-full border border-[#09090B]/15 bg-white px-5 text-sm font-semibold text-[#09090B]"
              >
                Google로 시작하기
              </button>
              <button
                type="button"
                className="flex min-h-12 w-full items-center justify-center rounded-full bg-[#09090B] px-5 text-sm font-semibold text-white"
              >
                Apple로 시작하기
              </button>
            </div>
          </div>
        ) : (
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:items-start">
            {/* Left: Interactive Framing Preview Frame (50% 15% Headroom Guide) */}
            <div className="rounded-3xl border border-[#09090B]/[0.08] bg-[#F6F6F7] p-5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#09090B]">구도 미리보기 (50% · 15% 기준)</span>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#52525B]">
                  {isReady ? '권고 판정 · 조명 양호' : '사진 업로드 대기'}
                </span>
              </div>

              <div className="relative mx-auto mt-4 aspect-[4/5] max-w-[340px] overflow-hidden rounded-2xl bg-[#101013]">
                {/* eslint-disable-next-line @next/next/no-img-element -- framing example */}
                <img
                  src={STUDY_FIXTURE.frontPhotoSrc}
                  alt="정면 구도 미리보기"
                  className={`h-full w-full object-cover object-[50%_15%] ${isReady ? 'opacity-100' : 'opacity-35'}`}
                />
                {/* Framing Guide Overlay */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-6 rounded-2xl border border-dashed border-white/60"
                />
                <div className="absolute inset-x-4 bottom-4 rounded-xl bg-[#08080A]/80 px-3 py-2 text-[11px] text-[#EFEFF1] backdrop-blur-sm">
                  {isReady
                    ? '얼굴 각도·밝기 확인 완료 · 바로 영상/화보 제작 가능'
                    : '얼굴이 점선 프레임 중앙 상단에 오도록 사진을 올려주세요'}
                </div>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 text-center text-[11px]">
                {STUDY_FIXTURE.photoTips.map((tip) => (
                  <div key={tip.label} className="rounded-xl bg-white p-2.5">
                    <p className="font-bold text-[#09090B]">{tip.label}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Right: Upload Actions + Optional Full-Body Card + Rights Consent */}
            <div className="space-y-5">
              <div>
                <p className="text-xs font-semibold text-[#63636B]">STEP 02 · 내 얼굴 및 전신 프로필</p>
                <h1 className="mt-1.5 text-2xl font-bold tracking-[-0.03em] text-[#09090B] break-keep">
                  {STUDY_FIXTURE.selfieTitle}
                </h1>
                <p className="mt-2 text-sm leading-relaxed text-[#52525B] break-keep">
                  {STUDY_FIXTURE.advisoryNote}
                </p>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between rounded-2xl border border-[#09090B]/[0.1] bg-white p-4">
                  <div className="flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element -- front thumb */}
                    <img
                      src={STUDY_FIXTURE.frontPhotoSrc}
                      alt="정면 얼굴"
                      className="size-12 rounded-xl object-cover object-top"
                    />
                    <div>
                      <p className="text-sm font-bold text-[#09090B]">정면 얼굴 (필수)</p>
                      <p className="text-xs text-[#63636B]">{isReady ? '등록 완료 · 기본 얼굴' : '사진 선택 필요'}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="rounded-full border border-[#09090B]/15 px-3.5 py-1.5 text-xs font-semibold text-[#09090B]"
                  >
                    {isReady ? '교체' : '업로드'}
                  </button>
                </div>

                <div className="flex items-center justify-between rounded-2xl border border-[#09090B]/[0.08] bg-[#F6F6F7] p-4">
                  <div className="flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element -- full body thumb */}
                    <img
                      src={STUDY_FIXTURE.fullBodyPhotoSrc}
                      alt="전신 컷"
                      className="size-12 rounded-xl object-cover object-top"
                    />
                    <div>
                      <p className="text-sm font-bold text-[#09090B]">전신 컷 (선택)</p>
                      <p className="text-xs text-[#63636B]">패션 런웨이·댄스 릴스 체형 일치용</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#09090B] border border-[#09090B]/12"
                  >
                    + 추가
                  </button>
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-[#09090B]/[0.08] p-4 text-xs leading-relaxed text-[#09090B]">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  className="mt-0.5 size-4 shrink-0 accent-[#09090B]"
                />
                <span>{STUDY_FIXTURE.consentCopy}</span>
              </label>

              <button
                type="button"
                disabled={!consent}
                className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[#FF58AE] px-6 text-sm font-bold text-[#09090B] transition-colors hover:bg-[#FF389F] disabled:opacity-35"
              >
                프로필 저장하고 바로 만들기 →
              </button>

              <p className="text-xs leading-relaxed text-[#63636B]">{STUDY_FIXTURE.privacyLine}</p>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
