/**
 * Reference audio & voice reading (`sound.read`, CONTRACT-v2 §B.3).
 *
 * Truth rule: none of the three music models' APIs take audio or voice files. We read the attached
 * file with Gemini (`gemini-4-argon` via `studioGeminiConfig`), store a structured reading on
 * `brand_studio_assets.film_sheets` (14-day TTL, content-hash cached, consent stamp preserved
 * separately under `'sound:consent'`), show a code-built one-line summary to the customer, and
 * feed clean musical/vocal tokens into the Prompt Architect.
 */
import type { GeminiConfig } from '../enhancer/gemini';
import { callGeminiJson, studioGeminiConfig } from '../enhancer/gemini';
import type {
  AudioReading,
  SoundReadingPurpose,
  SoundReadingView,
  VoiceReading,
} from '../contracts';
import {
  SOUND_UPLOAD_CONSENT_VERSION,
  SOUND_VOICE_ATTACHMENT_ENABLED,
} from '../contracts';
import { isFilmSheetExpired, nextFilmSheetExpiry } from '../film-sheet/lifecycle';
import { deleteGeminiMediaFile, geminiAudioMime, uploadGeminiMediaFile } from '../film-sheet/upload';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { LYRICS_DEFAULT_MODEL } from './lyrics-model';
import { namedArtist } from './names';

export { SOUND_UPLOAD_CONSENT_VERSION, SOUND_VOICE_ATTACHMENT_ENABLED };

export const SOUND_READING_VERSION = 'v1';
export const SOUND_READ_MAX_SECONDS = 90;
export const SOUND_READ_TIMEOUT_MS = 35_000;
export const SOUND_CONSENT_KEY = 'sound:consent';

const INTERNAL_READING_TERMS = /\b(suno|sunra|minimax|max[_ ]mode|inspire-mode|custom-mode|api|endpoint|prompt architect|json|gemini)\b/i;

export function isVoiceAttachmentEnabled(override?: boolean): boolean {
  return override ?? SOUND_VOICE_ATTACHMENT_ENABLED;
}

/** Uses the studio's existing Gemini key/base URL with `gemini-4-argon` (zero new env var). */
export function soundReadGeminiConfig(env: Record<string, string | undefined>): GeminiConfig | null {
  const base = studioGeminiConfig(env);
  return base ? { ...base, model: LYRICS_DEFAULT_MODEL } : null;
}

export interface SoundUploadConsentRecord {
  userId: string | null;
  confirmedAt: string;
  version: string;
}

export function soundReadingCacheKey(purpose: SoundReadingPurpose, sha256: string | null | undefined, assetId: string): string {
  const digest = sha256?.trim() ? `sha:${sha256.trim()}` : `id:${assetId}`;
  return `sound:${purpose}:${SOUND_READING_VERSION}:${digest}`;
}

function isMissingColumn(error: unknown): boolean {
  const code = (error as { code?: string; message?: string } | null)?.code;
  const message = (error as { message?: string } | null)?.message ?? '';
  return code === '42703' || /column .* does not exist/i.test(message);
}

/* --------------------------------------------------- 90-second audio slice */

const MPEG1_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const MPEG2_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const SAMPLE_RATES: Readonly<Record<number, readonly number[]>> = {
  3: [44100, 48000, 32000],
  2: [22050, 24000, 16000],
  0: [11025, 12000, 8000],
};

