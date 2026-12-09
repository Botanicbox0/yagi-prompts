import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { DEFAULT_LOCALE, isLocale, type Locale } from '@/lib/i18n/config';
import { aspectsForMedium, defaultAspect, resolveEngine } from '@/lib/images/engines';
import { loadPromptById, loadPromptBySlug, type PromptRow } from '@/lib/prompts/repo';
import {
  QC_VERDICTS,
  upsertTemplateQcReview,
  type QcVerdict,
} from '@/lib/prompts/qc-versions';
import { PARTNER_SLOT } from '@/lib/recipes/schema';
import {
  ALL_RENDER_SLOTS,
  type RenderSlot,
} from '@/lib/renders/cast-inputs';
import {
  hasInternalTestColumn,
  hasTemplateVersionColumn,
  type RenderProvider,
} from '@/lib/renders/repo';
import { newShareToken, shareExpiresAt } from '@/lib/renders/share';
import { RenderObjectNotFound, assertRenderKey, type RenderStore } from '@/lib/renders/store';
import { parseDirectorSpecInput } from '@/lib/template-director/schema';

/**
 * Server core for importing external / chat-executed QC test runs (480p Draft, 720p, 1080p, image)
 * into `render_jobs` (`is_internal_test = true`) + private R2/Supabase/local storage so every test
 * appears side-by-side with its inputs on `/admin/prompts/qc`, `/admin/prompts/[id]`, and
 * `/admin/prompts/[id]/inspect`.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const QC_IMPORT_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const QC_IMPORT_VIDEO_MIMES = new Set(['video/mp4', 'video/webm']);
export const QC_IMPORT_POSTER_MIMES = new Set(['image/jpeg']);
export const QC_IMPORT_PROVIDERS: ReadonlySet<string> = new Set<RenderProvider>([
  'sunra',
  'modelark',
  'kling',
  'google',
  'openai',
]);
export const QC_IMPORT_RESOLUTIONS = new Set(['480p', '720p', '1080p']);

export const QC_IMPORT_LIMITS = {
  inputImageBytes: 8 * 1024 * 1024,
  slotImageBytes: 8 * 1024 * 1024,
  outputImageBytes: 20 * 1024 * 1024,
  outputVideoBytes: 100 * 1024 * 1024,
  posterBytes: 2 * 1024 * 1024,
} as const;

export interface ExternalQcFileDescriptor {
  mime: string;
  bytes: number;
}

export interface ExternalQcSlotDescriptor {
  slot: RenderSlot;
  mime: string;
  bytes: number;
}

export interface PrepareExternalQcUploadInput {
  template: string;
  input: ExternalQcFileDescriptor;
  output: ExternalQcFileDescriptor;
  poster?: ExternalQcFileDescriptor | null;
  slots?: readonly ExternalQcSlotDescriptor[];
}

export interface PreparedExternalUploadTarget {
  key: string;
  mime: string;
  bytes: number;
  uploadUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
}

export type PrepareExternalQcOutcome =
  | {
      ok: true;
      jobId: string;
      templateId: string;
      templateSlug: string;
      templateVersion: number;
      input: PreparedExternalUploadTarget;
      output: PreparedExternalUploadTarget;
      poster: PreparedExternalUploadTarget | null;
      slots: Array<PreparedExternalUploadTarget & { slot: RenderSlot }>;
    }
  | { ok: false; code: 'not_found' | 'bad_request' | 'too_large' };

export interface FinalizeExternalQcSlot {
  slot: RenderSlot;
  key: string;
  mime: string;
}

export interface FinalizeExternalQcUploadInput {
  jobId: string;
  template: string;
  testerId: string;
  actorId?: string | null;
  inputKey: string;
  inputMime: string;
  outputKey: string;
  outputMime: string;
  posterKey?: string | null;
  slots?: readonly FinalizeExternalQcSlot[];
  resolution?: string | null;
  aspect?: string | null;
  locale?: string | null;
  provider?: string | null;
  providerTaskId?: string | null;
  costUsd?: number | null;
  promptNote?: string | null;
  verdict?: QcVerdict | null;
  note?: string | null;
  now?: Date;
}

export type FinalizeExternalQcOutcome =
  | {
      ok: true;
      id: string;
      alreadyExists: boolean;
      templateId: string;
      templateSlug: string;
      templateVersion: number;
    }
  | { ok: false; code: 'not_found' | 'bad_request' | 'missing_object' };

export interface RecordExternalQcFilesInput {
  template: string;
  testerId: string;
  actorId?: string | null;
  inputPath: string;
  outputPath: string;
  posterPath?: string | null;
  slots?: ReadonlyArray<{ slot: RenderSlot; path: string }>;
  resolution?: string | null;
  aspect?: string | null;
  locale?: string | null;
  provider?: string | null;
  providerTaskId?: string | null;
  costUsd?: number | null;
  promptNote?: string | null;
  verdict?: QcVerdict | null;
  note?: string | null;
  now?: Date;
}

export function qcImportExtForMime(mime: string): string | null {
  switch (mime) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'video/mp4':
      return 'mp4';
    case 'video/webm':
      return 'webm';
    default:
      return null;
  }
}

export function qcImportMimeFromPath(filePath: string): string | null {
  switch (extname(filePath).toLowerCase()) {
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.mp4':
      return 'video/mp4';
    case '.webm':
      return 'video/webm';
    default:
      return null;
  }
}

export function isRenderSlotName(value: unknown): value is RenderSlot {
  return typeof value === 'string' && (ALL_RENDER_SLOTS as readonly string[]).includes(value);
}

export function isExternalQcMimeAllowed(
  role: 'input' | 'output' | 'poster' | 'slot',
  mime: string,
): boolean {
  if (role === 'input' || role === 'slot') return QC_IMPORT_IMAGE_MIMES.has(mime);
  if (role === 'poster') return QC_IMPORT_POSTER_MIMES.has(mime);
  return QC_IMPORT_VIDEO_MIMES.has(mime) || QC_IMPORT_IMAGE_MIMES.has(mime);
}

export function maxExternalQcBytes(
  role: 'input' | 'output' | 'poster' | 'slot',
  mime: string,
): number {
  if (role === 'input') return QC_IMPORT_LIMITS.inputImageBytes;
  if (role === 'slot') return QC_IMPORT_LIMITS.slotImageBytes;
  if (role === 'poster') return QC_IMPORT_LIMITS.posterBytes;
  return mime.startsWith('video/')
    ? QC_IMPORT_LIMITS.outputVideoBytes
    : QC_IMPORT_LIMITS.outputImageBytes;
}

export async function findQcImportTemplate(
  sql: SqlRunner,
  templateRef: string,
): Promise<PromptRow | null> {
  const ref = templateRef.trim();
  if (!ref) return null;
  const row = UUID_RE.test(ref) ? await loadPromptById(sql, ref) : await loadPromptBySlug(sql, ref);
  if (!row || row.audience === 'brand' || row.deletedAt || row.purgedAt) return null;
  if (row.status !== 'pending' && row.status !== 'published' && row.status !== 'archived') {
    return null;
  }
  return row;
}

function localPutTarget(key: string, mime: string): string {
  return `/api/admin/prompts/qc/import?key=${encodeURIComponent(key)}&mime=${encodeURIComponent(mime)}`;
}

async function buildUploadTarget(
  store: RenderStore,
  key: string,
  mime: string,
  bytes: number,
): Promise<PreparedExternalUploadTarget> {
  assertRenderKey(key);
  const signed = (await store.signedUploadUrl?.(key, mime, bytes, 600)) ?? null;
  return {
    key,
    mime,
    bytes,
    uploadUrl: signed ?? localPutTarget(key, mime),
    method: 'PUT',
    headers: { 'Content-Type': mime },
  };
}

function validByteCount(bytes: number, maxBytes: number): 'ok' | 'bad_request' | 'too_large' {
  if (!Number.isFinite(bytes) || !Number.isInteger(bytes) || bytes <= 0) return 'bad_request';
  if (bytes > maxBytes) return 'too_large';
  return 'ok';
}

/**
 * Validates file descriptors and issues upload targets (`signedUploadUrl` in cloud, or
 * `/api/admin/prompts/qc/import` PUT on local store) before inserting any `render_jobs` row.
 */
