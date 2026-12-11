import { timingSafeEqual } from 'node:crypto';
import { after, NextResponse } from 'next/server';
import { z } from 'zod';
import { revalidatePrompts } from '@/lib/cache';
import { authenticateAdminMcpToken } from '@/lib/admin/mcp-tokens';
import { getSqlRunner } from '@/lib/db/connect';
import type { SqlRunner } from '@/lib/db/sql-runner';
import {
  claimNextAutoQcJob,
  completeAutoQcJob,
  failAutoQcWorkerJob,
  loadAutoQcWorkerMediaObject,
} from '@/lib/prompts/auto-qc';
import { QC_VERDICTS } from '@/lib/prompts/qc-types';
import { getRenderStore } from '@/lib/renders/store';
import { getStorage } from '@/lib/storage';

/**
 * `/api/admin/prompts/qc/auto-worker` — Bearer-authenticated worker endpoint for the local
 * Hydrogen (`gemini-4-hydrogen-high`) visual QC reviewer running on the founder workstation.
 *
 * Authentication: strictly `Authorization: Bearer <secret>` using EITHER:
 *  - `TEMPLATE_QC_WORKER_SECRET` (>= 32 chars, constant-time match), OR
 *  - a live `twadm_` Admin MCP token (`authenticateAdminMcpToken`).
 * Never accepts browser cookies; conceals existence with `404` + `private, no-store` otherwise.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLOT_RE = /^(subject|result|poster|template_video|template_poster)$/;
const MAX_BODY_BYTES = 65_536;

const HEADERS: Record<string, string> = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
};

function refuse404(): NextResponse {
  return new NextResponse(null, { status: 404, headers: HEADERS });
}

function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: HEADERS });
}

function constantTimeMatch(expected: string, actual: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(actual, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function authorizeWorker(request: Request): Promise<{ ok: true; sql: SqlRunner | null } | { ok: false }> {
  const authHeader = request.headers.get('authorization')?.trim() ?? '';
  if (!authHeader.startsWith('Bearer ')) return { ok: false };
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return { ok: false };

  const workerSecret = process.env.TEMPLATE_QC_WORKER_SECRET?.trim() ?? '';
  if (workerSecret.length >= 32 && constantTimeMatch(workerSecret, token)) {
    return { ok: true, sql: null };
  }

  if (token.startsWith('twadm_')) {
    const sql = await getSqlRunner();
    if (!sql) return { ok: false };
    const auth = await authenticateAdminMcpToken(sql, token).catch(() => null);
    if (auth?.ok) return { ok: true, sql };
  }
  return { ok: false };
}

const WorkerPostSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('claim'),
    workerModel: z.string().trim().min(1).max(80).optional(),
  }),
  z.object({
    action: z.literal('complete'),
    autoJobId: z.string().regex(UUID_RE),
    leaseToken: z.string().regex(/^[0-9a-f]{32}$/),
    aiModel: z.string().trim().min(1).max(80).default('gemini-4-hydrogen-high'),
    verdict: z.enum(QC_VERDICTS),
    confidence: z.number().min(0).max(1),
    summary: z.string().trim().min(1).max(1000),
    checks: z.record(z.string(), z.unknown()).nullable().optional(),
  }),
  z.object({
    action: z.literal('fail'),
    autoJobId: z.string().regex(UUID_RE),
    leaseToken: z.string().regex(/^[0-9a-f]{32}$/),
    errorMessage: z.string().trim().min(1).max(500),
  }),
]);

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await authorizeWorker(request);
  if (!auth.ok) return refuse404();

  const url = new URL(request.url);
  const autoJobId = url.searchParams.get('autoJobId')?.trim() ?? '';
  const slot = url.searchParams.get('slot')?.trim() ?? '';
  if (!UUID_RE.test(autoJobId) || !SLOT_RE.test(slot)) {
    return json({ ok: false, code: 'bad_request' }, 400);
  }

  const sql = auth.sql ?? (await getSqlRunner());
  if (!sql) return json({ ok: false, code: 'unavailable' }, 503);

  try {
    const media = await loadAutoQcWorkerMediaObject(
      { sql, store: await getRenderStore(), storage: await getStorage() },
      {
        autoJobId,
        slot: slot as 'subject' | 'result' | 'poster' | 'template_video' | 'template_poster',
      },
    );
    if (!media) return refuse404();
    return new NextResponse(Buffer.from(media.bytes), {
      status: 200,
      headers: {
        ...HEADERS,
        'Content-Type': media.mime,
        'Content-Length': String(media.bytes.byteLength),
        'Content-Disposition': `inline; filename="${media.filename.replace(/["\\]/g, '_')}"`,
      },
    });
  } catch {
    return refuse404();
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await authorizeWorker(request);
  if (!auth.ok) return refuse404();

  const lenHeader = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(lenHeader) && lenHeader > MAX_BODY_BYTES) {
    return json({ ok: false, code: 'payload_too_large' }, 413);
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return json({ ok: false, code: 'bad_request' }, 400);
  }
  if (rawBody.length > MAX_BODY_BYTES) {
    return json({ ok: false, code: 'payload_too_large' }, 413);
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    return json({ ok: false, code: 'bad_request' }, 400);
  }

  const parsed = WorkerPostSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return json({ ok: false, code: 'invalid', detail: parsed.error.issues[0]?.message ?? 'invalid' }, 400);
  }

  const sql = auth.sql ?? (await getSqlRunner());
  if (!sql) return json({ ok: false, code: 'unavailable' }, 503);

  const payload = parsed.data;
  if (payload.action === 'claim') {
    const job = await claimNextAutoQcJob(sql, payload.workerModel);
    return json({ ok: true, job }, 200);
  }

  if (payload.action === 'complete') {
    const store = await getRenderStore();
    const storage = await getStorage();
    let shouldRevalidate = false;
    const outcome = await completeAutoQcJob(
      {
        sql,
        store,
        storage,
        revalidatePrompts: () => {
          shouldRevalidate = true;
        },
      },
      {
        autoJobId: payload.autoJobId,
        leaseToken: payload.leaseToken,
        aiModel: payload.aiModel,
        verdict: payload.verdict,
        confidence: payload.confidence,
        summary: payload.summary,
        checks: payload.checks ?? null,
      },
    );
    if (shouldRevalidate) {
      try {
        revalidatePrompts();
      } catch {
        try {
          after(() => {
            try {
              revalidatePrompts();
            } catch {
              // Best-effort outside static generation scope.
            }
          });
        } catch {
          // Best-effort outside Next request context (e.g. unit tests).
        }
      }
    }
    if (!outcome.ok) {
      const status = outcome.code === 'notFound' ? 404 : outcome.code === 'lease_mismatch' ? 409 : 503;
      return json(outcome, status);
    }
    return json(outcome, 200);
  }

  const failOutcome = await failAutoQcWorkerJob(sql, {
    autoJobId: payload.autoJobId,
    leaseToken: payload.leaseToken,
    errorMessage: payload.errorMessage,
  });
  if (!failOutcome.ok) {
    return json(failOutcome, failOutcome.code === 'notFound' ? 404 : 409);
  }
  return json(failOutcome, 200);
}
