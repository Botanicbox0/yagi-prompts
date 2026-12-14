'use client';

import { useState, type ChangeEvent } from 'react';
import type { Dictionary } from '@/messages/en';
import { interpolate } from '@/lib/i18n/format';
import {
  MAKER_AI_MAX_IMAGE_BYTES,
  MAKER_AI_MAX_IMAGES,
  type MakerCopilotPatch,
} from '@/lib/makers/format-ai-contract';
import type { TemplateAudience } from '@/lib/template-look/look';

type Copy = Dictionary['makerRecipe']['studio']['copilot'];

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  warnings?: string[];
  patch?: MakerCopilotPatch | null;
  applied?: boolean;
}

interface AttachedImage {
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  base64: string;
  name: string;
}

/**
 * Right-sidebar AI Workflow Copilot (`POST /api/makers/formats/copilot`) with optional
 * reference image context, human-readable patch summary, 1-click apply, and undo.
 */
export function FormatCopilotPanel({
  copy,
  locale,
  disabled,
  currentState,
  modelPreference = 'auto',
  canUndo,
  onApplyPatch,
  onUndoPatch,
}: {
  copy: Copy;
  locale: 'ko' | 'en';
  disabled: boolean;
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
  onApplyPatch: (patch: MakerCopilotPatch) => void;
  onUndoPatch: () => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draftInput, setDraftInput] = useState('');
  const [attachedImages, setAttachedImages] = useState<AttachedImage[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  async function readImageFile(file: File): Promise<AttachedImage | null> {
    if (
      file.type !== 'image/jpeg' &&
      file.type !== 'image/png' &&
      file.type !== 'image/webp'
    ) {
      return null;
    }
    if (file.size > MAKER_AI_MAX_IMAGE_BYTES) {
      setError(copy.imageTooLarge);
      return null;
    }
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => reject(new Error('read_failed'));
      reader.readAsDataURL(file);
    });
    return { mime: file.type, base64, name: file.name };
  }

  async function handleAttach(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (!picked.length) return;
    setError(null);
    if (attachedImages.length + picked.length > MAKER_AI_MAX_IMAGES) {
      setError(copy.imageLimit);
    }
    const room = Math.max(0, MAKER_AI_MAX_IMAGES - attachedImages.length);
    const loaded: AttachedImage[] = [];
    for (const file of picked.slice(0, room)) {
      const img = await readImageFile(file).catch(() => null);
      if (img) loaded.push(img);
    }
    if (loaded.length) {
      setAttachedImages((curr) => [...curr, ...loaded].slice(0, MAKER_AI_MAX_IMAGES));
    }
  }

  async function sendMessage(textOverride?: string) {
    const content = (textOverride ?? draftInput).trim();
    if (!content || sending || disabled) return;
    setError(null);
    setStatusNote(null);
    const userMsg: ChatMessage = { id: `u_${Date.now()}`, role: 'user', content };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (!textOverride) setDraftInput('');
    const sentImages = attachedImages;
    setAttachedImages([]);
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
          attachedImages: sentImages.map(({ mime, base64 }) => ({ mime, base64 })),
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
      setMessages((curr) => [
        ...curr,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: body.reply!.assistantMessage!,
          warnings: body.reply!.warnings ?? [],
          patch: body.reply!.patch ?? null,
        },
      ]);
    } catch {
      setError(copy.errorFallback);
    } finally {
      setSending(false);
    }
  }

  function patchSummaryItems(patch: MakerCopilotPatch): string[] {
    const items: string[] = [];
    if (patch.title || patch.titleKo) items.push(copy.patchFields.title);
    if (patch.medium) items.push(copy.patchFields.medium);
    if (patch.look) items.push(copy.patchFields.look);
    if (patch.steps?.length) items.push(`${copy.patchFields.steps} (${patch.steps.length})`);
    if (patch.audioRefIndex !== undefined) items.push(copy.patchFields.audio);
    if (patch.postProcessSpec !== undefined) items.push(copy.patchFields.postProcess);
    return items;
  }

  function applyMsgPatch(msgId: string, patch: MakerCopilotPatch) {
    onApplyPatch(patch);
    setMessages((curr) => curr.map((m) => (m.id === msgId ? { ...m, applied: true } : m)));
    setStatusNote(copy.applied);
  }

  return (
    <section
      data-recipe-copilot
      className="flex flex-col space-y-4 rounded-2xl border border-[#09090B]/[0.1] bg-white p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold text-[#09090B]">{copy.heading}</h2>
          <span className="rounded-full bg-[#F4F4F5] px-2.5 py-0.5 text-[11px] font-semibold text-[#52525B]">
            {copy.badge}
          </span>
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
            className="text-xs font-medium text-[#52525B] underline underline-offset-4 hover:text-[#09090B]"
          >
            {copy.undoPatch}
          </button>
        ) : null}
      </div>

      {statusNote ? (
        <p role="status" className="rounded-xl bg-[#F4F4F5] px-3 py-2 text-xs font-medium text-[#09090B]">
          {statusNote}
        </p>
      ) : null}

      {messages.length === 0 ? (
        <div className="space-y-3 rounded-xl bg-[#FAFAFA] p-3.5">
          <p className="text-xs leading-relaxed text-[#52525B]">{copy.emptyHint}</p>
          <div className="flex flex-wrap gap-1.5">
            {[copy.starter1, copy.starter2, copy.starter3].map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={disabled || sending}
                onClick={() => void sendMessage(chip)}
                className="rounded-full border border-[#09090B]/[0.12] bg-white px-3 py-1.5 text-left text-xs font-medium text-[#09090B] transition-colors hover:bg-[#F4F4F5] disabled:opacity-40"
              >
                {chip}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="max-h-96 space-y-3 overflow-y-auto pr-1">
          {messages.map((msg) => (
            <div
              key={msg.id}
              data-copilot-message={msg.role}
              className={
                msg.role === 'user'
                  ? 'ml-6 rounded-2xl bg-[#09090B] px-3.5 py-2.5 text-xs leading-relaxed text-white'
                  : 'mr-2 space-y-2.5 rounded-2xl border border-[#09090B]/[0.08] bg-[#FAFAFA] p-3.5 text-xs leading-relaxed text-[#09090B]'
              }
            >
              <p className="whitespace-pre-wrap break-words">{msg.content}</p>
              {msg.warnings && msg.warnings.length > 0 ? (
                <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-[#71717A]">
                  {msg.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              ) : null}
              {msg.patch ? (
                <div className="space-y-2 rounded-xl border border-[#09090B]/[0.1] bg-white p-3">
                  <p className="text-[11px] font-semibold text-[#52525B]">{copy.patchHeading}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {patchSummaryItems(msg.patch).map((label) => (
                      <span
                        key={label}
                        className="rounded-full bg-[#F4F4F5] px-2.5 py-0.5 text-[11px] font-medium text-[#09090B]"
                      >
                        {label}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    data-copilot-apply
                    disabled={disabled}
                    onClick={() => applyMsgPatch(msg.id, msg.patch!)}
                    className="audience-button min-h-9 w-full text-xs"
                  >
                    {msg.applied ? copy.applied : copy.applyPatch}
                  </button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}

      {error ? (
        <p role="alert" className="rounded-xl border border-[#09090B]/[0.16] bg-[#FAFAFA] px-3 py-2 text-xs text-[#09090B]">
          {error}
        </p>
      ) : null}

      <div className="space-y-2 border-t border-hairline pt-3">
        {attachedImages.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            {attachedImages.map((img, i) => (
              <span
                key={`${img.name}-${i}`}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#F4F4F5] px-2.5 py-1 text-[11px] text-[#09090B]"
              >
                <span className="max-w-28 truncate">{img.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachedImages((curr) => curr.filter((_, idx) => idx !== i))}
                  className="font-semibold text-[#71717A] hover:text-[#09090B]"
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
          rows={3}
          placeholder={copy.inputPlaceholder}
          className="w-full resize-none rounded-xl border border-[#09090B]/[0.14] bg-white px-3 py-2.5 text-xs text-[#09090B] placeholder:text-[#71717A] focus:outline-2 focus:outline-offset-2 focus:outline-[#09090B]"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex min-h-9 cursor-pointer items-center rounded-full border border-[#09090B]/[0.14] px-3 text-xs font-medium text-[#52525B] hover:text-[#09090B]">
            <span>
              {attachedImages.length
                ? interpolate(copy.attachedCount, { n: String(attachedImages.length) })
                : copy.attachImage}
            </span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              disabled={disabled || sending || attachedImages.length >= MAKER_AI_MAX_IMAGES}
              onChange={(e) => void handleAttach(e)}
              className="sr-only"
            />
          </label>
          <button
            type="button"
            data-copilot-send
            disabled={disabled || sending || !draftInput.trim()}
            onClick={() => void sendMessage()}
            className="inline-flex min-h-9 items-center justify-center rounded-full bg-[#09090B] px-4 text-xs font-semibold text-white transition-opacity disabled:opacity-40"
          >
            {sending ? copy.sending : copy.send}
          </button>
        </div>
      </div>
    </section>
  );
}
