import type { Locale } from '@/lib/i18n/config';
import type { SqlRunner } from '@/lib/db/sql-runner';
import type { PromptCatalog } from '@/lib/prompts/catalog';
import { failureReason, type RenderView } from '@/lib/renders/service';
import { estimateRenderMinutes, type RenderEta } from '@/lib/renders/eta';
import { isShareExpired, shareHref } from '@/lib/renders/share';
import { absoluteUrl } from '@/lib/seo/site-url';
import { renderStage, type RenderStage } from '@/components/renders/stage';

export interface RenderGalleryItem extends RenderView {
  finishingAt: string | null;
  posterKey: string | null;
  templatePosterSrc: string | null;
  eta: RenderEta | null;
  stage: RenderStage | null;
  frameCount: number;
  shareUrl: string | null;
  failureText: string | null;
}

function iso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : value;
}

async function batchExtras(
  sql: SqlRunner | null,
  ids: readonly string[],
): Promise<Map<string, { finishingAt: string | null; posterKey: string | null }>> {
  const out = new Map<string, { finishingAt: string | null; posterKey: string | null }>();
  if (!sql || ids.length === 0) return out;
  try {
    const { rows } = await sql.query<{
      id: string;
      finishing_at: Date | string | null;
      poster_key: string | null;
    }>('select id, finishing_at, poster_key from render_jobs where id = any($1::uuid[])', [ids]);
    for (const row of rows) {
      out.set(row.id, { finishingAt: iso(row.finishing_at), posterKey: row.poster_key });
    }
  } catch {
    // 0055 not applied in older local snapshots — read gracefully as null.
  }
  return out;
}

async function batchOutputCounts(
  sql: SqlRunner | null,
  ids: readonly string[],
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!sql || ids.length === 0) return out;
  try {
    const { rows } = await sql.query<{ render_job_id: string; n: number }>(
      'select render_job_id, count(*)::int as n from render_job_outputs where render_job_id = any($1::uuid[]) group by render_job_id',
      [ids],
    );
    for (const row of rows) {
      out.set(row.render_job_id, Number(row.n) || 0);
    }
  } catch {
    // Set output table absent in older snapshots — treat as single output.
  }
  return out;
}

export async function enrichRenderGallery(
  sql: SqlRunner | null,
  views: readonly RenderView[],
  options: {
    locale: Locale;
    catalog?: Pick<PromptCatalog, 'video' | 'image'> | null;
    now?: Date;
  },
): Promise<RenderGalleryItem[]> {
  if (views.length === 0) return [];
  const now = options.now ?? new Date();
  const ids = views.map((v) => v.job.id);
  const succeededImageIds = views
    .filter((v) => v.job.status === 'succeeded' && v.job.resultMime?.startsWith('image/'))
    .map((v) => v.job.id);

  const posterBySlug = new Map<string, string>();
  for (const card of [...(options.catalog?.video ?? []), ...(options.catalog?.image ?? [])]) {
    if (card.poster?.src) posterBySlug.set(card.slug, card.poster.src);
  }

  const [extrasMap, outputCounts] = await Promise.all([
    batchExtras(sql, ids),
    batchOutputCounts(sql, succeededImageIds),
  ]);

  const activeItems = views.filter(
    (v) => v.job.status === 'held' || v.job.status === 'queued' || v.job.status === 'running',
  );
  const etaEntries = sql
    ? await Promise.all(
        activeItems.map(async (v) => [
          v.job.id,
          await estimateRenderMinutes(sql, {
            engine: v.job.engine,
            templateId: v.job.templateId,
            medium: v.job.medium,
          }),
        ] as const),
      )
    : [];
  const etaMap = new Map<string, RenderEta>(etaEntries);

  return views.map((view) => {
    const { job } = view;
    const extras = extrasMap.get(job.id);
    const finishingAt = extras?.finishingAt ?? null;
    const posterKey = extras?.posterKey ?? null;
    const isPending = job.status === 'held' || job.status === 'queued' || job.status === 'running';
    const stage = isPending ? renderStage({ ...job, finishingAt }) : null;
    const eta = isPending
      ? (etaMap.get(job.id) ?? {
          minutes: job.medium === 'image' ? 2 : 5,
          source: 'default' as const,
          samples: 0,
        })
      : null;
    const rawCount = outputCounts.get(job.id) ?? 0;
    const frameCount = rawCount > 1 ? rawCount : 1;
    const shareUrl =
      job.status === 'succeeded' &&
      job.shareToken &&
      !isShareExpired(job.shareExpiresAt, now)
        ? absoluteUrl(shareHref(job.id, job.shareToken))
        : null;
    const failureText =
      job.status === 'failed'
        ? failureReason(job.errorCode, options.locale)
        : null;

    return {
      ...view,
      finishingAt,
      posterKey,
      templatePosterSrc: posterBySlug.get(job.templateSlug) ?? null,
      eta,
      stage,
      frameCount,
      shareUrl,
      failureText,
    };
  });
}
