'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  InstagramReelsBrandIcon,
  TikTokBrandIcon,
} from '@/components/a2ui/campaign-director-surface';
import type {
  A2uiCampaignChannel,
  A2uiCuratedFormatId,
  A2uiGoalIntent,
  A2uiIntakeStep,
  A2uiSelectionMode,
  A2uiTemplateRoute,
  CampaignBriefData,
  ChatQuickReply,
} from '@/lib/a2ui/catalog';
import { applyA2uiMessages, createInitialA2uiState, readSurfaceValue, type A2uiEngineState } from '@/lib/a2ui/reducer';
import {
  clearIntakeDraft,
  readIntakeDraft,
  writeIntakeDraft,
  type StoredIntakeDraft,
} from '@/lib/a2ui/intake-draft';
import {
  CAMPAIGN_CURATED_FORMATS,
  CAMPAIGN_DIRECTOR_SURFACE_ID,
  CAMPAIGN_STARTER_PRESETS,
  buildCampaignIntakeSurface,
  buildNextQuickReplies,
  compileProjectCreatePayloadFromA2ui,
  kstDaysAheadIso,
} from '@/lib/a2ui/surfaces/campaign-intake';
import { extractTextFromBriefFile, type IntakeBudgetBand } from '@/lib/brands/workspace/intake-brief';
import { BRAND_ATTACHMENT_DISPLAY_LIMITS } from '@/lib/brands/upload-limits-format';
import { scopedHref } from '@/lib/brands/workspace/selection';
import { getCampaignIntakeV2Copy } from '@/messages/campaign-intake-v2';
import s from './campaign-intake-flow.module.css';

type BrandAttachmentMime = keyof typeof BRAND_ATTACHMENT_DISPLAY_LIMITS;

const MAX_INTAKE_FILES = 8;
const INLINE_PREVIEW_MAX_BYTES = 900_000;
const ACCEPTED_FILE_INPUT =
  '.pdf,.pptx,.docx,.txt,.md,.csv,image/png,image/jpeg,image/webp,image/gif,video/mp4,video/quicktime,video/webm,audio/mpeg,audio/wav,audio/mp4,audio/ogg,audio/webm,audio/aac';

function fillCopy(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (full, key: string) =>
    key in vars ? String(vars[key]) : full,
  );
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const hex = () => Math.floor((1 + Math.random()) * 0x10000).toString(16).slice(1);
  return `${hex()}${hex()}-${hex()}-4${hex().slice(1)}-8${hex().slice(1)}-${hex()}${hex()}${hex()}`;
}

export interface IntakeSessionGuardState {
  dirty: boolean;
  submitting: boolean;
  attachedCount: number;
  createdProjectId: string | null;
}

export interface CampaignA2uiIntakeFlowProps {
  organizationId: string;
  organizationName: string;
  locale: 'ko' | 'en';
  canRequest: boolean;
  roomsOpen?: boolean;
  selfStudioClosed?: boolean;
  defaultContactValue?: string;
  initialStep?: A2uiIntakeStep;
  initialGoal?: A2uiGoalIntent;
  initialFormatId?: A2uiCuratedFormatId;
  initialTemplateRoute?: A2uiTemplateRoute;
  initialPrompt?: string;
  restoreDraft?: boolean;
  mode: 'page' | 'modal';
  onClose?: () => void;
  onSessionGuardChange?: (guard: IntakeSessionGuardState) => void;
  onCreated?: (projectId: string) => void;
}

interface AttachedBriefFile {
  id: string;
  uploadRequestId: string;
  file: File;
  name: string;
  mime: BrandAttachmentMime;
  sizeBytes: number;
  lastModified: number;
  kind: 'image' | 'video' | 'audio' | 'document';
  previewUrl: string | null;
  extractedText: string;
  inlineDataBase64?: string;
}

interface IntakeChatMessage {
  id: string;
  role: 'assistant' | 'user';
  text: string;
  attachments?: Array<{ name: string; kind: AttachedBriefFile['kind'] }>;
  quickReplies?: ChatQuickReply[];
  updatedFields?: string[];
}

const EXTENSION_TO_MIME: Record<string, BrandAttachmentMime> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const RAW_MIME_ALIASES: Record<string, BrandAttachmentMime> = {
  'audio/mp3': 'audio/mpeg',
  'audio/x-mpeg': 'audio/mpeg',
  'audio/x-wav': 'audio/wav',
  'audio/x-m4a': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'text/x-markdown': 'text/markdown',
};

export function normalizeAttachmentMime(file: { name: string; type: string }): BrandAttachmentMime | null {
  const rawType = file.type.trim().toLowerCase().split(';')[0] ?? '';
  if (rawType in RAW_MIME_ALIASES) {
    return RAW_MIME_ALIASES[rawType]!;
  }
  if (rawType in BRAND_ATTACHMENT_DISPLAY_LIMITS) {
    return rawType as BrandAttachmentMime;
  }
  const ext = file.name.toLowerCase().split('.').pop() ?? '';
  return EXTENSION_TO_MIME[ext] ?? null;
}

function fileKindOfMime(mime: BrandAttachmentMime): AttachedBriefFile['kind'] {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return 'document';
}

function needsTextExtraction(name: string, mime: BrandAttachmentMime): boolean {
  const lower = name.toLowerCase();
  return (
    mime === 'application/pdf' ||
    mime.startsWith('text/') ||
    mime.includes('officedocument') ||
    /\.(?:pdf|docx|pptx|hwpx|txt|md|csv)$/i.test(lower)
  );
}

function canInlineMedia(mime: BrandAttachmentMime): boolean {
  return mime.startsWith('image/') || mime.startsWith('audio/') || mime === 'application/pdf';
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export interface DirectorTurnPayloadAttachmentInput {
  name: string;
  mime: string;
  sizeBytes: number;
  extractedText?: string;
  inlineDataBase64?: string;
}

export function formatFileExtBadge(
  name: string,
  kind: 'image' | 'video' | 'audio' | 'document',
): string {
  const clean = name.trim().toLowerCase();
  const dot = clean.lastIndexOf('.');
  if (dot > 0 && dot < clean.length - 1) {
    const ext = clean.slice(dot + 1).replace(/[^a-z0-9]/g, '').toUpperCase();
    if (ext.length >= 2 && ext.length <= 4) return ext;
  }
  return kind === 'video' ? 'VID' : kind === 'audio' ? 'AUD' : kind === 'image' ? 'IMG' : 'DOC';
}

export function buildDirectorTurnPayload(input: {
  organizationId: string;
  locale: 'ko' | 'en';
  promptText: string;
  surfaceId: string;
  history: Array<{ role: 'assistant' | 'user'; text: string }>;
  currentBrief: Record<string, unknown>;
  unsentFiles: DirectorTurnPayloadAttachmentInput[];
}) {
  let inlineBytesBudget = 1_600_000;
  const attachments = input.unsentFiles.slice(0, 5).map((f) => {
    let b64: string | undefined;
    if (
      f.inlineDataBase64 &&
      f.inlineDataBase64.length <= 1_400_000 &&
      f.inlineDataBase64.length <= inlineBytesBudget
    ) {
      b64 = f.inlineDataBase64;
      inlineBytesBudget -= f.inlineDataBase64.length;
    }
    const trimmedExtract = f.extractedText?.trim();
    return {
      name: f.name.trim().slice(0, 160) || 'attachment',
      mime: f.mime,
      sizeBytes: f.sizeBytes,
      extractedText: trimmedExtract ? trimmedExtract.slice(0, 4000) : undefined,
      inlineDataBase64: b64,
    };
  });

  const history = input.history
    .slice(-6)
    .map((m) => ({
      role: m.role,
      text: m.text.trim().slice(0, 1200),
    }))
    .filter((m) => m.text.length > 0);

  return {
    organizationId: input.organizationId,
    locale: input.locale,
    promptText: input.promptText.trim().slice(0, 1600),
    surfaceId: input.surfaceId,
    history,
    currentBrief: input.currentBrief,
    attachments,
  };
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

type UploadResult =
  | { ok: true; attachmentId: string }
  | { ok: false; code?: string };

async function uploadIntakeAttachment(
  projectId: string,
  item: AttachedBriefFile,
): Promise<UploadResult> {
  const safeName = item.name.replace(/[\\/<>:"|?*]/g, '_').slice(0, 160) || 'attachment';
  const reserveRes = await fetch('/api/brand-workspace', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      operation: 'attachment.reserve',
      input: {
        projectId,
        purpose: 'workspace',
        requestId: item.uploadRequestId,
        name: safeName,
        mime: item.mime,
        sizeBytes: item.sizeBytes,
      },
    }),
  });
  const reserved = (await reserveRes.json().catch(() => null)) as
    | { ok?: boolean; id?: string; direct?: boolean; url?: string; code?: string }
    | null;
  if (!reserveRes.ok || !reserved?.ok || !reserved.id) {
    return { ok: false, code: reserved?.code };
  }

  const uploadUrl =
    reserved.direct && reserved.url ? reserved.url : `/api/brand-workspace/attachments/${reserved.id}`;
  const putRes = await fetch(uploadUrl, {
    method: reserved.direct ? 'PUT' : 'POST',
    headers: { 'Content-Type': item.mime },
    body: item.file,
  });
  if (!putRes.ok) {
    return { ok: false };
  }

  const completeRes = await fetch('/api/brand-workspace', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      operation: 'attachment.complete',
      input: { id: reserved.id },
    }),
  });
  const completed = (await completeRes.json().catch(() => null)) as { ok?: boolean; code?: string } | null;
  if (!completeRes.ok || !completed?.ok) {
    return { ok: false, code: completed?.code };
  }
  return { ok: true, attachmentId: reserved.id };
}

