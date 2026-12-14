import { randomUUID } from 'node:crypto';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { createFreestyleMediaStore } from '@/lib/freestyle/media';
import type { StudioMediaStore } from '@/lib/brand-studio/media-store';
import { readFashionMaskFromAnalysis } from '@/lib/freestyle/fashion-mask';
import type { FreestyleAssetKind, FreestyleAssetRole } from '@/lib/freestyle/contracts';
import { freestyleTablesReady } from '@/lib/freestyle/runner';
import { IMAGE_ASPECTS, VIDEO_ASPECTS, isVideoEngine, type ImageAspect, type VideoAspect } from '@/lib/images/engines';
import { makerStudioMediaSrc } from '@/lib/makers/links';
import { creativeProfilesReady } from '@/lib/makers/profile';
import { parsePostBlocks, type PostBlock } from '@/lib/posts/schema';
import { postsReady } from '@/lib/posts/repo';
import { promptCharLimit } from '@/lib/engines/prompt-limits';
import { listMakerFiles, storeMakerFile, type MakerAsset, type MakerAssetRole } from '@/lib/recipes/assets';
import { resolveAutoTemplateEngine } from '@/lib/recipes/auto-engine';
import { buildDirectSelfieFallbackDraft } from '@/lib/recipes/sota-compile-guard';
import { parseRecipe, SELFIE_SLOT, type Recipe, type RecipeSlot, type RecipeSlotRole } from '@/lib/recipes/schema';
import type { RenderStore } from '@/lib/renders/store';
import { videoEngineSpec } from '@/lib/video/models';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface StudioImportSource {
  kind: 'studio_run';
  id: string;
  sessionId: string;
  sessionTitle: string;
  medium: 'image' | 'video';
  modelId: string;
  aspect: string;
  durationSeconds: number | null;
  prompt: string;
  previewUrl: string;
  previewMime: string | null;
  hasUnmaskedOutfit: boolean;
  safeRefCount: number;
  createdAt: string;
}

export interface BlogImportSource {
  kind: 'blog_post';
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  status: string;
  updatedAt: string;
  promptExcerpt: string;
  medium: 'image' | 'video';
  workId: string | null;
  workKind: 'image' | 'video' | null;
  previewUrl: string | null;
}

interface StudioRunRow {
  id: string;
  session_id: string;
  session_title: string;
  medium: 'image' | 'video';
  model_id: string;
  video_mode: string | null;
  aspect: string;
  resolution: string;
  duration_seconds: number | null;
  user_prompt: string;
  compiled_prompt: string;
  input_asset_ids: unknown;
  status: string;
  output_storage_key: string | null;
  output_mime: string | null;
  created_at: unknown;
}

interface StudioAssetRow {
  id: string;
  session_id: string;
  kind: FreestyleAssetKind;
  role: FreestyleAssetRole;
  mime: string;
  storage_key: string;
  duration_seconds: string | number | null;
  analysis: unknown;
}

interface BlogPostRow {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  cover_work_id: string | null;
  status: string;
  blocks: unknown;
  updated_at: unknown;
}

interface MakerWorkRow {
  id: string;
  kind: 'image' | 'video';
  mime: string;
  storage_key: string;
  title: string | null;
  caption: string | null;
}

function isoString(value: unknown): string {
  return value instanceof Date ? value.toISOString() : String(value ?? '');
}

function mapSourceEngine(modelId: string, medium: 'image' | 'video', durationSeconds: number | null, prompt: string): Recipe['steps'][number]['engine'] {
  if (medium === 'video') {
    if (modelId === 'happywan' || modelId === 'happywan-prime') return 'happywan';
    if (modelId === 'seedance-2.5') return 'seedance-2.5';
    return resolveAutoTemplateEngine({
      medium: 'video',
      selection: 'auto',
      durationSeconds: durationSeconds ?? 5,
      promptHint: prompt,
    }).engine;
  }
  if (modelId === 'seedream-5.5') return 'seedream-5.5';
  if (modelId === 'nano-banana-3') return 'nano-banana-3';
  if (modelId === 'gpt-image-2.5-flare' || modelId === 'gpt-image-2.6-flare' || modelId === 'gpt-image-2.6-sunburst') {
    return 'gpt-image-2.6-flare';
  }
  return resolveAutoTemplateEngine({ medium: 'image', selection: 'auto', promptHint: prompt }).engine;
}

