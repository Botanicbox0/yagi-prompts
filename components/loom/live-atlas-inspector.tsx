'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  atlasSummaryCounts,
  type ReviewVerdict,
  type ScreenAtlasEntry,
  type ScreenSurface,
} from '@/lib/design/screen-atlas';
import {
  buildAsideQaPrompt,
  buildLoomRepairBriefMarkdown,
  type LoomPinComment,
  type LoomReviewsStoreData,
  type LoomViewportKind,
} from '@/lib/loom/reviews';

type SurfaceTab = 'all' | 'consumer-public' | 'consumer-app' | 'brand' | 'admin' | 'legacy';
type VerdictFilter = 'all' | 'unreviewed' | 'needs_edit' | 'approved' | 'has_pins';
type PersonaMode = 'auto' | 'anon' | 'member' | 'brand' | 'admin';

const PERSONA_LABELS: Record<PersonaMode, string> = {
  auto: '자동 (화면별 로그인)',
  anon: '로그아웃',
  member: '개인·메이커 로그인',
  brand: '브랜드 로그인',
  admin: '어드민 로그인',
};

interface InspectedElement {
  tagName: string;
  selector: string;
  dataMarkers: string[];
  elementText: string;
  styleSummary: string;
  rect: { width: number; height: number };
  xPercent: number;
  yPercent: number;
}

interface LiveAtlasInspectorProps {
  screens: readonly ScreenAtlasEntry[];
  initialStore: LoomReviewsStoreData;
  localStudio: boolean;
  resolvedSamplePaths?: Record<string, string>;
  onJumpToStudies?: () => void;
}

const SURFACE_LABELS: Record<SurfaceTab, string> = {
  all: '전체 활성',
  'consumer-public': '개인 공개',
  'consumer-app': '개인 앱',
  brand: '브랜드',
  admin: '어드민',
  legacy: '레거시 보관함',
};

const VERDICT_META: Record<ReviewVerdict, { label: string; badge: string }> = {
  unreviewed: { label: '미검수', badge: 'bg-white/[0.08] text-[#D4D4D8]' },
  approved: { label: '통과 ✓', badge: 'bg-emerald-500/20 text-emerald-300' },
  needs_edit: { label: '수정 필요 ✎', badge: 'bg-[#FF58AE]/20 text-[#FF8DC7]' },
  merge_or_drop: { label: '통합·보류', badge: 'bg-amber-500/20 text-amber-300' },
};

function matchesSurface(surface: ScreenSurface, tab: SurfaceTab): boolean {
  if (tab === 'all') return true;
  if (tab === 'brand') return surface === 'brand' || surface === 'shared';
  return surface === tab;
}

function buildElementSelector(el: Element): { selector: string; dataMarkers: string[] } {
  const tag = el.tagName.toLowerCase();
  const dataMarkers: string[] = [];
  for (const attr of Array.from(el.attributes)) {
    if (attr.name.startsWith('data-') && !attr.name.startsWith('data-loom-inspect')) {
      dataMarkers.push(attr.value ? `[${attr.name}="${attr.value.slice(0, 32)}"]` : `[${attr.name}]`);
    }
  }
  if (dataMarkers.length > 0) {
    return { selector: `${tag}${dataMarkers[0]}`, dataMarkers: dataMarkers.slice(0, 4) };
  }
  if (el.id) {
    return { selector: `${tag}#${el.id}`, dataMarkers };
  }
  const role = el.getAttribute('role');
  if (role) {
    return { selector: `${tag}[role="${role}"]`, dataMarkers };
  }
  const aria = el.getAttribute('aria-label');
  if (aria) {
    return { selector: `${tag}[aria-label="${aria.slice(0, 28)}"]`, dataMarkers };
  }
  const cls = typeof (el as HTMLElement).className === 'string'
    ? (el as HTMLElement).className
        .split(/\s+/)
        .filter((c) => c && !c.startsWith('hover:') && !c.startsWith('focus:'))
        .slice(0, 2)
        .join('.')
    : '';
  return { selector: cls ? `${tag}.${cls}` : tag, dataMarkers };
}