function sliceWavToSeconds(bytes: Uint8Array, maxSeconds: number): Uint8Array {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (b.length < 44 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WAVE') {
    return bytes;
  }
  let at = 12;
  let byteRate = 0;
  let blockAlign = 1;
  while (at + 8 <= b.length) {
    const id = b.toString('latin1', at, at + 4);
    const size = b.readUInt32LE(at + 4);
    if (id === 'fmt ' && at + 22 <= b.length) {
      byteRate = b.readUInt32LE(at + 16);
      blockAlign = Math.max(1, b.readUInt16LE(at + 20));
    }
    if (id === 'data' && byteRate > 0) {
      const available = Math.min(size, b.length - at - 8);
      const maxBytesRaw = Math.floor(byteRate * maxSeconds);
      const maxAligned = maxBytesRaw - (maxBytesRaw % blockAlign);
      if (available <= maxAligned || maxAligned <= 0) return bytes;
      const out = Buffer.allocUnsafe(at + 8 + maxAligned);
      b.copy(out, 0, 0, at + 8 + maxAligned);
      out.writeUInt32LE(out.length - 8, 4);
      out.writeUInt32LE(maxAligned, at + 4);
      return new Uint8Array(out);
    }
    at += 8 + size + (size % 2);
  }
  return bytes;
}

function sliceMp3ToSeconds(bytes: Uint8Array, maxSeconds: number): Uint8Array {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  if (b.length >= 10 && b.toString('latin1', 0, 3) === 'ID3') {
    at = 10 + ((b[6]! & 0x7f) << 21) + ((b[7]! & 0x7f) << 14) + ((b[8]! & 0x7f) << 7) + (b[9]! & 0x7f);
  }
  let elapsed = 0;
  let lastEnd = at;
  let frames = 0;
  while (at + 4 <= b.length) {
    if (!(b[at] === 0xff && (b[at + 1]! & 0xe0) === 0xe0)) {
      at += 1;
      continue;
    }
    const version = (b[at + 1]! >> 3) & 0x03;
    const layer = (b[at + 1]! >> 1) & 0x03;
    const bitrateIdx = b[at + 2]! >> 4;
    const rateIdx = (b[at + 2]! >> 2) & 0x03;
    const padding = (b[at + 2]! >> 1) & 0x01;
    const rates = SAMPLE_RATES[version];
    const kbps = (version === 3 ? MPEG1_BITRATES : MPEG2_BITRATES)[bitrateIdx] ?? 0;
    if (layer !== 1 || version === 1 || !rates || rateIdx > 2 || kbps <= 0) {
      at += 1;
      continue;
    }
    const sampleRate = rates[rateIdx]!;
    const samplesPerFrame = version === 3 ? 1152 : 576;
    const frameSize = Math.floor((samplesPerFrame / 8) * (kbps * 1000) / sampleRate) + padding;
    if (frameSize < 4 || at + frameSize > b.length) break;
    elapsed += samplesPerFrame / sampleRate;
    frames += 1;
    lastEnd = at + frameSize;
    at = lastEnd;
    if (elapsed >= maxSeconds) {
      return bytes.subarray(0, lastEnd);
    }
  }
  return frames > 0 ? bytes : bytes;
}

/** Keeps at most the first `maxSeconds` (default 90 s) for reading, cutting model input tokens without altering storage. */
export function sliceAudioForReading(
  bytes: Uint8Array,
  mime: string,
  maxSeconds: number = SOUND_READ_MAX_SECONDS,
): Uint8Array {
  if (bytes.byteLength === 0) return bytes;
  if (mime === 'audio/wav') return sliceWavToSeconds(bytes, maxSeconds);
  if (mime === 'audio/mpeg') return sliceMp3ToSeconds(bytes, maxSeconds);
  return bytes;
}

/* ----------------------------------------------- constrained schemas & traits */

const AUDIO_READING_SYSTEM = [
  'Listen to the attached audio (first 90 seconds max) and describe ONLY its musical traits in concise English.',
  'Never name any real singer, band, song title, album, film, AI service, or model name.',
  'Set bpmConfidence to "high" ONLY when the pulse is unmistakably steady and clear; otherwise set bpmConfidence to "low" and bpmEstimate to null.',
  'Return JSON matching the schema.',
].join('\n');

