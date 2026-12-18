'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StudioA2UiSurface } from '@/lib/a2ui/studio-catalog';
import {
  DEFAULT_FREESTYLE_SETTINGS,
  FREESTYLE_ASPECTS,
  FREESTYLE_IMAGE_RESOLUTIONS,
  FREESTYLE_LIMITS,
  FREESTYLE_VIDEO_RESOLUTIONS,
} from '@/lib/freestyle/options';
import type {
  FreestyleAssetRole,
  FreestyleCreditBalanceView,
  FreestyleDirectorPlan,
  FreestyleRunView,
  FreestyleSessionSettings,
  FreestyleSessionSummary,
  FreestyleSessionView,
  FreestyleSourceContext,
  PublicStudioPresetView,
} from '@/lib/freestyle/contracts';
import {
  quoteFreestyleCompareCredits,
  quoteFreestyleHappyWanCredits,
  quoteFreestyleImageCredits,
  quoteFreestyleVideoCredits,
  type FreestyleCreditPackId,
} from '@/lib/freestyle/credit-packs';
import {
  FREESTYLE_IMAGE_MODEL_IDS,
  FREESTYLE_MODEL_EXPLANATIONS,
  FREESTYLE_VIDEO_MODEL_ID,
  FREESTYLE_VIDEO_MODEL_IDS,
  freestyleModelLabel,
  freestyleVideoModelSpec,
  pickAutoImageModels,
  pickAutoVideoModel,
  secondaryImageModelFor,
  type FreestyleImageModelId,
  type FreestyleVideoModelId,
} from '@/lib/freestyle/models';
import { DurationSlider } from '@/components/ui';
import { mergePolledRuns, observeFreestyleRuns, type RunPollAnswer } from '@/lib/freestyle/observe-runs';
import { createSessionGate } from '@/lib/freestyle/session-gate';
import type { RecreateItem } from '@/lib/freestyle/recreate-feed';
import type { Locale } from '@/lib/i18n/config';
import { getFreestyleCopy } from '@/messages/freestyle-studio';
import { CreditPackModal } from './credit-pack-modal';
import { PromoteModal, type PublishedTemplateChoice } from './promote-modal';

export interface ShowcaseMediaItem {
  slug: string;
  title: string;
  posterSrc: string;
  aspectCss: string;
  authorLine: string | null;
}

export interface FreestyleStudioProps {
  locale: Locale;
  creatorWorkspaceHref: string;
  videoCatalogHref: string;
  showcaseMedia?: ShowcaseMediaItem | null;
  recreateItems?: RecreateItem[];
}

interface VideoModelCapability {
  id: FreestyleVideoModelId;
  label: string;
  personRefAllowed: boolean;
}

interface SavedPetChoice {
  id: string;
  name: string;
  gender: 'male' | 'female';
  imageUrl: string;
  isDefault: boolean;
}

interface BootstrapResponse {
  ok: boolean;
  signedIn: boolean;
  creditPacksOpen: boolean;
  balance: FreestyleCreditBalanceView | null;
  hasSavedSelfie: boolean;
  savedPets?: SavedPetChoice[];
  publishedTemplates: PublishedTemplateChoice[];
  sessions: FreestyleSessionSummary[];
  activeSession: FreestyleSessionView | null;
  preset?: PublicStudioPresetView | null;
  fromRender?: {
    status: 'ok' | 'expired_draft' | 'not_found';
    run: FreestyleRunView | null;
  } | null;
  models?: {
    videoModels?: VideoModelCapability[];
  };
}

const CLIENT_INQUIRY_RE =
  /(?:\?|？|궁금|가능한지|가능할까|할\s*수\s*있|바꿀\s*수\s*있|될까|어떨까|알려줘)|\b(?:can\s+i|is\s+it\s+possible|could\s+you|wondering\s+if)\b/i;
const CLIENT_PERSON_RE =
  /(?:내\s*얼굴|내\s*사진|본인\s*얼굴|주인공을?\s*나|나로\s*바꿔|나랑|나와\s*|내가\s*나오|@image\s*1|@사진\s*1)|\b(?:my\s*face|my\s*selfie|with\s+me|replace.*with\s+me|@image1)\b/i;
const CLIENT_PET_RE =
  /(?:강아지|반려견|반려동물|고양이|멍멍이|냥이)|\b(?:pet|my\s+dog|my\s+cat|puppy|kitten)\b/i;
const CLIENT_OUTFIT_RE =
  /(?:옷은\s*다른\s*사진|다른\s*옷|이\s*옷으로|의상\s*(?:교체|변경|바꿔|사진)|옷\s*(?:바꿔|변경|갈아입)|패션\s*(?:교체|변경|바꿔))|\b(?:swap\s+(?:the\s+)?outfit|change\s+(?:the\s+)?(?:outfit|clothes)|different\s+outfit)\b/i;
const CLIENT_ORDER_RE =
  /(?:순서를?\s*바꿔|순서\s*변경|장면\s*순서|컷\s*순서|재구성)|\b(?:reorder\s+(?:the\s+)?scenes?|change\s+(?:the\s+)?scene\s+order)\b/i;

function sourceContextFromRecreateItem(item: RecreateItem): FreestyleSourceContext {
  return {
    id: item.id,
    source: item.kind,
    title: item.title,
    authorHandle: item.authorHandle,
    detailHref: item.detailHref,
    medium: item.medium,
    aspect: item.aspect,
    previewUrl: item.previewUrl,
    previewKind: item.previewKind,
    posterUrl: item.posterUrl,
    referenceThumbs: item.referenceThumbs.slice(0, 4),
    presetSlug: item.presetSlug ?? null,
    templateSlug: item.templateSlug ?? null,
    modelLabel: item.modelHint ? freestyleModelLabel(item.modelHint) : null,
    durationSeconds: item.durationSeconds ?? null,
  };
}

function deriveClientProjectTitle(input: {
  message: string;
  sourceTitle?: string | null;
  presetTitle?: string | null;
  medium: 'image' | 'video';
  locale: Locale;
}): string {
  const isKo = input.locale === 'ko';
  const msg = input.message.replace(/\s+/g, ' ').trim();
  if (input.presetTitle?.trim()) {
    return `${input.presetTitle.trim().slice(0, 28)} ${isKo ? '리믹스' : 'remix'}`;
  }
  const tags: string[] = [];
  if (CLIENT_PET_RE.test(msg)) tags.push(isKo ? '반려동물' : 'Pet');
  if (/대화|말하|dialogue|talk/i.test(msg)) tags.push(isKo ? '대화' : 'dialogue');
  if (CLIENT_PERSON_RE.test(msg) && tags.length === 0) tags.push(isKo ? '인물 변경' : 'Person swap');
  if (CLIENT_OUTFIT_RE.test(msg)) tags.push(isKo ? '의상 변경' : 'Outfit');
  if (CLIENT_ORDER_RE.test(msg)) tags.push(isKo ? '순서 재구성' : 'Reorder');
  if (tags.length > 0) {
    const prefix = input.medium === 'video' ? (isKo ? '영상 ' : 'Video: ') : isKo ? '이미지 ' : 'Image: ';
    return `${prefix}${tags.slice(0, 3).join('·')}`.slice(0, 40);
  }
  if (input.sourceTitle?.trim()) {
    return `${input.sourceTitle.trim().slice(0, 28)} ${isKo ? '커스텀' : 'custom'}`;
  }
  if (msg.length >= 2) {
    return (msg.split(/[.!?\n]/)[0] ?? msg).trim().slice(0, 34);
  }
  return input.medium === 'video'
    ? isKo
      ? '새 영상 프로젝트'
      : 'New video project'
    : isKo
      ? '새 이미지 프로젝트'
      : 'New image project';
}

interface PendingGenerateIntent {
  medium: 'image' | 'video';
  mode: 'single' | 'compare_two' | 'video' | 'finalize';
  prompt?: string;
  secondaryPrompt?: string;
  modelId?: string;
  secondaryModelId?: string;
  videoModelId?: FreestyleVideoModelId;
  videoResolution?: '480p' | '720p' | '1080p';
  videoMode?: 'direct_reference' | 'blueprint' | 'image_to_video' | 'text_to_video';
  sourceRunId?: string;
}

const ASPECT_FRAME_DIMS: Readonly<Record<string, { w: number; h: number }>> = {
  '9:16': { w: 9, h: 15 },
  '3:4': { w: 11, h: 14 },
  '1:1': { w: 13, h: 13 },
  '4:3': { w: 14, h: 11 },
  '16:9': { w: 16, h: 9 },
};

function AspectGlyph({ aspect }: { aspect: string }) {
  const dims = ASPECT_FRAME_DIMS[aspect] ?? { w: 12, h: 12 };
  return (
    <span
      aria-hidden
      className="inline-block shrink-0 rounded-[2px] border border-current opacity-75"
      style={{ width: `${dims.w}px`, height: `${dims.h}px` }}
    />
  );
}

const IMAGE_ACCEPT =
  'image/jpeg,image/png,image/webp,video/mp4,video/quicktime,application/pdf,audio/mpeg,audio/wav';

/** The sidebar row of a project, from the project itself (what `listFreestyleSessions` derives in SQL). */
function sessionSummaryOf(session: FreestyleSessionView): FreestyleSessionSummary {
  return {
    id: session.id,
    title: session.title,
    locale: session.locale,
    runCount: session.runs.length,
    lastThumbnailUrl:
      [...session.runs].reverse().find((r) => r.status === 'succeeded' && r.outputUrl)?.outputUrl ?? null,
    promotedFormatId: session.promotedFormatId,
    promotedPostId: session.promotedPostId,
    updatedAt: session.updatedAt,
    createdAt: session.createdAt,
  };
}

function studioDraftStorageKey(sessionId: string | null | undefined): string {
  return `twings:studio:draft:${sessionId ?? 'new'}`;
}