function mapAssetRoleToSlot(role: FreestyleAssetRole): { role: RecipeSlotRole; prefix: string } {
  switch (role) {
    case 'outfit':
      return { role: 'look', prefix: 'ref' };
    case 'prop':
      return { role: 'product', prefix: 'ref' };
    case 'backdrop':
      return { role: 'scene', prefix: 'ref' };
    default:
      return { role: 'scene', prefix: 'ref' };
  }
}

function clampImageAspect(raw: string): ImageAspect {
  if ((IMAGE_ASPECTS as readonly string[]).includes(raw)) return raw as ImageAspect;
  if (raw === '4:3') return '3:4';
  return '4:5';
}

function clampVideoAspect(raw: string): VideoAspect {
  if ((VIDEO_ASPECTS as readonly string[]).includes(raw)) return raw as VideoAspect;
  return '9:16';
}

function extractBlogPromptAndMedia(blocksRaw: unknown, fallbackTitle: string): {
  promptExcerpt: string;
  promptKind: 'image' | 'video' | null;
  workIds: string[];
} {
  const parsed = parsePostBlocks(blocksRaw);
  const blocks: PostBlock[] = parsed.ok ? parsed.blocks : [];
  let promptExcerpt = '';
  let promptKind: 'image' | 'video' | null = null;
  const workIds: string[] = [];
  const notes: string[] = [];

  for (const b of blocks) {
    if (b.type === 'prompt' && !promptExcerpt) {
      promptExcerpt = b.prompt.trim();
      promptKind = b.kind;
    } else if (b.type === 'media') {
      workIds.push(b.workId);
      if (b.caption?.trim()) notes.push(b.caption.trim());
    } else if ((b.type === 'text' || b.type === 'heading') && b.text.trim()) {
      notes.push(b.text.trim());
    }
  }

  return {
    promptExcerpt: promptExcerpt || notes.join(' ').slice(0, 400) || fallbackTitle,
    promptKind,
    workIds,
  };
}

