import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SoundStudio, type SoundStudioProps } from '@/components/brand-studio/sound/sound-studio';
import { SOUND_V2_MODEL_STORAGE_KEY } from '@/components/brand-studio/sound/v2/model-menu';
import { SOUND_ATTACHMENTS_OPEN } from '@/components/brand-studio/sound/v2/music-composer-v2';
import type { StudioAllowanceView, StudioJobView } from '@/lib/brand-studio/contracts';
import { MusicJobCreateV2Schema } from '@/lib/brand-studio/sound/music-jobs';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { mountDom, type MountedDom } from '@/tests/brands/_dom-harness';
import { ORG, allowance } from '@/tests/brand-studio/ui/fixtures';

const dict = getDictionary('ko');
const VIDEO_ID = '00000000-0000-4000-8000-000000003099';
const SHORT_VIDEO_ID = '00000000-0000-4000-8000-000000003098';

function studioProps(overrides: Partial<SoundStudioProps> = {}): SoundStudioProps {
  return {
    organizationId: ORG,
    organizationName: 'Fixture brand',
    locale: 'ko',
    copy: dict.studioSound,
    creditsCopy: dict.brandStudio.credits,
    billingCopy: dict.brandBilling.customer,
    initialTab: 'music',
    initialTracks: [],
    initialJobs: [],
    initialVideos: [
      { assetId: SHORT_VIDEO_ID, name: 'Short teaser.mp4', seconds: 22 },
      { assetId: VIDEO_ID, name: 'Long launch film.mp4', seconds: 95 },
    ],
    initialAllowance: allowance({ capKrw: 500_000, usedKrw: 0 }),
    maxMode: false,
    canCreate: true,
    audioMaxMb: 20,
    hrefs: {
      page: `/brand/studio/sound?organizationId=${ORG}`,
      compose: `/brand/studio/compose?organizationId=${ORG}`,
      video: `/brand/studio/video?organizationId=${ORG}`,
    },
    composerV2: { copy: dict.studioSoundV2 },
    ...overrides,
  };
}

type Answer = { ok: boolean; status: number; json: () => Promise<unknown> };
const okJson = (body: unknown, status = 200): Answer => ({ ok: status < 400, status, json: async () => body });

