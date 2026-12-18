import { createHash, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { canonicalMime } from '@/lib/admin/direct-upload';
import { oncePerDatabase } from '@/lib/db/schema-ready';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { probeMp4DurationSeconds, probeVideoDurationSeconds } from '@/lib/prompts/media';
import { newAssetHandle, sniffMakerFile } from '@/lib/recipes/assets';
import { extensionFor, type RenderStore } from '@/lib/renders/store';
import { fixedVideoReferenceUrls } from './template-references';
import {
  STUDIO_REF_ASSET_ID_RE,
  STUDIO_REF_AUDIO_MAX_SECONDS,
  STUDIO_REF_AV_MAX_BYTES,
  STUDIO_REF_IMAGE_MAX_BYTES,
  STUDIO_REF_ROLES,
  STUDIO_REF_VIDEO_MAX_SECONDS,
  STUDIO_REF_VIDEO_MIN_SECONDS,
  isStudioRefAllowedMime,
  maxBytesForStudioRefKind,
  studioRefKindForMime,
  type FixedReferenceBindingInput,
  type PromptFixedReference,
  type RenderJobReferenceSnapshot,
  type StudioRefKind,
  type StudioRefMime,
  type StudioRefMode,
  type StudioRefRole,
  type StudioReferenceAsset,
} from './studio-reference-contract';

const IMAGE_MAX_SIDE = 2048;
const PRESIGN_TTL_SECONDS = 300;
const STORAGE_KEY_RE = /^[0-9a-f-]{36}\/ast_[0-9a-f]{32}\.(jpg|png|webp|mp4|mov|mp3|wav|m4a|aac)$/i;

export type StudioReferenceErrorCode =
  | 'bad_file'
  | 'too_large'
  | 'too_long'
  | 'person_not_allowed'
  | 'not_found'
  | 'invalid'
  | 'schema_not_ready';

export type PresignStudioReferenceResult =
  | {
      ok: true;
      direct: boolean;
      assetId: string;
      storageKey: string;
      uploadUrl: string | null;
      mime: StudioRefMime;
      kind: StudioRefKind;
    }
  | { ok: false; code: 'bad_file' | 'too_large' };

export type StoreStudioReferenceResult =
  | { ok: true; asset: StudioReferenceAsset; deduplicated: boolean }
  | { ok: false; code: StudioReferenceErrorCode; detail?: string };

interface AssetDbRow {
  id: string;
  kind: StudioRefKind;
  role: StudioRefRole;
  label: string;
  storage_key: string;
  mime: StudioRefMime;
  bytes: number;
  sha256: string;
  duration_seconds: number | string | null;
  width: number | null;
  height: number | null;
  contains_person: boolean;
  reusable: boolean;
  created_by: string | null;
  created_at: Date | string;
  archived_at: Date | string | null;
  used_count?: number | string;
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function toNum(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function mapAssetRow(row: AssetDbRow): StudioReferenceAsset {
  return {
    id: row.id,
    kind: row.kind,
    role: row.role,
    label: row.label,
    storageKey: row.storage_key,
    mime: row.mime,
    bytes: Number(row.bytes),
    sha256: row.sha256,
    durationSeconds: toNum(row.duration_seconds),
    width: row.width === null ? null : Number(row.width),
    height: row.height === null ? null : Number(row.height),
    containsPerson: Boolean(row.contains_person),
    reusable: Boolean(row.reusable),
    createdBy: row.created_by,
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    archivedAt: toIso(row.archived_at),
    ...(row.used_count !== undefined ? { usedCount: Number(row.used_count) } : {}),
  };
}

function normalizeRole(role: string | undefined, kind: StudioRefKind): StudioRefRole {
  if (role && (STUDIO_REF_ROLES as readonly string[]).includes(role)) {
    return role as StudioRefRole;
  }
  if (kind === 'video') return 'motion';
  if (kind === 'audio') return 'audio';
  return 'product';
}

function normalizeLabel(raw: string | undefined, fallbackKind: StudioRefKind): string {
  const cleaned = (raw ?? '').replace(/[\r\n]+/g, ' ').trim();
  if (cleaned.length >= 1) return cleaned.slice(0, 120);
  if (fallbackKind === 'video') return '고정 영상 레퍼런스';
  if (fallbackKind === 'audio') return '고정 오디오 레퍼런스';
  return '고정 이미지 레퍼런스';
}

/** True only when 0214 tables are present. Never throws. */
export const studioReferencesSchemaReady = oncePerDatabase(async (sql: SqlRunner): Promise<boolean> => {
  try {
    const { rows } = await sql.query<{ a: string | null; b: string | null; c: string | null }>(
      `select to_regclass('public.studio_reference_assets')::text as a,
              to_regclass('public.prompt_item_references')::text as b,
              to_regclass('public.render_job_references')::text as c`,
    );
    const row = rows[0];
    return Boolean(row?.a && row?.b && row?.c);
  } catch {
    return false;
  }
});

export async function presignStudioReferenceUpload(
  store: RenderStore,
  input: { mime: unknown; bytes: unknown },
): Promise<PresignStudioReferenceResult> {
  const rawMime = typeof input.mime === 'string' ? canonicalMime(input.mime).split(';')[0]!.trim().toLowerCase() : '';
  if (!isStudioRefAllowedMime(rawMime)) return { ok: false, code: 'bad_file' };
  const kind = studioRefKindForMime(rawMime);
  if (!kind) return { ok: false, code: 'bad_file' };

  const bytes = typeof input.bytes === 'number' ? Math.floor(input.bytes) : Number(input.bytes);
  if (!Number.isFinite(bytes) || bytes <= 0 || bytes > maxBytesForStudioRefKind(kind)) {
    return { ok: false, code: 'too_large' };
  }

  const assetId = newAssetHandle();
  const storageKey = `${randomUUID()}/${assetId}.${extensionFor(rawMime)}`;
  const uploadUrl = store.signedUploadUrl ? await store.signedUploadUrl(storageKey, rawMime, bytes, PRESIGN_TTL_SECONDS) : null;
  return { ok: true, direct: uploadUrl !== null, assetId, storageKey, uploadUrl, mime: rawMime, kind };
}

async function cleanImageBytes(
  bytes: Uint8Array,
): Promise<{ bytes: Uint8Array; mime: 'image/jpeg' | 'image/png'; width: number; height: number }> {
  const image = sharp(bytes, { limitInputPixels: 40_000_000, failOn: 'warning' });
  const meta = await image.metadata();
  if (!['png', 'jpeg', 'webp'].includes(meta.format ?? '') || (meta.pages ?? 1) > 1 || !meta.width || !meta.height) {
    throw new Error('bad_file');
  }
  const resized = image
    .rotate()
    .resize({ width: IMAGE_MAX_SIDE, height: IMAGE_MAX_SIDE, fit: 'inside', withoutEnlargement: true });
  const keepAlphaPng = meta.format === 'png' && meta.hasAlpha;
  const out = keepAlphaPng ? await resized.png().toBuffer() : await resized.jpeg({ quality: 92 }).toBuffer();
  if (out.byteLength > STUDIO_REF_IMAGE_MAX_BYTES) {
    throw new Error('too_large');
  }
  const outMeta = await sharp(out).metadata();
  return {
    bytes: new Uint8Array(out),
    mime: keepAlphaPng ? 'image/png' : 'image/jpeg',
    width: outMeta.width ?? meta.width,
    height: outMeta.height ?? meta.height,
  };
}

export async function storeStudioReferenceBytes(
  sql: SqlRunner,
  store: RenderStore,
  input: {
    assetId?: string;
    preuploadedKey?: string;
    label?: string;
    role?: string;
    reusable?: boolean;
    containsPerson?: boolean;
    createdBy?: string | null;
    bytes: Uint8Array;
    clientDurationSeconds?: number | null;
  },
): Promise<StoreStudioReferenceResult> {
  if (input.containsPerson) {
    return { ok: false, code: 'person_not_allowed', detail: 'fixed references must not contain real-person portraits' };
  }
  if (!input.bytes.byteLength || input.bytes.byteLength > STUDIO_REF_AV_MAX_BYTES) {
    return { ok: false, code: 'too_large' };
  }

  const sniffed = sniffMakerFile(input.bytes);
  if (!sniffed || !isStudioRefAllowedMime(sniffed)) {
    return { ok: false, code: input.bytes.byteLength > STUDIO_REF_IMAGE_MAX_BYTES ? 'too_large' : 'bad_file' };
  }
  const kind = studioRefKindForMime(sniffed);
  if (!kind) return { ok: false, code: 'bad_file' };
  if (kind === 'image' && input.bytes.byteLength > STUDIO_REF_IMAGE_MAX_BYTES) {
    return { ok: false, code: 'too_large' };
  }

  let finalBytes = input.bytes;
  let finalMime: StudioRefMime = sniffed;
  let width: number | null = null;
  let height: number | null = null;
  let durationSeconds: number | null = null;

  if (kind === 'image') {
    try {
      const cleaned = await cleanImageBytes(input.bytes);
      finalBytes = cleaned.bytes;
      finalMime = cleaned.mime;
      width = cleaned.width;
      height = cleaned.height;
    } catch (error) {
      return { ok: false, code: error instanceof Error && error.message === 'too_large' ? 'too_large' : 'bad_file' };
    }
  } else {
    const probed =
      kind === 'video'
        ? probeVideoDurationSeconds(input.bytes, sniffed)
        : sniffed === 'audio/mp4'
          ? probeMp4DurationSeconds(input.bytes)
          : null;
    const maxDur = kind === 'audio' ? STUDIO_REF_AUDIO_MAX_SECONDS : 60;
    const candidate =
      probed ??
      (typeof input.clientDurationSeconds === 'number' &&
      Number.isFinite(input.clientDurationSeconds) &&
      input.clientDurationSeconds > 0 &&
      input.clientDurationSeconds <= maxDur
        ? input.clientDurationSeconds
        : null);
    if (candidate !== null) {
      durationSeconds = Math.round(candidate * 100) / 100;
      if (kind === 'video' && (durationSeconds < STUDIO_REF_VIDEO_MIN_SECONDS || durationSeconds > STUDIO_REF_VIDEO_MAX_SECONDS)) {
        return {
          ok: false,
          code: 'too_long',
          detail: `video duration must be ${STUDIO_REF_VIDEO_MIN_SECONDS}–${STUDIO_REF_VIDEO_MAX_SECONDS}s`,
        };
      }
      if (kind === 'audio' && durationSeconds > STUDIO_REF_AUDIO_MAX_SECONDS) {
        return {
          ok: false,
          code: 'too_long',
          detail: `audio duration must be <= ${STUDIO_REF_AUDIO_MAX_SECONDS}s`,
        };
      }
    }
  }

  const sha256 = createHash('sha256').update(finalBytes).digest('hex');
  const existing = await sql.query<AssetDbRow>(
    `select * from studio_reference_assets where sha256 = $1 and archived_at is null limit 1`,
    [sha256],
  );
  if (existing.rows[0]) {
    let row = existing.rows[0];
    if (input.reusable && !row.reusable) {
      const updated = await sql.query<AssetDbRow>(
        `update studio_reference_assets set reusable = true where id = $1 returning *`,
        [row.id],
      );
      if (updated.rows[0]) row = updated.rows[0];
    }
    if (input.preuploadedKey && input.preuploadedKey !== row.storage_key) {
      await store.delete?.(input.preuploadedKey).catch(() => undefined);
    }
    return { ok: true, asset: mapAssetRow(row), deduplicated: true };
  }

  const finalId = input.assetId && STUDIO_REF_ASSET_ID_RE.test(input.assetId) ? input.assetId : newAssetHandle();
  const desiredExt = extensionFor(finalMime);
  const canReusePreuploaded =
    kind !== 'image' &&
    Boolean(input.preuploadedKey) &&
    STORAGE_KEY_RE.test(input.preuploadedKey!) &&
    input.preuploadedKey!.endsWith(`/${finalId}.${desiredExt}`);

  const storageKey = canReusePreuploaded ? input.preuploadedKey! : `${randomUUID()}/${finalId}.${desiredExt}`;
  if (!canReusePreuploaded) {
    await store.put(storageKey, finalBytes, finalMime);
    if (input.preuploadedKey && input.preuploadedKey !== storageKey) {
      await store.delete?.(input.preuploadedKey).catch(() => undefined);
    }
  }

  const role = normalizeRole(input.role, kind);
  const label = normalizeLabel(input.label, kind);
  const { rows } = await sql.query<AssetDbRow>(
    `insert into studio_reference_assets
       (id, kind, role, label, storage_key, mime, bytes, sha256, duration_seconds, width, height, contains_person, reusable, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, false, $12, $13)
     returning *`,
    [
      finalId,
      kind,
      role,
      label,
      storageKey,
      finalMime,
      finalBytes.byteLength,
      sha256,
      durationSeconds,
      width,
      height,
      Boolean(input.reusable),
      input.createdBy ?? null,
    ],
  );
  return { ok: true, asset: mapAssetRow(rows[0]!), deduplicated: false };
}

export async function completePresignedStudioReference(
  sql: SqlRunner,
  store: RenderStore,
  input: {
    assetId: string;
    storageKey: string;
    label?: string;
    role?: string;
    reusable?: boolean;
    containsPerson?: boolean;
    createdBy?: string | null;
    clientDurationSeconds?: number | null;
  },
): Promise<StoreStudioReferenceResult> {
  if (
    !STUDIO_REF_ASSET_ID_RE.test(input.assetId) ||
    !STORAGE_KEY_RE.test(input.storageKey) ||
    !input.storageKey.includes(`/${input.assetId}.`)
  ) {
    return { ok: false, code: 'invalid' };
  }

  if (store.head) {
    const info = await store.head(input.storageKey);
    if (!info) return { ok: false, code: 'not_found' };
    if (info.bytes <= 0 || info.bytes > STUDIO_REF_AV_MAX_BYTES) {
      await store.delete?.(input.storageKey).catch(() => undefined);
      return { ok: false, code: 'too_large' };
    }
  }

  let bytes: Uint8Array;
  try {
    bytes = await store.read(input.storageKey);
  } catch {
    return { ok: false, code: 'not_found' };
  }

  const stored = await storeStudioReferenceBytes(sql, store, {
    assetId: input.assetId,
    preuploadedKey: input.storageKey,
    label: input.label,
    role: input.role,
    reusable: input.reusable,
    containsPerson: input.containsPerson,
    createdBy: input.createdBy,
    bytes,
    clientDurationSeconds: input.clientDurationSeconds,
  });
  if (!stored.ok) {
    await store.delete?.(input.storageKey).catch(() => undefined);
  }
  return stored;
}

export async function listReusableStudioReferences(
  sql: SqlRunner,
  opts: { kind?: StudioRefKind; includePrivate?: boolean; limit?: number } = {},
): Promise<StudioReferenceAsset[]> {
  if (!(await studioReferencesSchemaReady(sql))) return [];
  const limit = Math.max(1, Math.min(opts.limit ?? 100, 200));
  const { rows } = await sql.query<AssetDbRow>(
    `select a.*, count(r.prompt_id)::int as used_count
       from studio_reference_assets a
       left join prompt_item_references r on r.asset_id = a.id
      where a.archived_at is null
        and ($1::boolean or a.reusable = true)
        and ($2::text is null or a.kind = $2)
      group by a.id
      order by a.created_at desc
      limit $3`,
    [Boolean(opts.includePrivate), opts.kind ?? null, limit],
  );
  return rows.map(mapAssetRow);
}

export async function loadStudioReferenceById(sql: SqlRunner, id: string): Promise<StudioReferenceAsset | null> {
  if (!STUDIO_REF_ASSET_ID_RE.test(id)) return null;
  if (!(await studioReferencesSchemaReady(sql))) return null;
  const { rows } = await sql.query<AssetDbRow>(`select * from studio_reference_assets where id = $1`, [id]);
  return rows[0] ? mapAssetRow(rows[0]) : null;
}

export async function loadStudioReferencesByIds(
  sql: SqlRunner,
  ids: readonly string[],
): Promise<Map<string, StudioReferenceAsset>> {
  const map = new Map<string, StudioReferenceAsset>();
  const valid = [...new Set(ids.filter((id) => STUDIO_REF_ASSET_ID_RE.test(id)))];
  if (valid.length === 0) return map;
  const { rows } = await sql.query<AssetDbRow>(
    `select * from studio_reference_assets where id = any($1::text[]) and archived_at is null`,
    [valid],
  );
  for (const row of rows) map.set(row.id, mapAssetRow(row));
  return map;
}

export async function updateStudioReferenceAsset(
  sql: SqlRunner,
  id: string,
  patch: { label?: string; role?: StudioRefRole; reusable?: boolean; archive?: boolean },
): Promise<StudioReferenceAsset | null> {
  if (!STUDIO_REF_ASSET_ID_RE.test(id)) return null;
  const current = await loadStudioReferenceById(sql, id);
  if (!current) return null;

  const nextLabel = patch.label !== undefined ? normalizeLabel(patch.label, current.kind) : current.label;
  const nextRole = patch.role && (STUDIO_REF_ROLES as readonly string[]).includes(patch.role) ? patch.role : current.role;
  const nextReusable = patch.reusable !== undefined ? patch.reusable : current.reusable;
  const { rows } = await sql.query<AssetDbRow>(
    `update studio_reference_assets
        set label = $2,
            role = $3,
            reusable = $4,
            archived_at = case
              when $5::boolean is true then coalesce(archived_at, now())
              when $5::boolean is false then null
              else archived_at
            end
      where id = $1
      returning *`,
    [id, nextLabel, nextRole, nextReusable, patch.archive ?? null],
  );
  return rows[0] ? mapAssetRow(rows[0]) : null;
}

interface PromptRefDbRow {
  prompt_id: string;
  asset_id: string;
  position: number;
  slot_key: string;
  mode: StudioRefMode;
  usage_note: string;
  kind: StudioRefKind;
  role: StudioRefRole;
  label: string;
  storage_key: string;
  mime: StudioRefMime;
  bytes: number;
  duration_seconds: number | string | null;
  width: number | null;
  height: number | null;
  contains_person: boolean;
  reusable: boolean;
}

export async function listPromptReferences(sql: SqlRunner, promptId: string): Promise<PromptFixedReference[]> {
  if (!(await studioReferencesSchemaReady(sql))) return [];
  const { rows } = await sql.query<PromptRefDbRow>(
    `select r.prompt_id, r.asset_id, r.position, r.slot_key, r.mode, r.usage_note,
            a.kind, a.role, a.label, a.storage_key, a.mime, a.bytes,
            a.duration_seconds, a.width, a.height, a.contains_person, a.reusable
       from prompt_item_references r
       join studio_reference_assets a on a.id = r.asset_id
      where r.prompt_id = $1 and a.archived_at is null
      order by r.position asc`,
    [promptId],
  );
  return rows.map((row) => ({
    promptId: row.prompt_id,
    assetId: row.asset_id,
    position: Number(row.position),
    slotKey: row.slot_key,
    mode: row.mode,
    usageNote: row.usage_note,
    kind: row.kind,
    role: row.role,
    label: row.label,
    storageKey: row.storage_key,
    mime: row.mime,
    bytes: Number(row.bytes),
    durationSeconds: toNum(row.duration_seconds),
    width: row.width === null ? null : Number(row.width),
    height: row.height === null ? null : Number(row.height),
    containsPerson: Boolean(row.contains_person),
    reusable: Boolean(row.reusable),
  }));
}

export async function replacePromptReferences(
  sql: SqlRunner,
  promptId: string,
  items: readonly FixedReferenceBindingInput[],
): Promise<void> {
  await sql.transaction(async (tx) => {
    await tx.query('delete from prompt_item_references where prompt_id = $1', [promptId]);
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index]!;
      if (item.role) {
        await tx.query('update studio_reference_assets set role = $2 where id = $1', [item.assetId, item.role]);
      }
      await tx.query(
        `insert into prompt_item_references (prompt_id, asset_id, position, slot_key, mode, usage_note)
         values ($1, $2, $3, $4, $5, $6)`,
        [
          promptId,
          item.assetId,
          index + 1,
          item.role ?? '',
          item.mode ?? 'reference',
          (item.usageNote ?? '').slice(0, 240),
        ],
      );
    }
  });
}

export async function snapshotRenderJobReferences(
  sql: SqlRunner,
  renderId: string,
  items: readonly PromptFixedReference[],
): Promise<void> {
  if (items.length === 0) return;
  if (!(await studioReferencesSchemaReady(sql))) return;
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!;
    await sql.query(
      `insert into render_job_references
         (render_id, position, asset_id, kind, role, label, storage_key, mime, duration_seconds, mode)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       on conflict (render_id, position) do nothing`,
      [
        renderId,
        index + 1,
        item.assetId,
        item.kind,
        item.role,
        item.label,
        item.storageKey,
        item.mime,
        item.durationSeconds,
        item.mode,
      ],
    );
  }
}

