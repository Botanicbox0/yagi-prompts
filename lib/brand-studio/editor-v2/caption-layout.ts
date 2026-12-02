/**
 * Shared pure caption layout, SOTA safe zones, script-to-speech alignment, and Canvas export
 * renderer (`자막` workspace + `export-film.ts` parity with `preview.tsx`).
 *
 * Adheres strictly to TWINGS-SOTA-BRIDGE.md:
 * - Reels safe zone: x in [130, 950], y >= 250 (13%), y <= 1440 (25% bottom) on 1080x1920
 * - Shorts / TikTok right action rail: x <= 808 (right 25%) in lower/mid frame
 * - Zero `strokeText` on translucent fonts; solid crisp contrast fills
 */
import type { CaptionSize, ComposeCaption } from '@/lib/brand-studio/compose/timeline';
import type { FrameCaption } from './frames';
import type { CaptionSettings, SafeArea, SpeechRegion } from './model';

export interface SafeZoneMarginsPct {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export const SOTA_SAFE_ZONES: Readonly<Record<Exclude<SafeArea, 'none'>, SafeZoneMarginsPct>> = {
  reels: { top: 13, bottom: 25, left: 12, right: 12 },
  shorts: { top: 13, bottom: 25, left: 12, right: 25 },
  tiktok: { top: 13, bottom: 25, left: 12, right: 25 },
};

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Splits pasted script into concise caption lines (max ~26 chars or punctuation/line breaks). */
export function splitScriptLines(rawScript: string, maxChars = 26): string[] {
  const paragraphs = rawScript
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  const out: string[] = [];
  for (const para of paragraphs) {
    const sentences = para
      .split(/(?<=[.!?。])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const sentence of sentences) {
      if (sentence.length <= maxChars) {
        out.push(sentence);
        continue;
      }
      const words = sentence.split(/\s+/);
      let cur = '';
      for (const word of words) {
        const next = cur ? `${cur} ${word}` : word;
        if (next.length > maxChars && cur) {
          out.push(cur);
          cur = word;
        } else {
          cur = next;
        }
      }
      if (cur) out.push(cur);
    }
  }
  return out.slice(0, 120);
}

/** Aligns script lines proportionally onto detected speech regions (or film span if silent), on integer frames. */
export function alignScriptToSpeech(
  rawScript: string,
  regions: readonly SpeechRegion[],
  totalFrames: number,
  fps: number,
  options: { position?: FrameCaption['position']; size?: CaptionSize } = {},
): Array<Omit<FrameCaption, 'id'>> {
  const lines = splitScriptLines(rawScript);
  if (lines.length === 0 || totalFrames <= 0 || fps <= 0) return [];
  const position = options.position ?? 'bottom';
  const size = options.size ?? 'md';
  const totalSec = totalFrames / fps;

  const validRegions = regions
    .map((r): [number, number] => {
      const { startSec, endSec } = r;
      return [clamp(startSec, 0, totalSec), clamp(endSec, 0, totalSec)];
    })
    .filter(([s, e]) => e - s >= 0.25)
    .sort((a, b) => a[0] - b[0]);

  const windows: Array<{ start: number; end: number }> =
    validRegions.length > 0
      ? validRegions.map(([s, e]) => ({
          start: clamp(Math.round(s * fps), 0, Math.max(0, totalFrames - 1)),
          end: clamp(Math.round(e * fps), 1, totalFrames),
        }))
      : [{ start: 0, end: totalFrames }];

  const totalWindowFrames = windows.reduce((acc, w) => acc + Math.max(1, w.end - w.start), 0);
  const totalChars = Math.max(1, lines.reduce((acc, l) => acc + Math.max(4, l.length), 0));

  const result: Array<Omit<FrameCaption, 'id'>> = [];
  let charCursor = 0;

  const frameAtProgress = (ratio: number): number => {
    const targetSpan = clamp(ratio, 0, 1) * totalWindowFrames;
    let walked = 0;
    for (const w of windows) {
      const span = Math.max(1, w.end - w.start);
      if (walked + span >= targetSpan) {
        return clamp(Math.round(w.start + (targetSpan - walked)), 0, totalFrames);
      }
      walked += span;
    }
    return totalFrames;
  };

  for (const text of lines) {
    const weight = Math.max(4, text.length);
    const start = clamp(frameAtProgress(charCursor / totalChars), 0, Math.max(0, totalFrames - 1));
    charCursor += weight;
    const rawEnd = frameAtProgress(charCursor / totalChars);
    const end = clamp(Math.max(start + Math.max(1, Math.round(fps * 0.4)), rawEnd), start + 1, totalFrames);
    result.push({ text, start, end, position, size });
  }
  return result;
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return [text.trim()];
  const lines: string[] = [];
  let current = words[0]!;
  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i]!;
    }
  }
  lines.push(current);
  return lines.slice(0, 3);
}

