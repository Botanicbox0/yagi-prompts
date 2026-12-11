/**
 * Pure & browser-canvas helpers for Nano Banana 3 Object Studio inside LayerEditor:
 *   - Trim full-canvas decomposed/extracted RGBA PNGs down to tight alpha bounding boxes
 *   - Convert drawn masks or selected ImageLayer silhouettes into lossless binary PNG masks (#FFFFFF edit / #000000 keep)
 *   - Estimate credit cost & nearest supported aspect ratio
 *
 * Client-safe (no env, no db, no server imports).
 */
import type { StudioObjectOp } from "@/lib/brand-studio/contracts";
import { creditsOf } from "@/lib/brand-studio/credits";
import { objectOpKrw } from "@/lib/brand-studio/usage-rate";
import { MIN_SIDE, type Box, type ImageLayer } from "./model";

export interface OffscreenCanvasLike {
  width: number;
  height: number;
  getContext(id: "2d"): CanvasRenderingContext2D | null;
  toBlob(callback: (blob: Blob | null) => void, type?: string): void;
  toDataURL?(type?: string): string;
}

export type CanvasFactory = (width: number, height: number) => OffscreenCanvasLike;

const GEMINI_ASPECTS = ["1:1", "4:5", "3:4", "2:3", "9:16", "5:4", "4:3", "3:2", "16:9", "21:9"] as const;

export function nearestGeminiAspect(width: number, height: number): (typeof GEMINI_ASPECTS)[number] {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const wanted = safeW / safeH;
  let best: (typeof GEMINI_ASPECTS)[number] = "1:1";
  let bestDiff = Infinity;
  for (const label of GEMINI_ASPECTS) {
    const [a, b] = label.split(":").map(Number);
    const diff = Math.abs(Math.log(wanted / (a! / b!)));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = label;
    }
  }
  return best;
}

export function objectOpCredits(input: { op: StudioObjectOp; resolution?: "1K" | "2K"; count?: number }): number {
  return creditsOf(objectOpKrw(input));
}

export function objectLayerName(
  op: StudioObjectOp,
  index: number,
  names: { plate: string; object: string; maskEdit: string; relight: string },
  customLabels?: readonly string[],
): string {
  if (op === "masked_edit") return names.maskEdit;
  if (op === "relight") return names.relight;
  if (op === "decompose") {
    if (index === 0) return customLabels?.[0]?.trim() || names.plate;
    const custom = customLabels?.[index]?.trim();
    return custom || `${names.object} ${index}`;
  }
  const custom = customLabels?.[index]?.trim();
  return custom || `${names.object} ${index + 1}`;
}

export function parseCsvLabels(raw: string, maxItems: number): string[] {
  return raw
    .split(/[,，\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, maxItems);
}

/**
 * Scan RGBA buffer for non-transparent pixels (`alpha > threshold`) and return `{ left, top, right, bottom }`
 * padded by `pad` pixels clamped inside `[0..width, 0..height]`, or null if completely empty.
 */
export function findOpaqueBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options: { alphaThreshold?: number; pad?: number } = {},
): { left: number; top: number; right: number; bottom: number } | null {
  const threshold = options.alphaThreshold ?? 8;
  const pad = options.pad ?? 4;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    const rowOff = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (data[rowOff + x * 4 + 3]! > threshold) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;
  return {
    left: Math.max(0, minX - pad),
    top: Math.max(0, minY - pad),
    right: Math.min(width, maxX + 1 + pad),
    bottom: Math.min(height, maxY + 1 + pad),
  };
}

function canvasToBlob(canvas: OffscreenCanvasLike): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/png"));
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(reader.error ?? new Error("file read failed"));
    reader.readAsDataURL(blob);
  });
}

/**
 * Crops a full-canvas RGBA image layer down to the tight non-transparent object bounding box inside
 * `targetRect` (`baseRect(doc)`), returning a transparent PNG URL + world-space `box` at its original place.
 */
