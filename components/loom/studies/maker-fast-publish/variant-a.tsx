'use client';

import { useState } from 'react';

export default function MakerFastPublishA({ state }: { state: string }) {
  const [kind, setKind] = useState<'video' | 'image' | null>(state === 'ready' ? 'video' : null);
  const [title, setTitle] = useState(state === 'ready' ? '나이트 패션쇼 셀럽 등장' : '');
  const [hasVideo, setHasVideo] = useState(state === 'ready');
  const [hasPoster, setHasPoster] = useState(state === 'ready');

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      <div className="mx-auto grid min-h-screen max-w-6xl lg:grid-cols-[minmax(0,1fr)_340px]">
        {/* Left: Clean White Chat-First Canvas (Nothing cluttering above chat) */}
        <section className="flex flex-col justify-between border-r border-black/[0.06] p-5 sm:p-8">
          <div className="flex flex-1 flex-col justify-center">
            <div className="mx-auto w-full max-w-xl space-y-6">
              {!kind ? (
                <div className="space-y-4 text-center">
                  <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                    어떤 템플릿을 만들고 싶으신가요?
                  </h1>
                  <div className="flex items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => setKind('image')}
                      className="min-h-12 min-w-32 rounded-2xl border border-black/15 bg-white px-6 text-sm font-bold hover:border-[#09090B] hover:bg-[#F6F6F7]"
                    >
                      이미지
                    </button>
                    <button
                      type="button"
                      onClick={() => setKind('video')}
                      className="min-h-12 min-w-32 rounded-2xl bg-[#09090B] px-6 text-sm font-bold text-white hover:bg-zinc-800"
                    >
                      영상
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 text-sm">
                  <div className="inline-flex items-center gap-2 rounded-full bg-[#F6F6F7] px-3 py-1 text-xs font-semibold">
                    <span>{kind === 'video' ? '영상 템플릿 · HappyWan 기본' : '이미지 템플릿 · GPT Image 2.6 · Nano Banana 3'}</span>
                    <button type="button" onClick={() => setKind(null)} className="text-[#71717A] underline">
                      변경
                    </button>
                  </div>
                  <div className="rounded-2xl bg-[#F6F6F7] p-4 leading-relaxed text-[#18181B]">
                    참고 영상·의상 사진·오디오·기획서(PDF/DOCX) 또는 프롬프트를 편하게 올려 주세요.
                    의상 앞·뒤 레퍼런스는 Nano Banana 3로 자동 정리하고, 완성본을 여기서 바로 생성해 우측 슬롯에 넣을 수도 있어요.
                  </div>
                  {state === 'ready' ? (
                    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-900">
                      ✓ HappyWan 11초 720p 워크플로우 구성 완료 · 의상 1장 자동 마스킹 · 기자 영문 호명 슬롯 연결됨
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          </div>

          {/* Universal File Drop + Chat Composer */}
          <div className="mx-auto mt-6 w-full max-w-xl rounded-2xl border border-black/12 bg-[#FAFAFB] p-3">
            <textarea
              rows={2}
              placeholder="프롬프트를 붙여넣거나 영상(최대 200MB)·사진·오디오·PDF·DOCX 파일을 드래그하세요..."
              className="w-full resize-none bg-transparent text-xs leading-relaxed focus:outline-none"
            />
            <div className="mt-2 flex items-center justify-between">
              <button
                type="button"
                className="rounded-full border border-black/12 bg-white px-3 py-1.5 text-[11px] font-semibold text-[#3F3F46] hover:border-black/35"
              >
                + 모든 파일 첨부 (영상 200MB · 오디오 · 문서)
              </button>
              <button
                type="button"
                className="rounded-full bg-[#09090B] px-4 py-1.5 text-xs font-bold text-white"
              >
                보내기 ↑
              </button>
            </div>
          </div>
        </section>

        {/* Right: 3 Equal-Size Minimal Cards (Final Video · Main Poster · Title) */}
        <aside className="flex flex-col justify-between bg-[#FAFAFB] p-5">
          <div className="space-y-3">
            {/* Card 1: Final Video */}
            <button
              type="button"
              onClick={() => setHasVideo((v) => !v)}
              className={`flex h-36 w-full flex-col items-center justify-center rounded-2xl border-2 p-4 text-center transition-colors ${
                hasVideo
                  ? 'border-[#09090B] bg-[#09090B] text-white'
                  : 'border-dashed border-black/15 bg-white hover:border-black/40'
              }`}
            >
              <span className="text-xs font-bold">{hasVideo ? '완성본 영상 등록됨 ✓' : '+ 완성본 영상 넣기'}</span>
              <span className={`mt-1 text-[11px] ${hasVideo ? 'text-white/70' : 'text-[#71717A]'}`}>
                직접 올리거나 챗에서 만든 뒤 연결
              </span>
            </button>

            {/* Card 2: Main Poster */}
            <button
              type="button"
              onClick={() => setHasPoster((v) => !v)}
              className={`flex h-36 w-full flex-col items-center justify-center rounded-2xl border-2 p-4 text-center transition-colors ${
                hasPoster
                  ? 'border-[#09090B] bg-zinc-900 text-white'
                  : 'border-dashed border-black/15 bg-white hover:border-black/40'
              }`}
            >
              <span className="text-xs font-bold">{hasPoster ? '메인 포스터 등록됨 ✓' : '+ 메인 포스터 넣기'}</span>
              <span className={`mt-1 text-[11px] ${hasPoster ? 'text-white/70' : 'text-[#71717A]'}`}>
                4:5 · 9:16 대표 스틸 이미지
              </span>
            </button>

            {/* Card 3: Title */}
            <div className="flex h-36 w-full flex-col justify-center rounded-2xl border border-black/10 bg-white p-4">
              <label className="text-xs font-bold text-[#09090B]">제목 넣기</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="예: 나이트 패션쇼 셀럽 등장"
                className="mt-2 w-full rounded-xl border border-black/12 bg-[#FAFAFB] px-3 py-2.5 text-xs font-semibold focus:border-[#09090B] focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-5 space-y-2 border-t border-black/[0.06] pt-4">
            <button
              type="button"
              className="flex min-h-12 w-full items-center justify-center rounded-full bg-[#FF58AE] text-sm font-bold text-[#09090B] hover:bg-[#FF389F]"
            >
              지금 바로 템플릿 공개하기
            </button>
            <p className="text-center text-[11px] leading-relaxed text-[#71717A]">
              대기 없이 즉시 공개됩니다. 사후 자동 검수를 통과하지 못한 경우에만 비공개로 전환됩니다.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