/** Computes bottom inset percentage in portrait frames so lifted captions sit clear of platform UI. */
export function captionBottomPercent(settings: Pick<CaptionSettings, 'safeArea' | 'lift'>, isVertical: boolean): number {
  if (isVertical && settings.lift && settings.safeArea !== 'none') {
    return SOTA_SAFE_ZONES[settings.safeArea].bottom + 2;
  }
  return 6;
}

/**
 * Draws captions onto export canvas matching `preview.tsx` styles (`clean`, `box`, `bold`, `brand`),
 * honoring SOTA safe-zone horizontal margins and lift toggle.
 */
export function drawStyledCaptions(
  ctx: CanvasRenderingContext2D,
  captions: readonly ComposeCaption[],
  settings: CaptionSettings,
  width: number,
  height: number,
): void {
  if (captions.length === 0) return;
  const isVertical = height > width;
  const zone = isVertical && settings.safeArea !== 'none' ? SOTA_SAFE_ZONES[settings.safeArea] : null;
  const leftInset = zone ? width * (zone.left / 100) : width * 0.08;
  const rightInset = zone ? width * (zone.right / 100) : width * 0.08;
  const safeWidth = Math.max(120, width - leftInset - rightInset);
  const centerX = leftInset + safeWidth / 2;

  const sizeSetting = settings.size;
  for (const caption of captions) {
    const effSize = sizeSetting ?? caption.size;
    const baseRatio = isVertical ? 0.031 : 0.046;
    const sizeScale = effSize === 'lg' ? 1.2 : effSize === 'sm' ? 0.8 : 1;
    const styleScale = settings.styleId === 'bold' ? 1.18 : 1;
    const fontPx = Math.max(14, Math.round(height * baseRatio * sizeScale * styleScale));
    const weight = settings.styleId === 'bold' ? 800 : settings.styleId === 'brand' ? 700 : 600;

    ctx.save();
    ctx.font = `${weight} ${fontPx}px "Pretendard Variable", Pretendard, -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const maxTextWidth = Math.max(100, safeWidth - fontPx * 1.4);
    const lines = wrapLines(ctx, caption.text, maxTextWidth);
    const lineHeight = Math.round(fontPx * 1.3);
    let widest = 0;
    for (const line of lines) widest = Math.max(widest, ctx.measureText(line).width);

    const padX = settings.styleId === 'brand' ? Math.round(fontPx * 0.85) : Math.round(fontPx * 0.7);
    const padY = Math.round(fontPx * 0.34);
    const boxW = Math.min(safeWidth, widest + padX * 2);
    const boxH = lines.length * lineHeight + padY * 2;
    const boxX = centerX - boxW / 2;

    const topPct = zone ? Math.max(8, zone.top + 1) : 8;
    const bottomPct = captionBottomPercent(settings, isVertical);
    const boxY =
      caption.position === 'top'
        ? Math.round(height * (topPct / 100))
        : caption.position === 'center'
          ? Math.round((height - boxH) / 2)
          : Math.round(height - boxH - height * (bottomPct / 100));

    if (settings.styleId === 'box') {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.74)';
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxW, boxH, Math.round(fontPx * 0.35));
      ctx.fill();
    } else if (settings.styleId === 'brand') {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxW, boxH, Math.min(boxH / 2, 999));
      ctx.fill();
    }

    if (settings.styleId === 'clean' || settings.styleId === 'bold') {
      // Soft contrast shadow instead of harsh strokeText on anti-aliased edges (TWINGS-SOTA-BRIDGE).
      ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
      ctx.shadowBlur = settings.styleId === 'bold' ? Math.round(fontPx * 0.36) : Math.round(fontPx * 0.25);
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.max(1, Math.round(fontPx * 0.06));
      ctx.fillStyle = '#FFFFFF';
    } else if (settings.styleId === 'brand') {
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#09090B';
    } else {
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#FFFFFF';
    }

    lines.forEach((line, idx) => {
      const y = boxY + padY + lineHeight * idx + lineHeight / 2;
      ctx.fillText(line, centerX, y);
    });
    ctx.restore();
  }
}