export async function prepareExternalQcUpload(
  deps: { sql: SqlRunner; store: RenderStore },
  input: PrepareExternalQcUploadInput,
): Promise<PrepareExternalQcOutcome> {
  const template = await findQcImportTemplate(deps.sql, input.template);
  if (!template) return { ok: false, code: 'not_found' };

  if (
    !isExternalQcMimeAllowed('input', input.input.mime) ||
    !isExternalQcMimeAllowed('output', input.output.mime)
  ) {
    return { ok: false, code: 'bad_request' };
  }

  const inputSizeCheck = validByteCount(
    input.input.bytes,
    maxExternalQcBytes('input', input.input.mime),
  );
  if (inputSizeCheck !== 'ok') return { ok: false, code: inputSizeCheck };

  const outputSizeCheck = validByteCount(
    input.output.bytes,
    maxExternalQcBytes('output', input.output.mime),
  );
  if (outputSizeCheck !== 'ok') return { ok: false, code: outputSizeCheck };

  if (input.poster) {
    if (!isExternalQcMimeAllowed('poster', input.poster.mime)) {
      return { ok: false, code: 'bad_request' };
    }
    const posterSizeCheck = validByteCount(
      input.poster.bytes,
      maxExternalQcBytes('poster', input.poster.mime),
    );
    if (posterSizeCheck !== 'ok') return { ok: false, code: posterSizeCheck };
  }

  const seenSlots = new Set<RenderSlot>();
  for (const s of input.slots ?? []) {
    if (!isRenderSlotName(s.slot) || seenSlots.has(s.slot)) {
      return { ok: false, code: 'bad_request' };
    }
    seenSlots.add(s.slot);
    if (!isExternalQcMimeAllowed('slot', s.mime)) {
      return { ok: false, code: 'bad_request' };
    }
    const slotSizeCheck = validByteCount(s.bytes, maxExternalQcBytes('slot', s.mime));
    if (slotSizeCheck !== 'ok') return { ok: false, code: slotSizeCheck };
  }

  const jobId = randomUUID();
  const inputExt = qcImportExtForMime(input.input.mime);
  const outputExt = qcImportExtForMime(input.output.mime);
  if (!inputExt || !outputExt) return { ok: false, code: 'bad_request' };

  const inputKey = `${jobId}/input.${inputExt}`;
  const outputKey = `${jobId}/result.${outputExt}`;
  const posterKey = input.poster ? `${jobId}/poster.jpg` : null;

  const [inputTarget, outputTarget, posterTarget, slotTargets] = await Promise.all([
    buildUploadTarget(deps.store, inputKey, input.input.mime, input.input.bytes),
    buildUploadTarget(deps.store, outputKey, input.output.mime, input.output.bytes),
    posterKey && input.poster
      ? buildUploadTarget(deps.store, posterKey, input.poster.mime, input.poster.bytes)
      : Promise.resolve(null),
    Promise.all(
      (input.slots ?? []).map(async (item) => {
        const ext = qcImportExtForMime(item.mime);
        if (!ext) throw new Error(`unexpected slot mime ${item.mime}`);
        const target = await buildUploadTarget(
          deps.store,
          `${jobId}/slot_${item.slot}.${ext}`,
          item.mime,
          item.bytes,
        );
        return { ...target, slot: item.slot };
      }),
    ),
  ]);

  return {
    ok: true,
    jobId,
    templateId: template.id,
    templateSlug: template.slug,
    templateVersion: template.versionNumber ?? 1,
    input: inputTarget,
    output: outputTarget,
    poster: posterTarget,
    slots: slotTargets,
  };
}

