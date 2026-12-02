/**
 * Extended canvas ratio catalog and pure resolution math for Editing Studio v2.
 *
 * Keeps full compatibility with the legacy 4-aspect `ComposeAspect` enum (`9:16`, `16:9`, `4:5`, `1:1`)
 * while supporting Original, Custom (W x H px), cinema landscape presets, and vertical/phone presets.
 * Every exported dimension is clamped to [256, 3840] and rounded to even integers for H.264/WebCodecs.
 */
import type { ComposeAspect } from '@/lib/brand-studio/compose/timeline';

const LEGACY_ASPECTS: readonly ComposeAspect[] = ['9:16', '16:9', '4:5', '1:1'];

export const CANVAS_LANDSCAPE_PRESETS = ['16:9', '4:3', '2.35:1', '2:1', '1.85:1'] as const;
export const CANVAS_PORTRAIT_PRESETS = ['9:16', '4:5', '3:4', '5.8-inch', '1:1'] as const;

export const CANVAS_PRESET_IDS = [...CANVAS_LANDSCAPE_PRESETS, ...CANVAS_PORTRAIT_PRESETS] as const;
export type CanvasPresetId = (typeof CANVAS_PRESET_IDS)[number];

export const CANVAS_MIN_DIM = 256;
export const CANVAS_MAX_DIM = 3840;

export const CANVAS_PRESET_DIMENSIONS: Readonly<Record<CanvasPresetId, { width: number; height: number }>> = {
  '16:9': { width: 1920, height: 1080 },
  '4:3': { width: 1440, height: 1080 },
  '2.35:1': { width: 1920, height: 816 },
  '2:1': { width: 1920, height: 960 },
  '1.85:1': { width: 1920, height: 1038 },
  '9:16': { width: 1080, height: 1920 },
  '4:5': { width: 1080, height: 1350 },
  '3:4': { width: 1080, height: 1440 },
  '5.8-inch': { width: 1080, height: 2340 },
  '1:1': { width: 1080, height: 1080 },
};

export type CanvasSpec =
  | { mode: 'original' }
  | { mode: 'preset'; presetId: CanvasPresetId }
  | { mode: 'custom'; width: number; height: number };

export interface ResolvedCanvasDimensions {
  width: number;
  height: number;
  ratio: number;
  isVertical: boolean;
}

/** Clamps a finite pixel dimension to [256, 3840] and rounds to nearest even integer for H.264 YUV 4:2:0. */
export function evenDim(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1080;
  const clamped = Math.min(CANVAS_MAX_DIM, Math.max(CANVAS_MIN_DIM, value));
  const rounded = Math.round(clamped / 2) * 2;
  return Math.min(CANVAS_MAX_DIM, Math.max(CANVAS_MIN_DIM, rounded));
}

export function isCanvasPresetId(value: unknown): value is CanvasPresetId {
  return typeof value === 'string' && (CANVAS_PRESET_IDS as readonly string[]).includes(value);
}

/** Maps any W x H onto the closest legacy 4-enum `ComposeAspect` fallback for compatibility. */
export function nearestComposeAspect(width: number, height: number): ComposeAspect {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return '9:16';
  const targetRatio = width / height;
  let best: ComposeAspect = '9:16';
  let bestDiff = Infinity;
  for (const aspect of LEGACY_ASPECTS) {
    const dims = CANVAS_PRESET_DIMENSIONS[aspect];
    const diff = Math.abs(Math.log(targetRatio / (dims.width / dims.height)));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = aspect;
    }
  }
  return best;
}

export function fitOriginalDimensions(naturalWidth: number, naturalHeight: number, maxLongEdge = 1920): { width: number; height: number } {
  if (!Number.isFinite(naturalWidth) || !Number.isFinite(naturalHeight) || naturalWidth <= 0 || naturalHeight <= 0) {
    return { width: 1080, height: 1920 };
  }
  const longEdge = Math.max(naturalWidth, naturalHeight);
  const scale = longEdge > maxLongEdge ? maxLongEdge / longEdge : longEdge < 720 ? 1080 / longEdge : 1;
  return {
    width: evenDim(naturalWidth * scale),
    height: evenDim(naturalHeight * scale),
  };
}

export function resolveCanvasDimensions(
  aspect: ComposeAspect,
  canvas?: CanvasSpec | null,
  naturalFirst?: { width: number; height: number } | null,
): ResolvedCanvasDimensions {
  let width: number;
  let height: number;
  if (canvas?.mode === 'custom') {
    width = evenDim(canvas.width);
    height = evenDim(canvas.height);
  } else if (canvas?.mode === 'preset' && isCanvasPresetId(canvas.presetId)) {
    const dims = CANVAS_PRESET_DIMENSIONS[canvas.presetId];
    width = dims.width;
    height = dims.height;
  } else if (canvas?.mode === 'original') {
    if (naturalFirst && naturalFirst.width > 0 && naturalFirst.height > 0) {
      const fitted = fitOriginalDimensions(naturalFirst.width, naturalFirst.height);
      width = fitted.width;
      height = fitted.height;
    } else {
      const fallback = CANVAS_PRESET_DIMENSIONS[aspect] ?? CANVAS_PRESET_DIMENSIONS['9:16'];
      width = fallback.width;
      height = fallback.height;
    }
  } else {
    const fallback = CANVAS_PRESET_DIMENSIONS[aspect] ?? CANVAS_PRESET_DIMENSIONS['9:16'];
    width = fallback.width;
    height = fallback.height;
  }
  return {
    width,
    height,
    ratio: width / height,
    isVertical: height > width,
  };
}

export function normalizeCanvasSpec(raw: unknown): CanvasSpec | null {
  if (!raw || typeof raw !== 'object') return null;
  const spec = raw as Partial<CanvasSpec> & { presetId?: unknown; width?: unknown; height?: unknown };
  if (spec.mode === 'original') return { mode: 'original' };
  if (spec.mode === 'preset' && isCanvasPresetId(spec.presetId)) {
    return { mode: 'preset', presetId: spec.presetId };
  }
  if (spec.mode === 'custom' && typeof spec.width === 'number' && typeof spec.height === 'number') {
    if (!Number.isFinite(spec.width) || !Number.isFinite(spec.height) || spec.width <= 0 || spec.height <= 0) {
      return null;
    }
    return { mode: 'custom', width: evenDim(spec.width), height: evenDim(spec.height) };
  }
  return null;
}

export function canvasPresetForLegacyAspect(aspect: ComposeAspect): CanvasPresetId {
  return aspect;
}

export function isPortraitOrSquareDimensions(width: number, height: number): boolean {
  return height >= width;
}

export function canvasPresetLabel(presetId: CanvasPresetId, inch58Label = '5.8인치'): string {
  return presetId === '5.8-inch' ? inch58Label : presetId;
}

export function canvasButtonLabel(
  aspect: ComposeAspect,
  canvas?: CanvasSpec | null,
  copy: { original: string; custom: string; inch58: string } = { original: '원본', custom: '직접 입력', inch58: '5.8인치' },
): string {
  if (!canvas) return aspect;
  if (canvas.mode === 'original') return copy.original;
  if (canvas.mode === 'custom') return `${evenDim(canvas.width)}×${evenDim(canvas.height)}`;
  if (canvas.mode === 'preset') return canvasPresetLabel(canvas.presetId, copy.inch58);
  return aspect;
}
