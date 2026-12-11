import 'server-only';
import { callGeminiJson, parseJsonText, studioGeminiConfig, type GeminiPart } from '@/lib/brand-studio/enhancer/gemini';
import { INTAKE_BUDGET_BANDS } from '@/lib/brands/workspace/intake-brief';
import {
  A2UI_CAMPAIGN_CHANNELS,
  A2UI_CURATED_FORMAT_IDS,
  A2UI_GOAL_INTENTS,
  A2UI_SELECTION_MODES,
  A2UI_TEMPLATE_ROUTES,
  ChatQuickReplySchema,
  DirectorPatchFieldsSchema,
  type CampaignBriefData,
  type ChatQuickReply,
  type DirectorPatchFields,
} from '../catalog';
import { type A2uiMessage } from '../protocol';
import {
  CAMPAIGN_DIRECTOR_SURFACE_ID,
  buildCampaignChatTurnMessages,
  buildNextQuickReplies,
  extractCampaignPatchFromText,
  kstTodayIso,
} from '../surfaces/campaign-intake';

export type DirectorSource = 'gemini' | 'local_ollama' | 'deterministic';

export interface DirectorAttachmentInput {
  name: string;
  mime: string;
  sizeBytes: number;
  extractedText?: string;
  inlineDataBase64?: string;
}

export interface DirectorHistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

export interface DirectorResult {
  source: DirectorSource;
  messages: A2uiMessage[];
  patch: DirectorPatchFields;
  reply: string;
  quickReplies: ChatQuickReply[];
}

const DIRECTOR_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    intent: { type: 'string', enum: [...A2UI_GOAL_INTENTS] },
    title: { type: 'string' },
    summary: { type: 'string' },
    briefText: { type: 'string' },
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
    reply: { type: 'string' },
    quickReplies: {
      type: 'array',
      maxItems: 4,
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          hint: { type: 'string' },
        },
        required: ['id', 'label'],
      },
    },
  },
  additionalProperties: false,
};

function systemPrompt(locale: 'ko' | 'en', todayIso: string): string {
  return [
    'You assist a brand client completing a short-form campaign brief for TWINGS Campaign Operations.',
    `Today (KST): ${todayIso}. Output language for title/summary/briefText/reply/quickReplies: ${locale === 'en' ? 'English' : 'Korean'}.`,
    'Rules:',
    '1. Extract ONLY facts grounded in user messages, currentBrief, and attached file contents.',
    '2. NEVER re-ask items already locked in currentBrief (intent, templateRoute, formatId, channels, quantity, budgetBand, selectionMode) unless the user asks to change them.',
    '3. Keep `reply` to 1-2 calm, warm, concrete sentences confirming what you understood from their message or uploaded file(s) and inviting only remaining undecided points (or letting them submit immediately). When Locale is Korean, use polite 어요체 (~해요, ~드려요, ~했어요) consistently.',
    '4. NEVER invent pricing outside `budgetBand`, NEVER promise view guarantees, NEVER mention internal tools or model names (no Gemini, A2UI, Slack, Morphic), and NEVER claim to have inspected any file marked `(filename metadata only)`.',
    '5. Channels MUST only contain `instagram_reels` and/or `tiktok`.',
    '6. Set `templateRoute` to `brand_owned` only if the user explicitly brings their own brand template; otherwise `twings_curated`.',
  ].join('\n');
}

const FORBIDDEN_DIRECTOR_OUTPUT =
  /\b(?:gemini|a2ui|slack|morphic|claude|openai|anthropic|seedance|kling|runway|higgsfield|sunra)\b|브랜더진|조회수\s*보장|보장된\s*조회수/i;