async function checkStoredObjectSize(store: RenderStore, key: string): Promise<number | null> {
  try {
    assertRenderKey(key);
  } catch {
    return null;
  }
  try {
    if (store.head) {
      const info = await store.head(key);
      if (!info) return null;
      if (info.bytes > 0) return info.bytes;
    }
    const bytes = await store.read(key);
    return bytes.byteLength > 0 ? bytes.byteLength : null;
  } catch (error) {
    if (error instanceof RenderObjectNotFound) return null;
    throw error;
  }
}

function keyMatchesPrefix(jobId: string, key: string, expectedStemRegex: RegExp): boolean {
  try {
    assertRenderKey(key);
  } catch {
    return false;
  }
  if (!key.startsWith(`${jobId}/`)) return false;
  const rel = key.slice(jobId.length + 1);
  return expectedStemRegex.test(rel);
}

async function findExistingByTaskId(
  sql: SqlRunner,
  providerTaskId: string | null | undefined,
): Promise<{ id: string } | null> {
  const clean = providerTaskId?.trim();
  if (!clean) return null;
  const { rows } = await sql.query<{ id: string }>(
    `select id
       from render_jobs
      where coalesce((to_jsonb(render_jobs.*)->>'is_internal_test')::boolean, false) = true
        and provider_task_id = $1
      limit 1`,
    [clean],
  );
  return rows[0] ?? null;
}

