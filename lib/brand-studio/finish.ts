/**
 * `finishing` -> `succeeded` | `failed` (docs/BRAND-STUDIO-V2.md §7, §8.3): download what the provider
 * (or the lane worker) made, composite a region edit back into its original, store result + thumbnail
 * in the media store, and settle the usage at the real cost. Each output is stored once: a retry only
 * touches outputs still `pending`.
 */
import { adjustOrganizationStorageBytes } from '@/lib/brands/storage-quota';
import { createMediaRendererClient } from '@/lib/renders/media-renderer-client';
import type { StudioErrorCode } from './contracts';
import { kindOfMime, imageInfo, sha256Hex, sniffMime, thumbnailWebp, videoInfo } from './files';
import { dropWorkingFiles, failPendingOutputs, saveJob } from './job-store';
import { isRemixCutSyncEligible } from './remix-prep';
import { providerUrl } from './prepare';
import { downloadResult } from './provider/download';
import { scheduleClipReading } from './revision/clip';
import { loadRevisionRecipe } from './revision/recipe';
import type { JobRow, OutputRow, StudioDeps, StudioPendingResult } from './types';
import { musicUsageKrw, settledUsageKrw } from './usage-rate';
import { audioSeconds } from './sound/audio-info';
import { logMusicBlock } from './sound/warnings';

const now = (deps: StudioDeps) => (deps.now?.() ?? new Date()).toISOString();

export async function fetchResult(deps: StudioDeps, url: string): Promise<{ bytes: Uint8Array; mime: string | null }> {
  // The provider downloads (the fake serves its own `fake://` files; Sunra's is a guarded https fetch).
  // With no API provider configured (account lane only), the same guarded download runs directly.
  return deps.provider ? deps.provider.download(url) : downloadResult(globalThis.fetch, url);
}

class RegionMisalignedError extends Error {
  readonly residual: number;
  constructor(residual: number) {
    super(`region_misaligned (residual=${residual.toFixed(2)})`);
    this.residual = residual;
  }
}

interface StoredPatch {
  patchKey: string;
  maskKey: string | null;
  box: { left: number; top: number; width: number; height: number };
}

