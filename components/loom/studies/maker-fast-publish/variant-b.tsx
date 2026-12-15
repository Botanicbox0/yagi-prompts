'use client';

import { useState } from 'react';

export default function MakerFastPublishB({ state }: { state: string }) {
  const [kind, setKind] = useState<'image' | 'video'>('video');
  const [title, setTitle] = useState(state === 'ready' ? '나이트 패션쇼 셀럽 등장' : '');

  return (
    <div className="min-h-screen bg-white px-4 py-6 text-[#09090B] sm:px-8">
      <div className="mx-auto max-w-3xl space-y-6">
        {/* Compact equal 3-slot strip on top */}
        <div className="grid grid-cols-3 gap-3">
          <div className="flex h-28 flex-col items-center justify-center rounded-2xl border border-dashed border-black/20 bg-[#FAFAFB] p-3 text-center">
            <span className="text-xs font-bold">1. 완성본 영상</span>
            <span className="mt-1 text-[10px] text-[#71717A]">챗 생성 후 연결 가능</span>
          </div>
          <div className="flex h-28 flex-col items-center justify-center rounded-2xl border border-dashed border-black/20 bg-[#FAFAFB] p-3 text-center">
            <span className="text-xs font-bold">2. 메인 포스터</span>
            <span className="mt-1 text-[10px] text-[#71717A]">드래그 또는 자동 추출</span>
          </div>
          <div className="flex h-28 flex-col justify-center rounded-2xl border border-black/12 bg-white p-3">
            <span className="text-[11px] font-bold">3. 제목</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="템플릿 이름 입력"
              className="mt-1.5 w-full rounded-lg bg-[#F6F6F7] px-2.5 py-1.5 text-xs focus:outline-none"
            />
          </div>
        </div>

        {/* Focused AI Chat Canvas */}
        <div className="flex min-h-[420px] flex-col justify-between rounded-3xl border border-black/[0.08] bg-[#FAFAFB] p-6">
          <div className="space-y-4">
            <p className="text-lg font-bold">어떤 템플릿을 만들고 싶으신가요?</p>
            <div className="flex gap-2">
              {(['image', 'video'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  className={`rounded-full px-4 py-2 text-xs font-bold ${
                    kind === k ? 'bg-[#09090B] text-white' : 'bg-white text-[#52525B]'
                  }`}
                >
                  {k === 'image' ? '이미지 (GPT 2.6 · Nano Banana 3)' : '영상 (HappyWan 기본)'}
                </button>
              ))}
            </div>
            <p className="text-xs leading-relaxed text-[#52525B]">
              이미 완성된 프롬프트와 필수 파일이 있다면 한 번에 올려주세요. 대화로 처음부터 만들 수도 있습니다.
            </p>
          </div>

          <div className="flex items-center gap-2 rounded-2xl border border-black/12 bg-white p-2.5">
            <button type="button" className="rounded-xl bg-[#F6F6F7] px-3 py-2 text-xs font-semibold">
              + 파일 (200MB)
            </button>
            <input
              type="text"
              placeholder="레퍼런스나 프롬프트를 입력해 주세요..."
              className="flex-1 text-xs focus:outline-none"
            />
            <button type="button" className="rounded-xl bg-[#FF58AE] px-4 py-2 text-xs font-bold text-[#09090B]">
              즉시 공개
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
