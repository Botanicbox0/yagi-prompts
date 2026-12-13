import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({
  revalidatePath: () => undefined,
  revalidateTag: () => undefined,
  unstable_cache: <T,>(fn: T) => fn,
}));

import { createMemoryMediaStore } from '@/lib/brand-studio/media-store';
import { probeMp4 } from '@/lib/brand-studio/film-sheet';
import { createFakeStudioProvider } from '@/lib/brand-studio/provider/fake';
import { FAKE_CLIP_MP4_BASE64 } from '@/lib/brand-studio/provider/fake-clip';
import { createFakeTossGateway } from '@/lib/billing/toss-fake';
import {
  analyzeFreestyleVideo,
  clearFreestyleVideoCache,
  hasMp4AudioTrack,
  selectFreestyleVideoTiers,
  sniffFreestyleMime,
} from '@/lib/freestyle/analyze';
import { freestyleAstraConfig, readFilmWithAstra } from '@/lib/freestyle/astra-video';
import {
  confirmCreditPackOrder,
  createCreditPackOrder,
  recordCreditPackConsent,
} from '@/lib/freestyle/pack-payments';
import { promoteSessionToTemplateDraft } from '@/lib/freestyle/promote';
import {
  createFreestyleSession,
  postFreestyleChatTurn,
  pollFreestyleRun,
  startFreestyleGeneration,
  uploadFreestyleAsset,
  wantsFreestyleAudioPrecision,
} from '@/lib/freestyle/runner';
import { openAiConfigFromEnv } from '@/lib/images/openai';
import { premiumEditConfigFromEnv } from '@/lib/premium-editing/provider';
import { viewerOf } from '@/tests/helpers/admin';
import { emptyPromptHarness, type PromptHarness } from '@/tests/helpers/prompts';

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function isoBox(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + body.byteLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, out.byteLength);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  return out;
}

function makeAudioMp4Bytes(opts: { seconds?: number; salt?: number } = {}): Uint8Array {
  const seconds = opts.seconds ?? 4;
  const ftyp = isoBox('ftyp', new TextEncoder().encode('isom\0\0\x02\0isom'));

  const mvhdBody = new Uint8Array(24);
  const mvhdView = new DataView(mvhdBody.buffer);
  mvhdView.setUint32(12, 1000);
  mvhdView.setUint32(16, Math.round(seconds * 1000));
  const mvhd = isoBox('mvhd', mvhdBody);

  const tkhdBody = new Uint8Array(84);
  const tkhdView = new DataView(tkhdBody.buffer);
  tkhdView.setInt32(40, 0x00010000);
  tkhdView.setInt32(56, 0x00010000);
  tkhdView.setUint32(76, 720 * 65536);
  tkhdView.setUint32(80, 1280 * 65536);
  const tkhd = isoBox('tkhd', tkhdBody);

  const hdlr = (handler: 'vide' | 'soun') => {
    const body = new Uint8Array(12);
    for (let i = 0; i < 4; i++) body[8 + i] = handler.charCodeAt(i);
    return isoBox('hdlr', body);
  };

  const videTrak = isoBox('trak', concatBytes(tkhd, isoBox('mdia', hdlr('vide'))));
  const sounTrak = isoBox('trak', isoBox('mdia', hdlr('soun')));
  const moov = isoBox('moov', concatBytes(mvhd, videTrak, sounTrak));
  const mdat = isoBox('mdat', new Uint8Array([0, 0, 0, opts.salt ?? 1]));

  return concatBytes(ftyp, moov, mdat);
}

function makeSilentMp4Bytes(): Uint8Array {
  return new Uint8Array(Buffer.from(FAKE_CLIP_MP4_BASE64, 'base64'));
}

