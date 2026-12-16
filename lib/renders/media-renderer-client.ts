import type { SqlRunner } from '@/lib/db/sql-runner';
import type { ResolvedVoiceOverlayUrl } from '@/lib/sunra/tts';
import type { PostProcessSpec } from './post-process-contract';

/**
 * HTTP client for the 24/7 Google Cloud Run Media Renderer (`services/media-renderer/`).
 *
 * Vercel serverless functions cannot bundle native FFmpeg + Headless Chromium smoothly within size
 * and CPU limits. This client dispatches signed media URLs + declarative overlay/subtitle/motion
 * specs to `MEDIA_RENDERER_URL` (Seoul `asia-northeast3`, Scale-to-Zero) with Bearer authentication
 * and receives back the finished H.264 High `yuv420p` MP4 bytes.
 */

export interface PostProcessRenderRequest {
  renderId: string;
  sourceUrl: string;
  logoUrl?: string | null;
  audioUrl?: string | null;
  lutUrl?: string | null;
  /** Resolved Sunra TTS off-lip voiceover stems to composite over solo pet / off-lip windows. */
  voiceOverlayUrls?: ResolvedVoiceOverlayUrl[];
  spec: PostProcessSpec;
  aspect?: string;
}

export interface MotionRenderClipInput {
  id: string;
  url: string;
  trimStartSec: number;
  trimEndSec: number;
  volume: number;
  muted: boolean;
  speed?: number;
}

export interface MotionRenderOverlayInput {
  url: string;
  mediaKind: 'image' | 'video';
  startSec: number;
  endSec: number;
  x: number;
  y: number;
  scale: number;
  opacity: number;
}

export interface MotionRenderSubtitleInput {
  text: string;
  startSec: number;
  endSec: number;
  position: 'bottom' | 'center' | 'top';
  size: 'sm' | 'md' | 'lg';
}

export interface MotionPresetCaptionWord {
  text: string;
  startSec: number;
  endSec: number;
}

export interface KineticCaptionsMotionPreset {
  kind: 'kinetic_captions';
  kicker?: string;
  lines: Array<{
    text: string;
    startSec: number;
    endSec: number;
    words?: MotionPresetCaptionWord[];
  }>;
}

export interface StatCalloutMotionPreset {
  kind: 'stat_callout';
  eyebrow?: string;
  headline?: string;
  startSec?: number;
  endSec?: number;
  stats: Array<{
    label: string;
    value: number;
    suffix?: string;
    highlight?: boolean;
  }>;
}

export interface BrandOutroMotionPreset {
  kind: 'brand_outro';
  title: string;
  subtitle?: string;
  startSec?: number;
  endSec?: number;
}

export type MotionPresetSpec =
  | KineticCaptionsMotionPreset
  | StatCalloutMotionPreset
  | BrandOutroMotionPreset;

export interface MotionRenderRequest {
  requestId: string;
  aspect: '9:16' | '16:9' | '4:5' | '4:3' | '1:1';
  fps?: 24 | 30;
  clips: MotionRenderClipInput[];
  overlays?: MotionRenderOverlayInput[];
  subtitles?: MotionRenderSubtitleInput[];
  bgm?: { url: string; volume: number; startSec?: number } | null;
  letterboxBlack?: boolean;
  audioLoudness?: 'keep' | 'reels_music_9lufs' | 'dialogue_14lufs';
  outputResolution?: '720p' | '1080p';
  durationSec?: number;
  htmlComposition?: string | null;
  animated?: boolean;
  motionPreset?: MotionPresetSpec | null;
  lutUrl?: string | null;
  lutPreset?: 'vintage_35mm_warm' | 'kodak_2383_soft' | 'neutral_film' | null;
}

export interface RemixMasterRequest {
  requestId: string;
  generatedUrl: string;
  sourceUrl?: string | null;
  vocalsUrl?: string | null;
  noVocalsUrl?: string | null;
  cutTimestampsSec?: number[];
  audioMode?: 'native' | 'ambient' | 'silent';
  loudness?: 'keep' | 'reels_music_9lufs' | 'dialogue_14lufs';
}

export interface MediaRenderResult {
  bytes: Uint8Array;
  mime: 'video/mp4';
  durationMs: number;
  rendererUsed: 'cloud_run' | 'local_ffmpeg' | 'hyperframes';
}

export interface MediaRendererClient {
  postProcess(input: PostProcessRenderRequest): Promise<MediaRenderResult>;
  renderMotion(input: MotionRenderRequest): Promise<MediaRenderResult>;
  remixMaster?(input: RemixMasterRequest): Promise<MediaRenderResult>;
}

export class MediaRendererError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'MediaRendererError';
  }
}

