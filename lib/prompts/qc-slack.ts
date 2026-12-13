import { slackSafe } from '@/lib/brand-rooms/team-notice';
import type { PromptSource, TemplateMedium } from '@/lib/prompts/schemas';
import type { QcReviewAuthorType, QcVerdict } from '@/lib/prompts/qc-types';
import { adminUrl } from '@/lib/seo/site-url';

/**
 * Slack notifications for `#templates-qc` (`https://yagiworkshop.slack.com/archives/C0CR4QG48G3`).
 * Best-effort only: disabled unless `SLACK_TEMPLATES_QC_ENABLED === 'on'`, never throws into callers,
 * and sends only sanitized internal template/QC metadata (no customer photos or emails).
 */

export const TEMPLATES_QC_SLACK_CHANNEL_ID = 'C0CR4QG48G3';

export type TemplatesQcSlackConfig =
  | { status: 'disabled' | 'unconfigured' }
  | { status: 'bot'; token: string; channelId: string }
  | { status: 'webhook'; url: string; channelId: string };

export function resolveTemplatesQcSlackConfig(
  env: Record<string, string | undefined> = process.env,
): TemplatesQcSlackConfig {
  if (env.SLACK_TEMPLATES_QC_ENABLED !== 'on') {
    return { status: 'disabled' };
  }
  const channelId = env.SLACK_TEMPLATES_QC_CHANNEL_ID?.trim() || TEMPLATES_QC_SLACK_CHANNEL_ID;
  const webhookUrl = env.SLACK_TEMPLATES_QC_WEBHOOK_URL?.trim();
  if (webhookUrl && /^https:\/\/hooks\.slack\.com\/services\//i.test(webhookUrl)) {
    return { status: 'webhook', url: webhookUrl, channelId };
  }
  const token =
    env.SLACK_TEMPLATES_QC_BOT_TOKEN?.trim() || env.SLACK_BRAND_CONCIERGE_BOT_TOKEN?.trim();
  if (token) {
    return { status: 'bot', token, channelId };
  }
  return { status: 'unconfigured' };
}

export interface TemplatesQcSlackEvent {
  renderId: string;
  promptId: string;
  templateSlug: string;
  templateTitle: string | null;
  templateTitleKo: string | null;
  source: PromptSource;
  medium: TemplateMedium;
  versionNumber: number;
  resolution: string | null;
  verdict: QcVerdict;
  note: string;
  authorType: QcReviewAuthorType;
  authorLabel: string | null;
}

export type TemplatesAutoQcSlackStage =
  | 'auto_passed_live'
  | 'auto_passed_ready'
  | 'needs_human'
  | 'auto_failed'
  | 'auto_closed'
  | 'render_failed';

export interface TemplatesAutoQcSlackEvent {
  autoJobId: string;
  renderId: string | null;
  promptId: string;
  templateSlug: string;
  templateTitle: string | null;
  templateTitleKo: string | null;
  source: PromptSource;
  medium: TemplateMedium;
  versionNumber: number;
  resolution: string | null;
  subjectLabelKo: string | null;
  stage: TemplatesAutoQcSlackStage;
  confidence: number | null;
  aiModel: string | null;
  summary: string;
}

export type TemplatesQcSlackResult =
  | { status: 'sent'; channelId: string; ts?: string }
  | { status: 'skipped'; reason: 'disabled' | 'unconfigured' }
  | { status: 'failed'; reason: string };

function verdictBadge(verdict: QcVerdict): string {
  if (verdict === 'pass') return '✅ *통과 (PASS)*';
  if (verdict === 'fail') return '❌ *실패 (FAIL · 수정 필요)*';
  return '⚠️ *보류 · 사람 검수 필요 (HOLD)*';
}

function autoStageBadge(stage: TemplatesAutoQcSlackStage): string {
  if (stage === 'auto_passed_live') return '🚀 *자동 QC 통과 · 자동 라이브 반영*';
  if (stage === 'auto_passed_ready') return '✅ *자동 QC 통과 · 라이브 승인 대기*';
  if (stage === 'needs_human') return '⚠️ *자동 QC 보류 · 사람 검수 필요*';
  if (stage === 'auto_closed') return '🛑 *자동 QC 불합격 · 라이브 자동 비공개(qc_closed)*';
  if (stage === 'render_failed') return '❌ *자동 QC 720p 렌더 실패*';
  return '❌ *자동 QC 탈락 · 수정 필요*';
}

