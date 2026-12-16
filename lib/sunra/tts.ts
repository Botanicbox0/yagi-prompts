import {
  isSunraTerminal,
  SunraError,
  type SunraClient,
} from './client';
import type {
  PostProcessVoiceEqPreset,
  PostProcessVoiceModel,
  PostProcessVoiceOverlay,
} from '@/lib/renders/post-process-contract';

/**
 * Sunra TTS queue helper for deterministic off-lip `PostProcessSpec.voiceOverlays`.
 *
 * Verified against live `api.sunra.ai/v1/models` OpenAPI schemas:
 *  - `elevenlabs-tts` -> `POST /v1/queue/elevenlabs/multilingual-v2/text-to-speech` (`{ text, voice }`)
 *  - `minimax-tts`    -> `POST /v1/queue/minimax/speech-2.8-hd/text-to-speech` (`{ text, voice_id, emotion, speed }`)
 */

export interface ResolvedVoiceOverlayUrl {
  id: string;
  url: string;
  startSec: number;
  endSec: number;
  eqPreset: PostProcessVoiceEqPreset;
  replaceWithRoomBed: boolean;
}

const TTS_ENDPOINTS: Readonly<Record<PostProcessVoiceModel, string>> = {
  'elevenlabs-tts': 'elevenlabs/multilingual-v2/text-to-speech',
  'minimax-tts': 'minimax/speech-2.8-hd/text-to-speech',
};

export function sunraTtsEndpoint(voiceModel: PostProcessVoiceModel): string {
  return TTS_ENDPOINTS[voiceModel];
}

export function buildSunraTtsInput(
  overlay: Pick<PostProcessVoiceOverlay, 'text' | 'voiceModel' | 'voiceName'>,
): Record<string, unknown> {
  if (overlay.voiceModel === 'minimax-tts') {
    return {
      text: overlay.text,
      voice_id: overlay.voiceName,
      emotion: 'neutral',
      speed: 1.05,
    };
  }
  return {
    text: overlay.text,
    voice: overlay.voiceName,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function synthesizeOneVoiceOverlay(
  client: SunraClient,
  overlay: PostProcessVoiceOverlay,
  opts: { pollIntervalMs: number; timeoutMs: number },
): Promise<{ stem: ResolvedVoiceOverlayUrl; usd: number }> {
  const endpoint = sunraTtsEndpoint(overlay.voiceModel);
  const input = buildSunraTtsInput(overlay);
  const submitted = await client.submit(endpoint, input);
  const deadline = Date.now() + opts.timeoutMs;

  for (;;) {
    const task = await client.getTask(submitted.id);
    if (isSunraTerminal(task.status)) {
      if (task.status === 'COMPLETED' && task.success !== false && task.url) {
        return {
          stem: {
            id: overlay.id,
            url: task.url,
            startSec: overlay.startSec,
            endSec: overlay.endSec,
            eqPreset: overlay.eqPreset,
            replaceWithRoomBed: overlay.replaceWithRoomBed,
          },
          usd: task.effectiveUsdWithFee ?? task.billedUsd ?? 0,
        };
      }
      throw new SunraError(
        task.errorCode ?? 'TTS_FAILED',
        task.errorMessage ?? `Sunra TTS overlay "${overlay.id}" failed (${task.status})`,
        502,
        task.errorRetryable ?? false,
      );
    }
    if (Date.now() >= deadline) {
      throw new SunraError(
        'TTS_TIMEOUT',
        `Sunra TTS overlay "${overlay.id}" timed out after ${opts.timeoutMs}ms`,
        504,
        true,
      );
    }
    await sleep(opts.pollIntervalMs);
  }
}

/**
 * Synthesizes all `voiceOverlays` in parallel (bounded concurrency) through Sunra's queue.
 */
export async function synthesizeSunraVoiceOverlays(
  client: SunraClient,
  overlays: readonly PostProcessVoiceOverlay[],
  opts?: { pollIntervalMs?: number; timeoutMs?: number; concurrency?: number },
): Promise<{ stems: ResolvedVoiceOverlayUrl[]; totalUsd: number }> {
  if (overlays.length === 0) return { stems: [], totalUsd: 0 };
  const pollIntervalMs = Math.max(0, opts?.pollIntervalMs ?? 1200);
  const timeoutMs = Math.max(1000, opts?.timeoutMs ?? 60_000);
  const concurrency = Math.max(1, Math.min(20, opts?.concurrency ?? 8));

  const results: Array<{ stem: ResolvedVoiceOverlayUrl; usd: number }> = new Array(overlays.length);
  let cursor = 0;

  async function worker() {
    while (cursor < overlays.length) {
      const idx = cursor++;
      results[idx] = await synthesizeOneVoiceOverlay(client, overlays[idx]!, {
        pollIntervalMs,
        timeoutMs,
      });
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, overlays.length) }, () => worker()));

  let totalUsd = 0;
  const stems: ResolvedVoiceOverlayUrl[] = [];
  for (const r of results) {
    stems.push(r.stem);
    totalUsd += r.usd;
  }
  return {
    stems,
    totalUsd: Math.round(totalUsd * 10000) / 10000,
  };
}
