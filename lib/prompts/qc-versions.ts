import { createHash } from 'node:crypto';
import {
  resolveAdminTemplateGallery,
  resolveAdminTemplatePreview,
  type AdminRenderSlotSummary,
} from '@/lib/admin/render-media';
import type { SqlRunner } from '@/lib/db/sql-runner';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import type { Locale } from '@/lib/i18n/config';
import { aspectsForMedium, defaultAspect, isKlingEngine, isVideoEngine, resolveEngine } from '@/lib/images/engines';
import { PostProcessSpecSchema, type PostProcessSpec } from '@/lib/renders/post-process-contract';
import { buildRenderPrompt } from '@/lib/renders/prompt';
import {
  ALL_RENDER_SLOTS,
  makeInputsFrom,
  type RenderSlot,
} from '@/lib/renders/cast-inputs';
import {
  computeTemplateReferenceSlots,
  type PromptFixedReference,
  type StudioRefKind,
  type StudioRefRole,
} from '@/lib/renders/studio-reference-contract';
import { studioReferencesSchemaReady } from '@/lib/renders/studio-references';
import { fixedVideoReferenceUrls } from '@/lib/renders/template-references';
import { toSunraReferenceSyntax, unattachedReferences } from '@/lib/sunra/seedance';
import type { RenderStatus } from '@/lib/renders/repo';
import type { RenderStore } from '@/lib/renders/store';
import { parseRecipe } from '@/lib/recipes/schema';
import { recipeSchemaReady } from '@/lib/recipes/repo';
import { recipeSubscriptionResolutions } from '@/lib/recipes/resolution';
import { parseTemplateLocks, publicLocks, type PublicTemplateLocks } from '@/lib/template-director/locks';
import { templateCardStyling } from '@/lib/template-director/compile-prompts';
import {
  partRows,
  templatePartsView,
  visibleTemplateParts,
  type TemplatePartRow,
} from '@/lib/template-director/parts-view';
import {
  parseDirectorSpecInput,
  type PersonalDirectorSpec,
  type PersonalOwnStylePart,
} from '@/lib/template-director/schema';
import type { PublicTemplateStyling } from '@/lib/template-director/styling';
import { videoModelForEngine, videoResolutions } from '@/lib/video/models';
import { estimateTemplateQcCost } from './qc-batch-cost';
import { parseVideoKeyframes, splitKeyframes } from './keyframes';
import { templateEditRoom, templateEditsClosed } from './prompt-length';
import type { PromptRow } from './repo';
import {
  parseCustomTextInputsPayload,
  parseTemplateTextInputs,
  toPublicTemplateTextInputs,
  type CustomTextInputValues,
} from './text-inputs';
import {
  QC_BOARD_LIVE_FILTERS,
  QC_BOARD_MEDIUM_FILTERS,
  QC_BOARD_ORIGIN_FILTERS,
  QC_BOARD_RESOLUTION_FILTERS,
  QC_BOARD_SORT_OPTIONS,
  QC_BOARD_VERDICT_FILTERS,
  QC_VERDICTS,
  qcBoardFilter,
  qcBoardHref,
  qcVersionState,
  type QcBoardFilter,
  type QcBoardLiveFilter,
  type QcBoardMediumFilter,
  type QcBoardOriginFilter,
  type QcBoardResolutionFilter,
  type QcBoardSortOption,
  type QcBoardVerdictFilter,
  type QcReviewAuthorType,
  type QcReviewNoteEntry,
  type QcRunOutputFrame,
  type QcTestableTemplate,
  type QcVerdict,
  type QcVersionState,
} from './qc-types';
import { isPromptQcStatus, type PromptQcStatus } from './qc-gate';
import {
  parsePromptMedia,
  toTemplateCast,
  type PromptSource,
  type PromptStatus,
  type TemplateCast,
  type TemplateMedium,
} from './schemas';

export {
  QC_BOARD_LIVE_FILTERS,
  QC_BOARD_MEDIUM_FILTERS,
  QC_BOARD_ORIGIN_FILTERS,
  QC_BOARD_RESOLUTION_FILTERS,
  QC_BOARD_SORT_OPTIONS,
  QC_BOARD_VERDICT_FILTERS,
  QC_VERDICTS,
  qcBoardFilter,
  qcBoardHref,
  qcVersionState,
};
export type {
  QcBoardFilter,
  QcBoardLiveFilter,
  QcBoardMediumFilter,
  QcBoardOriginFilter,
  QcBoardResolutionFilter,
  QcBoardSortOption,
  QcBoardVerdictFilter,
  QcReviewAuthorType,
  QcReviewNoteEntry,
  QcRunOutputFrame,
  QcTestableTemplate,
  QcVerdict,
  QcVersionState,
};

/**
 * Automated template versioning (`prompt_item_versions`) and internal staff `@yagiworkshop.xyz` QC
 * review tracking (`template_qc_reviews`, migrations `0234`/`0235`).
 */

export interface FixedReferenceSnapshot {
  assetId: string;
  position: number;
  slotKey: string;
  mode: string;
  usageNote: string;
  kind: string;
  role: string;
  label: string;
  mime: string;
  durationSeconds: number | null;
}

export interface GenerationSpecSnapshot {
  versionNumber: number;
  title: string;
  titleKo: string | null;
  promptText: string;
  medium: TemplateMedium;
  engine: string | null;
  runtimeSeconds: number | null;
  aspectDefault: string | null;
  recipe: unknown | null;
  fixedReferences: FixedReferenceSnapshot[];
  postProcessSpec: PostProcessSpec | null;
}

export interface PromptVersionRow {
  id: string;
  promptId: string;
  versionNumber: number;
  title: string;
  titleKo: string | null;
  promptText: string;
  medium: TemplateMedium;
  engine: string | null;
  runtimeSeconds: number | null;
  aspectDefault: string | null;
  recipe: unknown | null;
  fixedReferences: FixedReferenceSnapshot[];
  postProcessSpec: PostProcessSpec | null;
  specHash: string;
  changeNote: string | null;
  createdBy: string | null;
  createdByEmail: string | null;
  createdAt: string;
}

export interface TemplateQcRun {
  renderId: string;
  promptId: string;
  templateSlug: string;
  templateVersion: number;
  medium: TemplateMedium;
  engine: string;
  aspect: string;
  resolution: string | null;
  status: RenderStatus;
  costUsd: number | null;
  errorCode: string | null;
  errorMessage: string | null;
  testerId: string;
  testerName: string | null;
  testerEmail: string | null;
  hasInput: boolean;
  hasResult: boolean;
  hasPoster: boolean;
  resultMime: string | null;
  outputs: QcRunOutputFrame[];
  directorSpec: PersonalDirectorSpec | null;
  customTextInputs?: CustomTextInputValues | null;
  slots: AdminRenderSlotSummary[];
  createdAt: string;
  finishedAt: string | null;
  verdict: QcVerdict | null;
  note: string;
  reviewerId: string | null;
  reviewerName: string | null;
  reviewerEmail: string | null;
  reviewedAt: string | null;
  reviewNotes: QcReviewNoteEntry[];
}

export interface TemplateQcGroup {
  promptId: string;
  slug: string;
  title: string;
  titleKo: string | null;
  source: PromptSource;
  authorHandle: string | null;
  medium: TemplateMedium;
  engine: string | null;
  status: PromptStatus;
  qcStatus?: PromptQcStatus;
  qcClosedAt?: string | null;
  qcClosedReason?: string | null;
  currentVersion: number;
  templateVideoUrl: string | null;
  templatePosterUrl: string | null;
  templateGalleryUrls: string[];
  latestVerdict: QcVerdict | null;
  latestRunAt: string;
  hasFailInCurrentVersion: boolean;
  runs: TemplateQcRun[];
}

export interface TemplateQcBoard {
  groups: TemplateQcGroup[];
  originCounts: {
    all: number;
    internal: number;
    maker: number;
  };
  mediumCounts: {
    all: number;
    video: number;
    image: number;
  };
  mediumTemplateCounts: {
    all: number;
    video: number;
    image: number;
  };
  liveCounts: {
    all: number;
    live: number;
    unlisted: number;
  };
  counts: {
    all: number;
    unreviewed: number;
    pass: number;
    fail: number;
    hold: number;
  };
  totalRuns: number;
  failedCount: number;
  totalTemplates: number;
  liveTemplateCount: number;
  unlistedTemplateCount: number;
}

export interface TemplateQcSummary {
  testCount: number;
  currentVersionTests: number;
  latestVerdict: QcVerdict | null;
  latestResolution: string | null;
  latestVersion: number | null;
  latestStatus: RenderStatus | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

function num(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}

function parseJsonValue<T>(value: unknown): T | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return null;
    }
  }
  return value as T;
}

function stableNormalize(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(stableNormalize);
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    const val = (value as Record<string, unknown>)[key];
    if (val !== undefined) out[key] = stableNormalize(val);
  }
  return out;
}

function stableStringify(value: unknown): string {
  return JSON.stringify(stableNormalize(value));
}