export async function listMakerImportSources(
  sql: SqlRunner,
  userId: string,
  options?: { media?: StudioMediaStore; env?: Record<string, string | undefined> },
): Promise<{ studioRuns: StudioImportSource[]; blogPosts: BlogImportSource[] }> {
  if (!UUID_RE.test(userId)) {
    return { studioRuns: [], blogPosts: [] };
  }

  const studioRuns: StudioImportSource[] = [];
  if (await freestyleTablesReady(sql)) {
    const media = options?.media ?? createFreestyleMediaStore(options?.env);
    const { rows } = await sql.query<StudioRunRow>(
      `select r.id, r.session_id, s.title as session_title, r.medium, r.model_id, r.video_mode,
              r.aspect, r.resolution, r.duration_seconds, r.user_prompt, r.compiled_prompt,
              r.input_asset_ids, r.status, r.output_storage_key, r.output_mime, r.created_at
         from freestyle_runs r
         join freestyle_sessions s on s.id = r.session_id
        where r.user_id = $1
          and r.status = 'succeeded'
          and r.output_storage_key is not null
        order by r.created_at desc
        limit 25`,
      [userId],
    );

    const sessionIds = [...new Set(rows.map((r) => r.session_id))];
    const assetsBySession = new Map<string, StudioAssetRow[]>();
    if (sessionIds.length > 0) {
      const assetsRes = await sql.query<StudioAssetRow>(
        `select id, session_id, kind, role, mime, storage_key, duration_seconds, analysis
           from freestyle_assets
          where user_id = $1 and session_id = any($2::uuid[])`,
        [userId, sessionIds],
      );
      for (const a of assetsRes.rows) {
        const list = assetsBySession.get(a.session_id) ?? [];
        list.push(a);
        assetsBySession.set(a.session_id, list);
      }
    }

    for (const row of rows) {
      const assets = assetsBySession.get(row.session_id) ?? [];
      let hasUnmaskedOutfit = false;
      let safeRefCount = 0;
      for (const a of assets) {
        if (a.role === 'person' || a.kind === 'pdf') continue;
        const mask = a.kind === 'image' ? readFashionMaskFromAnalysis(a.analysis) : null;
        if (a.role === 'outfit' || mask?.status === 'uncertain') {
          if (mask?.status === 'masked' && mask.maskedStorageKey) {
            safeRefCount += 1;
          } else if (mask?.status === 'clean_garment') {
            safeRefCount += 1;
          } else {
            hasUnmaskedOutfit = true;
          }
        } else {
          safeRefCount += 1;
        }
      }
      studioRuns.push({
        kind: 'studio_run',
        id: row.id,
        sessionId: row.session_id,
        sessionTitle: row.session_title,
        medium: row.medium,
        modelId: row.model_id,
        aspect: row.aspect,
        durationSeconds: row.duration_seconds,
        prompt: (row.compiled_prompt || row.user_prompt || '').trim(),
        previewUrl: row.output_storage_key ? media.url(row.output_storage_key) : '',
        previewMime: row.output_mime,
        hasUnmaskedOutfit,
        safeRefCount,
        createdAt: isoString(row.created_at),
      });
    }
  }

  const blogPosts: BlogImportSource[] = [];
  if (await postsReady(sql)) {
    const worksMap = new Map<string, MakerWorkRow>();
    if (await creativeProfilesReady(sql)) {
      const workRes = await sql.query<MakerWorkRow>(
        'select id, kind, mime, storage_key, title, caption from maker_works where user_id = $1 order by position, created_at desc',
        [userId],
      );
      for (const w of workRes.rows) worksMap.set(w.id, w);
    }

    const postRes = await sql.query<BlogPostRow>(
      `select id, slug, title, summary, cover_work_id, status, blocks, updated_at
         from creator_posts
        where user_id = $1
        order by updated_at desc
        limit 25`,
      [userId],
    );
    for (const p of postRes.rows) {
      const extracted = extractBlogPromptAndMedia(p.blocks, p.title);
      const candidateWorkIds = [
        ...(p.cover_work_id ? [p.cover_work_id] : []),
        ...extracted.workIds,
      ];
      const chosenWork = candidateWorkIds.map((wid) => worksMap.get(wid)).find((w): w is MakerWorkRow => Boolean(w)) ?? null;
      const inferredMedium: 'image' | 'video' =
        chosenWork?.kind ?? extracted.promptKind ?? 'video';

      blogPosts.push({
        kind: 'blog_post',
        id: p.id,
        slug: p.slug,
        title: p.title,
        summary: p.summary,
        status: p.status,
        updatedAt: isoString(p.updated_at),
        promptExcerpt: extracted.promptExcerpt,
        medium: inferredMedium,
        workId: chosenWork?.id ?? null,
        workKind: chosenWork?.kind ?? null,
        previewUrl: chosenWork ? makerStudioMediaSrc(chosenWork.id) : null,
      });
    }
  }

  return { studioRuns, blogPosts };
}

export type ImportSourceResult =
  | {
      ok: true;
      formatId: string;
      title: string;
      titleKo: string | null;
      medium: 'image' | 'video';
      engine: Recipe['steps'][number]['engine'];
      promptText: string;
      recipe: Recipe;
      files: MakerAsset[];
    }
  | {
      ok: false;
      code:
        | 'not_found'
        | 'conflict'
        | 'invalid'
        | 'too_large'
        | 'fashion_face_mask_required'
        | 'unavailable';
    };

