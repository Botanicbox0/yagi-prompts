'use client';

import { useState } from 'react';
import type { ScreenAtlasEntry } from '@/lib/design/screen-atlas';
import type { LoomReviewsStoreData } from '@/lib/loom/reviews';
import {
  formatLoomSelectionSummary,
  resolveLoomPicks,
  type LoomStudyMeta,
} from '@/lib/loom/types';
import { LoomStudioLauncher } from './studio-launcher';
import { LiveAtlasInspector } from './live-atlas-inspector';
import { EngineArchitectureMap } from './engine-architecture-map';
import { SystemEfficiencyPanel } from './system-efficiency-panel';

export type LoomCenterTab = 'studies' | 'atlas' | 'engine' | 'system';

interface CommandCenterProps {
  initialTab?: LoomCenterTab;
  studies: readonly LoomStudyMeta[];
  screens: readonly ScreenAtlasEntry[];
  initialReviewsStore: LoomReviewsStoreData;
  resolvedSamplePaths?: Record<string, string>;
  localStudio: boolean;
}

const PILLAR_TAG_FOR_STUDY: Record<string, string> = {
  'template-customizer-make': '1. 템플릿 커스텀',
  'blog-sota-editor': '2. SOTA 블로그',
  'twing-studio-composer': '3. Twing Studio',
  'maker-fast-publish': '4. 메이커 등록',
  'video-discovery-bar': '탐색 필터',
};