export async function loadRenderJobReferences(sql: SqlRunner, renderId: string): Promise<RenderJobReferenceSnapshot[]> {
  if (!(await studioReferencesSchemaReady(sql))) return [];
  const { rows } = await sql.query<{
    render_id: string;
    position: number;
    asset_id: string | null;
    kind: StudioRefKind;
    role: string;
    label: string;
    storage_key: string;
    mime: string;
    duration_seconds: number | string | null;
    mode: StudioRefMode;
  }>(
    `select render_id, position, asset_id, kind, role, label, storage_key, mime, duration_seconds, mode
       from render_job_references
      where render_id = $1
      order by position asc`,
    [renderId],
  );
  return rows.map((row) => ({
    renderId: row.render_id,
    position: Number(row.position),
    assetId: row.asset_id,
    kind: row.kind,
    role: row.role,
    label: row.label,
    storageKey: row.storage_key,
    mime: row.mime,
    durationSeconds: toNum(row.duration_seconds),
    mode: row.mode,
  }));
}

export type ResolvedTemplateFixedReferences =
  | { source: 'db'; items: PromptFixedReference[] }
  | { source: 'legacy'; urls: string[] };

export async function resolveTemplateFixedReferences(
  sql: SqlRunner,
  templateId: string,
  origin: string,
): Promise<ResolvedTemplateFixedReferences> {
  const items = await listPromptReferences(sql, templateId);
  if (items.length > 0) {
    return { source: 'db', items };
  }
  return { source: 'legacy', urls: fixedVideoReferenceUrls(templateId, origin) };
}
