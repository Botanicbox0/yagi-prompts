import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NextResponse, type NextRequest } from 'next/server';
import { LOOM_PERSONA_COOKIE, type LoomPersonaRole } from '@/lib/auth/loom-persona';
import { SCREEN_ATLAS } from '@/lib/design/screen-atlas';
import { isLoomLocalStudioAllowed } from '@/lib/loom/access';
import {
  recordLoomStudyPick,
  resolveLoomRefFile,
  saveLoomReferenceImage,
  saveLoomStudyNote,
  setLoomStudyStatus,
} from '@/lib/loom/pick-store';
import { sanitizeVerdict } from '@/lib/loom/reviews';
import {
  addLoomPinComment,
  deleteLoomPinComment,
  readLoomReviewsStore,
  toggleLoomPinResolved,
  upsertLoomScreenReview,
} from '@/lib/loom/reviews-store';
import { LOOM_VARIANT_IDS, type LoomVariantId } from '@/lib/loom/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const PRIVATE_HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

const LOOPBACK_ORIGINS = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;

function forbidden404() {
  return new NextResponse(null, { status: 404, headers: PRIVATE_HEADERS });
}

function isSameLoopbackOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  if (!LOOPBACK_ORIGINS.test(origin)) return false;
  const host = request.headers.get('host')?.toLowerCase();
  if (!host) return true;
  try {
    return new URL(origin).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

function resolveTsxCommand(scriptArgs: string[]): { bin: string; args: string[]; shell: boolean } {
  const tsxCli = resolve(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs');
  if (existsSync(tsxCli)) {
    return { bin: process.execPath, args: [tsxCli, ...scriptArgs], shell: false };
  }
  const localTsx = resolve(process.cwd(), 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx');
  if (existsSync(localTsx)) {
    return { bin: localTsx, args: scriptArgs, shell: process.platform === 'win32' };
  }
  return { bin: 'npx', args: ['tsx', ...scriptArgs], shell: process.platform === 'win32' };
}

function runScript(scriptArgs: string[], timeoutMs = 180_000): Promise<{ status: number; stdout: string; stderr: string }> {
  return new Promise((resolveRun) => {
    const { bin, args, shell } = resolveTsxCommand(scriptArgs);
    const child = spawn(bin, args, {
      cwd: process.cwd(),
      env: { ...process.env, PLAYBOOK_MODE: 'local', TWINGS_LOOM: 'on' },
      shell,
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
      resolveRun({ status: 124, stdout, stderr: `${stderr}\nCommand timed out after ${Math.round(timeoutMs / 1000)}s.` });
    }, timeoutMs);

    child.stdout?.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr?.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolveRun({ status: 1, stdout, stderr: err.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolveRun({ status: code ?? 1, stdout, stderr });
    });
  });
}

interface FounderCommentSuggestion {
  id: string;
  screenId: string;
  screenTitleKo: string;
  routePattern: string;
  author: string;
  text: string;
}

async function readFounderOpenPencilComments(): Promise<FounderCommentSuggestion[]> {
  const figPath = resolve(process.cwd(), 'docs/design/atlas-share/twings-atlas.fig');
  if (!existsSync(figPath)) return [];

  const res = await runScript(['scripts/screen-atlas-comments.ts', '--founder', '--json'], 12_000);
  if (res.status !== 0 || !res.stdout.trim()) return [];
  try {
    const parsed = JSON.parse(res.stdout) as {
      matched?: Array<{
        comment?: { id?: string; author?: string; text?: string; resolved?: boolean };
        screen?: { id?: string; title?: { ko?: string }; routePattern?: string };
      }>;
    };
    const items = Array.isArray(parsed.matched) ? parsed.matched : [];
    return items
      .filter((item) => item.screen?.id && item.comment?.text && !item.comment.resolved)
      .slice(0, 12)
      .map((item) => ({
        id: item.comment?.id ?? `${item.screen!.id}`,
        screenId: item.screen!.id!,
        screenTitleKo: item.screen!.title?.ko ?? item.screen!.id!,
        routePattern: item.screen!.routePattern ?? '/',
        author: item.comment?.author ?? 'Founder',
        text: item.comment!.text!.trim(),
      }));
  } catch {
    return [];
  }
}

export async function GET(request: NextRequest) {
  if (!isLoomLocalStudioAllowed(process.env, request.headers.get('host'))) {
    return forbidden404();
  }

  const refName = request.nextUrl.searchParams.get('ref');
  if (refName) {
    const resolvedRef = resolveLoomRefFile(refName);
    if (!resolvedRef) return forbidden404();
    const bytes = readFileSync(resolvedRef.fullPath);
    return new NextResponse(bytes, {
      status: 200,
      headers: { ...PRIVATE_HEADERS, 'Content-Type': resolvedRef.mime },
    });
  }

  const includeComments = request.nextUrl.searchParams.get('comments') === '1';
  const includeReviews = request.nextUrl.searchParams.get('reviews') === '1';
  const founderComments = includeComments ? await readFounderOpenPencilComments() : [];
  const reviewsStore = includeReviews ? readLoomReviewsStore() : undefined;

  return NextResponse.json(
    {
      ok: true,
      localStudio: true,
      screens: SCREEN_ATLAS.filter((s) => !s.id.startsWith('admin-loom-')).map((s) => ({
        id: s.id,
        titleKo: s.title.ko,
        routePattern: s.routePattern,
        samplePath: s.samplePath,
        surface: s.surface,
        status: s.status,
        file: s.file,
        intentKo: s.intent.ko,
        primaryActionKo: s.primaryAction.ko,
        domains: s.domains,
      })),
      founderComments,
      ...(reviewsStore ? { reviewsStore } : {}),
    },
    { headers: PRIVATE_HEADERS },
  );
}

function sanitizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

export async function POST(request: NextRequest) {
  if (!isLoomLocalStudioAllowed(process.env, request.headers.get('host')) || !isSameLoopbackOrigin(request)) {
    return forbidden404();
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body.' }, { status: 400, headers: PRIVATE_HEADERS });
  }

  const action = typeof body.action === 'string' ? body.action : '';
  const host = request.headers.get('host') || '127.0.0.1:3300';
  const baseUrl = `http://${host}`;

  if (action === 'create') {
    const screenId = typeof body.screenId === 'string' ? body.screenId.trim() : '';
    const brief = typeof body.brief === 'string' ? body.brief.trim() : '';
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const runAstra = body.runAstra !== false;
    const rawSlug = typeof body.slug === 'string' && body.slug.trim()
      ? body.slug
      : `${screenId.replace(/^(?:consumer|app|brand|admin)-/, '')}-${Date.now().toString(36).slice(-4)}`;
    const slug = sanitizeSlug(rawSlug);

    if (!slug || !screenId || !brief) {
      return NextResponse.json(
        { ok: false, error: '화면 선택과 수정 의도를 입력해 주세요.' },
        { status: 400, headers: PRIVATE_HEADERS },
      );
    }

    const args = ['scripts/loom.ts', 'new', slug, '--screen', screenId, '--brief', brief];
    if (title) args.push('--title', title);
    if (runAstra) args.push('--astra');

    const res = await runScript(args, runAstra ? 300_000 : 30_000);
    if (res.status !== 0) {
      return NextResponse.json(
        { ok: false, error: (res.stderr || res.stdout || 'Study creation failed').trim().slice(-600) },
        { status: 500, headers: PRIVATE_HEADERS },
      );
    }
    return NextResponse.json(
      { ok: true, slug, href: `/loom/${slug}`, output: res.stdout.trim() },
      { headers: PRIVATE_HEADERS },
    );
  }

  if (action === 'astra') {
    const slug = sanitizeSlug(typeof body.slug === 'string' ? body.slug : '');
    if (!slug) {
      return NextResponse.json({ ok: false, error: 'Invalid study slug.' }, { status: 400, headers: PRIVATE_HEADERS });
    }
    const res = await runScript(['scripts/loom.ts', 'astra', slug], 300_000);
    if (res.status !== 0) {
      return NextResponse.json(
        { ok: false, error: (res.stderr || res.stdout || 'Astra 6.3 generation failed').trim().slice(-600) },
        { status: 500, headers: PRIVATE_HEADERS },
      );
    }
    return NextResponse.json({ ok: true, slug }, { headers: PRIVATE_HEADERS });
  }

  if (action === 'pick') {
    const slug = sanitizeSlug(typeof body.slug === 'string' ? body.slug : '');
    const parseVariant = (val: unknown): LoomVariantId | null => {
      if (typeof val !== 'string') return null;
      const up = val.trim().toUpperCase() as LoomVariantId;
      return LOOM_VARIANT_IDS.includes(up) ? up : null;
    };
    const fallback = parseVariant(body.variant);
    const desktopVariant = parseVariant(body.desktopVariant) ?? fallback;
    const mobileVariant = parseVariant(body.mobileVariant) ?? fallback ?? desktopVariant;
    const finalDesktop = desktopVariant ?? mobileVariant;
    const finalMobile = mobileVariant ?? desktopVariant;
    const why = typeof body.why === 'string' ? body.why.trim() : '';
    const referenceImages = Array.isArray(body.referenceImages)
      ? body.referenceImages.filter((item): item is string => typeof item === 'string')
      : undefined;
    if (!slug || !finalDesktop || !finalMobile) {
      return NextResponse.json({ ok: false, error: '확정할 시안(A~D)을 선택해 주세요.' }, { status: 400, headers: PRIVATE_HEADERS });
    }
    try {
      const saved = recordLoomStudyPick({
        slug,
        desktop: finalDesktop,
        mobile: finalMobile,
        why,
        referenceImages,
      });
      return NextResponse.json(
        {
          ok: true,
          slug: saved.slug,
          variant: saved.desktop,
          desktopVariant: saved.desktop,
          mobileVariant: saved.mobile,
          referenceImages: saved.referenceImages,
        },
        { headers: PRIVATE_HEADERS },
      );
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : 'Pick failed' },
        { status: 500, headers: PRIVATE_HEADERS },
      );
    }
  }

  if (action === 'save-study-note') {
    const slug = sanitizeSlug(typeof body.slug === 'string' ? body.slug : '');
    const note = typeof body.note === 'string' ? body.note : '';
    const referenceImages = Array.isArray(body.referenceImages)
      ? body.referenceImages.filter((item): item is string => typeof item === 'string')
      : undefined;
    if (!slug) {
      return NextResponse.json({ ok: false, error: 'Invalid study slug.' }, { status: 400, headers: PRIVATE_HEADERS });
    }
    try {
      const saved = saveLoomStudyNote({ slug, note, referenceImages });
      return NextResponse.json({ ok: true, ...saved }, { headers: PRIVATE_HEADERS });
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : '메모 저장 실패' },
        { status: 500, headers: PRIVATE_HEADERS },
      );
    }
  }

  if (action === 'set-study-status') {
    const slug = sanitizeSlug(typeof body.slug === 'string' ? body.slug : '');
    const status = body.status === 'reviewing' || body.status === 'selected' ? body.status : null;
    if (!slug || !status) {
      return NextResponse.json({ ok: false, error: '유효한 스터디 상태(reviewing/selected)가 필요합니다.' }, { status: 400, headers: PRIVATE_HEADERS });
    }
    try {
      const saved = setLoomStudyStatus({ slug, status });
      return NextResponse.json({ ok: true, ...saved }, { headers: PRIVATE_HEADERS });
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : '상태 변경 실패' },
        { status: 500, headers: PRIVATE_HEADERS },
      );
    }
  }

  if (action === 'upload-ref') {
    const slugOrId = typeof body.slugOrId === 'string' ? body.slugOrId : 'loom-ref';
    const dataUrl = typeof body.dataUrl === 'string' ? body.dataUrl : '';
    if (!dataUrl) {
      return NextResponse.json({ ok: false, error: '이미지 데이터가 비어 있습니다.' }, { status: 400, headers: PRIVATE_HEADERS });
    }
    try {
      const saved = saveLoomReferenceImage({ slugOrId, dataUrl });
      return NextResponse.json({ ok: true, ...saved }, { headers: PRIVATE_HEADERS });
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : '이미지 저장 실패' },
        { status: 400, headers: PRIVATE_HEADERS },
      );
    }
  }

  if (action === 'set-persona') {
    const rawPersona = typeof body.persona === 'string' ? body.persona.trim().toLowerCase() : 'anon';
    const persona: LoomPersonaRole =
      rawPersona === 'member' || rawPersona === 'brand' || rawPersona === 'admin'
        ? rawPersona
        : 'anon';
    const res = NextResponse.json({ ok: true, persona }, { headers: PRIVATE_HEADERS });
    if (persona === 'anon') {
      res.cookies.delete(LOOM_PERSONA_COOKIE);
    } else {
      res.cookies.set(LOOM_PERSONA_COOKIE, persona, {
        path: '/',
        sameSite: 'lax',
        httpOnly: false,
        maxAge: 60 * 60 * 12,
      });
    }
    return res;
  }

  if (action === 'export-html') {
    const open = body.open !== false;
    const force = body.force === true;
    const args = ['scripts/loom-export.ts', '--base-url', baseUrl];
    if (force) args.push('--force');
    if (open) args.push('--open');
    const res = await runScript(args, 180_000);
    if (res.status !== 0) {
      return NextResponse.json(
        { ok: false, error: (res.stderr || res.stdout || 'HTML export failed').trim().slice(-600) },
        { status: 500, headers: PRIVATE_HEADERS },
      );
    }
    return NextResponse.json(
      { ok: true, htmlPath: 'docs/design/loom-share/twings-loom.html' },
      { headers: PRIVATE_HEADERS },
    );
  }

  if (action === 'sync-fig') {
    const slug = typeof body.slug === 'string' && body.slug.trim() ? sanitizeSlug(body.slug) : '';
    const open = body.open !== false;
    const args = ['scripts/loom-fig.ts', '--base-url', baseUrl];
    if (slug) args.push('--slug', slug);
    if (open) args.push('--open');
    const res = await runScript(args, 180_000);
    if (res.status !== 0) {
      return NextResponse.json(
        { ok: false, error: (res.stderr || res.stdout || 'OpenPencil sync failed').trim().slice(-600) },
        { status: 500, headers: PRIVATE_HEADERS },
      );
    }
    return NextResponse.json(
      { ok: true, figPath: 'docs/design/atlas-share/twings-atlas.fig' },
      { headers: PRIVATE_HEADERS },
    );
  }

  if (action === 'save-review') {
    const screenId = typeof body.screenId === 'string' ? body.screenId.trim() : '';
    if (!screenId) {
      return NextResponse.json({ ok: false, error: 'screenId is required.' }, { status: 400, headers: PRIVATE_HEADERS });
    }
    const verdict = body.verdict !== undefined ? sanitizeVerdict(body.verdict) : undefined;
    const note = typeof body.note === 'string' ? body.note : undefined;
    const reviewsStore = upsertLoomScreenReview({ screenId, verdict, note });
    return NextResponse.json({ ok: true, reviewsStore }, { headers: PRIVATE_HEADERS });
  }

  if (action === 'add-pin') {
    const screenId = typeof body.screenId === 'string' ? body.screenId.trim() : '';
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!screenId || !text) {
      return NextResponse.json({ ok: false, error: '화면과 코멘트 내용을 입력해 주세요.' }, { status: 400, headers: PRIVATE_HEADERS });
    }
    const { store: reviewsStore, pin } = addLoomPinComment({
      screenId,
      author: typeof body.author === 'string' ? body.author : '대표',
      text,
      selector: typeof body.selector === 'string' ? body.selector : '',
      elementText: typeof body.elementText === 'string' ? body.elementText : '',
      tagName: typeof body.tagName === 'string' ? body.tagName : 'div',
      styleSummary: typeof body.styleSummary === 'string' ? body.styleSummary : undefined,
      xPercent: typeof body.xPercent === 'number' ? body.xPercent : 50,
      yPercent: typeof body.yPercent === 'number' ? body.yPercent : 50,
      viewport: body.viewport === 'mobile' ? 'mobile' : 'desktop',
    });
    return NextResponse.json({ ok: true, pin, reviewsStore }, { headers: PRIVATE_HEADERS });
  }

  if (action === 'toggle-pin') {
    const screenId = typeof body.screenId === 'string' ? body.screenId.trim() : '';
    const pinId = typeof body.pinId === 'string' ? body.pinId.trim() : '';
    if (!screenId || !pinId) {
      return NextResponse.json({ ok: false, error: 'screenId and pinId are required.' }, { status: 400, headers: PRIVATE_HEADERS });
    }
    const reviewsStore = toggleLoomPinResolved({ screenId, pinId });
    return NextResponse.json({ ok: true, reviewsStore }, { headers: PRIVATE_HEADERS });
  }

  if (action === 'delete-pin') {
    const screenId = typeof body.screenId === 'string' ? body.screenId.trim() : '';
    const pinId = typeof body.pinId === 'string' ? body.pinId.trim() : '';
    if (!screenId || !pinId) {
      return NextResponse.json({ ok: false, error: 'screenId and pinId are required.' }, { status: 400, headers: PRIVATE_HEADERS });
    }
    const reviewsStore = deleteLoomPinComment({ screenId, pinId });
    return NextResponse.json({ ok: true, reviewsStore }, { headers: PRIVATE_HEADERS });
  }

  return NextResponse.json({ ok: false, error: `Unknown action "${action}".` }, { status: 400, headers: PRIVATE_HEADERS });
}
