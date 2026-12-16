'use client';

import { useState } from 'react';
import { TwingsLogo } from '@/components/brand/twings-mark';
import { STUDY_FIXTURE } from './fixture';

export default function VariantB({ state }: { state: string }) {
  const [cutTab, setCutTab] = useState<'front' | 'full_body'>('front');
  const [consent, setConsent] = useState(state === 'selfie-ready');
  const isAuth = state === 'auth-door';
  const isReady = state === 'selfie-ready';

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F6F6F7] px-4 py-10 text-[#09090B]">
      <div className="w-full max-w-[460px] rounded-3xl border border-[#09090B]/[0.08] bg-white p-6 sm:p-8">
        <div className="flex items-center justify-between">
          <TwingsLogo size={20} />
          <span className="rounded-full bg-[#F6F6F7] px-3 py-1 text-[11px] font-semibold text-[#52525B]">
            {isAuth ? '1 / 2 · 계정 연결' : '2 / 2 · 내 사진 등록'}
          </span>
        </div>

        {isAuth ? (
          <div className="mt-7">
            <h1 className="text-2xl font-bold tracking-[-0.03em] text-[#09090B]">
              로그인하고 바로 내 얼굴로 만들기
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#52525B] break-keep">
              회원가입과 로그인이 한 번에 끝나며, 바로 이어서 사진을 등록하고 영상을 만들 수 있습니다.
            </p>

            {/* Compact Before/After Trust Pill */}
            <div className="mt-5 flex items-center gap-3 rounded-2xl bg-[#F6F6F7] p-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- compact proof */}
              <img
                src={STUDY_FIXTURE.frontPhotoSrc}
                alt="정면 사진 예시"
                className="size-11 rounded-xl object-cover object-top"
              />
              <span aria-hidden="true" className="text-xs font-bold text-[#09090B]">→</span>
              {/* eslint-disable-next-line @next/next/no-img-element -- compact output */}
              <img
                src={STUDY_FIXTURE.outputPosterSrc}
                alt="완성 릴스 예시"
                className="size-11 rounded-xl object-cover object-top"
              />
              <p className="text-xs leading-snug text-[#52525B]">
                <strong className="text-[#09090B]">사진 1장 등록</strong>으로 모든 영상·화보 포맷 재사용
              </p>
            </div>

            <div className="mt-6 space-y-2.5">
              <button
                type="button"
                className="flex min-h-12 w-full items-center justify-center rounded-full bg-[#FEE500] px-5 text-sm font-semibold text-[#09090B]/90"
              >
                카카오로 계속하기
              </button>
              <button
                type="button"
                className="flex min-h-12 w-full items-center justify-center rounded-full border border-[#09090B]/20 bg-white px-5 text-sm font-semibold text-[#09090B]"
              >
                Google로 계속하기
              </button>
              <button
                type="button"
                className="flex min-h-12 w-full items-center justify-center rounded-full bg-[#09090B] px-5 text-sm font-semibold text-white"
              >
                Apple로 계속하기
              </button>
            </div>

            <p className="mt-5 text-center text-[11px] leading-relaxed text-[#63636B]">
              계속 진행 시 이용약관 및 개인정보처리방침에 동의합니다.
            </p>
          </div>
        ) : (
          <div className="mt-6">
            <h1 className="text-xl font-bold tracking-[-0.025em] text-[#09090B]">
              {isReady ? '내 사진 등록이 끝났습니다' : '정면 사진 1장을 올려주세요'}
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-[#52525B]">
              전신 컷은 선택 항목이며, 정면 얼굴만으로도 바로 만들 수 있습니다.
            </p>

            {/* Instant Cut Slot Switcher */}
            <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-2xl bg-[#F6F6F7] p-1">
              <button
                type="button"
                onClick={() => setCutTab('front')}
                className={`min-h-9 rounded-xl text-xs font-semibold transition-colors ${
                  cutTab === 'front' ? 'bg-[#09090B] text-white' : 'text-[#52525B]'
                }`}
              >
                정면 얼굴 (필수)
              </button>
              <button
                type="button"
                onClick={() => setCutTab('full_body')}
                className={`min-h-9 rounded-xl text-xs font-semibold transition-colors ${
                  cutTab === 'full_body' ? 'bg-[#09090B] text-white' : 'text-[#52525B]'
                }`}
              >
                전신 컷 (선택)
              </button>
            </div>

            <div className="relative mt-4 aspect-[4/5] overflow-hidden rounded-2xl border border-dashed border-[#09090B]/20 bg-[#F6F6F7]">
              {isReady ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element -- ready preview */}
                  <img
                    src={cutTab === 'front' ? STUDY_FIXTURE.frontPhotoSrc : STUDY_FIXTURE.fullBodyPhotoSrc}
                    alt="등록된 사진 미리보기"
                    className="h-full w-full object-cover object-[50%_15%]"
                  />
                  <span className="absolute bottom-3 left-3 rounded-full bg-[#09090B]/85 px-3 py-1 text-[11px] font-semibold text-white">
                    {cutTab === 'front' ? '정면 얼굴 확인됨 (권고 통과)' : '전신 컷 등록됨'}
                  </span>
                </>
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                  <button
                    type="button"
                    className="inline-flex min-h-11 items-center rounded-full bg-[#09090B] px-5 text-xs font-semibold text-white"
                  >
                    {cutTab === 'front' ? '앨범에서 정면 사진 선택' : '전신 사진 추가 (선택)'}
                  </button>
                  <p className="text-[11px] text-[#63636B]">정면 시선 · 자연광 · 가림 없는 사진 권장</p>
                </div>
              )}
            </div>

            <label className="mt-4 flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-[#09090B]">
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
              className="mt-5 inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[#FF58AE] px-5 text-sm font-bold text-[#09090B] transition-colors hover:bg-[#FF389F] disabled:opacity-35"
            >
              {isReady ? '보던 템플릿 바로 만들기 →' : '저장하고 계속하기 →'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
