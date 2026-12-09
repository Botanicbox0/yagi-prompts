'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { AdminMcpClientSnippet, AdminMcpTokenWire } from '@/lib/admin/mcp-tokens';
import {
  TEMPLATE_COPILOT_MAX_IMAGE_BYTES,
  TEMPLATE_COPILOT_MAX_IMAGES,
} from '@/lib/admin/template-copilot-limits';
import type {
  CopilotDraftValidation,
  TemplateCopilotDraft,
  TemplateCopilotReply,
} from '@/lib/admin/template-copilot-contract';
import {
  STUDIO_REF_MAX_ATTACHED,
  type StudioReferenceAsset,
} from '@/lib/renders/studio-reference-contract';
import type { Dictionary } from '@/lib/i18n/dictionaries';

type CopilotLabels = Dictionary['admin']['templateCopilot'];

interface ChatEntry {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  draft?: TemplateCopilotDraft | null;
  validation?: CopilotDraftValidation | null;
  warnings?: string[];
}

interface AttachedImage {
  name: string;
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  base64: string;
}

function setControlValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null, value: string) {
  if (!el) return;
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function readFormSnapshot(root: HTMLElement | null) {
  const container = root?.closest('[data-prompt-workspace]') ?? document;
  const form = container.querySelector('form');
  if (!form) return undefined;
  const qVal = (sel: string) =>
    form.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(sel)?.value ?? '';
  const mediumRaw = qVal('select[name="medium"]');
  const castRaw = qVal('select[name="cast"]');
  const runtimeNum = Number(qVal('input[name="runtimeSeconds"]'));
  return {
    title: qVal('input[name="title"]') || undefined,
    titleKo: qVal('input[name="titleKo"]') || undefined,
    slug: qVal('input[name="slug"]') || undefined,
    medium: mediumRaw === 'image' || mediumRaw === 'video' ? mediumRaw : undefined,
    cast: castRaw === 'solo' || castRaw === 'couple' || castRaw === 'pet' ? castRaw : undefined,
    engine: qVal('select[name="engine"]') || null,
    aspectDefault: qVal('select[name="aspectDefault"]') || null,
    runtimeSeconds: Number.isFinite(runtimeNum) && runtimeNum > 0 ? runtimeNum : null,
    promptText: qVal('textarea[name="promptText"]') || undefined,
  };
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('file_read_failed'));
    reader.readAsDataURL(file);
  });
}

