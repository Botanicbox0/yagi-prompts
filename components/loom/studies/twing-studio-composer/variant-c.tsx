'use client';

import { useState } from 'react';

export default function TwingStudioComposerC({ state }: { state: string }) {
  const [mode, setMode] = useState<'video' | 'image'>('video');
  const [tab, setTab] = useState<'recreate' | 'mine'>(state === 'v1-revise' ? 'mine' : 'recreate');

  return (
    <div className="min-h-screen bg-[#000000] px-4 py-10 text-white sm:px-8">
      <div className="mx-auto max-w-4xl space-y-8">
        <div className="space-y-2 text-center">
          <h1 className="text-2xl font-bold tracking-[-0.03em] sm:text-4xl">
            WHAT ARE WE CREATING TODAY?
          </h1>
          <p className="text-xs text-[#A1A1AA]">
            TWINGS AI Engine · 최소한의 입력으로 최고 화질 이미지와 영상을 만드세요.
          </p>
        </div>

        {/* Supercomputer-style ultra-clean command bar */}
        <div className="rounded-2xl border border-white/12 bg-[#111114] p-4 shadow-2xl">
          <input
            type="text"
            defaultValue={state === 'a2ui-flow' ? '레퍼런스 영상 그대로 내 얼굴·커스텀 의상으로 생성' : ''}
            placeholder="만들고 싶은 장면을 설명하거나 레퍼런스 파일을 끌어다 놓으세요..."
            className="w-full bg-transparent text-sm text-white placeholder:text-[#71717A] focus:outline-none"
          />
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setMode(mode === 'video' ? 'image' : 'video')}
                className="rounded-full bg-white/10 px-3 py-1 font-semibold text-white"
              >
                {mode === 'video' ? '영상 · HappyWan (기본)' : '이미지 · GPT 2.6 / Nano Banana 3'}
              </button>
              <span className="rounded-full border border-white/10 px-2.5 py-1 text-[#A1A1AA]">+ 파일</span>
              <span className="rounded-full border border-white/10 px-2.5 py-1 text-[#A1A1AA]">얼굴 선택</span>
              <span className="rounded-full border border-white/10 px-2.5 py-1 text-emerald-300">의상 자동 마스킹</span>
            </div>
            <button
              type="button"
              className="rounded-full bg-[#FF58AE] px-5 py-1.5 text-xs font-bold text-[#09090B]"
            >
              생성 ↑
            </button>
          </div>
        </div>

        {/* Bottom 2-tab feed */}
        <div className="space-y-4">
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setTab('recreate')}
              className={`rounded-full px-4 py-1.5 text-xs font-bold ${
                tab === 'recreate' ? 'bg-white text-black' : 'bg-white/[0.08] text-[#A1A1AA]'
              }`}
            >
              Recreate
            </button>
            <button
              type="button"
              onClick={() => setTab('mine')}
              className={`rounded-full px-4 py-1.5 text-xs font-bold ${
                tab === 'mine' ? 'bg-white text-black' : 'bg-white/[0.08] text-[#A1A1AA]'
              }`}
            >
              내 결과물 · 수정
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {['패션쇼 입장 릴스', '체리 큐브 댄스 MV', '어항 속 금붕어 백일몽'].map((name) => (
              <div key={name} className="rounded-2xl border border-white/10 bg-[#111114] p-3">
                <div className="h-32 rounded-xl bg-gradient-to-br from-zinc-800 to-zinc-950" />
                <div className="mt-3 flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold">{name}</span>
                  <button
                    type="button"
                    className="rounded-full bg-[#FF58AE] px-3 py-1 text-[10px] font-bold text-[#09090B]"
                  >
                    {tab === 'recreate' ? 'Recreate' : 'v2 수정'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