function sanitizeDirectorOutput(
  raw: unknown,
  todayIso: string,
): { patch: DirectorPatchFields; reply?: string; quickReplies?: ChatQuickReply[] } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const clean: DirectorPatchFields = {};

  const parseField = <K extends keyof DirectorPatchFields>(
    key: K,
    schema: { safeParse: (v: unknown) => { success: boolean; data?: DirectorPatchFields[K] } },
    value: unknown,
  ) => {
    if (value === undefined) return;
    const res = schema.safeParse(value);
    if (res.success && res.data !== undefined) {
      clean[key] = res.data;
    }
  };

  parseField('intent', DirectorPatchFieldsSchema.shape.intent.unwrap(), obj.intent);
  if (typeof obj.title === 'string') {
    const trimmed = obj.title.trim().slice(0, 120);
    if (trimmed && !FORBIDDEN_DIRECTOR_OUTPUT.test(trimmed)) {
      parseField('title', DirectorPatchFieldsSchema.shape.title.unwrap(), trimmed);
    }
  }
  if (typeof obj.summary === 'string') {
    const trimmed = obj.summary.trim().slice(0, 400);
    if (trimmed && !FORBIDDEN_DIRECTOR_OUTPUT.test(trimmed)) {
      parseField('summary', DirectorPatchFieldsSchema.shape.summary.unwrap(), trimmed);
    }
  }
  if (typeof obj.briefText === 'string') {
    const trimmed = obj.briefText.trim().slice(0, 4000);
    if (trimmed && !FORBIDDEN_DIRECTOR_OUTPUT.test(trimmed)) {
      parseField('briefText', DirectorPatchFieldsSchema.shape.briefText.unwrap(), trimmed);
    }
  }
  parseField('templateRoute', DirectorPatchFieldsSchema.shape.templateRoute.unwrap(), obj.templateRoute);
  parseField('formatId', DirectorPatchFieldsSchema.shape.formatId.unwrap(), obj.formatId);
  parseField('channels', DirectorPatchFieldsSchema.shape.channels.unwrap(), obj.channels);
  parseField('quantity', DirectorPatchFieldsSchema.shape.quantity.unwrap(), obj.quantity);
  parseField('budgetBand', DirectorPatchFieldsSchema.shape.budgetBand.unwrap(), obj.budgetBand);
  if (typeof obj.dueOn === 'string' && obj.dueOn.trim()) {
    const candidateDue = obj.dueOn.trim();
    if (candidateDue >= todayIso) {
      parseField('dueOn', DirectorPatchFieldsSchema.shape.dueOn.unwrap().unwrap(), candidateDue);
    }
  }
  parseField('selectionMode', DirectorPatchFieldsSchema.shape.selectionMode.unwrap(), obj.selectionMode);
  if (typeof obj.assistantNote === 'string') {
    const trimmed = obj.assistantNote.trim().slice(0, 240);
    if (trimmed && !FORBIDDEN_DIRECTOR_OUTPUT.test(trimmed)) {
      parseField('assistantNote', DirectorPatchFieldsSchema.shape.assistantNote.unwrap(), trimmed);
    }
  }

  const candidateReply =
    typeof obj.reply === 'string' && obj.reply.trim().length > 0
      ? obj.reply.trim().slice(0, 320)
      : clean.assistantNote;
  const reply =
    candidateReply && !FORBIDDEN_DIRECTOR_OUTPUT.test(candidateReply)
      ? candidateReply
      : clean.assistantNote;

  let quickReplies: ChatQuickReply[] | undefined;
  if (Array.isArray(obj.quickReplies)) {
    const valid = obj.quickReplies
      .map((item) => ChatQuickReplySchema.safeParse(item))
      .filter((r): r is { success: true; data: ChatQuickReply } => r.success)
      .map((r) => r.data)
      .filter((r) => !FORBIDDEN_DIRECTOR_OUTPUT.test(`${r.label} ${r.hint ?? ''}`))
      .slice(0, 4);
    if (valid.length > 0) quickReplies = valid;
  }

  const hasContent = Object.keys(clean).length > 0 || Boolean(reply) || Boolean(quickReplies?.length);
  return hasContent ? { patch: clean, reply, quickReplies } : null;
}

function isInlineMediaEligible(att: DirectorAttachmentInput, index: number): boolean {
  if (index >= 3 || !att.inlineDataBase64 || att.inlineDataBase64.length > 1_400_000) return false;
  return (
    att.mime.startsWith('image/') ||
    att.mime.startsWith('audio/') ||
    att.mime === 'application/pdf'
  );
}

