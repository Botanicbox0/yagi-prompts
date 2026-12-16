'use client';

import { useState } from 'react';
import { TwingsLogo } from '@/components/brand/twings-mark';
import { STUDY_FIXTURE } from './fixture';

export default function VariantD({ state }: { state: string }) {
  const [consent, setConsent] = useState(state === 'selfie-ready');
  const isAuth = state === 'auth-door';
  const isReady = state === 'selfie-ready';

  return (
    <div className="min-h-screen bg-[#08080A] text-[#EFEFF1]">
      <header className="border-b border-white/[0.08] bg-[#08080A]">
        <div className="mx-auto flex h-16 max-w-[1160px] items-center justify-between px-5 sm:px-8">
          <div className="text-white">
            <TwingsLogo size={20} />
          </div>
          <span className="rounded-full border border-white/[0.12] bg-[#101013] px-3 py-1 text-[11px] font-medium text-[#D4D4D8]">
            암호화 비공개 프로필 · 계정당 인물 자산 그룹 1개
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-[1160px] px-5 py-12 sm:px-8">
        {isAuth ? (
          <div className="mx-auto grid max-w-[940px] gap-6 rounded-3xl border border-white/[0.1] bg-[#101013] p-6 sm:p-9 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)]">
            <div className="flex flex-col justify-between space-y-6">
              <div className="space-y-3">
                <p className="text-xs font-semibold text-[#A1A1AA]">PRIVATE AI CASTING PASS</p>
                <h1 className="text-3xl font-bold tracking-[-0.035em] text-white break-keep">
                  내 얼굴로 시작하는<br />TWINGS 스튜디오
                </h1>
                <p className="text-sm leading-relaxed text-[#D4D4D8] break-keep">{STUDY_FIXTURE.authLede}</p>
              </div>
              <div className="overflow-hidden rounded-2xl border border-white/[0.1]">
                <video
                  src={STUDY_FIXTURE.outputVideoSrc}
                  poster={STUDY_FIXTURE.outputPosterSrc}
                  autoPlay
                  muted
                  loop
                  playsInline
                  className="aspect-[16/9] w-full object-cover object-[50%_20%]"
                />
              </div>
            </div>

            <div className="flex flex-col justify-center rounded-2xl border border-white/[0.08] bg-[#17171C] p-6">
              <h2 className="text-lg font-bold text-white">소셜 계정으로 계속하기</h2>
              <div className="mt-5 space-y-2.5">
                <button
                  type="button"
                  className="flex min-h-12 w-full items-center justify-center rounded-full bg-[#FEE500] px-5 text-sm font-semibold text-[#09090B]"
                >
                  카카오로 계속하기
                </button>
                <button
                  type="button"
                  className="flex min-h-12 w-full items-center justify-center rounded-full bg-white px-5 text-sm font-semibold text-[#09090B]"
                >
                  Google로 계속하기
                </button>
                <button
                  type="button"
                  className="flex min-h-12 w-full items-center justify-center rounded-full border border-white/[0.2] bg-[#08080A] px-5 text-sm font-semibold text-white"
                >
                  Apple로 계속하기
                </button>
              </div>
              <p className="mt-5 text-[11px] leading-relaxed text-[#A1A1AA]">
                로그인 시 이용약관 및 개인정보처리방침에 동의합니다.
              </p>
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-[980px] space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-[#A1A1AA]">AI CASTING PROFILE</p>
                <h1 className="mt-1.5 text-2xl font-bold tracking-[-0.03em] text-white sm:text-3xl break-keep">
                  내 얼굴과 전신 컷을 한 번만 등록해 두세요
                </h1>
              </div>
              <span className="text-xs text-[#A1A1AA]">본인 외 비공개 · 즉시 영구 삭제 가능</span>
            </div>

            <div className="grid gap-5 md:grid-cols-2">
              <div className="rounded-3xl border border-white/[0.1] bg-[#101013] p-5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-white">정면 얼굴 앵커 (필수)</span>
                  <span className="rounded-full bg-[#EFEFF1] px-2.5 py-0.5 text-[10px] font-bold text-[#09090B]">
                    {isReady ? '등록됨' : '필수'}
                  </span>
                </div>
                <div className="relative mt-4 aspect-[4/5] overflow-hidden rounded-2xl border border-dashed border-white/[0.18] bg-[#17171C]">
                  {isReady ? (
                    /* eslint-disable-next-line @next/next/no-img-element -- dark casting face */
                    <img
                      src={STUDY_FIXTURE.frontPhotoSrc}
                      alt="정면 얼굴"
                      className="h-full w-full object-cover object-[50%_15%]"
                    />
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
                      <span className="text-sm font-bold text-white">+ 정면 사진 업로드</span>
                      <span className="text-xs text-[#A1A1AA]">자연광 정면 · 마스크/선글라스 제외</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-3xl border border-white/[0.08] bg-[#101013] p-5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-white">전신 컷 레퍼런스 (선택)</span>
                  <span className="rounded-full border border-white/[0.14] px-2.5 py-0.5 text-[10px] font-medium text-[#D4D4D8]">
                    패션 · 댄스 추천
                  </span>
                </div>
                <div className="relative mt-4 aspect-[4/5] overflow-hidden rounded-2xl border border-dashed border-white/[0.12] bg-[#17171C]">
                  {isReady ? (
                    /* eslint-disable-next-line @next/next/no-img-element -- dark casting full body */
                    <img
                      src={STUDY_FIXTURE.fullBodyPhotoSrc}
                      alt="전신 컷"
                      className="h-full w-full object-cover object-top"
                    />
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
                      <span className="text-sm font-semibold text-[#D4D4D8]">+ 전신 컷 추가 (선택)</span>
                      <span className="text-xs text-[#A1A1AA]">건너뛰고 정면 얼굴만으로 바로 시작 가능</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="rounded-3xl border border-white/[0.08] bg-[#101013] p-5 sm:p-6">
              <p className="text-xs leading-relaxed text-[#A1A1AA]">{STUDY_FIXTURE.advisoryNote}</p>
              <label className="mt-4 flex cursor-pointer items-start gap-3 text-xs leading-relaxed text-[#EFEFF1]">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  className="mt-0.5 size-4 shrink-0 accent-[#FF58AE]"
                />
                <span>{STUDY_FIXTURE.consentCopy}</span>
              </label>
              <button
                type="button"
                disabled={!consent}
                className="mt-5 inline-flex min-h-12 items-center justify-center rounded-full bg-[#FF58AE] px-7 text-sm font-bold text-[#09090B] transition-colors hover:bg-[#FF389F] disabled:opacity-35"
              >
                AI 캐스팅 프로필 저장 후 제작 시작 →
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
