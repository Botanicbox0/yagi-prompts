import { createHash, randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { revalidatePrompts } from '@/lib/cache';
import { publicContentUrl } from '@/lib/content/asset-url';
import type { Viewer } from '@/lib/auth/identity';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { promptLengthRefusal } from '@/lib/prompts/prompt-length';
import { publishPromptMedia, promptStagingKey, publishedKeyFor, sha256Hex } from '@/lib/prompts/media';
import {
  AUTO_CLOSE_CONFIDENCE_THRESHOLD,
  TEMPLATE_BLAMED_RENDER_ERROR_CODES,
  markPromptQcNeedsHuman,
  markPromptQcPassed,
  shouldAutoClosePublishedTemplate,
  tryAutoClosePublishedPrompt,
} from '@/lib/prompts/qc-gate';
import {
  notifyTemplatesAutoQcSlack,
  type TemplatesAutoQcSlackStage,
} from '@/lib/prompts/qc-slack';
import { notifyMakerOfQcAutoClose } from '@/lib/prompts/qc-close-notify';
import type { QcVerdict } from '@/lib/prompts/qc-types';
import { upsertTemplateQcReview } from '@/lib/prompts/qc-versions';
import {
  approvePrompt,
  loadPromptById,
  loadPromptLook,
  updatePromptMedia,
  type PromptRow,
} from '@/lib/prompts/repo';
import { parsePromptMedia, type PromptSource, type TemplateMedium } from '@/lib/prompts/schemas';
import type { CustomTextInputValues, TemplateTextInputSpec } from '@/lib/prompts/text-inputs';
import { recipeSchemaReady } from '@/lib/recipes/repo';
import { parseRecipe } from '@/lib/recipes/schema';
import { checkTemplatePriceFloor } from '@/lib/twings/auto-price';
import { defaultAspect } from '@/lib/images/engines';
import { is1080pOnlyTemplate } from '@/lib/twings/resolution';
import { STAGING_BUCKET, type StorageDriver } from '@/lib/storage';
import { extensionFor, type RenderStore } from '@/lib/renders/store';
import { loadRenderJob } from '@/lib/renders/repo';
import { createRenderJob } from '@/lib/renders/service';
import type { PartnerPhotoCheck } from '@/lib/renders/partner-rules';
import { listPromptReferences, studioReferencesSchemaReady } from '@/lib/renders/studio-references';
import { totalReferenceVideoSeconds } from '@/lib/renders/studio-reference-contract';

/**
 * Automated 720p template QC pipeline (`0241`/`0242`):
 *  - Manages standard frontal subject portraits per `look` ('female' | 'male').
 *  - Enqueues real 720p (or 1080p-only / image) staff QC renders on `@yagiworkshop.xyz` accounts
 *    when templates are created/revised or triggered from `/admin/prompts/qc`.
 *  - Advances completed/failed renders in `/api/renders/tick` and leases finished renders to the
 *    local `gemini-4-hydrogen-high` visual QC worker with fail-closed lease recovery.
 *  - Promotes approved runs (`>= 0.85` confidence + `allowPublicExample`) to consumer-facing
 *    `template_public_examples`, optionally auto-publishes pending drafts when enabled, and posts
 *    sanitized verdict alerts to Slack `#templates-qc` (`C0CR4QG48G3`).
 */

export const AUTO_QC_CONFIDENCE_THRESHOLD = AUTO_CLOSE_CONFIDENCE_THRESHOLD;
export const AUTO_QC_MAX_ATTEMPTS = 3;
const LEASE_MINUTES = 15;
const SUBJECT_MAX_SIDE = 2048;
const THUMB_MAX_SIDE = 320;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type QcSubjectLook = 'female' | 'male';
export type QcAutoJobStatus =
  | 'queued'
  | 'rendering'
  | 'awaiting_ai_review'
  | 'ai_reviewing'
  | 'passed'
  | 'needs_human'
  | 'failed'
  | 'cancelled';

export type QcAutoTriggerSource =
  | 'prompt_create'
  | 'prompt_revise'
  | 'maker_submit'
  | 'admin_manual';

export interface QcSubjectRecord {
  id: string;
  slug: string;
  label: string;
  labelKo: string;
  look: QcSubjectLook;
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  bytes: number;
  sha256: string;
  isDefault: boolean;
  allowPublicExample: boolean;
  active: boolean;
  hasPublicThumb: boolean;
}

export interface AutoQcJobBadge {
  autoJobId: string;
  renderId: string | null;
  promptId: string;
  versionNumber: number;
  status: QcAutoJobStatus;
  triggerSource: QcAutoTriggerSource;
  targetResolution: string;
  subjectSlug: string | null;
  subjectLabelKo: string | null;
  subjectAllowPublicExample: boolean;
  subjectThumbUrl: string | null;
  aiModel: string | null;
  aiVerdict: QcVerdict | null;
  aiConfidence: number | null;
  aiSummary: string;
  publishedByAutoQc: boolean;
  createdAt: string;
  completedAt: string | null;
}

export interface AutoQcPipelineSummary {
  schemaReady: boolean;
  counts: {
    rendering: number;
    awaitingAiReview: number;
    aiReviewing: number;
    needsHuman: number;
    passed: number;
    failed: number;
  };
  subjects: QcSubjectRecord[];
  byRenderId: Map<string, AutoQcJobBadge>;
  latestByPromptId: Map<string, AutoQcJobBadge>;
  visibleExampleByRenderId: Map<string, boolean>;
  completedSubjectSlugsByPromptVersion: Record<string, string[]>;
}

export interface ClaimedAutoQcJob {
  autoJobId: string;
  leaseToken: string;
  attempts: number;
  promptId: string;
  slug: string;
  title: string;
  titleKo: string | null;
  source: PromptSource;
  status: PromptRow['status'];
  medium: TemplateMedium;
  cast: PromptRow['cast'];
  look: 'any' | 'female' | 'male';
  engine: string | null;
  aspectDefault: string | null;
  runtimeSeconds: number | null;
  versionNumber: number;
  targetResolution: string;
  promptText: string;
  renderId: string;
  subjectId: string | null;
  subjectSlug: string | null;
  subjectLabel: string | null;
  subjectLabelKo: string | null;
  hasSubjectMedia: boolean;
  hasResultMedia: boolean;
  resultMime: string | null;
  hasPosterMedia: boolean;
  hasTemplateVideo: boolean;
  hasTemplatePoster: boolean;
  autoPublishOnPass: boolean;
}

export interface WorkerMediaObject {
  bytes: Uint8Array;
  mime: string;
  filename: string;
}

export function templateAutoQcEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.TEMPLATE_AUTO_QC_ENABLED === 'on';
}

export function templateAutoQcAutoPublishEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.TEMPLATE_AUTO_QC_AUTO_PUBLISH === 'on';
}

export async function templateAutoQcSchemaReady(sql: SqlRunner): Promise<boolean> {
  const { rows } = await sql.query<{ ready: boolean }>(
    `select (
       to_regclass('public.template_qc_subjects') is not null
       and to_regclass('public.template_qc_auto_jobs') is not null
       and to_regclass('public.template_public_examples') is not null
     ) as ready`,
  );
  return rows[0]?.ready === true;
}

function iso(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return v.toISOString();
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? String(v) : d.toISOString();
}

async function cleanSubjectImage(
  bytes: Uint8Array,
): Promise<{ bytes: Uint8Array; mime: 'image/jpeg' | 'image/png' }> {
  const image = sharp(bytes, { limitInputPixels: 40_000_000, failOn: 'warning' });
  const meta = await image.metadata();
  if (!['png', 'jpeg', 'webp'].includes(meta.format ?? '') || (meta.pages ?? 1) > 1 || !meta.width || !meta.height) {
    throw new Error('bad_subject_image');
  }
  const resized = image
    .rotate()
    .resize({ width: SUBJECT_MAX_SIDE, height: SUBJECT_MAX_SIDE, fit: 'inside', withoutEnlargement: true });
  const keepPng = meta.format === 'png' && Boolean(meta.hasAlpha);
  const out = keepPng ? await resized.png().toBuffer() : await resized.jpeg({ quality: 92 }).toBuffer();
  return {
    bytes: new Uint8Array(out),
    mime: keepPng ? 'image/png' : 'image/jpeg',
  };
}

async function publishPublicMediaBytes(
  storage: StorageDriver,
  promptIdForStaging: string,
  bytes: Uint8Array,
  mime: string,
): Promise<string> {
  const ext = extensionFor(mime);
  const sha = sha256Hex(bytes);
  const stagingKey = promptStagingKey(promptIdForStaging, ext);
  const toKey = publishedKeyFor(sha, stagingKey);
  await storage.putStaging(stagingKey, bytes, mime);
  await storage.copy({ fromKey: stagingKey, toBucket: 'public-content', toKey });
  await storage.releaseStaging?.(stagingKey).catch(() => {});
  return toKey;
}

