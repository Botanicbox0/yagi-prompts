'use client';

import { useRef, useState } from 'react';
import { BUTTON, BUTTON_OUTLINE, FIELD, HINT } from './styles';

/**
 * docs/PLATFORM-2.0.md §20 — the Creative Studio's islands: the cover, the avatar, the selected works
 * and the agent (MCP) tokens. Each talks to one same-origin JSON route (/api/makers/works,
 * /api/makers/tokens); the server re-checks the creative on every call, and answers carry ids and
 * codes only. Files go up as the raw body, as the recipe editor's do (4 MB, type from the bytes).
 */

type Errors = Record<string, string>;
const errorText = (errors: Errors, code: string | undefined) => (code && errors[code]) || errors.unavailable || code || '';

async function call<T>(url: string, init: RequestInit): Promise<{ ok: true; body: T } | { ok: false; code: string }> {
  try {
    const response = await fetch(url, { credentials: 'same-origin', ...init });
    const body = (await response.json().catch(() => ({}))) as T & { code?: string };
    return response.ok ? { ok: true, body } : { ok: false, code: body.code ?? 'unavailable' };
  } catch { return { ok: false, code: 'unavailable' }; }
}

export function AvatarUpload({ handle, version, name, copy }: {
  handle: string | null; version: string | null; name: string | null;
  copy: { label: string; hint: string; upload: string; remove: string; errors: Errors };
}) {
  const [current, setCurrent] = useState(version);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const src = current ? (handle ? `/api/makers/media/avatar-${handle}?v=${current}` : `/api/makers/media/avatar-me?v=${current}`) : null;
  const initial = [...(name ?? handle ?? '@').trim()][0]?.toUpperCase() ?? '@';

  async function upload(file: File) {
    setBusy(true); setError(null);
    const result = await call<{ avatarVersion: string }>('/api/makers/works?kind=avatar', { method: 'POST', body: file, headers: { 'Content-Type': file.type || 'application/octet-stream' } });
    setBusy(false);
    if (result.ok) setCurrent(result.body.avatarVersion); else setError(errorText(copy.errors, result.code));
  }
  async function remove() {
    setBusy(true); setError(null);
    const result = await call('/api/makers/works?kind=avatar', { method: 'DELETE' });
    setBusy(false);
    if (result.ok) setCurrent(null); else setError(errorText(copy.errors, result.code));
  }

  return (
    <div data-creative-avatar-upload className="flex flex-wrap items-center gap-4">
      <span className="inline-flex size-20 items-center justify-center overflow-hidden rounded-full bg-on-surface/10 text-2xl font-black">
        {/* eslint-disable-next-line @next/next/no-img-element -- the creative's own avatar through the gateway */}
        {src ? <img src={src} alt="" className="h-full w-full object-cover" /> : <span aria-hidden="true">{initial}</span>}
      </span>
      <div className="space-y-2">
        <p className="text-sm font-medium">{copy.label}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => input.current?.click()} className={`${BUTTON_OUTLINE} min-h-10 px-4 py-2`}>{copy.upload}</button>
          {current && <button type="button" disabled={busy} onClick={remove} className="inline-flex min-h-10 items-center px-2 text-sm underline underline-offset-4 disabled:opacity-40">{copy.remove}</button>}
        </div>
        <span className={HINT}>{copy.hint}</span>
        {error && <p role="alert" className="text-sm text-accent">{error}</p>}
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void upload(file); }} />
      </div>
    </div>
  );
}

/**
 * The profile banner (0071), previewed at the public page's desktop shape (3:1). Upload, replace and
 * remove go to the same route as the avatar; the server crops to 2:1 and strips the metadata.
 */
export function CoverUpload({ handle, version, copy }: {
  handle: string | null; version: string | null;
  copy: { label: string; hint: string; upload: string; replace: string; remove: string; errors: Errors };
}) {
  const [current, setCurrent] = useState(version);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const src = current ? (handle ? `/api/makers/media/cover-${handle}?v=${current}` : `/api/makers/media/cover-me?v=${current}`) : null;

  async function upload(file: File) {
    setBusy(true); setError(null);
    const result = await call<{ coverVersion: string }>('/api/makers/works?kind=cover', { method: 'POST', body: file, headers: { 'Content-Type': file.type || 'application/octet-stream' } });
    setBusy(false);
    if (result.ok) setCurrent(result.body.coverVersion); else setError(errorText(copy.errors, result.code));
  }
  async function remove() {
    setBusy(true); setError(null);
    const result = await call('/api/makers/works?kind=cover', { method: 'DELETE' });
    setBusy(false);
    if (result.ok) setCurrent(null); else setError(errorText(copy.errors, result.code));
  }

  return (
    <div data-creative-cover-upload className="space-y-3">
      <p className="text-sm font-medium">{copy.label}</p>
      <div aria-busy={busy} className="relative aspect-[3/1] overflow-hidden rounded-2xl border border-hairline bg-on-surface/[0.04]">
        {/* eslint-disable-next-line @next/next/no-img-element -- the creative's own cover through the gateway */}
        {src && <img src={src} alt="" className="h-full w-full object-cover" />}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => input.current?.click()} className={`${BUTTON_OUTLINE} min-h-10 px-4 py-2`}>{current ? copy.replace : copy.upload}</button>
        {current && <button type="button" disabled={busy} onClick={remove} className="inline-flex min-h-10 items-center px-2 text-sm underline underline-offset-4 disabled:opacity-40">{copy.remove}</button>}
      </div>
      <span className={HINT}>{copy.hint}</span>
      {error && <p role="alert" className="text-sm text-accent">{error}</p>}
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void upload(file); }} />
    </div>
  );
}