function buildUserContextText(input: {
  promptText: string;
  currentBrief?: Partial<CampaignBriefData>;
  history?: DirectorHistoryItem[];
  attachments?: DirectorAttachmentInput[];
  inlineMediaEnabled: boolean;
}): string {
  const blocks: string[] = [];
  if (input.currentBrief) {
    const summarySnapshot = {
      intent: input.currentBrief.intent,
      templateRoute: input.currentBrief.templateRoute,
      formatId: input.currentBrief.formatId,
      channels: input.currentBrief.channels,
      quantity: input.currentBrief.quantity,
      budgetBand: input.currentBrief.budgetBand,
      dueOn: input.currentBrief.dueOn,
      selectionMode: input.currentBrief.selectionMode,
      title: input.currentBrief.title,
    };
    blocks.push(`Current brief selections: ${JSON.stringify(summarySnapshot)}`);
  }
  blocks.push(`Latest client message: ${input.promptText.trim()}`);
  if (input.history && input.history.length > 0) {
    const lines = input.history
      .slice(-6)
      .map((h) => `${h.role === 'user' ? 'Client' : 'TWINGS'}: ${h.text.slice(0, 400)}`);
    blocks.push(`Conversation history:\n${lines.join('\n')}`);
  }
  if (input.attachments && input.attachments.length > 0) {
    const attLines = input.attachments.slice(0, 5).map((a, idx) => {
      const kb = Math.max(1, Math.round(a.sizeBytes / 1024));
      if (a.extractedText?.trim()) {
        return `- ${a.name} (${a.mime}, ${kb} KB, text content provided)\n  Extracted content:\n  ${a.extractedText.trim().slice(0, 1200)}`;
      }
      if (input.inlineMediaEnabled && isInlineMediaEligible(a, idx)) {
        return `- ${a.name} (${a.mime}, ${kb} KB, media provided inline)`;
      }
      return `- ${a.name} (${a.mime}, ${kb} KB, filename metadata only — content not readable in chat)`;
    });
    blocks.push(`Uploaded brief files:\n${attLines.join('\n')}`);
  }
  return blocks.join('\n\n');
}

function buildGeminiParts(input: {
  contextText: string;
  attachments?: DirectorAttachmentInput[];
}): GeminiPart[] {
  const parts: GeminiPart[] = [{ text: input.contextText.slice(0, 10_000) }];
  const list = input.attachments ?? [];
  for (let idx = 0; idx < list.length; idx++) {
    const att = list[idx]!;
    if (!isInlineMediaEligible(att, idx) || !att.inlineDataBase64) continue;
    parts.push({
      inlineData: {
        mimeType: att.mime,
        data: att.inlineDataBase64,
      },
    });
  }
  return parts;
}

