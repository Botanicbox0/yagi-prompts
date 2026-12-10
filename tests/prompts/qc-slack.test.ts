import { describe, expect, it, vi } from 'vitest';
import {
  TEMPLATES_QC_SLACK_CHANNEL_ID,
  formatTemplatesQcSlackText,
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
});