export function toFixedReferenceSnapshots(
  refs: readonly PromptFixedReference[] | readonly FixedReferenceSnapshot[],
): FixedReferenceSnapshot[] {
  return [...refs]
    .sort((a, b) => a.position - b.position)
    .map((item) => ({
      assetId: item.assetId,
      position: Number(item.position),
      slotKey: item.slotKey ?? '',
      mode: item.mode ?? 'reference',
      usageNote: item.usageNote ?? '',
      kind: item.kind,
      role: item.role,
      label: item.label,
      mime: item.mime,
      durationSeconds: item.durationSeconds ?? null,
    }));
}

export function buildGenerationSnapshot(args: {
  versionNumber?: number | null;
  title: string;
  titleKo: string | null;
  promptText: string;
  medium: TemplateMedium;
  engine: string | null;
  runtimeSeconds: number | null;
  aspectDefault: string | null;
  recipe: unknown | null;
  fixedReferences: readonly PromptFixedReference[] | readonly FixedReferenceSnapshot[];
  postProcessSpec: PostProcessSpec | null;
}): GenerationSpecSnapshot {
  return {
    versionNumber: typeof args.versionNumber === 'number' && args.versionNumber >= 1 ? args.versionNumber : 1,
    title: args.title,
    titleKo: args.titleKo,
    promptText: args.promptText,
    medium: args.medium,
    engine: args.engine ?? null,
    runtimeSeconds: args.runtimeSeconds ?? null,
    aspectDefault: args.aspectDefault ?? null,
    recipe: args.recipe ?? null,
    fixedReferences: toFixedReferenceSnapshots(args.fixedReferences),
    postProcessSpec: args.postProcessSpec ?? null,
  };
}

export function computeGenerationSpecHash(spec: GenerationSpecSnapshot): string {
  const canonical = {
    promptText: spec.promptText.trim(),
    medium: spec.medium,
    engine: spec.engine ?? null,
    runtimeSeconds: spec.runtimeSeconds ?? null,
    aspectDefault: spec.aspectDefault ?? null,
    recipe: spec.recipe ?? null,
    fixedReferences: spec.fixedReferences.map((r) => ({
      assetId: r.assetId,
      position: r.position,
      slotKey: r.slotKey,
      mode: r.mode,
      usageNote: r.usageNote,
    })),
    postProcessSpec: spec.postProcessSpec ?? null,
  };
  return createHash('sha256').update(stableStringify(canonical)).digest('hex');
}

export function hasGenerationSpecChanged(before: GenerationSpecSnapshot, after: GenerationSpecSnapshot): boolean {
  return computeGenerationSpecHash(before) !== computeGenerationSpecHash(after);
}

/** True once migration `0234` is present (`prompt_item_versions`, `template_qc_reviews`, and version columns). */
export async function templateQcVersionsSchemaReady(sql: SqlRunner): Promise<boolean> {
  const { rows } = await sql.query<{ ready: boolean }>(
    `select (
       to_regclass('public.prompt_item_versions') is not null
       and to_regclass('public.template_qc_reviews') is not null
       and exists (
         select 1 from information_schema.columns
          where table_schema = 'public' and table_name = 'prompt_items' and column_name = 'version_number'
       )
       and exists (
         select 1 from information_schema.columns
          where table_schema = 'public' and table_name = 'render_jobs' and column_name = 'template_version'
       )
     ) as ready`,
  );
  return rows[0]?.ready === true;
}

async function hasInternalTestCol(sql: SqlRunner): Promise<boolean> {
  const { rows } = await sql.query<{ ready: boolean }>(
    `select exists (
       select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'render_jobs' and column_name = 'is_internal_test'
     ) as ready`,
  );
  return rows[0]?.ready === true;
}

/**
 * Automatically snapshots the tested version (`before`) and increments `prompt_items.version_number`
 * (`vN -> vN+1`) when a template is edited AFTER receiving an internal staff test or QC verdict,
 * provided generation-relevant fields (prompt, recipe, engine, runtime, aspect, fixed refs, post-process) changed.
 */
export async function recordPromptVersionOnEdit(
  sql: SqlRunner,
  args: {
    promptId: string;
    before: GenerationSpecSnapshot;
    after: GenerationSpecSnapshot;
    actorId: string | null;
    changeNote?: string | null;
  },
): Promise<{ bumped: boolean; previousVersion: number; versionNumber: number }> {
  const baseVer = args.before.versionNumber;
  if (!UUID_RE.test(args.promptId)) {
    return { bumped: false, previousVersion: baseVer, versionNumber: baseVer };
  }
  if (!(await templateQcVersionsSchemaReady(sql))) {
    return { bumped: false, previousVersion: baseVer, versionNumber: baseVer };
  }
  if (!hasGenerationSpecChanged(args.before, args.after)) {
    return { bumped: false, previousVersion: baseVer, versionNumber: baseVer };
  }

  const hasTestCol = await hasInternalTestCol(sql);
  const { rows: testedRows } = await sql.query<{ tested: boolean }>(
    hasTestCol
      ? `select (
           exists (
             select 1 from render_jobs
              where template_id = $1
                and coalesce(template_version, 1) = $2
                and is_internal_test = true
           )
           or exists (
             select 1 from template_qc_reviews
              where prompt_id = $1
                and version_number = $2
           )
         ) as tested`
      : `select exists (
           select 1 from template_qc_reviews
            where prompt_id = $1
              and version_number = $2
         ) as tested`,
    [args.promptId, baseVer],
  );
  if (testedRows[0]?.tested !== true) {
    return { bumped: false, previousVersion: baseVer, versionNumber: baseVer };
  }

  return sql.transaction(async (tx) => {
    const { rows: curRows } = await tx.query<{ version_number: number }>(
      `select version_number from prompt_items where id = $1 for update`,
      [args.promptId],
    );
    const currentVersion =
      typeof curRows[0]?.version_number === 'number' && curRows[0].version_number >= 1
        ? curRows[0].version_number
        : baseVer;
    const beforeHash = computeGenerationSpecHash(args.before);
    const afterHash = computeGenerationSpecHash(args.after);

    await tx.query(
      `insert into prompt_item_versions (
         prompt_id, version_number, title, title_ko, prompt_text,
         medium, engine, runtime_seconds, aspect_default,
         recipe, fixed_references, post_process_spec, spec_hash, change_note, created_by
       )
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12::jsonb, $13, $14, $15)
       on conflict (prompt_id, version_number) do nothing`,
      [
        args.promptId,
        currentVersion,
        args.before.title,
        args.before.titleKo,
        args.before.promptText,
        args.before.medium,
        args.before.engine,
        args.before.runtimeSeconds,
        args.before.aspectDefault,
        args.before.recipe === null ? null : JSON.stringify(args.before.recipe),
        JSON.stringify(args.before.fixedReferences),
        args.before.postProcessSpec === null ? null : JSON.stringify(args.before.postProcessSpec),
        beforeHash,
        null,
        null,
      ],
    );

    const nextVersion = currentVersion + 1;
    await tx.query(
      `insert into prompt_item_versions (
         prompt_id, version_number, title, title_ko, prompt_text,
         medium, engine, runtime_seconds, aspect_default,
         recipe, fixed_references, post_process_spec, spec_hash, change_note, created_by
       )
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12::jsonb, $13, $14, $15)
       on conflict (prompt_id, version_number) do update set
         title = excluded.title,
         title_ko = excluded.title_ko,
         prompt_text = excluded.prompt_text,
         medium = excluded.medium,
         engine = excluded.engine,
         runtime_seconds = excluded.runtime_seconds,
         aspect_default = excluded.aspect_default,
         recipe = excluded.recipe,
         fixed_references = excluded.fixed_references,
         post_process_spec = excluded.post_process_spec,
         spec_hash = excluded.spec_hash,
         change_note = excluded.change_note,
         created_by = excluded.created_by,
         created_at = now()`,
      [
        args.promptId,
        nextVersion,
        args.after.title,
        args.after.titleKo,
        args.after.promptText,
        args.after.medium,
        args.after.engine,
        args.after.runtimeSeconds,
        args.after.aspectDefault,
        args.after.recipe === null ? null : JSON.stringify(args.after.recipe),
        JSON.stringify(args.after.fixedReferences),
        args.after.postProcessSpec === null ? null : JSON.stringify(args.after.postProcessSpec),
        afterHash,
        args.changeNote?.trim() || null,
        args.actorId,
      ],
    );

    await tx.query(`update prompt_items set version_number = $2 where id = $1`, [args.promptId, nextVersion]);
    return { bumped: true, previousVersion: currentVersion, versionNumber: nextVersion };
  });
}

async function hasReviewNotesTable(sql: SqlRunner): Promise<boolean> {
  try {
    const { rows } = await sql.query<{ ok: boolean }>(
      `select to_regclass('public.template_qc_review_notes') is not null as ok`,
    );
    return rows[0]?.ok === true;
  } catch {
    return false;
  }
}

export async function upsertTemplateQcReview(
  sql: SqlRunner,
  args: {
    renderId: string;
    verdict: QcVerdict;
    note: string;
    reviewerId: string | null;
    authorType?: QcReviewAuthorType;
    authorLabel?: string | null;
  },
): Promise<
  | {
      ok: true;
      promptId: string;
      versionNumber: number;
      templateSlug: string;
      templateTitle: string | null;
      templateTitleKo: string | null;
      source: PromptSource;
      medium: TemplateMedium;
      resolution: string | null;
      reviewerName: string | null;
      reviewerEmail: string | null;
    }
  | { ok: false; code: 'not_available_yet' | 'notFound' | 'result_not_ready' }