async function storeOne(deps: StudioDeps, job: JobRow, output: OutputRow, result: StudioPendingResult): Promise<StoredPatch | null> {
  const fetched = await fetchResult(deps, result.url);
  let bytes = fetched.bytes;
  let mime = sniffMime(bytes);
  const wrongKind =
    output.kind === 'image'
      ? !mime || kindOfMime(mime) !== 'image'
      : output.kind === 'audio'
        ? mime !== 'audio/mpeg' && mime !== 'audio/wav'
        : mime !== 'video/mp4' && mime !== 'video/quicktime';
  if (wrongKind) {
    throw new Error(`result is not ${output.kind} (${fetched.mime ?? 'unknown'})`);
  }
  const remixEligible =
    output.kind === 'video' &&
    Boolean(job.work.remixPrep?.sourceVideoUrl) &&
    !job.params?.revision &&
    (job.kind === 'video_final' || isRemixCutSyncEligible(job));
  if (remixEligible && (deps.mediaRenderer !== undefined || deps.env.provider === 'live')) {
    const renderer =
      deps.mediaRenderer === undefined
        ? createMediaRendererClient(deps.intelDeps.env, deps.intelDeps.fetch)
        : deps.mediaRenderer;
    const rp = job.work.remixPrep;
    if (renderer?.remixMaster && rp?.sourceVideoUrl) {
      try {
        const vocalsUrl = rp.vocalsKey ? providerUrl(deps, deps.media.url(rp.vocalsKey)) : null;
        const noVocalsUrl = rp.noVocalsKey ? providerUrl(deps, deps.media.url(rp.noVocalsKey)) : null;
        const mastered = await renderer.remixMaster({
          requestId: `${job.id}-${output.idx}`,
          generatedUrl: result.url,
          sourceUrl: rp.sourceVideoUrl,
          vocalsUrl,
          noVocalsUrl,
          cutTimestampsSec: rp.cutTimestampsSec,
          audioMode: job.params.audio === 'silent' ? 'silent' : job.params.audio === 'ambient' ? 'ambient' : 'native',
        });
        bytes = mastered.bytes;
        mime = mastered.mime;
      } catch (error) {
        deps.log?.('studio_remix_master_fallback', {
          jobId: job.id,
          idx: output.idx,
          message: error instanceof Error ? error.message.slice(0, 180) : 'unknown',
        });
      }
    }
  }
  const region = job.kind === 'region_edit' ? job.work.region : undefined;
  let patchPng: Buffer | undefined;
  let maskPng: Buffer | undefined;
  let patchBox = region?.plan.box;
  if (region) {
    const original = await deps.media.read(region.sourceKey);
    const composed = await deps.intel.compositeRegion({ original, edited: bytes, plan: region.plan });
    const bypassFake = deps.provider?.name === 'fake' && !job.prompt.includes('[[fake:misalign]]');
    if (composed.misaligned && !bypassFake) {
      throw new RegionMisalignedError(composed.ringResidual ?? 0);
    }
    bytes = composed.bytes;
    mime = composed.mime;
    patchPng = composed.patchPng;
    maskPng = composed.maskPng;
    // Region edit v2 may widen the paste zone; the patch covers the zone it used.
    if (composed.box) patchBox = composed.box;
  }
  const keys: string[] = [];
  try {
    const { key } = await deps.media.put(bytes, mime!);
    keys.push(key);
    let width: number | null = null, height: number | null = null, durationMs: number | null = null, thumbKey: string | null = null;
    let storedPatch: StoredPatch | null = null;
    if (output.kind === 'image') {
      const size = await imageInfo(bytes);
      width = size?.width ?? null;
      height = size?.height ?? null;
      thumbKey = (await deps.media.put(await thumbnailWebp(bytes), 'image/webp')).key;
      keys.push(thumbKey);
      if (region && patchPng) {
        const patchKey = (await deps.media.put(patchPng, 'image/png')).key;
        keys.push(patchKey);
        let maskKey: string | null = null;
        if (maskPng) {
          maskKey = (await deps.media.put(maskPng, 'image/png')).key;
          keys.push(maskKey);
        }
        storedPatch = { patchKey, maskKey, box: { ...(patchBox ?? region.plan.box) } };
      }
    } else if (output.kind === 'audio') {
      // The file's own length; the engine's reported one only when the bytes say nothing.
      const read = audioSeconds(bytes, mime);
      const seconds = read ?? (typeof result.seconds === 'number' && result.seconds > 0 ? result.seconds : null);
      durationMs = seconds === null ? null : Math.round(seconds * 1000);
    } else {
      const info = videoInfo(bytes);
      width = info?.width ?? null;
      height = info?.height ?? null;
      durationMs = info?.durationMs ?? (typeof result.seconds === 'number' ? Math.round(result.seconds * 1000) : null);
    }
    const stored = (
      await deps.sql.query(
        `update brand_studio_outputs set status = 'ready', storage_key = $2, thumb_key = $3, mime = $4, bytes = $5, width = $6,
            height = $7, duration_ms = $8, sha256 = $9, draft_task_id = coalesce($10, draft_task_id)
          where id = $1 and status = 'pending' and deleted_at is null returning id`,
        // A draft id is kept only on a result planned as a draft (./reference-video.ts `isDraftRun`), whatever
        // a lane reports: "finish at 1080p" is offered from it, and the provider refuses any other task id.
        [output.id, key, thumbKey, mime, bytes.byteLength, width, height, durationMs, sha256Hex(bytes), output.is_draft ? (result.draftTaskId ?? null) : null],
      )
    ).rows[0];
    if (!stored) throw new Error('output no longer pending');
    await adjustOrganizationStorageBytes(deps.sql, job.organization_id, bytes.byteLength);
    return storedPatch;
  } catch (error) {
    for (const key of keys) await deps.media.delete(key).catch(() => undefined);
    throw error;
  }
}

/** Tries per result before a stored-result failure is final. */
const STORE_ATTEMPTS = 3;
/** Failures another try cannot fix: the file is the wrong kind, refused, or too large. */
const PERMANENT_STORE_ERROR = /^result is not |refused address|too large|no longer pending/;

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return 'unknown';
  }
}

/**
 * Music (docs/BRAND-SOUND-STUDIO.md §7.2): one request, one slot, one or more versions. Each version after the
 * first gets its own pending result row and its own entry in `results`, so storing, retries and the list treat
 * every version alike. Safe to run again: a row already there is kept (`brand_studio_outputs_slot`).
 */
async function spreadVersions(
  deps: StudioDeps,
  job: JobRow,
  work: JobRow['work'] & { results: NonNullable<JobRow['work']['results']> },
  kind: 'audio' | 'image',
): Promise<void> {
  const first = work.results['0'];
  const versions = first?.versions ?? [];
  for (let i = 1; i < Math.min(versions.length, MAX_VERSIONS); i += 1) {
    const v = versions[i]!;
    await deps.sql.query(
      `insert into brand_studio_outputs (job_id, organization_id, idx, kind) values ($1, $2, $3, $4)
        on conflict on constraint brand_studio_outputs_slot do nothing`,
      [job.id, job.organization_id, i, kind],
    );
    if (!work.results[String(i)] && !work.failures?.[String(i)]) {
      work.results[String(i)] = { url: v.url, mime: v.mime, seconds: v.seconds ?? null, costUsd: null, ...(v.meta ? { meta: v.meta } : {}) };
    }
  }
}

