'use client';

import { useState } from 'react';
import { STUDY_FIXTURE } from './fixture';

export default function VariantB({ state }: { state: string }) {
  const [activeVer, setActiveVer] = useState<'v1' | 'v2'>('v1');
  const [prompt, setPrompt] = useState('');
  const cur = STUDY_FIXTURE.currentRender;

  if (state === 'gallery') {
    return (
      <div className="min-h-screen bg-[#08080A] text-[#EFEFF1]">
        <div className="mx-auto max-w-[1320px] px-5 pt-10 pb-20 sm:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
            <div>
              <p className="text-xs font-semibold text-[#A1A1AA]">MY PROJECTS &amp; RENDERS</p>
              <h1 className="mt-1 text-2xl font-bold text-white sm:text-3xl">내 작업 프로젝트</h1>
            </div>
            <button
              type="button"
              className="inline-flex min-h-10 items-center rounded-full bg-[#FF58AE] px-5 text-xs font-bold text-[#09090B]"
            >
              + Twing Studio 새 프로젝트
            </button>
          </div>

          <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STUDY_FIXTURE.archiveItems.map((item) => (
              <article
                key={item.id}
                className="overflow-hidden rounded-3xl border border-white/[0.08] bg-[#101013]"
              >
                <div className="relative aspect-[4/5] w-full overflow-hidden bg-[#17171C]">
                  {/* eslint-disable-next-line @next/next/no-img-element -- dark archive poster */}
                  <img
                    src={item.poster}
                    alt={item.title}
                    className="h-full w-full object-cover object-[50%_15%]"
                  />
                  <span className="absolute top-3 left-3 rounded-full bg-black/75 px-2.5 py-0.5 text-[10px] font-semibold text-white">
                    {item.versionLabel}
                  </span>
                </div>
                <div className="p-4">
                  <p className="truncate text-sm font-bold text-white">{item.title}</p>
                  <p className="mt-1 text-[11px] text-[#A1A1AA] tabular-nums">
                    {item.date} · {item.creditsUsed} cr
                  </p>
                  <div className="mt-3 flex gap-2 text-xs">
                    <button
                      type="button"
                      className="min-h-9 flex-1 rounded-full bg-[#EFEFF1] font-bold text-[#09090B]"
                    >
                      열기
                    </button>
                    <button
                      type="button"
                      className="min-h-9 flex-1 rounded-full border border-white/[0.15] font-semibold text-white"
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

  return (
    <div className="min-h-screen bg-[#08080A] text-[#EFEFF1]">
      <div className="mx-auto max-w-[1220px] px-5 pt-8 pb-20 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
          <div className="flex items-center gap-2 text-xs">
            <span className="text-[#A1A1AA]">내 프로젝트</span>
            <span className="text-white/30">/</span>
            <span className="font-semibold text-white">{cur.title}</span>
          </div>
          <div className="inline-flex rounded-full border border-white/[0.12] bg-[#101013] p-1 text-xs">
            <button
              type="button"
              onClick={() => setActiveVer('v1')}
              className={`rounded-full px-3.5 py-1 font-semibold ${
                activeVer === 'v1' ? 'bg-[#EFEFF1] text-[#09090B]' : 'text-[#A1A1AA]'
              }`}
            >
              v1 완성본
            </button>
            <button
              type="button"
              onClick={() => setActiveVer('v2')}
              className={`rounded-full px-3.5 py-1 font-semibold ${
                activeVer === 'v2' ? 'bg-[#EFEFF1] text-[#09090B]' : 'text-[#A1A1AA]'
              }`}
            >
              + v2 대화 수정
            </button>
          </div>
        </div>

        <div className="mt-7 grid gap-8 lg:grid-cols-[minmax(280px,390px)_minmax(0,1fr)] lg:items-start">
          {/* Dark Screening Stage */}
          <div className="mx-auto w-full max-w-[390px] overflow-hidden rounded-3xl border border-white/[0.1] bg-[#101013]">
            {state === 'waiting' ? (
              <div className="relative aspect-[9/16] w-full">
                {/* eslint-disable-next-line @next/next/no-img-element -- dark waiting blur */}
                <img
                  src={cur.posterSrc}
                  alt={cur.title}
                  className="h-full w-full object-cover opacity-35 blur-lg"
                />
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
                  <span className="size-3 animate-pulse rounded-full bg-accent-pink" />
                  <p className="mt-3 text-base font-bold text-white">HappyWan 장면 생성 중</p>
                  <p className="mt-1 text-xs text-[#A1A1AA]">보통 3~5분 · 완성 시 알림 발송</p>
                </div>
              </div>
            ) : (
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
            )}
          </div>

          {/* Right Studio Continuity Panel */}
          <div className="space-y-5">
            <div className="rounded-3xl border border-white/[0.1] bg-[#101013] p-6">
              <p className="text-xs font-semibold text-[#A1A1AA]">
                {state === 'waiting' ? 'LIVE RENDER QUEUE' : 'SCREENING READY · 720P MASTER'}
              </p>
              <h1 className="mt-1.5 text-2xl font-bold text-white">{cur.title}</h1>
              <p className="mt-1 text-xs text-[#A1A1AA] tabular-nums">
                {cur.duration} · {cur.creditsUsed} 크레딧 사용 · {cur.createdAt}
              </p>

              <div className="mt-5 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center rounded-full bg-[#FF58AE] px-6 text-sm font-bold text-[#09090B] hover:bg-[#FF389F]"
                >
                  {state === 'waiting' ? '완성 시 푸시 알림 받기' : '고화질 다운로드 ↓'}
                </button>
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center rounded-full border border-white/[0.18] px-5 text-xs font-semibold text-white hover:border-white/40"
                >
                  공유 링크 복사
                </button>
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center rounded-full border border-white/[0.18] px-5 text-xs font-semibold text-white hover:border-white/40"
                >
                  템플릿으로 등록
                </button>
              </div>
            </div>

            {/* Studio v2 Chat Continuation */}
            <div className="rounded-3xl border border-white/[0.1] bg-[#17171C] p-6">
              <p className="text-sm font-bold text-white">아쉬운 부분이 있다면 바로 대화로 v2 만들기</p>
              <p className="mt-1 text-xs text-[#A1A1AA]">
                이전 얼굴·의상 레퍼런스가 연결된 상태로 Twing Studio 대화가 이어집니다.
              </p>
              <textarea
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="바꾸고 싶은 의상, 표정, 조명, 카메라 움직임을 자연어로 적어 주세요..."
                className="mt-3 w-full rounded-2xl border border-white/[0.12] bg-[#08080A] p-3.5 text-xs text-white outline-none focus:border-white/40"
              />
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[#A1A1AA]">레퍼런스 사진·오디오 추가 첨부 가능</span>
                <button
                  type="button"
                  className="inline-flex min-h-10 items-center rounded-full bg-[#EFEFF1] px-5 text-xs font-bold text-[#09090B]"
                >
                  Twing Studio로 이어가기 →
                </button>
              </div>
            </div>

            <p className="text-[11px] leading-relaxed text-[#A1A1AA]">{STUDY_FIXTURE.aiNotice}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
