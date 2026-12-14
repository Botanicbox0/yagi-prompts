import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  HAPPYWAN_API_PROMPT_MAX_CHARS,
  HAPPYWAN_CAPABILITIES,
  HAPPYWAN_CREDITS_PER_SECOND,
  HAPPYWAN_DEFAULT_RESOLUTION,
  HAPPYWAN_DEFAULT_SECONDS,
  HAPPYWAN_ENDPOINT,
  HAPPYWAN_ENDPOINTS,
  HAPPYWAN_MAX_REFERENCE_AUDIOS,
  HAPPYWAN_MAX_REFERENCE_IMAGES,
  HAPPYWAN_MAX_REFERENCE_VIDEOS,
  HAPPYWAN_MAX_SECONDS,
  HAPPYWAN_MAX_URL_CHARS,
  HAPPYWAN_MIN_SECONDS,
  HAPPYWAN_MODEL_IDS,
  HAPPYWAN_OPENAPI_INPUT_KEYS,
  HAPPYWAN_OUTPUT_FORMATS,
  HAPPYWAN_POLICY_MAX_SECONDS,
  HAPPYWAN_PRIME_ENDPOINT,
  HAPPYWAN_PROMPT_MAX_CHARS,
  HAPPYWAN_PROMPT_MIN_CHARS,
  HAPPYWAN_RATIOS,
  HAPPYWAN_REFERENCE_TASK_TYPES,
  HAPPYWAN_RESOLUTIONS,
  HAPPYWAN_SPECS,
  HAPPYWAN_USD_PER_SECOND,
  HAPPYWAN_WIRE_RESOLUTION,
  HappyWanRequestError,
  estimateHappyWanCredits,
  estimateHappyWanUsd,
  happyWanBillableSeconds,
  happyWanEndpoint,
  happyWanRequest,
  happyWanUsdPerSecond,
  isHappyWanModelId,
  unattachedHappyWanReferences,
} from '@/lib/sunra/happywan';

const IMG = 'https://cdn.example.com/assets/face.png?v=1';
const IMG2 = 'https://cdn.example.com/assets/look.png?v=2';
const VID = 'https://cdn.example.com/assets/motion.mp4?v=1';
const AUD = 'https://cdn.example.com/assets/audio.mp3?v=1';