export function LiveAtlasInspector({
  screens,
  initialStore,
  localStudio,
  resolvedSamplePaths = {},
}: LiveAtlasInspectorProps) {
  const router = useRouter();
  const [surfaceTab, setSurfaceTab] = useState<SurfaceTab>('consumer-public');
  const [verdictFilter, setVerdictFilter] = useState<VerdictFilter>('all');
  const [query, setQuery] = useState('');
  const [viewport, setViewport] = useState<LoomViewportKind>('desktop');
  const [inspectMode, setInspectMode] = useState(true);
  const [personaMode, setPersonaMode] = useState<PersonaMode>('auto');
  const [appliedPersona, setAppliedPersona] = useState<'anon' | 'member' | 'brand' | 'admin' | null>(null);
  const [personaNonce, setPersonaNonce] = useState(0);
  const [store, setStore] = useState<LoomReviewsStoreData>(initialStore);
  const [selectedScreenId, setSelectedScreenId] = useState<string>(
    screens.find((s) => s.id === 'consumer-template-detail')?.id ?? screens[0]?.id ?? 'consumer-home',
  );
  const [inspected, setInspected] = useState<InspectedElement | null>(null);
  const [pinDraft, setPinDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [noteAutoSaveState, setNoteAutoSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const lastSavedScreenNoteRef = useRef<{ screenId: string; note: string }>({ screenId: '', note: '' });
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [iframeReadyNonce, setIframeReadyNonce] = useState(0);
  const [lintIssues, setLintIssues] = useState<Array<{ severity: 'error' | 'warn'; code: string; detail: string }> | null>(null);
  const [pinOffsets, setPinOffsets] = useState<Record<string, { xPercent: number; yPercent: number }>>({});

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageWidth, setStageWidth] = useState<number>(860);

  const counts = useMemo(() => atlasSummaryCounts(screens), [screens]);
  const activeCounts = useMemo(
    () => atlasSummaryCounts(screens.filter((s) => s.status !== 'legacy')),
    [screens],
  );

  const filteredScreens = useMemo(() => {
    const q = query.trim().toLowerCase();
    return screens.filter((entry) => {
      if (entry.id.startsWith('admin-loom-')) return false;
      if (surfaceTab === 'legacy') {
        if (entry.status !== 'legacy') return false;
      } else {
        if (entry.status === 'legacy') return false;
        if (!matchesSurface(entry.surface, surfaceTab)) return false;
      }
      const review = store.screens[entry.id];
      const verdict: ReviewVerdict = review?.verdict ?? 'unreviewed';
      const openPinCount = (review?.pins ?? []).filter((p) => !p.resolved).length;
      if (verdictFilter === 'unreviewed' && verdict !== 'unreviewed') return false;
      if (verdictFilter === 'needs_edit' && verdict !== 'needs_edit') return false;
      if (verdictFilter === 'approved' && verdict !== 'approved') return false;
      if (verdictFilter === 'has_pins' && openPinCount === 0) return false;
      if (!q) return true;
      return `${entry.id} ${entry.title.ko} ${entry.title.en} ${entry.routePattern} ${entry.samplePath} ${entry.intent.ko}`
        .toLowerCase()
        .includes(q);
    });
  }, [query, screens, store.screens, surfaceTab, verdictFilter]);

  const selectedScreen = useMemo(
    () => screens.find((s) => s.id === selectedScreenId) ?? filteredScreens[0] ?? screens[0],
    [filteredScreens, screens, selectedScreenId],
  );

  const activeReview = selectedScreen ? store.screens[selectedScreen.id] : undefined;
  const activePins: LoomPinComment[] = useMemo(
    () => (activeReview?.pins ?? []).filter((p) => p.viewport === viewport),
    [activeReview?.pins, viewport],
  );

  useEffect(() => {
    const nextNote = activeReview?.note ?? '';
    lastSavedScreenNoteRef.current = { screenId: selectedScreen?.id ?? '', note: nextNote };
    setNoteDraft(nextNote);
    setNoteAutoSaveState('idle');
    setInspected(null);
    setPinDraft('');
  }, [selectedScreen?.id, activeReview?.note]);

  const flushScreenNoteSilently = async (screenId: string, nextNote: string, currentVerdict?: ReviewVerdict) => {
    if (!localStudio || !screenId) return;
    if (
      lastSavedScreenNoteRef.current.screenId === screenId &&
      lastSavedScreenNoteRef.current.note === nextNote
    ) {
      return;
    }
    setNoteAutoSaveState('saving');
    try {
      const res = await fetch('/api/loom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save-review',
          screenId,
          verdict: currentVerdict ?? 'needs_edit',
          note: nextNote,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; reviewsStore?: LoomReviewsStoreData };
      if (res.ok && data.ok) {
        lastSavedScreenNoteRef.current = { screenId, note: nextNote };
        if (data.reviewsStore) setStore(data.reviewsStore);
        setNoteAutoSaveState('saved');
      } else {
        setNoteAutoSaveState('idle');
      }
    } catch {
      setNoteAutoSaveState('idle');
    }
  };

  useEffect(() => {
    if (!localStudio || !selectedScreen) return;
    if (
      lastSavedScreenNoteRef.current.screenId === selectedScreen.id &&
      lastSavedScreenNoteRef.current.note === noteDraft
    ) {
      return;
    }
    const targetScreenId = selectedScreen.id;
    const targetVerdict = activeReview?.verdict;
    const timer = window.setTimeout(() => {
      void flushScreenNoteSilently(targetScreenId, noteDraft, targetVerdict);
    }, 900);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localStudio, noteDraft, selectedScreen?.id]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => setStageWidth(Math.max(320, el.clientWidth - 24));
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const flashToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2800);
  };

  const copyToClipboard = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      flashToast(label);
    } catch {
      flashToast('복사에 실패했습니다. 브라우저 권한을 확인해 주세요.');
    }
  };

  // Attach live same-origin DOM element picker to the preview iframe
  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe || !inspectMode) return;
    let cleanup: (() => void) | null = null;

    const attach = () => {
      try {
        const doc = iframe.contentDocument;
        const win = iframe.contentWindow;
        if (!doc || !win || !doc.body) return;

        let overlay = doc.getElementById('twings-loom-hover-box');
        if (!overlay) {
          overlay = doc.createElement('div');
          overlay.id = 'twings-loom-hover-box';
          overlay.setAttribute('data-loom-inspect-overlay', '1');
          Object.assign(overlay.style, {
            position: 'fixed',
            pointerEvents: 'none',
            zIndex: '2147483646',
            border: '2px solid #FF58AE',
            background: 'rgba(255, 88, 174, 0.10)',
            borderRadius: '6px',
            transition: 'all 60ms ease-out',
            display: 'none',
          });
          doc.body.appendChild(overlay);
        }

        const onMouseMove = (event: MouseEvent) => {
          const target = event.target as Element | null;
          if (!target || target.id === 'twings-loom-hover-box' || target === doc.documentElement || target === doc.body) {
            overlay!.style.display = 'none';
            return;
          }
          const rect = target.getBoundingClientRect();
          overlay!.style.display = 'block';
          overlay!.style.left = `${rect.left}px`;
          overlay!.style.top = `${rect.top}px`;
          overlay!.style.width = `${rect.width}px`;
          overlay!.style.height = `${rect.height}px`;
        };

        const onClick = (event: MouseEvent) => {
          const target = event.target as HTMLElement | null;
          if (!target || target.id === 'twings-loom-hover-box') return;
          event.preventDefault();
          event.stopPropagation();

          const rect = target.getBoundingClientRect();
          const cs = win.getComputedStyle(target);
          const { selector, dataMarkers } = buildElementSelector(target);
          const vw = Math.max(1, doc.documentElement.clientWidth || (viewport === 'mobile' ? 390 : 1440));
          const vh = Math.max(1, doc.documentElement.clientHeight || 760);
          const xPercent = Math.round(((rect.left + rect.width / 2) / vw) * 1000) / 10;
          const yPercent = Math.round(((rect.top + rect.height / 2) / vh) * 1000) / 10;
          const rawText = (target.innerText || target.textContent || target.getAttribute('aria-label') || '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 180);

          setInspected({
            tagName: target.tagName.toLowerCase(),
            selector,
            dataMarkers,
            elementText: rawText,
            styleSummary: `${cs.fontFamily.split(',')[0]?.replace(/['"]/g, '') ?? ''} ${cs.fontSize} / ${cs.fontWeight} · color ${cs.color} · bg ${cs.backgroundColor} · radius ${cs.borderRadius}`,
            rect: { width: Math.round(rect.width), height: Math.round(rect.height) },
            xPercent,
            yPercent,
          });
        };

        doc.addEventListener('mousemove', onMouseMove, true);
        doc.addEventListener('click', onClick, true);
        cleanup = () => {
          doc.removeEventListener('mousemove', onMouseMove, true);
          doc.removeEventListener('click', onClick, true);
          overlay?.remove();
        };
      } catch {
        // Cross-origin frame: silently fall back to standard preview mode
      }
    };

    attach();
    return () => {
      cleanup?.();
    };
  }, [inspectMode, iframeReadyNonce, viewport, selectedScreen?.id]);

  const targetWidth = viewport === 'mobile' ? 390 : 1440;
  const frameScale = Math.min(1, stageWidth / targetWidth);
  const frameHeightPx = viewport === 'mobile' ? 700 : 620;
  const innerHeightPx = Math.round(frameHeightPx / Math.max(frameScale, 0.25));

  const rawSamplePath = selectedScreen
    ? resolvedSamplePaths[selectedScreen.id] ?? selectedScreen.samplePath
    : '/ko';
  const baseSamplePath = rawSamplePath
    .replace('/posts/{postId}', '/posts/new')
    .replace('/formats/{formatId}', '/formats/new');
  const samplePath = useMemo(() => {
    if (!localStudio || !selectedScreen) return baseSamplePath;
    const loomSurface =
      selectedScreen.surface === 'brand'
        ? 'brand'
        : selectedScreen.surface === 'admin'
          ? 'admin'
          : null;
    if (!loomSurface) return baseSamplePath;
    const sep = baseSamplePath.includes('?') ? '&' : '?';
    return `${baseSamplePath}${sep}__loom_surface=${loomSurface}`;
  }, [baseSamplePath, localStudio, selectedScreen]);

  // Selector-anchored scroll-tracking pins: sync pins to real DOM elements inside the live iframe.
  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe || activePins.length === 0) {
      setPinOffsets({});
      return;
    }
    const recompute = () => {
      try {
        const doc = iframe.contentDocument;
        const win = iframe.contentWindow;
        if (!doc || !win) return;
        const vw = Math.max(1, win.innerWidth);
        const vh = Math.max(1, win.innerHeight);
        const next: Record<string, { xPercent: number; yPercent: number }> = {};
        for (const pin of activePins) {
          if (!pin.selector) continue;
          try {
            const el = doc.querySelector(pin.selector);
            if (!el) continue;
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0) continue;
            next[pin.id] = {
              xPercent: Math.max(2, Math.min(98, ((rect.left + rect.width * 0.5) / vw) * 100)),
              yPercent: Math.max(2, Math.min(98, ((rect.top + rect.height * 0.5) / vh) * 100)),
            };
          } catch {
            /* ignore invalid selector */
          }
        }
        setPinOffsets(next);
      } catch {
        setPinOffsets({});
      }
    };
    recompute();
    try {
      const win = iframe.contentWindow;
      win?.addEventListener('scroll', recompute, { passive: true });
      win?.addEventListener('resize', recompute, { passive: true });
      return () => {
        win?.removeEventListener('scroll', recompute);
        win?.removeEventListener('resize', recompute);
      };
    } catch {
      return;
    }
  }, [activePins, iframeReadyNonce, viewport, selectedScreen?.id]);

  // Live DOM Guardrail Linter Overlay: scans live iframe for banned jargon, retired hexes, overflow & tap targets.
  const runDomGuardrailLint = () => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    try {
      const doc = iframe.contentDocument;
      const win = iframe.contentWindow;
      if (!doc || !win || !doc.body) {
        flashToast('동일 출처 화면이 아직 로드되지 않았습니다.');
        return;
      }
      const findings: Array<{ severity: 'error' | 'warn'; code: string; detail: string }> = [];
      const isPublicOrBrand = selectedScreen?.surface !== 'admin';
      const bodyText = doc.body.innerText ?? '';
      if (isPublicOrBrand) {
        const bannedPatterns: Array<[RegExp, string]> = [
          [/\bRECIPE\s*V2\b/i, '내부 파이프라인 용어(RECIPE V2) 노출'],
          [/\bSTAGE\s*01\b/i, '내부 단계 용어(STAGE 01) 노출'],
          [/\{\{\s*selfie\s*\}\}/i, '원시 템플릿 토큰({{selfie}}) 노출'],
          [/\b(?:Slack|슬랙|웹훅|webhook)\b/i, '내부 운영 도구명(Slack/웹훅) 노출'],
        ];
        for (const [re, label] of bannedPatterns) {
          if (re.test(bodyText)) findings.push({ severity: 'error', code: 'BANNED_COPY', detail: label });
        }
      }
      const htmlLower = doc.documentElement.outerHTML.toLowerCase();
      const retiredRed = `${'#'}${'ed1e1e'}`;
      const retiredYellow = `${'#'}${'fad204'}`;
      if (htmlLower.includes(retiredRed) || htmlLower.includes(retiredYellow)) {
        findings.push({ severity: 'error', code: 'RETIRED_PALETTE', detail: '폐기된 구형 v1.2 레드/옐로우 팔레트 감지' });
      }
      if (doc.documentElement.scrollWidth > win.innerWidth + 2) {
        findings.push({
          severity: 'error',
          code: 'HORIZONTAL_OVERFLOW',
          detail: `가로 넘침 감지 (${doc.documentElement.scrollWidth}px > ${win.innerWidth}px)`,
        });
      }
      const brokenImgs = Array.from(doc.querySelectorAll('img')).filter(
        (img) => img.complete && img.naturalWidth === 0 && img.getBoundingClientRect().width > 0,
      );
      if (brokenImgs.length > 0) {
        findings.push({
          severity: 'error',
          code: 'BROKEN_IMAGE',
          detail: `깨진 이미지 ${brokenImgs.length}건 감지`,
        });
      }
      if (viewport === 'mobile') {
        const smallTargets = Array.from(doc.querySelectorAll('button, a')).filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && (r.height < 36 || r.width < 36);
        });
        if (smallTargets.length > 0) {
          findings.push({
            severity: 'warn',
            code: 'SMALL_TAP_TARGET',
            detail: `모바일 36px 미만 터치 타겟 ${smallTargets.length}건`,
          });
        }
      }
      setLintIssues(findings);
      flashToast(
        findings.length === 0
          ? 'DOM 가드레일 검사 통과 — 위반 0건!'
          : `DOM 가드레일 이슈 ${findings.length}건 감지`,
      );
    } catch {
      flashToast('교차 출처 화면은 DOM 검사를 실행할 수 없습니다.');
    }
  };

  const effectivePersona: 'anon' | 'member' | 'brand' | 'admin' =
    personaMode === 'auto' ? (selectedScreen?.authRole ?? 'anon') : personaMode;

  useEffect(() => {
    if (!localStudio) {
      setAppliedPersona(effectivePersona);
      return;
    }
    let cancelled = false;
    setAppliedPersona(null);
    void (async () => {
      try {
        await fetch('/api/loom', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'set-persona', persona: effectivePersona }),
        });
      } catch {
        // Non-fatal in preview environments
      } finally {
        if (!cancelled) {
          setAppliedPersona(effectivePersona);
          setPersonaNonce((n) => n + 1);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [effectivePersona, localStudio]);

  const postReviewAction = async (payload: Record<string, unknown>, okMessage: string) => {
    if (!localStudio) {
      flashToast('로컬 LOOM 스튜디오에서만 저장됩니다.');
      return;
    }
    setBusy(okMessage);
    try {
      const res = await fetch('/api/loom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { ok?: boolean; reviewsStore?: LoomReviewsStoreData; error?: string };
      if (!res.ok || !data.ok) {
        flashToast(`오류: ${data.error ?? '저장 실패'}`);
        return;
      }
      if (data.reviewsStore) setStore(data.reviewsStore);
      flashToast(okMessage);
    } catch (err) {
      flashToast(`오류: ${err instanceof Error ? err.message : '요청 실패'}`);
    } finally {
      setBusy(null);
    }
  };

  const handleSaveVerdict = (verdict: ReviewVerdict) => {
    if (!selectedScreen) return;
    void postReviewAction(
      { action: 'save-review', screenId: selectedScreen.id, verdict, note: noteDraft },
      `판정 저장: ${VERDICT_META[verdict].label}`,
    );
  };

  const handleSaveNote = () => {
    if (!selectedScreen) return;
    void postReviewAction(
      {
        action: 'save-review',
        screenId: selectedScreen.id,
        verdict: activeReview?.verdict ?? 'needs_edit',
        note: noteDraft,
      },
      '화면 메모를 저장했습니다.',
    );
  };

  const handleAddPin = () => {
    if (!selectedScreen || !pinDraft.trim()) return;
    void postReviewAction(
      {
        action: 'add-pin',
        screenId: selectedScreen.id,
        author: '대표',
        text: pinDraft.trim(),
        selector: inspected?.selector ?? '',
        elementText: inspected?.elementText ?? '',
        tagName: inspected?.tagName ?? 'section',
        styleSummary: inspected?.styleSummary ?? '',
        xPercent: inspected?.xPercent ?? 50,
        yPercent: inspected?.yPercent ?? 35,
        viewport,
      },
      '컴포넌트 핀 코멘트를 남겼습니다.',
    );
    setPinDraft('');
  };

  const handleCreate4VariantForScreen = async () => {
    if (!selectedScreen || !localStudio) return;
    const openPinsText = (activeReview?.pins ?? [])
      .filter((p) => !p.resolved)
      .map((p) => `[${p.selector || p.tagName}] ${p.text}`)
      .join(' / ');
    const brief = [noteDraft.trim(), openPinsText].filter(Boolean).join(' · ')
      || `${selectedScreen.title.ko} UX 개선 4시안 비교`;
    setBusy('4시안 스터디 생성 중...');
    try {
      const res = await fetch('/api/loom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          screenId: selectedScreen.id,
          brief,
          runAstra: false,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; href?: string; error?: string };
      if (!res.ok || !data.ok || !data.href) {
        flashToast(`생성 실패: ${data.error ?? '알 수 없는 오류'}`);
        return;
      }
      router.push(data.href);
      router.refresh();
    } catch (err) {
      flashToast(`생성 실패: ${err instanceof Error ? err.message : '요청 오류'}`);
    } finally {
      setBusy(null);
    }
  };

  const openTotalPins = useMemo(
    () =>
      Object.values(store.screens).reduce(
        (sum, r) => sum + r.pins.filter((p) => !p.resolved).length,
        0,
      ),
    [store.screens],
  );

  const surfaceTabs: Array<{ key: SurfaceTab; count: number }> = [
    { key: 'all', count: activeCounts.total },
    { key: 'consumer-public', count: activeCounts.bySurface['consumer-public'] },
    { key: 'consumer-app', count: activeCounts.bySurface['consumer-app'] },
    { key: 'brand', count: activeCounts.bySurface.brand + activeCounts.bySurface.shared },
    { key: 'admin', count: activeCounts.bySurface.admin },
    { key: 'legacy', count: counts.byStatus.legacy },
  ];

  return (
    <section data-loom-atlas-inspector className="space-y-4">
      {/* Top toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#101013] p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {surfaceTabs.map((tab) => {
            const active = surfaceTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                data-loom-surface-tab={tab.key}
                onClick={() => setSurfaceTab(tab.key)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? tab.key === 'legacy'
                      ? 'bg-amber-400 text-[#09090B]'
                      : 'bg-white text-[#09090B]'
                    : 'bg-[#17171C] text-[#A1A1AA] hover:text-white'
                }`}
              >
                {SURFACE_LABELS[tab.key]} <span className="opacity-70">{tab.count}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-loom-copy-all-brief
            onClick={() =>
              void copyToClipboard(
                buildLoomRepairBriefMarkdown({ entries: screens, store }),
                `AI 일괄 수정 지시서 복사 완료 (미해결 핀 ${openTotalPins}건 포함)`,
              )
            }
            className="rounded-full bg-[#FF58AE] px-3.5 py-1.5 text-xs font-bold text-[#09090B] hover:bg-[#FF389F]"
          >
            AI 일괄 수정 지시서 복사 ({openTotalPins}핀)
          </button>
          {selectedScreen ? (
            <button
              type="button"
              data-loom-copy-aside-qa
              onClick={() =>
                void copyToClipboard(
                  buildAsideQaPrompt(selectedScreen),
                  'Aside 라이브 브라우저 QA 프롬프트를 복사했습니다.',
                )
              }
              className="rounded-full border border-white/[0.14] bg-[#17171C] px-3.5 py-1.5 text-xs font-semibold text-[#E4E4E7] hover:border-white/35"
            >
              Aside 라이브 QA 복사
            </button>
          ) : null}
        </div>
      </div>

      {toast ? (
        <div className="rounded-xl border border-[#FF58AE]/35 bg-[#FF58AE]/10 px-4 py-2.5 text-xs font-medium text-[#FFD4EB]">
          {toast}
        </div>
      ) : null}

      {/* Main 3-column live workspace */}
      <div className="grid gap-4 lg:grid-cols-[270px_minmax(0,1fr)_320px]">
        {/* Left: Screen list */}
        <aside className="flex max-h-[760px] flex-col rounded-2xl border border-white/[0.08] bg-[#101013]">
          <div className="space-y-2 border-b border-white/[0.08] p-3">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="화면 이름 · 경로 검색..."
              className="w-full rounded-xl border border-white/[0.1] bg-[#08080A] px-3 py-2 text-xs text-white placeholder:text-[#71717A] focus:border-[#FF58AE] focus:outline-none"
            />
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ['all', '전체'],
                  ['needs_edit', '수정 필요'],
                  ['has_pins', '핀 있음'],
                  ['approved', '통과'],
                  ['unreviewed', '미검수'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setVerdictFilter(key)}
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                    verdictFilter === key
                      ? 'bg-[#FF58AE]/25 text-[#FF8DC7]'
                      : 'bg-white/[0.05] text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex-1 space-y-1 overflow-y-auto p-2">
            {filteredScreens.map((entry) => {
              const rev = store.screens[entry.id];
              const openPins = (rev?.pins ?? []).filter((p) => !p.resolved).length;
              const isSelected = selectedScreen?.id === entry.id;
              return (
                <button
                  key={entry.id}
                  type="button"
                  data-loom-atlas-screen={entry.id}
                  onClick={() => setSelectedScreenId(entry.id)}
                  className={`w-full rounded-xl px-3 py-2.5 text-left transition-colors ${
                    isSelected
                      ? 'border border-[#FF58AE]/50 bg-[#FF58AE]/10 text-white'
                      : 'border border-transparent hover:bg-white/[0.04] text-[#D4D4D8]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold">{entry.title.ko}</span>
                    {openPins > 0 ? (
                      <span className="shrink-0 rounded-full bg-[#FF58AE] px-1.5 py-0.5 text-[10px] font-bold text-[#09090B]">
                        {openPins}
                      </span>
                    ) : rev?.verdict && rev.verdict !== 'unreviewed' ? (
                      <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${VERDICT_META[rev.verdict].badge}`}>
                        {VERDICT_META[rev.verdict].label}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 truncate font-mono text-[10px] text-[#71717A]">{entry.routePattern}</p>
                </button>
              );
            })}
            {filteredScreens.length === 0 ? (
              <p className="px-3 py-8 text-center text-xs text-[#71717A]">조건에 맞는 화면이 없습니다.</p>
            ) : null}
          </div>
        </aside>

        {/* Center: Live same-origin viewport with component inspector & numbered pin badges */}
        <div className="flex flex-col rounded-2xl border border-white/[0.08] bg-[#101013]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-4 py-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-sm font-bold text-white">{selectedScreen?.title.ko}</h2>
                {selectedScreen?.status === 'legacy' ? (
                  <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                    LEGACY
                  </span>
                ) : null}
              </div>
              <p className="truncate font-mono text-[11px] text-[#A1A1AA]">{samplePath}</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {localStudio ? (
                <div
                  data-loom-persona-bar
                  className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-[#08080A] px-2 py-0.5 text-[11px]"
                >
                  <span className="text-[10px] font-semibold text-emerald-300">
                    {effectivePersona === 'anon'
                      ? '비로그인'
                      : effectivePersona === 'admin'
                        ? '어드민 로그인'
                        : effectivePersona === 'brand'
                          ? '브랜드 로그인'
                          : '회원 로그인'}
                  </span>
                  <select
                    aria-label="LOOM 로그인 상태 전환"
                    value={personaMode}
                    onChange={(e) => setPersonaMode(e.target.value as PersonaMode)}
                    className="bg-transparent text-[11px] font-medium text-[#D4D4D8] focus:outline-none"
                  >
                    {(Object.keys(PERSONA_LABELS) as PersonaMode[]).map((mode) => (
                      <option key={mode} value={mode} className="bg-[#101013] text-white">
                        {PERSONA_LABELS[mode]}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              <button
                type="button"
                data-loom-dom-linter
                onClick={runDomGuardrailLint}
                className="rounded-full border border-[#3875C5]/50 bg-[#3875C5]/15 px-3 py-1.5 text-[11px] font-semibold text-[#93C5FD] hover:bg-[#3875C5]/25"
              >
                DOM 가드레일 검사
              </button>
              <button
                type="button"
                data-loom-inspect-toggle
                onClick={() => setInspectMode((v) => !v)}
                className={`rounded-full px-3 py-1.5 text-[11px] font-bold transition-colors ${
                  inspectMode
                    ? 'bg-[#FF58AE] text-[#09090B]'
                    : 'border border-white/[0.14] bg-[#17171C] text-[#D4D4D8]'
                }`}
              >
                {inspectMode ? '요소 선택 · 핀 모드 ON' : '일반 클릭 탐색 모드'}
              </button>
              <div className="inline-flex rounded-full border border-white/[0.1] bg-[#08080A] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setViewport('desktop')}
                  className={`rounded-full px-2.5 py-1 font-semibold ${
                    viewport === 'desktop' ? 'bg-white text-[#09090B]' : 'text-[#A1A1AA]'
                  }`}
                >
                  Desktop
                </button>
                <button
                  type="button"
                  onClick={() => setViewport('mobile')}
                  className={`rounded-full px-2.5 py-1 font-semibold ${
                    viewport === 'mobile' ? 'bg-white text-[#09090B]' : 'text-[#A1A1AA]'
                  }`}
                >
                  Mobile
                </button>
              </div>
              <a
                href={samplePath}
                target="_blank"
                rel="noreferrer"
                className="rounded-full border border-white/[0.12] px-2.5 py-1.5 text-[11px] text-[#D4D4D8] hover:border-white/35"
              >
                새 탭 ↗
              </a>
            </div>
          </div>

          {lintIssues !== null && (
            <div
              data-loom-dom-lint-results
              className={`border-b border-white/[0.08] px-4 py-2 text-[11px] ${
                lintIssues.length === 0
                  ? 'bg-emerald-500/10 text-emerald-300'
                  : 'bg-rose-500/10 text-rose-200'
              }`}
            >
              {lintIssues.length === 0 ? (
                <span>✓ DOM 가드레일 0건 (금지 용어 · 구 팔레트 · 가로 넘침 · 깨진 이미지 이상 없음)</span>
              ) : (
                <ul className="flex flex-wrap gap-x-4 gap-y-1">
                  {lintIssues.map((iss, i) => (
                    <li key={`${iss.code}-${i}`}>
                      <strong>[{iss.code}]</strong> {iss.detail}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div
            ref={stageRef}
            className="relative flex flex-1 items-start justify-center overflow-hidden bg-[#141418] p-3"
            style={{ minHeight: `${frameHeightPx + 24}px` }}
          >
            <div
              className={`relative overflow-hidden bg-white shadow-2xl ${
                viewport === 'mobile' ? 'rounded-[24px] border border-white/15' : 'rounded-xl border border-white/10'
              }`}
              style={{
                width: `${Math.round(targetWidth * frameScale)}px`,
                height: `${frameHeightPx}px`,
              }}
            >
              {appliedPersona === effectivePersona ? (
                <iframe
                  ref={iframeRef}
                  key={`${selectedScreen?.id}-${viewport}-${effectivePersona}-${personaNonce}`}
                  src={samplePath}
                  title={selectedScreen?.title.ko ?? 'TWINGS Live Screen'}
                  onLoad={() => setIframeReadyNonce((n) => n + 1)}
                  style={{
                    width: `${targetWidth}px`,
                    height: `${innerHeightPx}px`,
                    transform: `scale(${frameScale})`,
                    transformOrigin: 'top left',
                    border: 0,
                    background: '#FFFFFF',
                  }}
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-[#101013] text-xs text-[#A1A1AA]">
                  로그인 세션 전환 중...
                </div>
              )}
              {/* Numbered pin overlays anchored to the live DOM element (tracks iframe scroll) */}
              {activePins.map((pin, idx) => {
                const pos = pinOffsets[pin.id] ?? { xPercent: pin.xPercent, yPercent: pin.yPercent };
                return (
                <button
                  key={pin.id}
                  type="button"
                  title={`${pin.selector || pin.tagName}: ${pin.text}`}
                  onClick={() =>
                    void copyToClipboard(
                      `[${selectedScreen?.id}] ${pin.selector || pin.tagName}: ${pin.text}`,
                      `핀 #${idx + 1} 내용을 복사했습니다.`,
                    )
                  }
                  style={{
                    left: `${pos.xPercent}%`,
                    top: `${pos.yPercent}%`,
                  }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white text-[10px] font-bold shadow-lg transition-transform hover:scale-110 ${
                    pin.resolved
                      ? 'bg-emerald-500 text-white opacity-70'
                      : 'bg-[#FF58AE] text-[#09090B]'
                  }`}
                >
                  {idx + 1}
                </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] px-4 py-2.5 text-[11px] text-[#A1A1AA]">
            <span>
              {inspectMode
                ? '화면 안의 버튼·제목·카드를 클릭하면 실제 문구와 셀렉터를 복사하고 핀 코멘트를 남길 수 있습니다.'
                : '실제 TWINGS 앱처럼 버튼을 누르고 스크롤하며 인터랙션 버그를 확인할 수 있습니다.'}
            </span>
            <span className="font-mono text-[10px] text-[#71717A]">
              {selectedScreen?.file}
            </span>
          </div>
        </div>

        {/* Right: Component Inspector + Pin Comments + QC Verdicts */}
        <aside className="flex max-h-[760px] flex-col gap-3 overflow-y-auto rounded-2xl border border-white/[0.08] bg-[#101013] p-4">
          {selectedScreen ? (
            <>
              {/* Screen metadata & Verdict */}
              <div className="space-y-2 border-b border-white/[0.08] pb-3">
                <p className="text-[11px] font-semibold text-[#FF58AE]">화면 목적 & QC 판정</p>
                <p className="text-xs leading-relaxed text-[#D4D4D8]">{selectedScreen.intent.ko}</p>
                <p className="text-[11px] text-[#A1A1AA]">핵심 행동: {selectedScreen.primaryAction.ko}</p>
                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  {(['unreviewed', 'approved', 'needs_edit', 'merge_or_drop'] as const).map((v) => {
                    const active = (activeReview?.verdict ?? 'unreviewed') === v;
                    return (
                      <button
                        key={v}
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => handleSaveVerdict(v)}
                        className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                          active
                            ? 'border-[#FF58AE] bg-[#FF58AE]/15 text-white'
                            : 'border-white/[0.08] bg-[#17171C] text-[#A1A1AA] hover:text-white'
                        }`}
                      >
                        {VERDICT_META[v].label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Selected DOM Component Inspector (Copy Text / Selector / Style / Pin) */}
              <div className="space-y-2 rounded-xl border border-white/[0.1] bg-[#08080A] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-white">선택한 컴포넌트</span>
                  {inspected ? (
                    <span className="font-mono text-[10px] text-[#A1A1AA]">
                      {inspected.rect.width}×{inspected.rect.height}px
                    </span>
                  ) : null}
                </div>
                {inspected ? (
                  <>
                    <code className="block truncate rounded-lg bg-[#17171C] px-2 py-1 font-mono text-[11px] text-[#FF8DC7]">
                      {inspected.selector}
                    </code>
                    {inspected.elementText ? (
                      <p className="line-clamp-3 rounded-lg bg-[#101013] p-2 text-xs text-[#E4E4E7]">
                        “{inspected.elementText}”
                      </p>
                    ) : null}
                    <p className="text-[10px] leading-relaxed text-[#71717A]">{inspected.styleSummary}</p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          void copyToClipboard(inspected.elementText || inspected.selector, '컴포넌트 문구를 복사했습니다.')
                        }
                        className="rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-[#09090B]"
                      >
                        문구 복사
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void copyToClipboard(
                            `${selectedScreen.file} :: ${inspected.selector}`,
                            '파일 경로와 셀렉터를 복사했습니다.',
                          )
                        }
                        className="rounded-full border border-white/[0.14] px-2.5 py-1 text-[10px] font-semibold text-[#E4E4E7]"
                      >
                        셀렉터 복사
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyToClipboard(inspected.styleSummary, '스타일 토큰을 복사했습니다.')}
                        className="rounded-full border border-white/[0.14] px-2.5 py-1 text-[10px] font-semibold text-[#E4E4E7]"
                      >
                        스타일 복사
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="text-[11px] leading-relaxed text-[#71717A]">
                    왼쪽 라이브 화면에서 아무 버튼·카드·텍스트를 클릭하면 실제 문구와 스타일을 바로 복사하거나 핀 코멘트를 달 수 있습니다.
                  </p>
                )}

                <div className="space-y-1.5 pt-2">
                  <textarea
                    rows={2}
                    value={pinDraft}
                    onChange={(e) => setPinDraft(e.target.value)}
                    placeholder={
                      inspected
                        ? `"${inspected.elementText.slice(0, 24) || inspected.selector}"에 수정 지시 남기기...`
                        : '이 화면에 핀 코멘트 남기기...'
                    }
                    className="w-full rounded-lg border border-white/[0.1] bg-[#101013] p-2 text-xs text-white placeholder:text-[#71717A] focus:border-[#FF58AE] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={Boolean(busy) || !pinDraft.trim()}
                    onClick={handleAddPin}
                    className="w-full rounded-full bg-[#FF58AE] py-1.5 text-xs font-bold text-[#09090B] hover:bg-[#FF389F] disabled:opacity-40"
                  >
                    + 핀 코멘트 저장 ({viewport === 'mobile' ? 'Mobile' : 'Desktop'})
                  </button>
                </div>
              </div>

              {/* Pin comments list */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-white">
                    핀 코멘트 ({activeReview?.pins.length ?? 0})
                  </span>
                </div>
                {(activeReview?.pins ?? []).length === 0 ? (
                  <p className="text-[11px] text-[#71717A]">아직 이 화면에 달린 핀 코멘트가 없습니다.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {(activeReview?.pins ?? []).map((pin, idx) => (
                      <li
                        key={pin.id}
                        className={`rounded-xl border p-2.5 text-xs ${
                          pin.resolved
                            ? 'border-emerald-500/25 bg-emerald-500/5 text-[#A1A1AA]'
                            : 'border-white/[0.1] bg-[#17171C] text-[#EFEFF1]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[10px] text-[#FF8DC7]">
                            #{idx + 1} · {pin.viewport.toUpperCase()} · {pin.selector || pin.tagName}
                          </span>
                          <div className="flex items-center gap-1.5 text-[10px]">
                            <button
                              type="button"
                              onClick={() =>
                                void postReviewAction(
                                  { action: 'toggle-pin', screenId: selectedScreen.id, pinId: pin.id },
                                  pin.resolved ? '핀을 다시 열었습니다.' : '핀을 해결됨으로 표시했습니다.',
                                )
                              }
                              className="text-emerald-300 hover:underline"
                            >
                              {pin.resolved ? '다시 열기' : '해결 ✓'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void postReviewAction(
                                  { action: 'delete-pin', screenId: selectedScreen.id, pinId: pin.id },
                                  '핀 코멘트를 삭제했습니다.',
                                )
                              }
                              className="text-[#71717A] hover:text-rose-300"
                            >
                              삭제
                            </button>
                          </div>
                        </div>
                        <p className={`mt-1 leading-relaxed ${pin.resolved ? 'line-through' : ''}`}>{pin.text}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Screen-level memo + 4-variant action */}
              <div className="space-y-2 border-t border-white/[0.08] pt-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-[11px] font-semibold text-[#D4D4D8]">화면 전체 메모</label>
                  {localStudio && noteAutoSaveState !== 'idle' ? (
                    <span className={`text-[10px] font-medium ${noteAutoSaveState === 'saved' ? 'text-emerald-300' : 'text-[#A1A1AA]'}`}>
                      {noteAutoSaveState === 'saving' ? '자동 저장 중...' : '자동 저장됨 ✓'}
                    </span>
                  ) : null}
                </div>
                <textarea
                  rows={2}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  onBlur={() => {
                    if (selectedScreen) {
                      void flushScreenNoteSilently(selectedScreen.id, noteDraft, activeReview?.verdict);
                    }
                  }}
                  placeholder="이 화면의 전반적인 흐름·개선 방향 메모 (입력 후 자동 저장)..."
                  className="w-full rounded-lg border border-white/[0.1] bg-[#08080A] p-2 text-xs text-white placeholder:text-[#71717A] focus:border-[#FF58AE] focus:outline-none"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={handleSaveNote}
                    className="flex-1 rounded-full border border-white/[0.14] bg-[#17171C] py-1.5 text-xs font-semibold text-white hover:border-white/35"
                  >
                    메모 저장
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busy) || !localStudio}
                    onClick={() => void handleCreate4VariantForScreen()}
                    className="flex-1 rounded-full bg-white py-1.5 text-xs font-bold text-[#09090B] hover:bg-zinc-200 disabled:opacity-40"
                  >
                    4시안 스케치 생성 ↗
                  </button>
                </div>
              </div>
            </>
          ) : null}
        </aside>
      </div>
    </section>
  );
}