export function formatTemplatesQcSlackText(event: TemplatesQcSlackEvent): string {
  const title = slackSafe((event.templateTitleKo || event.templateTitle || event.templateSlug).trim());
  const slug = slackSafe(event.templateSlug);
  const originLabel = event.source === 'community' ? 'AI 크리에이티브 템플릿' : '사내 템플릿';
  const qualityLabel = event.medium === 'image' ? '이미지' : (event.resolution ?? '720p');
  const whoPrefix = event.authorType === 'ai' ? 'AI 검수' : '팀원';
  const authorText = event.authorLabel?.trim()
    ? `${whoPrefix} · ${slackSafe(event.authorLabel.trim())}`
    : whoPrefix;
  const cleanNote = event.note.replace(/\s+/g, ' ').trim().slice(0, 400);

  const lines = [
    `${verdictBadge(event.verdict)} — *${title}* (\`${slug}\` · ${originLabel} · v${event.versionNumber} · ${slackSafe(qualityLabel)})`,
    `• *검수 주체:* ${authorText}`,
  ];
  if (cleanNote) {
    lines.push(`• *메모:* ${slackSafe(cleanNote)}`);
  }
  lines.push(
    `• *QC 보드:* ${adminUrl(`/admin/prompts/qc?q=${encodeURIComponent(event.templateSlug)}`)}`,
    `• *렌더 상세:* ${adminUrl(`/admin/renders/${encodeURIComponent(event.renderId)}`)}`,
  );
  return lines.join('\n');
}

export function formatTemplatesAutoQcSlackText(event: TemplatesAutoQcSlackEvent): string {
  const title = slackSafe((event.templateTitleKo || event.templateTitle || event.templateSlug).trim());
  const slug = slackSafe(event.templateSlug);
  const originLabel = event.source === 'community' ? 'AI 크리에이티브 템플릿' : '사내 템플릿';
  const qualityLabel = event.medium === 'image' ? '이미지' : (event.resolution ?? '720p');
  const confText =
    event.confidence !== null && Number.isFinite(event.confidence)
      ? ` · 신뢰도 ${Math.round(event.confidence * 100)}%`
      : '';
  const modelText = event.aiModel?.trim() ? slackSafe(event.aiModel.trim()) : 'Hydrogen 자동 검수';
  const cleanSummary = event.summary.replace(/\s+/g, ' ').trim().slice(0, 400);

  const lines = [
    `${autoStageBadge(event.stage)} — *${title}* (\`${slug}\` · ${originLabel} · v${event.versionNumber} · ${slackSafe(qualityLabel)}${confText})`,
    `• *자동 검수:* ${modelText}${event.subjectLabelKo ? ` · 기준 인물: ${slackSafe(event.subjectLabelKo)}` : ''}`,
  ];
  if (cleanSummary) {
    lines.push(`• *판정 요약:* ${slackSafe(cleanSummary)}`);
  }
  lines.push(`• *QC 보드:* ${adminUrl(`/admin/prompts/qc?q=${encodeURIComponent(event.templateSlug)}`)}`);
  if (event.renderId) {
    lines.push(`• *렌더 상세:* ${adminUrl(`/admin/renders/${encodeURIComponent(event.renderId)}`)}`);
  }
  return lines.join('\n');
}

async function postTemplatesQcSlackText(
  text: string,
  options?: {
    env?: Record<string, string | undefined>;
    fetcher?: typeof fetch;
    timeoutMs?: number;
  },
): Promise<TemplatesQcSlackResult> {
  const env = options?.env ?? process.env;
  const config = resolveTemplatesQcSlackConfig(env);
  if (config.status !== 'bot' && config.status !== 'webhook') {
    return { status: 'skipped', reason: config.status };
  }

  const fetcher = options?.fetcher ?? fetch;
  const controller = new AbortController();
  const timeoutMs = Math.max(500, options?.timeoutMs ?? 4000);
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (config.status === 'webhook') {
      const res = await fetcher(config.url, {
        method: 'POST',
        redirect: 'error',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ text, unfurl_links: false, unfurl_media: false }),
      });
      if (!res.ok) return { status: 'failed', reason: `http_${res.status}` };
      return { status: 'sent', channelId: config.channelId };
    }

    const res = await fetcher('https://slack.com/api/chat.postMessage', {
      method: 'POST',
      redirect: 'error',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({
        channel: config.channelId,
        text,
        unfurl_links: false,
        unfurl_media: false,
      }),
    });
    if (!res.ok) return { status: 'failed', reason: `http_${res.status}` };
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; ts?: string; error?: string };
    if (json.ok === true) {
      return { status: 'sent', channelId: config.channelId, ts: json.ts };
    }
    return { status: 'failed', reason: json.error || 'slack_rejected' };
  } catch (error) {
    const message = error instanceof Error ? error.name : 'transport_error';
    return { status: 'failed', reason: message };
  } finally {
    clearTimeout(timer);
  }
}

export async function notifyTemplatesQcSlack(
  event: TemplatesQcSlackEvent,
  options?: {
    env?: Record<string, string | undefined>;
    fetcher?: typeof fetch;
    timeoutMs?: number;
  },
): Promise<TemplatesQcSlackResult> {
  return postTemplatesQcSlackText(formatTemplatesQcSlackText(event), options);
}

export async function notifyTemplatesAutoQcSlack(
  event: TemplatesAutoQcSlackEvent,
  options?: {
    env?: Record<string, string | undefined>;
    fetcher?: typeof fetch;
    timeoutMs?: number;
  },
): Promise<TemplatesQcSlackResult> {
  return postTemplatesQcSlackText(formatTemplatesAutoQcSlackText(event), options);
}
