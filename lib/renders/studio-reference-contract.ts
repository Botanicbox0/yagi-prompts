import { rewriteReferenceHandles } from '@/lib/ark/prompt';
import type { TemplateCast, TemplateMedium } from '@/lib/prompts/schemas';

/**
 * Pure, browser-safe contract for Studio Fixed Reference Assets (image / video / audio)
 * attached to templates on `admin.twings.app`. Zero Node imports so both client editor
 * components and server operations/render services share one truth.
 */

export const STUDIO_REF_KINDS = ['image', 'video', 'audio'] as const;
export type StudioRefKind = (typeof STUDIO_REF_KINDS)[number];

export const STUDIO_REF_ROLES = ['product', 'scene', 'look', 'motion', 'audio', 'prop', 'logo'] as const;
export type StudioRefRole = (typeof STUDIO_REF_ROLES)[number];

export const STUDIO_REF_MODES = ['reference', 'edit'] as const;
export type StudioRefMode = (typeof STUDIO_REF_MODES)[number];

export const STUDIO_REF_MAX_ATTACHED = 24;
export const STUDIO_REF_IMAGE_MAX_BYTES = 12 * 1024 * 1024;
export const STUDIO_REF_AV_MAX_BYTES = 50 * 1024 * 1024;
export const STUDIO_REF_VIDEO_MIN_SECONDS = 2;
export const STUDIO_REF_VIDEO_MAX_SECONDS = 30;
export const STUDIO_REF_AUDIO_MAX_SECONDS = 120;
export const STUDIO_REF_ASSET_ID_RE = /^ast_[0-9a-f]{32}$/;

export const STUDIO_REF_ALLOWED_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/quicktime',
  'audio/mpeg',
  'audio/wav',
  'audio/mp4',
  'audio/aac',
] as const;
export type StudioRefMime = (typeof STUDIO_REF_ALLOWED_MIMES)[number];

export interface StudioReferenceAsset {
  id: string;
  kind: StudioRefKind;
  role: StudioRefRole;
  label: string;
  storageKey: string;
  mime: StudioRefMime;
  bytes: number;
  sha256: string;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  containsPerson: boolean;
  reusable: boolean;
  createdBy: string | null;
  createdAt: string;
  archivedAt: string | null;
  usedCount?: number;
}

export interface PromptFixedReference {
  promptId: string;
  assetId: string;
  position: number;
  slotKey: string;
  mode: StudioRefMode;
  usageNote: string;
  kind: StudioRefKind;
  role: StudioRefRole;
  label: string;
  storageKey: string;
  mime: StudioRefMime;
  bytes: number;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  containsPerson: boolean;
  reusable: boolean;
}

export interface RenderJobReferenceSnapshot {
  renderId: string;
  position: number;
  assetId: string | null;
  kind: StudioRefKind;
  role: string;
  label: string;
  storageKey: string;
  mime: string;
  durationSeconds: number | null;
  mode: StudioRefMode;
}

export interface FixedReferenceBindingInput {
  assetId: string;
  role?: StudioRefRole;
  mode?: StudioRefMode;
  usageNote?: string;
}

export interface ComputedReferenceToken {
  assetId: string;
  kind: StudioRefKind;
  role: StudioRefRole;
  label: string;
  token: string;
  indexInKind: number;
  durationSeconds: number | null;
  reusable: boolean;
}

export interface FixedReferenceSlotPlan {
  customerImageCount: number;
  customerTokens: readonly string[];
  chips: ComputedReferenceToken[];
  imageCount: number;
  videoCount: number;
  audioCount: number;
}