const VOICE_READING_SYSTEM = [
  'Listen to the attached audio (first 90 seconds max) and describe ONLY the vocal character (gender, register, timbre, delivery, language) in concise English.',
  'Never claim identity or name any real singer, celebrity, song, service, or model.',
  'Return JSON matching the schema.',
].join('\n');

const AUDIO_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    genre: { type: 'string' },
    tempoFeel: { type: 'string' },
    bpmEstimate: { type: ['integer', 'null'] },
    bpmConfidence: { type: 'string', enum: ['high', 'low'] },
    groove: { type: 'string' },
    instruments: { type: 'array', items: { type: 'string' } },
    mood: { type: 'string' },
    production: { type: 'string' },
    hasVocals: { type: 'boolean' },
    vocalLanguage: { type: 'string', enum: ['ko', 'en', 'other', 'none'] },
    vocalGender: { type: 'string', enum: ['female', 'male', 'mixed', 'unknown'] },
  },
  required: [
    'genre',
    'tempoFeel',
    'bpmEstimate',
    'bpmConfidence',
    'groove',
    'instruments',
    'mood',
    'production',
    'hasVocals',
    'vocalLanguage',
    'vocalGender',
  ],
} as const;

const VOICE_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    gender: { type: 'string', enum: ['female', 'male', 'unknown'] },
    register: { type: 'string', enum: ['soprano', 'alto', 'mezzo', 'tenor', 'baritone', 'bass', 'mid'] },
    timbre: { type: 'string' },
    delivery: { type: 'string' },
    language: { type: 'string', enum: ['ko', 'en', 'other'] },
  },
  required: ['gender', 'register', 'timbre', 'delivery', 'language'],
} as const;

export function cleanReadingToken(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\[\]{}<>"`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
  if (!cleaned || namedArtist(cleaned) || INTERNAL_READING_TERMS.test(cleaned)) return '';
  return cleaned;
}

export function normalizeAudioReading(raw: unknown): AudioReading | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const genre = cleanReadingToken(r.genre, 40) || 'modern pop';
  const tempoFeel = cleanReadingToken(r.tempoFeel, 30) || 'mid-tempo';
  const bpmConfidence: 'high' | 'low' = r.bpmConfidence === 'high' ? 'high' : 'low';
  const rawBpm = typeof r.bpmEstimate === 'number' && Number.isFinite(r.bpmEstimate) ? Math.round(r.bpmEstimate) : null;
  const bpmEstimate = bpmConfidence === 'high' && rawBpm !== null && rawBpm >= 40 && rawBpm <= 220 ? rawBpm : null;
  const groove = cleanReadingToken(r.groove, 50) || 'steady pulse';
  const instruments = Array.isArray(r.instruments)
    ? r.instruments
        .map((item) => cleanReadingToken(item, 30))
        .filter(Boolean)
        .slice(0, 5)
    : [];
  const mood = cleanReadingToken(r.mood, 50) || 'balanced';
  const production = cleanReadingToken(r.production, 60) || 'clean studio mix';
  const hasVocals = Boolean(r.hasVocals);
  const vocalLanguage: AudioReading['vocalLanguage'] = !hasVocals
    ? 'none'
    : r.vocalLanguage === 'ko' || r.vocalLanguage === 'en' || r.vocalLanguage === 'other'
      ? r.vocalLanguage
      : 'other';
  const vocalGender: AudioReading['vocalGender'] = !hasVocals
    ? 'unknown'
    : r.vocalGender === 'female' || r.vocalGender === 'male' || r.vocalGender === 'mixed'
      ? r.vocalGender
      : 'unknown';

  return {
    genre,
    tempoFeel,
    bpmEstimate,
    bpmConfidence,
    groove,
    instruments: instruments.length > 0 ? instruments : ['synth', 'drums'],
    mood,
    production,
    hasVocals,
    vocalLanguage,
    vocalGender,
  };
}