/** Result rows one job may hold (`brand_studio_outputs_idx`: 0..15). */
const MAX_VERSIONS = 16;

/** Store every pending output that has a result; returns the job after settling, or null when it lost the lease. */
export async function finishJob(deps: StudioDeps, job: JobRow, token: string): Promise<JobRow | null> {
  const work = { ...job.work, results: { ...(job.work.results ?? {}) }, failures: { ...(job.work.failures ?? {}) } };
  const multiImageOp = job.params?.objectOp?.op === 'decompose' || job.params?.objectOp?.op === 'extract';
  if (job.kind === 'music') await spreadVersions(deps, job, work, 'audio');
  else if (multiImageOp) await spreadVersions(deps, job, work, 'image');
  const outputs = (await deps.sql.query<OutputRow>('select * from brand_studio_outputs where job_id = $1 order by idx', [job.id])).rows;
  let retry = false;
  let requeueForAlign = false;
  for (const output of outputs.filter((o) => o.status === 'pending')) {
    const key = String(output.idx);
    const result = work.results[key];
    if (result) {
      try {
        const storedPatch = await storeOne(deps, job, output, result);
        if (storedPatch && work.region) {
          work.region = {
            ...work.region,
            patches: { ...(work.region.patches ?? {}), [key]: storedPatch },
          };
        }
        continue;
      } catch (error) {
        if (error instanceof RegionMisalignedError && work.region) {
          const prevAlignAttempts = work.region.alignAttempts?.[key] ?? 0;
          deps.log?.('studio_region_misaligned', {
            jobId: job.id,
            idx: output.idx,
            attempt: prevAlignAttempts + 1,
            residual: Math.round(error.residual * 100) / 100,
          });
          if (prevAlignAttempts < 1) {
            work.region = {
              ...work.region,
              alignAttempts: { ...(work.region.alignAttempts ?? {}), [key]: prevAlignAttempts + 1 },
            };
            delete work.results[key];
            delete work.failures[key];
            await deps.sql.query(
              "update brand_studio_outputs set provider_task_id = null where id = $1 and status = 'pending'",
              [output.id],
            );
            requeueForAlign = true;
            continue;
          }
          work.region = { ...work.region, misaligned: true };
          work.failures[key] = { code: 'failed', detail: error.message.slice(0, 300) };
          await deps.sql.query("update brand_studio_outputs set status = 'failed' where id = $1 and status = 'pending'", [output.id]);
          continue;
        }
        const message = error instanceof Error ? error.message : 'store failed';
        const attempts = (work.storeAttempts?.[key] ?? 0) + 1;
        work.storeAttempts = { ...(work.storeAttempts ?? {}), [key]: attempts };
        deps.log?.('studio_store_failed', { jobId: job.id, idx: output.idx, attempt: attempts, host: hostOf(result.url), message: message.slice(0, 200) });
        // The provider already made (and charged for) this result. A slow or dropped download is ours to
        // retry, not the customer's failure: the job stays `finishing` and the next pass tries again.
        if (attempts < STORE_ATTEMPTS && !PERMANENT_STORE_ERROR.test(message)) {
          retry = true;
          continue;
        }
        work.failures[key] = { code: 'failed', detail: message.slice(0, 300) };
      }
    } else if (!work.failures[key]) {
      work.failures[key] = { code: 'failed', detail: 'no result for this slot' };
    }
    await deps.sql.query("update brand_studio_outputs set status = 'failed' where id = $1 and status = 'pending'", [output.id]);
  }
  if (requeueForAlign) {
    return saveJob(deps.sql, job, token, { status: 'queued', started_at: null, attempts: 0, work });
  }
  if (retry) return saveJob(deps.sql, job, token, { work });
  return settleJob(deps, job, token, work);
}

