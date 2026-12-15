'use client';

import { useState } from 'react';

export default function TwingStudioComposerD({ state }: { state: string }) {
  const [engine, setEngine] = useState<'happywan' | 'seedance-2.5'>('happywan');
  const [tab, setTab] = useState<'recreate' | 'projects'>(state === 'v1-revise' ? 'projects' : 'recreate');

  return (
    <div className="min-h-screen bg-[#08080A] p-4 text-[#EFEFF1] sm:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Top split studio card */}
        <div className="grid gap-5 rounded-3xl border border-white/[0.09] bg-[#101013] p-6 lg:grid-cols-[minmax(0,1.2fr)_340px]">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-xl font-bold text-white sm:text-2xl">
                Create Exceptional Quality, with Minimum Effort
              </h1>
              <span className="rounded-full bg-white/[0.08] px-3 py-1 text-[11px] font-semibold text-[#D4D4D8]">
                Twings 크레딧 사용
              </span>
            </div>
            <textarea
              rows={4}
              defaultValue={
                state === 'a2ui-flow'
                  ? '첨부한 패션쇼 영상 분위기를 살리되 주인공을 내 얼굴로 바꾸고, 의상은 올린 드레스로 적용해줘.'
                  : ''
              }
              placeholder="레퍼런스 영상·이미지·오디오를 넣고 자연어로 지시하세요. 로컬 Claude·Codex MCP도 그대로 연동됩니다."
              className="w-full rounded-2xl border border-white/[0.08] bg-[#08080A] p-4 text-sm text-white placeholder:text-[#71717A] focus:border-[#FF58AE] focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => setEngine('happywan')}
                  className={`rounded-full px-3.5 py-1.5 font-semibold ${
                    engine === 'happywan' ? 'bg-white text-[#09090B]' : 'bg-[#17171C] text-[#A1A1AA]'
                  }`}
                >
                  HappyWan (기본)
                </button>
                <button
                  type="button"
                  onClick={() => setEngine('seedance-2.5')}
                  className={`rounded-full px-3.5 py-1.5 font-semibold ${
                    engine === 'seedance-2.5' ? 'bg-white text-[#09090B]' : 'bg-[#17171C] text-[#A1A1AA]'
                  }`}
                >
                  Seedance 2.5
                </button>
              </div>
              <button
                type="button"
                className="rounded-full bg-[#FF58AE] px-6 py-2 text-xs font-bold text-[#09090B] hover:bg-[#FF389F]"
              >
                지금 만들기
              </button>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#08080A] p-4">
            <div className="space-y-2.5">
              <p className="text-xs font-bold text-[#FF8DC7]">레퍼런스 슬롯 · A2UI 자동 가이드</p>
              <div className="rounded-xl bg-[#101013] p-3 text-xs">
                <p className="font-semibold text-white">1. 얼굴 사진</p>
                <p className="text-[11px] text-[#A1A1AA]">내 등록 셀카 자동 연결</p>
              </div>
              <div className="rounded-xl bg-[#101013] p-3 text-xs">
                <p className="font-semibold text-emerald-300">2. 의상 참고 사진 (선택)</p>
                <p className="text-[11px] text-[#A1A1AA]">타인 얼굴 감지 시 자동 회색 마스킹</p>
              </div>
            </div>
            <p className="mt-4 border-t border-white/[0.08] pt-3 text-[11px] text-[#A1A1AA]">
              완성 후 마음에 들면 1클릭으로 템플릿 등록·수익화까지 이어집니다.
            </p>
          </div>
        </div>

        {/* Bottom 2-tab Recreate & Projects */}
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setTab('recreate')}
              className={`rounded-full px-4 py-1.5 text-xs font-bold ${
                tab === 'recreate' ? 'bg-[#FF58AE] text-[#09090B]' : 'bg-[#101013] text-[#A1A1AA]'
              }`}
            >
              Recreate · 커뮤니티 작품
            </button>
            <button
              type="button"
              onClick={() => setTab('projects')}
              className={`rounded-full px-4 py-1.5 text-xs font-bold ${
                tab === 'projects' ? 'bg-[#FF58AE] text-[#09090B]' : 'bg-[#101013] text-[#A1A1AA]'
              }`}
            >
              내 프로젝트 · v2 이어서 수정
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            {['패션쇼 셀럽 등장', '체리 큐브 댄스', '비 오는 런던 우산', '골드피시 백일몽'].map((item) => (
              <div key={item} className="rounded-2xl border border-white/[0.08] bg-[#101013] p-3.5">
                <div className="h-28 rounded-xl bg-gradient-to-b from-zinc-800 to-black" />
                <p className="mt-2.5 truncate text-xs font-bold text-white">{item}</p>
                <button
                  type="button"
                  className="mt-2 w-full rounded-full border border-white/15 py-1 text-[11px] font-semibold text-white hover:border-[#FF58AE]"
                >
                  {tab === 'recreate' ? 'Recreate ↗' : '수정이 필요하신가요?'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