export async function upsertQcSubject(
  sql: SqlRunner,
  store: RenderStore,
  storage: StorageDriver | null,
  input: {
    slug: string;
    label: string;
    labelKo: string;
    look: QcSubjectLook;
    bytes: Uint8Array;
    isDefault?: boolean;
    allowPublicExample?: boolean;
    active?: boolean;
  },
): Promise<{ ok: true; subject: QcSubjectRecord } | { ok: false; code: 'not_available_yet' | 'bad_image' }> {
  if (!(await templateAutoQcSchemaReady(sql))) {
    return { ok: false, code: 'not_available_yet' };
  }
  let cleaned: { bytes: Uint8Array; mime: 'image/jpeg' | 'image/png' };
  try {
    cleaned = await cleanSubjectImage(input.bytes);
  } catch {
    return { ok: false, code: 'bad_image' };
  }

  const sha = createHash('sha256').update(cleaned.bytes).digest('hex');
  const ext = cleaned.mime === 'image/png' ? 'png' : 'jpg';
  const slugHash = createHash('sha256').update(`qc-subject:${input.slug}`).digest('hex');
  const folderUuid = `${slugHash.slice(0, 8)}-${slugHash.slice(8, 12)}-4${slugHash.slice(13, 16)}-8${slugHash.slice(17, 20)}-${slugHash.slice(20, 32)}`;
  const storageKey = `${folderUuid}/qcs_${input.slug.slice(0, 40)}.${ext}`;
  await store.put(storageKey, cleaned.bytes, cleaned.mime);

  const allowPublicExample = input.allowPublicExample !== false;
  let publicThumbKey: string | null = null;
  if (allowPublicExample && storage) {
    const thumbBytes = await sharp(cleaned.bytes)
      .resize({ width: THUMB_MAX_SIDE, height: THUMB_MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
    publicThumbKey = await publishPublicMediaBytes(
      storage,
      `qc-subject-${input.slug}`,
      new Uint8Array(thumbBytes),
      'image/webp',
    );
  }

  const isDefault = input.isDefault === true;
  const active = input.active !== false;

  const row = await sql.transaction(async (tx) => {
    if (isDefault && active) {
      await tx.query(
        `update template_qc_subjects
            set is_default = false, updated_at = now()
          where look = $1 and slug <> $2 and is_default = true`,
        [input.look, input.slug],
      );
    }
    const { rows } = await tx.query<{
      id: string;
      slug: string;
      label: string;
      label_ko: string;
      look: QcSubjectLook;
      mime: 'image/jpeg' | 'image/png' | 'image/webp';
      bytes: number;
      sha256: string;
      is_default: boolean;
      allow_public_example: boolean;
      active: boolean;
      public_thumb_key: string | null;
    }>(
      `insert into template_qc_subjects (
         slug, label, label_ko, look, storage_key, public_thumb_key,
         mime, bytes, sha256, is_default, allow_public_example, active
       )
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       on conflict (slug) do update set
         label = excluded.label,
         label_ko = excluded.label_ko,
         look = excluded.look,
         storage_key = excluded.storage_key,
         public_thumb_key = excluded.public_thumb_key,
         mime = excluded.mime,
         bytes = excluded.bytes,
         sha256 = excluded.sha256,
         is_default = excluded.is_default,
         allow_public_example = excluded.allow_public_example,
         active = excluded.active,
         updated_at = now()
       returning id, slug, label, label_ko, look, mime, bytes, sha256,
                 is_default, allow_public_example, active, public_thumb_key`,
      [
        input.slug,
        input.label.trim().slice(0, 80),
        input.labelKo.trim().slice(0, 80),
        input.look,
        storageKey,
        publicThumbKey,
        cleaned.mime,
        cleaned.bytes.byteLength,
        sha,
        isDefault,
        allowPublicExample,
        active,
      ],
    );
    return rows[0]!;
  });

  return {
    ok: true,
    subject: {
      id: row.id,
      slug: row.slug,
      label: row.label,
      labelKo: row.label_ko,
      look: row.look,
      mime: row.mime,
      bytes: row.bytes,
      sha256: row.sha256,
      isDefault: row.is_default,
      allowPublicExample: row.allow_public_example,
      active: row.active,
      hasPublicThumb: Boolean(row.public_thumb_key),
    },
  };
}

export async function listActiveQcSubjects(sql: SqlRunner): Promise<QcSubjectRecord[]> {
  if (!(await templateAutoQcSchemaReady(sql))) return [];
  const { rows } = await sql.query<{
    id: string;
    slug: string;
    label: string;
    label_ko: string;
    look: QcSubjectLook;
    mime: 'image/jpeg' | 'image/png' | 'image/webp';
    bytes: number;
    sha256: string;
    is_default: boolean;
    allow_public_example: boolean;
    active: boolean;
    public_thumb_key: string | null;
  }>(
    `select id, slug, label, label_ko, look, mime, bytes, sha256,
            is_default, allow_public_example, active, public_thumb_key
       from template_qc_subjects
      where active = true
      order by look asc, is_default desc, created_at asc`,
  );
  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    label: row.label,
    labelKo: row.label_ko,
    look: row.look,
    mime: row.mime,
    bytes: row.bytes,
    sha256: row.sha256,
    isDefault: row.is_default,
    allowPublicExample: row.allow_public_example,
    active: row.active,
    hasPublicThumb: Boolean(row.public_thumb_key),
  }));
}

interface InternalSubjectRow {
  id: string;
  slug: string;
  label: string;
  label_ko: string;
  look: QcSubjectLook;
  storage_key: string;
  public_thumb_key: string | null;
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  allow_public_example: boolean;
}

export async function selectQcSubjectForLook(
  sql: SqlRunner,
  look: 'any' | 'female' | 'male' | null | undefined,
  preferredSlug?: string | null,
): Promise<InternalSubjectRow | null> {
  if (!(await templateAutoQcSchemaReady(sql))) return null;
  const slug = preferredSlug?.trim();
  if (slug) {
    const { rows } = await sql.query<InternalSubjectRow>(
      `select id, slug, label, label_ko, look, storage_key, public_thumb_key, mime, allow_public_example
         from template_qc_subjects
        where slug = $1 and active = true
        limit 1`,
      [slug],
    );
    if (rows[0]) return rows[0];
  }

  const targetLook: QcSubjectLook = look === 'male' ? 'male' : 'female';
  const { rows } = await sql.query<InternalSubjectRow>(
    `select id, slug, label, label_ko, look, storage_key, public_thumb_key, mime, allow_public_example
       from template_qc_subjects
      where active = true
      order by (look = $1) desc, is_default desc, created_at asc
      limit 1`,
    [targetLook],
  );
  return rows[0] ?? null;
}

async function resolveInternalAdminViewer(sql: SqlRunner, caller?: Viewer | null): Promise<Viewer | null> {
  if (caller?.isAdmin && caller.userId && caller.email?.toLowerCase().endsWith('@yagiworkshop.xyz')) {
    return caller;
  }
  const { rows } = await sql.query<{ id: string; email: string | null; locale: string | null }>(
    `select id, email, coalesce(nullif(btrim(locale), ''), 'ko') as locale
       from profiles
      where is_admin = true
      order by (lower(coalesce(email, '')) like '%@yagiworkshop.xyz') desc, created_at asc
      limit 1`,
  );
  const row = rows[0];
  if (row) {
    return {
      tier: 'admin',
      userId: row.id,
      email: row.email,
      isAdmin: true,
      locale: row.locale === 'en' ? 'en' : 'ko',
    };
  }
  return caller?.isAdmin && caller.userId ? caller : null;
}

function buildFallbackTextInputs(specs: readonly TemplateTextInputSpec[] | undefined): CustomTextInputValues | undefined {
  if (!specs || specs.length === 0) return undefined;
  const values: CustomTextInputValues = {};
  for (const spec of specs) {
    if (!spec.required && !spec.defaultValue) continue;
    const raw =
      spec.defaultValue?.trim() ||
      spec.options?.[0]?.value ||
      (spec.pattern === 'latin_name' ? 'SOPHIA' : 'TWINGS');
    values[spec.key] = raw.slice(0, spec.maxLength);
  }
  return Object.keys(values).length > 0 ? values : undefined;
}

