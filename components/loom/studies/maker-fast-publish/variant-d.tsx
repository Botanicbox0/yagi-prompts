'use client';

import { useState } from 'react';

export default function MakerFastPublishD({ state }: { state: string }) {
  const [source, setSource] = useState<'chat' | 'blog' | 'studio'>('chat');
  const [title, setTitle] = useState(state === 'ready' ? '나이트 패션쇼 셀럽 등장' : '');

  return (
    <div className="min-h-screen bg-white p-4 text-[#09090B] sm:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Source quick switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.06] pb-4">
          <div className="flex flex-wrap gap-2 text-xs">
            {(
              [
                ['chat', 'AI 챗으로 새로 만들기'],
                ['blog', '내 블로그 글에서 가져오기'],
                ['studio', 'Twing Studio 작업물 불러오기'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSource(k)}
                className={`rounded-full px-4 py-2 font-bold ${
                  source === k ? 'bg-[#09090B] text-white' : 'bg-[#F6F6F7] text-[#52525B]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="text-[11px] font-medium text-emerald-700">즉시 등록 · 사후 자동 QC 적용</span>
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex min-h-[420px] flex-col justify-between rounded-3xl border border-black/[0.08] p-6">
            <div className="space-y-3">
              <p className="text-xl font-bold">어떤 템플릿을 만들고 싶으신가요?</p>
              <div className="flex gap-2">
                <span className="rounded-full border border-black/15 px-4 py-1.5 text-xs font-bold">이미지</span>
                <span className="rounded-full bg-[#09090B] px-4 py-1.5 text-xs font-bold text-white">영상</span>
              </div>
              <p className="text-xs text-[#52525B]">
                {source === 'blog'
                  ? '작성한 블로그 글의 미디어와 설명을 자동으로 분석해 템플릿 슬롯으로 전환합니다.'
                  : source === 'studio'
                    ? 'Twing Studio에서 만든 v1/v2 프로젝트의 레퍼런스와 엔진 설정을 그대로 가져옵니다.'
                    : '영상(200MB)·사진·오디오·PDF/DOCX 파일을 끌어다 놓으면 워크플로우를 자동 구성합니다.'}
              </p>
            </div>
            <div className="flex gap-2 rounded-2xl bg-[#F6F6F7] p-2.5">
              <input
                type="text"
                placeholder="프롬프트·파일을 넣고 AI와 대화하세요..."
                className="flex-1 bg-transparent px-2 text-xs focus:outline-none"
              />
              <button type="button" className="rounded-xl bg-[#09090B] px-4 py-2 text-xs font-bold text-white">
                적용
              </button>
            </div>
          </div>

          <div className="flex flex-col justify-between space-y-3">
            <div className="grid gap-3">
              <div className="flex h-28 items-center justify-center rounded-2xl border border-dashed border-black/20 bg-[#FAFAFB] text-xs font-bold">
                + 완성본 영상 넣기
              </div>
              <div className="flex h-28 items-center justify-center rounded-2xl border border-dashed border-black/20 bg-[#FAFAFB] text-xs font-bold">
                + 메인 포스터 넣기
              </div>
              <div className="flex h-28 flex-col justify-center rounded-2xl border border-black/12 bg-white p-4">
                <label className="text-xs font-bold">제목 넣기</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="템플릿 제목"
                  className="mt-1.5 rounded-lg bg-[#F6F6F7] px-3 py-2 text-xs"
                />
              </div>
            </div>
            <button
              type="button"
              className="flex min-h-12 w-full items-center justify-center rounded-full bg-[#FF58AE] text-sm font-bold text-[#09090B]"
            >
              공개하고 수익화 시작
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