export function mediaRendererConfigured(env: Record<string, string | undefined> = process.env): boolean {
  const url = env.MEDIA_RENDERER_URL?.trim();
  const secret = env.MEDIA_RENDERER_SECRET?.trim();
  return Boolean(url && /^https?:\/\//i.test(url) && secret && secret.length >= 16);
}

export function createMediaRendererClient(
  env: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetch = globalThis.fetch,
): MediaRendererClient | null {
  const baseUrl = env.MEDIA_RENDERER_URL?.trim().replace(/\/+$/, '');
  const secret = env.MEDIA_RENDERER_SECRET?.trim();
  if (!baseUrl || !/^https?:\/\//i.test(baseUrl) || !secret || secret.length < 16) {
    return null;
  }

  async function callBinary(path: string, payload: unknown, timeoutMs = 240_000): Promise<MediaRenderResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`${baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${secret}`,
          Accept: 'video/mp4',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        const retryable = response.status === 429 || response.status >= 500;
        throw new MediaRendererError(
          `media_renderer_http_${response.status}: ${text.slice(0, 200)}`,
          retryable,
          response.status,
        );
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength === 0) {
        throw new MediaRendererError('media_renderer_empty_output', true, response.status);
      }
      const durationHeader = Number(response.headers.get('x-twings-duration-ms') ?? '0');
      const rendererHeader = response.headers.get('x-twings-renderer');
      const rendererUsed: MediaRenderResult['rendererUsed'] =
        rendererHeader === 'hyperframes' || rendererHeader === 'local_ffmpeg'
          ? rendererHeader
          : 'cloud_run';
      return {
        bytes,
        mime: 'video/mp4',
        durationMs: Number.isFinite(durationHeader) && durationHeader >= 0 ? Math.round(durationHeader) : 0,
        rendererUsed,
      };
    } catch (error) {
      if (error instanceof MediaRendererError) throw error;
      throw new MediaRendererError(
        error instanceof Error ? error.message.slice(0, 200) : 'media_renderer_network',
        true,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    postProcess: (input) => callBinary('/v1/post-process', input),
    renderMotion: (input) => callBinary('/v1/motion-render', input),
    remixMaster: (input) => callBinary('/v1/remix-master', input, 150_000),
  };
}

export async function postProcessTableReady(sql: SqlRunner): Promise<boolean> {
  try {
    const { rows } = await sql.query<{ t: string | null }>(
      "select to_regclass('public.render_job_post_processes')::text as t",
    );
    return Boolean(rows[0]?.t);
  } catch {
    return false;
  }
}

export async function recordPostProcessRun(
  sql: SqlRunner,
  args: {
    renderId: string;
    spec: PostProcessSpec;
    renderer: 'cloud_run' | 'local_ffmpeg' | 'hyperframes';
    status: 'pending' | 'running' | 'succeeded' | 'failed' | 'skipped';
    sourceKey?: string | null;
    outputKey?: string | null;
    errorMessage?: string | null;
    durationMs?: number | null;
    finishedAt?: Date | null;
  },
): Promise<void> {
  if (!(await postProcessTableReady(sql))) return;
  await sql.query(
    `insert into render_job_post_processes
       (render_id, spec, renderer, status, source_key, output_key, error_message, duration_ms, finished_at)
     values ($1, $2::jsonb, $3, $4, $5, $6, $7, $8, $9)
     on conflict (render_id) do update
       set spec = excluded.spec,
           renderer = excluded.renderer,
           status = excluded.status,
           source_key = coalesce(excluded.source_key, render_job_post_processes.source_key),
           output_key = coalesce(excluded.output_key, render_job_post_processes.output_key),
           error_message = excluded.error_message,
           duration_ms = coalesce(excluded.duration_ms, render_job_post_processes.duration_ms),
           finished_at = coalesce(excluded.finished_at, render_job_post_processes.finished_at)`,
    [
      args.renderId,
      JSON.stringify(args.spec),
      args.renderer,
      args.status,
      args.sourceKey ?? null,
      args.outputKey ?? null,
      args.errorMessage ? args.errorMessage.slice(0, 500) : null,
      args.durationMs ?? null,
      args.finishedAt ?? null,
    ],
  );
}

export async function loadPostProcessRun(
  sql: SqlRunner,
  renderId: string,
): Promise<{
  renderId: string;
  status: string;
  renderer: string;
  sourceKey: string | null;
  outputKey: string | null;
  durationMs: number | null;
  errorMessage: string | null;
} | null> {
  if (!(await postProcessTableReady(sql))) return null;
  const { rows } = await sql.query<{
    render_id: string;
    status: string;
    renderer: string;
    source_key: string | null;
    output_key: string | null;
    duration_ms: number | null;
    error_message: string | null;
  }>(
    `select render_id, status, renderer, source_key, output_key, duration_ms, error_message
       from render_job_post_processes
      where render_id = $1`,
    [renderId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    renderId: row.render_id,
    status: row.status,
    renderer: row.renderer,
    sourceKey: row.source_key,
    outputKey: row.output_key,
    durationMs: row.duration_ms === null ? null : Number(row.duration_ms),
    errorMessage: row.error_message,
  };
}
