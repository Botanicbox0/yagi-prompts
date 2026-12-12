import { existsSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { SCREEN_ATLAS } from '@/lib/design/screen-atlas';
import {
  buildOpenPencilCommentsBriefMarkdown,
  computeAllAtlasFigLayouts,
  matchCommentToScreen,
  type OpenPencilCommentInput,
} from '@/lib/design/screen-atlas-fig-layout';
import {
  findOpenDesktopDocumentByPath,
  runOpenPencilSync,
  saveLiveDesktopDocument,
} from './openpencil-runner';

const DEFAULT_FIG_PATH = resolve('docs/design/atlas-share/twings-atlas.fig');

interface ParsedArgs {
  figPath: string;
  includeAll: boolean;
  json: boolean;
  addScreenId: string | null;
  resolveCommentId: string | null;
  text: string | null;
  reply: string | null;
  author: string | null;
}

function parseArgs(argv: string[]): ParsedArgs {
  let figPath = DEFAULT_FIG_PATH;
  let includeAll = false;
  let json = false;
  let addScreenId: string | null = null;
  let resolveCommentId: string | null = null;
  let text: string | null = null;
  let reply: string | null = null;
  let author: string | null = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--file' && argv[i + 1]) figPath = resolve(argv[++i]!);
    else if (arg === '--all') includeAll = true;
    else if (arg === '--json') json = true;
    else if (arg === '--add' && argv[i + 1]) addScreenId = argv[++i]!;
    else if (arg === '--resolve' && argv[i + 1]) resolveCommentId = argv[++i]!;
    else if (arg === '--text' && argv[i + 1]) text = argv[++i]!;
    else if (arg === '--reply' && argv[i + 1]) reply = argv[++i]!;
    else if (arg === '--author' && argv[i + 1]) author = argv[++i]!;
  }

  return { figPath, includeAll, json, addScreenId, resolveCommentId, text, reply, author };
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
    if (typeof figma.setCurrentPageAsync === 'function') {
      await figma.setCurrentPageAsync(page);
    }
    const found = page.children.find(
      (n) =>
        n.type === 'FRAME' &&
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
  if (parsed && typeof parsed === 'object' && 'error' in parsed && typeof (parsed as { error?: unknown }).error === 'string') {
    throw new Error((parsed as { error: string }).error);
  }
  return parsed;
}

function saveLiveDocIfNeeded(liveDocId: string | null) {
  if (!liveDocId) return;
  saveLiveDesktopDocument(liveDocId);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const liveDoc = findOpenDesktopDocumentByPath(opts.figPath);
  const liveDocId = liveDoc?.id ?? null;

  if (!liveDocId && !existsSync(opts.figPath)) {
    throw new Error(`Missing ${opts.figPath}. Generate it first with "npm run atlas:fig".`);
  }

  if (opts.addScreenId) {
    if (!opts.text?.trim()) {
      throw new Error('Missing comment body. Pass --text "<markdown>".');
    }
    if (!SCREEN_ATLAS.some((entry) => entry.id === opts.addScreenId)) {
      throw new Error(`Unknown screen id "${opts.addScreenId}".`);
    }
    const nodeId = findCardNodeIdInFig(opts.figPath, opts.addScreenId, liveDocId);
    const created = callCommentTool(
      'add_comment',
      {
        node: nodeId,
        x: 140,
        y: 220,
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
      console.log(`Added comment ${id} on screen "${opts.addScreenId}" (${liveDocId ? 'live tab saved' : opts.figPath}).`);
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
      console.log(`Resolved comment ${opts.resolveCommentId}${opts.reply ? ' (with reply)' : ''}.`);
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

  const layouts = computeAllAtlasFigLayouts(SCREEN_ATLAS);
  const matched = (listed.comments ?? []).map((comment) => matchCommentToScreen(comment, layouts));

  if (opts.json) {
    console.log(JSON.stringify(matched, null, 2));
    return;
  }

  const relFigPath = relative(process.cwd(), opts.figPath).replace(/\\/g, '/') || opts.figPath;
  console.log(
    buildOpenPencilCommentsBriefMarkdown(matched, {
      figPath: relFigPath,
      includeResolved: opts.includeAll,
    }),
  );
}

try {
  main();
} catch (err) {
  console.error('[atlas:comments] ERROR:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