export interface FixedReferenceValidation {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

export function isStudioRefAllowedMime(mime: string): mime is StudioRefMime {
  return (STUDIO_REF_ALLOWED_MIMES as readonly string[]).includes(mime);
}

export function studioRefKindForMime(mime: string): StudioRefKind | null {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return null;
}

export function maxBytesForStudioRefKind(kind: StudioRefKind): number {
  return kind === 'image' ? STUDIO_REF_IMAGE_MAX_BYTES : STUDIO_REF_AV_MAX_BYTES;
}

export function maxVideoRefsForEngine(engine: string | null): number {
  if (engine === 'magi-2') return 5;
  // Kept at 1 on Seedance 2.0/2.5/default/Kling so ModelArk and Sunra stay identical.
  return 1;
}

export function maxAudioRefsForEngine(engine: string | null): number {
  if (engine === 'kling-omni') return 0;
  if (engine === 'magi-2') return 5;
  return 3;
}

export function maxImageRefsForEngine(medium: TemplateMedium, engine: string | null): number {
  if (medium === 'image') return engine === 'kling-omni' ? 6 : 9;
  if (engine === 'magi-2') return 10;
  if (engine === 'kling-omni') return 6;
  return 9;
}

/**
 * Deterministic token numbering matching `lib/renders/engines.ts` and `lib/ark/prompt.ts`:
 *   · Customer photos take @Image1 (and @Image2 for `couple`).
 *   · Fixed image references take `@Image{customerImageCount + 1}..`.
 *   · Fixed video references take `@Video1..`.
 *   · Fixed audio references take `@Audio1..`.
 */
export function computeTemplateReferenceSlots(args: {
  cast: TemplateCast;
  items: ReadonlyArray<{
    assetId: string;
    kind: StudioRefKind;
    role: StudioRefRole;
    label: string;
    durationSeconds?: number | null;
    reusable?: boolean;
  }>;
}): FixedReferenceSlotPlan {
  const customerImageCount = args.cast === 'couple' ? 2 : 1;
  const customerTokens = customerImageCount === 2 ? (['@Image1', '@Image2'] as const) : (['@Image1'] as const);
  let nextImage = customerImageCount;
  let nextVideo = 0;
  let nextAudio = 0;
  const chips: ComputedReferenceToken[] = [];

  for (const item of args.items) {
    let indexInKind: number;
    let token: string;
    if (item.kind === 'image') {
      nextImage += 1;
      indexInKind = nextImage;
      token = `@Image${nextImage}`;
    } else if (item.kind === 'video') {
      nextVideo += 1;
      indexInKind = nextVideo;
      token = `@Video${nextVideo}`;
    } else {
      nextAudio += 1;
      indexInKind = nextAudio;
      token = `@Audio${nextAudio}`;
    }
    chips.push({
      assetId: item.assetId,
      kind: item.kind,
      role: item.role,
      label: item.label,
      token,
      indexInKind,
      durationSeconds: item.durationSeconds ?? null,
      reusable: Boolean(item.reusable),
    });
  }

  return {
    customerImageCount,
    customerTokens,
    chips,
    imageCount: nextImage - customerImageCount,
    videoCount: nextVideo,
    audioCount: nextAudio,
  };
}

export function totalReferenceVideoSeconds(
  items: ReadonlyArray<{ kind: StudioRefKind; durationSeconds?: number | null }>,
): number {
  let total = 0;
  for (const item of items) {
    if (item.kind !== 'video') continue;
    const sec = item.durationSeconds;
    if (typeof sec === 'number' && Number.isFinite(sec) && sec > 0) {
      total += Math.ceil(sec);
    }
  }
  return total;
}

export function parseFixedReferencesJson(
  raw: string,
): { ok: true; items: FixedReferenceBindingInput[] } | { ok: false; detail: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, detail: 'fixedReferences: invalid JSON payload' };
  }
  if (!Array.isArray(parsed)) {
    return { ok: false, detail: 'fixedReferences: expected an array' };
  }
  if (parsed.length > STUDIO_REF_MAX_ATTACHED) {
    return { ok: false, detail: `fixedReferences: at most ${STUDIO_REF_MAX_ATTACHED} assets allowed` };
  }

  const seen = new Set<string>();
  const items: FixedReferenceBindingInput[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return { ok: false, detail: 'fixedReferences: invalid item entry' };
    }
    const obj = entry as Record<string, unknown>;
    const assetId = typeof obj.assetId === 'string' ? obj.assetId.trim() : '';
    if (!STUDIO_REF_ASSET_ID_RE.test(assetId)) {
      return { ok: false, detail: 'fixedReferences: invalid assetId' };
    }
    if (seen.has(assetId)) continue;
    seen.add(assetId);

    let role: StudioRefRole | undefined;
    if (obj.role !== undefined && obj.role !== null && obj.role !== '') {
      if (typeof obj.role !== 'string' || !(STUDIO_REF_ROLES as readonly string[]).includes(obj.role)) {
        return { ok: false, detail: `fixedReferences: invalid role ${String(obj.role)}` };
      }
      role = obj.role as StudioRefRole;
    }

    let mode: StudioRefMode | undefined;
    if (obj.mode !== undefined && obj.mode !== null && obj.mode !== '') {
      if (typeof obj.mode !== 'string' || !(STUDIO_REF_MODES as readonly string[]).includes(obj.mode)) {
        return { ok: false, detail: `fixedReferences: invalid mode ${String(obj.mode)}` };
      }
      mode = obj.mode as StudioRefMode;
    }

    const usageNote = typeof obj.usageNote === 'string' ? obj.usageNote.trim().slice(0, 240) : undefined;
    items.push({
      assetId,
      ...(role ? { role } : {}),
      ...(mode ? { mode } : {}),
      ...(usageNote ? { usageNote } : {}),
    });
  }

  return { ok: true, items };
}