export function TemplateCopilotSidebar({
  labels,
  reusableReferences,
}: {
  labels: CopilotLabels;
  reusableReferences: readonly StudioReferenceAsset[];
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<'api' | 'mcp'>('api');
  const [input, setInput] = useState('');
  const [images, setImages] = useState<AttachedImage[]>([]);
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [appliedMsg, setAppliedMsg] = useState<string | null>(null);

  // Admin MCP state
  const [mcpLoaded, setMcpLoaded] = useState(false);
  const [tokens, setTokens] = useState<AdminMcpTokenWire[]>([]);
  const [snippets, setSnippets] = useState<AdminMcpClientSnippet[]>([]);
  const [selectedClient, setSelectedClient] = useState<'claude' | 'codex' | 'antigravity'>('claude');
  const [tokenLabel, setTokenLabel] = useState('');
  const [minting, setMinting] = useState(false);
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (tab !== 'mcp' || mcpLoaded) return;
    let alive = true;
    fetch('/api/admin/mcp-tokens', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!alive || !json?.ok) return;
        setTokens(Array.isArray(json.tokens) ? json.tokens : []);
        setSnippets(Array.isArray(json.snippets) ? json.snippets : []);
        setMcpLoaded(true);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [tab, mcpLoaded]);

  const activeSnippet = useMemo(() => {
    const found = snippets.find((s) => s.clientId === selectedClient) ?? snippets[0];
    if (!found) return null;
    if (!freshToken) return found.configText;
    return found.configText.replace('<YOUR_TWADM_TOKEN>', freshToken);
  }, [snippets, selectedClient, freshToken]);

  async function handleAttachImages(files: FileList | null) {
    if (!files || files.length === 0) return;
    setErrorMsg(null);
    const next: AttachedImage[] = [...images];
    for (const file of Array.from(files)) {
      if (next.length >= TEMPLATE_COPILOT_MAX_IMAGES) break;
      const mime = file.type as AttachedImage['mime'];
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) continue;
      if (file.size > TEMPLATE_COPILOT_MAX_IMAGE_BYTES) continue;
      const dataUrl = await fileToDataUrl(file);
      if (dataUrl) next.push({ name: file.name, mime, base64: dataUrl });
    }
    setImages(next);
    if (fileRef.current) fileRef.current.value = '';
  }

  async function handleSend() {
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    setErrorMsg(null);
    setAppliedMsg(null);

    const userMsg: ChatEntry = { id: `u-${Date.now()}`, role: 'user', content: trimmed };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setSending(true);

    try {
      const res = await fetch('/api/admin/prompt-copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
          currentForm: readFormSnapshot(rootRef.current),
          attachedReferences: reusableReferences.slice(0, STUDIO_REF_MAX_ATTACHED).map((a) => ({
            assetId: a.id,
            kind: a.kind,
            role: a.role,
            label: a.label,
            durationSeconds: a.durationSeconds ?? null,
          })),
          attachedImages: images.map((img) => ({ mime: img.mime, base64: img.base64 })),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        message?: string;
        detail?: string;
        reply?: TemplateCopilotReply;
        validation?: CopilotDraftValidation | null;
      };
      if (!res.ok || !json.ok || !json.reply) {
        setErrorMsg(json.message ?? json.detail ?? json.code ?? 'copilot_error');
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: json.reply!.assistantMessage,
          draft: json.reply!.draft ?? null,
          validation: json.validation ?? null,
          warnings: json.reply!.warnings ?? [],
        },
      ]);
      setImages([]);
    } catch {
      setErrorMsg('network_error');
    } finally {
      setSending(false);
    }
  }

  function applyDraftToLeftForm(draft: TemplateCopilotDraft) {
    const container = rootRef.current?.closest('[data-prompt-workspace]') ?? document;
    const form = container.querySelector('form');
    if (!form) return;

    if (draft.title) setControlValue(form.querySelector('input[name="title"]'), draft.title);
    if (draft.titleKo) setControlValue(form.querySelector('input[name="titleKo"]'), draft.titleKo);
    if (draft.slug) setControlValue(form.querySelector('input[name="slug"]'), draft.slug);
    if (draft.medium) setControlValue(form.querySelector('select[name="medium"]'), draft.medium);
    if (draft.cast) setControlValue(form.querySelector('select[name="cast"]'), draft.cast);
    if (draft.look) setControlValue(form.querySelector('select[name="look"]'), draft.look);
    if (draft.engine) setControlValue(form.querySelector('select[name="engine"]'), draft.engine);
    if (draft.aspectDefault) setControlValue(form.querySelector('select[name="aspectDefault"]'), draft.aspectDefault);
    if (draft.runtimeSeconds != null) {
      setControlValue(form.querySelector('input[name="runtimeSeconds"]'), String(draft.runtimeSeconds));
    }
    if (draft.suggestedPriceCents != null) {
      setControlValue(form.querySelector('input[name="priceCents"]'), String(draft.suggestedPriceCents));
    }
    if (draft.suggestedPriceKrw != null) {
      setControlValue(form.querySelector('input[name="priceKrw"]'), String(draft.suggestedPriceKrw));
    }
    if (draft.promptText) {
      setControlValue(form.querySelector('textarea[name="promptText"]'), draft.promptText);
    }
    if (draft.processMd !== undefined && draft.processMd !== null) {
      setControlValue(form.querySelector('textarea[name="processMd"]'), draft.processMd);
    }
    if (draft.processMdKo !== undefined && draft.processMdKo !== null) {
      setControlValue(form.querySelector('textarea[name="processMdKo"]'), draft.processMdKo);
    }
    if (draft.useCase && draft.useCase.length > 0) {
      const wanted = new Set(draft.useCase);
      form.querySelectorAll<HTMLInputElement>('input[type="checkbox"][name="useCase"]').forEach((cb) => {
        const shouldCheck = wanted.has(cb.value as (typeof draft.useCase)[number]);
        if (cb.checked !== shouldCheck) cb.click();
      });
    }
    if (draft.fixedReferenceIds && draft.fixedReferenceIds.length > 0) {
      window.dispatchEvent(
        new CustomEvent('twings:apply-fixed-refs', {
          detail: { assetIds: draft.fixedReferenceIds },
        }),
      );
    }
    if (draft.postProcessSpec !== undefined) {
      window.dispatchEvent(
        new CustomEvent('twings:apply-post-process', {
          detail: { spec: draft.postProcessSpec },
        }),
      );
    }
    setAppliedMsg(labels.appliedNotice);
  }

  async function handleMintToken() {
    if (minting) return;
    setMinting(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/mcp-tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'mint',
          clientId: selectedClient,
          label: tokenLabel.trim() || undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        token?: string;
        record?: AdminMcpTokenWire;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.token || !json.record) {
        setErrorMsg(json.error ?? 'mint_failed');
        return;
      }
      setFreshToken(json.token);
      setTokens((prev) => [json.record!, ...prev]);
      setTokenLabel('');
    } finally {
      setMinting(false);
    }
  }

  async function handleRevokeToken(tokenId: string) {
    const res = await fetch('/api/admin/mcp-tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'revoke', tokenId }),
    });
    if (res.ok) {
      setTokens((prev) => prev.filter((t) => t.id !== tokenId));
    }
  }

  async function copyText(id: string, value: string) {
    await navigator.clipboard.writeText(value).catch(() => undefined);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
  }

  return (
    <aside
      ref={rootRef}
      data-template-copilot
      className="admin-card flex flex-col gap-3 rounded-[14px] p-4 xl:sticky xl:top-6"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[14px] font-semibold tracking-tight">{labels.heading}</h2>
        <span className="rounded-full bg-[var(--accent)]/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-accent">
          {labels.badgeLocal}
        </span>
      </div>

      {/* Mode tabs */}
      <div className="grid grid-cols-2 gap-1 rounded-[8px] border border-hairline p-1 text-[11.5px]">
        <button
          type="button"
          onClick={() => setTab('api')}
          className={`rounded-[6px] px-2 py-1.5 font-medium transition ${
            tab === 'api' ? 'bg-black text-white' : 'opacity-75 hover:opacity-100'
          }`}
        >
          {labels.tabApi}
        </button>
        <button
          type="button"
          onClick={() => setTab('mcp')}
          className={`rounded-[6px] px-2 py-1.5 font-medium transition ${
            tab === 'mcp' ? 'bg-black text-white' : 'opacity-75 hover:opacity-100'
          }`}
        >
          {labels.tabMcp}
        </button>
      </div>

      {tab === 'api' ? (
        <div className="flex flex-col gap-3">
          <p className="text-[12px] leading-relaxed opacity-75">{labels.apiIntro}</p>

          {messages.length > 0 && (
            <div className="flex max-h-[360px] flex-col gap-2.5 overflow-y-auto rounded-[8px] border border-hairline bg-white p-2.5">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col gap-1.5 rounded-[8px] p-2.5 text-[12px] ${
                    m.role === 'user' ? 'bg-black/[0.04]' : 'border border-hairline bg-white'
                  }`}
                >
                  <p className="whitespace-pre-wrap leading-relaxed">{m.content}</p>
                  {m.validation && (m.validation.errors.length > 0 || m.validation.warnings.length > 0) && (
                    <div className="rounded border border-hairline bg-black/[0.02] p-2 font-mono text-[10.5px]">
                      {m.validation.errors.map((err, idx) => (
                        <p key={`e-${idx}`} className="admin-text-danger">
                          • {err}
                        </p>
                      ))}
                      {m.validation.warnings.map((w, idx) => (
                        <p key={`w-${idx}`} className="opacity-75">
                          • {w}
                        </p>
                      ))}
                    </div>
                  )}
                  {m.warnings && m.warnings.length > 0 && (
                    <ul className="list-disc pl-4 text-[11px] opacity-75">
                      {m.warnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  )}
                  {m.draft && (
                    <button
                      type="button"
                      data-copilot-apply
                      onClick={() => applyDraftToLeftForm(m.draft!)}
                      className="mt-1 rounded-[8px] bg-[var(--accent)] px-3 py-1.5 text-[12px] font-semibold text-white"
                    >
                      {labels.applyAll}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {appliedMsg && (
            <p className="rounded-[8px] border border-emerald-500/40 bg-emerald-500/10 p-2 text-[11.5px] text-emerald-800">
              {appliedMsg}
            </p>
          )}
          {errorMsg && <p className="admin-text-danger font-mono text-[11px]">{errorMsg}</p>}

          <div className="flex flex-col gap-2">
            <textarea
              value={input}
              onChange={(ev) => setInput(ev.target.value)}
              rows={4}
              placeholder={labels.promptPlaceholder}
              className="w-full rounded-[8px] border border-hairline bg-white p-2.5 text-[12.5px]"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="sr-only"
                onChange={(ev) => void handleAttachImages(ev.target.files)}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="admin-btn px-2.5 py-1 text-[11px]"
              >
                {labels.attachRefs} {images.length > 0 ? `(${images.length})` : ''}
              </button>
              <button
                type="button"
                disabled={sending || !input.trim()}
                onClick={() => void handleSend()}
                className="rounded-[8px] bg-black px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-45"
              >
                {sending ? labels.runningCopilot : labels.runCopilot}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-[12px] leading-relaxed opacity-75">{labels.mcpIntro}</p>

          <div className="flex flex-col gap-2 rounded-[8px] border border-hairline bg-white p-2.5">
            <div className="flex gap-1.5 text-[11px]">
              {(['claude', 'codex', 'antigravity'] as const).map((cid) => (
                <button
                  key={cid}
                  type="button"
                  onClick={() => setSelectedClient(cid)}
                  className={`rounded border px-2 py-1 font-mono uppercase ${
                    selectedClient === cid ? 'border-accent text-accent font-semibold' : 'border-hairline opacity-70'
                  }`}
                >
                  {cid}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={tokenLabel}
              onChange={(ev) => setTokenLabel(ev.target.value)}
              placeholder={labels.mcpMintLabel}
              className="rounded border border-hairline px-2 py-1.5 text-[12px]"
            />
            <button
              type="button"
              disabled={minting}
              onClick={() => void handleMintToken()}
              className="rounded-[8px] bg-black px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-45"
            >
              {minting ? labels.mcpMinting : labels.mcpMintButton}
            </button>
          </div>

          {freshToken && (
            <div className="flex flex-col gap-1.5 rounded-[8px] border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-[11.5px]">
              <p className="font-semibold text-emerald-900">{labels.mcpTokenCreatedTitle}</p>
              <code className="break-all font-mono text-[11px]">{freshToken}</code>
              <button
                type="button"
                onClick={() => void copyText('token', freshToken)}
                className="admin-btn self-start px-2 py-1 text-[11px]"
              >
                {copiedId === 'token' ? labels.mcpCopied : labels.mcpCopyToken}
              </button>
            </div>
          )}

          {activeSnippet && (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-mono opacity-75">
                  {snippets.find((s) => s.clientId === selectedClient)?.label ?? 'MCP Config'}
                </span>
                <button
                  type="button"
                  onClick={() => void copyText('snippet', activeSnippet)}
                  className="admin-btn px-2 py-0.5 text-[10.5px]"
                >
                  {copiedId === 'snippet' ? labels.mcpCopied : labels.mcpCopyToken}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-[8px] border border-hairline bg-white p-2.5 font-mono text-[10.5px]">
                {activeSnippet}
              </pre>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <span className="font-mono text-[11px] font-semibold uppercase opacity-75">
              {labels.mcpActiveTokens}
            </span>
            {tokens.length === 0 ? (
              <p className="text-[11.5px] opacity-65">{labels.mcpNoTokens}</p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {tokens.map((tok) => (
                  <li
                    key={tok.id}
                    className="flex items-center justify-between gap-2 rounded border border-hairline bg-white px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">{tok.label}</p>
                      <p className="font-mono text-[10px] opacity-65">
                        {tok.tokenPrefix}… · {tok.lastUsedAt ? tok.lastUsedAt.slice(0, 10) : labels.mcpNeverUsed}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRevokeToken(tok.id)}
                      className="admin-btn shrink-0 px-2 py-0.5 text-[10.5px]"
                    >
                      {labels.mcpRevoke}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <p className="text-[11px] leading-snug opacity-65">{labels.mcpSecurityNote}</p>
        </div>
      )}
    </aside>
  );
}
