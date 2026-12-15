'use client';

import { useState } from 'react';

const VIDEO_MODELS = [
  { id: 'auto', label: 'AUTO · HappyWan', desc: '기본 HappyWan으로 자연스러운 인물 표정·몸짓을 생성하고, 정밀 멀티컷 시 Seedance 2.5로 자동 전환' },
  { id: 'happywan', label: 'HappyWan', desc: '자연스러운 인물 표정·몸짓과 매끄러운 실사 움직임 기본 엔진' },
  { id: 'seedance-2.5', label: 'Seedance 2.5', desc: '인물·의상·카메라 무빙 정밀 제어 및 480p→1080p 승격 특화' },
] as const;

const IMAGE_MODELS = [
  { id: 'auto', label: 'AUTO · Seedream 5.5', desc: '인물 사진·참조 수·구도를 분석해 피부결과 닮음새가 가장 좋은 모델을 자동 선택' },
  { id: 'seedream-5.5', label: 'Seedream 5.5', desc: '인물 피부결과 자연광·실사 화보 표현력이 가장 뛰어남' },
  { id: 'nano-banana-pro', label: 'Nano Banana 3', desc: '인물 얼굴 보존과 전신·의상 앞뒤 일관성 추론에 강점' },
  { id: 'gpt-image-2.6-sunburst', label: 'GPT Image 2.6 Sunburst', desc: '인물과 매거진 타이포·포스터 구도를 정밀하게 조합' },
] as const;

export default function TwingStudioComposerA({ state }: { state: string }) {
  const [medium, setMedium] = useState<'video' | 'image'>('video');
  const [videoModel, setVideoModel] = useState<string>('auto');
  const [imageModel, setImageModel] = useState<string>('auto');
  const [aspect, setAspect] = useState('9:16');
  const [resolution, setResolution] = useState('720p');
  const [openMenu, setOpenMenu] = useState<'model' | 'settings' | null>(null);
  const [bottomTab, setBottomTab] = useState<'recreate' | 'projects'>(
    state === 'v1-revise' ? 'projects' : 'recreate',
  );
  const [prompt, setPrompt] = useState(
    state === 'a2ui-flow'
      ? '첨부한 패션쇼 영상의 구도와 조명은 유지하고, 주인공만 내 얼굴로 바꿔줘'
      : '',
  );

  const activeModelLabel =
    medium === 'video'
      ? (VIDEO_MODELS.find((m) => m.id === videoModel)?.label ?? 'AUTO · HappyWan')
      : (IMAGE_MODELS.find((m) => m.id === imageModel)?.label ?? 'AUTO · Seedream 5.5');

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
              <span>Create Exceptional Quality,</span>
              <span className="block">with Minimum Effort</span>
            </h1>
            <p className="text-xs text-[#A1A1AA] sm:text-sm">
              원하는 레퍼런스 영상·사진·오디오를 넣고 인물 표현에 특화된 AI 이미지와 영상을 바로 만들어 보세요.
            </p>
          </div>

          <div className="rounded-[26px] border border-white/[0.1] bg-[#101013] p-4 text-left shadow-2xl">
            {/* Top-left + Ref square tile */}
            <div className="mb-3 flex items-center gap-2.5">
              <button
                type="button"
                className="flex h-16 w-16 flex-col items-center justify-center gap-0.5 rounded-2xl border border-dashed border-white/[0.2] bg-[#17171C] text-[#A1A1AA] hover:border-white/40 hover:text-white"
              >
                <span className="text-base leading-none">+</span>
                <span className="text-[10px] font-medium">Ref</span>
              </button>
              <button
                type="button"
                className="flex h-16 flex-col items-center justify-center rounded-2xl border border-white/[0.1] bg-[#17171C] px-3 text-[11px] font-semibold text-white"
              >
                <span>내 얼굴</span>
                <span className="text-[10px] font-normal text-[#A1A1AA]">저장됨</span>
              </button>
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

            {/* Bottom Control Row */}
            <div className="relative mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="inline-flex rounded-full bg-[#17171C] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setMedium('video');
                      setResolution('720p');
                      setOpenMenu(null);
                    }}
                    className={`rounded-full px-3 py-1 font-bold ${
                      medium === 'video' ? 'bg-white text-[#09090B]' : 'text-[#A1A1AA]'
                    }`}
                  >
                    영상
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMedium('image');
                      setResolution('2K');
                      setOpenMenu(null);
                    }}
                    className={`rounded-full px-3 py-1 font-bold ${
                      medium === 'image' ? 'bg-white text-[#09090B]' : 'text-[#A1A1AA]'
                    }`}
                  >
                    이미지
                  </button>
                </div>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setOpenMenu((m) => (m === 'model' ? null : 'model'))}
                    className="rounded-full border border-white/[0.12] bg-[#17171C] px-3 py-1.5 text-xs font-medium text-white"
                  >
                    {activeModelLabel} ⌄
                  </button>
                  {openMenu === 'model' ? (
                    <div className="absolute left-0 top-full z-20 mt-2 w-72 space-y-1.5 rounded-2xl border border-white/[0.12] bg-[#17171C] p-2.5 shadow-2xl">
                      {(medium === 'video' ? VIDEO_MODELS : IMAGE_MODELS).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            if (medium === 'video') setVideoModel(item.id);
                            else setImageModel(item.id);
                            setOpenMenu(null);
                          }}
                          className="block w-full rounded-xl border border-white/[0.08] bg-[#101013] p-2.5 text-left hover:border-white/30"
                        >
                          <span className="block text-xs font-semibold text-white">{item.label}</span>
                          <span className="mt-0.5 block text-[11px] text-[#A1A1AA]">{item.desc}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setOpenMenu((m) => (m === 'settings' ? null : 'settings'))}
                    className="rounded-full border border-white/[0.12] bg-[#17171C] px-3 py-1.5 font-mono text-xs text-white/90"
                  >
                    {aspect} · {resolution}
                  </button>
                  {openMenu === 'settings' ? (
                    <div className="absolute left-0 top-full z-20 mt-2 w-72 space-y-3 rounded-2xl border border-white/[0.12] bg-[#17171C] p-3 shadow-2xl">
                      <div>
                        <p className="mb-1.5 text-[11px] font-semibold text-[#A1A1AA]">Resolution</p>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(medium === 'video' ? ['480p', '720p', '1080p'] : ['1K', '2K']).map((res) => (
                            <button
                              key={res}
                              type="button"
                              onClick={() => setResolution(res)}
                              className={`rounded-lg py-1.5 text-xs font-semibold ${
                                resolution === res ? 'bg-white text-[#09090B]' : 'bg-[#101013] text-[#A1A1AA]'
                              }`}
                            >
                              {res}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <p className="mb-1.5 text-[11px] font-semibold text-[#A1A1AA]">Aspect ratio</p>
                        <div className="grid grid-cols-3 gap-1.5">
                          {['9:16', '3:4', '1:1', '4:3', '16:9'].map((r) => (
                            <button
                              key={r}
                              type="button"
                              onClick={() => setAspect(r)}
                              className={`rounded-lg py-1.5 font-mono text-[11px] font-semibold ${
                                aspect === r ? 'bg-white text-[#09090B]' : 'bg-[#101013] text-[#A1A1AA]'
                              }`}
                            >
                              {r}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>

              <button
                type="button"
                className="rounded-full bg-[#FF58AE] px-5 py-2 text-xs font-bold text-[#09090B] hover:bg-[#FF389F]"
              >
                만들기 · 173 cr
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