> {
  if (!UUID_RE.test(args.renderId)) return { ok: false, code: 'notFound' };
  if (!(await templateQcVersionsSchemaReady(sql)) || !(await hasInternalTestCol(sql))) {
    return { ok: false, code: 'not_available_yet' };
  }
  const { rows } = await sql.query<{
    id: string;
    template_id: string;
    template_slug: string;
    template_title: string | null;
    template_title_ko: string | null;
    source: PromptSource | null;
    medium: TemplateMedium;
    resolution: string | null;
    template_version: number;
    is_internal_test: boolean;
    status: string;
    result_key: string | null;
  }>(
    `select j.id, j.template_id, coalesce(pi.slug, j.template_slug) as template_slug,
            pi.title as template_title, pi.title_ko as template_title_ko,
            coalesce(pi.source, 'yagi') as source, j.medium, j.resolution,
            coalesce(j.template_version, 1) as template_version, j.is_internal_test,
            j.status, j.result_key
       from render_jobs j
       left join prompt_items pi on pi.id = j.template_id
      where j.id = $1`,
    [args.renderId],
  );
  const job = rows[0];
  if (!job || !job.is_internal_test) return { ok: false, code: 'notFound' };
  if (args.verdict === 'pass' && (job.status !== 'succeeded' || !job.result_key)) {
    return { ok: false, code: 'result_not_ready' };
  }

  let reviewerName: string | null = null;
  let reviewerEmail: string | null = null;
  if (args.reviewerId && UUID_RE.test(args.reviewerId)) {
    const { rows: profileRows } = await sql.query<{
      display_name: string | null;
      email: string | null;
    }>(
      `select nullif(btrim(display_name), '') as display_name, email from profiles where id = $1`,
      [args.reviewerId],
    );
    reviewerName = profileRows[0]?.display_name ?? null;
    reviewerEmail = profileRows[0]?.email ?? null;
  }

  const trimmedNote = args.note.trim().slice(0, 1000);
  const authorType: QcReviewAuthorType = args.authorType === 'ai' ? 'ai' : 'human';
  const storedAuthorLabel =
    args.authorLabel?.trim().slice(0, 120) || reviewerName || reviewerEmail || null;

  await sql.query(
    `insert into template_qc_reviews (
       render_id, prompt_id, version_number, verdict, note, reviewer_id, reviewed_at, updated_at
     )
     values ($1, $2, $3, $4, $5, $6, now(), now())
     on conflict (render_id) do update set
       verdict = excluded.verdict,
       note = excluded.note,
       reviewer_id = excluded.reviewer_id,
       reviewed_at = now(),
       updated_at = now()`,
    [args.renderId, job.template_id, job.template_version, args.verdict, trimmedNote, args.reviewerId],
  );

  if (await hasReviewNotesTable(sql)) {
    await sql.query(
      `insert into template_qc_review_notes (
         render_id, prompt_id, version_number, verdict, note, author_type, author_id, author_label
       )
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        args.renderId,
        job.template_id,
        job.template_version,
        args.verdict,
        trimmedNote,
        authorType,
        args.reviewerId,
        storedAuthorLabel,
      ],
    );
  }

  return {
    ok: true,
    promptId: job.template_id,
    versionNumber: Number(job.template_version),
    templateSlug: job.template_slug,
    templateTitle: job.template_title,
    templateTitleKo: job.template_title_ko,
    source: job.source === 'community' ? 'community' : 'yagi',
    medium: job.medium,
    resolution: job.resolution,
    reviewerName,
    reviewerEmail,
  };
}

export async function loadTemplateVersions(sql: SqlRunner, promptId: string): Promise<PromptVersionRow[]> {
  if (!UUID_RE.test(promptId)) return [];
  if (!(await templateQcVersionsSchemaReady(sql))) return [];
  const { rows } = await sql.query<{
    id: string;
    prompt_id: string;
    version_number: number;
    title: string;
    title_ko: string | null;
    prompt_text: string;
    medium: TemplateMedium;
    engine: string | null;
    runtime_seconds: number | null;
    aspect_default: string | null;
    recipe: unknown | null;
    fixed_references: unknown | null;
    post_process_spec: unknown | null;
    spec_hash: string;
    change_note: string | null;
    created_by: string | null;
    created_by_email: string | null;
    created_at: Date | string;
  }>(
    `select v.id, v.prompt_id, v.version_number, v.title, v.title_ko, v.prompt_text,
            v.medium, v.engine, v.runtime_seconds, v.aspect_default,
            v.recipe, v.fixed_references, v.post_process_spec, v.spec_hash,
            v.change_note, v.created_by, p.email as created_by_email, v.created_at
       from prompt_item_versions v
       left join profiles p on p.id = v.created_by
      where v.prompt_id = $1
      order by v.version_number desc`,
    [promptId],
  );
  return rows.map((row) => ({
    id: row.id,
    promptId: row.prompt_id,
    versionNumber: Number(row.version_number),
    title: row.title,
    titleKo: row.title_ko,
    promptText: row.prompt_text,
    medium: row.medium,
    engine: row.engine,
    runtimeSeconds: row.runtime_seconds,
    aspectDefault: row.aspect_default,
    recipe: parseJsonValue(row.recipe),
    fixedReferences: toFixedReferenceSnapshots(
      parseJsonValue<FixedReferenceSnapshot[]>(row.fixed_references) ?? [],
    ),
    postProcessSpec: parseJsonValue<PostProcessSpec>(row.post_process_spec),
    specHash: row.spec_hash,
    changeNote: row.change_note,
    createdBy: row.created_by,
    createdByEmail: row.created_by_email,
    createdAt: iso(row.created_at) ?? '',
  }));
}

interface QcQueryRow {
  render_id: string;
  prompt_id: string;
  template_slug: string;
  prompt_title: string | null;
  prompt_title_ko: string | null;
  prompt_source: PromptSource | null;
  prompt_author_handle: string | null;
  prompt_medium: TemplateMedium | null;
  prompt_engine: string | null;
  prompt_status: PromptStatus | null;
  prompt_qc_status?: string | null;
  prompt_qc_closed_at?: Date | string | null;
  prompt_qc_closed_reason?: string | null;
  prompt_media: unknown;
  prompt_current_version: number | null;
  template_version: number;
  medium: TemplateMedium;
  engine: string;
  aspect: string;
  resolution: string | null;
  status: RenderStatus;
  cost_usd: number | string | null;
  error_code: string | null;
  error_message: string | null;
  user_id: string;
  tester_name: string | null;
  tester_email: string | null;
  has_input: boolean;
  has_result: boolean;
  has_poster: boolean;
  result_mime: string | null;
  director_spec: unknown;
  custom_text_inputs?: unknown;
  created_at: Date | string;
  finished_at: Date | string | null;
  verdict: QcVerdict | null;
  note: string | null;
  reviewer_id: string | null;
  reviewer_name: string | null;
  reviewer_email: string | null;
  reviewed_at: Date | string | null;
}

function isRenderSlotName(value: string): value is RenderSlot {
  return (ALL_RENDER_SLOTS as readonly string[]).includes(value);
}

async function loadQcSlotsMap(
  sql: SqlRunner,
  renderIds: readonly string[],
): Promise<Map<string, AdminRenderSlotSummary[]>> {
  const map = new Map<string, AdminRenderSlotSummary[]>();
  const validIds = renderIds.filter((id) => UUID_RE.test(id));
  if (validIds.length === 0) return map;
  const { rows: tableRows } = await sql.query<{ ready: boolean }>(
    `select to_regclass('public.render_slot_inputs') is not null as ready`,
  );
  if (tableRows[0]?.ready !== true) return map;

  const { rows } = await sql.query<{
    render_id: string;
    slot: string;
    deleted_at: Date | string | null;
  }>(
    `select render_id, slot, deleted_at
       from render_slot_inputs
      where render_id = any($1::uuid[])
      order by created_at asc`,
    [validIds],
  );
  for (const row of rows) {
    if (!isRenderSlotName(row.slot)) continue;
    const list = map.get(row.render_id) ?? [];
    list.push({
      slot: row.slot,
      available: row.deleted_at === null,
      deletedAt: iso(row.deleted_at),
    });
    map.set(row.render_id, list);
  }
  return map;
}

async function loadQcOutputsMap(
  sql: SqlRunner,
  renderIds: readonly string[],
): Promise<Map<string, QcRunOutputFrame[]>> {
  const map = new Map<string, QcRunOutputFrame[]>();
  const validIds = renderIds.filter((id) => UUID_RE.test(id));
  if (validIds.length === 0) return map;
  const { rows: tableRows } = await sql.query<{ ready: boolean }>(
    `select to_regclass('public.render_job_outputs') is not null as ready`,
  );
  if (tableRows[0]?.ready !== true) return map;

  const { rows } = await sql.query<{
    render_id: string;
    position: number;
    step_id: string;
    mime: string;
  }>(
    `select render_id, position, step_id, mime
       from render_job_outputs
      where render_id = any($1::uuid[])
      order by render_id, position asc`,
    [validIds],
  );
  for (const row of rows) {
    const list = map.get(row.render_id) ?? [];
    list.push({
      position: Number(row.position),
      stepId: row.step_id,
      mime: row.mime,
    });
    map.set(row.render_id, list);
  }
  return map;
}

async function loadQcReviewNotesMap(
  sql: SqlRunner,
  renderIds: readonly string[],
): Promise<Map<string, QcReviewNoteEntry[]>> {
  const map = new Map<string, QcReviewNoteEntry[]>();
  const validIds = renderIds.filter((id) => UUID_RE.test(id));
  if (validIds.length === 0) return map;
  if (!(await hasReviewNotesTable(sql))) return map;

  const { rows } = await sql.query<{
    id: string;
    render_id: string;
    verdict: QcVerdict;
    note: string;
    author_type: QcReviewAuthorType;
    author_id: string | null;
    author_label: string | null;
    created_at: Date | string;
  }>(
    `select n.id,
            n.render_id,
            n.verdict,
            n.note,
            n.author_type,
            n.author_id,
            coalesce(nullif(btrim(p.display_name), ''), nullif(btrim(n.author_label), ''), p.email) as author_label,
            n.created_at
       from template_qc_review_notes n
       left join profiles p on p.id = n.author_id
      where n.render_id = any($1::uuid[])
      order by n.render_id, n.created_at desc`,
    [validIds],
  );
  for (const row of rows) {
    const list = map.get(row.render_id) ?? [];
    list.push({
      id: row.id,
      verdict: row.verdict,
      note: row.note,
      authorType: row.author_type === 'ai' ? 'ai' : 'human',
      authorId: row.author_id ?? null,
      authorLabel: row.author_label ?? null,
      createdAt: iso(row.created_at) ?? '',
    });
    map.set(row.render_id, list);
  }
  return map;
}

function mapQcRunRow(
  row: QcQueryRow,
  slotsMap: ReadonlyMap<string, AdminRenderSlotSummary[]>,
  outputsMap: ReadonlyMap<string, QcRunOutputFrame[]>,
  notesMap: ReadonlyMap<string, QcReviewNoteEntry[]> = new Map(),
): TemplateQcRun {
  const existingNotes = notesMap.get(row.render_id);
  const reviewedAtIso = iso(row.reviewed_at);
  const fallbackNotes: QcReviewNoteEntry[] =
    existingNotes && existingNotes.length > 0
      ? existingNotes
      : row.verdict && reviewedAtIso
        ? [
            {
              id: row.render_id,
              verdict: row.verdict,
              note: row.note ?? '',
              authorType: 'human',
              authorId: row.reviewer_id ?? null,
              authorLabel: row.reviewer_name ?? row.reviewer_email ?? null,
              createdAt: reviewedAtIso,
            },
          ]
        : [];
  return {
    renderId: row.render_id,
    promptId: row.prompt_id,
    templateSlug: row.template_slug,
    templateVersion: Number(row.template_version) || 1,
    medium: row.medium,
    engine: row.engine,
    aspect: row.aspect,
    resolution: row.resolution,
    status: row.status,
    costUsd: num(row.cost_usd),
    errorCode: row.error_code,
    errorMessage: row.error_message,
    testerId: row.user_id,
    testerName: row.tester_name ?? null,
    testerEmail: row.tester_email,
    hasInput: Boolean(row.has_input),
    hasResult: Boolean(row.has_result),
    hasPoster: Boolean(row.has_poster),
    resultMime: row.result_mime,
    outputs: outputsMap.get(row.render_id) ?? [],
    directorSpec: parseDirectorSpecInput(parseJsonValue(row.director_spec)),
    customTextInputs: parseCustomTextInputsPayload(parseJsonValue(row.custom_text_inputs)),
    slots: slotsMap.get(row.render_id) ?? [],
    createdAt: iso(row.created_at) ?? '',
    finishedAt: iso(row.finished_at),
    verdict: row.verdict ?? null,
    note: row.note ?? '',
    reviewerId: row.reviewer_id ?? null,
    reviewerName: row.reviewer_name ?? null,
    reviewerEmail: row.reviewer_email ?? null,
    reviewedAt: reviewedAtIso,
    reviewNotes: fallbackNotes,
  };
}

export async function loadTemplateQcRunsForPrompt(sql: SqlRunner, promptId: string): Promise<TemplateQcRun[]> {
  if (!UUID_RE.test(promptId)) return [];
  if (!(await hasInternalTestCol(sql))) return [];
  const fullSchema = await templateQcVersionsSchemaReady(sql);
  const { rows } = await sql.query<QcQueryRow>(
    fullSchema
      ? `select j.id as render_id, j.template_id as prompt_id, j.template_slug,
                null::text as prompt_title, null::text as prompt_title_ko,
                null::text as prompt_source, null::text as prompt_author_handle,
                null::text as prompt_medium, null::text as prompt_engine,
                null::text as prompt_status, null::jsonb as prompt_media,
                null::int as prompt_current_version,
                coalesce(j.template_version, 1) as template_version,
                j.medium, j.engine, j.aspect, j.resolution, j.status,
                j.cost_usd, j.error_code, j.error_message, j.user_id,
                nullif(btrim(tester.display_name), '') as tester_name,
                tester.email as tester_email,
                (j.input_key is not null or (to_jsonb(j.*)->>'identity_selfie_id') is not null) as has_input,
                (j.result_key is not null) as has_result,
                ((to_jsonb(j.*)->>'poster_key') is not null) as has_poster,
                j.result_mime,
                to_jsonb(j.*)->'director_spec' as director_spec,
                to_jsonb(j.*)->'custom_text_inputs' as custom_text_inputs,
                j.created_at, j.finished_at,
                qc.verdict, qc.note, qc.reviewer_id,
                nullif(btrim(reviewer.display_name), '') as reviewer_name,
                reviewer.email as reviewer_email, qc.reviewed_at
           from render_jobs j
           left join profiles tester on tester.id = j.user_id
           left join template_qc_reviews qc on qc.render_id = j.id
           left join profiles reviewer on reviewer.id = qc.reviewer_id
          where j.template_id = $1
            and j.is_internal_test = true
          order by j.created_at desc
          limit 100`
      : `select j.id as render_id, j.template_id as prompt_id, j.template_slug,
                null::text as prompt_title, null::text as prompt_title_ko,
                null::text as prompt_source, null::text as prompt_author_handle,
                null::text as prompt_medium, null::text as prompt_engine,
                null::text as prompt_status, null::jsonb as prompt_media,
                null::int as prompt_current_version,
                1 as template_version,
                j.medium, j.engine, j.aspect, j.resolution, j.status,
                j.cost_usd, j.error_code, j.error_message, j.user_id,
                nullif(btrim(tester.display_name), '') as tester_name,
                tester.email as tester_email,
                (j.input_key is not null or (to_jsonb(j.*)->>'identity_selfie_id') is not null) as has_input,
                (j.result_key is not null) as has_result,
                ((to_jsonb(j.*)->>'poster_key') is not null) as has_poster,
                j.result_mime,
                to_jsonb(j.*)->'director_spec' as director_spec,
                to_jsonb(j.*)->'custom_text_inputs' as custom_text_inputs,
                j.created_at, j.finished_at,
                null::text as verdict, null::text as note, null::uuid as reviewer_id,
                null::text as reviewer_name, null::text as reviewer_email, null::timestamptz as reviewed_at
           from render_jobs j
           left join profiles tester on tester.id = j.user_id
          where j.template_id = $1
            and j.is_internal_test = true
          order by j.created_at desc
          limit 100`,
    [promptId],
  );
  const renderIds = rows.map((r) => r.render_id);
  const [slotsMap, outputsMap, notesMap] = await Promise.all([
    loadQcSlotsMap(sql, renderIds),
    loadQcOutputsMap(sql, renderIds),
    loadQcReviewNotesMap(sql, renderIds),
  ]);
  return rows.map((row) => mapQcRunRow(row, slotsMap, outputsMap, notesMap));
}

function matchesResolutionFilter(
  run: TemplateQcRun,
  resolution: QcBoardFilter['resolution'],
): boolean {
  if (resolution === 'all') return true;
  if (resolution === 'image') return run.medium === 'image';
  return run.medium === 'video' && (run.resolution ?? '720p') === resolution;
}

export async function loadTemplateQcBoard(sql: SqlRunner, filter: QcBoardFilter): Promise<TemplateQcBoard> {
  const empty: TemplateQcBoard = {
    groups: [],
    originCounts: { all: 0, internal: 0, maker: 0 },
    mediumCounts: { all: 0, video: 0, image: 0 },
    mediumTemplateCounts: { all: 0, video: 0, image: 0 },
    liveCounts: { all: 0, live: 0, unlisted: 0 },
    counts: { all: 0, unreviewed: 0, pass: 0, fail: 0, hold: 0 },
    totalRuns: 0,
    failedCount: 0,
    totalTemplates: 0,
    liveTemplateCount: 0,
    unlistedTemplateCount: 0,
  };
  if (!(await hasInternalTestCol(sql))) return empty;
  const fullSchema = await templateQcVersionsSchemaReady(sql);
  const { rows } = await sql.query<QcQueryRow>(
    fullSchema
      ? `select j.id as render_id, j.template_id as prompt_id,
                coalesce(pi.slug, j.template_slug) as template_slug,
                pi.title as prompt_title, pi.title_ko as prompt_title_ko,
                coalesce(pi.source, 'yagi') as prompt_source,
                pi.author_handle as prompt_author_handle,
                pi.medium as prompt_medium, pi.engine as prompt_engine,
                pi.status as prompt_status,
                to_jsonb(pi.*)->>'qc_status' as prompt_qc_status,
                to_jsonb(pi.*)->>'qc_closed_at' as prompt_qc_closed_at,
                to_jsonb(pi.*)->>'qc_closed_reason' as prompt_qc_closed_reason,
                pi.media as prompt_media,
                coalesce(pi.version_number, 1) as prompt_current_version,
                coalesce(j.template_version, 1) as template_version,
                j.medium, j.engine, j.aspect, j.resolution, j.status,
                j.cost_usd, j.error_code, j.error_message, j.user_id,
                nullif(btrim(tester.display_name), '') as tester_name,
                tester.email as tester_email,
                (j.input_key is not null or (to_jsonb(j.*)->>'identity_selfie_id') is not null) as has_input,
                (j.result_key is not null) as has_result,
                ((to_jsonb(j.*)->>'poster_key') is not null) as has_poster,
                j.result_mime,
                to_jsonb(j.*)->'director_spec' as director_spec,
                to_jsonb(j.*)->'custom_text_inputs' as custom_text_inputs,
                j.created_at, j.finished_at,
                qc.verdict, qc.note, qc.reviewer_id,
                nullif(btrim(reviewer.display_name), '') as reviewer_name,
                reviewer.email as reviewer_email, qc.reviewed_at
           from render_jobs j
           left join prompt_items pi on pi.id = j.template_id
           left join profiles tester on tester.id = j.user_id
           left join template_qc_reviews qc on qc.render_id = j.id
           left join profiles reviewer on reviewer.id = qc.reviewer_id
          where j.is_internal_test = true
            and (to_jsonb(pi.*)->>'deleted_at') is null
          order by j.created_at desc
          limit 400`
      : `select j.id as render_id, j.template_id as prompt_id,
                coalesce(pi.slug, j.template_slug) as template_slug,
                pi.title as prompt_title, pi.title_ko as prompt_title_ko,
                coalesce(pi.source, 'yagi') as prompt_source,
                pi.author_handle as prompt_author_handle,
                pi.medium as prompt_medium, pi.engine as prompt_engine,
                pi.status as prompt_status,
                to_jsonb(pi.*)->>'qc_status' as prompt_qc_status,
                to_jsonb(pi.*)->>'qc_closed_at' as prompt_qc_closed_at,
                to_jsonb(pi.*)->>'qc_closed_reason' as prompt_qc_closed_reason,
                pi.media as prompt_media,
                1 as prompt_current_version,
                1 as template_version,
                j.medium, j.engine, j.aspect, j.resolution, j.status,
                j.cost_usd, j.error_code, j.error_message, j.user_id,
                nullif(btrim(tester.display_name), '') as tester_name,
                tester.email as tester_email,
                (j.input_key is not null or (to_jsonb(j.*)->>'identity_selfie_id') is not null) as has_input,
                (j.result_key is not null) as has_result,
                ((to_jsonb(j.*)->>'poster_key') is not null) as has_poster,
                j.result_mime,
                to_jsonb(j.*)->'director_spec' as director_spec,
                to_jsonb(j.*)->'custom_text_inputs' as custom_text_inputs,
                j.created_at, j.finished_at,
                null::text as verdict, null::text as note, null::uuid as reviewer_id,
                null::text as reviewer_name, null::text as reviewer_email, null::timestamptz as reviewed_at
           from render_jobs j
           left join prompt_items pi on pi.id = j.template_id
           left join profiles tester on tester.id = j.user_id
          where j.is_internal_test = true
            and (to_jsonb(pi.*)->>'deleted_at') is null
          order by j.created_at desc
          limit 400`,
  );

  const emptySlots = new Map<string, AdminRenderSlotSummary[]>();
  const emptyOutputs = new Map<string, QcRunOutputFrame[]>();
  const q = filter.query.trim().toLowerCase();
  const originFilter = filter.origin ?? 'all';
  const mediumFilter = filter.medium ?? 'all';
  const liveFilter = filter.live ?? 'all';
  const includeFailed = filter.includeFailed === true;

  const queryMatched = rows.filter((row) => {
    if (!q) return true;
    const hay = [
      row.template_slug,
      row.prompt_title ?? '',
      row.prompt_title_ko ?? '',
      row.prompt_author_handle ?? '',
      row.tester_name ?? '',
      row.tester_email ?? '',
      row.render_id,
    ]
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  });

  const matchesOrigin = (row: QcQueryRow): boolean => {
    const src = row.prompt_source === 'community' ? 'community' : 'yagi';
    if (originFilter === 'internal') return src === 'yagi';
    if (originFilter === 'maker') return src === 'community';
    return true;
  };

  const matchesActiveRowFilters = (row: QcQueryRow): boolean => {
    if (!matchesOrigin(row)) return false;
    const rowMedium = row.prompt_medium ?? row.medium;
    if (mediumFilter !== 'all' && rowMedium !== mediumFilter) return false;
    if (mediumFilter !== 'image') {
      const run = mapQcRunRow(row, emptySlots, emptyOutputs);
      if (!matchesResolutionFilter(run, filter.resolution)) return false;
    }
    if (liveFilter !== 'all') {
      const isLive = row.prompt_status === 'published';
      if (liveFilter === 'live' ? !isLive : isLive) return false;
    }
    if (filter.verdict === 'unreviewed') return !row.verdict;
    if (filter.verdict !== 'all') return row.verdict === filter.verdict;
    return true;
  };

  const failedCount = queryMatched.filter(
    (row) => row.status === 'failed' && matchesActiveRowFilters(row),
  ).length;

  const visibleQueryMatched = includeFailed
    ? queryMatched
    : queryMatched.filter((row) => row.status !== 'failed');

  const originTemplatesAll = new Set<string>();
  const originTemplatesInternal = new Set<string>();
  const originTemplatesMaker = new Set<string>();
  for (const row of visibleQueryMatched) {
    originTemplatesAll.add(row.prompt_id);
    if (row.prompt_source === 'community') originTemplatesMaker.add(row.prompt_id);
    else originTemplatesInternal.add(row.prompt_id);
  }
  const originCounts = {
    all: originTemplatesAll.size,
    internal: originTemplatesInternal.size,
    maker: originTemplatesMaker.size,
  };

  const originMatched = visibleQueryMatched.filter(matchesOrigin);

  const mediumCounts = { all: 0, video: 0, image: 0 };
  const templateIdsAll = new Set<string>();
  const templateIdsVideo = new Set<string>();
  const templateIdsImage = new Set<string>();
  for (const row of originMatched) {
    const rowMedium = row.prompt_medium ?? row.medium;
    mediumCounts.all += 1;
    templateIdsAll.add(row.prompt_id);
    if (rowMedium === 'image') {
      mediumCounts.image += 1;
      templateIdsImage.add(row.prompt_id);
    } else {
      mediumCounts.video += 1;
      templateIdsVideo.add(row.prompt_id);
    }
  }
  const mediumTemplateCounts = {
    all: templateIdsAll.size,
    video: templateIdsVideo.size,
    image: templateIdsImage.size,
  };

  const baseMatched = originMatched.filter((row) => {
    const rowMedium = row.prompt_medium ?? row.medium;
    if (mediumFilter !== 'all' && rowMedium !== mediumFilter) return false;
    const run = mapQcRunRow(row, emptySlots, emptyOutputs);
    if (mediumFilter !== 'image' && !matchesResolutionFilter(run, filter.resolution)) return false;
    return true;
  });

  const liveCounts = { all: 0, live: 0, unlisted: 0 };
  for (const row of baseMatched) {
    liveCounts.all += 1;
    if (row.prompt_status === 'published') liveCounts.live += 1;
    else liveCounts.unlisted += 1;
  }

  const liveMatched = baseMatched.filter((row) => {
    if (liveFilter === 'all') return true;
    const isLive = row.prompt_status === 'published';
    return liveFilter === 'live' ? isLive : !isLive;
  });

  const counts = { all: 0, unreviewed: 0, pass: 0, fail: 0, hold: 0 };
  for (const row of liveMatched) {
    counts.all += 1;
    if (!row.verdict) counts.unreviewed += 1;
    else if (row.verdict === 'pass') counts.pass += 1;
    else if (row.verdict === 'fail') counts.fail += 1;
    else if (row.verdict === 'hold') counts.hold += 1;
  }

  const verdictMatched = liveMatched.filter((row) => {
    if (filter.verdict === 'all') return true;
    if (filter.verdict === 'unreviewed') return !row.verdict;
    return row.verdict === filter.verdict;
  });

  const filteredIds = verdictMatched.map((r) => r.render_id);
  const [slotsMap, outputsMap, notesMap] = await Promise.all([
    loadQcSlotsMap(sql, filteredIds),
    loadQcOutputsMap(sql, filteredIds),
    loadQcReviewNotesMap(sql, filteredIds),
  ]);

  const byPrompt = new Map<string, TemplateQcGroup>();
  let totalRuns = 0;
  for (const row of verdictMatched) {
    const run = mapQcRunRow(row, slotsMap, outputsMap, notesMap);
    totalRuns += 1;
    let group = byPrompt.get(row.prompt_id);
    if (!group) {
      const preview = resolveAdminTemplatePreview(row.prompt_id, row.prompt_media);
      group = {
        promptId: row.prompt_id,
        slug: row.template_slug,
        title: row.prompt_title ?? row.template_slug,
        titleKo: row.prompt_title_ko,
        source: row.prompt_source === 'community' ? 'community' : 'yagi',
        authorHandle: row.prompt_author_handle ?? null,
        medium: row.prompt_medium ?? run.medium,
        engine: row.prompt_engine ?? run.engine,
        status: row.prompt_status ?? 'pending',
        ...(isPromptQcStatus(row.prompt_qc_status) ? { qcStatus: row.prompt_qc_status } : {}),
        qcClosedAt: row.prompt_qc_closed_at
          ? row.prompt_qc_closed_at instanceof Date
            ? row.prompt_qc_closed_at.toISOString()
            : row.prompt_qc_closed_at
          : null,
        qcClosedReason: row.prompt_qc_closed_reason ?? null,
        currentVersion: Number(row.prompt_current_version) || 1,
        templateVideoUrl: preview.videoUrl,
        templatePosterUrl: preview.posterUrl,
        templateGalleryUrls: resolveAdminTemplateGallery(row.prompt_id, row.prompt_media),
        latestVerdict: run.verdict,
        latestRunAt: run.createdAt,
        hasFailInCurrentVersion: false,
        runs: [],
      };
      byPrompt.set(row.prompt_id, group);
    }
    if (run.verdict && !group.latestVerdict) {
      group.latestVerdict = run.verdict;
    }
    if (run.verdict === 'fail' && run.templateVersion === group.currentVersion) {
      group.hasFailInCurrentVersion = true;
    }
    group.runs.push(run);
  }

  const sortMode = filter.sort ?? 'latest';
  const unreviewedScore = (group: TemplateQcGroup) =>
    group.runs.filter((run) => !run.verdict).length;
  const failScore = (group: TemplateQcGroup) =>
    group.runs.filter((run) => run.verdict === 'fail').length;
  const urgencyRank = (group: TemplateQcGroup): number => {
    if (group.qcStatus === 'closed') return 0;
    if (group.qcStatus === 'needs_human' || group.hasFailInCurrentVersion) return 1;
    if (group.status === 'pending' || group.qcStatus === 'pending') return 2;
    return 3;
  };

  const groups = [...byPrompt.values()].sort((a, b) => {
    if (sortMode === 'unreviewed') {
      const diff = unreviewedScore(b) - unreviewedScore(a);
      if (diff !== 0) return diff;
    } else if (sortMode === 'fail') {
      const curDiff = Number(b.hasFailInCurrentVersion) - Number(a.hasFailInCurrentVersion);
      if (curDiff !== 0) return curDiff;
      const failDiff = failScore(b) - failScore(a);
      if (failDiff !== 0) return failDiff;
    } else if (sortMode === 'name') {
      const nameA = a.titleKo ?? a.title;
      const nameB = b.titleKo ?? b.title;
      const cmp = nameA.localeCompare(nameB, 'ko');
      if (cmp !== 0) return cmp;
    } else {
      const rankDiff = urgencyRank(a) - urgencyRank(b);
      if (rankDiff !== 0) return rankDiff;
    }
    return b.latestRunAt.localeCompare(a.latestRunAt);
  });
  const liveTemplateCount = groups.filter((g) => g.status === 'published').length;
  const unlistedTemplateCount = groups.length - liveTemplateCount;
  return {
    groups,
    originCounts,
    mediumCounts,
    mediumTemplateCounts,
    liveCounts,
    counts,
    totalRuns,
    failedCount,
    totalTemplates: groups.length,
    liveTemplateCount,
    unlistedTemplateCount,
  };
}

export type DeleteFailedQcRunError =
  | 'notFound'
  | 'not_available_yet'
  | 'not_internal_test'
  | 'not_failed'
  | 'referenced';

export type DeleteFailedQcRunResult =
  | { ok: true; renderId: string; cleanedKeys: number }
  | { ok: false; code: DeleteFailedQcRunError };

export type PurgeFailedQcRunsResult =
  | {
      ok: true;
      deletedCount: number;
      skippedCount: number;
      deletedIds: string[];
      cleanedKeys: number;
    }
  | { ok: false; code: 'not_available_yet' };

function collectRecipeStepKeys(state: unknown, renderId: string): string[] {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return [];
  const steps = (state as { steps?: unknown }).steps;
  if (!steps || typeof steps !== 'object' || Array.isArray(steps)) return [];
  const keys: string[] = [];
  for (const step of Object.values(steps as Record<string, unknown>)) {
    if (!step || typeof step !== 'object' || Array.isArray(step)) continue;
    const key = (step as { key?: unknown }).key;
    if (typeof key === 'string' && key.startsWith(`${renderId}/`)) {
      keys.push(key);
    }
  }
  return keys;
}

/**
 * Explicitly deletes ONE failed internal staff QC run (`is_internal_test = true AND status = 'failed'`)
 * after verifying zero external payment/settlement/platform/subscription/brand/feedback references,
 * followed by best-effort R2/local object cleanup for files under `{renderId}/`.
 */
export async function deleteFailedInternalQcRun(
  sql: SqlRunner,
  store: RenderStore,
  renderId: string,
): Promise<DeleteFailedQcRunResult> {
  if (!UUID_RE.test(renderId)) return { ok: false, code: 'notFound' };
  if (!(await hasInternalTestCol(sql))) return { ok: false, code: 'not_available_yet' };

  const deleted = await sql.transaction(
    async (
      tx,
    ): Promise<
      | { ok: true; keys: string[] }
      | { ok: false; code: DeleteFailedQcRunError }
    > => {
      const { rows } = await tx.query<{
        id: string;
        is_internal_test: boolean;
        status: RenderStatus;
        input_key: string | null;
        result_key: string | null;
        poster_key: string | null;
      }>(
        `select id, is_internal_test, status, input_key, result_key,
                (to_jsonb(render_jobs.*)->>'poster_key') as poster_key
           from render_jobs
          where id = $1
            for update`,
        [renderId],
      );
      const job = rows[0];
      if (!job) return { ok: false, code: 'notFound' };
      if (!job.is_internal_test) return { ok: false, code: 'not_internal_test' };
      if (job.status !== 'failed') return { ok: false, code: 'not_failed' };

      const { rows: tableRows } = await tx.query<{
        billing_payments: boolean;
        platform_settlements: boolean;
        platform_claims: boolean;
        platform_credit_ledger: boolean;
        platform_redemptions: boolean;
        platform_ratings: boolean;
        creator_subscription_renders: boolean;
        brand_production_reservations: boolean;
        store_iap_transactions: boolean;
        brand_template_seat_usages: boolean;
        render_feedback: boolean;
        render_job_outputs: boolean;
        render_job_recipes: boolean;
        render_slot_inputs: boolean;
        render_job_post_processes: boolean;
      }>(
        `select
           to_regclass('public.billing_payments') is not null as billing_payments,
           to_regclass('public.platform_settlements') is not null as platform_settlements,
           to_regclass('public.platform_claims') is not null as platform_claims,
           to_regclass('public.platform_credit_ledger') is not null as platform_credit_ledger,
           to_regclass('public.platform_redemptions') is not null as platform_redemptions,
           to_regclass('public.platform_ratings') is not null as platform_ratings,
           to_regclass('public.creator_subscription_renders') is not null as creator_subscription_renders,
           to_regclass('public.brand_production_reservations') is not null as brand_production_reservations,
           to_regclass('public.store_iap_transactions') is not null as store_iap_transactions,
           to_regclass('public.brand_template_seat_usages') is not null as brand_template_seat_usages,
           to_regclass('public.render_feedback') is not null as render_feedback,
           to_regclass('public.render_job_outputs') is not null as render_job_outputs,
           to_regclass('public.render_job_recipes') is not null as render_job_recipes,
           to_regclass('public.render_slot_inputs') is not null as render_slot_inputs,
           to_regclass('public.render_job_post_processes') is not null as render_job_post_processes`,
      );
      const t = tableRows[0]!;

      const checks: Array<[boolean, string]> = [
        [t.billing_payments, `select 1 from billing_payments where render_id = $1 or render_ref = $1 limit 1`],
        [t.platform_settlements, `select 1 from platform_settlements where render_id = $1 limit 1`],
        [t.platform_claims, `select 1 from platform_claims where render_id = $1 limit 1`],
        [t.platform_credit_ledger, `select 1 from platform_credit_ledger where render_id = $1 limit 1`],
        [t.platform_redemptions, `select 1 from platform_redemptions where render_id = $1 limit 1`],
        [t.platform_ratings, `select 1 from platform_ratings where render_id = $1 limit 1`],
        [t.creator_subscription_renders, `select 1 from creator_subscription_renders where render_ref = $1 limit 1`],
        [t.brand_production_reservations, `select 1 from brand_production_reservations where render_id = $1 limit 1`],
        [t.store_iap_transactions, `select 1 from store_iap_transactions where render_id = $1 limit 1`],
        [t.brand_template_seat_usages, `select 1 from brand_template_seat_usages where render_job_id = $1 limit 1`],
        [t.render_feedback, `select 1 from render_feedback where render_id = $1 limit 1`],
      ];

      for (const [existsTable, queryText] of checks) {
        if (!existsTable) continue;
        const { rows: refRows } = await tx.query<{ '?column?': number }>(queryText, [renderId]);
        if (refRows.length > 0) {
          return { ok: false, code: 'referenced' };
        }
      }

      const keySet = new Set<string>();
      for (const rawKey of [job.input_key, job.result_key, job.poster_key]) {
        if (typeof rawKey === 'string' && rawKey.startsWith(`${renderId}/`)) {
          keySet.add(rawKey);
        }
      }

      if (t.render_job_outputs) {
        const { rows: outRows } = await tx.query<{ storage_key: string }>(
          `select storage_key from render_job_outputs where render_id = $1`,
          [renderId],
        );
        for (const out of outRows) {
          if (out.storage_key.startsWith(`${renderId}/`)) keySet.add(out.storage_key);
        }
      }

      if (t.render_job_recipes) {
        const { rows: recipeRows } = await tx.query<{ state: unknown }>(
          `select state from render_job_recipes where render_id = $1`,
          [renderId],
        );
        for (const rec of recipeRows) {
          for (const stepKey of collectRecipeStepKeys(parseJsonValue(rec.state), renderId)) {
            keySet.add(stepKey);
          }
        }
      }

      if (t.render_slot_inputs) {
        const { rows: slotRows } = await tx.query<{ storage_key: string; deleted_at: Date | null }>(
          `select storage_key, deleted_at from render_slot_inputs where render_id = $1`,
          [renderId],
        );
        for (const slot of slotRows) {
          if (slot.deleted_at === null && slot.storage_key.startsWith(`${renderId}/`)) {
            keySet.add(slot.storage_key);
          }
        }
        await tx.query(`delete from render_slot_inputs where render_id = $1`, [renderId]);
      }

      if (t.render_job_post_processes) {
        const { rows: ppRows } = await tx.query<{ source_key: string | null; output_key: string | null }>(
          `select source_key, output_key from render_job_post_processes where render_id = $1`,
          [renderId],
        );
        for (const pp of ppRows) {
          if (pp.source_key && pp.source_key.startsWith(`${renderId}/`)) keySet.add(pp.source_key);
          if (pp.output_key && pp.output_key.startsWith(`${renderId}/`)) keySet.add(pp.output_key);
        }
      }

      const { rows: delRows } = await tx.query<{ id: string }>(
        `delete from render_jobs
          where id = $1
            and is_internal_test = true
            and status = 'failed'
          returning id`,
        [renderId],
      );
      if (delRows.length === 0) return { ok: false, code: 'notFound' };
      return { ok: true, keys: [...keySet] };
    },
  );

  if (!deleted.ok) return deleted;

  let cleanedKeys = 0;
  if (typeof store.delete === 'function') {
    for (const key of deleted.keys) {
      if (!key.startsWith(`${renderId}/`)) continue;
      try {
        await store.delete(key);
        cleanedKeys += 1;
      } catch (error) {
        console.warn(`[admin-qc] best-effort storage cleanup failed for ${key}`, error);
      }
    }
  }
  return { ok: true, renderId, cleanedKeys };
}

/**
 * Bulk-deletes failed internal staff QC runs (`is_internal_test = true AND status = 'failed'`),
 * skipping any referenced or ineligible runs without aborting remaining deletions.
 */
export async function purgeFailedInternalQcRuns(
  sql: SqlRunner,
  store: RenderStore,
  options?: { renderIds?: readonly string[] },
): Promise<PurgeFailedQcRunsResult> {
  if (!(await hasInternalTestCol(sql))) return { ok: false, code: 'not_available_yet' };

  let candidateIds: string[];
  if (options?.renderIds) {
    candidateIds = [...new Set(options.renderIds.filter((id) => UUID_RE.test(id)))].slice(0, 200);
  } else {
    const { rows } = await sql.query<{ id: string }>(
      `select id
         from render_jobs
        where is_internal_test = true
          and status = 'failed'
        order by created_at desc
        limit 200`,
    );
    candidateIds = rows.map((r) => r.id);
  }

  const deletedIds: string[] = [];
  let skippedCount = 0;
  let cleanedKeys = 0;

  for (const id of candidateIds) {
    const res = await deleteFailedInternalQcRun(sql, store, id);
    if (res.ok) {
      deletedIds.push(res.renderId);
      cleanedKeys += res.cleanedKeys;
    } else {
      skippedCount += 1;
    }
  }

  return {
    ok: true,
    deletedCount: deletedIds.length,
    skippedCount,
    deletedIds,
    cleanedKeys,
  };
}

interface QcTestableTemplateRow {
  id: string;
  slug: string;
  title: string;
  title_ko: string | null;
  source: PromptSource | null;
  author_handle: string | null;
  status: PromptStatus;
  medium: TemplateMedium;
  engine: string | null;
  runtime_seconds: number | null;
  aspect_default: string | null;
  media: unknown;
  prompt_text: string;
  cast_kind: string | null;
  version_number: number | null;
  recipe: unknown;
  keyframes: unknown;
  text_inputs?: unknown;
  post_process_spec?: unknown;
  look?: string | null;
}

export function findUnattachedTemplateRefs(args: {
  templateId: string;
  medium: TemplateMedium;
  cast: TemplateCast;
  engine: string | null;
  promptText: string;
  hasRecipe: boolean;
  fixedRefs: ReadonlyArray<{
    assetId: string;
    kind: StudioRefKind;
    role: StudioRefRole;
    label: string;
    durationSeconds?: number | null;
    reusable?: boolean;
  }>;
  media: unknown;
  postProcessSpec: unknown;
}): string[] {
  if (args.medium !== 'video' || args.hasRecipe) return [];

  const slotPlan = computeTemplateReferenceSlots({ cast: args.cast, items: args.fixedRefs });
  let images = slotPlan.customerImageCount + slotPlan.imageCount;
  if (args.fixedRefs.length === 0) {
    images += fixedVideoReferenceUrls(args.templateId, 'https://twings.app').length;
  }
  const videos = slotPlan.videoCount;
  let audios = slotPlan.audioCount;

  const resolvedEngine = resolveEngine(args.engine, 'video');
  const postProcessRaw = parseJsonValue(args.postProcessSpec);
  const pp = postProcessRaw !== null ? PostProcessSpecSchema.safeParse(postProcessRaw) : null;
  const replacesAudio = Boolean(pp?.success && pp.data.enabled && pp.data.audio?.mode === 'replace');
  const parsedMedia = parsePromptMedia(parseJsonValue(args.media));
  if (
    audios === 0 &&
    !isKlingEngine(resolvedEngine) &&
    !replacesAudio &&
    parsedMedia.audio?.bucket === 'public-content' &&
    Boolean(parsedMedia.audio.published_key)
  ) {
    audios = 1;
  }

  const built = buildRenderPrompt({
    promptText: args.promptText,
    medium: 'video',
    hasPhoto: true,
    cast: args.cast,
  });
  const counts = { images, videos, audios };
  const rewritten = toSunraReferenceSyntax(built.text, counts);
  const missing = unattachedReferences(rewritten, counts);
  return Array.from(new Set(missing));
}

/**
 * Loads personal templates (`pending` + `archived` + `published`) ready for staff QC testing, projected with
 * consumer-identical aspect, resolution (480p Draft first when supported), cast, lock, styling, and
 * edit-headroom controls.
 */
export async function loadQcTestableTemplates(
  sql: SqlRunner,
  locale: Locale,
  dict: Dictionary,
): Promise<QcTestableTemplate[]> {
  const hasRecipes = await recipeSchemaReady(sql);
  const { rows } = await sql.query<QcTestableTemplateRow>(
    `select id, slug, title, title_ko, source, author_handle, status, medium, engine, runtime_seconds, aspect_default, media, prompt_text,
            coalesce(to_jsonb(prompt_items.*)->>'cast_kind', 'solo') as cast_kind,
            coalesce((to_jsonb(prompt_items.*)->>'version_number')::int, 1) as version_number,
            to_jsonb(prompt_items.*)->'recipe' as recipe,
            to_jsonb(prompt_items.*)->'keyframes' as keyframes,
            to_jsonb(prompt_items.*)->'text_inputs' as text_inputs,
            to_jsonb(prompt_items.*)->'post_process_spec' as post_process_spec,
            coalesce(to_jsonb(prompt_items.*)->>'look', 'any') as look
       from prompt_items
      where audience <> 'brand'
        and status in ('pending', 'published', 'archived')
        and (to_jsonb(prompt_items.*)->>'deleted_at') is null
      order by (coalesce(to_jsonb(prompt_items.*)->>'qc_status', '') = 'closed') desc,
               (status = 'pending') desc,
               (status = 'published') asc,
               featured desc,
               published_at desc nulls last,
               created_at desc,
               slug asc
      limit 200`,
  );

  const fixedRefsByPrompt = new Map<
    string,
    Array<{
      assetId: string;
      kind: StudioRefKind;
      role: StudioRefRole;
      label: string;
      durationSeconds: number | null;
      reusable: boolean;
    }>
  >();
  if (rows.length > 0 && (await studioReferencesSchemaReady(sql))) {
    const promptIds = rows.map((row) => row.id);
    const { rows: refRows } = await sql
      .query<{
        prompt_id: string;
        asset_id: string;
        kind: StudioRefKind;
        role: StudioRefRole;
        label: string;
        duration_seconds: number | string | null;
        reusable: boolean;
      }>(
        `select r.prompt_id, r.asset_id, a.kind, a.role, a.label, a.duration_seconds, a.reusable
           from prompt_item_references r
           join studio_reference_assets a on a.id = r.asset_id
          where r.prompt_id = any($1::uuid[])
            and a.archived_at is null
          order by r.prompt_id, r.position asc`,
        [promptIds],
      )
      .catch(() => ({ rows: [] }));
    for (const ref of refRows) {
      const list = fixedRefsByPrompt.get(ref.prompt_id) ?? [];
      list.push({
        assetId: ref.asset_id,
        kind: ref.kind,
        role: ref.role,
        label: ref.label,
        durationSeconds: num(ref.duration_seconds),
        reusable: Boolean(ref.reusable),
      });
      fixedRefsByPrompt.set(ref.prompt_id, list);
    }
  }

  const items: QcTestableTemplate[] = [];
  for (const row of rows) {
    const cast = toTemplateCast(row.cast_kind);
    const parsedRecipe =
      hasRecipes && row.recipe !== null && row.recipe !== undefined
        ? parseRecipe(row.recipe, { studio: true })
        : null;
    const recipe = parsedRecipe?.ok ? parsedRecipe.recipe : null;
    const makeInputs = makeInputsFrom({ cast }, recipe);
    if (makeInputs === null) continue;

    const resolvedEngine = resolveEngine(row.engine, row.medium);
    let resolutions: Array<{ id: string; label: string }> = [];
    if (row.medium === 'video') {
      const supported = recipe
        ? recipeSubscriptionResolutions(recipe)
        : videoResolutions(
            videoModelForEngine(
              isVideoEngine(resolvedEngine) ? resolvedEngine : null,
              row.runtime_seconds ?? 5,
            ).model,
          );
      const candidates: string[] = [];
      if (supported.includes('480p')) candidates.push('480p');
      if (supported.includes('720p')) candidates.push('720p');
      if (supported.includes('1080p')) candidates.push('1080p');
      if (candidates.length === 0) candidates.push('720p');
      resolutions = candidates.map((res) => ({
        id: res,
        label:
          res === '480p' || res === '720p' || res === '1080p'
            ? dict.adminConsole.promptsQc.resolutions[res]
            : res,
      }));
    }

    const parsedLocks = parseTemplateLocks(row.prompt_text);
    const locks = parsedLocks.any ? publicLocks(parsedLocks) : null;
    const styling = templateCardStyling({
      promptText: row.prompt_text,
      recipe: hasRecipes ? row.recipe : null,
      recipeReady: hasRecipes && row.recipe !== null,
      cast,
    });
    const storedKf = parseVideoKeyframes(parseJsonValue(row.keyframes) ?? null);
    const { marks } = splitKeyframes(storedKf ?? []);
    const declares = locks !== null || styling !== null;
    const partsView = declares
      ? visibleTemplateParts(
          templatePartsView({
            locks,
            styling,
            marks: row.medium === 'video' ? marks : [],
            copy: dict.editSheet,
            locale,
          }),
        )
      : [];
    const partsAllLocked = locks?.all === true;
    const rowsForCard = declares && (partsView.length > 0 || partsAllLocked) ? partRows(partsView) : [];

    const lengthInput =
      row.medium === 'video'
        ? {
            promptText: row.prompt_text,
            recipe: hasRecipes ? row.recipe : null,
            recipeReady: hasRecipes && row.recipe !== null,
            medium: row.medium,
            engine: row.engine,
            runtimeSeconds: row.runtime_seconds,
            cast,
          }
        : null;
    const editsClosed = lengthInput ? templateEditsClosed(lengthInput) : false;
    const editRoom = lengthInput ? templateEditRoom(lengthInput) : null;
    const preview = resolveAdminTemplatePreview(row.id, row.media);
    const galleryUrls = resolveAdminTemplateGallery(row.id, row.media);
    const qcCost = estimateTemplateQcCost({
      medium: row.medium,
      engine: row.engine,
      runtimeSeconds: row.runtime_seconds,
      aspectDefault: row.aspect_default,
      recipe,
      imageFrames: row.medium === 'image' ? Math.max(1, galleryUrls.length) : 1,
    });
    const unattachedRefs = findUnattachedTemplateRefs({
      templateId: row.id,
      medium: row.medium,
      cast,
      engine: row.engine,
      promptText: row.prompt_text,
      hasRecipe: Boolean(recipe),
      fixedRefs: fixedRefsByPrompt.get(row.id) ?? [],
      media: row.media,
      postProcessSpec: row.post_process_spec ?? null,
    });

    items.push({
      id: row.id,
      slug: row.slug,
      title: row.title,
      titleKo: row.title_ko,
      source: row.source === 'community' ? 'community' : 'yagi',
      authorHandle: row.author_handle ?? null,
      status: row.status,
      medium: row.medium,
      engine: row.engine,
      currentVersion: Number(row.version_number) || 1,
      runtimeSeconds: row.runtime_seconds,
      cast,
      defaultAspect: row.aspect_default ?? defaultAspect(row.medium),
      aspects: aspectsForMedium(row.medium).map((id) => ({
        id,
        label: dict.templates.aspects[id as keyof typeof dict.templates.aspects] ?? id,
      })),
      resolutions,
      castInputs: {
        selfie: makeInputs.selfie,
        pet: makeInputs.pet,
        partner: makeInputs.partner,
      },
      locks,
      styling,
      partRows: rowsForCard,
      partsAllLocked,
      editsClosed,
      editRoom,
      templateVideoUrl: preview.videoUrl,
      templatePosterUrl: preview.posterUrl,
      templateGalleryUrls: galleryUrls,
      textInputs: toPublicTemplateTextInputs(parseTemplateTextInputs(row.text_inputs)),
      look: row.look === 'female' || row.look === 'male' ? row.look : 'any',
      estimatedQcUsd: qcCost.estimatedUsd,
      estimatedQcKrw: qcCost.estimatedKrw,
      unattachedRefs,
    });
  }
  return items;
}

export async function loadTemplateQcSummaryMap(sql: SqlRunner): Promise<Map<string, TemplateQcSummary>> {
  const map = new Map<string, TemplateQcSummary>();
  if (!(await hasInternalTestCol(sql))) return map;
  const fullSchema = await templateQcVersionsSchemaReady(sql);
  const { rows } = await sql.query<{
    template_id: string;
    template_version: number;
    current_version: number | null;
    resolution: string | null;
    medium: TemplateMedium;
    status: RenderStatus;
    verdict: QcVerdict | null;
  }>(
    fullSchema
      ? `select j.template_id,
                coalesce(j.template_version, 1) as template_version,
                coalesce(pi.version_number, 1) as current_version,
                j.resolution, j.medium, j.status, qc.verdict
           from render_jobs j
           left join prompt_items pi on pi.id = j.template_id
           left join template_qc_reviews qc on qc.render_id = j.id
          where j.is_internal_test = true
          order by j.created_at desc`
      : `select j.template_id,
                1 as template_version,
                1 as current_version,
                j.resolution, j.medium, j.status, null::text as verdict
           from render_jobs j
          where j.is_internal_test = true
          order by j.created_at desc`,
  );

  for (const row of rows) {
    const existing = map.get(row.template_id);
    const currentVer = Number(row.current_version) || 1;
    const isCur = Number(row.template_version) === currentVer;
    if (!existing) {
      map.set(row.template_id, {
        testCount: 1,
        currentVersionTests: isCur ? 1 : 0,
        latestVerdict: row.verdict ?? null,
        latestResolution: row.medium === 'image' ? 'image' : (row.resolution ?? '720p'),
        latestVersion: Number(row.template_version) || 1,
        latestStatus: row.status,
      });
    } else {
      existing.testCount += 1;
      if (isCur) existing.currentVersionTests += 1;
      if (!existing.latestVerdict && row.verdict) existing.latestVerdict = row.verdict;
    }
  }
  return map;
}

export function promptVersionSnapshotInput(args: {
  row: PromptRow;
  recipe: unknown | null;
  fixedReferences: readonly PromptFixedReference[];
}): GenerationSpecSnapshot {
  return buildGenerationSnapshot({
    versionNumber: args.row.versionNumber ?? 1,
    title: args.row.title,
    titleKo: args.row.titleKo,
    promptText: args.row.promptText,
    medium: args.row.medium,
    engine: args.row.engine,
    runtimeSeconds: args.row.runtimeSeconds,
    aspectDefault: args.row.aspectDefault,
    recipe: args.recipe,
    fixedReferences: args.fixedReferences,
    postProcessSpec: args.row.postProcessSpec ?? null,
  });
}
