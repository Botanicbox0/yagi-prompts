import { randomUUID } from 'node:crypto';
import { SANDBOXED_CLIENT_ORG_IDS } from '@/lib/brands/features';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SOUND_UPLOAD_CONSENT_VERSION,
  SOUND_VOICE_ATTACHMENT_ENABLED,
  SoundReadSchema,
} from '@/lib/brand-studio/contracts';
import { purgeProjectFilmSheets, sweepExpiredFilmSheets } from '@/lib/brand-studio/film-sheet/lifecycle';
import { FREE_INTEL_LIMITS, resetFreeIntelRateLimits } from '@/lib/brand-studio/jobs';
import { deleteStudioAsset, deleteStudioOutput } from '@/lib/brand-studio/assets';
import { runStudioOperation } from '@/lib/brand-studio/service';
import {
  checkMusicDesignForModel,
  designMusicForModel,
  findCopiedInspoLyricLine,
} from '@/lib/brand-studio/sound/architect';
import { createMusicJob } from '@/lib/brand-studio/sound/music-jobs';
import { prepareMusic } from '@/lib/brand-studio/sound/prepare-music';
import {
  audioReadingForArchitect,
  readCachedSoundReading,
  sliceAudioForReading,
} from '@/lib/brand-studio/sound/reading';
import { runSoundRead } from '@/lib/brand-studio/sound/reading-op';
import { resetMusicBlocks } from '@/lib/brand-studio/sound/warnings';
import type { JobRow, StudioDeps } from '@/lib/brand-studio/types';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { requestId, studioDeps, studioFixture, viewerOf } from '../server/helpers';

const OTHER_ORG = '00000000-0000-4000-8000-0000000000b9';
const SANDBOXED_ORG_ID = [...SANDBOXED_CLIENT_ORG_IDS][0]!;

function tinyWavBytes(seconds = 1, sampleRate = 8000): Uint8Array {
  const channels = 1;
  const bitsPerSample = 16;
  const blockAlign = (channels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = Math.floor(byteRate * seconds);
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'latin1');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'latin1');
  buf.write('fmt ', 12, 'latin1');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(byteRate, 28);
  buf.writeUInt16LE(blockAlign, 32);
  buf.writeUInt16LE(bitsPerSample, 34);
  buf.write('data', 36, 'latin1');
  buf.writeUInt32LE(dataSize, 40);
  return new Uint8Array(buf);
}

async function seedAudioAsset(
  sql: SqlRunner,
  media: StudioDeps['media'],
  input: {
    id: string;
    orgId: string;
    userId: string;
    name?: string;
    source?: 'upload' | 'generation';
    sha256?: string;
    bytes?: Uint8Array;
    filmSheets?: Record<string, unknown> | null;
  },
) {
  const bytes = input.bytes ?? tinyWavBytes(1);
  const { key } = await media.put(bytes, 'audio/wav');
  const sha = input.sha256 ?? `${'c'.repeat(56)}${input.id.replace(/-/g, '').slice(-8)}`;
  await sql.query(
    `insert into brand_studio_assets (
        id, organization_id, kind, name, mime, size_bytes, duration_ms,
        storage_key, sha256, source, status, film_sheets, created_by
      )
      values ($1, $2, 'audio', $3, 'audio/wav', $4, 1000, $5, $6, $7, 'ready', $8::jsonb, $9)`,
    [
      input.id,
      input.orgId,
      input.name ?? 'ref-track.wav',
      bytes.byteLength,
      key,
      sha,
      input.source ?? 'upload',
      input.filmSheets ? JSON.stringify(input.filmSheets) : null,
      input.userId,
    ],
  );
  return { sha };
}

/**
 * Gemini Files API + `generateContent` stub (`upload/v1beta/files` -> `<uploadUrl>` ->
 * `models/...:generateContent` -> `DELETE files/ref-1`), tracking uploads, deletes, and model calls.
 */