export async function importMakerSourceToFormat(
  deps: {
    sql: SqlRunner;
    store: RenderStore;
    media?: StudioMediaStore;
    env?: Record<string, string | undefined>;
  },
  input: {
    userId: string;
    formatId: string;
    sourceKind: 'studio_run' | 'blog_post';
    sourceId: string;
    workId?: string;
    autoCreateFormat?: boolean;
  },
): Promise<ImportSourceResult> {
  if (!UUID_RE.test(input.userId) || !UUID_RE.test(input.formatId) || !UUID_RE.test(input.sourceId)) {
    return { ok: false, code: 'invalid' };
  }

  const existingFormat = (
    await deps.sql.query<{ id: string; user_id: string; status: string }>(
      'select id, user_id, status from platform_formats where id = $1',
      [input.formatId],
    )
  ).rows[0];

  if (existingFormat) {
    if (existingFormat.user_id !== input.userId) {
      return { ok: false, code: 'not_found' };
    }
    if (existingFormat.status !== 'draft') {
      return { ok: false, code: 'conflict' };
    }
  } else if (input.autoCreateFormat === false) {
    return { ok: false, code: 'not_found' };
  }

  const ensureFormatRow = async (medium: 'image' | 'video', title: string, titleKo: string | null) => {
    if (existingFormat) return;
    await deps.sql.query(
      `insert into platform_formats(
         id, user_id, title, title_ko, recipe, recipe_v2, example_url,
         medium, status, disclosure, presentation, royalty_krw
       ) values($1, $2, $3, $4, '', null, null, $5, 'draft', '{"prompts":false,"assets":false}'::jsonb, 'make-first', 0)`,
      [input.formatId, input.userId, title.slice(0, 120), titleKo?.slice(0, 120) ?? null, medium],
    );
  };

  if (input.sourceKind === 'studio_run') {
    if (!(await freestyleTablesReady(deps.sql))) return { ok: false, code: 'unavailable' };
    const run = (
      await deps.sql.query<StudioRunRow>(
        `select r.id, r.session_id, s.title as session_title, r.medium, r.model_id, r.video_mode,
                r.aspect, r.resolution, r.duration_seconds, r.user_prompt, r.compiled_prompt,
                r.input_asset_ids, r.status, r.output_storage_key, r.output_mime, r.created_at
           from freestyle_runs r
           join freestyle_sessions s on s.id = r.session_id
          where r.id = $1 and r.user_id = $2 and r.status = 'succeeded'`,
        [input.sourceId, input.userId],
      )
    ).rows[0];
    if (!run || !run.output_storage_key) return { ok: false, code: 'not_found' };

    const assetsRes = await deps.sql.query<StudioAssetRow>(
      'select id, session_id, kind, role, mime, storage_key, duration_seconds, analysis from freestyle_assets where session_id = $1 and user_id = $2 order by created_at asc',
      [run.session_id, input.userId],
    );
    const keepableRefs: Array<{ asset: StudioAssetRow; effectiveKey: string }> = [];
    for (const asset of assetsRes.rows) {
      if (keepableRefs.length >= 5) break;
      if (asset.role === 'person' || asset.kind === 'pdf') continue;
      const mask = asset.kind === 'image' ? readFashionMaskFromAnalysis(asset.analysis) : null;
      let effectiveKey = asset.storage_key;
      if (asset.role === 'outfit' || mask?.status === 'uncertain') {
        if (mask?.status === 'masked' && mask.maskedStorageKey) {
          effectiveKey = mask.maskedStorageKey;
        } else if (mask?.status === 'clean_garment') {
          effectiveKey = asset.storage_key;
        } else {
          return { ok: false, code: 'fashion_face_mask_required' };
        }
      }
      if (asset.kind === 'audio' && run.medium !== 'video') continue;
      keepableRefs.push({ asset, effectiveKey });
    }

    const media = deps.media ?? createFreestyleMediaStore(deps.env);
    let exampleBytes: Uint8Array;
    try {
      exampleBytes = await media.read(run.output_storage_key);
    } catch {
      return { ok: false, code: 'not_found' };
    }

    const rawTitle = run.session_title?.trim() || 'Twing Studio Import';
    const hasHangul = /[\uac00-\ud7af]/.test(rawTitle);
    const title = hasHangul ? `Studio Look (${randomUUID().slice(0, 4)})` : rawTitle.slice(0, 120);
    const titleKo = hasHangul ? rawTitle.slice(0, 120) : null;
    await ensureFormatRow(run.medium, title, titleKo);

    const exRes = await storeMakerFile(deps.sql, deps.store, {
      formatId: input.formatId,
      userId: input.userId,
      role: 'example' satisfies MakerAssetRole,
      bytes: exampleBytes,
    });
    if (!exRes.ok) {
      return { ok: false, code: exRes.code === 'too_large' ? 'too_large' : 'invalid' };
    }

    const slots: Record<string, RecipeSlot> = {
      [SELFIE_SLOT]: { kind: 'image', source: 'user', required: true, role: 'person' },
    };
    const stepInputs: string[] = [SELFIE_SLOT];
    let seq = 1;
    for (const { asset, effectiveKey } of keepableRefs) {
      let bytes: Uint8Array;
      try {
        bytes = await media.read(effectiveKey);
      } catch {
        continue;
      }
      const stored = await storeMakerFile(deps.sql, deps.store, {
        formatId: input.formatId,
        userId: input.userId,
        role: 'reference',
        bytes,
        containsPerson: false,
      });
      if (!stored.ok) continue;

      const mapped = mapAssetRoleToSlot(asset.role);
      const slotName = `${mapped.prefix}_${seq++}`;
      if (stored.asset.kind === 'video') {
        const dur =
          asset.duration_seconds !== null && Number.isFinite(Number(asset.duration_seconds))
            ? Math.max(2, Math.min(120, Math.round(Number(asset.duration_seconds))))
            : 5;
        slots[slotName] = { kind: 'video', source: 'creator', asset: stored.asset.id, role: 'scene', durationSeconds: dur };
      } else if (stored.asset.kind === 'audio') {
        slots[slotName] = { kind: 'audio', source: 'creator', asset: stored.asset.id };
      } else {
        slots[slotName] = { kind: 'image', source: 'creator', asset: stored.asset.id, role: mapped.role };
      }
      stepInputs.push(slotName);
    }

    const rawPrompt = (run.compiled_prompt || run.user_prompt || '').trim();
    const engine = mapSourceEngine(run.model_id, run.medium, run.duration_seconds, rawPrompt);
    const limit = promptCharLimit(engine);
    const cleanedPrompt = rawPrompt
      .replace(/@?Image\s*1/gi, '{{selfie}}')
      .trim();
    const basePrompt = cleanedPrompt.includes('{{selfie}}')
      ? cleanedPrompt
      : `Keep the exact identity, facial proportions, hairline, and natural skin tone of {{selfie}}.\n\n${cleanedPrompt || rawTitle}`;
    const refNotes = stepInputs
      .filter((s) => s !== SELFIE_SLOT)
      .map((s) => `Use {{${s}}} as clean wardrobe/reference styling without overwriting {{selfie}} identity.`)
      .join(' ');
    const fullPrompt = [
      basePrompt,
      refNotes,
      'Template styling: Natural light-adaptive matte-satin skin physics with subtle micro-relief and zero forced blush.',
    ]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, limit);

    const stepId = run.medium === 'video' ? 'film' : 'look_1';
    const spec = run.medium === 'video' && isVideoEngine(engine) ? videoEngineSpec(engine) : null;
    const duration =
      run.medium === 'video'
        ? Math.max(
            spec?.minDurationSeconds ?? 4,
            Math.min(spec?.maxDurationSeconds ?? 15, Math.round(run.duration_seconds ?? 5)),
          )
        : 5;
    const resolution = run.resolution === '1080p' && spec?.resolutions.includes('1080p') ? '1080p' : '720p';

    const recipe: Recipe = {
      version: 2,
      slots,
      steps: [
        run.medium === 'video'
          ? {
              id: stepId,
              kind: 'video',
              engine,
              inputs: stepInputs,
              prompt: fullPrompt,
              params: { aspect: clampVideoAspect(run.aspect), duration, resolution },
            }
          : {
              id: stepId,
              kind: 'image',
              engine,
              inputs: stepInputs,
              prompt: fullPrompt,
              params: { aspect: clampImageAspect(run.aspect) },
            },
      ],
      output: { from: stepId },
    };

    const checked = parseRecipe(recipe, { studio: true });
    if (!checked.ok) return { ok: false, code: 'invalid' };

    await deps.sql.query(
      'update platform_formats set title=$2, title_ko=$3, recipe_v2=$4::jsonb, medium=$5, updated_at=now() where id=$1',
      [input.formatId, title, titleKo, JSON.stringify(checked.recipe), run.medium],
    );
    const files = await listMakerFiles(deps.sql, input.formatId);
    return {
      ok: true,
      formatId: input.formatId,
      title,
      titleKo,
      medium: run.medium,
      engine,
      promptText: fullPrompt,
      recipe: checked.recipe,
      files,
    };
  }

  // sourceKind === 'blog_post'
  if (!(await postsReady(deps.sql))) return { ok: false, code: 'unavailable' };
  const post = (
    await deps.sql.query<BlogPostRow>(
      'select id, slug, title, summary, cover_work_id, status, blocks, updated_at from creator_posts where id = $1 and user_id = $2',
      [input.sourceId, input.userId],
    )
  ).rows[0];
  if (!post) return { ok: false, code: 'not_found' };

  const extracted = extractBlogPromptAndMedia(post.blocks, post.title);
  const workIdToRead = input.workId ?? post.cover_work_id ?? extracted.workIds[0] ?? null;
  let work: MakerWorkRow | null = null;
  if (workIdToRead && (await creativeProfilesReady(deps.sql))) {
    work =
      (
        await deps.sql.query<MakerWorkRow>(
          'select id, kind, mime, storage_key, title, caption from maker_works where id = $1 and user_id = $2',
          [workIdToRead, input.userId],
        )
      ).rows[0] ?? null;
  }

  const medium: 'image' | 'video' = work?.kind ?? extracted.promptKind ?? 'video';
  const rawTitle = post.title?.trim() || 'Blog Import';
  const hasHangul = /[\uac00-\ud7af]/.test(rawTitle);
  const title = hasHangul ? `Editorial Look (${post.slug.slice(0, 12)})` : rawTitle.slice(0, 120);
  const titleKo = hasHangul ? rawTitle.slice(0, 120) : null;

  await ensureFormatRow(medium, title, titleKo);

  if (work?.storage_key) {
    try {
      const workBytes = await deps.store.read(work.storage_key);
      await storeMakerFile(deps.sql, deps.store, {
        formatId: input.formatId,
        userId: input.userId,
        role: 'example',
        bytes: workBytes,
      });
    } catch {
      // Missing storage object is non-fatal when importing the blog post text/prompt.
    }
  }

  const built = buildDirectSelfieFallbackDraft({
    medium,
    look: 'any',
    prompt: extracted.promptExcerpt,
    title,
    ...(titleKo ? { titleKo } : {}),
    modelSelection: 'auto',
  });

  await deps.sql.query(
    'update platform_formats set title=$2, title_ko=$3, recipe_v2=$4::jsonb, medium=$5, updated_at=now() where id=$1',
    [input.formatId, title, titleKo, JSON.stringify(built.recipe), medium],
  );
  const files = await listMakerFiles(deps.sql, input.formatId);
  return {
    ok: true,
    formatId: input.formatId,
    title,
    titleKo,
    medium,
    engine: built.engine,
    promptText: built.promptText,
    recipe: built.recipe,
    files,
  };
}