export function normalizeVoiceReading(raw: unknown): VoiceReading | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const gender: VoiceReading['gender'] = r.gender === 'female' || r.gender === 'male' ? r.gender : 'unknown';
  const register: VoiceReading['register'] =
    r.register === 'soprano' ||
    r.register === 'alto' ||
    r.register === 'mezzo' ||
    r.register === 'tenor' ||
    r.register === 'baritone' ||
    r.register === 'bass'
      ? r.register
      : 'mid';
  const timbre = cleanReadingToken(r.timbre, 50) || 'warm clear tone';
  const delivery = cleanReadingToken(r.delivery, 50) || 'relaxed phrasing';
  const language: VoiceReading['language'] = r.language === 'ko' || r.language === 'en' ? r.language : 'other';
  return { gender, register, timbre, delivery, language };
}

/** Code-built 1-line customer summary (never free prose from the model). */
export function formatAudioReadingLines(reading: AudioReading): { ko: string; en: string } {
  const bpmKo = reading.bpmEstimate ? `약 ${reading.bpmEstimate} BPM` : reading.tempoFeel;
  const bpmEn = reading.bpmEstimate ? `~${reading.bpmEstimate} BPM` : reading.tempoFeel;
  const inst = reading.instruments.slice(0, 3).join(' · ');
  const vocalKo = !reading.hasVocals
    ? '연주곡'
    : reading.vocalGender === 'female'
      ? '여성 보컬 포함'
      : reading.vocalGender === 'male'
        ? '남성 보컬 포함'
        : '보컬 포함';
  const vocalEn = !reading.hasVocals
    ? 'instrumental'
    : reading.vocalGender === 'female'
      ? 'female vocals'
      : reading.vocalGender === 'male'
        ? 'male vocals'
        : 'vocals present';

  return {
    ko: [reading.genre, bpmKo, inst, reading.mood, vocalKo].filter(Boolean).join(' · ').slice(0, 140),
    en: [reading.genre, bpmEn, inst, reading.mood, vocalEn].filter(Boolean).join(' · ').slice(0, 140),
  };
}

/** Code-built 1-line customer summary for voice character (never claims identity cloning). */
export function formatVoiceReadingLines(reading: VoiceReading): { ko: string; en: string } {
  const genderKo = reading.gender === 'female' ? '여성 음색' : reading.gender === 'male' ? '남성 음색' : '보컬 음색';
  const genderEn = reading.gender === 'female' ? 'female vocal character' : reading.gender === 'male' ? 'male vocal character' : 'vocal character';
  const langKo = reading.language === 'ko' ? '한국어' : reading.language === 'en' ? '영어' : '';
  const langEn = reading.language === 'ko' ? 'Korean' : reading.language === 'en' ? 'English' : '';
  return {
    ko: [genderKo, reading.register, reading.timbre, reading.delivery, langKo].filter(Boolean).join(' · ').slice(0, 140),
    en: [genderEn, reading.register, reading.timbre, reading.delivery, langEn].filter(Boolean).join(' · ').slice(0, 140),
  };
}

/**
 * Projects a structured reading into clean Architect traits.
 * Binding: when `vocal === false`, all vocal traits (hasVocals/language/gender) are OMITTED so an
 * instrumental run uses musical character only.
 */
export function audioReadingForArchitect(reading: AudioReading, vocal: boolean): string {
  const parts = [
    reading.genre,
    reading.bpmConfidence === 'high' && reading.bpmEstimate ? `${reading.bpmEstimate} BPM (${reading.tempoFeel})` : reading.tempoFeel,
    reading.groove,
    `instruments: ${reading.instruments.join(', ')}`,
    `mood: ${reading.mood}`,
    `mix: ${reading.production}`,
  ];
  if (vocal && reading.hasVocals) {
    const vocalInfo = [
      reading.vocalGender !== 'unknown' ? reading.vocalGender : '',
      reading.vocalLanguage !== 'none' && reading.vocalLanguage !== 'other'
        ? reading.vocalLanguage === 'ko'
          ? 'Korean'
          : 'English'
        : '',
    ]
      .filter(Boolean)
      .join(' ');
    parts.push(vocalInfo ? `reference vocals: ${vocalInfo}` : 'reference has vocals');
  }
  return parts.filter(Boolean).join('; ').slice(0, 300);
}

