'use client';

import { useState } from 'react';

export default function TemplateCustomizerMakeD({ state }: { state: string }) {
  const [maskedOutfit, setMaskedOutfit] = useState(state !== 'as-is');
  const [bodyNote, setBodyNote] = useState(
    state === 'custom-full' ? '키 170cm 글래머러스한 비율로 자연스럽게' : '',
  );
  const [reporterName, setReporterName] = useState('Jennie');

  return (
    <div className="min-h-screen bg-white p-4 text-[#09090B] sm:p-8">
      <div className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
        {/* Left editorial reel poster */}
        <div className="flex flex-col justify-between rounded-[28px] bg-[#09090B] p-6 text-white">
          <div className="flex items-center justify-between text-[11px] text-white/70">
            <span>@yunseolfromseoul</span>
            <span>9:16 · 11초</span>
          </div>
          <div className="my-12 space-y-2">
            <p className="text-xs font-semibold text-[#FF58AE]">HAPPYWAN · 현장음 특화</p>
            <h1 className="text-2xl font-bold leading-tight">나이트 패션쇼 셀럽 등장</h1>
            <p className="text-xs leading-relaxed text-white/70">
              음악 없이 플래시·셔터음과 기자들이 내 이름을 부르는 리얼 레드카펫 입장 릴스.
            </p>
          </div>
          <div className="rounded-2xl bg-white/10 p-3 text-xs backdrop-blur">
            <span className="font-bold text-[#FF8DC7]">173크레딧</span> · 720p 기본 (1080p 선택 가능)
          </div>
        </div>

        {/* Right visual slot deck */}
        <div className="flex flex-col justify-between space-y-5 rounded-[28px] border border-black/[0.08] bg-[#FAFAFB] p-6">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">장면 구성 슬롯</h2>
              <span className="text-xs text-[#71717A]">원하는 슬롯만 골라 교체하세요</span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl bg-white p-4 shadow-xs">
                <p className="text-[11px] font-semibold text-[#71717A]">필수 · 내 얼굴</p>
                <p className="mt-1 text-sm font-bold">등록된 정면 셀카</p>
                <p className="mt-1 text-[11px] text-emerald-700">헤어·메이크업 자연 유지</p>
              </div>

              <button
                type="button"
                onClick={() => setMaskedOutfit((v) => !v)}
                className={`rounded-2xl p-4 text-left transition-all ${
                  maskedOutfit ? 'border-2 border-[#09090B] bg-white' : 'border border-dashed border-black/20 bg-white/60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-semibold text-[#71717A]">선택 · 의상 사진</p>
                  <span className="rounded-full bg-[#808080] px-2 py-0.5 text-[9px] font-bold text-white">
                    {maskedOutfit ? '자동 마스킹 ON' : '기본 의상'}
                  </span>
                </div>
                <p className="mt-1 text-sm font-bold">{maskedOutfit ? '커스텀 의상 적용됨' : '+ 내 의상 사진 넣기'}</p>
                <p className="mt-1 text-[11px] text-[#52525B]">타인 얼굴은 회색으로 자동 마스킹됩니다.</p>
              </button>

              <div className="rounded-2xl bg-white p-4 shadow-xs">
                <p className="text-[11px] font-semibold text-[#71717A]">필수 · 기자 호명 이름 (영문)</p>
                <input
                  type="text"
                  value={reporterName}
                  onChange={(e) => setReporterName(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-black/12 px-2.5 py-1.5 text-xs font-semibold"
                />
              </div>

              <div className="rounded-2xl bg-white p-4 shadow-xs">
                <p className="text-[11px] font-semibold text-[#71717A]">선택 · 체형·무드 요청</p>
                <input
                  type="text"
                  value={bodyNote}
                  onChange={(e) => setBodyNote(e.target.value)}
                  placeholder="예: 키 170cm 글래머러스하게"
                  className="mt-1.5 w-full rounded-lg border border-black/12 px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-black/[0.08] pt-4">
            <p className="text-xs text-[#52525B]">
              {maskedOutfit || bodyNote.trim() ? '커스텀 변형 설정 완료' : '원본 템플릿 그대로 빠르게 생성'}
            </p>
            <button
              type="button"
              className="inline-flex min-h-12 items-center rounded-full bg-[#FF58AE] px-7 text-sm font-bold text-[#09090B] hover:bg-[#FF389F]"
            >
              내 얼굴로 만들기 · 173크레딧
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
