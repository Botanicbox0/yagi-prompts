import { NextResponse, type NextRequest } from 'next/server';
import { requireAdmin } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { getRenderStore } from '@/lib/renders/store';
import {
  STUDIO_REF_AV_MAX_BYTES,
  STUDIO_REF_KINDS,
  type StudioRefKind,
} from '@/lib/renders/studio-reference-contract';
import {
  completePresignedStudioReference,
  listReusableStudioReferences,
  presignStudioReferenceUpload,
  storeStudioReferenceBytes,
  studioReferencesSchemaReady,
  type StoreStudioReferenceResult,
} from '@/lib/renders/studio-references';

export const dynamic = 'force-dynamic';

const HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
} as const;

function notFound(): NextResponse {
  return new NextResponse(null, { status: 404, headers: HEADERS });
}

function sameOrigin(request: NextRequest): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site !== null) return site === 'same-origin' || site === 'none';
  const origin = request.headers.get('origin');
  if (origin === null) return true;
  try {
    return new URL(origin).host === request.headers.get('host');
  } catch {
    return false;
  }
}

function errorStatus(result: Extract<StoreStudioReferenceResult, { ok: false }>): number {
  switch (result.code) {
    case 'too_large':
      return 413;
    case 'not_found':
      return 404;
    case 'schema_not_ready':
      return 503;
    default:
      return 400;
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    await requireAdmin();
  } catch {
    return notFound();
  }

  const sql = await getSqlRunner();
  if (!sql) {
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: HEADERS });
  }

  const schemaReady = await studioReferencesSchemaReady(sql);
  if (!schemaReady) {
    return NextResponse.json({ ok: true, schemaReady: false, assets: [] }, { headers: HEADERS });
  }

  const url = new URL(request.url);
  const rawKind = url.searchParams.get('kind');
  const kind =
    rawKind && (STUDIO_REF_KINDS as readonly string[]).includes(rawKind)
      ? (rawKind as StudioRefKind)
      : undefined;
  const includePrivate = url.searchParams.get('all') === '1';

  const assets = await listReusableStudioReferences(sql, { kind, includePrivate });
  return NextResponse.json({ ok: true, schemaReady: true, assets }, { headers: HEADERS });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  let viewer;
  try {
    viewer = await requireAdmin();
  } catch {
    return notFound();
  }
  if (!sameOrigin(request)) return notFound();

  const sql = await getSqlRunner();
  if (!sql) {
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: HEADERS });
  }
  if (!(await studioReferencesSchemaReady(sql))) {
    return NextResponse.json({ error: 'schema_not_ready' }, { status: 503, headers: HEADERS });
  }

  const store = await getRenderStore();
  const contentType = (request.headers.get('content-type') ?? '').toLowerCase();

  if (contentType.includes('multipart/form-data')) {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return NextResponse.json({ error: 'bad_request' }, { status: 400, headers: HEADERS });
    }
    const file = form.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'missing_file' }, { status: 400, headers: HEADERS });
    }
    if (file.size <= 0 || file.size > STUDIO_REF_AV_MAX_BYTES) {
      return NextResponse.json({ error: 'too_large' }, { status: 413, headers: HEADERS });
    }

    const rawDuration = form.get('durationSeconds');
    const durationNum = typeof rawDuration === 'string' && rawDuration.trim() ? Number(rawDuration) : null;
    const stored = await storeStudioReferenceBytes(sql, store, {
      label: typeof form.get('label') === 'string' ? (form.get('label') as string) : file.name,
      role: typeof form.get('role') === 'string' ? (form.get('role') as string) : undefined,
      reusable: form.get('reusable') === 'true' || form.get('reusable') === '1',
      containsPerson: form.get('containsPerson') === 'true' || form.get('containsPerson') === '1',
      createdBy: viewer.userId,
      bytes: new Uint8Array(await file.arrayBuffer()),
      clientDurationSeconds: Number.isFinite(durationNum) ? durationNum : null,
    });
    if (!stored.ok) {
      return NextResponse.json(
        { error: stored.code, ...(stored.detail ? { detail: stored.detail } : {}) },
        { status: errorStatus(stored), headers: HEADERS },
      );
    }
    return NextResponse.json(
      { ok: true, asset: stored.asset, deduplicated: stored.deduplicated },
      { headers: HEADERS },
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'bad_request' }, { status: 400, headers: HEADERS });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'bad_request' }, { status: 400, headers: HEADERS });
  }

  if (body.action === 'presign') {
    const presigned = await presignStudioReferenceUpload(store, {
      mime: body.mime,
      bytes: body.bytes,
    });
    if (!presigned.ok) {
      return NextResponse.json(
        { error: presigned.code },
        { status: presigned.code === 'too_large' ? 413 : 400, headers: HEADERS },
      );
    }
    return NextResponse.json(presigned, { headers: HEADERS });
  }

  if (body.action === 'complete') {
    const assetId = typeof body.assetId === 'string' ? body.assetId.trim() : '';
    const storageKey = typeof body.storageKey === 'string' ? body.storageKey.trim() : '';
    const duration =
      typeof body.durationSeconds === 'number' && Number.isFinite(body.durationSeconds)
        ? body.durationSeconds
        : null;
    const completed = await completePresignedStudioReference(sql, store, {
      assetId,
      storageKey,
      label: typeof body.label === 'string' ? body.label : undefined,
      role: typeof body.role === 'string' ? body.role : undefined,
      reusable: body.reusable === true,
      containsPerson: body.containsPerson === true,
      createdBy: viewer.userId,
      clientDurationSeconds: duration,
    });
    if (!completed.ok) {
      return NextResponse.json(
        { error: completed.code, ...(completed.detail ? { detail: completed.detail } : {}) },
        { status: errorStatus(completed), headers: HEADERS },
      );
    }
    return NextResponse.json(
      { ok: true, asset: completed.asset, deduplicated: completed.deduplicated },
      { headers: HEADERS },
    );
  }

  return NextResponse.json({ error: 'unknown_action' }, { status: 400, headers: HEADERS });
}
