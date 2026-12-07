import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ORG = '00000000-0000-4000-8000-0000000000aa';

const mocks = vi.hoisted(() => ({
  sameOriginMutation: vi.fn(() => true),
  brandStudioV2Open: vi.fn(() => true),
  getViewer: vi.fn<() => Promise<{ userId: string | null }>>(async () => ({ userId: 'user-1' })),
  getSqlRunner: vi.fn<() => Promise<{ transaction: (fn: (tx: unknown) => Promise<void>) => Promise<void> } | null>>(async () => ({
    transaction: async (fn: (tx: unknown) => Promise<void>) => fn({}),
  })),
  studioSeat: vi.fn(async () => ({ userId: 'user-1', organizationName: 'Sample Brand', role: 'owner', canCreate: true, organizationId: ORG })),
  studioGeminiConfig: vi.fn<() => { apiKey: string; model: string } | null>(() => ({ apiKey: 'test-key', model: 'gemini-3-flash' })),
  callGeminiJson: vi.fn(async () => ({
    segments: [
      { startSec: 0.2, endSec: 2.5, text: '  첫 번째 자막  ' },
      { startSec: 3.1, endSec: 25.0, text: '클램프 테스트' },
      { startSec: 4.0, endSec: 5.0, text: '   ' },
    ],
  })),
}));

vi.mock('@/lib/routing/surfaces', () => ({
  resolveRequestUrl: (url: URL) => url,
  sameOriginMutation: mocks.sameOriginMutation,
}));
vi.mock('@/lib/flags', () => ({
  brandStudioV2Open: mocks.brandStudioV2Open,
}));
vi.mock('@/lib/auth/viewer', () => ({
  getViewer: mocks.getViewer,
}));
vi.mock('@/lib/db/connect', () => ({
  getSqlRunner: mocks.getSqlRunner,
}));
vi.mock('@/lib/brand-studio/access', async () => {
  const actual = await vi.importActual<typeof import('@/lib/brand-studio/access')>('@/lib/brand-studio/access');
  return {
    ...actual,
    studioSeat: mocks.studioSeat,
  };
});
vi.mock('@/lib/brand-studio/enhancer/gemini', () => ({
  studioGeminiConfig: mocks.studioGeminiConfig,
  inlinePart: (bytes: Uint8Array, mimeType: string) => ({ inlineData: { mimeType, data: Buffer.from(bytes).toString('base64') } }),
  callGeminiJson: mocks.callGeminiJson,
}));

import { POST } from '@/app/api/brand-studio/editor-transcribe/route';
import { StudioDenied } from '@/lib/brand-studio/access';

function buildAudioRequest(fields: { organizationId?: string; audioSize?: number; audioType?: string; omitAudio?: boolean } = {}) {
  const form = new FormData();
  if (fields.organizationId !== undefined) form.set('organizationId', fields.organizationId);
  if (!fields.omitAudio) {
    const bytes = new Uint8Array(fields.audioSize ?? 128);
    form.set('audio', new Blob([bytes], { type: fields.audioType ?? 'audio/wav' }), 'track.wav');
  }
  form.set('locale', 'ko');
  form.set('durationSec', '10');
  return new NextRequest('https://brand.twings.app/api/brand-studio/editor-transcribe', {
    method: 'POST',
    body: form,
  });
}

