'use client';

import { useState } from 'react';

export default function MakerFastPublishC({ state }: { state: string }) {
  const [title, setTitle] = useState(state === 'ready' ? '나이트 패션쇼 셀럽 등장' : '새 템플릿');
  const [medium, setMedium] = useState<'video' | 'image'>('video');

  return (
    <div className="min-h-screen bg-[#FAFAFB] p-4 text-[#09090B] sm:p-8">
      <div className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* Left A2UI conversational builder */}
        <div className="flex flex-col justify-between rounded-3xl border border-black/[0.08] bg-white p-6">
          <div className="space-y-4">
            <h1 className="text-xl font-bold">대화형 템플릿 빌더 (A2UI)</h1>
            <div className="rounded-2xl bg-[#F6F6F7] p-4 text-xs">
              <p className="font-bold">1. 어떤 템플릿을 만들까요?</p>
              <div className="mt-2.5 flex gap-2">
                <button
                  type="button"
                  onClick={() => setMedium('image')}
                  className={`rounded-full px-4 py-1.5 font-bold ${
                    medium === 'image' ? 'bg-[#09090B] text-white' : 'bg-white text-[#52525B]'
                  }`}
                >
                  이미지
                </button>
                <button
                  type="button"
                  onClick={() => setMedium('video')}
                  className={`rounded-full px-4 py-1.5 font-bold ${
                    medium === 'video' ? 'bg-[#09090B] text-white' : 'bg-white text-[#52525B]'
                  }`}
                >
                  영상
                </button>
              </div>
            </div>
            <div className="rounded-2xl bg-[#F6F6F7] p-4 text-xs">
              <p className="font-bold">2. 레퍼런스 파일 첨부 (영상 200MB · 이미지 · 오디오 · PDF · DOCX)</p>
              <p className="mt-1 text-[#52525B]">
                의상 앞·뒤 시트는 Nano Banana 3가 자동 생성하고, 이미지 생성은 GPT Image 2.6이 적용됩니다.
              </p>
            </div>
          </div>
          <div className="mt-6 flex gap-2">
            <input
              type="text"
              placeholder="AI와 대화하며 프롬프트·슬롯 자동 완성..."
              className="flex-1 rounded-full border border-black/15 px-4 py-2.5 text-xs"
            />
            <button type="button" className="rounded-full bg-[#09090B] px-5 py-2.5 text-xs font-bold text-white">
              전송
            </button>
          </div>
        </div>

        {/* Right Store Preview + 3 Minimal Inputs */}
        <aside className="space-y-3 rounded-3xl border border-black/[0.08] bg-white p-5">
          <p className="text-[11px] font-bold text-[#71717A]">고객 노출 카드 미리보기</p>
          <div className="aspect-[4/5] rounded-2xl bg-gradient-to-b from-zinc-800 to-black p-4 text-white flex flex-col justify-end">
            <span className="text-[10px] text-[#FF8DC7]">{medium === 'video' ? 'HappyWan · 720p' : 'GPT Image 2.6'}</span>
            <p className="mt-1 text-base font-bold">{title || '제목 입력'}</p>
          </div>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-xl border border-black/12 px-3 py-2 text-xs font-semibold"
          />
          <button
            type="button"
            className="flex min-h-11 w-full items-center justify-center rounded-full bg-[#FF58AE] text-xs font-bold text-[#09090B]"
          >
            즉시 공개 (사후 자동 QC)
          </button>
        </aside>
      </div>
    </div>
  );
}