export interface StudioWork {
  id: string;
  kind: 'image' | 'video';
  title: string | null;
  caption: string | null;
  linkUrl: string | null;
  portfolioVisible?: boolean;
}
export interface WorksCopy {
  heading: string; lede: string; hint: string; upload: string; uploading: string; count: string; empty: string; titleLabel: string; captionLabel: string;
  linkLabel: string; save: string; saved: string; remove: string; moveUp: string; moveDown: string;
  editDetails?: string; showInPortfolio?: string; hideFromPortfolio?: string; blogMediaHeading?: string; blogMediaHint?: string;
  errors: Errors;
}

export function WorksManager({ initial, copy }: { initial: StudioWork[]; copy: WorksCopy }) {
  const [works, setWorks] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const portfolioWorks = works.filter((work) => work.portfolioVisible !== false);
  const blogMediaWorks = works.filter((work) => work.portfolioVisible === false);

  async function upload(files: FileList) {
    setError(null);
    for (const file of Array.from(files)) {
      setBusy('upload');
      const result = await call<{ work: StudioWork; unchanged: boolean }>('/api/makers/works?kind=work', { method: 'POST', body: file, headers: { 'Content-Type': file.type || 'application/octet-stream' } });
      if (!result.ok) { setError(errorText(copy.errors, result.code)); break; }
      const work = result.body.work;
      setWorks((list) => (list.some((item) => item.id === work.id) ? list : [...list, work]));
    }
    setBusy(null);
  }
  async function save(id: string, form: HTMLFormElement) {
    const data = new FormData(form);
    setBusy(id); setError(null);
    const result = await call<{ work: StudioWork }>('/api/makers/works', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, title: data.get('title'), caption: data.get('caption'), link: data.get('link') }) });
    setBusy(null);
    if (result.ok) { setWorks((list) => list.map((item) => (item.id === id ? result.body.work : item))); setSavedId(id); setTimeout(() => setSavedId(null), 1600); }
    else setError(errorText(copy.errors, result.code));
  }
  async function togglePortfolio(id: string, portfolioVisible: boolean) {
    setBusy(id); setError(null);
    const result = await call<{ work: StudioWork }>('/api/makers/works', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, portfolioVisible }),
    });
    setBusy(null);
    if (result.ok) setWorks((list) => list.map((item) => (item.id === id ? result.body.work : item)));
    else setError(errorText(copy.errors, result.code));
  }
  async function remove(id: string) {
    setBusy(id); setError(null);
    const result = await call(`/api/makers/works?id=${id}`, { method: 'DELETE' });
    setBusy(null);
    if (result.ok) setWorks((list) => list.filter((item) => item.id !== id)); else setError(errorText(copy.errors, result.code));
  }
  async function move(id: string, by: -1 | 1) {
    const pIndex = portfolioWorks.findIndex((item) => item.id === id);
    if (pIndex < 0) return;
    const swapIdx = pIndex + by;
    if (swapIdx < 0 || swapIdx >= portfolioWorks.length) return;
    const nextPortfolio = [...portfolioWorks];
    const [item] = nextPortfolio.splice(pIndex, 1);
    nextPortfolio.splice(swapIdx, 0, item!);
    const nextAll = [...nextPortfolio, ...blogMediaWorks];
    setWorks(nextAll); setError(null);
    const result = await call<{ works: StudioWork[] }>('/api/makers/works', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ order: nextAll.map((work) => work.id) }) });
    if (!result.ok) { setWorks(works); setError(errorText(copy.errors, result.code)); }
  }

  return (
    <div data-creative-works-manager className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" disabled={busy !== null || portfolioWorks.length >= 12} onClick={() => input.current?.click()} className={BUTTON}>{busy === 'upload' ? copy.uploading : copy.upload}</button>
        <span className="font-mono text-xs opacity-60">{copy.count.replace('{n}', String(portfolioWorks.length))}</span>
        <input ref={input} type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime" hidden onChange={(event) => { const files = event.target.files; if (files?.length) void upload(files); event.target.value = ''; }} />
      </div>
      <span className={HINT}>{copy.hint}</span>
      {error && <p role="alert" className="rounded-xl border border-accent p-3 text-sm">{error}</p>}
      {portfolioWorks.length === 0 ? <p className="text-sm opacity-60">{copy.empty}</p> : (
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {portfolioWorks.map((work, index) => (
            <li key={work.id} data-studio-work={work.id} className="overflow-hidden rounded-2xl border border-[#09090B]/[0.08] bg-white">
              <div className="relative aspect-[4/3] bg-[#F4F4F5]">
                {work.kind === 'image'
                  // eslint-disable-next-line @next/next/no-img-element -- the creative's own work through the gateway
                  ? <img src={`/api/makers/media/${work.id}`} alt="" loading="lazy" className="h-full w-full object-cover" />
                  : <video src={`/api/makers/media/${work.id}#t=0.1`} muted playsInline preload="metadata" className="h-full w-full object-cover" />}
                <span className="absolute top-2 left-2 rounded-md bg-black/70 px-2 py-0.5 font-mono text-[11px] text-white">{index + 1}</span>
                {work.kind === 'video' ? (
                  <span className="absolute top-2 right-2 inline-flex size-6 items-center justify-center rounded-full bg-black/65 text-white" aria-hidden="true">
                    <svg viewBox="0 0 24 24" className="size-3" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                  </span>
                ) : null}
              </div>
              <div className="space-y-2 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="min-w-0 truncate text-xs font-semibold text-[#09090B]">{work.title || `#${index + 1}`}</p>
                  <div className="flex shrink-0 items-center gap-1">
                    <button type="button" disabled={index === 0 || busy !== null} onClick={() => void move(work.id, -1)} aria-label={copy.moveUp} className="inline-flex size-7 items-center justify-center rounded-full border border-[#E4E4E7] text-xs disabled:opacity-30">↑</button>
                    <button type="button" disabled={index === portfolioWorks.length - 1 || busy !== null} onClick={() => void move(work.id, 1)} aria-label={copy.moveDown} className="inline-flex size-7 items-center justify-center rounded-full border border-[#E4E4E7] text-xs disabled:opacity-30">↓</button>
                  </div>
                </div>
                <details className="text-xs">
                  <summary className="cursor-pointer select-none py-1 font-medium text-[#63636B] hover:text-[#09090B]">
                    {copy.editDetails ?? copy.save}
                  </summary>
                  <form className="mt-2 space-y-2" onSubmit={(event) => { event.preventDefault(); void save(work.id, event.currentTarget); }}>
                    <input name="title" defaultValue={work.title ?? ''} maxLength={80} placeholder={copy.titleLabel} aria-label={copy.titleLabel} className={`${FIELD} mt-0 min-h-9 py-1.5 text-xs`} />
                    <textarea name="caption" defaultValue={work.caption ?? ''} maxLength={280} rows={2} placeholder={copy.captionLabel} aria-label={copy.captionLabel} className={`${FIELD} mt-0 py-1.5 text-xs`} />
                    <input name="link" defaultValue={work.linkUrl ?? ''} inputMode="url" placeholder={copy.linkLabel} aria-label={copy.linkLabel} className={`${FIELD} mt-0 min-h-9 py-1.5 text-xs`} />
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button type="submit" disabled={busy === work.id} className="inline-flex min-h-8 items-center rounded-full bg-on-surface px-3.5 text-xs text-surface disabled:opacity-40">{savedId === work.id ? copy.saved : copy.save}</button>
                      {copy.hideFromPortfolio ? (
                        <button type="button" disabled={busy === work.id} onClick={() => void togglePortfolio(work.id, false)} className="inline-flex min-h-8 items-center px-1.5 text-[11px] text-[#63636B] underline underline-offset-4 hover:text-[#09090B]">
                          {copy.hideFromPortfolio}
                        </button>
                      ) : null}
                      <button type="button" disabled={busy === work.id} onClick={() => void remove(work.id)} className="ml-auto inline-flex min-h-8 items-center px-1.5 text-[11px] text-[#63636B] underline underline-offset-4 hover:text-[#09090B] disabled:opacity-40">{copy.remove}</button>
                    </div>
                  </form>
                </details>
              </div>
            </li>
          ))}
        </ol>
      )}
      {blogMediaWorks.length > 0 ? (
        <details data-blog-media-drawer className="rounded-2xl border border-[#09090B]/[0.08] bg-[#FAFAFA] p-4">
          <summary className="cursor-pointer select-none text-sm font-semibold text-[#09090B]">
            {(copy.blogMediaHeading ?? 'Blog media ({n})').replace('{n}', String(blogMediaWorks.length))}
          </summary>
          {copy.blogMediaHint ? <p className="mt-1.5 text-xs leading-relaxed text-[#63636B]">{copy.blogMediaHint}</p> : null}
          <ul className="mt-3 grid gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {blogMediaWorks.map((work) => (
              <li key={work.id} data-blog-media-work={work.id} className="overflow-hidden rounded-xl border border-[#E4E4E7] bg-white">
                <div className="aspect-[16/10] bg-[#F4F4F5]">
                  {work.kind === 'image'
                    // eslint-disable-next-line @next/next/no-img-element -- creator gateway preview
                    ? <img src={`/api/makers/media/${work.id}`} alt="" loading="lazy" className="h-full w-full object-cover" />
                    : <video src={`/api/makers/media/${work.id}#t=0.1`} muted playsInline preload="metadata" className="h-full w-full object-cover" />}
                </div>
                <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                  <span className="min-w-0 truncate text-[11px] text-[#52525B]">{work.title || work.kind}</span>
                  <button
                    type="button"
                    disabled={busy === work.id || portfolioWorks.length >= 12}
                    onClick={() => void togglePortfolio(work.id, true)}
                    className="shrink-0 rounded-full border border-[#E4E4E7] px-2.5 py-1 text-[11px] font-medium text-[#09090B] hover:border-[#09090B] disabled:opacity-40"
                  >
                    {copy.showInPortfolio ?? '+'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

export interface StudioToken { id: string; name: string; prefix: string; createdAt: string; lastUsedAt: string | null }
export interface ConnectCopy {
  heading: string; lede: string; nameLabel: string; namePlaceholder: string; create: string; creating: string; created: string; copy: string; copied: string;
  revoke: string; empty: string; lastUsed: string; neverUsed: string; limit: string; setupHeading: string; endpoint: string; tools: string;
  step1Title: string; step1Hint: string; step2Title: string; step2Hint: string; step2TokenNote: string; clientTabsLabel: string;
  agentPromptHeading?: string; agentPromptHint?: string; manualConfigSummary?: string;
  claudeOpenCta?: string; geminiOpenCta?: string; cursorOpenCta?: string; connectorUrlLabel?: string;
  claudeStep1?: string; claudeStep2?: string; claudeStep3?: string;
  otherSubHeading?: string; otherChatgpt?: string; otherGemini?: string; otherGrok?: string;
  step3Title: string; step3Hint: string;
  examples: { draft: string; check: string; list: string; blogDraft?: string };
  errors: Errors;
}

function CopyLine({ text, label, done }: { text: string; label: string; done: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex min-w-0 max-w-full items-start gap-2 rounded-xl bg-[#09090B] p-3 text-white">
      <code className="min-w-0 flex-1 overflow-x-auto font-mono text-[0.75rem] leading-relaxed whitespace-pre-wrap break-all">{text}</code>
      <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* visible anyway */ } }} className="min-h-8 shrink-0 rounded-full bg-white/15 px-3 py-1 text-xs font-medium hover:bg-white/25">{copied ? done : label}</button>
    </div>
  );
}

function CopyPromptCard({
  heading,
  hint,
  text,
  label,
  done,
  clientId,
}: {
  heading: string;
  hint?: string;
  text: string;
  label: string;
  done: string;
  clientId: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div data-mcp-agent-prompt={clientId} className="space-y-2.5 rounded-2xl border border-[#09090B]/15 bg-[#FAFAFA] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#09090B]">{heading}</p>
          {hint ? <p className="mt-0.5 text-[11px] leading-relaxed text-[#63636B]">{hint}</p> : null}
        </div>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            } catch {
              /* visible anyway */
            }
          }}
          className="inline-flex min-h-8 shrink-0 items-center rounded-full bg-[#09090B] px-3.5 text-xs font-semibold text-white transition-opacity hover:opacity-85"
        >
          {copied ? done : label}
        </button>
      </div>
      <pre className="max-h-44 overflow-auto rounded-xl border border-[#E4E4E7] bg-white p-3 font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-[#18181B]">
        {text}
      </pre>
    </div>
  );
}

