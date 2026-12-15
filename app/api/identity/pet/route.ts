import { NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { isSameOrigin } from '@/lib/billing/toss-runtime';
import { getSqlRunner } from '@/lib/db/connect';
import { getRenderStore } from '@/lib/renders/store';
import {
  PET_MAX_BYTES,
  deletePet,
  petLibrary,
  petLimit,
  petSchemaReady,
  savePet,
  updatePet,
} from '@/lib/identity/pet-service';

/**
 * Owner-only permanent pet profile vault (`/api/identity/pet`).
 *
 *   GET     → `{ ok, limit, defaultId, items }` — active pets (name, gender, thumbnail URL)
 *   POST    multipart `photo` + `name` (required) + `gender` ('male' | 'female', required) [+ `replaceId`]
 *           → cleans photo + passes fail-closed `pet-photo-check` ONCE before storing
 *   PATCH   `{ id, name?, gender?, isDefault?: true }` → updates metadata / default
 *   DELETE  `{ id }` → soft delete (`deleted_at`)
 */
export const dynamic = 'force-dynamic';
const HEADERS = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: HEADERS });
const STATUS = {
  sign_in_required: 401,
  bad_photo: 400,
  bad_pet_name: 400,
  bad_pet_gender: 400,
  not_a_pet: 400,
  pet_check_unavailable: 503,
  rate_limited: 429,
  limit_reached: 409,
  not_found: 404,
  invalid: 400,
} as const;
const MAX_JSON_BYTES = 2048;
const UNAVAILABLE = { ok: false, code: 'unavailable' };

async function readJson(request: Request, keys: readonly string[]): Promise<Record<string, unknown> | 'too_large' | 'invalid'> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_JSON_BYTES) return 'too_large';
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_JSON_BYTES) return 'too_large';
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return 'invalid';
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'invalid';
  const record = body as Record<string, unknown>;
  if (Object.keys(record).some((key) => !keys.includes(key)) || typeof record.id !== 'string') return 'invalid';
  return record;
}

async function writer(request: Request): Promise<{ ok: false; response: NextResponse } | { ok: true; userId: string }> {
  if (!isSameOrigin(request)) return { ok: false, response: json({ ok: false, code: 'forbidden' }, 403) };
  const viewer = await getViewer();
  if (!viewer.userId) return { ok: false, response: json({ ok: false, code: 'sign_in_required' }, 401) };
  return { ok: true, userId: viewer.userId };
}

export async function GET() {
  const viewer = await getViewer();
  if (!viewer.userId) return json({ ok: false, code: 'sign_in_required' }, 401);
  try {
    const sql = await getSqlRunner();
    if (!sql || !(await petSchemaReady(sql))) return json(UNAVAILABLE, 503);
    return json({ ok: true, ...(await petLibrary(sql, viewer.userId, petLimit())) });
  } catch {
    return json(UNAVAILABLE, 503);
  }
}

export async function POST(request: Request) {
  const gate = await writer(request);
  if (!gate.ok) return gate.response;
  if (Number(request.headers.get('content-length') ?? 0) > PET_MAX_BYTES + 100_000) {
    return json({ ok: false, code: 'bad_photo' }, 413);
  }
  try {
    const sql = await getSqlRunner();
    if (!sql || !(await petSchemaReady(sql))) return json(UNAVAILABLE, 503);
    const form = await request.formData();
    const photo = form.get('photo');
    if (!(photo instanceof File) || photo.size === 0 || photo.size > PET_MAX_BYTES) {
      return json({ ok: false, code: 'bad_photo' }, 400);
    }
    const replace = form.get('replaceId');
    const limit = petLimit();
    const result = await savePet({ sql, store: await getRenderStore(), limit }, gate.userId, {
      bytes: new Uint8Array(await photo.arrayBuffer()),
      mime: photo.type,
      name: form.get('name'),
      gender: form.get('gender'),
      ...(typeof replace === 'string' && replace ? { replaceId: replace } : {}),
    });
    if (!result.ok) {
      return json(result.code === 'limit_reached' ? { ...result, limit } : result, STATUS[result.code]);
    }
    const library = await petLibrary(sql, gate.userId, limit);
    return json({ ...result, library }, result.unchanged ? 200 : 201);
  } catch {
    return json(UNAVAILABLE, 503);
  }
}

export async function PATCH(request: Request) {
  const gate = await writer(request);
  if (!gate.ok) return gate.response;
  try {
    const body = await readJson(request, ['id', 'name', 'gender', 'isDefault']);
    if (body === 'too_large') return json({ ok: false, code: 'too_large' }, 413);
    if (
      body === 'invalid' ||
      (body.isDefault !== undefined && typeof body.isDefault !== 'boolean') ||
      (body.name !== undefined && typeof body.name !== 'string') ||
      (body.gender !== undefined && typeof body.gender !== 'string')
    ) {
      return json({ ok: false, code: 'invalid' }, 400);
    }
    const sql = await getSqlRunner();
    if (!sql || !(await petSchemaReady(sql))) return json(UNAVAILABLE, 503);
    const result = await updatePet({ sql }, gate.userId, {
      id: body.id as string,
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.gender !== undefined ? { gender: body.gender } : {}),
      ...(body.isDefault !== undefined ? { isDefault: body.isDefault as true } : {}),
    });
    if (!result.ok) return json(result, STATUS[result.code]);
    return json({ ok: true, ...(await petLibrary(sql, gate.userId, petLimit())) });
  } catch {
    return json(UNAVAILABLE, 503);
  }
}

export async function DELETE(request: Request) {
  const gate = await writer(request);
  if (!gate.ok) return gate.response;
  try {
    const body = await readJson(request, ['id']);
    if (body === 'too_large') return json({ ok: false, code: 'too_large' }, 413);
    if (body === 'invalid') return json({ ok: false, code: 'invalid' }, 400);
    const sql = await getSqlRunner();
    if (!sql || !(await petSchemaReady(sql))) return json(UNAVAILABLE, 503);
    const result = await deletePet({ sql }, gate.userId, body.id as string);
    if (!result.ok) return json(result, STATUS[result.code]);
    return json({ ok: true, ...(await petLibrary(sql, gate.userId, petLimit())) });
  } catch {
    return json(UNAVAILABLE, 503);
  }
}
