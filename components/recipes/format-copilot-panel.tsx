'use client';

import { useState, type ChangeEvent, type DragEvent } from 'react';
import type { Dictionary } from '@/messages/en';
import type { TemplateChatStudioCopy } from '@/messages/template-chat-studio';
import {
  buildGarmentStrategyBlock,
  summarizePatchForInteractiveCard,
} from '@/lib/a2ui/creator-format-catalog';
import { buildStationaryPropsScenePlatePrompt } from '@/lib/recipes/scene-plate-helper';
import { interpolate } from '@/lib/i18n/format';
import {
  MAKER_AI_MAX_AV_BYTES,
  MAKER_AI_MAX_DOC_CHARS,
  MAKER_AI_MAX_DOCS,
  MAKER_AI_MAX_IMAGE_BYTES,
  MAKER_AI_MAX_IMAGES,
  MAKER_AI_MAX_MEDIA,
  MAKER_AI_MAX_PDF_BYTES,
  type MakerCopilotPatch,
} from '@/lib/makers/format-ai-contract';
import type { TemplateAudience } from '@/lib/template-look/look';
import type { TemplateChatEngineOption } from './template-chat-workbench';

type Copy = Dictionary['makerRecipe']['studio']['copilot'];

interface AttachedImage {
  assetId?: string;
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  base64: string;
  name: string;
}

interface AttachedDocument {
  name: string;
  kind: 'pdf' | 'docx' | 'text';
  mime: string;
  textContent?: string;
  base64?: string;
}

interface AttachedMedia {
  assetId?: string;
  name: string;
  kind: 'video' | 'audio';
  mime: string;
  bytes: number;
  role: 'reference' | 'example';
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  warnings?: string[];
  patch?: MakerCopilotPatch | null;
  applied?: boolean;
  stepsExpanded?: boolean;
  attachments?: Array<{
    label: string;
    kind: 'image' | 'video' | 'audio' | 'doc';
    assetId?: string;
  }>;
}

const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const VIDEO_EXTS = new Set(['mp4', 'mov']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'm4a', 'aac']);
const TEXT_EXTS = new Set(['txt', 'md', 'markdown', 'json', 'csv']);

function extOf(name: string): string {
  return name.split('.').pop()?.toLowerCase() ?? '';
}