export function LoomCommandCenter({
  initialTab = 'studies',
  studies,
  screens,
  initialReviewsStore,
  resolvedSamplePaths,
  localStudio,
}: CommandCenterProps) {
  const [activeTab, setActiveTab] = useState<LoomCenterTab>(initialTab);
  const [pillarFilter, setPillarFilter] = useState<string>('all');

  const activeScreenCount = screens.filter(
    (s) => s.status !== 'legacy' && !s.id.startsWith('admin-loom-'),
  ).length;
  const openPinCount = Object.values(initialReviewsStore.screens).reduce(
    (sum, s) => sum + s.pins.filter((p) => !p.resolved).length,
    0,
  );

  const screenOptions = screens
    .filter((s) => s.status !== 'legacy' && !s.id.startsWith('admin-loom-'))
    .map((s) => ({
      id: s.id,
      titleKo: s.title.ko,
      routePattern: s.routePattern,
      samplePath: s.samplePath,
      surface: s.surface,
    }));

  const visibleStudies =
    pillarFilter === 'all'
      ? studies
      : studies.filter((st) => (PILLAR_TAG_FOR_STUDY[st.slug] ?? '기타') === pillarFilter);

  const tabs: Array<{ id: LoomCenterTab; label: string; badge: string }> = [
    { id: 'studies', label: '4시안 스케치 랩', badge: `${studies.length}` },
    {
      id: 'atlas',
      label: '전체 화면 라이브 QC · 인스펙터',
      badge: openPinCount > 0 ? `${activeScreenCount} · 핀 ${openPinCount}` : `${activeScreenCount}`,
    },
    { id: 'engine', label: '개인 AI 엔진 · 커스텀 맵', badge: 'HappyWan' },
    { id: 'system', label: '디자인 시스템 & 코드 효율', badge: 'v2.4' },
  ];

  const switchTab = (tab: LoomCenterTab) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', tab);
      window.history.replaceState(null, '', url.toString());
    }
  };

  return (
    <main data-loom-index className="min-h-screen bg-[#08080A] px-4 py-8 text-[#EFEFF1] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1520px] space-y-6">
        {/* Compact Command Center Header */}
        <header className="space-y-4 border-b border-white/[0.08] pb-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-3xl space-y-1.5">
              <p className="font-mono text-[11px] uppercase tracking-wider text-[#FF58AE]">
                TWINGS LOOM · UNIFIED PRODUCT COMMAND CENTER
              </p>
              <h1 className="text-2xl font-bold tracking-[-0.03em] text-white sm:text-3xl">
                4시안 디자인 비교 · 전체 화면 라이브 QC · AI 엔진 아키텍처
              </h1>
              <p className="text-xs leading-relaxed text-[#A1A1AA] sm:text-sm">
                정적 스크린캡처(OpenPencil) 대신 실제 살아있는 TWINGS 코드 위에서 4시안(Desktop·Mobile 독립 선택),
                실제 DOM 컴포넌트 복붙·핀 코멘트, AI 엔진 커스텀 파이프라인, 디자인 시스템까지 한 앱에서 바로 검증합니다.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href="/ko/t/fashion-show-arrival"
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-9 items-center rounded-full border border-[#FF58AE]/40 bg-[#FF58AE]/10 px-3.5 text-xs font-semibold text-[#FFD4EB] hover:bg-[#FF58AE]/20"
              >
                수정된 fashion-show-arrival 확인 ↗
              </a>
              <a
                href="/ko"
                className="inline-flex min-h-9 items-center rounded-full border border-white/[0.14] px-3.5 text-xs font-medium text-[#E4E4E7] hover:border-white/35"
              >
                실제 TWINGS 열기 ↗
              </a>
            </div>
          </div>

          {/* 4-Tab Primary Navigation */}
          <nav aria-label="TWINGS LOOM 모드" className="flex flex-wrap items-center gap-2">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-loom-tab={tab.id}
                  onClick={() => switchTab(tab.id)}
                  className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold transition-colors ${
                    active
                      ? 'bg-[#FF58AE] text-[#09090B]'
                      : 'border border-white/[0.1] bg-[#101013] text-[#D4D4D8] hover:border-white/30 hover:text-white'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
                      active ? 'bg-[#09090B]/20 text-[#09090B]' : 'bg-white/[0.08] text-[#A1A1AA]'
                    }`}
                  >
                    {tab.badge}
                  </span>
                </button>
              );
            })}
          </nav>
        </header>

        {/* Tab 1: 4-Variant Sketch Lab */}
        {activeTab === 'studies' ? (
          <section data-loom-studies-panel className="space-y-6">
            <LoomStudioLauncher screens={screenOptions} localStudio={localStudio} />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {['all', '1. 템플릿 커스텀', '2. SOTA 블로그', '3. Twing Studio', '4. 메이커 등록', '탐색 필터'].map(
                  (pillar) => (
                    <button
                      key={pillar}
                      type="button"
                      onClick={() => setPillarFilter(pillar)}
                      className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                        pillarFilter === pillar
                          ? 'bg-white text-[#09090B]'
                          : 'bg-[#17171C] text-[#A1A1AA] hover:text-white'
                      }`}
                    >
                      {pillar === 'all' ? `전체 스터디 (${studies.length})` : pillar}
                    </button>
                  ),
                )}
              </div>
              <p className="text-xs text-[#71717A]">
                각 스터디에서 Desktop과 Mobile 시안을 각각 다르게 확정할 수 있습니다.
              </p>
            </div>

            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {visibleStudies.map((study) => {
                const picks = resolveLoomPicks(study);
                const statusLabel =
                  study.status === 'selected'
                    ? formatLoomSelectionSummary(picks.desktop, picks.mobile)
                    : '4시안 비교 중';
                const pillarTag = PILLAR_TAG_FOR_STUDY[study.slug] ?? 'UX 실험';
                return (
                  <a
                    key={study.slug}
                    href={`/loom/${study.slug}`}
                    data-loom-study-link={study.slug}
                    className="group flex flex-col justify-between rounded-2xl border border-white/[0.09] bg-[#101013] p-5 transition-colors hover:border-[#FF58AE]/65"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[10px] font-semibold text-[#D4D4D8]">
                          {pillarTag}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                            study.status === 'selected'
                              ? 'bg-[#FF58AE]/20 text-[#FF58AE]'
                              : 'bg-white/[0.08] text-[#D4D4D8]'
                          }`}
                        >
                          {statusLabel}
                        </span>
                      </div>
                      <h2 className="mt-3 text-base font-bold tracking-tight text-white group-hover:text-[#FF58AE]">
                        {study.title}
                      </h2>
                      <p className="mt-1 font-mono text-[11px] text-[#71717A]">{study.samplePath}</p>
                      <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#A1A1AA]">{study.brief}</p>
                    </div>
                    <div className="mt-4 flex flex-wrap gap-1.5 border-t border-white/[0.06] pt-3">
                      {study.variants.map((v) => (
                        <span
                          key={v.id}
                          className="rounded-full border border-white/[0.08] bg-[#17171C] px-2.5 py-0.5 text-[10px] text-[#D4D4D8]"
                        >
                          {v.id} · {v.label}
                        </span>
                      ))}
                    </div>
                  </a>
                );
              })}
            </div>
          </section>
        ) : null}

        {/* Tab 2: Live Atlas QC & Component Inspector (Replaces OpenPencil) */}
        {activeTab === 'atlas' ? (
          <LiveAtlasInspector
            screens={screens}
            initialStore={initialReviewsStore}
            localStudio={localStudio}
            resolvedSamplePaths={resolvedSamplePaths}
            onJumpToStudies={() => switchTab('studies')}
          />
        ) : null}

        {/* Tab 3: Personal AI Engine Architecture & Customizer Blueprint */}
        {activeTab === 'engine' ? <EngineArchitectureMap /> : null}

        {/* Tab 4: Design System v2.4 & Code Efficiency Audit */}
        {activeTab === 'system' ? <SystemEfficiencyPanel /> : null}
      </div>
    </main>
  );
}
