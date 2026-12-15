import type { SqlRunner } from '@/lib/db/sql-runner';
import type { Locale } from '@/lib/i18n/config';
import type { TemplateMedium } from '@/lib/prompts/schemas';
import {
  personalDirectorSpecSchema,
  type PersonalDirectorSpec,
} from '@/lib/template-director/schema';
import {
  parseCustomTextInputsPayload,
  type CustomTextInputValues,
} from '@/lib/prompts/text-inputs';
import {
  mergeCompiledPromptStep,
  parseCompiledPrompt,
  type CompiledPromptSnapshot,
  type CompiledPromptStepSnapshot,
} from './compiled-prompt';

/**
 * Every `render_jobs` statement, in one driver-agnostic module (the same seam as
 * `lib/campaigns/repo.ts`): the acceptance tests drive these against PGlite, the app against
 * Supabase Postgres through `pg`. No viewer here — the service decides who may see what.
 */

/** `held` = stored and waiting behind the person's face check (0020); released to `queued` by the identity callback. */
export type RenderStatus = 'held' | 'queued' | 'running' | 'succeeded' | 'failed';
export type NotifyStatus = 'pending' | 'sent' | 'skipped' | 'failed';
/** Who rendered (or is rendering) the job — the CHECK on render_jobs.provider (0017, widened in 0061 and 0188). */
export type RenderProvider = 'openai' | 'modelark' | 'kling' | 'google' | 'sunra';

export interface RenderJob {
  id: string;
  userId: string;
  templateId: string;
  templateSlug: string;
  medium: TemplateMedium;
  engine: string;
  aspect: string;
  /** What the provider is asked for (0039). NULL = legacy, image or brand production: 720p. */
  resolution: string | null;
  locale: Locale;
  status: RenderStatus;
  inputKey: string | null;
  inputMime: string | null;
  resultKey: string | null;
  resultMime: string | null;
  resultBytes: number | null;
  provider: RenderProvider | null;
  providerTaskId: string | null;
  attempts: number;
  errorCode: string | null;
  errorMessage: string | null;
  costUsd: number | null;
  shareToken: string | null;
  shareExpiresAt: string | null;
  notifyStatus: NotifyStatus;
  notifyChannel: string;
  notifyAttempts: number;
  notifiedAt: string | null;
  claimedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  selectedFrames: number[] | null;
  directorSpec: PersonalDirectorSpec | null;
  customTextInputs?: CustomTextInputValues | null;
  compiledPrompt?: CompiledPromptSnapshot | null;
  isInternalTest: boolean;
  templateVersion?: number | null;
  petId?: string | null;
  petName?: string | null;
  petGender?: 'male' | 'female' | null;
}

interface RawRow {
  id: string;
  user_id: string;
  template_id: string;
  template_slug: string;
  medium: TemplateMedium;
  engine: string;
  aspect: string;
  resolution: string | null;
  locale: Locale;
  status: RenderStatus;
  input_key: string | null;
  input_mime: string | null;
  result_key: string | null;
  result_mime: string | null;
  result_bytes: number | string | null;
  provider: RenderProvider | null;
  provider_task_id: string | null;
  attempts: number;
  error_code: string | null;
  error_message: string | null;
  cost_usd: number | string | null;
  share_token: string | null;
  share_expires_at: Date | string | null;
  notify_status: NotifyStatus;
  notify_channel: string;
  notify_attempts: number;
  notified_at: Date | string | null;
  claimed_at: Date | string | null;
  started_at: Date | string | null;
  finished_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
  selected_frames?: number[] | null;
  director_spec?: unknown;
  custom_text_inputs?: unknown;
  compiled_prompt?: unknown;
  is_internal_test?: boolean | null;
  template_version?: number | null;
  identity_pet_id?: string | null;
  pet_name?: string | null;
  pet_gender?: 'male' | 'female' | null;
}

