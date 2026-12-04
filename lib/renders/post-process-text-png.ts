import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ImageResponse } from 'next/og';
import { SERVER_FONT_FILE } from '@/lib/brand-studio/prompt-shield/glyph-source';
import { GLYPH_UNITS_PER_EM } from '@/lib/brand-studio/prompt-shield/glyph-widths';
import { drawableText, glyphAdvance } from '@/lib/brand-studio/prompt-shield/layout';
import type { PostProcessSubtitleStyle } from './post-process-contract';

const FAMILY = 'TwingsPostProcessSans';
let cachedFonts: Array<{ name: string; data: ArrayBuffer; weight: 400; style: 'normal' }> | null = null;

function overlayFonts() {
  if (!cachedFonts) {
    const bytes = readFileSync(path.join(process.cwd(), SERVER_FONT_FILE));
    const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    cachedFonts = [{ name: FAMILY, data, weight: 400, style: 'normal' }];
  }
  return cachedFonts;
}

function measureLinePx(text: string, fontSizePx: number): number {
  let units = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    const adv = glyphAdvance(cp);
    units += adv > 0 ? adv : GLYPH_UNITS_PER_EM * 0.6;
  }
  return (units / GLYPH_UNITS_PER_EM) * fontSizePx;
}

function wrapTextLines(rawText: string, maxInnerWidthPx: number, fontSizePx: number): string[] {
  const safe = drawableText(rawText).trim();
  if (!safe) return [];
  const paragraphs = safe.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const ch of para) {
      const candidate = current + ch;
      if (current.length > 0 && measureLinePx(candidate, fontSizePx) > maxInnerWidthPx) {
        lines.push(current);
        current = ch === ' ' ? '' : ch;
      } else {
        current = candidate;
      }
    }
    if (current.length > 0) lines.push(current);
  }
  return lines.slice(0, 6);
}

export interface SubtitleOverlayPngOptions {
  text: string;
  widthPx: number;
  fontSizePx: number;
  style: PostProcessSubtitleStyle;
  color?: string;
  backgroundColor?: string | null;
}

/**
 * Renders an interpolated Korean/English subtitle or participant-name overlay into a crisp
 * transparent RGBA PNG using the bundled `Pretendard-Regular.otf` server font (no external
 * font network calls, no variable-font `strokeText` artifacts).
 */
export async function renderSubtitleOverlayPng(
  options: SubtitleOverlayPngOptions,
): Promise<{ bytes: Uint8Array; width: number; height: number } | null> {
  const widthPx = Math.max(120, Math.min(1080, Math.round(options.widthPx)));
  const fontSizePx = Math.max(18, Math.min(160, Math.round(options.fontSizePx)));
  const isPill = options.style === 'pill_caption' || Boolean(options.backgroundColor);
  const padX = isPill ? Math.round(fontSizePx * 0.65) : Math.round(fontSizePx * 0.35);
  const padY = isPill ? Math.round(fontSizePx * 0.38) : Math.round(fontSizePx * 0.25);
  const maxInnerW = Math.max(80, widthPx - padX * 2);
  const lines = wrapTextLines(options.text, maxInnerW, fontSizePx);
  if (lines.length === 0) return null;

  const lineHeight = Math.round(fontSizePx * 1.28);
  const heightPx = Math.max(fontSizePx + padY * 2, lines.length * lineHeight + padY * 2);
  const color = options.color ?? '#FFFFFF';
  const pillBg = options.backgroundColor ?? (options.style === 'pill_caption' ? 'rgba(9, 9, 11, 0.78)' : 'transparent');
  const textShadow = isPill ? 'none' : '0 2px 10px rgba(0, 0, 0, 0.85)';
  const letterSpacing = options.style === 'kinetic_bold' ? '-0.025em' : '-0.015em';

  const tree = {
    type: 'div',
    props: {
      style: {
        display: 'flex',
        width: '100%',
        height: '100%',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'transparent',
      },
      children: [
        {
          type: 'div',
          props: {
            style: {
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: `${padY}px ${padX}px`,
              borderRadius: isPill ? `${Math.round(fontSizePx * 0.55)}px` : '0px',
              backgroundColor: pillBg,
              fontFamily: FAMILY,
              fontSize: fontSizePx,
              lineHeight: `${lineHeight}px`,
              letterSpacing,
              color,
              textShadow,
              textAlign: 'center',
            },
            children: lines.map((line) => ({
              type: 'div',
              props: {
                style: {
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  height: `${lineHeight}px`,
                  whiteSpace: 'pre',
                },
                children: line === '' ? ' ' : line,
              },
            })),
          },
        },
      ],
    },
  };

  const response = new ImageResponse(tree as never, {
    width: widthPx,
    height: heightPx,
    fonts: overlayFonts(),
  });
  const bytes = new Uint8Array(await response.arrayBuffer());
  return { bytes, width: widthPx, height: heightPx };
}