function CopyPromptRow({ text, label, done, index }: { text: string; label: string; done: string; index: number }) {
  const [copied, setCopied] = useState(false);
  return (
    <li data-mcp-example={index} className="flex min-w-0 items-start justify-between gap-3 rounded-xl border border-hairline bg-on-surface/[0.03] px-4 py-3">
      <p className="min-w-0 flex-1 break-keep text-sm leading-relaxed">{text}</p>
      <button
        type="button"
        onClick={async () => { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* visible anyway */ } }}
        className="inline-flex min-h-9 shrink-0 items-center rounded-full border border-hairline bg-surface px-3.5 text-xs font-medium transition-colors hover:bg-on-surface/[0.05]"
      >
        {copied ? done : label}
      </button>
    </li>
  );
}

export type CreativeMcpClientId = 'antigravity' | 'claude-web' | 'claude' | 'codex' | 'cursor' | 'cli' | 'other';

function encodeCursorConfig(endpoint: string, token: string): string {
  const json = JSON.stringify({ url: endpoint, headers: { Authorization: `Bearer ${token}` } });
  try {
    if (typeof window !== 'undefined' && typeof window.btoa === 'function') {
      return window.btoa(json);
    }
    return Buffer.from(json, 'utf8').toString('base64');
  } catch {
    return '';
  }
}

