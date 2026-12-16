'use client';

import { useState } from 'react';
import { COST_ASSUMPTIONS } from '@/lib/twings/cost-model';
import { IMAGE_MARGIN, VIDEO_MARGIN } from '@/lib/twings/template-price';
import { UnitEconomicsSimulator } from './unit-economics-simulator';

type StageKey = 'analyze' | 'customize' | 'route' | 'qc';

interface PipelineStage {
  id: StageKey;
  badge: string;
  title: string;
  subtitle: string;
  status: 'live' | 'blueprint';
  modules: string[];
  summary: string;
  details: Array<{ label: string; value: string }>;
}

const PIPELINE_STAGES: PipelineStage[] = [
  {
    id: 'analyze',
    badge: 'INPUT · DIRECTOR',
    title: '레퍼런스 영상·이미지 해석 AI',
    subtitle: '카메라 무브·컷 리듬·스타일링 락 자동 추출',
    status: 'live',
    modules: [
      'lib/freestyle/analyze.ts',
      'lib/freestyle/astra-video.ts',
      'lib/template-director/flash-director.ts',
    ],
    summary:
      '유저나 메이커가 올린 레퍼런스 영상·사진·기획서를 AI 디렉터가 프레임 단위로 분석해 카메라 앵글, 조명, 컷 타이밍, 유지할 락(Lock)과 교체 가능한 스타일 슬롯으로 구조화합니다.',
    details: [
      { label: '영상 분석 모델', value: 'Gemini Flash Director 2단계 추출 + 멀티컷 리듬 분석' },
      { label: '인물 보존 원칙', value: '원본 셀카(optical_master) 직투입 · 메이크업·피부톤·앞머리 무강제 보존' },
      { label: '대화형 A2UI 분기', value: '영상 첨부 → 얼굴 선택 → 의상 교체 여부 → 추가 요청 순차 카드' },
    ],
  },
  {
    id: 'customize',
    badge: 'USER CUSTOM · SAFETY',
    title: '템플릿 커스텀 변형 · 자동 얼굴 회색 마스킹',
    subtitle: '의상 교체(얼굴 자동 마스킹) · 오디오 · 체형/무드 요청 · 호명 이름',
    status: 'live',
    modules: [
      'lib/renders/outfit-mask.ts (autoMaskOutfitReference)',
      'lib/renders/custom-audio.ts (slot_audio_ref)',
      'app/api/renders/outfit-mask/route.ts',
      'lib/recipes/execute.ts (outfit/audio in-place override)',
    ],
    summary:
      '템플릿을 그대로 쓰는 원클릭 경로 외에, 구독자·일반 유저가 의상 사진·오디오·자연어 요청("키 170cm 글래머러스하게")을 얹어 멀티컷 템플릿(사쿠란보·패션쇼)까지 변형 생성할 수 있는 엔진 파이프라인이 완성되었습니다. 의상 사진에 타인 얼굴이 있으면 자동으로 #808080 회색 마스킹을 씌웁니다.',
    details: [
      { label: '의상 사진 얼굴 마스킹 (Live)', value: 'autoMaskOutfitReference — 얼굴 박스 감지 시 #808080 마스킹 · 미감지 플랫레이 보존 · API 장애 시 상단 밴드 Fail-safe' },
      { label: '멀티컷 슬롯 직교체 (Live)', value: '사쿠란보/패션쇼의 creator outfit·master_audio를 유저 업로드 의상·오디오로 제자리 교체' },
      { label: '호명 이름 슬롯 (Live)', value: 'fashion-show-arrival 기자 음성 호출: "Hey [영문 이름], look at the camera please!"' },
      { label: '구독자 자연어 체형·무드 변형 (Live)', value: '/api/creator-subscriptions/renders + guardSheetText + editFit 통과 후 영상 스텝에 컴파일' },
    ],
  },
  {
    id: 'route',
    badge: 'VAULT · ENGINES',
    title: '서버 전용 프롬프트 볼트 · 멀티 엔진 라우팅',
    subtitle: `HappyWan 주력 (720p/10초) · Seedance 2.5 (20,000자) · FX ${COST_ASSUMPTIONS.krwPerUsd.toLocaleString('ko-KR')}원 · 목표 마진 ${Math.round(VIDEO_MARGIN.target * 100)}%`,
    status: 'live',
    modules: [
      'lib/recipes/execute.ts',
      'lib/sunra/happywan.ts',
      'lib/video/models.ts',
      'lib/recipes/pricing.ts',
    ],
    summary:
      '브라우저에는 원본 프롬프트가 절대 노출되지 않으며(OpaqueCompiledPrompt), 서버에서 최종 치환 후 템플릿 특성에 맞는 최적 생성 엔진으로 병렬 디스패치합니다.',
    details: [
      { label: '기본 영상 엔진 (Sunra)', value: 'HappyWan · 720p/10초 기준 160크레딧 · 자연 현장음·기자 육성 특화 (최대 45초)' },
      { label: '멀티컷 영상 엔진', value: 'Seedance 2.5 · 최대 20,000자 프롬프트 · 고난도 댄스/MV 멀티컷' },
      { label: '이미지 엔진 라인업', value: 'GPT Image 2.6 Flare/Sunburst · Nano Banana 3(의상 기본) · Seedream 5.5' },
      { label: '환율·마진·스토어 기준', value: `${COST_ASSUMPTIONS.krwPerUsd.toLocaleString('ko-KR')}원/USD · 이미지 ${Math.round(IMAGE_MARGIN.target * 100)}% / 영상 ${Math.round(VIDEO_MARGIN.target * 100)}% 순마진 · 웹/Play 15%/iOS 15%·30% 차등가` },
    ],
  },
  {
    id: 'qc',
    badge: 'PUBLISH · AUTO QC',
    title: '메이커 즉시 공개 & 사후 듀얼-페이스 자동 QC',
    subtitle: '긴 대기 없는 즉시 등록 → 720p 타인 얼굴 교차 검증 → 실패 시에만 비공개',
    status: 'live',
    modules: [
      'lib/prompts/auto-qc.ts',
      'lib/creator-platform/self-publish.ts',
      'app/(admin)/admin/prompts/[id]/inspect/page.tsx',
    ],
    summary:
      '메이커가 올린 템플릿은 대기 시간 없이 먼저 공개하되, 백그라운드에서 크리에이터 원본 얼굴과 테스트 타인 얼굴 2종으로 720p 교차 검증을 돌려 품질·안전성 미달 시에만 자동으로 비공개 전환합니다.',
    details: [
      { label: '리드타임 단축', value: '선등록·후검수 구조로 메이커 이탈 최소화' },
      { label: '어드민 QC 보드', value: '원본 내장 에셋 전체 + 2종 얼굴 720p 비교 영상 나란히 검수' },
      { label: '대화형 v1 → v2 수정', value: '결과물 상세에서 "수정이 필요하신가요?" 클릭 시 기존 프로젝트 대화창 복귀' },
    ],
  },
];

