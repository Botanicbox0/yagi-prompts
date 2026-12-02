import { describe, expect, it, vi } from 'vitest';
import {
  applyClipLookToCanvas,
  applyGradeMatrixToImageData,
  skinWeightRgb,
} from '@/lib/brand-studio/editor-v2/color-engine';
import { gradeMatrix, NEUTRAL_DETAIL } from '@/lib/brand-studio/editor-v2/model';

describe('editor-v2 color engine & YCbCr skin protection', () => {
  it('scores natural skin tones near 1 and cool/very dark pixels near 0', () => {
    expect(skinWeightRgb(215, 165, 138)).toBeGreaterThan(0.5);
    expect(skinWeightRgb(40, 120, 220)).toBe(0);
    expect(skinWeightRgb(10, 8, 6)).toBe(0);
  });

  it('protects skin hue under strong cool grades while grading background pixels fully', () => {
    const coolMatrix = gradeMatrix({ exposure: 0, contrast: 0.1, temperature: -0.9, saturation: 0.2 }, 1);
    const makeSample = () => new Uint8ClampedArray([215, 165, 138, 255, 120, 120, 120, 255]);

    const unprotected = makeSample();
    applyGradeMatrixToImageData(unprotected, coolMatrix, 0);

    const protectedPx = makeSample();
    applyGradeMatrixToImageData(protectedPx, coolMatrix, 0.9);

    // Skin pixel (pixel 0): unprotected shifts warm-to-blue far more than skin-protected pixel
    const unprotectedShift = Math.abs(unprotected[0]! - unprotected[2]!);
    const protectedShift = Math.abs(protectedPx[0]! - protectedPx[2]!);
    expect(protectedShift).toBeGreaterThan(unprotectedShift);

    // Neutral gray background pixel (pixel 1): unaffected by skin protection
    expect(protectedPx[4]).toBe(unprotected[4]);
    expect(protectedPx[6]).toBe(unprotected[6]);
  });

  it('skips canvas pixel readback for neutral/zero looks and processes active looks', () => {
    const getImageData = vi.fn(() => ({ data: new Uint8ClampedArray([200, 150, 120, 255]), width: 1, height: 1 }));
    const putImageData = vi.fn();
    const ctx = { getImageData, putImageData } as unknown as CanvasRenderingContext2D;

    expect(applyClipLookToCanvas(ctx, 1, 1, null)).toBe(false);
    expect(applyClipLookToCanvas(ctx, 1, 1, { source: 'manual', detail: NEUTRAL_DETAIL, strength: 1 })).toBe(false);
    expect(getImageData).not.toHaveBeenCalled();

    expect(
      applyClipLookToCanvas(ctx, 1, 1, {
        source: 'look',
        lookId: 'warm',
        detail: { exposure: 0.1, contrast: 0.1, temperature: 0.5, saturation: 0.1 },
        strength: 0.8,
        skinProtect: 0.75,
      }),
    ).toBe(true);
    expect(getImageData).toHaveBeenCalledTimes(1);
    expect(putImageData).toHaveBeenCalledTimes(1);
  });
});