export function buildCreativeMcpClientGuides(endpoint: string, token: string, locale: string) {
  const isKo = locale === 'ko';
  const connectorUrl = `${endpoint}?token=${token}`;
  const antigravityJson = JSON.stringify({ mcpServers: { twings: { url: connectorUrl } } }, null, 2);
  const cursorJson = JSON.stringify(
    { mcpServers: { twings: { url: endpoint, headers: { Authorization: `Bearer ${token}` } } } },
    null,
    2,
  );
  const codexToml = `[mcp_servers.twings]\nurl = "${endpoint}"\nhttp_headers = { Authorization = "Bearer ${token}" }`;
  const claudeCodeCmd = `claude mcp add --transport http --scope user twings ${endpoint} --header "Authorization: Bearer ${token}"`;
  const cliCurl = `curl -sS -X POST "${endpoint}" -H "Authorization: Bearer ${token}" -H "Content-Type: application/json" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`;
  const claudeDeepLink = `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=TWINGS&connectorUrl=${encodeURIComponent(connectorUrl)}`;
  const cursorBase64 = encodeCursorConfig(endpoint, token);
  const cursorDeepLink = cursorBase64
    ? `cursor://anysphere.cursor-deeplink/mcp/install?name=twings&config=${encodeURIComponent(cursorBase64)}`
    : null;

  return {
    connectorUrl,
    claudeDeepLink,
    cursorDeepLink,
    clients: {
      antigravity: {
        label: 'Antigravity',
        path: '~/.gemini/config/mcp_config.json',
        code: antigravityJson,
        agentPrompt: isKo
          ? `내 Antigravity에 TWINGS MCP 서버를 연결해 줘.\n\n1. \`~/.gemini/config/mcp_config.json\`의 \`mcpServers\`에 아래 항목을 추가해 줘:\n\`\`\`json\n"twings": { "url": "${connectorUrl}" }\n\`\`\`\n2. MCP 서버를 다시 불러온 뒤 \`whoami\` 도구를 호출해서 연결이 되었는지 확인해 줘.\n\n준비가 끝나면 바로 알려 줘.`
          : `Connect the TWINGS MCP server to my Antigravity workspace.\n\n1. Add this entry under \`mcpServers\` in \`~/.gemini/config/mcp_config.json\`:\n\`\`\`json\n"twings": { "url": "${connectorUrl}" }\n\`\`\`\n2. Reload MCP servers and call \`whoami\` to verify the connection.\n\nLet me know once it is ready.`,
      },
      'claude-web': {
        label: isKo ? 'Claude 웹 · 앱' : 'Claude App',
        path: null,
        code: connectorUrl,
        agentPrompt: null,
      },
      claude: {
        label: 'Claude Code',
        path: null,
        code: claudeCodeCmd,
        agentPrompt: isKo
          ? `내 Claude Code에 TWINGS MCP를 연결해 줘.\n\n1. 터미널에서 아래 명령어를 실행해 줘:\n\`${claudeCodeCmd}\`\n2. 연결이 끝나면 \`whoami\` 도구로 계정이 정상 인식되는지 확인하고 알려 줘.`
          : `Set up TWINGS MCP in Claude Code for me.\n\n1. Run this command:\n\`${claudeCodeCmd}\`\n2. Call \`whoami\` to verify the connection and let me know when it is ready.`,
      },
      codex: {
        label: 'Codex',
        path: '~/.codex/config.toml',
        code: codexToml,
        agentPrompt: isKo
          ? `내 Codex에 TWINGS MCP 서버를 연결해 줘.\n\n1. \`~/.codex/config.toml\`에 아래 설정을 추가해 줘:\n\`\`\`toml\n${codexToml}\n\`\`\`\n2. 연결이 완료되면 \`whoami\` 도구로 확인하고 알려 줘.`
          : `Connect TWINGS MCP to my Codex environment.\n\n1. Add this block to \`~/.codex/config.toml\`:\n\`\`\`toml\n${codexToml}\n\`\`\`\n2. Verify with \`whoami\` and let me know when it is ready.`,
      },
      cursor: {
        label: 'Cursor',
        path: '~/.cursor/mcp.json',
        code: cursorJson,
        agentPrompt: isKo
          ? `내 Cursor에 TWINGS MCP 서버를 연결해 줘.\n\n1. \`~/.cursor/mcp.json\`의 \`mcpServers\`에 아래 설정을 추가해 줘:\n\`\`\`json\n${cursorJson}\n\`\`\`\n2. MCP를 새로고침하고 \`whoami\`로 연결을 확인해 줘.`
          : `Connect TWINGS MCP to Cursor for me.\n\n1. Add this entry to \`~/.cursor/mcp.json\`:\n\`\`\`json\n${cursorJson}\n\`\`\`\n2. Refresh MCP tools and verify with \`whoami\`.`,
      },
      cli: {
        label: isKo ? 'CLI · 에이전트' : 'CLI / Agents',
        path: 'Streamable HTTP (JSON-RPC 2.0)',
        code: cliCurl,
        agentPrompt: isKo
          ? `TWINGS Streamable HTTP MCP 서버를 연결해 줘.\n\n- 서버 주소: ${endpoint}\n- 인증 헤더: Authorization: Bearer ${token}\n- (헤더 미지원 환경 URL): ${connectorUrl}\n\n1. Streamable HTTP MCP 서버(이름: twings)로 등록하거나 HTTP JSON-RPC POST로 \`tools/list\`와 \`whoami\`를 확인해 줘.\n2. 연결되면 사용할 수 있는 템플릿·블로그 도구를 알려 줘.`
          : `Connect to the TWINGS Streamable HTTP MCP server.\n\n- Endpoint: ${endpoint}\n- Header: Authorization: Bearer ${token}\n- URL-only auth: ${connectorUrl}\n\n1. Register \`twings\` as a Streamable HTTP MCP server (or verify via JSON-RPC POST \`tools/list\` and \`whoami\`).\n2. Let me know once it is connected.`,
      },
      other: {
        label: isKo ? 'ChatGPT · Gemini · Grok' : 'ChatGPT · Gemini · Grok',
        path: null,
        code: connectorUrl,
        agentPrompt: null,
      },
    } satisfies Record<CreativeMcpClientId, { label: string; path: string | null; code: string; agentPrompt: string | null }>,
  };
}

