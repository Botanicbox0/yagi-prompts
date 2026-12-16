import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import type { SqlRunner } from '@/lib/db/sql-runner';
import type { RenderStore } from '@/lib/renders/store';
import type { StorageDriver } from '@/lib/storage';
import { demand } from '@/lib/creator-platform/contract';
import { companyCreator, lockUser } from '@/lib/creator-platform/service';
import { assertNoTestMarkersForCloudPublish } from '@/lib/prompts/public-guard';
import { markPromptQcNeedsHuman, markPromptQcPending } from '@/lib/prompts/qc-gate';
import { catalogListedReady, insertPrompt, savePromptPostProcessSpec, setPromptLook } from '@/lib/prompts/repo';
import { probeVideoDurationSeconds, promptStagingKey, publishPromptMedia, sha256Hex } from '@/lib/prompts/media';
import { toTemplateAudience } from '@/lib/template-look/look';
import { AssetRefSchema } from '@/lib/content/schemas';
import { centsForKrw, isRoyalty, price1080KrwFor, quoteRecipeBase } from './pricing';
import { parseDisclosure, parsePresentation } from './repo';
import { sanitizeMakerPostProcessSpec } from './post-process';
import { legacyPromptText, primaryStep, recipeCast, recipeRuntimeSeconds, type Recipe } from './schema';
import { defaultTimelineKeyframes, parseVideoKeyframes } from '@/lib/prompts/keyframes';
import { imageTestRecipe } from './test-render';

/**
 * docs/PLATFORM-2.0.md §20.6 — an AI creative publishes their own template, no studio review in
 * between (founder decision 2026-10-28: "스튜디오 승인 없이 올릴 수 있게 하자 일단은").
 *
 * What replaces the human review is a set of checks a machine can make, all of them required:
 *
 *   · the recipe passes every rule the render pass enforces (`parseRecipe` + files belong here);
 *   · the creative confirmed they hold the rights to everything in it;
 *   · an uploaded example file exists — it becomes the card's media, so a page never goes up blank;
 *   · at least one of the creative's own TEST RENDERS succeeded: the recipe's image steps have run
 *     on a real face through the real pipeline (provider moderation included) before anyone pays.
 *     A test makes no video (founder decision 2026-11-24, lib/recipes/test-render.ts), so a recipe
 *     with nothing to test — a film only — publishes on its uploaded example FILM instead.
 *
 * The price is the base price (lib/twings/template-price.ts) plus the creative's raise — the price
 * they typed in the studio, never below the base — through the same `quoteRecipeBase` the studio uses. The template goes live published,
 * credited `by @handle`, and the studio's archive control takes it down after the fact.
 * `TWINGS_MAKER_SELF_PUBLISH=off` restores review-only (the `submit` path), without a deploy of code.
 */

export function selfPublishOpen(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.TWINGS_MAKER_SELF_PUBLISH !== 'off';
}

/** `Neon Diner — Night!` + id → `neon-diner-night-1a2b3c`: readable, URL-safe, unique by the id tail. */
export function selfPublishSlug(title: string, id: string): string {
  const base = title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9\s-]/g, '').trim().replace(/[\s_-]+/g, '-').slice(0, 48).replace(/^-+|-+$/g, '');
  return `${base || 'template'}-${id.replace(/-/g, '').slice(0, 6)}`;
}

export interface SelfPublishRow {
  id: string;
  user_id: string;
  status: string;
  title: string;
  title_ko: string | null;
  recipe_v2: unknown;
  disclosure: unknown;
  presentation: string;
  royalty_krw: number | null;
  look?: string | null;
  post_process_spec?: unknown;
}
export interface SelfPublished { id: string; templateId: string; slug: string; priceKrw: number }

const POSTER_DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/;
const MAX_POSTER_DECODED_BYTES = 2_500_000;

/** Validates and decodes an optional client-captured or picked JPEG/PNG/WebP poster data URL. */
export function parsePosterDataUrl(dataUrl?: string | null): Uint8Array | null {
  if (typeof dataUrl !== 'string' || !dataUrl) return null;
  const match = POSTER_DATA_URL_RE.exec(dataUrl.trim());
  if (!match) return null;
  const buf = Buffer.from(match[2]!, 'base64');
  if (buf.byteLength < 1 || buf.byteLength > MAX_POSTER_DECODED_BYTES) return null;
  return new Uint8Array(buf);
}