function sampleRawSheet(summaryKo: string, extra: Record<string, unknown> = {}) {
  return {
    seconds: 4,
    aspect: '9:16',
    shots: [
      {
        start: 0,
        end: 1.8,
        framing: 'medium close-up',
        camera: 'slow push in',
        action: 'Subject speaks toward lens',
        transition: 'hard cut on beat drop',
        move: { travel: 'push in slowly', turn: 'none', zoom: 'none' },
      },
      {
        start: 1.8,
        end: 4.0,
        framing: 'wide shot',
        camera: 'locked-off',
        action: 'Subject steps forward into daylight',
        transition: 'end',
        move: { travel: 'none', turn: 'none', zoom: 'none' },
      },
    ],
    look: { lighting: 'soft natural window light', palette: 'charcoal, cream, warm skin', texture: 'clean' },
    audio: { music: true, speech: true, effects: 'bass drop at 1.8s and soft breath' },
    summary: summaryKo,
    subjects: [{ id: 'A', what: 'woman in dark blazer', count: 1 }],
    setting: 'clean daylight studio room',
    ...extra,
  };
}

describe('Freestyle personal OpenAI precedence, ISO-BMFF audio detection, & Astra reader', () => {
  beforeEach(() => {
    clearFreestyleVideoCache();
  });

  it('prefers OPENAI_TWINGS_INDIVIDUAL over OPENAI_API_KEY across personal OpenAI adapters', () => {
    expect(freestyleAstraConfig({})).toBeNull();
    expect(freestyleAstraConfig({ OPENAI_API_KEY: 'sk-old' })).toEqual({
      apiKey: 'sk-old',
      baseOrigin: 'https://api.openai.com',
      model: 'gpt-6.3-astra',
    });
    expect(
      freestyleAstraConfig({
        OPENAI_TWINGS_INDIVIDUAL: 'sk-indiv',
        OPENAI_API_KEY: 'sk-old',
        OPENAI_BASE_URL: 'https://proxy.example/v1/',
      }),
    ).toEqual({
      apiKey: 'sk-indiv',
      baseOrigin: 'https://proxy.example',
      model: 'gpt-6.3-astra',
    });

    expect(
      openAiConfigFromEnv({ OPENAI_TWINGS_INDIVIDUAL: 'sk-indiv', OPENAI_API_KEY: 'sk-old' })?.apiKey,
    ).toBe('sk-indiv');
    expect(
      premiumEditConfigFromEnv({ OPENAI_TWINGS_INDIVIDUAL: 'sk-indiv', OPENAI_API_KEY: 'sk-old' })?.apiKey,
    ).toBe('sk-indiv');
  });

  it('detects audio tracks accurately from ISO-BMFF boxes and stays conservative on non-MP4', () => {
    const silentMp4 = makeSilentMp4Bytes();
    const audioMp4 = makeAudioMp4Bytes({ seconds: 4 });
    expect(sniffFreestyleMime(audioMp4)).toBe('video/mp4');
    expect(probeMp4(audioMp4)).toEqual({ seconds: 4, width: 720, height: 1280 });
    expect(hasMp4AudioTrack(silentMp4)).toBe(false);
    expect(hasMp4AudioTrack(audioMp4)).toBe(true);
    expect(hasMp4AudioTrack(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4]))).toBe(true);
  });

  it('executes OpenAI /v1/files -> /v1/responses video_read -> DELETE cleanup and rejects leaked terms', async () => {
    const calls: Array<{ url: string; method: string; body?: unknown; isForm?: boolean }> = [];
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = String(url);
      const method = init?.method ?? 'GET';
      calls.push({
        url: urlStr,
        method,
        isForm: init?.body instanceof FormData,
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      });
      if (urlStr.endsWith('/v1/files') && method === 'POST') {
        return new Response(JSON.stringify({ id: 'file-astra-001' }), { status: 200 });
      }
      if (urlStr.endsWith('/v1/responses') && method === 'POST') {
        return new Response(
          JSON.stringify({
            status: 'completed',
            output: [
              {
                type: 'message',
                content: [
                  {
                    type: 'output_text',
                    text: JSON.stringify(sampleRawSheet('4초 길이의 2컷 영상이며 1.8초 비트 드롭에 맞춰 장면이 전환돼요.')),
                  },
                ],
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (urlStr.endsWith('/v1/files/file-astra-001') && method === 'DELETE') {
        return new Response(JSON.stringify({ id: 'file-astra-001', deleted: true }), { status: 200 });
      }
      return new Response('unexpected', { status: 404 });
    });

    const sheet = await readFilmWithAstra(
      { bytes: makeAudioMp4Bytes(), mime: 'video/mp4', locale: 'ko', effort: 'high' },
      { fetch: fetchMock as unknown as typeof fetch, env: { OPENAI_TWINGS_INDIVIDUAL: 'sk-indiv' } },
    );
    expect(sheet).not.toBeNull();
    expect(sheet!.seconds).toBe(4);
    expect(sheet!.shots).toHaveLength(2);
    expect(sheet!.summary).toContain('비트 드롭');
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'POST https://api.openai.com/v1/files',
      'POST https://api.openai.com/v1/responses',
      'DELETE https://api.openai.com/v1/files/file-astra-001',
    ]);
    expect(calls[0]!.isForm).toBe(true);
    expect(calls[1]!.body).toMatchObject({
      model: 'gpt-6.3-astra',
      store: false,
      reasoning: { effort: 'high' },
      tools: [{ type: 'video_read', execution: 'server' }],
      text: { format: { type: 'json_schema', strict: true } },
    });

    // Verifies DELETE still runs in finally on /v1/responses failure, and leaked summaries return null.
    const failCalls: string[] = [];
    const errorFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = String(url);
      failCalls.push(`${init?.method ?? 'GET'} ${urlStr}`);
      if (urlStr.endsWith('/v1/files') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'file-astra-err' }), { status: 200 });
      }
      if (urlStr.endsWith('/v1/responses')) {
        return new Response(JSON.stringify({ error: 'boom' }), { status: 500 });
      }
      return new Response(JSON.stringify({ deleted: true }), { status: 200 });
    });
    const failed = await readFilmWithAstra(
      { bytes: makeAudioMp4Bytes(), mime: 'video/mp4', locale: 'ko' },
      { fetch: errorFetch as unknown as typeof fetch, env: { OPENAI_TWINGS_INDIVIDUAL: 'sk-indiv' } },
    );
    expect(failed).toBeNull();
    expect(failCalls).toEqual([
      'POST https://api.openai.com/v1/files',
      'POST https://api.openai.com/v1/responses',
      'DELETE https://api.openai.com/v1/files/file-astra-err',
    ]);

    const leakedFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = String(url);
      if (urlStr.endsWith('/v1/files') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'file-astra-leak' }), { status: 200 });
      }
      if (urlStr.endsWith('/v1/responses')) {
        return new Response(
          JSON.stringify({
            status: 'completed',
            output: [
              {
                type: 'message',
                content: [
                  {
                    type: 'output_text',
                    text: JSON.stringify(sampleRawSheet('Analyzed by Gemini Carbon blueprint tool.')),
                  },
                ],
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ deleted: true }), { status: 200 });
    });
    const rejectedLeak = await readFilmWithAstra(
      { bytes: makeAudioMp4Bytes(), mime: 'video/mp4', locale: 'en' },
      { fetch: leakedFetch as unknown as typeof fetch, env: { OPENAI_TWINGS_INDIVIDUAL: 'sk-indiv' } },
    );
    expect(rejectedLeak).toBeNull();
  });
});

