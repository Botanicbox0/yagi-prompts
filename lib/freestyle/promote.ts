import 'server-only';
import { randomUUID } from 'node:crypto';
import type { Viewer } from '@/lib/auth/identity';
import { demand, PlatformError } from '@/lib/creator-platform/contract';
import { lockUser } from '@/lib/creator-platform/service';
import { IMAGE_ASPECTS, VIDEO_ASPECTS, type ImageAspect, type VideoAspect } from '@/lib/images/engines';
import { activateOpenMaker } from '@/lib/makers/self-activate';
import { deleteMakerWork, storeMakerWork, WorkError } from '@/lib/makers/works';
import { makerBlogOpen } from '@/lib/posts/flag';
import { PostError, postsReady, resolvePublicTemplateIds } from '@/lib/posts/repo';
import type { PostBlock } from '@/lib/posts/schema';
import { saveMakerPost } from '@/lib/posts/service';
import { storeMakerFile, type MakerAssetRole } from '@/lib/recipes/assets';
import { isRoyalty } from '@/lib/recipes/pricing';
import {
  legacyPromptText,
  parseRecipe,
  SELFIE_SLOT,
  type Recipe,
  type RecipeIssue,
  type RecipeSlot,
  type RecipeSlotRole,
} from '@/lib/recipes/schema';
import { getRenderStore } from '@/lib/renders/store';
import { videoEngineSpec } from '@/lib/video/models';
import { analyzeFreestyleVideo, hasMp4AudioTrack } from './analyze';
import { freestyleAstraConfig } from './astra-video';
import type {
  BlogDraftRequest,
  FreestyleAssetKind,
  FreestyleAssetRole,
  FreestyleDirectorPlan,
  PromoteTemplateRequest,
} from './contracts';
import { createFreestyleMediaStore } from './media';
import { readFashionMaskFromAnalysis } from './fashion-mask';
import { freestyleModelLabel } from './models';
import { freestyleTablesReady, type FreestyleDeps } from './runner';

interface SessionPromoteRow {
  id: string;
  user_id: string;
  title: string;
  locale: 'ko' | 'en';
  promoted_format_id: string | null;
  promoted_post_id: string | null;
}

interface RunPromoteRow {
  id: string;
  session_id: string;
  user_id: string;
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
  output_duration_seconds: string | number | null;
}

interface AssetPromoteRow {
  id: string;
  kind: FreestyleAssetKind;
  role: FreestyleAssetRole;
  filename: string;
  mime: string;
  storage_key: string;
  duration_seconds: string | number | null;
  analysis: unknown;
}

interface MessagePromoteRow {
  role: 'user' | 'assistant';
  content: string;
  director_plan: unknown;
}

function mapEngineForMaker(modelId: string, medium: 'image' | 'video'): Recipe['steps'][number]['engine'] {
  if (medium === 'video') {
    if (modelId === 'happywan' || modelId === 'happywan-prime') return 'happywan';
    return 'seedance-2.5';
  }
  if (modelId === 'seedream-5.5') return 'seedream-5.5';
  if (modelId === 'nano-banana-3') return 'nano-banana-3';
  if (modelId === 'gpt-image-2.5-flare' || modelId === 'gpt-image-2.6-flare' || modelId === 'gpt-image-2.6-sunburst') {
    return 'gpt-image-2.6-flare';
  }
  return 'seedream-5.5';
}

function mapImageAspect(raw: string): ImageAspect {
  if ((IMAGE_ASPECTS as readonly string[]).includes(raw)) return raw as ImageAspect;
  if (raw === '4:3') return '3:4';
  return '4:5';
}

function mapVideoAspect(raw: string): VideoAspect {
  if ((VIDEO_ASPECTS as readonly string[]).includes(raw)) return raw as VideoAspect;
  return '9:16';
}

function mapAssetRoleToRecipeRole(role: FreestyleAssetRole): RecipeSlotRole {
  switch (role) {
    case 'outfit':
      return 'look';
    case 'prop':
      return 'product';
    default:
      return 'scene';
  }
}

