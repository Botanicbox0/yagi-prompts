import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SoundStudio, type SoundStudioProps } from '@/components/brand-studio/sound/sound-studio';
import { SOUND_ATTACHMENTS_OPEN } from '@/components/brand-studio/sound/v2/music-composer-v2';
import {
  SOUND_UPLOAD_CONSENT_VERSION,
  SOUND_VOICE_ATTACHMENT_ENABLED,
  type StudioJobView,
} from '@/lib/brand-studio/contracts';
import type { SoundTrackView } from '@/lib/brand-studio/sound/library';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { mountDom, type MountedDom } from '@/tests/brands/_dom-harness';
import { ORG, allowance } from '@/tests/brand-studio/ui/fixtures';

const dict = getDictionary('ko');
const UPLOADED_ASSET_ID = '00000000-0000-4000-8000-000000004001';
const MADE_OUTPUT_ID = '00000000-0000-4000-8000-000000004002';
const MADE_JOB_ID = '00000000-0000-4000-8000-000000004003';
const UPLOADED_ASSET_2_ID = '00000000-0000-4000-8000-000000004004';
const MADE_OUTPUT_2_ID = '00000000-0000-4000-8000-000000004005';
const MADE_OUTPUT_3_ID = '00000000-0000-4000-8000-000000004006';
const MADE_OUTPUT_4_ID = '00000000-0000-4000-8000-000000004007';

function uploadedTrack(assetId: string, name: string): SoundTrackView {
  return {
    key: `asset:${assetId}`,
    assetId,
    tab: 'music',
    source: 'upload',
    name,
    displayName: name,
    liked: false,
    seconds: 32,
    streamUrl: `/api/brand-studio/compose?organizationId=${ORG}&source=asset&id=${assetId}`,
    createdAt: '2026-11-29T00:00:00.000Z',
  };
}

function madeJob(jobId: string, outputId: string, title: string): StudioJobView {
  return {
    id: jobId,
    kind: 'music',
    status: 'succeeded',
    model: 'suno-v6',
    prompt: 'Sunny pop groove',
    finalPrompt: null,
    music: { title, vocal: true, mode: 'describe', careful: false, lyrics: null },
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
        id: outputId,
        jobId,
        kind: 'audio',
        url: `/api/brand-studio/compose?organizationId=${ORG}&source=output&id=${outputId}`,
        thumbUrl: null,
        width: null,
        height: null,
        seconds: 28,
        draft: false,
        savedAssetId: null,
        createdAt: '2026-11-29T00:00:00.000Z',
      },
    ],
    estimateKrw: 160,
    errorCode: null,
    createdAt: '2026-11-29T00:00:00.000Z',
    finishedAt: '2026-11-29T00:01:00.000Z',
  } as StudioJobView;
}

