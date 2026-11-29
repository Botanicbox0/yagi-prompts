import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { StudioJobView } from '@/lib/brand-studio/contracts';
import { jobView } from '@/lib/brand-studio/repo';
import { musicTracks } from '@/lib/brand-studio/sound/library';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { studioSoundEn, studioSoundKo } from '@/messages/studio-sound';
import { studioSoundV2En, studioSoundV2Ko } from '@/messages/studio-sound-v2';

const ORG = '00000000-0000-4000-8000-0000000000c1';

function flattenLeaves(value: unknown, prefix = ''): Array<[string, string]> {
  if (typeof value === 'string') return [[prefix, value]];
  if (Array.isArray(value)) {
    return value.flatMap((item, idx) => flattenLeaves(item, `${prefix}[${idx}]`));
  }
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
      flattenLeaves(child, prefix ? `${prefix}.${key}` : key),
    );
  }
  return [[prefix, String(value)]];
}

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
}

describe('studioSoundV2 dictionary', () => {
  it('has identical keys, non-empty leaves, and matching placeholders in ko and en', () => {
    const enLeaves = flattenLeaves(studioSoundV2En);
    const koLeaves = flattenLeaves(studioSoundV2Ko);
    const enMap = new Map(enLeaves);
    const koMap = new Map(koLeaves);

    expect([...koMap.keys()].sort()).toEqual([...enMap.keys()].sort());
    for (const [k, v] of enLeaves) {
      expect(v.trim(), `en.${k}`).not.toBe('');
      expect(placeholders(koMap.get(k) ?? ''), k).toEqual(placeholders(v));
    }
    for (const [k, v] of koLeaves) {
      expect(v.trim(), `ko.${k}`).not.toBe('');
    }
    expect(getDictionary('en').studioSoundV2).toEqual(studioSoundV2En);
    expect(getDictionary('ko').studioSoundV2).toEqual(studioSoundV2Ko);
  });

  it('names only the three models and Prompt Architect — never vendors, engines, or internal words', () => {
    const text = [...flattenLeaves(studioSoundV2En), ...flattenLeaves(studioSoundV2Ko)].map(([, v]) => v).join('\n');
    const banned = [
      'Sunra',
      'ElevenLabs',
      'Eleven',
      'Gemini',
      'API',
      'webhook',
      'Max Mode',
      'inspire-mode',
      'custom-mode',
      'text-to-music',
      'endpoint',
      '엔진',
      '공급사',
      '저작권 없는',
      '보장',
      'Slack',
      '슬랙',
      'PLAYBOOK',
      '작가',
      '메이커',
    ];
    for (const word of banned) {
      expect(text, word).not.toContain(word);
    }
    expect(text).not.toMatch(/\bengine\b/i);

    // Strip the three exact model names; bare "Suno" or "MiniMax" must never appear elsewhere.
    const withoutExactModels = text
      .replaceAll('Suno v6 Wild', '')
      .replaceAll('Suno v6', '')
      .replaceAll('MiniMax Music 3.0', '');
    expect(withoutExactModels).not.toMatch(/suno|minimax/i);

    // Existing studioSound dictionary stays clean of the three model names.
    const v1Text = JSON.stringify([studioSoundEn, studioSoundKo]);
    expect(v1Text).not.toMatch(/Suno v6|MiniMax Music 3\.0/);
  });

  it('keeps messages/studio-sound.ts untouched from v1 expectations', () => {
    const v1Src = readFileSync(join(process.cwd(), 'messages/studio-sound.ts'), 'utf8');
    expect(v1Src).not.toContain('MiniMax');
    expect(v1Src).not.toContain('Suno v6');
  });
});