describe('HappyWan & HappyWan Prime contracts and purity', () => {
  it('stays a pure client/server-safe module with no Node, env, fetch, or DB imports', () => {
    const source = readFileSync(resolve(process.cwd(), 'lib/sunra/happywan.ts'), 'utf8');
    expect(source).not.toMatch(/from\s+['"]node:/);
    expect(source).not.toMatch(/\bprocess\.env\b/);
    expect(source).not.toMatch(/\bfetch\s*\(/);
    expect(source).not.toMatch(/from\s+['"]@\/lib\/(?:db|supabase|brand-studio)/);
  });

  it('exposes verified endpoints, capabilities, aspect ratios, wire enums, and limits', () => {
    expect(HAPPYWAN_MODEL_IDS).toEqual(['happywan', 'happywan-prime']);
    expect(HAPPYWAN_ENDPOINT).toBe('alibaba/happywan/generate');
    expect(HAPPYWAN_PRIME_ENDPOINT).toBe('alibaba/happywan-prime/generate');
    expect(HAPPYWAN_ENDPOINTS).toEqual({
      happywan: 'alibaba/happywan/generate',
      'happywan-prime': 'alibaba/happywan-prime/generate',
    });
    expect(isHappyWanModelId('happywan')).toBe(true);
    expect(isHappyWanModelId('happywan-prime')).toBe(true);
    expect(isHappyWanModelId('seedance-2.5')).toBe(false);
    expect(happyWanEndpoint()).toBe('alibaba/happywan/generate');
    expect(happyWanEndpoint('happywan-prime')).toBe('alibaba/happywan-prime/generate');
    expect(() => happyWanEndpoint('seedance-2.5' as never)).toThrow(HappyWanRequestError);

    expect(HAPPYWAN_CAPABILITIES).toEqual([
      'reference-images',
      'audio-generation',
      'image-to-video',
      'end-frame',
      'extend-video',
    ]);
    expect(HAPPYWAN_RATIOS).toEqual(['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16']);
    expect(HAPPYWAN_RESOLUTIONS).toEqual(['480p', '720p', '1080p']);
    expect(HAPPYWAN_DEFAULT_RESOLUTION).toBe('720p');
    expect(HAPPYWAN_WIRE_RESOLUTION).toEqual({
      '480p': '480P',
      '720p': '720P',
      '1080p': '1080P',
    });
    expect(HAPPYWAN_REFERENCE_TASK_TYPES).toEqual(['auto', 'reference', 'edit', 'extend']);
    expect(HAPPYWAN_OUTPUT_FORMATS).toEqual(['mp4', 'mov']);

    expect(HAPPYWAN_PROMPT_MIN_CHARS).toBe(1);
    expect(HAPPYWAN_API_PROMPT_MAX_CHARS).toBe(20_000);
    expect(HAPPYWAN_PROMPT_MAX_CHARS).toBe(15_000);
    expect(HAPPYWAN_MIN_SECONDS).toBe(2);
    expect(HAPPYWAN_MAX_SECONDS).toBe(45);
    expect(HAPPYWAN_POLICY_MAX_SECONDS).toBe(45);
    expect(HAPPYWAN_DEFAULT_SECONDS).toBe(5);
    expect(HAPPYWAN_MAX_REFERENCE_IMAGES).toBe(50);
    expect(HAPPYWAN_MAX_REFERENCE_VIDEOS).toBe(10);
    expect(HAPPYWAN_MAX_REFERENCE_AUDIOS).toBe(10);
    expect(HAPPYWAN_MAX_URL_CHARS).toBe(2083);

    expect(HAPPYWAN_SPECS.happywan.supportsDraftFinalize).toBe(false);
    expect(HAPPYWAN_SPECS['happywan-prime'].supportsDraftFinalize).toBe(false);
    expect(HAPPYWAN_SPECS.happywan.source).toBe('sunra');
  });

  it('prices all 6 (model x resolution) combinations before and after Sunra 5% top-up fee', () => {
    expect(HAPPYWAN_CREDITS_PER_SECOND).toEqual({
      happywan: { '480p': 5, '720p': 10, '1080p': 20 },
      'happywan-prime': { '480p': 7, '720p': 14, '1080p': 28 },
    });
    expect(HAPPYWAN_USD_PER_SECOND).toEqual({
      happywan: { '480p': 0.05, '720p': 0.1, '1080p': 0.2 },
      'happywan-prime': { '480p': 0.07, '720p': 0.14, '1080p': 0.28 },
    });

    for (const model of HAPPYWAN_MODEL_IDS) {
      for (const resolution of HAPPYWAN_RESOLUTIONS) {
        expect(HAPPYWAN_CREDITS_PER_SECOND[model][resolution]).toBe(
          Math.round(HAPPYWAN_USD_PER_SECOND[model][resolution] * 100),
        );
      }
    }

    const expectedRates = [
      ['happywan', '480p', 0.05, 0.0525],
      ['happywan', '720p', 0.1, 0.105],
      ['happywan', '1080p', 0.2, 0.21],
      ['happywan-prime', '480p', 0.07, 0.0735],
      ['happywan-prime', '720p', 0.14, 0.147],
      ['happywan-prime', '1080p', 0.28, 0.294],
    ] as const;

    for (const [model, resolution, base, withFee] of expectedRates) {
      expect(happyWanUsdPerSecond(resolution, model)).toBe(base);
      expect(happyWanUsdPerSecond(resolution, model, { includeTopupFee: true })).toBe(withFee);
      expect(estimateHappyWanUsd({ model, resolution, seconds: 10 })).toBe(Math.round(base * 10 * 10_000) / 10_000);
      expect(
        estimateHappyWanUsd({ model, resolution, seconds: 10, includeTopupFee: true }),
      ).toBe(Math.round(withFee * 10 * 10_000) / 10_000);
    }

    expect(estimateHappyWanCredits({ model: 'happywan', resolution: '480p', seconds: 10 })).toBe(50);
    expect(estimateHappyWanCredits({ model: 'happywan', resolution: '720p', seconds: 10 })).toBe(100);
    expect(estimateHappyWanCredits({ model: 'happywan', resolution: '1080p', seconds: 10 })).toBe(200);
    expect(estimateHappyWanCredits({ model: 'happywan-prime', resolution: '720p', seconds: 10 })).toBe(140);
    expect(estimateHappyWanCredits({ model: 'happywan', resolution: '720p', seconds: 10, includeTopupFee: true })).toBe(105);
    expect(estimateHappyWanCredits({ model: 'happywan', resolution: '720p', seconds: 19.2001 })).toBe(193);

    // Sunra output_video_dur adds attached reference video duration at the selected tier rate
    expect(
      estimateHappyWanUsd({
        model: 'happywan',
        resolution: '720p',
        seconds: 10,
        referenceVideoSeconds: 8,
      }),
    ).toBe(1.8);
    expect(
      estimateHappyWanUsd({
        model: 'happywan-prime',
        resolution: '1080p',
        seconds: 5,
        referenceVideoSeconds: 5,
        includeTopupFee: true,
      }),
    ).toBe(2.94);

    // Edit auto (-1) resolves output duration from measured sourceVideoSeconds or referenceVideoSeconds
    expect(happyWanBillableSeconds({ seconds: -1, sourceVideoSeconds: 9.2 })).toBe(19.2);
    expect(
      estimateHappyWanUsd({
        model: 'happywan',
        resolution: '720p',
        seconds: -1,
        sourceVideoSeconds: 10,
        referenceVideoSeconds: 10,
      }),
    ).toBe(2.0);
    expect(
      estimateHappyWanUsd({
        model: 'happywan',
        resolution: '720p',
        seconds: -1,
        referenceVideoSeconds: 8,
      }),
    ).toBe(1.6);

    // Invalid or unmeasured durations throw instead of silently pricing at $0
    expect(() => estimateHappyWanUsd({ resolution: '720p', seconds: 0 })).toThrow(HappyWanRequestError);
    expect(() => estimateHappyWanUsd({ resolution: '720p', seconds: -3 })).toThrow(HappyWanRequestError);
    expect(() => estimateHappyWanUsd({ resolution: '720p', seconds: Number.NaN })).toThrow(HappyWanRequestError);
    expect(() => estimateHappyWanUsd({ resolution: '720p', seconds: -1 })).toThrow(HappyWanRequestError);
    expect(() =>
      estimateHappyWanUsd({ resolution: '720p', seconds: 5, referenceVideoSeconds: Number.NaN }),
    ).toThrow(HappyWanRequestError);
    expect(() =>
      estimateHappyWanUsd({ resolution: '720p', seconds: 5, referenceVideoSeconds: -4 }),
    ).toThrow(HappyWanRequestError);
    expect(() => happyWanUsdPerSecond('4k' as never)).toThrow(HappyWanRequestError);
  });
});

describe('HappyWan prompt reference checking', () => {
  it('flags missing Image/Video/Audio tokens outside quotes while ignoring quoted text', () => {
    const one = { images: 1, videos: 0, audios: 0 };
    expect(unattachedHappyWanReferences('Image 1 walks through rain.', one)).toEqual([]);
    expect(unattachedHappyWanReferences('@Image1 walks through rain.', one)).toEqual([]);
    expect(unattachedHappyWanReferences('Image 1 meets Image 2.', one)).toEqual(['Image 2']);
    expect(unattachedHappyWanReferences('Image 1 follows Video 1.', one)).toEqual(['Video 1']);
    expect(unattachedHappyWanReferences('Image 1 dances to Audio 1.', one)).toEqual(['Audio 1']);
    expect(unattachedHappyWanReferences('Image 0 stands still.', one)).toEqual(['Image 0']);
    expect(unattachedHappyWanReferences('Image 1 holds a poster reading "Image 9".', one)).toEqual([]);
  });
});

describe('HappyWan pure request builder', () => {
  it('builds a minimal text-to-video body using only OpenAPI allowlisted keys', () => {
    const built = happyWanRequest({
      prompt: 'Rain on a Seoul street at dusk',
    });
    expect(built).toEqual({
      endpoint: 'alibaba/happywan/generate',
      body: {
        prompt: 'Rain on a Seoul street at dusk',
        resolution: '720P',
        duration: 5,
        audio: true,
        output_format: 'mp4',
        return_last_frame: false,
      },
    });
    for (const key of Object.keys(built.body)) {
      expect(HAPPYWAN_OPENAPI_INPUT_KEYS).toContain(key);
    }
  });

  it('builds frame-mode (first/last frame) and reference-mode bodies cleanly', () => {
    const frames = happyWanRequest({
      model: 'happywan-prime',
      prompt: 'Animate smoothly to ending pose',
      resolution: '480p',
      ratio: '16:9',
      seconds: 6,
      audio: false,
      firstFrameUrl: IMG,
      lastFrameUrl: IMG2,
      outputFormat: 'mov',
      returnLastFrame: true,
      watermark: false,
    });
    expect(frames).toEqual({
      endpoint: 'alibaba/happywan-prime/generate',
      body: {
        prompt: 'Animate smoothly to ending pose',
        resolution: '480P',
        duration: 6,
        audio: false,
        output_format: 'mov',
        return_last_frame: true,
        ratio: '16:9',
        first_frame_url: IMG,
        last_frame_url: IMG2,
        watermark: false,
      },
    });
    for (const key of Object.keys(frames.body)) {
      expect(HAPPYWAN_OPENAPI_INPUT_KEYS).toContain(key);
    }

    const refs = happyWanRequest({
      prompt: '@Image1 walks matching @Video1 over Audio 1',
      resolution: '1080p',
      ratio: 'adaptive',
      seconds: 10,
      referenceImages: [IMG],
      referenceVideos: [VID],
      referenceAudios: [AUD],
      referenceTaskType: 'reference',
    });
    expect(refs).toEqual({
      endpoint: 'alibaba/happywan/generate',
      body: {
        prompt: '@Image1 walks matching @Video1 over Audio 1',
        resolution: '1080P',
        duration: 10,
        audio: true,
        output_format: 'mp4',
        return_last_frame: false,
        ratio: 'adaptive',
        reference_image_urls: [IMG],
        reference_video_urls: [VID],
        reference_audio_urls: [AUD],
        reference_task_type: 'reference',
      },
    });
    for (const key of Object.keys(refs.body)) {
      expect(HAPPYWAN_OPENAPI_INPUT_KEYS).toContain(key);
    }
  });

  it('handles edit mode (requiring measured sourceVideoSeconds under policy cap) and extend mode', () => {
    const editAuto = happyWanRequest({
      prompt: 'Swap jacket color to silver in Video 1',
      referenceVideos: [VID],
      referenceTaskType: 'edit',
      sourceVideoSeconds: 10,
    });
    expect(editAuto.body).toMatchObject({
      duration: -1,
      reference_task_type: 'edit',
      reference_video_urls: [VID],
    });
    for (const key of Object.keys(editAuto.body)) {
      expect(HAPPYWAN_OPENAPI_INPUT_KEYS).toContain(key);
    }

    // Rejects unmeasured or over-cap edit auto-duration
    expect(() =>
      happyWanRequest({
        prompt: 'Edit without measured sourceVideoSeconds',
        referenceVideos: [VID],
        referenceTaskType: 'edit',
      }),
    ).toThrow(/sourceVideoSeconds/);
    expect(() =>
      happyWanRequest({
        prompt: 'Edit 20s video under explicit 15s maxSeconds override',
        referenceVideos: [VID],
        referenceTaskType: 'edit',
        sourceVideoSeconds: 20,
        maxSeconds: 15,
      }),
    ).toThrow(HappyWanRequestError);
    expect(
      happyWanRequest({
        prompt: 'Edit 20s video under default 45s native policy cap',
        referenceVideos: [VID],
        referenceTaskType: 'edit',
        sourceVideoSeconds: 20,
      }).body.duration,
    ).toBe(-1);

    const editTimed = happyWanRequest({
      prompt: 'Edit scene',
      referenceVideos: [VID],
      referenceTaskType: 'edit',
      seconds: 8,
    });
    expect(editTimed.body.duration).toBe(8);

    const extendOk = happyWanRequest({
      prompt: 'Continue camera push',
      referenceVideos: [VID],
      referenceTaskType: 'extend',
      seconds: 12,
    });
    expect(extendOk.body).toMatchObject({
      duration: 12,
      reference_task_type: 'extend',
    });
    for (const key of Object.keys(extendOk.body)) {
      expect(HAPPYWAN_OPENAPI_INPUT_KEYS).toContain(key);
    }
    expect(() =>
      happyWanRequest({
        prompt: 'Extend with bad sourceVideoSeconds',
        referenceVideos: [VID],
        referenceTaskType: 'extend',
        seconds: 6,
        sourceVideoSeconds: Number.NaN,
      }),
    ).toThrow(HappyWanRequestError);

    expect(() =>
      happyWanRequest({
        prompt: 'Extend',
        referenceVideos: [VID],
        referenceTaskType: 'extend',
        seconds: -1,
      }),
    ).toThrow(HappyWanRequestError);

    expect(() =>
      happyWanRequest({
        prompt: 'Edit without video',
        referenceImages: [IMG],
        referenceTaskType: 'edit',
        sourceVideoSeconds: 5,
      }),
    ).toThrow(HappyWanRequestError);
  });

  it('enforces mode separation, caps, TWINGS 15,000-char prompt limit, policy maxSeconds, runtime option guards, and URL checks', () => {
    expect(() =>
      happyWanRequest({
        prompt: 'Mix frames and refs',
        firstFrameUrl: IMG,
        referenceImages: [IMG2],
      }),
    ).toThrow(/cannot mix frame inputs/);

    expect(() =>
      happyWanRequest({
        prompt: 'Ref mode with 0 refs',
        referenceTaskType: 'reference',
      }),
    ).toThrow(HappyWanRequestError);

    // Default native policy cap is 45s; maxSeconds can optionally clamp lower (e.g. 15s)
    expect(happyWanRequest({ prompt: 'a', seconds: 15 }).body.duration).toBe(15);
    expect(happyWanRequest({ prompt: 'a', seconds: 22 }).body.duration).toBe(22);
    expect(happyWanRequest({ prompt: 'a', seconds: 45 }).body.duration).toBe(45);
    expect(() => happyWanRequest({ prompt: 'a', seconds: 16, maxSeconds: 15 })).toThrow(HappyWanRequestError);
    expect(() => happyWanRequest({ prompt: 'a', seconds: 46 })).toThrow(HappyWanRequestError);
    expect(() => happyWanRequest({ prompt: 'a', seconds: 10, maxSeconds: 10.5 })).toThrow(HappyWanRequestError);
    expect(() => happyWanRequest({ prompt: 'a', seconds: 1 })).toThrow(HappyWanRequestError);

    // Invalid runtime enum values throw explicitly
    expect(() => happyWanRequest({ prompt: 'a', model: 'bad' as never })).toThrow(HappyWanRequestError);
    expect(() => happyWanRequest({ prompt: 'a', resolution: '4k' as never })).toThrow(HappyWanRequestError);
    expect(() => happyWanRequest({ prompt: 'a', ratio: '2:3' as never })).toThrow(HappyWanRequestError);
    expect(() => happyWanRequest({ prompt: 'a', audio: 'yes' as never })).toThrow(HappyWanRequestError);
    expect(() => happyWanRequest({ prompt: 'a', outputFormat: 'webm' as never })).toThrow(HappyWanRequestError);
    expect(() => happyWanRequest({ prompt: 'a', returnLastFrame: 'true' as never })).toThrow(HappyWanRequestError);
    expect(() => happyWanRequest({ prompt: 'a', watermark: 1 as never })).toThrow(HappyWanRequestError);
    expect(() => happyWanRequest({ prompt: 'a', referenceTaskType: 'bogus' as never })).toThrow(HappyWanRequestError);

    // TWINGS 15,000-char prompt limit & empty prompt
    expect(happyWanRequest({ prompt: 'x'.repeat(15_000) }).body.prompt).toHaveLength(15_000);
    expect(() => happyWanRequest({ prompt: 'x'.repeat(15_001) })).toThrow(/15000/);
    expect(() => happyWanRequest({ prompt: '   ' })).toThrow(HappyWanRequestError);

    // Unresolved {{...}} tokens & unattached references
    expect(() => happyWanRequest({ prompt: '{{selfie}} walks' })).toThrow(/unresolved tokens/);
    expect(() =>
      happyWanRequest({
        prompt: 'Image 2 walks',
        referenceImages: [IMG],
      }),
    ).toThrow(/Image 2/);

    // Reference array caps (50 images / 10 videos / 10 audios)
    expect(
      happyWanRequest({
        prompt: 'Many images',
        referenceImages: Array.from({ length: 50 }, (_, i) => `${IMG}&i=${i}`),
      }).body.reference_image_urls,
    ).toHaveLength(50);
    expect(() =>
      happyWanRequest({
        prompt: 'Too many images',
        referenceImages: Array.from({ length: 51 }, (_, i) => `${IMG}&i=${i}`),
      }),
    ).toThrow(HappyWanRequestError);
    expect(() =>
      happyWanRequest({
        prompt: 'Too many videos',
        referenceVideos: Array.from({ length: 11 }, (_, i) => `${VID}&v=${i}`),
      }),
    ).toThrow(HappyWanRequestError);
    expect(() =>
      happyWanRequest({
        prompt: 'Too many audios',
        referenceAudios: Array.from({ length: 11 }, (_, i) => `${AUD}&a=${i}`),
      }),
    ).toThrow(HappyWanRequestError);

    expect(() =>
      happyWanRequest({
        prompt: 'Non-array refs',
        referenceImages: 'https://cdn.example.com/a.png' as never,
      }),
    ).toThrow(HappyWanRequestError);

    // Bad URLs, internal/outer whitespace URLs & overlong URLs (> 2083 chars)
    const longUrl = `https://cdn.example.com/${'a'.repeat(2080)}.png`;
    expect(() => happyWanRequest({ prompt: 'Long', firstFrameUrl: longUrl })).toThrow(HappyWanRequestError);
    for (const badUrl of [
      '',
      ` ${IMG}`,
      `${IMG} `,
      'https://cdn.example.com/assets/\tface.png',
      'https://cdn.example.com/assets/\nface.png',
      'http://cdn.example.com/a.png',
      'https://127.0.0.1/a.png',
      'https://localhost/a.png',
      'data:image/png;base64,AAA',
    ]) {
      expect(() => happyWanRequest({ prompt: 'Bad frame', firstFrameUrl: badUrl })).toThrow(HappyWanRequestError);
      expect(() => happyWanRequest({ prompt: 'Bad ref', referenceImages: [badUrl] })).toThrow(HappyWanRequestError);
    }
  });
});