function stubFetch(handler?: (body: { operation?: string; input?: unknown }) => Answer) {
  const fetchMock = vi.fn(async (_url: string | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as { operation?: string; input?: unknown };
    if (handler) return handler(body);
    if (body.operation === 'job.create') return okJson({ ok: false, code: 'failed' }, 400);
    if (body.operation === 'music.design') {
      return okJson({
        ok: true,
        design: {
          mode: 'describe',
          style: 'Warm acoustic guitar, gentle brushed drums, uplifting mood',
          title: 'Morning Warmth',
          notes: null,
          source: 'model',
        },
      });
    }
    if (body.operation === 'lyrics.draft') {
      return okJson({ ok: true, flow: 'topic', lyrics: '아침 햇살이 번져요\n\n하루를 열어요', model: 'gemini-4-argon', bpm: 112 });
    }
    return okJson({ ok: false, code: 'failed' }, 400);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const jobCreateCalls = (fetchMock: ReturnType<typeof stubFetch>) =>
  fetchMock.mock.calls
    .map(([, init]) => JSON.parse(String(init?.body ?? '{}')) as { operation?: string; input?: Record<string, unknown> })
    .filter((entry) => entry.operation === 'job.create');

const designCalls = (fetchMock: ReturnType<typeof stubFetch>) =>
  fetchMock.mock.calls
    .map(([, init]) => JSON.parse(String(init?.body ?? '{}')) as { operation?: string; input?: Record<string, unknown> })
    .filter((entry) => entry.operation === 'music.design');

const fieldValue = (dom: MountedDom, selector: string): string => {
  const el = dom.query(selector) as unknown as {
    value?: string;
    defaultValue?: string;
    getAttribute(n: string): string | null;
    textContent?: string;
  } | null;
  if (!el) return '';
  return el.value || el.defaultValue || el.getAttribute('value') || el.textContent || '';
};

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const mounted: MountedDom[] = [];
async function mountV2(overrides: Partial<SoundStudioProps> = {}) {
  if (typeof globalThis.requestAnimationFrame !== 'function') {
    vi.stubGlobal('requestAnimationFrame', (cb: (time: number) => void) => {
      cb(0);
      return 0;
    });
  }
  // Preload dynamic chunk so mountDom resolves SoundStudioV2Split & MusicComposerV2 synchronously after settle.
  await import('@/components/brand-studio/sound/v2/music-composer-v2');
  const dom = await mountDom(<SoundStudio {...studioProps(overrides)} />);
  mounted.push(dom);
  for (let i = 0; i < 6 && !dom.query('[data-sound-composer-v2]'); i += 1) {
    await settle();
  }
  expect(dom.query('[data-sound-composer-v2]')).toBeTruthy();
  return dom;
}

async function pickModel(dom: MountedDom, modelId: 'suno-v6' | 'suno-v6-wild' | 'minimax-music-3') {
  await dom.click('[data-sound-model-trigger]');
  await dom.click(`[data-sound-model-option="${modelId}"]`);
}

async function pressCreate(dom: MountedDom) {
  const btn = dom.query('[data-sound-create]')!;
  await dom.click(btn);
  if (!btn.hasAttribute('disabled')) await dom.submit('[data-sound-composer-v2]');
  await settle();
}

async function commandEnter(dom: MountedDom, modifier: 'ctrlKey' | 'metaKey') {
  const field = dom.query('[data-sound-prompt]')!;
  const event = {
    type: 'keydown',
    bubbles: true,
    cancelable: true,
    defaultPrevented: false,
    cancelBubble: false,
    target: null,
    currentTarget: null,
    key: 'Enter',
    shiftKey: false,
    ctrlKey: modifier === 'ctrlKey',
    metaKey: modifier === 'metaKey',
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this.cancelBubble = true;
    },
    stopImmediatePropagation() {
      this.cancelBubble = true;
    },
  };
  await act(async () => {
    field.dispatchEvent(event as never);
  });
  await settle();
}

afterEach(async () => {
  while (mounted.length > 0) await mounted.pop()!.unmount();
  if (typeof window !== 'undefined' && window.localStorage) window.localStorage.clear();
  vi.unstubAllGlobals();
});

describe('Composer v2 UI (B4)', () => {
  it('renders default Simple state, Suno v6, 16 credits, 2-song note, and mounts the attach row', async () => {
    const dom = await mountV2();
    expect(SOUND_ATTACHMENTS_OPEN).toBe(true);
    expect(dom.query('[data-sound-layout="v2"]')).toBeTruthy();
    expect(dom.query('[data-sound-attach-row]')).toBeTruthy();
    expect(dom.query('[data-sound-v2-mode]')?.getAttribute('data-sound-v2-mode')).toBe('simple');
    expect(dom.query('[data-sound-model]')?.getAttribute('data-sound-model')).toBe('suno-v6');
    expect(dom.query('[data-sound-cost]')?.textContent).toBe('16 크레딧');
    expect(dom.query('[data-sound-price-note]')?.textContent).toContain(dict.studioSoundV2.footer.hintSuno);

    // Switch to Advanced: More options starts collapsed.
    await dom.click('[data-sound-v2-mode-option="advanced"]');
    expect(dom.query('[data-sound-card="lyrics"]')).toBeTruthy();
    expect(dom.query('[data-sound-card="styles"]')).toBeTruthy();
    expect(dom.query('[data-sound-card="more"]')).toBeTruthy();
    expect(dom.query('[data-sound-more-body]')).toBeNull();
  });

  it('adapts counters, price note, credits (16 -> 26), and More options per model and unmounts unsupported controls', async () => {
    const dom = await mountV2({ maxMode: true });
    await dom.click('[data-sound-v2-mode-option="advanced"]');
    await dom.click('[data-sound-more-toggle]');

    // Suno v6: 1000 / 3000 counters, Auto/15/30/60/Video, careful present when maxMode=true.
    expect(dom.query('[data-sound-style-count]')?.textContent).toBe('0 / 1000');
    expect(dom.query('[data-sound-lyrics-count]')?.textContent).toBe('0 / 3000');
    expect(dom.query('[data-sound-suno-length]')).toBeTruthy();
    expect(dom.query('[data-sound-careful]')).toBeTruthy();

    // Put text in draft and enable careful before switching models.
    await dom.setValue('[data-sound-prompt]', 'Warm synth pop');
    await dom.setValue('[data-sound-lyrics]', '첫 줄 가사');
    await dom.click('[data-sound-careful]');
    expect(dom.query('[data-sound-cost]')?.textContent).toBe('32 크레딧');

    // Switch to MiniMax Music 3.0: 2000 / 3500 counters, 1..75s controls, 26 credits, careful ABSENT.
    await pickModel(dom, 'minimax-music-3');
    expect(dom.query('[data-sound-style-count]')?.textContent).toBe('14 / 2000');
    expect(dom.query('[data-sound-lyrics-count]')?.textContent).toBe('6 / 3500');
    expect(dom.query('[data-sound-price-note]')?.textContent).toContain(dict.studioSoundV2.footer.hintMinimax);
    expect(dom.query('[data-sound-cost]')?.textContent).toBe('26 크레딧');
    expect(dom.query('[data-sound-careful]')).toBeNull();
    expect(dom.query('[data-sound-suno-length]')).toBeNull();
    expect(dom.query('[data-sound-minimax-presets]')).toBeTruthy();
    expect(fieldValue(dom, '[data-sound-minimax-duration]')).toBe('60');

    // MiniMax tag hint appears when non-bare tag line is typed.
    await dom.setValue('[data-sound-lyrics]', '[Chorus - full band]\n첫 줄 가사');
    expect(dom.query('[data-sound-tag-note]')).toBeTruthy();

    // Switching back to Suno v6 Wild preserves draft and restores careful (32 credits).
    await pickModel(dom, 'suno-v6-wild');
    expect(fieldValue(dom, '[data-sound-prompt]')).toBe('Warm synth pop');
    expect(dom.query('[data-sound-careful]')?.getAttribute('aria-checked')).toBe('true');
    expect(dom.query('[data-sound-cost]')?.textContent).toBe('32 크레딧');
  });

  it('unmounts lyrics textarea and helper when 보컬 없이 is toggled on', async () => {
    const dom = await mountV2();
    await dom.click('[data-sound-v2-mode-option="advanced"]');
    expect(dom.query('[data-sound-lyrics]')).toBeTruthy();
    expect(dom.query('[data-sound-draft-trigger]')).toBeTruthy();

    await dom.click('[data-sound-instrumental]');
    expect(dom.query('[data-sound-instrumental]')?.getAttribute('data-sound-instrumental')).toBe('on');
    expect(dom.query('[data-sound-lyrics]')).toBeNull();
    expect(dom.query('[data-sound-draft-trigger]')).toBeNull();
  });

  it('shows read length and the 75 s cap line in Simple mode on MiniMax, and ignores bare s', async () => {
    const dom = await mountV2();
    await dom.setValue('[data-sound-prompt]', '30초 스킨케어 광고');
    expect(dom.query('[data-sound-read-length]')?.getAttribute('data-sound-read-length')).toBe('30');
    expect(dom.query('[data-sound-length-cap]')).toBeNull();

    await pickModel(dom, 'minimax-music-3');
    expect(dom.query('[data-sound-read-length]')?.getAttribute('data-sound-read-length')).toBe('30');
    expect(dom.query('[data-sound-length-cap]')).toBeNull();

    await dom.setValue('[data-sound-prompt]', '90초 브랜드 티저');
    expect(dom.query('[data-sound-read-length]')?.getAttribute('data-sound-read-length')).toBe('75');
    expect(dom.query('[data-sound-length-cap]')?.textContent).toBe(dict.studioSoundV2.footer.minimaxCapNote);

    await dom.setValue('[data-sound-prompt]', '80s synthwave');
    expect(dom.query('[data-sound-read-length]')).toBeNull();
    expect(dom.query('[data-sound-length-cap]')).toBeNull();
  });

  it('restores valid model from localStorage and falls back to suno-v6 for unknown values', async () => {
    await mountV2();
    window.localStorage.setItem(SOUND_V2_MODEL_STORAGE_KEY, 'minimax-music-3');
    const dom2 = await mountV2();
    expect(dom2.query('[data-sound-model]')?.getAttribute('data-sound-model')).toBe('minimax-music-3');

    window.localStorage.setItem(SOUND_V2_MODEL_STORAGE_KEY, 'unknown-legacy-model');
    const dom3 = await mountV2();
    expect(dom3.query('[data-sound-model]')?.getAttribute('data-sound-model')).toBe('suno-v6');
  });

  it('sends exact MusicJobCreateV2Schema request bodies across all 5 canonical combinations', async () => {
    const fetchMock = stubFetch();
    const dom = await mountV2({ maxMode: true });

    // 1. Simple Suno v6
    await dom.setValue('[data-sound-prompt]', '30초 차분한 피아노');
    await pressCreate(dom);

    // 2. Simple MiniMax instrumental
    await pickModel(dom, 'minimax-music-3');
    await dom.click('[data-sound-instrumental]');
    await dom.setValue('[data-sound-prompt]', 'Warm ambient pad for product teaser');
    await pressCreate(dom);

    // 3. Advanced Suno v6 with customer lyrics (byte-identical spaces kept)
    await pickModel(dom, 'suno-v6');
    await dom.click('[data-sound-v2-mode-option="advanced"]');
    await dom.click('[data-sound-instrumental]'); // turn off instrumental -> vocal=true
    const exactLyrics = '  첫 줄 앞 공백\n\n둘째 절  ';
    await dom.setValue('[data-sound-lyrics]', exactLyrics);
    await dom.setValue('[data-sound-prompt]', 'Bright acoustic pop');
    await pressCreate(dom);

    // 4. Advanced Suno v6 Wild careful
    await pickModel(dom, 'suno-v6-wild');
    await dom.click('[data-sound-more-toggle]');
    await dom.click('[data-sound-careful]');
    await dom.setValue('[data-sound-lyrics]', '');
    await dom.setValue('[data-sound-title-input]', '와일드 트랙');
    await dom.setValue('[data-sound-prompt]', 'Experimental electronic groove');
    await pressCreate(dom);

    // 5. Advanced MiniMax vocal with lyrics and length 30
    await pickModel(dom, 'minimax-music-3');
    await dom.click('[data-sound-minimax-preset="30"]');
    await dom.setValue('[data-sound-lyrics]', '[Verse]\n아침 햇살이 번지면');
    await dom.setValue('[data-sound-title-input]', '모닝 루틴');
    await dom.setValue('[data-sound-prompt]', 'Warm neo-soul Rhodes, female vocal');
    await pressCreate(dom);

    const sent = jobCreateCalls(fetchMock).map((c) => c.input!);
    expect(sent).toHaveLength(5);

    for (const body of sent) {
      expect(() => MusicJobCreateV2Schema.parse(body)).not.toThrow();
      expect(typeof body.requestId).toBe('string');
      expect((body.requestId as string).length).toBeGreaterThanOrEqual(8);
    }

    expect({ ...sent[0], requestId: 'REQ' }).toEqual({
      kind: 'music',
      organizationId: ORG,
      requestId: 'REQ',
      model: 'suno-v6',
      composerMode: 'simple',
      prompt: '30초 차분한 피아노',
      vocal: true,
      language: 'ko',
      architect: true,
    });

    expect({ ...sent[1], requestId: 'REQ' }).toEqual({
      kind: 'music',
      organizationId: ORG,
      requestId: 'REQ',
      model: 'minimax-music-3',
      composerMode: 'simple',
      prompt: 'Warm ambient pad for product teaser',
      vocal: false,
      language: 'ko',
      architect: true,
    });

    expect({ ...sent[2], requestId: 'REQ' }).toEqual({
      kind: 'music',
      organizationId: ORG,
      requestId: 'REQ',
      model: 'suno-v6',
      composerMode: 'advanced',
      prompt: 'Bright acoustic pop',
      vocal: true,
      language: 'ko',
      architect: true,
      lyrics: exactLyrics,
    });

    expect({ ...sent[3], requestId: 'REQ' }).toEqual({
      kind: 'music',
      organizationId: ORG,
      requestId: 'REQ',
      model: 'suno-v6-wild',
      composerMode: 'advanced',
      prompt: 'Experimental electronic groove',
      vocal: true,
      language: 'ko',
      architect: true,
      title: '와일드 트랙',
      careful: true,
    });

    expect({ ...sent[4], requestId: 'REQ' }).toEqual({
      kind: 'music',
      organizationId: ORG,
      requestId: 'REQ',
      model: 'minimax-music-3',
      composerMode: 'advanced',
      prompt: 'Warm neo-soul Rhodes, female vocal',
      vocal: true,
      language: 'ko',
      architect: true,
      title: '모닝 루틴',
      lyrics: '[Verse]\n아침 햇살이 번지면',
      durationSeconds: 30,
    });
  });

  it('calls v2 music.design on 지금 설계하기 and restores original words on 원래 문장으로', async () => {
    const fetchMock = stubFetch();
    const dom = await mountV2();
    await dom.click('[data-sound-v2-mode-option="advanced"]');
    await pickModel(dom, 'minimax-music-3');
    await dom.setValue('[data-sound-prompt]', '따뜻한 아침 커피');
    await dom.click('[data-sound-design-now]');
    await settle();

    const calls = designCalls(fetchMock);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.input).toMatchObject({
      organizationId: ORG,
      model: 'minimax-music-3',
      composerMode: 'advanced',
      prompt: '따뜻한 아침 커피',
      durationSeconds: 60,
    });
    expect(dom.query('[data-sound-design="model"]')).toBeTruthy();
    expect(fieldValue(dom, '[data-sound-prompt]')).toBe(
      'Warm acoustic guitar, gentle brushed drums, uplifting mood',
    );

    await dom.click('[data-sound-design-undo]');
    expect(dom.query('[data-sound-design]')).toBeNull();
    expect(fieldValue(dom, '[data-sound-prompt]')).toBe('따뜻한 아침 커피');
  });

  it('blocks create button, submit, Ctrl+Enter, and Cmd+Enter when allowance is closed', async () => {
    const fetchMock = stubFetch();
    const closedAllowance: StudioAllowanceView = allowance({ capKrw: 0, usedKrw: 0 });
    const dom = await mountV2({ initialAllowance: closedAllowance });
    await dom.setValue('[data-sound-prompt]', '차분한 피아노');
    expect(dom.query('[data-sound-create]')!.hasAttribute('disabled')).toBe(true);

    await pressCreate(dom);
    await dom.submit('[data-sound-composer-v2]');
    await commandEnter(dom, 'ctrlKey');
    await commandEnter(dom, 'metaKey');
    expect(jobCreateCalls(fetchMock)).toHaveLength(0);
    expect(dom.query('[data-studio-allowance-notice="closed"]')).toBeTruthy();
  });

  it('renders single MiniMax row (.wav download), failed draft line, and restores settings on Make similar', async () => {
    const mmJob: StudioJobView = {
      id: '00000000-0000-4000-8000-000000004001',
      kind: 'music',
      status: 'succeeded',
      model: 'minimax-music-3',
      prompt: '따뜻한 로즈 피아노',
      finalPrompt: null,
      music: {
        title: '모닝 루틴',
        vocal: true,
        mode: 'custom',
        careful: false,
        lyrics: '[Verse]\n아침 햇살',
        composerMode: 'advanced',
        durationSeconds: 42,
      },
      expected: 1,
      aspect: null,
      resolution: null,
      seconds: null,
      audio: null,
      references: [],
      parentOutputId: null,
      parentAssetId: null,
      box: null,
      method: null,
      keep: [],
      change: null,
      outputs: [
        {
          id: '00000000-0000-4000-8000-000000005001',
          jobId: '00000000-0000-4000-8000-000000004001',
          kind: 'audio',
          url: '/media/mm.wav',
          thumbUrl: null,
          width: null,
          height: null,
          seconds: 42,
          draft: false,
          savedAssetId: null,
          waveform: [0.2, 0.5, 0.8],
          createdAt: '2026-11-29T00:00:00.000Z',
        },
      ],
      estimateKrw: 260,
      errorCode: null,
      createdAt: '2026-11-29T00:00:00.000Z',
      finishedAt: '2026-11-29T00:01:00.000Z',
    };

    const draftFailedJob: StudioJobView = {
      ...mmJob,
      id: '00000000-0000-4000-8000-000000004002',
      status: 'failed',
      outputs: [],
      errorCode: 'failed',
      lyricsDraftFailed: 'draft',
      createdAt: '2026-11-29T00:02:00.000Z',
      finishedAt: '2026-11-29T00:02:10.000Z',
    };

    const dom = await mountV2({ initialJobs: [draftFailedJob, mmJob] });

    // Failed MiniMax lyric draft line appears on PendingRow.
    expect(dom.query('[data-sound-run="failed"]')?.textContent).toContain(dict.studioSoundV2.errors.lyricsDraftFailed);

    // Single MiniMax row shows no " · A", and download uses ".wav".
    const trackRow = dom.query('[data-sound-tracks] [data-sound-row]')!;
    expect(trackRow.textContent).toContain('모닝 루틴');
    expect(trackRow.textContent).not.toContain('모닝 루틴 · A');

    await dom.click('[data-sound-open]');
    expect(dom.query('[data-sound-download]')?.getAttribute('download')).toBe('모닝 루틴.wav');

    // Make similar restores model, mode, vocal, lyrics, prompt, title, and MiniMax duration 42.
    await dom.click('[data-sound-more]');
    await dom.click('[data-sound-similar]');
    await settle();

    expect(dom.query('[data-sound-model]')?.getAttribute('data-sound-model')).toBe('minimax-music-3');
    expect(dom.query('[data-sound-v2-mode]')?.getAttribute('data-sound-v2-mode')).toBe('advanced');
    expect(dom.query('[data-sound-instrumental]')?.getAttribute('data-sound-instrumental')).toBe('off');
    expect(dom.query('[data-sound-style-count]')?.textContent).toBe('10 / 2000');
    expect(fieldValue(dom, '[data-sound-prompt]')).toBe('따뜻한 로즈 피아노');
    expect(fieldValue(dom, '[data-sound-lyrics]')).toBe('[Verse]\n아침 햇살');
    expect(fieldValue(dom, '[data-sound-title-input]')).toBe('모닝 루틴');

    await dom.click('[data-sound-more-toggle]');
    expect(fieldValue(dom, '[data-sound-minimax-duration]')).toBe('42');
  });
});
