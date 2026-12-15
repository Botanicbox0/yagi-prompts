'use client';

import { useState } from 'react';

export default function BlogSotaEditorA({ state }: { state: string }) {
  const [title, setTitle] = useState(
    state === 'writing' ? '파리 야간 패션쇼 셀럽 입장 릴스를 HappyWan으로 11초 만에 만든 과정' : '',
  );
  const [body, setBody] = useState(
    state === 'writing'
      ? '음악을 빼고 셔터 연사와 현장 기자 음성만 살렸더니 조회수가 3배 뛰었습니다. 아래에서 내 영문 이름만 넣고 바로 만들어 볼 수 있어요.'
      : '',
  );
  const [coverAdded, setCoverAdded] = useState(state === 'writing');
  const [chatOpen, setChatOpen] = useState(true);
  const [chatInput, setChatInput] = useState('');

  return (
    <div className="min-h-screen bg-white pb-40 text-[#09090B]">
      {/* Minimal top bar */}
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-black/[0.06] bg-white/90 px-5 py-3 backdrop-blur">
        <div className="flex items-center gap-3">
          <span className="text-xs font-semibold text-[#71717A]">← 내 블로그</span>
          <span className="rounded-full bg-[#F6F6F7] px-2.5 py-0.5 text-[11px] text-[#52525B]">임시 저장됨</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="rounded-full border border-black/12 px-3.5 py-1.5 text-xs font-semibold text-[#09090B]"
          >
            미리보기
          </button>
          <button
            type="button"
            className="rounded-full bg-[#FF58AE] px-4 py-1.5 text-xs font-bold text-[#09090B] hover:bg-[#FF389F]"
          >
            발행하기
          </button>
        </div>
      </header>

      {/* Clean Substack-inspired canvas */}
      <article className="mx-auto max-w-2xl px-5 pt-10">
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="제목을 입력하세요"
          className="w-full text-3xl font-bold tracking-tight text-[#09090B] placeholder:text-[#D4D4D8] focus:outline-none sm:text-4xl"
        />

        {/* Large Add Cover drag-and-drop area */}
        <button
          type="button"
          onClick={() => setCoverAdded((v) => !v)}
          className={`mt-6 flex h-56 w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed transition-colors ${
            coverAdded
              ? 'border-transparent bg-gradient-to-br from-zinc-900 via-zinc-800 to-zinc-700 text-white'
              : 'border-black/15 bg-[#FAFAFB] text-[#71717A] hover:border-black/35'
          }`}
        >
          {coverAdded ? (
            <div className="space-y-1 text-center">
              <p className="text-xs font-semibold text-[#FF8DC7]">커버 이미지 적용됨</p>
              <p className="text-sm font-bold">클릭하거나 이미지를 드래그해 교체</p>
            </div>
          ) : (
            <div className="space-y-1.5 text-center">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white text-lg shadow-xs">
                +
              </span>
              <p className="text-sm font-bold text-[#09090B]">Add cover</p>
              <p className="text-xs text-[#71717A]">커버 이미지를 클릭하거나 여기로 드래그하세요</p>
            </div>
          )}
        </button>

        {/* Body editor */}
        <textarea
          rows={7}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="이야기를 시작하세요... '/'를 눌러 이미지·영상·템플릿 카드를 넣을 수 있어요."
          className="mt-7 w-full resize-none text-base leading-[1.85] text-[#18181B] placeholder:text-[#A1A1AA] focus:outline-none"
        />

        {/* Linked Template Try-It Card at Bottom of Post */}
        <div className="mt-8 rounded-2xl border border-black/[0.08] bg-[#F6F6F7] p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="text-[11px] font-semibold text-[#52525B]">이 글과 연결된 템플릿</span>
              <h3 className="text-base font-bold">나이트 패션쇼 셀럽 등장</h3>
              <p className="text-xs text-[#52525B]">11초 · 9:16 · 173크레딧 · 독자가 바로 내 얼굴로 만들 수 있어요</p>
            </div>
            <button
              type="button"
              className="rounded-full bg-[#09090B] px-5 py-2.5 text-xs font-bold text-white"
            >
              내 얼굴로 바로 만들기 →
            </button>
          </div>
        </div>
      </article>

      {/* Bottom Floating AI / MCP Writing Chat (Open by default, toggleable) */}
      <div className="fixed inset-x-0 bottom-4 z-20 mx-auto max-w-2xl px-4">
        {chatOpen ? (
          <div className="rounded-2xl border border-black/12 bg-[#09090B] p-3.5 text-white shadow-2xl">
            <div className="mb-2 flex items-center justify-between text-[11px]">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                <span className="font-semibold">AI 블로그 어시스턴트 · 내 MCP 연결됨</span>
              </div>
              <button
                type="button"
                onClick={() => setChatOpen(false)}
                className="text-white/60 hover:text-white"
              >
                숨기기 ▾
              </button>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="예: 방금 올린 영상 제작 과정을 Substack 톤으로 자연스럽게 초안 써줘..."
                className="flex-1 rounded-xl bg-white/10 px-3.5 py-2.5 text-xs text-white placeholder:text-white/50 focus:outline-none"
              />
              <button
                type="button"
                className="rounded-xl bg-[#FF58AE] px-4 py-2.5 text-xs font-bold text-[#09090B]"
              >
                생성
              </button>
            </div>
          </div>
        ) : (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setChatOpen(true)}
              className="rounded-full bg-[#09090B] px-4 py-2.5 text-xs font-bold text-white shadow-xl"
            >
              AI 글쓰기 챗 열기 ▴
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
