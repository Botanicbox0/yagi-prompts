/**
 * `sound.read` operation & attachment resolution for Sound Studio composer v2 (CONTRACT-v2 §B.3).
 *
 *  - Gate order matches every sound operation: studio flag -> seat (membership -> Morphic hardline ->
 *    feature policy + `sound` group) -> composer v2 allowlist (`!v2 => invalid`, matching unknown op) ->
 *    create role -> allowance open.
 *  - Upload consent: uploaded audio without an existing `'sound:consent'` record requires `consent.confirmed`
 *    and stamps `{ userId, confirmedAt, version }` outside the expiring reading keys.
 *  - Cache hit on `(sha256 | assetId, purpose, version)` returns stored reading with 0 rate-cap slots and
 *    0 Gemini calls. Cache miss takes a `FREE_INTEL_LIMITS.soundReadPerMinute` slot BEFORE reading/uploading so
 *    repeated failures are capped too.
 *  - `resolveMusicAttachments`: converts `{ purpose, assetId | outputId }` into Architect `readings` (IDs only
 *    from client; server reloads cached readings or studio-made job prompts, omitting vocal fields when `!vocal`).
 */
import { assertBrandFeature, BrandFeatureDenied } from '@/lib/brands/entitlements';
import { brandSoundComposerV2For } from '@/lib/flags';
import { requireCreate, StudioDenied, studioSeat } from '../access';
import {
  SoundReadSchema,
  type AudioReading,
  type MusicAttachmentItem,
  type SoundReadingView,
  type StudioFailure,
  type StudioSoundReading,
} from '../contracts';
import { FREE_INTEL_LIMITS, takeFreeIntelSlot } from '../jobs';
import { failure, guarded } from '../outcome';
import type { Viewer } from '@/lib/auth/identity';
import type { SqlRunner } from '@/lib/db/sql-runner';
import type { StoredSoundAttachment, StudioDeps } from '../types';
import { loadAllowance } from '../usage';
import type { MusicDesignReadings } from './architect';
import { ownLyrics } from './lyrics';
import {
  audioReadingForArchitect,
  extractSoundUploadConsent,
  isVoiceAttachmentEnabled,
  readCachedSoundReading,
  readSoundReference,
  voiceReadingForArchitect,
  writeCachedSoundReading,
  writeSoundUploadConsent,
} from './reading';

interface AssetReadRow {
  id: string;
  organization_id: string;
  name: string;
  kind: string;
  mime: string;
  source: 'upload' | 'generation';
  storage_key: string;
  sha256: string | null;
  status: string;
  deleted_at: Date | string | null;
  film_sheets?: unknown;
}

interface MadeOutputInspoRow {
  output_id: string;
  job_prompt: string;
  job_final_prompt: string | null;
  job_params: { music?: { title?: string; lyrics?: string } } | null;
  job_work: { enhancer?: { title?: string; lyrics?: string } } | null;
}

