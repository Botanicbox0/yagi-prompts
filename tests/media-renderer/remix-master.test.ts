import { describe, expect, it } from 'vitest';
// @ts-expect-error ESM service module without declaration file
import { buildRemixMasterFfmpegArgs, planPerShotRetimeSegments } from '../../services/media-renderer/render-ffmpeg.mjs';

describe('TWINGS-Remix cut-sync & audio mastering (media-renderer)', () => {
  it('aligns -5f..-11f Seedance cut drift back onto exact source cut timestamps', () => {
    // 3-shot source with cuts at 2.00s and 5.00s (total 8.00s), generated drifted -0.35s and -0.42s
    const segments = planPerShotRetimeSegments({
      sourceCuts: [2.0, 5.0],
      generatedCuts: [1.65, 4.58],
      sourceDurationSec: 8.0,
      generatedDurationSec: 7.75,
    });

    expect(segments).toHaveLength(3);
    expect(segments[0]).toMatchObject({ genStart: 0, genEnd: 1.65 });
    expect(segments[0]!.targetDuration).toBeCloseTo(2.0, 2);
    expect(segments[1]).toMatchObject({ genStart: 1.65, genEnd: 4.58 });
    expect(segments[1]!.targetDuration).toBeCloseTo(3.0, 2);
    expect(segments[2]).toMatchObject({ genStart: 4.58, genEnd: 7.75 });
    expect(segments[2]!.targetDuration).toBeCloseTo(3.0, 2);
    for (const seg of segments) {
      expect(seg.ptsScale).toBeGreaterThanOrEqual(0.75);
      expect(seg.ptsScale).toBeLessThanOrEqual(1.35);
    }
  });

  it('clamps extreme ptsScale values safely inside [0.75, 1.35] and falls back for single shots', () => {
    const clamped = planPerShotRetimeSegments({
      sourceCuts: [3.0],
      generatedCuts: [1.0],
      sourceDurationSec: 6.0,
      generatedDurationSec: 4.0,
      matchToleranceSec: 2.5,
    });
    for (const seg of clamped) {
      expect(seg.ptsScale).toBeGreaterThanOrEqual(0.75);
      expect(seg.ptsScale).toBeLessThanOrEqual(1.35);
    }

    const single = planPerShotRetimeSegments({
      sourceCuts: [],
      generatedCuts: [],
      sourceDurationSec: 5.0,
      generatedDurationSec: 5.01,
    });
    expect(single).toEqual([{ genStart: 0, genEnd: 5.01, targetDuration: 5.01, ptsScale: 1 }]);
  });

  it('builds per-shot trim+setpts+concat and 48kHz stereo AAC 256k audio args', () => {
    const args = buildRemixMasterFfmpegArgs({
      generatedPath: '/tmp/gen.mp4',
      sourcePath: '/tmp/src.mp4',
      vocalsPath: '/tmp/vocals.wav',
      noVocalsPath: '/tmp/no_vocals.wav',
      segments: [
        { genStart: 0, genEnd: 1.65, targetDuration: 2.0, ptsScale: 1.2121 },
        { genStart: 1.65, genEnd: 4.0, targetDuration: 2.0, ptsScale: 0.8511 },
      ],
      outputPath: '/tmp/out.mp4',
      targetDurationSec: 4.0,
      audioMode: 'native',
      loudness: 'dialogue_14lufs',
      generatedHasAudio: true,
      sourceHasAudio: true,
    });

    const filterIdx = args.indexOf('-filter_complex');
    expect(filterIdx).toBeGreaterThan(-1);
    const graph = args[filterIdx + 1]!;
    expect(graph).toContain('trim=start=0.0000:end=1.6500,setpts=(PTS-STARTPTS)*1.212100[vs_0]');
    expect(graph).toContain('concat=n=2:v=1:a=0');
    expect(graph).toContain('aresample=48000,aformat=channel_layouts=stereo');
    expect(graph).toContain('I=-14');
    expect(args).toContain('-c:a');
    expect(args).toContain('aac');
    expect(args).toContain('256k');
    expect(args).toContain('48000');
    expect(args).not.toContain('-an');
  });

  it('drops audio with -an when audioMode is silent', () => {
    const args = buildRemixMasterFfmpegArgs({
      generatedPath: '/tmp/gen.mp4',
      segments: [{ genStart: 0, genEnd: 5, targetDuration: 5, ptsScale: 1 }],
      outputPath: '/tmp/out.mp4',
      targetDurationSec: 5,
      audioMode: 'silent',
    });
    expect(args).toContain('-an');
    expect(args).not.toContain('-c:a');
    expect(args).toContain('-c:v');
    expect(args).toContain('copy');
  });

  it('preserves generated [0:a] without source audio in ambient mode when stems are absent and copies identity video', () => {
    const args = buildRemixMasterFfmpegArgs({
      generatedPath: '/tmp/gen.mp4',
      sourcePath: '/tmp/src.mp4',
      segments: [{ genStart: 0, genEnd: 5, targetDuration: 5, ptsScale: 1 }],
      outputPath: '/tmp/out.mp4',
      targetDurationSec: 5,
      audioMode: 'ambient',
      generatedHasAudio: true,
      sourceHasAudio: true,
    });
    expect(args).not.toContain('/tmp/src.mp4');
    const filterIdx = args.indexOf('-filter_complex');
    expect(filterIdx).toBeGreaterThan(-1);
    expect(args[filterIdx + 1]).toContain('[0:a]aresample=48000');
    expect(args).toContain('-c:v');
    expect(args).toContain('copy');
    expect(args).not.toContain('libx264');
  });
});
