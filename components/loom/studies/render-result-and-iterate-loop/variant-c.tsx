'use client';

import { useState } from 'react';
import { STUDY_FIXTURE } from './fixture';

export default function VariantC({ state }: { state: string }) {
  const [selectedRemix, setSelectedRemix] = useState<string>(STUDY_FIXTURE.quickEditChips[0]!);
  const cur = STUDY_FIXTURE.currentRender;

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      <div className="mx-auto max-w-[1180px] px-5 pt-10 pb-20 sm:px-8">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-start">
          {/* Left: Result + 1-Tap Quick Remix Actions */}
          <section className="space-y-5">
            <div className="flex items-center justify-between">
              <span className="rounded-full bg-[#F6F6F7] px-3 py-1 text-xs font-semibold text-[#09090B]">
                {state === 'waiting' ? '3단계 생성 중 · 약 3~5분' : state === 'gallery' ? '내 보관함 · 4개 작품' : '완성 · 720p 9:16'}
              </span>
              <span className="text-xs text-[#63636B] tabular-nums">{cur.createdAt}</span>
            </div>

            <div className="grid gap-4 sm:grid-cols-[220px_minmax(0,1fr)] sm:items-center">
              <div className="overflow-hidden rounded-3xl bg-[#101013]">
                <video
                  src={cur.videoSrc}
                  poster={cur.posterSrc}
                  autoPlay
                  muted
                  loop
                  playsInline
                  className="aspect-[9/16] w-full object-cover"
                />
              </div>
              <div className="space-y-4">
                <h1 className="text-2xl font-bold tracking-[-0.03em] text-[#09090B]">{cur.title}</h1>
                <p className="text-sm leading-relaxed text-[#52525B]">
                  완성된 영상을 바로 저장해 릴스·쇼츠에 올리거나, 1탭 리믹스로 의상·화질만 바꿔 v2를 뽑을 수 있습니다.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="inline-flex min-h-11 items-center rounded-full bg-[#FF58AE] px-6 text-sm font-bold text-[#09090B] hover:bg-[#FF389F]"
                  >
                    영상 저장 ↓
                  </button>
                  <button
                    type="button"
                    className="inline-flex min-h-11 items-center rounded-full bg-[#09090B] px-5 text-xs font-bold text-white"
                  >
                    1080p 업그레이드
                  </button>
                </div>
              </div>
            </div>

            {/* 1-Tap Quick Remix Selector */}
            <div className="rounded-3xl border border-[#09090B]/[0.08] bg-[#F6F6F7] p-5">
              <p className="text-xs font-bold text-[#09090B]">1탭으로 v2 리믹스하기 (Twing Studio)</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {STUDY_FIXTURE.quickEditChips.map((chip) => {
                  const active = chip === selectedRemix;
                  return (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setSelectedRemix(chip)}
                      className={`rounded-2xl border p-3 text-left text-xs font-medium transition-colors ${
                        active
                          ? 'border-[#09090B] bg-[#09090B] text-white'
                          : 'border-[#09090B]/[0.08] bg-white text-[#52525B] hover:text-[#09090B]'
                      }`}
                    >
                      {chip}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                className="mt-4 inline-flex min-h-10 items-center rounded-full bg-white px-4 text-xs font-bold text-[#09090B] border border-[#09090B]/15"
              >
                선택한 수정으로 Twing Studio 열기 →
              </button>
            </div>
          </section>

          {/* Right: Live Viral Friend Share Card Preview */}
          <aside className="rounded-3xl border border-[#09090B]/[0.09] bg-[#F6F6F7] p-6">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-[#09090B]">친구에게 공유되는 카드 미리보기</p>
              <span className="text-[11px] text-[#63636B]">3일간 링크 유지</span>
            </div>
            <p className="mt-1 text-xs text-[#52525B]">
              링크를 받은 친구 화면에 완성 영상과 함께 &quot;나도 내 얼굴로 만들기&quot; 버튼이 자동으로 표시됩니다.
            </p>

            <div className="mt-4 overflow-hidden rounded-2xl border border-[#09090B]/[0.1] bg-white">
              <div className="aspect-[16/10] w-full overflow-hidden bg-[#101013]">
                {/* eslint-disable-next-line @next/next/no-img-element -- viral card preview */}
                <img
                  src={cur.posterSrc}
                  alt={cur.title}
                  className="h-full w-full object-cover object-[50%_20%]"
                />
              </div>
              <div className="p-4">
                <p className="text-xs font-semibold text-[#63636B]">TWINGS 공유 카드</p>
                <p className="mt-1 text-sm font-bold text-[#09090B]">{cur.title} · 내 얼굴 버전</p>
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#09090B]/[0.08] pt-3">
                  <span className="text-xs font-semibold text-[#09090B]">나도 내 얼굴로 만들기 →</span>
                  <span className="rounded-full bg-[#F6F6F7] px-2.5 py-1 text-[10px] font-semibold text-[#52525B]">
                    twings.app/r/...
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                className="inline-flex min-h-11 flex-1 items-center justify-center rounded-full bg-[#09090B] px-4 text-xs font-bold text-white"
              >
                공유 링크 복사
              </button>
              <button
                type="button"
                className="inline-flex min-h-11 flex-1 items-center justify-center rounded-full border border-[#09090B]/15 bg-white px-4 text-xs font-semibold text-[#09090B]"
              >
                내 템플릿으로 등록
              </button>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
