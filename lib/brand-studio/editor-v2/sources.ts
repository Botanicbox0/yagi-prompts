/**
 * Editing studio v2, V1 — the organization's footage the editor can put in a film, and the `clip=` link
 * that opens the editor with one of them (docs/BRAND-EDITING-STUDIO-V2.md §6.1, §6.2, §11 V1).
 *
 * The clip addresses are exactly the ones the current editor stores (the same-origin stream route for
 * the picture, the public thumbnail for the poster), so a clip added in either editor is the same clip
 * in the other. Video only in V1: no stills, no audio files. Pure.
 */
import type { ComposeClip } from '@/lib/brand-studio/compose/timeline';
import type { StudioAssetRole, StudioAssetView, StudioJobView, StudioOutputView } from '@/lib/brand-studio/contracts';
import { mergeTracks, musicTracks, soundStreamUrl, soundTracks, type SoundTrackView } from '@/lib/brand-studio/sound/library';
import type { FrameSequence } from './frames';

export interface EditorSource {
  /** `a:<asset id>` or `o:<output id>`: the key the library and `clip=` links use. */
  key: string;
  kind: 'asset' | 'output';
  id: string;
  label: string;
  /** The same-origin stream route, as the current editor stores it. */
  srcUrl: string;
  thumbUrl: string | null;
  /** Length in tenths of a second, as the views give it. */
  seconds: number | null;
  /** Exact length in milliseconds, when the view has it. */
  durationMs: number | null;
  createdAt: string;
}

/** The address the current editor stores for a clip (`sameOriginComposeUrl` in its composer). */
export function composeStreamUrl(organizationId: string, source: 'asset' | 'output', id: string): string {
  const query = new URLSearchParams({ organizationId, source, id });
  return `/api/brand-studio/compose?${query.toString()}`;
}

/** Finished video-studio results and video assets, newest first. Everything else is left out. */
export function editorSources(
  organizationId: string,
  assets: readonly StudioAssetView[],
  outputs: ReadonlyArray<StudioOutputView & { label: string }>,
): EditorSource[] {
  const fromOutputs = outputs
    .filter((output) => output.kind === 'video')
    .map(
      (output): EditorSource => ({
        key: `o:${output.id}`,
        kind: 'output',
        id: output.id,
        label: output.label,
        srcUrl: composeStreamUrl(organizationId, 'output', output.id),
        thumbUrl: output.thumbUrl,
        seconds: output.seconds,
        durationMs: output.durationMs ?? null,
        createdAt: output.createdAt,
      }),
    );
  const fromAssets = assets
    .filter((asset) => asset.kind === 'video')
    .map(
      (asset): EditorSource => ({
        key: `a:${asset.id}`,
        kind: 'asset',
        id: asset.id,
        label: asset.name,
        srcUrl: composeStreamUrl(organizationId, 'asset', asset.id),
        thumbUrl: asset.thumbUrl,
        seconds: asset.seconds,
        durationMs: asset.durationMs ?? null,
        createdAt: asset.createdAt,
      }),
    );
  return [...fromOutputs, ...fromAssets].sort((a, b) => (a.createdAt === b.createdAt ? 0 : a.createdAt < b.createdAt ? 1 : -1));
}

export interface EditorReferenceImage {
  key: string;
  kind: 'asset' | 'output';
  id: string;
  label: string;
  role: StudioAssetRole | null;
  thumbUrl: string | null;
  url: string;
  createdAt: string;
}

/** Brand reference images (role-tagged brand materials first) and generated image outputs, newest first. */
export function editorReferenceImages(
  _organizationId: string,
  assets: readonly StudioAssetView[],
  outputs: ReadonlyArray<StudioOutputView & { label: string }>,
): EditorReferenceImage[] {
  const imageAssetIds = new Set<string>();
  const fromAssets = assets
    .filter((asset) => asset.kind === 'image' && Boolean(asset.url))
    .map((asset): EditorReferenceImage => {
      imageAssetIds.add(asset.id);
      return {
        key: `a:${asset.id}`,
        kind: 'asset',
        id: asset.id,
        label: asset.name,
        role: asset.role ?? null,
        thumbUrl: asset.thumbUrl ?? asset.url,
        url: asset.url,
        createdAt: asset.createdAt,
      };
    });
  const fromOutputs = outputs
    .filter((output) => output.kind === 'image' && Boolean(output.url) && (!output.savedAssetId || !imageAssetIds.has(output.savedAssetId)))
    .map(
      (output): EditorReferenceImage => ({
        key: `o:${output.id}`,
        kind: 'output',
        id: output.id,
        label: output.label,
        role: null,
        thumbUrl: output.thumbUrl ?? output.url,
        url: output.url,
        createdAt: output.createdAt,
      }),
    );

  return [...fromAssets, ...fromOutputs].sort((a, b) => {
    const aTagged = a.role !== null ? 0 : 1;
    const bTagged = b.role !== null ? 0 : 1;
    if (aTagged !== bTagged) return aTagged - bTagged;
    if (a.createdAt === b.createdAt) return 0;
    return a.createdAt < b.createdAt ? 1 : -1;
  });
}

