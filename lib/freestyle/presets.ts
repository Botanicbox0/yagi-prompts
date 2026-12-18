import 'server-only';
import { randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { oncePerDatabase } from '@/lib/db/schema-ready';
import type { SqlRunner } from '@/lib/db/sql-runner';
import type { StudioMediaStore } from '@/lib/brand-studio/media-store';
import { promptCharLimit } from '@/lib/engines/prompt-limits';
import {
  DEFAULT_FREESTYLE_SETTINGS,
  FREESTYLE_ASPECTS,
  FREESTYLE_ASSET_KINDS,
  FREESTYLE_ASSET_ROLES,
  FREESTYLE_LIMITS,
  FreestyleSourceContextSchema,
  type FreestyleAspect,
  type FreestyleAssetKind,
  type FreestyleAssetRole,
  type FreestyleImageResolution,
  type FreestyleSessionSettings,
  type FreestyleSessionView,
  type FreestyleSourceContext,
  type FreestyleVideoResolution,
  type PublicStudioPresetSlotView,
  type PublicStudioPresetView,
} from './contracts';
import { readFashionMaskFromAnalysis } from './fashion-mask';
import { createFreestyleMediaStore } from './media';
import {
  FREESTYLE_IMAGE_MODEL_IDS,
  FREESTYLE_VIDEO_MODEL_ID,
  FREESTYLE_VIDEO_MODEL_IDS,
  freestyleModelLabel,
  type FreestyleImageModelId,
  type FreestyleVideoModelId,
} from './models';
import {
  createFreestyleSession,
  freestyleTablesReady,
  loadFreestyleSession,
  type FreestyleDeps,
} from './runner';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PRESET_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PRESET_SLUG_MAX = 120;

const PersonPlaceholderSlotSchema = z.object({
  slotIndex: z.number().int().min(1).max(20),
  role: z.literal('person'),
  kind: z.literal('image'),
  placeholder: z.literal(true),
  required: z.literal(true).default(true),
  label: z.string().trim().min(1).max(60).default('@image1'),
}).strict();

const NonPersonRoleSchema = z.enum(
  FREESTYLE_ASSET_ROLES.filter((r): r is Exclude<FreestyleAssetRole, 'person'> => r !== 'person') as [
    Exclude<FreestyleAssetRole, 'person'>,
    ...Exclude<FreestyleAssetRole, 'person'>[],
  ],
);

const PreloadedAssetSlotSchema = z.object({
  slotIndex: z.number().int().min(2).max(20),
  role: NonPersonRoleSchema,
  kind: z.enum(FREESTYLE_ASSET_KINDS),
  placeholder: z.literal(false).optional(),
  filename: z.string().trim().min(1).max(120),
  mime: z.string().trim().min(3).max(120),
  sizeBytes: z.number().int().min(1),
  storageKey: z.string().trim().min(4).max(240),
  durationSeconds: z.number().positive().max(120).nullable().optional(),
  label: z.string().trim().min(1).max(60),
}).strict();

export const StudioPresetSlotSchema = z.union([PersonPlaceholderSlotSchema, PreloadedAssetSlotSchema]);
export type StudioPresetSlot = z.infer<typeof StudioPresetSlotSchema>;

export const CreateFreestylePresetRequestSchema = z.object({
  slug: z.string().trim().toLowerCase().regex(PRESET_SLUG_RE).max(PRESET_SLUG_MAX).optional(),
  sessionId: z.string().uuid().optional(),
  postId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(2).max(160),
  summary: z.string().trim().max(400).nullable().optional(),
  medium: z.enum(['image', 'video']),
  modelId: z.string().trim().min(1).max(60),
  aspect: z.enum(FREESTYLE_ASPECTS),
  durationSeconds: z.number().int().min(2).max(45).nullable().optional(),
  defaultResolution: z.enum(['480p', '720p', '1080p', '1K', '2K']).optional(),
  promptTemplate: z.string().trim().min(4).max(20_000),
  includePersonSlot: z.boolean().default(true),
  previewPosterUrl: z.string().trim().max(400).nullable().optional(),
  previewVideoUrl: z.string().trim().max(400).nullable().optional(),
  rightsAgreed: z.literal(true),
  status: z.enum(['draft', 'published']).default('published'),
});
export type CreateFreestylePresetRequest = z.infer<typeof CreateFreestylePresetRequestSchema>;

interface PresetRow {
  id: string;
  slug: string;
  author_id: string;
  post_id: string | null;
  title: string;
  summary: string | null;
  medium: 'image' | 'video';
  model_id: string;
  aspect: FreestyleAspect;
  duration_seconds: number | null;
  default_resolution: FreestyleVideoResolution | FreestyleImageResolution;
  prompt_template: string;
  slots: unknown;
  preview_poster_url: string | null;
  preview_video_url: string | null;
  rights_agreed_at: Date | string | null;
  status: 'draft' | 'published' | 'hidden';
  created_at: Date | string;
  updated_at: Date | string;
}

interface SessionAssetSnapshotRow {
  id: string;
  kind: FreestyleAssetKind;
  role: FreestyleAssetRole;
  filename: string;
  mime: string;
  size_bytes: number;
  storage_key: string;
  duration_seconds: string | number | null;
  analysis: unknown;
}

export const presetsTableReady = oncePerDatabase(async (sql: SqlRunner): Promise<boolean> => {
  try {
    const { rows } = await sql.query<{ ready: boolean }>(
      "select to_regclass('public.freestyle_studio_presets') is not null as ready",
    );
    return rows[0]?.ready === true;
  } catch {
    return false;
  }
});

export function parsePresetSlots(raw: unknown): StudioPresetSlot[] {
  if (!Array.isArray(raw)) return [];
  const out: StudioPresetSlot[] = [];
  for (const item of raw) {
    const parsed = StudioPresetSlotSchema.safeParse(item);
    if (parsed.success) {
      out.push(parsed.data);
    }
  }
  return out.sort((a, b) => a.slotIndex - b.slotIndex);
}

function presetMediaUrl(slug: string, slotIndex: number, storageKey: string, media?: StudioMediaStore): string {
  if (media) {
    const resolved = media.url(storageKey);
    if (/^https?:\/\//i.test(resolved)) return resolved;
  }
  return `/api/freestyle/presets/${encodeURIComponent(slug)}/media/${slotIndex}`;
}

function toPublicPresetView(row: PresetRow, media?: StudioMediaStore): PublicStudioPresetView {
  const parsedSlots = parsePresetSlots(row.slots);
  const publicSlots: PublicStudioPresetSlotView[] = parsedSlots.map((slot) => {
    if (slot.role === 'person') {
      return {
        slotIndex: slot.slotIndex,
        role: 'person',
        kind: 'image',
        placeholder: true,
        required: true,
        label: slot.label,
      };
    }
    return {
      slotIndex: slot.slotIndex,
      role: slot.role,
      kind: slot.kind,
      placeholder: false,
      filename: slot.filename,
      mime: slot.mime,
      durationSeconds: slot.durationSeconds ?? null,
      label: slot.label,
      url: presetMediaUrl(row.slug, slot.slotIndex, slot.storageKey, media),
    };
  });

  // Guard 6: video presets ALWAYS default to 480p Draft to prevent accidental 1080p credit burn.
  const safeResolution: FreestyleVideoResolution | FreestyleImageResolution =
    row.medium === 'video' ? '480p' : row.default_resolution === '1K' ? '1K' : '2K';

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    medium: row.medium,
    modelId: row.model_id,
    modelLabel: freestyleModelLabel(row.model_id),
    aspect: row.aspect,
    durationSeconds: row.medium === 'video' ? (row.duration_seconds ?? 10) : null,
    defaultResolution: safeResolution,
    promptTemplate: row.prompt_template,
    slots: publicSlots,
    requiresPersonSlot: publicSlots.some((s) => s.role === 'person' && s.placeholder === true),
    previewPosterUrl: row.preview_poster_url,
    previewVideoUrl: row.preview_video_url,
    postId: row.post_id,
    status: row.status,
  };
}

function slugifyPresetTitle(title: string): string {
  const ascii = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return ascii || `preset-${randomBytes(4).toString('hex')}`;
}

async function allocatePresetSlug(sql: SqlRunner, requested?: string, title?: string): Promise<string> {
  const base = (requested && PRESET_SLUG_RE.test(requested) ? requested : slugifyPresetTitle(title ?? 'preset')).slice(
    0,
    PRESET_SLUG_MAX,
  );
  const existing = await sql.query<{ slug: string }>(
    'select slug from freestyle_studio_presets where slug like $1',
    [`${base}%`],
  );
  const used = new Set(existing.rows.map((r) => r.slug));
  if (!used.has(base)) return base;
  for (let n = 2; n < 100; n += 1) {
    const suffix = `-${n}`;
    const candidate = `${base.slice(0, PRESET_SLUG_MAX - suffix.length)}${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
  return `preset-${randomBytes(6).toString('hex')}`;
}

function isFreestyleVideoModelId(value: string): value is FreestyleVideoModelId {
  return (FREESTYLE_VIDEO_MODEL_IDS as readonly string[]).includes(value);
}

function isFreestyleImageModelId(value: string): value is FreestyleImageModelId {
  return (FREESTYLE_IMAGE_MODEL_IDS as readonly string[]).includes(value);
}

/**
 * Guard 2 & Guard 3:
 * - Strips 100% of `role === 'person'` storage_keys (emits `@image1` placeholder slot only).
 * - For `role === 'outfit'`, permits ONLY `'masked'` (copies `maskedStorageKey`) or `'clean_garment'`.
 * - Snapshots non-person assets under fresh immutable keys so session deletion / 7-day GC never breaks presets.
 */
export async function createFreestylePreset(
  deps: FreestyleDeps,
  userId: string,
  rawInput: unknown,
): Promise<
  | { ok: true; preset: PublicStudioPresetView }
  | {
      ok: false;
      code:
        | 'invalid'
        | 'not_found'
        | 'rights_required'
        | 'prompt_too_long'
        | 'outfit_mask_required'
        | 'unavailable';
      maxChars?: number;
    }
> {
  if (!UUID_RE.test(userId)) return { ok: false, code: 'not_found' };
  if (!(await presetsTableReady(deps.sql))) return { ok: false, code: 'unavailable' };

  const parsed = CreateFreestylePresetRequestSchema.safeParse(rawInput);
  if (!parsed.success) {
    const rightsIssue = parsed.error.issues.some((i) => i.path.includes('rightsAgreed'));
    return { ok: false, code: rightsIssue ? 'rights_required' : 'invalid' };
  }
  const input = parsed.data;

  const maxChars = input.medium === 'video' ? promptCharLimit(input.modelId) : 20_000;
  if (input.promptTemplate.length > maxChars) {
    return { ok: false, code: 'prompt_too_long', maxChars };
  }

  const media = deps.media ?? createFreestyleMediaStore(deps.env ?? process.env);
  const slots: StudioPresetSlot[] = [];

  if (input.sessionId) {
    const sessionCheck = await deps.sql.query<{ id: string }>(
      'select id from freestyle_sessions where id = $1 and user_id = $2',
      [input.sessionId, userId],
    );
    if (sessionCheck.rows.length === 0) return { ok: false, code: 'not_found' };

    const assetsRes = await deps.sql.query<SessionAssetSnapshotRow>(
      `select id, kind, role, filename, mime, size_bytes, storage_key, duration_seconds, analysis
         from freestyle_assets
        where session_id = $1 and user_id = $2
        order by coalesce(slot_index, 999) asc, created_at asc`,
      [input.sessionId, userId],
    );

    const hasPersonInSession = assetsRes.rows.some((a) => a.role === 'person');
    if (input.includePersonSlot || hasPersonInSession) {
      slots.push({
        slotIndex: 1,
        role: 'person',
        kind: 'image',
        placeholder: true,
        required: true,
        label: '@image1',
      });
    }

    let nextImageSlot = 2;
    let nextVideoIdx = 1;
    let nextAudioIdx = 1;
    let nextOtherSlot = 10;

    for (const asset of assetsRes.rows) {
      // Guard 2: NEVER store or copy creator face bytes into a preset.
      if (asset.role === 'person') continue;

      let sourceKey = asset.storage_key;
      let sourceMime = asset.mime;

      if (asset.kind === 'image' && asset.role === 'outfit') {
        const mask = readFashionMaskFromAnalysis(asset.analysis);
        if (mask?.status === 'masked' && mask.maskedStorageKey) {
          sourceKey = mask.maskedStorageKey;
          sourceMime = 'image/png';
        } else if (mask?.status !== 'clean_garment') {
          return { ok: false, code: 'outfit_mask_required' };
        }
      }

      // Guard 3: Snapshot bytes under an independent key so session GC/delete never breaks preset.
      let snapshotKey: string;
      let snapshotSize = asset.size_bytes;
      try {
        const bytes = await media.read(sourceKey);
        const putRes = await media.put(bytes, sourceMime);
        snapshotKey = putRes.key;
        snapshotSize = bytes.byteLength;
      } catch {
        return { ok: false, code: 'unavailable' };
      }

      const slotIndex = asset.kind === 'image' ? nextImageSlot++ : nextOtherSlot++;
      const label =
        asset.kind === 'image'
          ? `@image${slotIndex}`
          : asset.kind === 'video'
            ? `@video${nextVideoIdx++}`
            : asset.kind === 'audio'
              ? `@audio${nextAudioIdx++}`
              : asset.filename;

      slots.push({
        slotIndex,
        role: asset.role,
        kind: asset.kind,
        placeholder: false,
        filename: asset.filename,
        mime: sourceMime,
        sizeBytes: snapshotSize,
        storageKey: snapshotKey,
        durationSeconds: asset.duration_seconds !== null ? Number(asset.duration_seconds) : null,
        label,
      });
    }
  } else if (input.includePersonSlot) {
    slots.push({
      slotIndex: 1,
      role: 'person',
      kind: 'image',
      placeholder: true,
      required: true,
      label: '@image1',
    });
  }

  const id = randomUUID();
  const slug = await allocatePresetSlug(deps.sql, input.slug, input.title);
  const now = deps.now?.() ?? new Date();
  const defaultResolution: FreestyleVideoResolution | FreestyleImageResolution =
    input.medium === 'video' ? '480p' : input.defaultResolution === '1K' ? '1K' : '2K';

  const { rows } = await deps.sql.query<PresetRow>(
    `insert into freestyle_studio_presets(
       id, slug, author_id, post_id, title, summary, medium, model_id, aspect,
       duration_seconds, default_resolution, prompt_template, slots,
       preview_poster_url, preview_video_url, rights_agreed_at, status, created_at, updated_at
     ) values(
       $1, $2, $3, $4, $5, $6, $7, $8, $9,
       $10, $11, $12, $13::jsonb,
       $14, $15, $16, $17, $16, $16
     )
     returning *`,
    [
      id,
      slug,
      userId,
      input.postId ?? null,
      input.title,
      input.summary ?? null,
      input.medium,
      input.modelId,
      input.aspect,
      input.medium === 'video' ? (input.durationSeconds ?? 10) : null,
      defaultResolution,
      input.promptTemplate,
      JSON.stringify(slots),
      input.previewPosterUrl ?? null,
      input.previewVideoUrl ?? null,
      now,
      input.status,
    ],
  );

  return { ok: true, preset: toPublicPresetView(rows[0]!, media) };
}

async function loadPresetRow(
  sql: SqlRunner,
  slugOrId: string,
  viewerUserId?: string | null,
): Promise<PresetRow | null> {
  const clean = slugOrId.trim().toLowerCase();
  if (!clean || clean.length > PRESET_SLUG_MAX) return null;
  if (!(await presetsTableReady(sql))) return null;

  const byUuid = UUID_RE.test(clean);
  if (!byUuid && !PRESET_SLUG_RE.test(clean)) return null;

  const { rows } = await sql.query<PresetRow>(
    byUuid
      ? `select * from freestyle_studio_presets where id = $1::uuid and rights_agreed_at is not null limit 1`
      : `select * from freestyle_studio_presets where slug = $1 and rights_agreed_at is not null limit 1`,
    [clean],
  );
  const row = rows[0];
  if (!row) return null;
  // Guard 4: Explicit opt-in published presets only (or author preview of own draft).
  if (row.status === 'published') return row;
  if (row.status === 'draft' && viewerUserId && row.author_id === viewerUserId) return row;
  return null;
}

export async function loadPublicFreestylePreset(
  sql: SqlRunner,
  slugOrId: string,
  viewerUserId?: string | null,
  media?: StudioMediaStore,
): Promise<PublicStudioPresetView | null> {
  const row = await loadPresetRow(sql, slugOrId, viewerUserId);
  if (!row) return null;
  return toPublicPresetView(row, media);
}

export async function loadPublicFreestylePresetsBySlugs(
  sql: SqlRunner,
  slugs: readonly string[],
  media?: StudioMediaStore,
): Promise<Map<string, PublicStudioPresetView>> {
  const map = new Map<string, PublicStudioPresetView>();
  const clean = [...new Set(slugs.map((s) => s.trim().toLowerCase()).filter((s) => PRESET_SLUG_RE.test(s)))];
  if (clean.length === 0 || !(await presetsTableReady(sql))) return map;
  const { rows } = await sql.query<PresetRow>(
    `select *
       from freestyle_studio_presets
      where slug = any($1::text[])
        and status = 'published'
        and rights_agreed_at is not null`,
    [clean],
  );
  for (const row of rows) {
    map.set(row.slug, toPublicPresetView(row, media));
  }
  return map;
}

export async function listMakerFreestylePresets(
  sql: SqlRunner,
  userId: string,
  media?: StudioMediaStore,
): Promise<PublicStudioPresetView[]> {
  if (!UUID_RE.test(userId) || !(await presetsTableReady(sql))) return [];
  const { rows } = await sql.query<PresetRow>(
    `select *
       from freestyle_studio_presets
      where author_id = $1
        and status <> 'hidden'
      order by updated_at desc, created_at desc
      limit 40`,
    [userId],
  );
  return rows.map((row) => toPublicPresetView(row, media));
}

export async function loadPublicPresetSlotMedia(
  sql: SqlRunner,
  slugOrId: string,
  slotIndex: number,
  viewerUserId?: string | null,
): Promise<{ storageKey: string; mime: string; filename: string } | null> {
  if (!Number.isInteger(slotIndex) || slotIndex < 2 || slotIndex > 20) return null;
  const row = await loadPresetRow(sql, slugOrId, viewerUserId);
  if (!row) return null;
  const slots = parsePresetSlots(row.slots);
  const target = slots.find((s) => s.slotIndex === slotIndex && s.role !== 'person');
  if (!target || target.role === 'person') return null;
  return {
    storageKey: target.storageKey,
    mime: target.mime,
    filename: target.filename,
  };
}

/**
 * Guard 1 + Guard 5 + Guard 6:
 * Lazily materializes a real `freestyle_sessions` row + preloaded non-person `freestyle_assets`
 * (`slot_index = 2, 3...`) ONLY on the user's first mutating action (face upload, saved selfie attach,
 * or generate), keeping video resolution defaulted to `480p` and leaving `slot_index = 1` reserved
 * for the user's `@image1` face upload.
 */
export async function materializeSessionFromPreset(
  deps: FreestyleDeps,
  userId: string,
  input: {
    presetSlugOrId: string;
    locale?: 'ko' | 'en';
    sourceContext?: FreestyleSourceContext | null;
  },
): Promise<
  | { ok: true; session: FreestyleSessionView; preset: PublicStudioPresetView }
  | { ok: false; code: 'not_found' | 'limit_reached' | 'unavailable' }
> {
  if (!UUID_RE.test(userId)) return { ok: false, code: 'not_found' };
  if (!(await freestyleTablesReady(deps.sql))) return { ok: false, code: 'unavailable' };

  const row = await loadPresetRow(deps.sql, input.presetSlugOrId, userId);
  if (!row) return { ok: false, code: 'not_found' };

  const media = deps.media ?? createFreestyleMediaStore(deps.env ?? process.env);
  const presetView = toPublicPresetView(row, media);
  const locale = input.locale === 'en' ? 'en' : 'ko';

  let resolvedSourceContext: FreestyleSourceContext | null = null;
  if (input.sourceContext) {
    const parsedSource = FreestyleSourceContextSchema.safeParse(input.sourceContext);
    if (parsedSource.success) {
      resolvedSourceContext = parsedSource.data;
    }
  }
  if (!resolvedSourceContext) {
    let linkedDetailHref: string | null = null;
    let linkedAuthorHandle: string | null = null;
    if (row.post_id) {
      const postInfo = await deps.sql
        .query<{ handle: string; slug: string }>(
          `select pc.handle, cp.slug
             from creator_posts cp
             join platform_creators pc on pc.user_id = cp.user_id
            where cp.id = $1::uuid
            limit 1`,
          [row.post_id],
        )
        .then((res) => res.rows[0] ?? null)
        .catch(() => null);
      if (postInfo) {
        linkedAuthorHandle = postInfo.handle;
        linkedDetailHref = `/${locale}/makers/${encodeURIComponent(postInfo.handle)}/blog/${encodeURIComponent(postInfo.slug)}`;
      }
    }
    const nonPersonThumbs = presetView.slots
      .filter((s): s is Extract<PublicStudioPresetSlotView, { placeholder: false }> => !s.placeholder && s.kind === 'image')
      .map((s) => s.url)
      .slice(0, 3);
    resolvedSourceContext = {
      id: `preset:${row.slug}`,
      source: linkedDetailHref ? 'blog' : 'preset',
      title: row.title,
      authorHandle: linkedAuthorHandle,
      detailHref: linkedDetailHref,
      medium: row.medium,
      aspect: row.aspect,
      previewUrl: presetView.previewVideoUrl ?? presetView.previewPosterUrl ?? nonPersonThumbs[0] ?? null,
      previewKind: presetView.previewVideoUrl ? 'video' : 'image',
      posterUrl: presetView.previewPosterUrl ?? nonPersonThumbs[0] ?? null,
      referenceThumbs: nonPersonThumbs,
      presetSlug: row.slug,
      modelLabel: presetView.modelLabel,
      durationSeconds: presetView.durationSeconds,
    };
  }

  const settings: Partial<FreestyleSessionSettings> = {
    ...DEFAULT_FREESTYLE_SETTINGS,
    medium: row.medium,
    aspect: row.aspect,
    durationSeconds: row.medium === 'video' ? (row.duration_seconds ?? 10) : DEFAULT_FREESTYLE_SETTINGS.durationSeconds,
    // Guard 6: always default video presets to 480p draft!
    videoResolution: '480p',
    videoModelMode: row.medium === 'video' ? 'manual' : 'auto',
    selectedVideoModel:
      row.medium === 'video' && isFreestyleVideoModelId(row.model_id)
        ? row.model_id
        : FREESTYLE_VIDEO_MODEL_ID,
    imageModelMode: row.medium === 'image' ? 'manual' : 'auto',
    selectedImageModel:
      row.medium === 'image' && isFreestyleImageModelId(row.model_id)
        ? row.model_id
        : DEFAULT_FREESTYLE_SETTINGS.selectedImageModel,
    imageResolution: row.medium === 'image' && row.default_resolution === '1K' ? '1K' : '2K',
    sourceContext: resolvedSourceContext,
  };

  const created = await createFreestyleSession(
    deps.sql,
    userId,
    {
      locale,
      title: row.title.slice(0, 120),
      settings,
    },
    media,
  );
  if (!created) return { ok: false, code: 'limit_reached' };

  const now = deps.now?.() ?? new Date();
  const expiresAt = new Date(now.getTime() + FREESTYLE_LIMITS.draftExpiryDays * 86_400_000);
  const slots = parsePresetSlots(row.slots);

  for (const slot of slots) {
    if (slot.role === 'person') continue;
    const analysis =
      slot.role === 'outfit'
        ? {
            fashionMask: {
              status: 'clean_garment',
              cropTopPercent: 30,
              maskedStorageKey: null,
              confirmedAt: now.toISOString(),
            },
          }
        : null;
    await deps.sql.query(
      `insert into freestyle_assets(
         id, session_id, user_id, slot_index, kind, role, filename, mime, size_bytes,
         storage_key, duration_seconds, rights_confirmed_at, analysis, expires_at, created_at
       ) values($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14, $12)`,
      [
        randomUUID(),
        created.id,
        userId,
        slot.slotIndex,
        slot.kind,
        slot.role,
        slot.filename,
        slot.mime,
        slot.sizeBytes,
        slot.storageKey,
        slot.durationSeconds ?? null,
        now,
        analysis ? JSON.stringify(analysis) : null,
        expiresAt,
      ],
    );
  }

  const hydrated = await loadFreestyleSession(deps, userId, created.id);
  if (!hydrated) return { ok: false, code: 'unavailable' };
  return { ok: true, session: hydrated, preset: presetView };
}
