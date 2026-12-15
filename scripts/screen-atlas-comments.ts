import { existsSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { ALL_ATLAS_CAPTURE_SCREENS } from '@/lib/design/screen-atlas';
import {
  buildOpenPencilCommentsBriefMarkdown,
  computeAllAtlasFigLayouts,
  matchCommentToScreen,
  matchesSurfaceTrack,
  type AtlasSurfaceTrack,
  type OpenPencilCommentInput,
} from '@/lib/design/screen-atlas-fig-layout';
import {
  findOpenDesktopDocumentByPath,
  runOpenPencilSync,
  saveLiveDesktopDocument,
} from './openpencil-runner';

const DEFAULT_FIG_PATH = resolve('docs/design/atlas-share/twings-atlas.fig');

interface BatchCommentItem {
  screenId: string;
  text: string;
  author?: string;
  viewport?: 'desktop' | 'mobile' | 'header';
}

interface ParsedArgs {
  figPath: string;
  surface: AtlasSurfaceTrack;
  includeAll: boolean;
  founderOnly: boolean;
  headlessOnly: boolean;
  json: boolean;
  addScreenId: string | null;
  batchAddPath: string | null;
  resolveCommentId: string | null;
  text: string | null;
  reply: string | null;
  author: string | null;
}

const AI_COMMENT_AUTHORS = new Set(['Claude Fable 5.2', 'Antigravity', 'Agent']);

function isFounderAuthor(author: string | undefined): boolean {
  const clean = (author ?? '').trim();
  return clean.length > 0 && !AI_COMMENT_AUTHORS.has(clean);
}

function parseArgs(argv: string[]): ParsedArgs {
  let figPath = DEFAULT_FIG_PATH;
  let surface: AtlasSurfaceTrack = 'all';
  let includeAll = false;
  let founderOnly = false;
  let headlessOnly = false;
  let json = false;
  let addScreenId: string | null = null;
  let batchAddPath: string | null = null;
  let resolveCommentId: string | null = null;
  let text: string | null = null;
  let reply: string | null = null;
  let author: string | null = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--file' && argv[i + 1]) figPath = resolve(argv[++i]!);
    else if (arg === '--surface' && argv[i + 1]) {
      const val = argv[++i]!;
      if (val === 'all' || val === 'consumer' || val === 'brand' || val === 'admin') {
        surface = val;
      } else {
        throw new Error(`Invalid --surface "${val}". Expected all|consumer|brand|admin.`);
      }
    } else if (arg === '--all') includeAll = true;
    else if (arg === '--founder') founderOnly = true;
    else if (arg === '--headless-only') headlessOnly = true;
    else if (arg === '--json') json = true;
    else if (arg === '--add' && argv[i + 1]) addScreenId = argv[++i]!;
    else if (arg === '--batch-add' && argv[i + 1]) batchAddPath = resolve(argv[++i]!);
    else if (arg === '--resolve' && argv[i + 1]) resolveCommentId = argv[++i]!;
    else if (arg === '--text' && argv[i + 1]) text = argv[++i]!;
    else if (arg === '--reply' && argv[i + 1]) reply = argv[++i]!;
    else if (arg === '--author' && argv[i + 1]) author = argv[++i]!;
  }

  return {
    figPath,
    surface,
    includeAll,
    founderOnly,
    headlessOnly,
    json,
    addScreenId,
    batchAddPath,
    resolveCommentId,
    text,
    reply,
    author,
  };
}

function parseJsonStdout<T>(stdout: string, label: string): T {
  try {
    return JSON.parse(stdout) as T;
  } catch {
    throw new Error(`Failed to parse JSON output from OpenPencil CLI (${label}): ${stdout.slice(0, 300)}`);
  }
}

function findCardNodeIdInFig(figPath: string, screenId: string, liveDocId: string | null): string {
  const code = `return (async () => {
  if (typeof figma.loadAllPagesAsync === 'function') {
    await figma.loadAllPagesAsync();
  }
  const tag = ${JSON.stringify(`[${screenId}]`)};
  for (const page of figma.root.children) {
    const pk = page.getPluginData('twingsPageKey');
    if (
      pk === 'sandbox' ||
      pk === 'design-system' ||
      pk === 'loom-lab' ||
      (typeof page.name === 'string' &&
        (page.name.startsWith('✏️ 05 ·') || page.name.startsWith('🎨 00 ·') || page.name.startsWith('🧪 07 ·')))
    ) continue;
    if (typeof figma.setCurrentPageAsync === 'function') {
      await figma.setCurrentPageAsync(page);
    }
    const found = page.children.find(
      (n) =>
        n.type === 'FRAME' &&
        n.getPluginData('twingsSandbox') !== '1' &&
        (n.getPluginData('twingsScreenId') === ${JSON.stringify(screenId)} ||
          (typeof n.name === 'string' && n.name.startsWith(tag))),
    );
    if (found) return found.id;
  }
  return null;
})()`;

  const args = liveDocId
    ? ['eval', '--stdin', '--document-id', liveDocId, '--json']
    : ['eval', figPath, '--stdin', '--json'];
  const res = runOpenPencilSync(args, { input: code });
  if (res.status !== 0) {
    throw new Error(`Failed to look up node for "${screenId}": ${res.stderr || res.stdout}`);
  }
  const nodeId = parseJsonStdout<string | null>(res.stdout, 'eval find node');
  if (!nodeId) {
    throw new Error(
      `Card frame for "${screenId}" was not found in ${figPath}. Run "npm run atlas:fig" first.`,
    );
  }
  return nodeId;
}