describe('3-tier adaptive routing & SHA-256 memory + cross-session DB cache', () => {
  let h: PromptHarness;
  const USER = viewerOf('free');
  const now = new Date('2026-12-10T10:00:00.000Z');

  beforeEach(async () => {
    clearFreestyleVideoCache();
    h = await emptyPromptHarness();
  });

  afterEach(async () => {
    await h.close();
  });

  it('orders tiers per mode/audio and performs fallback + Astra High audio-precision upgrade', async () => {
    expect(
      selectFreestyleVideoTiers({
        mode: 'auto',
        hasAudio: true,
        hasGemini: true,
        hasAstra: true,
        env: {},
      }).map((s) => `${s.tier}:${s.tier === 'astra' ? s.effort : s.thinking}`),
    ).toEqual(['carbon:MEDIUM', 'astra:medium', 'hydrogen:MEDIUM']);

    expect(
      selectFreestyleVideoTiers({
        mode: 'audio_precision',
        hasAudio: true,
        hasGemini: true,
        hasAstra: true,
        env: {},
      }).map((s) => `${s.tier}:${s.tier === 'astra' ? s.effort : s.thinking}`),
    ).toEqual(['astra:high', 'carbon:MEDIUM', 'hydrogen:MEDIUM']);

    expect(
      selectFreestyleVideoTiers({
        mode: 'audio_precision',
        hasAudio: false,
        hasGemini: true,
        hasAstra: true,
        env: {},
      }).map((s) => `${s.tier}:${s.tier === 'astra' ? s.effort : s.thinking}`),
    ).toEqual(['carbon:MEDIUM', 'hydrogen:MEDIUM']);

    const seenModels: string[] = [];
    const seenThinking: string[] = [];
    const seenFps: Array<number | undefined> = [];

    const fetchRouter = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = String(url);
      if (urlStr.includes('models/gemini-4-carbon:generateContent')) {
        const body = JSON.parse(String(init?.body)) as {
          contents: Array<{ parts: Array<{ videoMetadata?: { fps?: number } }> }>;
          generationConfig: { thinkingConfig: { thinkingLevel: string } };
        };
        seenModels.push('gemini-4-carbon');
        seenThinking.push(body.generationConfig.thinkingConfig.thinkingLevel);
        seenFps.push(body.contents[0]?.parts[0]?.videoMetadata?.fps);
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: {
                  parts: [{ text: JSON.stringify(sampleRawSheet('4초 길이의 2컷 영상으로 자연스럽게 연결돼요.')) }],
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (urlStr.endsWith('/v1/files') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'file-astra-up-1' }), { status: 200 });
      }
      if (urlStr.endsWith('/v1/responses')) {
        const body = JSON.parse(String(init?.body)) as { reasoning: { effort: string } };
        seenModels.push(`gpt-6.3-astra:${body.reasoning.effort}`);
        return new Response(
          JSON.stringify({
            status: 'completed',
            output: [
              {
                type: 'message',
                content: [
                  {
                    type: 'output_text',
                    text: JSON.stringify(sampleRawSheet('1.8초 비트 드롭과 호흡에 맞춰 정확히 컷이 전환돼요.')),
                  },
                ],
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (urlStr.includes('/v1/files/') && init?.method === 'DELETE') {
        return new Response(JSON.stringify({ deleted: true }), { status: 200 });
      }
      return new Response('unexpected', { status: 500 });
    });

    const clip = makeAudioMp4Bytes({ salt: 2 });
    const env = { GEMINI_API_KEY: 'gem-key', OPENAI_TWINGS_INDIVIDUAL: 'sk-indiv' };

    // 1) Initial upload uses Carbon MEDIUM (fps capped <= 4)
    const first = await analyzeFreestyleVideo({
      bytes: clip,
      mime: 'video/mp4',
      locale: 'ko',
      mode: 'auto',
      fetchImpl: fetchRouter as unknown as typeof fetch,
      env,
    });
    expect(first?.summary).toContain('2컷');
    expect(seenModels).toEqual(['gemini-4-carbon']);
    expect(seenThinking).toEqual(['MEDIUM']);
    expect(seenFps).toEqual([4]);

    // 2) Repeat auto call hits SHA-256 memory cache with 0 fetches
    const callsBeforeRepeat = fetchRouter.mock.calls.length;
    const cached = await analyzeFreestyleVideo({
      bytes: clip,
      mime: 'video/mp4',
      locale: 'ko',
      mode: 'auto',
      fetchImpl: fetchRouter as unknown as typeof fetch,
      env,
    });
    expect(cached?.summary).toBe(first?.summary);
    expect(fetchRouter.mock.calls.length).toBe(callsBeforeRepeat);

    // 3) audio_precision upgrades Carbon cache -> Astra high for audio-bearing MP4
    const upgraded = await analyzeFreestyleVideo({
      bytes: clip,
      mime: 'video/mp4',
      locale: 'ko',
      mode: 'audio_precision',
      fetchImpl: fetchRouter as unknown as typeof fetch,
      env,
    });
    expect(upgraded?.summary).toContain('비트 드롭');
    expect(seenModels).toEqual(['gemini-4-carbon', 'gpt-6.3-astra:high']);

    // 4) Silent clip stays on Carbon even when audio_precision is requested
    seenModels.length = 0;
    const silent = await analyzeFreestyleVideo({
      bytes: makeSilentMp4Bytes(),
      mime: 'video/mp4',
      locale: 'ko',
      mode: 'audio_precision',
      fetchImpl: fetchRouter as unknown as typeof fetch,
      env,
    });
    expect(silent).not.toBeNull();
    expect(seenModels).toEqual(['gemini-4-carbon']);

    // 5) Fallback chain: Carbon 503 -> Astra medium -> if Astra fails, Hydrogen MEDIUM
    clearFreestyleVideoCache();
    const fallbackTrace: string[] = [];
    const fallbackFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = String(url);
      if (urlStr.includes('models/gemini-4-carbon:generateContent')) {
        fallbackTrace.push('carbon');
        return new Response('overloaded', { status: 503 });
      }
      if (urlStr.endsWith('/v1/files') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'file-fb-1' }), { status: 200 });
      }
      if (urlStr.endsWith('/v1/responses')) {
        const body = JSON.parse(String(init?.body)) as { reasoning: { effort: string } };
        fallbackTrace.push(`astra:${body.reasoning.effort}`);
        return new Response('rate limited', { status: 429 });
      }
      if (urlStr.includes('/v1/files/') && init?.method === 'DELETE') {
        return new Response(JSON.stringify({ deleted: true }), { status: 200 });
      }
      if (urlStr.includes('models/gemini-4-hydrogen:generateContent')) {
        fallbackTrace.push('hydrogen');
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: { parts: [{ text: JSON.stringify(sampleRawSheet('4초 분량의 2컷 영상이에요.')) }] },
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('unexpected', { status: 404 });
    });

    const recovered = await analyzeFreestyleVideo({
      bytes: makeAudioMp4Bytes({ salt: 9 }),
      mime: 'video/mp4',
      locale: 'ko',
      mode: 'auto',
      fetchImpl: fallbackFetch as unknown as typeof fetch,
      env,
    });
    expect(recovered?.summary).toContain('4초');
    expect(fallbackTrace).toEqual(['carbon', 'astra:medium', 'hydrogen']);
  });

  it('reuses same-user SHA-256 video analysis across sessions and upgrades on audio-sync chat & promotion', async () => {
    const gateway = createFakeTossGateway();
    const order = await createCreditPackOrder(
      { sql: h.sql, gateway, now: () => now },
      USER,
      { units: 15, locale: 'ko' },
    );
    if (!order.ok) throw new Error('order failed');
    await recordCreditPackConsent(h.sql, USER, order.order.id, now);
    gateway.authorize(order.order.id, order.order.amountKrw);
    await confirmCreditPackOrder(
      { sql: h.sql, gateway, now: () => now },
      USER,
      { orderId: order.order.id, paymentKey: gateway.keyFor(order.order.id), amount: order.order.amountKrw },
    );

    const media = createMemoryMediaStore();
    const provider = createFakeStudioProvider({ pollsBeforeDone: 1 });
    const clip = makeAudioMp4Bytes({ salt: 33 });

    const fetchCalls: string[] = [];
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = String(url);
      fetchCalls.push(`${init?.method ?? 'GET'} ${urlStr}`);
      if (urlStr.includes('models/gemini-4-carbon:generateContent')) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: {
                  parts: [{ text: JSON.stringify(sampleRawSheet('4초 길이의 2컷 영상으로 구성되어 있어요.')) }],
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (urlStr.endsWith('/v1/files') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'file-chat-upgrade' }), { status: 200 });
      }
      if (urlStr.endsWith('/v1/responses')) {
        return new Response(
          JSON.stringify({
            status: 'completed',
            output: [
              {
                type: 'message',
                content: [
                  {
                    type: 'output_text',
                    text: JSON.stringify(sampleRawSheet('비트 드롭과 대사 호흡에 맞춰 1.8초 지점에서 컷이 전환돼요.')),
                  },
                ],
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (urlStr.includes('/v1/files/') && init?.method === 'DELETE') {
        return new Response(JSON.stringify({ deleted: true }), { status: 200 });
      }
      if (urlStr.includes('models/gemini-4-hydrogen:generateContent')) {
        // Trigger clean deterministicFallbackPlan in director turn after video upgrade
        return new Response('skip', { status: 500 });
      }
      return new Response('unexpected', { status: 404 });
    });

    const deps = {
      sql: h.sql,
      media,
      provider,
      fetch: fetchMock as unknown as typeof fetch,
      env: { PLAYBOOK_MODE: 'local', GEMINI_API_KEY: 'gem-key', OPENAI_TWINGS_INDIVIDUAL: 'sk-indiv' },
      now: () => now,
    };

    const s1 = await createFreestyleSession(h.sql, USER.userId!, { locale: 'ko' }, media);
    const s2 = await createFreestyleSession(h.sql, USER.userId!, { locale: 'ko' }, media);
    expect(s1).not.toBeNull();
    expect(s2).not.toBeNull();

    // Session 1 upload -> 1 Carbon call
    const up1 = await uploadFreestyleAsset(deps, USER.userId!, s1!.id, {
      bytes: clip,
      filename: 'ref-beat.mp4',
      rightsConfirmed: true,
      locale: 'ko',
    });
    expect(up1.ok).toBe(true);
    if (up1.ok) {
      expect(up1.asset.analyzed).toBe(true);
      expect(up1.asset.analysisSummary).toContain('4초 길이의 2컷');
    }
    expect(fetchCalls.filter((c) => c.includes('gemini-4-carbon'))).toHaveLength(1);

    // Clear in-memory cache so Session 2 tests DB SHA-256 deduplication with 0 model calls
    clearFreestyleVideoCache();
    const callsBeforeS2 = fetchCalls.length;
    const up2 = await uploadFreestyleAsset(deps, USER.userId!, s2!.id, {
      bytes: clip,
      filename: 'ref-beat-copy.mp4',
      rightsConfirmed: true,
      locale: 'ko',
    });
    expect(up2.ok).toBe(true);
    if (up2.ok) {
      expect(up2.asset.analyzed).toBe(true);
      expect(up2.asset.analysisSummary).toContain('4초 길이의 2컷');
    }
    expect(fetchCalls.length).toBe(callsBeforeS2);

    // Audio-precision chat cue triggers Astra High upgrade and persists to freestyle_assets.analysis
    expect(wantsFreestyleAudioPrecision('비트 드롭과 대사 싱크에 맞춰서 컷 전환해줘')).toBe(true);
    expect(wantsFreestyleAudioPrecision('전체 조명을 차가운 블루 톤으로 바꿔줘')).toBe(false);

    clearFreestyleVideoCache();
    const chatRes = await postFreestyleChatTurn(deps, USER.userId!, s2!.id, {
      message: '비트 드롭이랑 대사 박자에 맞춰서 컷 전환해줘',
      locale: 'ko',
    });
    expect(chatRes.ok).toBe(true);
    expect(fetchCalls.some((c) => c.includes('/v1/responses'))).toBe(true);

    const dbAssetAfterChat = (
      await h.sql.query<{ analysis: { summary?: string } | null }>(
        "select analysis from freestyle_assets where session_id = $1 and kind = 'video'",
        [s2!.id],
      )
    ).rows[0]!;
    expect(dbAssetAfterChat.analysis?.summary).toContain('비트 드롭과 대사 호흡');

    // Run video generation + poll + promote to template draft -> invokes audio_precision upgrade safely
    const runRes = await startFreestyleGeneration(deps, USER.userId!, s2!.id, {
      medium: 'video',
      mode: 'video',
      videoMode: 'direct_reference',
      videoResolution: '480p',
      durationSeconds: 5,
      prompt: 'Follow @Video1 beat-synced cut timing',
      rightsConfirmed: true,
      costConfirmed: true,
    });
    expect(runRes.ok).toBe(true);
    if (!runRes.ok) return;
    const polled = await pollFreestyleRun(deps, USER.userId!, runRes.runs[0]!.id);
    expect(polled?.status).toBe('succeeded');

    clearFreestyleVideoCache();
    const callsBeforePromote = fetchCalls.length;
    const promoRes = await promoteSessionToTemplateDraft(deps, USER, s2!.id, {
      runId: polled!.id,
      title: 'Beat Sync Editorial',
      royaltyKrw: 1000,
      catalogListed: false,
      lockOutfit: true,
      lockBackdrop: false,
      includeReferenceVideo: true,
      rightsAgreed: true,
    });
    expect(promoRes.ok).toBe(true);
    expect(fetchCalls.slice(callsBeforePromote).some((c) => c.includes('/v1/responses'))).toBe(true);
  });
});