async function linkUploadedAttachments(projectId: string, attachmentIds: string[]): Promise<void> {
  if (attachmentIds.length === 0) return;
  await fetch('/api/brand-workspace', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      operation: 'intake.attachFiles',
      input: {
        projectId,
        attachmentIds: attachmentIds.slice(0, 10),
      },
    }),
  }).catch(() => undefined);
}

const STEP_ORDER: A2uiIntakeStep[] = ['goal', 'format', 'terms', 'chat'];

const BUDGET_ORDER: IntakeBudgetBand[] = [
  'under_300',
  '300_500',
  '500_1000',
  '1000_3000',
  'over_3000',
  'undecided',
];

const DIFFABLE_BRIEF_FIELDS = [
  'intent',
  'templateRoute',
  'formatId',
  'channels',
  'quantity',
  'budgetBand',
  'dueOn',
  'selectionMode',
] as const;

function buildBaseSurfaceState(props: CampaignA2uiIntakeFlowProps): A2uiEngineState {
  const safeInitialGoal =
    props.selfStudioClosed && props.initialGoal === 'own_template' ? 'viral_launch' : (props.initialGoal ?? 'viral_launch');
  const safeInitialRoute =
    props.selfStudioClosed && props.initialTemplateRoute === 'brand_owned'
      ? 'twings_curated'
      : props.initialTemplateRoute;
  const baseState = applyA2uiMessages(
    createInitialA2uiState(),
    buildCampaignIntakeSurface({
      locale: props.locale,
      intent: safeInitialGoal,
      promptText: props.initialPrompt ?? '',
      initialFormat: props.initialFormatId,
      organizationName: props.organizationName,
      defaultContactValue: props.defaultContactValue ?? '',
    }),
    'server',
  );
  if (!safeInitialRoute) return baseState;
  return applyA2uiMessages(
    baseState,
    [
      {
        version: '0.9',
        type: 'updateDataModel',
        surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
        path: '/brief/templateRoute',
        value: safeInitialRoute,
      },
    ],
    'server',
  );
}

export function sanitizePolicyMessages(
  messages: Parameters<typeof applyA2uiMessages>[1],
  selfStudioClosed?: boolean,
): Parameters<typeof applyA2uiMessages>[1] {
  if (!selfStudioClosed) return messages;
  return messages.map((msg) => {
    if (msg.type !== 'updateDataModel') return msg;
    if (msg.path === '/brief/templateRoute' && msg.value === 'brand_owned') {
      return { ...msg, value: 'twings_curated' };
    }
    if (msg.path === '/brief/intent' && msg.value === 'own_template') {
      return { ...msg, value: 'viral_launch' };
    }
    if (msg.path === '/brief' && msg.value && typeof msg.value === 'object' && !Array.isArray(msg.value)) {
      const obj = msg.value as Record<string, unknown>;
      if (obj.templateRoute === 'brand_owned' || obj.intent === 'own_template') {
        return {
          ...msg,
          value: {
            ...obj,
            ...(obj.templateRoute === 'brand_owned' ? { templateRoute: 'twings_curated' } : {}),
            ...(obj.intent === 'own_template' ? { intent: 'viral_launch' } : {}),
          },
        };
      }
    }
    return msg;
  });
}

function restoreSurfaceStateFromDraft(
  baseState: A2uiEngineState,
  draft: StoredIntakeDraft,
  defaultContactValue: string | undefined,
  selfStudioClosed?: boolean,
): A2uiEngineState {
  const mergedBrief: CampaignBriefData = {
    ...draft.brief,
    templateRoute:
      selfStudioClosed && draft.brief.templateRoute === 'brand_owned'
        ? 'twings_curated'
        : draft.brief.templateRoute,
    intent:
      selfStudioClosed && draft.brief.intent === 'own_template'
        ? 'viral_launch'
        : draft.brief.intent,
    contactValue: draft.brief.contactValue || (defaultContactValue ?? ''),
    attachedFileNames: [],
  };
  const withBrief = applyA2uiMessages(
    baseState,
    [
      {
        version: '0.9',
        type: 'updateDataModel',
        surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
        path: '/brief',
        value: mergedBrief,
      },
    ],
    'server',
  );
  const surface = withBrief.surfaces[CAMPAIGN_DIRECTOR_SURFACE_ID];
  if (!surface) return withBrief;
  return {
    surfaces: {
      ...withBrief.surfaces,
      [CAMPAIGN_DIRECTOR_SURFACE_ID]: {
        ...surface,
        touchedPaths: new Set(draft.touchedPaths),
      },
    },
  };
}

