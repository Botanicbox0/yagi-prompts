import { describe, expect, it } from 'vitest';
// @ts-expect-error ESM service module without declaration file
import { buildMotionTimelineFfmpegArgs, targetDimensionsForAspect } from '../../services/media-renderer/render-ffmpeg.mjs';

describe('media-renderer FFmpeg timeline builder', () => {
  it('routes BGM directly without anullsrc amix attenuation when all clips are muted', () => {
    const args: string[] = buildMotionTimelineFfmpegArgs({
      clipEntries: [
        { path: '/tmp/clip_0.mp4', trimStartSec: 0, trimEndSec: 8.96, volume: 0, muted: true, hasAudio: false },
        { path: '/tmp/clip_1.mp4', trimStartSec: 0, trimEndSec: 13.48, volume: 0, muted: true, hasAudio: false },
      ],
      bgmPath: '/tmp/bgm.mp3',
      bgmVolume: 1,
      aspect: '16:9',
      outputResolution: '720p',
      fps: 24,
      letterboxBlack: true,
      audioLoudness: 'reels_music_9lufs',
      outputPath: '/tmp/out.mp4',
    });

    expect(targetDimensionsForAspect('16:9', '720p')).toEqual({ width: 1280, height: 720 });
    expect(targetDimensionsForAspect('16:9', '1080p')).toEqual({ width: 1920, height: 1080 });

    const filterIdx = args.indexOf('-filter_complex');
    expect(filterIdx).toBeGreaterThan(-1);
    const filter = args[filterIdx + 1]!;
    expect(filter).toContain('scale=1280:720');
    expect(filter).not.toContain('amix=inputs=2');
    expect(filter).not.toContain('anullsrc');
    expect(filter).toContain('[a_bgm]loudnorm=I=-9.0:TP=-0.8:LRA=7[a_out]');
  });

  it('preserves amix when an unmuted clip has audible dialogue mixed with BGM', () => {
    const args: string[] = buildMotionTimelineFfmpegArgs({
      clipEntries: [
        { path: '/tmp/clip_0.mp4', trimStartSec: 0, trimEndSec: 5, volume: 1, muted: false, hasAudio: true },
      ],
      bgmPath: '/tmp/bgm.mp3',
      bgmVolume: 0.35,
      bgmStartSec: 2,
      aspect: '9:16',
      outputResolution: '1080p',
      fps: 30,
      audioLoudness: 'dialogue_14lufs',
      outputPath: '/tmp/out.mp4',
    });

    expect(args).toContain('-ss');
    expect(args).toContain('2');
    const filter = args[args.indexOf('-filter_complex') + 1]!;
    expect(filter).toContain('scale=1080:1920');
    expect(filter).toContain('amix=inputs=2');
  });
});
