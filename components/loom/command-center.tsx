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
  'twings-header-hero': '헤더 & 히어로',
  'creator-campaigns-showcase': '캠페인 쇼케이스',
  'template-customizer-make': '1. 템플릿 커스텀',
  'blog-sota-editor': '2. SOTA 블로그',
  'twing-studio-composer': '3. Twing Studio',
  'maker-fast-publish': '4. 메이커 등록',
  'video-discovery-bar': '탐색 필터',
};

type StudyBucket = 'reviewing' | 'selected' | 'all';

export function LoomCommandCenter({
  initialTab = 'studies',
  studies,
  screens,
  initialReviewsStore,
  resolvedSamplePaths,
  localStudio,
}: CommandCenterProps) {
  const [activeTab, setActiveTab] = useState<LoomCenterTab>(initialTab);
  const [studyStatusOverrides, setStudyStatusOverrides] = useState<Record<string, 'reviewing' | 'selected'>>({});
  const [statusBusySlug, setStatusBusySlug] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const effectiveStatus = (study: LoomStudyMeta): 'reviewing' | 'selected' =>
    studyStatusOverrides[study.slug] ?? study.status;

  const reviewingStudies = studies.filter((st) => effectiveStatus(st) === 'reviewing');
  const completedStudies = studies.filter((st) => effectiveStatus(st) === 'selected');

  const [studyBucket, setStudyBucket] = useState<StudyBucket>(() =>
    studies.some((st) => st.status === 'reviewing') ? 'reviewing' : 'selected',
  );
  const [pillarFilter, setPillarFilter] = useState<string>('all');

  const activeScreenCount = screens.filter(
    (s) => s.status !== 'legacy' && !s.id.startsWith('admin-loom-'),
  ).length;
  const openPins = Object.entries(initialReviewsStore.screens).flatMap(([screenId, review]) => {
    const screen = screens.find((s) => s.id === screenId);
    return review.pins
      .filter((p) => !p.resolved)
      .map((pin) => ({
        screenId,
        screenTitleKo: screen?.title.ko ?? screenId,
        samplePath: screen?.samplePath ?? '/',
        pin,
      }));
  });
  const openPinCount = openPins.length;

  const screenOptions = screens
    .filter((s) => s.status !== 'legacy' && !s.id.startsWith('admin-loom-'))
    .map((s) => ({
      id: s.id,
      titleKo: s.title.ko,
      routePattern: s.routePattern,
      samplePath: s.samplePath,
      surface: s.surface,
    }));

  const bucketStudies =
    studyBucket === 'reviewing'
      ? reviewingStudies
      : studyBucket === 'selected'
        ? completedStudies
        : studies;

  const availablePillars = Array.from(
    new Set(bucketStudies.map((st) => PILLAR_TAG_FOR_STUDY[st.slug] ?? 'UX 실험')),
  );

  const visibleStudies =
    pillarFilter === 'all' || !availablePillars.includes(pillarFilter)
      ? bucketStudies
      : bucketStudies.filter((st) => (PILLAR_TAG_FOR_STUDY[st.slug] ?? 'UX 실험') === pillarFilter);

  const handleToggleStudyStatus = async (study: LoomStudyMeta) => {
    if (!localStudio) return;
    const nextStatus: 'reviewing' | 'selected' = effectiveStatus(study) === 'reviewing' ? 'selected' : 'reviewing';
    setStatusBusySlug(study.slug);
    setStatusNotice(null);
    try {
      const res = await fetch('/api/loom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'set-study-status', slug: study.slug, status: nextStatus }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setStatusNotice(`상태 변경 실패: ${data.error ?? '알 수 없는 오류'}`);
        return;
      }
      setStudyStatusOverrides((prev) => ({ ...prev, [study.slug]: nextStatus }));
      setStatusNotice(
        nextStatus === 'selected'
          ? `"${study.title}" 스터디를 완료 보관함으로 이동했습니다 ✓`
          : `"${study.title}" 스터디를 진행 중으로 다시 열었습니다 ↺`,
      );
    } catch (err) {
      setStatusNotice(`오류: ${err instanceof Error ? err.message : '요청 실패'}`);
    } finally {
      setStatusBusySlug(null);
    }
  };

  const tabs: Array<{ id: LoomCenterTab; label: string; badge: string }> = [
    {
      id: 'studies',
      label: '4시안 스케치 랩',
      badge:
        reviewingStudies.length > 0
          ? `진행 ${reviewingStudies.length} · 완료 ${completedStudies.length}`
          : `완료 ${completedStudies.length}`,
    },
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

            {openPinCount > 0 ? (
              <div
                data-loom-open-pins-banner
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#FF58AE]/35 bg-[#FF58AE]/[0.08] px-4 py-3 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-semibold text-[#FFD4EB]">
                    미해결 대표 핀 코멘트 {openPinCount}건 · 바로 반영 대상
                  </p>
                  <p className="truncate text-[#EFEFF1]">
                    <span className="mr-1.5 font-mono text-[11px] text-[#FF8DC7]">
                      [{openPins[0]!.screenTitleKo} · {openPins[0]!.samplePath}]
                    </span>
                    “{openPins[0]!.pin.text}”
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => switchTab('atlas')}
                  className="shrink-0 rounded-full bg-white px-3.5 py-1.5 text-[11px] font-bold text-[#09090B] hover:bg-zinc-200"
                >
                  인스펙터에서 보기 →
                </button>
              </div>
            ) : null}

            {statusNotice ? (
              <div className="rounded-xl border border-white/[0.1] bg-[#17171C] px-4 py-2 text-xs text-[#E4E4E7]">
                {statusNotice}
              </div>
            ) : null}

            {/* Active vs Completed Archive Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
              <div
                role="tablist"
                aria-label="스터디 진행 상태 분류"
                data-loom-study-bucket
                className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-[#101013] p-1"
              >
                {(
                  [
                    ['reviewing', `진행 중 (${reviewingStudies.length})`],
                    ['selected', `완료 · 반영됨 (${completedStudies.length})`],
                    ['all', `전체 (${studies.length})`],
                  ] as const
                ).map(([bucketId, label]) => (
                  <button
                    key={bucketId}
                    type="button"
                    role="tab"
                    aria-selected={studyBucket === bucketId}
                    data-loom-bucket={bucketId}
                    onClick={() => {
                      setStudyBucket(bucketId);
                      setPillarFilter('all');
                    }}
                    className={`rounded-full px-4 py-1.5 text-xs font-bold transition-colors ${
                      studyBucket === bucketId
                        ? bucketId === 'reviewing'
                          ? 'bg-[#FF58AE] text-[#09090B]'
                          : 'bg-white text-[#09090B]'
                        : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {['all', ...availablePillars].map((pillar) => (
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
                    {pillar === 'all' ? `모두 (${bucketStudies.length})` : pillar}
                  </button>
                ))}
              </div>
            </div>

            {visibleStudies.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/[0.12] bg-[#101013] px-6 py-10 text-center">
                <p className="text-sm font-semibold text-white">
                  {studyBucket === 'reviewing'
                    ? '현재 검토 중인 스터디가 없습니다.'
                    : '완료 보관된 스터디가 없습니다.'}
                </p>
                <p className="mt-1 text-xs text-[#A1A1AA]">
                  {studyBucket === 'reviewing'
                    ? '완료 · 반영됨 탭에서 지난 시안을 확인하거나 위에서 새 4시안 스터디를 생성하세요.'
                    : '진행 중 스터디를 확정하거나 완료 보관 처리하면 이곳으로 분리됩니다.'}
                </p>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {visibleStudies.map((study) => {
                  const status = effectiveStatus(study);
                  const picks = resolveLoomPicks(study);
                  const statusLabel =
                    status === 'selected'
                      ? formatLoomSelectionSummary(picks.desktop, picks.mobile)
                      : '4시안 비교 중';
                  const pillarTag = PILLAR_TAG_FOR_STUDY[study.slug] ?? 'UX 실험';
                  return (
                    <article
                      key={study.slug}
                      data-loom-study-card={study.slug}
                      data-loom-study-status={status}
                      className={`group flex flex-col justify-between rounded-2xl border bg-[#101013] p-5 transition-colors ${
                        status === 'reviewing'
                          ? 'border-[#FF58AE]/35 hover:border-[#FF58AE]'
                          : 'border-white/[0.08] hover:border-white/30'
                      }`}
                    >
                      <a
                        href={`/loom/${study.slug}`}
                        data-loom-study-link={study.slug}
                        className="block flex-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[10px] font-semibold text-[#D4D4D8]">
                            {pillarTag}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                              status === 'selected'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-[#FF58AE]/20 text-[#FF8DC7]'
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

                        {study.selectionNote ? (
                          <p className="mt-3 line-clamp-2 rounded-xl border border-white/[0.08] bg-[#17171C] px-3 py-2 text-[11px] leading-relaxed text-[#E4E4E7]">
                            💬 {study.selectionNote}
                          </p>
                        ) : null}
                      </a>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
                        <div className="flex flex-wrap gap-1.5">
                          {study.variants.map((v) => (
                            <span
                              key={v.id}
                              className="rounded-full border border-white/[0.08] bg-[#17171C] px-2 py-0.5 text-[10px] text-[#D4D4D8]"
                            >
                              {v.id} · {v.label}
                            </span>
                          ))}
                        </div>
                        {localStudio ? (
                          <button
                            type="button"
                            data-loom-toggle-status={study.slug}
                            disabled={statusBusySlug === study.slug}
                            onClick={() => void handleToggleStudyStatus(study)}
                            className="shrink-0 rounded-full border border-white/[0.12] bg-[#17171C] px-2.5 py-1 text-[10px] font-semibold text-[#D4D4D8] transition-colors hover:border-white/35 hover:text-white disabled:opacity-40"
                          >
                            {statusBusySlug === study.slug
                              ? '변경 중...'
                              : status === 'reviewing'
                                ? '완료 보관 ✓'
                                : '다시 검토 ↺'}
                          </button>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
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