const COLUMN_NAMES = [
  'id', 'user_id', 'template_id', 'template_slug', 'medium', 'engine', 'aspect', 'resolution', 'locale', 'status',
  'input_key', 'input_mime', 'result_key', 'result_mime', 'result_bytes', 'provider', 'provider_task_id',
  'attempts', 'error_code', 'error_message', 'cost_usd', 'share_token', 'share_expires_at',
  'notify_status', 'notify_channel', 'notify_attempts', 'notified_at',
  'claimed_at', 'started_at', 'finished_at', 'created_at', 'updated_at',
  'selected_frames', 'director_spec',
] as const;
const COLUMNS = `${COLUMN_NAMES.join(', ')}, coalesce((to_jsonb(render_jobs.*)->>'is_internal_test')::boolean, false) as is_internal_test, nullif((to_jsonb(render_jobs.*)->>'template_version')::int, 0) as template_version, to_jsonb(render_jobs.*)->'custom_text_inputs' as custom_text_inputs, to_jsonb(render_jobs.*)->'compiled_prompt' as compiled_prompt, nullif(to_jsonb(render_jobs.*)->>'identity_pet_id', '')::uuid as identity_pet_id, nullif(to_jsonb(render_jobs.*)->>'pet_name', '') as pet_name, nullif(to_jsonb(render_jobs.*)->>'pet_gender', '') as pet_gender`;
/** The same list qualified for the claim's UPDATE … FROM, where the CTE also carries an `id`. */
const J_COLUMNS = `${COLUMN_NAMES.map((name) => `j.${name}`).join(', ')}, coalesce((to_jsonb(j.*)->>'is_internal_test')::boolean, false) as is_internal_test, nullif((to_jsonb(j.*)->>'template_version')::int, 0) as template_version, to_jsonb(j.*)->'custom_text_inputs' as custom_text_inputs, to_jsonb(j.*)->'compiled_prompt' as compiled_prompt, nullif(to_jsonb(j.*)->>'identity_pet_id', '')::uuid as identity_pet_id, nullif(to_jsonb(j.*)->>'pet_name', '') as pet_name, nullif(to_jsonb(j.*)->>'pet_gender', '') as pet_gender`;

function iso(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : value;
}