export async function enqueueAutoQcForPrompt(
  deps: {
    sql: SqlRunner;
    store: RenderStore;
    partnerCheck?: PartnerPhotoCheck;
  },
  args: {
    promptId: string;
    triggerSource: QcAutoTriggerSource;
    subjectSlug?: string | null;
    viewer?: Viewer | null;
    autoPublishOnPass?: boolean;
    env?: Record<string, string | undefined>;
    dailyCaps?: { globalCap: number; makerCap: number; ownerId: string | null };
  },
): Promise<
  | {
      ok: true;
      deduplicated: boolean;
      autoJobId: string;
      renderId: string;
      subjectSlug: string;
      targetResolution: string;
    }
  | {
      ok: false;
      reason:
        | 'schema_not_ready'
        | 'prompt_not_found'
        | 'unsupported_audience'
        | 'unsupported_cast'
        | 'missing_subject'
        | 'missing_partner_subject'
        | 'missing_staff_admin'
        | 'maker_daily_cap'
        | 'daily_cost_cap'
        | 'already_queued'
        | 'render_refused';
      detail?: string;
    }
> {
  if (!(await templateAutoQcSchemaReady(deps.sql))) {
    return { ok: false, reason: 'schema_not_ready' };
  }
  const prompt = await loadPromptById(deps.sql, args.promptId);
  if (!prompt || prompt.deletedAt || prompt.purgedAt) {
    return { ok: false, reason: 'prompt_not_found' };
  }
  if (prompt.audience === 'brand') {
    return { ok: false, reason: 'unsupported_audience' };
  }
  if (prompt.cast !== 'solo' && prompt.cast !== 'couple') {
    return { ok: false, reason: 'unsupported_cast' };
  }

  const versionNumber = prompt.versionNumber ?? 1;
  const look = (await loadPromptLook(deps.sql, prompt.id)) ?? prompt.look ?? 'any';
  const subject = await selectQcSubjectForLook(deps.sql, look, args.subjectSlug);
  if (!subject) {
    return { ok: false, reason: 'missing_subject' };
  }

  const staffViewer = await resolveInternalAdminViewer(deps.sql, args.viewer);
  if (!staffViewer) {
    return { ok: false, reason: 'missing_staff_admin' };
  }

  let primaryBytes: Uint8Array;
  try {
    primaryBytes = await deps.store.read(subject.storage_key);
  } catch {
    return { ok: false, reason: 'missing_subject', detail: 'subject_bytes_missing' };
  }

  let partnerSlot: { bytes: Uint8Array; mime: string } | undefined;
  if (prompt.cast === 'couple') {
    const partnerSubject = await selectQcSubjectForLook(
      deps.sql,
      subject.look === 'female' ? 'male' : 'female',
    );
    if (!partnerSubject) {
      return { ok: false, reason: 'missing_partner_subject' };
    }
    try {
      partnerSlot = {
        bytes: await deps.store.read(partnerSubject.storage_key),
        mime: partnerSubject.mime,
      };
    } catch {
      return { ok: false, reason: 'missing_partner_subject' };
    }
  }

  const resolutionArg =
    prompt.medium === 'image'
      ? null
      : is1080pOnlyTemplate({
            medium: 'video',
            engine: prompt.engine,
            runtimeSeconds: prompt.runtimeSeconds,
          })
        ? '1080p'
        : '720p';
  const targetResolution = resolutionArg ?? 'image';

  const env = args.env ?? process.env;
  const autoPublish =
    args.autoPublishOnPass !== undefined
      ? args.autoPublishOnPass
      : templateAutoQcAutoPublishEnabled(env);

  type Reservation =
    | { kind: 'reserved'; autoJobId: string }
    | { kind: 'existing'; autoJobId: string; renderId: string | null; targetResolution: string }
    | { kind: 'cap'; reason: 'daily_cost_cap' | 'maker_daily_cap' };

  const reservation = await deps.sql.transaction(async (tx): Promise<Reservation> => {
    await tx.query('select pg_advisory_xact_lock(7200245)');

    const existing = await tx.query<{ id: string; render_id: string | null; target_resolution: string }>(
      `select id, render_id, target_resolution
         from template_qc_auto_jobs
        where prompt_id = $1
          and version_number = $2
          and subject_id = $3
          and status in ('queued', 'rendering', 'awaiting_ai_review', 'ai_reviewing')
        order by created_at desc
        limit 1`,
      [prompt.id, versionNumber, subject.id],
    );
    if (existing.rows[0]) {
      return {
        kind: 'existing',
        autoJobId: existing.rows[0].id,
        renderId: existing.rows[0].render_id,
        targetResolution: existing.rows[0].target_resolution,
      };
    }

    if (args.dailyCaps) {
      const { rows: globalCapRows } = await tx.query<{ n: number }>(
        `select count(*)::int as n
           from template_qc_auto_jobs
          where created_at >= now() - interval '24 hours'
            and status <> 'cancelled'`,
      );
      if ((globalCapRows[0]?.n ?? 0) >= args.dailyCaps.globalCap) {
        return { kind: 'cap', reason: 'daily_cost_cap' };
      }

      if (args.dailyCaps.ownerId) {
        const { rows: makerCapRows } = await tx.query<{ n: number }>(
          `select count(*)::int as n
             from template_qc_auto_jobs j
             join prompt_items p on p.id = j.prompt_id
            where p.author_id = $1
              and j.created_at >= now() - interval '24 hours'
              and j.status <> 'cancelled'`,
          [args.dailyCaps.ownerId],
        );
        if ((makerCapRows[0]?.n ?? 0) >= args.dailyCaps.makerCap) {
          return { kind: 'cap', reason: 'maker_daily_cap' };
        }
      }
    }

    const inserted = await tx.query<{ id: string }>(
      `insert into template_qc_auto_jobs (
         prompt_id, version_number, subject_id, render_id, status,
         trigger_source, target_resolution, auto_publish_on_pass
       )
       values ($1, $2, $3, null, 'queued', $4, $5, $6)
       on conflict (prompt_id, version_number, subject_id)
         where status in ('queued', 'rendering', 'awaiting_ai_review', 'ai_reviewing')
         do nothing
       returning id`,
      [
        prompt.id,
        versionNumber,
        subject.id,
        args.triggerSource,
        targetResolution,
        autoPublish,
      ],
    );
    if (inserted.rows[0]?.id) {
      return { kind: 'reserved', autoJobId: inserted.rows[0].id };
    }

    const winner = await tx.query<{ id: string; render_id: string | null; target_resolution: string }>(
      `select id, render_id, target_resolution
         from template_qc_auto_jobs
        where prompt_id = $1
          and version_number = $2
          and subject_id = $3
          and status in ('queued', 'rendering', 'awaiting_ai_review', 'ai_reviewing')
        order by created_at desc
        limit 1`,
      [prompt.id, versionNumber, subject.id],
    );
    return {
      kind: 'existing',
      autoJobId: winner.rows[0]!.id,
      renderId: winner.rows[0]?.render_id ?? null,
      targetResolution: winner.rows[0]?.target_resolution ?? targetResolution,
    };
  });

  if (reservation.kind === 'cap') {
    return { ok: false, reason: reservation.reason };
  }
  if (reservation.kind === 'existing') {
    if (reservation.renderId) {
      return {
        ok: true,
        deduplicated: true,
        autoJobId: reservation.autoJobId,
        renderId: reservation.renderId,
        subjectSlug: subject.slug,
        targetResolution: reservation.targetResolution,
      };
    }
    return { ok: false, reason: 'already_queued' };
  }

  const autoJobId = reservation.autoJobId;
  let renderOutcome: Awaited<ReturnType<typeof createRenderJob>>;
  try {
    renderOutcome = await createRenderJob(
      {
        sql: deps.sql,
        store: deps.store,
        ...(deps.partnerCheck ? { partnerCheck: deps.partnerCheck } : {}),
      },
      staffViewer,
      {
        templateSlug: prompt.slug,
        aspect: prompt.aspectDefault ?? defaultAspect(prompt.medium),
        photo: { bytes: primaryBytes, mime: subject.mime },
        ...(partnerSlot ? { slots: { partner: partnerSlot }, partnerConsent: true } : {}),
        locale: 'ko',
        holdForIdentity: false,
        resolution: resolutionArg,
        customTextInputs: buildFallbackTextInputs(prompt.textInputs),
      },
    );
  } catch (error) {
    await deps.sql
      .query(`delete from template_qc_auto_jobs where id = $1 and status = 'queued' and render_id is null`, [autoJobId])
      .catch(() => {});
    throw error;
  }

  if (!renderOutcome.ok) {
    await deps.sql
      .query(`delete from template_qc_auto_jobs where id = $1 and status = 'queued' and render_id is null`, [autoJobId])
      .catch(() => {});
    return { ok: false, reason: 'render_refused', detail: renderOutcome.code };
  }

  await deps.sql.query(
    `update template_qc_auto_jobs
        set render_id = $2,
            status = 'rendering',
            updated_at = now()
      where id = $1`,
    [autoJobId, renderOutcome.id],
  );

  return {
    ok: true,
    deduplicated: false,
    autoJobId,
    renderId: renderOutcome.id,
    subjectSlug: subject.slug,
    targetResolution,
  };
}

