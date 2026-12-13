'use client';

import { useState } from 'react';
import type { Dictionary } from '@/messages/en';
import type { Locale } from '@/lib/i18n/config';
import type { MakerWork } from '@/lib/makers/works';
import type { SanitizedMakerPostPatch } from '@/lib/makers/post-ai-contract';
import { CREATOR_WORKSPACE_PATH } from '@/lib/creator-platform/links';
import { BUTTON, BUTTON_OUTLINE, FIELD } from '@/components/creators/styles';

interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
  patch?: SanitizedMakerPostPatch | null;
}

export function PostAiDock({
  locale,
  blogCopy,
  draft,
  works,
  templates,
  disabled = false,
  canUndo = false,
  onApplyPatch,
  onUndoPatch,
}: {
  locale: Locale;
  blogCopy: Dictionary['makerBlog'];
  draft: {
    title: string;
    summary: string;
    coverWorkId: string | null;
    blocksCount: number;
    blocks?: ReadonlyArray<{ type: string; summary: string }>;
  };
  works: readonly MakerWork[];
  templates: ReadonlyArray<{ slug: string; title: string }>;
  disabled?: boolean;
  canUndo?: boolean;
  onApplyPatch: (patch: SanitizedMakerPostPatch) => void;
  onUndoPatch?: () => void;
}) {
  const [open, setOpen] = useState(true);
  const [tab, setTab] = useState<'chat' | 'mcp'>('chat');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [copiedMcp, setCopiedMcp] = useState(false);

  const origin =
    typeof window !== 'undefined' && window.location.origin ? window.location.origin : 'https://twings.app';
  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        twings: {
          type: 'http',
          url: `${origin}/api/mcp`,
          headers: {
            Authorization: 'Bearer <YOUR_TWK_TOKEN>',
          },
        },
      },
    },
    null,
    2,
  );

  async function sendInstruction(text: string) {
    const clean = text.trim();
    if (!clean || busy || disabled) return;
    setBusy(true);
    setErrorText(null);
    const nextHistory = [...messages, { role: 'user' as const, text: clean }];
    setMessages(nextHistory);
    setInput('');

    try {
      const response = await fetch('/api/makers/posts/copilot', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          locale,
          instruction: clean,
          history: nextHistory.slice(-10).map((m) => ({ role: m.role, text: m.text })),
          draft: {
            ...draft,
            blocks: (draft.blocks ?? []).slice(0, 40).map((b) => ({
              type: b.type.slice(0, 24),
              summary: b.summary.slice(0, 400),
            })),
          },
          works: works.slice(0, 40).map((work) => ({
            id: work.id,
            kind: work.kind,
            label: (work.title?.trim() || work.caption?.trim() || `${work.kind} · ${work.id}`).slice(0, 120),
          })),
          templates: templates.slice(0, 40).map((item) => ({
            slug: item.slug.slice(0, 120),
            title: item.title.slice(0, 120),
          })),
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        reply?: { assistantMessage: string; patch: SanitizedMakerPostPatch | null };
      };
      if (!response.ok || !data.ok || !data.reply) {
        setErrorText(blogCopy.aiDockUnavailable);
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: data.reply!.assistantMessage,
          patch: data.reply!.patch,
        },
      ]);
    } catch {
      setErrorText(blogCopy.aiDockUnavailable);
    } finally {
      setBusy(false);
    }
  }

  async function copyMcpConfig() {
    try {
      await navigator.clipboard.writeText(mcpSnippet);
      setCopiedMcp(true);
      setTimeout(() => setCopiedMcp(false), 2000);
    } catch {
      setCopiedMcp(false);
    }
  }

  return (
    <section
      data-post-ai-dock
      data-open={open ? 'true' : 'false'}
      className="rounded-2xl border border-[#09090B]/12 bg-white shadow-[0_8px_30px_-12px_rgba(9,9,11,0.12)]"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-[#09090B]">{blogCopy.aiDockTitle}</h2>
          {open ? (
            <div className="inline-flex rounded-full bg-[#F4F4F5] p-0.5 text-xs">
              <button
                type="button"
                data-post-ai-tab="chat"
                onClick={() => setTab('chat')}
                className={`rounded-full px-3 py-1 font-medium transition-colors ${
                  tab === 'chat' ? 'bg-white text-[#09090B] shadow-xs' : 'text-[#52525B]'
                }`}
              >
                {blogCopy.aiDockTabChat}
              </button>
              <button
                type="button"
                data-post-ai-tab="mcp"
                onClick={() => setTab('mcp')}
                className={`rounded-full px-3 py-1 font-medium transition-colors ${
                  tab === 'mcp' ? 'bg-white text-[#09090B] shadow-xs' : 'text-[#52525B]'
                }`}
              >
                {blogCopy.aiDockTabMcp}
              </button>
            </div>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {canUndo && onUndoPatch ? (
            <button
              type="button"
              data-post-ai-undo
              onClick={onUndoPatch}
              className="inline-flex min-h-9 items-center rounded-full border border-hairline px-3.5 text-xs font-medium text-[#CC1573] transition-colors hover:bg-[#F4F4F5]"
            >
              {blogCopy.aiDockUndo}
            </button>
          ) : null}
          <button
            type="button"
            data-post-ai-dock-toggle
            onClick={() => setOpen((prev) => !prev)}
            className="inline-flex min-h-9 items-center rounded-full border border-hairline px-3.5 text-xs font-medium text-[#09090B] transition-colors hover:bg-[#F4F4F5]"
          >
            {open ? blogCopy.aiDockHide : blogCopy.aiDockOpen}
          </button>
        </div>
      </header>

      {open ? (
        <div className="p-5">
          {tab === 'chat' ? (
            <div className="space-y-4">
              {messages.length === 0 ? (
                <div className="flex flex-wrap gap-2">
                  {[blogCopy.aiDockStarter1, blogCopy.aiDockStarter2].map((starter) => (
                    <button
                      key={starter}
                      type="button"
                      disabled={busy || disabled}
                      onClick={() => void sendInstruction(starter)}
                      className="rounded-full border border-hairline bg-[#F4F4F5]/70 px-3.5 py-2 text-xs font-medium text-[#09090B] transition-colors hover:bg-[#F4F4F5] disabled:opacity-45"
                    >
                      {starter}
                    </button>
                  ))}
                </div>
              ) : (
                <ul className="max-h-64 space-y-2.5 overflow-y-auto pr-1">
                  {messages.map((turn, idx) => (
                    <li
                      key={idx}
                      className={`rounded-xl px-3.5 py-2.5 text-sm leading-relaxed break-keep ${
                        turn.role === 'user'
                          ? 'ml-8 bg-[#09090B] text-white'
                          : 'mr-8 border border-hairline bg-[#F4F4F5]/70 text-[#09090B]'
                      }`}
                    >
                      <p className="whitespace-pre-line">{turn.text}</p>
                      {turn.role === 'assistant' && turn.patch ? (
                        <button
                          type="button"
                          data-post-ai-apply
                          onClick={() => onApplyPatch(turn.patch!)}
                          className="mt-2.5 inline-flex min-h-9 items-center rounded-full bg-[#FF58AE] px-4 text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#FF389F]"
                        >
                          {blogCopy.aiDockApply}
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}

              {errorText ? (
                <p role="status" className="text-xs font-medium text-[#CC1573]">
                  {errorText}
                </p>
              ) : null}

              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void sendInstruction(input);
                }}
                className="flex flex-col gap-2 sm:flex-row sm:items-center"
              >
                <input
                  type="text"
                  data-post-ai-input
                  disabled={busy || disabled}
                  value={input}
                  maxLength={1500}
                  onChange={(event) => setInput(event.target.value)}
                  placeholder={blogCopy.aiDockPlaceholder}
                  className={`${FIELD} mt-0 flex-1`}
                />
                <button
                  type="submit"
                  data-post-ai-send
                  disabled={busy || disabled || !input.trim()}
                  className={BUTTON}
                >
                  {busy ? blogCopy.aiDockSending : blogCopy.aiDockSend}
                </button>
              </form>
            </div>
          ) : (
            <div data-post-mcp-panel className="space-y-3">
              <p className="text-sm leading-relaxed break-keep text-[#52525B]">{blogCopy.aiDockMcpIntro}</p>
              <p className="text-xs font-mono text-[#71717A]">{blogCopy.aiDockMcpToolsLabel}</p>
              <pre className="overflow-x-auto rounded-xl border border-hairline bg-[#09090B] p-3.5 text-xs text-white">
                {mcpSnippet}
              </pre>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  data-post-mcp-copy
                  onClick={() => void copyMcpConfig()}
                  className={BUTTON_OUTLINE}
                >
                  {copiedMcp ? blogCopy.aiDockMcpCopied : blogCopy.aiDockMcpCopy}
                </button>
                <a
                  href={`${CREATOR_WORKSPACE_PATH}#connect`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-10 items-center text-xs font-medium text-[#CC1573] underline-offset-4 hover:underline"
                >
                  {blogCopy.aiDockMcpManageTokens} →
                </a>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
