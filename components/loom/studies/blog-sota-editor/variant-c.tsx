'use client';

import { useState } from 'react';

export default function BlogSotaEditorC({ state }: { state: string }) {
  const [chatVisible, setChatVisible] = useState(true);

  return (
    <div className="min-h-screen bg-white px-5 pb-36 pt-6 text-[#09090B]">
      <div className="mx-auto max-w-2xl">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-[#A1A1AA]">작성 중 · 자동 저장</span>
          <button type="button" className="rounded-full bg-[#09090B] px-5 py-2 text-xs font-bold text-white">
            발행
          </button>
        </div>

        {/* Full-bleed calm Add Cover */}
        <div className="mt-6 flex h-60 w-full items-center justify-center rounded-3xl bg-[#F6F6F7] transition-colors hover:bg-[#EFEFF2]">
          <div className="text-center">
            <p className="text-base font-bold text-[#09090B]">+ Add cover</p>
            <p className="mt-1 text-xs text-[#71717A]">사진이나 릴스 스틸컷을 올려 글의 첫인상을 정하세요</p>
          </div>
        </div>

        <input
          type="text"
          defaultValue={state === 'writing' ? 'AI 영상 한 편으로 200만 뷰를 만든 디테일 3가지' : ''}
          placeholder="제목 없음"
          className="mt-8 w-full text-4xl font-bold tracking-[-0.03em] placeholder:text-[#D4D4D8] focus:outline-none"
        />

        <p className="mt-4 text-base leading-[1.9] text-[#3F3F46]">
          {state === 'writing'
            ? '첫 1.7초에 과한 BGM 대신 현장 셔터음과 자연스러운 기자 목소리를 넣었을 때 완주율이 크게 올랐습니다.'
            : "여기를 클릭해 바로 글을 쓰거나 '/'를 눌러 이미지·영상·내 템플릿 카드를 추가하세요."}
        </p>

        {/* Slash block pill */}
        <div className="mt-6 inline-flex items-center gap-2 rounded-full border border-black/10 px-3.5 py-1.5 text-xs text-[#52525B]">
          <span className="font-mono font-bold text-[#09090B]">/</span>
          <span>이미지 · 영상 · 연결 템플릿 추가</span>
        </div>
      </div>

      {/* Compact pill AI chat bar at bottom */}
      <div className="fixed inset-x-0 bottom-5 z-20 mx-auto max-w-xl px-4">
        {chatVisible ? (
          <div className="flex items-center gap-2 rounded-full border border-black/12 bg-white p-2 pl-4 shadow-xl">
            <span className="rounded-full bg-[#FF58AE]/15 px-2 py-0.5 text-[10px] font-bold text-[#09090B]">MCP AI</span>
            <input
              type="text"
              placeholder="AI와 대화하며 다음 문단·목차 구성하기..."
              className="flex-1 text-xs focus:outline-none"
            />
            <button type="button" className="rounded-full bg-[#09090B] px-3.5 py-1.5 text-xs font-bold text-white">
              전송
            </button>
            <button
              type="button"
              onClick={() => setChatVisible(false)}
              className="px-2 text-xs text-[#71717A] hover:text-[#09090B]"
            >
              ✕
            </button>
          </div>
        ) : (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setChatVisible(true)}
              className="rounded-full border border-black/12 bg-white px-4 py-2 text-xs font-bold shadow-lg"
            >
              AI 글쓰기 도우미 열기
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