export interface AutoQcTickReport {
  movedToReview: number;
  markedFailed: number;
  reclaimedLeases: number;
  escalatedToHuman: number;
  autoClosed: number;
}

export async function advanceTemplateAutoQcPass(
  sql: SqlRunner,
  options?: {
    env?: Record<string, string | undefined>;
    fetcher?: typeof fetch;
    revalidatePrompts?: () => void;
  },
): Promise<AutoQcTickReport> {
  const report: AutoQcTickReport = {
    movedToReview: 0,
    markedFailed: 0,
    reclaimedLeases: 0,
    escalatedToHuman: 0,
    autoClosed: 0,
  };
  if (!(await templateAutoQcSchemaReady(sql))) return report;

  await sql.query(
    `update template_qc_auto_jobs
        set status = 'cancelled',
            error_message = 'stale_queued_reservation',
            updated_at = now()
      where status = 'queued'
        and render_id is null
        and created_at < now() - interval '5 minutes'`,
  ).catch(() => {});

  const readyRows = await sql.query<{ id: string }>(
    `update template_qc_auto_jobs j
        set status = 'awaiting_ai_review', updated_at = now()
       from render_jobs r
      where j.render_id = r.id
        and j.status = 'rendering'
        and r.status = 'succeeded'
      returning j.id`,
  );
  report.movedToReview = readyRows.rows.length;

  const failedRows = await sql.query<{
    id: string;
    render_id: string;
    prompt_id: string;
    subject_id: string | null;
    version_number: number;
    attempts: number;
    target_resolution: string;
    error_code: string | null;
    error_message: string | null;
    slug: string;
    title: string | null;
    title_ko: string | null;
    source: PromptSource | null;
    medium: TemplateMedium | null;
  }>(
    `update template_qc_auto_jobs j
        set status = 'failed',
            ai_verdict = 'fail',
            ai_summary = left(coalesce(nullif(btrim(r.error_message), ''), r.error_code, 'render_failed'), 1000),
            error_message = coalesce(r.error_message, r.error_code, 'render_failed'),
            completed_at = now(),
            updated_at = now()
       from render_jobs r
       left join prompt_items p on p.id = r.template_id
      where j.render_id = r.id
        and j.status = 'rendering'
        and r.status = 'failed'
      returning j.id, j.render_id, j.prompt_id, j.subject_id, j.version_number, j.attempts, j.target_resolution,
                r.error_code, r.error_message, coalesce(p.slug, r.template_slug) as slug,
                p.title, p.title_ko, p.source, coalesce(p.medium, r.medium) as medium`,
  );
  report.markedFailed = failedRows.rows.length;

  const failedSubjectLabels = new Map<string, string>();
  const failedSubjectIds = [
    ...new Set(failedRows.rows.map((r) => r.subject_id).filter((id): id is string => Boolean(id))),
  ];
  if (failedSubjectIds.length > 0) {
    const { rows: subRows } = await sql.query<{ id: string; label_ko: string }>(
      `select id, label_ko from template_qc_subjects where id = any($1::uuid[])`,
      [failedSubjectIds],
    );
    for (const s of subRows) failedSubjectLabels.set(s.id, s.label_ko);
  }

  for (const row of failedRows.rows) {
    const errSummary = (row.error_message || row.error_code || '720p 자동 렌더 실패').slice(0, 1000);
    await upsertTemplateQcReview(sql, {
      renderId: row.render_id,
      verdict: 'fail',
      note: `720p 자동 렌더 실패: ${errSummary}`,
      reviewerId: null,
      authorType: 'ai',
      authorLabel: 'Auto QC Render Pipeline',
    }).catch(() => {});

    const blamedCodes = [...TEMPLATE_BLAMED_RENDER_ERROR_CODES];
    const { rows: blamedCountRows } =
      row.error_code && TEMPLATE_BLAMED_RENDER_ERROR_CODES.has(row.error_code)
        ? await sql.query<{ n: number }>(
            `select count(*)::int as n
               from template_qc_auto_jobs j
               join render_jobs r on r.id = j.render_id
              where j.prompt_id = $1
                and j.version_number = $2
                and j.status = 'failed'
                and r.error_code = any($3::text[])
                and j.subject_id is not distinct from $4`,
            [row.prompt_id, row.version_number, blamedCodes, row.subject_id],
          )
        : { rows: [{ n: 0 }] };
    const effectiveAttempts = blamedCountRows[0]?.n ?? 0;
    const decision = shouldAutoClosePublishedTemplate({
      verdict: null,
      confidence: null,
      renderErrorCode: row.error_code,
      attempts: effectiveAttempts,
    });

    let slackStage: TemplatesAutoQcSlackStage = 'render_failed';
    let slackSummary = errSummary;
    if (decision.close) {
      const closeRes = await tryAutoClosePublishedPrompt(
        { sql, revalidatePrompts: options?.revalidatePrompts, env: options?.env },
        {
          promptId: row.prompt_id,
          versionNumber: row.version_number,
          autoJobId: row.id,
          reason: errSummary,
          reasonCode: decision.reasonCode,
          confidence: null,
          aiModel: 'Auto QC Render Pipeline',
        },
      ).catch(() => ({ closed: false as const, reason: 'version_or_status_mismatch' as const }));
      if (closeRes.closed) {
        report.autoClosed += 1;
        slackStage = 'auto_closed';
        await notifyMakerOfQcAutoClose(
          { sql, env: options?.env },
          { promptId: row.prompt_id, slug: closeRes.slug, reasonCode: decision.reasonCode, autoJobId: row.id },
        ).catch(() => {});
      } else if (closeRes.reason === 'circuit_breaker_open') {
        slackStage = 'needs_human';
        slackSummary = `${errSummary} · 시간당 자동 닫기 한도 도달로 사람 검수 전환`.slice(0, 1000);
      } else if (closeRes.reason === 'human_reopened_version') {
        slackStage = 'render_failed';
      } else {
        await markPromptQcNeedsHuman(sql, row.prompt_id, row.version_number).catch(() => false);
      }
    } else {
      await markPromptQcNeedsHuman(sql, row.prompt_id, row.version_number).catch(() => false);
    }

    const notifyRes = await notifyTemplatesAutoQcSlack(
      {
        autoJobId: row.id,
        renderId: row.render_id,
        promptId: row.prompt_id,
        templateSlug: row.slug,
        templateTitle: row.title,
        templateTitleKo: row.title_ko,
        source: row.source === 'community' ? 'community' : 'yagi',
        medium: row.medium === 'image' ? 'image' : 'video',
        versionNumber: row.version_number,
        resolution: row.target_resolution,
        subjectLabelKo: row.subject_id ? (failedSubjectLabels.get(row.subject_id) ?? null) : null,
        stage: slackStage,
        confidence: null,
        aiModel: 'Auto QC Render Pipeline',
        summary: slackSummary,
      },
      options,
    ).catch(() => ({ status: 'failed' as const }));
    if (notifyRes.status === 'sent') {
      await sql.query(
        `update template_qc_auto_jobs set slack_notified_status = $2 where id = $1`,
        [row.id, slackStage],
      );
    }
  }

  // Reclaim expired worker leases.
  const reclaimed = await sql.query<{
    id: string;
    render_id: string | null;
    prompt_id: string;
    version_number: number;
    target_resolution: string;
    new_status: string;
  }>(
    `update template_qc_auto_jobs
        set status = case when attempts >= $1 then 'needs_human' else 'awaiting_ai_review' end,
            lease_token = null,
            lease_expires_at = null,
            ai_verdict = case when attempts >= $1 then 'hold' else ai_verdict end,
            ai_summary = case when attempts >= $1 then '로컬 Hydrogen AI 검수 타임아웃(재시도 한도 초과) · 사람 검수 필요' else ai_summary end,
            completed_at = case when attempts >= $1 then now() else null end,
            updated_at = now()
      where status = 'ai_reviewing'
        and lease_expires_at is not null
        and lease_expires_at < now()
      returning id, render_id, prompt_id, version_number, target_resolution, status as new_status`,
    [AUTO_QC_MAX_ATTEMPTS],
  );
  for (const r of reclaimed.rows) {
    if (r.new_status === 'needs_human') {
      report.escalatedToHuman += 1;
      await markPromptQcNeedsHuman(sql, r.prompt_id, r.version_number).catch(() => false);
      const p = await loadPromptById(sql, r.prompt_id);
      if (p) {
        await notifyTemplatesAutoQcSlack(
          {
            autoJobId: r.id,
            renderId: r.render_id,
            promptId: p.id,
            templateSlug: p.slug,
            templateTitle: p.title,
            templateTitleKo: p.titleKo,
            source: p.source,
            medium: p.medium,
            versionNumber: r.version_number,
            resolution: r.target_resolution,
            subjectLabelKo: null,
            stage: 'needs_human',
            confidence: null,
            aiModel: 'Hydrogen Reviewer',
            summary: '로컬 Hydrogen AI 검수 응답 지연으로 사람 검수가 필요합니다.',
          },
          options,
        ).catch(() => {});
      }
    } else {
      report.reclaimedLeases += 1;
    }
  }

  return report;
}

