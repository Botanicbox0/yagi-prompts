import { createHmac, randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ADMIN_OPERATION_NAMES } from '@/lib/admin/operations';
import { dispatchAdmin } from '@/lib/admin/dispatch';
import { runSupportReplyOperation } from '@/lib/admin/support-operations';
import { insertBrandInquiry, loadBrandInquiry } from '@/lib/brands/repo';
import { extractReplyText, processInboundEmailWebhook, verifyResendWebhookSignature } from '@/lib/inquiries/inbound';
import { buildInquiryReplyTo, parseInquiryReplyAddress } from '@/lib/inquiries/reply-token';
import { loadInquiryRepliesByTargets } from '@/lib/inquiries/repo';
import {
  notifyCustomerOfSupportReply,
  replyToBrandInquiry,
  replyToRenderFeedback,
  retryInquiryReplyEmail,
} from '@/lib/inquiries/service';
import type { InboundEmailClient, InboundReceivedEmail } from '@/lib/notify/mailer';
import { createFakeMailer } from '@/lib/notify/mailer-fake';
import type { PushMessage, PushSender } from '@/lib/notify/push';
import { upsertRenderFeedback, loadRenderFeedback } from '@/lib/renders/feedback';
import { insertRenderJob } from '@/lib/renders/repo';
import { FIXTURE_USERS } from '@/scripts/fixtures';
import { viewerOf } from '@/tests/helpers/admin';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';
import { testPushKeys } from '@/tests/helpers/push';
import type { AdminContext } from '@/lib/admin/context';

const SITE_URL = 'https://twings.app';
const TEST_SECRET = 'whsec_' + Buffer.from('0123456789abcdef0123456789abcdef', 'utf8').toString('base64');
const INBOUND_ENV = {
  NOTIFY_FROM_EMAIL: 'TWINGS <noreply@twings.app>',
  INBOUND_REPLY_DOMAIN: 'reply.twings.app',
  RESEND_INBOUND_WEBHOOK_SECRET: TEST_SECRET,
};

function fakePushRecorder() {
  const sent: Array<{ endpoint: string; message: PushMessage }> = [];
  const sender: PushSender = {
    kind: 'fake-push',
    async send(target, message) {
      sent.push({ endpoint: target.endpoint, message });
      return { ok: true };
    },
  };
  return { sender, sent };
}

function makeFakeInboundClient(map: Record<string, InboundReceivedEmail>): InboundEmailClient {
  return {
    async get(emailId: string) {
      return map[emailId] ?? null;
    },
  };
}

