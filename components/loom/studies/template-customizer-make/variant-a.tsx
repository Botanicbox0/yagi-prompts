'use client';

import { useState } from 'react';

export default function TemplateCustomizerMakeA({ state }: { state: string }) {
  const [customOpen, setCustomOpen] = useState(state !== 'as-is');
  const [outfitAttached, setOutfitAttached] = useState(state !== 'as-is');
  const [audioAttached, setAudioAttached] = useState(state === 'custom-full');
  const [bodyNote, setBodyNote] = useState(
    state === 'custom-full' ? '영상에서 키가 170cm 정도로 크고 몸매가 글래머러스하게 나오게 해줘' : '',
  );
  const [reporterName, setReporterName] = useState(state === 'custom-full' ? 'Jennie' : '');

  return (
    <div className="min-h-screen bg-white p-4 text-[#09090B] sm:p-8">
      <div className="mx-auto grid max-w-4xl gap-8 lg:grid-cols-[minmax(0,1fr)_420px]">
        {/* Left: Clean vertical reel stage */}
        <div className="space-y-3">
          <div className="relative flex aspect-[9/16] max-h-[520px] w-full items-end overflow-hidden rounded-3xl bg-gradient-to-b from-zinc-900 via-zinc-800 to-black p-5 text-white">
            <div className="space-y-1">
              <span className="inline-flex rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-medium backdrop-blur">
                9:16 · 11초 · HappyWan 720p
              </span>
              <p className="text-lg font-bold">사쿠란보 픽셀 체리 · 패션쇼 셀럽 입장</p>
              <p className="text-xs text-white/75">내 얼굴 한 장으로 바로 만들거나 의상·체형·호명 이름만 살짝 바꿀 수 있어요.</p>
            </div>
          </div>
        </div>

        {/* Right: Make Card FIRST + Collapsible Inline Customizer */}
        <div className="space-y-4">
          <div>
            <p className="text-xs font-medium text-[#63636B]">비디오</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">나이트 패션쇼 셀럽 등장</h1>
            <p className="mt-1.5 text-xs text-[#63636B]">@yunseolfromseoul · 검증됨</p>
          </div>

          <div className="rounded-[22px] bg-[#F6F6F7] p-5">
            <div className="flex items-baseline justify-between">
              <p className="text-2xl font-bold tracking-tight">173크레딧</p>
              <span className="text-xs text-[#52525B]">720p 기본 · 1080p 선택</span>
            </div>

            {/* Selfie pill */}
            <div className="mt-4 flex items-center justify-between rounded-2xl bg-white p-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-900 text-xs font-bold text-white">
                  나
                </div>
                <div>
                  <p className="text-xs font-semibold">내 얼굴 사진 선택됨</p>
                  <p className="text-[11px] text-[#71717A]">원본 헤어·메이크업 자연 유지</p>
                </div>
              </div>
              <button type="button" className="text-xs font-semibold text-[#52525B] underline">
                변경
              </button>
            </div>

            {/* Custom Name Slot (live on fashion-show-arrival) */}
            <div className="mt-3 rounded-2xl bg-white p-3">
              <label className="block text-xs font-semibold text-[#09090B]">
                영상에서 기자가 본인을 어떤 이름으로 불렀으면 좋겠나요? (영문)
              </label>
              <input
                type="text"
                value={reporterName}
                onChange={(e) => setReporterName(e.target.value)}
                placeholder="예: Jennie, Mina"
                className="mt-1.5 w-full rounded-xl border border-[#09090B]/12 bg-[#FAFAFA] px-3 py-2 text-xs focus:border-[#09090B] focus:outline-none"
              />
            </div>

            {/* Accordion toggle for optional customizer */}
            <button
              type="button"
              onClick={() => setCustomOpen((v) => !v)}
              className="mt-3 flex w-full items-center justify-between rounded-2xl border border-[#09090B]/10 bg-white px-3.5 py-2.5 text-xs font-semibold text-[#09090B] hover:border-[#09090B]/30"
            >
              <span>내 스타일로 변형하기 (의상·오디오·체형 선택)</span>
              <span>{customOpen ? '접기 ▲' : '펼치기 ▼'}</span>
            </button>

            {customOpen ? (
              <div className="mt-2.5 space-y-3 rounded-2xl border border-[#09090B]/10 bg-white p-3.5">
                {/* Outfit swap + auto gray face mask */}
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold">의상 사진 교체</p>
                    <p className="text-[11px] text-[#71717A]">사진에 다른 얼굴이 있으면 자동으로 회색 마스킹 처리돼요.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOutfitAttached((v) => !v)}
                    className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold ${
                      outfitAttached ? 'bg-[#09090B] text-white' : 'bg-[#F6F6F7] text-[#09090B]'
                    }`}
                  >
                    {outfitAttached ? '의상 첨부됨' : '+ 사진 올리기'}
                  </button>
                </div>

                {outfitAttached ? (
                  <div className="flex items-center gap-3 rounded-xl bg-[#F6F6F7] p-2.5">
                    <div className="flex h-12 w-10 shrink-0 flex-col overflow-hidden rounded-lg border border-black/10">
                      <div className="flex h-4 items-center justify-center bg-[#808080] text-[7px] font-bold text-white">
                        MASK
                      </div>
                      <div className="flex flex-1 items-center justify-center bg-amber-100 text-[8px] font-semibold text-amber-950">
                        Dress
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-bold text-emerald-700">✓ 모델 얼굴 감지 · 회색 마스킹 자동 적용</p>
                      <p className="text-[10px] text-[#52525B]">의상 디테일만 반영되고 내 얼굴 정체성은 그대로 유지됩니다.</p>
                    </div>
                  </div>
                ) : null}

                {/* Audio swap */}
                <div className="flex items-center justify-between border-t border-black/[0.06] pt-2.5">
                  <div>
                    <p className="text-xs font-semibold">배경음·오디오 파일</p>
                    <p className="text-[11px] text-[#71717A]">
                      {audioAttached ? 'my-press-ambience.mp3 연결됨' : '기본: 현장 셔터음 + 영문 기자 호명(음악 없음)'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAudioAttached((v) => !v)}
                    className="rounded-full border border-black/15 px-3 py-1 text-[11px] font-medium"
                  >
                    {audioAttached ? '해제' : '+ 오디오'}
                  </button>
                </div>

                {/* Natural-language body / proportion tweak */}
                <div className="border-t border-black/[0.06] pt-2.5">
                  <label className="block text-xs font-semibold">체형·분위기 간단 요청 (선택)</label>
                  <textarea
                    rows={2}
                    value={bodyNote}
                    onChange={(e) => setBodyNote(e.target.value)}
                    placeholder="예: 영상에서 키가 170cm 정도로 크고 비율이 글래머러스하게 나오게 해줘"
                    className="mt-1.5 w-full rounded-xl border border-black/12 bg-[#FAFAFA] p-2.5 text-xs focus:border-[#09090B] focus:outline-none"
                  />
                </div>
              </div>
            ) : null}

            <button
              type="button"
              className="mt-4 flex min-h-12 w-full items-center justify-center rounded-full bg-[#FF58AE] text-sm font-bold text-[#09090B] transition-colors hover:bg-[#FF389F]"
            >
              {outfitAttached || bodyNote.trim() ? '커스텀 설정으로 만들기' : '내 얼굴로 바로 만들기'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