function readStudioDraft(key: string): string | null {
  try {
    const value = window.sessionStorage.getItem(key);
    return value && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

function writeStudioDraft(key: string, value: string): void {
  try {
    if (value.trim().length === 0) {
      window.sessionStorage.removeItem(key);
    } else {
      window.sessionStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage quota or private mode restrictions
  }
}

export function FreestyleStudio({
  locale,
  creatorWorkspaceHref,
  showcaseMedia = null,
  recreateItems = [],
}: FreestyleStudioProps) {
  const copy = getFreestyleCopy(locale);
  const numLocale = locale === 'en' ? 'en-US' : 'ko-KR';

  const [signedIn, setSignedIn] = useState(false);
  const [creditPacksOpen, setCreditPacksOpen] = useState(true);
  const [balance, setBalance] = useState<FreestyleCreditBalanceView | null>(null);
  const [hasSavedSelfie, setHasSavedSelfie] = useState(false);
  const [savedPets, setSavedPets] = useState<SavedPetChoice[]>([]);
  const [publishedTemplates, setPublishedTemplates] = useState<PublishedTemplateChoice[]>([]);
  const [sessions, setSessions] = useState<FreestyleSessionSummary[]>([]);
  const [activeSession, setActiveSession] = useState<FreestyleSessionView | null>(null);
  const [draftSettings, setDraftSettings] =
    useState<FreestyleSessionSettings>(DEFAULT_FREESTYLE_SETTINGS);
  const [videoCapabilities, setVideoCapabilities] = useState<VideoModelCapability[]>([
    { id: 'happywan', label: 'HappyWan', personRefAllowed: true },
    { id: 'seedance-2.5', label: 'Seedance 2.5', personRefAllowed: true },
  ]);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);
  const [sessionSearch, setSessionSearch] = useState('');
  const [activeFeedTab, setActiveFeedTab] = useState<'recreate' | 'projects'>('recreate');
  const [openPanel, setOpenPanel] = useState<'model' | 'settings' | null>(null);
  const [recreateContext, setRecreateContext] = useState<RecreateItem | null>(null);
  const [previousDraft, setPreviousDraft] = useState<string | null>(null);
  const [activePreset, setActivePreset] = useState<PublicStudioPresetView | null>(null);
  const [presetMissingFaceHighlight, setPresetMissingFaceHighlight] = useState(false);

  const [composerText, setComposerText] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [uploadingAsset, setUploadingAsset] = useState(false);
  const [maskingAssetId, setMaskingAssetId] = useState<string | null>(null);
  const [quotingCost, setQuotingCost] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [topupBanner, setTopupBanner] = useState<'success' | null>(null);
  const [expiredDraftBanner, setExpiredDraftBanner] = useState(false);

  const [a2uiSurface, setA2uiSurface] = useState<StudioA2UiSurface | null>(null);
  const [a2uiBlockers, setA2uiBlockers] = useState<string[]>([]);
  const [pendingIntent, setPendingIntent] = useState<PendingGenerateIntent | null>(null);

  const [mcpModalOpen, setMcpModalOpen] = useState(false);
  const [topupModalOpen, setTopupModalOpen] = useState(false);
  const [topupInitialPack, setTopupInitialPack] = useState<FreestyleCreditPackId>('pack_3k');
  const [promoteState, setPromoteState] = useState<{
    mode: 'template' | 'blog';
    run: FreestyleRunView;
  } | null>(null);
  const [compareRunId, setCompareRunId] = useState<string | null>(null);
  const [comparePlaying, setComparePlaying] = useState<boolean>(false);
  const compareRefVideoEl = useRef<HTMLVideoElement | null>(null);
  const compareOutVideoEl = useRef<HTMLVideoElement | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const personFileInputRef = useRef<HTMLInputElement | null>(null);
  const petFileInputRef = useRef<HTMLInputElement | null>(null);
  const outfitFileInputRef = useRef<HTMLInputElement | null>(null);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const popoverContainerRef = useRef<HTMLDivElement | null>(null);
  const didInitMountRef = useRef(false);
  // Handlers await and then call each other inside one click, so a guard read from state is read
  // from a stale render. These three hold the answer outside any render (lib/freestyle/session-gate.ts).
  const [sessionGate] = useState(() => createSessionGate<FreestyleSessionView>());
  const setOpenSession = useCallback(
    (next: FreestyleSessionView | null) => {
      sessionGate.set(next);
      setActiveSession(next);
    },
    [sessionGate],
  );
  const requestLockRef = useRef(false);
  const generatingRef = useRef(false);

  const settings = activeSession?.settings ?? draftSettings;
  const videoModelMode = settings.videoModelMode ?? 'auto';
  const autoVideoSelection = useMemo(
    () =>
      pickAutoVideoModel({
        intent: composerText,
        hasReferenceVideo: (activeSession?.assets ?? []).some((a) => a.kind === 'video'),
        durationSeconds: settings.durationSeconds,
      }),
    [activeSession?.assets, composerText, settings.durationSeconds],
  );
  const effectiveVideoModel: FreestyleVideoModelId =
    videoModelMode === 'auto'
      ? autoVideoSelection.modelId
      : settings.selectedVideoModel ?? FREESTYLE_VIDEO_MODEL_ID;
  const activeVideoSpec = freestyleVideoModelSpec(effectiveVideoModel);
  const clampedVideoDuration = Math.max(
    activeVideoSpec.minSeconds,
    Math.min(activeVideoSpec.maxSeconds, settings.durationSeconds),
  );
  const draftKey = studioDraftStorageKey(activeSession?.id);
  const effectiveAskBeforeGenerating = settings.medium === 'video' || settings.askBeforeGenerating;

  const updateComposerDraft = useCallback(
    (nextText: string, overrideKey?: string) => {
      setComposerText(nextText);
      writeStudioDraft(overrideKey ?? draftKey, nextText);
    },
    [draftKey],
  );

  const directReturnPath = activePreset
    ? `/${locale}/direct?preset=${encodeURIComponent(activePreset.slug)}`
    : `/${locale}/direct`;

  const loadBootstrap = useCallback(
    async (opts?: {
      sessionId?: string | null;
      fromRenderId?: string | null;
      presetSlug?: string | null;
    }) => {
      try {
        const sp = new URLSearchParams();
        if (opts?.sessionId) sp.set('project', opts.sessionId);
        if (opts?.fromRenderId) sp.set('fromRender', opts.fromRenderId);
        if (opts?.presetSlug) sp.set('preset', opts.presetSlug);
        const qs = sp.toString() ? `?${sp.toString()}` : '';
        const res = await fetch(`/api/freestyle/bootstrap${qs}`, {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = (await res.json()) as BootstrapResponse;
        if (!data.ok) return;
        setSignedIn(data.signedIn);
        setCreditPacksOpen(data.creditPacksOpen);
        setBalance(data.balance);
        setHasSavedSelfie(data.hasSavedSelfie);
        setSavedPets(data.savedPets ?? []);
        setPublishedTemplates(data.publishedTemplates ?? []);
        setSessions(data.sessions ?? []);
        setOpenSession(data.activeSession ?? null);
        if (data.activeSession?.settings) {
          setDraftSettings(data.activeSession.settings);
        }
        if (data.preset) {
          setActivePreset(data.preset);
          setComposerText(data.preset.promptTemplate);
          setDraftSettings((prev) => ({
            ...prev,
            medium: data.preset!.medium,
            aspect: data.preset!.aspect,
            durationSeconds:
              data.preset!.medium === 'video'
                ? (data.preset!.durationSeconds ?? 10)
                : prev.durationSeconds,
            videoResolution: '480p',
            videoModelMode: data.preset!.medium === 'video' ? 'manual' : prev.videoModelMode,
            selectedVideoModel:
              data.preset!.medium === 'video' &&
              (FREESTYLE_VIDEO_MODEL_IDS as readonly string[]).includes(data.preset!.modelId)
                ? (data.preset!.modelId as FreestyleVideoModelId)
                : prev.selectedVideoModel,
            imageModelMode: data.preset!.medium === 'image' ? 'manual' : prev.imageModelMode,
            selectedImageModel:
              data.preset!.medium === 'image' &&
              (FREESTYLE_IMAGE_MODEL_IDS as readonly string[]).includes(data.preset!.modelId)
                ? (data.preset!.modelId as FreestyleImageModelId)
                : prev.selectedImageModel,
            sourceContext: prev.sourceContext ?? {
              id: `preset:${data.preset!.slug}`,
              source: 'preset',
              title: data.preset!.title,
              authorHandle: null,
              detailHref: null,
              medium: data.preset!.medium,
              aspect: data.preset!.aspect,
              previewUrl: data.preset!.previewVideoUrl ?? data.preset!.previewPosterUrl ?? null,
              previewKind: data.preset!.previewVideoUrl ? 'video' : 'image',
              posterUrl: data.preset!.previewPosterUrl ?? null,
              referenceThumbs: data.preset!.slots
                .filter((s): s is Extract<typeof s, { placeholder: false }> => !s.placeholder && s.kind === 'image')
                .map((s) => s.url)
                .slice(0, 3),
              presetSlug: data.preset!.slug,
              modelLabel: data.preset!.modelLabel,
              durationSeconds: data.preset!.durationSeconds,
            },
          }));
        }
        if (data.models?.videoModels && data.models.videoModels.length > 0) {
          setVideoCapabilities(data.models.videoModels);
        }
        if (data.fromRender?.status === 'expired_draft') {
          setExpiredDraftBanner(true);
        }
        if (data.fromRender?.run && data.fromRender.run.userPrompt) {
          setComposerText((prev) => prev || data.fromRender!.run!.userPrompt);
        }
      } catch {
        // Ignore transient network errors on initial hydration
      }
    },
    [setOpenSession],
  );

  /**
   * Re-reads ONE project after a change to it (an upload, a generation, a pick). The bootstrap also
   * re-reads the balance, the saved selfie and pets, the published templates and the whole project
   * list - about ten more queries that none of those actions change - so it stays for first paint
   * and for switching projects.
   */
  const reloadSession = useCallback(
    async (sessionId: string) => {
      try {
        const res = await fetch(`/api/freestyle/sessions/${sessionId}`, {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = (await res.json()) as { ok?: boolean; session?: FreestyleSessionView };
        const session = data.session;
        if (!data.ok || !session) return;
        setSessions((prev) =>
          (prev.some((s) => s.id === session.id)
            ? prev.map((s) => (s.id === session.id ? sessionSummaryOf(session) : s))
            : [sessionSummaryOf(session), ...prev]
          ).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
        );
        // A late answer for a project the user has since left (including switching to a preset/recreate
        // draft where open === null) must not pull them back into it.
        const open = sessionGate.peek();
        if (open?.id !== session.id) return;
        setOpenSession(session);
        setDraftSettings(session.settings);
      } catch {
        // Transient network error: what is on screen stays.
      }
    },
    [sessionGate, setOpenSession],
  );

  useEffect(() => {
    if (didInitMountRef.current) return;
    didInitMountRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const sid = params.get('project') ?? params.get('session');
    const fromRenderId = params.get('fromRender');
    const recreateParam = params.get('recreate');
    const presetSlug = params.get('preset')?.trim() || null;
    const promptParam = params.get('prompt')?.trim() || null;
    if (params.get('topup') === 'success') {
      setTopupBanner('success');
      window.history.replaceState(null, '', window.location.pathname);
    }
    if (promptParam) {
      setComposerText(promptParam);
    } else if (!fromRenderId && !recreateParam && !presetSlug) {
      const saved = readStudioDraft(studioDraftStorageKey(sid));
      if (saved) setComposerText(saved);
    }
    if (recreateParam) {
      const matched = recreateItems.find(
        (item) =>
          item.templateSlug === recreateParam ||
          item.id === recreateParam ||
          item.detailHref.endsWith(`/${recreateParam}`),
      );
      if (matched) {
        const normalizedAspect = matched.aspect === '4:5' ? '3:4' : matched.aspect;
        const validAspect = (FREESTYLE_ASPECTS as readonly string[]).includes(normalizedAspect)
          ? (normalizedAspect as (typeof FREESTYLE_ASPECTS)[number])
          : DEFAULT_FREESTYLE_SETTINGS.aspect;
        const srcCtx = sourceContextFromRecreateItem(matched);
        setRecreateContext(matched);
        setComposerText(matched.safeDirectionHint);
        writeStudioDraft(studioDraftStorageKey(sid), matched.safeDirectionHint);
        setDraftSettings((prev) => ({
          ...prev,
          medium: matched.medium,
          aspect: validAspect,
          sourceContext: srcCtx,
          ...(matched.medium === 'video' ? { videoResolution: '480p' } : {}),
          ...(matched.durationSeconds ? { durationSeconds: matched.durationSeconds } : {}),
          ...(matched.medium === 'video' &&
          matched.modelHint &&
          (FREESTYLE_VIDEO_MODEL_IDS as readonly string[]).includes(matched.modelHint)
            ? {
                videoModelMode: 'manual' as const,
                selectedVideoModel: matched.modelHint as FreestyleVideoModelId,
              }
            : {}),
        }));
        setStatusNotice(
          locale === 'ko'
            ? `"${matched.title}" 기준 작품이 연결되었습니다. 내 얼굴이나 요청 사항을 더해 생성 요청하기를 눌러 주세요.`
            : `Linked "${matched.title}" as your reference work. Add your face photo or notes and click Request generation.`,
        );
        if (matched.presetSlug && !presetSlug) {
          void loadBootstrap({ sessionId: sid, fromRenderId, presetSlug: matched.presetSlug });
          return;
        }
      }
    }
    void loadBootstrap({ sessionId: sid, fromRenderId, presetSlug });
  }, [loadBootstrap, locale, recreateItems]);

  useEffect(() => {
    if (!openPanel && !mobileRailOpen && !mcpModalOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      if (mcpModalOpen) {
        setMcpModalOpen(false);
        return;
      }
      if (mobileRailOpen) {
        setMobileRailOpen(false);
        return;
      }
      if (openPanel) {
        setOpenPanel(null);
      }
    }
    function handlePointerDown(e: PointerEvent) {
      if (
        openPanel &&
        popoverContainerRef.current &&
        !popoverContainerRef.current.contains(e.target as Node)
      ) {
        setOpenPanel(null);
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [openPanel, mobileRailOpen, mcpModalOpen]);

  // Poll queued/running jobs: one round at a time (lib/freestyle/observe-runs.ts), re-armed only when
  // the set of unfinished runs changes rather than on every state change of the session.
  const activeSessionId = activeSession?.id ?? null;
  const pendingRunKey = (activeSession?.runs ?? [])
    .filter((r) => r.status === 'queued' || r.status === 'running')
    .map((r) => r.id)
    .join(',');
  useEffect(() => {
    if (!activeSessionId || !pendingRunKey) return;
    return observeFreestyleRuns(
      {
        poll: async (runId, signal) => {
          const res = await fetch(`/api/freestyle/runs/${runId}/poll`, {
            method: 'POST',
            credentials: 'same-origin',
            signal,
          });
          return res.ok ? ((await res.json()) as RunPollAnswer) : null;
        },
        setTimeout: (callback, ms) => window.setTimeout(callback, ms),
        clearTimeout: (timer) => window.clearTimeout(timer),
      },
      pendingRunKey.split(','),
      ({ runs, balance: latestBalance }) => {
        setActiveSession((prev) => {
          if (!prev || prev.id !== activeSessionId) return prev;
          const merged = mergePolledRuns(prev.runs, runs);
          return merged === prev.runs ? prev : { ...prev, runs: [...merged] };
        });
        if (latestBalance) setBalance(latestBalance);
      },
    );
  }, [activeSessionId, pendingRunKey]);

  const ensureSession = useCallback(
    async (opts?: { initialTitle?: string }): Promise<FreestyleSessionView | null> => {
      const existing = sessionGate.peek();
      if (existing) return existing;
      const created: { id: string | null } = { id: null };
      const resolved = await sessionGate.ensure(async () => {
        const sourceCtx =
          draftSettings.sourceContext ??
          (recreateContext ? sourceContextFromRecreateItem(recreateContext) : null);
        const settingsToPersist: FreestyleSessionSettings = {
          ...draftSettings,
          ...(sourceCtx ? { sourceContext: sourceCtx } : {}),
        };
        const res = activePreset
          ? await fetch('/api/freestyle/sessions/from-preset', {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                preset: activePreset.slug,
                locale,
                ...(sourceCtx ? { sourceContext: sourceCtx } : {}),
              }),
            })
          : await fetch('/api/freestyle/sessions', {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                locale,
                ...(opts?.initialTitle ? { title: opts.initialTitle } : {}),
                settings: settingsToPersist,
              }),
            });
        if (res.status === 401) {
          window.location.assign(`/auth/signin?next=${encodeURIComponent(directReturnPath)}`);
          return null;
        }
        const data = (await res.json()) as {
          ok?: boolean;
          session?: FreestyleSessionView;
          code?: string;
        };
        if (!res.ok || !data.ok || !data.session) {
          setErrorBanner(copy.errors[data.code ?? 'unavailable'] ?? copy.errors.unavailable ?? '');
          return null;
        }
        created.id = data.session.id;
        return data.session;
      });
      if (resolved && created.id === resolved.id) {
        setActiveSession(resolved);
        setDraftSettings(resolved.settings);
        setSessions((prev) => [
          sessionSummaryOf(resolved),
          ...prev.filter((s) => s.id !== resolved.id),
        ]);
      }
      return resolved;
    },
    [activePreset, copy.errors, directReturnPath, draftSettings, locale, recreateContext, sessionGate],
  );

  async function patchSettings(patch: Partial<FreestyleSessionSettings>) {
    const next = { ...settings, ...patch };
    setDraftSettings(next);
    setA2uiSurface(null);
    setPendingIntent(null);
    if (!activeSession) return;
    setActiveSession((prev) => (prev ? { ...prev, settings: next } : prev));
    await fetch(`/api/freestyle/sessions/${activeSession.id}`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settings: patch }),
    }).catch(() => undefined);
  }

  async function createNewSession() {
    setErrorBanner(null);
    setStatusNotice(null);
    setExpiredDraftBanner(false);
    setA2uiSurface(null);
    setPendingIntent(null);
    setRecreateContext(null);
    setPreviousDraft(null);
    setOpenPanel(null);
    if (!signedIn) {
      setOpenSession(null);
      updateComposerDraft('', studioDraftStorageKey(null));
      return;
    }
    const res = await fetch('/api/freestyle/sessions', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locale, settings: DEFAULT_FREESTYLE_SETTINGS }),
    });
    const data = (await res.json()) as { ok?: boolean; session?: FreestyleSessionView };
    if (res.ok && data.ok && data.session) {
      setOpenSession(data.session);
      setDraftSettings(data.session.settings);
      updateComposerDraft('', studioDraftStorageKey(data.session.id));
      const created = data.session;
      setSessions((prev) => [sessionSummaryOf(created), ...prev.filter((s) => s.id !== created.id)]);
    }
  }

  async function selectSession(id: string) {
    writeStudioDraft(draftKey, composerText);
    setErrorBanner(null);
    setStatusNotice(null);
    setExpiredDraftBanner(false);
    setA2uiSurface(null);
    setPendingIntent(null);
    setRecreateContext(null);
    setPreviousDraft(null);
    setOpenPanel(null);
    setMobileRailOpen(false);
    setComposerText(readStudioDraft(studioDraftStorageKey(id)) ?? '');
    await loadBootstrap({ sessionId: id });
  }

  async function handleFileUpload(
    fileList: FileList | null,
    opts?: { role?: FreestyleAssetRole; slotIndex?: number; autoMaskFashion?: boolean },
  ) {
    if (!fileList || fileList.length === 0) return;
    if (!signedIn) {
      window.location.assign(`/auth/signin?next=${encodeURIComponent(directReturnPath)}`);
      return;
    }
    setUploadingAsset(true);
    setErrorBanner(null);
    setStatusNotice(null);
    try {
      const session = await ensureSession();
      if (!session) return;

      for (const file of Array.from(fileList).slice(0, 6)) {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('locale', locale);
        if (opts?.role) fd.append('role', opts.role);
        if (typeof opts?.slotIndex === 'number') fd.append('slotIndex', String(opts.slotIndex));
        if (opts?.autoMaskFashion) fd.append('autoMaskFashion', 'true');
        const res = await fetch(`/api/freestyle/sessions/${session.id}/assets`, {
          method: 'POST',
          credentials: 'same-origin',
          body: fd,
        });
        const data = (await res.json()) as { ok?: boolean; code?: string };
        if (!res.ok || !data.ok) {
          setErrorBanner(copy.errors[data.code ?? 'bad_file'] ?? copy.errors.unavailable ?? '');
          break;
        }
      }
      if (opts?.role === 'person' || opts?.slotIndex === 1) {
        setPresetMissingFaceHighlight(false);
      }
      await reloadSession(session.id);
    } finally {
      setUploadingAsset(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (personFileInputRef.current) personFileInputRef.current.value = '';
      if (petFileInputRef.current) petFileInputRef.current.value = '';
      if (outfitFileInputRef.current) outfitFileInputRef.current.value = '';
    }
  }

  async function handleAttachSavedPet(petId: string) {
    if (!signedIn) {
      window.location.assign(`/auth/signin?next=${encodeURIComponent(directReturnPath)}`);
      return;
    }
    setUploadingAsset(true);
    setErrorBanner(null);
    setStatusNotice(null);
    try {
      const session = await ensureSession();
      if (!session) return;
      const res = await fetch(`/api/freestyle/sessions/${session.id}/assets`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ savedPetId: petId }),
      });
      const data = (await res.json()) as { ok?: boolean; code?: string };
      if (!res.ok || !data.ok) {
        setErrorBanner(copy.errors[data.code ?? 'unavailable'] ?? copy.errors.unavailable ?? '');
        return;
      }
      await reloadSession(session.id);
    } finally {
      setUploadingAsset(false);
    }
  }

  async function handleAttachSavedSelfie() {
    if (!signedIn) {
      window.location.assign(`/auth/signin?next=${encodeURIComponent(directReturnPath)}`);
      return;
    }
    setUploadingAsset(true);
    setErrorBanner(null);
    setStatusNotice(null);
    try {
      const session = await ensureSession();
      if (!session) return;
      const res = await fetch(`/api/freestyle/sessions/${session.id}/assets`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ useSavedSelfie: true, slotIndex: 1 }),
      });
      const data = (await res.json()) as { ok?: boolean; code?: string };
      if (!res.ok || !data.ok) {
        if (data.code === 'selfie_missing') {
          setStatusNotice(copy.attachSelfieMissing);
        } else {
          setErrorBanner(copy.errors[data.code ?? 'unavailable'] ?? copy.errors.unavailable ?? '');
        }
        return;
      }
      setPresetMissingFaceHighlight(false);
      setStatusNotice(copy.attachSelfieAdded);
      await reloadSession(session.id);
    } finally {
      setUploadingAsset(false);
    }
  }

  async function handleUpdateAsset(
    assetId: string,
    patch: { role?: FreestyleAssetRole; rightsConfirmed?: boolean },
  ) {
    if (!activeSession) return;
    const res = await fetch(`/api/freestyle/sessions/${activeSession.id}/assets`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assetId, ...patch }),
    });
    const data = (await res.json()) as { ok?: boolean };
    if (res.ok && data.ok) {
      await reloadSession(activeSession.id);
    }
  }

  async function handleFashionMaskConfirm(
    assetId: string,
    action: 'mask' | 'confirm_garment_only',
  ) {
    if (!activeSession) return;
    setMaskingAssetId(assetId);
    setErrorBanner(null);
    try {
      const res = await fetch(`/api/freestyle/sessions/${activeSession.id}/assets`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assetId, fashionMaskAction: action }),
      });
      const data = (await res.json()) as { ok?: boolean; code?: string };
      if (!res.ok || !data.ok) {
        setErrorBanner(copy.errors[data.code ?? 'unavailable'] ?? copy.errors.unavailable ?? '');
        return;
      }
      await reloadSession(activeSession.id);
      if (a2uiSurface && pendingIntent) {
        void openConfirmationSurface(pendingIntent);
      }
    } finally {
      setMaskingAssetId(null);
    }
  }

  async function handleDeleteAsset(assetId: string) {
    if (!activeSession) return;
    const res = await fetch(
      `/api/freestyle/sessions/${activeSession.id}/assets?assetId=${encodeURIComponent(assetId)}`,
      { method: 'DELETE', credentials: 'same-origin' },
    );
    if (res.ok) {
      await reloadSession(activeSession.id);
    }
  }

  async function sendDirectorTurn(
    messageText: string,
    opts?: { clearDraft?: boolean; autoProceedIfReady?: boolean },
  ): Promise<{ session: FreestyleSessionView; plan: FreestyleDirectorPlan } | null> {
    const text = messageText.trim();
    if (!text || sendingChat) return null;
    if (text.length > FREESTYLE_LIMITS.chatMessageMaxChars) {
      setStatusNotice(copy.longPromptNotice);
      return null;
    }
    if (!signedIn) {
      window.location.assign(`/auth/signin?next=${encodeURIComponent(directReturnPath)}`);
      return null;
    }
    setSendingChat(true);
    setErrorBanner(null);
    setStatusNotice(null);
    try {
      const initialTitle = deriveClientProjectTitle({
        message: text,
        sourceTitle: effectiveSourceContext?.title ?? null,
        presetTitle: activePreset?.title ?? null,
        medium: settings.medium,
        locale,
      });
      const session = await ensureSession({ initialTitle });
      if (!session) return null;
      const res = await fetch(`/api/freestyle/sessions/${session.id}/chat`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          locale,
          settings: {
            ...draftSettings,
            ...(effectiveSourceContext ? { sourceContext: effectiveSourceContext } : {}),
          },
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        code?: string;
        plan?: FreestyleDirectorPlan;
        session?: FreestyleSessionView;
      };
      if (!res.ok || !data.ok || !data.session || !data.plan) {
        setErrorBanner(copy.errors[data.code ?? 'unavailable'] ?? copy.errors.unavailable ?? '');
        return null;
      }
      if (opts?.clearDraft !== false) {
        updateComposerDraft('', studioDraftStorageKey(session.id));
        writeStudioDraft(studioDraftStorageKey(null), '');
        setPreviousDraft(null);
      }
      setSessions((prev) => [
        sessionSummaryOf(data.session!),
        ...prev.filter((s) => s.id !== data.session!.id),
      ]);
      if (sessionGate.peek()?.id !== data.session.id) return null;
      setOpenSession(data.session);
      setDraftSettings(data.session.settings);
      if (opts?.autoProceedIfReady && data.plan.readyToGenerate && !data.plan.clarification?.needed) {
        const nextMedium = data.plan.recommendedMedium ?? settings.medium;
        const intent: PendingGenerateIntent =
          nextMedium === 'video'
            ? {
                medium: 'video',
                mode: 'video',
                videoModelId: effectiveVideoModel,
                prompt: data.plan.compiledVideoPrompt,
                videoMode:
                  data.plan.recommendedVideoMode === 'blueprint'
                    ? 'blueprint'
                    : data.plan.recommendedVideoMode === 'direct_reference'
                      ? 'direct_reference'
                      : settings.videoMode,
              }
            : {
                medium: 'image',
                mode: settings.compareTwo ? 'compare_two' : 'single',
                modelId: data.plan.recommendedImageModel,
                prompt: data.plan.compiledImagePrompts.primary,
              };
        await executeGeneration(intent, false);
      }
      return { session: data.session, plan: data.plan };
    } finally {
      setSendingChat(false);
    }
  }

  async function handleSendChat() {
    await sendDirectorTurn(composerText, { clearDraft: true, autoProceedIfReady: false });
  }

  async function handleRequestGeneration() {
    if (!signedIn) {
      window.location.assign(`/auth/signin?next=${encodeURIComponent(directReturnPath)}`);
      return;
    }
    if (generating || quotingCost || sendingChat || requestLockRef.current) return;
    // Set before the first await: a second click lands while the project is still being created,
    // when no busy state has been rendered yet.
    requestLockRef.current = true;
    try {
      await requestGeneration();
    } finally {
      requestLockRef.current = false;
    }
  }

  async function requestGeneration() {
    const trimmed = composerText.trim();
    const initialTitle = deriveClientProjectTitle({
      message: trimmed,
      sourceTitle: effectiveSourceContext?.title ?? null,
      presetTitle: activePreset?.title ?? null,
      medium: settings.medium,
      locale,
    });

    const session = await ensureSession({ initialTitle });
    if (!session) return;

    const currentAssets = session.assets ?? assets;
    const hasPersonNow = currentAssets.some((a) => a.role === 'person');
    const hasOutfitNow = currentAssets.some((a) => a.role === 'outfit');
    const hasUncertainOutfitNow = currentAssets.some(
      (a) => a.role === 'outfit' && a.fashionMask?.status === 'uncertain',
    );
    const hasPetNow = currentAssets.some(
      (a) => a.kind === 'image' && (Boolean(a.petProfile) || /pet|dog|cat|강아지|고양이|반려/i.test(a.filename)),
    );

    // Full preset loaded (>4,000 char prompt or preset with @image1 requirement)
    if (activePreset?.requiresPersonSlot && !hasPersonNow) {
      setPresetMissingFaceHighlight(true);
      await sendDirectorTurn(
        locale === 'ko'
          ? `"${activePreset.title}" 프리셋을 내 얼굴로 만들고 싶어요.`
          : `I want to create "${activePreset.title}" with my face.`,
        { clearDraft: false, autoProceedIfReady: false },
      );
      return;
    }

    const needsClarificationCheck =
      trimmed.length > 0 &&
      trimmed.length <= FREESTYLE_LIMITS.chatMessageMaxChars &&
      (CLIENT_INQUIRY_RE.test(trimmed) ||
        (CLIENT_PERSON_RE.test(trimmed) && !hasPersonNow) ||
        (Boolean(effectiveSourceContext) && !hasPersonNow && !activePreset) ||
        (CLIENT_PET_RE.test(trimmed) && !hasPetNow) ||
        (CLIENT_OUTFIT_RE.test(trimmed) && !hasOutfitNow) ||
        hasUncertainOutfitNow ||
        CLIENT_ORDER_RE.test(trimmed));

    if (needsClarificationCheck) {
      await sendDirectorTurn(trimmed, { clearDraft: true, autoProceedIfReady: true });
      return;
    }

    const intent: PendingGenerateIntent =
      settings.medium === 'video'
        ? {
            medium: 'video',
            mode: 'video',
            videoModelId: effectiveVideoModel,
            prompt: trimmed || activePreset?.promptTemplate || undefined,
          }
        : {
            medium: 'image',
            mode: settings.compareTwo ? 'compare_two' : 'single',
            prompt: trimmed || activePreset?.promptTemplate || undefined,
          };

    await executeGeneration(intent, false);
  }

  const assets = useMemo(() => activeSession?.assets ?? [], [activeSession]);
  const videoAssets = useMemo(() => assets.filter((a) => a.kind === 'video'), [assets]);
  const imageAssets = useMemo(() => assets.filter((a) => a.kind === 'image'), [assets]);
  const hasVideo = videoAssets.length > 0;
  const hasPersonAsset = useMemo(() => assets.some((a) => a.role === 'person'), [assets]);
  const hasConfirmedVideoRights = videoAssets.every((v) => v.rightsConfirmed);

  const selectedVideoCapability = useMemo(
    () => videoCapabilities.find((v) => v.id === effectiveVideoModel),
    [effectiveVideoModel, videoCapabilities],
  );
  const happywanPersonGated =
    settings.medium === 'video' &&
    effectiveVideoModel === 'happywan' &&
    hasPersonAsset &&
    selectedVideoCapability?.personRefAllowed === false;

  async function openConfirmationSurface(intent: PendingGenerateIntent) {
    if (!signedIn) {
      window.location.assign(`/auth/signin?next=${encodeURIComponent(directReturnPath)}`);
      return;
    }
    if (activePreset?.requiresPersonSlot && !hasPersonAsset) {
      setPresetMissingFaceHighlight(true);
      setErrorBanner(
        locale === 'ko'
          ? '이 프리셋은 내 얼굴 사진(@image1) 1장을 넣어야 시작됩니다. 위 슬롯에 사진을 올리거나 저장된 내 셀카를 선택해 주세요.'
          : 'Add 1 photo of yourself (@image1) in the slot above or pick your saved selfie before generating.',
      );
      return;
    }
    setQuotingCost(true);
    setErrorBanner(null);
    try {
      const session = await ensureSession();
      if (!session) return;
      const res = await fetch(`/api/freestyle/sessions/${session.id}/quote`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          medium: intent.medium,
          mode: intent.mode,
          sourceRunId: intent.sourceRunId,
          assetIds: session.assets.map((a) => a.id),
          aspect: settings.aspect,
          imageResolution: settings.imageResolution,
          videoResolution: intent.videoResolution ?? settings.videoResolution,
          durationSeconds: settings.durationSeconds,
          videoMode: intent.videoMode ?? settings.videoMode,
          modelId:
            intent.modelId && intent.medium === 'image'
              ? (intent.modelId as FreestyleImageModelId)
              : settings.imageModelMode === 'manual'
                ? settings.selectedImageModel
                : undefined,
          videoModelId: intent.videoModelId ?? effectiveVideoModel,
          note: intent.prompt ?? composerText.trim(),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        code?: string;
        surface?: StudioA2UiSurface;
        blockers?: string[];
      };
      if (!res.ok || !data.ok || !data.surface) {
        setErrorBanner(copy.errors[data.code ?? 'unavailable'] ?? copy.errors.unavailable ?? '');
        return;
      }
      setPendingIntent(intent);
      setA2uiSurface(data.surface);
      setA2uiBlockers(data.blockers ?? []);
    } finally {
      setQuotingCost(false);
    }
  }

  async function executeGeneration(
    opts: PendingGenerateIntent,
    confirmedByUser: boolean,
    quotedCredits?: number,
  ) {
    if (!signedIn) {
      window.location.assign(`/auth/signin?next=${encodeURIComponent(directReturnPath)}`);
      return;
    }
    if (activePreset?.requiresPersonSlot && !hasPersonAsset) {
      setPresetMissingFaceHighlight(true);
      setErrorBanner(
        locale === 'ko'
          ? '이 프리셋은 내 얼굴 사진(@image1) 1장을 넣어야 시작됩니다. 위 슬롯에 사진을 올리거나 저장된 내 셀카를 선택해 주세요.'
          : 'Add 1 photo of yourself (@image1) in the slot above or pick your saved selfie before generating.',
      );
      return;
    }
    if (generating || generatingRef.current) return;

    const mustConfirm =
      opts.medium === 'video' || opts.mode === 'finalize' || effectiveAskBeforeGenerating;
    if (mustConfirm && !confirmedByUser) {
      await openConfirmationSurface(opts);
      return;
    }

    generatingRef.current = true;
    setGenerating(true);
    setErrorBanner(null);
    setStatusNotice(null);
    try {
      const session = await ensureSession();
      if (!session) return;
      const res = await fetch(`/api/freestyle/sessions/${session.id}/generate`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          medium: opts.medium,
          mode: opts.mode,
          prompt: opts.prompt ?? (composerText.trim() || undefined),
          secondaryPrompt: opts.secondaryPrompt,
          modelId:
            opts.modelId ??
            (settings.imageModelMode === 'manual' ? settings.selectedImageModel : undefined),
          secondaryModelId: opts.secondaryModelId,
          videoModelId: opts.videoModelId ?? effectiveVideoModel,
          aspect: settings.aspect,
          imageResolution: settings.imageResolution,
          videoResolution: opts.videoResolution ?? settings.videoResolution,
          durationSeconds: settings.durationSeconds,
          videoMode: opts.videoMode ?? settings.videoMode,
          assetIds: session.assets.map((a) => a.id),
          sourceRunId: opts.sourceRunId,
          rightsConfirmed: hasConfirmedVideoRights,
          costConfirmed: confirmedByUser,
          ...(typeof quotedCredits === 'number' ? { quotedCredits } : {}),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        code?: string;
        balance?: FreestyleCreditBalanceView;
      };
      if (!res.ok || !data.ok) {
        if (data.code === 'insufficient_credits') {
          setErrorBanner(copy.errors.insufficient_credits ?? '');
          setTopupModalOpen(true);
        } else {
          setErrorBanner(copy.errors[data.code ?? 'unavailable'] ?? copy.errors.unavailable ?? '');
        }
        return;
      }
      setA2uiSurface(null);
      setPendingIntent(null);
      updateComposerDraft('', studioDraftStorageKey(session.id));
      writeStudioDraft(studioDraftStorageKey(null), '');
      setPreviousDraft(null);
      if (data.balance) setBalance(data.balance);
      await reloadSession(session.id);
    } finally {
      generatingRef.current = false;
      setGenerating(false);
    }
  }

  async function handleSelectWinner(runId: string) {
    if (!activeSession) return;
    const res = await fetch(`/api/freestyle/runs/${runId}/poll`, {
      method: 'PATCH',
      credentials: 'same-origin',
    });
    if (res.ok) {
      await reloadSession(activeSession.id);
    }
  }

  async function handleRefineRun(run: FreestyleRunView) {
    setErrorBanner(null);
    setA2uiSurface(null);
    if (run.medium === 'image' && activeSession) {
      const res = await fetch(`/api/freestyle/sessions/${activeSession.id}/assets`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromRunId: run.id, role: 'reference' }),
      });
      if (res.ok) {
        await reloadSession(activeSession.id);
      }
    } else if (run.draftExpired) {
      setExpiredDraftBanner(true);
    }
    const normalizedAspect = run.aspect === '4:5' ? '3:4' : run.aspect;
    const validAspect = (FREESTYLE_ASPECTS as readonly string[]).includes(normalizedAspect)
      ? (normalizedAspect as (typeof FREESTYLE_ASPECTS)[number])
      : settings.aspect;
    await patchSettings({
      medium: run.medium,
      aspect: validAspect,
      ...(run.medium === 'video' ? { videoResolution: '480p' } : {}),
    });
    setStatusNotice(copy.v2RefiningNotice);
    updateComposerDraft(composerText || run.userPrompt);
    composerInputRef.current?.focus({ preventScroll: true });
    composerInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function handleUseImageForVideo(runId: string) {
    if (!activeSession) return;
    setErrorBanner(null);
    const res = await fetch(`/api/freestyle/sessions/${activeSession.id}/assets`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fromRunId: runId, role: 'reference' }),
    });
    const data = (await res.json()) as { ok?: boolean; code?: string };
    if (!res.ok || !data.ok) {
      setErrorBanner(copy.errors[data.code ?? 'unavailable'] ?? copy.errors.unavailable ?? '');
      return;
    }
    await patchSettings({ medium: 'video', videoResolution: '480p' });
    updateComposerDraft(
      composerText.trim()
        ? composerText
        : locale === 'ko'
          ? '첨부한 이미지를 시작 장면으로 5초 480p 초안 영상을 만들어줘.'
          : 'Animate the attached image into a 5-second 480p draft video.',
    );
    await reloadSession(activeSession.id);
  }

  function handleRecreateItem(item: RecreateItem) {
    setErrorBanner(null);
    setA2uiSurface(null);
    setPendingIntent(null);
    const trimmed = composerText.trim();
    if (trimmed && trimmed !== item.safeDirectionHint.trim()) {
      setPreviousDraft(composerText);
    } else if (!trimmed) {
      setPreviousDraft(null);
    }

    // Start a fresh draft context if the current session already has messages or runs.
    if (activeSession && (activeSession.messages.length > 0 || activeSession.runs.length > 0)) {
      setOpenSession(null);
      setActivePreset(null);
    }

    const srcCtx = sourceContextFromRecreateItem(item);
    setRecreateContext(item);
    setStatusNotice(
      locale === 'ko'
        ? `"${item.title}" 기준 작품이 연결되었습니다. 내 얼굴이나 요청 사항을 더해 생성 요청하기를 눌러 주세요.`
        : `Linked "${item.title}" as your reference work. Add your face photo or notes and click Request generation.`,
    );
    updateComposerDraft(item.safeDirectionHint);
    const normalizedAspect = item.aspect === '4:5' ? '3:4' : item.aspect;
    const validAspect = (FREESTYLE_ASPECTS as readonly string[]).includes(normalizedAspect)
      ? (normalizedAspect as (typeof FREESTYLE_ASPECTS)[number])
      : settings.aspect;
    const patch: Partial<FreestyleSessionSettings> = {
      medium: item.medium,
      aspect: validAspect,
      sourceContext: srcCtx,
      ...(item.medium === 'video' ? { videoResolution: '480p' } : {}),
      ...(item.durationSeconds ? { durationSeconds: item.durationSeconds } : {}),
      ...(item.medium === 'video' &&
      item.modelHint &&
      (FREESTYLE_VIDEO_MODEL_IDS as readonly string[]).includes(item.modelHint)
        ? {
            videoModelMode: 'manual' as const,
            selectedVideoModel: item.modelHint as FreestyleVideoModelId,
          }
        : {}),
    };
    if (activeSession && activeSession.messages.length === 0 && activeSession.runs.length === 0) {
      void patchSettings(patch);
    } else {
      setDraftSettings((prev) => ({ ...prev, ...patch }));
    }

    if (item.presetSlug) {
      void loadBootstrap({ presetSlug: item.presetSlug });
    } else {
      setActivePreset(null);
    }

    composerInputRef.current?.focus({ preventScroll: true });
    composerInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  const autoSelection = useMemo(
    () =>
      pickAutoImageModels({
        intent: composerText,
        hasPerson: hasPersonAsset,
        referenceCount: imageAssets.length,
      }),
    [composerText, hasPersonAsset, imageAssets.length],
  );

  const liveQuotes = useMemo(() => {
    const primary =
      settings.imageModelMode === 'auto' ? autoSelection.primary : settings.selectedImageModel;
    const secondary =
      settings.imageModelMode === 'auto'
        ? autoSelection.secondary
        : secondaryImageModelFor(primary);
    const singleImage = quoteFreestyleImageCredits({
      modelId: primary,
      resolution: settings.imageResolution,
      references: imageAssets.length,
      aspect: settings.aspect,
    });
    const compare = quoteFreestyleCompareCredits(
      {
        modelId: primary,
        resolution: settings.imageResolution,
        references: imageAssets.length,
        aspect: settings.aspect,
      },
      {
        modelId: secondary,
        resolution: settings.imageResolution,
        references: imageAssets.length,
        aspect: settings.aspect,
      },
    ).totalCredits;
    const refSec = videoAssets[0]?.durationSeconds ?? settings.durationSeconds;
    const videoModeForQuote = hasVideo
      ? settings.videoMode === 'blueprint'
        ? 'blueprint'
        : 'direct_reference'
      : 'text_to_video';
    const videoSelected =
      effectiveVideoModel === 'happywan'
        ? quoteFreestyleHappyWanCredits({
            resolution: settings.videoResolution,
            seconds: settings.durationSeconds,
            referenceVideoSeconds: hasVideo && settings.videoMode !== 'blueprint' ? refSec : undefined,
          })
        : quoteFreestyleVideoCredits({
            resolution: settings.videoResolution,
            seconds: settings.durationSeconds,
            videoMode: videoModeForQuote,
            referenceVideoSeconds: refSec,
          });
    return { singleImage, compare, videoSelected };
  }, [autoSelection, effectiveVideoModel, hasVideo, imageAssets.length, settings, videoAssets]);

  const activeQuoteCredits =
    settings.medium === 'video'
      ? liveQuotes.videoSelected
      : settings.compareTwo
        ? liveQuotes.compare
        : liveQuotes.singleImage;

  const filteredSessions = useMemo(() => {
    const q = sessionSearch.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((s) => (s.title || copy.sessionUntitled).toLowerCase().includes(q));
  }, [copy.sessionUntitled, sessionSearch, sessions]);

  const runGroups = useMemo(() => {
    const runs = activeSession?.runs ?? [];
    const groups: Array<{ key: string; batchId: string | null; runs: FreestyleRunView[] }> = [];
    const seenBatch = new Map<string, number>();
    for (const run of runs) {
      if (run.batchId) {
        const idx = seenBatch.get(run.batchId);
        if (idx !== undefined) {
          groups[idx]!.runs.push(run);
          continue;
        }
        seenBatch.set(run.batchId, groups.length);
        groups.push({ key: run.batchId, batchId: run.batchId, runs: [run] });
      } else {
        groups.push({ key: run.id, batchId: null, runs: [run] });
      }
    }
    return groups;
  }, [activeSession?.runs]);

  const hasThreadActivity = Boolean(
    activeSession && (activeSession.messages.length > 0 || activeSession.runs.length > 0),
  );
  const effectiveSourceContext: FreestyleSourceContext | null =
    activeSession?.settings.sourceContext ??
    draftSettings.sourceContext ??
    (recreateContext ? sourceContextFromRecreateItem(recreateContext) : null);

  const railContent = (
    <div className="flex h-full flex-col justify-between gap-4 p-4">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold tracking-tight text-[#EFEFF1]">
            {copy.brandLabel}
          </span>
          <button
            type="button"
            onClick={() => void createNewSession()}
            className="inline-flex min-h-8 items-center rounded-full border border-white/[0.14] bg-[#17171C] px-3 text-xs font-semibold text-[#EFEFF1] transition-colors duration-[160ms] hover:border-white/[0.28]"
          >
            + {copy.sessionNew}
          </button>
        </div>

        <input
          type="search"
          value={sessionSearch}
          onChange={(e) => setSessionSearch(e.target.value)}
          placeholder={copy.sidebarSearchPlaceholder}
          aria-label={copy.sidebarSearchPlaceholder}
          className="w-full rounded-[12px] border border-white/[0.08] bg-[#17171C] px-3 py-2 text-xs text-[#EFEFF1] placeholder:text-[#EFEFF1]/45 focus:border-white/[0.25] focus:outline-none"
        />

        <div className="space-y-1">
          <p className="px-1 text-[11px] font-medium text-[#EFEFF1]/50">{copy.sessionListLabel}</p>
          {filteredSessions.length === 0 ? (
            <p className="px-2 py-3 text-xs text-[#EFEFF1]/45">{copy.sidebarEmptySearch}</p>
          ) : (
            <ul className="max-h-[420px] space-y-1 overflow-y-auto pr-0.5">
              {filteredSessions.map((sess) => {
                const isActive = activeSession?.id === sess.id;
                return (
                  <li key={sess.id}>
                    <button
                      type="button"
                      onClick={() => void selectSession(sess.id)}
                      className={[
                        'flex w-full items-center gap-2.5 rounded-[12px] px-2.5 py-2 text-left text-xs transition-colors duration-[160ms]',
                        isActive
                          ? 'bg-white/[0.08] text-[#EFEFF1] ring-1 ring-white/[0.22]'
                          : 'text-[#EFEFF1]/70 hover:bg-white/[0.04] hover:text-[#EFEFF1]',
                      ].join(' ')}
                    >
                      {sess.lastThumbnailUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element -- owned run preview
                        <img
                          src={sess.lastThumbnailUrl}
                          alt=""
                          className="h-7 w-7 shrink-0 rounded-[6px] object-cover"
                        />
                      ) : (
                        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] border border-white/[0.08] bg-[#17171C] text-[10px] font-semibold text-[#EFEFF1]/60">
                          {sess.runCount > 0 ? sess.runCount : '·'}
                        </span>
                      )}
                      <span className="min-w-0 flex-1 truncate font-medium">
                        {sess.title || copy.sessionUntitled}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      <div className="border-t border-white/[0.08] pt-3">
        <button
          type="button"
          data-freestyle-mcp-open
          onClick={() => setMcpModalOpen(true)}
          className="flex w-full items-center justify-between rounded-[12px] border border-white/[0.08] bg-[#17171C] px-3 py-2.5 text-xs font-semibold text-[#EFEFF1] transition-colors duration-[160ms] hover:border-white/[0.22]"
        >
          <span>{copy.sidebarMcpCta}</span>
          <span className="text-[11px] text-[#EFEFF1]/55">MCP</span>
        </button>
      </div>
    </div>
  );

  return (
    <div data-freestyle-studio className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-[1600px]">
      {/* Desktop Collapsible Left Dark Rail */}
      {sidebarOpen && (
        <aside
          aria-label={copy.sessionListLabel}
          className="hidden w-64 shrink-0 border-r border-white/[0.08] bg-[#101013] lg:sticky lg:top-16 lg:block lg:h-[calc(100dvh-4rem)] lg:overflow-y-auto"
        >
          {railContent}
        </aside>
      )}

      {/* Main Studio Canvas */}
      <div className="flex min-w-0 flex-1 flex-col justify-between px-4 py-6 sm:px-8 lg:px-12">
        <div className="space-y-8">
          {/* Top Utility Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label={copy.sidebarToggleLabel}
                onClick={() => setSidebarOpen((v) => !v)}
                className="hidden min-h-9 items-center rounded-full border border-white/[0.12] bg-[#101013] px-3 text-xs font-medium text-[#EFEFF1]/80 hover:border-white/[0.24] lg:inline-flex"
              >
                {sidebarOpen ? '◧' : '☰'} {copy.brandLabel}
              </button>
              <button
                type="button"
                aria-label={copy.sidebarToggleLabel}
                onClick={() => setMobileRailOpen(true)}
                className="inline-flex min-h-9 items-center rounded-full border border-white/[0.12] bg-[#101013] px-3 text-xs font-medium text-[#EFEFF1] lg:hidden"
              >
                ☰ {copy.sessionListLabel}
              </button>
              {activeSession?.title && (
                <span className="hidden max-w-[260px] truncate text-xs text-[#EFEFF1]/55 sm:inline">
                  / {activeSession.title}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              {signedIn && balance ? (
                <>
                  <span
                    data-freestyle-credits-badge
                    className="inline-flex min-h-9 items-center rounded-full border border-white/[0.08] bg-[#101013] px-3.5 text-xs font-semibold tabular-nums text-[#EFEFF1]"
                  >
                    {(settings.medium === 'video'
                      ? balance.totalAvailableForVideo
                      : balance.totalAvailableForImage
                    ).toLocaleString(numLocale)}{' '}
                    cr
                  </span>
                  {creditPacksOpen && (
                    <button
                      type="button"
                      data-freestyle-open-topup
                      onClick={() => {
                        setTopupInitialPack('pack_3k');
                        setTopupModalOpen(true);
                      }}
                      className="inline-flex min-h-9 items-center rounded-full border border-white/[0.14] bg-[#17171C] px-3.5 text-xs font-semibold text-[#EFEFF1] transition-colors duration-[160ms] hover:border-white/[0.28]"
                    >
                      {copy.creditsTopupCta}
                    </button>
                  )}
                </>
              ) : (
                <a
                  href={`/auth/signin?next=${encodeURIComponent(`/${locale}/direct`)}`}
                  className="inline-flex min-h-9 items-center rounded-full border border-white/[0.14] bg-[#17171C] px-3.5 text-xs font-semibold text-[#EFEFF1] hover:border-white/[0.28]"
                >
                  {copy.signInCta}
                </a>
              )}
            </div>
          </div>

          {topupBanner === 'success' && (
            <div
              role="status"
              data-freestyle-topup-success
              className="mx-auto flex max-w-3xl items-center justify-between gap-3 rounded-[14px] border border-white/[0.14] bg-[#17171C] px-4 py-3 text-sm text-[#EFEFF1]"
            >
              <span>{copy.topupSuccessBanner}</span>
              <button
                type="button"
                onClick={() => setTopupBanner(null)}
                className="text-xs font-semibold text-[#EFEFF1]/80 underline"
              >
                {copy.closeLabel}
              </button>
            </div>
          )}

          {expiredDraftBanner && (
            <div
              role="status"
              data-freestyle-expired-banner
              className="mx-auto flex max-w-3xl items-center justify-between gap-3 rounded-[14px] border border-white/[0.14] bg-[#17171C] px-4 py-3 text-xs text-[#EFEFF1]/85"
            >
              <span>{copy.expiredDraftNotice}</span>
              <button
                type="button"
                onClick={() => setExpiredDraftBanner(false)}
                className="text-xs font-semibold text-[#EFEFF1]/70 underline"
              >
                {copy.closeLabel}
              </button>
            </div>
          )}

          {/* Centered Minimal Hero + Obsidian Composer */}
          <section data-direct-hero className="mx-auto w-full max-w-3xl space-y-6">
            <div className={hasThreadActivity ? 'space-y-1 text-center' : 'space-y-2.5 pt-2 text-center sm:pt-4'}>
              {!hasThreadActivity && (
                <p className="font-mono text-[11px] font-semibold tracking-[0.16em] text-[#FF58AE] uppercase">
                  {copy.pageEyebrow}
                </p>
              )}
              <h1
                data-freestyle-hero-heading
                className={
                  hasThreadActivity
                    ? 'text-xl font-semibold tracking-tight text-[#EFEFF1]'
                    : 'audience-title text-[#EFEFF1]'
                }
              >
                {copy.pageHeading.split('\n').map((line, idx) => (
                  <span key={idx} className={idx > 0 ? 'block' : undefined}>
                    {line}
                  </span>
                ))}
              </h1>
              {!hasThreadActivity && (
                <p className="mx-auto max-w-xl text-sm leading-relaxed text-[#EFEFF1]/60">
                  {copy.pageSubcopy}
                </p>
              )}
            </div>

            {/* Single Centered Floating Obsidian Prompt Composer (Ref-Tile + Bottom Control Bar) */}
            <div className="rounded-[26px] border border-white/[0.1] bg-[#101013] p-4 shadow-2xl transition-colors duration-[160ms] focus-within:border-white/[0.24] sm:p-5">
              {/* Top-Left `+ Ref` Tile + Quick Selfie + Attached Asset Thumbnails */}
              <div className="mb-3.5 space-y-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    data-freestyle-ref-tile
                    disabled={uploadingAsset}
                    onClick={() => fileInputRef.current?.click()}
                    title={copy.attachHints}
                    className="flex h-16 w-16 shrink-0 flex-col items-center justify-center gap-0.5 rounded-[16px] border border-dashed border-white/[0.18] bg-[#17171C] text-[#EFEFF1]/75 transition-colors hover:border-white/[0.38] hover:text-[#EFEFF1] disabled:opacity-50"
                  >
                    <span className="text-base leading-none">+</span>
                    <span className="text-[10px] font-medium tracking-tight">Ref</span>
                  </button>
                  <button
                    type="button"
                    data-freestyle-selfie-quick
                    disabled={uploadingAsset}
                    onClick={() => void handleAttachSavedSelfie()}
                    className="flex h-16 shrink-0 flex-col items-center justify-center gap-1 rounded-[16px] border border-white/[0.1] bg-[#17171C] px-3 text-[11px] font-medium text-[#EFEFF1]/80 transition-colors hover:border-white/[0.28] hover:text-[#EFEFF1] disabled:opacity-50"
                  >
                    <span className="text-xs font-semibold text-[#EFEFF1]">{copy.attachSelfieLabel}</span>
                    <span className="text-[10px] text-[#EFEFF1]/45">
                      {hasSavedSelfie ? (locale === 'ko' ? '저장됨' : 'Saved') : (locale === 'ko' ? '불러오기' : 'Load')}
                    </span>
                  </button>
                  {assets.map((asset) => {
                      const previewSrc = asset.fashionMask?.maskedUrl ?? asset.url;
                      return (
                        <div
                          key={asset.id}
                          data-freestyle-asset={asset.id}
                          className="flex items-center gap-2 rounded-[14px] border border-white/[0.1] bg-[#17171C] p-1.5 pr-2 text-xs"
                        >
                          {asset.kind === 'image' ? (
                            // eslint-disable-next-line @next/next/no-img-element -- owner session asset thumbnail
                            <img
                              src={previewSrc}
                              alt={asset.filename}
                              className="h-12 w-12 shrink-0 rounded-[10px] object-cover"
                            />
                          ) : (
                            <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-[10px] border border-white/[0.08] bg-[#101013] text-[10px] font-bold uppercase text-[#EFEFF1]">
                              {asset.kind}
                            </span>
                          )}
                          <div className="min-w-0 max-w-[160px]">
                            <p className="truncate text-[11px] font-semibold text-[#EFEFF1]">
                              {asset.filename}
                            </p>
                            {asset.kind === 'image' ? (
                              <select
                                value={asset.role}
                                onChange={(e) =>
                                  void handleUpdateAsset(asset.id, {
                                    role: e.target.value as FreestyleAssetRole,
                                  })
                                }
                                className="mt-0.5 rounded bg-[#101013] px-1.5 py-0.5 text-[10px] font-medium text-[#EFEFF1]/75"
                              >
                                {(
                                  ['person', 'outfit', 'backdrop', 'prop', 'reference'] as const
                                ).map((r) => (
                                  <option key={r} value={r}>
                                    {copy.roleLabels[r]}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className="block truncate text-[10px] text-[#EFEFF1]/55">
                                {copy.roleLabels[asset.role]}
                                {asset.durationSeconds ? ` · ${asset.durationSeconds}s` : ''}
                              </span>
                            )}
                            {asset.role === 'outfit' && asset.fashionMask?.status === 'masked' && (
                              <span className="mt-0.5 inline-block text-[10px] font-medium text-[#4ADE80]">
                                {copy.outfitMaskDoneBadge}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleDeleteAsset(asset.id)}
                            aria-label={copy.closeLabel}
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs text-[#EFEFF1]/55 hover:bg-white/[0.08] hover:text-[#EFEFF1]"
                          >
                            ×
                          </button>
                        </div>
                      );
                    })}
                </div>

                {assets
                  .filter((a) => a.role === 'outfit' && a.fashionMask?.status === 'uncertain')
                  .map((outfitAsset) => (
                    <div
                      key={`mask-${outfitAsset.id}`}
                      data-freestyle-outfit-mask={outfitAsset.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-white/[0.12] bg-[#17171C] px-3.5 py-2.5 text-xs"
                    >
                      <p className="min-w-0 flex-1 text-[#EFEFF1]/85">
                        {outfitAsset.filename}: {copy.outfitMaskNotice}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={maskingAssetId === outfitAsset.id}
                          onClick={() => void handleFashionMaskConfirm(outfitAsset.id, 'mask')}
                          className="inline-flex min-h-8 items-center rounded-full bg-[#EFEFF1] px-3 text-[11px] font-semibold text-[#09090B] hover:opacity-90 disabled:opacity-45"
                        >
                          {copy.outfitMaskActionMask}
                        </button>
                        <button
                          type="button"
                          disabled={maskingAssetId === outfitAsset.id}
                          onClick={() =>
                            void handleFashionMaskConfirm(outfitAsset.id, 'confirm_garment_only')
                          }
                          className="inline-flex min-h-8 items-center rounded-full border border-white/[0.14] bg-[#101013] px-3 text-[11px] font-medium text-[#EFEFF1]/80 hover:border-white/[0.28]"
                        >
                          {copy.outfitMaskActionGarmentOnly}
                        </button>
                      </div>
                    </div>
                  ))}
              </div>

              {hasVideo && (
                <div
                  data-genjutsu-mode-pills
                  className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-white/[0.1] bg-[#131519] px-3 py-2.5"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      data-genjutsu-mode="direct_reference"
                      aria-pressed={settings.videoMode !== 'blueprint'}
                      onClick={() => void patchSettings({ videoMode: 'direct_reference', medium: 'video' })}
                      className={`inline-flex min-h-8 items-center rounded-full px-3 text-xs font-semibold transition-colors ${
                        settings.videoMode !== 'blueprint'
                          ? 'bg-[#3875C5] text-white'
                          : 'border border-white/[0.12] bg-[#0B0C0E] text-[#EFEFF1]/75 hover:border-white/[0.25]'
                      }`}
                    >
                      {locale === 'en' ? 'Motion Remix · Keep choreography' : '모션·구도 그대로 내 얼굴로'}
                    </button>
                    <button
                      type="button"
                      data-genjutsu-mode="blueprint"
                      aria-pressed={settings.videoMode === 'blueprint'}
                      onClick={() => void patchSettings({ videoMode: 'blueprint', medium: 'video' })}
                      className={`inline-flex min-h-8 items-center rounded-full px-3 text-xs font-semibold transition-colors ${
                        settings.videoMode === 'blueprint'
                          ? 'bg-[#3875C5] text-white'
                          : 'border border-white/[0.12] bg-[#0B0C0E] text-[#EFEFF1]/75 hover:border-white/[0.25]'
                      }`}
                    >
                      {locale === 'en' ? 'Scene Blueprint · New direction' : '장면 무드만 참고해 새로 연출'}
                    </button>
                  </div>
                  {hasSavedSelfie && imageAssets.length === 0 && settings.videoMode !== 'blueprint' && (
                    <span
                      data-genjutsu-auto-selfie
                      className="inline-flex items-center rounded-full border border-[#3875C5]/40 bg-[#3875C5]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#93C5FD]"
                    >
                      {locale === 'en' ? 'Saved selfie auto-linked' : '내 저장 셀카 자동 연결'}
                    </span>
                  )}
                </div>
              )}

              {hasVideo && settings.videoMode !== 'blueprint' && (
                <div className="mb-3 rounded-[12px] border border-white/[0.08] bg-[#17171C] p-3">
                  <label className="flex cursor-pointer items-start gap-2.5 text-xs text-[#EFEFF1]/85">
                    <input
                      type="checkbox"
                      checked={hasConfirmedVideoRights}
                      onChange={(e) => {
                        if (e.target.checked) {
                          for (const v of videoAssets) {
                            if (!v.rightsConfirmed) {
                              void handleUpdateAsset(v.id, { rightsConfirmed: true });
                            }
                          }
                        }
                      }}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[#EFEFF1]"
                    />
                    <span>{copy.rightsLabel}</span>
                  </label>
                  {!hasConfirmedVideoRights && (
                    <p className="mt-1 text-[11px] text-[#EFEFF1]/55">{copy.rightsRequiredNotice}</p>
                  )}
                </div>
              )}

              {activePreset && (
                <div
                  data-freestyle-preset-banner={activePreset.slug}
                  className="mb-3 space-y-3 rounded-[16px] border border-white/[0.14] bg-[#131318] p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.08] px-2.5 py-0.5 text-[10px] font-semibold text-[#EFEFF1]">
                          <span className="size-1.5 rounded-full bg-[#FF58AE]" aria-hidden />
                          {locale === 'ko' ? '블로그 프리셋 불러옴' : 'Blog Preset Loaded'}
                        </span>
                        <span className="rounded-full border border-white/[0.12] px-2 py-0.5 text-[10px] font-medium text-[#D4D4D8] tabular-nums">
                          {activePreset.modelLabel} · {activePreset.aspect}
                          {activePreset.durationSeconds ? ` · ${activePreset.durationSeconds}s` : ''} ·{' '}
                          {activePreset.medium === 'video' ? '480p Draft' : activePreset.defaultResolution}
                        </span>
                      </div>
                      <p className="font-semibold text-[#EFEFF1]">{activePreset.title}</p>
                      {activePreset.medium === 'video' && (
                        <p className="text-[11px] leading-relaxed text-[#A1A1AA]">
                          {locale === 'ko'
                            ? '기본 해상도가 480p 시안으로 맞춰져 있습니다. 먼저 480p로 움직임과 얼굴을 확인한 뒤 필요할 때 1080p로 올려 보세요.'
                            : 'Defaulted to 480p Draft so you can verify likeness and motion first before switching to 1080p.'}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label={copy.closeLabel}
                      onClick={() => {
                        setActivePreset(null);
                        setPresetMissingFaceHighlight(false);
                      }}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] text-[#EFEFF1]/65 hover:bg-white/[0.08] hover:text-[#EFEFF1]"
                    >
                      ✕
                    </button>
                  </div>

                  {activePreset.requiresPersonSlot && (
                    <div
                      data-freestyle-preset-face-slot
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-[12px] border px-3.5 py-2.5 transition-colors ${
                        hasPersonAsset
                          ? 'border-emerald-400/35 bg-emerald-500/10'
                          : presetMissingFaceHighlight
                            ? 'border-[#FF58AE] bg-[#FF58AE]/10'
                            : 'border-dashed border-white/[0.24] bg-[#17171C]'
                      }`}
                    >
                      <input
                        ref={personFileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) =>
                          void handleFileUpload(e.target.files, { role: 'person', slotIndex: 1 })
                        }
                        className="hidden"
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-[#EFEFF1]">
                          {hasPersonAsset
                            ? locale === 'ko'
                              ? '내 얼굴 사진(@image1) 준비 완료'
                              : 'Your photo (@image1) is ready'
                            : locale === 'ko'
                              ? '+ 내 얼굴 사진 1장 넣기 (@image1 필수)'
                              : '+ Drop 1 photo of yourself (@image1 required)'}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#A1A1AA]">
                          {hasPersonAsset
                            ? copy.presetReadyNotice
                            : locale === 'ko'
                              ? '원작자 얼굴은 비공개로 제외되어 있습니다. 내 정면 사진만 넣으면 바로 시작됩니다.'
                              : 'Creator likeness is stripped. Drop your front photo to bind @image1.'}
                        </p>
                      </div>
                      {!hasPersonAsset && (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={uploadingAsset}
                            onClick={() => {
                              if (!signedIn) {
                                window.location.assign(
                                  `/auth/signin?next=${encodeURIComponent(directReturnPath)}`,
                                );
                                return;
                              }
                              personFileInputRef.current?.click();
                            }}
                            className="inline-flex min-h-8 items-center rounded-full bg-[#EFEFF1] px-3.5 text-[11px] font-bold text-[#09090B] hover:bg-white disabled:opacity-50"
                          >
                            {locale === 'ko' ? '얼굴 사진 올리기' : 'Upload face photo'}
                          </button>
                          {hasSavedSelfie && (
                            <button
                              type="button"
                              disabled={uploadingAsset}
                              onClick={() => void handleAttachSavedSelfie()}
                              className="inline-flex min-h-8 items-center rounded-full border border-white/[0.2] bg-[#101013] px-3 text-[11px] font-semibold text-[#EFEFF1] hover:border-white/45 disabled:opacity-50"
                            >
                              {locale === 'ko' ? '저장된 내 셀카 끼우기' : 'Use saved selfie'}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {activePreset.slots.some((s) => !s.placeholder) && !activeSession && (
                    <div className="flex flex-wrap items-center gap-2">
                      {activePreset.slots
                        .filter((s): s is Extract<typeof s, { placeholder: false }> => !s.placeholder)
                        .map((slot) => (
                          <div
                            key={slot.slotIndex}
                            className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-[#17171C] py-1 pr-3 pl-1.5"
                          >
                            {slot.kind === 'image' ? (
                              // eslint-disable-next-line @next/next/no-img-element -- public preset non-person reference
                              <img
                                src={slot.url}
                                alt={slot.filename}
                                className="size-5 rounded-full object-cover"
                              />
                            ) : null}
                            <span className="text-[11px] font-medium text-[#D4D4D8]">
                              {slot.label} · {slot.filename}
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )}

              <input
                ref={petFileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => void handleFileUpload(e.target.files, { role: 'reference' })}
                className="hidden"
              />
              <input
                ref={outfitFileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) =>
                  void handleFileUpload(e.target.files, { role: 'outfit', autoMaskFashion: true })
                }
                className="hidden"
              />

              {effectiveSourceContext && (
                <div
                  data-freestyle-source-card={effectiveSourceContext.id}
                  data-freestyle-recreate-chip
                  className="mb-3 flex flex-col gap-2.5 rounded-[16px] border border-white/[0.12] bg-[#141418] p-2.5 text-xs sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    {(effectiveSourceContext.previewUrl || effectiveSourceContext.posterUrl) && (
                      <div className="relative h-16 w-12 shrink-0 overflow-hidden rounded-[10px] border border-white/[0.1] bg-[#0B0C0E]">
                        {effectiveSourceContext.previewKind === 'video' &&
                        effectiveSourceContext.previewUrl ? (
                          <video
                            src={`${effectiveSourceContext.previewUrl}#t=0.1`}
                            poster={effectiveSourceContext.posterUrl ?? undefined}
                            muted
                            loop
                            playsInline
                            preload="metadata"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element -- public reference source preview
                          <img
                            src={
                              effectiveSourceContext.posterUrl ??
                              effectiveSourceContext.previewUrl ??
                              ''
                            }
                            alt={effectiveSourceContext.title}
                            className="h-full w-full object-cover"
                          />
                        )}
                      </div>
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="whitespace-nowrap rounded-full bg-white/[0.08] px-2 py-0.5 text-[10px] font-semibold text-[#EFEFF1]">
                          {copy.sourceCardBadge}
                        </span>
                        <span className="whitespace-nowrap rounded-full border border-white/[0.1] px-2 py-0.5 text-[10px] font-medium tabular-nums text-[#D4D4D8]">
                          {effectiveSourceContext.medium === 'video'
                            ? copy.mediumVideo
                            : copy.mediumImage}{' '}
                          · {effectiveSourceContext.aspect}
                        </span>
                        {effectiveSourceContext.medium === 'video' && (
                          <span className="whitespace-nowrap rounded-full border border-white/[0.1] px-2 py-0.5 text-[10px] font-medium tabular-nums text-[#D4D4D8]">
                            480p Draft
                          </span>
                        )}
                        {effectiveSourceContext.modelLabel && (
                          <span className="whitespace-nowrap rounded-full border border-white/[0.1] px-2 py-0.5 text-[10px] font-medium text-[#D4D4D8]">
                            {effectiveSourceContext.modelLabel}
                          </span>
                        )}
                        {(activePreset || effectiveSourceContext.presetSlug) && (
                          <span className="whitespace-nowrap rounded-full border border-white/[0.16] bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold text-[#EFEFF1]">
                            {copy.sourceCardPresetBadge}
                          </span>
                        )}
                      </div>
                      <p className="truncate font-semibold text-[#EFEFF1]">
                        {effectiveSourceContext.title}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#EFEFF1]/55">
                        {effectiveSourceContext.authorHandle && (
                          <span>@{effectiveSourceContext.authorHandle}</span>
                        )}
                        {effectiveSourceContext.referenceThumbs.length > 1 && (
                          <span className="inline-flex items-center -space-x-1.5">
                            {effectiveSourceContext.referenceThumbs.slice(0, 3).map((thumb, ti) => (
                              // eslint-disable-next-line @next/next/no-img-element -- source card reference thumbnail
                              <img
                                key={`src-thumb-${ti}`}
                                src={thumb}
                                alt=""
                                className="h-5 w-5 rounded-full border border-[#141418] object-cover"
                              />
                            ))}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {effectiveSourceContext.detailHref && (
                      <a
                        href={effectiveSourceContext.detailHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-freestyle-source-link
                        className="inline-flex min-h-8 items-center rounded-full border border-white/[0.14] bg-[#17171C] px-3 text-[11px] font-semibold text-[#EFEFF1] hover:border-white/[0.3]"
                      >
                        {effectiveSourceContext.source === 'template'
                          ? copy.sourceCardOpenTemplate
                          : copy.sourceCardOpenBlog}
                      </a>
                    )}
                    {previousDraft !== null && (
                      <button
                        type="button"
                        onClick={() => {
                          updateComposerDraft(previousDraft);
                          setPreviousDraft(null);
                          setRecreateContext(null);
                          void patchSettings({ sourceContext: null });
                        }}
                        className="rounded-full border border-white/[0.14] px-2.5 py-1 text-[11px] font-medium text-[#EFEFF1]/85 hover:border-white/[0.28]"
                      >
                        {copy.recreateRestoreDraftCta}
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={copy.closeLabel}
                      onClick={() => {
                        setRecreateContext(null);
                        setPreviousDraft(null);
                        void patchSettings({ sourceContext: null });
                      }}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[11px] text-[#EFEFF1]/65 hover:bg-white/[0.08] hover:text-[#EFEFF1]"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              )}

              <textarea
                ref={composerInputRef}
                rows={
                  composerText.length > 2_000
                    ? 16
                    : composerText.length > 320 || composerText.split('\n').length > 4
                      ? Math.min(
                          14,
                          Math.max(7, composerText.split('\n').length, Math.ceil(composerText.length / 80)),
                        )
                      : 3
                }
                value={composerText}
                aria-label={copy.composerPlaceholder}
                onChange={(e) => updateComposerDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    void handleSendChat();
                  }
                }}
                placeholder={copy.composerPlaceholder}
                className={`w-full bg-transparent text-sm leading-relaxed text-[#EFEFF1] placeholder:text-[#EFEFF1]/45 focus:outline-none ${
                  composerText.length > 320 || composerText.split('\n').length > 4
                    ? 'max-h-[52dvh] resize-y pr-1'
                    : 'resize-none'
                }`}
              />

              {/* Compact Bottom Composer Toolbar */}
              <div className="relative mt-3 flex flex-wrap items-center justify-between gap-2.5 border-t border-white/[0.08] pt-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept={IMAGE_ACCEPT}
                    onChange={(e) => void handleFileUpload(e.target.files)}
                    className="hidden"
                  />

                  {/* [이미지 | 영상] Switch */}
                  <div className="flex items-center rounded-full border border-white/[0.08] bg-[#17171C] p-0.5">
                    {(['image', 'video'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        data-freestyle-medium={m}
                        aria-pressed={settings.medium === m}
                        onClick={() => void patchSettings({ medium: m })}
                        className={[
                          'min-h-8 rounded-full px-3 text-xs font-semibold transition-colors duration-[160ms]',
                          settings.medium === m
                            ? 'bg-[#EFEFF1] text-[#09090B]'
                            : 'text-[#EFEFF1]/60 hover:text-[#EFEFF1]',
                        ].join(' ')}
                      >
                        {m === 'image' ? copy.mediumImage : copy.mediumVideo}
                      </button>
                    ))}
                  </div>

                  {/* Controlled Popovers (Model AUTO/Manual & Aspect/Resolution/Duration) */}
                  <div ref={popoverContainerRef} className="flex flex-wrap items-center gap-1.5">
                    <div className="sm:relative">
                      <button
                        type="button"
                        data-freestyle-model-trigger
                        aria-expanded={openPanel === 'model'}
                        aria-haspopup="dialog"
                        onClick={() => setOpenPanel((prev) => (prev === 'model' ? null : 'model'))}
                        className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-white/[0.12] bg-[#17171C] px-3 text-xs font-medium text-[#EFEFF1] hover:border-white/[0.26]"
                      >
                        <span>
                          {settings.medium === 'video'
                            ? videoModelMode === 'auto'
                              ? `AUTO · ${freestyleModelLabel(effectiveVideoModel)}`
                              : freestyleModelLabel(effectiveVideoModel)
                            : settings.imageModelMode === 'auto'
                              ? `AUTO · ${freestyleModelLabel(autoSelection.primary)}`
                              : freestyleModelLabel(settings.selectedImageModel)}
                        </span>
                        <span aria-hidden className="text-[10px] text-[#EFEFF1]/55">
                          ⌄
                        </span>
                      </button>
                      <div
                        hidden={openPanel !== 'model'}
                        className={
                          openPanel === 'model'
                            ? 'absolute left-0 right-0 top-full z-30 mt-2 rounded-[18px] border border-white/[0.12] bg-[#17171C] p-3 text-xs shadow-2xl sm:right-auto sm:w-80'
                            : 'hidden'
                        }
                      >
                          {settings.medium === 'image' ? (
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="font-semibold text-[#EFEFF1]">
                                  {copy.imageModelModeLabel}
                                </span>
                                <span className="text-[10px] text-[#EFEFF1]/50">
                                  {locale === 'ko' ? '인물 표현 기준' : 'Portrait focus'}
                                </span>
                              </div>
                              <button
                                type="button"
                                data-freestyle-model-auto="image"
                                onClick={() => {
                                  void patchSettings({ imageModelMode: 'auto' });
                                  setOpenPanel(null);
                                }}
                                className={`block w-full rounded-[12px] border px-3 py-2 text-left transition-colors ${
                                  settings.imageModelMode === 'auto'
                                    ? 'border-[#EFEFF1]/45 bg-white/[0.09]'
                                    : 'border-white/[0.08] bg-[#101013] hover:border-white/[0.22]'
                                }`}
                              >
                                <span className="flex items-center justify-between font-semibold text-[#EFEFF1]">
                                  <span>AUTO · {freestyleModelLabel(autoSelection.primary)}</span>
                                  <span className="rounded-full bg-[#EFEFF1] px-1.5 py-0.5 text-[9px] font-bold text-[#09090B]">
                                    {locale === 'ko' ? '추천' : 'REC'}
                                  </span>
                                </span>
                                <span className="mt-0.5 block text-[11px] text-[#EFEFF1]/60">
                                  {locale === 'ko'
                                    ? '인물 사진·참조 수·구도를 분석해 피부결과 닮음새가 가장 좋은 모델을 자동 선택합니다.'
                                    : 'Automatically picks the best portrait engine for likeness, skin texture, and references.'}
                                </span>
                              </button>
                              {FREESTYLE_IMAGE_MODEL_IDS.map((modelId: FreestyleImageModelId) => {
                                const info = FREESTYLE_MODEL_EXPLANATIONS[modelId];
                                const selected =
                                  settings.imageModelMode === 'manual' &&
                                  settings.selectedImageModel === modelId;
                                return (
                                  <button
                                    key={modelId}
                                    type="button"
                                    data-freestyle-model={modelId}
                                    onClick={() => {
                                      void patchSettings({
                                        imageModelMode: 'manual',
                                        selectedImageModel: modelId,
                                      });
                                      setOpenPanel(null);
                                    }}
                                    className={`block w-full rounded-[12px] border px-3 py-2 text-left transition-colors ${
                                      selected
                                        ? 'border-[#EFEFF1]/45 bg-white/[0.09]'
                                        : 'border-white/[0.06] bg-[#101013] hover:border-white/[0.2]'
                                    }`}
                                  >
                                    <span className="block font-semibold text-[#EFEFF1]">
                                      {info?.label ?? modelId}
                                    </span>
                                    <span className="mt-0.5 block text-[11px] leading-snug text-[#EFEFF1]/65">
                                      {locale === 'ko' ? info?.taglineKo : info?.taglineEn}
                                    </span>
                                    <span className="mt-0.5 block text-[10px] text-[#EFEFF1]/45">
                                      {locale === 'ko' ? info?.bestForKo : info?.bestForEn}
                                    </span>
                                  </button>
                                );
                              })}
                              <label className="flex cursor-pointer items-center justify-between border-t border-white/[0.08] pt-2">
                                <span className="text-[11px] text-[#EFEFF1]/85">
                                  {copy.compareTwoLabel}
                                </span>
                                <input
                                  type="checkbox"
                                  data-freestyle-compare-toggle
                                  checked={settings.compareTwo}
                                  onChange={(e) =>
                                    void patchSettings({ compareTwo: e.target.checked })
                                  }
                                  className="h-4 w-4 accent-[#EFEFF1]"
                                />
                              </label>
                            </div>
                          ) : (
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="font-semibold text-[#EFEFF1]">
                                  {copy.videoEngineLabel}
                                </span>
                                <span className="text-[10px] text-[#EFEFF1]/50">
                                  {locale === 'ko' ? '인물 연기·무빙 기준' : 'Portrait motion focus'}
                                </span>
                              </div>
                              <button
                                type="button"
                                data-freestyle-model-auto="video"
                                onClick={() => {
                                  void patchSettings({ videoModelMode: 'auto' });
                                  setOpenPanel(null);
                                }}
                                className={`block w-full rounded-[12px] border px-3 py-2 text-left transition-colors ${
                                  videoModelMode === 'auto'
                                    ? 'border-[#EFEFF1]/45 bg-white/[0.09]'
                                    : 'border-white/[0.08] bg-[#101013] hover:border-white/[0.22]'
                                }`}
                              >
                                <span className="flex items-center justify-between font-semibold text-[#EFEFF1]">
                                  <span>AUTO · {freestyleModelLabel(autoVideoSelection.modelId)}</span>
                                  <span className="rounded-full bg-[#EFEFF1] px-1.5 py-0.5 text-[9px] font-bold text-[#09090B]">
                                    {locale === 'ko' ? '추천' : 'REC'}
                                  </span>
                                </span>
                                <span className="mt-0.5 block text-[11px] text-[#EFEFF1]/60">
                                  {locale === 'ko'
                                    ? '기본 HappyWan으로 자연스러운 인물 표정·몸짓을 생성하고, 정밀 멀티컷 요청 시 Seedance 2.5로 자동 전환합니다.'
                                    : 'Defaults to HappyWan for natural portrait expressions and switches to Seedance 2.5 for choreographed multi-cuts.'}
                                </span>
                              </button>
                              {FREESTYLE_VIDEO_MODEL_IDS.map((vidId) => {
                                const info = FREESTYLE_MODEL_EXPLANATIONS[vidId];
                                const selected =
                                  videoModelMode === 'manual' && settings.selectedVideoModel === vidId;
                                return (
                                  <button
                                    key={vidId}
                                    type="button"
                                    data-freestyle-model={vidId}
                                    onClick={() => {
                                      const spec = freestyleVideoModelSpec(vidId);
                                      const clamped = Math.max(
                                        spec.minSeconds,
                                        Math.min(spec.maxSeconds, settings.durationSeconds),
                                      );
                                      void patchSettings({
                                        videoModelMode: 'manual',
                                        selectedVideoModel: vidId,
                                        ...(clamped !== settings.durationSeconds
                                          ? { durationSeconds: clamped }
                                          : {}),
                                      });
                                      setOpenPanel(null);
                                    }}
                                    className={`block w-full rounded-[12px] border px-3 py-2 text-left transition-colors ${
                                      selected
                                        ? 'border-[#EFEFF1]/45 bg-white/[0.09]'
                                        : 'border-white/[0.06] bg-[#101013] hover:border-white/[0.2]'
                                    }`}
                                  >
                                    <span className="block font-semibold text-[#EFEFF1]">
                                      {info?.label ?? vidId}
                                    </span>
                                    <span className="mt-0.5 block text-[11px] leading-snug text-[#EFEFF1]/65">
                                      {locale === 'ko' ? info?.taglineKo : info?.taglineEn}
                                    </span>
                                    <span className="mt-0.5 block text-[10px] text-[#EFEFF1]/45">
                                      {locale === 'ko' ? info?.bestForKo : info?.bestForEn}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                    </div>

                    {/* Structured Resolution + Aspect Ratio (with mini frame glyphs) + Duration Popover */}
                    <div className="sm:relative">
                      <button
                        type="button"
                        data-freestyle-settings-trigger
                        aria-expanded={openPanel === 'settings'}
                        aria-haspopup="dialog"
                        onClick={() =>
                          setOpenPanel((prev) => (prev === 'settings' ? null : 'settings'))
                        }
                        className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-white/[0.14] bg-[#17171C] px-3 text-xs font-medium tabular-nums text-[#EFEFF1]/90 hover:border-white/[0.3]"
                      >
                        <AspectGlyph aspect={settings.aspect} />
                        <span>
                          {settings.aspect} ·{' '}
                          {settings.medium === 'video'
                            ? `${settings.videoResolution} · ${clampedVideoDuration}s`
                            : settings.imageResolution}
                        </span>
                      </button>
                      <div
                        hidden={openPanel !== 'settings'}
                        className={
                          openPanel === 'settings'
                            ? 'absolute left-0 right-0 top-full z-30 mt-2 space-y-3.5 rounded-[18px] border border-white/[0.12] bg-[#17171C] p-3.5 text-xs shadow-2xl sm:right-auto sm:w-80'
                            : 'hidden'
                        }
                      >
                          {settings.medium === 'image' ? (
                            <div>
                              <p className="mb-1.5 text-[11px] font-semibold text-[#EFEFF1]/70">
                                {copy.imageResolutionLabel}
                              </p>
                              <div className="grid grid-cols-2 gap-1.5">
                                {FREESTYLE_IMAGE_RESOLUTIONS.map((res) => (
                                  <button
                                    key={res}
                                    type="button"
                                    data-freestyle-image-res={res}
                                    onClick={() => void patchSettings({ imageResolution: res })}
                                    className={`rounded-[10px] border py-2 text-xs font-semibold transition-colors ${
                                      settings.imageResolution === res
                                        ? 'border-[#EFEFF1] bg-[#EFEFF1] text-[#09090B]'
                                        : 'border-white/[0.08] bg-[#101013] text-[#EFEFF1]/75 hover:border-white/[0.22]'
                                    }`}
                                  >
                                    {res}
                                  </button>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <div>
                              <p className="mb-1.5 text-[11px] font-semibold text-[#EFEFF1]/70">
                                {copy.videoResolutionLabel}
                              </p>
                              <div className="grid grid-cols-3 gap-1.5">
                                {FREESTYLE_VIDEO_RESOLUTIONS.map((res) => (
                                  <button
                                    key={res}
                                    type="button"
                                    data-freestyle-video-res={res}
                                    onClick={() => void patchSettings({ videoResolution: res })}
                                    className={`rounded-[10px] border py-2 text-[11px] font-semibold transition-colors ${
                                      settings.videoResolution === res
                                        ? 'border-[#EFEFF1] bg-[#EFEFF1] text-[#09090B]'
                                        : 'border-white/[0.08] bg-[#101013] text-[#EFEFF1]/75 hover:border-white/[0.22]'
                                    }`}
                                  >
                                    {res === '480p' ? '480p Draft' : res}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          <div>
                            <p className="mb-1.5 text-[11px] font-semibold text-[#EFEFF1]/70">
                              {copy.imageAspectLabel}
                            </p>
                            <div className="grid grid-cols-3 gap-1.5">
                              {FREESTYLE_ASPECTS.map((aspect) => (
                                <button
                                  key={aspect}
                                  type="button"
                                  data-freestyle-aspect={aspect}
                                  onClick={() => void patchSettings({ aspect })}
                                  className={`flex items-center justify-center gap-1.5 rounded-[10px] border py-1.5 text-[11px] font-semibold tabular-nums transition-colors ${
                                    settings.aspect === aspect
                                      ? 'border-[#EFEFF1] bg-[#EFEFF1] text-[#09090B]'
                                      : 'border-white/[0.08] bg-[#101013] text-[#EFEFF1]/75 hover:border-white/[0.22]'
                                  }`}
                                >
                                  <AspectGlyph aspect={aspect} />
                                  <span>{aspect}</span>
                                </button>
                              ))}
                            </div>
                          </div>

                          {settings.medium === 'video' && (
                            <>
                              <DurationSlider
                                variant="inline"
                                tone="dark"
                                min={activeVideoSpec.minSeconds}
                                max={activeVideoSpec.maxSeconds}
                                value={clampedVideoDuration}
                                label={copy.videoDurationLabel}
                                onChange={(sec) => void patchSettings({ durationSeconds: sec })}
                                data-control="freestyle-duration"
                              />
                              {hasVideo && (
                                <div className="space-y-1.5 border-t border-white/[0.08] pt-2">
                                  <p className="font-semibold text-[#EFEFF1]">{copy.videoModeLabel}</p>
                                  {(['direct_reference', 'blueprint'] as const).map((vm) => (
                                    <button
                                      key={vm}
                                      type="button"
                                      onClick={() => void patchSettings({ videoMode: vm })}
                                      className={`block w-full rounded-[8px] border px-2.5 py-1.5 text-left text-[11px] ${
                                        settings.videoMode === vm
                                          ? 'border-[#EFEFF1]/40 bg-white/[0.08] text-[#EFEFF1]'
                                          : 'border-white/[0.06] bg-[#101013] text-[#EFEFF1]/65'
                                      }`}
                                    >
                                      {vm === 'direct_reference'
                                        ? copy.videoModeDirectTitle
                                        : copy.videoModeBlueprintTitle}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </>
                          )}
                        </div>
                    </div>
                  </div>

                  {/* Ask before generating toggle (locked ON for video mode) */}
                  <button
                    type="button"
                    data-freestyle-ask-toggle
                    disabled={settings.medium === 'video'}
                    title={settings.medium === 'video' ? copy.askLockedVideoHint : undefined}
                    aria-pressed={effectiveAskBeforeGenerating}
                    onClick={() => {
                      if (settings.medium === 'video') return;
                      void patchSettings({ askBeforeGenerating: !settings.askBeforeGenerating });
                    }}
                    className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors duration-[160ms] ${
                      effectiveAskBeforeGenerating
                        ? 'border-white/[0.24] bg-white/[0.08] text-[#EFEFF1]'
                        : 'border-white/[0.08] bg-[#17171C] text-[#EFEFF1]/55'
                    } ${settings.medium === 'video' ? 'cursor-not-allowed opacity-85' : ''}`}
                  >
                    <span
                      aria-hidden
                      className={`size-1.5 rounded-full ${
                        effectiveAskBeforeGenerating ? 'bg-[#4ADE80]' : 'bg-[#EFEFF1]/35'
                      }`}
                    />
                    <span>{copy.askBeforeGeneratingLabel}</span>
                  </button>
                </div>

                {/* Right-Aligned AI Director & SINGLE Magic CTA */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-freestyle-send-chat
                    disabled={sendingChat || !composerText.trim()}
                    onClick={() => void handleSendChat()}
                    className="inline-flex min-h-10 items-center rounded-full border border-white/[0.14] bg-[#17171C] px-3.5 text-xs font-semibold text-[#EFEFF1] transition-colors duration-[160ms] hover:border-white/[0.28] disabled:opacity-45"
                  >
                    {sendingChat ? copy.sendingLabel : copy.sendChatCta}
                  </button>
                  <button
                    type="button"
                    data-freestyle-generate
                    disabled={generating || quotingCost || sendingChat || happywanPersonGated}
                    onClick={() => void handleRequestGeneration()}
                    className="inline-flex min-h-10 items-center rounded-full bg-[#FF58AE] px-5 text-xs font-bold text-[#09090B] transition-colors duration-[160ms] hover:bg-[#FF389F] disabled:opacity-45"
                  >
                    {generating || quotingCost || sendingChat
                      ? copy.generatingLabel
                      : `${copy.generatePrimaryCta} · ${activeQuoteCredits} cr`}
                  </button>
                </div>
              </div>

              {happywanPersonGated && (
                <p className="mt-2.5 text-xs text-[#FF8CC6]">{copy.happywanPersonGatedNote}</p>
              )}
              {statusNotice && (
                <p role="status" className="mt-2.5 text-xs font-medium text-[#EFEFF1]/85">
                  {statusNotice}
                </p>
              )}
              {errorBanner && (
                <p role="alert" className="mt-2.5 text-xs font-medium text-[#FF8CC6]">
                  {errorBanner}
                </p>
              )}
            </div>

            {/* Interactive Studio A2UI 3-Step & Server Cost Confirmation Card */}
            {a2uiSurface && pendingIntent && (
              <section
                data-freestyle-a2ui-surface
                className="rounded-[20px] border border-white/[0.12] bg-[#101013] p-5 text-xs"
              >
                <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] pb-3">
                  <h2 className="text-sm font-semibold text-[#EFEFF1]">{copy.a2uiCardTitle}</h2>
                  <button
                    type="button"
                    onClick={() => {
                      setA2uiSurface(null);
                      setPendingIntent(null);
                    }}
                    className="text-xs text-[#EFEFF1]/55 hover:text-[#EFEFF1]"
                  >
                    {copy.cancelLabel}
                  </button>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  {/* Step 1: FacePickerStep */}
                  <div className="rounded-[14px] border border-white/[0.08] bg-[#17171C] p-3">
                    <p className="font-semibold text-[#EFEFF1]">{copy.a2uiFaceStepLabel}</p>
                    <p className="mt-1 text-[11px] text-[#EFEFF1]/60">
                      {a2uiSurface.steps[0].selectedAssetId
                        ? copy.attachSelfieAdded
                        : copy.attachSelfieLabel}
                    </p>
                    {!a2uiSurface.steps[0].selectedAssetId && (
                      <button
                        type="button"
                        onClick={() => void handleAttachSavedSelfie()}
                        className="mt-2 inline-flex min-h-8 items-center rounded-full border border-white/[0.14] bg-[#101013] px-3 text-[11px] font-semibold text-[#EFEFF1]"
                      >
                        + {copy.attachSelfieLabel}
                      </button>
                    )}
                  </div>

                  {/* Step 2: FashionChangeStep */}
                  <div className="rounded-[14px] border border-white/[0.08] bg-[#17171C] p-3">
                    <p className="font-semibold text-[#EFEFF1]">{copy.a2uiFashionStepLabel}</p>
                    <p className="mt-1 text-[11px] text-[#EFEFF1]/60">
                      {a2uiSurface.steps[1].mode === 'reference'
                        ? copy.a2uiFashionSwap
                        : copy.a2uiFashionKeep}
                    </p>
                    {a2uiSurface.steps[1].referenceAssetId &&
                      a2uiSurface.steps[1].maskStatus === 'uncertain' && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleFashionMaskConfirm(
                              a2uiSurface.steps[1].referenceAssetId!,
                              'mask',
                            )
                          }
                          className="mt-2 inline-flex min-h-8 items-center rounded-full bg-[#EFEFF1] px-3 text-[11px] font-semibold text-[#09090B]"
                        >
                          {copy.outfitMaskActionMask}
                        </button>
                      )}
                  </div>

                  {/* Step 3: ExtraEditsStep */}
                  <div className="rounded-[14px] border border-white/[0.08] bg-[#17171C] p-3">
                    <p className="font-semibold text-[#EFEFF1]">{copy.a2uiExtraStepLabel}</p>
                    <p className="mt-1 text-[11px] text-[#EFEFF1]/60 tabular-nums">
                      {a2uiSurface.steps[2].aspect} ·{' '}
                      {a2uiSurface.costCard.resolution}
                      {a2uiSurface.costCard.durationSeconds
                        ? ` · ${a2uiSurface.costCard.durationSeconds}s`
                        : ''}
                    </p>
                  </div>
                </div>

                {/* Actionable Blocker Alert Strip */}
                {a2uiBlockers.length > 0 && (
                  <div
                    role="alert"
                    data-freestyle-a2ui-blockers
                    className="mt-4 space-y-2 rounded-[14px] border border-[#FF58AE]/35 bg-[#1B1218] p-3.5 text-xs text-[#EFEFF1]"
                  >
                    {a2uiBlockers.map((blockerCode) => (
                      <div
                        key={blockerCode}
                        className="flex flex-wrap items-center justify-between gap-2"
                      >
                        <p className="text-[#FF8CC6]">
                          {copy.errors[blockerCode] ?? copy.errors.unavailable ?? blockerCode}
                        </p>
                        {blockerCode === 'insufficient_credits' && creditPacksOpen && (
                          <button
                            type="button"
                            onClick={() => {
                              setTopupInitialPack('pack_3k');
                              setTopupModalOpen(true);
                            }}
                            className="inline-flex min-h-8 shrink-0 items-center rounded-full bg-[#EFEFF1] px-3 text-[11px] font-semibold text-[#09090B]"
                          >
                            {copy.creditsTopupCta}
                          </button>
                        )}
                        {blockerCode === 'happywan_person_ref_gated' && (
                          <button
                            type="button"
                            onClick={() => {
                              void (async () => {
                                await patchSettings({ selectedVideoModel: 'seedance-2.5' });
                                await openConfirmationSurface({
                                  ...pendingIntent,
                                  videoModelId: 'seedance-2.5',
                                });
                              })();
                            }}
                            className="inline-flex min-h-8 shrink-0 items-center rounded-full bg-[#EFEFF1] px-3 text-[11px] font-semibold text-[#09090B]"
                          >
                            {copy.switchSeedanceCta}
                          </button>
                        )}
                        {blockerCode === 'fashion_face_mask_required' &&
                          a2uiSurface.steps[1].referenceAssetId && (
                            <div className="flex shrink-0 flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  void handleFashionMaskConfirm(
                                    a2uiSurface.steps[1].referenceAssetId!,
                                    'mask',
                                  )
                                }
                                className="inline-flex min-h-8 items-center rounded-full bg-[#EFEFF1] px-3 text-[11px] font-semibold text-[#09090B]"
                              >
                                {copy.outfitMaskActionMask}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleFashionMaskConfirm(
                                    a2uiSurface.steps[1].referenceAssetId!,
                                    'confirm_garment_only',
                                  )
                                }
                                className="inline-flex min-h-8 items-center rounded-full border border-white/[0.16] px-3 text-[11px] font-semibold text-[#EFEFF1]"
                              >
                                {copy.outfitMaskActionGarmentOnly}
                              </button>
                            </div>
                          )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Server Cost Confirmation Bar (Monochrome primary so initial viewport keeps <= 1 #FF58AE) */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-white/[0.08] bg-[#17171C] px-4 py-3">
                  <div>
                    <p className="font-semibold text-[#EFEFF1]">{copy.a2uiCostConfirmTitle}</p>
                    <p className="mt-0.5 text-[11px] tabular-nums text-[#EFEFF1]/65">
                      {a2uiSurface.costCard.modelLabel} · {a2uiSurface.costCard.credits} cr (
                      {copy.creditsBadgeLabel}: {a2uiSurface.costCard.availableCredits} cr)
                    </p>
                  </div>
                  <button
                    type="button"
                    data-freestyle-confirm-generate
                    disabled={generating || a2uiBlockers.length > 0}
                    onClick={() =>
                      void executeGeneration(pendingIntent, true, a2uiSurface.costCard.credits)
                    }
                    className="inline-flex min-h-10 items-center rounded-full bg-[#EFEFF1] px-5 text-xs font-bold text-[#09090B] transition-colors duration-[160ms] hover:opacity-90 disabled:opacity-40"
                  >
                    {generating
                      ? copy.generatingLabel
                      : `${a2uiSurface.costCard.credits} cr · ${copy.a2uiConfirmGenerateCta}`}
                  </button>
                </div>
              </section>
            )}

            {/* Quick Starter Pills (shown before first run/message; compact horizontal scroll on mobile) */}
            {!hasThreadActivity && (
              <div className="flex gap-2.5 overflow-x-auto pb-1 sm:grid sm:grid-cols-3 sm:overflow-visible sm:pb-0">
                {copy.starters.map((starter) => (
                  <button
                    key={starter.id}
                    type="button"
                    onClick={() => {
                      updateComposerDraft(starter.prompt);
                      setRecreateContext(null);
                      setPreviousDraft(null);
                      void patchSettings({
                        medium: starter.medium,
                        compareTwo: starter.compareTwo,
                      });
                    }}
                    className="min-w-[13.5rem] shrink-0 rounded-[16px] border border-white/[0.08] bg-[#101013] p-3.5 text-left transition-colors duration-[160ms] hover:border-white/[0.2] sm:min-w-0"
                  >
                    <span className="block text-[11px] font-medium text-[#EFEFF1]/55">
                      {starter.badge}
                    </span>
                    <span className="mt-1 block text-xs font-semibold leading-snug text-[#EFEFF1]">
                      {starter.label}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Chat Thread & Generated v1 -> v2 Results */}
            {activeSession?.messages.map((msg) => (
              <div
                key={msg.id}
                className={[
                  'flex flex-col gap-2',
                  msg.role === 'user' ? 'items-end' : 'items-start',
                ].join(' ')}
              >
                <div
                  className={[
                    'max-w-[90%] rounded-[18px] px-4 py-3 text-sm leading-relaxed sm:max-w-[82%]',
                    msg.role === 'user'
                      ? 'bg-[#17171C] text-[#EFEFF1]'
                      : 'border border-white/[0.08] bg-[#101013] text-[#EFEFF1]',
                  ].join(' ')}
                >
                  <p className="whitespace-pre-line">{msg.content}</p>
                  {msg.role === 'assistant' && msg.directorPlan && (
                    <div className="mt-3 space-y-2.5 border-t border-white/[0.08] pt-3">
                      {msg.directorPlan.clarification?.needed ? (
                        <div
                          data-freestyle-clarification-card
                          className="space-y-2.5 rounded-[14px] border border-white/[0.1] bg-[#151519] p-3 text-xs"
                        >
                          <p className="text-[11px] font-semibold text-[#EFEFF1]/75">
                            {copy.clarifyTitle}
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {msg.directorPlan.clarification.missingSlots.includes('person') &&
                              !hasPersonAsset && (
                                <>
                                  {hasSavedSelfie && (
                                    <button
                                      type="button"
                                      disabled={uploadingAsset}
                                      onClick={() => void handleAttachSavedSelfie()}
                                      className="inline-flex min-h-8 items-center rounded-full bg-[#EFEFF1] px-3 text-[11px] font-bold text-[#09090B] hover:bg-white disabled:opacity-50"
                                    >
                                      {copy.clarifyUseSelfie}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={uploadingAsset}
                                    onClick={() => personFileInputRef.current?.click()}
                                    className="inline-flex min-h-8 items-center rounded-full border border-white/[0.16] bg-[#101013] px-3 text-[11px] font-semibold text-[#EFEFF1] hover:border-white/35 disabled:opacity-50"
                                  >
                                    {copy.clarifyUploadFace}
                                  </button>
                                </>
                              )}
                            {msg.directorPlan.clarification.missingSlots.includes('pet') && (
                              <>
                                {savedPets.map((pet) => (
                                  <button
                                    key={pet.id}
                                    type="button"
                                    disabled={uploadingAsset}
                                    onClick={() => void handleAttachSavedPet(pet.id)}
                                    className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-[#EFEFF1] px-3 text-[11px] font-bold text-[#09090B] hover:bg-white disabled:opacity-50"
                                  >
                                    <span>
                                      {pet.name} (
                                      {pet.gender === 'male'
                                        ? locale === 'ko'
                                          ? '남아'
                                          : 'M'
                                        : locale === 'ko'
                                          ? '여아'
                                          : 'F'}
                                      )
                                    </span>
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  disabled={uploadingAsset}
                                  onClick={() => petFileInputRef.current?.click()}
                                  className="inline-flex min-h-8 items-center rounded-full border border-white/[0.16] bg-[#101013] px-3 text-[11px] font-semibold text-[#EFEFF1] hover:border-white/35 disabled:opacity-50"
                                >
                                  {copy.clarifyUploadPet}
                                </button>
                              </>
                            )}
                            {msg.directorPlan.clarification.missingSlots.includes('outfit') && (
                              <button
                                type="button"
                                disabled={uploadingAsset}
                                onClick={() => outfitFileInputRef.current?.click()}
                                className="inline-flex min-h-8 items-center rounded-full border border-white/[0.16] bg-[#101013] px-3 text-[11px] font-semibold text-[#EFEFF1] hover:border-white/35 disabled:opacity-50"
                              >
                                {copy.clarifyUploadOutfit}
                              </button>
                            )}
                            {msg.directorPlan.clarification.suggestBlueprintSwitch &&
                              settings.videoMode !== 'blueprint' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void patchSettings({ videoMode: 'blueprint', medium: 'video' })
                                  }
                                  className="inline-flex min-h-8 items-center rounded-full border border-white/[0.2] bg-white/[0.08] px-3 text-[11px] font-semibold text-[#EFEFF1] hover:border-white/40"
                                >
                                  {copy.clarifySwitchBlueprint}
                                </button>
                              )}
                          </div>
                          {msg.directorPlan.clarification.quickReplies.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {msg.directorPlan.clarification.quickReplies.map((replyText, qi) => (
                                <button
                                  key={`${msg.id}-qr-${qi}`}
                                  type="button"
                                  disabled={sendingChat}
                                  onClick={() => {
                                    if (replyText.endsWith(' ')) {
                                      updateComposerDraft(replyText);
                                      composerInputRef.current?.focus({ preventScroll: true });
                                    } else {
                                      void sendDirectorTurn(replyText, {
                                        clearDraft: false,
                                        autoProceedIfReady: false,
                                      });
                                    }
                                  }}
                                  className="inline-flex min-h-8 items-center rounded-full border border-white/[0.12] bg-[#101013] px-3 text-left text-[11px] font-medium text-[#EFEFF1]/85 hover:border-white/30 hover:text-[#EFEFF1] disabled:opacity-45"
                                >
                                  {replyText}
                                </button>
                              ))}
                            </div>
                          )}
                          {(!msg.directorPlan.clarification.missingSlots.includes('person') ||
                            hasPersonAsset) &&
                            (!msg.directorPlan.clarification.missingSlots.includes('fashion_mask') ||
                              !assets.some(
                                (a) => a.role === 'outfit' && a.fashionMask?.status === 'uncertain',
                              )) && (
                              <div className="pt-1">
                                <button
                                  type="button"
                                  disabled={generating || quotingCost}
                                  onClick={() =>
                                    void openConfirmationSurface(
                                      (msg.directorPlan!.recommendedMedium ?? settings.medium) ===
                                        'video'
                                        ? {
                                            medium: 'video',
                                            mode: 'video',
                                            videoResolution: '480p',
                                            videoModelId: effectiveVideoModel,
                                            prompt:
                                              activePreset?.promptTemplate ||
                                              msg.directorPlan!.compiledVideoPrompt,
                                            videoMode:
                                              msg.directorPlan!.recommendedVideoMode === 'blueprint'
                                                ? 'blueprint'
                                                : settings.videoMode,
                                          }
                                        : {
                                            medium: 'image',
                                            mode: settings.compareTwo ? 'compare_two' : 'single',
                                            modelId: msg.directorPlan!.recommendedImageModel,
                                            prompt:
                                              activePreset?.promptTemplate ||
                                              msg.directorPlan!.compiledImagePrompts.primary,
                                          },
                                    )
                                  }
                                  className="inline-flex min-h-9 items-center rounded-full bg-[#EFEFF1] px-4 text-xs font-bold text-[#09090B] hover:bg-white disabled:opacity-45"
                                >
                                  {copy.clarifyReadyCta}
                                </button>
                              </div>
                            )}
                        </div>
                      ) : (
                        <>
                          <details className="text-xs text-[#EFEFF1]/65">
                            <summary className="cursor-pointer font-semibold text-[#EFEFF1]">
                              {copy.promptDisclosureLabel}
                            </summary>
                            <div className="mt-2 space-y-2 rounded-[10px] border border-white/[0.06] bg-[#17171C] p-3 text-[11px] leading-relaxed text-[#EFEFF1]/85">
                              <p>{msg.directorPlan.compiledImagePrompts.primary}</p>
                              {msg.directorPlan.compiledVideoPrompt && (
                                <p className="border-t border-white/[0.08] pt-2">
                                  {msg.directorPlan.compiledVideoPrompt}
                                </p>
                              )}
                            </div>
                          </details>
                          <div className="flex flex-wrap gap-2">
                            {(msg.directorPlan.recommendedMedium === 'video' ||
                              settings.medium === 'video') ? (
                              <button
                                type="button"
                                disabled={generating}
                                onClick={() =>
                                  void openConfirmationSurface({
                                    medium: 'video',
                                    mode: 'video',
                                    videoResolution: '480p',
                                    videoModelId: effectiveVideoModel,
                                    prompt: msg.directorPlan!.compiledVideoPrompt,
                                    videoMode:
                                      msg.directorPlan!.recommendedVideoMode === 'blueprint'
                                        ? 'blueprint'
                                        : msg.directorPlan!.recommendedVideoMode === 'direct_reference'
                                          ? 'direct_reference'
                                          : settings.videoMode,
                                  })
                                }
                                className="inline-flex min-h-9 items-center rounded-full bg-[#EFEFF1] px-3.5 text-xs font-semibold text-[#09090B]"
                              >
                                {copy.generateVideoCta} · 480p Draft
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={generating}
                                onClick={() =>
                                  void executeGeneration(
                                    {
                                      medium: 'image',
                                      mode: 'single',
                                      modelId: msg.directorPlan!.recommendedImageModel,
                                      prompt: msg.directorPlan!.compiledImagePrompts.primary,
                                    },
                                    !settings.askBeforeGenerating,
                                  )
                                }
                                className="inline-flex min-h-9 items-center rounded-full bg-[#EFEFF1] px-3.5 text-xs font-semibold text-[#09090B]"
                              >
                                {copy.generateSingleCta} ({freestyleModelLabel(msg.directorPlan.recommendedImageModel)})
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {runGroups.map((group) => (
              <div
                key={group.key}
                data-freestyle-run-group={group.batchId ? 'compare' : 'single'}
                className={
                  group.runs.length > 1 ? 'grid grid-cols-1 gap-4 sm:grid-cols-2' : 'grid grid-cols-1'
                }
              >
                {group.runs.map((run) => (
                  <div
                    key={run.id}
                    data-freestyle-run={run.id}
                    className={[
                      'rounded-[20px] border bg-[#101013] p-4',
                      run.selected ? 'border-white/[0.28]' : 'border-white/[0.08]',
                    ].join(' ')}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full bg-[#17171C] px-2.5 py-1 font-semibold text-[#EFEFF1]">
                          {run.modelLabel}
                        </span>
                        <span className="rounded-full bg-[#17171C] px-2 py-0.5 tabular-nums text-[#EFEFF1]/65">
                          {run.aspect} · {run.resolution}
                          {run.durationSeconds ? ` · ${run.durationSeconds}s` : ''}
                        </span>
                      </div>
                      <span className="text-[11px] font-medium tabular-nums text-[#EFEFF1]/55">
                        {run.status === 'succeeded'
                          ? `${copy.runStatusSucceeded} · ${run.estimatedCredits} cr`
                          : run.status === 'failed'
                            ? copy.runStatusFailed
                            : copy.runStatusPending}
                      </span>
                    </div>

                    {run.status === 'succeeded' && run.outputUrl && (
                      <div className="mt-3 overflow-hidden rounded-[14px] bg-[#17171C]">
                        {run.medium === 'video' ? (
                          compareRunId === run.id && videoAssets[0]?.url ? (
                            <div
                              data-genjutsu-sync-compare={run.id}
                              className="space-y-2 p-2.5"
                            >
                              <div className="flex items-center justify-between gap-2 px-0.5">
                                <span className="text-[11px] font-medium text-[#9CA3AF]">
                                  {locale === 'en' ? 'Side-by-side sync' : '원본 · 내 결과물 동시 비교'}
                                </span>
                                <button
                                  type="button"
                                  data-genjutsu-sync-play
                                  onClick={() => {
                                    const refEl = compareRefVideoEl.current;
                                    const outEl = compareOutVideoEl.current;
                                    if (!refEl || !outEl) return;
                                    if (comparePlaying) {
                                      refEl.pause();
                                      outEl.pause();
                                      setComparePlaying(false);
                                    } else {
                                      refEl.currentTime = outEl.currentTime;
                                      void refEl.play().catch(() => undefined);
                                      void outEl.play().catch(() => undefined);
                                      setComparePlaying(true);
                                    }
                                  }}
                                  className="inline-flex min-h-7 items-center rounded-full bg-[#3875C5] px-3 text-[11px] font-semibold text-white hover:opacity-90"
                                >
                                  {comparePlaying
                                    ? locale === 'en'
                                      ? 'Pause both'
                                      : '함께 일시정지'
                                    : locale === 'en'
                                      ? 'Play both in sync'
                                      : '함께 재생'}
                                </button>
                              </div>
                              <div className="grid grid-cols-2 gap-2">
                                <div className="space-y-1">
                                  <span className="block px-1 text-[10px] font-semibold text-[#9CA3AF]">
                                    {locale === 'en' ? 'Original' : '원본 레퍼런스'}
                                  </span>
                                  <video
                                    ref={compareRefVideoEl}
                                    src={videoAssets[0].url}
                                    controls
                                    playsInline
                                    muted
                                    onPause={() => setComparePlaying(false)}
                                    className="max-h-[260px] w-full rounded-[10px] bg-black object-contain sm:max-h-[360px]"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <span className="block px-1 text-[10px] font-semibold text-[#60A5FA]">
                                    {locale === 'en' ? 'My Result' : '내 결과물'}
                                  </span>
                                  <video
                                    ref={compareOutVideoEl}
                                    src={run.outputUrl}
                                    controls
                                    playsInline
                                    onPause={() => setComparePlaying(false)}
                                    className="max-h-[260px] w-full rounded-[10px] bg-black object-contain sm:max-h-[360px]"
                                  />
                                </div>
                              </div>
                            </div>
                          ) : (
                            <video
                              src={run.outputUrl}
                              controls
                              playsInline
                              className="max-h-[420px] w-full object-contain"
                            />
                          )
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element -- authenticated user output
                          <img
                            src={run.outputUrl}
                            alt={run.modelLabel}
                            className="max-h-[420px] w-full object-contain"
                          />
                        )}
                      </div>
                    )}

                    {run.status === 'failed' && (
                      <p className="mt-3 rounded-[10px] bg-[#17171C] p-3 text-xs text-[#EFEFF1]/70">
                        {copy.errors[run.errorCode ?? 'unavailable'] ?? copy.errors.unavailable}
                      </p>
                    )}

                    {run.status === 'succeeded' && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {group.runs.length > 1 && (
                          <button
                            type="button"
                            onClick={() => void handleSelectWinner(run.id)}
                            className={`inline-flex min-h-8 items-center rounded-full px-3 text-xs font-semibold ${
                              run.selected
                                ? 'bg-[#EFEFF1] text-[#09090B]'
                                : 'border border-white/[0.14] bg-[#17171C] text-[#EFEFF1]'
                            }`}
                          >
                            {run.selected ? copy.runActionSelected : copy.runActionSelect}
                          </button>
                        )}
                        {run.medium === 'video' && videoAssets[0]?.url && (
                          <button
                            type="button"
                            data-genjutsu-compare-toggle={run.id}
                            onClick={() => setCompareRunId((cur) => (cur === run.id ? null : run.id))}
                            className={`inline-flex min-h-8 items-center rounded-full border px-3 text-xs font-semibold ${
                              compareRunId === run.id
                                ? 'border-[#3875C5] bg-[#3875C5] text-white'
                                : 'border-white/[0.14] bg-[#17171C] text-[#EFEFF1] hover:border-white/[0.28]'
                            }`}
                          >
                            {compareRunId === run.id
                              ? locale === 'en'
                                ? 'Exit Compare'
                                : '단독 보기'
                              : locale === 'en'
                                ? 'Compare Original'
                                : '원본과 나란히 비교'}
                          </button>
                        )}
                        <button
                          type="button"
                          data-freestyle-refine-v2={run.id}
                          onClick={() => void handleRefineRun(run)}
                          className="inline-flex min-h-8 items-center rounded-full border border-white/[0.14] bg-[#17171C] px-3 text-xs font-semibold text-[#EFEFF1] hover:border-white/[0.28]"
                        >
                          {copy.runActionRefineV2}
                        </button>
                        {run.medium === 'image' && (
                          <button
                            type="button"
                            onClick={() => void handleUseImageForVideo(run.id)}
                            className="inline-flex min-h-8 items-center rounded-full border border-white/[0.14] bg-[#17171C] px-3 text-xs font-semibold text-[#EFEFF1]"
                          >
                            {copy.runActionToVideo}
                          </button>
                        )}
                        {run.canFinalize1080 && (
                          <button
                            type="button"
                            disabled={generating}
                            onClick={() =>
                              void openConfirmationSurface({
                                medium: 'video',
                                mode: 'finalize',
                                sourceRunId: run.id,
                                videoResolution: '1080p',
                              })
                            }
                            className="inline-flex min-h-8 items-center rounded-full bg-[#EFEFF1] px-3 text-xs font-semibold text-[#09090B]"
                          >
                            {copy.runActionFinalize1080} ({run.finalizeCredits} cr)
                          </button>
                        )}
                        <button
                          type="button"
                          data-freestyle-promote-trigger
                          onClick={() => setPromoteState({ mode: 'template', run })}
                          className="inline-flex min-h-8 items-center rounded-full border border-white/[0.14] bg-[#17171C] px-3 text-xs font-semibold text-[#EFEFF1]"
                        >
                          {copy.runActionPromote}
                        </button>
                        <button
                          type="button"
                          data-freestyle-blog-trigger
                          onClick={() => setPromoteState({ mode: 'blog', run })}
                          className="inline-flex min-h-8 items-center rounded-full border border-white/[0.14] bg-[#17171C] px-3 text-xs font-semibold text-[#EFEFF1]/85"
                        >
                          {copy.runActionBlog}
                        </button>
                        {run.outputUrl && (
                          <a
                            href={
                              run.outputUrl.startsWith('/api/freestyle/media/')
                                ? `${run.outputUrl}${run.outputUrl.includes('?') ? '&' : '?'}download=1`
                                : run.outputUrl
                            }
                            download
                            className="inline-flex min-h-8 items-center rounded-full border border-white/[0.08] bg-[#17171C] px-3 text-xs font-medium text-[#EFEFF1]/70 hover:text-[#EFEFF1]"
                          >
                            {copy.runActionDownload}
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </section>

          {/* Below-Composer 2-Tab Showcase: Recreate (Default) | My Projects */}
          <section data-freestyle-showcase className="mx-auto w-full max-w-5xl space-y-5 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-3">
              <div
                role="tablist"
                aria-label={copy.recreateTabLabel}
                className="inline-flex rounded-full border border-white/[0.08] bg-[#101013] p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeFeedTab === 'recreate'}
                  onClick={() => setActiveFeedTab('recreate')}
                  className={[
                    'min-h-8 rounded-full px-4 text-xs font-semibold transition-colors duration-[160ms]',
                    activeFeedTab === 'recreate'
                      ? 'bg-[#EFEFF1] text-[#09090B]'
                      : 'text-[#EFEFF1]/60 hover:text-[#EFEFF1]',
                  ].join(' ')}
                >
                  {copy.recreateTabLabel}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeFeedTab === 'projects'}
                  onClick={() => setActiveFeedTab('projects')}
                  className={[
                    'min-h-8 rounded-full px-4 text-xs font-semibold transition-colors duration-[160ms]',
                    activeFeedTab === 'projects'
                      ? 'bg-[#EFEFF1] text-[#09090B]'
                      : 'text-[#EFEFF1]/60 hover:text-[#EFEFF1]',
                  ].join(' ')}
                >
                  {copy.myProjectsTabLabel}
                </button>
              </div>
              {activeFeedTab === 'recreate' && (
                <p className="text-xs text-[#EFEFF1]/55">{copy.recreateSectionDesc}</p>
              )}
            </div>

            {activeFeedTab === 'recreate' ? (
              recreateItems.length > 0 ? (
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {recreateItems.map((item, idx) => (
                    <article
                      key={item.id}
                      data-freestyle-recreate-card={item.id}
                      className="group flex flex-col overflow-hidden rounded-[20px] border border-white/[0.08] bg-[#101013]"
                    >
                      <div
                        {...(idx === 0 ? { 'data-direct-hero-media': '' } : {})}
                        className="relative aspect-[4/5] w-full overflow-hidden bg-[#17171C]"
                      >
                        {item.previewKind === 'video' ? (
                          <video
                            src={`${item.previewUrl}#t=0.1`}
                            poster={item.posterUrl ?? undefined}
                            muted
                            loop
                            playsInline
                            preload="metadata"
                            onMouseEnter={(e) => {
                              void e.currentTarget.play().catch(() => undefined);
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.pause();
                            }}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element -- curated public showcase item
                          <img
                            src={item.previewUrl}
                            alt={item.title}
                            loading={idx < 3 ? 'eager' : 'lazy'}
                            className="h-full w-full object-cover"
                          />
                        )}
                        <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-1.5">
                          <span
                            data-recreate-medium-badge={item.medium}
                            className="rounded-full border border-white/[0.14] bg-[#09090B]/75 px-2.5 py-0.5 text-[10px] font-semibold text-[#EFEFF1] backdrop-blur-[4px]"
                          >
                            {item.medium === 'video' ? copy.mediumVideo : copy.mediumImage} ·{' '}
                            {item.aspect}
                          </span>
                          {item.presetSlug && (
                            <span className="rounded-full border border-white/[0.2] bg-[#09090B]/80 px-2 py-0.5 text-[10px] font-semibold text-[#EFEFF1] backdrop-blur-[4px]">
                              {locale === 'ko' ? '프리셋' : 'Preset'}
                            </span>
                          )}
                        </div>
                        {item.referenceThumbs.length > 0 && (
                          <div className="pointer-events-none absolute bottom-3 left-3 flex -space-x-2">
                            {item.referenceThumbs.slice(0, 3).map((thumb, ti) => (
                              // eslint-disable-next-line @next/next/no-img-element -- public reference preview badge
                              <img
                                key={`${item.id}-thumb-${ti}`}
                                src={thumb}
                                alt=""
                                className="h-7 w-7 rounded-full border border-[#08080A] object-cover"
                              />
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                        <div>
                          <h3 className="line-clamp-1 text-sm font-semibold text-[#EFEFF1]">
                            {item.title}
                          </h3>
                          <p className="mt-0.5 text-xs text-[#EFEFF1]/55">@{item.authorHandle}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleRecreateItem(item)}
                            className="inline-flex min-h-9 flex-1 items-center justify-center rounded-full border border-white/[0.14] bg-[#17171C] px-3.5 text-xs font-semibold text-[#EFEFF1] transition-colors duration-[160ms] hover:border-white/[0.28]"
                          >
                            {item.medium === 'image' ? copy.recreateImageActionCta : copy.recreateActionCta}
                          </button>
                          <a
                            href={item.detailHref}
                            className="inline-flex min-h-9 items-center px-2.5 text-xs font-medium text-[#EFEFF1]/60 hover:text-[#EFEFF1]"
                          >
                            {copy.recreateDetailCta}
                          </a>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              ) : showcaseMedia ? (
                <div className="max-w-xs">
                  <figure
                    data-direct-hero-media
                    className="overflow-hidden rounded-[20px] border border-white/[0.08] bg-[#101013] p-3"
                  >
                    <div
                      className="overflow-hidden rounded-[12px] bg-[#17171C]"
                      style={{ aspectRatio: showcaseMedia.aspectCss }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- public showcase fallback */}
                      <img
                        src={showcaseMedia.posterSrc}
                        alt={showcaseMedia.title}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <figcaption className="mt-2 truncate text-xs text-[#EFEFF1]/70">
                      {showcaseMedia.title}
                    </figcaption>
                  </figure>
                </div>
              ) : (
                <p className="py-10 text-center text-xs text-[#EFEFF1]/55">
                  {copy.recreateEmptyLabel}
                </p>
              )
            ) : sessions.length > 0 ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {sessions.map((sess) => (
                  <button
                    key={sess.id}
                    type="button"
                    onClick={() => void selectSession(sess.id)}
                    className="flex items-center gap-3 rounded-[16px] border border-white/[0.08] bg-[#101013] p-3 text-left transition-colors duration-[160ms] hover:border-white/[0.22]"
                  >
                    {sess.lastThumbnailUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- user session preview
                      <img
                        src={sess.lastThumbnailUrl}
                        alt=""
                        className="h-14 w-14 shrink-0 rounded-[10px] object-cover"
                      />
                    ) : (
                      <span className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-[10px] border border-white/[0.08] bg-[#17171C] text-xs font-semibold text-[#EFEFF1]/55">
                        {sess.runCount}
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#EFEFF1]">
                        {sess.title || copy.sessionUntitled}
                      </p>
                      <p className="mt-1 text-xs text-[#EFEFF1]/55 tabular-nums">
                        {sess.runCount} runs
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <p className="py-10 text-center text-xs text-[#EFEFF1]/55">
                {copy.myProjectsEmptyLabel}
              </p>
            )}
          </section>
        </div>

        {/* Subtle 1-Line Bottom Creator Strip (replaces old upfront revenue hero) */}
        <footer className="mx-auto mt-12 flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-6 text-xs text-[#EFEFF1]/60">
          <span>{copy.bottomCreatorNote}</span>
          <a
            href={creatorWorkspaceHref}
            data-direct-workspace-cta
            className="font-semibold text-[#EFEFF1] underline-offset-4 hover:underline"
          >
            {copy.emptyDirectUploadCta}
          </a>
        </footer>
      </div>

      {/* Mobile Sidebar Overlay */}
      {mobileRailOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex bg-[#08080A]/75 backdrop-blur-[8px] lg:hidden"
        >
          <div className="h-full w-72 border-r border-white/[0.08] bg-[#101013]">
            <div className="flex justify-end px-4 pt-3">
              <button
                type="button"
                onClick={() => setMobileRailOpen(false)}
                className="inline-flex min-h-8 items-center rounded-full border border-white/[0.12] bg-[#17171C] px-3 text-xs font-semibold text-[#EFEFF1]"
              >
                {copy.closeLabel}
              </button>
            </div>
            {railContent}
          </div>
          <button
            type="button"
            aria-label={copy.closeLabel}
            onClick={() => setMobileRailOpen(false)}
            className="flex-1"
          />
        </div>
      )}

      {/* MCP Connection Dialog */}
      {mcpModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="freestyle-mcp-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#08080A]/75 p-4 backdrop-blur-[8px]"
        >
          <div className="w-full max-w-md rounded-[20px] border border-white/[0.12] bg-[#101013] p-6 text-[#EFEFF1]">
            <div className="flex items-start justify-between gap-3">
              <h2 id="freestyle-mcp-title" className="text-lg font-bold">
                {copy.mcpModalTitle}
              </h2>
              <button
                type="button"
                onClick={() => setMcpModalOpen(false)}
                aria-label={copy.closeLabel}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#17171C] text-xs text-[#EFEFF1]"
              >
                ✕
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#EFEFF1]/70">{copy.mcpModalDesc}</p>
            <div className="mt-4 rounded-[12px] border border-white/[0.08] bg-[#17171C] p-3 font-mono text-[11px] text-[#EFEFF1]/85">
              create_studio_project · list_studio_projects · run_studio_turn · fork_studio_version
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <a
                href="/creators/workspace"
                className="inline-flex min-h-10 items-center rounded-full bg-[#EFEFF1] px-4 text-xs font-bold text-[#09090B]"
              >
                {copy.mcpWorkspaceLinkLabel}
              </a>
            </div>
          </div>
        </div>
      )}

      <CreditPackModal
        open={topupModalOpen}
        locale={locale}
        signedIn={signedIn}
        sessionId={activeSession?.id ?? null}
        initialPackId={topupInitialPack}
        theme="dark"
        onClose={() => setTopupModalOpen(false)}
      />

      {activeSession && promoteState && (
        <PromoteModal
          key={`${promoteState.mode}-${promoteState.run.id}`}
          mode={promoteState.mode}
          locale={locale}
          sessionId={activeSession.id}
          sessionTitle={activeSession.title}
          run={promoteState.run}
          assets={assets}
          publishedTemplates={publishedTemplates}
          onClose={() => setPromoteState(null)}
        />
      )}
    </div>
  );
}
