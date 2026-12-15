'use client';

import { useState } from 'react';

export default function BlogSotaEditorD({ state }: { state: string }) {
  const [title, setTitle] = useState(
    state === 'writing' ? '나이트 패션쇼 셀럽 등장 릴스 제작 비하인드' : '새 제작 노트',
  );
  const [chatOpen, setChatOpen] = useState(true);

  return (
    <div className="min-h-screen bg-[#F6F6F7] p-4 text-[#09090B] sm:p-6">
      <div className="mx-auto grid max-w-6xl gap-5 lg:grid-cols-[minmax(0,1.15fr)_380px]">
        {/* Left: Editor + Bottom AI Chat */}
        <div className="flex flex-col justify-between rounded-3xl border border-black/[0.08] bg-white p-6">
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#71717A]">블로그 에디터</span>
              <button type="button" className="rounded-full bg-[#FF58AE] px-4 py-1.5 text-xs font-bold text-[#09090B]">
                발행하기
              </button>
            </div>
            <div className="flex h-44 items-center justify-center rounded-2xl border-2 border-dashed border-black/15 bg-[#FAFAFB] text-center">
              <div>
                <p className="text-sm font-bold">+ Add cover</p>
                <p className="mt-1 text-xs text-[#71717A]">커버 이미지를 드래그해 올리세요</p>
              </div>
            </div>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full text-2xl font-bold tracking-tight focus:outline-none"
            />
            <textarea
              rows={6}
              defaultValue="이번 릴스는 HappyWan 720p를 기본으로 잡아 제작 비용을 절반 이하로 낮추면서도 현장 셔터 사운드 몰입감을 끌어올렸습니다."
              className="w-full resize-none text-sm leading-relaxed text-[#3F3F46] focus:outline-none"
            />
          </div>

          <div className="mt-6 rounded-2xl bg-[#09090B] p-3.5 text-white">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[#FF8DC7]">하단 AI · MCP 공저 챗</span>
              <button type="button" onClick={() => setChatOpen((v) => !v)} className="text-white/60">
                {chatOpen ? '접기' : '열기'}
              </button>
            </div>
            {chatOpen ? (
              <div className="mt-2 flex gap-2">
                <input
                  type="text"
                  placeholder="로컬 Claude/Codex MCP로 문단 구성·이미지 배치 요청..."
                  className="flex-1 rounded-xl bg-white/10 px-3 py-2 text-xs text-white placeholder:text-white/50 focus:outline-none"
                />
                <button type="button" className="rounded-xl bg-[#FF58AE] px-3.5 py-2 text-xs font-bold text-[#09090B]">
                  적용
                </button>
              </div>
            ) : null}
          </div>
        </div>

        {/* Right: Live Reader + Connected Template Preview */}
        <aside className="space-y-4 rounded-3xl border border-black/[0.08] bg-white p-5">
          <p className="text-[11px] font-bold text-[#71717A]">독자 화면 미리보기</p>
          <div className="rounded-2xl bg-[#FAFAFB] p-4">
            <h3 className="text-base font-bold leading-snug">{title || '제목을 입력하세요'}</h3>
            <p className="mt-2 text-xs leading-relaxed text-[#52525B]">
              글을 읽은 독자가 맨 아래 연결된 템플릿을 눌러 곧바로 내 얼굴로 만들어 볼 수 있습니다.
            </p>
          </div>
          <div className="rounded-2xl bg-[#09090B] p-4 text-white">
            <p className="text-[10px] font-semibold text-[#FF8DC7]">글 하단 자동 연결 템플릿</p>
            <p className="mt-1 text-sm font-bold">나이트 패션쇼 셀럽 등장</p>
            <p className="mt-1 text-[11px] text-white/70">11초 · 173크레딧 · HappyWan</p>
            <button type="button" className="mt-3 w-full rounded-full bg-[#FF58AE] py-2 text-xs font-bold text-[#09090B]">
              이 장면 내 얼굴로 만들기
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
