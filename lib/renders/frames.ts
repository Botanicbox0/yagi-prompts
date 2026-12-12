import type { SqlRunner } from '@/lib/db/sql-runner';
import { listJobOutputs, loadJobRecipe } from '@/lib/recipes/repo';
import { renderMediaHref } from './share';
import { extensionFor } from './store';

/**
 * A set render's pictures (a recipe carousel: `render_job_outputs`, position 0 = the job's own result)
 * as the result page, the share page and the email link them — in order, through the render gateway,
 * behind the same two doors as the result (the owner's session or the 3-day token). A render with one
 * result has no frames: every one-result surface stays exactly as it was.
 */

export interface RenderFrame {
  /** 1-based, the order the set was made in. */
  frame: number;
  view: string;
  download: string;
  filename: string;
}

/** The name a saved picture gets: the template, the render, and the frame number for a set. */
export function renderFilename(job: { id: string; templateSlug: string }, mime: string, frame: number | null = null): string {
  return `twings-${job.templateSlug}-${job.id.slice(0, 8)}${frame === null ? '' : `-${frame}`}.${extensionFor(mime)}`;
}

/** Only a finished image render with two or more pictures is a set. */
export async function loadRenderFrames(
  sql: SqlRunner,
  job: { id: string; templateSlug: string; status: string; resultMime: string | null },
  share?: string,
): Promise<RenderFrame[]> {
  if (job.status !== 'succeeded' || !job.resultMime?.startsWith('image/')) return [];
  const outputs = await listJobOutputs(sql, job.id);
  if (outputs.length < 2) return [];
  return outputs.map((output) => {
    const frame = output.position + 1;
    return {
      frame,
      view: renderMediaHref(job.id, { share, frame }),
      download: renderMediaHref(job.id, { share, frame, download: true }),
      filename: renderFilename(job, output.mime, frame),
    };
  });
}

export interface RenderVideoClip {
  /** 1-based clip order matching first appearance in the recipe's segments. */
  clip: number;
  view: string;
  download: string;
  filename: string;
}

/** Download filename for an individual scene clip of a multi-clip video render. */
export function renderClipFilename(job: { id: string; templateSlug: string }, mime: string, clip: number): string {
  return `twings-${job.templateSlug}-${job.id.slice(0, 8)}-clip-${clip}.${extensionFor(mime)}`;
}

interface StoredVideoClip {
  clip: number;
  key: string;
  mime: string;
}

async function collectStitchedVideoClipRecords(
  sql: SqlRunner,
  job: { id: string; status: string; resultMime: string | null },
): Promise<StoredVideoClip[]> {
  if (job.status !== 'succeeded' || !job.resultMime?.startsWith('video/')) return [];
  if (typeof sql?.query !== 'function') return [];
  const jobRecipe = await loadJobRecipe(sql, job.id);
  if (!jobRecipe?.recipe || !('segments' in jobRecipe.recipe.output)) return [];
  const stepsById = new Map(jobRecipe.recipe.steps.map((s) => [s.id, s]));
  const seen = new Set<string>();
  const collected: StoredVideoClip[] = [];
  for (const segment of jobRecipe.recipe.output.segments) {
    if (seen.has(segment.from)) continue;
    seen.add(segment.from);
    const step = stepsById.get(segment.from);
    const record = jobRecipe.state.steps?.[segment.from];
    if (step?.kind !== 'video' || !record?.key || !record.mime?.startsWith('video/')) continue;
    collected.push({ clip: collected.length + 1, key: record.key, mime: record.mime });
  }
  return collected.length >= 2 ? collected : [];
}

/**
 * Individual scene clips behind a stitched multi-clip video render (`render_job_recipes.state.steps`).
 * Only multi-clip video renders (2+ unique generated video steps) return clips; single-clip videos stay one file.
 */
export async function loadRenderVideoClips(
  sql: SqlRunner,
  job: { id: string; templateSlug: string; status: string; resultMime: string | null },
  share?: string,
): Promise<RenderVideoClip[]> {
  const records = await collectStitchedVideoClipRecords(sql, job);
  return records.map((rec) => ({
    clip: rec.clip,
    view: renderMediaHref(job.id, { share, clip: rec.clip }),
    download: renderMediaHref(job.id, { share, clip: rec.clip, download: true }),
    filename: renderClipFilename(job, rec.mime, rec.clip),
  }));
}

/** Resolves the storage key and MIME for `?clip=N` on the render media gateway. */
export async function resolveRenderVideoClip(
  sql: SqlRunner,
  job: { id: string; templateSlug: string; status: string; resultMime: string | null },
  clip: number,
): Promise<{ key: string; mime: string; filename: string } | null> {
  const records = await collectStitchedVideoClipRecords(sql, job);
  const found = records.find((rec) => rec.clip === clip);
  if (!found) return null;
  return {
    key: found.key,
    mime: found.mime,
    filename: renderClipFilename(job, found.mime, found.clip),
  };
}
