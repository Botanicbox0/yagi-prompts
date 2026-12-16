import 'server-only';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import type { FilmSheet } from '@/lib/brand-studio/contracts';
import { studioEnv } from '@/lib/brand-studio/env';
import { probeMp4 } from '@/lib/brand-studio/film-sheet';
import { normalizeFilmSheet } from '@/lib/brand-studio/film-sheet/schema';
import type { StudioMediaStore } from '@/lib/brand-studio/media-store';
import { studioModel } from '@/lib/brand-studio/models';
import { selectStudioProvider, type StudioProvider } from '@/lib/brand-studio/provider';
import { StudioProviderError } from '@/lib/brand-studio/provider/types';
import { buildStudioRequest } from '@/lib/brand-studio/provider/requests';
import {
  detectRemixSubmode,
  REMIX_GUIDE_PROMPT_DIRECTIVE,
  remixPrepConfigured,
  remixPrepSwapGuideEnabled,
  requestRemixPrep,
} from '@/lib/brand-studio/remix-prep';
import { classifySunraRefusal } from '@/lib/sunra/error-classify';
import { oncePerDatabase } from '@/lib/db/schema-ready';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { currentSelfie, readSavedSelfie } from '@/lib/identity/selfie-service';
import { ownPet, readSavedPet } from '@/lib/identity/pet-service';
import { getRenderStore, type RenderStore } from '@/lib/renders/store';
import type { StorageDriver } from '@/lib/storage';
import {
  analyzeFreestyleVideo,
  assetKindFromMime,
  freestyleVideoSha256,
  hasMp4AudioTrack,
  maxBytesForAssetKind,
  probeFreestyleVideoSeconds,
  readFreestyleVideoMemoryCache,
  sanitizeFreestyleImage,
  sniffFreestyleMime,
  writeFreestyleVideoMemoryCache,
} from './analyze';
import { freestyleAstraConfig } from './astra-video';
import {
  DEFAULT_FREESTYLE_SETTINGS,
  FREESTYLE_ASPECTS,
  FREESTYLE_ASSET_ROLES,
  FREESTYLE_LIMITS,
  FreestyleSessionSettingsSchema,
  type FreestyleAspect,
  type FreestyleAssetKind,
  type FreestyleAssetRole,
  type FreestyleAssetView,
  type FreestyleCreditBalanceView,
  type FreestyleDirectorPlan,
  type FreestyleMessageView,
  type FreestyleRunView,
  type FreestyleSessionSettings,
  type FreestyleSessionSummary,
  type FreestyleSessionView,
  type GenerateRequest,
  type PdfBriefDigest,
} from './contracts';
import {
  quoteFreestyleHappyWanCredits,
  quoteFreestyleImageCredits,
  quoteFreestyleVideoCredits,
  type FreestyleVideoQuoteMode,
} from './credit-packs';
import {
  freestyleBillingEnvironment,
  getFreestyleCreditBalance,
  reserveFreestyleCredits,
  settleFreestyleCredits,
  type FreestyleBillingEnvironment,
  type ReserveFreestyleCreditsResult,
} from './credits';
import { analyzePdfBrief, deriveFreestyleProjectTitle, runFreestyleDirectorTurn } from './director';
import {
  analyzeFashionAssetMask,
  applyFashionHeadMask,
  readFashionMaskFromAnalysis,
  writeFashionMaskToAnalysis,
} from './fashion-mask';
import {
  createFreestyleMediaStore,
  freestyleProviderMediaUrl,
  isStudioMediaKey,
} from './media';
import {
  FREESTYLE_VIDEO_MODEL_ID,
  freestyleModelLabel,
  freestyleVideoModelSpec,
  happyWanPersonRefEnabled,
  isFreestyleImageModelId,
  pickAutoImageModels,
  secondaryImageModelFor,
  type FreestyleImageModelId,
} from './models';
import {
  HAPPYWAN_MIN_SECONDS,
  HAPPYWAN_POLICY_MAX_SECONDS,
  HAPPYWAN_PROMPT_MAX_CHARS,
  HappyWanRequestError,
  happyWanRequest,
} from '@/lib/sunra/happywan';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHAT_TURNS_PER_HOUR = 30;

/**
 * How long a `queued` run may sit without a provider task before its submit is known to be dead.
 * Longer than any invocation can live (the generate route is capped at 60 s, a function at 300 s),
 * so the invocation that reserved the credits can no longer come back and record a task.
 */
const SUBMIT_ABANDONED_AFTER_MS = 10 * 60_000;

/**
 * Genjutsu Bridge (Personal Twing Studio <- Brand Studio Remix Prep Worker):
 * When a user runs `direct_reference` video remixing and the clay silhouette + audio stem worker
 * is enabled, swaps the raw reference clip for a neutral grey clay motion guide + clean BGM stem,
 * prepending `REMIX_GUIDE_PROMPT_DIRECTIVE`. Always degrades gracefully to the direct reference clip.
 */
export async function prepareFreestyleGenjutsuRemix(
  input: {
    referenceVideoUrl: string;
    prompt: string;
    sheet?: FilmSheet | null;
    hasUserAudio: boolean;
  },
  deps: {
    media: StudioMediaStore;
    appOrigin: string | null;
    env?: Record<string, string | undefined>;
    fetch?: typeof fetch;
  },
): Promise<{
  videoUrl: string;
  prompt: string;
  extraAudioUrl: string | null;
  usedClayGuide: boolean;
}> {
  const env = deps.env ?? process.env;
  if (!remixPrepConfigured(env) || !remixPrepSwapGuideEnabled(env)) {
    return {
      videoUrl: input.referenceVideoUrl,
      prompt: input.prompt,
      extraAudioUrl: null,
      usedClayGuide: false,
    };
  }
  try {
    const submode = detectRemixSubmode({ prompt: input.prompt, sheet: input.sheet ?? null });
    const prep = await requestRemixPrep(
      {
        videoUrl: input.referenceVideoUrl,
        submode,
        extractAudio: !input.hasUserAudio,
        stripText: false,
      },
      { env, fetch: deps.fetch },
    );
    const guideStored = await deps.media.put(prep.guideBytes, 'video/mp4');
    const guideUrl = freestyleProviderMediaUrl(deps.media, guideStored.key, deps.appOrigin);
    let extraAudioUrl: string | null = null;
    if (!input.hasUserAudio && prep.noVocalsBytes && prep.noVocalsBytes.byteLength > 0) {
      const audioStored = await deps.media.put(prep.noVocalsBytes, 'audio/mpeg');
      extraAudioUrl = freestyleProviderMediaUrl(deps.media, audioStored.key, deps.appOrigin);
    }
    const nextPrompt = input.prompt.includes(REMIX_GUIDE_PROMPT_DIRECTIVE)
      ? input.prompt
      : `${REMIX_GUIDE_PROMPT_DIRECTIVE}\n\n${input.prompt}`.trim();
    return {
      videoUrl: guideUrl,
      prompt: nextPrompt,
      extraAudioUrl,
      usedClayGuide: true,
    };
  } catch {
    return {
      videoUrl: input.referenceVideoUrl,
      prompt: input.prompt,
      extraAudioUrl: null,
      usedClayGuide: false,
    };
  }
}

export interface FreestyleDeps {
  sql: SqlRunner;
  media?: StudioMediaStore;
  renderStore?: RenderStore;
  storage?: StorageDriver;
  provider?: StudioProvider | null;
  gatewayKind?: 'test' | 'live' | 'fake' | null;
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
  now?: () => Date;
  isStaff?: boolean;
}

interface SessionRow {
  id: string;
  user_id: string;
  title: string;
  locale: 'ko' | 'en';
  settings: unknown;
  promoted_format_id: string | null;
  promoted_post_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface AssetRow {
  id: string;
  session_id: string;
  user_id: string;
  slot_index?: number | null;
  kind: FreestyleAssetKind;
  role: FreestyleAssetRole;
  filename: string;
  mime: string;
  size_bytes: number;
  storage_key: string;
  duration_seconds: string | number | null;
  rights_confirmed_at: Date | string | null;
  analysis: unknown;
  expires_at: Date | string;
  created_at: Date | string;
}

interface MessageRow {
  id: string;
  session_id: string;
  user_id: string;
  role: 'user' | 'assistant';
  content: string;
  asset_ids: unknown;
  director_plan: unknown;
  run_ids: unknown;
  created_at: Date | string;
}

interface RunRow {
  id: string;
  session_id: string;
  message_id: string | null;
  batch_id: string | null;
  user_id: string;
  medium: 'image' | 'video';
  kind: FreestyleRunView['kind'];
  model_id: string;
  video_mode: FreestyleRunView['videoMode'];
  aspect: string;
  resolution: string;
  duration_seconds: number | null;
  user_prompt: string;
  compiled_prompt: string;
  input_asset_ids: unknown;
  source_run_id: string | null;
  provider: string;
  provider_task_id: string | null;
  draft_task_id: string | null;
  draft_expires_at: Date | string | null;
  status: FreestyleRunView['status'];
  error_code: string | null;
  error_detail: string | null;
  estimated_credits: number;
  billed_usd: string | number | null;
  provider_billed: boolean;
  output_storage_key: string | null;
  output_mime: string | null;
  output_duration_seconds: string | number | null;
  selected: boolean;
  created_at: Date | string;
  updated_at: Date | string;
  finished_at: Date | string | null;
}

function iso(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function parseSettings(raw: unknown): FreestyleSessionSettings {
  const parsed = FreestyleSessionSettingsSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : { ...DEFAULT_FREESTYLE_SETTINGS };
}

function stringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === 'string');
}

function resolveMediaStore(deps: FreestyleDeps): StudioMediaStore {
  return deps.media ?? createFreestyleMediaStore(deps.env ?? process.env);
}

function resolveProvider(deps: FreestyleDeps): StudioProvider | null {
  if (deps.provider !== undefined) return deps.provider;
  const env = deps.env ?? process.env;
  return selectStudioProvider(studioEnv(env), env, { fetch: deps.fetch });
}

function resolveAppOrigin(env: Record<string, string | undefined>): string | null {
  const raw = env.NEXT_PUBLIC_APP_URL?.trim();
  if (raw) {
    try {
      const u = new URL(raw);
      if (u.protocol === 'https:') return u.origin;
    } catch {
      /* fall through to local-only preview origin check */
    }
  }
  // Local fake-provider mode (`PLAYBOOK_MODE=local`) never calls real Sunra APIs,
  // but HappyWan's strict schema requires a public-looking https URL for references.
  if (env.PLAYBOOK_MODE?.trim().toLowerCase() === 'local') {
    return 'https://local-preview.twings.app';
  }
  return null;
}

function summarizeAnalysis(analysis: unknown): string | null {
  if (!analysis || typeof analysis !== 'object') return null;
  const obj = analysis as Record<string, unknown>;
  if (typeof obj.summary === 'string' && obj.summary.trim()) {
    return obj.summary.trim().slice(0, 220);
  }
  if (Array.isArray(obj.shots) && obj.shots.length > 0) {
    const first = obj.shots[0] as Record<string, unknown> | undefined;
    const action = typeof first?.action === 'string' ? first.action : '';
    return action ? `${obj.shots.length} cuts · ${action.slice(0, 140)}` : `${obj.shots.length} cuts analyzed`;
  }
  return null;
}

function readPetProfileFromAnalysis(
  analysis: unknown,
): { id: string; name: string; gender: 'male' | 'female' } | null {
  if (!analysis || typeof analysis !== 'object') return null;
  const raw = (analysis as Record<string, unknown>).petProfile;
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.id === 'string' &&
    typeof obj.name === 'string' &&
    (obj.gender === 'male' || obj.gender === 'female')
  ) {
    return { id: obj.id, name: obj.name, gender: obj.gender };
  }
  return null;
}

function toAssetView(row: AssetRow, media: StudioMediaStore): FreestyleAssetView {
  const mask = row.role === 'outfit' ? readFashionMaskFromAnalysis(row.analysis) : null;
  const petProfile = readPetProfileFromAnalysis(row.analysis);
  return {
    id: row.id,
    slotIndex: typeof row.slot_index === 'number' ? row.slot_index : null,
    kind: row.kind,
    role: row.role,
    filename: row.filename,
    mime: row.mime,
    sizeBytes: row.size_bytes,
    url: media.url(row.storage_key),
    durationSeconds: row.duration_seconds !== null ? Number(row.duration_seconds) : null,
    rightsConfirmed: row.rights_confirmed_at !== null,
    analyzed: row.analysis !== null,
    analysisSummary: summarizeAnalysis(row.analysis),
    fashionMask: mask
      ? {
          status: mask.status,
          maskedUrl: mask.maskedStorageKey ? media.url(mask.maskedStorageKey) : null,
          cropTopPercent: mask.cropTopPercent,
        }
      : null,
    petProfile,
    createdAt: iso(row.created_at),
  };
}

/**
 * Guard 3: Never delete a studio media key from R2/local storage if another `freestyle_assets` row
 * or any published/draft `freestyle_studio_presets` slot still references that key.
 */
async function safeDeleteFreestyleMediaKey(
  sql: SqlRunner,
  media: StudioMediaStore,
  storageKey: string | null | undefined,
): Promise<void> {
  if (!storageKey) return;
  try {
    const assetRef = await sql.query<{ used: boolean }>(
      `select exists (
         select 1
           from freestyle_assets
          where storage_key = $1
             or (analysis->'fashionMask'->>'maskedStorageKey') = $1
       ) as used`,
      [storageKey],
    );
    if (assetRef.rows[0]?.used) return;
  } catch {
    return;
  }
  try {
    const presetCheck = await sql.query<{ used: boolean }>(
      `select case
         when to_regclass('public.freestyle_studio_presets') is null then false
         else exists (
           select 1
             from freestyle_studio_presets p,
                  jsonb_array_elements(coalesce(p.slots, '[]'::jsonb)) elem
            where elem->>'storageKey' = $1
         )
       end as used`,
      [storageKey],
    );
    if (presetCheck.rows[0]?.used) return;
  } catch {
    return;
  }
  await media.delete(storageKey).catch(() => undefined);
}

