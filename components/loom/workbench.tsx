'use client';

import { useEffect, useRef, useState } from 'react';
import {
  LOOM_VARIANT_IDS,
  type LoomEngineId,
  type LoomStudyMeta,
  type LoomVariantId,
  type LoomVariantSpec,
} from '@/lib/loom/types';

type ViewMode = 'grid' | 'split' | 'single';
type ViewportMode = 'desktop' | 'mobile';
type PaneChoice = LoomVariantId | 'live';

const ENGINE_LABEL: Record<LoomEngineId, string> = {
  gemini: 'Gemini',
  claude: 'Claude',
  'astra-6.3': 'GPT Astra 6.3',
};

function paneSrc(meta: LoomStudyMeta, choice: PaneChoice, state: string): string {
  if (choice === 'live') return meta.samplePath;
  const qs = state ? `?state=${encodeURIComponent(state)}` : '';
  return `/loom/${meta.slug}/frame/${choice}${qs}`;
}

function ScaledLiveFrame({
  src,
  title,
  viewport,
  heightPx,
}: {
  src: string;
  title: string;
  viewport: ViewportMode;
  heightPx: number;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [hostWidth, setHostWidth] = useState<number>(viewport === 'mobile' ? 390 : 720);
  const targetWidth = viewport === 'mobile' ? 390 : 1440;

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const update = () => setHostWidth(el.clientWidth || targetWidth);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [targetWidth]);

  const scale = viewport === 'mobile' ? Math.min(1, hostWidth / targetWidth) : Math.min(1, hostWidth / targetWidth);
  const innerHeight = Math.round(heightPx / Math.max(scale, 0.2));

  return (
    <div
      ref={hostRef}
      className={`relative w-full overflow-hidden ${
        viewport === 'mobile' ? 'flex justify-center bg-[#141418]' : 'bg-white'
      }`}
      style={{ height: `${heightPx}px` }}
    >
      <div
        className={viewport === 'mobile' ? 'overflow-hidden rounded-[22px] border border-white/10 shadow-xl' : ''}
        style={{
          width: `${Math.round(targetWidth * scale)}px`,
          height: `${heightPx}px`,
          overflow: 'hidden',
        }}
      >
        <iframe
          src={src}
          title={title}
          style={{
            width: `${targetWidth}px`,
            height: `${innerHeight}px`,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
            border: 0,
            background: '#FFFFFF',
          }}
        />
      </div>
    </div>
  );
}