/**
 * Verifies uploaded objects in `store`, inserts the succeeded `render_jobs` row (`is_internal_test = true`,
 * stamped with current `template_version`) + `render_slot_inputs`, and optionally saves an initial QC verdict.
 */
export async function finalizeExternalQcUpload(
  deps: { sql: SqlRunner; store: RenderStore },
  input: FinalizeExternalQcUploadInput,
): Promise<FinalizeExternalQcOutcome> {
  if (!UUID_RE.test(input.jobId) || !UUID_RE.test(input.testerId)) {
    return { ok: false, code: 'bad_request' };
  }
  const template = await findQcImportTemplate(deps.sql, input.template);
  if (!template) return { ok: false, code: 'not_found' };

  const taskClean = input.providerTaskId?.trim() || null;
  if (taskClean) {
    const existing = await findExistingByTaskId(deps.sql, taskClean);
    if (existing) {
      return {
        ok: true,
        id: existing.id,
        alreadyExists: true,
        templateId: template.id,
        templateSlug: template.slug,
        templateVersion: template.versionNumber ?? 1,
      };
    }
  }

  if (
    !isExternalQcMimeAllowed('input', input.inputMime) ||
    !isExternalQcMimeAllowed('output', input.outputMime) ||
    !keyMatchesPrefix(input.jobId, input.inputKey, /^input\.(jpg|jpeg|png|webp)$/i) ||
    !keyMatchesPrefix(input.jobId, input.outputKey, /^result\.(mp4|webm|jpg|jpeg|png|webp)$/i)
  ) {
    return { ok: false, code: 'bad_request' };
  }

  const posterKey = input.posterKey?.trim() || null;
  if (posterKey && !keyMatchesPrefix(input.jobId, posterKey, /^poster\.jpg$/i)) {
    return { ok: false, code: 'bad_request' };
  }

  const seenSlots = new Set<RenderSlot>();
  for (const s of input.slots ?? []) {
    if (
      !isRenderSlotName(s.slot) ||
      seenSlots.has(s.slot) ||
      !isExternalQcMimeAllowed('slot', s.mime) ||
      !keyMatchesPrefix(input.jobId, s.key, new RegExp(`^slot_${s.slot}\\.(jpg|jpeg|png|webp)$`, 'i'))
    ) {
      return { ok: false, code: 'bad_request' };
    }
    seenSlots.add(s.slot);
  }

  if (input.verdict && !(QC_VERDICTS as readonly string[]).includes(input.verdict)) {
    return { ok: false, code: 'bad_request' };
  }

  const outputIsVideo = input.outputMime.startsWith('video/');
  const medium = outputIsVideo ? ('video' as const) : ('image' as const);

  let resolution: string | null = null;
  if (medium === 'video') {
    const reqRes = input.resolution?.trim() || '480p';
    if (!QC_IMPORT_RESOLUTIONS.has(reqRes)) {
      return { ok: false, code: 'bad_request' };
    }
    resolution = reqRes;
  }

  const validAspects = aspectsForMedium(medium) as readonly string[];
  const requestedAspect = input.aspect?.trim();
  const aspect =
    requestedAspect && validAspects.includes(requestedAspect)
      ? requestedAspect
      : template.aspectDefault && validAspects.includes(template.aspectDefault)
        ? template.aspectDefault
        : defaultAspect(medium);

  const locale: Locale = isLocale(input.locale ?? '') ? (input.locale as Locale) : DEFAULT_LOCALE;
  const rawProvider = input.provider?.trim();
  const provider: RenderProvider =
    rawProvider && QC_IMPORT_PROVIDERS.has(rawProvider)
      ? (rawProvider as RenderProvider)
      : 'sunra';

  const costUsd =
    typeof input.costUsd === 'number' && Number.isFinite(input.costUsd) && input.costUsd >= 0
      ? Math.round(input.costUsd * 10000) / 10000
      : null;
  const costSource = costUsd !== null ? 'provider_usage' : null;

  const directorSpec =
    input.promptNote && input.promptNote.trim().length > 0
      ? parseDirectorSpecInput({
          userMessage: input.promptNote.trim().slice(0, 1000),
          audioMode: 'ambient',
        })
      : null;

  const [inputBytes, outputBytes, posterBytes, slotChecks] = await Promise.all([
    checkStoredObjectSize(deps.store, input.inputKey),
    checkStoredObjectSize(deps.store, input.outputKey),
    posterKey ? checkStoredObjectSize(deps.store, posterKey) : Promise.resolve(0),
    Promise.all(
      (input.slots ?? []).map(async (item) => ({
        ...item,
        bytes: await checkStoredObjectSize(deps.store, item.key),
      })),
    ),
  ]);

  if (
    inputBytes === null ||
    outputBytes === null ||
    (posterKey !== null && posterBytes === null) ||
    slotChecks.some((s) => s.bytes === null)
  ) {
    return { ok: false, code: 'missing_object' };
  }

  if (
    inputBytes > maxExternalQcBytes('input', input.inputMime) ||
    outputBytes > maxExternalQcBytes('output', input.outputMime) ||
    (posterKey && (posterBytes ?? 0) > maxExternalQcBytes('poster', 'image/jpeg')) ||
    slotChecks.some((s) => (s.bytes ?? 0) > maxExternalQcBytes('slot', s.mime))
  ) {
    return { ok: false, code: 'bad_request' };
  }

  const now = input.now ?? new Date();
  const expiresAt = shareExpiresAt(now);
  const slotExpiresAt = new Date(now.getTime() + 7 * 86_400_000);
  const shareToken = newShareToken();
  const engine = resolveEngine(template.engine, template.medium);
  const templateVersion = template.versionNumber ?? 1;

  const [withInternalTest, withTemplateVersion] = await Promise.all([
    hasInternalTestColumn(deps.sql),
    hasTemplateVersionColumn(deps.sql),
  ]);

  await deps.sql.transaction(async (tx) => {
    const baseCols = [
      'id',
      'user_id',
      'template_id',
      'template_slug',
      'medium',
      'engine',
      'aspect',
      'resolution',
      'locale',
      'status',
      'input_key',
      'input_mime',
      'result_key',
      'result_mime',
      'result_bytes',
      'poster_key',
      'provider',
      'provider_task_id',
      'cost_usd',
      'cost_source',
      'share_token',
      'share_expires_at',
      'notify_status',
      'started_at',
      'finished_at',
      'director_spec',
    ];
    const baseVals: unknown[] = [
      input.jobId,
      input.testerId,
      template.id,
      template.slug,
      medium,
      engine,
      aspect,
      resolution,
      locale,
      'succeeded',
      input.inputKey,
      input.inputMime,
      input.outputKey,
      input.outputMime,
      outputBytes,
      posterKey,
      provider,
      taskClean,
      costUsd,
      costSource,
      shareToken,
      expiresAt,
      'skipped',
      now,
      now,
      directorSpec ? JSON.stringify(directorSpec) : null,
    ];
    if (withInternalTest) {
      baseCols.push('is_internal_test');
      baseVals.push(true);
    }
    if (withTemplateVersion) {
      baseCols.push('template_version');
      baseVals.push(templateVersion);
    }

    const placeholders = baseVals.map((val, i) => {
      const idx = `$${i + 1}`;
      if (baseCols[i] === 'director_spec') return `${idx}::jsonb`;
      return idx;
    });

    await tx.query(
      `insert into render_jobs (${baseCols.join(', ')}) values (${placeholders.join(', ')})`,
      baseVals,
    );

    if (slotChecks.length > 0) {
      for (const s of slotChecks) {
        await tx.query(
          `insert into render_slot_inputs (
             render_id, slot, user_id, template_id, storage_key, mime, partner_consent_at, created_at, expires_at
           )
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           on conflict (render_id, slot) do update set
             storage_key = excluded.storage_key,
             mime = excluded.mime,
             partner_consent_at = excluded.partner_consent_at,
             created_at = excluded.created_at,
             expires_at = excluded.expires_at,
             deleted_at = null`,
          [
            input.jobId,
            s.slot,
            input.testerId,
            template.id,
            s.key,
            s.mime,
            s.slot === PARTNER_SLOT ? now : null,
            now,
            slotExpiresAt,
          ],
        );
      }
    }
  });

  if (input.verdict) {
    await upsertTemplateQcReview(deps.sql, {
      renderId: input.jobId,
      verdict: input.verdict,
      note: input.note ?? '',
      reviewerId: input.actorId ?? input.testerId,
    });
  }

  return {
    ok: true,
    id: input.jobId,
    alreadyExists: false,
    templateId: template.id,
    templateSlug: template.slug,
    templateVersion,
  };
}