describe('inquiry bidirectional replies and inbound email webhook processor', () => {
  let h: PromptHarness;
  let templateId: string;

  beforeEach(async () => {
    h = await promptHarness();
    templateId = (
      await h.sql.query<{ id: string }>("select id from prompt_items where slug = 'neon-alley-dolly' limit 1")
    ).rows[0]!.id;
  });

  afterEach(async () => {
    await h.close();
  });

  it('registers the new inquiry admin operations in ADMIN_OPERATION_NAMES', () => {
    expect(ADMIN_OPERATION_NAMES).toContain('brandInquiry.reply');
    expect(ADMIN_OPERATION_NAMES).toContain('renderFeedback.reply');
    expect(ADMIN_OPERATION_NAMES).toContain('inquiryReply.retry');
  });

  it('sends brand inquiry reply with signed Reply-To, transitions new -> contacted, and prevents duplicate sends and internal leaks', async () => {
    const mailer = createFakeMailer();
    const { inquiry } = await insertBrandInquiry(h.sql, {
      locale: 'ko',
      company: '아모레 테스트',
      contactName: '김담당',
      email: 'brand@example.com',
      phone: '010-1234-5678',
      budgetBand: '10m_30m',
      templateSlug: 'neon-alley-dolly',
      timing: '다음 달',
      message: '브랜드 캠페인 견적과 제작 일정 문의드립니다.',
      consentAt: new Date(),
      userId: null,
      requestId: randomUUID(),
    });

    const reqId = randomUUID();
    const res1 = await replyToBrandInquiry(
      { sql: h.sql, mailer, siteUrl: SITE_URL, env: INBOUND_ENV },
      viewerOf('admin'),
      { inquiryId: inquiry.id, body: '안녕하세요, 제안서와 예상 일정을 함께 보내드립니다.', requestId: reqId },
    );
    expect(res1.ok).toBe(true);
    if (!res1.ok) throw new Error('expected ok');
    expect(res1.duplicate).toBe(false);
    expect(res1.emailSent).toBe(true);
    expect(res1.reply.emailStatus).toBe('sent');
    expect(res1.reply.direction).toBe('outbound');
    expect(res1.reply.channel).toBe('email');

    const sentEmail = mailer.sent[0]!;
    expect(sentEmail.to).toBe('brand@example.com');
    expect(sentEmail.replyTo).toBe(buildInquiryReplyTo('brand_inquiry', inquiry.id, INBOUND_ENV));
    expect(parseInquiryReplyAddress(sentEmail.replyTo!, INBOUND_ENV)).toEqual({
      targetKind: 'brand_inquiry',
      targetId: inquiry.id,
      address: sentEmail.replyTo,
    });
    expect(sentEmail.html).not.toMatch(/Slack|슬랙|webhook/i);
    expect(sentEmail.text).not.toMatch(/Slack|슬랙|webhook/i);

    const updated = await loadBrandInquiry(h.sql, inquiry.id);
    expect(updated?.status).toBe('contacted');

    // Duplicate requestId must not send a second email
    const res2 = await replyToBrandInquiry(
      { sql: h.sql, mailer, siteUrl: SITE_URL, env: INBOUND_ENV },
      viewerOf('admin'),
      { inquiryId: inquiry.id, body: '안녕하세요, 제안서와 예상 일정을 함께 보내드립니다.', requestId: reqId },
    );
    expect(res2.ok && res2.duplicate).toBe(true);
    expect(mailer.sent).toHaveLength(1);
  });

  it('records failed brand inquiry email, keeps status=new, and succeeds on inquiryReply.retry', async () => {
    const mailer = createFakeMailer({ failures: [{ retryable: true, error: 'temporary_smtp_failure' }] });
    const { inquiry } = await insertBrandInquiry(h.sql, {
      locale: 'en',
      company: 'Acme Global',
      contactName: 'Jane',
      email: 'jane@example.com',
      phone: null,
      budgetBand: '3m_10m',
      templateSlug: 'undecided',
      timing: null,
      message: 'Looking for a custom brand reel package.',
      consentAt: new Date(),
      userId: null,
      requestId: randomUUID(),
    });

    const first = await replyToBrandInquiry(
      { sql: h.sql, mailer, siteUrl: SITE_URL, env: INBOUND_ENV },
      viewerOf('admin'),
      { inquiryId: inquiry.id, body: 'Sharing our deck shortly.' },
    );
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error('expected ok');
    expect(first.emailSent).toBe(false);
    expect(first.reply.emailStatus).toBe('failed');
    expect(first.reply.emailError).toBe('temporary_smtp_failure');
    expect((await loadBrandInquiry(h.sql, inquiry.id))?.status).toBe('new');

    const retry = await retryInquiryReplyEmail(
      { sql: h.sql, mailer, siteUrl: SITE_URL, env: INBOUND_ENV },
      { replyId: first.reply.id },
    );
    expect(retry.ok).toBe(true);
    if (!retry.ok) throw new Error('expected ok');
    expect(retry.emailSent).toBe(true);
    expect(retry.reply.emailStatus).toBe('sent');
    expect(mailer.sent).toHaveLength(1);
    expect((await loadBrandInquiry(h.sql, inquiry.id))?.status).toBe('contacted');
  });

  it('sends render feedback reply via email + in-app + Web Push when user has deliverable email', async () => {
    const mailer = createFakeMailer();
    const push = fakePushRecorder();
    const { p256dh, auth } = testPushKeys();
    const renderId = randomUUID();
    await insertRenderJob(h.sql, {
      id: renderId,
      userId: FIXTURE_USERS.free.id,
      templateId,
      templateSlug: 'neon-alley-dolly',
      medium: 'video',
      engine: 'seedance-2.0',
      aspect: '9:16',
      locale: 'ko',
      inputKey: `${renderId}/input.png`,
      inputMime: 'image/png',
    });
    const fb = await upsertRenderFeedback(h.sql, {
      renderId,
      userId: FIXTURE_USERS.free.id,
      reason: 'face',
      message: '얼굴 각도가 조금 어색해요.',
    });
    await h.sql.query(
      "insert into push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, 'https://push.test/device-1', $2, $3)",
      [FIXTURE_USERS.free.id, p256dh, auth],
    );

    const out = await replyToRenderFeedback(
      { sql: h.sql, mailer, pushSender: push.sender, siteUrl: SITE_URL, env: INBOUND_ENV },
      viewerOf('admin'),
      { feedbackId: fb.id, body: '확인 후 새로운 무료 재생성 크레딧으로 도와드리겠습니다.' },
    );
    expect(out.ok).toBe(true);
    if (!out.ok) throw new Error('expected ok');
    expect(out.emailSent).toBe(true);
    expect(out.pushSentCount).toBe(1);
    expect(out.reply.channel).toBe('email_and_in_app');
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]!.html).not.toMatch(/Slack|슬랙|webhook/i);
    expect(push.sent).toHaveLength(1);

    const supportMsgs = (
      await h.sql.query<{ author_role: string; body: string }>(
        'select author_role, body from consumer_support_messages where user_id = $1::uuid',
        [FIXTURE_USERS.free.id],
      )
    ).rows;
    expect(supportMsgs).toEqual([
      { author_role: 'studio', body: '확인 후 새로운 무료 재생성 크레딧으로 도와드리겠습니다.' },
    ]);
    expect((await loadRenderFeedback(h.sql, renderId))?.status).toBe('replied');
  });

  it('delivers Kakao / no-email render feedback reply via in-app + Web Push without failing email', async () => {
    const mailer = createFakeMailer();
    const push = fakePushRecorder();
    const { p256dh, auth } = testPushKeys();
    const kakaoUserId = randomUUID();
    await h.sql.query('insert into auth.users (id) values ($1)', [kakaoUserId]);
    await h.sql.query(
      "insert into profiles (id, email, display_name, locale, plan, is_admin) values ($1, 'kakao_12345@no-email.invalid', '카카오회원', 'ko', 'free', false)",
      [kakaoUserId],
    );
    const renderId = randomUUID();
    await insertRenderJob(h.sql, {
      id: renderId,
      userId: kakaoUserId,
      templateId,
      templateSlug: 'neon-alley-dolly',
      medium: 'video',
      engine: 'seedance-2.0',
      aspect: '9:16',
      locale: 'ko',
      inputKey: `${renderId}/input.png`,
      inputMime: 'image/png',
    });
    const fb = await upsertRenderFeedback(h.sql, {
      renderId,
      userId: kakaoUserId,
      reason: 'playback',
      message: '재생이 끊겨요.',
    });
    await h.sql.query(
      "insert into push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, 'https://push.test/kakao-dev', $2, $3)",
      [kakaoUserId, p256dh, auth],
    );

    const out = await replyToRenderFeedback(
      { sql: h.sql, mailer, pushSender: push.sender, siteUrl: SITE_URL, env: INBOUND_ENV },
      viewerOf('admin'),
      { feedbackId: fb.id, body: '카카오 계정도 앱 내 메시지와 푸시로 바로 확인하실 수 있어요.' },
    );
    expect(out.ok).toBe(true);
    if (!out.ok) throw new Error('expected ok');
    expect(out.emailSent).toBe(false);
    expect(out.reply.channel).toBe('in_app');
    expect(out.reply.emailStatus).toBe('not_applicable');
    expect(out.pushSentCount).toBe(1);
    expect(mailer.sent).toHaveLength(0);
    expect((await loadRenderFeedback(h.sql, renderId))?.status).toBe('replied');
  });

  it('sends customer notification email for brand and consumer support.reply', async () => {
    const mailer = createFakeMailer();
    const push = fakePushRecorder();
    const orgId = randomUUID();
    await h.sql.query(
      'insert into brand_organizations (id, name, created_by, request_id) values ($1, $2, $3, $4)',
      [orgId, '브랜드스튜디오', FIXTURE_USERS.free.id, randomUUID()],
    );
    await h.sql.query(
      "insert into brand_memberships (organization_id, user_id, role, status) values ($1, $2, 'owner', 'active')",
      [orgId, FIXTURE_USERS.free.id],
    );

    const brandOut = await runSupportReplyOperation(
      {
        sql: h.sql,
        viewer: viewerOf('admin'),
        mail: { mailer, siteUrl: SITE_URL },
      } as unknown as AdminContext,
      {
        targetType: 'brand',
        organizationId: orgId,
        userId: '',
        deliveryId: '',
        body: '워크스페이스 요청하신 에셋을 업로드했습니다.',
        requestId: randomUUID(),
      },
      { env: INBOUND_ENV },
    );
    expect(brandOut).toMatchObject({ ok: true });

    const consumerOut = await notifyCustomerOfSupportReply(
      { sql: h.sql, mailer, pushSender: push.sender, siteUrl: SITE_URL, env: INBOUND_ENV },
      viewerOf('admin'),
      { targetType: 'consumer', targetId: FIXTURE_USERS.free.id, body: '계정 확인 완료했습니다.', requestId: randomUUID() },
    );
    expect(consumerOut.ok).toBe(true);
    expect(mailer.sent).toHaveLength(2);
    expect(mailer.sent[0]!.replyTo).toBe(buildInquiryReplyTo('brand_support', orgId, INBOUND_ENV));
    expect(mailer.sent[1]!.replyTo).toBe(buildInquiryReplyTo('consumer_support', FIXTURE_USERS.free.id, INBOUND_ENV));

    const brandForm = new FormData();
    brandForm.set('id', orgId);
    brandForm.set('body', 'Invalid');
    expect((await dispatchAdmin('inquiryReply.retry', brandForm, { sql: h.sql, viewer: viewerOf('admin') } as unknown as AdminContext)).ok).toBe(false);
  });

  it('verifies Svix signatures and strips quoted reply history across EN/KO/HTML cleanly', () => {
    const rawBody = JSON.stringify({ type: 'email.received', data: { email_id: 'em_123' } });
    const nowSec = 1_800_000_000;
    const msgId = 'msg_abc123';
    const key = Buffer.from(TEST_SECRET.slice(6), 'base64');
    const sig = createHmac('sha256', key).update(`${msgId}.${nowSec}.${rawBody}`).digest('base64');
    const headers = {
      'svix-id': msgId,
      'svix-timestamp': String(nowSec),
      'svix-signature': `v1,${sig}`,
    };
    expect(verifyResendWebhookSignature({ rawBody, headers, secret: TEST_SECRET, nowSec })).toBe(true);
    expect(verifyResendWebhookSignature({ rawBody: rawBody + ' ', headers, secret: TEST_SECRET, nowSec })).toBe(false);
    expect(verifyResendWebhookSignature({ rawBody, headers, secret: TEST_SECRET, nowSec: nowSec + 301 })).toBe(false);

    expect(
      extractReplyText({
        text: '네, 다음 주 화요일 오후 2시 가능합니다!\n\nOn Mon, Dec 7, 2026 at 10:00 AM TWINGS wrote:\n> 이전 안내 내용',
      }),
    ).toBe('네, 다음 주 화요일 오후 2시 가능합니다!');

    expect(
      extractReplyText({
        text: '네 확인했습니다.\n\n2026년 12월 7일 (월) 오후 1:00, TWINGS님이 작성:\n> 이전 메일',
      }),
    ).toBe('네 확인했습니다.');

    expect(
      extractReplyText({
        html: '<p>Thanks, &amp; we are ready!</p><blockquote>Quoted text</blockquote>',
      }),
    ).toBe('Thanks, & we are ready!');
  });

  it('ingests inbound email replies for all 4 targets, handles Message-ID fallback, avoids loops, is idempotent, and enqueues team_notice_deliveries', async () => {
    const mailer = createFakeMailer();

    // 1) brand_inquiry via signed Reply-To -> reopens contacted -> new
    const { inquiry } = await insertBrandInquiry(h.sql, {
      locale: 'ko',
      company: '인바운드주식회사',
      contactName: '박대표',
      email: 'ceo@inbound.example',
      phone: null,
      budgetBand: 'over_30m',
      templateSlug: null,
      timing: null,
      message: '초기 문의입니다.',
      consentAt: new Date(),
      userId: null,
      requestId: randomUUID(),
    });
    const out1 = await replyToBrandInquiry(
      { sql: h.sql, mailer, siteUrl: SITE_URL, env: INBOUND_ENV },
      viewerOf('admin'),
      { inquiryId: inquiry.id, body: '미팅 시간 알려주세요.' },
    );
    expect(out1.ok && out1.reply.id).toBeTruthy();
    if (!out1.ok) throw new Error('expected ok');
    await h.sql.query("update inquiry_replies set message_id_header = '<out-msg-1@twings.app>' where id = $1::uuid", [
      out1.reply.id,
    ]);

    // 2) render_feedback via In-Reply-To header fallback -> reopens replied -> new + mirrors consumer_support_messages
    const renderId = randomUUID();
    await insertRenderJob(h.sql, {
      id: renderId,
      userId: FIXTURE_USERS.free.id,
      templateId,
      templateSlug: 'neon-alley-dolly',
      medium: 'video',
      engine: 'seedance-2.0',
      aspect: '9:16',
      locale: 'ko',
      inputKey: `${renderId}/input.png`,
      inputMime: 'image/png',
    });
    const fb = await upsertRenderFeedback(h.sql, {
      renderId,
      userId: FIXTURE_USERS.free.id,
      reason: 'mismatch',
      message: '배경이 달라요.',
    });
    const fbOut = await replyToRenderFeedback(
      { sql: h.sql, mailer, siteUrl: SITE_URL, env: INBOUND_ENV },
      viewerOf('admin'),
      { feedbackId: fb.id, body: '어떤 구간인지 알려주세요.' },
    );
    if (!fbOut.ok) throw new Error('expected fbOut');
    await h.sql.query("update inquiry_replies set message_id_header = '<fb-out-1@twings.app>' where id = $1::uuid", [
      fbOut.reply.id,
    ]);

    // 3) consumer_support + brand_support setup
    const orgId = randomUUID();
    await h.sql.query(
      'insert into brand_organizations (id, name, created_by, request_id) values ($1, $2, $3, $4)',
      [orgId, '브랜드인바운드', FIXTURE_USERS.free.id, randomUUID()],
    );
    await h.sql.query(
      "insert into brand_memberships (organization_id, user_id, role, status) values ($1, $2, 'owner', 'active')",
      [orgId, FIXTURE_USERS.free.id],
    );

    const inboundClient = makeFakeInboundClient({
      em_brand_inq: {
        id: 'em_brand_inq',
        from: '박대표 <ceo@inbound.example>',
        to: [buildInquiryReplyTo('brand_inquiry', inquiry.id, INBOUND_ENV)],
        replyTo: [],
        receivedFor: [],
        subject: 'Re: 미팅',
        text: '수요일 오전 11시로 부탁드립니다.\n\nOn Mon, TWINGS wrote:\n> 미팅 시간 알려주세요.',
        html: null,
        headers: null,
        messageId: '<in-brand-1@inbound.example>',
        createdAt: new Date().toISOString(),
      },
      em_fb_header: {
        id: 'em_fb_header',
        from: FIXTURE_USERS.free.email,
        to: ['hello@yagiworkshop.xyz'],
        replyTo: [],
        receivedFor: [],
        subject: 'Re: 결과물 문의',
        text: '3초 이후 배경이 흔들립니다.',
        html: null,
        headers: { 'In-Reply-To': '<fb-out-1@twings.app>' },
        messageId: '<in-fb-1@example.com>',
        createdAt: new Date().toISOString(),
      },
      em_cons_sup: {
        id: 'em_cons_sup',
        from: FIXTURE_USERS.free.email,
        to: [buildInquiryReplyTo('consumer_support', FIXTURE_USERS.free.id, INBOUND_ENV)],
        replyTo: [],
        receivedFor: [],
        subject: 'Re: 문의',
        text: '빠른 안내 감사합니다!',
        html: null,
        headers: null,
        messageId: '<in-cons-1@example.com>',
        createdAt: new Date().toISOString(),
      },
      em_brand_sup: {
        id: 'em_brand_sup',
        from: FIXTURE_USERS.free.email,
        to: [buildInquiryReplyTo('brand_support', orgId, INBOUND_ENV)],
        replyTo: [],
        receivedFor: [],
        subject: 'Re: 워크스페이스 문의',
        text: '브랜드 로고 파일 추가로 보냅니다.',
        html: null,
        headers: null,
        messageId: '<in-bsup-1@example.com>',
        createdAt: new Date().toISOString(),
      },
      em_self_loop: {
        id: 'em_self_loop',
        from: 'TWINGS <noreply@twings.app>',
        to: [buildInquiryReplyTo('brand_inquiry', inquiry.id, INBOUND_ENV)],
        replyTo: [],
        receivedFor: [],
        subject: 'Bounce loop',
        text: 'Automated',
        html: null,
        headers: null,
        messageId: '<loop@twings.app>',
        createdAt: new Date().toISOString(),
      },
    });

    const r1 = await processInboundEmailWebhook(
      { sql: h.sql, inboundClient, env: INBOUND_ENV },
      { type: 'email.received', data: { email_id: 'em_brand_inq' } },
    );
    expect(r1.status).toBe('recorded');
    expect((await loadBrandInquiry(h.sql, inquiry.id))?.status).toBe('new');

    // Duplicate delivery of same email_id is idempotent
    const r1Dup = await processInboundEmailWebhook(
      { sql: h.sql, inboundClient, env: INBOUND_ENV },
      { type: 'email.received', data: { email_id: 'em_brand_inq' } },
    );
    expect(r1Dup.status).toBe('duplicate');

    // Message-ID header fallback on render_feedback
    const r2 = await processInboundEmailWebhook(
      { sql: h.sql, inboundClient, env: INBOUND_ENV },
      { type: 'email.received', data: { email_id: 'em_fb_header' } },
    );
    expect(r2).toMatchObject({ status: 'recorded', targetKind: 'render_feedback', targetId: fb.id });
    expect((await loadRenderFeedback(h.sql, renderId))?.status).toBe('new');

    const r3 = await processInboundEmailWebhook(
      { sql: h.sql, inboundClient, env: INBOUND_ENV },
      { type: 'email.received', data: { email_id: 'em_cons_sup' } },
    );
    expect(r3).toMatchObject({ status: 'recorded', targetKind: 'consumer_support', targetId: FIXTURE_USERS.free.id });

    const r4 = await processInboundEmailWebhook(
      { sql: h.sql, inboundClient, env: INBOUND_ENV },
      { type: 'email.received', data: { email_id: 'em_brand_sup' } },
    );
    expect(r4).toMatchObject({ status: 'recorded', targetKind: 'brand_support', targetId: orgId });

    const selfIgnored = await processInboundEmailWebhook(
      { sql: h.sql, inboundClient, env: INBOUND_ENV },
      { type: 'email.received', data: { email_id: 'em_self_loop' } },
    );
    expect(selfIgnored).toEqual({ status: 'ignored', reason: 'self_sender' });

    const loaded = await loadInquiryRepliesByTargets(h.sql, [
      { targetKind: 'brand_inquiry', targetId: inquiry.id },
      { targetKind: 'render_feedback', targetId: fb.id },
    ]);
    expect(loaded.get(`brand_inquiry:${inquiry.id}`)?.map((x) => x.direction)).toEqual(['outbound', 'inbound']);
    expect(loaded.get(`render_feedback:${fb.id}`)?.map((x) => x.direction)).toEqual(['outbound', 'inbound']);

    const brandSupportRows = (
      await h.sql.query<{ author_role: string; body: string }>(
        'select author_role, body from brand_support_messages where organization_id = $1::uuid',
        [orgId],
      )
    ).rows;
    expect(brandSupportRows).toEqual([{ author_role: 'brand', body: '브랜드 로고 파일 추가로 보냅니다.' }]);

    const notices = (
      await h.sql.query<{ kind: string; surface: string | null }>(
        "select kind, surface from team_notice_deliveries where kind = 'inquiry_reply' order by created_at",
      )
    ).rows;
    expect(notices).toHaveLength(4);
  });
});