export async function runSoundRead(
  deps: StudioDeps,
  viewer: Viewer,
  raw: unknown,
  options: { voiceEnabled?: boolean } = {},
): Promise<StudioSoundReading | StudioFailure> {
  if (!deps.env.soundStudio) return failure('invalid');
  const parsed = SoundReadSchema.safeParse(raw);
  if (!parsed.success) return failure('invalid');
  const v = parsed.data;
  const now = deps.now?.() ?? new Date();

  const gate = await guarded(() =>
    deps.sql.transaction(async (sql) => {
      try {
        const seat = await studioSeat(sql, viewer.userId, v.organizationId, { requireSelfStudio: true });
        if (seat.role === 'guest') throw new StudioDenied('not_found');
        try {
          await assertBrandFeature(sql, v.organizationId, 'sound');
        } catch (error) {
          if (error instanceof BrandFeatureDenied) throw new StudioDenied('feature_unavailable');
          throw error;
        }
        if (!brandSoundComposerV2For(v.organizationId, process.env)) {
          throw new StudioDenied('invalid');
        }
        requireCreate(seat);
        if (v.purpose === 'voice' && !isVoiceAttachmentEnabled(options.voiceEnabled)) {
          throw new StudioDenied('invalid');
        }

        const allowance = await loadAllowance(sql, v.organizationId, deps.env, now);
        if (allowance.capKrw <= 0) throw new StudioDenied('allowance_closed');

        let asset: AssetReadRow | undefined;
        try {
          asset = (
            await sql.query<AssetReadRow>(
              `select id, organization_id, name, kind, mime, source, storage_key, sha256, status, deleted_at, film_sheets
                 from brand_studio_assets
                where id = $1 and organization_id = $2 and kind = 'audio' and status = 'ready' and deleted_at is null`,
              [v.assetId, v.organizationId],
            )
          ).rows[0];
        } catch (error) {
          const msg = (error as { message?: string } | null)?.message ?? '';
          if (!/film_sheets/i.test(msg)) throw error;
          asset = (
            await sql.query<AssetReadRow>(
              `select id, organization_id, name, kind, mime, source, storage_key, sha256, status, deleted_at
                 from brand_studio_assets
                where id = $1 and organization_id = $2 and kind = 'audio' and status = 'ready' and deleted_at is null`,
              [v.assetId, v.organizationId],
            )
          ).rows[0];
        }
        if (!asset) throw new StudioDenied('invalid');

        // Upload consent evidence (CONTRACT-v2 §B.3): required for uploaded assets lacking an existing stamp.
        if (asset.source === 'upload') {
          const existingConsent = extractSoundUploadConsent(asset.film_sheets);
          if (!existingConsent) {
            if (!v.consent?.confirmed) {
              throw new StudioDenied('invalid');
            }
            await writeSoundUploadConsent(sql, {
              organizationId: v.organizationId,
              assetId: asset.id,
              userId: seat.userId,
              version: v.consent.version,
              now,
            });
            deps.log?.('sound_reference_consent', {
              organizationId: v.organizationId,
              assetId: asset.id,
              userId: seat.userId,
              version: v.consent.version,
            });
          }
        }

        const cached = await readCachedSoundReading(sql, {
          organizationId: v.organizationId,
          assetId: asset.id,
          sha256: asset.sha256,
          purpose: v.purpose,
          now,
        });

        return { ok: true as const, asset, cached };
      } catch (error) {
        if (
          error instanceof StudioDenied &&
          error.code !== 'feature_unavailable' &&
          error.code !== 'allowance_closed'
        ) {
          throw new StudioDenied('invalid');
        }
        throw error;
      }
    }),
  );

  if (!('asset' in gate)) return gate;
  if (gate.cached) {
    return { ok: true, reading: gate.cached, cached: true };
  }

  // Rate limit takes a slot AFTER cache check and BEFORE loading storage / calling Gemini so failures are capped too.
  if (!takeFreeIntelSlot(`sound-read:${v.organizationId}`, FREE_INTEL_LIMITS.soundReadPerMinute, now.getTime())) {
    return failure('too_many_running');
  }

  let bytes: Uint8Array;
  try {
    bytes = await deps.media.read(gate.asset.storage_key);
  } catch {
    return failure('failed');
  }

  const reading: SoundReadingView | null = await readSoundReference(
    {
      bytes,
      mime: gate.asset.mime,
      purpose: v.purpose,
      name: gate.asset.name,
    },
    {
      env: deps.intelDeps.env,
      provider: deps.env.provider,
      fetch: deps.intelDeps.fetch,
      log: deps.log,
    },
  );
  if (!reading) return failure('failed');

  await writeCachedSoundReading(deps.sql, {
    organizationId: v.organizationId,
    assetId: gate.asset.id,
    sha256: gate.asset.sha256,
    purpose: v.purpose,
    reading,
    now,
  });

  return { ok: true, reading, cached: false };
}

export interface ResolvedAttachmentsResult {
  readings: MusicDesignReadings;
  stored: StoredSoundAttachment[];
  refs: Array<{ assetId?: string; outputId?: string; purpose: 'audio' | 'voice' | 'inspo' }>;
  inspoLyrics: string[];
  inspoTitles: string[];
}

/**
 * Loads server-authoritative readings and style texts for verified attachment IDs (`job.create` v2 & `music.design` v2).
 * Clients send IDs + purpose only; reading text never crosses from the browser.
 */
