'use client';

import { useState } from 'react';

export default function TwingStudioComposerB({ state }: { state: string }) {
  const [step, setStep] = useState<'face' | 'fashion' | 'revise'>(
    state === 'v1-revise' ? 'revise' : 'fashion',
  );

  return (
    <div className="min-h-screen bg-[#08080A] p-4 text-[#EFEFF1] sm:p-6">
      <div className="mx-auto grid max-w-6xl gap-4 lg:grid-cols-[240px_minmax(0,1fr)_280px]">
        {/* Left collapsible project rail */}
        <aside className="rounded-2xl border border-white/[0.08] bg-[#101013] p-3.5">
          <button type="button" className="w-full rounded-xl bg-white py-2 text-xs font-bold text-[#09090B]">
            + 새 프로젝트
          </button>
          <p className="mt-4 text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">내 프로젝트</p>
          <ul className="mt-2 space-y-1 text-xs">
            <li className="rounded-lg bg-[#17171C] px-2.5 py-2 font-semibold text-white">패션쇼 입장 (v1 → v2)</li>
            <li className="rounded-lg px-2.5 py-2 text-[#A1A1AA]">체리 큐브 의상 변형</li>
            <li className="rounded-lg px-2.5 py-2 text-[#A1A1AA]">도쿄 네온 스틸 4장</li>
          </ul>
          <div className="mt-6 rounded-xl border border-white/[0.08] bg-[#08080A] p-3 text-[11px] text-[#A1A1AA]">
            <p className="font-bold text-white">로컬 AI 연결 (MCP)</p>
            <p className="mt-1">Claude·Codex에서 바로 Twing Studio 엔진을 호출할 수 있어요.</p>
          </div>
        </aside>

        {/* Center A2UI conversation & v1→v2 revision timeline */}
        <main className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#101013] p-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
              <div>
                <h1 className="text-base font-bold text-white">패션쇼 입장 릴스 프로젝트</h1>
                <p className="text-[11px] text-[#A1A1AA]">HappyWan 720p 기본 · 11초 · 크레딧 차감</p>
              </div>
              <div className="flex gap-1 text-[10px]">
                {(['face', 'fashion', 'revise'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setStep(k)}
                    className={`rounded-full px-2.5 py-1 font-semibold ${
                      step === k ? 'bg-[#FF58AE] text-[#09090B]' : 'bg-[#17171C] text-[#A1A1AA]'
                    }`}
                  >
                    {k === 'face' ? '1. 얼굴' : k === 'fashion' ? '2. 의상 마스킹' : '3. v1→v2 수정'}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div className="ml-auto max-w-md rounded-2xl bg-[#17171C] p-3.5 text-white">
                첨부한 릴스의 카메라 워킹은 그대로 유지하고 주인공만 나로 바꾸고 싶어.
              </div>

              <div className="max-w-lg space-y-3 rounded-2xl border border-white/[0.08] bg-[#08080A] p-4">
                <p className="font-semibold text-[#FF8DC7]">Twings AI 디렉터</p>
                {step === 'face' ? (
                  <p className="text-[#D4D4D8]">어느 얼굴 사진을 적용할까요? 등록된 정면 셀카를 고르거나 새로 올려 주세요.</p>
                ) : step === 'fashion' ? (
                  <>
                    <p className="text-[#D4D4D8]">패션 의상도 바꾸고 싶으신가요? 의상 사진에 다른 사람 얼굴이 있으면 자동으로 회색 마스킹 후 반영합니다.</p>
                    <div className="flex flex-wrap gap-2">
                      <span className="rounded-full bg-emerald-500/20 px-3 py-1 font-semibold text-emerald-300">
                        예 · 의상 사진 첨부 (얼굴 자동 회색 마스킹)
                      </span>
                      <span className="rounded-full border border-white/15 px-3 py-1 text-[#A1A1AA]">
                        아니오 · 원본 의상 유지
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-[#D4D4D8]">v1 영상이 완성됐어요. 아쉬운 부분만 알려주시면 이전 레퍼런스를 유지한 채 v2를 바로 만들게요.</p>
                    <div className="flex flex-wrap gap-2">
                      <span className="rounded-full bg-[#FF58AE] px-3 py-1 font-bold text-[#09090B]">
                        v2 수정: 조명 더 따뜻하게 + 기자 음성 선명하게
                      </span>
                      <span className="rounded-full border border-white/15 px-3 py-1 text-white">
                        이 v1을 템플릿으로 올려 수익화
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="mt-6 flex items-center gap-2 rounded-2xl border border-white/[0.1] bg-[#08080A] p-2.5">
            <button type="button" className="rounded-xl bg-[#17171C] px-3 py-2 text-xs text-white">+</button>
            <input
              type="text"
              placeholder="추가 요청이나 v2 수정 사항을 편하게 말해주세요..."
              className="flex-1 bg-transparent text-xs text-white placeholder:text-[#71717A] focus:outline-none"
            />
            <button type="button" className="rounded-xl bg-[#FF58AE] px-4 py-2 text-xs font-bold text-[#09090B]">
              생성
            </button>
          </div>
        </main>

        {/* Right asset & Recreate drawer */}
        <aside className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#101013] p-4">
          <p className="text-xs font-bold text-white">이 프로젝트 에셋 (3)</p>
          <div className="grid grid-cols-2 gap-2 text-[10px]">
            <div className="rounded-xl bg-[#17171C] p-2.5">
              <p className="font-bold text-white">레퍼런스.mp4</p>
              <p className="text-[#A1A1AA]">11초 · 9:16</p>
            </div>
            <div className="rounded-xl bg-[#17171C] p-2.5">
              <p className="font-bold text-emerald-300">의상(마스킹).png</p>
              <p className="text-[#A1A1AA]">얼굴 가림 완료</p>
            </div>
          </div>
          <div className="border-t border-white/[0.08] pt-3">
            <p className="text-[11px] font-bold text-[#A1A1AA]">인기 Recreate 템플릿</p>
            <p className="mt-1 text-xs text-white">사쿠란보 픽셀 체리 큐브 →</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