function formatBytesMb(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
  return `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

/**
 * Paper White Chat-First Creator Studio surface (`POST /api/makers/formats/copilot`):
 * - Minimal centered prompt starter ("어떤 템플릿을 만들고 싶으신가요?" + 이미지 / 영상)
 * - Universal attachment (images, video <= 200MB, audio, PDF, DOCX, TXT) + drag-and-drop
 * - Inline interactive cards (Nano Banana 3 garment sheet, collapsed workflow summary, 1-click promote)
 */
export function FormatCopilotPanel({
  copy,
  chatCopy,
  locale,
  disabled,
  medium,
  look,
  engineMode,
  manualEngine,
  engines,
  firstImageRefIndex = -1,
  hasGarmentSheetStep = false,
  exampleFileId = null,
  succeededTestId = null,
  canRunCloudTest = false,
  testingCloud = false,
  testsLeft = 0,
  currentState,
  modelPreference = 'auto',
  canUndo,
  onSelectStarter,
  onChangeLook,
  onChangeEngineMode,
  onChangeManualEngine,
  onAddGarmentSheet,
  onRunCloudTest,
  onAttachMediaToFormat,
  onPromoteAssetToExample,
  onPromoteTestResultToExample,
  onApplyPatch,
  onUndoPatch,
}: {
  copy: Copy;
  chatCopy: TemplateChatStudioCopy;
  locale: 'ko' | 'en';
  disabled: boolean;
  medium: 'video' | 'image' | 'carousel';
  look: TemplateAudience;
  engineMode: 'auto' | 'manual';
  manualEngine: string;
  engines: readonly TemplateChatEngineOption[];
  firstImageRefIndex?: number;
  hasGarmentSheetStep?: boolean;
  exampleFileId?: string | null;
  succeededTestId?: string | null;
  canRunCloudTest?: boolean;
  testingCloud?: boolean;
  testsLeft?: number;
  modelPreference?: string;
  currentState: {
    title?: string;
    titleKo?: string;
    medium?: 'video' | 'image' | 'carousel';
    look?: TemplateAudience;
    modelPreference?: string;
    steps?: Array<{
      kind: 'image' | 'video';
      engine: string;
      text: string;
      aspect: string;
      duration: number;
      resolution: string;
    }>;
    references?: Array<{
      index: number;
      kind: 'image' | 'video' | 'audio';
      containsPerson?: boolean;
    }>;
  };
  canUndo: boolean;
  onSelectStarter: (choice: 'video' | 'image' | 'import') => void;
  onChangeLook: (look: TemplateAudience) => void;
  onChangeEngineMode: (mode: 'auto' | 'manual') => void;
  onChangeManualEngine: (engineId: string) => void;
  onAddGarmentSheet: () => void;
  onRunCloudTest?: () => void;
  onAttachMediaToFormat?: (
    file: File,
    role: 'reference' | 'example',
  ) => Promise<{ id: string; kind: 'image' | 'video' | 'audio'; mime: string } | null>;
  onPromoteAssetToExample?: (assetId: string) => Promise<void>;
  onPromoteTestResultToExample?: (testRenderId: string) => Promise<void>;
  onApplyPatch: (patch: MakerCopilotPatch) => void;
  onUndoPatch: () => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draftInput, setDraftInput] = useState('');
  const [attachedImages, setAttachedImages] = useState<AttachedImage[]>([]);
  const [attachedDocs, setAttachedDocs] = useState<AttachedDocument[]>([]);
  const [attachedMedia, setAttachedMedia] = useState<AttachedMedia[]>([]);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [draggingOver, setDraggingOver] = useState(false);
  const [promotedIds, setPromotedIds] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const selectedMedium: 'image' | 'video' = medium === 'video' ? 'video' : 'image';
  const filteredEngines = engines.filter((e) => e.kind === selectedMedium);
  const garmentCard = buildGarmentStrategyBlock({
    medium,
    firstImageRefIndex,
    hasGarmentSheetStep,
  });

  async function readDataUrl(file: File): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => reject(new Error('read_failed'));
      reader.readAsDataURL(file);
    });
  }

  async function handleIncomingFiles(picked: File[]) {
    if (!picked.length || disabled) return;
    setError(null);
    setStatusNote(null);

    for (const file of picked) {
      const ext = extOf(file.name);
      const mime = (file.type || '').toLowerCase();

      if (IMAGE_MIMES.has(mime) || ext === 'jpg' || ext === 'jpeg' || ext === 'png' || ext === 'webp') {
        if (attachedImages.length >= MAKER_AI_MAX_IMAGES) {
          setError(copy.imageLimit);
          continue;
        }
        if (file.size > MAKER_AI_MAX_IMAGE_BYTES) {
          setError(copy.imageTooLarge);
          continue;
        }
        try {
          const safeMime: AttachedImage['mime'] =
            mime === 'image/png' || ext === 'png'
              ? 'image/png'
              : mime === 'image/webp' || ext === 'webp'
                ? 'image/webp'
                : 'image/jpeg';
          const base64 = await readDataUrl(file);
          let uploadedAssetId: string | undefined;
          if (onAttachMediaToFormat) {
            setUploading(true);
            const saved = await onAttachMediaToFormat(file, 'reference').catch(() => null);
            uploadedAssetId = saved?.id;
          }
          setAttachedImages((curr) =>
            curr.length < MAKER_AI_MAX_IMAGES
              ? [...curr, { assetId: uploadedAssetId, mime: safeMime, base64, name: file.name }]
              : curr,
          );
        } finally {
          setUploading(false);
        }
        continue;
      }

      if (mime.startsWith('video/') || mime.startsWith('audio/') || VIDEO_EXTS.has(ext) || AUDIO_EXTS.has(ext)) {
        if (attachedMedia.length >= MAKER_AI_MAX_MEDIA) {
          setError(copy.mediaLimit);
          continue;
        }
        if (file.size > MAKER_AI_MAX_AV_BYTES) {
          setError(copy.videoTooLarge);
          continue;
        }
        const inferredKind: 'video' | 'audio' =
          mime.startsWith('audio/') || AUDIO_EXTS.has(ext) ? 'audio' : 'video';
        const inferredMime =
          mime ||
          (ext === 'mov'
            ? 'video/quicktime'
            : ext === 'mp3'
              ? 'audio/mpeg'
              : ext === 'wav'
                ? 'audio/wav'
                : ext === 'm4a'
                  ? 'audio/mp4'
                  : ext === 'aac'
                    ? 'audio/aac'
                    : 'video/mp4');
        let assetId: string | undefined;
        if (onAttachMediaToFormat) {
          setUploading(true);
          try {
            const uploaded = await onAttachMediaToFormat(file, 'reference');
            assetId = uploaded?.id;
          } finally {
            setUploading(false);
          }
        }
        setAttachedMedia((curr) =>
          curr.length < MAKER_AI_MAX_MEDIA
            ? [
                ...curr,
                {
                  assetId,
                  name: file.name,
                  kind: inferredKind,
                  mime: inferredMime,
                  bytes: file.size,
                  role: 'reference',
                },
              ]
            : curr,
        );
        continue;
      }

      if (
        mime === 'application/pdf' ||
        ext === 'pdf' ||
        mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
        ext === 'docx' ||
        mime.startsWith('text/') ||
        TEXT_EXTS.has(ext)
      ) {
        if (attachedDocs.length >= MAKER_AI_MAX_DOCS) {
          setError(copy.docLimit);
          continue;
        }
        const isPdf = mime === 'application/pdf' || ext === 'pdf';
        if (isPdf && file.size > MAKER_AI_MAX_PDF_BYTES) {
          setError(copy.docTooLarge);
          continue;
        }
        if (!isPdf && (mime.startsWith('text/') || TEXT_EXTS.has(ext))) {
          if (file.size > 2 * 1024 * 1024) {
            setError(copy.docTooLarge);
            continue;
          }
          const txt = (await file.text().catch(() => '')).trim().slice(0, MAKER_AI_MAX_DOC_CHARS);
          if (!txt) {
            setError(copy.docReadFailed);
            continue;
          }
          setAttachedDocs((curr) =>
            curr.length < MAKER_AI_MAX_DOCS
              ? [...curr, { name: file.name, kind: 'text', mime: mime || 'text/plain', textContent: txt }]
              : curr,
          );
          continue;
        }

        // Parse .docx / validate .pdf via server extraction endpoint
        setUploading(true);
        try {
          const res = await fetch(`/api/makers/formats/extract-doc?name=${encodeURIComponent(file.name)}`, {
            method: 'POST',
            headers: { 'Content-Type': mime || 'application/octet-stream' },
            body: file,
          });
          const data = (await res.json().catch(() => ({}))) as {
            ok?: boolean;
            code?: string;
            document?: AttachedDocument;
          };
          if (!res.ok || !data.ok || !data.document) {
            setError(data.code === 'too_large' ? copy.docTooLarge : copy.docReadFailed);
            continue;
          }
          setAttachedDocs((curr) =>
            curr.length < MAKER_AI_MAX_DOCS ? [...curr, data.document!] : curr,
          );
        } catch {
          setError(copy.docReadFailed);
        } finally {
          setUploading(false);
        }
        continue;
      }

      setError(copy.docReadFailed);
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = '';
    void handleIncomingFiles(picked);
  }

  function handleDropFiles(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDraggingOver(false);
    const picked = Array.from(event.dataTransfer?.files ?? []);
    void handleIncomingFiles(picked);
  }

  async function promoteAsset(assetId: string) {
    if (!onPromoteAssetToExample) return;
    await onPromoteAssetToExample(assetId);
    setPromotedIds((curr) => ({ ...curr, [assetId]: true }));
    setStatusNote(copy.promotedExample);
  }

  async function sendMessage(textOverride?: string) {
    const content = (textOverride ?? draftInput).trim();
    if ((!content && attachedImages.length === 0 && attachedDocs.length === 0 && attachedMedia.length === 0) || sending || uploading || disabled) {
      return;
    }
    const displayContent =
      content ||
      [...attachedImages.map((i) => i.name), ...attachedDocs.map((d) => d.name), ...attachedMedia.map((m) => m.name)].join(', ');
    setError(null);
    setStatusNote(null);

    const msgAttachments: ChatMessage['attachments'] = [
      ...attachedImages.map((img) => ({ label: img.name, kind: 'image' as const, assetId: img.assetId })),
      ...attachedDocs.map((doc) => ({ label: doc.name, kind: 'doc' as const })),
      ...attachedMedia.map((m) => ({
        label: `${m.name} (${formatBytesMb(m.bytes)})`,
        kind: m.kind,
        assetId: m.assetId,
      })),
    ];

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: displayContent,
      ...(msgAttachments.length ? { attachments: msgAttachments } : {}),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (!textOverride) setDraftInput('');
    const sentImages = attachedImages;
    const sentDocs = attachedDocs;
    const sentMedia = attachedMedia;
    setAttachedImages([]);
    setAttachedDocs([]);
    setAttachedMedia([]);
    setSending(true);

    try {
      const response = await fetch('/api/makers/formats/copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          locale,
          modelPreference,
          messages: nextHistory.slice(-12).map((m) => ({ role: m.role, content: m.content })),
          currentState: { ...currentState, modelPreference },
          attachedImages: sentImages.map(({ name, mime, base64 }) => ({ name, mime, base64 })),
          attachedDocuments: sentDocs,
          attachedMedia: sentMedia,
        }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        reply?: {
          assistantMessage?: string;
          warnings?: string[];
          patch?: MakerCopilotPatch | null;
        };
      };
      if (!response.ok || !body.ok || !body.reply?.assistantMessage) {
        setError(body.code === 'api_key_missing' ? copy.apiKeyMissing : copy.errorFallback);
        return;
      }
      const returnedPatch = body.reply.patch ?? null;
      if (returnedPatch) {
        onApplyPatch(returnedPatch);
        setStatusNote(copy.applied);
      }
      setMessages((curr) => [
        ...curr,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: body.reply!.assistantMessage!,
          warnings: body.reply!.warnings ?? [],
          patch: returnedPatch,
          applied: Boolean(returnedPatch),
          stepsExpanded: false,
        },
      ]);
    } catch {
      setError(copy.errorFallback);
    } finally {
      setSending(false);
    }
  }

  function applyMsgPatch(msgId: string, patch: MakerCopilotPatch) {
    onApplyPatch(patch);
    setMessages((curr) => curr.map((m) => (m.id === msgId ? { ...m, applied: true } : m)));
    setStatusNote(copy.applied);
  }

  function toggleStepsExpand(msgId: string) {
    setMessages((curr) =>
      curr.map((m) => (m.id === msgId ? { ...m, stepsExpanded: !m.stepsExpanded } : m)),
    );
  }

  return (
    <section
      data-recipe-copilot
      onDragOver={(e) => {
        e.preventDefault();
        setDraggingOver(true);
      }}
      onDragLeave={() => setDraggingOver(false)}
      onDrop={handleDropFiles}
      className={`flex min-h-[calc(100vh-11rem)] flex-col justify-between rounded-2xl border bg-white p-4 transition-colors sm:p-6 ${
        draggingOver ? 'border-[#09090B] bg-[#F6F6F7]' : 'border-[#E4E4E7]'
      }`}
    >
      {/* Top quiet feedback strip only when Undo or Status is active */}
      {(canUndo || statusNote || succeededTestId) ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E4E7] pb-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {statusNote ? (
              <span role="status" className="rounded-full bg-[#F6F6F7] px-3 py-1 text-xs font-medium text-[#09090B]">
                {statusNote}
              </span>
            ) : null}
            {succeededTestId && onPromoteTestResultToExample ? (
              <button
                type="button"
                data-promote-test-example
                disabled={disabled}
                onClick={() => void onPromoteTestResultToExample(succeededTestId)}
                className="rounded-full border border-[#E4E4E7] bg-white px-3 py-1 text-xs font-medium text-[#09090B] transition-colors hover:border-[#09090B]"
              >
                {copy.promoteTestResult} →
              </button>
            ) : null}
          </div>
          {canUndo ? (
            <button
              type="button"
              data-copilot-undo
              disabled={disabled}
              onClick={() => {
                onUndoPatch();
                setStatusNote(copy.undone);
              }}
              className="text-xs font-medium text-[#63636B] underline underline-offset-4 hover:text-[#09090B]"
            >
              {copy.undoPatch}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Main Chat Area */}
      {messages.length === 0 ? (
        <div className="mx-auto my-auto flex w-full max-w-xl flex-col items-center py-6 text-center">
          <h2
            data-copilot-starter-heading
            className="text-xl font-semibold tracking-tight text-[#09090B] sm:text-2xl"
          >
            {chatCopy.starterQuestion}
          </h2>
          <p className="mt-2 text-sm text-[#63636B]">{chatCopy.starterHint}</p>

          <div className="mt-6 grid w-full max-w-md grid-cols-2 gap-3">
            <button
              type="button"
              data-chat-starter-medium="image"
              aria-pressed={selectedMedium === 'image'}
              disabled={disabled}
              onClick={() => onSelectStarter('image')}
              className={`flex flex-col items-start gap-1 rounded-2xl border p-4 text-left transition-colors ${
                selectedMedium === 'image'
                  ? 'border-[#09090B] bg-[#09090B] text-white'
                  : 'border-[#E4E4E7] bg-[#F6F6F7] text-[#09090B] hover:border-[#09090B]'
              }`}
            >
              <span className="text-sm font-semibold">{chatCopy.starterImage}</span>
              <span
                className={`text-[11px] leading-snug ${
                  selectedMedium === 'image' ? 'text-white/80' : 'text-[#63636B]'
                }`}
              >
                {chatCopy.starterImageDesc}
              </span>
            </button>

            <button
              type="button"
              data-chat-starter-medium="video"
              aria-pressed={selectedMedium === 'video'}
              disabled={disabled}
              onClick={() => onSelectStarter('video')}
              className={`flex flex-col items-start gap-1 rounded-2xl border p-4 text-left transition-colors ${
                selectedMedium === 'video'
                  ? 'border-[#09090B] bg-[#09090B] text-white'
                  : 'border-[#E4E4E7] bg-[#F6F6F7] text-[#09090B] hover:border-[#09090B]'
              }`}
            >
              <span className="text-sm font-semibold">{chatCopy.starterVideo}</span>
              <span
                className={`text-[11px] leading-snug ${
                  selectedMedium === 'video' ? 'text-white/80' : 'text-[#63636B]'
                }`}
              >
                {chatCopy.starterVideoDesc}
              </span>
            </button>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              data-chat-starter-import
              disabled={disabled}
              onClick={() => onSelectStarter('import')}
              className="rounded-full border border-[#E4E4E7] bg-white px-3.5 py-1.5 text-xs font-medium text-[#52525B] transition-colors hover:border-[#09090B] hover:text-[#09090B]"
            >
              {chatCopy.starterImport}
            </button>
          </div>

          <div data-copilot-quick-prompts className="mt-5 flex w-full max-w-lg flex-wrap justify-center gap-1.5">
            {(locale === 'ko'
              ? [
                  {
                    label: 'HappyWan 10초 720p 영상 템플릿 설계',
                    prompt: 'HappyWan 720p 10초 세로 9:16 기준으로 자연스러운 인물 움직임과 현장음 중심 템플릿을 구성해 줘.',
                  },
                  {
                    label: '의상 앞·뒤 레퍼런스 (Nano Banana 3)',
                    prompt: '첨부한 의상 사진의 타인 얼굴을 제거하고 Nano Banana 3로 앞·뒤 의상 시트 1단계 + 영상 2단계로 구성해 줘.',
                  },
                  {
                    label: '기자 영문 호명 등 커스텀 입력 추가',
                    prompt: '배경음악 없이 현장음만 넣고, 구매자가 영상에서 불릴 영문 이름을 입력할 수 있게 설계해 줘.',
                  },
                ]
              : [
                  {
                    label: 'Design HappyWan 10s 720p template',
                    prompt: 'Build a 10-second 9:16 720p HappyWan video template with natural portrait motion and ambient sound.',
                  },
                  {
                    label: 'Nano Banana 3 front/back outfit sheet',
                    prompt: 'Mask any other face from the outfit reference and add a Nano Banana 3 front/back garment sheet before the video step.',
                  },
                  {
                    label: 'Add custom buyer text slot',
                    prompt: 'Use ambient audio with no BGM and let buyers enter a custom English name for the scene.',
                  },
                ]
            ).map((chip) => (
              <button
                key={chip.label}
                type="button"
                disabled={disabled || sending}
                onClick={() => void sendMessage(chip.prompt)}
                className="rounded-full border border-[#E4E4E7] bg-[#F6F6F7] px-3 py-1.5 text-[11px] font-medium text-[#3F3F46] transition-colors hover:border-[#09090B] hover:bg-white hover:text-[#09090B] disabled:opacity-40"
              >
                {chip.label}
              </button>
            ))}
          </div>

          {sending ? (
            <div
              data-copilot-thinking
              className="mr-4 inline-flex items-center gap-2 rounded-2xl border border-[#E4E4E7] bg-[#F6F6F7] px-4 py-2.5 text-xs text-[#52525B]"
            >
              <span className="size-2 animate-pulse rounded-full bg-[#FF58AE]" />
              <span>{locale === 'ko' ? '의도를 반영해 템플릿 구성을 정리하고 있어요…' : 'Structuring your template workflow…'}</span>
            </div>
          ) : null}

          {garmentCard && !garmentCard.applied ? (
            <div
              data-garment-strategy-card
              className="mt-5 flex w-full max-w-md items-center justify-between gap-3 rounded-2xl border border-[#E4E4E7] bg-[#F6F6F7] px-4 py-3 text-left"
            >
              <div>
                <p className="text-xs font-semibold text-[#09090B]">{copy.garmentCardTitle}</p>
                <p className="mt-0.5 text-[11px] text-[#63636B]">{copy.garmentCardBody}</p>
              </div>
              <button
                type="button"
                data-garment-card-apply
                disabled={disabled}
                onClick={onAddGarmentSheet}
                className="shrink-0 rounded-full bg-[#09090B] px-3.5 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90"
              >
                {copy.garmentCardApply}
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="mb-4 flex-1 space-y-3 overflow-y-auto pr-1">
          {messages.map((msg) => {
            const summary = msg.patch
              ? summarizePatchForInteractiveCard(msg.patch, {
                  medium,
                  look,
                  applied: Boolean(msg.applied),
                })
              : null;
            return (
              <div
                key={msg.id}
                data-copilot-message={msg.role}
                className={
                  msg.role === 'user'
                    ? 'ml-8 space-y-2 rounded-2xl bg-[#09090B] px-4 py-3 text-xs leading-relaxed text-white'
                    : 'mr-4 space-y-2.5 rounded-2xl border border-[#E4E4E7] bg-[#F6F6F7] p-4 text-xs leading-relaxed text-[#09090B]'
                }
              >
                {msg.attachments && msg.attachments.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {msg.attachments.map((att, idx) => (
                      <span
                        key={`${att.label}-${idx}`}
                        className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px]"
                      >
                        <span className="max-w-40 truncate">{att.label}</span>
                        {att.assetId && (att.kind === 'video' || att.kind === 'image') && onPromoteAssetToExample ? (
                          <button
                            type="button"
                            onClick={() => void promoteAsset(att.assetId!)}
                            className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#09090B]"
                          >
                            {promotedIds[att.assetId] || exampleFileId === att.assetId
                              ? copy.promotedExample
                              : copy.promoteExample}
                          </button>
                        ) : null}
                      </span>
                    ))}
                  </div>
                ) : null}

                <p
                  className={`text-[10px] font-semibold uppercase tracking-wide ${
                    msg.role === 'user' ? 'text-white/60' : 'text-[#71717A]'
                  }`}
                >
                  {msg.role === 'user'
                    ? locale === 'ko'
                      ? '나'
                      : 'You'
                    : locale === 'ko'
                      ? 'TWINGS 템플릿 디렉터'
                      : 'TWINGS Template Director'}
                </p>

                <p className="whitespace-pre-wrap break-words">{msg.content}</p>

                {msg.warnings && msg.warnings.length > 0 ? (
                  <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-[#63636B]">
                    {msg.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                ) : null}

                {msg.patch && summary ? (
                  <div className="space-y-2 rounded-xl border border-[#E4E4E7] bg-white p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-semibold text-[#09090B]">
                          {copy.workflowSummaryHeading}
                        </p>
                        <p className="text-[11px] text-[#63636B]">
                          {summary.medium === 'video' ? chatCopy.starterVideo : chatCopy.starterImage} · {summary.engineLabel} · {summary.stepCount}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {msg.patch.steps?.length ? (
                          <button
                            type="button"
                            onClick={() => toggleStepsExpand(msg.id)}
                            className="text-[11px] font-medium text-[#63636B] underline underline-offset-4 hover:text-[#09090B]"
                          >
                            {msg.stepsExpanded ? copy.workflowDetailsClose : copy.workflowDetailsOpen}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          data-copilot-apply
                          disabled={disabled}
                          onClick={() => applyMsgPatch(msg.id, msg.patch!)}
                          className="rounded-full bg-[#09090B] px-3 py-1 text-[11px] font-semibold text-white transition-opacity disabled:opacity-40"
                        >
                          {msg.applied ? copy.applied : copy.applyPatch}
                        </button>
                        {onRunCloudTest && msg.applied ? (
                          <button
                            type="button"
                            data-copilot-cloud-test
                            disabled={!canRunCloudTest || testingCloud}
                            onClick={onRunCloudTest}
                            className="rounded-full border border-[#09090B] bg-white px-3 py-1 text-[11px] font-semibold text-[#09090B] transition-colors hover:bg-[#F6F6F7] disabled:opacity-40"
                          >
                            {testingCloud
                              ? locale === 'ko'
                                ? '클라우드 샘플 생성 중…'
                                : 'Rendering sample…'
                              : locale === 'ko'
                                ? `클라우드 샘플 생성 (${testsLeft})`
                                : `Render cloud sample (${testsLeft})`}
                          </button>
                        ) : null}
                      </div>
                    </div>
                    {msg.stepsExpanded && msg.patch.steps?.length ? (
                      <ol className="space-y-1.5 border-t border-[#E4E4E7] pt-2 text-[11px] text-[#52525B]">
                        {msg.patch.steps.map((s, idx) => (
                          <li key={idx} className="rounded-lg bg-[#F6F6F7] p-2">
                            <span className="font-semibold text-[#09090B]">
                              {idx + 1}. {s.engine} · {s.aspect}
                            </span>
                            <p className="mt-0.5 whitespace-pre-wrap break-words">{s.text}</p>
                          </li>
                        ))}
                      </ol>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}

          {sending ? (
            <div
              data-copilot-thinking
              className="mr-4 inline-flex items-center gap-2 rounded-2xl border border-[#E4E4E7] bg-[#F6F6F7] px-4 py-2.5 text-xs text-[#52525B]"
            >
              <span className="size-2 animate-pulse rounded-full bg-[#FF58AE]" />
              <span>{locale === 'ko' ? '의도를 반영해 템플릿 구성을 정리하고 있어요…' : 'Structuring your template workflow…'}</span>
            </div>
          ) : null}

          {garmentCard && !garmentCard.applied ? (
            <div
              data-garment-strategy-card
              className="mr-4 flex items-center justify-between gap-3 rounded-2xl border border-[#E4E4E7] bg-[#F6F6F7] px-4 py-3"
            >
              <div>
                <p className="text-xs font-semibold text-[#09090B]">{copy.garmentCardTitle}</p>
                <p className="mt-0.5 text-[11px] text-[#63636B]">{copy.garmentCardBody}</p>
              </div>
              <button
                type="button"
                data-garment-card-apply
                disabled={disabled}
                onClick={onAddGarmentSheet}
                className="shrink-0 rounded-full bg-[#09090B] px-3.5 py-1.5 text-xs font-semibold text-white"
              >
                {copy.garmentCardApply}
              </button>
            </div>
          ) : null}
        </div>
      )}

      {/* Composer */}
      <div className="space-y-2">
        {error ? (
          <p role="alert" className="rounded-xl border border-[#E4E4E7] bg-[#F6F6F7] px-3 py-2 text-xs text-[#09090B]">
            {error}
          </p>
        ) : null}

        <div className="rounded-2xl border border-[#E4E4E7] bg-white p-3 focus-within:border-[#09090B]">
          {(attachedImages.length > 0 || attachedDocs.length > 0 || attachedMedia.length > 0 || uploading) ? (
            <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
              {uploading ? (
                <span className="inline-flex items-center rounded-full bg-[#F6F6F7] px-2.5 py-1 text-[11px] text-[#63636B]">
                  {copy.uploadingMedia}
                </span>
              ) : null}
              {attachedImages.map((img, i) => (
                <span
                  key={`${img.name}-${i}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#E4E4E7] bg-[#F6F6F7] px-2.5 py-1 text-[11px] text-[#09090B]"
                >
                  <span className="max-w-28 truncate">{img.name}</span>
                  {img.assetId && onPromoteAssetToExample ? (
                    <button
                      type="button"
                      onClick={() => void promoteAsset(img.assetId!)}
                      className="rounded-full bg-[#09090B] px-2 py-0.5 text-[10px] font-semibold text-white"
                    >
                      {promotedIds[img.assetId] || exampleFileId === img.assetId
                        ? copy.promotedExample
                        : copy.promoteExample}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setAttachedImages((curr) => curr.filter((_, idx) => idx !== i))}
                    className="font-semibold text-[#63636B] hover:text-[#09090B]"
                  >
                    ×
                  </button>
                </span>
              ))}
              {attachedMedia.map((m, i) => (
                <span
                  key={`${m.name}-${i}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#E4E4E7] bg-[#F6F6F7] px-2.5 py-1 text-[11px] text-[#09090B]"
                >
                  <span className="max-w-32 truncate">
                    {m.name} ({formatBytesMb(m.bytes)})
                  </span>
                  {m.assetId && m.kind === 'video' && onPromoteAssetToExample ? (
                    <button
                      type="button"
                      onClick={() => void promoteAsset(m.assetId!)}
                      className="rounded-full bg-[#09090B] px-2 py-0.5 text-[10px] font-semibold text-white"
                    >
                      {promotedIds[m.assetId] || exampleFileId === m.assetId
                        ? copy.promotedExample
                        : copy.promoteExample}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setAttachedMedia((curr) => curr.filter((_, idx) => idx !== i))}
                    className="font-semibold text-[#63636B] hover:text-[#09090B]"
                  >
                    ×
                  </button>
                </span>
              ))}
              {attachedDocs.map((doc, i) => (
                <span
                  key={`${doc.name}-${i}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#E4E4E7] bg-[#F6F6F7] px-2.5 py-1 text-[11px] text-[#09090B]"
                >
                  <span className="max-w-32 truncate">
                    {doc.kind.toUpperCase()} · {doc.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAttachedDocs((curr) => curr.filter((_, idx) => idx !== i))}
                    className="font-semibold text-[#63636B] hover:text-[#09090B]"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          <textarea
            value={draftInput}
            disabled={disabled || sending}
            onChange={(e) => setDraftInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage();
              }
            }}
            rows={2}
            placeholder={copy.inputPlaceholder}
            className="w-full resize-none bg-transparent text-xs text-[#09090B] placeholder:text-[#63636B] focus:outline-none"
          />

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E4E7] pt-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <label
                data-copilot-universal-attach
                title={copy.attachTooltip}
                className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[#E4E4E7] bg-[#F6F6F7] px-3 text-xs font-medium text-[#09090B] transition-colors hover:border-[#09090B]"
              >
                <span>+ {copy.attachImage}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,audio/mpeg,audio/wav,audio/mp4,audio/aac,.pdf,.docx,.txt,.md,.json,.csv"
                  multiple
                  disabled={disabled || sending || uploading}
                  onChange={handleFileChange}
                  className="sr-only"
                />
              </label>

              <select
                aria-label={chatCopy.lookQuestion}
                value={look}
                disabled={disabled}
                onChange={(e) => onChangeLook(e.target.value as TemplateAudience)}
                className="min-h-8 rounded-full border border-[#E4E4E7] bg-white px-2.5 text-[11px] font-medium text-[#52525B]"
              >
                <option value="any">{chatCopy.lookAny}</option>
                <option value="female">{chatCopy.lookFemale}</option>
                <option value="male">{chatCopy.lookMale}</option>
              </select>

              <button
                type="button"
                data-scene-plate-helper
                disabled={disabled || sending}
                onClick={() => {
                  const helperText = buildStationaryPropsScenePlatePrompt({
                    roomDescription: currentState.titleKo || currentState.title || 'warm retro studio set',
                    stationaryProps: [],
                  });
                  setDraftInput((prev) => (prev.trim() ? `${prev.trim()}\n\n${helperText}` : helperText));
                }}
                className="min-h-8 rounded-full border border-[#E4E4E7] bg-white px-2.5 text-[11px] font-medium text-[#52525B] transition-colors hover:border-[#09090B] hover:text-[#09090B] disabled:opacity-40"
              >
                {locale === 'ko' ? '세트장 플레이트 (소품 고정)' : 'Set plate (props baked)'}
              </button>

              <button
                type="button"
                onClick={() => onChangeEngineMode(engineMode === 'auto' ? 'manual' : 'auto')}
                disabled={disabled}
                className="min-h-8 rounded-full border border-[#E4E4E7] bg-white px-2.5 text-[11px] font-medium text-[#52525B] transition-colors hover:border-[#09090B] hover:text-[#09090B]"
              >
                {engineMode === 'auto' ? chatCopy.modelAutoPill : chatCopy.modelManualLabel}
              </button>

              {engineMode === 'manual' ? (
                <select
                  aria-label={chatCopy.modelLabel}
                  value={manualEngine}
                  disabled={disabled}
                  onChange={(e) => onChangeManualEngine(e.target.value)}
                  className="min-h-8 rounded-full border border-[#E4E4E7] bg-white px-2.5 text-[11px] font-medium text-[#09090B]"
                >
                  {filteredEngines.map((eng) => (
                    <option key={eng.id} value={eng.id}>
                      {eng.label}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>

            <button
              type="button"
              data-copilot-send
              disabled={
                disabled ||
                sending ||
                uploading ||
                (!draftInput.trim() &&
                  attachedImages.length === 0 &&
                  attachedDocs.length === 0 &&
                  attachedMedia.length === 0)
              }
              onClick={() => void sendMessage()}
              className="inline-flex min-h-8 items-center justify-center rounded-full bg-[#09090B] px-4 text-xs font-semibold text-white transition-opacity disabled:opacity-40"
            >
              {sending ? copy.sending : copy.send}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
