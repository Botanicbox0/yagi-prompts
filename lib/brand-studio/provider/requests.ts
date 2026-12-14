/**
 * Pure builders: (job kind + params + resolved input URLs + final prompt) -> the exact Sunra request.
 *
 * Shapes follow docs/research/SUNRA-API-SCHEMAS-2026-11-10.txt and the per-model OpenAPI documents
 * of the Sunra catalogue (read 2026-11-10): image inputs are arrays of URL strings; Seedance's
 * image-to-video takes no `ratio` (it follows the start frame); an explicit edit needs `duration: -1`
 * and `ratio: 'adaptive'`; a draft is `draft: true` at 480p with a length of its own (a run that follows
 * its source, `duration: -1`, never is: ../reference-video.ts `isDraftRun`); a final is `draft-to-video`
 * with the draft id only.
 *
 * `enable_safety_checker` is sent as `true` on every endpoint that has the field (the Seedream family).
 * There is deliberately no parameter that could turn it off.
 */
import type { StudioJobKind } from '../contracts';
import { gptReasoningEffort } from './complexity';
import { pixelSize, studioModel, type StudioImageModel, type StudioModel, type StudioVideoModel } from '../models';
import type { StudioJobParams } from '../types';
import type { StudioProviderRequest } from './types';
import { musicEngineOfModel } from '../sound/engine';
import { markLyrics } from '../sound/lyrics';

export interface StudioRequestInput {
  kind: StudioJobKind;
  model: string;
  /** What is sent: the enhanced prompt, or the customer's words when enhancement is off. */
  prompt: string;
  params: StudioJobParams;
  /** Reference images in tray order. `frame` marks an opening/closing still for a video. */
  images: ReadonlyArray<{ url: string; frame?: 'start' | 'end' }>;
  videos: ReadonlyArray<{ url: string }>;
  audios?: ReadonlyArray<{ url: string }>;
  /** region_edit: the enlarged crop; it is image 1, the references follow. */
  regionCrop?: { url: string; aspect: string } | null;
  /** object_edit: resolved HTTPS URLs for the source image and optional binary mask PNG. */
  objectMedia?: { sourceUrl: string; maskUrl?: string } | null;
  /** video_final: the draft to finish. */
  draftTaskId?: string | null;
  /** Music in custom mode: the title the Prompt Architect designed (else the list name). */
  designedTitle?: string | null;
}

export class StudioRequestError extends Error {
  constructor(readonly reason: string) {
    super(`studio request: ${reason}`);
    this.name = 'StudioRequestError';
  }
}

/** Endpoints whose input schema carries `enable_safety_checker` (Seedream 5.0 models). */
export function hasSafetyChecker(model: StudioModel): boolean {
  return Boolean(model.safetyChecker);
}

function imageModel(id: string): StudioImageModel {
  const model = studioModel(id);
  if (!model || model.medium !== 'image') throw new StudioRequestError(`not an image model: ${id}`);
  return model;
}

function videoModel(id: string): StudioVideoModel {
  const model = studioModel(id);
  if (!model || model.medium !== 'video') throw new StudioRequestError(`not a video model: ${id}`);
  return model;
}