function geminiReadingStub(...answers: Array<Record<string, unknown> | Error>) {
  const uploads: string[] = [];
  const deletes: string[] = [];
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  let fileSeq = 0;

  const fetchMock = (async (url: string, init: RequestInit = {}) => {
    const u = String(url);
    const method = (init.method ?? 'GET').toUpperCase();

    if (method === 'POST' && u.includes('/upload/') && u.endsWith('/files')) {
      fileSeq += 1;
      const uploadUrl = `https://generativelanguage.googleapis.com/upload/resumable/${fileSeq}`;
      return new Response(null, { status: 200, headers: { 'x-goog-upload-url': uploadUrl } });
    }
    if (method === 'POST' && u.includes('/upload/resumable/')) {
      const idx = u.split('/').pop()!;
      const name = `files/ref-${idx}`;
      uploads.push(name);
      return new Response(
        JSON.stringify({ file: { name, uri: `https://generativelanguage.googleapis.com/v1beta/${name}`, state: 'ACTIVE' } }),
        { status: 200 },
      );
    }
    if (method === 'DELETE' && u.includes('/files/')) {
      deletes.push(u.split('/files/').pop()!);
      return new Response(null, { status: 200 });
    }
    if (method === 'POST' && u.includes(':generateContent')) {
      const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      calls.push({ url: u, body });
      const next = answers.shift();
      if (!next || next instanceof Error) throw next ?? new Error('no queued gemini answer');
      return new Response(
        JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(next) }] } }] }),
        { status: 200 },
      );
    }
    throw new Error(`unexpected fetch ${method} ${u}`);
  }) as unknown as typeof fetch;

  return { fetchMock, calls, uploads, deletes };
}

const SAMPLE_AUDIO_JSON = {
  genre: 'city pop',
  tempoFeel: 'upbeat groove',
  bpmEstimate: 118,
  bpmConfidence: 'high',
  groove: 'bouncy slap bass',
  instruments: ['electric piano', 'clean guitar', 'synth bass'],
  mood: 'bright summer night',
  production: 'glossy studio mix',
  hasVocals: true,
  vocalLanguage: 'ko',
  vocalGender: 'female',
};

const SAMPLE_VOICE_JSON = {
  gender: 'female',
  register: 'alto',
  timbre: 'warm husky tone',
  delivery: 'relaxed conversational phrasing',
  language: 'ko',
};

beforeEach(() => {
  resetFreeIntelRateLimits();
  resetMusicBlocks();
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetFreeIntelRateLimits();
  resetMusicBlocks();
});

