'use client';

import { useState } from 'react';

export default function TemplateCustomizerMakeA({ state }: { state: string }) {
  const [customOpen, setCustomOpen] = useState(state !== 'as-is');
  const [outfitAttached, setOutfitAttached] = useState(state !== 'as-is');
  const [audioAttached, setAudioAttached] = useState(state === 'custom-full');
  const [refVideoAttached, setRefVideoAttached] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [scrubSec, setScrubSec] = useState(4);
  const [bodyNote, setBodyNote] = useState(
    state === 'custom-full' ? '영상에서 키가 170cm 정도로 크고 몸매가 글래머러스하게 나오게 해줘' : '',
  );
  const [reporterName, setReporterName] = useState(state === 'custom-full' ? 'Jennie' : '');
  const [mobileAlertOpen, setMobileAlertOpen] = useState(false);

  const estimatedSeconds = bodyNote.trim().length > 24 ? 13 : 11;
  const estimatedCredits = estimatedSeconds === 13 ? 204 : 173;

  return (
    <div className="min-h-screen bg-white p-4 text-[#09090B] sm:p-8">
      <div className="mx-auto grid max-w-4xl gap-8 lg:grid-cols-[minmax(0,1fr)_420px]">
        {/* Left (Desktop) / Top (Mobile): Auto-playing video with free scrub bar & seconds */}
        <div className="space-y-3">
          <div className="relative flex aspect-[9/16] max-h-[540px] w-full flex-col justify-between overflow-hidden rounded-3xl bg-gradient-to-b from-zinc-900 via-zinc-800 to-black p-5 text-white">
            <div className="space-y-1">
              <span className="inline-flex rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-medium backdrop-blur">
                9:16 · 11초 · HappyWan 720p
              </span>
              <p className="text-lg font-bold">사쿠란보 픽셀 체리 · 패션쇼 셀럽 등장</p>
              <p className="text-xs text-white/75">자동 재생 중에도 하단 바에서 원하는 초로 자유롭게 이동할 수 있어요.</p>
            </div>

            {/* Interactive Video Scrub Bar with Seconds */}
            <div className="flex items-center gap-2 rounded-full bg-black/55 px-3 py-2 backdrop-blur-md">
              <span className="text-[11px] font-bold">❚❚</span>
              <input
                type="range"
                min={0}
                max={11}
                step={0.5}
                value={scrubSec}
                onChange={(e) => setScrubSec(Number(e.target.value))}
                aria-label="영상 구간 이동"
                className="h-1.5 flex-1 cursor-pointer accent-[#FF58AE]"
              />
              <span className="font-mono text-[10px] tabular-nums text-white/90">
                0:{String(Math.floor(scrubSec)).padStart(2, '0')} / 0:11
              </span>
            </div>
          </div>
        </div>

        {/* Right (Desktop) / Bottom (Mobile): Make Card + Inline Customizer Accordion */}
        <div className="space-y-4">
          <div>
            <p className="text-xs font-medium text-[#63636B]">비디오</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">나이트 패션쇼 셀럽 등장</h1>
            <p className="mt-1.5 text-xs text-[#63636B]">@yunseolfromseoul · 검증됨</p>
          </div>

          <div className="rounded-[22px] bg-[#F6F6F7] p-5">
            <div className="flex items-baseline justify-between">
              <p className="text-2xl font-bold tracking-tight tabular-nums">{estimatedCredits}크레딧</p>
              <span className="text-xs text-[#52525B]">
                {estimatedSeconds}초 예상 · 720p 기본
              </span>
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

            {/* Custom Name Slot */}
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
              <span>내 스타일로 변형하기 (의상 · 오디오 · 추가 수정)</span>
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

                {/* Chat-like Additional Modification Request + ! Tooltip + Multi-File Ref */}
                <div className="border-t border-black/[0.06] pt-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold">추가 수정 요청 (선택)</label>
                    <div className="group relative">
                      <button
                        type="button"
                        onClick={() => setInfoOpen((v) => !v)}
                        aria-label="추가 수정 요청 유의사항"
                        className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-black/20 text-[11px] font-bold text-[#52525B] hover:border-black hover:text-black"
                      >
                        !
                      </button>
                      <div
                        className={`absolute right-0 bottom-full z-20 mb-1.5 w-64 rounded-xl bg-[#09090B] p-2.5 text-[11px] leading-relaxed text-white shadow-lg ${
                          infoOpen ? 'block' : 'hidden group-hover:block group-focus-within:block'
                        }`}
                      >
                        너무 많은 추가 수정 요청은 의도하지 않은 결과물을 만들 수 있습니다. AI가 요청 사항에 따라 영상의 길이를 일부 조정할 수 있습니다.
                      </div>
                    </div>
                  </div>

                  <div className="mt-1.5 rounded-2xl border border-black/12 bg-[#FAFAFA] p-2.5">
                    <textarea
                      rows={2}
                      value={bodyNote}
                      onChange={(e) => setBodyNote(e.target.value)}
                      placeholder="예: 영상에서 키가 170cm 정도로 크고 비율이 글래머러스하게 나오게 해줘"
                      className="w-full resize-none bg-transparent text-xs leading-relaxed focus:outline-none"
                    />
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.06] pt-2">
                      <button
                        type="button"
                        onClick={() => setRefVideoAttached((v) => !v)}
                        className="rounded-full border border-black/15 bg-white px-2.5 py-1 text-[10px] font-semibold text-[#3F3F46]"
                      >
                        {refVideoAttached ? '✓ 참고 파일 첨부됨' : '+ 이미지·영상·파일 첨부'}
                      </button>
                      <span className="font-mono text-[10px] font-semibold text-[#09090B] tabular-nums">
                        AI 예상 {estimatedSeconds}초 · 최종 {estimatedCredits}크레딧
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            <button
              type="button"
              onClick={() => setMobileAlertOpen(estimatedSeconds !== 11 || Boolean(bodyNote.trim()))}
              className="mt-4 flex min-h-12 w-full items-center justify-center rounded-full bg-[#FF58AE] text-sm font-bold text-[#09090B] transition-colors hover:bg-[#FF389F]"
            >
              {outfitAttached || bodyNote.trim()
                ? `커스텀 설정으로 만들기 · ${estimatedCredits}크레딧`
                : '내 얼굴로 바로 만들기 · 173크레딧'}
            </button>

            {mobileAlertOpen ? (
              <div className="mt-3 rounded-2xl border border-[#09090B]/15 bg-white p-3.5 text-xs shadow-sm">
                <p className="font-bold text-[#09090B]">최종 크레딧 확인</p>
                <p className="mt-1 leading-relaxed text-[#52525B]">
                  추가 수정 요청에 따라 AI 예상 길이 {estimatedSeconds}초 · 최종 {estimatedCredits}크레딧이 소모됩니다.
                </p>
                <div className="mt-2.5 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setMobileAlertOpen(false)}
                    className="rounded-full border border-black/15 px-3 py-1 text-[11px] font-semibold"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileAlertOpen(false)}
                    className="rounded-full bg-[#09090B] px-3 py-1 text-[11px] font-bold text-white"
                  >
                    확인 후 만들기
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