export async function claimNextAutoQcJob(
  sql: SqlRunner,
  workerModel?: string | null,
): Promise<ClaimedAutoQcJob | null> {
  if (!(await templateAutoQcSchemaReady(sql))) return null;

  return sql.transaction(async (tx) => {
    const { rows: candidates } = await tx.query<{ id: string }>(
      `select j.id
         from template_qc_auto_jobs j
         join render_jobs r on r.id = j.render_id
        where j.status = 'awaiting_ai_review'
          and r.status = 'succeeded'
          and j.attempts < $1
        order by j.created_at asc
        limit 1
        for update of j skip locked`,
      [AUTO_QC_MAX_ATTEMPTS],
    );
    const targetId = candidates[0]?.id;
    if (!targetId) return null;

    const leaseToken = randomBytes(16).toString('hex');
    const { rows: claimed } = await tx.query<{
      auto_job_id: string;
      lease_token: string;
      attempts: number;
      prompt_id: string;
      slug: string;
      title: string;
      title_ko: string | null;
      source: PromptSource;
      status: PromptRow['status'];
      medium: TemplateMedium;
      cast_kind: string | null;
      look: string | null;
      engine: string | null;
      aspect_default: string | null;
      runtime_seconds: number | null;
      version_number: number;
      target_resolution: string;
      prompt_text: string;
      media: unknown;
      render_id: string;
      result_key: string | null;
      result_mime: string | null;
      poster_key: string | null;
      subject_id: string | null;
      auto_publish_on_pass: boolean;
    }>(
      `update template_qc_auto_jobs j
          set status = 'ai_reviewing',
              lease_token = $2,
              lease_expires_at = now() + ($3 || ' minutes')::interval,
              attempts = j.attempts + 1,
              ai_model = coalesce(nullif($4, ''), j.ai_model),
              updated_at = now()
         from prompt_items p, render_jobs r
        where j.id = $1
          and p.id = j.prompt_id
          and r.id = j.render_id
        returning j.id as auto_job_id,
                  j.lease_token,
                  j.attempts,
                  p.id as prompt_id,
                  p.slug,
                  p.title,
                  p.title_ko,
                  p.source,
                  p.status,
                  p.medium,
                  coalesce(to_jsonb(p.*)->>'cast_kind', 'solo') as cast_kind,
                  coalesce(to_jsonb(p.*)->>'look', 'any') as look,
                  p.engine,
                  p.aspect_default,
                  p.runtime_seconds,
                  j.version_number,
                  j.target_resolution,
                  p.prompt_text,
                  p.media,
                  r.id as render_id,
                  r.result_key,
                  r.result_mime,
                  to_jsonb(r.*)->>'poster_key' as poster_key,
                  j.subject_id,
                  j.auto_publish_on_pass`,
      [targetId, leaseToken, String(LEASE_MINUTES), workerModel?.trim() || 'gemini-4-hydrogen-high'],
    );
    const row = claimed[0];
    if (!row) return null;

    let subject: {
      slug: string;
      label: string;
      label_ko: string;
      storage_key: string;
    } | null = null;
    if (row.subject_id) {
      const { rows: subRows } = await tx.query<{
        slug: string;
        label: string;
        label_ko: string;
        storage_key: string;
      }>(`select slug, label, label_ko, storage_key from template_qc_subjects where id = $1`, [
        row.subject_id,
      ]);
      subject = subRows[0] ?? null;
    }

    const media = parsePromptMedia(row.media);
    return {
      autoJobId: row.auto_job_id,
      leaseToken: row.lease_token,
      attempts: Number(row.attempts) || 1,
      promptId: row.prompt_id,
      slug: row.slug,
      title: row.title,
      titleKo: row.title_ko,
      source: row.source === 'community' ? 'community' : 'yagi',
      status: row.status,
      medium: row.medium,
      cast: row.cast_kind === 'couple' ? 'couple' : row.cast_kind === 'pet' ? 'pet' : 'solo',
      look: row.look === 'female' ? 'female' : row.look === 'male' ? 'male' : 'any',
      engine: row.engine,
      aspectDefault: row.aspect_default,
      runtimeSeconds: row.runtime_seconds,
      versionNumber: Number(row.version_number) || 1,
      targetResolution: row.target_resolution,
      promptText: row.prompt_text,
      renderId: row.render_id,
      subjectId: row.subject_id,
      subjectSlug: subject?.slug ?? null,
      subjectLabel: subject?.label ?? null,
      subjectLabelKo: subject?.label_ko ?? null,
      hasSubjectMedia: Boolean(subject?.storage_key),
      hasResultMedia: Boolean(row.result_key && row.result_mime),
      resultMime: row.result_mime,
      hasPosterMedia: Boolean(row.poster_key),
      hasTemplateVideo: Boolean(media.video),
      hasTemplatePoster: Boolean(media.poster),
      autoPublishOnPass: row.auto_publish_on_pass === true,
    };
  });
}

async function tryAutoPublishPendingPrompt(
  deps: { sql: SqlRunner; storage: StorageDriver; revalidatePrompts?: () => void },
  args: { promptId: string; autoJobId: string; aiModel: string },
): Promise<{ published: boolean; skippedReason?: string }> {
  const row = await loadPromptById(deps.sql, args.promptId);
  if (!row || row.deletedAt || row.purgedAt || row.audience === 'brand') {
    return { published: false, skippedReason: 'not_eligible' };
  }
  if (row.status === 'published') return { published: false, skippedReason: 'already_published' };
  if (row.status !== 'pending') return { published: false, skippedReason: `status_${row.status}` };

  const staged = parsePromptMedia(row.media);
  if (!staged.poster) {
    return { published: false, skippedReason: 'poster_missing' };
  }

  const recipeReady = await recipeSchemaReady(deps.sql);
  const { rows: recipeRows } = await deps.sql.query<{ recipe: unknown }>(
    `select to_jsonb(p.*)->'recipe' as recipe from prompt_items p where id = $1`,
    [row.id],
  );
  const rawRecipe = recipeRows[0]?.recipe ?? null;
  const lenSrc = {
    promptText: row.promptText,
    recipe: rawRecipe,
    recipeReady,
    medium: row.medium,
    engine: row.engine,
    runtimeSeconds: row.runtimeSeconds,
    cast: row.cast,
  };
  if (promptLengthRefusal('promptText', lenSrc) !== null) {
    return { published: false, skippedReason: 'prompt_length' };
  }
  if (row.priceKrw > 0 || row.price1080Krw > 0) {
    const parsedRecipe = recipeReady && rawRecipe ? parseRecipe(rawRecipe, { studio: true }) : null;
    const recipe = parsedRecipe?.ok ? parsedRecipe.recipe : null;
    const refSeconds =
      recipe || !(await studioReferencesSchemaReady(deps.sql))
        ? 0
        : totalReferenceVideoSeconds(await listPromptReferences(deps.sql, row.id));
    const floorCheck = checkTemplatePriceFloor(row, {
      medium: row.medium,
      engine: row.engine,
      runtimeSeconds: row.runtimeSeconds,
      aspectDefault: row.aspectDefault,
      referenceVideoSeconds: refSeconds,
      recipe,
    });
    if (!floorCheck.ok) {
      return { published: false, skippedReason: 'price_floor' };
    }
  }

  const { media } = await publishPromptMedia(deps.storage, staged);
  await updatePromptMedia(deps.sql, row.id, Object.keys(media).length === 0 ? null : media);
  const moved = await approvePrompt(deps.sql, {
    id: row.id,
    slug: row.slug,
    authorHandle: row.authorHandle ?? null,
    useCase: row.useCase.length > 0 ? row.useCase : ['lifestyle'],
    featured: row.featured,
  });
  if (!moved) {
    return { published: false, skippedReason: 'approve_conflict' };
  }
  await markPromptQcPassed(deps.sql, row.id, row.versionNumber ?? 1).catch(() => false);

  const auditReg = (await deps.sql.query<{ t: string | null }>("select to_regclass('public.platform_audit')::text as t")).rows[0];
  if (auditReg?.t) {
    await deps.sql.query(
      `insert into platform_audit (actor_id, entity_id, action, reason, details)
       values (null, $1, 'prompt.autoQcPublish', 'auto_qc_high_confidence_pass', $2::jsonb)`,
      [row.id, JSON.stringify({ autoJobId: args.autoJobId, aiModel: args.aiModel, slug: row.slug })],
    ).catch(() => {});
  }
  deps.revalidatePrompts?.();
  return { published: true };
}

