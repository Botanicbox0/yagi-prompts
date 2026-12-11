'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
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
  ChatQuickReply,
} from '@/lib/a2ui/catalog';
import { applyA2uiMessages, createInitialA2uiState, readSurfaceValue, type A2uiEngineState } from '@/lib/a2ui/reducer';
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

type BrandAttachmentMime = keyof typeof BRAND_ATTACHMENT_DISPLAY_LIMITS;
import { scopedHref } from '@/lib/brands/workspace/selection';
import { getCampaignIntakeV2Copy } from '@/messages/campaign-intake-v2';
import s from './campaign-intake-flow.module.css';

function fillCopy(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (full, key: string) =>
    key in vars ? String(vars[key]) : full,
  );
}

export interface CampaignA2uiIntakeFlowProps {
  organizationId: string;
  organizationName: string;
  locale: 'ko' | 'en';
  canRequest: boolean;
  defaultContactValue?: string;
  initialStep?: A2uiIntakeStep;
  initialGoal?: A2uiGoalIntent;
  initialFormatId?: A2uiCuratedFormatId;
  initialTemplateRoute?: A2uiTemplateRoute;
  initialPrompt?: string;
  mode: 'page' | 'modal';
  onClose?: () => void;
  onCreated?: (projectId: string) => void;
}

interface AttachedBriefFile {
  id: string;
  file: File;
  name: string;
  mime: BrandAttachmentMime;
  sizeBytes: number;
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

async function uploadIntakeAttachment(
  projectId: string,
  item: AttachedBriefFile,
): Promise<boolean> {
  const safeName = item.name.replace(/[\\/<>:"|?*]/g, '_').slice(0, 160) || 'attachment';
  const reserveRes = await fetch('/api/brand-workspace', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      operation: 'attachment.reserve',
      input: {
        projectId,
        purpose: 'workspace',
        requestId: crypto.randomUUID(),
        name: safeName,
        mime: item.mime,
        sizeBytes: item.sizeBytes,
      },
    }),
  });
  const reserved = (await reserveRes.json().catch(() => null)) as
    | { ok?: boolean; id?: string; direct?: boolean; url?: string }
    | null;
  if (!reserveRes.ok || !reserved?.ok || !reserved.id) return false;

  const uploadUrl =
    reserved.direct && reserved.url ? reserved.url : `/api/brand-workspace/attachments/${reserved.id}`;
  const putRes = await fetch(uploadUrl, {
    method: reserved.direct ? 'PUT' : 'POST',
    headers: { 'Content-Type': item.mime },
    body: item.file,
  });
  if (!putRes.ok) return false;

  const completeRes = await fetch('/api/brand-workspace', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      operation: 'attachment.complete',
      input: { id: reserved.id },
    }),
  });
  const completed = (await completeRes.json().catch(() => null)) as { ok?: boolean } | null;
  return Boolean(completeRes.ok && completed?.ok);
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

