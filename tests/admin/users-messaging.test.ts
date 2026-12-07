import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AdminContext } from '@/lib/admin/context';
import { dispatchAdmin } from '@/lib/admin/dispatch';
import { ADMIN_OPERATION_NAMES } from '@/lib/admin/operations';
import { processInboundEmailWebhook } from '@/lib/inquiries/inbound';
import { parseInquiryReplyAddress } from '@/lib/inquiries/reply-token';
import { loadInquiryRepliesByTargets } from '@/lib/inquiries/repo';
import { sendDirectMessagesToUsers, USER_MESSAGE_MAX_BATCH } from '@/lib/inquiries/service';
import type { InboundEmailClient, InboundReceivedEmail } from '@/lib/notify/mailer';
import type { PushMessage, PushSender } from '@/lib/notify/push';
import { FIXTURE_USERS } from '@/scripts/fixtures';
import { adminHarness, formOf, viewerOf, type AdminHarness } from '@/tests/helpers/admin';
import { testPushKeys } from '@/tests/helpers/push';

const INBOUND_ENV = {
  NOTIFY_FROM_EMAIL: 'TWINGS <noreply@twings.app>',
  INBOUND_REPLY_DOMAIN: 'reply.twings.app',
  RESEND_INBOUND_WEBHOOK_SECRET: 'whsec_' + Buffer.from('0123456789abcdef0123456789abcdef', 'utf8').toString('base64'),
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

describe('admin /admin/users direct messaging (user.message)', () => {
  let h: AdminHarness;
  let adminViewer = viewerOf('admin');

  beforeEach(async () => {
    h = await adminHarness();
    adminViewer = { ...viewerOf('admin'), userId: FIXTURE_USERS.admin.id };
  });

  afterEach(async () => {
    await h.close();
  });

  it('registers user.message in ADMIN_OPERATION_NAMES and blocks non-admins before parsing', async () => {
    expect(ADMIN_OPERATION_NAMES).toContain('user.message');

    for (const tier of ['anon', 'free', 'pro'] as const) {
      const res = await dispatchAdmin(
        'user.message',
        formOf('user.message', { userIds: [FIXTURE_USERS.free.id], body: 'unauthorized attempt' }),
        h.ctx(viewerOf(tier)),
      );
      expect(res).toMatchObject({ ok: false, code: 'forbidden' });
    }
    expect(h.mailer.sent).toHaveLength(0);
  });

  it('validates userIds bounds, UUID format, empty body, and missing profiles', async () => {
    const emptyUsers = await dispatchAdmin(
      'user.message',
      formOf('user.message', { body: 'hello' }),
      h.ctx(adminViewer),
    );
    expect(emptyUsers).toMatchObject({ ok: false, code: 'invalid' });

    const badUuid = await dispatchAdmin(
      'user.message',
      formOf('user.message', { userIds: ['not-a-uuid'], body: 'hello' }),
      h.ctx(adminViewer),
    );
    expect(badUuid).toMatchObject({ ok: false, code: 'invalid' });

    const tooMany = Array.from({ length: USER_MESSAGE_MAX_BATCH + 1 }, () => randomUUID());
    const overflow = await dispatchAdmin(
      'user.message',
      formOf('user.message', { userIds: tooMany, body: 'hello' }),
      h.ctx(adminViewer),
    );
    expect(overflow).toMatchObject({ ok: false, code: 'invalid' });

    const emptyBody = await dispatchAdmin(
      'user.message',
      formOf('user.message', { userIds: [FIXTURE_USERS.free.id], body: '   ' }),
      h.ctx(adminViewer),
    );
    expect(emptyBody).toMatchObject({ ok: false, code: 'invalid' });

    const missingOnly = await dispatchAdmin(
      'user.message',
      formOf('user.message', { userIds: [randomUUID()], body: 'hello' }),
      h.ctx(adminViewer),
    );
    expect(missingOnly).toMatchObject({ ok: false, code: 'notFound' });
  });

  it('delivers direct email with signed Reply-To + in-app mirror, handles Kakao/no-email + push, skips duplicates, and routes customer email replies', async () => {
    const prevInbound = process.env.INBOUND_REPLY_DOMAIN;
    const prevSecret = process.env.RESEND_INBOUND_WEBHOOK_SECRET;
    process.env.INBOUND_REPLY_DOMAIN = INBOUND_ENV.INBOUND_REPLY_DOMAIN;
    process.env.RESEND_INBOUND_WEBHOOK_SECRET = INBOUND_ENV.RESEND_INBOUND_WEBHOOK_SECRET;

    try {
      const sql = h.ctx().sql;
      const emailUserId = randomUUID();
      const kakaoUserId = randomUUID();
      const missingUserId = randomUUID();
      const recipientEmail = 'customer@example.test';
      await sql.query('insert into auth.users (id) values ($1), ($2)', [emailUserId, kakaoUserId]);
      await sql.query(
        `insert into profiles (id, email, display_name, locale, plan, is_admin)
         values
           ($1, $2, '이메일고객', 'ko', 'free', false),
           ($3, 'kakao_9988@no-email.invalid', '카카오고객', 'ko', 'free', false)`,
        [emailUserId, recipientEmail, kakaoUserId],
      );

      const { p256dh, auth } = testPushKeys();
      await sql.query(
        "insert into push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, 'https://push.test/kakao-user', $2, $3)",
        [kakaoUserId, p256dh, auth],
      );

      const push = fakePushRecorder();
      const requestId = randomUUID();

      // 1) Direct service batch (proves push delivery + email + no-email + missing + idempotency)
      const out = await sendDirectMessagesToUsers(
        {
          sql,
          mailer: h.mailer,
          pushSender: push.sender,
          siteUrl: 'https://twings.app',
          env: INBOUND_ENV,
        },
        adminViewer,
        {
          userIds: [emailUserId, kakaoUserId, missingUserId],
          subject: 'TWINGS 이용 안내',
          body: '안녕하세요, 새로운 기능을 확인해 보세요.\n\n궁금한 점이 있으면 답장으로 알려주세요.',
          requestId,
        },
      );
      expect(out).toMatchObject({
        ok: true,
        totalSelected: 3,
        sentEmailCount: 1,
        failedEmailCount: 0,
        inAppOnlyCount: 1,
        pushSentCount: 1,
        duplicateCount: 0,
        notFoundCount: 1,
      });

      expect(h.mailer.sent).toHaveLength(1);
      const mailed = h.mailer.sent[0]!;
      expect(mailed.to).toBe(recipientEmail);
      expect(mailed.subject).toBe('TWINGS 이용 안내');
      expect(mailed.html).not.toMatch(/Slack|슬랙|webhook/i);
      expect(mailed.text).not.toMatch(/Slack|슬랙|webhook/i);

      const parsedReplyTo = parseInquiryReplyAddress(mailed.replyTo ?? '', INBOUND_ENV);
      expect(parsedReplyTo).toMatchObject({
        targetKind: 'consumer_support',
        targetId: emailUserId,
      });

      expect(push.sent).toHaveLength(1);
      expect(push.sent[0]!.message.title).toBe('TWINGS 이용 안내');

      // Duplicate request with same requestId sends nothing more
      const dupOut = await sendDirectMessagesToUsers(
        {
          sql,
          mailer: h.mailer,
          pushSender: push.sender,
          siteUrl: 'https://twings.app',
          env: INBOUND_ENV,
        },
        adminViewer,
        {
          userIds: [emailUserId, kakaoUserId, missingUserId],
          subject: 'TWINGS 이용 안내',
          body: '안녕하세요, 새로운 기능을 확인해 보세요.',
          requestId,
        },
      );
      expect(dupOut).toMatchObject({
        ok: true,
        duplicateCount: 2,
        notFoundCount: 1,
        sentEmailCount: 0,
        pushSentCount: 0,
      });
      expect(h.mailer.sent).toHaveLength(1);
      expect(push.sent).toHaveLength(1);

      // Verify both users received consumer_support_messages in-app records
      const supportRows = (
        await sql.query<{ user_id: string; author_role: string; body: string }>(
          'select user_id::text as user_id, author_role, body from consumer_support_messages order by user_id',
        )
      ).rows;
      expect(supportRows).toHaveLength(2);
      expect(supportRows.every((r) => r.author_role === 'studio')).toBe(true);

      // 2) Dispatch admin op path + outcome banner token encoding
      const opRequestId = randomUUID();
      const opOutcome = await dispatchAdmin(
        'user.message',
        formOf('user.message', {
          userIds: [emailUserId, kakaoUserId],
          subject: '일괄 공지 테스트',
          body: '운영자 직접 발송 본문입니다.',
          requestId: opRequestId,
        }),
        h.ctx(adminViewer),
      );
      expect(opOutcome).toEqual({
        ok: true,
        code: 'saved',
        detail: 'user_message:2:1:0:1:0:0:0',
      });
      expect(h.mailer.sent).toHaveLength(2);
      expect(h.mailer.sent[1]!.replyTo).toContain('r+c-');

      // 3) Customer replies via email to signed Reply-To -> lands in inquiry_replies + consumer_support_messages + team_notice_deliveries
      const inboundClient = makeFakeInboundClient({
        em_user_reply: {
          id: 'em_user_reply',
          from: recipientEmail,
          to: [h.mailer.sent[1]!.replyTo!],
          replyTo: [],
          receivedFor: [],
          subject: 'Re: 일괄 공지 테스트',
          text: '안내 감사합니다! 잘 확인했습니다.\n\nOn Mon, Dec 7, 2026 at 5:00 PM TWINGS wrote:\n> 이전 메일',
          html: null,
          headers: null,
          messageId: '<reply-direct-1@example.com>',
          createdAt: new Date().toISOString(),
        },
      });
      const inboundRes = await processInboundEmailWebhook(
        { sql, inboundClient, env: INBOUND_ENV },
        { type: 'email.received', data: { email_id: 'em_user_reply' } },
      );
      expect(inboundRes).toMatchObject({
        status: 'recorded',
        targetKind: 'consumer_support',
        targetId: emailUserId,
      });

      const thread = (
        await loadInquiryRepliesByTargets(sql, [{ targetKind: 'consumer_support', targetId: emailUserId }])
      ).get(`consumer_support:${emailUserId}`);
      expect(thread?.map((m) => m.direction)).toEqual(['outbound', 'outbound', 'inbound']);
      expect(thread?.[2]?.body).toBe('안내 감사합니다! 잘 확인했습니다.');

      const customerMsgs = (
        await sql.query<{ author_role: string; body: string }>(
          "select author_role, body from consumer_support_messages where user_id = $1::uuid and author_role = 'customer'",
          [emailUserId],
        )
      ).rows;
      expect(customerMsgs).toEqual([
        { author_role: 'customer', body: '안내 감사합니다! 잘 확인했습니다.' },
      ]);

      const notices = (
        await sql.query<{ kind: string; surface: string | null }>(
          "select kind, surface from team_notice_deliveries where kind = 'inquiry_reply'",
        )
      ).rows;
      expect(notices).toEqual([{ kind: 'inquiry_reply', surface: 'consumer_support' }]);
    } finally {
      if (prevInbound === undefined) delete process.env.INBOUND_REPLY_DOMAIN;
      else process.env.INBOUND_REPLY_DOMAIN = prevInbound;
      if (prevSecret === undefined) delete process.env.RESEND_INBOUND_WEBHOOK_SECRET;
      else process.env.RESEND_INBOUND_WEBHOOK_SECRET = prevSecret;
    }
  });

  it('preserves userDirectMessageEmail template when retrying a failed email via inquiryReply.retry', async () => {
    const sql = h.ctx().sql;
    const emailUserId = randomUUID();
    await sql.query('insert into auth.users (id) values ($1)', [emailUserId]);
    await sql.query(
      "insert into profiles (id, email, display_name, locale, plan, is_admin) values ($1, 'retry@example.test', '재시도고객', 'ko', 'free', false)",
      [emailUserId],
    );

    const nullMailCtx: AdminContext = {
      ...h.ctx(adminViewer),
      mail: { mailer: null, siteUrl: 'https://twings.app' },
    };
    const failedOutcome = await dispatchAdmin(
      'user.message',
      formOf('user.message', {
        userIds: [emailUserId],
        subject: '재전송 확인 제목',
        body: '메일 실패 후 재전송 본문',
      }),
      nullMailCtx,
    );
    expect(failedOutcome).toMatchObject({ ok: false, code: 'unknown' });

    const failedRow = (
      await sql.query<{ id: string; email_status: string }>(
        "select id::text as id, email_status from inquiry_replies where target_kind = 'consumer_support' and target_id = $1::uuid limit 1",
        [emailUserId],
      )
    ).rows[0]!;
    expect(failedRow.email_status).toBe('failed');

    const retryOutcome = await dispatchAdmin(
      'inquiryReply.retry',
      formOf('inquiryReply.retry', { id: failedRow.id }),
      h.ctx(adminViewer),
    );
    expect(retryOutcome).toMatchObject({ ok: true, code: 'saved' });
    expect(h.mailer.sent).toHaveLength(1);
    expect(h.mailer.sent[0]!.subject).toBe('재전송 확인 제목');
    expect(h.mailer.sent[0]!.html).toContain('재전송 확인 제목');
    expect(h.mailer.sent[0]!.html).not.toContain('문의하신 내용');
  });
});