export async function resolveMusicAttachments(
  sql: SqlRunner,
  input: {
    organizationId: string;
    attachments: readonly MusicAttachmentItem[];
    vocal: boolean;
    composerMode?: 'simple' | 'advanced';
    locale: 'ko' | 'en';
    now: Date;
    voiceEnabled?: boolean;
  },
): Promise<ResolvedAttachmentsResult> {
  if (input.attachments.length === 0) {
    return { readings: {}, stored: [], refs: [], inspoLyrics: [], inspoTitles: [] };
  }

  let audioCount = 0;
  let voiceCount = 0;
  let inspoCount = 0;
  const seen = new Set<string>();

  const readings: MusicDesignReadings = {};
  const inspoList: string[] = [];
  const stored: StoredSoundAttachment[] = [];
  const refs: Array<{ assetId?: string; outputId?: string; purpose: 'audio' | 'voice' | 'inspo' }> = [];
  const inspoLyrics: string[] = [];
  const inspoTitles: string[] = [];

  for (const item of input.attachments) {
    const key = `${item.purpose}:${item.assetId ?? item.outputId ?? ''}`;
    if (seen.has(key)) throw new StudioDenied('invalid');
    seen.add(key);

    if (item.purpose === 'audio') {
      audioCount += 1;
      if (audioCount > 1 || !item.assetId) throw new StudioDenied('invalid');
      const asset = (
        await sql.query<Pick<AssetReadRow, 'id' | 'name' | 'sha256'>>(
          `select id, name, sha256 from brand_studio_assets
            where id = $1 and organization_id = $2 and kind = 'audio' and status = 'ready' and deleted_at is null`,
          [item.assetId, input.organizationId],
        )
      ).rows[0];
      if (!asset) throw new StudioDenied('invalid');
      const cached = await readCachedSoundReading(sql, {
        organizationId: input.organizationId,
        assetId: asset.id,
        sha256: asset.sha256,
        purpose: 'audio',
        now: input.now,
      });
      if (!cached?.audio) throw new StudioDenied('invalid');
      readings.audio = audioReadingForArchitect(cached.audio as AudioReading, input.vocal);
      stored.push({
        purpose: 'audio',
        assetId: asset.id,
        name: asset.name,
        summary: cached.summary[input.locale],
      });
      refs.push({ assetId: asset.id, purpose: 'audio' });
      continue;
    }

    if (item.purpose === 'voice') {
      voiceCount += 1;
      if (voiceCount > 1 || !item.assetId || !input.vocal || !isVoiceAttachmentEnabled(input.voiceEnabled)) {
        throw new StudioDenied('invalid');
      }
      const asset = (
        await sql.query<Pick<AssetReadRow, 'id' | 'name' | 'sha256'>>(
          `select id, name, sha256 from brand_studio_assets
            where id = $1 and organization_id = $2 and kind = 'audio' and status = 'ready' and deleted_at is null`,
          [item.assetId, input.organizationId],
        )
      ).rows[0];
      if (!asset) throw new StudioDenied('invalid');
      const cached = await readCachedSoundReading(sql, {
        organizationId: input.organizationId,
        assetId: asset.id,
        sha256: asset.sha256,
        purpose: 'voice',
        now: input.now,
      });
      if (!cached?.voice) throw new StudioDenied('invalid');
      readings.voice = voiceReadingForArchitect(cached.voice);
      stored.push({
        purpose: 'voice',
        assetId: asset.id,
        name: asset.name,
        summary: cached.summary[input.locale],
      });
      refs.push({ assetId: asset.id, purpose: 'voice' });
      continue;
    }

    // purpose === 'inspo'
    if (input.composerMode === 'simple') throw new StudioDenied('invalid');
    inspoCount += 1;
    if (inspoCount > 3) throw new StudioDenied('invalid');

    if (item.outputId) {
      const made = (
        await sql.query<MadeOutputInspoRow>(
          `select o.id as output_id,
                  j.prompt as job_prompt,
                  j.final_prompt as job_final_prompt,
                  j.params as job_params,
                  j.work as job_work
             from brand_studio_outputs o
             join brand_studio_jobs j on j.id = o.job_id
            where o.id = $1
              and o.organization_id = $2
              and o.kind = 'audio'
              and o.status = 'ready'
              and o.deleted_at is null
              and j.kind = 'music'`,
          [item.outputId, input.organizationId],
        )
      ).rows[0];
      if (!made) throw new StudioDenied('invalid');
      const styleTrait = (made.job_final_prompt || made.job_prompt || '').replace(/\s+/g, ' ').trim().slice(0, 600);
      if (!styleTrait) throw new StudioDenied('invalid');
      inspoList.push(styleTrait);
      const madeTitle = made.job_work?.enhancer?.title ?? made.job_params?.music?.title;
      if (madeTitle?.trim()) inspoTitles.push(madeTitle.trim());
      const madeLyrics = ownLyrics(made.job_work?.enhancer?.lyrics ?? made.job_params?.music?.lyrics);
      if (madeLyrics) inspoLyrics.push(madeLyrics);
      stored.push({
        purpose: 'inspo',
        outputId: made.output_id,
        ...(madeTitle?.trim() ? { name: madeTitle.trim() } : {}),
        summary: styleTrait.slice(0, 140),
      });
      refs.push({ outputId: made.output_id, purpose: 'inspo' });
    } else if (item.assetId) {
      const asset = (
        await sql.query<Pick<AssetReadRow, 'id' | 'name' | 'sha256'>>(
          `select id, name, sha256 from brand_studio_assets
            where id = $1 and organization_id = $2 and kind = 'audio' and status = 'ready' and deleted_at is null`,
          [item.assetId, input.organizationId],
        )
      ).rows[0];
      if (!asset) throw new StudioDenied('invalid');
      const cached = await readCachedSoundReading(sql, {
        organizationId: input.organizationId,
        assetId: asset.id,
        sha256: asset.sha256,
        purpose: 'audio',
        now: input.now,
      });
      if (!cached?.audio) throw new StudioDenied('invalid');
      inspoList.push(audioReadingForArchitect(cached.audio, input.vocal));
      stored.push({
        purpose: 'inspo',
        assetId: asset.id,
        name: asset.name,
        summary: cached.summary[input.locale],
      });
      refs.push({ assetId: asset.id, purpose: 'inspo' });
    }
  }

  if (inspoList.length > 0) readings.inspo = inspoList;
  return { readings, stored, refs, inspoLyrics, inspoTitles };
}
