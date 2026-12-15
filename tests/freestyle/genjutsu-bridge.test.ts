import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { parseKoreanReferenceAuthority } from '@/lib/freestyle/director';
import { prepareFreestyleGenjutsuRemix } from '@/lib/freestyle/runner';
import { REMIX_GUIDE_PROMPT_DIRECTIVE } from '@/lib/brand-studio/remix-prep';
import type { StudioMediaStore } from '@/lib/brand-studio/media-store';

function fakeMediaStore(): StudioMediaStore & { saved: Array<{ key: string; mime: string }> } {
  const saved: Array<{ key: string; mime: string }> = [];
  return {
    kind: 'local',
    saved,
    async put(_bytes, mime) {
      const ext = mime === 'video/mp4' ? 'mp4' : mime === 'audio/mpeg' ? 'mp3' : 'png';
      const key = `st/${'a'.repeat(62)}${String(saved.length).padStart(2, '0')}.${ext}`;
      saved.push({ key, mime });
      return { key, bytes: _bytes.byteLength, mime };
    },
    async read() {
      return new Uint8Array();
    },
    async delete() {
      return;
    },
    url(key) {
      return `/api/freestyle/media/${key}`;
    },
  };
}

describe('Phase 5: Brand Genjutsu Engine -> Personal Twing Studio Bridge', () => {
  it('parses Korean ordinal and @사진 reference authority bindings deterministically', () => {
    const bindings = parseKoreanReferenceAuthority(
      '첫 번째 사진은 내 얼굴로 유지하고, 두 번째 사진 의상을 입혀줘. @사진3 배경 분위기 맞춰줘.',
      3,
    );
    expect(bindings).toHaveLength(3);
    expect(bindings[0]).toMatchObject({ index: 1, role: 'person' });
    expect(bindings[0]!.directive).toContain('@Image1');
    expect(bindings[1]).toMatchObject({ index: 2, role: 'outfit' });
    expect(bindings[1]!.directive).toContain('@Image2');
    expect(bindings[2]).toMatchObject({ index: 3, role: 'background' });
    expect(bindings[2]!.directive).toContain('@Image3');
  });

  it('substitutes grey clay guide video + separated BGM stem when remix-prep worker is enabled', async () => {
    const media = fakeMediaStore();
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          submodeUsed: 'full_body',
          durationSec: 6.2,
          fps: 24,
          cutTimestampsSec: [2.1, 4.4],
          guideBase64: Buffer.from('fake-mp4-guide').toString('base64'),
          noVocalsBase64: Buffer.from('fake-mp3-bgm').toString('base64'),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const out = await prepareFreestyleGenjutsuRemix(
      {
        referenceVideoUrl: 'https://twings.app/api/freestyle/media/ref.mp4',
        prompt: '전신 댄스 영상 내 얼굴로 교체해줘',
        hasUserAudio: false,
      },
      {
        media,
        appOrigin: 'https://twings.app',
        env: {
          REMIX_PREP_URL: 'https://gpu.twings.internal',
          REMIX_PREP_SECRET: 'super-secret-token-123456',
          REMIX_PREP_SWAP_GUIDE: 'on',
        },
        fetch: fetchMock as unknown as typeof fetch,
      },
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(out.usedClayGuide).toBe(true);
    expect(out.videoUrl).toContain('/api/freestyle/media/st/');
    expect(out.extraAudioUrl).toContain('/api/freestyle/media/st/');
    expect(out.prompt).toContain(REMIX_GUIDE_PROMPT_DIRECTIVE);
    expect(media.saved.map((s) => s.mime)).toEqual(['video/mp4', 'audio/mpeg']);
  });

  it('degrades gracefully to raw reference video when remix-prep worker is unconfigured or errors', async () => {
    const media = fakeMediaStore();
    const unconfigured = await prepareFreestyleGenjutsuRemix(
      {
        referenceVideoUrl: 'https://twings.app/api/freestyle/media/ref.mp4',
        prompt: '자연스러운 카페 브이로그',
        hasUserAudio: false,
      },
      { media, appOrigin: 'https://twings.app', env: {} },
    );
    expect(unconfigured).toEqual({
      videoUrl: 'https://twings.app/api/freestyle/media/ref.mp4',
      prompt: '자연스러운 카페 브이로그',
      extraAudioUrl: null,
      usedClayGuide: false,
    });

    const failingFetch = vi.fn(async () => new Response('offline', { status: 503 }));
    const fallback = await prepareFreestyleGenjutsuRemix(
      {
        referenceVideoUrl: 'https://twings.app/api/freestyle/media/ref.mp4',
        prompt: '자연스러운 카페 브이로그',
        hasUserAudio: false,
      },
      {
        media,
        appOrigin: 'https://twings.app',
        env: {
          REMIX_PREP_URL: 'https://gpu.twings.internal',
          REMIX_PREP_SECRET: 'super-secret-token-123456',
          REMIX_PREP_SWAP_GUIDE: 'on',
        },
        fetch: failingFetch as unknown as typeof fetch,
      },
    );
    expect(fallback.usedClayGuide).toBe(false);
    expect(fallback.videoUrl).toBe('https://twings.app/api/freestyle/media/ref.mp4');
  });
});