export async function publishExampleAsset(
  store: RenderStore,
  storage: StorageDriver,
  templateId: string,
  example: { storage_key: string; mime: string; kind: 'image' | 'video' },
  posterDataUrl?: string | null,
) {
  const bytes = await store.read(example.storage_key);
  const ext = example.mime === 'image/png' ? 'png' : example.mime === 'image/webp' ? 'webp' : example.mime === 'video/quicktime' ? 'mov' : example.kind === 'video' ? 'mp4' : 'jpg';
  const stagingKey = promptStagingKey(templateId, ext);
  await storage.putStaging(stagingKey, bytes, example.mime);
  let ref;
  let posterRef: ReturnType<typeof AssetRefSchema.parse> | undefined;
  if (example.kind === 'image') {
    const meta = await sharp(bytes).metadata().catch(() => null);
    ref = AssetRefSchema.parse({ staging_key: stagingKey, sha256: sha256Hex(bytes), mime: example.mime, ...(meta?.width && meta.height ? { w: meta.width, h: meta.height } : {}) });
  } else {
    const seconds = probeVideoDurationSeconds(bytes, example.mime);
    ref = AssetRefSchema.parse({ staging_key: stagingKey, sha256: sha256Hex(bytes), mime: example.mime, ...(seconds ? { duration_s: Math.round(seconds * 100) / 100 } : {}) });
    const rawPoster = parsePosterDataUrl(posterDataUrl);
    if (rawPoster) {
      const sanitized = await sharp(rawPoster)
        .rotate()
        .resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 90, mozjpeg: true })
        .toBuffer({ resolveWithObject: true })
        .catch(() => null);
      if (sanitized && sanitized.data.byteLength > 0) {
        const posterStagingKey = promptStagingKey(templateId, 'jpg');
        const posterBytes = new Uint8Array(sanitized.data);
        await storage.putStaging(posterStagingKey, posterBytes, 'image/jpeg');
        posterRef = AssetRefSchema.parse({
          staging_key: posterStagingKey,
          sha256: sha256Hex(posterBytes),
          mime: 'image/jpeg',
          ...(sanitized.info.width && sanitized.info.height
            ? { w: sanitized.info.width, h: sanitized.info.height }
            : {}),
        });
      }
    }
  }
  return publishPromptMedia(
    storage,
    example.kind === 'image' ? { poster: ref } : posterRef ? { video: ref, poster: posterRef } : { video: ref },
  );
}

/**
 * Runs inside the caller's transaction, after the caller has authorised the creative and locked
 * their format row. Storage writes happen first and are content-addressed, so a rolled-back
 * transaction leaves at most an orphaned private staging object and an unreferenced public copy.
 */