export async function trimTransparentLayer(
  img: CanvasImageSource,
  targetRect: Box,
  createCanvas: CanvasFactory,
): Promise<{ url: string; box: Box } | null> {
  const fullW = Math.max(MIN_SIDE, Math.round(targetRect.w));
  const fullH = Math.max(MIN_SIDE, Math.round(targetRect.h));
  const scanScale = Math.min(1, 2048 / Math.max(fullW, fullH));
  const scanW = Math.max(MIN_SIDE, Math.round(fullW * scanScale));
  const scanH = Math.max(MIN_SIDE, Math.round(fullH * scanScale));
  const scanCanvas = createCanvas(scanW, scanH);
  const scanCtx = scanCanvas.getContext("2d");
  if (!scanCtx) return null;
  scanCtx.clearRect(0, 0, scanW, scanH);
  scanCtx.drawImage(img, 0, 0, scanW, scanH);
  const pixels = scanCtx.getImageData(0, 0, scanW, scanH);
  const bounds = findOpaqueBounds(pixels.data, scanW, scanH, { alphaThreshold: 8, pad: Math.max(2, Math.round(4 * scanScale)) });
  if (!bounds) return null;

  const invScaleX = fullW / scanW;
  const invScaleY = fullH / scanH;
  const x = Math.max(0, Math.floor(bounds.left * invScaleX));
  const y = Math.max(0, Math.floor(bounds.top * invScaleY));
  const right = Math.min(fullW, Math.ceil(bounds.right * invScaleX));
  const bottom = Math.min(fullH, Math.ceil(bounds.bottom * invScaleY));
  const w = Math.max(MIN_SIDE, right - x);
  const h = Math.max(MIN_SIDE, bottom - y);

  // When nearly the full canvas is opaque, no crop shrinkage is needed — still render clean PNG.
  const outCanvas = createCanvas(w, h);
  const outCtx = outCanvas.getContext("2d");
  if (!outCtx) return null;
  outCtx.clearRect(0, 0, w, h);
  outCtx.drawImage(img, -x, -y, fullW, fullH);
  const url = outCanvas.toDataURL ? outCanvas.toDataURL("image/png") : await (async () => {
    const b = await canvasToBlob(outCanvas);
    return b ? blobToDataUrl(b) : "";
  })();
  if (!url) return null;
  return {
    url,
    box: {
      x: targetRect.x + x,
      y: targetRect.y + y,
      w,
      h,
    },
  };
}

/** True when an object mask canvas has at least `minPixels` painted strokes above alpha threshold. */
export function maskHasStrokes(maskCanvas: OffscreenCanvasLike | null | undefined, minPixels = 4): boolean {
  if (!maskCanvas || maskCanvas.width <= 0 || maskCanvas.height <= 0) return false;
  const ctx = maskCanvas.getContext("2d");
  if (!ctx) return false;
  const data = ctx.getImageData(0, 0, maskCanvas.width, maskCanvas.height).data;
  let hits = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i]! > 16) {
      hits += 1;
      if (hits >= minPixels) return true;
    }
  }
  return false;
}

/**
 * Converts a painted mask canvas into a lossless binary PNG Blob matching `width x height`:
 * white `#FFFFFF` = editable area, black `#000000` = preserved background.
 */
export async function renderBinaryMaskBlob(
  maskCanvas: OffscreenCanvasLike,
  width: number,
  height: number,
  createCanvas: CanvasFactory,
): Promise<Blob | null> {
  const outW = Math.max(1, Math.round(width));
  const outH = Math.max(1, Math.round(height));
  const outCanvas = createCanvas(outW, outH);
  const ctx = outCanvas.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, outW, outH);
  ctx.drawImage(maskCanvas as unknown as CanvasImageSource, 0, 0, outW, outH);
  const imgData = ctx.getImageData(0, 0, outW, outH);
  const data = imgData.data;
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    const on = data[i + 3]! > 16;
    const v = on ? 255 : 0;
    if (on) count += 1;
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = 255;
  }
  if (count === 0) return null;
  ctx.putImageData(imgData, 0, 0);
  return canvasToBlob(outCanvas);
}

/**
 * Converts a placed ImageLayer's visible pixels (alpha + optional brush mask, respecting transform)
 * into a binary PNG mask relative to `baseBox`.
 */
export async function renderLayerAlphaToBinaryMaskBlob(
  layer: ImageLayer,
  baseBox: Box,
  loadImage: (url: string) => Promise<CanvasImageSource | null>,
  createCanvas: CanvasFactory,
): Promise<Blob | null> {
  const outW = Math.max(1, Math.round(baseBox.w));
  const outH = Math.max(1, Math.round(baseBox.h));
  const srcImg = await loadImage(layer.src.url);
  if (!srcImg) return null;
  const maskImg = layer.maskDataUrl ? await loadImage(layer.maskDataUrl) : null;

  const work = createCanvas(outW, outH);
  const ctx = work.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, outW, outH);

  let layerSource: CanvasImageSource = srcImg;
  if (maskImg) {
    const mw = Math.max(1, Math.round(layer.w));
    const mh = Math.max(1, Math.round(layer.h));
    const scratch = createCanvas(mw, mh);
    const sctx = scratch.getContext("2d");
    if (sctx) {
      sctx.drawImage(srcImg, 0, 0, mw, mh);
      sctx.globalCompositeOperation = "destination-in";
      sctx.drawImage(maskImg, 0, 0, mw, mh);
      layerSource = scratch as unknown as CanvasImageSource;
    }
  }

  const cx = layer.x - baseBox.x + layer.w / 2;
  const cy = layer.y - baseBox.y + layer.h / 2;
  ctx.save();
  ctx.translate(cx, cy);
  if (layer.rotation) ctx.rotate((layer.rotation * Math.PI) / 180);
  ctx.drawImage(layerSource, -layer.w / 2, -layer.h / 2, layer.w, layer.h);
  ctx.restore();

  return renderBinaryMaskBlob(work, outW, outH, createCanvas);
}