async function callLocalOllamaJson(
  contextText: string,
  locale: 'ko' | 'en',
  todayIso: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<{ patch: DirectorPatchFields; reply?: string; quickReplies?: ChatQuickReply[] } | null> {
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
          { role: 'user', content: contextText.slice(0, 10_000) },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { message?: { content?: string } };
    const text = body.message?.content?.trim();
    if (!text) return null;
    return sanitizeDirectorOutput(parseJsonText(text), todayIso);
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
  history?: DirectorHistoryItem[];
  currentBrief?: Partial<CampaignBriefData>;
  attachments?: DirectorAttachmentInput[];
  allowBrandOwned?: boolean;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<DirectorResult> {
  const surfaceId = input.surfaceId ?? CAMPAIGN_DIRECTOR_SURFACE_ID;
  const fetchImpl = input.fetchImpl ?? globalThis.fetch;
  const hasInlineMedia = (input.attachments ?? []).some((a, idx) => isInlineMediaEligible(a, idx));
  const timeoutMs = input.timeoutMs ?? (hasInlineMedia ? 15_000 : 12_000);
  const todayIso = kstTodayIso();
  const isFirstTurn = (!input.history || input.history.length === 0) && !input.currentBrief?.title?.trim();
  const deterministicPatch = extractCampaignPatchFromText(input.promptText, new Date(), {
    includeTitleAndSummary: isFirstTurn,
    includeFormatAndIntent: isFirstTurn,
    allowBrandOwned: input.allowBrandOwned ?? true,
  });
  const turnId = `t${Date.now().toString(36)}`;

  const finalize = (
    source: DirectorSource,
    rawPatch: DirectorPatchFields,
    rawReply?: string,
    rawQuickReplies?: ChatQuickReply[],
  ): DirectorResult => {
    const patch: DirectorPatchFields = { ...rawPatch };
    if (input.allowBrandOwned === false) {
      if (patch.templateRoute === 'brand_owned') {
        patch.templateRoute = 'twings_curated';
      }
      if (patch.intent === 'own_template') {
        delete patch.intent;
      }
    }
    const mergedBrief: Partial<CampaignBriefData> = {
      ...(input.currentBrief ?? {}),
      ...patch,
    };
    const inspectedCount =
      source === 'gemini'
        ? (input.attachments ?? []).filter(
            (a, idx) => Boolean(a.extractedText?.trim()) || isInlineMediaEligible(a, idx),
          ).length
        : source === 'local_ollama'
          ? (input.attachments ?? []).filter((a) => Boolean(a.extractedText?.trim())).length
          : 0;
    const totalAtt = input.attachments?.length ?? 0;
    const attachmentHint =
      input.attachments && totalAtt > 0
        ? input.locale === 'en'
          ? inspectedCount === totalAtt
            ? `Reviewed all ${totalAtt} attachment(s) (${input.attachments.map((a) => a.name).join(', ')}). `
            : inspectedCount > 0
              ? `Reviewed ${inspectedCount} readable file(s) and attached ${totalAtt} file(s) (${input.attachments.map((a) => a.name).join(', ')}). `
              : `Attached ${totalAtt} file(s) (${input.attachments.map((a) => a.name).join(', ')}) to your brief. `
          : inspectedCount === totalAtt
            ? `첨부해 주신 자료 ${totalAtt}건(${input.attachments.map((a) => a.name).join(', ')})의 내용을 반영했어요. `
            : inspectedCount > 0
              ? `첨부해 주신 ${totalAtt}건 중 읽을 수 있는 ${inspectedCount}건의 내용을 반영하고 모두 브리프에 첨부했어요. `
              : `첨부해 주신 자료 ${totalAtt}건(${input.attachments.map((a) => a.name).join(', ')})을 브리프에 첨부했어요. `
        : '';
    const changedKeys = Object.keys(patch).filter((k) => k !== 'assistantNote');
    const reply =
      rawReply?.trim() ||
      (changedKeys.length === 0 && totalAtt === 0
        ? input.locale === 'en'
          ? 'Noted in your campaign brief. Let me know if you want to adjust any format, volume, or budget details.'
          : '남겨주신 내용을 브리프 메모에 담았어요. 수량·예산·일정 등 바꾸실 조건이 있다면 편하게 말씀해 주세요.'
        : input.locale === 'en'
          ? `${attachmentHint}Updated your campaign brief options. Add any extra notes or submit right away.`
          : `${attachmentHint}말씀해 주신 내용을 브리프 조건에 반영했어요. 추가로 맞추실 부분이 있다면 편하게 말씀해 주세요.`);
    const cleanPatch: DirectorPatchFields = {
      ...patch,
      assistantNote: (patch.assistantNote ?? reply).slice(0, 240),
    };
    const quickReplies =
      rawQuickReplies && rawQuickReplies.length > 0
        ? rawQuickReplies
        : buildNextQuickReplies(mergedBrief, input.locale);

    return {
      source,
      patch: cleanPatch,
      reply,
      quickReplies,
      messages: buildCampaignChatTurnMessages({
        surfaceId,
        locale: input.locale,
        turnId,
        patch: cleanPatch,
        reply,
        quickReplies,
        briefSnapshot: mergedBrief,
      }),
    };
  };

  const mode = process.env.A2UI_DIRECTOR_MODE?.trim().toLowerCase();
  if (mode === 'deterministic') {
    return finalize('deterministic', deterministicPatch);
  }

  if (mode === 'local_ollama') {
    const ollamaContextText = buildUserContextText({ ...input, inlineMediaEnabled: false });
    const ollamaOut = await callLocalOllamaJson(ollamaContextText, input.locale, todayIso, fetchImpl, timeoutMs);
    if (ollamaOut) {
      return finalize('local_ollama', { ...deterministicPatch, ...ollamaOut.patch }, ollamaOut.reply, ollamaOut.quickReplies);
    }
  }

  const config = studioGeminiConfig(process.env);
  if (config) {
    try {
      const modelOverride = process.env.A2UI_DIRECTOR_GEMINI_MODEL?.trim();
      const geminiContextText = buildUserContextText({ ...input, inlineMediaEnabled: true });
      const raw = await callGeminiJson(
        modelOverride ? { ...config, model: modelOverride } : config,
        fetchImpl,
        {
          system: systemPrompt(input.locale, todayIso),
          parts: buildGeminiParts({ contextText: geminiContextText, attachments: input.attachments }),
          schema: DIRECTOR_RESPONSE_SCHEMA,
          thinking: 'LOW',
          timeoutMs,
        },
      );
      const geminiOut = sanitizeDirectorOutput(raw, todayIso);
      if (geminiOut) {
        return finalize('gemini', { ...deterministicPatch, ...geminiOut.patch }, geminiOut.reply, geminiOut.quickReplies);
      }
    } catch {
      // Fall back cleanly to deterministic extraction below.
    }
  }

  return finalize('deterministic', deterministicPatch);
}
