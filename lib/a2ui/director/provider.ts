import 'server-only';
import { callGeminiJson, parseJsonText, studioGeminiConfig } from '@/lib/brand-studio/enhancer/gemini';
import { INTAKE_BUDGET_BANDS } from '@/lib/brands/workspace/intake-brief';
import {
  A2UI_CAMPAIGN_CHANNELS,
  A2UI_CURATED_FORMAT_IDS,
  A2UI_GOAL_INTENTS,
  A2UI_SELECTION_MODES,
  A2UI_TEMPLATE_ROUTES,
  DirectorPatchFieldsSchema,
  type DirectorPatchFields,
} from '../catalog';
import { type A2uiMessage } from '../protocol';
import {
  CAMPAIGN_DIRECTOR_SURFACE_ID,
  buildDirectorUpdateMessages,
  extractCampaignPatchFromText,
  kstTodayIso,
} from '../surfaces/campaign-intake';

export type DirectorSource = 'gemini' | 'local_ollama' | 'deterministic';

export interface DirectorResult {
  source: DirectorSource;
  messages: A2uiMessage[];
  patch: DirectorPatchFields;
}

const DIRECTOR_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    intent: { type: 'string', enum: [...A2UI_GOAL_INTENTS] },
    title: { type: 'string' },
    summary: { type: 'string' },
    templateRoute: { type: 'string', enum: [...A2UI_TEMPLATE_ROUTES] },
    formatId: { type: 'string', enum: [...A2UI_CURATED_FORMAT_IDS] },
    channels: {
      type: 'array',
      items: { type: 'string', enum: [...A2UI_CAMPAIGN_CHANNELS] },
      minItems: 1,
      maxItems: 2,
    },
    quantity: { type: 'integer', minimum: 1, maximum: 500 },
    budgetBand: { type: 'string', enum: [...INTAKE_BUDGET_BANDS] },
    dueOn: { type: 'string', nullable: true },
    selectionMode: { type: 'string', enum: [...A2UI_SELECTION_MODES] },
    assistantNote: { type: 'string' },
  },
  additionalProperties: false,
};

function systemPrompt(locale: 'ko' | 'en', todayIso: string): string {
  return [
    'You structure brand campaign intake requests for TWINGS Campaign Operations into a strict JSON patch.',
    `Today (KST): ${todayIso}. Output language for title/summary/assistantNote: ${locale === 'en' ? 'English' : 'Korean'}.`,
    'Rules:',
    '1. Extract ONLY facts grounded in the user prompt plus helpful campaign title/summary framing.',
    '2. NEVER invent pricing outside the fixed `budgetBand` enum, NEVER guarantee specific view numbers, and NEVER mention internal tools/models (no Gemini, A2UI, Slack, Morphic).',
    '3. Channels MUST only contain `instagram_reels` and/or `tiktok`.',
    '4. Set `templateRoute` to `brand_owned` only if the user explicitly says they already made or want to bring their own template; otherwise `twings_curated`.',
    '5. Set `selectionMode` to `studio_picks` when they want TWINGS to handle/approve creators for them, and `brand_picks` when they want to pick/approve creators themselves.',
    '6. Keep `assistantNote` to one calm, practical sentence explaining what was configured.',
  ].join('\n');
}

function sanitizePatch(raw: unknown, todayIso: string): DirectorPatchFields | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = DirectorPatchFieldsSchema.safeParse(raw);
  if (!parsed.success) return null;
  const clean = { ...parsed.data };
  if (clean.dueOn && clean.dueOn < todayIso) {
    delete clean.dueOn;
  }
  return clean;
}

async function callLocalOllamaJson(
  prompt: string,
  locale: 'ko' | 'en',
  todayIso: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<DirectorPatchFields | null> {
  const baseUrl = (process.env.A2UI_LOCAL_OLLAMA_URL ?? 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const model = process.env.A2UI_LOCAL_OLLAMA_MODEL?.trim() || 'yagi-crm-gemma4:31b-q8_0';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        format: 'json',
        messages: [
          { role: 'system', content: systemPrompt(locale, todayIso) },
          { role: 'user', content: prompt },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { message?: { content?: string } };
    const text = body.message?.content?.trim();
    if (!text) return null;
    return sanitizePatch(parseJsonText(text), todayIso);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function enrichCampaignWithDirector(input: {
  promptText: string;
  locale: 'ko' | 'en';
  surfaceId?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<DirectorResult> {
  const surfaceId = input.surfaceId ?? CAMPAIGN_DIRECTOR_SURFACE_ID;
  const fetchImpl = input.fetchImpl ?? globalThis.fetch;
  const timeoutMs = input.timeoutMs ?? 4000;
  const todayIso = kstTodayIso();
  const deterministicPatch = extractCampaignPatchFromText(input.promptText);

  const mode = process.env.A2UI_DIRECTOR_MODE?.trim().toLowerCase();
  if (mode === 'deterministic') {
    const patch: DirectorPatchFields = {
      ...deterministicPatch,
      assistantNote:
        deterministicPatch.assistantNote ??
        (input.locale === 'en'
          ? 'Updated the campaign brief fields from your description.'
          : '입력하신 내용을 바탕으로 캠페인 목적과 운영 옵션을 반영했습니다.'),
    };
    return {
      source: 'deterministic',
      patch,
      messages: buildDirectorUpdateMessages(surfaceId, patch),
    };
  }

  if (mode === 'local_ollama') {
    const ollamaPatch = await callLocalOllamaJson(input.promptText, input.locale, todayIso, fetchImpl, timeoutMs);
    if (ollamaPatch) {
      const merged: DirectorPatchFields = { ...deterministicPatch, ...ollamaPatch };
      return {
        source: 'local_ollama',
        patch: merged,
        messages: buildDirectorUpdateMessages(surfaceId, merged),
      };
    }
  }

  const config = studioGeminiConfig(process.env);
  if (config) {
    try {
      const modelOverride = process.env.A2UI_DIRECTOR_GEMINI_MODEL?.trim();
      const raw = await callGeminiJson(
        modelOverride ? { ...config, model: modelOverride } : config,
        fetchImpl,
        {
          system: systemPrompt(input.locale, todayIso),
          parts: [{ text: input.promptText.slice(0, 600) }],
          schema: DIRECTOR_RESPONSE_SCHEMA,
          thinking: 'LOW',
          timeoutMs,
        },
      );
      const geminiPatch = sanitizePatch(raw, todayIso);
      if (geminiPatch) {
        const merged: DirectorPatchFields = { ...deterministicPatch, ...geminiPatch };
        return {
          source: 'gemini',
          patch: merged,
          messages: buildDirectorUpdateMessages(surfaceId, merged),
        };
      }
    } catch {
      // Fall back cleanly to deterministic extraction below.
    }
  }

  const fallbackPatch: DirectorPatchFields = {
    ...deterministicPatch,
    assistantNote:
      input.locale === 'en'
        ? 'Pre-filled the matching format, channel, and selection preferences.'
        : '입력하신 방향에 맞춰 추천 포맷과 채널·선정 방식을 정리했습니다.',
  };
  return {
    source: 'deterministic',
    patch: fallbackPatch,
    messages: buildDirectorUpdateMessages(surfaceId, fallbackPatch),
  };
}