describe('musicTracks single-vs-two naming & v2MusicJobView metadata', () => {
  const audio = (id: string, seconds: number | null) => ({
    id,
    jobId: 'job-1',
    kind: 'audio' as const,
    url: `/media/${id}`,
    thumbUrl: null,
    width: null,
    height: null,
    seconds,
    draft: false,
    savedAssetId: null,
    createdAt: '2026-11-29T00:00:00.000Z',
  });

  const makeJob = (over: Partial<StudioJobView>): StudioJobView =>
    ({
      id: '00000000-0000-4000-8000-000000000901',
      kind: 'music',
      status: 'succeeded',
      model: 'suno-v6',
      prompt: '아침 햇살 피아노',
      finalPrompt: null,
      music: { title: '아침 햇살 피아노', vocal: false, mode: 'describe', careful: false, lyrics: null },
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
      outputs: [audio('out-1', 30)],
      estimateKrw: 160,
      errorCode: null,
      createdAt: '2026-11-29T00:00:00.000Z',
      finishedAt: '2026-11-29T00:01:00.000Z',
      ...over,
    }) as StudioJobView;

  it('names MiniMax single output without " · A", while Suno v6 / Wild and legacy Suno keep letters', () => {
    const minimaxRows = musicTracks(
      ORG,
      [
        makeJob({
          model: 'minimax-music-3',
          music: {
            title: '모닝 루틴',
            vocal: true,
            mode: 'custom',
            careful: false,
            lyrics: '가사',
            composerMode: 'advanced',
            durationSeconds: 45,
          },
          outputs: [audio('mm-1', 45)],
        }),
      ],
      [],
    );
    expect(minimaxRows).toHaveLength(1);
    expect(minimaxRows[0]!.letter).toBeUndefined();
    expect(minimaxRows[0]!.name).toBe('모닝 루틴');
    expect(minimaxRows[0]!.displayName).toBe('모닝 루틴');
    expect(minimaxRows[0]!.model).toBe('minimax-music-3');
    expect(minimaxRows[0]!.composerMode).toBe('advanced');
    expect(minimaxRows[0]!.durationSeconds).toBe(45);

    const wildRows = musicTracks(
      ORG,
      [
        makeJob({
          model: 'suno-v6-wild',
          music: { title: '실험 사운드', vocal: false, mode: 'describe', careful: false, lyrics: null, composerMode: 'simple' },
          outputs: [audio('w-1', 60), audio('w-2', 55)],
        }),
      ],
      [],
    );
    expect(wildRows.map((r) => [r.letter, r.displayName, r.model])).toEqual([
      ['A', '실험 사운드 · A', 'suno-v6-wild'],
      ['B', '실험 사운드 · B', 'suno-v6-wild'],
    ]);

    // Closed/legacy Suno job with 1 output still keeps " · A".
    const legacySingleSuno = musicTracks(ORG, [makeJob({ model: 'suno-v6', outputs: [audio('s-1', 40)] })], []);
    expect(legacySingleSuno.map((r) => [r.letter, r.displayName])).toEqual([['A', '아침 햇살 피아노 · A']]);
  });

  it('maps composerMode and durationSeconds on v2 jobView without changing closed jobView', () => {
    const fakeMedia = {
      publicUrl: (k: string) => `/m/${k}`,
      put: async () => undefined,
      read: async () => new Uint8Array(),
    };
    const v2Row = {
      id: '00000000-0000-4000-8000-000000000902',
      organization_id: ORG,
      kind: 'music',
      status: 'succeeded',
      model: 'minimax-music-3',
      prompt: '30초 광고',
      final_prompt: 'Global Metadata: ...',
      enhance: true,
      params: {
        aspect: null,
        resolution: null,
        seconds: null,
        audio: null,
        count: 1,
        locale: 'ko',
        music: {
          mode: 'describe',
          vocal: false,
          language: 'ko',
          title: '30초 광고',
          careful: false,
          composerMode: 'simple',
          durationSeconds: 30,
          durationSource: 'sentence',
          made: { engine: 'minimax-music3-sunra', endpoint: 'minimax/minimax-music3/text-to-music', terms: 'sound-2026-11-20' },
        },
      },
      work: {},
      estimate_krw: 260,
      usage_krw: 260,
      error_code: null,
      created_at: new Date('2026-11-29T00:00:00.000Z'),
      finished_at: new Date('2026-11-29T00:01:00.000Z'),
    };
    const view = jobView(v2Row as never, [], fakeMedia as never);
    expect(view.model).toBe('minimax-music-3');
    expect(view.music?.composerMode).toBe('simple');
    expect(view.music?.durationSeconds).toBe(30);
  });
});
