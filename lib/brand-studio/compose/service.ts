/**
 * Server operations for Brand Studio Video Composer (`docs/BRAND-VIDEO-COMPOSE-D.md`, Founder Decision 3).
 *
 * - `chat.edit`: Free (`0` TWINGS credits) timeline/caption chat with a per-minute sliding-window rate limit
 *   (`20` requests / `60s` per member+organization). Uses deterministic `parseComposeChatCommand` first and
 *   falls back to TWINGS's server-side structured parser (`callGeminiJson`) when configured — zero BYOK keys
 *   or external vendor names.
 * - `render.reserve`: Records one browser 1080p MP4 export (`brand_studio_jobs` `video_final` / `compose-1080p`,
 *   `params.source = 'compose'`) under the organization lock. Export is free (docs/BRAND-EDITING-STUDIO.md
 *   §8-3: the browser encodes, we have no cost): the row carries `estimate_krw = usage_krw = 0`, no allowance
 *   is reserved, so an organization with no allowance or over its cap can still export. Idempotent by request id.
 *   Any length is taken (`COMPOSE_FILM_MAX_SEC`, longer films are recorded at it), so no export stops on length,
 *   whichever screen sends it.
 * - `render.refund`: Kept for pages loaded before export became free and for exports charged in the last
 *   `COMPOSE_RENDER_REFUND_WINDOW_MS`: marks the caller's own charged export row (`params.source = 'compose'`,
 *   `status = 'succeeded'`, `usage_krw > 0`) as `failed` (`usage_krw = null`). Free (0-KRW) export rows, older
 *   rows, other members' rows and music / SFX / upscale rows (same ledger model, they refund themselves
 *   server-side) are never touched and yield `refunded: false`.
 * - `assist.plan`: "말로 편집" (`docs/BRAND-EDITING-STUDIO.md` §4, `lib/brand-studio/edit-assist/service.ts`).
 *   Behind `BRAND_STUDIO_EDIT_ASSIST`; off, it answers exactly like an unknown operation. Same gate and the
 *   same per-minute budget as `chat.edit`, free.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Viewer } from '@/lib/auth/identity';
import { lockOrganization, requireCreate, StudioDenied, studioSeat } from '@/lib/brand-studio/access';
import { brandProjectFiling, brandProjectForNew, fileStudioJob } from '@/lib/brand-studio/brand-projects';
import type { StudioAllowanceView, StudioErrorCode } from '@/lib/brand-studio/contracts';
import { creditsOf } from '@/lib/brand-studio/credits';
import { callGeminiJson, studioGeminiConfig } from '@/lib/brand-studio/enhancer/gemini';
import { readyAsset, readyOutput } from '@/lib/brand-studio/repo';
import type { StudioDeps } from '@/lib/brand-studio/types';
import { allowanceViewWithRefill } from '@/lib/brand-studio/allowance-refill';
import { loadAllowance } from '@/lib/brand-studio/usage';
import {
  createMediaRendererClient,
  MediaRendererError,
  type MediaRendererClient,
  type MotionRenderClipInput,
  type MotionRenderOverlayInput,
} from '@/lib/renders/media-renderer-client';
import { AssistPlanInputSchema, planEditAssist, type AssistPlanResult } from '../edit-assist/service';
import {
  ComposePatchesEnvelopeSchema,
  describeTimelinePatches,
  parseComposeChatCommand,
} from './chat-intent';
import { COMPOSE_FINAL_RENDER_MODEL, COMPOSE_RENDER_REFUND_WINDOW_MS } from './credits';
import {
  COMPOSE_ASPECTS,
  COMPOSE_DIMENSIONS,
  COMPOSE_FILM_MAX_SEC,
  type ComposerProject,
  type TimelinePatch,
} from './timeline';

export const COMPOSE_OPERATIONS = ['chat.edit', 'render.reserve', 'render.refund', 'render.server', 'assist.plan'] as const;
export type ComposeOperation = (typeof COMPOSE_OPERATIONS)[number];

export const COMPOSE_CHAT_LIMIT_PER_MIN = 20;
export const COMPOSE_CHAT_WINDOW_MS = 60_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const chatBuckets = new Map<string, number[]>();

export function resetComposeChatRateLimitsForTest(): void {
  chatBuckets.clear();
}

function consumeComposeChatSlot(
  key: string,
  nowMs: number,
  limit = COMPOSE_CHAT_LIMIT_PER_MIN,
): { ok: true; remaining: number } | { ok: false; retryAfterSec: number } {
  const cutoff = nowMs - COMPOSE_CHAT_WINDOW_MS;
  const recent = (chatBuckets.get(key) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= limit) {
    const oldest = recent[0] ?? nowMs;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + COMPOSE_CHAT_WINDOW_MS - nowMs) / 1000));
    chatBuckets.set(key, recent);
    return { ok: false, retryAfterSec };
  }
  recent.push(nowMs);
  chatBuckets.set(key, recent);
  return { ok: true, remaining: Math.max(0, limit - recent.length) };
}

const ChatProjectBaseSchema = z.object({
  version: z.literal(1).default(1),
  aspect: z.enum(COMPOSE_ASPECTS).default('9:16'),
  clips: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        label: z.string().max(160),
        sourceKind: z.enum(['asset', 'output', 'local']),
        assetId: z.string().max(80).optional(),
        outputId: z.string().max(80).optional(),
        srcUrl: z.string().max(500),
        thumbUrl: z.string().max(500).nullable().optional(),
        durationSec: z.number().min(0.1).max(600),
        trimStartSec: z.number().min(0).max(600),
        trimEndSec: z.number().min(0.1).max(600),
        volume: z.number().min(0).max(1),
        muted: z.boolean(),
      }),
    )
    .max(40),
  captions: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        text: z.string().max(160),
        startSec: z.number().min(0).max(600),
        endSec: z.number().min(0.1).max(600),
        position: z.enum(['bottom', 'center', 'top']),
        size: z.enum(['sm', 'md', 'lg']),
      }),
    )
    .max(40),
  bgm: z
    .object({
      label: z.string().max(160),
      sourceKind: z.enum(['asset', 'local']),
      assetId: z.string().max(80).optional(),
      srcUrl: z.string().max(500),
      durationSec: z.number().min(0.1).max(600),
      trimStartSec: z.number().min(0).max(600),
      volume: z.number().min(0).max(1),
    })
    .nullable()
    .default(null),
});

const ChatProjectSchema: z.ZodType<ComposerProject> = ChatProjectBaseSchema;

const ChatEditInputSchema = z.object({
  organizationId: z.uuid(),
  message: z.string().trim().min(1).max(500),
  locale: z.enum(['ko', 'en']).default('ko'),
  project: ChatProjectSchema,
});

const RenderReserveInputSchema = z.object({
  organizationId: z.uuid(),
  requestId: z.string().regex(/^[A-Za-z0-9_-]{8,80}$/),
  // No length is refused (A7): a film longer than any timeline built from library footage is recorded at that
  // bound. The rule lives here so every screen that sends this record gets it (the editing studio, the video
  // studio and the new editor's export).
  durationSec: z
    .number()
    .min(0.3)
    .transform((sec) => Math.min(sec, COMPOSE_FILM_MAX_SEC)),
});

const RenderRefundInputSchema = z.object({
  organizationId: z.uuid(),
  jobId: z.uuid(),
});

export const ServerMotionRenderInputSchema = z.object({
  organizationId: z.uuid(),
  requestId: z.string().regex(/^[A-Za-z0-9_-]{8,80}$/),
  fps: z.union([z.literal(24), z.literal(30)]).default(30),
  htmlComposition: z.string().max(32_768).nullable().optional(),
  letterboxBlack: z.boolean().default(true),
  audioLoudness: z.enum(['keep', 'reels_music_9lufs', 'dialogue_14lufs']).default('reels_music_9lufs'),
  project: ChatProjectBaseSchema.extend({
    overlays: z
      .array(
        z.object({
          sourceKind: z.enum(['asset', 'output', 'local']),
          assetId: z.string().max(80).optional(),
          outputId: z.string().max(80).optional(),
          srcUrl: z.string().max(500),
          mediaKind: z.enum(['image', 'video']),
          startSec: z.number().min(0).max(600),
          endSec: z.number().min(0.1).max(600),
          x: z.number().min(0).max(1).default(0.5),
          y: z.number().min(0).max(1).default(0.5),
          scale: z.number().min(0.05).max(1.5).default(0.45),
          opacity: z.number().min(0.05).max(1).default(1),
        }),
      )
      .max(12)
      .optional(),
  }),
});

const COMPOSE_GEMINI_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    patches: {
      type: 'array',
      minItems: 1,
      maxItems: 12,
      items: {
        type: 'object',
        properties: {
          op: {
            type: 'string',
            enum: [
              'set_aspect',
              'trim_clip',
              'move_clip',
              'swap_clips',
              'remove_clip',
              'set_clip_audio',
              'add_caption',
              'update_caption',
              'remove_caption',
              'set_bgm_volume',
              'remove_bgm',
            ],
          },
          aspect: { type: 'string', enum: [...COMPOSE_ASPECTS] },
          clipIndex: {},
          trimStartSec: { type: 'number' },
          trimEndSec: { type: 'number' },
          targetDurationSec: { type: 'number' },
          fromIndex: { type: 'number' },
          toIndex: { type: 'number' },
          indexA: { type: 'number' },
          indexB: { type: 'number' },
          volume: { type: 'number' },
          muted: { type: 'boolean' },
          text: { type: 'string' },
          startSec: { type: 'number' },
          endSec: { type: 'number' },
          anchor: { type: 'string', enum: ['start', 'end', 'full'] },
          durationSec: { type: 'number' },
          position: { type: 'string', enum: ['bottom', 'center', 'top'] },
          size: { type: 'string', enum: ['sm', 'md', 'lg'] },
          captionIndex: {},
        },
        required: ['op'],
      },
    },
  },
  required: ['patches'],
};

export type ComposeFailure =
  | { ok: false; code: StudioErrorCode }
  | { ok: false; code: 'rate_limited'; retryAfterSec: number };

export type ComposeChatResult =
  | { ok: true; kind: 'undo'; creditsUsed: 0 }
  | { ok: true; kind: 'patches'; patches: TimelinePatch[]; detail: string; creditsUsed: 0 }
  | { ok: true; kind: 'unrecognized'; creditsUsed: 0 };

export type ComposeRenderReserveResult = {
  ok: true;
  jobId: string;
  creditsUsed: number;
  allowance: StudioAllowanceView;
};

export type ComposeRenderRefundResult = {
  ok: true;
  refunded: boolean;
  allowance: StudioAllowanceView;
};

export type ComposeServerRenderResult = {
  ok: true;
  jobId: string;
  outputId: string;
  storageKey: string;
  url: string;
  durationMs: number;
  rendererUsed: 'cloud_run' | 'local_ffmpeg' | 'hyperframes';
  creditsUsed: number;
  allowance: StudioAllowanceView;
};

export type ComposeOperationResult =
  | ComposeFailure
  | ComposeChatResult
  | ComposeRenderReserveResult
  | ComposeRenderRefundResult
  | ComposeServerRenderResult
  | AssistPlanResult;

export interface ComposeExtraOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  mediaRenderer?: MediaRendererClient | null;
  nowMs?: number;
}

async function translateFreeformTimelineChat(options: {
  message: string;
  project: ComposerProject;
  locale: 'ko' | 'en';
  env: Record<string, string | undefined>;
  providerMode: 'live' | 'fake';
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; patches: TimelinePatch[]; detail: string } | { ok: false }> {
  const config = studioGeminiConfig(options.env);
  if (!config) return { ok: false };
  if (options.providerMode === 'fake' && !options.fetchImpl) return { ok: false };

  const stateSummary = {
    aspect: options.project.aspect,
    clips: options.project.clips.map((c, idx) => ({
      clipIndex: idx,
      label: c.label,
      durationSec: c.durationSec,
      trimStartSec: c.trimStartSec,
      trimEndSec: c.trimEndSec,
      volume: c.volume,
      muted: c.muted,
    })),
    captions: options.project.captions.map((c, idx) => ({
      captionIndex: idx,
      text: c.text,
      startSec: c.startSec,
      endSec: c.endSec,
      position: c.position,
    })),
    hasBgm: Boolean(options.project.bgm),
    bgmVolume: options.project.bgm?.volume ?? null,
  };

  const system = [
    'Convert the user video timeline editing instruction into JSON matching {"patches":[...]} only.',
    'Allowed patch ops (0-based indices):',
    '- {"op":"set_aspect","aspect":"9:16"|"16:9"|"4:5"|"1:1"}',
    '- {"op":"trim_clip","clipIndex":0,"trimStartSec":0,"trimEndSec":3,"targetDurationSec":3}',
    '- {"op":"move_clip","fromIndex":2,"toIndex":0}',
    '- {"op":"swap_clips","indexA":0,"indexB":1}',
    '- {"op":"remove_clip","clipIndex":0}',
    '- {"op":"set_clip_audio","clipIndex":0|"all","volume":0.8,"muted":false}',
    '- {"op":"add_caption","text":"...","anchor":"start"|"end"|"full","durationSec":2.5,"position":"bottom"|"center"|"top","size":"sm"|"md"|"lg"}',
    '- {"op":"remove_caption","captionIndex":0|"all"}',
    '- {"op":"set_bgm_volume","volume":0.3}',
    '- {"op":"remove_bgm"}',
    `Current timeline: ${JSON.stringify(stateSummary)}`,
  ].join('\n');

  try {
    const raw = await callGeminiJson(config, options.fetchImpl ?? fetch, {
      system,
      parts: [{ text: options.message.slice(0, 500) }],
      schema: COMPOSE_GEMINI_SCHEMA,
      thinking: 'LOW',
      timeoutMs: 8_000,
    });
    const parsed = ComposePatchesEnvelopeSchema.safeParse(raw);
    if (!parsed.success) return { ok: false };
    return {
      ok: true,
      patches: parsed.data.patches,
      detail: describeTimelinePatches(parsed.data.patches, options.locale),
    };
  } catch {
    return { ok: false };
  }
}

export async function runComposeOperation(
  deps: StudioDeps,
  viewer: Viewer,
  operation: unknown,
  input: unknown,
  extra?: ComposeExtraOptions,
): Promise<ComposeOperationResult> {
  if (typeof operation !== 'string' || !(COMPOSE_OPERATIONS as readonly string[]).includes(operation)) {
    return { ok: false, code: 'invalid' };
  }
  // Flag off: `assist.plan` is indistinguishable from an unknown operation (no gate, no rate-limit slot).
  if (operation === 'assist.plan' && !deps.env.editAssist) {
    return { ok: false, code: 'invalid' };
  }
  const organizationId = (input as { organizationId?: unknown } | null)?.organizationId;
  if (typeof organizationId !== 'string' || !UUID.test(organizationId)) {
    return { ok: false, code: 'invalid' };
  }

  // Gate first: membership -> Morphic hardline -> generative_media + self_studio -> role.
  let seatUserId = '';
  try {
    seatUserId = await deps.sql.transaction(async (tx) => {
      const seat = await studioSeat(tx, viewer.userId, organizationId, { requireSelfStudio: true });
      if (seat.role === 'guest') throw new StudioDenied('not_found');
      requireCreate(seat);
      return seat.userId;
    });
  } catch (error) {
    if (error instanceof StudioDenied) return { ok: false, code: error.code };
    throw error;
  }

  const now = deps.now?.() ?? new Date();
  const nowMs = extra?.nowMs ?? now.getTime();

  if (operation === 'chat.edit') {
    const parsed = ChatEditInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, code: 'invalid' };
    const v = parsed.data;

    const slot = consumeComposeChatSlot(`${seatUserId}:${v.organizationId}`, nowMs);
    if (!slot.ok) return { ok: false, code: 'rate_limited', retryAfterSec: slot.retryAfterSec };

    const deterministic = parseComposeChatCommand(v.message, v.project, v.locale);
    if (deterministic.kind === 'undo') {
      return { ok: true, kind: 'undo', creditsUsed: 0 };
    }
    if (deterministic.kind === 'patches') {
      return {
        ok: true,
        kind: 'patches',
        patches: deterministic.patches,
        detail: deterministic.detail,
        creditsUsed: 0,
      };
    }

    const ai = await translateFreeformTimelineChat({
      message: v.message,
      project: v.project,
      locale: v.locale,
      env: extra?.env ?? process.env,
      providerMode: deps.env.provider,
      fetchImpl: extra?.fetchImpl,
    });
    if (ai.ok) {
      return { ok: true, kind: 'patches', patches: ai.patches, detail: ai.detail, creditsUsed: 0 };
    }
    return { ok: true, kind: 'unrecognized', creditsUsed: 0 };
  }

  if (operation === 'assist.plan') {
    const parsed = AssistPlanInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, code: 'invalid' };
    // One budget with `chat.edit`: both are the same chat box to the user.
    const slot = consumeComposeChatSlot(`${seatUserId}:${parsed.data.organizationId}`, nowMs);
    if (!slot.ok) return { ok: false, code: 'rate_limited', retryAfterSec: slot.retryAfterSec };
    return planEditAssist(parsed.data, {
      env: extra?.env ?? process.env,
      providerMode: deps.env.provider,
      ...(extra?.fetchImpl ? { fetchImpl: extra.fetchImpl } : {}),
    });
  }

  if (operation === 'render.reserve') {
    const parsed = RenderReserveInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, code: 'invalid' };
    const v = parsed.data;
    // The brand project spine (../brand-projects.ts): closed for the organization, `brandProjectId` is not even
    // read; open, it is judged after the seat, inside the transaction.
    const filing = await brandProjectFiling(deps.sql, v.organizationId, input);

    try {
      return await deps.sql.transaction(async (tx) => {
        const seat = await studioSeat(tx, viewer.userId, v.organizationId, { requireSelfStudio: true });
        if (seat.role === 'guest') throw new StudioDenied('not_found');
        requireCreate(seat);

        await lockOrganization(tx, v.organizationId);
        const existing = (
          await tx.query<{ id: string; status: string; estimate_krw: number; usage_krw: number | null }>(
            `select id, status, estimate_krw, usage_krw
               from brand_studio_jobs
              where organization_id = $1 and created_by = $2 and request_id = $3`,
            [v.organizationId, seat.userId, v.requestId],
          )
        ).rows[0];

        if (existing) {
          const allowance = await loadAllowance(tx, v.organizationId, deps.env, now);
          if (existing.status === 'succeeded') {
            return {
              ok: true as const,
              jobId: existing.id,
              creditsUsed: creditsOf(Number(existing.usage_krw ?? existing.estimate_krw ?? 0)),
              allowance: await allowanceViewWithRefill(tx, v.organizationId, allowance, { now }),
            };
          }
          return { ok: false as const, code: 'conflict' as const };
        }

        // The spine's project, judged in this writing transaction (a refusal throws and nothing is recorded).
        const brandProjectId = filing.open
          ? await brandProjectForNew(tx, v.organizationId, { requested: filing.requested, parentOutputId: null, fill: false })
          : null;
        // Free export: no allowance check or reservation, just the 0-KRW row (one per request id).
        const ts = now.toISOString();
        const params = JSON.stringify({
          resolution: '1080p',
          seconds: Math.max(1, Math.ceil(v.durationSec)),
          source: 'compose',
        });
        const inserted = await tx.query<{ id: string }>(
          `insert into brand_studio_jobs (
             organization_id, created_by, request_id, kind, status, lane, model,
             prompt, enhance, refs, params, estimate_krw, usage_krw, created_at, started_at, finished_at
           ) values (
             $1, $2, $3, 'video_final', 'succeeded', null, $4,
             '1080p MP4 compose', false, '[]'::jsonb, $5::jsonb, 0, 0, $6, $6, $6
           ) returning id`,
          [v.organizationId, seat.userId, v.requestId, COMPOSE_FINAL_RENDER_MODEL, params, ts],
        );
        await fileStudioJob(tx, v.organizationId, inserted.rows[0]!.id, brandProjectId);

        const updated = await loadAllowance(tx, v.organizationId, deps.env, now);
        return {
          ok: true as const,
          jobId: inserted.rows[0]!.id,
          creditsUsed: 0,
          allowance: await allowanceViewWithRefill(tx, v.organizationId, updated, { now }),
        };
      });
    } catch (error) {
      if (error instanceof StudioDenied) return { ok: false, code: error.code };
      throw error;
    }
  }

  if (operation === 'render.server') {
    const parsed = ServerMotionRenderInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, code: 'invalid' };
    const v = parsed.data;
    const renderer =
      extra?.mediaRenderer !== undefined
        ? extra.mediaRenderer
        : createMediaRendererClient(extra?.env ?? process.env, extra?.fetchImpl);
    if (!renderer) {
      return { ok: false, code: 'provider_unavailable' };
    }
    if (v.project.clips.length === 0 && !(v.htmlComposition && v.htmlComposition.trim())) {
      return { ok: false, code: 'invalid' };
    }

    try {
      const filing = await brandProjectFiling(deps.sql, v.organizationId, input);
    const resolved = await deps.sql.transaction(async (tx) => {
      const seat = await studioSeat(tx, viewer.userId, v.organizationId, { requireSelfStudio: true });
      if (seat.role === 'guest') throw new StudioDenied('not_found');
      requireCreate(seat);

      const existing = (
        await tx.query<{ id: string; status: string }>(
          `select id, status from brand_studio_jobs
            where organization_id = $1 and created_by = $2 and request_id = $3`,
          [v.organizationId, seat.userId, v.requestId],
        )
      ).rows[0];
      if (existing) {
        if (existing.status !== 'succeeded') return { kind: 'conflict' as const };
        const existingOut = (
          await tx.query<{ id: string; storage_key: string }>(
            `select id, storage_key from brand_studio_outputs where job_id = $1 order by idx asc limit 1`,
            [existing.id],
          )
        ).rows[0];
        const allowance = await loadAllowance(tx, v.organizationId, deps.env, now);
        return {
          kind: 'existing' as const,
          jobId: existing.id,
          outputId: existingOut?.id ?? existing.id,
          storageKey: existingOut?.storage_key ?? '',
          allowance: await allowanceViewWithRefill(tx, v.organizationId, allowance, { now }),
        };
      }

      const resolveMediaUrl = async (
        sourceKind: 'asset' | 'output' | 'local',
        assetId?: string,
        outputId?: string,
      ): Promise<string | null> => {
        if (sourceKind === 'asset' && assetId && UUID.test(assetId)) {
          const asset = await readyAsset(tx, v.organizationId, assetId);
          return asset ? deps.media.url(asset.storage_key) : null;
        }
        if (sourceKind === 'output' && outputId && UUID.test(outputId)) {
          const output = await readyOutput(tx, v.organizationId, outputId);
          return output?.storage_key ? deps.media.url(output.storage_key) : null;
        }
        return null;
      };

      const clips: MotionRenderClipInput[] = [];
      for (const clip of v.project.clips) {
        const url = await resolveMediaUrl(clip.sourceKind, clip.assetId, clip.outputId);
        if (!url) return { kind: 'missing' as const };
        clips.push({
          id: clip.id,
          url,
          trimStartSec: clip.trimStartSec,
          trimEndSec: clip.trimEndSec,
          volume: clip.volume,
          muted: clip.muted,
        });
      }

      const overlays: MotionRenderOverlayInput[] = [];
      for (const ov of v.project.overlays ?? []) {
        const url = await resolveMediaUrl(ov.sourceKind, ov.assetId, ov.outputId);
        if (!url) return { kind: 'missing' as const };
        overlays.push({
          url,
          mediaKind: ov.mediaKind,
          startSec: ov.startSec,
          endSec: ov.endSec,
          x: ov.x,
          y: ov.y,
          scale: ov.scale,
          opacity: ov.opacity,
        });
      }

      let bgm: { url: string; volume: number } | null = null;
      if (v.project.bgm) {
        const url = await resolveMediaUrl(v.project.bgm.sourceKind, v.project.bgm.assetId, undefined);
        if (!url) return { kind: 'missing' as const };
        bgm = { url, volume: v.project.bgm.volume };
      }

      const brandProjectId = filing.open
        ? await brandProjectForNew(tx, v.organizationId, { requested: filing.requested, parentOutputId: null, fill: false })
        : null;

      return { kind: 'ready' as const, seatUserId: seat.userId, clips, overlays, bgm, brandProjectId };
    });

    if (resolved.kind === 'conflict') return { ok: false, code: 'conflict' };
    if (resolved.kind === 'missing') return { ok: false, code: 'reference_missing' };
    if (resolved.kind === 'existing') {
      return {
        ok: true,
        jobId: resolved.jobId,
        outputId: resolved.outputId,
        storageKey: resolved.storageKey,
        url: resolved.storageKey ? deps.media.url(resolved.storageKey) : '',
        durationMs: 0,
        rendererUsed: 'cloud_run',
        creditsUsed: 0,
        allowance: resolved.allowance,
      };
    }

    let rendered;
    try {
      rendered = await renderer.renderMotion({
        requestId: v.requestId,
        aspect: v.project.aspect,
        fps: v.fps,
        clips: resolved.clips,
        overlays: resolved.overlays,
        subtitles: v.project.captions.map((c) => ({
          text: c.text,
          startSec: c.startSec,
          endSec: c.endSec,
          position: c.position,
          size: c.size,
        })),
        bgm: resolved.bgm,
        letterboxBlack: v.letterboxBlack,
        audioLoudness: v.audioLoudness,
        htmlComposition: v.htmlComposition ?? null,
      });
    } catch (error) {
      if (error instanceof MediaRendererError && error.status === 400) {
        return { ok: false, code: 'invalid' };
      }
      return { ok: false, code: 'failed' };
    }

    const stored = await deps.media.put(rendered.bytes, 'video/mp4');
    const sha256 = createHash('sha256').update(rendered.bytes).digest('hex');
    const dims = COMPOSE_DIMENSIONS[v.project.aspect];
    const ts = now.toISOString();
    const totalSec = Math.max(
      1,
      Math.ceil(
        resolved.clips.reduce(
          (acc, c) => acc + Math.max(0.1, (c.trimEndSec ?? c.trimStartSec + 5) - c.trimStartSec),
          0,
        ) || 5,
      ),
    );

    return await deps.sql.transaction(async (tx) => {
      await lockOrganization(tx, v.organizationId);
      const insertedJob = await tx.query<{ id: string }>(
        `insert into brand_studio_jobs (
           organization_id, created_by, request_id, kind, status, lane, model,
           prompt, enhance, refs, params, estimate_krw, usage_krw, created_at, started_at, finished_at
         ) values (
           $1, $2, $3, 'video_final', 'succeeded', null, 'twings-motion-1080p',
           $4, false, '[]'::jsonb, $5::jsonb, 0, 0, $6, $6, $6
         ) returning id`,
        [
          v.organizationId,
          resolved.seatUserId,
          v.requestId,
          v.htmlComposition ? '1080p HyperFrames motion render' : '1080p FFmpeg server motion render',
          JSON.stringify({
            resolution: '1080p',
            seconds: totalSec,
            aspect: v.project.aspect,
            source: 'server_motion',
            renderer: rendered.rendererUsed,
          }),
          ts,
        ],
      );
      const jobId = insertedJob.rows[0]!.id;
      const insertedOut = await tx.query<{ id: string }>(
        `insert into brand_studio_outputs (
           job_id, organization_id, idx, kind, status, storage_key, mime, bytes, width, height, sha256, created_at
         ) values ($1, $2, 0, 'video', 'ready', $3, 'video/mp4', $4, $5, $6, $7, $8)
         returning id`,
        [jobId, v.organizationId, stored.key, rendered.bytes.byteLength, dims.width, dims.height, sha256, ts],
      );
      await fileStudioJob(tx, v.organizationId, jobId, resolved.brandProjectId);
      const updated = await loadAllowance(tx, v.organizationId, deps.env, now);
      return {
        ok: true as const,
        jobId,
        outputId: insertedOut.rows[0]!.id,
        storageKey: stored.key,
        url: deps.media.url(stored.key),
        durationMs: rendered.durationMs,
        rendererUsed: rendered.rendererUsed,
        creditsUsed: 0,
        allowance: await allowanceViewWithRefill(tx, v.organizationId, updated, { now }),
      };
    });
    } catch (error) {
      if (error instanceof StudioDenied) return { ok: false, code: error.code };
      throw error;
    }
  }

  const parsed = RenderRefundInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalid' };
  const v = parsed.data;

  try {
    return await deps.sql.transaction(async (tx) => {
      const seat = await studioSeat(tx, viewer.userId, v.organizationId, { requireSelfStudio: true });
      if (seat.role === 'guest') throw new StudioDenied('not_found');
      requireCreate(seat);

      await lockOrganization(tx, v.organizationId);
      const refundableSince = new Date(now.getTime() - COMPOSE_RENDER_REFUND_WINDOW_MS);
      const updatedJob = await tx.query<{ id: string }>(
        `update brand_studio_jobs
            set status = 'failed', usage_krw = null, error_code = 'failed', finished_at = $4
          where id = $1 and organization_id = $2 and created_by = $3 and model = $5 and status = 'succeeded'
            and params->>'source' = 'compose'
            and usage_krw > 0
            and created_at >= $6
          returning id`,
        [
          v.jobId,
          v.organizationId,
          seat.userId,
          now.toISOString(),
          COMPOSE_FINAL_RENDER_MODEL,
          refundableSince.toISOString(),
        ],
      );
      const updated = await loadAllowance(tx, v.organizationId, deps.env, now);
      return {
        ok: true as const,
        refunded: updatedJob.rows.length > 0,
        allowance: await allowanceViewWithRefill(tx, v.organizationId, updated, { now }),
      };
    });
  } catch (error) {
    if (error instanceof StudioDenied) return { ok: false, code: error.code };
    throw error;
  }
}