async function resolveInsertSlotIndex(
  sql: SqlRunner,
  sessionId: string,
  role: FreestyleAssetRole,
  requestedSlotIndex?: number | null,
): Promise<number | null> {
  if (
    typeof requestedSlotIndex === 'number' &&
    Number.isInteger(requestedSlotIndex) &&
    requestedSlotIndex >= 1 &&
    requestedSlotIndex <= 20
  ) {
    return requestedSlotIndex;
  }
  if (role === 'person') {
    try {
      const existing = await sql.query<{ taken: boolean }>(
        'select exists(select 1 from freestyle_assets where session_id = $1 and slot_index = 1) as taken',
        [sessionId],
      );
      if (!existing.rows[0]?.taken) return 1;
    } catch {
      return null;
    }
  }
  return null;
}

function toMessageView(row: MessageRow): FreestyleMessageView {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    assetIds: stringArray(row.asset_ids),
    directorPlan:
      row.director_plan && typeof row.director_plan === 'object'
        ? (row.director_plan as FreestyleDirectorPlan)
        : null,
    runIds: stringArray(row.run_ids),
    createdAt: iso(row.created_at),
  };
}

function toRunView(
  row: RunRow,
  media: StudioMediaStore,
  assetById: Map<string, AssetRow>,
  now: Date,
): FreestyleRunView {
  const draftExp = row.draft_expires_at ? new Date(row.draft_expires_at) : null;
  const canFinalize1080 =
    row.medium === 'video' &&
    row.model_id !== 'happywan' &&
    row.resolution === '480p' &&
    row.status === 'succeeded' &&
    Boolean(row.draft_task_id) &&
    Boolean(draftExp && draftExp > now);
  const draftExpired = Boolean(row.resolution === '480p' && draftExp && draftExp <= now);

  let finalizeCredits: number | null = null;
  if (canFinalize1080) {
    const refAssetIds = stringArray(row.input_asset_ids);
    const refVideo = refAssetIds.map((id) => assetById.get(id)).find((a) => a?.kind === 'video');
    const refSec = refVideo?.duration_seconds !== null && refVideo?.duration_seconds !== undefined
      ? Number(refVideo.duration_seconds)
      : row.duration_seconds ?? 5;
    finalizeCredits = quoteFreestyleVideoCredits({
      resolution: '1080p',
      seconds: row.duration_seconds ?? 5,
      videoMode: 'finalize',
      referenceVideoSeconds: refSec,
      finalizeFromDirectReference: row.video_mode === 'direct_reference',
    });
  }

  return {
    id: row.id,
    messageId: row.message_id,
    batchId: row.batch_id,
    medium: row.medium,
    kind: row.kind,
    modelId: row.model_id,
    modelLabel: freestyleModelLabel(row.model_id),
    videoMode: row.video_mode,
    aspect: row.aspect,
    resolution: row.resolution,
    durationSeconds: row.duration_seconds,
    userPrompt: row.user_prompt,
    compiledPrompt: row.compiled_prompt,
    sourceRunId: row.source_run_id,
    status: row.status,
    errorCode: row.error_code,
    estimatedCredits: row.estimated_credits,
    outputUrl: row.output_storage_key ? media.url(row.output_storage_key) : null,
    outputMime: row.output_mime,
    outputDurationSeconds: row.output_duration_seconds !== null ? Number(row.output_duration_seconds) : null,
    canFinalize1080,
    finalizeCredits,
    draftExpiresAt: draftExp ? draftExp.toISOString() : null,
    draftExpired,
    selected: row.selected,
    createdAt: iso(row.created_at),
    finishedAt: row.finished_at ? iso(row.finished_at) : null,
  };
}

/** Every runner entry point asks this first; the answer is kept once it is yes (lib/db/schema-ready.ts). */
export const freestyleTablesReady = oncePerDatabase(async (sql: SqlRunner): Promise<boolean> => {
  try {
    const { rows } = await sql.query<{ ready: boolean }>(
      `select to_regclass('public.freestyle_sessions') is not null
          and to_regclass('public.freestyle_assets') is not null
          and to_regclass('public.freestyle_messages') is not null
          and to_regclass('public.freestyle_runs') is not null as ready`,
    );
    return rows[0]?.ready === true;
  } catch {
    return false;
  }
});

export async function listFreestyleSessions(
  sql: SqlRunner,
  userId: string,
  media?: StudioMediaStore,
): Promise<FreestyleSessionSummary[]> {
  if (!UUID_RE.test(userId) || !(await freestyleTablesReady(sql))) return [];
  const store = media ?? createFreestyleMediaStore();
  const { rows } = await sql.query<
    Pick<SessionRow, 'id' | 'title' | 'locale' | 'promoted_format_id' | 'promoted_post_id' | 'updated_at' | 'created_at'> & {
      run_count: number;
      last_output_key: string | null;
    }
  >(
    `select s.id, s.title, s.locale, s.promoted_format_id, s.promoted_post_id, s.updated_at, s.created_at,
            (select count(*)::int from freestyle_runs r where r.session_id = s.id) as run_count,
            (select r.output_storage_key from freestyle_runs r
              where r.session_id = s.id and r.status = 'succeeded' and r.output_storage_key is not null
              order by r.created_at desc limit 1) as last_output_key
       from freestyle_sessions s
      where s.user_id = $1
      order by s.updated_at desc
      limit 30`,
    [userId],
  );
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    locale: row.locale,
    runCount: row.run_count,
    lastThumbnailUrl: row.last_output_key ? store.url(row.last_output_key) : null,
    promotedFormatId: row.promoted_format_id,
    promotedPostId: row.promoted_post_id,
    updatedAt: iso(row.updated_at),
    createdAt: iso(row.created_at),
  }));
}

