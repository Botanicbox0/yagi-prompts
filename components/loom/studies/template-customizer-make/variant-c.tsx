'use client';

import { useState } from 'react';

type ChipKey = 'outfit' | 'body' | 'audio' | 'name';

export default function TemplateCustomizerMakeC({ state }: { state: string }) {
  const [selected, setSelected] = useState<ChipKey[]>(
    state === 'as-is' ? ['name'] : state === 'custom-outfit' ? ['outfit', 'name'] : ['outfit', 'body', 'name'],
  );
  const [bodyNote, setBodyNote] = useState('영상에서 키 170cm 정도로 크고 글래머러스하게 나오게 해줘');
  const [nameVal, setNameVal] = useState('Jennie');

  const toggle = (key: ChipKey) =>
    setSelected((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));

  const chips: Array<{ key: ChipKey; label: string }> = [
    { key: 'outfit', label: '의상 사진 바꾸기' },
    { key: 'body', label: '체형·비율 조정' },
    { key: 'audio', label: '오디오 파일 첨부' },
    { key: 'name', label: '기자 호명 이름' },
  ];

  return (
    <div className="min-h-screen bg-[#FAFAFB] p-4 text-[#09090B] sm:p-8">
      <div className="mx-auto max-w-xl space-y-4 rounded-3xl border border-black/[0.08] bg-white p-6 shadow-sm">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold text-[#71717A]">A2UI 맞춤 제작</p>
            <h1 className="text-xl font-bold tracking-tight">어디만 바꾸고 싶으세요?</h1>
          </div>
          <span className="rounded-full bg-[#F6F6F7] px-3 py-1 text-xs font-bold">173크레딧</span>
        </div>

        {/* Guided A2UI Option Chips */}
        <div className="flex flex-wrap gap-2">
          {chips.map((c) => {
            const on = selected.includes(c.key);
            return (
              <button
                key={c.key}
                type="button"
                onClick={() => toggle(c.key)}
                className={`rounded-full px-3.5 py-2 text-xs font-semibold transition-colors ${
                  on
                    ? 'bg-[#09090B] text-white'
                    : 'border border-black/12 bg-white text-[#52525B] hover:border-black/40'
                }`}
              >
                {on ? '✓ ' : '+ '}
                {c.label}
              </button>
            );
          })}
        </div>

        {/* Only active A2UI cards appear */}
        <div className="space-y-3">
          {selected.includes('outfit') ? (
            <div className="rounded-2xl border border-black/[0.08] bg-[#F8F8FA] p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold">의상 레퍼런스</p>
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                  얼굴 자동 회색 마스킹 완료
                </span>
              </div>
              <div className="mt-2.5 flex items-center gap-3">
                <div className="flex h-14 w-11 flex-col overflow-hidden rounded-lg border border-black/15">
                  <div className="h-4 bg-[#808080]" />
                  <div className="flex-1 bg-rose-200" />
                </div>
                <p className="text-xs leading-relaxed text-[#52525B]">
                  사진 속 모델의 얼굴 영역을 회색으로 안전하게 가렸어요. 의상 실루엣만 적용되고 내 얼굴은 유지됩니다.
                </p>
              </div>
            </div>
          ) : null}

          {selected.includes('body') ? (
            <div className="rounded-2xl border border-black/[0.08] bg-[#F8F8FA] p-4">
              <p className="text-xs font-bold">체형·분위기 한 줄 요청</p>
              <input
                type="text"
                value={bodyNote}
                onChange={(e) => setBodyNote(e.target.value)}
                className="mt-2 w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-xs"
              />
            </div>
          ) : null}

          {selected.includes('audio') ? (
            <div className="rounded-2xl border border-dashed border-black/20 bg-[#F8F8FA] p-4 text-center">
              <p className="text-xs font-semibold">MP3 · WAV 오디오를 드래그해 주세요</p>
              <p className="mt-1 text-[11px] text-[#71717A]">넣지 않으면 자연스러운 현장 셔터음과 기자 음성으로 생성됩니다.</p>
            </div>
          ) : null}

          {selected.includes('name') ? (
            <div className="rounded-2xl border border-black/[0.08] bg-[#F8F8FA] p-4">
              <p className="text-xs font-bold">영상에서 기자가 부를 이름 (영문)</p>
              <input
                type="text"
                value={nameVal}
                onChange={(e) => setNameVal(e.target.value)}
                className="mt-2 w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-xs"
              />
              <p className="mt-1.5 text-[11px] text-[#52525B]">
                현장 음성 미리보기: “Hey {nameVal || 'Jennie'}, look at the camera please!”
              </p>
            </div>
          ) : null}
        </div>

        <button
          type="button"
          className="flex min-h-12 w-full items-center justify-center rounded-full bg-[#FF58AE] text-sm font-bold text-[#09090B]"
        >
          이 구성으로 영상 만들기
        </button>
      </div>
    </div>
  );
}
