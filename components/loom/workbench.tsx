'use client';

import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import {
  formatLoomDecisionBrief,
  LOOM_VARIANT_IDS,
  resolveLoomPicks,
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

  const scale = Math.min(1, hostWidth / targetWidth);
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
  const initialPicks = resolveLoomPicks(meta);
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [viewport, setViewport] = useState<ViewportMode>('desktop');
  const [activeState, setActiveState] = useState<string>(meta.states[0]?.id ?? 'default');
  const [singlePane, setSinglePane] = useState<PaneChoice>('A');
  const [splitLeft, setSplitLeft] = useState<PaneChoice>('live');
  const [splitRight, setSplitRight] = useState<PaneChoice>('D');
  const [pickedDesktop, setPickedDesktop] = useState<LoomVariantId | null>(initialPicks.desktop);
  const [pickedMobile, setPickedMobile] = useState<LoomVariantId | null>(initialPicks.mobile);
  const [note, setNote] = useState<string>(meta.selectionNote ?? '');
  const [referenceImages, setReferenceImages] = useState<string[]>(() => [...(meta.referenceImages ?? [])]);
  const [studyStatus, setStudyStatus] = useState<'reviewing' | 'selected'>(meta.status);
  const [noteSaveState, setNoteSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const lastSavedNoteRef = useRef({
    note: (meta.selectionNote ?? '').trim(),
    refsKey: JSON.stringify(meta.referenceImages ?? []),
  });
  const [uploadingRef, setUploadingRef] = useState(false);
  const [refDragOver, setRefDragOver] = useState(false);
  const refFileInputRef = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const persistStudyNote = async (nextNote: string, nextRefs: string[]) => {
    if (!localStudio) return;
    const normalizedNote = nextNote.trim();
    const refsKey = JSON.stringify(nextRefs);
    if (
      normalizedNote === lastSavedNoteRef.current.note &&
      refsKey === lastSavedNoteRef.current.refsKey
    ) {
      return;
    }
    setNoteSaveState('saving');
    try {
      const res = await fetch('/api/loom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save-study-note',
          slug: meta.slug,
          note: normalizedNote,
          referenceImages: nextRefs,
        }),
      });
      const data = (await res.json()) as { ok?: boolean };
      if (res.ok && data.ok) {
        lastSavedNoteRef.current = { note: normalizedNote, refsKey };
        setNoteSaveState('saved');
      } else {
        setNoteSaveState('error');
      }
    } catch {
      setNoteSaveState('error');
    }
  };

  useEffect(() => {
    if (!localStudio) return;
    const normalizedNote = note.trim();
    const refsKey = JSON.stringify(referenceImages);
    if (
      normalizedNote === lastSavedNoteRef.current.note &&
      refsKey === lastSavedNoteRef.current.refsKey
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      void persistStudyNote(note, referenceImages);
    }, 900);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localStudio, note, referenceImages]);

  const variantById = new Map<LoomVariantId, LoomVariantSpec>(meta.variants.map((v) => [v.id, v]));
  const hasAnyPick = Boolean(pickedDesktop || pickedMobile);
  const activeViewportLabel = viewport === 'desktop' ? 'Desktop' : 'Mobile';

  const pickForViewport = (id: LoomVariantId, target: ViewportMode = viewport) => {
    if (target === 'desktop') {
      setPickedDesktop(id);
      if (pickedMobile === null) setPickedMobile(id);
    } else {
      setPickedMobile(id);
      if (pickedDesktop === null) setPickedDesktop(id);
    }
  };

  const isPickedForActiveViewport = (id: LoomVariantId) =>
    viewport === 'desktop' ? pickedDesktop === id : pickedMobile === id;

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

  const decisionText = formatLoomDecisionBrief({
    slug: meta.slug,
    targetFile: meta.targetFile,
    desktop: pickedDesktop,
    mobile: pickedMobile,
    note,
    referenceImages,
  });

  const uploadReferenceFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) =>
      ['image/png', 'image/jpeg', 'image/webp'].includes(f.type) || /\.(png|jpe?g|webp)$/i.test(f.name),
    );
    if (list.length === 0) return;
    if (!localStudio) {
      setStatusToast('레퍼런스 이미지 업로드는 로컬 LOOM 스튜디오에서 지원됩니다.');
      return;
    }
    setUploadingRef(true);
    try {
      const added: string[] = [];
      for (const file of list.slice(0, Math.max(0, 8 - referenceImages.length))) {
        const dataUrl = await new Promise<string>((resolveUrl, rejectUrl) => {
          const reader = new FileReader();
          reader.onload = () => resolveUrl(String(reader.result ?? ''));
          reader.onerror = () => rejectUrl(new Error('read_failed'));
          reader.readAsDataURL(file);
        });
        const res = await fetch('/api/loom', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'upload-ref',
            slugOrId: meta.slug,
            dataUrl,
          }),
        });
        const data = (await res.json()) as { ok?: boolean; relPath?: string; error?: string };
        if (res.ok && data.ok && data.relPath) {
          added.push(data.relPath);
        } else if (data.error) {
          setStatusToast(`이미지 첨부 오류: ${data.error}`);
        }
      }
      if (added.length > 0) {
        setReferenceImages((prev) => [...new Set([...prev, ...added])].slice(0, 8));
        setStatusToast(`레퍼런스 이미지 ${added.length}장 첨부 완료 ✓`);
        setTimeout(() => setStatusToast(null), 3200);
      }
    } finally {
      setUploadingRef(false);
    }
  };

  const handleNotePaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const imageFiles = Array.from(event.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length > 0) {
      event.preventDefault();
      void uploadReferenceFiles(imageFiles);
    }
  };

  const handleBarDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setRefDragOver(false);
    if (event.dataTransfer.files?.length) {
      void uploadReferenceFiles(event.dataTransfer.files);
    }
  };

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
    if (!hasAnyPick) return;
    const d = pickedDesktop ?? pickedMobile!;
    const m = pickedMobile ?? pickedDesktop!;
    await copyDecision();
    if (localStudio) {
      const summary = d === m ? `${d}안` : `Desktop ${d}안 · Mobile ${m}안`;
      await runLocalAction(
        {
          action: 'pick',
          slug: meta.slug,
          variant: d,
          desktopVariant: d,
          mobileVariant: m,
          why: note.trim() || `${summary} 확정`,
          referenceImages,
        },
        'TASTE.md 기록 중...',
        `${summary} 확정 · TASTE.md 기록 & 복사 완료 ✓`,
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

  const renderSelectionPills = (id: LoomVariantId) => {
    const d = pickedDesktop === id;
    const m = pickedMobile === id;
    if (!d && !m) return null;
    if (d && m) {
      return (
        <span className="inline-flex items-center rounded-full bg-[#FF58AE] px-2 py-0.5 text-[10px] font-bold text-[#09090B]">
          Desktop · Mobile ✓
        </span>
      );
    }
    if (d) {
      return (
        <span className="inline-flex items-center rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-[#09090B]">
          Desktop ✓
        </span>
      );
    }
    return (
      <span className="inline-flex items-center rounded-full border border-[#FF58AE]/70 bg-[#FF58AE]/15 px-2 py-0.5 text-[10px] font-bold text-[#FFD4EB]">
        Mobile ✓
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
                Desktop{pickedDesktop ? ` · ${pickedDesktop}` : ''}
              </button>
              <button
                type="button"
                data-loom-viewport="mobile"
                onClick={() => setViewport('mobile')}
                className={`min-h-8 rounded-lg px-3 font-medium transition-colors ${
                  viewport === 'mobile' ? 'bg-white text-[#09090B]' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                Mobile{pickedMobile ? ` · ${pickedMobile}` : ''}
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
                  data-loom-workbench-status
                  disabled={Boolean(busyAction)}
                  onClick={() => {
                    const nextStatus: 'reviewing' | 'selected' = studyStatus === 'reviewing' ? 'selected' : 'reviewing';
                    void runLocalAction(
                      { action: 'set-study-status', slug: meta.slug, status: nextStatus },
                      '상태 변경 중...',
                      nextStatus === 'selected'
                        ? '완료 보관함으로 이동했습니다 ✓'
                        : '진행 중 스터디로 다시 열었습니다 ↺',
                      () => setStudyStatus(nextStatus),
                    );
                  }}
                  className={`min-h-8 rounded-full border px-3 text-xs font-semibold transition-colors disabled:opacity-40 ${
                    studyStatus === 'selected'
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                      : 'border-white/[0.14] bg-[#17171C] text-[#E4E4E7] hover:border-[#FF58AE]/60'
                  }`}
                >
                  {studyStatus === 'selected' ? '완료됨 · 다시 검토 ↺' : '완료 보관 ✓'}
                </button>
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

      {/* Brief & Shortcut Sub-bar */}
      <div className="border-b border-white/[0.06] bg-[#101013]">
        <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs text-[#A1A1AA] sm:px-6">
          <p className="max-w-3xl break-keep">
            <span className="mr-2 font-semibold text-white">수정 의도</span>
            {meta.brief}
          </p>
          <p className="hidden font-mono text-[11px] text-[#71717A] xl:block">
            Desktop / Mobile 각각 따로 선택 가능 · 단축키: G(4시안) · S(2시안) · 0(현재) · 1~4(A~D) · M(모바일)
          </p>
        </div>
      </div>

      {/* Main Stage */}
      <main className="mx-auto max-w-[1680px] px-4 py-5 pb-32 sm:px-6">
        {viewMode === 'grid' ? (
          <div data-loom-grid className="grid gap-5 lg:grid-cols-2">
            {meta.variants.map((spec) => {
              const isPickedActive = isPickedForActiveViewport(spec.id);
              const isPickedOther =
                viewport === 'desktop' ? pickedMobile === spec.id : pickedDesktop === spec.id;
              return (
                <section
                  key={spec.id}
                  data-loom-variant-card={spec.id}
                  className={`overflow-hidden rounded-2xl border bg-[#101013] transition-colors ${
                    isPickedActive
                      ? 'border-[#FF58AE] ring-1 ring-[#FF58AE]'
                      : isPickedOther
                        ? 'border-white/35'
                        : 'border-white/[0.09]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-4 py-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex size-6 items-center justify-center rounded-full bg-white text-xs font-bold text-[#09090B]">
                          {spec.id}
                        </span>
                        <h2 className="truncate text-sm font-semibold text-white">{spec.label}</h2>
                        {renderVariantBadge(spec)}
                        {renderSelectionPills(spec.id)}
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
                        onClick={() => pickForViewport(spec.id)}
                        className={`min-h-8 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                          isPickedActive
                            ? 'bg-[#FF58AE] text-[#09090B]'
                            : 'bg-white text-[#09090B] hover:bg-[#E4E4E7]'
                        }`}
                      >
                        {isPickedActive ? `${activeViewportLabel} 선택됨 ✓` : `${activeViewportLabel} 선택`}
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
                    <div className="flex items-center gap-2">
                      {renderSelectionPills(choice)}
                      <button
                        type="button"
                        onClick={() => pickForViewport(choice)}
                        className={`min-h-8 rounded-full px-3.5 text-xs font-semibold ${
                          isPickedForActiveViewport(choice)
                            ? 'bg-[#FF58AE] text-[#09090B]'
                            : 'bg-white text-[#09090B]'
                        }`}
                      >
                        {isPickedForActiveViewport(choice)
                          ? `${activeViewportLabel} 선택됨 ✓`
                          : `${activeViewportLabel} ${choice}안 선택`}
                      </button>
                    </div>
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
                <div className="flex items-center gap-2">
                  {renderSelectionPills(singlePane)}
                  <button
                    type="button"
                    onClick={() => pickForViewport(singlePane)}
                    className={`min-h-9 rounded-full px-4 text-xs font-semibold ${
                      isPickedForActiveViewport(singlePane)
                        ? 'bg-[#FF58AE] text-[#09090B]'
                        : 'bg-white text-[#09090B]'
                    }`}
                  >
                    {isPickedForActiveViewport(singlePane)
                      ? `${activeViewportLabel} ${singlePane}안 선택됨 ✓`
                      : `${activeViewportLabel} ${singlePane}안으로 선택`}
                  </button>
                </div>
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

      {/* Bottom Sticky Decision Bar — Independent Desktop & Mobile Slots + Reference Image Attachments */}
      <footer
        data-loom-decision-bar
        onDragOver={(e) => {
          e.preventDefault();
          if (localStudio) setRefDragOver(true);
        }}
        onDragLeave={() => setRefDragOver(false)}
        onDrop={handleBarDrop}
        className={`fixed inset-x-0 bottom-0 z-40 border-t bg-[#08080A]/95 backdrop-blur-md transition-colors ${
          refDragOver ? 'border-[#FF58AE] bg-[#161018]/95' : 'border-white/[0.1]'
        }`}
      >
        <div className="mx-auto max-w-[1680px] space-y-2 px-4 py-3 sm:px-6">
          {referenceImages.length > 0 ? (
            <div data-loom-ref-list className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-[#A1A1AA]">첨부 레퍼런스 ({referenceImages.length})</span>
              {referenceImages.map((relPath) => {
                const fileName = relPath.split('/').pop() ?? relPath;
                return (
                  <div
                    key={relPath}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.12] bg-[#17171C] p-1 pr-2 text-[11px] text-[#E4E4E7]"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- local LOOM ref preview */}
                    <img
                      src={`/api/loom?ref=${encodeURIComponent(fileName)}`}
                      alt={fileName}
                      className="h-7 w-7 rounded-lg object-cover"
                    />
                    <span className="max-w-[140px] truncate font-mono text-[10px]">{fileName}</span>
                    <button
                      type="button"
                      aria-label={`${fileName} 제거`}
                      onClick={() => setReferenceImages((prev) => prev.filter((item) => item !== relPath))}
                      className="inline-flex h-5 w-5 items-center justify-center rounded-full text-xs text-[#A1A1AA] hover:bg-white/10 hover:text-white"
                    >
                      ×
                    </button>
                  </div>
                );
              })}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
              <div data-loom-pick-desktop className="inline-flex items-center gap-1.5">
                <span className="text-[11px] font-semibold text-[#A1A1AA]">Desktop</span>
                <div className="inline-flex items-center gap-0.5 rounded-full bg-[#17171C] p-1">
                  {LOOM_VARIANT_IDS.map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => pickForViewport(id, 'desktop')}
                      className={`min-h-7 rounded-full px-2.5 text-xs font-semibold transition-colors ${
                        pickedDesktop === id
                          ? 'bg-white text-[#09090B]'
                          : 'text-[#A1A1AA] hover:text-white'
                      }`}
                    >
                      {id === 'D' ? 'D·Astra' : id}
                    </button>
                  ))}
                </div>
              </div>

              <div data-loom-pick-mobile className="inline-flex items-center gap-1.5">
                <span className="text-[11px] font-semibold text-[#A1A1AA]">Mobile</span>
                <div className="inline-flex items-center gap-0.5 rounded-full bg-[#17171C] p-1">
                  {LOOM_VARIANT_IDS.map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => pickForViewport(id, 'mobile')}
                      className={`min-h-7 rounded-full px-2.5 text-xs font-semibold transition-colors ${
                        pickedMobile === id
                          ? 'bg-[#FF58AE] text-[#09090B]'
                          : 'text-[#A1A1AA] hover:text-white'
                      }`}
                    >
                      {id === 'D' ? 'D·Astra' : id}
                    </button>
                  ))}
                </div>
              </div>

              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onBlur={() => void persistStudyNote(note, referenceImages)}
                onPaste={handleNotePaste}
                placeholder="코멘트·수정 메모 (입력 즉시 자동 저장 · 스크린샷 Ctrl+V·드래그 첨부 가능)"
                className="min-h-9 min-w-[14rem] flex-1 rounded-full border border-white/[0.12] bg-[#17171C] px-4 text-xs text-white placeholder:text-[#71717A] focus:border-[#FF58AE] focus:outline-none"
              />
              {localStudio && noteSaveState !== 'idle' ? (
                <span
                  data-loom-note-save-state={noteSaveState}
                  className={`shrink-0 text-[11px] font-medium ${
                    noteSaveState === 'saved'
                      ? 'text-emerald-300'
                      : noteSaveState === 'error'
                        ? 'text-rose-300'
                        : 'text-[#A1A1AA]'
                  }`}
                >
                  {noteSaveState === 'saving'
                    ? '자동 저장 중...'
                    : noteSaveState === 'saved'
                      ? '메모 자동 저장됨 ✓'
                      : '저장 재시도 필요'}
                </span>
              ) : null}

              {localStudio ? (
                <>
                  <input
                    ref={refFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.length) void uploadReferenceFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    data-loom-attach-ref
                    disabled={uploadingRef || referenceImages.length >= 8}
                    onClick={() => refFileInputRef.current?.click()}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-white/[0.14] bg-[#17171C] px-3.5 text-xs font-semibold text-[#E4E4E7] transition-colors hover:border-[#FF58AE]/60 hover:text-white disabled:opacity-40"
                  >
                    {uploadingRef ? '첨부 중...' : '+ 레퍼런스 이미지'}
                  </button>
                </>
              ) : null}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                data-loom-copy-decision
                disabled={!hasAnyPick || Boolean(busyAction)}
                onClick={() => void confirmAndCopy()}
                className="inline-flex min-h-9 items-center rounded-full bg-[#FF58AE] px-5 text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#FF389F] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {copied
                  ? localStudio
                    ? 'TASTE 기록 & 복사됨 ✓'
                    : '확정 지시 복사됨 ✓ (채팅에 붙여넣기)'
                  : localStudio
                    ? '확정 (TASTE 기록 + 복사)'
                    : '확정 지시 복사'}
              </button>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