export async function createFreestyleSession(
  sql: SqlRunner,
  userId: string,
  input: { locale?: 'ko' | 'en'; title?: string; settings?: Partial<FreestyleSessionSettings> } = {},
  media?: StudioMediaStore,
): Promise<FreestyleSessionView | null> {
  if (!UUID_RE.test(userId) || !(await freestyleTablesReady(sql))) return null;
  const countRes = await sql.query<{ total: number }>(
    'select count(*)::int as total from freestyle_sessions where user_id = $1',
    [userId],
  );
  if ((countRes.rows[0]?.total ?? 0) >= 120) return null;
  const id = randomUUID();
  const locale = input.locale === 'en' ? 'en' : 'ko';
  const title = (input.title ?? '').trim().slice(0, 120);
  const parsed = FreestyleSessionSettingsSchema.partial().safeParse(input.settings ?? {});
  const settings: FreestyleSessionSettings = {
    ...DEFAULT_FREESTYLE_SETTINGS,
    ...(parsed.success ? parsed.data : {}),
  };
  const now = new Date();
  const { rows } = await sql.query<SessionRow>(
    `insert into freestyle_sessions(id, user_id, title, locale, settings, created_at, updated_at)
     values($1, $2, $3, $4, $5::jsonb, $6, $6)
     returning *`,
    [id, userId, title, locale, JSON.stringify(settings), now],
  );
  const row = rows[0]!;
  void (media ?? createFreestyleMediaStore());
  return {
    id: row.id,
    title: row.title,
    locale: row.locale,
    settings,
    promotedFormatId: row.promoted_format_id,
    promotedPostId: row.promoted_post_id,
    assets: [],
    messages: [],
    runs: [],
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

export async function loadFreestyleSession(
  deps: FreestyleDeps,
  userId: string,
  sessionId: string,
): Promise<FreestyleSessionView | null> {
  if (!UUID_RE.test(userId) || !UUID_RE.test(sessionId)) return null;
  if (!(await freestyleTablesReady(deps.sql))) return null;

  // One round: the project and its three lists are independent reads keyed by the same two ids.
  const [sessionRes, assetsRes, messagesRes, runsRes] = await Promise.all([
    deps.sql.query<SessionRow>(
      'select * from freestyle_sessions where id = $1 and user_id = $2',
      [sessionId, userId],
    ),
    deps.sql.query<AssetRow>(
      'select * from freestyle_assets where session_id = $1 and user_id = $2 order by coalesce(slot_index, 999) asc, created_at asc',
      [sessionId, userId],
    ),
    deps.sql.query<MessageRow>(
      'select * from freestyle_messages where session_id = $1 and user_id = $2 order by created_at asc',
      [sessionId, userId],
    ),
    deps.sql.query<RunRow>(
      'select * from freestyle_runs where session_id = $1 and user_id = $2 order by created_at asc',
      [sessionId, userId],
    ),
  ]);

  const session = sessionRes.rows[0];
  if (!session) return null;

  const media = resolveMediaStore(deps);
  const now = deps.now?.() ?? new Date();
  const assetById = new Map(assetsRes.rows.map((a) => [a.id, a]));

  // Unfinished runs are brought up to date before they are shown, together rather than one after
  // another: each poll is its own provider call and settles only its own run, so a Compare-2 pair
  // costs one wait instead of two. The poll's answer IS the run's current view, so the runs are
  // not read a second time.
  const polled = new Map<string, FreestyleRunView>();
  await Promise.all(
    runsRes.rows
      .filter((r) => r.status === 'queued' || r.status === 'running')
      .map(async (r) => {
        const view = await pollFreestyleRun(deps, userId, r.id).catch(() => null);
        if (view) polled.set(r.id, view);
      }),
  );

  return {
    id: session.id,
    title: session.title,
    locale: session.locale,
    settings: parseSettings(session.settings),
    promotedFormatId: session.promoted_format_id,
    promotedPostId: session.promoted_post_id,
    assets: assetsRes.rows.map((a) => toAssetView(a, media)),
    messages: messagesRes.rows.map(toMessageView),
    runs: runsRes.rows.map((r) => polled.get(r.id) ?? toRunView(r, media, assetById, now)),
    createdAt: iso(session.created_at),
    updatedAt: iso(session.updated_at),
  };
}

export async function updateFreestyleSessionSettings(
  deps: FreestyleDeps,
  userId: string,
  sessionId: string,
  patch: { title?: string; settings?: Partial<FreestyleSessionSettings> },
): Promise<FreestyleSessionView | null> {
  if (!UUID_RE.test(userId) || !UUID_RE.test(sessionId)) return null;
  if (!(await freestyleTablesReady(deps.sql))) return null;

  const existing = (
    await deps.sql.query<SessionRow>(
      'select * from freestyle_sessions where id = $1 and user_id = $2',
      [sessionId, userId],
    )
  ).rows[0];
  if (!existing) return null;

  const currentSettings = parseSettings(existing.settings);
  let nextSettings = currentSettings;
  if (patch.settings) {
    const parsed = FreestyleSessionSettingsSchema.partial().safeParse(patch.settings);
    if (!parsed.success) return null;
    nextSettings = { ...currentSettings, ...parsed.data };
  }
  const nextTitle =
    typeof patch.title === 'string' ? patch.title.trim().slice(0, 120) : existing.title;

  await deps.sql.query(
    `update freestyle_sessions
        set title = $3,
            settings = $4::jsonb,
            updated_at = $5
      where id = $1 and user_id = $2`,
    [sessionId, userId, nextTitle, JSON.stringify(nextSettings), deps.now?.() ?? new Date()],
  );
  return loadFreestyleSession(deps, userId, sessionId);
}

export async function deleteFreestyleSession(
  deps: FreestyleDeps,
  userId: string,
  sessionId: string,
): Promise<boolean> {
  if (!UUID_RE.test(userId) || !UUID_RE.test(sessionId)) return false;
  if (!(await freestyleTablesReady(deps.sql))) return false;

  const [assets, runs] = await Promise.all([
    deps.sql.query<{ storage_key: string; analysis: unknown }>(
      'select storage_key, analysis from freestyle_assets where session_id = $1 and user_id = $2',
      [sessionId, userId],
    ),
    deps.sql.query<{ output_storage_key: string | null }>(
      'select output_storage_key from freestyle_runs where session_id = $1 and user_id = $2',
      [sessionId, userId],
    ),
  ]);

  const { rows } = await deps.sql.query<{ id: string }>(
    'delete from freestyle_sessions where id = $1 and user_id = $2 returning id',
    [sessionId, userId],
  );
  if (rows.length === 0) return false;

  const media = resolveMediaStore(deps);
  for (const a of assets.rows) {
    await safeDeleteFreestyleMediaKey(deps.sql, media, a.storage_key);
    const mask = readFashionMaskFromAnalysis(a.analysis);
    if (mask?.maskedStorageKey) {
      await safeDeleteFreestyleMediaKey(deps.sql, media, mask.maskedStorageKey);
    }
  }
  for (const r of runs.rows) {
    if (r.output_storage_key) {
      await media.delete(r.output_storage_key).catch(() => undefined);
    }
  }
  return true;
}

function defaultRoleForKind(kind: FreestyleAssetKind, requested?: string | null): FreestyleAssetRole {
  if (requested && (FREESTYLE_ASSET_ROLES as readonly string[]).includes(requested)) {
    const role = requested as FreestyleAssetRole;
    if (kind === 'video') return 'video_ref';
    if (kind === 'pdf') return 'brief_pdf';
    if (kind === 'audio') return 'audio_bgm';
    if (role !== 'video_ref' && role !== 'brief_pdf' && role !== 'audio_bgm') return role;
  }
  if (kind === 'video') return 'video_ref';
  if (kind === 'pdf') return 'brief_pdf';
  if (kind === 'audio') return 'audio_bgm';
  return 'reference';
}

function sanitizeFilename(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ').trim().slice(0, 120);
  return cleaned || fallback;
}

export async function uploadFreestyleAsset(
  deps: FreestyleDeps,
  userId: string,
  sessionId: string,
  input: {
    bytes: Uint8Array;
    filename: string;
    role?: string | null;
    slotIndex?: number | null;
    rightsConfirmed?: boolean;
    autoMaskFashion?: boolean;
    locale?: 'ko' | 'en';
  },
): Promise<
  | { ok: true; asset: FreestyleAssetView }
  | { ok: false; code: 'not_found' | 'bad_file' | 'too_large' | 'limit_reached' | 'unavailable' }
> {
  if (!UUID_RE.test(userId) || !UUID_RE.test(sessionId)) return { ok: false, code: 'not_found' };
  if (!(await freestyleTablesReady(deps.sql))) return { ok: false, code: 'unavailable' };

  const session = (
    await deps.sql.query<SessionRow>(
      'select * from freestyle_sessions where id = $1 and user_id = $2',
      [sessionId, userId],
    )
  ).rows[0];
  if (!session) return { ok: false, code: 'not_found' };

  const sniffed = sniffFreestyleMime(input.bytes);
  if (!sniffed) return { ok: false, code: 'bad_file' };

  const kind = assetKindFromMime(sniffed);
  if (input.bytes.byteLength === 0 || input.bytes.byteLength > maxBytesForAssetKind(kind)) {
    return { ok: false, code: 'too_large' };
  }

  const countRes = await deps.sql.query<{ n: number }>(
    'select count(*)::int as n from freestyle_assets where session_id = $1 and kind = $2',
    [sessionId, kind],
  );
  const currentCount = countRes.rows[0]?.n ?? 0;
  const maxPerSession =
    kind === 'image'
      ? FREESTYLE_LIMITS.maxImagesPerSession
      : kind === 'video'
        ? FREESTYLE_LIMITS.maxVideosPerSession
        : kind === 'pdf'
          ? FREESTYLE_LIMITS.maxPdfsPerSession
          : FREESTYLE_LIMITS.maxAudiosPerSession;
  if (currentCount >= maxPerSession) return { ok: false, code: 'limit_reached' };

  let finalBytes = input.bytes;
  let finalMime: string = sniffed;
  let durationSeconds: number | null = null;
  let analysis: FilmSheet | PdfBriefDigest | null = null;
  const locale = input.locale ?? session.locale;
  const media = resolveMediaStore(deps);

  if (kind === 'image') {
    try {
      const cleaned = await sanitizeFreestyleImage(input.bytes);
      finalBytes = cleaned.bytes;
      finalMime = cleaned.mime;
    } catch (err) {
      return {
        ok: false,
        code: err instanceof Error && err.message === 'too_large' ? 'too_large' : 'bad_file',
      };
    }
  } else if (kind === 'video') {
    durationSeconds = probeFreestyleVideoSeconds(input.bytes);
    if (
      durationSeconds !== null &&
      (durationSeconds < FREESTYLE_LIMITS.referenceVideoMinSeconds ||
        durationSeconds > FREESTYLE_LIMITS.referenceVideoMaxSeconds)
    ) {
      return { ok: false, code: 'bad_file' };
    }

    const videoSha = freestyleVideoSha256(input.bytes);
    const memHit = readFreestyleVideoMemoryCache(videoSha, locale);
    if (memHit) {
      analysis = memHit.sheet;
    } else {
      const probe = probeMp4(input.bytes);
      const prior = await deps.sql
        .query<{ storage_key: string; analysis: unknown }>(
          `select storage_key, analysis
             from freestyle_assets
            where user_id = $1
              and kind = 'video'
              and size_bytes = $2
              and mime = $3
              and analysis is not null
            order by created_at desc
            limit 3`,
          [userId, input.bytes.byteLength, sniffed],
        )
        .catch(() => ({ rows: [] as Array<{ storage_key: string; analysis: unknown }> }));

      for (const candidate of prior.rows) {
        const priorBytes = await media.read(candidate.storage_key).catch(() => null);
        if (!priorBytes || freestyleVideoSha256(priorBytes) !== videoSha) continue;
        const normalized = normalizeFilmSheet(candidate.analysis, probe, locale);
        if (normalized) {
          writeFreestyleVideoMemoryCache(videoSha, locale, normalized, 'carbon');
          analysis = normalized;
          break;
        }
      }
    }

    if (!analysis) {
      analysis = await analyzeFreestyleVideo({
        bytes: input.bytes,
        mime: sniffed,
        locale,
        mode: 'auto',
        fetchImpl: deps.fetch,
        env: deps.env,
      }).catch(() => null);
    }
  } else if (kind === 'pdf') {
    analysis = await analyzePdfBrief({
      bytes: input.bytes,
      filename: input.filename,
      locale,
      fetch: deps.fetch,
      env: deps.env,
    }).catch(() => null);
  }

  const stored = await media.put(finalBytes, finalMime);
  const now = deps.now?.() ?? new Date();
  const expiresAt = new Date(now.getTime() + FREESTYLE_LIMITS.draftExpiryDays * 86_400_000);
  const role = defaultRoleForKind(kind, input.role);
  let assetAnalysis: unknown = analysis;
  if (kind === 'image' && role === 'outfit') {
    if (input.autoMaskFashion === true) {
      const masked = await applyFashionHeadMask(finalBytes, finalMime);
      const maskedStored = await media.put(masked.bytes, masked.mime);
      assetAnalysis = writeFashionMaskToAnalysis(assetAnalysis, {
        status: 'masked',
        cropTopPercent: masked.cropTopPercent,
        mode: 'crop',
        maskedStorageKey: maskedStored.key,
        confirmedAt: now.toISOString(),
      });
    } else {
      const checked = await analyzeFashionAssetMask(finalBytes, finalMime, role);
      if (checked) {
        assetAnalysis = writeFashionMaskToAnalysis(assetAnalysis, checked);
      }
    }
  }
  const filename = sanitizeFilename(input.filename, `upload-${kind}`);
  const id = randomUUID();
  const slotIndex = await resolveInsertSlotIndex(deps.sql, sessionId, role, input.slotIndex);

  const { rows } = await deps.sql.query<AssetRow>(
    `insert into freestyle_assets(
       id, session_id, user_id, slot_index, kind, role, filename, mime, size_bytes,
       storage_key, duration_seconds, rights_confirmed_at, analysis, expires_at, created_at
     ) values($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14, $15)
     returning *`,
    [
      id,
      sessionId,
      userId,
      slotIndex,
      kind,
      role,
      filename,
      finalMime,
      finalBytes.byteLength,
      stored.key,
      durationSeconds,
      input.rightsConfirmed ? now : null,
      assetAnalysis ? JSON.stringify(assetAnalysis) : null,
      expiresAt,
      now,
    ],
  );

  await deps.sql.query('update freestyle_sessions set updated_at = $2 where id = $1', [sessionId, now]);
  return { ok: true, asset: toAssetView(rows[0]!, media) };
}

export async function attachSavedSelfieAsset(
  deps: FreestyleDeps,
  userId: string,
  sessionId: string,
  options?: { slotIndex?: number | null },
): Promise<
  | { ok: true; asset: FreestyleAssetView }
  | { ok: false; code: 'not_found' | 'selfie_missing' | 'limit_reached' | 'unavailable' }
> {
  if (!UUID_RE.test(userId) || !UUID_RE.test(sessionId)) return { ok: false, code: 'not_found' };
  if (!(await freestyleTablesReady(deps.sql))) return { ok: false, code: 'unavailable' };

  const sessionCheck = await deps.sql.query(
    'select id from freestyle_sessions where id = $1 and user_id = $2',
    [sessionId, userId],
  );
  if (sessionCheck.rows.length === 0) return { ok: false, code: 'not_found' };

  const countRes = await deps.sql.query<{ n: number }>(
    "select count(*)::int as n from freestyle_assets where session_id = $1 and kind = 'image'",
    [sessionId],
  );
  if ((countRes.rows[0]?.n ?? 0) >= FREESTYLE_LIMITS.maxImagesPerSession) {
    return { ok: false, code: 'limit_reached' };
  }

  const selfieRow = await currentSelfie(deps.sql, userId);
  if (!selfieRow) return { ok: false, code: 'selfie_missing' };

  const renderStore = deps.renderStore ?? (await getRenderStore());
  const now = deps.now?.() ?? new Date();
  const read = await readSavedSelfie(deps.sql, renderStore, userId, selfieRow.id, now);
  if (!read.ok) return { ok: false, code: 'selfie_missing' };

  const media = resolveMediaStore(deps);
  const stored = await media.put(read.photo.bytes, 'image/png');
  const expiresAt = new Date(now.getTime() + FREESTYLE_LIMITS.draftExpiryDays * 86_400_000);
  const id = randomUUID();
  const slotIndex = await resolveInsertSlotIndex(deps.sql, sessionId, 'person', options?.slotIndex);

  const { rows } = await deps.sql.query<AssetRow>(
    `insert into freestyle_assets(
       id, session_id, user_id, slot_index, kind, role, filename, mime, size_bytes,
       storage_key, duration_seconds, rights_confirmed_at, analysis, expires_at, created_at
     ) values($1, $2, $3, $4, 'image', 'person', $5, 'image/png', $6, $7, null, $8, null, $9, $8)
     returning *`,
    [
      id,
      sessionId,
      userId,
      slotIndex,
      sanitizeFilename(selfieRow.label ?? 'my-selfie.png', 'my-selfie.png'),
      read.photo.bytes.byteLength,
      stored.key,
      now,
      expiresAt,
    ],
  );

  await deps.sql.query('update freestyle_sessions set updated_at = $2 where id = $1', [sessionId, now]);
  return { ok: true, asset: toAssetView(rows[0]!, media) };
}

export async function attachSavedPetAsset(
  deps: FreestyleDeps,
  userId: string,
  sessionId: string,
  petId: string,
): Promise<
  | { ok: true; asset: FreestyleAssetView }
  | { ok: false; code: 'not_found' | 'pet_missing' | 'limit_reached' | 'unavailable' }
> {
  if (!UUID_RE.test(userId) || !UUID_RE.test(sessionId) || !UUID_RE.test(petId)) {
    return { ok: false, code: 'not_found' };
  }
  if (!(await freestyleTablesReady(deps.sql))) return { ok: false, code: 'unavailable' };

  const sessionRes = await deps.sql.query<{ id: string }>(
    'select id from freestyle_sessions where id = $1 and user_id = $2',
    [sessionId, userId],
  );
  if (sessionRes.rows.length === 0) return { ok: false, code: 'not_found' };

  const countRes = await deps.sql.query<{ n: number }>(
    "select count(*)::int as n from freestyle_assets where session_id = $1 and kind = 'image'",
    [sessionId],
  );
  if ((countRes.rows[0]?.n ?? 0) >= FREESTYLE_LIMITS.maxImagesPerSession) {
    return { ok: false, code: 'limit_reached' };
  }

  const petRow = await ownPet(deps.sql, userId, petId);
  if (!petRow) return { ok: false, code: 'pet_missing' };

  const renderStore = deps.renderStore ?? (await getRenderStore());
  const now = deps.now?.() ?? new Date();
  const read = await readSavedPet(deps.sql, renderStore, userId, petRow.id, now);
  if (!read.ok) return { ok: false, code: 'pet_missing' };

  const media = resolveMediaStore(deps);
  const stored = await media.put(read.photo.bytes, 'image/png');
  const expiresAt = new Date(now.getTime() + FREESTYLE_LIMITS.draftExpiryDays * 86_400_000);
  const id = randomUUID();
  const analysis = {
    petProfile: {
      id: read.pet.id,
      name: read.pet.name,
      gender: read.pet.gender,
    },
  };

  const { rows } = await deps.sql.query<AssetRow>(
    `insert into freestyle_assets(
       id, session_id, user_id, slot_index, kind, role, filename, mime, size_bytes,
       storage_key, duration_seconds, rights_confirmed_at, analysis, expires_at, created_at
     ) values($1, $2, $3, null, 'image', 'reference', $4, 'image/png', $5, $6, null, $7, $8::jsonb, $9, $7)
     returning *`,
    [
      id,
      sessionId,
      userId,
      sanitizeFilename(`pet-${read.pet.name}.png`, 'my-pet.png'),
      read.photo.bytes.byteLength,
      stored.key,
      now,
      JSON.stringify(analysis),
      expiresAt,
    ],
  );

  await deps.sql.query('update freestyle_sessions set updated_at = $2 where id = $1', [sessionId, now]);
  return { ok: true, asset: toAssetView(rows[0]!, media) };
}

export async function attachRunOutputAsset(
  deps: FreestyleDeps,
  userId: string,
  sessionId: string,
  runId: string,
  roleInput?: string | null,
): Promise<
  | { ok: true; asset: FreestyleAssetView }
  | { ok: false; code: 'not_found' | 'limit_reached' | 'unavailable' }
> {
  if (!UUID_RE.test(userId) || !UUID_RE.test(sessionId) || !UUID_RE.test(runId)) {
    return { ok: false, code: 'not_found' };
  }
  if (!(await freestyleTablesReady(deps.sql))) return { ok: false, code: 'unavailable' };

  const runRes = await deps.sql.query<RunRow>(
    `select * from freestyle_runs
      where id = $1 and session_id = $2 and user_id = $3 and status = 'succeeded' and medium = 'image'`,
    [runId, sessionId, userId],
  );
  const run = runRes.rows[0];
  if (!run || !run.output_storage_key) return { ok: false, code: 'not_found' };

  const countRes = await deps.sql.query<{ n: number }>(
    "select count(*)::int as n from freestyle_assets where session_id = $1 and kind = 'image'",
    [sessionId],
  );
  if ((countRes.rows[0]?.n ?? 0) >= FREESTYLE_LIMITS.maxImagesPerSession) {
    return { ok: false, code: 'limit_reached' };
  }

  const media = resolveMediaStore(deps);
  const bytes = await media.read(run.output_storage_key);
  const mime = run.output_mime || 'image/png';
  const stored = await media.put(bytes, mime);
  const now = deps.now?.() ?? new Date();
  const expiresAt = new Date(now.getTime() + FREESTYLE_LIMITS.draftExpiryDays * 86_400_000);
  const role = defaultRoleForKind('image', roleInput);
  const id = randomUUID();

  const { rows } = await deps.sql.query<AssetRow>(
    `insert into freestyle_assets(
       id, session_id, user_id, kind, role, filename, mime, size_bytes,
       storage_key, duration_seconds, rights_confirmed_at, analysis, expires_at, created_at
     ) values($1, $2, $3, 'image', $4, $5, $6, $7, $8, null, $9, null, $10, $9)
     returning *`,
    [
      id,
      sessionId,
      userId,
      role,
      `generated-${run.id.slice(0, 8)}.${mime === 'image/jpeg' ? 'jpg' : 'png'}`,
      mime,
      bytes.byteLength,
      stored.key,
      now,
      expiresAt,
    ],
  );

  await deps.sql.query('update freestyle_sessions set updated_at = $2 where id = $1', [sessionId, now]);
  return { ok: true, asset: toAssetView(rows[0]!, media) };
}

export async function updateFreestyleAsset(
  deps: FreestyleDeps,
  userId: string,
  sessionId: string,
  assetId: string,
  patch: { role?: string; rightsConfirmed?: boolean },
): Promise<FreestyleAssetView | null> {
  if (!UUID_RE.test(userId) || !UUID_RE.test(sessionId) || !UUID_RE.test(assetId)) return null;
  if (!(await freestyleTablesReady(deps.sql))) return null;

  const existing = (
    await deps.sql.query<AssetRow>(
      'select * from freestyle_assets where id = $1 and session_id = $2 and user_id = $3',
      [assetId, sessionId, userId],
    )
  ).rows[0];
  if (!existing) return null;

  const nextRole = patch.role ? defaultRoleForKind(existing.kind, patch.role) : existing.role;
  const existingMask = existing.kind === 'image' ? readFashionMaskFromAnalysis(existing.analysis) : null;
  if (
    existing.kind === 'image' &&
    existing.role === 'outfit' &&
    nextRole !== 'outfit' &&
    existingMask?.status !== 'masked' &&
    existingMask?.status !== 'clean_garment'
  ) {
    return null;
  }
  const now = deps.now?.() ?? new Date();
  const nextRights =
    patch.rightsConfirmed === true ? existing.rights_confirmed_at ?? now : existing.rights_confirmed_at;
  let nextAnalysis = existing.analysis;
  if (existing.kind === 'image' && nextRole === 'outfit' && !existingMask) {
    nextAnalysis = writeFashionMaskToAnalysis(existing.analysis, {
      status: 'uncertain',
      cropTopPercent: 30,
      reason: 'human_head_region_unverified',
    });
  }

  const { rows } = await deps.sql.query<AssetRow>(
    `update freestyle_assets
        set role = $4,
            rights_confirmed_at = $5,
            analysis = $6::jsonb
      where id = $1 and session_id = $2 and user_id = $3
      returning *`,
    [assetId, sessionId, userId, nextRole, nextRights, nextAnalysis ? JSON.stringify(nextAnalysis) : null],
  );
  return rows[0] ? toAssetView(rows[0], resolveMediaStore(deps)) : null;
}

export async function confirmFreestyleFashionMask(
  deps: FreestyleDeps,
  userId: string,
  sessionId: string,
  assetId: string,
  input: {
    action: 'mask' | 'confirm_garment_only';
    cropTopPercent?: number;
    mode?: 'crop' | 'blur';
  },
): Promise<{ ok: true; asset: FreestyleAssetView } | { ok: false; code: 'not_found' | 'invalid' | 'unavailable' }> {
  if (!UUID_RE.test(userId) || !UUID_RE.test(sessionId) || !UUID_RE.test(assetId)) {
    return { ok: false, code: 'not_found' };
  }
  if (!(await freestyleTablesReady(deps.sql))) return { ok: false, code: 'unavailable' };

  const existing = (
    await deps.sql.query<AssetRow>(
      'select * from freestyle_assets where id = $1 and session_id = $2 and user_id = $3',
      [assetId, sessionId, userId],
    )
  ).rows[0];
  if (!existing) return { ok: false, code: 'not_found' };
  if (existing.kind !== 'image' || existing.role !== 'outfit') {
    return { ok: false, code: 'invalid' };
  }

  const media = resolveMediaStore(deps);
  const now = deps.now?.() ?? new Date();
  const prevMask = readFashionMaskFromAnalysis(existing.analysis);

  let nextAnalysis: Record<string, unknown>;
  if (input.action === 'confirm_garment_only') {
    if (prevMask?.maskedStorageKey) {
      await media.delete(prevMask.maskedStorageKey).catch(() => undefined);
    }
    nextAnalysis = writeFashionMaskToAnalysis(existing.analysis, {
      status: 'clean_garment',
      cropTopPercent: 30,
      maskedStorageKey: null,
      confirmedAt: now.toISOString(),
    });
  } else {
    const rawBytes = await media.read(existing.storage_key);
    const masked = await applyFashionHeadMask(rawBytes, existing.mime, {
      cropTopPercent: input.cropTopPercent,
      mode: input.mode,
    });
    const storedMask = await media.put(masked.bytes, masked.mime);
    if (prevMask?.maskedStorageKey) {
      await media.delete(prevMask.maskedStorageKey).catch(() => undefined);
    }
    nextAnalysis = writeFashionMaskToAnalysis(existing.analysis, {
      status: 'masked',
      cropTopPercent: masked.cropTopPercent,
      mode: input.mode === 'blur' ? 'blur' : 'crop',
      maskedStorageKey: storedMask.key,
      confirmedAt: now.toISOString(),
    });
  }

  const { rows } = await deps.sql.query<AssetRow>(
    `update freestyle_assets
        set analysis = $4::jsonb
      where id = $1 and session_id = $2 and user_id = $3
      returning *`,
    [assetId, sessionId, userId, JSON.stringify(nextAnalysis)],
  );
  if (!rows[0]) return { ok: false, code: 'not_found' };
  await deps.sql.query('update freestyle_sessions set updated_at = $2 where id = $1', [sessionId, now]);
  return { ok: true, asset: toAssetView(rows[0], media) };
}

export async function deleteFreestyleAsset(
  deps: FreestyleDeps,
  userId: string,
  sessionId: string,
  assetId: string,
): Promise<boolean> {
  if (!UUID_RE.test(userId) || !UUID_RE.test(sessionId) || !UUID_RE.test(assetId)) return false;
  if (!(await freestyleTablesReady(deps.sql))) return false;
  const { rows } = await deps.sql.query<{ storage_key: string; analysis: unknown }>(
    'delete from freestyle_assets where id = $1 and session_id = $2 and user_id = $3 returning storage_key, analysis',
    [assetId, sessionId, userId],
  );
  if (rows.length === 0) return false;
  const media = resolveMediaStore(deps);
  await safeDeleteFreestyleMediaKey(deps.sql, media, rows[0]!.storage_key);
  const mask = readFashionMaskFromAnalysis(rows[0]!.analysis);
  if (mask?.maskedStorageKey) {
    await safeDeleteFreestyleMediaKey(deps.sql, media, mask.maskedStorageKey);
  }
  return true;
}

export async function verifyFreestyleMediaOwnership(
  sql: SqlRunner,
  userId: string,
  storageKey: string,
): Promise<{ mime: string; filename: string | null } | null> {
  if (!UUID_RE.test(userId) || !isStudioMediaKey(storageKey)) return null;
  if (!(await freestyleTablesReady(sql))) return null;

  const assetRes = await sql.query<{ mime: string; filename: string }>(
    `select mime, filename from freestyle_assets
      where user_id = $1
        and (storage_key = $2 or (analysis->'fashionMask'->>'maskedStorageKey') = $2)
      limit 1`,
    [userId, storageKey],
  );
  if (assetRes.rows[0]) return assetRes.rows[0];

  const runRes = await sql.query<{ output_mime: string | null }>(
    'select output_mime from freestyle_runs where user_id = $1 and output_storage_key = $2 limit 1',
    [userId, storageKey],
  );
  if (runRes.rows[0]) {
    return { mime: runRes.rows[0].output_mime ?? 'application/octet-stream', filename: null };
  }
  return null;
}

const AUDIO_PRECISION_CUE_RE =
  /(?:소리|오디오|음성|목소리|대사|립싱크|싱크|박자|비트|드롭|리듬|효과음|폴리|음악\s*맞|박자\s*맞)|\b(?:audio|sound|beat|drop|lip[- ]?sync|sync|dialogue|speech|voice|sfx|foley|rhythm|music\s+cue)\b/i;

export function wantsFreestyleAudioPrecision(message: string): boolean {
  return AUDIO_PRECISION_CUE_RE.test(message);
}

export async function postFreestyleChatTurn(
  deps: FreestyleDeps,
  userId: string,
  sessionId: string,
  input: {
    message: string;
    locale?: 'ko' | 'en';
    assetIds?: string[];
    settings?: Partial<FreestyleSessionSettings>;
  },
): Promise<
  | {
      ok: true;
      userMessage: FreestyleMessageView;
      assistantMessage: FreestyleMessageView;
      plan: FreestyleDirectorPlan;
      session: FreestyleSessionView;
    }
  | { ok: false; code: 'not_found' | 'invalid' | 'rate_limited' | 'unavailable' }
> {
  if (!UUID_RE.test(userId) || !UUID_RE.test(sessionId)) return { ok: false, code: 'not_found' };
  if (!(await freestyleTablesReady(deps.sql))) return { ok: false, code: 'unavailable' };

  const text = input.message.trim();
  if (!text || text.length > FREESTYLE_LIMITS.chatMessageMaxChars) {
    return { ok: false, code: 'invalid' };
  }

  if (input.settings) {
    const updated = await updateFreestyleSessionSettings(deps, userId, sessionId, {
      settings: input.settings,
    });
    if (!updated) return { ok: false, code: 'invalid' };
  }

  const session = (
    await deps.sql.query<SessionRow>(
      'select * from freestyle_sessions where id = $1 and user_id = $2',
      [sessionId, userId],
    )
  ).rows[0];
  if (!session) return { ok: false, code: 'not_found' };

  const now = deps.now?.() ?? new Date();
  const hourly = (
    await deps.sql.query<{ n: number }>(
      "select count(*)::int as n from freestyle_messages where user_id = $1 and role = 'user' and created_at > $2",
      [userId, new Date(now.getTime() - 3_600_000)],
    )
  ).rows[0]?.n ?? 0;
  if (hourly >= CHAT_TURNS_PER_HOUR) return { ok: false, code: 'rate_limited' };

  const [assetsRes, historyRes] = await Promise.all([
    deps.sql.query<AssetRow>(
      'select * from freestyle_assets where session_id = $1 and user_id = $2 order by coalesce(slot_index, 999) asc, created_at asc',
      [sessionId, userId],
    ),
    deps.sql.query<MessageRow>(
      'select * from freestyle_messages where session_id = $1 and user_id = $2 order by created_at desc limit 10',
      [sessionId, userId],
    ),
  ]);

  const allAssets = assetsRes.rows;
  const activeAssets =
    input.assetIds && input.assetIds.length > 0
      ? allAssets.filter((a) => input.assetIds!.includes(a.id))
      : allAssets;

  const userMsgId = randomUUID();
  const userMsgRes = await deps.sql.query<MessageRow>(
    `insert into freestyle_messages(id, session_id, user_id, role, content, asset_ids, director_plan, run_ids, created_at)
     values($1, $2, $3, 'user', $4, $5::jsonb, null, '[]'::jsonb, $6)
     returning *`,
    [userMsgId, sessionId, userId, text, JSON.stringify(activeAssets.map((a) => a.id)), now],
  );

  const settings = parseSettings(session.settings);
  const effectiveLocale = input.locale ?? session.locale;

  if (!session.title) {
    const derivedTitle = deriveFreestyleProjectTitle({
      message: text,
      sourceTitle: settings.sourceContext?.title ?? null,
      medium: settings.medium,
      locale: effectiveLocale,
    });
    await deps.sql.query(
      'update freestyle_sessions set title = $2, updated_at = $3 where id = $1',
      [sessionId, derivedTitle, now],
    );
  } else {
    await deps.sql.query('update freestyle_sessions set updated_at = $2 where id = $1', [sessionId, now]);
  }

  const media = resolveMediaStore(deps);
  const effectiveEnv = deps.env ?? process.env;

  if (wantsFreestyleAudioPrecision(text) && freestyleAstraConfig(effectiveEnv)) {
    const videoAsset = activeAssets.find((a) => a.kind === 'video');
    if (videoAsset) {
      const videoBytes = await media.read(videoAsset.storage_key).catch(() => null);
      if (videoBytes && hasMp4AudioTrack(videoBytes)) {
        const upgraded = await analyzeFreestyleVideo({
          bytes: videoBytes,
          mime: videoAsset.mime,
          locale: effectiveLocale,
          mode: 'audio_precision',
          timeoutMs: 75_000,
          fetchImpl: deps.fetch,
          env: effectiveEnv,
        }).catch(() => null);
        if (upgraded) {
          videoAsset.analysis = upgraded;
          await deps.sql
            .query(
              'update freestyle_assets set analysis = $2::jsonb where id = $1 and user_id = $3',
              [videoAsset.id, JSON.stringify(upgraded), userId],
            )
            .catch(() => undefined);
        }
      }
    }
  }

  const directorAssets = await Promise.all(
    activeAssets.slice(0, 14).map(async (asset, idx) => {
      let thumbBytes: Uint8Array | undefined;
      let thumbMime: string | undefined;
      if (asset.kind === 'image' && idx < 6) {
        const providerResolution = resolveOutfitProviderStorageKey(asset);
        if (providerResolution.ok) {
          try {
            const raw = await media.read(providerResolution.key);
            const resized = await sharp(raw, { limitInputPixels: 40_000_000 })
              .rotate()
              .resize({ width: 768, height: 768, fit: 'inside', withoutEnlargement: true })
              .jpeg({ quality: 78 })
              .toBuffer();
            thumbBytes = new Uint8Array(resized);
            thumbMime = 'image/jpeg';
          } catch {
            // Ignore thumbnail error; director still sees metadata and text context.
          }
        }
      }
      const fashionMask = asset.role === 'outfit' ? readFashionMaskFromAnalysis(asset.analysis) : null;
      const petProfile = readPetProfileFromAnalysis(asset.analysis);
      return {
        id: asset.id,
        kind: asset.kind,
        role: asset.role,
        filename: asset.filename,
        durationSeconds: asset.duration_seconds !== null ? Number(asset.duration_seconds) : null,
        analysis: (asset.analysis as FilmSheet | PdfBriefDigest | null) ?? null,
        fashionMaskStatus: fashionMask?.status ?? null,
        petProfile,
        thumbBytes,
        thumbMime,
      };
    }),
  );

  const history = [...historyRes.rows].reverse().map((m) => ({ role: m.role, content: m.content }));
  const plan = await runFreestyleDirectorTurn({
    locale: effectiveLocale,
    userMessage: text,
    history,
    settings,
    assets: directorAssets,
    fetch: deps.fetch,
    env: deps.env,
  });

  if (!session.title && plan.suggestedProjectTitle?.trim()) {
    await deps.sql
      .query('update freestyle_sessions set title = $2 where id = $1', [
        sessionId,
        plan.suggestedProjectTitle.trim().slice(0, 120),
      ])
      .catch(() => undefined);
  }

  const assistantMsgId = randomUUID();
  const assistantCreatedAt = new Date(now.getTime() + 1);
  const assistantRes = await deps.sql.query<MessageRow>(
    `insert into freestyle_messages(id, session_id, user_id, role, content, asset_ids, director_plan, run_ids, created_at)
     values($1, $2, $3, 'assistant', $4, $5::jsonb, $6::jsonb, '[]'::jsonb, $7)
     returning *`,
    [
      assistantMsgId,
      sessionId,
      userId,
      plan.assistantReply,
      JSON.stringify(activeAssets.map((a) => a.id)),
      JSON.stringify(plan),
      assistantCreatedAt,
    ],
  );

  const refreshed = (await loadFreestyleSession(deps, userId, sessionId))!;
  return {
    ok: true,
    userMessage: toMessageView(userMsgRes.rows[0]!),
    assistantMessage: toMessageView(assistantRes.rows[0]!),
    plan,
    session: refreshed,
  };
}

export async function resolveFreestyleFromRender(
  deps: FreestyleDeps,
  userId: string,
  runId: string,
): Promise<{
  status: 'ok' | 'expired_draft' | 'not_found';
  sessionId: string | null;
  run: FreestyleRunView | null;
}> {
  if (!UUID_RE.test(userId) || !UUID_RE.test(runId)) {
    return { status: 'not_found', sessionId: null, run: null };
  }
  if (!(await freestyleTablesReady(deps.sql))) {
    return { status: 'not_found', sessionId: null, run: null };
  }

  const runRow = (
    await deps.sql.query<RunRow>(
      'select * from freestyle_runs where id = $1 and user_id = $2 limit 1',
      [runId, userId],
    )
  ).rows[0];
  if (!runRow) return { status: 'not_found', sessionId: null, run: null };

  const media = resolveMediaStore(deps);
  const assets = (
    await deps.sql.query<AssetRow>(
      'select * from freestyle_assets where session_id = $1 and user_id = $2',
      [runRow.session_id, userId],
    )
  ).rows;
  const assetById = new Map(assets.map((a) => [a.id, a]));
  const now = deps.now?.() ?? new Date();
  const view = toRunView(runRow, media, assetById, now);
  return {
    status: view.draftExpired ? 'expired_draft' : 'ok',
    sessionId: runRow.session_id,
    run: view,
  };
}

export async function forkFreestyleSession(
  deps: FreestyleDeps,
  userId: string,
  input: { projectId: string; sourceRunId?: string; title?: string },
): Promise<
  | { ok: true; session: FreestyleSessionView }
  | { ok: false; code: 'not_found' | 'invalid' | 'unavailable' }
> {
  if (!UUID_RE.test(userId) || !UUID_RE.test(input.projectId)) {
    return { ok: false, code: 'not_found' };
  }
  if (input.sourceRunId && !UUID_RE.test(input.sourceRunId)) {
    return { ok: false, code: 'not_found' };
  }
  if (!(await freestyleTablesReady(deps.sql))) return { ok: false, code: 'unavailable' };

  const originSession = (
    await deps.sql.query<SessionRow>(
      'select * from freestyle_sessions where id = $1 and user_id = $2',
      [input.projectId, userId],
    )
  ).rows[0];
  if (!originSession) return { ok: false, code: 'not_found' };

  let sourceRun: RunRow | null = null;
  if (input.sourceRunId) {
    sourceRun =
      (
        await deps.sql.query<RunRow>(
          'select * from freestyle_runs where id = $1 and session_id = $2 and user_id = $3',
          [input.sourceRunId, input.projectId, userId],
        )
      ).rows[0] ?? null;
    if (!sourceRun) return { ok: false, code: 'not_found' };
  }

  const baseSettings = parseSettings(originSession.settings);
  const title = (input.title?.trim() || (originSession.title ? `${originSession.title} v2` : 'Remix v2')).slice(0, 120);
  const forked = await createFreestyleSession(
    deps.sql,
    userId,
    { locale: originSession.locale, title, settings: baseSettings },
    deps.media,
  );
  if (!forked) return { ok: false, code: 'unavailable' };

  if (sourceRun && sourceRun.status === 'succeeded' && sourceRun.medium === 'image' && sourceRun.output_storage_key) {
    const media = resolveMediaStore(deps);
    const bytes = await media.read(sourceRun.output_storage_key).catch(() => null);
    if (bytes) {
      const mime = sourceRun.output_mime || 'image/png';
      const stored = await media.put(bytes, mime);
      const now = deps.now?.() ?? new Date();
      const expiresAt = new Date(now.getTime() + FREESTYLE_LIMITS.draftExpiryDays * 86_400_000);
      await deps.sql.query(
        `insert into freestyle_assets(
           id, session_id, user_id, kind, role, filename, mime, size_bytes,
           storage_key, duration_seconds, rights_confirmed_at, analysis, expires_at, created_at
         ) values($1, $2, $3, 'image', 'reference', $4, $5, $6, $7, null, $8, null, $9, $8)`,
        [
          randomUUID(),
          forked.id,
          userId,
          `v1-${sourceRun.id.slice(0, 8)}.${mime === 'image/jpeg' ? 'jpg' : 'png'}`,
          mime,
          bytes.byteLength,
          stored.key,
          now,
          expiresAt,
        ],
      );
    }
  }

  const loaded = await loadFreestyleSession(deps, userId, forked.id);
  return loaded ? { ok: true, session: loaded } : { ok: false, code: 'unavailable' };
}

function asAspect(raw: string | undefined, fallback: FreestyleAspect): FreestyleAspect {
  return raw && (FREESTYLE_ASPECTS as readonly string[]).includes(raw) ? (raw as FreestyleAspect) : fallback;
}

function defaultPromptForAssets(assets: AssetRow[], fallback: string): string {
  if (fallback.trim().length >= 4) return fallback.trim();
  const hasPerson = assets.some((a) => a.role === 'person');
  return hasPerson
    ? 'Preserve exact facial identity and natural skin texture from attached person photo in clean editorial daylight.'
    : 'Create a high-craft photograph or cinematic scene faithful to the attached references with natural lighting.';
}

function resolveOutfitProviderStorageKey(asset: AssetRow): { ok: true; key: string } | { ok: false } {
  const mask = asset.kind === 'image' ? readFashionMaskFromAnalysis(asset.analysis) : null;
  if (asset.role !== 'outfit' && mask?.status !== 'uncertain') {
    return { ok: true, key: asset.storage_key };
  }
  if (mask?.status === 'masked' && mask.maskedStorageKey) {
    return { ok: true, key: mask.maskedStorageKey };
  }
  if (mask?.status === 'clean_garment') {
    return { ok: true, key: asset.storage_key };
  }
  return { ok: false };
}

function resolveMaskedImageProviderKeys(assets: readonly AssetRow[]): string[] | null {
  const keys: string[] = [];
  for (const asset of assets) {
    const resolved = resolveOutfitProviderStorageKey(asset);
    if (!resolved.ok) return null;
    keys.push(resolved.key);
  }
  return keys;
}

type FreestyleSubmitFailureCode = 'provider_copyright' | 'provider_rejected' | 'provider_unavailable';

function classifyFreestyleSubmitError(err: unknown): {
  code: FreestyleSubmitFailureCode;
  detail: string;
} {
  if (err instanceof StudioProviderError) {
    const refusal = classifySunraRefusal({ message: err.detail });
    if (err.code === 'provider_copyright' || refusal === 'copyright') {
      return { code: 'provider_copyright', detail: err.detail.slice(0, 300) };
    }
    if (err.code === 'provider_rejected' || refusal !== null) {
      return { code: 'provider_rejected', detail: err.detail.slice(0, 300) };
    }
    return { code: 'provider_unavailable', detail: err.detail.slice(0, 300) };
  }
  const rawMessage = err instanceof Error ? err.message : String(err ?? 'provider_unavailable');
  const refusal = classifySunraRefusal({ message: rawMessage });
  if (refusal === 'copyright') {
    return { code: 'provider_copyright', detail: rawMessage.slice(0, 300) };
  }
  if (refusal !== null) {
    return { code: 'provider_rejected', detail: rawMessage.slice(0, 300) };
  }
  return { code: 'provider_unavailable', detail: rawMessage.slice(0, 300) };
}

type ReservationRefusal = Extract<ReserveFreestyleCreditsResult, { ok: false }>;

class ReservationRefused extends Error {
  constructor(readonly refusal: ReservationRefusal) {
    super(refusal.code);
  }
}

interface ReservedRunSpec {
  id: string;
  credits: number;
  medium: 'image' | 'video';
  reason: string;
  insert: (tx: SqlRunner) => Promise<RunRow>;
}

/**
 * Credits and the run rows that own them, in ONE transaction.
 *
 * A reservation is only ever settled through its run: by `pollFreestyleRun`, or by the submit
 * failure branch of the caller. Reserved in a transaction of its own, a failed
 * `insert into freestyle_runs` (a database hiccup, a foreign key) left the credits reserved with no
 * run that could ever release them. Here either both exist or neither does; in Compare-2 that holds
 * for the pair, so a second run that cannot be paid for or written takes the first one back with it.
 *
 * Lock order is unchanged: every reservation first (creator_subscriptions -> periods -> usage ->
 * user_credit_packs -> user_credit_reservations), the run rows after.
 */
async function reserveRuns(
  deps: FreestyleDeps,
  ctx: { userId: string; environment: FreestyleBillingEnvironment; now: Date },
  specs: readonly ReservedRunSpec[],
): Promise<{ ok: true; rows: RunRow[] } | { ok: false; refusal: ReservationRefusal }> {
  try {
    const rows = await deps.sql.transaction(async (tx) => {
      for (const spec of specs) {
        const reserve = await reserveFreestyleCredits(tx, {
          runRef: spec.id,
          userId: ctx.userId,
          environment: ctx.environment,
          credits: spec.credits,
          medium: spec.medium,
          reason: spec.reason,
          isStaff: deps.isStaff,
          now: ctx.now,
        });
        // Throwing is what rolls back the partial takes of a refused reservation and of its sibling.
        if (!reserve.ok) throw new ReservationRefused(reserve);
      }
      const inserted: RunRow[] = [];
      for (const spec of specs) inserted.push(await spec.insert(tx));
      return inserted;
    });
    return { ok: true, rows };
  } catch (err) {
    if (err instanceof ReservationRefused) return { ok: false, refusal: err.refusal };
    throw err;
  }
}

function reservationFailure(refusal: ReservationRefusal, needed: number = refusal.needed) {
  return {
    ok: false as const,
    code: refusal.code === 'insufficient_credits' ? ('insufficient_credits' as const) : ('unavailable' as const),
    needed,
    available: refusal.available,
  };
}

export async function startFreestyleGeneration(
  deps: FreestyleDeps,
  userId: string,
  sessionId: string,
  input: GenerateRequest,
): Promise<
  | {
      ok: true;
      batchId: string | null;
      runs: FreestyleRunView[];
      balance: FreestyleCreditBalanceView;
    }
  | {
      ok: false;
      code:
        | 'not_found'
        | 'invalid'
        | 'rights_required'
        | 'draft_expired'
        | 'insufficient_credits'
        | 'provider_rejected'
        | 'provider_copyright'
        | 'provider_unavailable'
        | 'happywan_person_ref_gated'
        | 'fashion_face_mask_required'
        | 'cost_confirmation_required'
        | 'starter_video_blocked'
        | 'unavailable';
      needed?: number;
      available?: number;
    }
> {
  if (!UUID_RE.test(userId) || !UUID_RE.test(sessionId)) return { ok: false, code: 'not_found' };
  if (!(await freestyleTablesReady(deps.sql))) return { ok: false, code: 'unavailable' };

  const session = (
    await deps.sql.query<SessionRow>(
      'select * from freestyle_sessions where id = $1 and user_id = $2',
      [sessionId, userId],
    )
  ).rows[0];
  if (!session) return { ok: false, code: 'not_found' };

  // `freestyle_runs.message_id` is a foreign key and this id comes from the request body: one that is
  // not a message of this session is a malformed request, refused before any credit moves.
  if (input.messageId) {
    if (!UUID_RE.test(input.messageId)) return { ok: false, code: 'invalid' };
    const owned = await deps.sql.query<{ id: string }>(
      'select id from freestyle_messages where id = $1 and session_id = $2 and user_id = $3',
      [input.messageId, sessionId, userId],
    );
    if (owned.rows.length === 0) return { ok: false, code: 'invalid' };
  }

  const env = deps.env ?? process.env;
  const provider = resolveProvider(deps);
  if (!provider) return { ok: false, code: 'provider_unavailable' };

  const environment = freestyleBillingEnvironment(deps.gatewayKind, env);
  const media = resolveMediaStore(deps);
  const appOrigin = resolveAppOrigin(env);
  const now = deps.now?.() ?? new Date();
  const settings = parseSettings(session.settings);

  const isVideoGeneration = input.medium === 'video' || input.mode === 'video' || input.mode === 'finalize';
  if (isVideoGeneration && input.costConfirmed !== true) {
    return { ok: false, code: 'cost_confirmation_required' };
  }
  if (!isVideoGeneration && settings.askBeforeGenerating && input.costConfirmed !== true) {
    return { ok: false, code: 'cost_confirmation_required' };
  }

  if (!session.title) {
    const autoTitle = deriveFreestyleProjectTitle({
      message: input.prompt ?? null,
      sourceTitle: settings.sourceContext?.title ?? null,
      medium: isVideoGeneration ? 'video' : 'image',
      locale: session.locale,
    });
    await deps.sql
      .query('update freestyle_sessions set title = $2, updated_at = $3 where id = $1', [
        sessionId,
        autoTitle,
        now,
      ])
      .catch(() => undefined);
  }

  const allAssets = (
    await deps.sql.query<AssetRow>(
      'select * from freestyle_assets where session_id = $1 and user_id = $2 order by coalesce(slot_index, 999) asc, created_at asc',
      [sessionId, userId],
    )
  ).rows;
  const assetById = new Map(allAssets.map((a) => [a.id, a]));
  const selectedAssets = Array.isArray(input.assetIds)
    ? allAssets.filter((a) => input.assetIds!.includes(a.id))
    : allAssets;

  const latestPlanRow = (
    await deps.sql.query<MessageRow>(
      "select * from freestyle_messages where session_id = $1 and user_id = $2 and director_plan is not null order by created_at desc limit 1",
      [sessionId, userId],
    )
  ).rows[0];
  const latestPlan = (latestPlanRow?.director_plan as FreestyleDirectorPlan | null) ?? null;

  // --- Finalize 480p Draft -> 1080p ---
  if (input.mode === 'finalize') {
    if (!input.sourceRunId) return { ok: false, code: 'invalid' };
    if (!UUID_RE.test(input.sourceRunId)) return { ok: false, code: 'not_found' };
    const sourceRun = (
      await deps.sql.query<RunRow>(
        'select * from freestyle_runs where id = $1 and session_id = $2 and user_id = $3',
        [input.sourceRunId, sessionId, userId],
      )
    ).rows[0];
    if (!sourceRun || sourceRun.status !== 'succeeded' || sourceRun.medium !== 'video') {
      return { ok: false, code: 'not_found' };
    }
    if (sourceRun.model_id === 'happywan') {
      return { ok: false, code: 'invalid' };
    }
    if (
      !sourceRun.draft_task_id ||
      !sourceRun.draft_expires_at ||
      new Date(sourceRun.draft_expires_at) <= now
    ) {
      return { ok: false, code: 'draft_expired' };
    }

    const sourceAssetIds = stringArray(sourceRun.input_asset_ids);
    const refVideo = sourceAssetIds.map((id) => assetById.get(id)).find((a) => a?.kind === 'video');
    const refSec =
      refVideo?.duration_seconds !== null && refVideo?.duration_seconds !== undefined
        ? Number(refVideo.duration_seconds)
        : sourceRun.duration_seconds ?? 5;
    const creditsNeeded = quoteFreestyleVideoCredits({
      resolution: '1080p',
      seconds: sourceRun.duration_seconds ?? 5,
      videoMode: 'finalize',
      referenceVideoSeconds: refSec,
      finalizeFromDirectReference: sourceRun.video_mode === 'direct_reference',
    });
    if (typeof input.quotedCredits === 'number' && creditsNeeded > input.quotedCredits) {
      return { ok: false, code: 'cost_confirmation_required', needed: creditsNeeded };
    }

    const req = buildStudioRequest({
      kind: 'video_final',
      model: 'seedance-2.5',
      prompt: sourceRun.compiled_prompt,
      params: {
        aspect: sourceRun.aspect,
        resolution: '1080p',
        seconds: sourceRun.duration_seconds ?? 5,
        audio: 'native',
        count: 1,
        locale: session.locale,
      },
      images: [],
      videos: [],
      draftTaskId: sourceRun.draft_task_id,
    });

    // Finishing a draft is deterministic: serialize concurrent finalize calls on the parent
    // `sourceRun` row lock inside the same transaction as credit reservation + run insertion so
    // two simultaneous requests (double-click or two tabs) can never double-reserve or double-submit.
    const runId = randomUUID();
    let finalizeOutcome:
      | { kind: 'not_found' }
      | { kind: 'in_flight'; row: RunRow }
      | { kind: 'created'; row: RunRow };
    try {
      finalizeOutcome = await deps.sql.transaction(async (tx) => {
        const lockedSource = (
          await tx.query<{ id: string }>(
            'select id from freestyle_runs where id = $1 and session_id = $2 and user_id = $3 for update',
            [sourceRun.id, sessionId, userId],
          )
        ).rows[0];
        if (!lockedSource) return { kind: 'not_found' as const };

        const existing = (
          await tx.query<RunRow>(
            `select * from freestyle_runs
              where source_run_id = $1 and session_id = $2 and user_id = $3
                and kind = 'video_final' and status in ('queued', 'running')
              order by created_at desc
              limit 1`,
            [sourceRun.id, sessionId, userId],
          )
        ).rows[0];
        if (existing) return { kind: 'in_flight' as const, row: existing };

        const reserve = await reserveFreestyleCredits(tx, {
          runRef: runId,
          userId,
          environment,
          credits: creditsNeeded,
          medium: 'video',
          reason: 'freestyle_finalize_1080',
          isStaff: deps.isStaff,
          now,
        });
        if (!reserve.ok) throw new ReservationRefused(reserve);

        const row = (
          await tx.query<RunRow>(
            `insert into freestyle_runs(
               id, session_id, message_id, batch_id, user_id, medium, kind, model_id, video_mode,
               aspect, resolution, duration_seconds, user_prompt, compiled_prompt, input_asset_ids,
               source_run_id, provider, status, estimated_credits, created_at, updated_at
             ) values(
               $1, $2, $3, null, $4, 'video', 'video_final', $5, 'finalize',
               $6, '1080p', $7, $8, $9, $10::jsonb,
               $11, $12, 'queued', $13, $14, $14
             ) returning *`,
            [
              runId,
              sessionId,
              input.messageId ?? null,
              userId,
              'seedance-2.5',
              sourceRun.aspect,
              sourceRun.duration_seconds ?? 5,
              sourceRun.user_prompt,
              sourceRun.compiled_prompt,
              JSON.stringify(sourceAssetIds),
              sourceRun.id,
              provider.name,
              creditsNeeded,
              now,
            ],
          )
        ).rows[0]!;
        return { kind: 'created' as const, row };
      });
    } catch (err) {
      if (err instanceof ReservationRefused) return reservationFailure(err.refusal);
      throw err;
    }

    if (finalizeOutcome.kind === 'not_found') return { ok: false, code: 'not_found' };
    if (finalizeOutcome.kind === 'in_flight') {
      const balance = await getFreestyleCreditBalance(deps.sql, userId, environment, now);
      return {
        ok: true,
        batchId: null,
        runs: [toRunView(finalizeOutcome.row, media, assetById, now)],
        balance,
      };
    }
    const inserted = finalizeOutcome.row;

    try {
      const { taskId } = await provider.submit(req);
      const { rows } = await deps.sql.query<RunRow>(
        "update freestyle_runs set status = 'running', provider_task_id = $2, updated_at = $3 where id = $1 returning *",
        [runId, taskId, deps.now?.() ?? new Date()],
      );
      await deps.sql.query('update freestyle_sessions set updated_at = $2 where id = $1', [sessionId, now]);
      const balance = await getFreestyleCreditBalance(deps.sql, userId, environment, now);
      return { ok: true, batchId: null, runs: [toRunView(rows[0] ?? inserted, media, assetById, now)], balance };
    } catch (err) {
      const classified = classifyFreestyleSubmitError(err);
      await settleFreestyleCredits(deps.sql, runId, 'released', now);
      await deps.sql.query(
        "update freestyle_runs set status = 'failed', error_code = $2, error_detail = $3, finished_at = $4, updated_at = $4 where id = $1",
        [runId, classified.code, classified.detail, deps.now?.() ?? new Date()],
      );
      return { ok: false, code: classified.code };
    }
  }

  // --- Image Generation (Single or Compare 2) ---
  if (input.medium === 'image' && (input.mode === 'single' || input.mode === 'compare_two')) {
    const aspect = asAspect(input.aspect ?? latestPlan?.suggestedAspect, settings.aspect);
    const resolution = input.imageResolution ?? settings.imageResolution;
    const imageAssets = selectedAssets.filter((a) => a.kind === 'image');
    const hasPerson = imageAssets.some((a) => a.role === 'person');
    const rawUserPrompt = input.prompt?.trim() ?? '';

    const primaryModel: FreestyleImageModelId =
      input.modelId && isFreestyleImageModelId(input.modelId)
        ? input.modelId
        : settings.imageModelMode === 'manual'
          ? settings.selectedImageModel
          : latestPlan?.recommendedImageModel ??
            pickAutoImageModels({
              intent: rawUserPrompt,
              hasPerson,
              referenceCount: imageAssets.length,
            }).primary;

    const compiledPrimary = defaultPromptForAssets(
      imageAssets,
      input.prompt?.trim() || latestPlan?.compiledImagePrompts.primary || '',
    );

    if (input.mode === 'single') {
      const spec = studioModel(primaryModel);
      const maxRefs = spec && spec.medium === 'image' ? spec.maxReferences : 10;
      const usedImageAssets = imageAssets.slice(0, maxRefs);
      const usedKeys = resolveMaskedImageProviderKeys(usedImageAssets);
      if (!usedKeys) {
        return { ok: false, code: 'fashion_face_mask_required' };
      }
      const imageUrls = usedKeys.map((key) => ({
        url: freestyleProviderMediaUrl(media, key, appOrigin),
      }));
      const creditsNeeded = quoteFreestyleImageCredits({
        modelId: primaryModel,
        resolution,
        references: usedImageAssets.length,
        aspect,
      });
      if (typeof input.quotedCredits === 'number' && creditsNeeded > input.quotedCredits) {
        return { ok: false, code: 'cost_confirmation_required', needed: creditsNeeded };
      }
      const req = buildStudioRequest({
        kind: 'image',
        model: primaryModel,
        prompt: compiledPrimary,
        params: {
          aspect,
          resolution,
          seconds: null,
          audio: null,
          count: 1,
          locale: session.locale,
        },
        images: imageUrls,
        videos: [],
      });

      const runId = randomUUID();
      const dbKind = usedImageAssets.length > 0 ? 'image_edit' : 'image_gen';
      const reserved = await reserveRuns(deps, { userId, environment, now }, [
        {
          id: runId,
          credits: creditsNeeded,
          medium: 'image',
          reason: `freestyle_image_${primaryModel}`,
          insert: async (tx) =>
            (
              await tx.query<RunRow>(
                `insert into freestyle_runs(
                   id, session_id, message_id, batch_id, user_id, medium, kind, model_id, video_mode,
                   aspect, resolution, duration_seconds, user_prompt, compiled_prompt, input_asset_ids,
                   source_run_id, provider, status, estimated_credits, created_at, updated_at
                 ) values(
                   $1, $2, $3, null, $4, 'image', $5, $6, null,
                   $7, $8, null, $9, $10, $11::jsonb,
                   null, $12, 'queued', $13, $14, $14
                 ) returning *`,
                [
                  runId,
                  sessionId,
                  input.messageId ?? null,
                  userId,
                  dbKind,
                  primaryModel,
                  aspect,
                  resolution,
                  rawUserPrompt || compiledPrimary,
                  compiledPrimary,
                  JSON.stringify(usedImageAssets.map((a) => a.id)),
                  provider.name,
                  creditsNeeded,
                  now,
                ],
              )
            ).rows[0]!,
        },
      ]);
      if (!reserved.ok) return reservationFailure(reserved.refusal);
      const inserted = reserved.rows[0]!;

      try {
        const { taskId } = await provider.submit(req);
        const { rows } = await deps.sql.query<RunRow>(
          "update freestyle_runs set status = 'running', provider_task_id = $2, updated_at = $3 where id = $1 returning *",
          [runId, taskId, deps.now?.() ?? new Date()],
        );
        await deps.sql.query('update freestyle_sessions set updated_at = $2 where id = $1', [sessionId, now]);
        const balance = await getFreestyleCreditBalance(deps.sql, userId, environment, now);
        return { ok: true, batchId: null, runs: [toRunView(rows[0] ?? inserted, media, assetById, now)], balance };
      } catch (err) {
        const classified = classifyFreestyleSubmitError(err);
        await settleFreestyleCredits(deps.sql, runId, 'released', now);
        await deps.sql.query(
          "update freestyle_runs set status = 'failed', error_code = $2, error_detail = $3, finished_at = $4, updated_at = $4 where id = $1",
          [runId, classified.code, classified.detail, deps.now?.() ?? new Date()],
        );
        return { ok: false, code: classified.code };
      }
    }

    // --- Compare 2 parallel generation ---
    let secondaryModel: FreestyleImageModelId =
      input.secondaryModelId && isFreestyleImageModelId(input.secondaryModelId)
        ? input.secondaryModelId
        : latestPlan?.secondaryImageModel && latestPlan.secondaryImageModel !== primaryModel
          ? latestPlan.secondaryImageModel
          : secondaryImageModelFor(primaryModel);
    if (secondaryModel === primaryModel) {
      secondaryModel = secondaryImageModelFor(primaryModel);
    }

    const compiledSecondary = defaultPromptForAssets(
      imageAssets,
      input.secondaryPrompt?.trim() || latestPlan?.compiledImagePrompts.secondary || compiledPrimary,
    );

    const specA = studioModel(primaryModel);
    const specB = studioModel(secondaryModel);
    const assetsA = imageAssets.slice(0, specA && specA.medium === 'image' ? specA.maxReferences : 10);
    const assetsB = imageAssets.slice(0, specB && specB.medium === 'image' ? specB.maxReferences : 10);
    const keysA = resolveMaskedImageProviderKeys(assetsA);
    const keysB = resolveMaskedImageProviderKeys(assetsB);
    if (!keysA || !keysB) {
      return { ok: false, code: 'fashion_face_mask_required' };
    }

    const creditsA = quoteFreestyleImageCredits({
      modelId: primaryModel,
      resolution,
      references: assetsA.length,
      aspect,
    });
    const creditsB = quoteFreestyleImageCredits({
      modelId: secondaryModel,
      resolution,
      references: assetsB.length,
      aspect,
    });
    if (typeof input.quotedCredits === 'number' && creditsA + creditsB > input.quotedCredits) {
      return { ok: false, code: 'cost_confirmation_required', needed: creditsA + creditsB };
    }

    const reqA = buildStudioRequest({
      kind: 'image',
      model: primaryModel,
      prompt: compiledPrimary,
      params: { aspect, resolution, seconds: null, audio: null, count: 1, locale: session.locale },
      images: keysA.map((key) => ({ url: freestyleProviderMediaUrl(media, key, appOrigin) })),
      videos: [],
    });
    const reqB = buildStudioRequest({
      kind: 'image',
      model: secondaryModel,
      prompt: compiledSecondary,
      params: { aspect, resolution, seconds: null, audio: null, count: 1, locale: session.locale },
      images: keysB.map((key) => ({ url: freestyleProviderMediaUrl(media, key, appOrigin) })),
      videos: [],
    });

    const batchId = randomUUID();
    const runAId = randomUUID();
    const runBId = randomUUID();

    const insertRun = async (
      tx: SqlRunner,
      id: string,
      modelId: FreestyleImageModelId,
      compiledPrompt: string,
      usedAssets: AssetRow[],
      credits: number,
    ) => {
      const dbKind = usedAssets.length > 0 ? 'image_edit' : 'image_gen';
      const { rows } = await tx.query<RunRow>(
        `insert into freestyle_runs(
           id, session_id, message_id, batch_id, user_id, medium, kind, model_id, video_mode,
           aspect, resolution, duration_seconds, user_prompt, compiled_prompt, input_asset_ids,
           source_run_id, provider, status, estimated_credits, created_at, updated_at
         ) values(
           $1, $2, $3, $4, $5, 'image', $6, $7, null,
           $8, $9, null, $10, $11, $12::jsonb,
           null, $13, 'queued', $14, $15, $15
         ) returning *`,
        [
          id,
          sessionId,
          input.messageId ?? null,
          batchId,
          userId,
          dbKind,
          modelId,
          aspect,
          resolution,
          rawUserPrompt || compiledPrompt,
          compiledPrompt,
          JSON.stringify(usedAssets.map((a) => a.id)),
          provider.name,
          credits,
          now,
        ],
      );
      return rows[0]!;
    };

    // Both reservations and both rows, or none: a pair the user cannot fully pay for starts nothing.
    const reserved = await reserveRuns(deps, { userId, environment, now }, [
      {
        id: runAId,
        credits: creditsA,
        medium: 'image',
        reason: `freestyle_compare_a_${primaryModel}`,
        insert: (tx) => insertRun(tx, runAId, primaryModel, compiledPrimary, assetsA, creditsA),
      },
      {
        id: runBId,
        credits: creditsB,
        medium: 'image',
        reason: `freestyle_compare_b_${secondaryModel}`,
        insert: (tx) => insertRun(tx, runBId, secondaryModel, compiledSecondary, assetsB, creditsB),
      },
    ]);
    if (!reserved.ok) return reservationFailure(reserved.refusal, creditsA + creditsB);
    const rowA = reserved.rows[0]!;
    const rowB = reserved.rows[1]!;

    const [subA, subB] = await Promise.allSettled([provider.submit(reqA), provider.submit(reqB)]);

    const finalizeSubmit = async (id: string, fallbackRow: RunRow, res: PromiseSettledResult<{ taskId: string }>): Promise<RunRow> => {
      if (res.status === 'fulfilled') {
        const { rows } = await deps.sql.query<RunRow>(
          "update freestyle_runs set status = 'running', provider_task_id = $2, updated_at = $3 where id = $1 returning *",
          [id, res.value.taskId, deps.now?.() ?? new Date()],
        );
        return rows[0] ?? fallbackRow;
      }
      const classified = classifyFreestyleSubmitError(res.reason);
      await settleFreestyleCredits(deps.sql, id, 'released', now);
      const { rows } = await deps.sql.query<RunRow>(
        "update freestyle_runs set status = 'failed', error_code = $2, error_detail = $3, finished_at = $4, updated_at = $4 where id = $1 returning *",
        [id, classified.code, classified.detail, deps.now?.() ?? new Date()],
      );
      return rows[0] ?? fallbackRow;
    };

    const finalA = await finalizeSubmit(runAId, rowA, subA);
    const finalB = await finalizeSubmit(runBId, rowB, subB);
    if (finalA.status === 'failed' && finalB.status === 'failed') {
      const code: FreestyleSubmitFailureCode =
        finalA.error_code === 'provider_copyright' || finalB.error_code === 'provider_copyright'
          ? 'provider_copyright'
          : finalA.error_code === 'provider_rejected' || finalB.error_code === 'provider_rejected'
            ? 'provider_rejected'
            : 'provider_unavailable';
      return { ok: false, code };
    }

    await deps.sql.query('update freestyle_sessions set updated_at = $2 where id = $1', [sessionId, now]);
    const balance = await getFreestyleCreditBalance(deps.sql, userId, environment, now);
    return {
      ok: true,
      batchId,
      runs: [toRunView(finalA, media, assetById, now), toRunView(finalB, media, assetById, now)],
      balance,
    };
  }

  // --- Video Generation (Seedance 2.5 or HappyWan) ---
  if (input.medium === 'video' || input.mode === 'video') {
    const selectedVideoModel =
      input.videoModelId ?? settings.selectedVideoModel ?? FREESTYLE_VIDEO_MODEL_ID;
    const aspect = asAspect(input.aspect ?? latestPlan?.suggestedAspect, settings.aspect);
    const videoSpec = freestyleVideoModelSpec(selectedVideoModel);
    const minSec = videoSpec.minSeconds;
    const maxSec = videoSpec.maxSeconds;
    const duration = Math.max(
      minSec,
      Math.min(maxSec, input.durationSeconds ?? latestPlan?.suggestedDurationSeconds ?? settings.durationSeconds),
    );
    const videoRes = input.videoResolution ?? settings.videoResolution;
    const videoAssets = selectedAssets.filter((a) => a.kind === 'video');
    const imageAssets = selectedAssets.filter((a) => a.kind === 'image').slice(0, 9);
    const audioAssets = selectedAssets.filter((a) => a.kind === 'audio').slice(0, 3);

    if (selectedVideoModel === 'happywan' && !happyWanPersonRefEnabled(env)) {
      const hasPersonRef = selectedAssets.some((a) => a.role === 'person');
      if (hasPersonRef) {
        return { ok: false, code: 'happywan_person_ref_gated' };
      }
    }

    const resolvedImageKeys = resolveMaskedImageProviderKeys(imageAssets);
    if (!resolvedImageKeys) {
      return { ok: false, code: 'fashion_face_mask_required' };
    }

    let effectiveMode: Exclude<FreestyleRunView['videoMode'], 'finalize' | null>;
    let refVideoSec = 0;
    let usedAssetIds: string[] = [];

    if (videoAssets.length > 0) {
      const requestedRefMode = input.videoMode ?? settings.videoMode;
      effectiveMode = requestedRefMode === 'blueprint' ? 'blueprint' : 'direct_reference';
      const primaryRefVideo = videoAssets[0]!;
      refVideoSec =
        primaryRefVideo.duration_seconds !== null && primaryRefVideo.duration_seconds !== undefined
          ? Number(primaryRefVideo.duration_seconds)
          : duration;

      if (effectiveMode === 'direct_reference') {
        if (!primaryRefVideo.rights_confirmed_at) {
          if (input.rightsConfirmed === true) {
            await deps.sql.query(
              'update freestyle_assets set rights_confirmed_at = $2 where id = $1',
              [primaryRefVideo.id, now],
            );
          } else {
            return { ok: false, code: 'rights_required' };
          }
        }
        usedAssetIds = [primaryRefVideo.id, ...imageAssets.map((a) => a.id), ...audioAssets.map((a) => a.id)];
      } else {
        usedAssetIds = [...imageAssets.map((a) => a.id), ...audioAssets.map((a) => a.id)];
      }
    } else if (imageAssets.length > 0) {
      effectiveMode = input.videoMode === 'blueprint' ? 'blueprint' : 'image_to_video';
      usedAssetIds = [...imageAssets.map((a) => a.id), ...audioAssets.map((a) => a.id)];
    } else {
      effectiveMode = 'text_to_video';
      usedAssetIds = audioAssets.map((a) => a.id);
    }

    const quoteMode: FreestyleVideoQuoteMode =
      effectiveMode === 'direct_reference'
        ? 'direct_reference'
        : effectiveMode === 'blueprint'
          ? 'blueprint'
          : effectiveMode === 'image_to_video'
            ? 'image_to_video'
            : 'text_to_video';

    const creditsNeeded =
      selectedVideoModel === 'happywan'
        ? quoteFreestyleHappyWanCredits({
            resolution: videoRes,
            seconds: duration,
            referenceVideoSeconds: effectiveMode === 'direct_reference' ? refVideoSec : undefined,
          })
        : quoteFreestyleVideoCredits({
            resolution: videoRes,
            seconds: duration,
            videoMode: quoteMode,
            referenceVideoSeconds: refVideoSec,
          });
    if (typeof input.quotedCredits === 'number' && creditsNeeded > input.quotedCredits) {
      return { ok: false, code: 'cost_confirmation_required', needed: creditsNeeded };
    }

    let compiledPrompt = defaultPromptForAssets(
      selectedAssets,
      input.prompt?.trim() || latestPlan?.compiledVideoPrompt || '',
    );
    if (effectiveMode === 'blueprint' && !latestPlan?.compiledVideoPrompt) {
      const sheet = videoAssets[0]?.analysis as FilmSheet | null | undefined;
      if (sheet && Array.isArray(sheet.shots) && sheet.shots.length > 0) {
        const shotsLine = sheet.shots
          .slice(0, 4)
          .map((s) => `${s.camera || s.framing || 'camera'}: ${s.action || ''}`.trim())
          .filter(Boolean)
          .join(' | ');
        const lookLine = sheet.look
          ? [sheet.look.lighting, sheet.look.palette, sheet.look.texture].filter(Boolean).join(', ')
          : '';
        const blueprintDirective = [
          sheet.summary ? `Blueprint summary: ${sheet.summary}` : '',
          lookLine ? `Look & palette: ${lookLine}` : '',
          sheet.setting ? `Setting: ${sheet.setting}` : '',
          shotsLine ? `Camera & blocking blueprint: ${shotsLine}` : '',
        ]
          .filter(Boolean)
          .join('. ');
        if (blueprintDirective) {
          compiledPrompt = `${compiledPrompt}\n\n${blueprintDirective}`.slice(0, 13_900).trim();
        }
      }
    }

    if (selectedVideoModel === 'happywan') {
      compiledPrompt = compiledPrompt.slice(0, HAPPYWAN_PROMPT_MAX_CHARS).trim();
    }

    // Genjutsu auto-selfie bind: when remixing a reference video with no explicit photo attached yet,
    // automatically pull the user's saved default selfie (`identity_selfies`) as `@Image1`.
    const effectiveImageKeys = [...resolvedImageKeys];
    if (effectiveMode === 'direct_reference' && effectiveImageKeys.length === 0) {
      try {
        const saved = await currentSelfie(deps.sql, userId);
        if (saved && deps.renderStore) {
          const selfieRead = await readSavedSelfie(deps.sql, deps.renderStore, userId, saved.id);
          if (selfieRead.ok && selfieRead.photo.bytes.byteLength) {
            const uploadedSelfie = await media.put(selfieRead.photo.bytes, selfieRead.photo.mime);
            effectiveImageKeys.push(uploadedSelfie.key);
          }
        }
      } catch {
        /* Best-effort saved selfie binding; continue without blocking remix. */
      }
    }

    const requestImages: Array<{ url: string; frame?: 'start' | 'end' }> =
      effectiveMode === 'image_to_video' && effectiveImageKeys.length === 1 && audioAssets.length === 0
        ? [{ url: freestyleProviderMediaUrl(media, effectiveImageKeys[0]!, appOrigin), frame: 'start' }]
        : effectiveImageKeys.map((key) => ({ url: freestyleProviderMediaUrl(media, key, appOrigin) }));

    let requestVideos =
      effectiveMode === 'direct_reference' && videoAssets[0]
        ? [{ url: freestyleProviderMediaUrl(media, videoAssets[0]!.storage_key, appOrigin) }]
        : [];

    const requestAudios = audioAssets.map((a) => ({
      url: freestyleProviderMediaUrl(media, a.storage_key, appOrigin),
    }));

    if (effectiveMode === 'direct_reference' && requestVideos[0]) {
      const prepared = await prepareFreestyleGenjutsuRemix(
        {
          referenceVideoUrl: requestVideos[0].url,
          prompt: compiledPrompt,
          sheet: (videoAssets[0]?.analysis as FilmSheet | null | undefined) ?? null,
          hasUserAudio: requestAudios.length > 0,
        },
        { media, appOrigin, env, fetch: deps.fetch },
      );
      requestVideos = [{ url: prepared.videoUrl }];
      const nextPrompt =
        selectedVideoModel === 'happywan'
          ? prepared.prompt.slice(0, HAPPYWAN_PROMPT_MAX_CHARS).trim()
          : prepared.prompt;
      compiledPrompt = nextPrompt || compiledPrompt;
      if (prepared.extraAudioUrl && requestAudios.length === 0) {
        requestAudios.push({ url: prepared.extraAudioUrl });
      }
    }

    let req;
    if (selectedVideoModel === 'happywan') {
      const hasImageTokenInPrompt = /\bImage\s+\d+|@Image\d+/i.test(compiledPrompt);
      const useFirstFrame =
        effectiveMode === 'image_to_video' &&
        resolvedImageKeys.length === 1 &&
        requestVideos.length === 0 &&
        requestAudios.length === 0 &&
        !hasImageTokenInPrompt;

      try {
        req = happyWanRequest({
          model: 'happywan',
          prompt: compiledPrompt,
          resolution: videoRes,
          ratio: aspect,
          seconds: duration,
          audio: true,
          ...(useFirstFrame
            ? { firstFrameUrl: requestImages[0]!.url }
            : {
                referenceImages: requestImages.map((img) => img.url),
                referenceVideos: requestVideos.map((v) => v.url),
                referenceAudios: requestAudios.map((a) => a.url),
                ...(requestImages.length > 0 || requestVideos.length > 0 || requestAudios.length > 0
                  ? { referenceTaskType: 'reference' as const }
                  : { referenceTaskType: 'auto' as const }),
              }),
        });
      } catch (err) {
        if (err instanceof HappyWanRequestError) {
          return { ok: false, code: 'invalid' };
        }
        throw err;
      }
    } else {
      const providerResolution = videoRes === '480p' ? 'draft' : videoRes;
      req =
        effectiveMode === 'direct_reference' || effectiveMode === 'blueprint'
          ? buildStudioRequest({
              kind: 'video_remix',
              model: 'seedance-2.5',
              prompt: compiledPrompt,
              params: {
                aspect,
                resolution: providerResolution,
                seconds: duration,
                audio: 'native',
                count: 1,
                locale: session.locale,
                method: effectiveMode === 'direct_reference' ? 'reference' : 'blueprint',
              },
              images: requestImages,
              videos: requestVideos,
              audios: requestAudios,
            })
          : buildStudioRequest({
              kind: 'video',
              model: 'seedance-2.5',
              prompt: compiledPrompt,
              params: {
                aspect,
                resolution: providerResolution,
                seconds: duration,
                audio: 'native',
                count: 1,
                locale: session.locale,
              },
              images: requestImages,
              videos: [],
              audios: requestAudios,
            });
    }

    const runId = randomUUID();
    const dbKind: FreestyleRunView['kind'] =
      effectiveMode === 'direct_reference'
        ? 'video_reference'
        : effectiveMode === 'image_to_video' && requestImages[0]?.frame === 'start'
          ? 'video_image'
          : imageAssets.length > 0 || audioAssets.length > 0
            ? 'video_reference'
            : 'video_text';

    const reserved = await reserveRuns(deps, { userId, environment, now }, [
      {
        id: runId,
        credits: creditsNeeded,
        medium: 'video',
        reason: `freestyle_video_${selectedVideoModel}_${effectiveMode}_${videoRes}`,
        insert: async (tx) =>
          (
            await tx.query<RunRow>(
              `insert into freestyle_runs(
                 id, session_id, message_id, batch_id, user_id, medium, kind, model_id, video_mode,
                 aspect, resolution, duration_seconds, user_prompt, compiled_prompt, input_asset_ids,
                 source_run_id, provider, status, estimated_credits, created_at, updated_at
               ) values(
                 $1, $2, $3, null, $4, 'video', $5, $6, $7,
                 $8, $9, $10, $11, $12, $13::jsonb,
                 null, $14, 'queued', $15, $16, $16
               ) returning *`,
              [
                runId,
                sessionId,
                input.messageId ?? null,
                userId,
                dbKind,
                selectedVideoModel,
                effectiveMode,
                aspect,
                videoRes,
                duration,
                input.prompt?.trim() || compiledPrompt,
                compiledPrompt,
                JSON.stringify(usedAssetIds),
                provider.name,
                creditsNeeded,
                now,
              ],
            )
          ).rows[0]!,
      },
    ]);
    if (!reserved.ok) return reservationFailure(reserved.refusal);
    const inserted = reserved.rows[0]!;

    try {
      const { taskId } = await provider.submit(req);
      const { rows } = await deps.sql.query<RunRow>(
        "update freestyle_runs set status = 'running', provider_task_id = $2, updated_at = $3 where id = $1 returning *",
        [runId, taskId, deps.now?.() ?? new Date()],
      );
      await deps.sql.query('update freestyle_sessions set updated_at = $2 where id = $1', [sessionId, now]);
      const balance = await getFreestyleCreditBalance(deps.sql, userId, environment, now);
      return { ok: true, batchId: null, runs: [toRunView(rows[0] ?? inserted, media, assetById, now)], balance };
    } catch (err) {
      const classified = classifyFreestyleSubmitError(err);
      await settleFreestyleCredits(deps.sql, runId, 'released', now);
      await deps.sql.query(
        "update freestyle_runs set status = 'failed', error_code = $2, error_detail = $3, finished_at = $4, updated_at = $4 where id = $1",
        [runId, classified.code, classified.detail, deps.now?.() ?? new Date()],
      );
      return { ok: false, code: classified.code };
    }
  }

  return { ok: false, code: 'invalid' };
}

export async function pollFreestyleRun(
  deps: FreestyleDeps,
  userId: string,
  runId: string,
): Promise<FreestyleRunView | null> {
  if (!UUID_RE.test(userId) || !UUID_RE.test(runId)) return null;
  if (!(await freestyleTablesReady(deps.sql))) return null;

  const { rows } = await deps.sql.query<RunRow>(
    'select * from freestyle_runs where id = $1 and user_id = $2',
    [runId, userId],
  );
  const run = rows[0];
  if (!run) return null;

  const media = resolveMediaStore(deps);
  const assets = (
    await deps.sql.query<AssetRow>('select * from freestyle_assets where session_id = $1', [run.session_id])
  ).rows;
  const assetById = new Map(assets.map((a) => [a.id, a]));
  const now = deps.now?.() ?? new Date();

  if (run.status === 'succeeded' || run.status === 'failed' || run.status === 'cancelled') {
    return toRunView(run, media, assetById, now);
  }
  if (!run.provider_task_id) {
    // The invocation that reserved these credits died between the insert and recording the task
    // (a timeout, a deploy). Nothing can ever finish this run, so nothing else would ever release
    // its credits or end the studio's polling: fail it and give the credits back.
    if (run.status === 'queued' && now.getTime() - new Date(run.created_at).getTime() > SUBMIT_ABANDONED_AFTER_MS) {
      const abandonedRow = await deps.sql.transaction(async (tx) => {
        const abandoned = await tx.query<RunRow>(
          `update freestyle_runs
              set status = 'failed',
                  error_code = 'provider_unavailable',
                  error_detail = 'submit abandoned before a provider task was recorded',
                  finished_at = $2,
                  updated_at = $2
            where id = $1
              and status = 'queued'
              and provider_task_id is null
            returning *`,
          [run.id, now],
        );
        const row = abandoned.rows[0] ?? null;
        if (!row) return null;
        await settleFreestyleCredits(tx, run.id, 'released', now);
        return row;
      });
      const latest =
        abandonedRow ??
        (
          await deps.sql.query<RunRow>(
            'select * from freestyle_runs where id = $1 and user_id = $2',
            [run.id, userId],
          )
        ).rows[0] ??
        run;
      return toRunView(latest, media, assetById, now);
    }
    return toRunView(run, media, assetById, now);
  }

  const provider = resolveProvider(deps);
  if (!provider) return toRunView(run, media, assetById, now);

  let status;
  try {
    status = await provider.status(run.provider_task_id);
  } catch {
    return toRunView(run, media, assetById, now);
  }
  if (status.state === 'pending') {
    if (run.status === 'queued') {
      const updated = await deps.sql.query<RunRow>(
        "update freestyle_runs set status = 'running', updated_at = $2 where id = $1 returning *",
        [run.id, now],
      );
      return toRunView(updated.rows[0] ?? run, media, assetById, now);
    }
    return toRunView(run, media, assetById, now);
  }

  if (status.state === 'failed') {
    await settleFreestyleCredits(deps.sql, run.id, 'released', now);
    const refusal = classifySunraRefusal({ code: status.code, message: status.detail });
    const effectiveCode =
      refusal === 'copyright'
        ? 'provider_copyright'
        : status.code === 'provider_rejected' || (status.code === 'failed' && refusal !== null)
          ? 'provider_rejected'
          : status.code;
    const updated = await deps.sql.query<RunRow>(
      `update freestyle_runs
          set status = 'failed',
              error_code = $2,
              error_detail = $3,
              finished_at = $4,
              updated_at = $4
        where id = $1
          and status in ('queued', 'running')
        returning *`,
      [run.id, effectiveCode, status.detail.slice(0, 300), now],
    );
    const latest =
      updated.rows[0] ??
      (
        await deps.sql.query<RunRow>(
          'select * from freestyle_runs where id = $1 and user_id = $2',
          [run.id, userId],
        )
      ).rows[0] ??
      run;
    return toRunView(latest, media, assetById, now);
  }

  const primaryOutput = status.outputs[0];
  if (!primaryOutput) {
    await settleFreestyleCredits(deps.sql, run.id, 'released', now);
    const updated = await deps.sql.query<RunRow>(
      `update freestyle_runs
          set status = 'failed',
              error_code = 'empty_output',
              finished_at = $2,
              updated_at = $2
        where id = $1
          and status in ('queued', 'running')
        returning *`,
      [run.id, now],
    );
    const latest =
      updated.rows[0] ??
      (
        await deps.sql.query<RunRow>(
          'select * from freestyle_runs where id = $1 and user_id = $2',
          [run.id, userId],
        )
      ).rows[0] ??
      run;
    return toRunView(latest, media, assetById, now);
  }

  let downloaded;
  try {
    downloaded = await provider.download(primaryOutput.url);
  } catch {
    return toRunView(run, media, assetById, now);
  }
  const outputMime =
    downloaded.mime ?? primaryOutput.mime ?? (run.medium === 'video' ? 'video/mp4' : 'image/png');
  const stored = await media.put(downloaded.bytes, outputMime);
  const draftTaskId =
    run.resolution === '480p' ? (status.draftTaskId ?? run.provider_task_id) : null;
  const draftExpiresAt = draftTaskId
    ? new Date(now.getTime() + FREESTYLE_LIMITS.draftExpiryDays * 86_400_000)
    : null;

  await settleFreestyleCredits(deps.sql, run.id, 'consumed', now);

  const updated = await deps.sql.query<RunRow>(
    `update freestyle_runs
        set status = 'succeeded',
            provider_billed = true,
            billed_usd = $2,
            output_storage_key = $3,
            output_mime = $4,
            output_duration_seconds = $5,
            draft_task_id = $6,
            draft_expires_at = $7,
            finished_at = $8,
            updated_at = $8
      where id = $1
        and status in ('queued', 'running')
      returning *`,
    [
      run.id,
      status.costUsd ?? null,
      stored.key,
      outputMime,
      primaryOutput.seconds ?? run.duration_seconds,
      draftTaskId,
      draftExpiresAt,
      now,
    ],
  );

  const latest =
    updated.rows[0] ??
    (
      await deps.sql.query<RunRow>(
        'select * from freestyle_runs where id = $1 and user_id = $2',
        [run.id, userId],
      )
    ).rows[0] ??
    run;

  return toRunView(latest, media, assetById, now);
}

export async function selectFreestyleRun(
  deps: FreestyleDeps,
  userId: string,
  runId: string,
): Promise<FreestyleRunView | null> {
  if (!UUID_RE.test(userId) || !UUID_RE.test(runId)) return null;
  if (!(await freestyleTablesReady(deps.sql))) return null;

  const target = (
    await deps.sql.query<RunRow>(
      "select * from freestyle_runs where id = $1 and user_id = $2 and status = 'succeeded'",
      [runId, userId],
    )
  ).rows[0];
  if (!target) return null;

  const updated = await deps.sql.transaction(async (tx) => {
    if (target.batch_id) {
      await tx.query(
        'update freestyle_runs set selected = false where batch_id = $1 and user_id = $2',
        [target.batch_id, userId],
      );
    } else {
      await tx.query(
        'update freestyle_runs set selected = false where session_id = $1 and user_id = $2',
        [target.session_id, userId],
      );
    }
    const { rows } = await tx.query<RunRow>(
      'update freestyle_runs set selected = true, updated_at = $2 where id = $1 returning *',
      [runId, deps.now?.() ?? new Date()],
    );
    return rows[0]!;
  });

  const media = resolveMediaStore(deps);
  const assets = (
    await deps.sql.query<AssetRow>('select * from freestyle_assets where session_id = $1', [target.session_id])
  ).rows;
  const assetById = new Map(assets.map((a) => [a.id, a]));
  return toRunView(updated, media, assetById, deps.now?.() ?? new Date());
}