export function EngineArchitectureMap() {
  const [activeStage, setActiveStage] = useState<StageKey>('customize');
  const [maskDemoEnabled, setMaskDemoEnabled] = useState(true);
  const [customBodyNote, setCustomBodyNote] = useState('영상에서 키가 170cm 정도로 크고 비율이 글래머러스하게 나오게 해줘');
  const [customReporterName, setCustomReporterName] = useState('Jennie');
  const [selectedEngine, setSelectedEngine] = useState<'happywan' | 'seedance-2.5'>('happywan');

  const currentStage = PIPELINE_STAGES.find((s) => s.id === activeStage) ?? PIPELINE_STAGES[0]!;

  return (
    <section data-loom-engine-map className="space-y-6">
      {/* Header banner */}
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-white/[0.08] bg-[#101013] p-6">
        <div className="max-w-2xl space-y-2">
          <p className="font-mono text-[11px] uppercase tracking-wider text-[#FF58AE]">
            TWINGS PERSONAL AI ENGINE · ARCHITECTURE & CUSTOMIZATION MAP
          </p>
          <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
            개인 사이드 AI 엔진 파이프라인 & 템플릿 커스텀 변형 구조
          </h2>
          <p className="text-xs leading-relaxed text-[#A1A1AA]">
            레퍼런스 영상을 어느 AI가 읽고, 유저가 올린 의상(얼굴 자동 회색 마스킹)·오디오·체형 요청·기자 호명 이름이
            어떻게 HappyWan / Seedance 2.5 / Nano Banana 3로 안전하게 연결되는지 한눈에 확인합니다.
          </p>
        </div>
        <a
          href="/loom/template-customizer-make"
          className="inline-flex min-h-10 items-center rounded-full bg-[#FF58AE] px-5 text-xs font-bold text-[#09090B] hover:bg-[#FF389F]"
        >
          템플릿 커스텀 UI 4시안 바로 비교하기 →
        </a>
      </div>

      {/* Interactive 4-stage flow bar */}
      <div className="grid gap-3 md:grid-cols-4">
        {PIPELINE_STAGES.map((stage, idx) => {
          const active = stage.id === activeStage;
          return (
            <button
              key={stage.id}
              type="button"
              data-loom-engine-stage={stage.id}
              onClick={() => setActiveStage(stage.id)}
              className={`relative rounded-2xl border p-4 text-left transition-all ${
                active
                  ? 'border-[#FF58AE] bg-[#FF58AE]/12 shadow-lg'
                  : 'border-white/[0.08] bg-[#101013] hover:border-white/25'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-bold text-[#FF8DC7]">
                  {idx + 1}. {stage.badge}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    stage.status === 'live'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-sky-500/20 text-sky-300'
                  }`}
                >
                  {stage.status === 'live' ? '구현됨' : '커스텀 확장'}
                </span>
              </div>
              <h3 className="mt-2.5 text-sm font-bold text-white">{stage.title}</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-[#A1A1AA]">{stage.subtitle}</p>
            </button>
          );
        })}
      </div>

      {/* Detail panel + Live Customization Simulator */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        {/* Stage deep-dive card */}
        <div className="space-y-4 rounded-2xl border border-white/[0.08] bg-[#101013] p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-4">
            <div>
              <span className="font-mono text-[11px] text-[#FF58AE]">{currentStage.badge}</span>
              <h3 className="mt-1 text-lg font-bold text-white">{currentStage.title}</h3>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {currentStage.modules.map((mod) => (
                <code
                  key={mod}
                  className="rounded-lg border border-white/[0.1] bg-[#08080A] px-2.5 py-1 font-mono text-[10px] text-[#D4D4D8]"
                >
                  {mod}
                </code>
              ))}
            </div>
          </div>

          <p className="text-sm leading-relaxed text-[#E4E4E7]">{currentStage.summary}</p>

          <dl className="grid gap-3 sm:grid-cols-2">
            {currentStage.details.map((item) => (
              <div key={item.label} className="rounded-xl border border-white/[0.08] bg-[#08080A] p-3.5">
                <dt className="text-[11px] font-semibold text-[#A1A1AA]">{item.label}</dt>
                <dd className="mt-1 text-xs leading-relaxed text-white">{item.value}</dd>
              </div>
            ))}
          </dl>

          {/* Engine comparison strip */}
          <div className="rounded-xl border border-white/[0.08] bg-[#08080A] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-white">
                개인 영상 · 이미지 모델 라우팅 매트릭스 (FX {COST_ASSUMPTIONS.krwPerUsd.toLocaleString('ko-KR')}원)
              </span>
              <div className="inline-flex rounded-full border border-white/[0.1] p-0.5 text-[10px]">
                <button
                  type="button"
                  onClick={() => setSelectedEngine('happywan')}
                  className={`rounded-full px-2.5 py-0.5 font-semibold ${
                    selectedEngine === 'happywan' ? 'bg-[#FF58AE] text-[#09090B]' : 'text-[#A1A1AA]'
                  }`}
                >
                  HappyWan (기본)
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedEngine('seedance-2.5')}
                  className={`rounded-full px-2.5 py-0.5 font-semibold ${
                    selectedEngine === 'seedance-2.5' ? 'bg-white text-[#09090B]' : 'text-[#A1A1AA]'
                  }`}
                >
                  Seedance 2.5
                </button>
              </div>
            </div>
            {selectedEngine === 'happywan' ? (
              <div className="mt-3 grid gap-2 text-xs sm:grid-cols-3">
                <div className="rounded-lg bg-[#101013] p-2.5">
                  <p className="text-[10px] text-[#A1A1AA]">공급사 · 화질</p>
                  <p className="mt-0.5 font-semibold text-white">Sunra · 480p / 720p(기본) / 1080p</p>
                </div>
                <div className="rounded-lg bg-[#101013] p-2.5">
                  <p className="text-[10px] text-[#A1A1AA]">10초 · 720p 원가 / 크레딧</p>
                  <p className="mt-0.5 font-semibold text-emerald-300">
                    $1.05 (~{(1.05 * COST_ASSUMPTIONS.krwPerUsd).toLocaleString('ko-KR')}원) · 160크레딧
                  </p>
                </div>
                <div className="rounded-lg bg-[#101013] p-2.5">
                  <p className="text-[10px] text-[#A1A1AA]">최적 용도</p>
                  <p className="mt-0.5 font-semibold text-white">셀럽 입장·현장음·대사 호출 릴스</p>
                </div>
              </div>
            ) : (
              <div className="mt-3 grid gap-2 text-xs sm:grid-cols-3">
                <div className="rounded-lg bg-[#101013] p-2.5">
                  <p className="text-[10px] text-[#A1A1AA]">공급사 · 프롬프트 한도</p>
                  <p className="mt-0.5 font-semibold text-white">ModelArk / Sunra · 최대 20,000자</p>
                </div>
                <div className="rounded-lg bg-[#101013] p-2.5">
                  <p className="text-[10px] text-[#A1A1AA]">10초 · 720p 기준</p>
                  <p className="mt-0.5 font-semibold text-amber-300">고정밀 멀티컷 · 댄스 안무 동기화</p>
                </div>
                <div className="rounded-lg bg-[#101013] p-2.5">
                  <p className="text-[10px] text-[#A1A1AA]">이미지 보조 스택</p>
                  <p className="mt-0.5 font-semibold text-white">GPT Image 2.6 · Nano Banana 3 · Seedream 5.5</p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Interactive Template Customization & Auto Gray-Mask Preview */}
        <div className="space-y-4 rounded-2xl border border-[#FF58AE]/30 bg-[#101013] p-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#FF58AE]">
                LIVE PREVIEW · USER TEMPLATE CUSTOMIZER
              </p>
              <h3 className="mt-0.5 text-base font-bold text-white">
                의상 교체(자동 회색 얼굴 마스킹) · 체형/음성 커스텀 시뮬레이터
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setMaskDemoEnabled((v) => !v)}
              className={`rounded-full px-3 py-1 text-[11px] font-bold ${
                maskDemoEnabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
              }`}
            >
              {maskDemoEnabled ? '회색 마스킹 ON' : '원본(마스킹 전)'}
            </button>
          </div>

          {/* Visual auto-masking flow */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-white/[0.08] bg-[#08080A] p-3 text-center">
              <p className="text-[10px] font-semibold text-[#A1A1AA]">1. 내 얼굴</p>
              <div className="mx-auto mt-2 flex h-20 w-16 items-center justify-center rounded-xl bg-gradient-to-b from-pink-400/25 to-zinc-800 text-xs font-bold text-white">
                Selfie
              </div>
              <p className="mt-1.5 text-[10px] text-emerald-300">원본 얼굴 직투입</p>
            </div>

            <div className="rounded-xl border border-[#FF58AE]/40 bg-[#08080A] p-3 text-center">
              <p className="text-[10px] font-semibold text-[#FF8DC7]">2. 의상 참고 사진</p>
              <div className="relative mx-auto mt-2 flex h-20 w-16 flex-col overflow-hidden rounded-xl border border-white/15 bg-gradient-to-b from-amber-100/20 to-amber-900/40">
                {maskDemoEnabled ? (
                  <div className="flex h-7 w-full items-center justify-center bg-[#808080] text-[8px] font-bold text-white">
                    AUTO MASK
                  </div>
                ) : (
                  <div className="flex h-7 w-full items-center justify-center bg-amber-200/30 text-[8px] text-amber-100">
                    타인 얼굴
                  </div>
                )}
                <div className="flex flex-1 items-center justify-center text-[10px] font-semibold text-white">
                  Outfit
                </div>
              </div>
              <p className="mt-1.5 text-[10px] text-[#D4D4D8]">
                {maskDemoEnabled ? '#808080 얼굴 자동 가림' : '얼굴 혼입 위험'}
              </p>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#08080A] p-3 text-center">
              <p className="text-[10px] font-semibold text-[#A1A1AA]">3. 합성 지시</p>
              <div className="mx-auto mt-2 flex h-20 w-16 flex-col items-center justify-center rounded-xl bg-[#17171C] px-1 text-[10px] text-[#E4E4E7]">
                <span className="font-bold text-[#FF58AE]">HappyWan</span>
                <span className="mt-0.5 text-[9px] text-[#A1A1AA]">720p · 11s</span>
              </div>
              <p className="mt-1.5 text-[10px] text-sky-300">Nano Banana 3 의상</p>
            </div>
          </div>

          {/* Interactive custom text & body request preview */}
          <div className="space-y-2.5 rounded-xl border border-white/[0.08] bg-[#08080A] p-3.5">
            <div>
              <label className="text-[11px] font-semibold text-[#D4D4D8]">
                기자 호명 이름 (fashion-show-arrival 실제 적용 완료)
              </label>
              <input
                type="text"
                value={customReporterName}
                onChange={(e) => setCustomReporterName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/[0.12] bg-[#101013] px-3 py-1.5 text-xs text-white focus:border-[#FF58AE] focus:outline-none"
              />
              <p className="mt-1 font-mono text-[10px] text-emerald-300">
                → 현장 오디오: “Hey {customReporterName || 'Jennie'}, look at the camera please!” (BGM 없음)
              </p>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-[#D4D4D8]">
                자연어 체형·무드 커스텀 요청 (사쿠란보·패션 템플릿 적용 대상)
              </label>
              <textarea
                rows={2}
                value={customBodyNote}
                onChange={(e) => setCustomBodyNote(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/[0.12] bg-[#101013] px-3 py-1.5 text-xs text-white focus:border-[#FF58AE] focus:outline-none"
              />
              <p className="mt-1 text-[10px] text-[#A1A1AA]">
                서버 프롬프트 가드 통과 후, 얼굴·원본 포맷 정체성은 유지한 채 의상·비율 델타만 안전하게 컴파일됩니다.
              </p>
            </div>
          </div>
        </div>
      </div>
      <UnitEconomicsSimulator theme="dark" />
    </section>
  );
}