const CLIENT_ORDER: readonly CreativeMcpClientId[] = ['antigravity', 'claude-web', 'claude', 'codex', 'cursor', 'cli', 'other'];

export function McpQuickConnectPanel({
  initialTokens,
  endpoint,
  locale,
  copy,
  defaultClient = 'antigravity',
}: {
  initialTokens: StudioToken[];
  endpoint: string;
  locale: string;
  copy: ConnectCopy;
  defaultClient?: CreativeMcpClientId;
}) {
  const [tokens, setTokens] = useState(initialTokens);
  const [name, setName] = useState('');
  const [fresh, setFresh] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [client, setClient] = useState<CreativeMcpClientId>(defaultClient);
  const shown = fresh ?? '<YOUR_TOKEN>';
  const guides = buildCreativeMcpClientGuides(endpoint, shown, locale);
  const active = guides.clients[client];

  async function create() {
    setBusy(true); setError(null);
    const label = name.trim() || `${active.label}`;
    const result = await call<{ token: string; record: StudioToken }>('/api/makers/tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: label.slice(0, 40) }),
    });
    setBusy(false);
    if (result.ok) { setFresh(result.body.token); setTokens((list) => [result.body.record, ...list]); setName(''); }
    else setError(errorText(copy.errors, result.code));
  }

  return (
    <div data-mcp-quick-connect className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={40}
          placeholder={copy.namePlaceholder}
          aria-label={copy.nameLabel}
          className="min-h-9 min-w-0 flex-1 rounded-xl border border-[#E4E4E7] bg-white px-3 text-xs text-[#09090B] placeholder:text-[#71717A] focus:border-[#09090B] focus:outline-none"
        />
        <button
          type="button"
          disabled={busy || tokens.length >= 5}
          onClick={() => void create()}
          className="inline-flex min-h-9 shrink-0 items-center rounded-full bg-[#09090B] px-4 text-xs font-semibold text-white transition-opacity hover:opacity-85 disabled:opacity-40"
        >
          {busy ? copy.creating : copy.create}
        </button>
      </div>
      {error ? <p role="alert" className="text-xs text-[#CC1573]">{error}</p> : null}
      {fresh ? <p data-creative-token-fresh className="text-xs font-medium text-[#09090B]">{copy.created}</p> : null}

      <div role="tablist" aria-label={copy.clientTabsLabel} className="flex flex-wrap gap-1.5 rounded-2xl bg-[#F4F4F5] p-1">
        {CLIENT_ORDER.map((id) => {
          const selected = client === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={selected}
              data-mcp-client={id}
              onClick={() => setClient(id)}
              className={`inline-flex min-h-8 items-center rounded-full px-3 text-xs font-medium transition-colors ${selected ? 'bg-white text-[#09090B] shadow-xs' : 'text-[#52525B] hover:text-[#09090B]'}`}
            >
              {guides.clients[id].label}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" data-mcp-snippet={client} className="space-y-3">
        {active.agentPrompt ? (
          <CopyPromptCard
            heading={copy.agentPromptHeading ?? copy.step2Title}
            hint={copy.agentPromptHint}
            text={active.agentPrompt}
            label={copy.copy}
            done={copy.copied}
            clientId={client}
          />
        ) : null}

        {client === 'claude-web' ? (
          <div className="space-y-3 rounded-2xl border border-[#E4E4E7] bg-[#FAFAFA] p-4">
            <ol className="space-y-1.5 text-xs leading-relaxed text-[#3F3F46]">
              <li>1. {copy.claudeStep1}</li>
              <li>2. {copy.claudeStep2}</li>
              <li>3. {copy.claudeStep3}</li>
            </ol>
            <CopyLine text={guides.connectorUrl} label={copy.copy} done={copy.copied} />
            <a
              href={guides.claudeDeepLink}
              target="_blank"
              rel="noopener noreferrer"
              data-mcp-claude-deeplink
              className="inline-flex min-h-9 items-center rounded-full bg-[#09090B] px-4 text-xs font-semibold text-white transition-opacity hover:opacity-85"
            >
              {copy.claudeOpenCta ?? 'Add TWINGS in Claude'} ↗
            </a>
          </div>
        ) : null}

        {client === 'other' ? (
          <div className="space-y-3 rounded-2xl border border-[#E4E4E7] bg-[#FAFAFA] p-4">
            <p className="text-xs font-semibold text-[#09090B]">{copy.otherSubHeading}</p>
            <ul className="space-y-1.5 text-xs leading-relaxed text-[#3F3F46]">
              <li>• {copy.otherChatgpt}</li>
              <li>• {copy.otherGemini}</li>
              <li>• {copy.otherGrok}</li>
            </ul>
            <CopyLine text={guides.connectorUrl} label={copy.copy} done={copy.copied} />
            <a
              href="https://gemini.google.com/customize/connectors"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-9 items-center rounded-full border border-[#09090B]/15 bg-white px-3.5 text-xs font-medium text-[#09090B] hover:border-[#09090B]"
            >
              {copy.geminiOpenCta ?? 'Open Gemini connectors'} ↗
            </a>
          </div>
        ) : null}

        {client === 'cursor' && guides.cursorDeepLink ? (
          <a
            href={guides.cursorDeepLink}
            data-mcp-cursor-deeplink
            className="inline-flex min-h-9 items-center rounded-full border border-[#09090B]/15 bg-white px-3.5 text-xs font-medium text-[#09090B] hover:border-[#09090B]"
          >
            {copy.cursorOpenCta ?? 'Open in Cursor'} ↗
          </a>
        ) : null}

        {client !== 'claude-web' && client !== 'other' ? (
          <details className="rounded-xl border border-[#E4E4E7] bg-white px-3.5 py-2.5">
            <summary className="cursor-pointer select-none text-xs font-medium text-[#52525B] hover:text-[#09090B]">
              {copy.manualConfigSummary ?? copy.setupHeading}
              {active.path ? <span className="ml-2 font-mono text-[11px] text-[#71717A]">{active.path}</span> : null}
            </summary>
            <div className="mt-2.5">
              <CopyLine text={active.code} label={copy.copy} done={copy.copied} />
            </div>
          </details>
        ) : null}
      </div>
    </div>
  );
}

export function McpConnect({ initial, endpoint, locale, copy }: { initial: StudioToken[]; endpoint: string; locale: string; copy: ConnectCopy }) {
  const [tokens, setTokens] = useState(initial);
  const [name, setName] = useState('');
  const [fresh, setFresh] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [client, setClient] = useState<CreativeMcpClientId>('antigravity');
  const shown = fresh ?? '<YOUR_TOKEN>';
  const date = (value: string) => new Date(value).toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' });

  async function create() {
    setBusy(true); setError(null);
    const result = await call<{ token: string; record: StudioToken }>('/api/makers/tokens', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
    setBusy(false);
    if (result.ok) { setFresh(result.body.token); setTokens((list) => [result.body.record, ...list]); setName(''); }
    else setError(errorText(copy.errors, result.code));
  }
  async function revoke(id: string) {
    setError(null);
    const result = await call(`/api/makers/tokens?id=${id}`, { method: 'DELETE' });
    if (result.ok) setTokens((list) => list.filter((token) => token.id !== id)); else setError(errorText(copy.errors, result.code));
  }

  const guides = buildCreativeMcpClientGuides(endpoint, shown, locale);
  const activeSnippet = guides.clients[client];
  const exampleRequests = [
    copy.examples.draft,
    copy.examples.check,
    copy.examples.list,
    ...(copy.examples.blogDraft ? [copy.examples.blogDraft] : []),
  ];

  return (
    <div data-creative-mcp className="min-w-0 space-y-5">
      <p className="break-keep text-sm leading-relaxed opacity-75">{copy.tools}</p>
      <ol className="divide-y divide-hairline">
        <li data-mcp-step="1" className="min-w-0 space-y-4 pb-6">
          <div className="flex items-start gap-3">
            <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-on-surface text-xs font-semibold tabular-nums text-surface">1</span>
            <div className="min-w-0 space-y-1">
              <h3 className="break-keep text-sm font-semibold">{copy.step1Title}</h3>
              <p className="break-keep text-xs leading-relaxed opacity-65">{copy.step1Hint}</p>
            </div>
          </div>
          <form className="flex min-w-0 flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); void create(); }}>
            <label className="block min-w-0 flex-1 basis-52 text-sm font-medium">
              {copy.nameLabel}
              <input value={name} onChange={(event) => setName(event.target.value)} maxLength={40} placeholder={copy.namePlaceholder} className={FIELD} />
            </label>
            <button type="submit" disabled={busy || !name.trim() || tokens.length >= 5} className={BUTTON}>{busy ? copy.creating : copy.create}</button>
          </form>
          <span className={HINT}>{copy.limit}</span>
          {error && <p role="alert" className="rounded-xl border border-accent p-3 text-sm">{error}</p>}
          {fresh && (
            <div data-creative-token-fresh className="min-w-0 space-y-2 rounded-xl border border-accent p-4">
              <p className="break-keep text-sm font-medium">{copy.created}</p>
              <CopyLine text={fresh} label={copy.copy} done={copy.copied} />
            </div>
          )}
          {tokens.length === 0 ? <p className="text-sm opacity-60">{copy.empty}</p> : (
            <ul className="divide-y divide-hairline rounded-xl border border-hairline">
              {tokens.map((token) => (
                <li key={token.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                  <span className="min-w-0 break-words"><span className="font-medium">{token.name}</span> <span className="font-mono text-xs opacity-60">{token.prefix}…</span></span>
                  <span className="text-xs tabular-nums opacity-60">{token.lastUsedAt ? copy.lastUsed.replace('{date}', date(token.lastUsedAt)) : copy.neverUsed}</span>
                  <button type="button" onClick={() => void revoke(token.id)} className="inline-flex min-h-9 items-center text-xs underline underline-offset-4">{copy.revoke}</button>
                </li>
              ))}
            </ul>
          )}
        </li>

        <li data-mcp-step="2" className="min-w-0 space-y-4 py-6">
          <div className="flex items-start gap-3">
            <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-on-surface text-xs font-semibold tabular-nums text-surface">2</span>
            <div className="min-w-0 space-y-1">
              <h3 className="break-keep text-sm font-semibold">{copy.step2Title}</h3>
              <p className="break-keep text-xs leading-relaxed opacity-65">{copy.step2Hint}</p>
            </div>
          </div>
          <p className="break-all text-xs opacity-70">{copy.endpoint}: <span className="font-mono">{endpoint}</span></p>
          <div role="tablist" aria-label={copy.clientTabsLabel} className="inline-flex max-w-full flex-wrap gap-1.5 rounded-2xl bg-on-surface/[0.05] p-1">
            {CLIENT_ORDER.map((id) => {
              const selected = client === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-mcp-client={id}
                  onClick={() => setClient(id)}
                  className={`inline-flex min-h-9 items-center rounded-full px-3.5 text-xs font-medium transition-colors ${selected ? 'bg-surface text-on-surface shadow-xs' : 'opacity-65 hover:opacity-100'}`}
                >
                  {guides.clients[id].label}
                </button>
              );
            })}
          </div>
          <div role="tabpanel" data-mcp-snippet={client} className="min-w-0 space-y-3">
            {activeSnippet.agentPrompt ? (
              <CopyPromptCard
                heading={copy.agentPromptHeading ?? copy.step2Title}
                hint={copy.agentPromptHint}
                text={activeSnippet.agentPrompt}
                label={copy.copy}
                done={copy.copied}
                clientId={client}
              />
            ) : null}

            {client === 'claude-web' ? (
              <div className="space-y-3 rounded-2xl border border-[#E4E4E7] bg-[#FAFAFA] p-4">
                <ol className="space-y-1.5 text-xs leading-relaxed text-[#3F3F46]">
                  <li>1. {copy.claudeStep1}</li>
                  <li>2. {copy.claudeStep2}</li>
                  <li>3. {copy.claudeStep3}</li>
                </ol>
                <div className="space-y-1">
                  {copy.connectorUrlLabel ? <p className="text-[11px] font-medium text-[#63636B]">{copy.connectorUrlLabel}</p> : null}
                  <CopyLine text={guides.connectorUrl} label={copy.copy} done={copy.copied} />
                </div>
                <a
                  href={guides.claudeDeepLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-mcp-claude-deeplink
                  className="inline-flex min-h-10 items-center rounded-full bg-[#09090B] px-4 text-xs font-semibold text-white transition-opacity hover:opacity-85"
                >
                  {copy.claudeOpenCta ?? 'Add TWINGS in Claude'} ↗
                </a>
              </div>
            ) : null}

            {client === 'other' ? (
              <div className="space-y-3 rounded-2xl border border-[#E4E4E7] bg-[#FAFAFA] p-4">
                <p className="text-xs font-semibold text-[#09090B]">{copy.otherSubHeading}</p>
                <ul className="space-y-1.5 text-xs leading-relaxed text-[#3F3F46]">
                  <li>• {copy.otherChatgpt}</li>
                  <li>• {copy.otherGemini}</li>
                  <li>• {copy.otherGrok}</li>
                </ul>
                <CopyLine text={guides.connectorUrl} label={copy.copy} done={copy.copied} />
                <a
                  href="https://gemini.google.com/customize/connectors"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-9 items-center rounded-full border border-[#09090B]/15 bg-white px-3.5 text-xs font-medium text-[#09090B] hover:border-[#09090B]"
                >
                  {copy.geminiOpenCta ?? 'Open Gemini connectors'} ↗
                </a>
              </div>
            ) : null}

            {client === 'cursor' && guides.cursorDeepLink ? (
              <div>
                <a
                  href={guides.cursorDeepLink}
                  data-mcp-cursor-deeplink
                  className="inline-flex min-h-9 items-center rounded-full border border-[#09090B]/15 bg-white px-4 text-xs font-medium text-[#09090B] hover:border-[#09090B]"
                >
                  {copy.cursorOpenCta ?? 'Open in Cursor'} ↗
                </a>
              </div>
            ) : null}

            {client !== 'claude-web' && client !== 'other' ? (
              <details className="rounded-xl border border-hairline bg-surface px-4 py-3">
                <summary className="cursor-pointer select-none text-xs font-medium opacity-75 hover:opacity-100">
                  {copy.manualConfigSummary ?? copy.setupHeading}
                  {activeSnippet.path ? <span className="ml-2 font-mono text-[11px] opacity-65">{activeSnippet.path}</span> : null}
                </summary>
                <div className="mt-3">
                  <CopyLine text={activeSnippet.code} label={copy.copy} done={copy.copied} />
                </div>
              </details>
            ) : null}
          </div>
          <p className="break-keep text-xs leading-relaxed opacity-65">{copy.step2TokenNote}</p>
        </li>

        <li data-mcp-step="3" className="min-w-0 space-y-4 pt-6">
          <div className="flex items-start gap-3">
            <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-on-surface text-xs font-semibold tabular-nums text-surface">3</span>
            <div className="min-w-0 space-y-1">
              <h3 className="break-keep text-sm font-semibold">{copy.step3Title}</h3>
              <p className="break-keep text-xs leading-relaxed opacity-65">{copy.step3Hint}</p>
            </div>
          </div>
          <ul className="space-y-2.5">
            {exampleRequests.map((text, index) => (
              <CopyPromptRow key={index} index={index + 1} text={text} label={copy.copy} done={copy.copied} />
            ))}
          </ul>
        </li>
      </ol>
    </div>
  );
}
