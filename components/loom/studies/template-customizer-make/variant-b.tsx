'use client';

import { useState } from 'react';

export default function TemplateCustomizerMakeB({ state }: { state: string }) {
  const [mode, setMode] = useState<'as-is' | 'custom'>(state === 'as-is' ? 'as-is' : 'custom');
  const [bodyNote, setBodyNote] = useState('키 170cm 비율로 글래머러스하게 연출해 줘');
  const [reporterName, setReporterName] = useState('Jennie');

  return (
    <div className="min-h-screen bg-white p-4 text-[#09090B] sm:p-8">
      <div className="mx-auto max-w-xl space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <span className="rounded-full bg-[#F6F6F7] px-2.5 py-1 text-[11px] font-semibold text-[#52525B]">
              비디오 · 11초 · 173크레딧
            </span>
            <h1 className="mt-2 text-2xl font-bold tracking-tight">사쿠란보 · 패션쇼 셀럽 등장</h1>
          </div>
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
            검증됨
          </span>
        </div>

        {/* Explicit 2-Tab Mode Switch */}
        <div className="grid grid-cols-2 rounded-full bg-[#F6F6F7] p-1">
          <button
            type="button"
            onClick={() => setMode('as-is')}
            className={`rounded-full py-2.5 text-xs font-bold transition-all ${
              mode === 'as-is' ? 'bg-[#09090B] text-white shadow-sm' : 'text-[#52525B]'
            }`}
          >
            그대로 만들기 (원클릭)
          </button>
          <button
            type="button"
            onClick={() => setMode('custom')}
            className={`rounded-full py-2.5 text-xs font-bold transition-all ${
              mode === 'custom' ? 'bg-[#09090B] text-white shadow-sm' : 'text-[#52525B]'
            }`}
          >
            내 스타일로 변형하기
          </button>
        </div>

        {mode === 'as-is' ? (
          <div className="space-y-4 rounded-3xl border border-black/[0.08] bg-[#FAFAFB] p-5">
            <div className="flex items-center gap-3">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#09090B] text-xs font-bold text-white">
                내 셀카
              </div>
              <div>
                <p className="text-sm font-bold">얼굴 사진 1장 + 호명 이름만 넣으면 끝</p>
                <p className="mt-0.5 text-xs text-[#52525B]">
                  원본 의상과 카메라 워킹 그대로 내 얼굴이 자연스럽게 들어갑니다.
                </p>
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold">기자가 부를 영문 이름</label>
              <input
                type="text"
                value={reporterName}
                onChange={(e) => setReporterName(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-black/12 bg-white px-3.5 py-2.5 text-xs"
              />
            </div>
            <button
              type="button"
              className="flex min-h-12 w-full items-center justify-center rounded-full bg-[#FF58AE] text-sm font-bold text-[#09090B]"
            >
              173크레딧으로 바로 만들기
            </button>
          </div>
        ) : (
          <div className="space-y-4 rounded-3xl border border-black/[0.1] bg-white p-5 shadow-sm">
            {/* Before / After Auto-Masked Outfit Card */}
            <div>
              <p className="text-xs font-bold">1. 의상 사진 교체 (얼굴 자동 회색 마스킹)</p>
              <div className="mt-2 grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-[#F6F6F7] p-3 text-center">
                  <p className="text-[10px] font-medium text-[#71717A]">원본 템플릿 의상</p>
                  <div className="mx-auto mt-2 flex h-20 w-16 items-center justify-center rounded-xl bg-amber-100 text-[10px] font-semibold text-amber-900">
                    기본 착장
                  </div>
                </div>
                <div className="rounded-2xl border-2 border-[#FF58AE]/50 bg-[#FFF5FA] p-3 text-center">
                  <p className="text-[10px] font-bold text-[#09090B]">내가 올린 의상 ✓</p>
                  <div className="mx-auto mt-2 flex h-20 w-16 flex-col overflow-hidden rounded-xl border border-black/15">
                    <div className="flex h-6 items-center justify-center bg-[#808080] text-[8px] font-bold text-white">
                      회색 마스킹
                    </div>
                    <div className="flex flex-1 items-center justify-center bg-zinc-900 text-[9px] font-semibold text-white">
                      블랙 드레스
                    </div>
                  </div>
                </div>
              </div>
              <p className="mt-1.5 text-[11px] text-emerald-700">
                타인 얼굴이 감지되어 회색 마스킹이 자동 적용되었습니다.
              </p>
            </div>

            {/* Body & Vibe */}
            <div>
              <p className="text-xs font-bold">2. 체형·분위기 요청</p>
              <textarea
                rows={2}
                value={bodyNote}
                onChange={(e) => setBodyNote(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-black/12 bg-[#FAFAFB] p-3 text-xs"
              />
            </div>

            {/* Audio + Name */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <p className="text-xs font-bold">3. 기자 호명 이름 (영문)</p>
                <input
                  type="text"
                  value={reporterName}
                  onChange={(e) => setReporterName(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-black/12 bg-[#FAFAFB] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <p className="text-xs font-bold">4. 커스텀 오디오 (선택)</p>
                <button
                  type="button"
                  className="mt-1.5 w-full rounded-xl border border-dashed border-black/25 bg-[#FAFAFB] px-3 py-2 text-xs font-medium text-[#52525B]"
                >
                  + MP3 / WAV 파일 올리기
                </button>
              </div>
            </div>

            <button
              type="button"
              className="flex min-h-12 w-full items-center justify-center rounded-full bg-[#FF58AE] text-sm font-bold text-[#09090B]"
            >
              변형 설정으로 만들기 · 173크레딧
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