function studioProps(overrides: Partial<SoundStudioProps> = {}): SoundStudioProps {
  return {
    organizationId: ORG,
    organizationName: 'Fixture brand',
    locale: 'ko',
    copy: dict.studioSound,
    creditsCopy: dict.brandStudio.credits,
    billingCopy: dict.brandBilling.customer,
    initialTab: 'music',
    initialTracks: [
      uploadedTrack(UPLOADED_ASSET_ID, 'summer-demo.wav'),
      uploadedTrack(UPLOADED_ASSET_2_ID, 'winter-demo.mp3'),
    ],
    initialJobs: [
      madeJob(MADE_JOB_ID, MADE_OUTPUT_ID, 'Bright Morning'),
      madeJob('00000000-0000-4000-8000-000000004011', MADE_OUTPUT_2_ID, 'City Pulse'),
      madeJob('00000000-0000-4000-8000-000000004012', MADE_OUTPUT_3_ID, 'Velvet Hook'),
      madeJob('00000000-0000-4000-8000-000000004013', MADE_OUTPUT_4_ID, 'Fourth Track'),
    ],
    initialVideos: [],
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

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function pressCreate(dom: MountedDom) {
  const btn = dom.query('[data-sound-create]')!;
  await dom.click(btn);
  if (!btn.hasAttribute('disabled')) await dom.submit('[data-sound-composer-v2]');
  await settle();
}

const mounted: MountedDom[] = [];
async function mountV2(overrides: Partial<SoundStudioProps> = {}) {
  if (typeof globalThis.requestAnimationFrame !== 'function') {
    vi.stubGlobal('requestAnimationFrame', (cb: (time: number) => void) => {
      cb(0);
      return 0;
    });
  }
  await import('@/components/brand-studio/sound/v2/music-composer-v2');
  const dom = await mountDom(<SoundStudio {...studioProps(overrides)} />);
  mounted.push(dom);
  for (let i = 0; i < 6 && !dom.query('[data-sound-composer-v2]'); i += 1) {
    await settle();
  }
  expect(dom.query('[data-sound-composer-v2]')).toBeTruthy();
  return dom;
}

function stubStudioFetch(opts: { readFails?: boolean } = {}) {
  const calls: Array<{ url: string; body: { operation?: string; input?: Record<string, unknown> } }> = [];
  const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
    const rawBody = init?.body ? JSON.parse(String(init.body)) : {};
    calls.push({ url: String(url), body: rawBody });
    if (rawBody.operation === 'sound.read') {
      if (opts.readFails) {
        return { ok: false, status: 500, json: async () => ({ ok: false, code: 'failed' }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          cached: false,
          reading: {
            purpose: rawBody.input?.purpose ?? 'audio',
            version: 'v1',
            summary: {
              ko: 'city pop · 약 118 BPM · electric piano · 여성 보컬 포함',
              en: 'city pop · ~118 BPM · electric piano · female vocals',
            },
          },
        }),
      };
    }
    if (rawBody.operation === 'music.design') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          design: {
            mode: 'describe',
            style: 'City pop synth groove with electric piano',
            title: 'Summer Glow',
            notes: null,
            source: 'model',
          },
        }),
      };
    }
    if (rawBody.operation === 'job.create') {
      return { ok: false, status: 400, json: async () => ({ ok: false, code: 'failed' }) };
    }
    return { ok: false, status: 400, json: async () => ({ ok: false, code: 'failed' }) };
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, calls };
}

afterEach(async () => {
  while (mounted.length) await mounted.pop()?.unmount();
  vi.unstubAllGlobals();
});

