'use client';

import { useState } from 'react';

export default function TwingStudioComposerA({ state }: { state: string }) {
  const [medium, setMedium] = useState<'video' | 'image'>('video');
  const [videoModel, setVideoModel] = useState<'happywan' | 'seedance-2.5'>('happywan');
  const [bottomTab, setBottomTab] = useState<'recreate' | 'projects'>(
    state === 'v1-revise' ? 'projects' : 'recreate',
  );
  const [prompt, setPrompt] = useState(
    state === 'a2ui-flow'
      ? '첨부한 패션쇼 영상의 구도와 조명은 유지하고, 주인공만 내 얼굴로 바꿔줘'
      : '',
  );

  return (
    <div className="min-h-screen bg-[#08080A] px-4 py-8 text-[#EFEFF1] sm:px-8">
      <div className="mx-auto max-w-5xl space-y-10">
        {/* Top quiet status strip */}
        <div className="flex items-center justify-between text-xs text-[#A1A1AA]">
          <div className="flex items-center gap-2">
            <span className="font-bold tracking-tight text-white">Twing Studio</span>
            <span className="rounded-full border border-white/[0.1] px-2.5 py-0.5 text-[10px] text-emerald-300">
              MCP 연결 가능
            </span>
          </div>
          <span className="rounded-full bg-[#17171C] px-3 py-1 font-mono text-[11px] text-white">
            보유 1,240 cr
          </span>
        </div>

        {/* Center Hero Composer */}
        <section className="mx-auto max-w-2xl space-y-5 text-center">
          <div className="space-y-2">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#FF58AE]">
              TWINGS AI MEDIA ENGINE
            </p>
            <h1 className="text-3xl font-bold tracking-[-0.03em] text-white sm:text-4xl">
              Create Exceptional Quality, with Minimum Effort
            </h1>
            <p className="text-xs text-[#A1A1AA] sm:text-sm">
              원하는 레퍼런스 영상·사진·오디오를 넣고 대화하듯 AI 이미지와 영상을 만들어 보세요.
            </p>
          </div>

          <div className="rounded-3xl border border-white/[0.1] bg-[#101013] p-4 text-left shadow-2xl">
            {/* Medium & Model Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
              <div className="inline-flex rounded-full bg-[#17171C] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setMedium('video')}
                  className={`rounded-full px-3.5 py-1.5 font-bold ${
                    medium === 'video' ? 'bg-white text-[#09090B]' : 'text-[#A1A1AA]'
                  }`}
                >
                  영상
                </button>
                <button
                  type="button"
                  onClick={() => setMedium('image')}
                  className={`rounded-full px-3.5 py-1.5 font-bold ${
                    medium === 'image' ? 'bg-white text-[#09090B]' : 'text-[#A1A1AA]'
                  }`}
                >
                  이미지
                </button>
              </div>

              {medium === 'video' ? (
                <div className="inline-flex items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setVideoModel('happywan')}
                    className={`rounded-full border px-3 py-1 font-semibold ${
                      videoModel === 'happywan'
                        ? 'border-[#FF58AE] bg-[#FF58AE]/15 text-[#FFD4EB]'
                        : 'border-white/[0.1] text-[#A1A1AA]'
                    }`}
                  >
                    HappyWan (기본 · 720p)
                  </button>
                  <button
                    type="button"
                    onClick={() => setVideoModel('seedance-2.5')}
                    className={`rounded-full border px-3 py-1 font-semibold ${
                      videoModel === 'seedance-2.5'
                        ? 'border-white bg-white text-[#09090B]'
                        : 'border-white/[0.1] text-[#A1A1AA]'
                    }`}
                  >
                    Seedance 2.5
                  </button>
                </div>
              ) : (
                <span className="text-[11px] text-[#A1A1AA]">GPT Image 2.6 · Nano Banana 3 · Seedream 5.5</span>
              )}
            </div>

            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="레퍼런스 영상·이미지·오디오·PDF를 드래그하고 만들고 싶은 장면을 자연어로 적어 주세요..."
              className="w-full resize-none bg-transparent text-sm leading-relaxed text-white placeholder:text-[#71717A] focus:outline-none"
            />

            {/* A2UI Guided Follow-up when reference attached */}
            {state === 'a2ui-flow' ? (
              <div className="mt-3 space-y-2 rounded-2xl border border-[#FF58AE]/30 bg-[#17171C] p-3">
                <p className="text-[11px] font-bold text-[#FF8DC7]">AI 디렉터 확인 질문</p>
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  <span className="rounded-full bg-white px-2.5 py-1 font-semibold text-[#09090B]">
                    ✓ 얼굴: 내 정면 셀카
                  </span>
                  <span className="rounded-full bg-emerald-500/20 px-2.5 py-1 font-semibold text-emerald-300">
                    ✓ 의상 사진 첨부 (타인 얼굴 회색 자동 마스킹)
                  </span>
                  <span className="rounded-full border border-white/15 px-2.5 py-1 text-[#D4D4D8]">
                    + 추가로 바꿀 디테일 입력
                  </span>
                </div>
              </div>
            ) : null}

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-3">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#A1A1AA]">
                <button type="button" className="rounded-full bg-[#17171C] px-3 py-1.5 font-medium text-white hover:bg-white/15">
                  + 파일 첨부 (영상 200MB · 사진 · 오디오 · 문서)
                </button>
              </div>
              <button
                type="button"
                className="rounded-full bg-[#FF58AE] px-5 py-2 text-xs font-bold text-[#09090B] hover:bg-[#FF389F]"
              >
                만들기
              </button>
            </div>
          </div>
        </section>

        {/* Bottom 2-Tab Wall: Recreate (Default) / My Projects */}
        <section className="space-y-4">
          <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
            <div className="flex items-center gap-4 text-sm font-bold">
              <button
                type="button"
                onClick={() => setBottomTab('recreate')}
                className={bottomTab === 'recreate' ? 'text-white' : 'text-[#71717A]'}
              >
                Recreate
              </button>
              <button
                type="button"
                onClick={() => setBottomTab('projects')}
                className={bottomTab === 'projects' ? 'text-white' : 'text-[#71717A]'}
              >
                내 프로젝트 (v1 → v2)
              </button>
            </div>
            <span className="text-[11px] text-[#71717A]">커뮤니티 블로그 작품 바로 재현</span>
          </div>

          {bottomTab === 'recreate' ? (
            <div className="grid gap-4 sm:grid-cols-3">
              {[
                { title: '나이트 패션쇼 셀럽 입장', maker: '@yunseolfromseoul', model: 'HappyWan · 11초' },
                { title: '사쿠란보 픽셀 체리 큐브', maker: '@yunseolfromseoul', model: 'Seedance 2.5 · 22초' },
                { title: '서울 레인 스트리트 매거진 컷', maker: '@yagi.studio', model: 'HappyWan · 10초' },
              ].map((card) => (
                <div key={card.title} className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#101013]">
                  <div className="flex aspect-[4/3] items-end bg-gradient-to-br from-zinc-800 to-zinc-950 p-3">
                    <span className="rounded-full bg-black/60 px-2.5 py-0.5 text-[10px] text-white/80">
                      {card.model}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 p-3.5">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-white">{card.title}</p>
                      <p className="text-[10px] text-[#71717A]">{card.maker}</p>
                    </div>
                    <button
                      type="button"
                      className="shrink-0 rounded-full bg-white px-3 py-1 text-[11px] font-bold text-[#09090B]"
                    >
                      Recreate
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-white/[0.08] bg-[#101013] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                    v1 완성
                  </span>
                  <h3 className="mt-1.5 text-sm font-bold text-white">파리 야간 레드카펫 입장 컷</h3>
                  <p className="mt-0.5 text-xs text-[#A1A1AA]">결과물에서 아쉬운 점만 말하면 이전 레퍼런스를 유지한 채 v2를 생성합니다.</p>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" className="rounded-full border border-white/15 px-3.5 py-1.5 text-xs font-semibold text-white">
                    수정이 필요하신가요? → v2 대화
                  </button>
                  <button type="button" className="rounded-full bg-[#FF58AE] px-3.5 py-1.5 text-xs font-bold text-[#09090B]">
                    템플릿으로 공개하기
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Quiet bottom monetization note */}
        <footer className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/[0.06] bg-[#101013]/70 px-4 py-3 text-xs text-[#A1A1AA]">
          <span>마음에 드는 결과물이 나왔다면 템플릿으로 공개해 다른 사람이 만들 때마다 수익을 받을 수 있어요.</span>
          <span className="font-semibold text-white">템플릿 공개 안내 →</span>
        </footer>
      </div>
    </div>
  );
}
