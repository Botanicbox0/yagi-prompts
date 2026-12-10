import { describe, expect, it } from 'vitest';
// @ts-expect-error ESM service module without declaration file
import { buildMotionTimelineFfmpegArgs, buildPostProcessFfmpegArgs, targetDimensionsForAspect } from '../../services/media-renderer/render-ffmpeg.mjs';
// @ts-expect-error ESM service module without declaration file
import { MOTION_PRESET_IDS, buildMotionHtmlDocument, buildMotionPresetDocument } from '../../services/media-renderer/render-motion.mjs';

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

  it('supports official 4:3 dimensions (1440x1080 / 960x720), pure #000000 padding, 25ms foley seam fades, and -14 LUFS loudness for multi-clip no-BGM stitching', () => {
    expect(targetDimensionsForAspect('4:3', '1080p')).toEqual({ width: 1440, height: 1080 });
    expect(targetDimensionsForAspect('4:3', '720p')).toEqual({ width: 960, height: 720 });

    const durations = [4, 5, 5, 5, 5, 5, 6, 6];
    const args: string[] = buildMotionTimelineFfmpegArgs({
      clipEntries: durations.map((dur, i) => ({
        path: `/tmp/clip_${i}.mp4`,
        trimStartSec: 0,
        trimEndSec: dur,
        volume: 1,
        muted: false,
        hasAudio: true,
      })),
      bgmPath: null,
      aspect: '4:3',
      outputResolution: '1080p',
      fps: 24,
      letterboxBlack: true,
      audioLoudness: 'dialogue_14lufs',
      outputPath: '/tmp/london_4x3.mp4',
    });

    const filter = args[args.indexOf('-filter_complex') + 1]!;
    expect(filter).toContain('scale=1440:1080:force_original_aspect_ratio=decrease:flags=lanczos,pad=1440:1080:(ow-iw)/2:(oh-ih)/2:color=#000000,setsar=1');
    expect(filter).toContain('concat=n=8:v=1:a=0[v_concat]');
    expect(filter).toContain('concat=n=8:v=0:a=1[a_clips]');
    expect(filter).toContain('aformat=channel_layouts=stereo,highpass=f=35,volume=1.00,apad,atrim=0:4.000,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.025:curve=hsin,afade=t=out:st=3.975:d=0.025:curve=hsin[ac0]');
    expect(filter).toContain('afade=t=out:st=5.975:d=0.025:curve=hsin[ac7]');
    expect(filter).toContain('[a_clips]loudnorm=I=-14.0:TP=-1.0:LRA=7[a_out]');
    expect(filter).not.toContain('amix=inputs=2');

    // 720p 4:3 produces exact 960x720 with clamped fade on very short clip
    const args720: string[] = buildMotionTimelineFfmpegArgs({
      clipEntries: [
        { path: '/tmp/a.mp4', trimStartSec: 0, trimEndSec: 0.1, volume: 1, muted: false, hasAudio: true },
        { path: '/tmp/b.mp4', trimStartSec: 0, trimEndSec: 2, volume: 1, muted: false, hasAudio: true },
      ],
      bgmPath: null,
      aspect: '4:3',
      outputResolution: '720p',
      fps: 24,
      letterboxBlack: true,
      audioLoudness: 'dialogue_14lufs',
      outputPath: '/tmp/london_720.mp4',
    });
    const filter720 = args720[args720.indexOf('-filter_complex') + 1]!;
    expect(filter720).toContain('scale=960:720:force_original_aspect_ratio=decrease:flags=lanczos,pad=960:720:(ow-iw)/2:(oh-ih)/2:color=#000000,setsar=1');
    expect(filter720).toContain('afade=t=in:st=0:d=0.025:curve=hsin,afade=t=out:st=0.075:d=0.025:curve=hsin[ac0]');
  });

  it('buildMotionPresetDocument renders valid HyperFrames documents for all presets and escapes HTML', () => {
    expect(MOTION_PRESET_IDS).toEqual(['kinetic_captions', 'stat_callout', 'brand_outro']);

    const kineticDoc = buildMotionPresetDocument(
      {
        kind: 'kinetic_captions',
        kicker: 'BRAND <script>',
        lines: [{ startSec: 0.2, endSec: 2.5, text: '첫 문장 <script>alert(1)</script>' }],
      },
      { width: 1080, height: 1920, durationSec: 8 },
    );
    expect(kineticDoc).toContain('data-composition-id="twings-motion"');
    expect(kineticDoc).toContain('data-start="0"');
    expect(kineticDoc).toContain('font-size: 33px');
    expect(kineticDoc).toContain('BRAND &lt;script&gt;');
    expect(kineticDoc).toContain('\\u003cscript>alert(1)\\u003c/script>');

    const statDoc = buildMotionPresetDocument(
      {
        kind: 'stat_callout',
        eyebrow: 'GROWTH',
        headline: 'Campaign impact',
        stats: [{ label: 'Views', value: 200, suffix: '만+' }],
      },
      { width: 1080, height: 1920, durationSec: 6 },
    );
    expect(statDoc).toContain('p2-card');
    expect(statDoc).toContain('endArray');
    expect(statDoc).toContain('[200]');

    const outroDoc = buildMotionPresetDocument(
      {
        kind: 'brand_outro',
        title: 'TWINGS STUDIO',
        subtitle: 'All in one',
      },
      { width: 1080, height: 1920, durationSec: 5 },
    );
    expect(outroDoc).toContain('stroke-dasharray="100 120"');
    expect(outroDoc).toContain('TWINGS STUDIO');
    expect(outroDoc).toContain('All in one');
  });

  it('buildMotionHtmlDocument passes full HTML documents through without wrapping .hf-safe', () => {
    const fullDoc = '<!doctype html><html><body><div id="root">custom</div></body></html>';
    expect(buildMotionHtmlDocument({ html: fullDoc, width: 1080, height: 1920 })).toBe(fullDoc);
  });

  it('buildMotionTimelineFfmpegArgs wires PNG frame-sequence overlays with eof_action=pass', () => {
    const args = buildMotionTimelineFfmpegArgs({
      clipEntries: [],
      overlayEntries: [],
      motionOverlayFramesPattern: '/tmp/frames/frame_%04d.png',
      motionOverlayFps: 30,
      durationSec: 4,
      aspect: '9:16',
      outputResolution: '1080p',
      fps: 30,
      outputPath: '/tmp/out-anim.mp4',
    });

    const rateIdx = args.indexOf('-framerate');
    expect(rateIdx).toBeGreaterThan(-1);
    expect(args[rateIdx + 1]).toBe('30');
    expect(args[rateIdx + 2]).toBe('-i');
    expect(args[rateIdx + 3]).toBe('/tmp/frames/frame_%04d.png');
    const filter = args[args.indexOf('-filter_complex') + 1]!;
    expect(filter).toContain('overlay=0:0:eof_action=pass');
    expect(filter).not.toContain('overlay=0:0:shortest=1');
  });

  it('builds buildPostProcessFfmpegArgs for audio replace, mix, and audio-only without [0:v] bug', () => {
    const replaceArgs: string[] = buildPostProcessFfmpegArgs({
      sourcePath: '/tmp/in.mp4',
      logoPath: null,
      audioPath: '/tmp/bgm.mp3',
      motionOverlayPath: null,
      outputPath: '/tmp/out.mp4',
      spec: {
        version: 1,
        enabled: true,
        renderer: 'ffmpeg',
        letterboxBlack: false,
        audioLoudness: 'reels_music_9lufs',
        logo: null,
        audio: {
          assetId: `ast_${'a'.repeat(32)}`,
          mode: 'replace',
          volume: 0.9,
          originalVolume: 0.25,
          startSec: 3,
          fadeOutSec: 1.2,
        },
        subtitles: [],
        motionTemplateHtml: null,
      },
      width: 1080,
      height: 1920,
      durationSec: 5,
      hasAudio: true,
      subtitleFiles: [],
    });

    expect(replaceArgs).toContain('-ss');
    expect(replaceArgs).toContain('3');
    expect(replaceArgs).toContain('-stream_loop');
    const mapIndices = replaceArgs.flatMap((v, idx) => (v === '-map' ? [replaceArgs[idx + 1]] : []));
    expect(mapIndices).toContain('0:v');
    expect(mapIndices).not.toContain('[0:v]');
    const replaceFilter = replaceArgs[replaceArgs.indexOf('-filter_complex') + 1]!;
    expect(replaceFilter).toContain('[a_ext]');
    expect(replaceFilter).toContain('afade=t=out');
    expect(replaceFilter).toContain('loudnorm=I=-9.0:TP=-0.8:LRA=7');

    const mixArgs: string[] = buildPostProcessFfmpegArgs({
      sourcePath: '/tmp/in.mp4',
      logoPath: null,
      audioPath: '/tmp/bgm.mp3',
      motionOverlayPath: null,
      outputPath: '/tmp/out.mp4',
      spec: {
        version: 1,
        enabled: true,
        renderer: 'ffmpeg',
        letterboxBlack: true,
        audioLoudness: 'keep',
        logo: null,
        audio: {
          assetId: `ast_${'b'.repeat(32)}`,
          mode: 'mix',
          volume: 0.5,
          originalVolume: 0.3,
          startSec: 0,
          fadeOutSec: 0,
        },
        subtitles: [],
        motionTemplateHtml: null,
      },
      width: 1080,
      height: 1920,
      durationSec: 5,
      hasAudio: true,
      subtitleFiles: [],
    });
    const mixFilter = mixArgs[mixArgs.indexOf('-filter_complex') + 1]!;
    expect(mixFilter).toContain('amix=inputs=2');
  });
});