export function voiceReadingForArchitect(reading: VoiceReading): string {
  const gender = reading.gender !== 'unknown' ? `${reading.gender} ` : '';
  const lang = reading.language === 'ko' ? 'Korean' : reading.language === 'en' ? 'English' : '';
  return [`${gender}${reading.register} register`.trim(), reading.timbre, reading.delivery, lang]
    .filter(Boolean)
    .join('; ')
    .slice(0, 300);
}

export function buildSoundReadingView(
  purpose: SoundReadingPurpose,
  parsed: AudioReading | VoiceReading,
): SoundReadingView {
  if (purpose === 'voice') {
    const voice = parsed as VoiceReading;
    return {
      purpose: 'voice',
      version: SOUND_READING_VERSION,
      summary: formatVoiceReadingLines(voice),
      voice,
    };
  }
  const audio = parsed as AudioReading;
  return {
    purpose: 'audio',
    version: SOUND_READING_VERSION,
    summary: formatAudioReadingLines(audio),
    audio,
  };
}

/* --------------------------------------------------- model call & local mode */

export async function readSoundReference(
  input: {
    bytes: Uint8Array;
    mime: string;
    purpose: SoundReadingPurpose;
    name?: string;
  },
  deps: {
    env: Record<string, string | undefined>;
    provider?: string;
    fetch: typeof fetch;
    log?: (event: string, detail: Record<string, unknown>) => void;
  },
): Promise<SoundReadingView | null> {
  if (input.name?.includes('[[fake:read-fail]]')) return null;

  const config = soundReadGeminiConfig(deps.env);
  if (!config) {
    if (deps.provider === 'fake') {
      if (input.purpose === 'voice') {
        const localVoice: VoiceReading = {
          gender: 'female',
          register: 'mezzo',
          timbre: 'warm airy tone',
          delivery: 'intimate close phrasing',
          language: 'ko',
        };
        return buildSoundReadingView('voice', localVoice);
      }
      const localAudio: AudioReading = {
        genre: 'warm indie pop',
        tempoFeel: 'mid-tempo',
        bpmEstimate: 108,
        bpmConfidence: 'high',
        groove: 'tight brushed groove',
        instruments: ['electric piano', 'clean guitar', 'warm bass'],
        mood: 'bright and inviting',
        production: 'close modern studio mix',
        hasVocals: false,
        vocalLanguage: 'none',
        vocalGender: 'unknown',
      };
      return buildSoundReadingView('audio', localAudio);
    }
    return null;
  }

  const mime = geminiAudioMime(input.mime, input.name);
  if (!mime || input.bytes.byteLength === 0) return null;

  const trimmed = sliceAudioForReading(input.bytes, mime, SOUND_READ_MAX_SECONDS);
  let uploadedName: string | null = null;
  try {
    const uploaded = await uploadGeminiMediaFile(config, deps.fetch, {
      bytes: trimmed,
      mime,
      displayName: 'sound-reference',
    });
    uploadedName = uploaded.name;
    const audioPart = { fileData: { mimeType: mime, fileUri: uploaded.uri } };

    const raw = await callGeminiJson(config, deps.fetch, {
      system: input.purpose === 'voice' ? VOICE_READING_SYSTEM : AUDIO_READING_SYSTEM,
      parts: [
        audioPart,
        {
          text:
            input.purpose === 'voice'
              ? 'Read the vocal character in this audio and return JSON.'
              : 'Read the musical character in this audio and return JSON.',
        },
      ],
      schema: (input.purpose === 'voice' ? VOICE_RESPONSE_SCHEMA : AUDIO_RESPONSE_SCHEMA) as unknown as Record<string, unknown>,
      thinking: 'LOW',
      timeoutMs: SOUND_READ_TIMEOUT_MS,
    });

    const normalized = input.purpose === 'voice' ? normalizeVoiceReading(raw) : normalizeAudioReading(raw);
    if (!normalized) return null;
    return buildSoundReadingView(input.purpose, normalized);
  } catch (error) {
    deps.log?.('sound_read_failed', {
      purpose: input.purpose,
      message: error instanceof Error ? error.message.slice(0, 120) : 'unknown',
    });
    return null;
  } finally {
    if (uploadedName) {
      await deleteGeminiMediaFile(config, deps.fetch, uploadedName);
    }
  }
}