function stripLeftoverRawHandles(raw: string): string {
  return raw
    .replace(/@image\s*\d+/gi, 'the referenced subject')
    .replace(/@video\s*\d+/gi, 'the referenced motion clip')
    .replace(/@audio\s*\d+/gi, 'the referenced audio track')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

class RecipeCheckFailed extends Error {
  constructor(readonly issues: RecipeIssue[]) {
    super('recipe_invalid');
  }
}

export async function promoteSessionToTemplateDraft(
  deps: FreestyleDeps,
  viewer: Viewer,
  sessionId: string,
  input: PromoteTemplateRequest,
): Promise<
  | {
      ok: true;
      formatId: string;
      editorUrl: string;
      medium: 'image' | 'video';
    }
  | {
      ok: false;
      code:
        | 'sign_in_required'
        | 'not_found'
        | 'rights_required'
        | 'invalid'
        | 'too_large'
        | 'recipe_invalid'
        | 'fashion_face_mask_required'
        | 'forbidden'
        | 'unavailable';
      issues?: RecipeIssue[];
    }
> {
  if (!viewer.userId) return { ok: false, code: 'sign_in_required' };
  if (!input.rightsAgreed) return { ok: false, code: 'rights_required' };
  if (!isRoyalty(input.royaltyKrw)) return { ok: false, code: 'invalid' };
  if (!(await freestyleTablesReady(deps.sql))) return { ok: false, code: 'unavailable' };

  const userId = viewer.userId;
  const session = (
    await deps.sql.query<SessionPromoteRow>(
      'select id, user_id, title, locale, promoted_format_id, promoted_post_id from freestyle_sessions where id = $1 and user_id = $2',
      [sessionId, userId],
    )
  ).rows[0];
  if (!session) return { ok: false, code: 'not_found' };

  const run = (
    await deps.sql.query<RunPromoteRow>(
      `select * from freestyle_runs
        where id = $1 and session_id = $2 and user_id = $3 and status = 'succeeded'`,
      [input.runId, sessionId, userId],
    )
  ).rows[0];
  if (!run || !run.output_storage_key) return { ok: false, code: 'not_found' };

  try {
    await activateOpenMaker(deps.sql, viewer, { rightsAgreed: true });
  } catch (err) {
    if (err instanceof PlatformError && err.code === 'forbidden') {
      return { ok: false, code: 'forbidden' };
    }
    return { ok: false, code: 'unavailable' };
  }

  const assetsRes = await deps.sql.query<AssetPromoteRow>(
    'select id, kind, role, filename, mime, storage_key, duration_seconds, analysis from freestyle_assets where session_id = $1 and user_id = $2 order by coalesce(slot_index, 999) asc, created_at asc',
    [sessionId, userId],
  );
  const allAssets = assetsRes.rows;
  const runInputIds = Array.isArray(run.input_asset_ids)
    ? run.input_asset_ids.filter((x): x is string => typeof x === 'string')
    : [];
  const prioritizedAssets =
    runInputIds.length > 0
      ? [
          ...runInputIds
            .map((id) => allAssets.find((a) => a.id === id))
            .filter((a): a is AssetPromoteRow => Boolean(a)),
          ...allAssets.filter((a) => !runInputIds.includes(a.id)),
        ]
      : allAssets;

  const media = deps.media ?? createFreestyleMediaStore(deps.env ?? process.env);
  const renderStore = deps.renderStore ?? (await getRenderStore());

  let exampleBytes: Uint8Array;
  try {
    exampleBytes = await media.read(run.output_storage_key);
  } catch {
    return { ok: false, code: 'not_found' };
  }

  // Strictly omit personal face photos (`role === 'person'`) and PDFs.
  // Allow outfit/backdrop based on maker toggles; video_ref only in direct_reference mode.
  const keepableRefs: AssetPromoteRow[] = [];
  for (const asset of prioritizedAssets) {
    if (keepableRefs.length >= 5) break; // Leave 1 input slot for {{selfie}} (MAX_STEP_INPUTS = 6)
    if (asset.role === 'person' || asset.kind === 'pdf') continue;
    const assetMask = asset.kind === 'image' ? readFashionMaskFromAnalysis(asset.analysis) : null;
    if (asset.role === 'outfit') {
      if (!input.lockOutfit) continue;
      if (!(assetMask?.status === 'masked' && assetMask.maskedStorageKey) && assetMask?.status !== 'clean_garment') {
        return { ok: false, code: 'fashion_face_mask_required' };
      }
    } else if (assetMask?.status === 'uncertain') {
      return { ok: false, code: 'fashion_face_mask_required' };
    }
    if (asset.role === 'backdrop' && !input.lockBackdrop) continue;
    if (asset.kind === 'video') {
      if (
        run.medium !== 'video' ||
        run.video_mode !== 'direct_reference' ||
        !input.includeReferenceVideo
      ) {
        continue;
      }
    }
    if (asset.kind === 'audio' && run.medium !== 'video') continue;
    keepableRefs.push(asset);
  }

  const refBytesList: Array<{ asset: AssetPromoteRow; bytes: Uint8Array }> = [];
  for (const ref of keepableRefs) {
    const mask = ref.kind === 'image' ? readFashionMaskFromAnalysis(ref.analysis) : null;
    let effectiveKey = ref.storage_key;
    if (ref.role === 'outfit' || mask?.status === 'uncertain') {
      if (mask?.status === 'masked' && mask.maskedStorageKey) {
        effectiveKey = mask.maskedStorageKey;
      } else if (mask?.status === 'clean_garment') {
        effectiveKey = ref.storage_key;
      } else {
        return { ok: false, code: 'fashion_face_mask_required' };
      }
    }
    try {
      const bytes = await media.read(effectiveKey);
      refBytesList.push({ asset: ref, bytes });
    } catch {
      // Skip unreadable optional reference bytes cleanly.
    }
  }

  const formatId = randomUUID();
  const title = input.title.trim().slice(0, 120);
  const titleKo = input.titleKo?.trim() ? input.titleKo.trim().slice(0, 120) : null;
  const engine = mapEngineForMaker(run.model_id, run.medium);

  // Compute ordinal handle map matching what runner sent (for rewriting @ImageN/@VideoN into {{slot}}).
  const orderedRunImages = prioritizedAssets.filter((a) => a.kind === 'image');
  const orderedRunAudios = prioritizedAssets.filter((a) => a.kind === 'audio');
  const orderedRunVideos = prioritizedAssets.filter((a) => a.kind === 'video');

  // Best-effort Tier 2 Astra High blueprint refresh for audio-bearing reference video before transaction lock.
  const effectiveEnv = deps.env ?? process.env;
  if (run.medium === 'video' && orderedRunVideos.length > 0 && freestyleAstraConfig(effectiveEnv)) {
    const refVideo = orderedRunVideos[0]!;
    const videoBytes = await media.read(refVideo.storage_key).catch(() => null);
    if (videoBytes && hasMp4AudioTrack(videoBytes)) {
      const upgraded = await analyzeFreestyleVideo({
        bytes: videoBytes,
        mime: refVideo.mime,
        locale: session.locale,
        mode: 'audio_precision',
        timeoutMs: 60_000,
        fetchImpl: deps.fetch,
        env: effectiveEnv,
      }).catch(() => null);
      if (upgraded) {
        await deps.sql
          .query(
            'update freestyle_assets set analysis = $2::jsonb where id = $1 and user_id = $3',
            [refVideo.id, JSON.stringify(upgraded), userId],
          )
          .catch(() => undefined);
      }
    }
  }

  try {
    const result = await deps.sql.transaction(async (tx) => {
      await lockUser(tx, userId);

      await tx.query(
        `insert into platform_formats(
           id, user_id, title, title_ko, recipe, recipe_v2, example_url,
           medium, status, disclosure, presentation, royalty_krw
         ) values($1, $2, $3, $4, '', null, null, $5, 'draft', '{"prompts":true,"assets":true}'::jsonb, 'make-first', $6)`,
        [formatId, userId, title, titleKo, run.medium, input.royaltyKrw],
      );

      const storedExample = await storeMakerFile(tx, renderStore, {
        formatId,
        userId,
        role: 'example' satisfies MakerAssetRole,
        bytes: exampleBytes,
      });
      if (!storedExample.ok) {
        throw new PlatformError(storedExample.code === 'too_large' ? 'too_large' : 'invalid');
      }

      const slots: Record<string, RecipeSlot> = {
        [SELFIE_SLOT]: {
          kind: 'image',
          source: 'user',
          required: true,
          role: 'person',
        },
      };
      const slotByFreestyleAssetId = new Map<string, string>();
      const stepInputs: string[] = [SELFIE_SLOT];

      let refSeq = 1;
      for (const { asset, bytes } of refBytesList) {
        const storedRef = await storeMakerFile(tx, renderStore, {
          formatId,
          userId,
          role: 'reference' satisfies MakerAssetRole,
          bytes,
          containsPerson: false,
        });
        if (!storedRef.ok) continue;

        const prefix =
          asset.kind === 'video'
            ? 'ref_video'
            : asset.kind === 'audio'
              ? 'ref_audio'
              : asset.role === 'outfit'
                ? 'ref_look'
                : asset.role === 'backdrop'
                  ? 'ref_scene'
                  : asset.role === 'prop'
                    ? 'ref_item'
                    : 'ref_style';
        const slotName = `${prefix}_${refSeq++}`;

        if (asset.kind === 'video' || asset.kind === 'audio') {
          const dur = asset.duration_seconds !== null ? Number(asset.duration_seconds) : run.duration_seconds ?? 5;
          slots[slotName] = {
            kind: asset.kind,
            source: 'creator',
            asset: storedRef.asset.id,
            role: 'scene',
            durationSeconds: Math.max(1, Math.min(120, Math.round(dur))),
          };
        } else {
          slots[slotName] = {
            kind: 'image',
            source: 'creator',
            asset: storedRef.asset.id,
            role: mapAssetRoleToRecipeRole(asset.role),
          };
        }

        slotByFreestyleAssetId.set(asset.id, slotName);
        if (stepInputs.length < 6) {
          stepInputs.push(slotName);
        }
      }

      // Remove any unreferenced slots (defensive)
      for (const name of Object.keys(slots)) {
        if (!stepInputs.includes(name)) delete slots[name];
      }

      let stepPrompt = (run.compiled_prompt || run.user_prompt || 'Create an editorial scene.')
        .replace(/\{\{|\}\}/g, ' ')
        .trim();

      orderedRunImages.forEach((asset, idx) => {
        const atToken = new RegExp(`@Image\\s*${idx + 1}\\b`, 'gi');
        const bareToken = new RegExp(`\\bImage\\s*${idx + 1}\\b`, 'gi');
        const replacement =
          asset.role === 'person'
            ? `{{${SELFIE_SLOT}}}`
            : (() => {
                const mapped = slotByFreestyleAssetId.get(asset.id);
                return mapped ? `{{${mapped}}}` : 'the styled detail';
              })();
        stepPrompt = stepPrompt.replace(atToken, replacement).replace(bareToken, replacement);
      });

      orderedRunVideos.forEach((asset, idx) => {
        const token = new RegExp(`@Video\\s*${idx + 1}\\b`, 'gi');
        const mapped = slotByFreestyleAssetId.get(asset.id);
        stepPrompt = stepPrompt.replace(token, mapped ? `{{${mapped}}}` : 'the planned camera motion');
      });

      orderedRunAudios.forEach((asset, idx) => {
        const token = new RegExp(`@Audio\\s*${idx + 1}\\b`, 'gi');
        const mapped = slotByFreestyleAssetId.get(asset.id);
        stepPrompt = stepPrompt.replace(token, mapped ? `{{${mapped}}}` : 'natural ambience');
      });

      stepPrompt = stripLeftoverRawHandles(stepPrompt);
      const maxPromptBody = run.medium === 'video' ? 14_000 : 7_000;
      if (stepPrompt.length > maxPromptBody) {
        stepPrompt = stepPrompt.slice(0, maxPromptBody).trim();
      }

      const bindingNotes: string[] = [];
      if (!stepPrompt.includes(`{{${SELFIE_SLOT}}}`)) {
        bindingNotes.push(`{{${SELFIE_SLOT}}} supplies the subject's exact facial identity and natural hair.`);
      }
      for (const inputName of stepInputs) {
        if (inputName === SELFIE_SLOT) continue;
        if (!stepPrompt.includes(`{{${inputName}}}`)) {
          const slot = slots[inputName]!;
          bindingNotes.push(`{{${inputName}}} supplies the ${slot.kind} ${slot.role ?? 'reference'} detail.`);
        }
      }
      if (bindingNotes.length > 0) {
        stepPrompt = `${bindingNotes.join(' ')}\n\n${stepPrompt}`.trim();
      }
      if (stepPrompt.length < 10) {
        stepPrompt = `Use {{${SELFIE_SLOT}}} as the lead subject with natural skin and lighting.`;
      }

      const stepId = 'main_shot';
      const step: Recipe['steps'][number] =
        run.medium === 'video'
          ? (() => {
              const videoEngine: 'happywan' | 'seedance-2.5' =
                run.model_id === 'happywan' ? 'happywan' : 'seedance-2.5';
              const spec = videoEngineSpec(videoEngine);
              const dur = Math.max(
                spec.minDurationSeconds,
                Math.min(spec.maxDurationSeconds, run.duration_seconds ?? 5),
              );
              const res: '720p' | '1080p' = run.resolution === '1080p' ? '1080p' : '720p';
              return {
                id: stepId,
                kind: 'video',
                engine: videoEngine,
                inputs: stepInputs,
                prompt: stepPrompt,
                params: {
                  aspect: mapVideoAspect(run.aspect),
                  duration: dur,
                  resolution: res,
                },
              };
            })()
          : {
              id: stepId,
              kind: 'image',
              engine: engine as 'gpt-image-2.6-flare' | 'gpt-image-2' | 'seedream-5.5' | 'seedream-5.0-lite' | 'nano-banana-3',
              inputs: stepInputs,
              prompt: stepPrompt,
              params: {
                aspect: mapImageAspect(run.aspect),
              },
            };

      const candidateRecipe: Recipe = {
        version: 2,
        slots,
        steps: [step],
        output: { from: stepId },
        notes: {
          intro:
            session.locale === 'ko'
              ? 'Twing Studio 작업에서 전환된 템플릿 초안입니다.'
              : 'Template draft promoted from Twing Studio.',
        },
      };

      const checked = parseRecipe(candidateRecipe);
      if (!checked.ok) {
        throw new RecipeCheckFailed(checked.issues);
      }

      await tx.query(
        `update platform_formats
            set recipe_v2 = $2::jsonb,
                recipe = $3,
                medium = $4,
                royalty_krw = $5,
                updated_at = now()
          where id = $1`,
        [
          formatId,
          JSON.stringify(checked.recipe),
          legacyPromptText(checked.recipe),
          run.medium,
          input.royaltyKrw,
        ],
      );

      if (input.catalogListed === false) {
        const col = await tx.query<{ exists: boolean }>(
          `select exists (
             select 1 from information_schema.columns
              where table_schema = 'public'
                and table_name = 'platform_formats'
                and column_name = 'catalog_listed'
           ) as exists`,
        );
        if (col.rows[0]?.exists) {
          await tx.query('update platform_formats set catalog_listed = false where id = $1', [formatId]);
        }
      }

      await tx.query(
        'update freestyle_sessions set promoted_format_id = $2, updated_at = now() where id = $1 and user_id = $3',
        [sessionId, formatId, userId],
      );

      return {
        ok: true as const,
        formatId,
        editorUrl: `/creators/workspace/formats/${formatId}`,
        medium: run.medium,
      };
    });

    demand(result, 'unavailable');
    return result;
  } catch (err) {
    if (err instanceof RecipeCheckFailed) {
      return { ok: false, code: 'recipe_invalid', issues: err.issues };
    }
    if (err instanceof PlatformError) {
      if (err.code === 'too_large') return { ok: false, code: 'too_large' };
      if (err.code === 'forbidden') return { ok: false, code: 'forbidden' };
      return { ok: false, code: 'invalid' };
    }
    return { ok: false, code: 'unavailable' };
  }
}

function cleanSingleLine(raw: string, max: number, fallback: string): string {
  const s = raw
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trim();
  return s || fallback;
}

function cleanMultiLine(raw: string, max: number, fallback: string): string {
  const s = raw
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ')
    .replace(/\r\n?/g, '\n')
    .trim()
    .slice(0, max)
    .trim();
  return s || fallback;
}

export async function createBlogDraftFromSession(
  deps: FreestyleDeps,
  viewer: Viewer,
  sessionId: string,
  input: BlogDraftRequest,
): Promise<
  | { ok: true; postId: string; slug: string; editorUrl: string }
  | {
      ok: false;
      code:
        | 'sign_in_required'
        | 'not_open'
        | 'not_found'
        | 'rights_required'
        | 'too_large'
        | 'bad_file'
        | 'limit_reached'
        | 'invalid'
        | 'forbidden'
        | 'unavailable';
    }
> {
  if (!viewer.userId) return { ok: false, code: 'sign_in_required' };
  if (!input.rightsAgreed) return { ok: false, code: 'rights_required' };
  if (!(await freestyleTablesReady(deps.sql))) return { ok: false, code: 'unavailable' };
  if (!makerBlogOpen(deps.env ?? process.env)) return { ok: false, code: 'not_open' };
  if (!(await postsReady(deps.sql))) return { ok: false, code: 'unavailable' };

  const userId = viewer.userId;
  const session = (
    await deps.sql.query<SessionPromoteRow>(
      'select id, user_id, title, locale, promoted_format_id, promoted_post_id from freestyle_sessions where id = $1 and user_id = $2',
      [sessionId, userId],
    )
  ).rows[0];
  if (!session) return { ok: false, code: 'not_found' };

  const run = (
    await deps.sql.query<RunPromoteRow>(
      `select * from freestyle_runs
        where id = $1 and session_id = $2 and user_id = $3 and status = 'succeeded'`,
      [input.runId, sessionId, userId],
    )
  ).rows[0];
  if (!run || !run.output_storage_key) return { ok: false, code: 'not_found' };

  try {
    await activateOpenMaker(deps.sql, viewer, { rightsAgreed: true });
  } catch (err) {
    if (err instanceof PlatformError && err.code === 'forbidden') {
      return { ok: false, code: 'forbidden' };
    }
    return { ok: false, code: 'unavailable' };
  }

  const media = deps.media ?? createFreestyleMediaStore(deps.env ?? process.env);
  const renderStore = deps.renderStore ?? (await getRenderStore());

  let outputBytes: Uint8Array;
  try {
    outputBytes = await media.read(run.output_storage_key);
  } catch {
    return { ok: false, code: 'not_found' };
  }

  const defaultTitle =
    session.title && session.title.length >= 3
      ? session.title
      : session.locale === 'ko'
        ? 'Twing Studio 제작기'
        : 'Twing Studio Making-Of';
  const postTitle = cleanSingleLine(input.title ?? defaultTitle, 120, 'Twing Studio');
  if (postTitle.length < 3) return { ok: false, code: 'invalid' };

  let storedWorkId: string;
  let storedWorkUnchanged = false;
  try {
    const stored = await storeMakerWork(deps.sql, renderStore, {
      userId,
      bytes: outputBytes,
      title: postTitle.slice(0, 80),
    });
    storedWorkId = stored.work.id;
    storedWorkUnchanged = stored.unchanged;
  } catch (err) {
    if (err instanceof WorkError) {
      if (err.code === 'too_large') return { ok: false, code: 'too_large' };
      if (err.code === 'bad_file') return { ok: false, code: 'bad_file' };
      if (err.code === 'limit_reached') return { ok: false, code: 'limit_reached' };
      return { ok: false, code: 'unavailable' };
    }
    return { ok: false, code: 'unavailable' };
  }

  const msgs = (
    await deps.sql.query<MessagePromoteRow>(
      'select role, content, director_plan from freestyle_messages where session_id = $1 and user_id = $2 order by created_at desc limit 6',
      [sessionId, userId],
    )
  ).rows;
  const lastAssistant = msgs.find((m) => m.role === 'assistant');
  const plan = lastAssistant?.director_plan as FreestyleDirectorPlan | null;

  const modelName = freestyleModelLabel(run.model_id);
  const rationaleText =
    plan?.modelRationale ||
    (session.locale === 'ko'
      ? `${modelName} 모델로 ${run.aspect} 비율 · ${run.resolution} 화질로 완성한 작업입니다.`
      : `Created with ${modelName} at ${run.aspect} aspect ratio and ${run.resolution} resolution.`);
  const storyBody = cleanMultiLine(
    [lastAssistant?.content ?? '', rationaleText].filter(Boolean).join('\n\n'),
    2800,
    rationaleText,
  );

  const blocks: PostBlock[] = [
    { type: 'heading', text: postTitle },
    {
      type: 'media',
      workId: storedWorkId,
      caption: `${modelName} · ${run.aspect} · ${run.resolution}`.slice(0, 120),
    },
    { type: 'text', text: storyBody },
  ];

  if (input.includePromptBlock !== false) {
    let promptText = cleanMultiLine(run.compiled_prompt || run.user_prompt || rationaleText, 14_000, rationaleText);
    if (promptText.length < 10) {
      promptText = `${promptText} (${modelName})`.padEnd(10, '.');
    }
    blocks.push({
      type: 'prompt',
      title: session.locale === 'ko' ? `${modelName} 디렉팅 프롬프트` : `${modelName} Direction Prompt`,
      kind: run.medium,
      meta: `${modelName} · ${run.aspect} · ${run.resolution}`.slice(0, 80),
      prompt: promptText,
    });
  }

  // Attach bottom template card if linked template is published
  let resolvedSlug: string | null = input.templateSlug ?? null;
  if (!resolvedSlug && session.promoted_format_id) {
    const slugRes = await deps.sql.query<{ slug: string }>(
      `select p.slug
         from platform_formats f
         join prompt_items p on p.id = f.template_id
        where f.id = $1 and f.user_id = $2 and p.status = 'published'
        limit 1`,
      [session.promoted_format_id, userId],
    );
    resolvedSlug = slugRes.rows[0]?.slug ?? null;
  }

  if (resolvedSlug) {
    const publicTemplates = await resolvePublicTemplateIds(deps.sql, [resolvedSlug], userId);
    if (publicTemplates.has(resolvedSlug)) {
      blocks.push({ type: 'template', slug: resolvedSlug });
    } else if (input.templateSlug) {
      return { ok: false, code: 'invalid' };
    }
  }

  try {
    const saved = await saveMakerPost(deps.sql, userId, {
      title: postTitle,
      summary: input.summary?.trim() ? cleanSingleLine(input.summary, 200, '') : undefined,
      coverWorkId: storedWorkId,
      blocks,
    });

    await deps.sql.query(
      'update freestyle_sessions set promoted_post_id = $2, updated_at = now() where id = $1 and user_id = $3',
      [sessionId, saved.post.id, userId],
    );

    return {
      ok: true,
      postId: saved.post.id,
      slug: saved.post.slug,
      editorUrl: `/creators/workspace/posts/${saved.post.id}`,
    };
  } catch (err) {
    if (!storedWorkUnchanged) {
      await deleteMakerWork(deps.sql, renderStore, userId, storedWorkId).catch(() => undefined);
    }
    if (err instanceof PostError) {
      if (err.code === 'not_open') return { ok: false, code: 'not_open' };
      if (err.code === 'limit_reached') return { ok: false, code: 'limit_reached' };
      if (err.code === 'forbidden') return { ok: false, code: 'forbidden' };
      if (err.code === 'too_large') return { ok: false, code: 'too_large' };
      return { ok: false, code: 'invalid' };
    }
    return { ok: false, code: 'unavailable' };
  }
}