/**
 * CLI/backfill helper: reads local files from disk, uploads them directly to `store`, and records
 * the succeeded external QC test row (idempotent when `providerTaskId` matches an existing run).
 */
export async function recordExternalQcRunFromFiles(
  deps: { sql: SqlRunner; store: RenderStore },
  args: RecordExternalQcFilesInput,
): Promise<FinalizeExternalQcOutcome | { ok: false; code: 'too_large' }> {
  const template = await findQcImportTemplate(deps.sql, args.template);
  if (!template) return { ok: false, code: 'not_found' };

  const taskClean = args.providerTaskId?.trim() || null;
  if (taskClean) {
    const existing = await findExistingByTaskId(deps.sql, taskClean);
    if (existing) {
      return {
        ok: true,
        id: existing.id,
        alreadyExists: true,
        templateId: template.id,
        templateSlug: template.slug,
        templateVersion: template.versionNumber ?? 1,
      };
    }
  }

  const inputMime = qcImportMimeFromPath(args.inputPath);
  const outputMime = qcImportMimeFromPath(args.outputPath);
  const posterMime = args.posterPath ? qcImportMimeFromPath(args.posterPath) : null;
  if (
    !inputMime ||
    !outputMime ||
    !isExternalQcMimeAllowed('input', inputMime) ||
    !isExternalQcMimeAllowed('output', outputMime) ||
    (args.posterPath && (!posterMime || !isExternalQcMimeAllowed('poster', posterMime)))
  ) {
    return { ok: false, code: 'bad_request' };
  }

  const [inputBytes, outputBytes, posterBytes] = await Promise.all([
    readFile(args.inputPath).then((b) => new Uint8Array(b)),
    readFile(args.outputPath).then((b) => new Uint8Array(b)),
    args.posterPath ? readFile(args.posterPath).then((b) => new Uint8Array(b)) : Promise.resolve(null),
  ]);

  if (
    inputBytes.byteLength > maxExternalQcBytes('input', inputMime) ||
    outputBytes.byteLength > maxExternalQcBytes('output', outputMime) ||
    (posterBytes && posterBytes.byteLength > maxExternalQcBytes('poster', 'image/jpeg'))
  ) {
    return { ok: false, code: 'too_large' };
  }

  const slotsData: Array<{ slot: RenderSlot; mime: string; bytes: Uint8Array }> = [];
  for (const s of args.slots ?? []) {
    const mime = qcImportMimeFromPath(s.path);
    if (!mime || !isExternalQcMimeAllowed('slot', mime)) {
      return { ok: false, code: 'bad_request' };
    }
    const bytes = new Uint8Array(await readFile(s.path));
    if (bytes.byteLength > maxExternalQcBytes('slot', mime)) {
      return { ok: false, code: 'too_large' };
    }
    slotsData.push({ slot: s.slot, mime, bytes });
  }

  const prepared = await prepareExternalQcUpload(deps, {
    template: template.slug,
    input: { mime: inputMime, bytes: inputBytes.byteLength },
    output: { mime: outputMime, bytes: outputBytes.byteLength },
    ...(posterBytes ? { poster: { mime: 'image/jpeg', bytes: posterBytes.byteLength } } : {}),
    slots: slotsData.map((s) => ({ slot: s.slot, mime: s.mime, bytes: s.bytes.byteLength })),
  });
  if (!prepared.ok) return prepared;

  await deps.store.put(prepared.input.key, inputBytes, inputMime);
  await deps.store.put(prepared.output.key, outputBytes, outputMime);
  if (prepared.poster && posterBytes) {
    await deps.store.put(prepared.poster.key, posterBytes, 'image/jpeg');
  }
  for (let i = 0; i < prepared.slots.length; i += 1) {
    await deps.store.put(prepared.slots[i]!.key, slotsData[i]!.bytes, slotsData[i]!.mime);
  }

  return finalizeExternalQcUpload(deps, {
    jobId: prepared.jobId,
    template: template.slug,
    testerId: args.testerId,
    actorId: args.actorId ?? args.testerId,
    inputKey: prepared.input.key,
    inputMime,
    outputKey: prepared.output.key,
    outputMime,
    posterKey: prepared.poster?.key ?? null,
    slots: prepared.slots.map((s) => ({ slot: s.slot, key: s.key, mime: s.mime })),
    resolution: args.resolution,
    aspect: args.aspect,
    locale: args.locale,
    provider: args.provider,
    providerTaskId: taskClean,
    costUsd: args.costUsd,
    promptNote: args.promptNote,
    verdict: args.verdict,
    note: args.note,
    now: args.now,
  });
}