function num(value: number | string | null): number | null {
  if (value === null) return null;
  const parsed = typeof value === 'number' ? value : Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseSelectedFramesRow(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  const nums = value.filter((item): item is number => typeof item === 'number' && Number.isInteger(item) && item >= 0);
  return nums.length > 0 ? nums : null;
}

function parseDirectorSpecRow(value: unknown): PersonalDirectorSpec | null {
  if (value === null || value === undefined) return null;
  let candidate: unknown = value;
  if (typeof value === 'string') {
    try {
      candidate = JSON.parse(value);
    } catch {
      return null;
    }
  }
  const parsed = personalDirectorSpecSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

function toJob(raw: RawRow): RenderJob {
  return {
    id: raw.id,
    userId: raw.user_id,
    templateId: raw.template_id,
    templateSlug: raw.template_slug,
    medium: raw.medium,
    engine: raw.engine,
    aspect: raw.aspect,
    resolution: raw.resolution ?? null,
    locale: raw.locale,
    status: raw.status,
    inputKey: raw.input_key,
    inputMime: raw.input_mime,
    resultKey: raw.result_key,
    resultMime: raw.result_mime,
    resultBytes: num(raw.result_bytes),
    provider: raw.provider,
    providerTaskId: raw.provider_task_id,
    attempts: raw.attempts,
    errorCode: raw.error_code,
    errorMessage: raw.error_message,
    costUsd: num(raw.cost_usd),
    shareToken: raw.share_token,
    shareExpiresAt: iso(raw.share_expires_at),
    notifyStatus: raw.notify_status,
    notifyChannel: raw.notify_channel,
    notifyAttempts: raw.notify_attempts,
    notifiedAt: iso(raw.notified_at),
    claimedAt: iso(raw.claimed_at),
    startedAt: iso(raw.started_at),
    finishedAt: iso(raw.finished_at),
    createdAt: iso(raw.created_at) ?? '',
    updatedAt: iso(raw.updated_at) ?? '',
    selectedFrames: parseSelectedFramesRow(raw.selected_frames),
    directorSpec: parseDirectorSpecRow(raw.director_spec),
    customTextInputs: parseCustomTextInputsPayload(raw.custom_text_inputs),
    compiledPrompt: parseCompiledPrompt(raw.compiled_prompt),
    isInternalTest: raw.is_internal_test === true,
    templateVersion: typeof raw.template_version === 'number' && Number.isInteger(raw.template_version) && raw.template_version >= 1 ? raw.template_version : null,
    petId: raw.identity_pet_id ?? null,
    petName: raw.pet_name ?? null,
    petGender: raw.pet_gender === 'male' || raw.pet_gender === 'female' ? raw.pet_gender : null,
  };
}

// ---------------------------------------------------------------------------
// writes
// ---------------------------------------------------------------------------

const internalTestColCache = new WeakMap<SqlRunner, Promise<boolean>>();
const templateVersionColCache = new WeakMap<SqlRunner, Promise<boolean>>();
const customTextInputsColCache = new WeakMap<SqlRunner, Promise<boolean>>();
const compiledPromptColCache = new WeakMap<SqlRunner, Promise<boolean>>();
const petSnapshotColCache = new WeakMap<SqlRunner, Promise<boolean>>();

export function hasPetSnapshotColumns(sql: SqlRunner): Promise<boolean> {
  let cached = petSnapshotColCache.get(sql);
  if (!cached) {
    cached = sql
      .query<{ exists: boolean }>(
        `select exists (
           select 1 from information_schema.columns
            where table_schema = 'public' and table_name = 'render_jobs' and column_name = 'pet_gender'
         ) as exists`,
      )
      .then((res) => res.rows[0]?.exists === true)
      .catch(() => false);
    petSnapshotColCache.set(sql, cached);
  }
  return cached;
}

/** True once migration 0218 (`render_jobs.is_internal_test`) is present. Fail-safe false for minimal test DBs. */
export function hasInternalTestColumn(sql: SqlRunner): Promise<boolean> {
  let cached = internalTestColCache.get(sql);
  if (!cached) {
    cached = sql
      .query<{ exists: boolean }>(
        `select exists (
           select 1 from information_schema.columns
            where table_schema = 'public' and table_name = 'render_jobs' and column_name = 'is_internal_test'
         ) as exists`,
      )
      .then((res) => res.rows[0]?.exists === true)
      .catch(() => false);
    internalTestColCache.set(sql, cached);
  }
  return cached;
}

/** True once migration 0234 (`render_jobs.template_version`) is present. Fail-safe false for minimal test DBs. */
export function hasTemplateVersionColumn(sql: SqlRunner): Promise<boolean> {
  let cached = templateVersionColCache.get(sql);
  if (!cached) {
    cached = sql
      .query<{ exists: boolean }>(
        `select exists (
           select 1 from information_schema.columns
            where table_schema = 'public' and table_name = 'render_jobs' and column_name = 'template_version'
         ) as exists`,
      )
      .then((res) => res.rows[0]?.exists === true)
      .catch(() => false);
    templateVersionColCache.set(sql, cached);
  }
  return cached;
}

/** True once migration 0236 (`render_jobs.custom_text_inputs`) is present. Fail-safe false for minimal test DBs. */
export function hasCustomTextInputsColumn(sql: SqlRunner): Promise<boolean> {
  let cached = customTextInputsColCache.get(sql);
  if (!cached) {
    cached = sql
      .query<{ exists: boolean }>(
        `select exists (
           select 1 from information_schema.columns
            where table_schema = 'public' and table_name = 'render_jobs' and column_name = 'custom_text_inputs'
         ) as exists`,
      )
      .then((res) => res.rows[0]?.exists === true)
      .catch(() => false);
    customTextInputsColCache.set(sql, cached);
  }
  return cached;
}

/** True once migration 0238 (`render_jobs.compiled_prompt`) is present. Fail-safe false for minimal test DBs. */
export function hasCompiledPromptColumn(sql: SqlRunner): Promise<boolean> {
  let cached = compiledPromptColCache.get(sql);
  if (!cached) {
    cached = sql
      .query<{ exists: boolean }>(
        `select exists (
           select 1 from information_schema.columns
            where table_schema = 'public' and table_name = 'render_jobs' and column_name = 'compiled_prompt'
         ) as exists`,
      )
      .then((res) => res.rows[0]?.exists === true)
      .catch(() => false);
    compiledPromptColCache.set(sql, cached);
  }
  return cached;
}

/** Records the final dispatched prompt snapshot on `render_jobs.compiled_prompt` (0238). No-op pre-0238. */
export async function saveRenderCompiledPrompt(
  sql: SqlRunner,
  renderId: string,
  snapshot: CompiledPromptSnapshot,
): Promise<void> {
  if (!(await hasCompiledPromptColumn(sql))) return;
  await sql.query(
    `update render_jobs set compiled_prompt = $2::jsonb where id = $1`,
    [renderId, JSON.stringify(snapshot)],
  );
}

/** Merges or updates a single recipe step prompt snapshot inside `render_jobs.compiled_prompt` (0238). */
export async function mergeRenderCompiledPromptStep(
  sql: SqlRunner,
  renderId: string,
  meta: { provider: string | null; engine: string | null; capturedAt: string },
  step: CompiledPromptStepSnapshot,
): Promise<void> {
  if (!(await hasCompiledPromptColumn(sql))) return;
  const { rows } = await sql.query<{ compiled_prompt: unknown }>(
    `select compiled_prompt from render_jobs where id = $1`,
    [renderId],
  );
  const next = mergeCompiledPromptStep(rows[0]?.compiled_prompt ?? null, meta, step);
  await sql.query(
    `update render_jobs set compiled_prompt = $2::jsonb where id = $1`,
    [renderId, JSON.stringify(next)],
  );
}

export interface InsertRenderJobArgs {
  id: string;
  userId: string;
  templateId: string;
  templateSlug: string;
  medium: TemplateMedium;
  engine: string;
  aspect: string;
  /** Video only; null for images (and brand production, which keeps its 720p default). */
  resolution?: string | null;
  locale: Locale;
  inputKey: string | null;
  inputMime: string | null;
  /** `held` when the person still has to verify their face (docs §8.2); default `queued`. */
  status?: 'queued' | 'held';
  selectedFrames?: number[] | null;
  directorSpec?: PersonalDirectorSpec | null;
  customTextInputs?: CustomTextInputValues | null;
  provider?: RenderProvider | null;
  isInternalTest?: boolean;
  templateVersion?: number | null;
  petId?: string | null;
  petName?: string | null;
  petGender?: 'male' | 'female' | null;
}

export async function insertRenderJob(sql: SqlRunner, args: InsertRenderJobArgs): Promise<void> {
  const [withInternalTest, withTemplateVersion, withCustomTextInputs, withPetSnapshot] = await Promise.all([
    hasInternalTestColumn(sql),
    hasTemplateVersionColumn(sql),
    hasCustomTextInputsColumn(sql),
    hasPetSnapshotColumns(sql),
  ]);
  const directorJson = args.directorSpec ? JSON.stringify(args.directorSpec) : null;
  const customTextJson =
    args.customTextInputs && Object.keys(args.customTextInputs).length > 0
      ? JSON.stringify(args.customTextInputs)
      : null;

  const cols = [
    'id',
    'user_id',
    'template_id',
    'template_slug',
    'medium',
    'engine',
    'aspect',
    'locale',
    'input_key',
    'input_mime',
    'status',
    'resolution',
    'selected_frames',
    'director_spec',
    'provider',
  ];
  const casts: Record<string, string> = {
    selected_frames: '::integer[]',
    director_spec: '::jsonb',
    custom_text_inputs: '::jsonb',
  };
  const params: unknown[] = [
    args.id,
    args.userId,
    args.templateId,
    args.templateSlug,
    args.medium,
    args.engine,
    args.aspect,
    args.locale,
    args.inputKey,
    args.inputMime,
    args.status ?? 'queued',
    args.resolution ?? null,
    args.selectedFrames ?? null,
    directorJson,
    args.provider ?? null,
  ];
  if (withInternalTest) {
    cols.push('is_internal_test');
    params.push(args.isInternalTest === true);
  }
  if (withTemplateVersion) {
    cols.push('template_version');
    params.push(args.templateVersion ?? null);
  }
  if (withCustomTextInputs) {
    cols.push('custom_text_inputs');
    params.push(customTextJson);
  }
  if (withPetSnapshot && (args.petId || args.petName || args.petGender)) {
    cols.push('identity_pet_id', 'pet_name', 'pet_gender');
    params.push(args.petId ?? null, args.petName ?? null, args.petGender ?? null);
  }
  const placeholders = cols.map((col, idx) => `$${idx + 1}${casts[col] ?? ''}`).join(', ');
  await sql.query(
    `insert into render_jobs (${cols.join(', ')}) values (${placeholders})`,
    params,
  );
}

/**
 * Idempotently record a billed provider charge (used when a Sunra submit or poll fails after spend).
 */
export async function recordRenderProviderCharge(
  sql: SqlRunner,
  jobId: string,
  args: { taskId: string | null; usd: number; source: 'provider_usage' | 'estimate' },
): Promise<void> {
  await sql.query(
    `update render_jobs
        set cost_usd = $2,
            provider = 'sunra',
            provider_task_id = coalesce(provider_task_id, $3)
      where id = $1`,
    [jobId, args.usd, args.taskId],
  );
  try {
    await sql.query('update render_jobs set cost_source = $2 where id = $1', [jobId, args.source]);
  } catch {
    // Minimal schemas lacking cost_source keep cost_usd intact.
  }
}

/**
 * queued → running for up to `limit` jobs (or the one named), oldest first. `FOR UPDATE SKIP
 * LOCKED` makes two overlapping passes take disjoint batches — the request that enqueued a job
 * runs it at once, and the scheduled tick that arrives a moment later takes something else.
 * The attempt is spent at claim time (the outbox's rule, `lib/notify/worker.ts`).
 */
export async function claimRenderJobs(sql: SqlRunner, args: { now: Date; limit: number; jobId?: string | null }): Promise<RenderJob[]> {
  const { rows } = await sql.query<RawRow>(
    `with claimable as (
       select id from render_jobs
        where status = 'queued'
          and ($2::uuid is null or id = $2::uuid)
        order by created_at asc
        limit $3::int
        for update skip locked
     )
     update render_jobs j
        set status = 'running',
            claimed_at = $1::timestamptz,
            started_at = coalesce(j.started_at, $1::timestamptz),
            attempts = j.attempts + 1
       from claimable c
      where j.id = c.id
      returning ${J_COLUMNS}`,
    [args.now.toISOString(), args.jobId ?? null, args.limit],
  );
  return rows.map(toJob);
}

/** The person is now verified: everything they had waiting goes to the queue, oldest first. */
export async function releaseHeldRenderJobs(sql: SqlRunner, userId: string): Promise<string[]> {
  const { rows } = await sql.query<{ id: string }>(`update render_jobs set status = 'queued' where user_id = $1 and status = 'held' returning id`, [userId]);
  return rows.map((row) => row.id);
}

/** A job waiting on the bank's photo comparison (docs §8.2) carries the asset id here, under this prefix. */
export const ASSET_TASK_PREFIX = 'asset:';

export async function markRenderWaitingForAsset(sql: SqlRunner, id: string, assetId: string): Promise<void> {
  await sql.query(`update render_jobs set provider = 'modelark', provider_task_id = $2 where id = $1`, [id, `${ASSET_TASK_PREFIX}${assetId}`]);
}

/** How long one pass may hold a parked job while it sends it on. Longer than any function can run (300 s). */
export const ASSET_DISPATCH_LEASE_MINUTES = 10;

/** A parked job's asset id, and when a pass last took the right to send it on (null: nobody has yet). */
export function parseAssetTask(providerTaskId: string): { assetId: string; dispatchClaimedAtMs: number | null } {
  const rest = providerTaskId.slice(ASSET_TASK_PREFIX.length);
  const mark = rest.lastIndexOf('#');
  const at = mark < 0 ? Number.NaN : Number(rest.slice(mark + 1));
  return Number.isFinite(at) ? { assetId: rest.slice(0, mark), dispatchClaimedAtMs: at } : { assetId: rest, dispatchClaimedAtMs: null };
}

/**
 * The photo is cleared and the job is about to leave the asset wait. A parked job has no queue lease,
 * and the owner's open page, a provider callback and the tick all poll it — so without this, each of
 * them sends the same paid job to the provider and all but the last task are billed and never collected.
 *
 * Compare-and-swap on the exact marker this pass read: one pass wins, the rest keep waiting. The
 * winner's stamp (`asset:{id}#{ms}`) is a lease, not a state: the job is still "parked" to every
 * reader (`like 'asset:%'`, the "checking the photo" stage), and it ends when the winner records the
 * provider task, finishes, requeues or fails the job. If the winner dies, the job is free again after
 * the lease — unless the queue has claimed it since (a recipe that yielded and came back).
 */
export async function claimAssetDispatch(sql: SqlRunner, job: { id: string; providerTaskId: string | null }, now: Date): Promise<boolean> {
  if (!job.providerTaskId?.startsWith(ASSET_TASK_PREFIX)) return false;
  const { assetId, dispatchClaimedAtMs } = parseAssetTask(job.providerTaskId);
  const first = dispatchClaimedAtMs === null;
  if (!first && now.getTime() - dispatchClaimedAtMs < ASSET_DISPATCH_LEASE_MINUTES * 60_000) return false;
  const { rows } = await sql.query<{ id: string }>(
    `update render_jobs set provider_task_id = $3
      where id = $1 and status = 'running' and provider_task_id = $2
        and ($4::boolean or claimed_at is null or claimed_at <= $5::timestamptz - make_interval(mins => $6::int))
      returning id`,
    [job.id, job.providerTaskId, `${ASSET_TASK_PREFIX}${assetId}#${now.getTime()}`, first, now.toISOString(), ASSET_DISPATCH_LEASE_MINUTES],
  );
  return rows.length > 0;
}

/** Films: the task is created and the job waits on the provider; the poll finishes it later. */
export async function markRenderRunningWithTask(sql: SqlRunner, id: string, args: { provider: RenderProvider; taskId: string }): Promise<void> {
  await sql.query(`update render_jobs set provider = $2, provider_task_id = $3 where id = $1`, [id, args.provider, args.taskId]);
}

/** Parallel multi-clip video recipe jobs carry this marker in `provider_task_id` while step tasks live in `render_job_recipes.state.pending`. */
export const RECIPE_BATCH_TASK_PREFIX = 'batch:';
/** Multi-clip stitching lease in `provider_task_id` (`assemble:<epochMs>`) so overlapping polls never double-invoke Cloud Run. */
export const RECIPE_ASSEMBLE_TASK_PREFIX = 'assemble:';
export const ASSEMBLY_LEASE_MINUTES = 6;

export function parseAssemblyTask(providerTaskId: string): { claimedAtMs: number | null } {
  if (!providerTaskId.startsWith(RECIPE_ASSEMBLE_TASK_PREFIX)) return { claimedAtMs: null };
  const at = Number(providerTaskId.slice(RECIPE_ASSEMBLE_TASK_PREFIX.length));
  return Number.isFinite(at) ? { claimedAtMs: at } : { claimedAtMs: null };
}

/**
 * Atomically claims the right to call Cloud Run multi-clip assembly on a finished batch/stitched job.
 * Overlapping polls see the active `assemble:<ms>` lease and keep waiting without duplicating FFmpeg work.
 */
export async function claimRecipeAssembly(
  sql: SqlRunner,
  job: { id: string; providerTaskId: string | null },
  now: Date,
): Promise<boolean> {
  if (!job.providerTaskId) return false;
  if (job.providerTaskId.startsWith(RECIPE_ASSEMBLE_TASK_PREFIX)) {
    const { claimedAtMs } = parseAssemblyTask(job.providerTaskId);
    if (claimedAtMs !== null && now.getTime() - claimedAtMs < ASSEMBLY_LEASE_MINUTES * 60_000) {
      return false;
    }
  }
  const { rows } = await sql.query<{ id: string }>(
    `update render_jobs
        set provider_task_id = $3
      where id = $1
        and status = 'running'
        and provider_task_id = $2
      returning id`,
    [job.id, job.providerTaskId, `${RECIPE_ASSEMBLE_TASK_PREFIX}${now.getTime()}`],
  );
  return rows.length > 0;
}

/**
 * Multi-step video recipes: atomically returns a finished step's running job back to the queue
 * without spending an attempt, so only the winning poll dispatches the next video step.
 */
export async function advanceRenderVideoStep(sql: SqlRunner, id: string, finishedTaskId: string): Promise<boolean> {
  const { rows } = await sql.query<{ id: string }>(
    `update render_jobs
        set status = 'queued',
            claimed_at = null,
            provider_task_id = null,
            attempts = greatest(attempts - 1, 0),
            error_code = null,
            error_message = null
      where id = $1
        and status = 'running'
        and provider_task_id = $2
      returning id`,
    [id, finishedTaskId],
  );
  return rows.length > 0;
}

export interface MarkSucceededArgs {
  resultKey: string;
  resultMime: string;
  resultBytes: number;
  provider: RenderProvider;
  costUsd: number | null;
  shareToken: string;
  shareExpiresAt: Date;
  finishedAt: Date;
}

/**
 * Polls of one provider task overlap (open page, callback, tick), so two passes can reach an ending
 * for the same job. With `onlyRunning` (the render pass) only a job that is still running takes one: the first ending stands, and the
 * caller of the second gets `false` and writes nothing else. Without this a film was delivered and
 * then marked failed (and refunded), or a finished job went back to the queue and was made again.
 */
export async function markRenderSucceeded(sql: SqlRunner, id: string, args: MarkSucceededArgs, opts: { onlyRunning?: boolean } = {}): Promise<boolean> {
  const { rows } = await sql.query<{ id: string }>(
    `update render_jobs
        set status = 'succeeded', result_key = $2, result_mime = $3, result_bytes = $4, provider = $5, cost_usd = $6,
            share_token = coalesce(share_token, $7), share_expires_at = coalesce(share_expires_at, $8::timestamptz),
            finished_at = coalesce(finished_at, $9::timestamptz),
            error_code = null, error_message = null
      where id = $1 and ($10::boolean is not true or status = 'running')
      returning id`,
    [id, args.resultKey, args.resultMime, args.resultBytes, args.provider, args.costUsd, args.shareToken, args.shareExpiresAt.toISOString(), args.finishedAt.toISOString(), opts.onlyRunning === true],
  );
  return rows.length > 0;
}

/** `onlyRunning`: the render pass's own failures (see `markRenderSucceeded`). Operator and expiry paths end a job from any open state. */
export async function markRenderFailed(sql: SqlRunner, id: string, args: { code: string; message: string; finishedAt: Date; onlyRunning?: boolean }): Promise<boolean> {
  const { rows } = await sql.query<{ id: string }>(
    `update render_jobs set status = 'failed', error_code = $2, error_message = $3, finished_at = $4::timestamptz
      where id = $1 and ($5::boolean is not true or status = 'running') returning id`,
    [id, args.code, args.message.slice(0, 1000), args.finishedAt.toISOString(), args.onlyRunning === true],
  );
  return rows.length > 0;
}

/** A retryable failure: back to the queue with the reason kept, so the next pass tries again. */
export async function requeueRenderJob(sql: SqlRunner, id: string, args: { code: string; message: string }): Promise<boolean> {
  const { rows } = await sql.query<{ id: string }>(
    `update render_jobs set status = 'queued', claimed_at = null, provider_task_id = null, error_code = $2, error_message = $3
      where id = $1 and status = 'running' returning id`,
    [id, args.code, args.message.slice(0, 1000)],
  );
  return rows.length > 0;
}

/**
 * A recipe job that stopped between two steps because the invocation was running out: back to the
 * queue with its claim's attempt returned. Nothing failed, so a long set does not spend the retry budget.
 */
export async function yieldRenderJob(sql: SqlRunner, id: string): Promise<void> {
  await sql.query(`update render_jobs set status = 'queued', claimed_at = null, attempts = greatest(attempts - 1, 0) where id = $1 and status = 'running'`, [id]);
}

/**
 * A job claimed for a synchronous engine that never finished (the process died mid-render):
 * back to the queue, or failed once the attempt budget is spent. Film jobs waiting on a provider
 * task are not stale — the poll owns them.
 */
export async function recoverStaleRenderJobs(sql: SqlRunner, args: { now: Date; leaseMinutes: number; maxAttempts: number }): Promise<{ requeued: number; failed: number }> {
  const { rows } = await sql.query<{ status: string }>(
    `update render_jobs
        set status = case when attempts >= $2::int then 'failed' else 'queued' end,
            error_code = case when attempts >= $2::int then 'stalled' else error_code end,
            error_message = case when attempts >= $2::int then 'the render did not finish in time' else error_message end,
            finished_at = case when attempts >= $2::int then $1::timestamptz else finished_at end,
            claimed_at = null
      where status = 'running'
        and provider_task_id is null
        and claimed_at is not null
        and claimed_at <= $1::timestamptz - make_interval(mins => $3::int)
      returning status`,
    [args.now.toISOString(), args.maxAttempts, args.leaseMinutes],
  );
  let requeued = 0;
  let failed = 0;
  for (const row of rows) {
    if (row.status === 'failed') failed += 1;
    else requeued += 1;
  }
  return { requeued, failed };
}

export async function markRenderNotified(sql: SqlRunner, id: string, args: { status: NotifyStatus; at: Date; spendAttempt: boolean }): Promise<void> {
  await sql.query(
    `update render_jobs
        set notify_status = $2,
            notified_at = case when $2 = 'sent' then $3::timestamptz else notified_at end,
            notify_attempts = notify_attempts + case when $4::boolean then 1 else 0 end
      where id = $1`,
    [id, args.status, args.at.toISOString(), args.spendAttempt],
  );
}

// ---------------------------------------------------------------------------
// reads
// ---------------------------------------------------------------------------

export async function loadRenderJob(sql: SqlRunner, id: string): Promise<RenderJob | null> {
  const { rows } = await sql.query<RawRow>(`select ${COLUMNS} from render_jobs where id = $1`, [id]);
  return rows[0] ? toJob(rows[0]) : null;
}

export async function loadRenderJobByTask(sql: SqlRunner, providerTaskId: string): Promise<RenderJob | null> {
  const { rows } = await sql.query<RawRow>(`select ${COLUMNS} from render_jobs where provider_task_id = $1 order by created_at desc limit 1`, [providerTaskId]);
  return rows[0] ? toJob(rows[0]) : null;
}

export async function listRenderJobsForUser(sql: SqlRunner, userId: string, limit = 50): Promise<RenderJob[]> {
  const { rows } = await sql.query<RawRow>(`select ${COLUMNS} from render_jobs where user_id = $1 and not exists (select 1 from brand_production_reservations b where b.render_id=render_jobs.id) order by created_at desc limit $2::int`, [userId, limit]);
  return rows.map(toJob);
}

/** Film jobs waiting on the provider, oldest first — the poll's worklist. */
export async function listRenderJobsAwaitingProvider(sql: SqlRunner, limit: number): Promise<RenderJob[]> {
  const { rows } = await sql.query<RawRow>(
    `select ${COLUMNS} from render_jobs where status = 'running' and provider_task_id is not null order by claimed_at asc nulls first limit $1::int`,
    [limit],
  );
  return rows.map(toJob);
}

/** Finished jobs whose message has not gone out, oldest first. */
export async function listRenderJobsToNotify(sql: SqlRunner, args: { limit: number; maxAttempts: number }): Promise<RenderJob[]> {
  const { rows } = await sql.query<RawRow>(
    `select ${COLUMNS} from render_jobs
      where status in ('succeeded', 'failed') and notify_status = 'pending' and notify_attempts < $2::int
      order by finished_at asc nulls last limit $1::int`,
    [args.limit, args.maxAttempts],
  );
  return rows.map(toJob);
}

/** The admin dashboard's four numbers (2026-09-11): recent volume, recent failures, and what is waiting. */
export interface RenderSummary {
  recent: number;
  failed: number;
  held: number;
  running: number;
}

export async function summarizeRenderJobs(sql: SqlRunner, since: Date): Promise<RenderSummary> {
  const { rows } = await sql.query<{ recent: number | string; failed: number | string; held: number | string; running: number | string }>(
    `select
       count(*) filter (where created_at >= $1::timestamptz)::int as recent,
       count(*) filter (where status = 'failed' and created_at >= $1::timestamptz)::int as failed,
       count(*) filter (where status = 'held')::int as held,
       count(*) filter (where status in ('queued', 'running'))::int as running
     from render_jobs`,
    [since.toISOString()],
  );
  const row = rows[0];
  return { recent: Number(row?.recent ?? 0), failed: Number(row?.failed ?? 0), held: Number(row?.held ?? 0), running: Number(row?.running ?? 0) };
}

export async function countRenderJobsSince(sql: SqlRunner, userId: string, since: Date): Promise<number> {
  const { rows } = await sql.query<{ n: number | string }>(`select count(*)::int as n from render_jobs where user_id = $1 and created_at >= $2::timestamptz`, [
    userId,
    since.toISOString(),
  ]);
  return Number(rows[0]?.n ?? 0);
}