export function LoomWorkbench({
  meta,
  localStudio = false,
}: {
  meta: LoomStudyMeta;
  localStudio?: boolean;
}) {
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [viewport, setViewport] = useState<ViewportMode>('desktop');
  const [activeState, setActiveState] = useState<string>(meta.states[0]?.id ?? 'default');
  const [singlePane, setSinglePane] = useState<PaneChoice>('A');
  const [splitLeft, setSplitLeft] = useState<PaneChoice>('live');
  const [splitRight, setSplitRight] = useState<PaneChoice>('D');
  const [picked, setPicked] = useState<LoomVariantId | null>(meta.selectedVariant ?? null);
  const [note, setNote] = useState<string>(meta.selectionNote ?? '');
  const [copied, setCopied] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const variantById = new Map<LoomVariantId, LoomVariantSpec>(meta.variants.map((v) => [v.id, v]));

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === 'g') setViewMode('grid');
      else if (key === 's') setViewMode('split');
      else if (key === 'm') setViewport((v) => (v === 'desktop' ? 'mobile' : 'desktop'));
      else if (key === '0') {
        setViewMode('single');
        setSinglePane('live');
      } else if (key === '1') {
        setViewMode('single');
        setSinglePane('A');
      } else if (key === '2') {
        setViewMode('single');
        setSinglePane('B');
      } else if (key === '3') {
        setViewMode('single');
        setSinglePane('C');
      } else if (key === '4') {
        setViewMode('single');
        setSinglePane('D');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const decisionText = picked
    ? `[LOOM 확정] study=${meta.slug} pick=${picked} target=${meta.targetFile}${note.trim() ? ` note="${note.trim()}"` : ''}`
    : '';

  const copyDecision = async () => {
    if (!decisionText) return;
    try {
      await navigator.clipboard.writeText(decisionText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  };

  const runLocalAction = async (
    payload: Record<string, unknown>,
    busyLabel: string,
    doneLabel: string,
    onSuccess?: () => void,
  ) => {
    setBusyAction(busyLabel);
    setStatusToast(null);
    try {
      const res = await fetch('/api/loom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setStatusToast(`오류: ${data.error || '요청을 완료하지 못했습니다.'}`);
      } else {
        setStatusToast(doneLabel);
        onSuccess?.();
        setTimeout(() => setStatusToast(null), 4500);
      }
    } catch (err) {
      setStatusToast(`오류: ${err instanceof Error ? err.message : '요청 실패'}`);
    } finally {
      setBusyAction(null);
    }
  };

  const confirmAndCopy = async () => {
    if (!picked) return;
    await copyDecision();
    if (localStudio) {
      await runLocalAction(
        { action: 'pick', slug: meta.slug, variant: picked, why: note.trim() || `${picked}안 확정` },
        'TASTE.md 기록 중...',
        `${picked}안 확정 · TASTE.md 기록 & 복사 완료 ✓`,
      );
    }
  };

  const renderVariantBadge = (spec: LoomVariantSpec) => {
    const isAstra = spec.engine === 'astra-6.3';
    return (
      <span
        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
          isAstra
            ? 'bg-[#FF58AE]/18 text-[#FF58AE]'
            : 'bg-white/[0.08] text-[#D4D4D8]'
        }`}
      >
        {ENGINE_LABEL[spec.engine]}
      </span>
    );
  };

  return (
    <div data-loom-workbench={meta.slug} className="min-h-screen bg-[#0B0B0E] text-[#EFEFF1]">
      {/* Top Studio Control Bar */}
      <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#08080A]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <a
              href="/loom"
              className="inline-flex min-h-9 items-center rounded-full border border-white/[0.12] px-3 text-xs font-medium text-[#D4D4D8] transition-colors hover:border-white/30 hover:text-white"
            >
              ← LOOM
            </a>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-sm font-semibold text-white">{meta.title}</h1>
                <span className="hidden rounded-md bg-white/[0.07] px-2 py-0.5 font-mono text-[11px] text-[#A1A1AA] sm:inline-block">
                  {meta.samplePath}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* View mode */}
            <div role="group" aria-label="비교 보기 모드" className="inline-flex rounded-xl bg-[#17171C] p-1 text-xs">
              {(
                [
                  ['grid', '4시안 한눈에'],
                  ['split', '2시안 비교'],
                  ['single', '단독 1:1'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  data-loom-mode={mode}
                  onClick={() => setViewMode(mode)}
                  className={`min-h-8 rounded-lg px-3 font-medium transition-colors ${
                    viewMode === mode ? 'bg-white text-[#09090B]' : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Viewport */}
            <div role="group" aria-label="뷰포트 크기" className="inline-flex rounded-xl bg-[#17171C] p-1 text-xs">
              <button
                type="button"
                data-loom-viewport="desktop"
                onClick={() => setViewport('desktop')}
                className={`min-h-8 rounded-lg px-3 font-medium transition-colors ${
                  viewport === 'desktop' ? 'bg-white text-[#09090B]' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                Desktop
              </button>
              <button
                type="button"
                data-loom-viewport="mobile"
                onClick={() => setViewport('mobile')}
                className={`min-h-8 rounded-lg px-3 font-medium transition-colors ${
                  viewport === 'mobile' ? 'bg-white text-[#09090B]' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                Mobile
              </button>
            </div>

            {/* State switcher */}
            {meta.states.length > 0 ? (
              <div role="group" aria-label="화면 상태" className="inline-flex rounded-xl bg-[#17171C] p-1 text-xs">
                {meta.states.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    data-loom-state={st.id}
                    onClick={() => setActiveState(st.id)}
                    className={`min-h-8 rounded-lg px-2.5 font-medium transition-colors ${
                      activeState === st.id ? 'bg-[#27272A] text-white' : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            ) : null}

            {localStudio ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  data-loom-workbench-fig
                  disabled={Boolean(busyAction)}
                  onClick={() =>
                    void runLocalAction(
                      { action: 'sync-fig', slug: meta.slug, open: true },
                      'OpenPencil 동기화 중...',
                      'OpenPencil `🧪 07 · LOOM 4시안 비교`로 전송 완료 ✓',
                    )
                  }
                  className="min-h-8 rounded-full border border-white/[0.14] bg-[#17171C] px-3 text-xs font-semibold text-white hover:border-[#FF58AE]/60 disabled:opacity-40"
                >
                  OpenPencil
                </button>
                <button
                  type="button"
                  data-loom-workbench-html
                  disabled={Boolean(busyAction)}
                  onClick={() =>
                    void runLocalAction(
                      { action: 'export-html', open: true },
                      'HTML 내보내는 중...',
                      '단독 HTML(`twings-loom.html`) 저장 & 열기 완료 ✓',
                    )
                  }
                  className="min-h-8 rounded-full border border-white/[0.14] bg-[#17171C] px-3 text-xs font-semibold text-[#D4D4D8] hover:border-white/35 disabled:opacity-40"
                >
                  HTML 열기
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      {busyAction || statusToast ? (
        <div className="border-b border-[#FF58AE]/25 bg-[#FF58AE]/10 px-4 py-2 text-center text-xs font-medium text-[#FFD4EB]">
          {busyAction ? `⏳ ${busyAction}` : statusToast}
        </div>
      ) : null}

      {/* Brief & Single/Split Sub-bar */}
      <div className="border-b border-white/[0.06] bg-[#101013]">
        <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs text-[#A1A1AA] sm:px-6">
          <p className="max-w-3xl break-keep">
            <span className="mr-2 font-semibold text-white">수정 의도</span>
            {meta.brief}
          </p>
          <p className="hidden font-mono text-[11px] text-[#71717A] xl:block">
            단축키: G(4시안) · S(2시안) · 0(현재) · 1~4(A~D) · M(모바일)
          </p>
        </div>
      </div>

      {/* Main Stage */}
      <main className="mx-auto max-w-[1680px] px-4 py-5 pb-28 sm:px-6">
        {viewMode === 'grid' ? (
          <div data-loom-grid className="grid gap-5 lg:grid-cols-2">
            {meta.variants.map((spec) => {
              const isPicked = picked === spec.id;
              return (
                <section
                  key={spec.id}
                  data-loom-variant-card={spec.id}
                  className={`overflow-hidden rounded-2xl border bg-[#101013] transition-colors ${
                    isPicked ? 'border-[#FF58AE] ring-1 ring-[#FF58AE]' : 'border-white/[0.09]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-4 py-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex size-6 items-center justify-center rounded-full bg-white text-xs font-bold text-[#09090B]">
                          {spec.id}
                        </span>
                        <h2 className="truncate text-sm font-semibold text-white">{spec.label}</h2>
                        {renderVariantBadge(spec)}
                      </div>
                      <p className="mt-1 line-clamp-1 text-xs text-[#A1A1AA]">{spec.thesis}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {localStudio && spec.engine === 'astra-6.3' ? (
                        <button
                          type="button"
                          data-loom-reroll-astra
                          disabled={Boolean(busyAction)}
                          onClick={() =>
                            void runLocalAction(
                              { action: 'astra', slug: meta.slug },
                              'GPT Astra 6.3(D안) 재생성 중...',
                              'D안(GPT Astra 6.3)이 새로 생성되었습니다 ✓',
                              () => setReloadNonce((n) => n + 1),
                            )
                          }
                          className="min-h-8 rounded-full border border-[#FF58AE]/45 px-3 text-xs font-semibold text-[#FFD4EB] hover:bg-[#FF58AE]/15 disabled:opacity-40"
                        >
                          다시 뽑기
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          setSinglePane(spec.id);
                          setViewMode('single');
                        }}
                        className="min-h-8 rounded-full border border-white/[0.14] px-3 text-xs font-medium text-[#E4E4E7] hover:border-white/35"
                      >
                        1:1 크게
                      </button>
                      <button
                        type="button"
                        data-loom-pick={spec.id}
                        onClick={() => setPicked(spec.id)}
                        className={`min-h-8 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                          isPicked
                            ? 'bg-[#FF58AE] text-[#09090B]'
                            : 'bg-white text-[#09090B] hover:bg-[#E4E4E7]'
                        }`}
                      >
                        {isPicked ? '선택됨 ✓' : '선택'}
                      </button>
                    </div>
                  </div>
                  <ScaledLiveFrame
                    key={`${spec.id}-${spec.engine === 'astra-6.3' ? reloadNonce : 0}`}
                    src={paneSrc(meta, spec.id, activeState)}
                    title={`${spec.id} · ${spec.label}`}
                    viewport={viewport}
                    heightPx={viewport === 'mobile' ? 560 : 470}
                  />
                </section>
              );
            })}
          </div>
        ) : null}

        {viewMode === 'split' ? (
          <div data-loom-split className="grid gap-5 lg:grid-cols-2">
            {(
              [
                ['left', splitLeft, setSplitLeft],
                ['right', splitRight, setSplitRight],
              ] as const
            ).map(([side, choice, setChoice]) => (
              <section
                key={side}
                className="overflow-hidden rounded-2xl border border-white/[0.1] bg-[#101013]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-4 py-3">
                  <div className="flex items-center gap-1.5">
                    {(['live', ...LOOM_VARIANT_IDS] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setChoice(opt)}
                        className={`min-h-8 rounded-lg px-2.5 text-xs font-semibold transition-colors ${
                          choice === opt
                            ? 'bg-white text-[#09090B]'
                            : 'bg-white/[0.06] text-[#A1A1AA] hover:text-white'
                        }`}
                      >
                        {opt === 'live' ? '현재 화면' : opt === 'D' ? 'D · Astra' : opt}
                      </button>
                    ))}
                  </div>
                  {choice !== 'live' ? (
                    <button
                      type="button"
                      onClick={() => setPicked(choice)}
                      className={`min-h-8 rounded-full px-3.5 text-xs font-semibold ${
                        picked === choice ? 'bg-[#FF58AE] text-[#09090B]' : 'bg-white text-[#09090B]'
                      }`}
                    >
                      {picked === choice ? '선택됨 ✓' : `${choice}안 선택`}
                    </button>
                  ) : (
                    <span className="font-mono text-[11px] text-[#A1A1AA]">{meta.samplePath}</span>
                  )}
                </div>
                <ScaledLiveFrame
                  src={paneSrc(meta, choice, activeState)}
                  title={`Split ${side}: ${choice}`}
                  viewport={viewport}
                  heightPx={680}
                />
              </section>
            ))}
          </div>
        ) : null}

        {viewMode === 'single' ? (
          <div data-loom-single className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#101013] px-4 py-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-loom-tab="live"
                  onClick={() => setSinglePane('live')}
                  className={`min-h-9 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                    singlePane === 'live'
                      ? 'bg-white text-[#09090B]'
                      : 'bg-white/[0.06] text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  0 · 현재 라이브 화면
                </button>
                {meta.variants.map((spec, idx) => (
                  <button
                    key={spec.id}
                    type="button"
                    data-loom-tab={spec.id}
                    onClick={() => setSinglePane(spec.id)}
                    className={`inline-flex min-h-9 items-center gap-2 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                      singlePane === spec.id
                        ? 'bg-white text-[#09090B]'
                        : 'bg-white/[0.06] text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    <span>
                      {idx + 1} · {spec.id} ({spec.label})
                    </span>
                    {spec.engine === 'astra-6.3' ? (
                      <span className="rounded-full bg-[#FF58AE] px-1.5 py-0.5 text-[10px] font-bold text-[#09090B]">
                        Astra 6.3
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
              {singlePane !== 'live' ? (
                <button
                  type="button"
                  onClick={() => setPicked(singlePane)}
                  className={`min-h-9 rounded-full px-4 text-xs font-semibold ${
                    picked === singlePane ? 'bg-[#FF58AE] text-[#09090B]' : 'bg-white text-[#09090B]'
                  }`}
                >
                  {picked === singlePane ? `${singlePane}안 선택됨 ✓` : `${singlePane}안으로 선택`}
                </button>
              ) : null}
            </div>

            {singlePane !== 'live' && variantById.get(singlePane) ? (
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#A1A1AA]">
                <span className="font-semibold text-white">{variantById.get(singlePane)!.thesis}</span>
                {variantById.get(singlePane)!.highlights.map((item) => (
                  <span key={item} className="rounded-full border border-white/[0.1] px-2.5 py-0.5 text-[11px]">
                    {item}
                  </span>
                ))}
              </div>
            ) : null}

            <div className="overflow-hidden rounded-2xl border border-white/[0.1] bg-[#101013]">
              <ScaledLiveFrame
                src={paneSrc(meta, singlePane, activeState)}
                title={`Focus ${singlePane}`}
                viewport={viewport}
                heightPx={760}
              />
            </div>
          </div>
        ) : null}
      </main>

      {/* Bottom Sticky Decision Bar */}
      <footer
        data-loom-decision-bar
        className="fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.1] bg-[#08080A]/95 backdrop-blur-md"
      >
        <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
            <span className="text-xs font-semibold text-[#A1A1AA]">확정 시안</span>
            <div className="inline-flex items-center gap-1 rounded-full bg-[#17171C] p-1">
              {LOOM_VARIANT_IDS.map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPicked(id)}
                  className={`min-h-8 rounded-full px-3 text-xs font-semibold transition-colors ${
                    picked === id
                      ? 'bg-[#FF58AE] text-[#09090B]'
                      : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  {id === 'D' ? 'D · Astra 6.3' : id}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="믹스/수정 메모 (선택): 예) D안 레이아웃 + A안 필터 칩"
              className="min-h-9 min-w-[16rem] flex-1 rounded-full border border-white/[0.12] bg-[#17171C] px-4 text-xs text-white placeholder:text-[#71717A] focus:border-[#FF58AE] focus:outline-none"
            />
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              data-loom-copy-decision
              disabled={!picked || Boolean(busyAction)}
              onClick={() => void confirmAndCopy()}
              className="inline-flex min-h-9 items-center rounded-full bg-[#FF58AE] px-5 text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#FF389F] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {copied
                ? localStudio
                  ? 'TASTE 기록 & 복사됨 ✓'
                  : '확정 지시 복사됨 ✓ (채팅에 붙여넣기)'
                : localStudio
                  ? '이 시안 확정 (TASTE 기록 + 복사)'
                  : '확정 지시 복사'}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