export async function promoteQcRunToPublicExample(
  deps: {
    sql: SqlRunner;
    store: RenderStore;
    storage: StorageDriver;
    revalidatePrompts?: () => void;
  },
  args: {
    promptId: string;
    renderId: string;
    subjectId?: string | null;
    visible?: boolean;
  },
): Promise<{ ok: true; exampleId: string; isVisible: boolean } | { ok: false; code: 'not_available_yet' | 'notFound' | 'subject_disallowed' | 'missing_result' }> {
  if (!(await templateAutoQcSchemaReady(deps.sql))) {
    return { ok: false, code: 'not_available_yet' };
  }
  const job = await loadRenderJob(deps.sql, args.renderId);
  if (!job || job.templateId !== args.promptId || job.status !== 'succeeded' || !job.resultKey || !job.resultMime) {
    return { ok: false, code: 'missing_result' };
  }

  let inputPublishedKey: string | null = null;
  let subjectId = args.subjectId ?? null;
  if (!subjectId) {
    const linked = await deps.sql.query<{ subject_id: string | null }>(
      `select subject_id from template_qc_auto_jobs where render_id = $1 and subject_id is not null order by created_at desc limit 1`,
      [job.id],
    );
    subjectId = linked.rows[0]?.subject_id ?? null;
  }

  if (!subjectId) {
    return { ok: false, code: 'subject_disallowed' };
  }

  const { rows: subRows } = await deps.sql.query<{
    allow_public_example: boolean;
    public_thumb_key: string | null;
    storage_key: string;
    slug: string;
  }>(
    `select allow_public_example, public_thumb_key, storage_key, slug
       from template_qc_subjects
      where id = $1
        and active = true`,
    [subjectId],
  );
  const sub = subRows[0];
  if (!sub || !sub.allow_public_example) {
    return { ok: false, code: 'subject_disallowed' };
  }
  if (sub.public_thumb_key) {
    inputPublishedKey = sub.public_thumb_key;
  } else {
    try {
      const rawBytes = await deps.store.read(sub.storage_key);
      const thumbBytes = await sharp(rawBytes)
        .rotate()
        .resize({ width: THUMB_MAX_SIDE, height: THUMB_MAX_SIDE, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
      inputPublishedKey = await publishPublicMediaBytes(
        deps.storage,
        `qc-subject-${sub.slug}`,
        new Uint8Array(thumbBytes),
        'image/webp',
      );
      await deps.sql.query(
        `update template_qc_subjects set public_thumb_key = $2, updated_at = now() where id = $1`,
        [subjectId, inputPublishedKey],
      );
    } catch {
      inputPublishedKey = null;
    }
  }

  const resultBytes = await deps.store.read(job.resultKey);
  const resultPublishedKey = await publishPublicMediaBytes(
    deps.storage,
    `qc-example-${job.templateId}`,
    resultBytes,
    job.resultMime,
  );

  let posterPublishedKey: string | null = null;
  const { rows: posterRows } = await deps.sql.query<{ poster_key: string | null }>(
    `select to_jsonb(r.*)->>'poster_key' as poster_key from render_jobs r where r.id = $1`,
    [job.id],
  );
  const rawPosterKey = posterRows[0]?.poster_key ?? null;
  if (rawPosterKey) {
    try {
      const posterBytes = await deps.store.read(rawPosterKey);
      posterPublishedKey = await publishPublicMediaBytes(
        deps.storage,
        `qc-example-poster-${job.templateId}`,
        posterBytes,
        'image/jpeg',
      );
    } catch {
      posterPublishedKey = null;
    }
  }

  const isVisible = args.visible !== false;
  const versionNumber = job.templateVersion ?? 1;
  const { rows } = await deps.sql.query<{ id: string; is_visible: boolean }>(
    `insert into template_public_examples (
       prompt_id, render_id, subject_id, version_number, medium,
       input_published_key, result_published_key, poster_published_key,
       aspect, is_visible
     )
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     on conflict (prompt_id, render_id) where render_id is not null do update set
       subject_id = excluded.subject_id,
       version_number = excluded.version_number,
       input_published_key = coalesce(excluded.input_published_key, template_public_examples.input_published_key),
       result_published_key = excluded.result_published_key,
       poster_published_key = coalesce(excluded.poster_published_key, template_public_examples.poster_published_key),
       aspect = excluded.aspect,
       is_visible = excluded.is_visible,
       updated_at = now()
     returning id, is_visible`,
    [
      job.templateId,
      job.id,
      subjectId,
      versionNumber,
      job.medium,
      inputPublishedKey,
      resultPublishedKey,
      posterPublishedKey,
      job.aspect,
      isVisible,
    ],
  );
  deps.revalidatePrompts?.();
  return { ok: true, exampleId: rows[0]!.id, isVisible: rows[0]!.is_visible };
}

export async function togglePublicTemplateExample(
  deps: {
    sql: SqlRunner;
    store: RenderStore;
    storage: StorageDriver;
    revalidatePrompts?: () => void;
  },
  args: { promptId: string; renderId: string; visible: boolean },
) {
  if (!(await templateAutoQcSchemaReady(deps.sql))) {
    return { ok: false as const, code: 'not_available_yet' as const };
  }
  const existing = await deps.sql.query<{ id: string }>(
    `select id from template_public_examples where prompt_id = $1 and render_id = $2 limit 1`,
    [args.promptId, args.renderId],
  );
  if (existing.rows[0]) {
    await deps.sql.query(
      `update template_public_examples set is_visible = $3, updated_at = now() where prompt_id = $1 and render_id = $2`,
      [args.promptId, args.renderId, args.visible],
    );
    deps.revalidatePrompts?.();
    return { ok: true as const, exampleId: existing.rows[0].id, isVisible: args.visible };
  }
  if (!args.visible) {
    return { ok: true as const, exampleId: '', isVisible: false };
  }
  return promoteQcRunToPublicExample(deps, {
    promptId: args.promptId,
    renderId: args.renderId,
    visible: true,
  });
}

export async function completeAutoQcJob(
  deps: {
    sql: SqlRunner;
    store?: RenderStore;
    storage?: StorageDriver;
    revalidatePrompts?: () => void;
    env?: Record<string, string | undefined>;
    fetcher?: typeof fetch;
  },
  args: {
    autoJobId: string;
    leaseToken: string;
    aiModel: string;
    verdict: QcVerdict;
    confidence: number;
    summary: string;
    checks?: Record<string, unknown> | null;
  },
): Promise<
  | {
      ok: true;
      status: 'passed' | 'needs_human' | 'failed';
      publishedByAutoQc: boolean;
      examplePromoted: boolean;
      closedByAutoQc: boolean;
    }
  | { ok: false; code: 'not_available_yet' | 'notFound' | 'lease_mismatch' }
> {
  if (!(await templateAutoQcSchemaReady(deps.sql))) {
    return { ok: false, code: 'not_available_yet' };
  }

  const { rows: existingRows } = await deps.sql.query<{
    id: string;
    prompt_id: string;
    version_number: number;
    subject_id: string | null;
    render_id: string | null;
    status: string;
    target_resolution: string;
    lease_token: string | null;
    auto_publish_on_pass: boolean;
    attempts: number;
  }>(
    `select id, prompt_id, version_number, subject_id, render_id, status,
            target_resolution, lease_token, auto_publish_on_pass, attempts
       from template_qc_auto_jobs
      where id = $1`,
    [args.autoJobId],
  );
  const job = existingRows[0];
  if (!job || !job.render_id) return { ok: false, code: 'notFound' };
  if (job.status !== 'ai_reviewing' || job.lease_token !== args.leaseToken) {
    return { ok: false, code: 'lease_mismatch' };
  }

  const boundedConfidence = Math.min(1, Math.max(0, Math.round(args.confidence * 1000) / 1000));
  const cleanModel = args.aiModel.trim().slice(0, 80) || 'gemini-4-hydrogen-high';
  const cleanSummary = args.summary.trim().slice(0, 1000);
  const decision = shouldAutoClosePublishedTemplate({
    verdict: args.verdict,
    confidence: boundedConfidence,
    renderErrorCode: null,
    attempts: Number(job.attempts) || 1,
  });

  const finalStatus: 'passed' | 'needs_human' | 'failed' =
    decision.close
      ? 'failed'
      : decision.routeTo === 'passed'
        ? 'passed'
        : 'needs_human';

  const noteVerdict: QcVerdict =
    finalStatus === 'passed' ? 'pass' : finalStatus === 'failed' ? 'fail' : 'hold';
  const noteText = `[신뢰도 ${Math.round(boundedConfidence * 100)}%] ${cleanSummary}`.slice(0, 1000);

  const reviewRes = await upsertTemplateQcReview(deps.sql, {
    renderId: job.render_id,
    verdict: noteVerdict,
    note: noteText,
    reviewerId: null,
    authorType: 'ai',
    authorLabel: cleanModel,
  });

  let examplePromoted = false;
  let publishedByAutoQc = false;
  let closedByAutoQc = false;
  let stageOverride: TemplatesAutoQcSlackStage | null = null;
  let slackSummary = cleanSummary;

  if (finalStatus === 'passed') {
    if (deps.store && deps.storage) {
      const exRes = await promoteQcRunToPublicExample(
        {
          sql: deps.sql,
          store: deps.store,
          storage: deps.storage,
          revalidatePrompts: deps.revalidatePrompts,
        },
        {
          promptId: job.prompt_id,
          renderId: job.render_id,
          subjectId: job.subject_id,
          visible: true,
        },
      ).catch(() => null);
      examplePromoted = Boolean(exRes && exRes.ok);
    }

    if (job.auto_publish_on_pass && deps.storage) {
      const pubRes = await tryAutoPublishPendingPrompt(
        { sql: deps.sql, storage: deps.storage, revalidatePrompts: deps.revalidatePrompts },
        { promptId: job.prompt_id, autoJobId: job.id, aiModel: cleanModel },
      ).catch(() => ({ published: false }));
      publishedByAutoQc = pubRes.published;
    }
    await markPromptQcPassed(deps.sql, job.prompt_id, job.version_number).catch(() => false);
  } else if (decision.close) {
    const closeRes = await tryAutoClosePublishedPrompt(
      { sql: deps.sql, revalidatePrompts: deps.revalidatePrompts, env: deps.env },
      {
        promptId: job.prompt_id,
        versionNumber: job.version_number,
        autoJobId: job.id,
        reason: cleanSummary || '자동 720p QC 고신뢰도 불합격',
        reasonCode: decision.reasonCode,
        confidence: boundedConfidence,
        aiModel: cleanModel,
      },
    ).catch(() => ({ closed: false as const, reason: 'version_or_status_mismatch' as const }));
    if (closeRes.closed) {
      closedByAutoQc = true;
      stageOverride = 'auto_closed';
      await notifyMakerOfQcAutoClose(
        { sql: deps.sql, env: deps.env },
        { promptId: job.prompt_id, slug: closeRes.slug, reasonCode: decision.reasonCode, autoJobId: job.id },
      ).catch(() => {});
    } else if (closeRes.reason === 'circuit_breaker_open') {
      stageOverride = 'needs_human';
      slackSummary = `${cleanSummary}${cleanSummary ? ' · ' : ''}시간당 자동 닫기 한도 도달로 사람 검수 전환`.slice(0, 1000);
    } else if (closeRes.reason === 'human_reopened_version') {
      stageOverride = 'auto_failed';
    } else {
      await markPromptQcNeedsHuman(deps.sql, job.prompt_id, job.version_number).catch(() => false);
    }
  } else {
    await markPromptQcNeedsHuman(deps.sql, job.prompt_id, job.version_number).catch(() => false);
  }

  await deps.sql.query(
    `update template_qc_auto_jobs
        set status = $2,
            ai_model = $3,
            ai_verdict = $4,
            ai_confidence = $5,
            ai_summary = $6,
            ai_checks = $7::jsonb,
            published_by_auto_qc = $8,
            lease_token = null,
            lease_expires_at = null,
            completed_at = now(),
            updated_at = now()
      where id = $1`,
    [
      job.id,
      finalStatus,
      cleanModel,
      noteVerdict,
      boundedConfidence,
      cleanSummary,
      args.checks ? JSON.stringify(args.checks) : null,
      publishedByAutoQc,
    ],
  );

  const stage: TemplatesAutoQcSlackStage =
    stageOverride ??
    (finalStatus === 'passed'
      ? publishedByAutoQc
        ? 'auto_passed_live'
        : 'auto_passed_ready'
      : finalStatus === 'failed'
        ? 'auto_failed'
        : 'needs_human');

  const { rows: subjectRows } = job.subject_id
    ? await deps.sql.query<{ label_ko: string }>(`select label_ko from template_qc_subjects where id = $1`, [
        job.subject_id,
      ])
    : { rows: [] };
  const prompt = reviewRes.ok ? null : await loadPromptById(deps.sql, job.prompt_id);
  const slug = reviewRes.ok ? reviewRes.templateSlug : (prompt?.slug ?? job.prompt_id);

  const slackRes = await notifyTemplatesAutoQcSlack(
    {
      autoJobId: job.id,
      renderId: job.render_id,
      promptId: job.prompt_id,
      templateSlug: slug,
      templateTitle: reviewRes.ok ? reviewRes.templateTitle : (prompt?.title ?? null),
      templateTitleKo: reviewRes.ok ? reviewRes.templateTitleKo : (prompt?.titleKo ?? null),
      source: reviewRes.ok ? reviewRes.source : (prompt?.source ?? 'yagi'),
      medium: reviewRes.ok ? reviewRes.medium : (prompt?.medium ?? 'video'),
      versionNumber: job.version_number,
      resolution: job.target_resolution,
      subjectLabelKo: subjectRows[0]?.label_ko ?? null,
      stage,
      confidence: boundedConfidence,
      aiModel: cleanModel,
      summary: slackSummary,
    },
    { env: deps.env, fetcher: deps.fetcher },
  ).catch(() => ({ status: 'failed' as const }));

  if (slackRes.status === 'sent') {
    await deps.sql.query(
      `update template_qc_auto_jobs set slack_notified_status = $2 where id = $1`,
      [job.id, stage],
    );
  }

  return {
    ok: true,
    status: finalStatus,
    publishedByAutoQc,
    examplePromoted,
    closedByAutoQc,
  };
}

export async function failAutoQcWorkerJob(
  sql: SqlRunner,
  args: {
    autoJobId: string;
    leaseToken: string;
    errorMessage: string;
    env?: Record<string, string | undefined>;
    fetcher?: typeof fetch;
  },
): Promise<{ ok: true; status: 'awaiting_ai_review' | 'needs_human' } | { ok: false; code: 'notFound' | 'lease_mismatch' }> {
  if (!(await templateAutoQcSchemaReady(sql))) return { ok: false, code: 'notFound' };
  const { rows } = await sql.query<{
    id: string;
    prompt_id: string;
    render_id: string | null;
    version_number: number;
    target_resolution: string;
    attempts: number;
    status: string;
    lease_token: string | null;
  }>(
    `select id, prompt_id, render_id, version_number, target_resolution, attempts, status, lease_token
       from template_qc_auto_jobs
      where id = $1`,
    [args.autoJobId],
  );
  const job = rows[0];
  if (!job) return { ok: false, code: 'notFound' };
  if (job.status !== 'ai_reviewing' || job.lease_token !== args.leaseToken) {
    return { ok: false, code: 'lease_mismatch' };
  }

  const nextStatus: 'awaiting_ai_review' | 'needs_human' =
    job.attempts >= AUTO_QC_MAX_ATTEMPTS ? 'needs_human' : 'awaiting_ai_review';
  const cleanErr = args.errorMessage.trim().slice(0, 500);

  await sql.query(
    `update template_qc_auto_jobs
        set status = $2,
            error_message = $3,
            ai_verdict = case when $2 = 'needs_human' then 'hold' else ai_verdict end,
            ai_summary = case when $2 = 'needs_human' then $3 else ai_summary end,
            lease_token = null,
            lease_expires_at = null,
            completed_at = case when $2 = 'needs_human' then now() else null end,
            updated_at = now()
      where id = $1`,
    [job.id, nextStatus, cleanErr],
  );

  if (nextStatus === 'needs_human') {
    await markPromptQcNeedsHuman(sql, job.prompt_id, job.version_number).catch(() => false);
    const p = await loadPromptById(sql, job.prompt_id);
    if (p) {
      await notifyTemplatesAutoQcSlack(
        {
          autoJobId: job.id,
          renderId: job.render_id,
          promptId: p.id,
          templateSlug: p.slug,
          templateTitle: p.title,
          templateTitleKo: p.titleKo,
          source: p.source,
          medium: p.medium,
          versionNumber: job.version_number,
          resolution: job.target_resolution,
          subjectLabelKo: null,
          stage: 'needs_human',
          confidence: null,
          aiModel: 'Hydrogen Reviewer',
          summary: cleanErr || '자동 검수 실행 실패로 사람 확인이 필요합니다.',
        },
        { env: args.env, fetcher: args.fetcher },
      ).catch(() => {});
    }
  }

  return { ok: true, status: nextStatus };
}

export async function findExistingAutoQcDuplicates(
  sql: SqlRunner,
  entries: ReadonlyArray<{ promptId: string; versionNumber: number; subjectId: string }>,
): Promise<Array<{ promptId: string; versionNumber: number; subjectId: string }>> {
  if (entries.length === 0 || !(await templateAutoQcSchemaReady(sql))) return [];
  const promptIds = [...new Set(entries.map((e) => e.promptId).filter((id) => UUID_RE.test(id)))];
  if (promptIds.length === 0) return [];

  const { rows } = await sql.query<{
    prompt_id: string;
    version_number: number;
    subject_id: string;
  }>(
    `select distinct prompt_id, version_number, subject_id
       from template_qc_auto_jobs
      where prompt_id = any($1::uuid[])
        and subject_id is not null
        and status in ('queued', 'rendering', 'awaiting_ai_review', 'ai_reviewing', 'passed', 'needs_human')`,
    [promptIds],
  );
  const existingKeys = new Set(
    rows.map((r) => `${r.prompt_id}:v${Number(r.version_number) || 1}:${r.subject_id}`),
  );
  return entries.filter((e) => existingKeys.has(`${e.promptId}:v${e.versionNumber}:${e.subjectId}`));
}

export async function loadAutoQcBoardSummary(sql: SqlRunner): Promise<AutoQcPipelineSummary> {
  const empty: AutoQcPipelineSummary = {
    schemaReady: false,
    counts: {
      rendering: 0,
      awaitingAiReview: 0,
      aiReviewing: 0,
      needsHuman: 0,
      passed: 0,
      failed: 0,
    },
    subjects: [],
    byRenderId: new Map(),
    latestByPromptId: new Map(),
    visibleExampleByRenderId: new Map(),
    completedSubjectSlugsByPromptVersion: {},
  };
  if (!(await templateAutoQcSchemaReady(sql))) return empty;

  const [subjects, { rows: jobRows }, { rows: exampleRows }] = await Promise.all([
    listActiveQcSubjects(sql),
    sql.query<{
      id: string;
      render_id: string | null;
      prompt_id: string;
      version_number: number;
      status: QcAutoJobStatus;
      trigger_source: QcAutoTriggerSource;
      target_resolution: string;
      ai_model: string | null;
      ai_verdict: QcVerdict | null;
      ai_confidence: string | number | null;
      ai_summary: string;
      published_by_auto_qc: boolean;
      created_at: unknown;
      completed_at: unknown;
      subject_slug: string | null;
      subject_label_ko: string | null;
      subject_allow_public_example: boolean | null;
      subject_public_thumb_key: string | null;
    }>(
      `select j.id, j.render_id, j.prompt_id, j.version_number, j.status, j.trigger_source,
              j.target_resolution, j.ai_model, j.ai_verdict, j.ai_confidence, j.ai_summary,
              j.published_by_auto_qc, j.created_at, j.completed_at,
              s.slug as subject_slug, s.label_ko as subject_label_ko,
              s.allow_public_example as subject_allow_public_example,
              s.public_thumb_key as subject_public_thumb_key
         from template_qc_auto_jobs j
         left join template_qc_subjects s on s.id = j.subject_id
        order by j.created_at desc
        limit 400`,
    ),
    sql.query<{ render_id: string | null; is_visible: boolean }>(
      `select render_id, is_visible from template_public_examples where render_id is not null`,
    ),
  ]);

  const counts = { ...empty.counts };
  const byRenderId = new Map<string, AutoQcJobBadge>();
  const latestByPromptId = new Map<string, AutoQcJobBadge>();
  const completedSetByKey = new Map<string, Set<string>>();

  for (const row of jobRows) {
    if (row.status === 'rendering' || row.status === 'queued') counts.rendering += 1;
    else if (row.status === 'awaiting_ai_review') counts.awaitingAiReview += 1;
    else if (row.status === 'ai_reviewing') counts.aiReviewing += 1;
    else if (row.status === 'needs_human') counts.needsHuman += 1;
    else if (row.status === 'passed') counts.passed += 1;
    else if (row.status === 'failed') counts.failed += 1;

    const ver = Number(row.version_number) || 1;
    if (
      row.subject_slug &&
      (row.status === 'queued' ||
        row.status === 'rendering' ||
        row.status === 'awaiting_ai_review' ||
        row.status === 'ai_reviewing' ||
        row.status === 'passed' ||
        row.status === 'needs_human')
    ) {
      const k = `${row.prompt_id}:v${ver}`;
      const set = completedSetByKey.get(k) ?? new Set<string>();
      set.add(row.subject_slug);
      completedSetByKey.set(k, set);
    }

    const badge: AutoQcJobBadge = {
      autoJobId: row.id,
      renderId: row.render_id,
      promptId: row.prompt_id,
      versionNumber: ver,
      status: row.status,
      triggerSource: row.trigger_source,
      targetResolution: row.target_resolution,
      subjectSlug: row.subject_slug,
      subjectLabelKo: row.subject_label_ko,
      subjectAllowPublicExample: row.subject_allow_public_example === true,
      subjectThumbUrl: row.subject_public_thumb_key
        ? publicContentUrl(row.subject_public_thumb_key)
        : null,
      aiModel: row.ai_model,
      aiVerdict: row.ai_verdict,
      aiConfidence: row.ai_confidence === null ? null : Number(row.ai_confidence),
      aiSummary: row.ai_summary,
      publishedByAutoQc: row.published_by_auto_qc === true,
      createdAt: iso(row.created_at) ?? new Date(0).toISOString(),
      completedAt: iso(row.completed_at),
    };
    if (row.render_id && !byRenderId.has(row.render_id)) {
      byRenderId.set(row.render_id, badge);
    }
    if (!latestByPromptId.has(row.prompt_id)) {
      latestByPromptId.set(row.prompt_id, badge);
    }
  }

  const visibleExampleByRenderId = new Map<string, boolean>();
  for (const ex of exampleRows) {
    if (ex.render_id) visibleExampleByRenderId.set(ex.render_id, ex.is_visible === true);
  }

  const completedSubjectSlugsByPromptVersion: Record<string, string[]> = {};
  for (const [key, set] of completedSetByKey) {
    completedSubjectSlugsByPromptVersion[key] = [...set];
  }

  return {
    schemaReady: true,
    counts,
    subjects,
    byRenderId,
    latestByPromptId,
    visibleExampleByRenderId,
    completedSubjectSlugsByPromptVersion,
  };
}

export async function loadAutoQcWorkerMediaObject(
  deps: { sql: SqlRunner; store: RenderStore; storage: StorageDriver },
  args: {
    autoJobId: string;
    slot: 'subject' | 'result' | 'poster' | 'template_video' | 'template_poster';
  },
): Promise<WorkerMediaObject | null> {
  if (!UUID_RE.test(args.autoJobId) || !(await templateAutoQcSchemaReady(deps.sql))) {
    return null;
  }
  const { rows } = await deps.sql.query<{
    slug: string;
    result_key: string | null;
    result_mime: string | null;
    poster_key: string | null;
    subject_key: string | null;
    subject_mime: string | null;
    media: unknown;
  }>(
    `select p.slug, r.result_key, r.result_mime,
            to_jsonb(r.*)->>'poster_key' as poster_key,
            s.storage_key as subject_key, s.mime as subject_mime,
            p.media
       from template_qc_auto_jobs j
       join prompt_items p on p.id = j.prompt_id
       left join render_jobs r on r.id = j.render_id
       left join template_qc_subjects s on s.id = j.subject_id
      where j.id = $1`,
    [args.autoJobId],
  );
  const row = rows[0];
  if (!row) return null;

  if (args.slot === 'subject') {
    if (!row.subject_key || !row.subject_mime) return null;
    const bytes = await deps.store.read(row.subject_key);
    return { bytes, mime: row.subject_mime, filename: `${row.slug}-subject.${extensionFor(row.subject_mime)}` };
  }
  if (args.slot === 'result') {
    if (!row.result_key || !row.result_mime) return null;
    const bytes = await deps.store.read(row.result_key);
    return { bytes, mime: row.result_mime, filename: `${row.slug}-result.${extensionFor(row.result_mime)}` };
  }
  if (args.slot === 'poster') {
    if (!row.poster_key) return null;
    const bytes = await deps.store.read(row.poster_key);
    return { bytes, mime: 'image/jpeg', filename: `${row.slug}-poster.jpg` };
  }

  const parsed = parsePromptMedia(row.media);
  const ref = args.slot === 'template_video' ? parsed.video : parsed.poster;
  if (!ref) return null;
  const bytes =
    ref.bucket === 'public-content' && ref.published_key
      ? await deps.storage.read('public-content', ref.published_key)
      : await deps.storage.read(STAGING_BUCKET, ref.staging_key);
  return {
    bytes,
    mime: ref.mime,
    filename: `${row.slug}-${args.slot}.${extensionFor(ref.mime)}`,
  };
}