function callCommentTool(
  toolName: string,
  toolArgs: Record<string, unknown>,
  figPath: string,
  liveDocId: string | null,
  write: boolean,
): unknown {
  const args = ['tool', 'call', toolName];
  if (liveDocId) {
    args.push('--document-id', liveDocId);
  } else {
    args.push(figPath);
    if (write) args.push('-w');
  }
  args.push('--args', JSON.stringify(toolArgs), '--json');

  const res = runOpenPencilSync(args);
  if (res.status !== 0) {
    throw new Error(`openpencil tool call ${toolName} failed: ${res.stderr || res.stdout}`);
  }
  const parsed = parseJsonStdout<unknown>(res.stdout, toolName);
  if (
    parsed &&
    typeof parsed === 'object' &&
    'error' in parsed &&
    typeof (parsed as { error?: unknown }).error === 'string'
  ) {
    throw new Error((parsed as { error: string }).error);
  }
  return parsed;
}

function batchAddCommentsInFig(
  items: BatchCommentItem[],
  defaultAuthor: string,
  figPath: string,
  liveDocId: string | null,
) {
  for (const item of items) {
    if (!ALL_ATLAS_CAPTURE_SCREENS.some((entry) => entry.id === item.screenId)) {
      throw new Error(`Unknown screenId "${item.screenId}" in --batch-add payload.`);
    }
    if (!item.text?.trim()) {
      throw new Error(`Empty text for screenId "${item.screenId}" in --batch-add payload.`);
    }
  }

  const code = `return (async () => {
  const ITEMS = ${JSON.stringify(items)};
  const DEFAULT_AUTHOR = ${JSON.stringify(defaultAuthor)};
  if (typeof figma.loadAllPagesAsync === 'function') {
    await figma.loadAllPagesAsync();
  }

  const cardById = new Map();
  for (const page of figma.root.children) {
    const pk = page.getPluginData('twingsPageKey');
    if (
      pk === 'sandbox' ||
      pk === 'design-system' ||
      pk === 'loom-lab' ||
      (typeof page.name === 'string' &&
        (page.name.startsWith('✏️ 05 ·') || page.name.startsWith('🎨 00 ·') || page.name.startsWith('🧪 07 ·')))
    ) continue;
    if (typeof figma.setCurrentPageAsync === 'function') {
      await figma.setCurrentPageAsync(page);
    }
    for (const node of page.children) {
      if (node.type !== 'FRAME') continue;
      if (node.getPluginData('twingsSandbox') === '1') continue;
      const pid = node.getPluginData('twingsScreenId');
      if (pid) {
        cardById.set(pid, node);
      } else if (typeof node.name === 'string') {
        const m = /^\\[([a-z0-9-]+)\\]/.exec(node.name);
        if (m) cardById.set(m[1], node);
      }
    }
  }

  const countPerCard = new Map();
  const created = [];
  for (const item of ITEMS) {
    const card = cardById.get(item.screenId);
    if (!card) throw new Error('Card not found in .fig for screenId: ' + item.screenId);
    const idx = countPerCard.get(item.screenId) || 0;
    countPerCard.set(item.screenId, idx + 1);

    const vp = item.viewport || 'desktop';
    const baseX = vp === 'mobile' ? 1580 : 220;
    const baseY = vp === 'header' ? 88 + idx * 28 : 320 + idx * 44;
    const added = openpencil.addComment(item.text.trim(), {
      node: card,
      x: baseX,
      y: baseY,
      author: (item.author || DEFAULT_AUTHOR).trim(),
    });
    created.push(added.toJSON());
  }
  return created;
})()`;

  const args = liveDocId
    ? ['eval', '--stdin', '--document-id', liveDocId, '--json']
    : ['eval', figPath, '-w', '--stdin', '--json'];
  const res = runOpenPencilSync(args, { input: code });
  if (res.status !== 0) {
    throw new Error(`Batch comment eval failed: ${res.stderr || res.stdout}`);
  }
  return parseJsonStdout<unknown[]>(res.stdout, 'batch-add eval');
}