describe('POST /api/brand-studio/editor-transcribe', () => {
  beforeEach(() => {
    mocks.sameOriginMutation.mockReturnValue(true);
    mocks.brandStudioV2Open.mockReturnValue(true);
    mocks.getViewer.mockResolvedValue({ userId: 'user-1' });
    mocks.getSqlRunner.mockResolvedValue({
      transaction: async (fn: (tx: unknown) => Promise<void>) => fn({}),
    });
    mocks.studioSeat.mockResolvedValue({ userId: 'user-1', organizationName: 'Sample Brand', role: 'owner', canCreate: true, organizationId: ORG });
    mocks.studioGeminiConfig.mockReturnValue({ apiKey: 'test-key', model: 'gemini-3-flash' });
    mocks.callGeminiJson.mockResolvedValue({
      segments: [
        { startSec: 0.2, endSec: 2.5, text: '  첫 번째 자막  ' },
        { startSec: 3.1, endSec: 25.0, text: '클램프 테스트' },
        { startSec: 4.0, endSec: 5.0, text: '   ' },
      ],
    });
  });

  it('rejects cross-origin CSRFs, closed studio, unauthenticated users, and bad org IDs', async () => {
    mocks.sameOriginMutation.mockReturnValueOnce(false);
    expect((await POST(buildAudioRequest({ organizationId: ORG }))).status).toBe(403);

    mocks.brandStudioV2Open.mockReturnValueOnce(false);
    expect((await POST(buildAudioRequest({ organizationId: ORG }))).status).toBe(404);

    mocks.getViewer.mockResolvedValueOnce({ userId: null });
    expect((await POST(buildAudioRequest({ organizationId: ORG }))).status).toBe(401);

    expect((await POST(buildAudioRequest({ organizationId: 'not-a-uuid' }))).status).toBe(404);
  });

  it('validates multipart audio size and allowed MIME types strictly', async () => {
    expect((await POST(buildAudioRequest({ organizationId: ORG, omitAudio: true }))).status).toBe(400);
    expect((await POST(buildAudioRequest({ organizationId: ORG, audioSize: 20 }))).status).toBe(400);
    expect((await POST(buildAudioRequest({ organizationId: ORG, audioType: 'video/mp4' }))).status).toBe(400);
  });

  it('enforces self-studio seat, blocks guests/Morphic/viewers, and returns 503 if Gemini key missing', async () => {
    mocks.studioSeat.mockRejectedValueOnce(new StudioDenied('not_found'));
    expect((await POST(buildAudioRequest({ organizationId: ORG }))).status).toBe(404);

    mocks.studioSeat.mockResolvedValueOnce({ userId: 'user-1', organizationName: 'Sample Brand', role: 'guest', canCreate: false, organizationId: ORG });
    expect((await POST(buildAudioRequest({ organizationId: ORG }))).status).toBe(404);

    mocks.studioSeat.mockResolvedValueOnce({ userId: 'user-1', organizationName: 'Sample Brand', role: 'viewer', canCreate: false, organizationId: ORG });
    expect((await POST(buildAudioRequest({ organizationId: ORG }))).status).toBe(403);

    mocks.studioGeminiConfig.mockReturnValueOnce(null);
    expect((await POST(buildAudioRequest({ organizationId: ORG }))).status).toBe(503);
  });

  afterEach(() => {
    delete process.env.STT_WORKER_URL;
    delete process.env.STT_WORKER_SECRET;
    vi.unstubAllGlobals();
  });

  it('returns trimmed & clamped STT segments on success without maxItems in Gemini schema', async () => {
    mocks.callGeminiJson.mockClear();
    const res = await POST(buildAudioRequest({ organizationId: ORG }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      ok: true,
      segments: [
        { startSec: 0.2, endSec: 2.5, text: '첫 번째 자막' },
        { startSec: 3.1, endSec: 10, text: '클램프 테스트' },
      ],
    });
    const callArg = (mocks.callGeminiJson.mock.calls as unknown[][]).at(-1)?.[2] as
      | { schema?: { properties?: { segments?: Record<string, unknown> } } }
      | undefined;
    expect(callArg?.schema?.properties?.segments).toBeDefined();
    expect(callArg?.schema?.properties?.segments).not.toHaveProperty('maxItems');
  });

  it('routes to Faster-Whisper STT worker with Bearer secret and returns word timings', async () => {
    process.env.STT_WORKER_URL = 'https://stt.example.test';
    process.env.STT_WORKER_SECRET = 'sec-worker-1234567890';
    mocks.callGeminiJson.mockClear();

    const fetchStub = vi.fn(async () =>
      new Response(
        JSON.stringify({
          segments: [
            {
              startSec: 0.1,
              endSec: 2.0,
              text: '빠른 자막',
              words: [
                { text: '빠른', startSec: 0.1, endSec: 0.9 },
                { text: '자막', startSec: 1.0, endSec: 2.0 },
              ],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchStub);

    const res = await POST(buildAudioRequest({ organizationId: ORG }));
    expect(res.status).toBe(200);
    expect(fetchStub).toHaveBeenCalledTimes(1);
    const [url, init] = (fetchStub.mock.calls as unknown[][])[0] as [string, RequestInit];
    expect(url).toBe('https://stt.example.test/v1/transcribe');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sec-worker-1234567890');
    expect(mocks.callGeminiJson).not.toHaveBeenCalled();

    const body = await res.json();
    expect(body).toEqual({
      ok: true,
      segments: [
        {
          startSec: 0.1,
          endSec: 2.0,
          text: '빠른 자막',
          words: [
            { text: '빠른', startSec: 0.1, endSec: 0.9 },
            { text: '자막', startSec: 1.0, endSec: 2.0 },
          ],
        },
      ],
    });
  });

  it('falls back gracefully to Gemini STT when STT worker returns HTTP 500', async () => {
    process.env.STT_WORKER_URL = 'https://stt.example.test';
    process.env.STT_WORKER_SECRET = 'sec-worker-1234567890';
    mocks.callGeminiJson.mockClear();

    const fetchStub = vi.fn(async () => new Response('worker error', { status: 500 }));
    vi.stubGlobal('fetch', fetchStub);

    const res = await POST(buildAudioRequest({ organizationId: ORG }));
    expect(res.status).toBe(200);
    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(mocks.callGeminiJson).toHaveBeenCalledTimes(1);
  });
});
