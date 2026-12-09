import { NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import {
  QC_IMPORT_LIMITS,
  finalizeExternalQcUpload,
  isExternalQcMimeAllowed,
  isRenderSlotName,
  maxExternalQcBytes,
  prepareExternalQcUpload,
} from '@/lib/prompts/qc-import';
import { QC_VERDICTS, type QcVerdict } from '@/lib/prompts/qc-versions';
import type { RenderSlot } from '@/lib/renders/cast-inputs';
import { assertRenderKey, getRenderStore } from '@/lib/renders/store';

/**
 * `/api/admin/prompts/qc/import` — Admin-only external/chat QC result importer for `admin.twings.app`.
 *
 * Returns `404 private, no-store` to non-admins and anonymous callers so route existence stays
 * concealed. Supports direct R2/Supabase presigned PUTs (`prepare` -> client PUT -> `finalize`)
 * and local dev storage PUT (`store.name === 'local'` only).
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const HEADERS: Record<string, string> = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
};

function refuse(status: 404 | 500): NextResponse {
  return new NextResponse(null, { status, headers: HEADERS });
}

function json(body: unknown, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: HEADERS });
}

function asObj(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : -1;
}

export async function POST(request: Request): Promise<NextResponse> {
  const viewer = await getViewer();
  if (!viewer.isAdmin || !viewer.userId) return refuse(404);

  const sql = await getSqlRunner();
  if (sql === null) return json({ ok: false, code: 'unavailable' }, 503);

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ ok: false, code: 'bad_request' }, 400);
  }
  const body = asObj(raw);
  if (!body) return json({ ok: false, code: 'bad_request' }, 400);

  const action = str(body.action);
  const store = await getRenderStore();

  if (action === 'prepare') {
    const inputObj = asObj(body.input);
    const outputObj = asObj(body.output);
    if (!inputObj || !outputObj) return json({ ok: false, code: 'bad_request' }, 400);

    const posterObj = body.poster !== undefined && body.poster !== null ? asObj(body.poster) : null;
    if (body.poster !== undefined && body.poster !== null && !posterObj) {
      return json({ ok: false, code: 'bad_request' }, 400);
    }

    const slotsRaw = Array.isArray(body.slots) ? body.slots : [];
    const slots: Array<{ slot: RenderSlot; mime: string; bytes: number }> = [];
    for (const item of slotsRaw) {
      const rec = asObj(item);
      if (!rec || !isRenderSlotName(rec.slot)) {
        return json({ ok: false, code: 'bad_request' }, 400);
      }
      slots.push({ slot: rec.slot, mime: str(rec.mime), bytes: num(rec.bytes) });
    }

    const res = await prepareExternalQcUpload(
      { sql, store },
      {
        template: str(body.template),
        input: { mime: str(inputObj.mime), bytes: num(inputObj.bytes) },
        output: { mime: str(outputObj.mime), bytes: num(outputObj.bytes) },
        ...(posterObj ? { poster: { mime: str(posterObj.mime), bytes: num(posterObj.bytes) } } : {}),
        slots,
      },
    );

    if (!res.ok) {
      return json(
        { ok: false, code: res.code },
        res.code === 'not_found' ? 404 : res.code === 'too_large' ? 413 : 400,
      );
    }
    return json(res, 200);
  }

  if (action === 'finalize') {
    const slotsRaw = Array.isArray(body.slots) ? body.slots : [];
    const slots: Array<{ slot: RenderSlot; key: string; mime: string }> = [];
    for (const item of slotsRaw) {
      const rec = asObj(item);
      if (!rec || !isRenderSlotName(rec.slot)) {
        return json({ ok: false, code: 'bad_request' }, 400);
      }
      slots.push({ slot: rec.slot, key: str(rec.key), mime: str(rec.mime) });
    }

    const rawVerdict = str(body.verdict);
    const verdict: QcVerdict | null =
      rawVerdict && (QC_VERDICTS as readonly string[]).includes(rawVerdict)
        ? (rawVerdict as QcVerdict)
        : rawVerdict
          ? ('invalid' as unknown as QcVerdict)
          : null;
    if (rawVerdict && !(QC_VERDICTS as readonly string[]).includes(rawVerdict)) {
      return json({ ok: false, code: 'bad_request' }, 400);
    }

    const costRaw = body.costUsd;
    const costUsd = typeof costRaw === 'number' && Number.isFinite(costRaw) ? costRaw : null;

    const outcome = await finalizeExternalQcUpload(
      { sql, store },
      {
        jobId: str(body.jobId),
        template: str(body.template),
        testerId: viewer.userId,
        actorId: viewer.userId,
        inputKey: str(body.inputKey),
        inputMime: str(body.inputMime),
        outputKey: str(body.outputKey),
        outputMime: str(body.outputMime),
        posterKey: str(body.posterKey) || null,
        slots,
        resolution: str(body.resolution) || null,
        aspect: str(body.aspect) || null,
        locale: str(body.locale) || null,
        provider: str(body.provider) || null,
        providerTaskId: str(body.providerTaskId) || null,
        costUsd,
        promptNote: str(body.promptNote) || null,
        verdict,
        note: str(body.note) || null,
      },
    );

    if (!outcome.ok) {
      return json(
        { ok: false, code: outcome.code },
        outcome.code === 'not_found' ? 404 : outcome.code === 'missing_object' ? 409 : 400,
      );
    }

    return json(
      {
        ...outcome,
        renderDetailHref: `/admin/renders/${outcome.id}`,
        qcAnchorHref: `/admin/prompts/qc?q=${encodeURIComponent(outcome.templateSlug)}#qc-run-${outcome.id}`,
        templateHref: `/admin/prompts/${outcome.templateId}#template-qc-history`,
      },
      201,
    );
  }

  return json({ ok: false, code: 'bad_request' }, 400);
}

export async function PUT(request: Request): Promise<NextResponse> {
  const viewer = await getViewer();
  if (!viewer.isAdmin || !viewer.userId) return refuse(404);

  const store = await getRenderStore();
  if (store.name !== 'local') {
    return json({ ok: false, code: 'use_signed_url' }, 405);
  }

  const url = new URL(request.url);
  const key = url.searchParams.get('key') ?? '';
  const mime = url.searchParams.get('mime') ?? request.headers.get('content-type') ?? '';
  try {
    assertRenderKey(key);
  } catch {
    return json({ ok: false, code: 'bad_request' }, 400);
  }

  const rel = key.slice(key.indexOf('/') + 1);
  const role: 'input' | 'output' | 'poster' | 'slot' | null = rel.startsWith('input.')
    ? 'input'
    : rel.startsWith('result.')
      ? 'output'
      : rel === 'poster.jpg'
        ? 'poster'
        : rel.startsWith('slot_')
          ? 'slot'
          : null;
  if (!role || !isExternalQcMimeAllowed(role, mime)) {
    return json({ ok: false, code: 'bad_request' }, 400);
  }

  const maxBytes = maxExternalQcBytes(role, mime);
  const declaredLen = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    return json({ ok: false, code: 'too_large' }, 413);
  }

  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength === 0) return json({ ok: false, code: 'bad_request' }, 400);
  if (bytes.byteLength > Math.max(maxBytes, QC_IMPORT_LIMITS.outputVideoBytes)) {
    return json({ ok: false, code: 'too_large' }, 413);
  }
  if (bytes.byteLength > maxBytes) {
    return json({ ok: false, code: 'too_large' }, 413);
  }

  await store.put(key, bytes, mime);
  return json({ ok: true, key, bytes: bytes.byteLength }, 200);
}