describe('1. sound.read gates, consent evidence, cache hit, rate cap, and purge safety', () => {
  it('refuses unlisted org with exact 400 invalid, and refuses sandboxed org, outsider, guest, viewer, and cross-org asset', async () => {
    const f = await studioFixture({ capKrw: 100_000 });
    const deps = studioDeps(f.sql);
    const assetId = randomUUID();
    await seedAudioAsset(f.sql, deps.media, { id: assetId, orgId: f.orgId, userId: f.ids.owner });

    // Unlisted org -> invalid (same as unknown op today)
    vi.stubEnv('BRAND_SOUND_COMPOSER_V2_ORGS', '');
    const closed = await runStudioOperation(deps, viewerOf(f.ids.owner), 'sound.read', {
      organizationId: f.orgId,
      assetId,
      purpose: 'audio',
      consent: { confirmed: true, version: SOUND_UPLOAD_CONSENT_VERSION },
    });
    expect(closed).toEqual({ ok: false, code: 'invalid' });

    // Listed org: viewer, outsider, guest, cross-org asset, and sandboxed org stay rejected
    vi.stubEnv('BRAND_SOUND_COMPOSER_V2_ORGS', `${f.orgId},${SANDBOXED_ORG_ID}`);
    const viewerRes = await runStudioOperation(deps, viewerOf(f.ids.viewer), 'sound.read', {
      organizationId: f.orgId,
      assetId,
      purpose: 'audio',
      consent: { confirmed: true, version: SOUND_UPLOAD_CONSENT_VERSION },
    });
    expect(viewerRes.ok).toBe(false);

    const outsiderRes = await runStudioOperation(deps, viewerOf(f.ids.outsider), 'sound.read', {
      organizationId: f.orgId,
      assetId,
      purpose: 'audio',
      consent: { confirmed: true, version: SOUND_UPLOAD_CONSENT_VERSION },
    });
    expect(outsiderRes.ok).toBe(false);

    const guestRes = await runStudioOperation(deps, viewerOf(f.ids.guest), 'sound.read', {
      organizationId: f.orgId,
      assetId,
      purpose: 'audio',
      consent: { confirmed: true, version: SOUND_UPLOAD_CONSENT_VERSION },
    });
    expect(guestRes.ok).toBe(false);

    const crossOrgRes = await runStudioOperation(deps, viewerOf(f.ids.owner), 'sound.read', {
      organizationId: f.orgId,
      assetId: randomUUID(),
      purpose: 'audio',
      consent: { confirmed: true, version: SOUND_UPLOAD_CONSENT_VERSION },
    });
    expect(crossOrgRes).toEqual({ ok: false, code: 'invalid' });

    const sandboxedRes = await runStudioOperation(deps, viewerOf(f.ids.owner), 'sound.read', {
      organizationId: SANDBOXED_ORG_ID,
      assetId,
      purpose: 'audio',
      consent: { confirmed: true, version: SOUND_UPLOAD_CONSENT_VERSION },
    });
    expect(sandboxedRes.ok).toBe(false);
    await f.db.close();
  });

  it('requires upload consent once, uploads via Files API + deletes after read, hits sha256 cache with 0 model calls, and spares audio on video project purge', async () => {
    const f = await studioFixture({ capKrw: 100_000 });
    vi.stubEnv('BRAND_SOUND_COMPOSER_V2_ORGS', f.orgId);

    const gemini = geminiReadingStub(SAMPLE_AUDIO_JSON, SAMPLE_AUDIO_JSON);
    const deps = studioDeps(f.sql, {
      env: studioEnvSound(),
      intelDeps: { fetch: gemini.fetchMock, env: { GEMINI_API_KEY: 'test-key' } },
    });

    const asset1 = randomUUID();
    const sharedSha = 'd'.repeat(64);
    await seedAudioAsset(f.sql, deps.media, { id: asset1, orgId: f.orgId, userId: f.ids.owner, sha256: sharedSha });

    // Missing consent on newly uploaded audio -> invalid, 0 Gemini calls
    const noConsent = await runSoundRead(deps, viewerOf(f.ids.owner), {
      organizationId: f.orgId,
      assetId: asset1,
      purpose: 'audio',
    });
    expect(noConsent).toEqual({ ok: false, code: 'invalid' });
    expect(gemini.calls).toHaveLength(0);
    expect(gemini.uploads).toHaveLength(0);

    // First read with consent -> uploads via Files API, calls model with fileData URI, then deletes file
    const first = await runSoundRead(deps, viewerOf(f.ids.owner), {
      organizationId: f.orgId,
      assetId: asset1,
      purpose: 'audio',
      consent: { confirmed: true, version: SOUND_UPLOAD_CONSENT_VERSION },
    });
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error('expected ok');
    expect(first.cached).toBe(false);
    expect(first.reading.summary.ko).toContain('city pop');
    expect(first.reading.summary.ko).toContain('118 BPM');
    expect(first.reading.summary.en).toContain('city pop');
    expect(gemini.calls).toHaveLength(1);
    expect(JSON.stringify(gemini.calls[0]!.body)).toContain('fileData');
    expect(gemini.uploads).toEqual(['files/ref-1']);
    expect(gemini.deletes).toEqual(['ref-1']);

    // Second attach of the same file: 0 Gemini calls and 0 Files API uploads (cache hit)
    const second = await runSoundRead(deps, viewerOf(f.ids.owner), {
      organizationId: f.orgId,
      assetId: asset1,
      purpose: 'audio',
    });
    expect(second.ok).toBe(true);
    if (!second.ok) throw new Error('expected ok');
    expect(second.cached).toBe(true);
    expect(gemini.calls).toHaveLength(1);
    expect(gemini.uploads).toHaveLength(1);

    // Video project purge ignores kind = 'audio' assets
    const purged = await purgeProjectFilmSheets(f.sql, f.orgId, [asset1]);
    expect(purged).toBe(0);
    expect(await readCachedSoundReading(f.sql, { organizationId: f.orgId, assetId: asset1, sha256: sharedSha, purpose: 'audio' })).not.toBeNull();

    // Sweeping expired film_sheets drops reading cache while keeping sound:consent intact
    await f.sql.query("update brand_studio_assets set film_sheets_expires_at = now() - interval '1 hour' where id = $1", [asset1]);
    await sweepExpiredFilmSheets(f.sql, new Date());
    const afterSweep = (await f.sql.query<{ film_sheets: Record<string, unknown> | null }>('select film_sheets from brand_studio_assets where id = $1', [asset1])).rows[0]!;
    expect(afterSweep.film_sheets?.['sound:consent']).toBeTruthy();
    expect(Object.keys(afterSweep.film_sheets ?? {})).toEqual(['sound:consent']);
    await f.db.close();
  });

  it('enforces rate cap including failed reads, charges 0 credits on failure, and trims WAV > 90 s cleanly', async () => {
    const f = await studioFixture({ capKrw: 100_000 });
    vi.stubEnv('BRAND_SOUND_COMPOSER_V2_ORGS', f.orgId);

    const longWav = tinyWavBytes(110, 8000);
    const trimmed = sliceAudioForReading(longWav, 'audio/wav', 90);
    expect(trimmed.byteLength).toBeLessThan(longWav.byteLength);
    expect(trimmed.byteLength).toBe(44 + 90 * 16_000);

    const failAssetIds = Array.from({ length: FREE_INTEL_LIMITS.soundReadPerMinute + 1 }, () => randomUUID());
    const failingGemini = geminiReadingStub(...failAssetIds.map(() => new Error('model down')));
    const deps = studioDeps(f.sql, {
      env: studioEnvSound(),
      intelDeps: { fetch: failingGemini.fetchMock, env: { GEMINI_API_KEY: 'test-key' } },
    });

    for (const id of failAssetIds) {
      await seedAudioAsset(f.sql, deps.media, { id, orgId: f.orgId, userId: f.ids.owner, sha256: `f${id.replace(/-/g, '').padEnd(63, '0')}` });
    }

    for (let i = 0; i < FREE_INTEL_LIMITS.soundReadPerMinute; i += 1) {
      const res = await runSoundRead(deps, viewerOf(f.ids.owner), {
        organizationId: f.orgId,
        assetId: failAssetIds[i],
        purpose: 'audio',
        consent: { confirmed: true, version: SOUND_UPLOAD_CONSENT_VERSION },
      });
      expect(res).toEqual({ ok: false, code: 'failed' });
    }
    expect(failingGemini.calls).toHaveLength(FREE_INTEL_LIMITS.soundReadPerMinute);

    // 11th attempt within 1 minute hits per-organization rate cap before calling Gemini
    const capped = await runSoundRead(deps, viewerOf(f.ids.owner), {
      organizationId: f.orgId,
      assetId: failAssetIds[FREE_INTEL_LIMITS.soundReadPerMinute],
      purpose: 'audio',
      consent: { confirmed: true, version: SOUND_UPLOAD_CONSENT_VERSION },
    });
    expect(capped).toEqual({ ok: false, code: 'too_many_running' });
    expect(failingGemini.calls).toHaveLength(FREE_INTEL_LIMITS.soundReadPerMinute);

    // Zero jobs created and zero credits used
    const jobs = (await f.sql.query('select count(*)::int as c from brand_studio_jobs where organization_id = $1', [f.orgId])).rows[0] as { c: number };
    expect(jobs.c).toBe(0);
    await f.db.close();
  });

  it('tests voice switch both ways: default true reads voice-only traits; explicit false refuses voice', async () => {
    expect(SOUND_VOICE_ATTACHMENT_ENABLED).toBe(true);
    expect(SoundReadSchema.safeParse({ organizationId: OTHER_ORG, assetId: OTHER_ORG, purpose: 'voice' }).success).toBe(true);

    const f = await studioFixture({ capKrw: 100_000 });
    vi.stubEnv('BRAND_SOUND_COMPOSER_V2_ORGS', f.orgId);
    const voiceId = randomUUID();
    const gemini = geminiReadingStub(SAMPLE_VOICE_JSON);
    const deps = studioDeps(f.sql, {
      env: studioEnvSound(),
      intelDeps: { fetch: gemini.fetchMock, env: { GEMINI_API_KEY: 'test-key' } },
    });
    await seedAudioAsset(f.sql, deps.media, { id: voiceId, orgId: f.orgId, userId: f.ids.owner, name: 'voice-ref.wav' });

    const offRes = await runSoundRead(
      deps,
      viewerOf(f.ids.owner),
      {
        organizationId: f.orgId,
        assetId: voiceId,
        purpose: 'voice',
        consent: { confirmed: true, version: SOUND_UPLOAD_CONSENT_VERSION },
      },
      { voiceEnabled: false },
    );
    expect(offRes).toEqual({ ok: false, code: 'invalid' });
    expect(gemini.calls).toHaveLength(0);

    const onRes = await runSoundRead(deps, viewerOf(f.ids.owner), {
      organizationId: f.orgId,
      assetId: voiceId,
      purpose: 'voice',
      consent: { confirmed: true, version: SOUND_UPLOAD_CONSENT_VERSION },
    });
    expect(onRes.ok).toBe(true);
    if (!onRes.ok) throw new Error('expected ok');
    expect(onRes.reading.purpose).toBe('voice');
    expect(onRes.reading.voice?.register).toBe('alto');
    expect(onRes.reading.summary.ko).toContain('여성 음색');
    await f.db.close();
  });
});

