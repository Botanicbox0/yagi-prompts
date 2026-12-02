import { describe, expect, it } from 'vitest';
import {
  CANVAS_LANDSCAPE_PRESETS,
  CANVAS_MAX_DIM,
  CANVAS_MIN_DIM,
  CANVAS_PORTRAIT_PRESETS,
  CANVAS_PRESET_DIMENSIONS,
  canvasButtonLabel,
  evenDim,
  fitOriginalDimensions,
  nearestComposeAspect,
  normalizeCanvasSpec,
  resolveCanvasDimensions,
} from '@/lib/brand-studio/editor-v2/canvas';

describe('editor-v2 canvas preset & dimension math', () => {
  it('defines all landscape and portrait/square presets with even positive pixels', () => {
    expect(CANVAS_LANDSCAPE_PRESETS).toEqual(['16:9', '4:3', '2.35:1', '2:1', '1.85:1']);
    expect(CANVAS_PORTRAIT_PRESETS).toEqual(['9:16', '4:5', '3:4', '5.8-inch', '1:1']);
    for (const id of [...CANVAS_LANDSCAPE_PRESETS, ...CANVAS_PORTRAIT_PRESETS]) {
      const dims = CANVAS_PRESET_DIMENSIONS[id];
      expect(dims.width % 2, id).toBe(0);
      expect(dims.height % 2, id).toBe(0);
      expect(dims.width).toBeGreaterThanOrEqual(CANVAS_MIN_DIM);
      expect(dims.height).toBeLessThanOrEqual(CANVAS_MAX_DIM);
    }
  });

  it('clamps to [256, 3840] and rounds to even integers for H.264', () => {
    expect(evenDim(1080)).toBe(1080);
    expect(evenDim(1081)).toBe(1082);
    expect(evenDim(1083)).toBe(1084);
    expect(evenDim(100)).toBe(CANVAS_MIN_DIM);
    expect(evenDim(9999)).toBe(CANVAS_MAX_DIM);
    expect(evenDim(Number.NaN)).toBe(1080);
    expect(evenDim(-5)).toBe(1080);
  });

  it('maps arbitrary ratios onto the closest legacy 4-aspect ComposeAspect', () => {
    expect(nearestComposeAspect(1920, 816)).toBe('16:9');
    expect(nearestComposeAspect(1080, 2340)).toBe('9:16');
    expect(nearestComposeAspect(1080, 1440)).toBe('4:5');
    expect(nearestComposeAspect(1080, 1080)).toBe('1:1');
    expect(nearestComposeAspect(0, 100)).toBe('9:16');
  });

  it('fits original dimensions cleanly while enforcing long-edge cap and even pixels', () => {
    expect(fitOriginalDimensions(3840, 2160)).toEqual({ width: 1920, height: 1080 });
    expect(fitOriginalDimensions(540, 960)).toEqual({ width: 540, height: 960 });
    expect(fitOriginalDimensions(400, 400)).toEqual({ width: 1080, height: 1080 });
    expect(fitOriginalDimensions(1080, 1350)).toEqual({ width: 1080, height: 1350 });
  });

  it('resolves original, preset, custom, and legacy fallback canvas specs accurately', () => {
    expect(resolveCanvasDimensions('9:16', { mode: 'original' }, { width: 1920, height: 816 })).toMatchObject({
      width: 1920,
      height: 816,
      isVertical: false,
    });
    expect(resolveCanvasDimensions('9:16', { mode: 'original' }, null)).toMatchObject({
      width: 1080,
      height: 1920,
      isVertical: true,
    });
    expect(resolveCanvasDimensions('9:16', { mode: 'preset', presetId: '2.35:1' })).toMatchObject({
      width: 1920,
      height: 816,
      isVertical: false,
    });
    expect(resolveCanvasDimensions('16:9', { mode: 'custom', width: 1201, height: 601 })).toMatchObject({
      width: 1202,
      height: 602,
      isVertical: false,
    });
  });

  it('sanitizes persisted CanvasSpec payloads and formats button labels', () => {
    expect(normalizeCanvasSpec({ mode: 'original' })).toEqual({ mode: 'original' });
    expect(normalizeCanvasSpec({ mode: 'preset', presetId: '5.8-inch' })).toEqual({ mode: 'preset', presetId: '5.8-inch' });
    expect(normalizeCanvasSpec({ mode: 'preset', presetId: 'bogus' })).toBeNull();
    expect(normalizeCanvasSpec({ mode: 'custom', width: 1001, height: 100 })).toEqual({ mode: 'custom', width: 1002, height: 256 });
    expect(normalizeCanvasSpec({ mode: 'custom', width: -10, height: 500 })).toBeNull();

    expect(canvasButtonLabel('9:16', null)).toBe('9:16');
    expect(canvasButtonLabel('9:16', { mode: 'original' })).toBe('원본');
    expect(canvasButtonLabel('9:16', { mode: 'preset', presetId: '5.8-inch' })).toBe('5.8인치');
    expect(canvasButtonLabel('9:16', { mode: 'custom', width: 1200, height: 800 })).toBe('1200×800');
  });
});