export interface EditorAudioTrack {
  key: string;
  id: string;
  kind: 'asset' | 'output';
  assetId: string | null;
  tab: 'music' | 'sfx';
  label: string;
  mood: string;
  seconds: number | null;
  srcUrl: string;
  waveform: number[] | null;
  createdAt: string;
}

function trackFromSoundView(track: SoundTrackView): EditorAudioTrack {
  return {
    key: track.key,
    id: track.key,
    kind: track.outputId ? 'output' : 'asset',
    assetId: track.assetId,
    tab: track.tab,
    label: track.displayName ?? track.name,
    mood: track.prompt?.trim().slice(0, 48) ?? '',
    seconds: track.seconds,
    srcUrl: track.streamUrl,
    waveform: track.waveform ?? null,
    createdAt: track.createdAt,
  };
}

/** Organization music and sound effects merged from Sound Studio generated outputs and audio assets, newest first. */
export function editorAudioTracks(
  organizationId: string,
  assets: readonly StudioAssetView[],
  jobs: readonly StudioJobView[],
): EditorAudioTrack[] {
  const madeMusic = musicTracks(organizationId, jobs, []);
  const fileTracks = soundTracks(organizationId, assets, []);
  const merged = mergeTracks(madeMusic, fileTracks).map(trackFromSoundView);

  const savedAssetIds = new Set(assets.map((a) => a.id));
  const sfxOutputs: EditorAudioTrack[] = [];
  for (const job of jobs) {
    if (job.kind !== 'sound_effect' || job.status !== 'succeeded') continue;
    for (const output of job.outputs) {
      if (output.kind !== 'audio') continue;
      if (output.savedAssetId && savedAssetIds.has(output.savedAssetId)) continue;
      const key = `o:${output.id}`;
      sfxOutputs.push({
        key,
        id: key,
        kind: 'output',
        assetId: output.savedAssetId,
        tab: 'sfx',
        label: job.prompt.trim().slice(0, 60) || output.createdAt.slice(0, 10),
        mood: job.prompt.trim().slice(0, 48),
        seconds: output.seconds,
        srcUrl: soundStreamUrl(organizationId, output.id, 'output'),
        waveform: output.waveform ?? null,
        createdAt: job.createdAt,
      });
    }
  }
  return [...merged, ...sfxOutputs].sort((a, b) => (a.createdAt === b.createdAt ? 0 : a.createdAt < b.createdAt ? 1 : -1));
}

/**
 * How many of the organization's assets the editor page reads (`assetsOf(deps.sql, choice.id, 200)`, newest
 * first, the same call as the current editor's page): the library's video assets and the record below come from
 * that one read. tests/brand-studio/editor-v2/flag-gate.test.ts holds the page to that call and
 * tests/brand-studio/editor-v2/missing-record.test.ts holds this number to it, so the two cannot drift apart.
 */
export const EDITOR_ASSET_LIMIT = 200;

/**
 * The organization's live, ready assets as the page read them (every kind), and whether that read holds all of
 * them: `assetsOf` reads `status = 'ready' and deleted_at is null` (exactly what the footage route needs to serve
 * an asset) up to the limit, so fewer rows than the limit is the whole list; the limit itself may mean more.
 */
export interface AssetRecord {
  ids: readonly string[];
  complete: boolean;
}

export function assetRecordOf(ids: readonly string[], limit = EDITOR_ASSET_LIMIT): AssetRecord {
  return { ids: ids.map((id) => id.toLowerCase()), complete: ids.length < limit };
}

