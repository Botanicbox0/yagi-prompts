/**
 * Client for the TWINGS-Remix GPU preprocessing worker (`services/remix-prep-worker`).
 * Server-only: extracts motion guides, scene cut timestamps, and optional separated audio stems
 * before Seedance 2.5 / HappyWan generation. Always degrades gracefully when unconfigured.
 */
import type { FilmSheet } from './contracts';
import type { StudioJobParams } from './types';

export type RemixPrepSubmode = 'person_only' | 'full_body';

export const REMIX_GUIDE_PROMPT_DIRECTIVE =
  'Replace the highlighted motion-guide silhouette in the reference video completely with the photorealistic subject from the reference image, preserving natural lighting, skin texture, lip sync, and shot timing.';

export function isRemixCutSyncEligible(
  job: { kind: string; params?: Pick<StudioJobParams, 'revision' | 'method' | 'seconds' | 'referenceVideoSeconds'> | null },
): boolean {
  if (job.params?.revision) return false;
  if (job.kind !== 'video_remix' || job.params?.method === 'blueprint') return false;
  if (job.params?.method === 'edit' || job.params?.seconds == null) return true;
  if (typeof job.params.referenceVideoSeconds === 'number' && Number.isFinite(job.params.referenceVideoSeconds)) {
    return Math.abs(job.params.seconds - job.params.referenceVideoSeconds) <= 1.5;
  }
  return false;
}

export function remixPrepSwapGuideEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.REMIX_PREP_SWAP_GUIDE === 'on';
}

export interface RemixPrepResult {
  submodeUsed: RemixPrepSubmode;
  durationSec: number;
  fps: number;
  cutTimestampsSec: number[];
  guideBytes: Uint8Array;
  vocalsBytes: Uint8Array | null;
  noVocalsBytes: Uint8Array | null;
}

export class RemixPrepError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = 'RemixPrepError';
  }
}

const FULL_BODY_RE =
  /전신|댄스|춤|안무|런웨이|워킹|패션|착장|의상|코디|\bfull[- ]?body\b|\bdance\b|\brunway\b|\bwalk(?:ing)?\b|\boutfit\b|\bchoreography\b/i;
const PERSON_ONLY_RE =
  /토크쇼|인터뷰|상반신|클로즈업|얼굴|셀카|바스트|\btalk\s*show\b|\binterview\b|\bclose[- ]?up\b|\bportrait\b|\bheadshot\b|\bbust\b|\bface\s*swap\b/i;

export function detectRemixSubmode(input: {
  prompt: string;
  change?: string | null;
  sheet?: FilmSheet | null;
}): RemixPrepSubmode {
  const combined = [input.prompt, input.change ?? '', input.sheet?.summary ?? ''].join(' ').trim();
  if (FULL_BODY_RE.test(combined)) return 'full_body';
  if (PERSON_ONLY_RE.test(combined)) return 'person_only';
  const framings = input.sheet?.shots?.map((s) => s.framing).join(' ') ?? '';
  if (/\b(?:wide|full)\b|전신/i.test(framings)) return 'full_body';
  return 'person_only';
}

export function remixPrepConfigured(env: Record<string, string | undefined> = process.env): boolean {
  const url = env.REMIX_PREP_URL?.trim();
  const secret = env.REMIX_PREP_SECRET?.trim();
  return Boolean(url && /^https?:\/\//i.test(url) && secret && secret.length >= 16);
}

function decodeBase64Bytes(raw: unknown): Uint8Array {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new RemixPrepError('remix_prep_missing_binary');
  }
  return new Uint8Array(Buffer.from(raw, 'base64'));
}

export async function requestRemixPrep(
  input: {
    videoUrl: string;
    submode?: 'auto' | RemixPrepSubmode;
    extractAudio?: boolean;
    stripText?: boolean;
  },
  deps: {
    env?: Record<string, string | undefined>;
    fetch?: typeof fetch;
    timeoutMs?: number;
  } = {},
): Promise<RemixPrepResult> {
  const env = deps.env ?? process.env;
  const baseUrl = env.REMIX_PREP_URL?.trim().replace(/\/+$/, '');
  const secret = env.REMIX_PREP_SECRET?.trim();
  if (!baseUrl || !/^https?:\/\//i.test(baseUrl) || !secret || secret.length < 16) {
    throw new RemixPrepError('remix_prep_not_configured');
  }

  const doFetch = deps.fetch ?? globalThis.fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? 120_000);

  try {
    const response = await doFetch(`${baseUrl}/v1/prepare`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({
        videoUrl: input.videoUrl,
        submode: input.submode ?? 'auto',
        extractAudio: input.extractAudio ?? true,
        stripText: input.stripText ?? false,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new RemixPrepError(`remix_prep_http_${response.status}: ${text.slice(0, 160)}`, response.status);
    }

    const body = (await response.json()) as Record<string, unknown>;
    if (!body || body.ok !== true) {
      throw new RemixPrepError(String(body?.error ?? 'remix_prep_failed'));
    }

    const guideBytes = decodeBase64Bytes(body.guideBase64);
    const vocalsBytes = typeof body.vocalsBase64 === 'string' && body.vocalsBase64 ? decodeBase64Bytes(body.vocalsBase64) : null;
    const noVocalsBytes = typeof body.noVocalsBase64 === 'string' && body.noVocalsBase64 ? decodeBase64Bytes(body.noVocalsBase64) : null;
    const cuts = Array.isArray(body.cutTimestampsSec)
      ? body.cutTimestampsSec
          .map((n) => Number(n))
          .filter((n) => Number.isFinite(n) && n > 0)
          .sort((a, b) => a - b)
      : [];

    const submodeUsed: RemixPrepSubmode = body.submodeUsed === 'full_body' ? 'full_body' : 'person_only';
    const durationSec = typeof body.durationSec === 'number' && Number.isFinite(body.durationSec) && body.durationSec > 0 ? body.durationSec : 0;
    const fps = typeof body.fps === 'number' && Number.isFinite(body.fps) && body.fps > 0 ? body.fps : 24;

    return {
      submodeUsed,
      durationSec,
      fps,
      cutTimestampsSec: cuts,
      guideBytes,
      vocalsBytes,
      noVocalsBytes,
    };
  } catch (error) {
    if (error instanceof RemixPrepError) throw error;
    throw new RemixPrepError(error instanceof Error ? error.message.slice(0, 180) : 'remix_prep_network');
  } finally {
    clearTimeout(timer);
  }
}