/* ------------------------------------------- film_sheets cache & consent store */

function parseStoredSoundReading(filmSheets: unknown, key: string, expectedPurpose: SoundReadingPurpose): SoundReadingView | null {
  if (!filmSheets || typeof filmSheets !== 'object') return null;
  const candidate = (filmSheets as Record<string, unknown>)[key];
  if (!candidate || typeof candidate !== 'object') return null;
  const c = candidate as Partial<SoundReadingView>;
  if (c.purpose !== expectedPurpose || !c.summary || typeof c.summary.ko !== 'string' || typeof c.summary.en !== 'string') {
    return null;
  }
  if (expectedPurpose === 'audio') {
    const norm = normalizeAudioReading(c.audio);
    return norm ? buildSoundReadingView('audio', norm) : null;
  }
  const norm = normalizeVoiceReading(c.voice);
  return norm ? buildSoundReadingView('voice', norm) : null;
}

export async function readCachedSoundReading(
  sql: SqlRunner,
  input: {
    organizationId: string;
    assetId: string;
    sha256: string | null | undefined;
    purpose: SoundReadingPurpose;
    now?: Date;
  },
): Promise<SoundReadingView | null> {
  const now = input.now ?? new Date();
  const key = soundReadingCacheKey(input.purpose, input.sha256, input.assetId);
  let hasTtl = true;
  let row: { film_sheets?: unknown; film_sheets_expires_at?: unknown } | undefined;

  try {
    row = (
      await sql.query<{ film_sheets: unknown; film_sheets_expires_at: unknown }>(
        `select film_sheets, film_sheets_expires_at
           from brand_studio_assets
          where id = $1 and organization_id = $2`,
        [input.assetId, input.organizationId],
      )
    ).rows[0];
  } catch (error) {
    if (!isMissingColumn(error)) throw error;
    hasTtl = false;
    row = (
      await sql.query<{ film_sheets: unknown }>(
        'select film_sheets from brand_studio_assets where id = $1 and organization_id = $2',
        [input.assetId, input.organizationId],
      )
    ).rows[0];
  }

  if (row?.film_sheets != null && hasTtl && isFilmSheetExpired(row.film_sheets_expires_at, now)) {
    try {
      await sql.query(
        `update brand_studio_assets
            set film_sheets = case
                  when film_sheets ? 'sound:consent'
                    then jsonb_build_object('sound:consent', film_sheets -> 'sound:consent')
                  else null
                end,
                film_sheets_updated_at = null,
                film_sheets_expires_at = null
          where id = $1 and organization_id = $2`,
        [input.assetId, input.organizationId],
      );
    } catch (error) {
      if (!isMissingColumn(error)) throw error;
    }
    return null;
  }

  const direct = parseStoredSoundReading(row?.film_sheets, key, input.purpose);
  if (direct) {
    if (hasTtl) {
      try {
        await sql.query(
          `update brand_studio_assets set film_sheets_expires_at = $3::timestamptz where id = $1 and organization_id = $2`,
          [input.assetId, input.organizationId, nextFilmSheetExpiry(now).toISOString()],
        );
      } catch (error) {
        if (!isMissingColumn(error)) throw error;
      }
    }
    return direct;
  }

  if (!input.sha256?.trim()) return null;

  // Content-hash cache lookup across another ready audio asset in the same org.
  try {
    const sibling = (
      await sql.query<{ film_sheets: unknown; film_sheets_expires_at?: unknown }>(
        hasTtl
          ? `select film_sheets, film_sheets_expires_at
               from brand_studio_assets
              where organization_id = $1 and sha256 = $2 and kind = 'audio' and deleted_at is null
                and film_sheets is not null and (film_sheets_expires_at is null or film_sheets_expires_at >= $3::timestamptz)
              order by created_at desc
              limit 5`
          : `select film_sheets
               from brand_studio_assets
              where organization_id = $1 and sha256 = $2 and kind = 'audio' and deleted_at is null
                and film_sheets is not null
              order by created_at desc
              limit 5`,
        hasTtl ? [input.organizationId, input.sha256.trim(), now.toISOString()] : [input.organizationId, input.sha256.trim()],
      )
    ).rows;
    for (const candidate of sibling) {
      const hit = parseStoredSoundReading(candidate.film_sheets, key, input.purpose);
      if (hit) return hit;
    }
  } catch (error) {
    if (!isMissingColumn(error)) throw error;
  }

  return null;
}