export function CampaignA2uiIntakeFlow(props: CampaignA2uiIntakeFlowProps) {
  const copy = getCampaignIntakeV2Copy(props.locale);
  const [step, setStep] = useState<A2uiIntakeStep>(props.initialStep ?? 'goal');
  const [a2uiState, setA2uiState] = useState<A2uiEngineState>(() =>
    applyA2uiMessages(
      createInitialA2uiState(),
      buildCampaignIntakeSurface({
        locale: props.locale,
        intent: props.initialGoal ?? 'viral_launch',
        promptText: props.initialPrompt ?? '',
        initialFormat: props.initialFormatId,
        organizationName: props.organizationName,
        defaultContactValue: props.defaultContactValue ?? '',
      }),
      'server',
    ),
  );

  // Sync optional external initial template route
  useEffect(() => {
    if (!props.initialTemplateRoute) return;
    setA2uiState((prev) =>
      applyA2uiMessages(
        prev,
        [
          {
            version: '0.9',
            type: 'updateDataModel',
            surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
            path: '/brief/templateRoute',
            value: props.initialTemplateRoute,
          },
        ],
        'server',
      ),
    );
  }, [props.initialTemplateRoute]);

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
  const attachedFileNames = readSurfaceValue<string[]>(surface, '/brief/attachedFileNames', []);

  const [chatInput, setChatInput] = useState('');
  const [attachedFiles, setAttachedFiles] = useState<AttachedBriefFile[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitProgress, setSubmitProgress] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<IntakeChatMessage[]>(() => {
    const initialReplies = buildNextQuickReplies(
      { templateRoute, formatId, channels, quantity, budgetBand, dueOn, selectionMode, briefText },
      props.locale,
    );
    const introText = props.initialPrompt?.trim()
      ? fillCopy(copy.intro.withPrompt, { prompt: props.initialPrompt.trim().slice(0, 90) })
      : copy.intro.default;
    return [
      {
        id: 'intro',
        role: 'assistant',
        text: introText,
        quickReplies: initialReplies,
      },
    ];
  });

  const requestIdRef = useRef<string | null>(null);
  const createdProjectIdRef = useRef<string | null>(null);
  const redirectingRef = useRef(false);
  const analyzedFileIdsRef = useRef<Set<string>>(new Set());
  const uploadedFileIdsRef = useRef<Set<string>>(new Set());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const contactInputRef = useRef<HTMLInputElement | null>(null);
  const previewUrlsRef = useRef<string[]>([]);
  const [failedAttachments, setFailedAttachments] = useState<AttachedBriefFile[]>([]);

  useEffect(() => {
    return () => {
      for (const u of previewUrlsRef.current) URL.revokeObjectURL(u);
    };
  }, []);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages, chatBusy]);

  const setUserPointer = useCallback((path: string, value: unknown) => {
    requestIdRef.current = null;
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
      setUserPointer(
        '/brief/attachedFileNames',
        nextFiles.map((f) => f.name.slice(0, 160)),
      );
    },
    [setUserPointer],
  );

  // If user arrives with initialPrompt from Hero, automatically enrich via A2UI director once
  const initialPromptRanRef = useRef(false);
  useEffect(() => {
    if (!props.initialPrompt?.trim() || initialPromptRanRef.current) return;
    initialPromptRanRef.current = true;
    const prompt = props.initialPrompt.trim();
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
            currentBrief: { intent, templateRoute, formatId, channels, quantity, budgetBand, dueOn, selectionMode, title },
          }),
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok?: boolean;
          messages?: Parameters<typeof applyA2uiMessages>[1];
          reply?: string;
          quickReplies?: ChatQuickReply[];
        };
        if (json.ok && Array.isArray(json.messages)) {
          setA2uiState((prev) => applyA2uiMessages(prev, json.messages ?? [], 'director'));
          if (json.reply || json.quickReplies?.length) {
            setChatMessages([
              {
                id: 'intro-director',
                role: 'assistant',
                text: json.reply ?? '',
                quickReplies: json.quickReplies,
              },
            ]);
          }
        }
      } catch {
        // Fallback already applied locally
      }
    })();
  }, [budgetBand, channels, dueOn, formatId, intent, props.initialPrompt, props.locale, props.organizationId, quantity, selectionMode, templateRoute, title]);

  const activeFormatMeta = useMemo(
    () => CAMPAIGN_CURATED_FORMATS.find((f) => f.id === formatId) ?? CAMPAIGN_CURATED_FORMATS[0]!,
    [formatId],
  );

  const budgetLabel = useMemo(
    () => copy.budgetBands[budgetBand] ?? budgetBand,
    [budgetBand, copy.budgetBands],
  );

  const handleSelectGoal = (goal: A2uiGoalIntent | 'chat_first') => {
    setErrorMsg(null);
    if (goal === 'chat_first') {
      setStep('chat');
      return;
    }
    const preset = CAMPAIGN_STARTER_PRESETS.find((p) => p.id === goal) ?? CAMPAIGN_STARTER_PRESETS[0]!;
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
            value: preset.templateRoute,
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
    setStep('format');
  };

  const handleAddFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const incoming = Array.from(fileList);
      if (incoming.length === 0) return;
      setErrorMsg(null);
      const added: AttachedBriefFile[] = [];

      for (const f of incoming) {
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
          previewUrlsRef.current.push(previewUrl);
        }

        let extractedText = '';
        let inlineDataBase64: string | undefined;
        try {
          const buf = new Uint8Array(await f.arrayBuffer());
          if (kind === 'document') {
            extractedText = await extractTextFromBriefFile(f.name, mime, buf);
          }
          if (
            f.size <= 900_000 &&
            (mime.startsWith('image/') || mime.startsWith('audio/') || mime === 'application/pdf')
          ) {
            inlineDataBase64 = bytesToBase64(buf);
          }
        } catch {
          // Non-fatal client read failure; upload will still read File directly
        }

        added.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          file: f,
          name: f.name,
          mime,
          sizeBytes: f.size,
          kind,
          previewUrl,
          extractedText,
          inlineDataBase64,
        });
      }

      if (added.length > 0) {
        setAttachedFiles((prev) => {
          const next = [...prev, ...added].slice(0, 8);
          syncAttachedNames(next);
          return next;
        });
      }
    },
    [copy.fileValidation, syncAttachedNames],
  );

  const removeAttachedFile = (id: string) => {
    analyzedFileIdsRef.current.delete(id);
    setFailedAttachments((prev) => prev.filter((f) => f.id !== id));
    setAttachedFiles((prev) => {
      const next = prev.filter((f) => f.id !== id);
      syncAttachedNames(next);
      return next;
    });
  };

  const sendChatTurn = useCallback(
    async (text: string, overrideFiles?: AttachedBriefFile[], patchOverride?: ChatQuickReply['patch']) => {
      const trimmed = text.trim();
      const sourceFiles = overrideFiles ?? attachedFiles;
      const unsentFiles = sourceFiles.filter((f) => !analyzedFileIdsRef.current.has(f.id));
      if (!trimmed && unsentFiles.length === 0) return;

      const userText =
        trimmed || fillCopy(copy.chat.uploadedCountFallback, { count: unsentFiles.length });

      // Compute updated snapshot before calling director so next quickReplies reflect this choice immediately
      const nextBriefText = patchOverride?.briefText
        ? briefText
          ? `${briefText}\n${patchOverride.briefText}`.slice(0, 3900)
          : patchOverride.briefText
        : trimmed && !patchOverride
          ? (briefText ? `${briefText}\n${trimmed}` : trimmed).slice(0, 3900)
          : briefText;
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

      // If user sent a quick reply patch, apply directly as user-touched
      if (patchOverride) {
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
          messages?: Parameters<typeof applyA2uiMessages>[1];
          reply?: string;
          quickReplies?: ChatQuickReply[];
        } | null;

        if (res.ok && json?.ok && Array.isArray(json.messages)) {
          for (const f of unsentFiles.slice(0, 5)) {
            analyzedFileIdsRef.current.add(f.id);
          }
          setA2uiState((prev) => applyA2uiMessages(prev, json.messages ?? [], 'director'));
          setChatMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}`,
              role: 'assistant',
              text: json.reply || copy.chat.assistantDefaultReply,
              quickReplies: json.quickReplies,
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
      formatId,
      intent,
      props.locale,
      props.organizationId,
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
    if (chatBusy) return;
    void sendChatTurn(chatInput);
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

  const handleFinalSubmit = async () => {
    if (!props.canRequest || submitting || !surface) return;
    if (!requestIdRef.current) {
      requestIdRef.current =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `req-${Date.now()}`;
    }

    const compiled = compileProjectCreatePayloadFromA2ui({
      organizationId: props.organizationId,
      requestId: requestIdRef.current,
      dataModel: surface.dataModel,
      locale: props.locale,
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
        setSubmitProgress(copy.submit.creatingRoom);
        const res = await fetch('/api/brand-workspace', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            operation: 'project.create',
            input: compiled.payload,
          }),
        });
        const json = (await res.json()) as { ok?: boolean; id?: string };
        if (!res.ok || !json.ok || typeof json.id !== 'string') {
          setErrorMsg(copy.submit.createError);
          return;
        }
        projectId = json.id;
        createdProjectIdRef.current = projectId;
      }

      const queue = attachedFiles.filter((f) => !uploadedFileIdsRef.current.has(f.id));
      if (queue.length > 0) {
        const failed: AttachedBriefFile[] = [];
        for (let i = 0; i < queue.length; i++) {
          const item = queue[i]!;
          setSubmitProgress(
            fillCopy(copy.submit.uploadingAttachment, { current: i + 1, total: queue.length }),
          );
          const ok = await uploadIntakeAttachment(projectId, item).catch(() => false);
          if (ok) {
            uploadedFileIdsRef.current.add(item.id);
          } else {
            failed.push(item);
          }
        }
        if (failed.length > 0) {
          setFailedAttachments(failed);
          const names = failed.map((f) => f.name).join(', ');
          setErrorMsg(fillCopy(copy.submit.partialUploadError, { names }));
          return;
        }
        setFailedAttachments([]);
      }

      props.onCreated?.(projectId);
      const nextUrl = scopedHref(`/brand/projects/${projectId}`, { id: props.organizationId });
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

  const toggleChannel = (channel: A2uiCampaignChannel) => {
    const has = channels.includes(channel);
    if (has && channels.length === 1) return;
    setUserPointer('/brief/channels', has ? channels.filter((c) => c !== channel) : [...channels, channel]);
  };

  const hasUnsentFiles = attachedFiles.some((f) => !analyzedFileIdsRef.current.has(f.id));

  return (
    <div
      className={[s.flowRoot, props.mode === 'modal' ? s.flowModal : s.flowPage].join(' ')}
      data-a2ui-intake-flow="true"
      data-current-step={step}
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
            onClick={props.onClose}
            aria-label={copy.nav.closeAriaLabel}
          >
            ✕
          </button>
        ) : null}
      </div>

      {step === 'goal' ? (
        <section className={s.phaseCard} data-intake-step="goal">
          <div className={s.phaseHead}>
            <h2 className={s.phaseTitle}>{copy.stepGoal.title}</h2>
            <p className={s.phaseSub}>{copy.stepGoal.subtitle}</p>
          </div>

          <div className={s.goalGrid}>
            {CAMPAIGN_STARTER_PRESETS.map((preset) => (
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
                    onClick={() => setUserPointer('/brief/quantity', num)}
                  >
                    {num}{copy.stepTerms.unitReels}
                  </button>
                ))}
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
          <section
            className={[s.chatColumn, dragOver ? s.chatDropActive : ''].join(' ')}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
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
                return chatMessages.map((msg, idx) => (
                  <div
                    key={msg.id}
                    className={msg.role === 'assistant' ? s.bubbleAssistant : s.bubbleUser}
                    data-chat-role={msg.role}
                  >
                    <p className={s.bubbleText}>{msg.text}</p>

                    {msg.attachments && msg.attachments.length > 0 ? (
                      <div className={s.msgFileChips}>
                        {msg.attachments.map((att, attIdx) => (
                          <span key={`${att.name}-${attIdx}`} className={s.msgFilePill}>
                            {att.kind === 'image'
                              ? '🖼'
                              : att.kind === 'video'
                                ? '🎬'
                                : att.kind === 'audio'
                                  ? '🎵'
                                  : '📄'}{' '}
                            {att.name}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    {idx === lastAssistantIdx &&
                    msg.role === 'assistant' &&
                    msg.quickReplies &&
                    msg.quickReplies.length > 0 ? (
                      <div className={s.quickRepliesRow} data-a2ui-quick-replies="true">
                        {msg.quickReplies.map((qr) => (
                          <button
                            key={qr.id}
                            type="button"
                            className={s.quickReplyChip}
                            disabled={chatBusy}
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
                ));
              })()}

              {chatBusy ? (
                <div className={s.bubbleAssistant} data-chat-typing="true">
                  <p className={s.bubbleMuted}>{copy.chat.typing}</p>
                </div>
              ) : null}
            </div>

            {attachedFiles.length > 0 ? (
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
                      onClick={() => removeAttachedFile(item.id)}
                      aria-label={fillCopy(copy.chat.removeFileAria, { name: item.name })}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            ) : null}

            <form className={s.chatComposer} onSubmit={handleChatSubmit}>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/*,video/*,audio/*,.pdf,.pptx,.docx,.txt,.md,.csv"
                className={s.hiddenInput}
                data-chat-file-input="true"
                onChange={handleFileInput}
              />

              <button
                type="button"
                className={s.attachBtn}
                onClick={() => fileInputRef.current?.click()}
                data-chat-attach-btn="true"
              >
                + {copy.chat.attachBtn}
              </button>

              <input
                type="text"
                value={chatInput}
                maxLength={1600}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={copy.chat.placeholder}
                aria-label={copy.chat.inputAriaLabel}
                className={s.chatTextInput}
                data-chat-text-input="true"
              />

              <button
                type="submit"
                className={s.sendBtn}
                disabled={chatBusy || (!chatInput.trim() && !hasUnsentFiles)}
                data-chat-send-btn="true"
              >
                {copy.chat.sendBtn}
              </button>
            </form>
          </section>

          <aside className={s.summaryRail} aria-label={copy.summary.ariaLabel}>
            <div className={s.summaryCard}>
              <h3 className={s.summaryHeading}>{copy.summary.heading}</h3>

              <label className={s.fieldBlock}>
                <span className={s.fieldLabel}>{copy.summary.titleLabel}</span>
                <input
                  ref={titleInputRef}
                  type="text"
                  value={title}
                  maxLength={120}
                  onChange={(e) => setUserPointer('/brief/title', e.target.value)}
                  className={s.textInput}
                  data-intake-chat-title="true"
                />
              </label>

              <dl className={s.summarySpecs}>
                <div className={s.specRow}>
                  <dt>{copy.summary.formatLabel}</dt>
                  <dd>
                    <button type="button" className={s.inlineEditBtn} onClick={() => setStep('format')}>
                      {templateRoute === 'brand_owned'
                        ? copy.summary.brandTemplateValue
                        : activeFormatMeta[props.locale].title}
                    </button>
                  </dd>
                </div>
                <div className={s.specRow}>
                  <dt>{copy.summary.channelsLabel}</dt>
                  <dd>
                    <button type="button" className={s.inlineEditBtn} onClick={() => setStep('terms')}>
                      {channels
                        .map((c) => (c === 'instagram_reels' ? copy.summary.igShort : copy.summary.tiktokShort))
                        .join(' · ')}
                    </button>
                  </dd>
                </div>
                <div className={s.specRow}>
                  <dt>{copy.summary.volumeLabel}</dt>
                  <dd>
                    <button type="button" className={s.inlineEditBtn} onClick={() => setStep('terms')}>
                      {quantity}{copy.stepTerms.unitReels}
                    </button>
                  </dd>
                </div>
                <div className={s.specRow}>
                  <dt>{copy.summary.budgetLabel}</dt>
                  <dd>
                    <button type="button" className={s.inlineEditBtn} onClick={() => setStep('terms')}>
                      {budgetLabel}
                    </button>
                  </dd>
                </div>
                <div className={s.specRow}>
                  <dt>{copy.summary.approvalLabel}</dt>
                  <dd>
                    <button type="button" className={s.inlineEditBtn} onClick={() => setStep('terms')}>
                      {selectionMode === 'studio_picks'
                        ? copy.summary.approvalTeamShort
                        : copy.summary.approvalBrandShort}
                    </button>
                  </dd>
                </div>
                <div className={s.specRow}>
                  <dt>{copy.summary.dueLabel}</dt>
                  <dd>{dueOn ?? copy.summary.dueFlexible}</dd>
                </div>
                <div className={s.specRow}>
                  <dt>{copy.summary.filesLabel}</dt>
                  <dd>{attachedFileNames.length}{copy.summary.filesUnit}</dd>
                </div>
              </dl>

              <label className={s.fieldBlock}>
                <span className={s.fieldLabel}>{copy.summary.contactLabel}</span>
                <input
                  ref={contactInputRef}
                  type="text"
                  value={contactValue}
                  placeholder="name@brand.com"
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

              {failedAttachments.length > 0 && createdProjectIdRef.current ? (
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
                    onClick={() => {
                      const pid = createdProjectIdRef.current!;
                      props.onCreated?.(pid);
                      const nextUrl = scopedHref(`/brand/projects/${pid}`, { id: props.organizationId });
                      if (typeof window !== 'undefined') {
                        redirectingRef.current = true;
                        setSubmitting(true);
                        window.location.assign(nextUrl);
                      }
                    }}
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
              ) : null}

              <p className={s.expectationNote}>{copy.summary.expectationNote}</p>
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