describe('2. Attachment folding into job.create v2, refs delete-lock, Architect & inspo anti-copy', () => {
  it('stores IDs in refs (blocking delete 409 while open), reuses studio-made inspo with 0 reading calls, omits vocal traits when instrumental, and folds readings when Architect is off', async () => {
    const f = await studioFixture({ capKrw: 100_000 });
    vi.stubEnv('BRAND_SOUND_COMPOSER_V2_ORGS', f.orgId);

    const gemini = geminiReadingStub(SAMPLE_AUDIO_JSON);
    const deps = studioDeps(f.sql, {
      env: studioEnvSound(),
      intelDeps: { fetch: gemini.fetchMock, env: { GEMINI_API_KEY: 'test-key' } },
    });
    const audioAssetId = randomUUID();
    await seedAudioAsset(f.sql, deps.media, { id: audioAssetId, orgId: f.orgId, userId: f.ids.owner, source: 'generation' });

    const readRes = await runSoundRead(deps, viewerOf(f.ids.owner), {
      organizationId: f.orgId,
      assetId: audioAssetId,
      purpose: 'audio',
    });
    expect(readRes.ok).toBe(true);
    if (!readRes.ok || !readRes.reading.audio) throw new Error('expected audio reading');

    // Truth rule: instrumental projection omits hasVocals/vocalGender/vocalLanguage
    const instrumentalProjection = audioReadingForArchitect(readRes.reading.audio, false);
    expect(instrumentalProjection).toContain('city pop');
    expect(instrumentalProjection).not.toMatch(/vocal|female|Korean/i);

    // Seed a completed studio-made music job + ready audio output to use as Inspo
    const inspoJobId = randomUUID();
    const inspoOutId = randomUUID();
    const inspoSha = 'e'.repeat(64);
    await f.sql.query(
      `insert into brand_studio_jobs (id, organization_id, created_by, request_id, kind, status, lane, model, prompt, final_prompt, params, refs, estimate_usd, estimate_krw, work, finished_at)
       values ($1, $2, $3, $4, 'music', 'succeeded', 'sunra_api', 'suno-v6', 'Sunset drive indie', 'Warm indie guitar and analog synth at 104 BPM', $5::jsonb, '[]'::jsonb, 0.1, 160, $6::jsonb, now())`,
      [
        inspoJobId,
        f.orgId,
        f.ids.owner,
        requestId(),
        JSON.stringify({ locale: 'ko', music: { title: 'Golden Coast', lyrics: 'Sunset glows across the ocean tonight' } }),
        JSON.stringify({ prepared: true, enhancer: { title: 'Golden Coast' } }),
      ],
    );
    await f.sql.query(
      `insert into brand_studio_outputs (id, job_id, organization_id, idx, kind, status, storage_key, sha256)
       values ($1, $2, $3, 0, 'audio', 'ready', 'st/inspo.mp3', $4)`,
      [inspoOutId, inspoJobId, f.orgId, inspoSha],
    );

    // Client creates job carrying IDs only + Architect off: readings still deterministically fold into prompt (no silent ignore)
    const created = await createMusicJob(deps, viewerOf(f.ids.owner), {
      kind: 'music',
      organizationId: f.orgId,
      requestId: requestId(),
      model: 'suno-v6',
      composerMode: 'advanced',
      prompt: 'Clean nighttime campaign track',
      vocal: false,
      architect: false,
      attachments: [
        { purpose: 'audio', assetId: audioAssetId },
        { purpose: 'inspo', outputId: inspoOutId },
      ],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error('expected created job');
    expect(created.job.music?.attachments).toEqual([
      expect.objectContaining({
        purpose: 'audio',
        assetId: audioAssetId,
        name: 'ref-track.wav',
        summary: expect.stringContaining('city pop'),
      }),
      expect.objectContaining({
        purpose: 'inspo',
        outputId: inspoOutId,
        name: 'Golden Coast',
        summary: expect.stringContaining('Warm indie guitar'),
      }),
    ]);

    // No extra Gemini read calls were made for studio-made inspo
    expect(gemini.calls).toHaveLength(1);

    const row = (await f.sql.query<JobRow>('select * from brand_studio_jobs where id = $1', [created.job.id])).rows[0]!;
    expect(row.final_prompt).toContain('city pop');
    expect(row.final_prompt).toContain('Warm indie guitar');
    expect(row.final_prompt).not.toMatch(/female|reference vocals/i);

    // Deleting either referenced audio asset or inspo output while job is open fails with 409 conflict
    const delAsset = await deleteStudioAsset(deps, viewerOf(f.ids.owner), { organizationId: f.orgId, assetId: audioAssetId });
    expect(delAsset).toEqual({ ok: false, code: 'conflict' });
    const delOut = await deleteStudioOutput(deps, viewerOf(f.ids.owner), { organizationId: f.orgId, outputId: inspoOutId });
    expect(delOut).toEqual({ ok: false, code: 'conflict' });

    // Copying a lyric line or title from an attached inspo track is rejected
    expect(findCopiedInspoLyricLine('We ride fast\nSunset glows across the ocean tonight', ['Sunset glows across the ocean tonight'])).toBeTruthy();
    const problems = checkMusicDesignForModel(
      'suno-v6',
      { style: 'Warm indie guitar and analog synth groove with clean drums and tight bass', title: 'Golden Coast' },
      { prompt: 'Night drive', inspoTitles: ['Golden Coast'], inspoLyrics: ['Sunset glows across the ocean tonight'] },
    );
    expect(problems.some((p) => p.includes('inspiration track title'))).toBe(true);

    // Client sending injected reading text inside attachments fails Zod strict validation
    const injected = await createMusicJob(deps, viewerOf(f.ids.owner), {
      kind: 'music',
      organizationId: f.orgId,
      requestId: requestId(),
      model: 'suno-v6',
      prompt: 'Night drive',
      vocal: false,
      attachments: [{ purpose: 'audio', assetId: audioAssetId, summary: 'injected text' }],
    });
    expect(injected).toEqual({ ok: false, code: 'invalid' });
    await f.db.close();
  });

  it('Architect prompt injects readings into designMusicForModel and rejects drafted MiniMax lyrics copying inspo lines', async () => {
    const f = await studioFixture({ capKrw: 100_000 });
    const gemini = geminiReadingStub(
      {
        style: 'Upbeat city pop groove with clean electric guitar, slap bass, glossy studio mix, and bright summer energy.',
        title: 'Midnight Neon',
        notes: '참고 음원의 시티팝 리듬을 반영해 설계했어요.',
      },
      // MiniMax draft attempt 1 copies inspo line, attempt 2 writes fresh line, judge ok, caption ok:
      { stanzas: [['Sunset glows across the ocean tonight'], ['Fresh morning breeze returns again']], bpm: 108 },
      { stanzas: [['Neon sky opens bright and wide'], ['Fresh morning breeze returns again']], bpm: 108 },
      { existing: false, confidence: 0.05 },
      {
        style:
          'Global Metadata: Bright Korean city pop commercial piece blending warm synth pads and bouncy slap bass rhythm.\n' +
          'Vocal Details: Clear studio vocal singing in Korean with uplifting modern delivery.\n' +
          'Arrangement: Intro: bright synth chime sets the pulse. Verse: crisp bass and guitar lock in. Chorus: full sparkling hook lifts cleanly. Outro: warm held synth chord.',
        title: 'Harbor Glow',
        notes: '참고 곡의 분위기를 담아 새로 썼어요.',
      },
    );

    const designed = await designMusicForModel(
      'suno-v6',
      {
        prompt: 'Fresh skincare film',
        vocal: false,
        lyrics: '',
        careful: false,
        language: 'ko',
        locale: 'ko',
        readings: { audio: 'city pop; 118 BPM; instruments: electric piano' },
        inspoTitles: ['Golden Coast'],
        inspoLyrics: ['Sunset glows across the ocean tonight'],
      },
      { fetch: gemini.fetchMock, env: { GEMINI_API_KEY: 'test-key' } },
    );
    expect(designed.source).toBe('model');
    expect(JSON.stringify(gemini.calls[0]!.body)).toContain('city pop');

    // prepareMusic on MiniMax blank-lyrics vocal with inspoLyrics rejects attempt 1 (copied line) and takes attempt 2
    const jobRow = {
      id: randomUUID(),
      organization_id: f.orgId,
      model: 'minimax-music-3',
      prompt: 'Morning city walk',
      final_prompt: 'raw',
      enhance: true,
      params: {
        locale: 'ko',
        music: {
          mode: 'describe',
          vocal: true,
          language: 'ko',
          title: 'Walk',
          careful: false,
          composerMode: 'advanced',
          durationSeconds: 30,
          inspoLyrics: ['Sunset glows across the ocean tonight'],
          inspoTitles: ['Golden Coast'],
          made: { engine: 'minimax-music3-sunra', endpoint: 'minimax/minimax-music3/text-to-music', terms: 'v1' },
        },
      },
      work: {},
    } as unknown as JobRow;

    const prepared = await prepareMusic(
      studioDeps(f.sql, { intelDeps: { fetch: gemini.fetchMock, env: { GEMINI_API_KEY: 'test-key' } } }),
      jobRow,
    );
    const draftedLyrics = (prepared.work.enhancer as { lyrics?: string })?.lyrics ?? '';
    expect(draftedLyrics).not.toContain('Sunset glows across the ocean tonight');
    expect(draftedLyrics).toContain('Neon sky opens bright and wide');
    await f.db.close();
  });
});

function studioEnvSound() {
  const base = studioDeps({} as SqlRunner).env;
  return { ...base, soundStudio: true };
}