export async function writeCachedSoundReading(
  sql: SqlRunner,
  input: {
    organizationId: string;
    assetId: string;
    sha256: string | null | undefined;
    purpose: SoundReadingPurpose;
    reading: SoundReadingView;
    now?: Date;
  },
): Promise<void> {
  const now = input.now ?? new Date();
  const key = soundReadingCacheKey(input.purpose, input.sha256, input.assetId);
  const payload = JSON.stringify(input.reading);
  const updatedAt = now.toISOString();
  const expiresAt = nextFilmSheetExpiry(now).toISOString();

  try {
    await sql.query(
      `update brand_studio_assets
          set film_sheets = coalesce(film_sheets, '{}'::jsonb) || jsonb_build_object($3::text, $4::jsonb),
              film_sheets_updated_at = $5::timestamptz,
              film_sheets_expires_at = $6::timestamptz
        where id = $1 and organization_id = $2`,
      [input.assetId, input.organizationId, key, payload, updatedAt, expiresAt],
    );
  } catch (error) {
    if (!isMissingColumn(error)) throw error;
    await sql.query(
      `update brand_studio_assets
          set film_sheets = coalesce(film_sheets, '{}'::jsonb) || jsonb_build_object($3::text, $4::jsonb)
        where id = $1 and organization_id = $2`,
      [input.assetId, input.organizationId, key, payload],
    );
  }
}

export function extractSoundUploadConsent(filmSheets: unknown): SoundUploadConsentRecord | null {
  if (!filmSheets || typeof filmSheets !== 'object') return null;
  const raw = (filmSheets as Record<string, unknown>)[SOUND_CONSENT_KEY];
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<SoundUploadConsentRecord>;
  if (typeof r.confirmedAt !== 'string' || typeof r.version !== 'string') return null;
  return {
    userId: typeof r.userId === 'string' ? r.userId : null,
    confirmedAt: r.confirmedAt,
    version: r.version,
  };
}

export async function writeSoundUploadConsent(
  sql: SqlRunner,
  input: {
    organizationId: string;
    assetId: string;
    userId: string | null;
    version: string;
    now?: Date;
  },
): Promise<void> {
  const record: SoundUploadConsentRecord = {
    userId: input.userId,
    confirmedAt: (input.now ?? new Date()).toISOString(),
    version: input.version,
  };
  await sql.query(
    `update brand_studio_assets
        set film_sheets = coalesce(film_sheets, '{}'::jsonb) || jsonb_build_object($3::text, $4::jsonb)
      where id = $1 and organization_id = $2`,
    [input.assetId, input.organizationId, SOUND_CONSENT_KEY, JSON.stringify(record)],
  );
}
