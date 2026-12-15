'use client';

import { useState } from 'react';

export default function BlogSotaEditorB({ state }: { state: string }) {
  const [chatOpen, setChatOpen] = useState(true);
  const [coverReady, setCoverReady] = useState(state === 'writing');

  return (
    <div className="min-h-screen bg-[#FAFAFB] pb-40 text-[#09090B]">
      {/* Naver-inspired intuitive top formatting & media toolbar */}
      <div className="sticky top-0 z-10 border-b border-black/[0.08] bg-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-1 text-xs">
            {['사진', '동영상', '인용구', '구분선', '링크', '내 템플릿 삽입'].map((tool) => (
              <button
                key={tool}
                type="button"
                className="rounded-lg px-2.5 py-1.5 font-medium text-[#3F3F46] hover:bg-[#F4F4F5]"
              >
                {tool}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className="rounded-lg border border-black/12 px-3 py-1.5 text-xs font-semibold">
              저장
            </button>
            <button type="button" className="rounded-lg bg-[#09090B] px-4 py-1.5 text-xs font-bold text-white">
              발행
            </button>
          </div>
        </div>
      </div>

      {/* Paper Sheet */}
      <div className="mx-auto mt-6 max-w-3xl rounded-2xl border border-black/[0.06] bg-white p-6 shadow-xs sm:p-10">
        <button
          type="button"
          onClick={() => setCoverReady((v) => !v)}
          className="flex h-48 w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-black/15 bg-[#F8F8FA] transition-colors hover:border-[#09090B]/40"
        >
          <span className="text-sm font-bold">{coverReady ? '대표 커버 이미지 등록됨 (변경)' : '+ Add cover (대표 이미지 드래그)'}</span>
          <span className="mt-1 text-xs text-[#71717A]">JPG · PNG · WebP · MP4 첫 프레임 지원</span>
        </button>

        <input
          type="text"
          defaultValue={state === 'writing' ? '셀럽 입장 릴스 제작기 & 무료 프롬프트 팁' : ''}
          placeholder="제목"
          className="mt-6 w-full border-b border-black/[0.08] pb-4 text-3xl font-bold placeholder:text-[#D4D4D8] focus:outline-none"
        />

        <textarea
          rows={8}
          defaultValue={
            state === 'writing'
              ? '기자 플래시와 셔터 연사가 어우러지는 야간 조명 연출 포인트를 정리했습니다. 아래 템플릿 카드를 눌러 바로 내 얼굴로 테스트해 보세요.'
              : ''
          }
          placeholder="본문을 작성하거나 아래 AI 공저 챗으로 단락을 함께 구성해 보세요..."
          className="mt-5 w-full resize-none text-[15px] leading-[1.9] placeholder:text-[#A1A1AA] focus:outline-none"
        />

        {/* Embedded template strip */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FF58AE]/35 bg-[#FFF5FA] p-4">
          <div>
            <p className="text-xs font-bold text-[#09090B]">연결된 템플릿 · 나이트 패션쇼 셀럽 등장</p>
            <p className="text-[11px] text-[#52525B]">독자가 글을 읽고 바로 173크레딧으로 만들어 볼 수 있어요.</p>
          </div>
          <button type="button" className="rounded-full bg-[#FF58AE] px-4 py-2 text-xs font-bold text-[#09090B]">
            템플릿 변경
          </button>
        </div>
      </div>

      {/* Bottom Docked AI / MCP Chat */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-black/10 bg-white/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto max-w-3xl">
          {chatOpen ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] text-[#52525B]">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-[#09090B]">AI 글쓰기 파트너 (MCP)</span>
                  {['도입부 다듬기', '제작 과정 표 정리', '연결 템플릿 소개 문구'].map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      className="rounded-full bg-[#F4F4F5] px-2.5 py-0.5 text-[10px] font-semibold text-[#3F3F46] hover:bg-zinc-200"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
                <button type="button" onClick={() => setChatOpen(false)} className="font-semibold">
                  접기 ▾
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="내 Claude·Codex MCP와 대화하며 글 구성하기..."
                  className="flex-1 rounded-xl border border-black/15 px-3.5 py-2 text-xs focus:border-[#09090B] focus:outline-none"
                />
                <button type="button" className="rounded-xl bg-[#09090B] px-4 py-2 text-xs font-bold text-white">
                  보내기
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setChatOpen(true)}
              className="w-full rounded-xl bg-[#F4F4F5] py-2 text-xs font-semibold text-[#09090B]"
            >
              AI 블로그 글쓰기 챗 펼치기 ▴
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
