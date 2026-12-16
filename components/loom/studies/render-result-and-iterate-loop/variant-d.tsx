'use client';

import { useState } from 'react';
import { STUDY_FIXTURE } from './fixture';

export default function VariantD({ state }: { state: string }) {
  const [note, setNote] = useState('');
  const [pushOn, setPushOn] = useState(true);
  const cur = STUDY_FIXTURE.currentRender;

  if (state === 'waiting') {
    return (
      <div className="min-h-screen bg-[#F6F6F7] text-[#09090B]">
        <div className="mx-auto max-w-[1100px] px-5 pt-9 pb-20 sm:px-8">
          <div className="rounded-3xl border border-[#09090B]/[0.08] bg-white p-6 sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#09090B]/[0.08] pb-4">
              <div>
                <p className="text-[11px] font-semibold text-[#63636B]">PROJECT WORKBENCH · GENERATING</p>
                <h1 className="mt-1 text-xl font-bold text-[#09090B] sm:text-2xl">{cur.title}</h1>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F6F6F7] px-3 py-1 text-xs font-semibold text-[#09090B]">
                <span className="size-1.5 animate-pulse rounded-full bg-accent-pink" />
                생성 진행 중 · {cur.duration}
              </span>
            </div>

            <div className="mt-6 grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)] lg:items-start">
              <div className="relative aspect-[9/16] overflow-hidden rounded-3xl bg-[#101013]">
                {/* eslint-disable-next-line @next/next/no-img-element -- latent waiting preview */}
                <img
                  src={cur.posterSrc}
                  alt={cur.title}
                  className="h-full w-full scale-105 object-cover opacity-55 blur-md"
                />
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/35 p-4 text-center text-white">
                  <span className="size-3 animate-pulse rounded-full bg-accent-pink" />
                  <p className="mt-3 text-sm font-bold">약 3~5분 남음</p>
                  <p className="mt-1 text-xs text-[#D4D4D8]">창을 닫아도 계속 생성됩니다</p>
                </div>
              </div>

              <div className="space-y-5">
                <ol className="space-y-2.5">
                  {STUDY_FIXTURE.waitSteps.map((step, idx) => (
                    <li
                      key={step.key}
                      className={`flex items-center justify-between rounded-2xl border p-4 text-xs ${
                        step.current
                          ? 'border-[#09090B] bg-[#F6F6F7]'
                          : 'border-[#09090B]/[0.08] bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className={`flex size-6 items-center justify-center rounded-full text-[11px] font-bold ${
                            step.done || step.current
                              ? 'bg-[#09090B] text-white'
                              : 'bg-[#F6F6F7] text-[#63636B]'
                          }`}
                        >
                          {step.done ? '✓' : idx + 1}
                        </span>
                        <span className="font-semibold text-[#09090B]">{step.label}</span>
                      </div>
                      <span className="text-[#63636B]">
                        {step.done ? '완료' : step.current ? '진행 중' : '대기'}
                      </span>
                    </li>
                  ))}
                </ol>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#09090B]/[0.08] bg-[#F6F6F7] p-4">
                  <div className="text-xs">
                    <p className="font-bold text-[#09090B]">완성되면 바로 푸시 알림 받기</p>
                    <p className="mt-0.5 text-[#52525B]">
                      브라우저 알림을 켜두면 다른 작업을 보는 동안 완성 즉시 알려드립니다.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPushOn((v) => !v)}
                    className={`min-h-9 rounded-full px-4 text-xs font-semibold transition-colors ${
                      pushOn ? 'bg-[#09090B] text-white' : 'border border-[#09090B]/20 bg-white text-[#09090B]'
                    }`}
                  >
                    {pushOn ? '푸시 알림 켜짐 ✓' : '푸시 알림 켜기'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (state === 'gallery') {
    return (
      <div className="min-h-screen bg-[#F6F6F7] text-[#09090B]">
        <div className="mx-auto max-w-[1260px] px-5 pt-9 pb-20 sm:px-8">
          <div className="rounded-3xl border border-[#09090B]/[0.08] bg-white p-6 sm:p-8">
            <div className="border-b border-[#09090B]/[0.08] pb-4">
              <p className="text-[11px] font-semibold text-[#63636B]">PROJECT WORKBENCH · ARCHIVE</p>
              <h1 className="mt-1 text-xl font-bold text-[#09090B] sm:text-2xl">내 결과물 프로젝트 보관함</h1>
            </div>
            <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {STUDY_FIXTURE.archiveItems.map((item) => (
                <article
                  key={item.id}
                  className="overflow-hidden rounded-2xl border border-[#09090B]/[0.08] bg-[#F6F6F7]"
                >
                  <div className="relative w-full overflow-hidden bg-[#101013]" style={{ aspectRatio: item.ratioCss }}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- archive preview */}
                    <img src={item.poster} alt={item.title} className="h-full w-full object-cover object-[50%_15%]" />
                  </div>
                  <div className="p-3.5">
                    <p className="text-xs font-bold text-[#09090B]">{item.title}</p>
                    <p className="mt-1 text-[11px] text-[#63636B]">
                      {item.versionLabel} · {item.aspect} · {item.date}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F6F7] text-[#09090B]">
      <div className="mx-auto max-w-[1260px] px-5 pt-9 pb-20 sm:px-8">
        <div className="rounded-3xl border border-[#09090B]/[0.08] bg-white p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#09090B]/[0.08] pb-4">
            <div>
              <p className="text-[11px] font-semibold text-[#63636B]">PROJECT WORKBENCH · COMPLETE</p>
              <h1 className="mt-1 text-xl font-bold text-[#09090B] sm:text-2xl">{cur.title}</h1>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="inline-flex min-h-10 items-center rounded-full border border-[#09090B]/15 px-4 text-xs font-semibold text-[#09090B]"
              >
                템플릿 공개 · 수익화
              </button>
              <button
                type="button"
                className="inline-flex min-h-10 items-center rounded-full bg-[#FF58AE] px-5 text-xs font-bold text-[#09090B]"
              >
                다운로드 ↓
              </button>
            </div>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)_300px]">
            {/* Col 1: Used Recipe & Input Trace */}
            <div className="space-y-4">
              <p className="text-xs font-bold text-[#09090B]">사용된 입력 재료</p>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl bg-[#F6F6F7] p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element -- input face */}
                  <img
                    src={cur.inputFaceSrc}
                    alt="내 얼굴 입력"
                    className="aspect-[4/5] w-full rounded-xl object-cover object-top"
                  />
                  <p className="mt-1.5 text-center text-[11px] font-medium text-[#52525B]">내 정면 얼굴</p>
                </div>
                <div className="rounded-2xl bg-[#F6F6F7] p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element -- input outfit */}
                  <img
                    src={cur.inputOutfitSrc}
                    alt="의상 레퍼런스"
                    className="aspect-[4/5] w-full rounded-xl object-cover object-top"
                  />
                  <p className="mt-1.5 text-center text-[11px] font-medium text-[#52525B]">원본 의상 룩</p>
                </div>
              </div>
              <dl className="space-y-2 rounded-2xl bg-[#F6F6F7] p-4 text-xs">
                <div className="flex justify-between">
                  <dt className="text-[#63636B]">해상도 · 길이</dt>
                  <dd className="font-semibold text-[#09090B]">{cur.duration}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#63636B]">사용 크레딧</dt>
                  <dd className="font-semibold text-[#09090B] tabular-nums">{cur.creditsUsed} 크레딧</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#63636B]">버전</dt>
                  <dd className="font-semibold text-[#09090B]">{cur.versionLabel}</dd>
                </div>
              </dl>
            </div>

            {/* Col 2: Native Media Stage */}
            <div className="mx-auto w-full max-w-[340px] overflow-hidden rounded-3xl bg-[#101013]">
              <video
                src={cur.videoSrc}
                poster={cur.posterSrc}
                autoPlay
                muted
                loop
                playsInline
                controls
                className="aspect-[9/16] w-full object-cover"
              />
            </div>

            {/* Col 3: Conversational v2 Dock */}
            <div className="flex flex-col justify-between rounded-2xl border border-[#09090B]/[0.08] bg-[#F6F6F7] p-4">
              <div className="space-y-3">
                <p className="text-xs font-bold text-[#09090B]">v2 대화형 수정 도크</p>
                <p className="text-xs leading-relaxed text-[#52525B]">
                  이 결과물을 기준으로 바꾸고 싶은 요소만 적어 보내면 Twing Studio에서 바로 v2를 생성합니다.
                </p>
                <div className="space-y-1.5">
                  {STUDY_FIXTURE.quickEditChips.slice(0, 3).map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setNote(chip)}
                      className="block w-full rounded-xl bg-white px-3 py-2 text-left text-[11px] font-medium text-[#52525B] hover:text-[#09090B]"
                    >
                      + {chip}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-4 space-y-2 border-t border-[#09090B]/[0.08] pt-3">
                <textarea
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="수정 요청 입력..."
                  className="w-full rounded-xl border border-[#09090B]/12 bg-white p-2.5 text-xs text-[#09090B] outline-none"
                />
                <button
                  type="button"
                  className="inline-flex min-h-10 w-full items-center justify-center rounded-full bg-[#09090B] text-xs font-bold text-white"
                >
                  Twing Studio에서 v2 생성 →
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