/** The asset a cut's address reads, when it is this organization's asset stream (`composeStreamUrl`); else `null`. */
export function streamAssetId(srcUrl: string, organizationId: string): string | null {
  if (!srcUrl.startsWith('/api/brand-studio/compose?')) return null;
  const query = new URLSearchParams(srcUrl.slice(srcUrl.indexOf('?') + 1));
  const id = query.get('id') ?? '';
  if (query.get('source') !== 'asset' || query.get('organizationId') !== organizationId || !UUID.test(id)) return null;
  return id.toLowerCase();
}

/**
 * Whether a cut's file is missing for good (review of audit A4). One 404 or 410 is not proof: the footage route
 * answers 404 for a deleted asset, but also when its storage read fails or an access check refuses. So the
 * answer is "missing" only when the file answered not-found AND the organization's complete record does not hold
 * the asset. A studio result, an address the record cannot speak for, or a record at its limit is never
 * "missing": that read failed now, and the editor treats it as it did before.
 */
export function footageConfirmedMissing(srcUrl: string, answeredNotFound: boolean, organizationId: string, record: AssetRecord | null | undefined): boolean {
  if (!answeredNotFound || !record || !record.complete) return false;
  const id = streamAssetId(srcUrl, organizationId);
  return id !== null && !record.ids.includes(id);
}

/**
 * The missing marks after reading some footage: each one read is marked or cleared by `isMissing`, the others
 * stay as they were. The same object when nothing changed.
 */
export function missingAfterRead(
  current: Readonly<Record<string, true>>,
  read: readonly string[],
  isMissing: (srcUrl: string) => boolean,
): Readonly<Record<string, true>> {
  const next: Record<string, true> = { ...current };
  let changed = false;
  for (const src of new Set(read)) {
    const missing = isMissing(src);
    if (missing === !!next[src]) continue;
    changed = true;
    if (missing) next[src] = true;
    else delete next[src];
  }
  return changed ? next : current;
}

/**
 * The first cut when every cut of the film is confirmed missing, else `null`. A film never measured whose
 * cuts are all missing will not read a rate next time either, so it does not promise that (review item 6).
 */
export function everyCutMissing<T extends { srcUrl: string }>(clips: readonly T[], missing: Readonly<Record<string, true>>): T | null {
  return clips.length > 0 && clips.every((clip) => missing[clip.srcUrl]) ? clips[0]! : null;
}

/** The footage's length in seconds: exact when known. */
export function sourceSeconds(source: Pick<EditorSource, 'seconds' | 'durationMs'>): number | null {
  if (typeof source.durationMs === 'number' && source.durationMs > 0) return source.durationMs / 1000;
  if (typeof source.seconds === 'number' && source.seconds > 0) return source.seconds;
  return null;
}

/**
 * The stored clip a new cut from the bin becomes: what the current editor's own "add" writes (whole
 * footage, length from the view, at least a second).
 */
export function storedClipForSource(source: EditorSource, id: string, measuredSeconds: number | null): ComposeClip {
  const durationSec = Math.max(1, source.seconds ?? measuredSeconds ?? 5);
  return {
    id,
    label: source.label,
    sourceKind: source.kind,
    ...(source.kind === 'asset' ? { assetId: source.id } : { outputId: source.id }),
    srcUrl: source.srcUrl,
    thumbUrl: source.thumbUrl,
    durationSec,
    trimStartSec: 0,
    trimEndSec: durationSec,
    volume: 1,
    muted: false,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `a:<uuid>` / `o:<uuid>` from a `clip=` value (already URL-decoded), else `null`. */
export function parseClipParam(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const match = /^([ao]):(.+)$/.exec(value.trim());
  if (!match || !UUID.test(match[2]!)) return null;
  return `${match[1]}:${match[2]!.toLowerCase()}`;
}

/**
 * The footage a `clip=` link asks for, when it is in the organization's list and is not already the
 * film's last cut (opening the same link twice adds it once). `null` means: do nothing, say nothing.
 */
export function deepLinkSource(sources: readonly EditorSource[], key: string | null, film: Pick<FrameSequence, 'clips'>): EditorSource | null {
  if (!key) return null;
  const source = sources.find((entry) => entry.key.toLowerCase() === key);
  if (!source) return null;
  const last = film.clips[film.clips.length - 1];
  return last && last.srcUrl === source.srcUrl ? null : source;
}