export function CampaignA2uiIntakeFlow(props: CampaignA2uiIntakeFlowProps) {
  const copy = getCampaignIntakeV2Copy(props.locale);

  const [draftHydrated, setDraftHydrated] = useState(false);
  const [restoredFromDraft, setRestoredFromDraft] = useState(false);
  const [reattachNames, setReattachNames] = useState<string[]>([]);

  const [step, setStep] = useState<A2uiIntakeStep>(() => props.initialStep ?? 'goal');

  const [a2uiState, setA2uiState] = useState<A2uiEngineState>(() => buildBaseSurfaceState(props));

  const surface = a2uiState.surfaces[CAMPAIGN_DIRECTOR_SURFACE_ID];
  const intent = readSurfaceValue<A2uiGoalIntent>(surface, '/brief/intent', 'viral_launch');
  const title = readSurfaceValue<string>(surface, '/brief/title', '');
  const summary = readSurfaceValue<string>(surface, '/brief/summary', '');
  const briefText = readSurfaceValue<string>(surface, '/brief/briefText', '');
  const templateRoute = readSurfaceValue<A2uiTemplateRoute>(surface, '/brief/templateRoute', 'twings_curated');
  const formatId = readSurfaceValue<A2uiCuratedFormatId>(surface, '/brief/formatId', 'someones_x');
  const channels = readSurfaceValue<A2uiCampaignChannel[]>(surface, '/brief/channels', ['instagram_reels', 'tiktok']);
  const quantity = readSurfaceValue<number>(surface, '/brief/quantity', 30);
  const budgetBand = readSurfaceValue<IntakeBudgetBand>(surface, '/brief/budgetBand', 'undecided');
  const dueOn = readSurfaceValue<string | null>(surface, '/brief/dueOn', null);
  const selectionMode = readSurfaceValue<A2uiSelectionMode>(surface, '/brief/selectionMode', 'brand_picks');
  const contactValue = readSurfaceValue<string>(surface, '/brief/contactValue', props.defaultContactValue ?? '');

  const [chatInput, setChatInput] = useState('');
  const [customQtyInput, setCustomQtyInput] = useState('');
  const [attachedFiles, setAttachedFiles] = useState<AttachedBriefFile[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);
  const [introAnalyzing, setIntroAnalyzing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitProgress, setSubmitProgress] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdProjectId, setCreatedProjectId] = useState<string | null>(null);
  const [updatedFields, setUpdatedFields] = useState<Set<string>>(() => new Set());

  const [chatMessages, setChatMessages] = useState<IntakeChatMessage[]>(() => {
    const startedChatFirst = props.initialStep === 'chat' && !props.initialPrompt?.trim();
    const introText = props.initialPrompt?.trim()
      ? fillCopy(copy.intro.withPrompt, { prompt: props.initialPrompt.trim().slice(0, 90) })
      : startedChatFirst
        ? copy.intro.chatFirst
        : copy.intro.default;
    return [
      {
        id: 'intro',
        role: 'assistant',
        text: introText,
      },
    ];
  });

  const userHasChattedRef = useRef(false);
  const requestIdRef = useRef<string | null>(null);
  const createAttemptedRef = useRef(false);
  const createdProjectIdRef = useRef<string | null>(null);
  const submittingRef = useRef(false);
  const redirectingRef = useRef(false);
  const analyzedFileIdsRef = useRef<Set<string>>(new Set());
  const uploadedAttachmentIdsRef = useRef<Map<string, string>>(new Map());
  const attachedFilesRef = useRef<AttachedBriefFile[]>(attachedFiles);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const contactInputRef = useRef<HTMLInputElement | null>(null);
  const previewUrlsRef = useRef<Set<string>>(new Set());
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [failedAttachments, setFailedAttachments] = useState<AttachedBriefFile[]>([]);

  const a2uiStateRef = useRef(a2uiState);
  a2uiStateRef.current = a2uiState;
  attachedFilesRef.current = attachedFiles;
  submittingRef.current = submitting;

  const roomCreated = createdProjectId !== null;
  const touchedCount = surface?.touchedPaths.size ?? 0;
  const isDirty = Boolean(
    !roomCreated &&
      (restoredFromDraft ||
        touchedCount > 0 ||
        chatMessages.length > 1 ||
        attachedFiles.length > 0 ||
        chatInput.trim().length > 0 ||
        Boolean(props.initialPrompt?.trim()) ||
        Boolean(props.initialFormatId)),
  );

  useEffect(() => {
    const urls = previewUrlsRef.current;
    return () => {
      for (const u of urls) URL.revokeObjectURL(u);
      urls.clear();
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages, chatBusy, introAnalyzing]);

  const onSessionGuardChangeRef = useRef(props.onSessionGuardChange);
  onSessionGuardChangeRef.current = props.onSessionGuardChange;

  useEffect(() => {
    onSessionGuardChangeRef.current?.({
      dirty: isDirty,
      submitting,
      attachedCount: attachedFiles.length,
      createdProjectId,
    });
  }, [attachedFiles.length, createdProjectId, isDirty, submitting]);

  // Warn before page/tab unload when work or files are queued in either modal or full-page mode
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (redirectingRef.current) return;
      if (submittingRef.current || attachedFilesRef.current.length > 0 || (isDirty && !createdProjectIdRef.current)) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  // Hydrate saved draft strictly on client mount to keep SSR hydration deterministic
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      props.restoreDraft === false ||
      Boolean(props.initialPrompt?.trim()) ||
      Boolean(props.initialFormatId)
    ) {
      setDraftHydrated(true);
      return;
    }
    const saved = readIntakeDraft(window.localStorage, props.organizationId);
    if (saved) {
      setStep(saved.step);
      setA2uiState((prev) =>
        restoreSurfaceStateFromDraft(prev, saved, props.defaultContactValue, props.selfStudioClosed),
      );
      if (saved.chatMessages.length > 0) {
        userHasChattedRef.current = saved.chatMessages.some((m) => m.role === 'user');
        setChatMessages(
          saved.chatMessages.map((m) => ({
            id: m.id,
            role: m.role,
            text: m.text,
            attachments: m.attachments,
            updatedFields: m.updatedFields,
          })),
        );
      }
      if (![10, 20, 30, 50, 100].includes(saved.brief.quantity)) {
        setCustomQtyInput(String(saved.brief.quantity));
      }
      setReattachNames(saved.pendingAttachmentNames);
      setRestoredFromDraft(true);
    }
    setDraftHydrated(true);
    // Run once on mount for this flow instance
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.organizationId]);

  // Auto-save serializable draft state per organization to localStorage
  useEffect(() => {
    if (!draftHydrated || typeof window === 'undefined') return;
    if (createdProjectId) {
      clearIntakeDraft(window.localStorage, props.organizationId);
      return;
    }
    if (!isDirty) return;
    const rawBrief = (surface?.dataModel.brief ?? null) as CampaignBriefData | null;
    if (!rawBrief) return;

    const timer = window.setTimeout(() => {
      writeIntakeDraft(window.localStorage, props.organizationId, {
        v: 1,
        step,
        brief: {
          ...rawBrief,
          briefText: chatInput.trim()
            ? (rawBrief.briefText ? `${rawBrief.briefText}\n${chatInput.trim()}` : chatInput.trim()).slice(-4000)
            : rawBrief.briefText,
          attachedFileNames: [],
        },
        touchedPaths: surface ? Array.from(surface.touchedPaths) : [],
        chatMessages: chatMessages.slice(-24).map((m) => ({
          id: m.id,
          role: m.role,
          text: m.text,
          attachments: m.attachments,
          updatedFields: m.updatedFields,
        })),
        pendingAttachmentNames:
          attachedFiles.length > 0 ? attachedFiles.map((f) => f.name) : reattachNames,
        savedAt: Date.now(),
      });
    }, 250);

    return () => window.clearTimeout(timer);
  }, [
    attachedFiles,
    chatInput,
    chatMessages,
    createdProjectId,
    draftHydrated,
    isDirty,
    props.organizationId,
    reattachNames,
    step,
    surface,
  ]);

  const liveQuickReplies = useMemo(
    () =>
      buildNextQuickReplies(
        { intent, templateRoute, formatId, channels, quantity, budgetBand, dueOn, selectionMode, briefText },
        props.locale,
      ),
    [briefText, budgetBand, channels, dueOn, formatId, intent, props.locale, quantity, selectionMode, templateRoute],
  );

  const flashUpdatedFields = useCallback((fields: string[]) => {
    if (fields.length === 0) return;
    setUpdatedFields(new Set(fields));
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => {
      setUpdatedFields(new Set());
    }, 4200);
  }, []);

  const setUserPointer = useCallback((path: string, value: unknown) => {
    if (createdProjectIdRef.current || submittingRef.current) return;
    if (!createAttemptedRef.current) {
      requestIdRef.current = null;
    }
    setErrorMsg(null);
    setA2uiState((prev) =>
      applyA2uiMessages(
        prev,
        [
          {
            version: '0.9',
            type: 'updateDataModel',
            surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
            path,
            value,
          },
        ],
        'user',
      ),
    );
  }, []);

  const syncAttachedNames = useCallback(
    (nextFiles: AttachedBriefFile[]) => {
      if (createdProjectIdRef.current) return;
      setA2uiState((prev) =>
        applyA2uiMessages(
          prev,
          [
            {
              version: '0.9',
              type: 'updateDataModel',
              surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
              path: '/brief/attachedFileNames',
              value: nextFiles.map((f) => f.name.slice(0, 160)),
            },
          ],
          'server',
        ),
      );
    },
    [],
  );

  // If user arrives with initialPrompt from Hero, automatically enrich via director non-destructively once
  const initialPromptRanRef = useRef(false);
  useEffect(() => {
    if (!draftHydrated || restoredFromDraft || !props.initialPrompt?.trim() || initialPromptRanRef.current) return;
    initialPromptRanRef.current = true;
    const prompt = props.initialPrompt.trim();
    const controller = new AbortController();
    let settled = false;
    setIntroAnalyzing(true);
    void (async () => {
      try {
        const res = await fetch('/api/brand-workspace/campaign-director', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            organizationId: props.organizationId,
            locale: props.locale,
            promptText: prompt.slice(0, 1600).trim(),
            surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
            currentBrief: {
              intent,
              templateRoute,
              formatId,
              channels,
              quantity,
              budgetBand,
              dueOn,
              selectionMode,
              title,
            },
          }),
          signal: controller.signal,
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok?: boolean;
          messages?: Parameters<typeof applyA2uiMessages>[1];
          reply?: string;
          quickReplies?: ChatQuickReply[];
        };
        if (controller.signal.aborted) return;
        if (json.ok && Array.isArray(json.messages)) {
          const safeMessages = sanitizePolicyMessages(json.messages ?? [], props.selfStudioClosed);
          setA2uiState((prev) => applyA2uiMessages(prev, safeMessages, 'director'));
          if (json.reply || json.quickReplies?.length) {
            setChatMessages((prev) =>
              prev.map((m) =>
                m.id === 'intro'
                  ? {
                      ...m,
                      text: json.reply || m.text,
                      quickReplies: json.quickReplies ?? m.quickReplies,
                    }
                  : m,
              ),
            );
          }
        }
      } catch {
        // Fallback already applied locally
      } finally {
        if (!controller.signal.aborted) {
          settled = true;
          setIntroAnalyzing(false);
        }
      }
    })();
    return () => {
      controller.abort();
      if (!settled) {
        initialPromptRanRef.current = false;
        setIntroAnalyzing(false);
      }
    };
    // Intentionally run once for initialPrompt launch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftHydrated, restoredFromDraft, props.initialPrompt, props.locale, props.organizationId, props.selfStudioClosed]);

  const activeFormatMeta = useMemo(
    () => CAMPAIGN_CURATED_FORMATS.find((f) => f.id === formatId) ?? CAMPAIGN_CURATED_FORMATS[0]!,
    [formatId],
  );

  const budgetLabel = useMemo(
    () => copy.budgetBands[budgetBand] ?? budgetBand,
    [budgetBand, copy.budgetBands],
  );

  const handleResetDraft = () => {
    if (submitting || roomCreated) return;
    if (typeof window !== 'undefined') {
      clearIntakeDraft(window.localStorage, props.organizationId);
    }
    for (const u of previewUrlsRef.current) URL.revokeObjectURL(u);
    previewUrlsRef.current.clear();
    analyzedFileIdsRef.current.clear();
    uploadedAttachmentIdsRef.current.clear();
    requestIdRef.current = null;
    createAttemptedRef.current = false;
    userHasChattedRef.current = false;
    setAttachedFiles([]);
    setFailedAttachments([]);
    setReattachNames([]);
    setRestoredFromDraft(false);
    setChatInput('');
    setCustomQtyInput('');
    setErrorMsg(null);
    setUpdatedFields(new Set());
    setStep('goal');
    setA2uiState(
      buildBaseSurfaceState({
        ...props,
        initialPrompt: undefined,
        initialFormatId: undefined,
        initialGoal: 'viral_launch',
        initialTemplateRoute: 'twings_curated',
      }),
    );
    setChatMessages([
      {
        id: 'intro',
        role: 'assistant',
        text: copy.intro.default,
      },
    ]);
  };

  const handleSelectGoal = (goal: A2uiGoalIntent | 'chat_first') => {
    if (submitting || roomCreated) return;
    setErrorMsg(null);
    if (goal === 'chat_first') {
      setChatMessages((prev) =>
        prev.map((m) => (m.id === 'intro' && !userHasChattedRef.current ? { ...m, text: copy.intro.chatFirst } : m)),
      );
      setStep('chat');
      return;
    }
    const preset = CAMPAIGN_STARTER_PRESETS.find((p) => p.id === goal) ?? CAMPAIGN_STARTER_PRESETS[0]!;
    const route =
      props.selfStudioClosed && preset.templateRoute === 'brand_owned'
        ? 'twings_curated'
        : preset.templateRoute;
    setA2uiState((prev) =>
      applyA2uiMessages(
        prev,
        [
          { version: '0.9', type: 'updateDataModel', surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID, path: '/brief/intent', value: goal },
          {
            version: '0.9',
            type: 'updateDataModel',
            surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
            path: '/brief/templateRoute',
            value: route,
          },
          {
            version: '0.9',
            type: 'updateDataModel',
            surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
            path: '/brief/formatId',
            value: preset.formatId,
          },
          {
            version: '0.9',
            type: 'updateDataModel',
            surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
            path: '/brief/title',
            value: props.organizationName
              ? `${props.organizationName} · ${preset[props.locale].title}`.slice(0, 120)
              : preset[props.locale].title,
          },
          {
            version: '0.9',
            type: 'updateDataModel',
            surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
            path: '/brief/summary',
            value: preset[props.locale].summary,
          },
        ],
        'user',
      ),
    );
    setStep(route === 'brand_owned' ? 'terms' : 'format');
  };

  const handleAddFiles = useCallback(
    async (fileList: FileList | File[]) => {
      if (submittingRef.current || createdProjectIdRef.current) return;
      const incoming = Array.from(fileList);
      if (incoming.length === 0) return;
      setErrorMsg(null);
      setReattachNames([]);

      const existingCount = attachedFilesRef.current.length;
      if (existingCount >= MAX_INTAKE_FILES) {
        setErrorMsg(fillCopy(copy.fileValidation.maxFiles, { max: MAX_INTAKE_FILES }));
        return;
      }

      const existingKeys = new Set(
        attachedFilesRef.current.map((f) => `${f.name}::${f.sizeBytes}::${f.lastModified}`),
      );
      const remainingSlots = MAX_INTAKE_FILES - existingCount;
      const added: AttachedBriefFile[] = [];
      let hitCapacityLimit = false;

      for (const f of incoming) {
        if (added.length >= remainingSlots) {
          hitCapacityLimit = true;
          break;
        }
        const dupKey = `${f.name}::${f.size}::${f.lastModified}`;
        if (existingKeys.has(dupKey)) {
          setErrorMsg(fillCopy(copy.fileValidation.duplicate, { name: f.name }));
          continue;
        }
        const mime = normalizeAttachmentMime(f);
        if (!mime) {
          setErrorMsg(fillCopy(copy.fileValidation.unsupported, { name: f.name }));
          continue;
        }
        const limit = BRAND_ATTACHMENT_DISPLAY_LIMITS[mime];
        if (f.size <= 0 || f.size > limit) {
          setErrorMsg(
            fillCopy(copy.fileValidation.sizeExceeded, {
              name: f.name,
              limitMb: Math.round(limit / 1_048_576),
            }),
          );
          continue;
        }

        const kind = fileKindOfMime(mime);
        let previewUrl: string | null = null;
        if (kind === 'image') {
          previewUrl = URL.createObjectURL(f);
          previewUrlsRef.current.add(previewUrl);
        }

        let extractedText = '';
        let inlineDataBase64: string | undefined;
        // Skip reading large video files into JS heap when neither text extraction nor inline binary applies
        const shouldReadForExtract = needsTextExtraction(f.name, mime);
        const shouldReadForInline = f.size <= INLINE_PREVIEW_MAX_BYTES && canInlineMedia(mime);
        if (shouldReadForExtract || shouldReadForInline) {
          try {
            const buf = new Uint8Array(await f.arrayBuffer());
            if (shouldReadForExtract) {
              extractedText = await extractTextFromBriefFile(f.name, mime, buf);
            }
            if (shouldReadForInline) {
              inlineDataBase64 = bytesToBase64(buf);
            }
          } catch {
            // Non-fatal client read failure; upload will still read File directly
          }
        }

        existingKeys.add(dupKey);
        added.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          uploadRequestId: makeUuid(),
          file: f,
          name: f.name,
          mime,
          sizeBytes: f.size,
          lastModified: f.lastModified,
          kind,
          previewUrl,
          extractedText,
          inlineDataBase64,
        });
      }

      if (hitCapacityLimit) {
        setErrorMsg(fillCopy(copy.fileValidation.maxFiles, { max: MAX_INTAKE_FILES }));
      }

      if (added.length > 0) {
        setAttachedFiles((prev) => {
          const next = [...prev, ...added].slice(0, MAX_INTAKE_FILES);
          syncAttachedNames(next);
          return next;
        });
      }
    },
    [copy.fileValidation, syncAttachedNames],
  );

  const removeAttachedFile = (id: string) => {
    if (submitting || roomCreated) return;
    analyzedFileIdsRef.current.delete(id);
    setFailedAttachments((prev) => prev.filter((f) => f.id !== id));
    setAttachedFiles((prev) => {
      const removed = prev.find((f) => f.id === id);
      if (removed?.previewUrl) {
        URL.revokeObjectURL(removed.previewUrl);
        previewUrlsRef.current.delete(removed.previewUrl);
      }
      const next = prev.filter((f) => f.id !== id);
      syncAttachedNames(next);
      return next;
    });
  };

  const sendChatTurn = useCallback(
    async (text: string, overrideFiles?: AttachedBriefFile[], patchOverride?: ChatQuickReply['patch']) => {
      if (submittingRef.current || createdProjectIdRef.current) return;
      const trimmed = text.trim();
      const sourceFiles = overrideFiles ?? attachedFiles;
      const unsentFiles = sourceFiles.filter((f) => !analyzedFileIdsRef.current.has(f.id));
      if (!trimmed && unsentFiles.length === 0) return;

      userHasChattedRef.current = true;
      const userText =
        trimmed || fillCopy(copy.chat.uploadedCountFallback, { count: unsentFiles.length });

      const hasPatchKeys = Boolean(patchOverride && Object.keys(patchOverride).length > 0);
      const nextBriefText = patchOverride?.briefText
        ? (briefText ? `${briefText}\n${patchOverride.briefText}` : patchOverride.briefText).slice(-3900)
        : trimmed && !hasPatchKeys
          ? (briefText ? `${briefText}\n${trimmed}` : trimmed).slice(-3900)
          : briefText;

      const prevBriefSnapshot = {
        intent,
        templateRoute,
        formatId,
        channels,
        quantity,
        budgetBand,
        dueOn,
        selectionMode,
        title,
        summary,
      };

      const nextCurrentBrief = {
        intent,
        templateRoute,
        formatId,
        channels,
        quantity: patchOverride?.quantity ?? quantity,
        budgetBand: patchOverride?.budgetBand ?? budgetBand,
        dueOn: patchOverride?.dueOn !== undefined ? patchOverride.dueOn : dueOn,
        selectionMode: patchOverride?.selectionMode ?? selectionMode,
        title,
        summary,
        briefText: nextBriefText,
      };

      if (hasPatchKeys && patchOverride) {
        const patchEntries: Array<[string, unknown]> = [
          ['/brief/dueOn', patchOverride.dueOn],
          ['/brief/budgetBand', patchOverride.budgetBand],
          ['/brief/briefText', patchOverride.briefText ? nextBriefText : undefined],
          ['/brief/selectionMode', patchOverride.selectionMode],
          ['/brief/quantity', patchOverride.quantity],
        ];
        const msgs = patchEntries
          .filter(([, v]) => v !== undefined)
          .map(([path, value]) => ({
            version: '0.9' as const,
            type: 'updateDataModel' as const,
            surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
            path,
            value,
          }));
        if (msgs.length > 0) {
          setA2uiState((prev) => applyA2uiMessages(prev, msgs, 'user'));
        }
      } else if (trimmed) {
        setUserPointer('/brief/briefText', nextBriefText);
      }

      const payload = buildDirectorTurnPayload({
        organizationId: props.organizationId,
        locale: props.locale,
        promptText: userText,
        surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
        history: chatMessages,
        currentBrief: nextCurrentBrief,
        unsentFiles,
      });

      const nextUserMsg: IntakeChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: userText,
        attachments:
          unsentFiles.length > 0 ? unsentFiles.map((f) => ({ name: f.name, kind: f.kind })) : undefined,
      };
      setChatMessages((prev) => [...prev, nextUserMsg]);
      setChatInput('');
      if (composerRef.current) {
        composerRef.current.style.height = 'auto';
      }
      setChatBusy(true);
      setErrorMsg(null);

      try {
        const res = await fetch('/api/brand-workspace/campaign-director', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(payload),
        });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          code?: string;
          messages?: Parameters<typeof applyA2uiMessages>[1];
          reply?: string;
          quickReplies?: ChatQuickReply[];
        } | null;

        if (res.ok && json?.ok && Array.isArray(json.messages)) {
          for (const f of unsentFiles.slice(0, 5)) {
            analyzedFileIdsRef.current.add(f.id);
          }
          const incomingMsgs = sanitizePolicyMessages(json.messages, props.selfStudioClosed);
          const changedFields: string[] = [];
          const candidateAfter = applyA2uiMessages(a2uiStateRef.current, incomingMsgs, 'chat_director');
          const afterSurf = candidateAfter.surfaces[CAMPAIGN_DIRECTOR_SURFACE_ID];
          for (const fieldKey of DIFFABLE_BRIEF_FIELDS) {
            const beforeVal = JSON.stringify(prevBriefSnapshot[fieldKey]);
            const afterVal = JSON.stringify(readSurfaceValue(afterSurf, `/brief/${fieldKey}`, prevBriefSnapshot[fieldKey]));
            if (beforeVal !== afterVal) {
              changedFields.push(fieldKey);
            }
          }
          if (changedFields.length > 0) {
            flashUpdatedFields(changedFields);
          }

          setA2uiState((prev) => applyA2uiMessages(prev, incomingMsgs, 'chat_director'));
          setChatMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}`,
              role: 'assistant',
              text: json.reply || copy.chat.assistantDefaultReply,
              quickReplies: json.quickReplies,
              updatedFields: changedFields,
            },
          ]);
        } else {
          if (res.status === 413) {
            for (const f of unsentFiles.slice(0, 5)) {
              analyzedFileIdsRef.current.add(f.id);
            }
          }
          setChatMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}`,
              role: 'assistant',
              text:
                res.status === 413
                  ? copy.chat.payloadTooLarge
                  : res.status === 429
                    ? copy.chat.rateLimited
                    : copy.chat.delayedFallback,
              quickReplies: buildNextQuickReplies(nextCurrentBrief, props.locale),
            },
          ]);
        }
      } catch {
        setChatMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: copy.chat.networkPaused,
          },
        ]);
      } finally {
        setChatBusy(false);
      }
    },
    [
      attachedFiles,
      briefText,
      budgetBand,
      channels,
      chatMessages,
      copy.chat,
      dueOn,
      flashUpdatedFields,
      formatId,
      intent,
      props.locale,
      props.organizationId,
      props.selfStudioClosed,
      quantity,
      selectionMode,
      setUserPointer,
      summary,
      templateRoute,
      title,
    ],
  );

  const handleChatSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (chatBusy || submitting || roomCreated) return;
    void sendChatTurn(chatInput);
  };

  const handleComposerChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setChatInput(val);
    const el = e.target;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  };

  const handleComposerKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!chatBusy && !submitting && !roomCreated && (chatInput.trim() || hasUnsentFiles)) {
        void sendChatTurn(chatInput);
      }
    }
  };

  const handleComposerPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = e.clipboardData?.files;
    if (files && files.length > 0) {
      e.preventDefault();
      void handleAddFiles(files);
    }
  };

  const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      void handleAddFiles(e.target.files);
    }
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void handleAddFiles(e.dataTransfer.files);
    }
  };

  const destinationUrlFor = (projectId: string) => {
    const base = props.roomsOpen === false ? `/brand/projects/${projectId}` : `/brand/rooms/${projectId}`;
    return scopedHref(base, { id: props.organizationId });
  };

  const handleFinalSubmit = async () => {
    if (!props.canRequest || submitting || !surface) return;
    if (!requestIdRef.current) {
      requestIdRef.current = makeUuid();
    }

    const pendingChatInput = chatInput.trim();
    const compiled = compileProjectCreatePayloadFromA2ui({
      organizationId: props.organizationId,
      requestId: requestIdRef.current,
      dataModel: surface.dataModel,
      locale: props.locale,
      selfStudioClosed: props.selfStudioClosed,
      attachedFileNames: attachedFiles.map((f) => f.name),
      pendingChatInput,
    });

    if (!compiled.ok) {
      setErrorMsg(compiled.message);
      setStep('chat');
      if (compiled.field === 'title') setTimeout(() => titleInputRef.current?.focus(), 40);
      if (compiled.field === 'contactValue') setTimeout(() => contactInputRef.current?.focus(), 40);
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      let projectId = createdProjectIdRef.current;
      if (!projectId) {
        createAttemptedRef.current = true;
        setSubmitProgress(copy.submit.creatingRoom);
        const res = await fetch('/api/brand-workspace', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            operation: 'project.create',
            input: compiled.payload,
          }),
        });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          id?: string;
          code?: string;
        } | null;
        if (!res.ok || !json?.ok || typeof json.id !== 'string') {
          if (res.status >= 400 && res.status < 500) {
            createAttemptedRef.current = false;
            requestIdRef.current = null;
          }
          if (res.status === 429 || json?.code === 'rate_limited') {
            setErrorMsg(copy.submit.rateLimitedError);
          } else if (res.status === 403 || json?.code === 'forbidden') {
            setErrorMsg(copy.submit.forbiddenError);
          } else {
            setErrorMsg(copy.submit.createError);
          }
          return;
        }
        projectId = json.id;
        createdProjectIdRef.current = projectId;
        setCreatedProjectId(projectId);
        if (typeof window !== 'undefined') {
          clearIntakeDraft(window.localStorage, props.organizationId);
        }
      }

      const queue = attachedFiles.filter((f) => !uploadedAttachmentIdsRef.current.has(f.id));
      if (queue.length > 0) {
        const failed: AttachedBriefFile[] = [];
        let quotaFailure = false;
        let invalidFailure = false;

        for (let i = 0; i < queue.length; i++) {
          const item = queue[i]!;
          setSubmitProgress(
            fillCopy(copy.submit.uploadingAttachment, { current: i + 1, total: queue.length }),
          );
          const outcome = await uploadIntakeAttachment(projectId, item).catch(
            (): UploadResult => ({ ok: false }),
          );
          if (outcome.ok) {
            uploadedAttachmentIdsRef.current.set(item.id, outcome.attachmentId);
          } else {
            failed.push(item);
            if (outcome.code === 'storage_quota_exceeded') quotaFailure = true;
            if (outcome.code === 'invalid') invalidFailure = true;
          }
        }
        if (failed.length > 0) {
          setFailedAttachments(failed);
          const names = failed.map((f) => f.name).join(', ');
          if (quotaFailure) {
            setErrorMsg(fillCopy(copy.submit.uploadQuotaError, { names }));
          } else if (invalidFailure) {
            setErrorMsg(fillCopy(copy.submit.uploadInvalidError, { names }));
          } else {
            setErrorMsg(fillCopy(copy.submit.partialUploadError, { names }));
          }
          return;
        }
        setFailedAttachments([]);
      }

      const linkedIds = Array.from(uploadedAttachmentIdsRef.current.values());
      if (linkedIds.length > 0) {
        await linkUploadedAttachments(projectId, linkedIds);
      }

      if (typeof window !== 'undefined') {
        clearIntakeDraft(window.localStorage, props.organizationId);
      }
      props.onCreated?.(projectId);
      const nextUrl = destinationUrlFor(projectId);
      if (typeof window !== 'undefined') {
        redirectingRef.current = true;
        window.location.assign(nextUrl);
      }
    } catch {
      setErrorMsg(copy.submit.networkError);
    } finally {
      if (!redirectingRef.current) {
        setSubmitting(false);
        setSubmitProgress(null);
      }
    }
  };

  const handleSkipFailedAttachments = async () => {
    const pid = createdProjectIdRef.current;
    if (!pid || submitting) return;
    setSubmitting(true);
    setSubmitProgress(copy.submit.submitting);
    const linkedIds = Array.from(uploadedAttachmentIdsRef.current.values());
    if (linkedIds.length > 0) {
      await linkUploadedAttachments(pid, linkedIds);
    }
    if (typeof window !== 'undefined') {
      clearIntakeDraft(window.localStorage, props.organizationId);
    }
    props.onCreated?.(pid);
    const nextUrl = destinationUrlFor(pid);
    if (typeof window !== 'undefined') {
      redirectingRef.current = true;
      window.location.assign(nextUrl);
    }
  };

  const toggleChannel = (channel: A2uiCampaignChannel) => {
    if (submitting || roomCreated) return;
    const has = channels.includes(channel);
    if (has && channels.length === 1) return;
    setUserPointer('/brief/channels', has ? channels.filter((c) => c !== channel) : [...channels, channel]);
  };

  const handleCustomQtyChange = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setCustomQtyInput(raw);
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 1 && n <= 500) {
      setUserPointer('/brief/quantity', n);
    }
  };

  const hasUnsentFiles = attachedFiles.some((f) => !analyzedFileIdsRef.current.has(f.id));
  const filesUnitText =
    attachedFiles.length === 1 ? copy.summary.filesUnitSingle : copy.summary.filesUnit;
  const minDueIso = kstDaysAheadIso(0);

  return (
    <div
      className={[s.flowRoot, props.mode === 'modal' ? s.flowModal : s.flowPage].join(' ')}
      data-a2ui-intake-flow="true"
      data-current-step={step}
      data-room-created={roomCreated ? 'true' : 'false'}
    >
      <div className={s.topRow}>
        <nav className={s.stepper} aria-label={copy.nav.stepperAriaLabel}>
          {STEP_ORDER.map((stepId) => {
            const item = copy.steps[stepId];
            const isCurrent = stepId === step;
            return (
              <button
                key={stepId}
                type="button"
                className={s.stepTab}
                data-active={isCurrent ? 'true' : 'false'}
                data-step-tab={stepId}
                disabled={submitting || roomCreated}
                onClick={() => setStep(stepId)}
              >
                <span className={s.stepNum}>{item.num}</span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {props.onClose ? (
          <button
            type="button"
            className={s.closeBtn}
            disabled={submitting}
            onClick={props.onClose}
            aria-label={copy.nav.closeAriaLabel}
            data-intake-close-btn="true"
          >
            ✕
          </button>
        ) : null}
      </div>

      {restoredFromDraft && !roomCreated ? (
        <div className={s.draftBanner} data-intake-draft-banner="true">
          <div className={s.draftBannerCopy}>
            <span>{copy.draft.restoredBadge}</span>
            {reattachNames.length > 0 ? (
              <span className={s.draftReattachHint}>
                {fillCopy(copy.draft.reattachNotice, { names: reattachNames.join(', ') })}
                <button
                  type="button"
                  className={s.draftDismissBtn}
                  onClick={() => setReattachNames([])}
                  aria-label={copy.draft.dismissReattachAria}
                >
                  ×
                </button>
              </span>
            ) : null}
          </div>
          <button
            type="button"
            className={s.ghostBtn}
            onClick={handleResetDraft}
            disabled={submitting}
            data-intake-reset-draft="true"
          >
            {copy.draft.resetBtn}
          </button>
        </div>
      ) : null}

      {step === 'goal' ? (
        <section className={s.phaseCard} data-intake-step="goal">
          <div className={s.phaseHead}>
            <h2 className={s.phaseTitle}>{copy.stepGoal.title}</h2>
            <p className={s.phaseSub}>{copy.stepGoal.subtitle}</p>
          </div>

          <div className={s.goalGrid}>
            {CAMPAIGN_STARTER_PRESETS.filter(
              (preset) => !props.selfStudioClosed || preset.id !== 'own_template',
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={s.choiceCard}
                data-selected={intent === preset.id ? 'true' : 'false'}
                data-goal-choice={preset.id}
                onClick={() => handleSelectGoal(preset.id)}
              >
                <span className={s.choiceTitle}>{preset[props.locale].label}</span>
                <span className={s.choiceDesc}>{preset[props.locale].hint}</span>
                <span className={s.choiceArrow}>→</span>
              </button>
            ))}

            <button
              type="button"
              className={`${s.choiceCard} ${s.choiceCardAccent}`}
              data-goal-choice="chat_first"
              onClick={() => handleSelectGoal('chat_first')}
            >
              <span className={s.choiceTitle}>{copy.stepGoal.chatFirstTitle}</span>
              <span className={s.choiceDesc}>{copy.stepGoal.chatFirstDesc}</span>
              <span className={s.choiceArrow}>→</span>
            </button>
          </div>
        </section>
      ) : null}

      {step === 'format' ? (
        <section className={s.phaseCard} data-intake-step="format">
          <div className={s.phaseHead}>
            <h2 className={s.phaseTitle}>{copy.stepFormat.title}</h2>
            <p className={s.phaseSub}>{copy.stepFormat.subtitle}</p>
          </div>

          <div className={s.routePills} role="group" aria-label={copy.stepFormat.routeAriaLabel}>
            <button
              type="button"
              className={s.routePill}
              data-selected={templateRoute === 'twings_curated' ? 'true' : 'false'}
              data-route-choice="twings_curated"
              onClick={() => setUserPointer('/brief/templateRoute', 'twings_curated')}
            >
              {copy.stepFormat.routeCurated}
            </button>
            {!props.selfStudioClosed ? (
              <button
                type="button"
                className={s.routePill}
                data-selected={templateRoute === 'brand_owned' ? 'true' : 'false'}
                data-route-choice="brand_owned"
                onClick={() => {
                  setUserPointer('/brief/templateRoute', 'brand_owned');
                  setStep('terms');
                }}
              >
                {copy.stepFormat.routeBrandOwned}
              </button>
            ) : null}
          </div>

          <div className={s.formatGrid}>
            {CAMPAIGN_CURATED_FORMATS.map((fmt) => {
              const selected = templateRoute === 'twings_curated' && formatId === fmt.id;
              return (
                <button
                  key={fmt.id}
                  type="button"
                  className={s.formatCard}
                  data-selected={selected ? 'true' : 'false'}
                  data-format-choice={fmt.id}
                  onClick={() => {
                    setUserPointer('/brief/templateRoute', 'twings_curated');
                    setUserPointer('/brief/formatId', fmt.id);
                    setStep('terms');
                  }}
                >
                  <div className={s.formatThumb}>
                    <img src={fmt.posterUrl} alt={fmt[props.locale].title} className={s.formatImg} />
                  </div>
                  <div className={s.formatMeta}>
                    <span className={s.formatName}>{fmt[props.locale].title}</span>
                    <span className={s.formatDesc}>{fmt[props.locale].summary}</span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className={s.phaseFooter}>
            <button type="button" className={s.ghostBtn} onClick={() => setStep('goal')}>
              ← {copy.nav.back}
            </button>
            <button
              type="button"
              className="bs-btn"
              data-variant="solid"
              data-size="sm"
              onClick={() => setStep('terms')}
            >
              {copy.stepFormat.nextTerms} →
            </button>
          </div>
        </section>
      ) : null}

      {step === 'terms' ? (
        <section className={s.phaseCard} data-intake-step="terms">
          <div className={s.phaseHead}>
            <h2 className={s.phaseTitle}>{copy.stepTerms.title}</h2>
            <p className={s.phaseSub}>{copy.stepTerms.subtitle}</p>
          </div>

          <div className={s.termsStack}>
            <div className={s.termGroup}>
              <span className={s.termLabel}>{copy.stepTerms.channelsLabel}</span>
              <div className={s.pillRow}>
                <button
                  type="button"
                  className={s.optionPill}
                  aria-pressed={channels.includes('instagram_reels')}
                  data-selected={channels.includes('instagram_reels') ? 'true' : 'false'}
                  data-term-channel="instagram_reels"
                  onClick={() => toggleChannel('instagram_reels')}
                >
                  <InstagramReelsBrandIcon size={16} />
                  <span>{copy.stepTerms.igReels}</span>
                </button>
                <button
                  type="button"
                  className={s.optionPill}
                  aria-pressed={channels.includes('tiktok')}
                  data-selected={channels.includes('tiktok') ? 'true' : 'false'}
                  data-term-channel="tiktok"
                  onClick={() => toggleChannel('tiktok')}
                >
                  <TikTokBrandIcon size={16} />
                  <span>{copy.stepTerms.tiktok}</span>
                </button>
              </div>
            </div>

            <div className={s.termGroup}>
              <span className={s.termLabel}>{copy.stepTerms.volumeLabel}</span>
              <div className={s.pillRow}>
                {[10, 20, 30, 50, 100].map((num) => (
                  <button
                    key={num}
                    type="button"
                    className={s.optionPill}
                    data-selected={quantity === num ? 'true' : 'false'}
                    data-term-qty={num}
                    onClick={() => {
                      setCustomQtyInput('');
                      setUserPointer('/brief/quantity', num);
                    }}
                  >
                    {num}{copy.stepTerms.unitReels}
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={500}
                  inputMode="numeric"
                  value={customQtyInput}
                  onChange={handleCustomQtyChange}
                  onBlur={() => {
                    const n = Number(customQtyInput);
                    if (customQtyInput && (!Number.isFinite(n) || n < 1 || n > 500)) {
                      setCustomQtyInput(String(quantity));
                    }
                  }}
                  placeholder={copy.stepTerms.customVolumePlaceholder}
                  aria-label={copy.stepTerms.customVolumeAriaLabel}
                  className={s.customQtyInput}
                  data-term-qty-custom="true"
                />
              </div>
            </div>

            <div className={s.termGroup}>
              <span className={s.termLabel}>{copy.stepTerms.budgetLabel}</span>
              <div className={s.pillRow}>
                {BUDGET_ORDER.map((bId) => (
                  <button
                    key={bId}
                    type="button"
                    className={s.optionPill}
                    data-selected={budgetBand === bId ? 'true' : 'false'}
                    data-term-budget={bId}
                    onClick={() => setUserPointer('/brief/budgetBand', bId)}
                  >
                    {copy.budgetBands[bId]}
                  </button>
                ))}
              </div>
            </div>

            <div className={s.termGroup}>
              <span className={s.termLabel}>{copy.stepTerms.approvalLabel}</span>
              <div className={s.dualChoiceRow}>
                <button
                  type="button"
                  className={s.choiceTile}
                  data-selected={selectionMode === 'brand_picks' ? 'true' : 'false'}
                  data-term-approval="brand_picks"
                  onClick={() => setUserPointer('/brief/selectionMode', 'brand_picks')}
                >
                  <strong>{copy.stepTerms.brandPicksTitle}</strong>
                  <span>{copy.stepTerms.brandPicksDesc}</span>
                </button>
                <button
                  type="button"
                  className={s.choiceTile}
                  data-selected={selectionMode === 'studio_picks' ? 'true' : 'false'}
                  data-term-approval="studio_picks"
                  onClick={() => setUserPointer('/brief/selectionMode', 'studio_picks')}
                >
                  <strong>{copy.stepTerms.studioPicksTitle}</strong>
                  <span>{copy.stepTerms.studioPicksDesc}</span>
                </button>
              </div>
            </div>
          </div>

          <div className={s.phaseFooter}>
            <button type="button" className={s.ghostBtn} onClick={() => setStep('format')}>
              ← {copy.nav.back}
            </button>
            <div className={s.footerActions}>
              <button
                type="button"
                className="bs-btn"
                data-variant="solid"
                data-size="sm"
                data-intake-go-chat="true"
                onClick={() => setStep('chat')}
              >
                {copy.stepTerms.nextChat} →
              </button>
            </div>
          </div>
        </section>
      ) : null}

      {step === 'chat' ? (
        <div className={s.chatWorkspace} data-intake-step="chat">
          <div className={s.chatPaneWrap}>
            <section
              className={[s.chatColumn, dragOver ? s.chatDropActive : ''].join(' ')}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={(e) => {
                if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                setDragOver(false);
              }}
              onDrop={handleDrop}
              aria-label={copy.chat.ariaLabel}
            >
              <div
                className={s.chatMessages}
                ref={chatScrollRef}
                data-a2ui-chat-log="true"
                aria-live="polite"
              >
                {(() => {
                  const lastAssistantIdx = chatMessages.map((m) => m.role).lastIndexOf('assistant');
                  return chatMessages.map((msg, idx) => {
                    const effectiveReplies =
                      msg.id === 'intro' && !userHasChattedRef.current
                        ? liveQuickReplies
                        : msg.quickReplies;
                    return (
                      <div
                        key={msg.id}
                        className={msg.role === 'assistant' ? s.bubbleAssistant : s.bubbleUser}
                        data-chat-role={msg.role}
                      >
                        {msg.id === 'intro' && introAnalyzing ? (
                          <p className={s.analyzingHint} data-intro-analyzing="true">
                            {copy.intro.analyzingPrompt}
                          </p>
                        ) : null}

                        <p className={s.bubbleText}>{msg.text}</p>

                        {msg.updatedFields && msg.updatedFields.length > 0 ? (
                          <span className={s.updatedTag} data-chat-updated-brief="true">
                            ✓ {copy.chat.updatedBriefTag}
                          </span>
                        ) : null}

                        {msg.attachments && msg.attachments.length > 0 ? (
                          <div className={s.msgFileChips}>
                            {msg.attachments.map((att, attIdx) => (
                              <span key={`${att.name}-${attIdx}`} className={s.msgFilePill}>
                                <span className={s.msgFileBadge}>
                                  {formatFileExtBadge(att.name, att.kind)}
                                </span>
                                <span>{att.name}</span>
                              </span>
                            ))}
                          </div>
                        ) : null}

                        {idx === lastAssistantIdx &&
                        msg.role === 'assistant' &&
                        effectiveReplies &&
                        effectiveReplies.length > 0 ? (
                          <div className={s.quickRepliesRow} data-a2ui-quick-replies="true">
                            {effectiveReplies.map((qr) => (
                              <button
                                key={qr.id}
                                type="button"
                                className={s.quickReplyChip}
                                disabled={chatBusy || submitting || roomCreated}
                                data-quick-reply-id={qr.id}
                                onClick={() => void sendChatTurn(qr.label, undefined, qr.patch)}
                              >
                                <span>{qr.label}</span>
                                {qr.hint ? <span className={s.quickReplyHint}>{qr.hint}</span> : null}
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    );
                  });
                })()}

                {chatBusy ? (
                  <div className={s.bubbleAssistant} data-chat-typing="true">
                    <p className={s.bubbleMuted}>{copy.chat.typing}</p>
                  </div>
                ) : null}
              </div>

              {attachedFiles.length > 0 ? (
                <div className={s.attachedTrayWrap}>
                  <div className={s.attachedTray} data-attached-files-tray="true">
                    {attachedFiles.map((item) => (
                      <div key={item.id} className={s.attachedChip} data-attached-file={item.name}>
                        {item.previewUrl ? (
                          <img src={item.previewUrl} alt={item.name} className={s.attachedThumb} />
                        ) : (
                          <span className={s.attachedBadge}>
                            {formatFileExtBadge(item.name, item.kind)}
                          </span>
                        )}
                        <div className={s.attachedMeta}>
                          <span className={s.attachedName}>{item.name}</span>
                          <span className={s.attachedSize}>{formatFileSize(item.sizeBytes)}</span>
                        </div>
                        <button
                          type="button"
                          className={s.attachedRemove}
                          disabled={submitting || roomCreated}
                          onClick={() => removeAttachedFile(item.id)}
                          aria-label={fillCopy(copy.chat.removeFileAria, { name: item.name })}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                  <p className={s.filesAutoHint}>{copy.chat.filesAutoIncludedHint}</p>
                </div>
              ) : null}

              <form className={s.chatComposer} onSubmit={handleChatSubmit}>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={ACCEPTED_FILE_INPUT}
                  className={s.hiddenInput}
                  disabled={submitting || roomCreated}
                  data-chat-file-input="true"
                  onChange={handleFileInput}
                />

                <button
                  type="button"
                  className={s.attachBtn}
                  disabled={submitting || roomCreated}
                  onClick={() => fileInputRef.current?.click()}
                  data-chat-attach-btn="true"
                >
                  + {copy.chat.attachBtn}
                </button>

                <textarea
                  ref={composerRef}
                  rows={1}
                  value={chatInput}
                  maxLength={1600}
                  disabled={submitting || roomCreated}
                  onChange={handleComposerChange}
                  onKeyDown={handleComposerKeyDown}
                  onPaste={handleComposerPaste}
                  placeholder={copy.chat.placeholder}
                  aria-label={copy.chat.inputAriaLabel}
                  className={s.chatTextArea}
                  data-chat-text-input="true"
                />

                <button
                  type="submit"
                  className={s.sendBtn}
                  disabled={chatBusy || submitting || roomCreated || (!chatInput.trim() && !hasUnsentFiles)}
                  data-chat-send-btn="true"
                >
                  {copy.chat.sendBtn}
                </button>
              </form>
            </section>

            <div className={s.chatBottomNav}>
              <button
                type="button"
                className={s.ghostBtn}
                disabled={submitting || roomCreated}
                onClick={() => setStep('terms')}
                data-chat-back-btn="true"
              >
                ← {copy.nav.back}
              </button>
            </div>
          </div>

          <aside className={s.summaryRail} aria-label={copy.summary.ariaLabel}>
            <div className={s.summaryCard} data-summary-locked={roomCreated ? 'true' : 'false'}>
              <h3 className={s.summaryHeading}>{copy.summary.heading}</h3>

              {roomCreated ? (
                <p className={s.lockedBanner} data-room-created-note="true">
                  {copy.summary.roomAlreadyCreatedNote}
                </p>
              ) : null}

              <label className={s.fieldBlock}>
                <span className={s.fieldLabel}>{copy.summary.titleLabel}</span>
                <input
                  ref={titleInputRef}
                  type="text"
                  value={title}
                  maxLength={120}
                  disabled={submitting || roomCreated}
                  onChange={(e) => setUserPointer('/brief/title', e.target.value)}
                  className={s.textInput}
                  data-intake-chat-title="true"
                />
              </label>

              <dl className={s.summarySpecs}>
                <div
                  className={s.specRow}
                  data-updated={updatedFields.has('formatId') || updatedFields.has('templateRoute') ? 'true' : 'false'}
                >
                  <dt>{copy.summary.formatLabel}</dt>
                  <dd>
                    <button
                      type="button"
                      className={s.inlineEditBtn}
                      disabled={submitting || roomCreated}
                      onClick={() => setStep('format')}
                    >
                      {templateRoute === 'brand_owned'
                        ? copy.summary.brandTemplateValue
                        : activeFormatMeta[props.locale].title}
                    </button>
                  </dd>
                </div>
                <div
                  className={s.specRow}
                  data-updated={updatedFields.has('channels') ? 'true' : 'false'}
                >
                  <dt>{copy.summary.channelsLabel}</dt>
                  <dd>
                    <button
                      type="button"
                      className={s.inlineEditBtn}
                      disabled={submitting || roomCreated}
                      onClick={() => setStep('terms')}
                    >
                      {channels
                        .map((c) => (c === 'instagram_reels' ? copy.summary.igShort : copy.summary.tiktokShort))
                        .join(' · ')}
                    </button>
                  </dd>
                </div>
                <div
                  className={s.specRow}
                  data-updated={updatedFields.has('quantity') ? 'true' : 'false'}
                >
                  <dt>{copy.summary.volumeLabel}</dt>
                  <dd>
                    <button
                      type="button"
                      className={s.inlineEditBtn}
                      disabled={submitting || roomCreated}
                      onClick={() => setStep('terms')}
                      data-summary-volume-val="true"
                    >
                      {quantity}{copy.stepTerms.unitReels}
                    </button>
                  </dd>
                </div>
                <div
                  className={s.specRow}
                  data-updated={updatedFields.has('budgetBand') ? 'true' : 'false'}
                >
                  <dt>{copy.summary.budgetLabel}</dt>
                  <dd>
                    <button
                      type="button"
                      className={s.inlineEditBtn}
                      disabled={submitting || roomCreated}
                      onClick={() => setStep('terms')}
                      data-summary-budget-val="true"
                    >
                      {budgetLabel}
                    </button>
                  </dd>
                </div>
                <div
                  className={s.specRow}
                  data-updated={updatedFields.has('selectionMode') ? 'true' : 'false'}
                >
                  <dt>{copy.summary.approvalLabel}</dt>
                  <dd>
                    <button
                      type="button"
                      className={s.inlineEditBtn}
                      disabled={submitting || roomCreated}
                      onClick={() => setStep('terms')}
                      data-summary-approval-val="true"
                    >
                      {selectionMode === 'studio_picks'
                        ? copy.summary.approvalTeamShort
                        : copy.summary.approvalBrandShort}
                    </button>
                  </dd>
                </div>
                <div
                  className={s.specRow}
                  data-updated={updatedFields.has('dueOn') ? 'true' : 'false'}
                >
                  <dt>{copy.summary.dueLabel}</dt>
                  <dd className={s.dueControlCell}>
                    <input
                      type="date"
                      min={minDueIso}
                      value={dueOn ?? ''}
                      disabled={submitting || roomCreated}
                      aria-label={copy.summary.dueInputAriaLabel}
                      onChange={(e) => setUserPointer('/brief/dueOn', e.target.value || null)}
                      className={s.dueDateInput}
                      data-summary-due-input="true"
                    />
                    {dueOn && !submitting && !roomCreated ? (
                      <button
                        type="button"
                        className={s.dueClearBtn}
                        onClick={() => setUserPointer('/brief/dueOn', null)}
                        aria-label={copy.summary.dueClearAriaLabel}
                        data-summary-due-clear="true"
                      >
                        ×
                      </button>
                    ) : null}
                    {!dueOn ? <span className={s.dueHint}>{copy.summary.dueFlexible}</span> : null}
                  </dd>
                </div>
                <div className={s.specRow}>
                  <dt>{copy.summary.filesLabel}</dt>
                  <dd data-summary-files-count="true">
                    {attachedFiles.length}{filesUnitText}
                  </dd>
                </div>
              </dl>

              <label className={s.fieldBlock}>
                <span className={s.fieldLabel}>{copy.summary.contactLabel}</span>
                <input
                  ref={contactInputRef}
                  type="text"
                  value={contactValue}
                  disabled={submitting || roomCreated}
                  placeholder={copy.summary.contactPlaceholder}
                  onChange={(e) => setUserPointer('/brief/contactValue', e.target.value)}
                  className={s.textInput}
                  data-intake-chat-contact="true"
                />
              </label>

              {errorMsg ? (
                <p className={s.errorBanner} role="alert" data-intake-upload-error="true">
                  {errorMsg}
                </p>
              ) : null}

              {failedAttachments.length > 0 && createdProjectId ? (
                <div className={s.footerActions}>
                  <button
                    type="button"
                    className={`bs-btn ${s.submitCta}`}
                    data-variant="solid"
                    data-size="sm"
                    disabled={submitting}
                    data-intake-retry-upload="true"
                    onClick={() => void handleFinalSubmit()}
                  >
                    {submitting
                      ? submitProgress ?? copy.submit.retryingUpload
                      : copy.submit.retryUploadCta}
                  </button>
                  <button
                    type="button"
                    className={s.ghostBtn}
                    disabled={submitting}
                    data-intake-skip-failed-upload="true"
                    onClick={() => void handleSkipFailedAttachments()}
                  >
                    {copy.submit.openWithoutFilesCta}
                  </button>
                </div>
              ) : props.canRequest ? (
                <button
                  type="button"
                  className={`bs-btn ${s.submitCta}`}
                  data-variant="solid"
                  data-size="md"
                  disabled={submitting}
                  data-intake-submit-brief="true"
                  onClick={() => void handleFinalSubmit()}
                >
                  {submitting
                    ? submitProgress ?? copy.submit.submitting
                    : copy.submit.submitCta}
                </button>
              ) : (
                <p className={s.viewerNote} data-intake-viewer-readonly="true">
                  {copy.summary.viewerReadOnlyNote}
                </p>
              )}

              <p className={s.expectationNote}>{copy.summary.expectationNote}</p>
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
