import { describe, expect, it, vi } from 'vitest';
import {
  TEMPLATES_QC_SLACK_CHANNEL_ID,
  formatTemplatesAutoQcSlackText,
  formatTemplatesQcSlackText,
  notifyTemplatesAutoQcSlack,
  notifyTemplatesQcSlack,
  resolveTemplatesQcSlackConfig,
} from '@/lib/prompts/qc-slack';

describe('templates QC Slack notifications (#templates-qc / C0CR4QG48G3)', () => {
  const sampleEvent = {
    renderId: '11111111-2222-4333-8444-555555555555',
    promptId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    templateSlug: 'star-in-a-virtual-beauty-ad',
    templateTitle: 'Star in a Virtual Beauty Ad',
    templateTitleKo: '가상 뷰티 광고 주인공 되기',
    source: 'yagi' as const,
    medium: 'video' as const,
    versionNumber: 3,
    resolution: '720p',
    verdict: 'hold' as const,
    note: 'Lip-gloss tube <@U12345> & lighting look clean; human double-check requested.',
    authorType: 'ai' as const,
    authorLabel: 'Gemini Vision QC',
  };

  it('stays disabled unless SLACK_TEMPLATES_QC_ENABLED=on and skips gracefully without credentials', async () => {
    expect(resolveTemplatesQcSlackConfig({})).toEqual({ status: 'disabled' });
    expect(await notifyTemplatesQcSlack(sampleEvent, { env: {} })).toEqual({
      status: 'skipped',
      reason: 'disabled',
    });
    expect(
      await notifyTemplatesQcSlack(sampleEvent, { env: { SLACK_TEMPLATES_QC_ENABLED: 'on' } }),
    ).toEqual({
      status: 'skipped',
      reason: 'unconfigured',
    });
  });

  it('sanitizes text and formats pass/hold/fail messages with admin links', () => {
    const text = formatTemplatesQcSlackText(sampleEvent);
    expect(text).toContain('가상 뷰티 광고 주인공 되기');
    expect(text).toContain('star-in-a-virtual-beauty-ad');
    expect(text).toContain('사내 템플릿 · v3 · 720p');
    expect(text).toContain('AI 검수 · Gemini Vision QC');
    expect(text).toContain('&lt;@U12345&gt; &amp; lighting');
    expect(text).not.toContain('<@U12345>');
    expect(text).toContain('/admin/prompts/qc?q=star-in-a-virtual-beauty-ad');
    expect(text).toContain(`/admin/renders/${sampleEvent.renderId}`);
  });

  it('posts to channel C0CR4QG48G3 using bot token and surfaces failures safely', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('https://slack.com/api/chat.postMessage');
      const body = JSON.parse(String(init?.body)) as { channel: string; text: string };
      expect(body.channel).toBe(TEMPLATES_QC_SLACK_CHANNEL_ID);
      expect(body.text).toContain('✅ *통과 (PASS)*');
      return new Response(JSON.stringify({ ok: true, ts: '1700000000.000100' }), { status: 200 });
    });

    const sent = await notifyTemplatesQcSlack(
      { ...sampleEvent, verdict: 'pass', authorType: 'human', authorLabel: 'Byeongsam Yun' },
      {
        env: {
          SLACK_TEMPLATES_QC_ENABLED: 'on',
          SLACK_TEMPLATES_QC_BOT_TOKEN: 'xoxb-test-token',
        },
        fetcher: fetcher as unknown as typeof fetch,
      },
    );
    expect(sent).toEqual({
      status: 'sent',
      channelId: TEMPLATES_QC_SLACK_CHANNEL_ID,
      ts: '1700000000.000100',
    });

    const failingFetcher = vi.fn(async () => {
      throw new Error('socket hang up');
    });
    const failed = await notifyTemplatesQcSlack(sampleEvent, {
      env: {
        SLACK_TEMPLATES_QC_ENABLED: 'on',
        SLACK_TEMPLATES_QC_WEBHOOK_URL: 'https://hooks.slack.com/services/T000/B000/XXXX',
      },
      fetcher: failingFetcher as unknown as typeof fetch,
    });
    expect(failed.status).toBe('failed');
  });

  it('uses AI 크리에이티브 템플릿 label for community sources and formats automated QC alerts', async () => {
    const makerText = formatTemplatesQcSlackText({
      ...sampleEvent,
      source: 'community',
    });
    expect(makerText).toContain('AI 크리에이티브 템플릿 · v3 · 720p');
    expect(makerText).not.toContain('메이커 템플릿');

    const autoLiveText = formatTemplatesAutoQcSlackText({
      autoJobId: '22222222-3333-4444-8555-666666666666',
      renderId: sampleEvent.renderId,
      promptId: sampleEvent.promptId,
      templateSlug: sampleEvent.templateSlug,
      templateTitle: sampleEvent.templateTitle,
      templateTitleKo: sampleEvent.templateTitleKo,
      source: 'yagi',
      medium: 'video',
      versionNumber: 4,
      resolution: '720p',
      subjectLabelKo: '여성 기본 (한국/동아시아)',
      stage: 'auto_passed_live',
      confidence: 0.94,
      aiModel: 'gemini-4-hydrogen-high',
      summary: '얼굴 유사도 및 립글로스 제품 소품 정합성 양호.',
    });
    expect(autoLiveText).toContain('🚀 *자동 QC 통과 · 자동 라이브 반영*');
    expect(autoLiveText).toContain('신뢰도 94%');
    expect(autoLiveText).toContain('gemini-4-hydrogen-high · 기준 인물: 여성 기본 (한국/동아시아)');
    expect(autoLiveText).toContain('/admin/renders/');

    const fetcher = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body)) as { channel: string; text: string };
      expect(parsed.channel).toBe(TEMPLATES_QC_SLACK_CHANNEL_ID);
      expect(parsed.text).toContain('⚠️ *자동 QC 보류 · 사람 검수 필요*');
      return new Response(JSON.stringify({ ok: true, ts: '1700000001.000200' }), { status: 200 });
    });

    const sent = await notifyTemplatesAutoQcSlack(
      {
        autoJobId: '22222222-3333-4444-8555-666666666666',
        renderId: sampleEvent.renderId,
        promptId: sampleEvent.promptId,
        templateSlug: sampleEvent.templateSlug,
        templateTitle: sampleEvent.templateTitle,
        templateTitleKo: sampleEvent.templateTitleKo,
        source: 'community',
        medium: 'video',
        versionNumber: 4,
        resolution: '720p',
        subjectLabelKo: '남성 기본',
        stage: 'needs_human',
        confidence: 0.72,
        aiModel: 'gemini-4-hydrogen-high',
        summary: '부분 흔들림 확인 필요',
      },
      {
        env: {
          SLACK_TEMPLATES_QC_ENABLED: 'on',
          SLACK_TEMPLATES_QC_BOT_TOKEN: 'xoxb-test',
        },
        fetcher: fetcher as unknown as typeof fetch,
      },
    );
    expect(sent).toEqual({
      status: 'sent',
      channelId: TEMPLATES_QC_SLACK_CHANNEL_ID,
      ts: '1700000001.000200',
    });

    const autoClosedText = formatTemplatesAutoQcSlackText({
      autoJobId: '22222222-3333-4444-8555-666666666666',
      renderId: sampleEvent.renderId,
      promptId: sampleEvent.promptId,
      templateSlug: sampleEvent.templateSlug,
      templateTitle: sampleEvent.templateTitle,
      templateTitleKo: sampleEvent.templateTitleKo,
      source: 'yagi',
      medium: 'video',
      versionNumber: 4,
      resolution: '720p',
      subjectLabelKo: '여성 기본 (한국/동아시아)',
      stage: 'auto_closed',
      confidence: 0.92,
      aiModel: 'gemini-4-hydrogen-high',
      summary: '고신뢰도 불합격으로 자동 비공개 전환',
    });
    expect(autoClosedText).toContain('🛑 *자동 QC 불합격 · 라이브 자동 비공개(qc_closed)*');
    expect(autoClosedText).toContain('신뢰도 92%');
  });
});