async function settleJob(deps: StudioDeps, job: JobRow, token: string, work: JobRow['work']): Promise<JobRow | null> {
  const outputs = (await deps.sql.query<OutputRow>('select * from brand_studio_outputs where job_id = $1 order by idx', [job.id])).rows;
  const ready = outputs.filter((o) => o.status === 'ready');
  const failures = Object.entries(work.failures ?? {});
  const detail = failures.map(([idx, f]) => `#${idx} ${f.code}: ${f.detail}`).join(' | ').slice(0, 1000) || null;
  await dropWorkingFiles(deps.media, work, {
    keepDraftDeps: ready.some((o) => o.is_draft) || (job.kind === 'video_final' && ready.length === 0),
  });
  if (ready.length === 0) {
    const rawCode: StudioErrorCode = failures.find(([, f]) => f.code !== 'failed')?.[1].code ?? 'failed';
    const isCopyright = rawCode === 'provider_copyright';
    const dbCode: StudioErrorCode = rawCode === 'region_misaligned' ? 'failed' : isCopyright ? 'provider_rejected' : rawCode;
    const finalWork = isCopyright ? { ...work, providerCopyright: true } : work;
    const failedRow = await saveJob(deps.sql, job, token, { status: 'failed', error_code: dbCode, error_detail: detail, work: finalWork, finished_at: now(deps), usage_krw: 0 });
    if (failedRow) noteEngineRefusal(deps, job, dbCode, detail ?? '');
    return failedRow;
  }
  // Music & Object Studio ops are charged per request: one or more output rows count once against the quote.
  if (job.kind === 'music' || Boolean(job.params?.objectOp)) {
    const reported = work.results?.['0']?.costUsd;
    return saveJob(deps.sql, job, token, {
      status: 'succeeded',
      error_code: null,
      error_detail: detail,
      work,
      cost_usd: typeof reported === 'number' && reported >= 0 ? Math.round(reported * 10_000) / 10_000 : Number(job.estimate_usd),
      usage_krw: musicUsageKrw(Number(job.estimate_krw), ready.length),
      finished_at: now(deps),
    });
  }
  // What the provider charged, kept for our own margin only. It never changes what the run takes.
  const share = Number(job.estimate_usd) / Math.max(1, outputs.length);
  const cost = ready.reduce((sum, o) => {
    const reported = work.results?.[String(o.idx)]?.costUsd;
    return sum + (typeof reported === 'number' && reported >= 0 ? reported : share);
  }, 0);
  const saved = await saveJob(deps.sql, job, token, {
    status: 'succeeded',
    error_code: null,
    error_detail: detail,
    work,
    cost_usd: Math.round(cost * 10_000) / 10_000,
    usage_krw: settledUsageKrw(Number(job.estimate_krw), outputs.length, ready.length),
    finished_at: now(deps),
  });
  // `BRAND_STUDIO_REVISE_V2`: a ready clip is read after the answer, so the revise conversation has it at hand.
  if (saved) {
    const locale = job.params?.locale === 'en' ? 'en' : 'ko';
    for (const output of ready.filter((o) => o.kind === 'video')) {
      scheduleClipReading(deps, { organizationId: job.organization_id, outputId: output.id, locale }, async (organizationId, outputId) =>
        (await loadRevisionRecipe(deps.sql, organizationId, outputId)).baseJob,
      );
    }
  }
  return saved;
}

/** A job that cannot go on: every pending slot fails, nothing is counted. */
/** A music run the engine refused (§12.5): the record, never the lyrics. No retry; the screen offers a redesign. */
function noteEngineRefusal(deps: StudioDeps, job: JobRow, code: StudioErrorCode, detail: string): void {
  if (job.kind !== 'music' || code !== 'provider_rejected') return;
  logMusicBlock(
    deps.log,
    { organizationId: job.organization_id, userId: job.created_by, field: 'request', check: 'engine', errorClass: detail.slice(0, 60), lyrics: job.params.music?.lyrics ?? null },
    deps.now?.() ?? new Date(),
  );
}

export async function failJob(deps: StudioDeps, job: JobRow, token: string, code: StudioErrorCode, detail: string): Promise<JobRow | null> {
  const isMisaligned = code === 'region_misaligned';
  // Stored in `work` so DB error_code satisfies migration 0076 constraint and keeps `provider_rejected` refusal counters intact; repo.ts projects back.
  const isUnreadable = code === 'reference_unreadable';
  const isCopyright = code === 'provider_copyright';
  const dbCode: StudioErrorCode = isMisaligned || isUnreadable ? 'failed' : isCopyright ? 'provider_rejected' : code;
  const work =
    isMisaligned && job.work.region
      ? { ...job.work, region: { ...job.work.region, misaligned: true } }
      : isUnreadable
        ? { ...job.work, referenceUnreadable: true }
        : isCopyright
          ? { ...job.work, providerCopyright: true }
          : undefined;
  const saved = await saveJob(deps.sql, job, token, {
    status: 'failed',
    error_code: dbCode,
    error_detail: detail.slice(0, 1000),
    ...(work ? { work } : {}),
    finished_at: now(deps),
    usage_krw: 0,
  });
  if (saved) {
    noteEngineRefusal(deps, job, dbCode, detail);
    await failPendingOutputs(deps.sql, job.id);
    await dropWorkingFiles(deps.media, saved.work, { keepDraftDeps: job.kind === 'video_final' });
  }
  return saved;
}