function pick<T extends string>(value: string | null | undefined, allowed: readonly T[], fallback: T): T {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function safety(model: StudioModel): Record<string, unknown> {
  return hasSafetyChecker(model) ? { enable_safety_checker: true } : {};
}

/**
 * GPT Image 2.6 (catalogue schema, 2026-11-11): the tier and ratio become exact `width` / `height`
 * (models.ts sizes), `quality` is the one the run was planned at (low|medium|high; sent explicitly so a
 * default change upstream cannot move it), one image per request (`n` left at 1), edits take `images`
 * (up to 16). No safety field exists on these endpoints. The output stays PNG (SVG is never asked for).
 */
function pixelShape(model: StudioImageModel, resolution: string | null | undefined, aspect: string, quality: string | null | undefined): Record<string, unknown> {
  const size = pixelSize(model, pick(resolution, model.resolutions, model.defaultResolution), aspect);
  if (!size) throw new StudioRequestError(`no size for ${model.id}`);
  const qualities = model.qualities ?? [];
  return { width: size[0], height: size[1], quality: pick(quality, qualities, model.defaultQuality ?? 'medium') };
}

/** GPT Image 2.6 planning depth (provider/complexity.ts); nothing for models without the field. */
function reasoning(model: StudioImageModel, kind: StudioJobKind, prompt: string, references: number): Record<string, unknown> {
  return model.supportsReasoningEffort ? { reasoning_effort: gptReasoningEffort({ kind, prompt, references }) } : {};
}

function imageRequest(input: StudioRequestInput): StudioProviderRequest {
  const model = imageModel(input.model);
  const urls = input.images.map((i) => i.url);
  if (input.params.objectOp) {
    const op = input.params.objectOp;
    const sourceUrl = input.objectMedia?.sourceUrl?.trim();
    if (!sourceUrl) throw new StudioRequestError('object edit without source URL');
    const resolution = pick(input.params.resolution, ['1K', '2K'], '2K');
    switch (op.op) {
      case 'decompose': {
        const layers = op.layers?.filter(Boolean);
        return {
          endpoint: `${model.api.alias}/layer-decomposition`,
          body: {
            image_url: sourceUrl,
            ...(layers?.length ? { layers } : { num_layers: Math.min(6, Math.max(3, op.numLayers ?? 4)) }),
            ...(input.prompt.trim() ? { prompt: input.prompt.trim() } : {}),
            aspect_ratio: 'auto',
            resolution,
            thinking_level: 'high',
          },
        };
      }
      case 'extract': {
        const objects = op.objects?.filter(Boolean) ?? [];
        if (objects.length === 0) throw new StudioRequestError('extract requires target objects');
        return {
          endpoint: `${model.api.alias}/segment`,
          body: {
            image_url: sourceUrl,
            objects,
            placement: op.placement ?? 'original',
            ...(input.prompt.trim() ? { prompt: input.prompt.trim() } : {}),
            aspect_ratio: 'auto',
            resolution,
            thinking_level: 'high',
          },
        };
      }
      case 'masked_edit': {
        const maskUrl = input.objectMedia?.maskUrl?.trim();
        if (!maskUrl) throw new StudioRequestError('masked_edit without mask URL');
        if (1 + urls.length > model.maxReferences) throw new StudioRequestError('too many reference images');
        return {
          endpoint: `${model.api.alias}/masked-editing`,
          body: {
            image_urls: [sourceUrl, ...urls],
            mask_url: maskUrl,
            prompt: input.prompt,
            aspect_ratio: 'auto',
            resolution,
            output_format: 'png',
            thinking_level: 'medium',
          },
        };
      }
      case 'relight':
        return {
          endpoint: `${model.api.alias}/${model.endpoints.edit}`,
          body: {
            prompt: input.prompt,
            images: [sourceUrl],
            aspect_ratio: pick(input.params.aspect, model.aspects, '1:1'),
            resolution,
          },
        };
    }
  }
  if (urls.length > model.maxReferences) throw new StudioRequestError('too many reference images');
  if (model.pixels) {
    const body = {
      prompt: input.prompt,
      ...pixelShape(model, input.params.resolution, pick(input.params.aspect, model.aspects, model.aspects[0]!), input.params.quality),
      ...reasoning(model, 'image', input.prompt, urls.length),
    };
    if (urls.length === 0) return { endpoint: `${model.api.alias}/${model.endpoints.textToImage}`, body };
    return { endpoint: `${model.api.alias}/${model.endpoints.edit}`, body: { ...body, images: urls } };
  }
  const background = model.supportsTransparentBackground && input.params.background ? input.params.background : undefined;
  const common = {
    prompt: input.prompt,
    aspect_ratio: pick(input.params.aspect, model.aspects, model.aspects[0]!),
    resolution: pick(input.params.resolution, model.resolutions, model.defaultResolution),
    ...(background ? { background } : {}),
    ...(background === 'transparent' && model.supportsOutputFormat ? { output_format: 'png' } : {}),
    ...safety(model),
  };
  if (urls.length === 0) return { endpoint: `${model.api.alias}/${model.endpoints.textToImage}`, body: common };
  return { endpoint: `${model.api.alias}/${model.endpoints.edit}`, body: { ...common, images: urls } };
}

function regionRequest(input: StudioRequestInput): StudioProviderRequest {
  const model = imageModel(input.model);
  if (!input.regionCrop) throw new StudioRequestError('region edit without a crop');
  const urls = [input.regionCrop.url, ...input.images.map((i) => i.url)].slice(0, model.maxReferences);
  if (model.pixels)
    return {
      endpoint: `${model.api.alias}/${model.endpoints.edit}`,
      body: { prompt: input.prompt, images: urls, ...pixelShape(model, input.params.resolution ?? '2K', input.regionCrop.aspect, input.params.quality), ...reasoning(model, 'region_edit', input.prompt, urls.length), output_format: 'png' },
    };
  return {
    endpoint: `${model.api.alias}/${model.endpoints.edit}`,
    body: {
      prompt: input.prompt,
      images: urls,
      aspect_ratio: pick(input.regionCrop.aspect, model.aspects, model.aspects[0]!),
      // The crop is worked at 1,536-2,048 px on its long side (docs/BRAND-STUDIO-V2.md §8.3).
      resolution: pick('2K', model.resolutions, model.defaultResolution),
      output_format: 'png',
      ...safety(model),
    },
  };
}

/**
 * GPT Image 2.6 edit with a markup overlay (provider/markup.ts): the API lane's `image-editing` with `markup`, the
 * overlay's URL (a transparent PNG the size of the first image; mutually exclusive with `mask`, which is never
 * sent). NOT CALLED by any studio flow yet (2026-11-19, see provider/markup.ts for what it would take); kept
 * typed and tested so the day a GPT Image run carries a drawn box it is one call.
 */
export function gptMarkupEditRequest(input: {
  model: string;
  prompt: string;
  images: ReadonlyArray<{ url: string }>;
  markupUrl: string;
  params: Pick<StudioJobParams, 'resolution' | 'aspect' | 'quality'>;
}): StudioProviderRequest {
  const model = imageModel(input.model);
  if (!model.supportsMarkup || !model.pixels) throw new StudioRequestError(`no markup on ${model.id}`);
  const urls = input.images.map((i) => i.url);
  if (urls.length === 0) throw new StudioRequestError('markup needs the picture it marks');
  if (urls.length > model.maxReferences) throw new StudioRequestError('too many reference images');
  if (!/^https:\/\/\S+$/i.test(input.markupUrl)) throw new StudioRequestError('markup must be an https URL');
  return {
    endpoint: `${model.api.alias}/${model.endpoints.edit}`,
    body: {
      prompt: input.prompt,
      images: urls,
      markup: input.markupUrl,
      ...pixelShape(model, input.params.resolution, pick(input.params.aspect, model.aspects, model.aspects[0]!), input.params.quality),
      ...reasoning(model, 'region_edit', input.prompt, urls.length),
      output_format: 'png',
    },
  };
}

/** `draft` means the 480p first pass a final is made from. */
function videoQuality(model: StudioVideoModel, resolution: string | null): { resolution: string; draft: boolean } {
  if (resolution === 'draft') {
    if (!model.supportsDraft) throw new StudioRequestError('model has no draft mode');
    return { resolution: '480p', draft: true };
  }
  return { resolution: pick(resolution, model.resolutions, model.defaultResolution), draft: false };
}

function seconds(model: StudioVideoModel, value: number | null | undefined): number {
  const n = typeof value === 'number' && Number.isInteger(value) ? value : model.defaultSeconds;
  return Math.min(model.maxSeconds, Math.max(model.minSeconds, n));
}

function videoRequest(input: StudioRequestInput): StudioProviderRequest {
  const model = videoModel(input.model);
  if (model.remixOnly) throw new StudioRequestError('model only supports reference remix');
  const p = input.params;
  const quality = videoQuality(model, p.resolution);
  const sound = { generate_audio: p.audio !== 'silent' };
  const audios = (input.audios ?? []).map((a) => a.url);
  if (input.videos.length > 0) throw new StudioRequestError('a reference video belongs to video_remix');
  if (input.images.length > model.maxReferenceImages) throw new StudioRequestError('too many reference images');
  const start = input.images.filter((i) => i.frame === 'start');
  const end = input.images.filter((i) => i.frame === 'end');
  const plainImages = input.images.filter((i) => i.frame === undefined);
  const ratio = pick(p.aspect, model.aspects, model.aspects[0]!);
  if (model.id === 'happywan') {
    const resolution = quality.resolution.toUpperCase();
    const dur = seconds(model, p.seconds);
    const audio = p.audio !== 'silent';
    if (start.length === 1 && end.length <= 1 && plainImages.length === 0 && audios.length === 0) {
      return {
        endpoint: `${model.api.alias}/${model.endpoints.image}`,
        body: {
          prompt: input.prompt,
          first_frame_url: start[0]!.url,
          ...(end[0] ? { last_frame_url: end[0].url } : {}),
          resolution,
          duration: dur,
          audio,
          output_format: 'mp4',
        },
      };
    }
    if (input.images.length === 0 && audios.length === 0) {
      return {
        endpoint: `${model.api.alias}/${model.endpoints.text}`,
        body: { prompt: input.prompt, resolution, ratio, duration: dur, audio, output_format: 'mp4' },
      };
    }
    return {
      endpoint: `${model.api.alias}/${model.endpoints.reference}`,
      body: {
        prompt: input.prompt,
        ...(input.images.length ? { reference_image_urls: input.images.map((i) => i.url) } : {}),
        ...(audios.length ? { reference_audio_urls: audios } : {}),
        reference_task_type: 'reference',
        resolution,
        ratio,
        duration: dur,
        audio,
        output_format: 'mp4',
      },
    };
  }
  const base = { prompt: input.prompt, resolution: quality.resolution, duration: seconds(model, p.seconds), draft: quality.draft, output_format: 'mp4', ...sound };
  // Opening (and optionally closing) still only: image-to-video, which follows the still's shape.
  if (start.length === 1 && end.length <= 1 && plainImages.length === 0 && audios.length === 0) {
    return {
      endpoint: `${model.api.alias}/${model.endpoints.image}`,
      body: { ...base, start_image: start[0]!.url, ...(end[0] ? { end_image: end[0].url } : {}) },
    };
  }
  if (input.images.length === 0 && audios.length === 0) {
    return { endpoint: `${model.api.alias}/${model.endpoints.text}`, body: { ...base, ratio } };
  }
  // Anything else is a reference generation; the prompt names them @Image1, @Audio1 in tray order.
  return {
    endpoint: `${model.api.alias}/${model.endpoints.reference}`,
    body: {
      ...base,
      ratio,
      ...(input.images.length ? { reference_images: input.images.map((i) => i.url) } : {}),
      ...(audios.length ? { reference_audios: audios } : {}),
    },
  };
}

function remixRequest(input: StudioRequestInput): StudioProviderRequest {
  const model = videoModel(input.model);
  const p = input.params;
  if (input.videos.length !== 1) throw new StudioRequestError('a remix needs exactly one reference video');
  if (input.images.length > model.maxReferenceImages) throw new StudioRequestError('too many reference images');
  const quality = videoQuality(model, p.resolution);
  const audios = (input.audios ?? []).map((a) => a.url);
  if (model.id === 'happywan') {
    // HappyWan OpenAPI allows `duration: -1` ONLY when `reference_task_type === 'edit'`.
    const isEditOrFollow = p.method === 'edit' || typeof p.seconds !== 'number';
    return {
      endpoint: `${model.api.alias}/${model.endpoints.reference}`,
      body: {
        prompt: input.prompt,
        reference_video_urls: [input.videos[0]!.url],
        ...(input.images.length ? { reference_image_urls: input.images.map((i) => i.url) } : {}),
        ...(audios.length ? { reference_audio_urls: audios } : {}),
        reference_task_type: isEditOrFollow ? 'edit' : 'reference',
        resolution: quality.resolution.toUpperCase(),
        ratio: isEditOrFollow ? 'adaptive' : pick(p.aspect, model.aspects, model.aspects[0]!),
        duration: isEditOrFollow ? -1 : seconds(model, p.seconds),
        audio: p.audio !== 'silent',
        output_format: 'mp4',
      },
    };
  }
  const edit = p.method === 'edit';
  const duration = edit ? -1 : typeof p.seconds === 'number' ? seconds(model, p.seconds) : -1;
  return {
    endpoint: `${model.api.alias}/${model.endpoints.reference}`,
    body: {
      prompt: input.prompt,
      reference_videos: [input.videos[0]!.url],
      ...(input.images.length ? { reference_images: input.images.map((i) => i.url) } : {}),
      ...(audios.length ? { reference_audios: audios } : {}),
      resolution: quality.resolution,
      // An explicit edit follows the source: its length and its shape.
      ratio: edit ? 'adaptive' : pick(p.aspect, model.aspects, model.aspects[0]!),
      duration,
      omni_reference_task_type: edit ? 'edit' : 'reference',
      // Seedance 2.5 supports 480p Draft preview (`draft: true`) even when `duration: -1`.
      draft: quality.draft,
      output_format: 'mp4',
      generate_audio: p.audio !== 'silent',
    },
  };
}

function finalRequest(input: StudioRequestInput): StudioProviderRequest {
  const model = videoModel(input.model);
  if (!model.supportsDraft) throw new StudioRequestError('model has no draft mode');
  const draft = input.draftTaskId?.trim();
  if (!draft) throw new StudioRequestError('final without a draft id');
  return { endpoint: `${model.api.alias}/${model.endpoints.finalize}`, body: { draft_task_id: draft, output_format: 'mp4' } };
}

export function buildStudioRequest(input: StudioRequestInput): StudioProviderRequest {
  switch (input.kind) {
    case 'image':
      return imageRequest(input);
    case 'region_edit':
      return regionRequest(input);
    case 'video':
      return videoRequest(input);
    case 'video_remix':
      // A blueprint was only read; it goes out as the text / image / reference-image run it is, and
      // `videoRequest` refuses it outright if a video ever reached its inputs (docs/BRAND-STUDIO-V3.md §6).
      return input.params.method === 'blueprint' ? videoRequest(input) : remixRequest(input);
    case 'video_final':
      return finalRequest(input);
    case 'music':
      return musicRequestOf(input);
    case 'sound_effect':
      // This job kind is for the sound studio's own effects tab (docs/BRAND-SOUND-STUDIO.md §7.6, SS5). The sound
      // effects the video studio makes today run on their own working path (lib/brand-studio/music/sfx.ts).
      throw new StudioRequestError('sound_effect jobs arrive with SS5');
  }
}

/**
 * A music run goes out exactly as its engine adapter shapes it (docs/BRAND-SOUND-STUDIO.md §7.1): the engine
 * the row names, the sentence in `final_prompt`, the choices in `params.music`.
 */
function musicRequestOf(input: StudioRequestInput): StudioProviderRequest {
  const engine = musicEngineOfModel(input.model);
  const music = input.params.music;
  if (!engine || !music) throw new StudioRequestError(`not a music run: ${input.model}`);
  try {
    return engine.request({
      mode: music.mode,
      prompt: input.prompt,
      vocal: music.vocal,
      ...(music.mode === 'custom' ? { title: input.designedTitle || music.title, lyrics: markLyrics(music.lyrics ?? '', music.structure ?? null, music.plan?.form ?? null), careful: music.careful } : {}),
    });
  } catch (error) {
    throw new StudioRequestError(error instanceof Error ? error.message : 'music request');
  }
}
