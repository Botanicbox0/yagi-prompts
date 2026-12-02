/**
 * Pure per-pixel color grading engine for Editing Studio v2 (`색` workspace + export parity).
 *
 * Uses the exact same 4x5 `gradeMatrix(detail, strength)` formula as SVG `<feColorMatrix>` in
 * `preview.tsx`, plus smooth YCbCr skin-tone chrominance protection (`skinProtect`) so skin hues stay
 * natural under strong cool/warm grades (TWINGS-SOTA-BRIDGE.md).
 */
import { gradeMatrix, isNeutral, type ClipLook } from './model';

const clampByte = (v: number): number => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));

/** Returns `0..1` skin likelihood from 8-bit sRGB channels using gentle YCbCr ellipses. */
export function skinWeightRgb(r: number, g: number, b: number): number {
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  if (y < 28) return 0;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  const dCb = (cb - 102) / 26;
  const dCr = (cr - 153) / 22;
  const dist2 = dCb * dCb + dCr * dCr;
  if (dist2 >= 1.8) return 0;
  const w = Math.max(0, 1 - dist2 / 1.8);
  return w * w;
}

/**
 * Applies `gradeMatrix(look.detail, look.strength)` to RGBA pixels in-place.
 * When `skinProtect > 0`, chrominance shifts (hue/warmth) on detected skin tones are attenuated
 * while keeping exposure/contrast continuity smooth.
 */
export function applyGradeMatrixToImageData(
  data: Uint8ClampedArray,
  matrix: readonly number[],
  skinProtect = 0.75,
): void {
  if (matrix.length < 20) return;
  const m0 = matrix[0]!, m1 = matrix[1]!, m2 = matrix[2]!, o0 = matrix[4]! * 255;
  const m5 = matrix[5]!, m6 = matrix[6]!, m7 = matrix[7]!, o1 = matrix[9]! * 255;
  const m10 = matrix[10]!, m11 = matrix[11]!, m12 = matrix[12]!, o2 = matrix[14]! * 255;
  const protect = Math.min(1, Math.max(0, skinProtect));

  for (let i = 0; i + 3 < data.length; i += 4) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;

    const nr = clampByte(m0 * r + m1 * g + m2 * b + o0);
    const ng = clampByte(m5 * r + m6 * g + m7 * b + o1);
    const nb = clampByte(m10 * r + m11 * g + m12 * b + o2);

    if (protect <= 0) {
      data[i] = nr;
      data[i + 1] = ng;
      data[i + 2] = nb;
      continue;
    }

    const w = skinWeightRgb(r, g, b) * protect;
    if (w <= 0.01) {
      data[i] = nr;
      data[i + 1] = ng;
      data[i + 2] = nb;
      continue;
    }

    // Preserve target luma from graded pixel, while blending chroma back toward natural skin hue.
    const origLuma = Math.max(1, 0.2126 * r + 0.7152 * g + 0.0722 * b);
    const gradedLuma = 0.2126 * nr + 0.7152 * ng + 0.0722 * nb;
    const lumaScale = gradedLuma / origLuma;
    const natR = r * lumaScale;
    const natG = g * lumaScale;
    const natB = b * lumaScale;

    data[i] = clampByte(nr + (natR - nr) * w);
    data[i + 1] = clampByte(ng + (natG - ng) * w);
    data[i + 2] = clampByte(nb + (natB - nb) * w);
  }
}

export function applyClipLookToCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  look: ClipLook | undefined | null,
): boolean {
  if (!look || look.strength <= 0 || isNeutral(look.detail)) return false;
  const matrix = gradeMatrix(look.detail, look.strength);
  const imageData = ctx.getImageData(0, 0, width, height);
  applyGradeMatrixToImageData(imageData.data, matrix, look.skinProtect ?? 0.75);
  ctx.putImageData(imageData, 0, 0);
  return true;
}
