import { describe, expect, it, vi } from 'vitest';
import {
  SOTA_SAFE_ZONES,
  alignScriptToSpeech,
  captionBottomPercent,
  drawStyledCaptions,
  resolveCaptionWords,
  splitScriptLines,
} from '@/lib/brand-studio/editor-v2/caption-layout';

describe('editor-v2 caption layout, SOTA safe zones & canvas parity renderer', () => {
  it('enforces TWINGS-SOTA-BRIDGE safe-zone percentages for Reels, Shorts, and TikTok', () => {
    expect(SOTA_SAFE_ZONES.reels).toEqual({ top: 13, bottom: 25, left: 12, right: 12 });
    expect(SOTA_SAFE_ZONES.shorts).toEqual({ top: 13, bottom: 25, left: 12, right: 25 });
    expect(SOTA_SAFE_ZONES.tiktok).toEqual({ top: 13, bottom: 25, left: 12, right: 25 });
    expect(captionBottomPercent({ safeArea: 'reels', lift: true }, true)).toBe(27);
    expect(captionBottomPercent({ safeArea: 'reels', lift: false }, true)).toBe(6);
    expect(captionBottomPercent({ safeArea: 'reels', lift: true }, false)).toBe(6);
  });

  it('splits pasted script cleanly on newlines, punctuation, and character budget', () => {
    const lines = splitScriptLines('첫 번째 문장입니다. 두 번째 문장도 있어요!\n세 번째 줄은 아주 긴 한국어 문장을 여러 단어로 자연스럽게 나누는 테스트입니다');
    expect(lines.length).toBeGreaterThanOrEqual(4);
    expect(lines[0]).toBe('첫 번째 문장입니다.');
    expect(lines[1]).toBe('두 번째 문장도 있어요!');
    for (const line of lines.slice(2)) {
      expect(line.length).toBeLessThanOrEqual(26);
    }
  });

  it('aligns script lines onto speech regions in strictly increasing whole frames', () => {
    const script = '지금 바로 시작해보세요\n부드럽게 스며드는 촉감';
    const aligned = alignScriptToSpeech(
      script,
      [
        { startSec: 0.5, endSec: 2.0 },
        { startSec: 3.0, endSec: 5.0 },
      ],
      180,
      30,
      { position: 'bottom', size: 'lg' },
    );
    expect(aligned).toHaveLength(2);
    expect(aligned[0]!.start).toBeGreaterThanOrEqual(15);
    expect(aligned[0]!.end).toBeGreaterThan(aligned[0]!.start);
    expect(aligned[1]!.end).toBeLessThanOrEqual(180);
    expect(aligned[0]!.size).toBe('lg');

    const fallback = alignScriptToSpeech('무음 구간 자막', [], 120, 24);
    expect(fallback).toEqual([{ text: '무음 구간 자막', start: 0, end: 120, position: 'bottom', size: 'md' }]);
  });

  it('draws styled captions onto Canvas with crisp contrast fills and zero strokeText calls', () => {
    const strokeText = vi.fn();
    const fillText = vi.fn();
    const roundRect = vi.fn();
    const fakeCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      fill: vi.fn(),
      roundRect,
      fillText,
      strokeText,
      measureText: (t: string) => ({ width: t.length * 16 }),
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      fillStyle: '',
      shadowColor: '',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
    } as unknown as CanvasRenderingContext2D;

    const cap = { id: 'c1', text: '오늘의 브랜드 무드', startSec: 0, endSec: 2, position: 'bottom' as const, size: 'md' as const };
    drawStyledCaptions(fakeCtx, [cap], { styleId: 'clean', safeArea: 'reels', lift: true, output: 'burn', size: 'md' }, 1080, 1920);
    expect(strokeText).not.toHaveBeenCalled();
    expect(fillText).toHaveBeenCalledTimes(1);
    expect(fakeCtx.shadowColor).toBe('rgba(0, 0, 0, 0.88)');

    roundRect.mockClear();
    drawStyledCaptions(fakeCtx, [cap], { styleId: 'brand', safeArea: 'shorts', lift: true, output: 'burn', size: 'lg' }, 1080, 1920);
    expect(strokeText).not.toHaveBeenCalled();
    expect(roundRect).toHaveBeenCalledTimes(1);
    expect(fakeCtx.fillStyle).toBe('#09090B');
  });

  it('resolves explicit STT word timings & proportional fallback, and paints kinetic #3875C5 active pills', () => {
    const withWords = {
      text: '글로벌 AI 플랫폼',
      startSec: 1.0,
      endSec: 4.0,
      words: [
        { text: '글로벌', startSec: 1.0, endSec: 1.9 },
        { text: 'AI', startSec: 2.0, endSec: 2.8 },
        { text: '플랫폼', startSec: 3.0, endSec: 4.0 },
      ],
    };
    expect(resolveCaptionWords(withWords, 2.3).map((w) => [w.text, w.state])).toEqual([
      ['글로벌', 'spoken'],
      ['AI', 'active'],
      ['플랫폼', 'upcoming'],
    ]);

    const proportional = resolveCaptionWords({ text: '오늘의 브랜드 무드', startSec: 0, endSec: 3.0 }, 2.7);
    expect(proportional).toHaveLength(3);
    expect(proportional.map((w) => w.state)).toEqual(['spoken', 'spoken', 'active']);

    const strokeText = vi.fn();
    const fillText = vi.fn();
    const roundRect = vi.fn();
    const fillStyles: unknown[] = [];
    const fakeCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      fill: vi.fn(function (this: { fillStyle: unknown }) {
        fillStyles.push(this.fillStyle);
      }),
      roundRect,
      fillText,
      strokeText,
      measureText: (t: string) => ({ width: t.length * 16 }),
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      fillStyle: '',
      shadowColor: '',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
    } as unknown as CanvasRenderingContext2D;

    drawStyledCaptions(
      fakeCtx,
      [{ id: 'c-kin', ...withWords, position: 'bottom', size: 'md' }],
      { styleId: 'kinetic', safeArea: 'reels', lift: true, output: 'burn', size: 'md' },
      1080,
      1920,
      2.3,
    );

    expect(strokeText).not.toHaveBeenCalled();
    expect(roundRect).toHaveBeenCalledTimes(4); // 1 outer container + 3 word pills
    expect(fillText).toHaveBeenCalledTimes(3);
    expect(fillStyles).toContain('#3875C5');
    expect(fillStyles).toContain('rgba(56, 117, 197, 0.28)');
    expect(fillStyles).toContain('rgba(255, 255, 255, 0.06)');
  });
});