export function validatePromptFixedReferences(args: {
  medium: TemplateMedium;
  cast: TemplateCast;
  engine: string | null;
  promptText: string;
  items: ReadonlyArray<{
    assetId: string;
    kind: StudioRefKind;
    role: StudioRefRole;
    label: string;
    containsPerson?: boolean;
    durationSeconds?: number | null;
    reusable?: boolean;
  }>;
}): FixedReferenceValidation {
  if (args.items.length === 0) {
    return { ok: true, errors: [], warnings: [] };
  }

  const errors: string[] = [];
  const warnings: string[] = [];

  if (args.items.length > STUDIO_REF_MAX_ATTACHED) {
    errors.push(`fixedReferences: at most ${STUDIO_REF_MAX_ATTACHED} references allowed`);
  }

  for (const item of args.items) {
    if (item.containsPerson) {
      errors.push('fixedReferences: real-person images are not allowed as fixed template references');
      break;
    }
  }

  if (args.medium === 'image' && args.items.some((item) => item.kind !== 'image')) {
    errors.push('fixedReferences: image templates accept image references only');
  }

  const plan = computeTemplateReferenceSlots({ cast: args.cast, items: args.items });

  const maxVideos = maxVideoRefsForEngine(args.engine);
  if (plan.videoCount > maxVideos) {
    errors.push(`fixedReferences: engine ${args.engine ?? 'default'} supports at most ${maxVideos} video reference(s)`);
  }

  const maxAudios = maxAudioRefsForEngine(args.engine);
  if (plan.audioCount > maxAudios) {
    errors.push(
      maxAudios === 0
        ? `fixedReferences: engine ${args.engine ?? 'default'} does not support audio references`
        : `fixedReferences: engine ${args.engine ?? 'default'} supports at most ${maxAudios} audio reference(s)`,
    );
  }

  const maxImages = maxImageRefsForEngine(args.medium, args.engine);
  if (plan.customerImageCount + plan.imageCount > maxImages) {
    errors.push(
      `fixedReferences: total images (${plan.customerImageCount + plan.imageCount}) exceeds limit ${maxImages} for ${args.engine ?? 'default'}`,
    );
  }

  for (const item of args.items) {
    if (item.kind === 'video' && item.durationSeconds !== undefined && item.durationSeconds !== null) {
      if (item.durationSeconds < STUDIO_REF_VIDEO_MIN_SECONDS || item.durationSeconds > STUDIO_REF_VIDEO_MAX_SECONDS) {
        errors.push(
          `fixedReferences: video "${item.label}" duration (${item.durationSeconds}s) must be ${STUDIO_REF_VIDEO_MIN_SECONDS}–${STUDIO_REF_VIDEO_MAX_SECONDS}s`,
        );
      }
    }
  }

  const totalImages = plan.customerImageCount + plan.imageCount;
  const rewritten = rewriteReferenceHandles(args.promptText);
  const missingTokens: string[] = [];
  for (const n of rewritten.references.images) {
    if (n > totalImages) missingTokens.push(`@Image${n}`);
  }
  for (const n of rewritten.references.videos) {
    if (n > plan.videoCount) missingTokens.push(`@Video${n}`);
  }
  for (const n of rewritten.references.audios) {
    if (n > plan.audioCount) missingTokens.push(`@Audio${n}`);
  }
  if (missingTokens.length > 0) {
    errors.push(`fixedReferences: prompt mentions unattached reference(s): ${missingTokens.join(', ')}`);
  }

  for (const chip of plan.chips) {
    const used =
      chip.kind === 'image'
        ? rewritten.references.images.includes(chip.indexInKind)
        : chip.kind === 'video'
          ? rewritten.references.videos.includes(chip.indexInKind)
          : rewritten.references.audios.includes(chip.indexInKind);
    if (!used) {
      warnings.push(chip.token);
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}
