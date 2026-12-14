'use client';

import { useEffect, useRef, useState } from 'react';
import type { Dictionary } from '@/messages/en';
import type { Locale } from '@/lib/i18n/config';
import type { MakerWork } from '@/lib/makers/works';
import type { SanitizedMakerPostPatch } from '@/lib/makers/post-ai-contract';
import { CREATOR_WORKSPACE_PATH } from '@/lib/creator-platform/links';
import { Button } from '@/components/ui/button';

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
  canManage = true,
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
  canManage?: boolean;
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

  const log = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages, tab, open]);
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
      setErrorText(null);
      await navigator.clipboard.writeText(mcpSnippet);
      setCopiedMcp(true);
      setTimeout(() => setCopiedMcp(false), 2000);
    } catch {
      setCopiedMcp(false);
      setErrorText(blogCopy.aiDockCopyError);
    }
  }

  return (
    <section
      data-post-ai-dock
      data-open={open ? 'true' : 'false'}
      className="sticky bottom-0 z-20 max-h-[42dvh] shrink-0 overflow-y-auto overscroll-contain border-t border-hairline bg-[var(--ds-bg-glass)] px-4 pb-[env(safe-area-inset-bottom)] backdrop-blur-lg"
    >
      <div className="mx-auto max-w-[740px]">
        <header className="flex min-h-12 items-center gap-3 sm:gap-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight">
            <svg
              aria-hidden="true"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinejoin="round"
            >
              <path d="m4 16 12-12a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4M4 6h6M7 3v6" />
            </svg>
            <span className={open ? 'sr-only sm:not-sr-only' : ''}>{blogCopy.aiDockTitle}</span>
          </h2>
          {open &&
            (['chat', 'mcp'] as const).map((value) => (
              <button
                key={value}
                type="button"
                data-post-ai-tab={value}
                aria-pressed={tab === value}
                onClick={() => {
                  setTab(value);
                  setErrorText(null);
                }}
                className="min-h-10 text-[13px] font-medium whitespace-nowrap text-[var(--ds-text-muted)] transition-colors hover:text-zinc-950 aria-pressed:font-semibold aria-pressed:text-zinc-950 aria-pressed:underline aria-pressed:underline-offset-[6px]"
              >
                {value === 'chat' ? blogCopy.aiDockTabChat : blogCopy.aiDockTabMcp}
              </button>
            ))}
          <div className="ml-auto flex items-center gap-2">
            {canUndo && onUndoPatch && (
              <button
                type="button"
                data-post-ai-undo
                disabled={disabled}
                onClick={onUndoPatch}
                className="min-h-10 text-xs underline underline-offset-4"
              >
                {blogCopy.aiDockUndo}
              </button>
            )}
            <button
              type="button"
              data-post-ai-dock-toggle
              aria-expanded={open}
              aria-controls="post-assistant"
              aria-label={open ? blogCopy.aiDockHide : blogCopy.aiDockOpen}
              onClick={() => setOpen(!open)}
              className="grid size-10 shrink-0 place-items-center rounded-full transition-colors hover:bg-zinc-100"
            >
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" className={open ? '' : 'rotate-180'}>
                <path d="m4 7 6 6 6-6" stroke="currentColor" fill="none" strokeWidth="1.6" />
              </svg>
            </button>
          </div>
        </header>
        <div id="post-assistant" hidden={!open} className="pb-3">
          {tab === 'chat' ? (
            <>
              {messages.length > 0 && (
                <ul
                  ref={log}
                  role="log"
                  className="mb-3 max-h-[20dvh] space-y-3 overflow-y-auto overscroll-contain pr-2 text-sm leading-relaxed"
                >
                  {messages.map((turn, idx) => (
                    <li
                      key={idx}
                      className={
                        turn.role === 'user' ? 'ml-auto w-fit max-w-[90%] rounded-xl bg-zinc-100 px-3 py-2' : 'mr-4'
                      }
                    >
                      <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{turn.text}</p>
                      {turn.patch && (
                        <Button
                          data-post-ai-apply
                          disabled={disabled}
                          variant="primary"
                          onClick={() => onApplyPatch(turn.patch!)}
                          className="mt-2"
                        >
                          {blogCopy.aiDockApply}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <form
                className="flex items-center gap-2 rounded-[20px] border border-black/15 bg-white p-1 pl-4 focus-within:border-[var(--ds-accent-focus)]"
                onSubmit={(event) => {
                  event.preventDefault();
                  void sendInstruction(input);
                }}
              >
                <input
                  type="text"
                  data-post-ai-input
                  aria-label={blogCopy.aiDockTitle}
                  disabled={busy || disabled}
                  value={input}
                  maxLength={1500}
                  onChange={(event) => setInput(event.target.value)}
                  placeholder={blogCopy.aiDockPlaceholder}
                  className="min-w-0 flex-1 bg-transparent text-base placeholder:text-[var(--ds-text-muted)] focus:outline-none sm:text-sm"
                />
                <Button
                  type="submit"
                  data-post-ai-send
                  variant="primary"
                  loading={busy}
                  disabled={disabled || !input.trim()}
                >
                  {busy ? blogCopy.aiDockSending : blogCopy.aiDockSend}
                </Button>
              </form>
            </>
          ) : (
            <div data-post-mcp-panel className="space-y-2 text-sm leading-relaxed">
              <p>{blogCopy.aiDockMcpToolsLabel}</p>
              <p className="text-[var(--ds-text-muted)]">{blogCopy.aiDockMcpIntro}</p>
              <div className="flex flex-wrap items-center gap-4">
                <Button data-post-mcp-copy onClick={() => void copyMcpConfig()}>
                  {copiedMcp ? blogCopy.aiDockMcpCopied : blogCopy.aiDockMcpCopy}
                </Button>
                {canManage && (
                  <a
                    href={`${CREATOR_WORKSPACE_PATH}#connect`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center underline underline-offset-4"
                  >
                    {blogCopy.aiDockMcpManageTokens} ↗
                  </a>
                )}
              </div>
            </div>
          )}
          {errorText && (
            <p role="status" className="mt-2 text-sm text-[var(--ds-status-danger)]">
              {errorText}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
