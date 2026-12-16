'use client';

import { useState } from 'react';
import { STUDY_FIXTURE } from './fixture';

export default function VariantA({ state }: { state: string }) {
  const [editPrompt, setEditPrompt] = useState('');
  const [copied, setCopied] = useState(false);
  const [pushOn, setPushOn] = useState(true);
  const [filter, setFilter] = useState<'all' | 'video' | 'image'>('all');

  const cur = STUDY_FIXTURE.currentRender;

  if (state === 'gallery') {
    const items =
      filter === 'all'
        ? STUDY_FIXTURE.archiveItems
        : STUDY_FIXTURE.archiveItems.filter((item) => item.medium === filter);

    return (
      <div className="min-h-screen bg-white text-[#09090B]">
        <div className="mx-auto max-w-[1320px] px-5 pt-10 pb-20 sm:px-8">
          <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[#09090B]/[0.08] pb-5">
            <div>
              <h1 className="text-2xl font-bold tracking-[-0.03em] text-[#09090B] sm:text-3xl">내 결과물</h1>
              <p className="mt-1.5 text-sm text-[#52525B]">
                원본 비율 그대로 모아 보고, 클릭 한 번으로 Twing Studio에서 v2로 이어 수정하세요.
              </p>
            </div>
            <div className="inline-flex rounded-full bg-[#F6F6F7] p-1 text-xs">
              {(
                [
                  ['all', '전체 (4)'],
                  ['video', '비디오'],
                  ['image', '이미지'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`min-h-8 rounded-full px-3.5 font-semibold transition-colors ${
                    filter === key ? 'bg-[#09090B] text-white' : 'text-[#52525B] hover:text-[#09090B]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </header>

          {/* Native Aspect-Ratio Wall (Zero Black Pillarboxes!) */}
          <div className="mt-8 columns-1 gap-5 space-y-5 sm:columns-2 lg:columns-4">
            {items.map((item) => (
              <article
                key={item.id}
                className="group break-inside-avoid overflow-hidden rounded-3xl border border-[#09090B]/[0.08] bg-white"
              >
                <div className="relative w-full overflow-hidden bg-[#101013]" style={{ aspectRatio: item.ratioCss }}>
                  {item.video ? (
                    <video
                      src={item.video}
                      poster={item.poster}
                      autoPlay
                      muted
                      loop
                      playsInline
                      className="h-full w-full object-cover object-[50%_15%]"
                    />
                  ) : (
                    /* eslint-disable-next-line @next/next/no-img-element -- native aspect archive */
                    <img
                      src={item.poster}
                      alt={item.title}
                      className="h-full w-full object-cover object-[50%_15%]"
                    />
                  )}
                  <span className="absolute top-3 left-3 rounded-full bg-[#09090B]/75 px-2.5 py-1 text-[10px] font-semibold text-white backdrop-blur-sm">
                    {item.versionLabel} · {item.aspect}
                  </span>
                </div>
                <div className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-sm font-bold text-[#09090B]">{item.title}</h2>
                    <span className="shrink-0 text-[11px] text-[#63636B] tabular-nums">{item.date}</span>
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      className="inline-flex min-h-9 flex-1 items-center justify-center rounded-full bg-[#09090B] px-3 text-xs font-semibold text-white"
                    >
                      저장 ↓
                    </button>
                    <button
                      type="button"
                      className="inline-flex min-h-9 flex-1 items-center justify-center rounded-full border border-[#09090B]/15 px-3 text-xs font-semibold text-[#09090B] hover:border-[#09090B]"
                    >
                      v2 수정
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (state === 'waiting') {
    return (
      <div className="min-h-screen bg-white text-[#09090B]">
        <div className="mx-auto max-w-[920px] px-5 pt-12 pb-20 sm:px-8">
          <div className="grid gap-8 md:grid-cols-[260px_minmax(0,1fr)] md:items-center">
            <div className="relative aspect-[9/16] overflow-hidden rounded-3xl bg-[#101013]">
              {/* eslint-disable-next-line @next/next/no-img-element -- latent blur preview */}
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

            <div className="space-y-6">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F6F6F7] px-3 py-1 text-xs font-semibold text-[#09090B]">
                  <span className="size-1.5 rounded-full bg-accent-pink" />
                  생성 진행 중 · {cur.duration}
                </span>
                <h1 className="mt-3 text-2xl font-bold tracking-[-0.03em] text-[#09090B]">{cur.title}</h1>
              </div>

              <ol className="space-y-3">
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
                          step.done
                            ? 'bg-[#09090B] text-white'
                            : step.current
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
                  <p className="font-bold text-[#09090B]">완성되면 바로 알림 받기</p>
                  <p className="mt-0.5 text-[#52525B]">브라우저 알림을 켜두면 다른 탭을 보는 동안 바로 알려드립니다.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setPushOn((v) => !v)}
                  className={`min-h-9 rounded-full px-4 text-xs font-semibold transition-colors ${
                    pushOn ? 'bg-[#09090B] text-white' : 'border border-[#09090B]/20 bg-white text-[#09090B]'
                  }`}
                >
                  {pushOn ? '알림 켜짐 ✓' : '알림 켜기'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      <div className="mx-auto max-w-[1160px] px-5 pt-8 pb-20 sm:px-8">
        <div className="flex items-center justify-between text-xs text-[#63636B]">
          <span>← 내 결과물 보관함</span>
          <span className="tabular-nums">{cur.versionLabel} · {cur.duration} · {cur.creditsUsed} 크레딧</span>
        </div>

        <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(280px,380px)_minmax(0,1fr)] lg:items-start">
          {/* Left: Clean Native 9:16 Video Player */}
          <div className="mx-auto w-full max-w-[380px] overflow-hidden rounded-3xl bg-[#101013]">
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

          {/* Right: Download + Share + Conversational v2 Studio Edit + Maker Monetize Bridge */}
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold tracking-[-0.03em] text-[#09090B] sm:text-3xl">{cur.title}</h1>
              <p className="mt-1.5 text-xs text-[#63636B] tabular-nums">
                {cur.createdAt} 완성 · {cur.shareExpiresLabel}
              </p>

              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  className="inline-flex min-h-12 items-center justify-center rounded-full bg-[#FF58AE] px-7 text-sm font-bold text-[#09090B] transition-colors hover:bg-[#FF389F]"
                >
                  영상 다운로드 ↓
                </button>
                <button
                  type="button"
                  onClick={() => setCopied(true)}
                  className="inline-flex min-h-12 items-center justify-center rounded-full border border-[#09090B]/15 bg-white px-5 text-sm font-semibold text-[#09090B] hover:border-[#09090B]"
                >
                  {copied ? '공유 링크 복사됨 ✓' : '공유 카드 링크 복사'}
                </button>
              </div>
            </div>

            {/* Conversational v1 -> v2 Refinement Box (Replaces Static Complaint Form!) */}
            <section className="rounded-3xl border border-[#09090B]/[0.1] bg-[#F6F6F7] p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#09090B]">수정이 필요하신가요? 대화로 v2 다듬기</h2>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#52525B]">
                  Twing Studio 프로젝트 연동
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#52525B]">
                이 결과물과 이전 얼굴·의상 레퍼런스를 그대로 불러와, 아쉬운 부분만 말로 고쳐 v2를 만들 수 있습니다.
              </p>

              <div className="mt-3.5 flex flex-wrap gap-1.5">
                {STUDY_FIXTURE.quickEditChips.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setEditPrompt(chip)}
                    className="rounded-full border border-[#09090B]/[0.09] bg-white px-3 py-1.5 text-[11px] font-medium text-[#52525B] transition-colors hover:border-[#09090B] hover:text-[#09090B]"
                  >
                    {chip}
                  </button>
                ))}
              </div>

              <div className="mt-3.5 flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={editPrompt}
                  onChange={(e) => setEditPrompt(e.target.value)}
                  placeholder="예: 의상을 블랙 수트로 바꾸고 카메라 무빙을 천천히"
                  className="min-h-11 flex-1 rounded-full border border-[#09090B]/15 bg-white px-4 text-xs text-[#09090B] outline-none focus:border-[#09090B]"
                />
                <button
                  type="button"
                  className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full bg-[#09090B] px-5 text-xs font-bold text-white hover:bg-[#27272A]"
                >
                  Twing Studio에서 v2 만들기 →
                </button>
              </div>
            </section>

            {/* Maker Monetization & Blog Bridge */}
            <section className="flex flex-col justify-between gap-4 rounded-3xl border border-[#09090B]/[0.08] bg-white p-5 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <p className="text-sm font-bold text-[#09090B]">이 결과물이 마음에 드시나요?</p>
                <p className="text-xs leading-relaxed text-[#52525B]">
                  내 얼굴은 자동으로 빠지고 연출·포맷만 템플릿으로 공개해 수익을 만들거나, 제작 노트를 남길 수 있습니다.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <button
                  type="button"
                  className="inline-flex min-h-10 items-center rounded-full border border-[#09090B]/15 bg-white px-4 text-xs font-semibold text-[#09090B] hover:border-[#09090B]"
                >
                  템플릿으로 등록
                </button>
                <button
                  type="button"
                  className="inline-flex min-h-10 items-center rounded-full bg-[#F6F6F7] px-4 text-xs font-semibold text-[#09090B] hover:bg-[#ECECEF]"
                >
                  제작 노트 쓰기
                </button>
              </div>
            </section>

            {/* Quiet Collapsible Quality Issue Disclosure (No Giant Form on Celebration Screen) */}
            <details className="rounded-2xl border border-[#09090B]/[0.08] px-5 py-3 text-xs text-[#63636B]">
              <summary className="flex cursor-pointer list-none items-center justify-between font-medium text-[#52525B] [&::-webkit-details-marker]:hidden">
                <span>결과물에 오류가 있나요? · 품질 문제 신고 및 크레딧 복구 안내</span>
                <span aria-hidden="true">▾</span>
              </summary>
              <p className="mt-3 leading-relaxed text-[#52525B]">{STUDY_FIXTURE.aiNotice}</p>
              <button
                type="button"
                className="mt-3 rounded-full border border-[#09090B]/15 px-3.5 py-1.5 text-xs font-semibold text-[#09090B]"
              >
                품질 문제 접수 열기
              </button>
            </details>
          </div>
        </div>
      </div>
    </div>
  );
}