export async function selfPublishFormat(
  tx: SqlRunner,
  deps: { store: RenderStore; storage: StorageDriver },
  userId: string,
  row: SelfPublishRow,
  recipe: Recipe,
  options: {
    catalogListed?: boolean;
    example?: { storage_key: string; mime: string; kind: 'image' | 'video' };
    posterDataUrl?: string | null;
  } = {},
): Promise<SelfPublished> {
  await lockUser(tx, userId);
  const blockedMarkers = assertNoTestMarkersForCloudPublish([
    row.title,
    row.title_ko,
    recipe.notes?.intro,
    recipe.notes?.outro,
    ...recipe.steps.flatMap((step) => [step.prompt, step.note]),
    ...(recipe.guide ?? []).flatMap((step) => [step.title, step.prompt, step.note]),
  ]);
  demand(blockedMarkers.length === 0, 'invalid');
  const isCompany = await companyCreator(tx, userId);
  const effectiveRoyalty = isCompany ? 0 : row.royalty_krw;
  demand(effectiveRoyalty !== null && isRoyalty(effectiveRoyalty), 'invalid');
  const unlist = options.catalogListed === false;
  if (unlist) {
    demand(await catalogListedReady(tx), 'unavailable');
  }
  // In the order a creative meets them: the example file, then a test render that worked.
  let example = options.example;
  if (!example) {
    const { rows: files } = await tx.query<{ storage_key: string; mime: string; kind: 'image' | 'video' }>(
      "select storage_key,mime,kind from platform_format_assets where format_id=$1 and role='example' order by created_at desc limit 1",
      [row.id],
    );
    example = files[0];
  }
  demand(example, 'example_file_required');
  if (imageTestRecipe(recipe).ok) {
    const tested = await tx.query(`select 1 from render_job_recipes r join render_jobs j on j.id=r.render_id
      where r.format_id=$1 and r.purpose='maker_test' and j.user_id=$2 and j.status='succeeded' limit 1`, [row.id, userId]);
    demand(tested.rows.length, 'test_required');
  } else {
    demand(example.kind === 'video', 'example_film_required');
  }

  // The example file becomes the card's media through the same staging → public copy the studio uses.
  const templateId = randomUUID();
  const { media } = await publishExampleAsset(deps.store, deps.storage, templateId, example, options.posterDataUrl);

  const primary = primaryStep(recipe);
  const runtimeSeconds = recipeRuntimeSeconds(recipe);
  // 720p is the price; 1080p is its own, the 1080p base plus the same raise (lib/recipes/resolution.ts).
  const priceKrw = quoteRecipeBase(recipe, effectiveRoyalty).proposedKrw;
  const price1080Krw = price1080KrwFor(recipe, priceKrw);
  const slug = selfPublishSlug(row.title, templateId);
  await insertPrompt(tx, {
    id: templateId, slug, source: 'yagi', authorId: userId, authorHandle: null, status: 'published', publishedAt: 'now',
    models: [primary.engine], title: row.title, titleKo: row.title_ko, promptText: legacyPromptText(recipe), textVisibility: 'hidden',
    media, useCase: [], featured: false, medium: primary.kind, engine: primary.engine, aspectDefault: primary.params.aspect,
    runtimeSeconds, priceKrw, priceCents: centsForKrw(priceKrw),
    ...(price1080Krw > 0 ? { price1080Krw, price1080Cents: centsForKrw(price1080Krw) } : {}),
    // docs/CAST-CATEGORIES.md §1: the recipe's photo slots say who is in it.
    cast: recipeCast(recipe),
  });
  // Written before the format links to the row, so 0059's guard freezes it from then on (as at acceptance).
  await tx.query('update prompt_items set recipe=$2::jsonb,disclosure=$3::jsonb,presentation=$4 where id=$1',
    [templateId, JSON.stringify(recipe), JSON.stringify(parseDisclosure(row.disclosure)), parsePresentation(row.presentation)]);
  const cast = recipeCast(recipe);
  if (cast === 'solo' || cast === 'couple') {
    await markPromptQcPending(tx, templateId);
  } else {
    await markPromptQcNeedsHuman(tx, templateId, 1);
  }
  const audienceLook = toTemplateAudience(row.look);
  if (audienceLook !== 'any') {
    await setPromptLook(tx, templateId, audienceLook);
  }
  const postProcessSpec = sanitizeMakerPostProcessSpec(row.post_process_spec);
  if (postProcessSpec) {
    await savePromptPostProcessSpec(tx, templateId, postProcessSpec);
  }
  if (unlist) {
    await tx.query('update prompt_items set catalog_listed = false where id = $1', [templateId]);
  }
  if (runtimeSeconds !== null) {
    try {
      const { rows: kfRows } = await tx.query<{ keyframes: unknown }>(
        "select coalesce(to_jsonb(f.*)->'keyframes', 'null'::jsonb) as keyframes from platform_formats f where f.id=$1",
        [row.id],
      );
      const keyframes = parseVideoKeyframes(kfRows[0]?.keyframes ?? null) ?? defaultTimelineKeyframes(runtimeSeconds);
      await tx.query('update prompt_items set keyframes=$2::jsonb where id=$1', [templateId, JSON.stringify(keyframes)]);
    } catch {
      // Pre-0088 schemas lack prompt_items.keyframes; publish still succeeds and runtime falls back to default beats.
    }
  }
  await tx.query("update platform_formats set status='accepted',template_id=$2,royalty_krw=$3,rights_at=coalesce(rights_at,now()),updated_at=now() where id=$1", [row.id, templateId, effectiveRoyalty]);
  if (unlist) {
    await tx.query('update platform_formats set catalog_listed = false where id = $1', [row.id]);
  }
  return { id: row.id, templateId, slug, priceKrw };
}