function saveLiveDocIfNeeded(liveDocId: string | null) {
  if (!liveDocId) return;
  saveLiveDesktopDocument(liveDocId);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const liveDoc = opts.headlessOnly ? null : findOpenDesktopDocumentByPath(opts.figPath);
  const liveDocId = liveDoc?.id ?? null;

  if (!liveDocId && !existsSync(opts.figPath)) {
    throw new Error(`Missing ${opts.figPath}. Generate it first with "npm run atlas:fig".`);
  }

  if (opts.batchAddPath) {
    const raw = readFileSync(opts.batchAddPath, 'utf8');
    const items = JSON.parse(raw) as unknown;
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error(`--batch-add file must contain a non-empty JSON array: ${opts.batchAddPath}`);
    }
    const created = batchAddCommentsInFig(
      items as BatchCommentItem[],
      opts.author ?? 'Founder',
      opts.figPath,
      liveDocId,
    );
    saveLiveDocIfNeeded(liveDocId);
    if (opts.json) {
      console.log(JSON.stringify(created, null, 2));
    } else {
      console.log(
        `Added ${created.length} comments -> ${liveDocId ? 'live tab saved' : opts.figPath}`,
      );
    }
    return;
  }

  if (opts.addScreenId) {
    if (!opts.text?.trim()) {
      throw new Error('Missing comment body. Pass --text "<markdown>".');
    }
    if (!ALL_ATLAS_CAPTURE_SCREENS.some((entry) => entry.id === opts.addScreenId)) {
      throw new Error(`Unknown screen id "${opts.addScreenId}".`);
    }
    const nodeId = findCardNodeIdInFig(opts.figPath, opts.addScreenId, liveDocId);
    const created = callCommentTool(
      'add_comment',
      {
        node: nodeId,
        x: 220,
        y: 320,
        text: opts.text.trim(),
        author: opts.author ?? 'Founder',
      },
      opts.figPath,
      liveDocId,
      true,
    );
    saveLiveDocIfNeeded(liveDocId);
    if (opts.json) {
      console.log(JSON.stringify(created, null, 2));
    } else {
      const id = (created as { id?: string }).id ?? 'unknown';
      console.log(
        `Added comment ${id} on screen "${opts.addScreenId}" (${liveDocId ? 'live tab saved' : opts.figPath}).`,
      );
    }
    return;
  }

  if (opts.resolveCommentId) {
    if (opts.reply?.trim()) {
      callCommentTool(
        'reply_to_comment',
        {
          id: opts.resolveCommentId,
          text: opts.reply.trim(),
          author: opts.author ?? 'Agent',
        },
        opts.figPath,
        liveDocId,
        true,
      );
    }
    const resolved = callCommentTool(
      'resolve_comment',
      { id: opts.resolveCommentId, resolved: true },
      opts.figPath,
      liveDocId,
      true,
    );
    saveLiveDocIfNeeded(liveDocId);
    if (opts.json) {
      console.log(JSON.stringify(resolved, null, 2));
    } else {
      console.log(
        `Resolved comment ${opts.resolveCommentId}${opts.reply ? ' (with reply)' : ''}.`,
      );
    }
    return;
  }

  const listed = callCommentTool(
    'list_comments',
    { includeResolved: opts.includeAll },
    opts.figPath,
    liveDocId,
    false,
  ) as { comments?: OpenPencilCommentInput[] };

  const layouts = computeAllAtlasFigLayouts(ALL_ATLAS_CAPTURE_SCREENS);
  const matched = (listed.comments ?? [])
    .filter((comment) => (!opts.founderOnly || isFounderAuthor(comment.author)))
    .map((comment) => matchCommentToScreen(comment, layouts));
  const surfaceFiltered =
    opts.surface === 'all'
      ? matched
      : matched.filter((item) =>
          item.entry ? matchesSurfaceTrack(item.entry.surface, opts.surface) : false,
        );

  if (opts.json) {
    console.log(JSON.stringify(surfaceFiltered, null, 2));
    return;
  }

  const relFigPath = relative(process.cwd(), opts.figPath).replace(/\\/g, '/') || opts.figPath;
  console.log(
    buildOpenPencilCommentsBriefMarkdown(surfaceFiltered, {
      figPath: relFigPath,
      includeResolved: opts.includeAll,
      surfaceTrack: opts.surface,
    }),
  );
}

try {
  main();
} catch (err) {
  console.error('[atlas:comments] ERROR:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