describe('Attach row UI (B5)', () => {
  it('shows + Audio and + Voice in Simple, shows + Inspo in Advanced too when SOUND_VOICE_ATTACHMENT_ENABLED is true', async () => {
    expect(SOUND_ATTACHMENTS_OPEN).toBe(true);
    expect(SOUND_VOICE_ATTACHMENT_ENABLED).toBe(true);
    stubStudioFetch();
    const dom = await mountV2();

    // Simple mode (vocal default): + Audio present, + Voice present, + Inspo absent
    expect(dom.query('[data-sound-attach-row]')).toBeTruthy();
    expect(dom.query('[data-sound-attach-audio]')).toBeTruthy();
    expect(dom.query('[data-sound-attach-voice]')).toBeTruthy();
    expect(dom.query('[data-sound-attach-inspo]')).toBeNull();

    // Switch to Advanced: + Audio, + Voice, and + Inspo present
    await dom.click('[data-sound-v2-mode-option="advanced"]');
    expect(dom.query('[data-sound-attach-audio]')).toBeTruthy();
    expect(dom.query('[data-sound-attach-voice]')).toBeTruthy();
    expect(dom.query('[data-sound-attach-inspo]')).toBeTruthy();
  });

  it('hides + Voice when instrumental is switched ON and when voiceAttachmentEnabled is explicitly false', async () => {
    const { MusicComposerV2 } = await import('@/components/brand-studio/sound/v2/music-composer-v2');
    const dom = await mountDom(
      <MusicComposerV2
        organizationId={ORG}
        locale="ko"
        copy={dict.studioSound}
        v2Copy={dict.studioSoundV2}
        amountTemplate={dict.brandStudio.credits.amount}
        busy={false}
        showExamples={false}
        maxMode={false}
        videos={[]}
        libraryTracks={[]}
        error={null}
        onClearError={() => undefined}
        onCreate={() => undefined}
        onDesign={async () => ({ error: 'unused' })}
        onDraft={async () => ({ error: 'unused' })}
      />,
    );
    mounted.push(dom);
    expect(dom.query('[data-sound-attach-voice]')).toBeTruthy();
    await dom.click('[data-sound-instrumental]');
    expect(dom.query('[data-sound-attach-voice]')).toBeNull();
    await dom.click('[data-sound-instrumental]');
    expect(dom.query('[data-sound-attach-voice]')).toBeTruthy();

    const offDom = await mountDom(
      <MusicComposerV2
        organizationId={ORG}
        locale="ko"
        copy={dict.studioSound}
        v2Copy={dict.studioSoundV2}
        amountTemplate={dict.brandStudio.credits.amount}
        busy={false}
        showExamples={false}
        maxMode={false}
        videos={[]}
        libraryTracks={[]}
        voiceAttachmentEnabled={false}
        error={null}
        onClearError={() => undefined}
        onCreate={() => undefined}
        onDesign={async () => ({ error: 'unused' })}
        onDraft={async () => ({ error: 'unused' })}
      />,
    );
    mounted.push(offDom);
    expect(offDom.query('[data-sound-attach-voice]')).toBeNull();
  });

  it('attaches audio from library, shows 1-line reading chip + (i) tip, and sends attachments with IDs only on music.design & job.create', async () => {
    const { calls } = stubStudioFetch();
    const dom = await mountV2();

    // Open + Audio picker -> pick summer-demo.wav from library
    await dom.click('[data-sound-attach-audio]');
    expect(dom.query('[data-sound-attach-picker="audio"]')).toBeTruthy();
    await dom.click(`[data-sound-pick-audio="${UPLOADED_ASSET_ID}"]`);
    await settle();

    // Chip renders filename + reading line
    const chip = dom.query('[data-sound-chip="audio"]');
    expect(chip).toBeTruthy();
    expect(chip?.getAttribute('data-reading-state')).toBe('ready');
    expect(chip?.textContent).toContain('summer-demo.wav');
    expect(dom.query('[data-sound-reading-line="audio"]')?.textContent).toContain('city pop');

    // Simple mode submit sends attachments with assetId + purpose ONLY (no summary text!)
    await dom.setValue('[data-sound-prompt]', '30초 스킨케어 음악');
    await pressCreate(dom);

    const createCall = calls.find((c) => c.body.operation === 'job.create')!;
    expect(createCall.body.input?.attachments).toEqual([{ purpose: 'audio', assetId: UPLOADED_ASSET_ID }]);
    expect(JSON.stringify(createCall.body.input?.attachments)).not.toContain('city pop');

    // Switch to Advanced, add studio-made Inspo (0 sound.read calls), verify max 3 cap, and run music.design
    const readCountBeforeInspo = calls.filter((c) => c.body.operation === 'sound.read').length;
    await dom.click('[data-sound-v2-mode-option="advanced"]');
    for (const outId of [MADE_OUTPUT_ID, MADE_OUTPUT_2_ID, MADE_OUTPUT_3_ID]) {
      await dom.click('[data-sound-attach-inspo]');
      await dom.click(`[data-sound-pick-inspo="${outId}"]`);
    }
    expect(calls.filter((c) => c.body.operation === 'sound.read').length).toBe(readCountBeforeInspo);
    expect(dom.queryAll('[data-sound-chip="inspo"]').length).toBe(3);

    // 4th inspo option is disabled when 3 are attached
    await dom.click('[data-sound-attach-inspo]');
    expect(dom.query(`[data-sound-pick-inspo="${MADE_OUTPUT_4_ID}"]`)?.hasAttribute('disabled')).toBe(true);
    await dom.click('[data-sound-picker-close]');

    // Design now sends attachments (IDs only) to music.design
    await dom.setValue('[data-sound-card="styles"] [data-sound-prompt]', 'Clean synth pop');
    await dom.click('[data-sound-design-now]');
    await settle();

    const designCall = calls.find((c) => c.body.operation === 'music.design')!;
    expect(designCall.body.input?.attachments).toEqual([
      { purpose: 'audio', assetId: UPLOADED_ASSET_ID },
      { purpose: 'inspo', outputId: MADE_OUTPUT_ID },
      { purpose: 'inspo', outputId: MADE_OUTPUT_2_ID },
      { purpose: 'inspo', outputId: MADE_OUTPUT_3_ID },
    ]);
  });

  it('never disables Create and omits failed attachment IDs when sound.read fails', async () => {
    const { calls } = stubStudioFetch({ readFails: true });
    const dom = await mountV2();

    await dom.click('[data-sound-attach-audio]');
    await dom.click(`[data-sound-pick-audio="${UPLOADED_ASSET_ID}"]`);
    await settle();

    const chip = dom.query('[data-sound-chip="audio"]');
    expect(chip?.getAttribute('data-reading-state')).toBe('failed');
    expect(dom.query('[data-sound-chip-retry="audio"]')).toBeTruthy();

    await dom.setValue('[data-sound-prompt]', '30초 밝은 비트');
    const createBtn = dom.query('[data-sound-create]');
    expect(createBtn?.hasAttribute('disabled')).toBe(false);
    await pressCreate(dom);

    const createCall = calls.find((c) => c.body.operation === 'job.create')!;
    expect(createCall.body.input?.attachments).toBeUndefined();

    // Removing the failed chip removes it from the UI
    await dom.click('[data-sound-chip-remove="audio"]');
    expect(dom.query('[data-sound-chip="audio"]')).toBeNull();
  });

  it('gates audio upload on the consent checkbox before calling onUploadAudio and sound.read', async () => {
    const onUploadAudio = vi.fn(async () => ({ assetId: UPLOADED_ASSET_ID, name: 'fresh.wav' }));
    const onReadSound = vi.fn(async () => ({
      cached: false,
      reading: {
        purpose: 'audio' as const,
        version: 'v1',
        summary: { ko: 'indie rock · 약 120 BPM · guitar · 연주곡', en: 'indie rock · ~120 BPM · guitar · instrumental' },
      },
    }));
    const { MusicComposerV2 } = await import('@/components/brand-studio/sound/v2/music-composer-v2');
    const dom = await mountDom(
      <MusicComposerV2
        organizationId={ORG}
        locale="ko"
        copy={dict.studioSound}
        v2Copy={dict.studioSoundV2}
        amountTemplate={dict.brandStudio.credits.amount}
        busy={false}
        showExamples={false}
        maxMode={false}
        videos={[]}
        libraryTracks={[]}
        error={null}
        onClearError={() => undefined}
        onCreate={() => undefined}
        onDesign={async () => ({ error: 'unused' })}
        onDraft={async () => ({ error: 'unused' })}
        onUploadAudio={onUploadAudio}
        onReadSound={onReadSound}
      />,
    );
    mounted.push(dom);

    await dom.click('[data-sound-attach-audio]');
    expect(dom.query('[data-sound-upload-pane]')).toBeTruthy();

    // Clicking upload before consent reveals hint and does NOT call onUploadAudio
    await dom.click('[data-sound-upload-trigger]');
    expect(dom.query('[data-sound-upload-consent-hint]')).toBeTruthy();
    expect(onUploadAudio).not.toHaveBeenCalled();

    // Check consent and simulate file selection
    const consentBox = dom.query('[data-sound-upload-consent]') as unknown as HTMLInputElement;
    consentBox.checked = true;
    await dom.click('[data-sound-upload-consent]');
    const fileInput = dom.query('[data-sound-upload-file]') as unknown as HTMLInputElement;
    const fakeFile = new File([new Uint8Array([1, 2, 3])], 'fresh.wav', { type: 'audio/wav' });
    await act(async () => {
      Object.defineProperty(fileInput, 'files', { value: [fakeFile], configurable: true });
      const changeEvent = {
        type: 'change',
        bubbles: true,
        cancelable: true,
        defaultPrevented: false,
        cancelBubble: false,
        target: null as unknown,
        currentTarget: null as unknown,
        preventDefault() {
          changeEvent.defaultPrevented = true;
        },
        stopPropagation() {
          changeEvent.cancelBubble = true;
        },
        stopImmediatePropagation() {
          changeEvent.cancelBubble = true;
        },
      };
      fileInput.dispatchEvent(changeEvent as unknown as Event);
    });
    await settle();

    expect(onUploadAudio).toHaveBeenCalledTimes(1);
    expect(onReadSound).toHaveBeenCalledWith({
      assetId: UPLOADED_ASSET_ID,
      purpose: 'audio',
      consent: { confirmed: true, version: SOUND_UPLOAD_CONSENT_VERSION },
    });
  });

  it('recovers consent inline when sound.read returns invalid on a legacy uploaded library track', async () => {
    const onReadSound = vi.fn(async (input: { assetId: string; purpose: 'audio' | 'voice'; consent?: { confirmed: true; version: string } }) => {
      if (!input.consent?.confirmed) {
        return { error: dict.studioSoundV2.attach.readFailed, code: 'invalid' };
      }
      return {
        cached: false,
        reading: {
          purpose: 'audio' as const,
          version: 'v1',
          summary: { ko: 'city pop · 약 118 BPM · 연주곡', en: 'city pop · ~118 BPM · instrumental' },
        },
      };
    });
    const { MusicComposerV2 } = await import('@/components/brand-studio/sound/v2/music-composer-v2');
    const dom = await mountDom(
      <MusicComposerV2
        organizationId={ORG}
        locale="ko"
        copy={dict.studioSound}
        v2Copy={dict.studioSoundV2}
        amountTemplate={dict.brandStudio.credits.amount}
        busy={false}
        showExamples={false}
        maxMode={false}
        videos={[]}
        libraryTracks={[uploadedTrack(UPLOADED_ASSET_ID, 'legacy-demo.wav')]}
        error={null}
        onClearError={() => undefined}
        onCreate={() => undefined}
        onDesign={async () => ({ error: 'unused' })}
        onDraft={async () => ({ error: 'unused' })}
        onReadSound={onReadSound}
      />,
    );
    mounted.push(dom);

    await dom.click('[data-sound-attach-audio]');
    await dom.click(`[data-sound-pick-audio="${UPLOADED_ASSET_ID}"]`);
    await settle();

    expect(dom.query('[data-sound-chip="audio"]')?.getAttribute('data-reading-state')).toBe('failed');
    expect(dom.query('[data-sound-chip-consent="audio"]')).toBeTruthy();

    // Retry before ticking consent shows hint and skips call
    await dom.click('[data-sound-chip-retry="audio"]');
    expect(dom.query('[data-sound-chip-consent-hint="audio"]')).toBeTruthy();
    expect(onReadSound).toHaveBeenCalledTimes(1);

    const consentBox = dom.query('[data-sound-chip-consent="audio"]') as unknown as HTMLInputElement;
    consentBox.checked = true;
    await dom.click('[data-sound-chip-consent="audio"]');
    await dom.click('[data-sound-chip-retry="audio"]');
    await settle();

    expect(onReadSound).toHaveBeenCalledTimes(2);
    expect(onReadSound).toHaveBeenLastCalledWith({
      assetId: UPLOADED_ASSET_ID,
      purpose: 'audio',
      consent: { confirmed: true, version: SOUND_UPLOAD_CONSENT_VERSION },
    });
    expect(dom.query('[data-sound-chip="audio"]')?.getAttribute('data-reading-state')).toBe('ready');
  });

  it('shows used reference attachments inside the track sent panel when toggled open', async () => {
    const jobWithAttachments: StudioJobView = {
      ...madeJob(MADE_JOB_ID, MADE_OUTPUT_ID, 'With Ref'),
      finalPrompt: 'Upbeat city pop commercial groove',
      music: {
        title: 'With Ref',
        vocal: false,
        mode: 'describe',
        careful: false,
        lyrics: null,
        composerMode: 'simple',
        attachments: [
          {
            purpose: 'audio',
            assetId: UPLOADED_ASSET_ID,
            name: 'summer-demo.wav',
            summary: 'city pop · 약 118 BPM · 연주곡',
          },
        ],
      },
    };
    const dom = await mountV2({ initialJobs: [jobWithAttachments], initialTracks: [] });
    await dom.click(`[data-sound-row="${MADE_OUTPUT_ID}"] [data-sound-open]`);
    await dom.click(`[data-sound-row="${MADE_OUTPUT_ID}"] [data-sound-more]`);
    await dom.click(`[data-sound-row="${MADE_OUTPUT_ID}"] [data-sound-sent-toggle]`);

    const panel = dom.query('[data-sound-sent-attachments]');
    expect(panel).toBeTruthy();
    expect(panel?.textContent).toContain(dict.studioSoundV2.attach.sentLabel);
    expect(panel?.textContent).toContain('summer-demo.wav');
  });
});
