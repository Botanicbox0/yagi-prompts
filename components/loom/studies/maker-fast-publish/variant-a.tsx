'use client';

import { useState } from 'react';

export default function MakerFastPublishA({ state }: { state: string }) {
  const [kind, setKind] = useState<'video' | 'image' | null>(state === 'ready' ? 'video' : null);
  const [look, setLook] = useState<'female' | 'male' | 'any'>('female');
  const [title, setTitle] = useState(state === 'ready' ? '나이트 패션쇼 셀럽 등장' : '');
  const [hasVideo, setHasVideo] = useState(state === 'ready');
  const [hasPoster, setHasPoster] = useState(state === 'ready');
  const [draft, setDraft] = useState('');

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      <div className="mx-auto grid min-h-screen max-w-6xl lg:grid-cols-[minmax(0,1fr)_350px]">
        {/* Left: Clean White Chat-First Canvas */}
        <section className="flex flex-col justify-between border-r border-black/[0.06] p-5 sm:p-8">
          <div className="flex flex-1 flex-col justify-center">
            <div className="mx-auto w-full max-w-xl space-y-5">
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

                  {/* Multi-turn conversational director bubbles */}
                  <div className="space-y-2.5">
                    <div className="mr-6 rounded-2xl border border-black/[0.08] bg-[#F6F6F7] p-4 leading-relaxed text-[#18181B]">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-[#71717A]">
                        TWINGS 템플릿 디렉터
                      </p>
                      <p className="mt-1 text-xs">
                        참고 영상·의상 사진·오디오·기획서(PDF/DOCX) 또는 프롬프트를 올려 주세요.
                        대화로 단계를 다듬고 클라우드 엔진에서 샘플 영상을 바로 생성해 우측 완성본 슬롯에 넣을 수 있어요.
                      </p>
                    </div>
                    {state === 'ready' ? (
                      <>
                        <div className="ml-8 rounded-2xl bg-[#09090B] px-4 py-3 text-xs leading-relaxed text-white">
                          <p className="text-[10px] font-semibold text-white/60">나</p>
                          <p className="mt-0.5">
                            배경음악 없이 현장 기자 영문 호명만 넣고 HappyWan 720p 11초 템플릿으로 정리해 줘.
                          </p>
                        </div>
                        <div className="mr-6 space-y-2 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-950">
                          <p className="font-semibold">
                            ✓ HappyWan 11초 720p 워크플로우 구성 완료 · 의상 자동 마스킹 · 기자 영문 호명 슬롯 연결됨
                          </p>
                          <button
                            type="button"
                            onClick={() => setHasVideo(true)}
                            className="rounded-full bg-[#09090B] px-3 py-1 text-[11px] font-semibold text-white"
                          >
                            클라우드 샘플 생성 (남은 3회)
                          </button>
                        </div>
                      </>
                    ) : null}
                  </div>
                </div>
              )}

              {/* Contextual Quick Chat Chips */}
              <div className="flex flex-wrap justify-center gap-1.5">
                {[
                  'HappyWan 10초 720p 설계',
                  'Nano Banana 3 앞·뒤 의상 시트 추가',
                  '기자 영문 호명 슬롯 추가',
                ].map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => {
                      setKind('video');
                      setDraft(chip);
                    }}
                    className="rounded-full border border-black/10 bg-[#F6F6F7] px-3 py-1 text-[11px] font-medium text-[#3F3F46] hover:border-black/30 hover:bg-white"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Universal File Drop + Chat Composer */}
          <div className="mx-auto mt-6 w-full max-w-xl rounded-2xl border border-black/12 bg-[#FAFAFB] p-3">
            <textarea
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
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

        {/* Right: Minimal Cards (Final Video + Cloud Render · Main Poster · Target Gender & Title) */}
        <aside className="flex flex-col justify-between bg-[#FAFAFB] p-5">
          <div className="space-y-3">
            {/* Card 1: Final Video */}
            <div className="rounded-2xl border border-black/10 bg-white p-3.5">
              <div className="mb-2 flex items-center justify-between text-[11px]">
                <span className="font-bold text-[#09090B]">완성본 영상</span>
                <span className="text-[#71717A] underline">Twing Studio 불러오기</span>
              </div>
              <button
                type="button"
                onClick={() => setHasVideo((v) => !v)}
                className={`flex h-24 w-full flex-col items-center justify-center rounded-xl border-2 p-3 text-center transition-colors ${
                  hasVideo
                    ? 'border-[#09090B] bg-[#09090B] text-white'
                    : 'border-dashed border-black/15 bg-[#FAFAFB] hover:border-black/40'
                }`}
              >
                <span className="text-xs font-bold">{hasVideo ? '완성본 영상 등록됨 ✓' : '+ 완성본 영상 넣기'}</span>
                <span className={`mt-1 text-[11px] ${hasVideo ? 'text-white/70' : 'text-[#71717A]'}`}>
                  직접 올리거나 클라우드 엔진에서 생성
                </span>
              </button>
              <button
                type="button"
                onClick={() => setHasVideo(true)}
                className="mt-2 w-full rounded-full border border-black/12 bg-[#F6F6F7] py-1.5 text-[11px] font-semibold text-[#09090B] hover:border-black/35"
              >
                클라우드 샘플 생성 (3)
              </button>
            </div>

            {/* Card 2: Main Poster */}
            <button
              type="button"
              onClick={() => setHasPoster((v) => !v)}
              className={`flex h-28 w-full flex-col items-center justify-center rounded-2xl border-2 p-4 text-center transition-colors ${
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

            {/* Card 3: Target Gender (above Title) + Title */}
            <div className="space-y-3 rounded-2xl border border-black/10 bg-white p-4">
              <div className="space-y-1.5">
                <p className="text-xs font-bold text-[#09090B]">해당 콘텐츠의 타겟 성별이 있나요?</p>
                <div className="grid grid-cols-3 gap-1.5">
                  {([
                    { id: 'female', label: '여성' },
                    { id: 'male', label: '남성' },
                    { id: 'any', label: '둘 다' },
                  ] as const).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setLook(item.id)}
                      className={`min-h-8 rounded-full border text-xs font-semibold ${
                        look === item.id
                          ? 'border-[#09090B] bg-[#09090B] text-white'
                          : 'border-black/10 bg-[#F6F6F7] text-[#52525B]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="border-t border-black/[0.06] pt-3">
                <label className="text-xs font-bold text-[#09090B]">제목 넣기</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="예: 나이트 패션쇼 셀럽 등장"
                  className="mt-1.5 w-full rounded-xl border border-black/12 bg-[#FAFAFB] px-3 py-2.5 text-xs font-semibold focus:border-[#09090B] focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="mt-4 space-y-2 border-t border-black/[0.06] pt-4">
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
