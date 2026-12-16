'use client';

import { useState } from 'react';
import { TwingsLogo } from '@/components/brand/twings-mark';
import { STUDY_FIXTURE } from './fixture';

export default function VariantA({ state }: { state: string }) {
  const [consent, setConsent] = useState(state === 'selfie-ready');
  const [hasFullBody, setHasFullBody] = useState(state === 'selfie-ready');
  const isAuth = state === 'auth-door';
  const isReady = state === 'selfie-ready';

  if (isAuth) {
    return (
      <div className="min-h-screen bg-[#F6F6F7] p-3 text-[#09090B] sm:p-4">
        <div className="mx-auto grid min-h-[calc(100vh-32px)] max-w-[1380px] gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(380px,460px)]">
          {/* Left: Obsidian Live Proof Stage */}
          <section className="relative flex flex-col justify-between overflow-hidden rounded-3xl bg-[#08080A] p-6 text-[#EFEFF1] sm:p-9">
            <video
              src={STUDY_FIXTURE.outputVideoSrc}
              poster={STUDY_FIXTURE.outputPosterSrc}
              autoPlay
              muted
              loop
              playsInline
              className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[50%_20%] opacity-45"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08080A] via-[#08080A]/55 to-[#08080A]/75"
            />

            <div className="relative z-10 max-w-lg space-y-3">
              <p className="text-xs font-semibold text-[#D4D4D8]">TWINGS PERSONAL STUDIO</p>
              <h2 className="text-[clamp(1.8rem,3.4vw,2.9rem)] leading-[1.08] font-bold tracking-[-0.04em] text-white break-keep">
                정면 사진 한 장으로,<br />다음 장면의 주인공이 되세요.
              </h2>
              <p className="text-sm leading-relaxed text-[#D4D4D8] break-keep">
                한 번 저장한 얼굴·전신 사진은 모든 영상 템플릿, 2K 화보, Twing Studio에서 반복해서 안전하게 사용할 수 있습니다.
              </p>
            </div>

            <div className="relative z-10 mt-8 inline-flex max-w-md items-center gap-3 rounded-2xl border border-white/[0.14] bg-[#101013]/85 p-3 backdrop-blur-md">
              {/* eslint-disable-next-line @next/next/no-img-element -- official yunseol portrait */}
              <img
                src={STUDY_FIXTURE.frontPhotoSrc}
                alt="정면 사진 입력 예시"
                className="size-14 shrink-0 rounded-xl object-cover object-top"
              />
              <span aria-hidden="true" className="text-sm font-bold text-[#EFEFF1]">→</span>
              <div className="min-w-0 text-xs">
                <p className="font-bold text-white">내 사진 1장 → 나이트 패션쇼 9:16 릴스</p>
                <p className="mt-0.5 text-[#A1A1AA]">본인만 열람 · 계정당 인물 자산 그룹 1개</p>
              </div>
            </div>
          </section>

          {/* Right: Monochrome Crisp Sign-In Card (Zero Hot-Pink Logo!) */}
          <section className="flex flex-col justify-between rounded-3xl border border-[#09090B]/[0.08] bg-white p-7 sm:p-10">
            <div className="flex items-center justify-between">
              <div className="text-[#09090B]">
                <TwingsLogo size={20} />
              </div>
              <div className="flex items-center gap-3 text-xs font-medium text-[#63636B]">
                <span className="font-semibold text-[#09090B] underline underline-offset-4">KO</span>
                <span>EN</span>
              </div>
            </div>

            <div className="my-auto py-10">
              <h1 className="text-2xl font-bold tracking-[-0.03em] text-[#09090B]">{STUDY_FIXTURE.authTitle}</h1>
              <p className="mt-2 text-sm leading-relaxed text-[#52525B] break-keep">{STUDY_FIXTURE.authLede}</p>

              <div className="mt-7 space-y-2.5">
                <button
                  type="button"
                  className="flex min-h-12 w-full items-center justify-center rounded-full bg-[#FEE500] px-5 text-sm font-semibold text-[#09090B]/90 transition-opacity hover:opacity-90"
                >
                  카카오로 3초 만에 계속하기
                </button>
                <button
                  type="button"
                  className="flex min-h-12 w-full items-center justify-center rounded-full border border-[#09090B]/20 bg-white px-5 text-sm font-semibold text-[#09090B] transition-colors hover:bg-[#F6F6F7]"
                >
                  Google로 계속하기
                </button>
                <button
                  type="button"
                  className="flex min-h-12 w-full items-center justify-center rounded-full bg-[#09090B] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#27272A]"
                >
                  Apple로 계속하기
                </button>
              </div>

              <p className="mt-5 text-xs leading-relaxed text-[#63636B]">
                계속하면 TWINGS <span className="underline underline-offset-2">이용약관</span> 및{' '}
                <span className="underline underline-offset-2">개인정보처리방침</span>에 동의하는 것으로 간주됩니다.
              </p>
            </div>

            <div className="flex items-center justify-between border-t border-[#09090B]/[0.08] pt-4 text-xs text-[#63636B]">
              <span>← 이전 화면으로</span>
              <span>비공개 암호화 보관</span>
            </div>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      <header className="border-b border-[#09090B]/[0.08] bg-white">
        <div className="mx-auto flex h-16 max-w-[1160px] items-center justify-between px-5 sm:px-8">
          <TwingsLogo size={20} />
          <span className="text-xs font-medium text-[#63636B]">내 얼굴 · 전신 프로필 관리</span>
        </div>
      </header>

      <main className="mx-auto max-w-[1160px] px-5 py-10 sm:px-8">
        <div className="max-w-2xl space-y-2">
          <h1 className="text-[clamp(1.75rem,3vw,2.4rem)] leading-[1.14] font-bold tracking-[-0.03em] text-[#09090B] break-keep">
            {STUDY_FIXTURE.selfieTitle}
          </h1>
          <p className="text-sm leading-relaxed text-[#52525B] break-keep">{STUDY_FIXTURE.selfieLede}</p>
        </div>

        {/* Dual-Slot Uploader: Slot 1 Front Face (Required) + Slot 2 Full Body (Optional) */}
        <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,0.6fr)] lg:items-start">
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              {/* Slot 1: Front Face */}
              <div className="flex flex-col rounded-3xl border border-[#09090B]/[0.1] bg-white p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#09090B]">1. 정면 얼굴 사진</span>
                  <span className="rounded-full bg-[#09090B] px-2.5 py-0.5 text-[10px] font-semibold text-white">
                    필수
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-[#63636B]">모든 영상·이미지 템플릿의 기본 얼굴로 사용</p>

                <div className="relative mt-3 aspect-[4/5] overflow-hidden rounded-2xl border border-dashed border-[#09090B]/20 bg-[#F6F6F7]">
                  {isReady ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element -- uploaded front selfie */}
                      <img
                        src={STUDY_FIXTURE.frontPhotoSrc}
                        alt="등록된 정면 얼굴 사진"
                        className="h-full w-full object-cover object-[50%_15%]"
                      />
                      <span className="absolute bottom-3 left-3 rounded-full bg-[#09090B]/85 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-sm">
                        정면 인식 양호 · 기본 설정됨
                      </span>
                    </>
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-3 p-5 text-center">
                      <div className="flex size-12 items-center justify-center rounded-full bg-white text-sm font-bold text-[#09090B] border border-[#09090B]/10">
                        +
                      </div>
                      <p className="text-xs font-semibold text-[#09090B]">정면 얼굴 사진 올리기</p>
                      <p className="text-[11px] text-[#63636B]">JPG · PNG · WEBP / 드래그 또는 촬영</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Slot 2: Full Body (Optional) */}
              <div className="flex flex-col rounded-3xl border border-[#09090B]/[0.08] bg-[#F6F6F7]/70 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#09090B]">2. 전신 컷</span>
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-semibold text-[#52525B] border border-[#09090B]/10">
                    선택
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-[#63636B]">패션 런웨이·댄스 포맷의 비율과 분위기 반영</p>

                <div className="relative mt-3 aspect-[4/5] overflow-hidden rounded-2xl border border-dashed border-[#09090B]/15 bg-white">
                  {hasFullBody ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element -- optional full-body ref */}
                      <img
                        src={STUDY_FIXTURE.fullBodyPhotoSrc}
                        alt="등록된 전신 컷"
                        className="h-full w-full object-cover object-top"
                      />
                      <button
                        type="button"
                        onClick={() => setHasFullBody(false)}
                        className="absolute right-3 bottom-3 rounded-full bg-[#09090B]/80 px-3 py-1 text-[11px] font-semibold text-white"
                      >
                        변경
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setHasFullBody(true)}
                      className="flex h-full w-full flex-col items-center justify-center gap-3 p-5 text-center transition-colors hover:bg-[#F6F6F7]"
                    >
                      <div className="flex size-12 items-center justify-center rounded-full bg-[#F6F6F7] text-sm font-bold text-[#52525B]">
                        +
                      </div>
                      <p className="text-xs font-semibold text-[#09090B]">전신 컷 함께 추가하기 (선택)</p>
                      <p className="text-[11px] text-[#63636B]">없어도 바로 제작 가능 · 나중에 추가 가능</p>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Non-blocking Advisory + Rights Consent + Single Magic CTA */}
            <div className="rounded-3xl border border-[#09090B]/[0.08] bg-[#F6F6F7] p-5">
              <p className="text-xs leading-relaxed text-[#52525B]">{STUDY_FIXTURE.advisoryNote}</p>
              <label className="mt-4 flex cursor-pointer items-start gap-3 text-xs leading-relaxed text-[#09090B]">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  className="mt-0.5 size-4 shrink-0 accent-[#09090B]"
                />
                <span>{STUDY_FIXTURE.consentCopy}</span>
              </label>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={!consent}
                  className="inline-flex min-h-12 items-center justify-center rounded-full bg-[#FF58AE] px-7 text-sm font-bold text-[#09090B] transition-colors hover:bg-[#FF389F] disabled:opacity-35"
                >
                  {isReady ? '저장 완료 · 선택한 템플릿 바로 만들기 →' : '사진 저장하고 바로 만들기 →'}
                </button>
                <span className="text-xs text-[#63636B]">본인만 열람 · 언제든 즉시 삭제 가능</span>
              </div>
            </div>
          </div>

          {/* Right: Always-Visible 3 Photo Tips (No Hidden Accordion) */}
          <aside className="space-y-4 rounded-3xl border border-[#09090B]/[0.08] bg-white p-5">
            <h2 className="text-sm font-bold text-[#09090B]">가장 자연스럽게 나오는 사진 3가지 기준</h2>
            <ul className="space-y-3.5 text-xs">
              {STUDY_FIXTURE.photoTips.map((tip, idx) => (
                <li key={tip.label} className="border-t border-[#09090B]/[0.06] pt-3 first:border-t-0 first:pt-0">
                  <p className="font-bold text-[#09090B]">
                    0{idx + 1}. {tip.label}
                  </p>
                  <p className="mt-1 leading-relaxed text-[#52525B]">{tip.detail}</p>
                </li>
              ))}
            </ul>
            <p className="rounded-2xl bg-[#F6F6F7] p-3.5 text-[11px] leading-relaxed text-[#63636B]">
              {STUDY_FIXTURE.privacyLine}
            </p>
          </aside>
        </div>
      </main>
    </div>
  );
}
