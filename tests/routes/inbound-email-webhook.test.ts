import { createHmac, randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { insertBrandInquiry, loadBrandInquiry } from '@/lib/brands/repo';
import { buildInquiryReplyTo } from '@/lib/inquiries/reply-token';
import type { InboundEmailClient, InboundReceivedEmail } from '@/lib/notify/mailer';
import { InboundEmailFetchError } from '@/lib/notify/mailer-live';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';

const mocks = vi.hoisted(() => ({
  sql: null as SqlRunner | null,
  inboundClient: null as InboundEmailClient | null,
  deferred: [] as Array<() => Promise<void>>,
}));

vi.mock('next/server', async (orig) => {
  const actual = await orig<typeof import('next/server')>();
  return {
    ...actual,
    after: (fn: () => Promise<void>) => {
      mocks.deferred.push(fn);
    },
  };
});
vi.mock('@/lib/db/connect', () => ({ getSqlRunner: async () => mocks.sql }));
vi.mock('@/lib/notify/mailer-live', async (orig) => {
  const actual = await orig<typeof import('@/lib/notify/mailer-live')>();
  return {
    ...actual,
    inboundEmailClientFromEnv: () => mocks.inboundClient,
  };
});

import { GET, POST } from '@/app/api/inbound/email/route';

const TEST_SECRET = 'whsec_' + Buffer.from('abcdef0123456789abcdef0123456789', 'utf8').toString('base64');

function signHeaders(rawBody: string, secret = TEST_SECRET, nowSec = Math.floor(Date.now() / 1000)) {
  const id = `msg_${randomUUID().slice(0, 8)}`;
  const key = Buffer.from(secret.slice(6), 'base64');
  const sig = createHmac('sha256', key).update(`${id}.${nowSec}.${rawBody}`).digest('base64');
  return {
    'content-type': 'application/json',
    'svix-id': id,
    'svix-timestamp': String(nowSec),
    'svix-signature': `v1,${sig}`,
  };
}

describe('POST /api/inbound/email webhook route', () => {
  let h: PromptHarness;
  const savedEnv = { ...process.env };

  beforeEach(async () => {
    h = await promptHarness();
    mocks.sql = h.sql;
    mocks.deferred = [];
    process.env.RESEND_INBOUND_WEBHOOK_SECRET = TEST_SECRET;
    process.env.INBOUND_REPLY_DOMAIN = 'reply.twings.app';
    process.env.NOTIFY_FROM_EMAIL = 'TWINGS <noreply@twings.app>';
  });

  afterEach(async () => {
    process.env = { ...savedEnv };
    mocks.sql = null;
    mocks.inboundClient = null;
    await h.close();
  });

  it('returns 404 with private, no-store when RESEND_INBOUND_WEBHOOK_SECRET is unset', async () => {
    delete process.env.RESEND_INBOUND_WEBHOOK_SECRET;
    const res = await POST(
      new Request('https://twings.app/api/inbound/email', {
        method: 'POST',
        body: '{}',
      }),
    );
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });

  it('returns 405 for GET', () => {
    const res = GET();
    expect(res.status).toBe(405);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });

  it('returns 401 on invalid Svix signature', async () => {
    const res = await POST(
      new Request('https://twings.app/api/inbound/email', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'svix-id': 'msg_bad',
          'svix-timestamp': String(Math.floor(Date.now() / 1000)),
          'svix-signature': 'v1,invalidSignatureBase64==',
        },
        body: JSON.stringify({ type: 'email.received', data: { email_id: 'em_1' } }),
      }),
    );
    expect(res.status).toBe(401);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });

  it('returns 413 when payload exceeds 256KB limit', async () => {
    const oversized = JSON.stringify({ type: 'email.received', data: { padding: 'x'.repeat(270_000) } });
    const res = await POST(
      new Request('https://twings.app/api/inbound/email', {
        method: 'POST',
        headers: signHeaders(oversized),
        body: oversized,
      }),
    );
    expect(res.status).toBe(413);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });

  it('returns 200 ignored for non-email.received events', async () => {
    const body = JSON.stringify({ type: 'email.delivered', data: { email_id: 'em_ok' } });
    const res = await POST(
      new Request('https://twings.app/api/inbound/email', {
        method: 'POST',
        headers: signHeaders(body),
        body,
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, status: 'ignored' });
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });

  it('returns 200 recorded for valid signed email.received and updates inquiry state', async () => {
    const { inquiry } = await insertBrandInquiry(h.sql, {
      locale: 'ko',
      company: '웹훅브랜드',
      contactName: '이담당',
      email: 'lee@brand.example',
      phone: null,
      budgetBand: '10m_30m',
      templateSlug: null,
      timing: null,
      message: '문의드립니다.',
      consentAt: new Date(),
      userId: null,
      requestId: randomUUID(),
    });
    await h.sql.query("update brand_inquiries set status = 'contacted' where id = $1::uuid", [inquiry.id]);

    const replyTo = buildInquiryReplyTo('brand_inquiry', inquiry.id, process.env);
    const emailRecord: InboundReceivedEmail = {
      id: 'em_route_1',
      from: 'lee@brand.example',
      to: [replyTo],
      replyTo: [],
      receivedFor: [],
      subject: 'Re: 견적서',
      text: '견적 확인했습니다. 진행할게요.',
      html: null,
      headers: null,
      messageId: '<route-1@brand.example>',
      createdAt: new Date().toISOString(),
    };
    mocks.inboundClient = { async get(id) { return id === 'em_route_1' ? emailRecord : null; } };

    const body = JSON.stringify({ type: 'email.received', data: { email_id: 'em_route_1' } });
    const res = await POST(
      new Request('https://twings.app/api/inbound/email', {
        method: 'POST',
        headers: signHeaders(body),
        body,
      }),
    );
    expect(res.status).toBe(200);
    const payload = (await res.json()) as Record<string, unknown>;
    expect(payload).toMatchObject({
      ok: true,
      status: 'recorded',
      targetKind: 'brand_inquiry',
      targetId: inquiry.id,
    });
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect((await loadBrandInquiry(h.sql, inquiry.id))?.status).toBe('new');
    expect(mocks.deferred).toHaveLength(1);
    await mocks.deferred[0]!();
  });

  it('returns 503 on retryable Resend fetch failure', async () => {
    mocks.inboundClient = {
      async get() {
        throw new InboundEmailFetchError('rate_limited', true);
      },
    };
    const body = JSON.stringify({ type: 'email.received', data: { email_id: 'em_retryable' } });
    const res = await POST(
      new Request('https://twings.app/api/inbound/email', {
        method: 'POST',
        headers: signHeaders(body),
        body,
      }),
    );
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });
});
