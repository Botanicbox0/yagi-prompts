import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { prerender } from 'react-dom/static';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import type { SqlRunner } from '@/lib/db/sql-runner';

const db = vi.hoisted(() => ({ sql: null as SqlRunner | null }));
const VIEWER = vi.hoisted(() => ({
  tier: 'admin' as const,
  userId: 'f0000000-0000-4000-8000-000000000003',
  email: 'admin@yagiworkshop.xyz',
  isAdmin: true as const,
  locale: 'ko' as const,
}));

vi.mock('@/lib/auth/viewer', () => ({ requireAdmin: async () => VIEWER }));
vi.mock('@/lib/db/connect', () => ({ getSqlRunner: async () => db.sql }));
vi.mock('@/lib/i18n/server', () => ({ getLocaleFromHeaders: async () => 'ko' }));
vi.mock('@/lib/routing/request-surface', () => ({
  requestSurface: async () => ({ admin: true }),
  publicHref: (path: string) => `https://twings.app${path}`,
}));

import { FIXTURE_USERS } from '@/scripts/fixtures';
import { promptHarness, type PromptHarness } from '@/tests/helpers/prompts';
import { ADMIN_VIEWER } from '@/tests/helpers/admin';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { ADMIN_QUEUES, adminNextActions } from '@/lib/admin/queues';
import { loadAdminQueues } from '@/lib/admin/queue-load';
import {
  RENDER_ERROR_GROUPS,
  loadPaymentLedger,
  loadRecentRecheckCandidates,
  loadRenderBoard,
  paymentLedgerFilter,
  renderBoardFilter,
} from '@/lib/admin/render-board';
import { insertRenderJob } from '@/lib/renders/repo';
import type { PromptRow } from '@/lib/prompts/repo';
import { PromptCard } from '@/components/admin/prompt-fields';
import AdminHomePage from '@/app/(admin)/admin/page';
import PaymentChecksPage from '@/app/(admin)/admin/payments/page';
import RenderBoardPage from '@/app/(admin)/admin/renders/page';
import AdminCampaignsPage from '@/app/(admin)/admin/campaigns/page';

async function html(node: ReactNode | Promise<ReactNode>) {
  const { prelude } = await prerender(await node);
  return new Response(prelude).text();
}

const ko = getDictionary('ko');
const en = getDictionary('en');
const TEMPLATE = 'neon-alley-dolly';
// Relative to wall clock because RenderBoardPage reads `new Date()` for the 7-day summary window.
const NOW = new Date();
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();

describe('admin UX audit PR 2C — five non-brand admin screens', () => {
  let h: PromptHarness;
  let templateId: string;

  beforeAll(async () => {
    h = await promptHarness();
    db.sql = h.sql;
    templateId = (await h.sql.query<{ id: string }>('select id from prompt_items where slug = $1', [TEMPLATE])).rows[0]!.id;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  afterAll(async () => {
    db.sql = null;
    await h.close();
  });

  it('unifies brand actionable queues in Queue Home, folds clear queues once, and puts handle-now first on mobile', async () => {
    const keys = ADMIN_QUEUES.map((q) => q.key);
    expect(keys).toEqual(
      expect.arrayContaining([
        'brandCampaignsActionable',
        'brandRoomsAwaiting',
        'brandStudioReviewsOpen',
        'brandUninvoicedCycles',
      ]),
    );
    for (const key of [
      'brandCampaignsActionable',
      'brandRoomsAwaiting',
      'brandStudioReviewsOpen',
      'brandUninvoicedCycles',
    ] as const) {
      expect(ADMIN_QUEUES.find((q) => q.key === key)?.group).toBe('brands');
    }

    const actions = adminNextActions({
      brandCampaignsActionable: 2,
      brandRoomsAwaiting: 3,
      brandStudioReviewsOpen: 1,
      brandUninvoicedCycles: 4,
      templates: 0,
    });
    expect(actions.map((a) => [a.key, a.count])).toEqual([
      ['brandCampaignsActionable', 2],
      ['brandRoomsAwaiting', 3],
      ['brandStudioReviewsOpen', 1],
      ['brandUninvoicedCycles', 4],
    ]);

    const loaded = await loadAdminQueues(h.sql, ADMIN_VIEWER, NOW);
    expect(loaded.counts.brandCampaignsActionable).toBe(0);
    expect(loaded.counts.brandRoomsAwaiting).toBe(0);
    expect(loaded.counts.brandStudioReviewsOpen).toBe(0);
    expect(loaded.counts.brandUninvoicedCycles).toBe(0);

    const markup = await html(AdminHomePage());
    expect(markup).toContain('data-admin-next-actions');
    expect(markup).toMatch(/class="[^"]*order-1 lg:order-2[^"]*"[^>]*data-admin-next-actions|data-admin-next-actions[^>]*class="[^"]*order-1 lg:order-2/);
    expect(markup).toMatch(/data-admin-home-pulse[^>]*class="[^"]*order-2 lg:order-1|class="[^"]*order-2 lg:order-1[^"]*"[^>]*data-admin-home-pulse/);
    expect(markup).toContain('data-admin-dormant-queues');
    expect(markup).not.toContain('admin-board-grid');
  });

  it('upgrades PromptCard with review/QC CTAs, untested/missing-price pills, gallery/video#t=0.1 fallbacks, and confirmFeature overflow', async () => {
    expect(ko.admin.promptsLede).toContain('검수 대기');
    expect(ko.admin.promptsLede).toContain('반려');
    expect(en.admin.promptsLede).toContain('rejected');

    const pendingVideoCard = {
      id: '00000000-0000-4000-8000-000000000011',
      slug: 'pending-video-tpl',
      source: 'yagi',
      status: 'pending',
      title: 'Pending video',
      titleKo: '대기 영상 템플릿',
      textVisibility: 'public',
      featured: false,
      priceKrw: 3900,
      priceCents: 390,
      aspectDefault: '9:16',
      createdAt: null,
      publishedAt: null,
      media: {
        video: { staging_key: 'p/vid.mp4', sha256: 'a'.repeat(64), mime: 'video/mp4' },
      },
    } as unknown as PromptRow;

    const pendingHtml = renderToStaticMarkup(
      <PromptCard
        row={pendingVideoCard}
        dict={ko}
        href="/admin/prompts/00000000-0000-4000-8000-000000000011"
        inspectHref="/admin/prompts/00000000-0000-4000-8000-000000000011/inspect"
        locale="ko"
      />,
    );
    expect(pendingHtml).toContain('#t=0.1');
    expect(pendingHtml).toContain('data-card-qc-untested');
    expect(pendingHtml).toContain('data-card-review="pending-video-tpl"');
    expect(pendingHtml).toContain('data-card-qc="pending-video-tpl"');
    expect(pendingHtml).toContain('data-card-overflow="pending-video-tpl"');
    expect(pendingHtml).toContain('overflow-visible');

    const galleryCard = {
      ...pendingVideoCard,
      id: '00000000-0000-4000-8000-000000000012',
      slug: 'gallery-fallback-tpl',
      media: {
        gallery: [{ staging_key: 'p/g1.png', sha256: 'b'.repeat(64), mime: 'image/png' }],
      },
    } as unknown as PromptRow;
    const galleryHtml = renderToStaticMarkup(
      <PromptCard row={galleryCard} dict={ko} href="/admin/prompts/x" locale="ko" />,
    );
    expect(galleryHtml).toContain('<img');
    expect(galleryHtml).toContain('gallery-1');

    const publishedZeroPriceCard = {
      ...pendingVideoCard,
      id: '00000000-0000-4000-8000-000000000013',
      slug: 'live-zero-price-tpl',
      status: 'published',
      priceKrw: 0,
      priceCents: 0,
      featured: false,
      media: {},
    } as unknown as PromptRow;
    const publishedHtml = await html(
      <PromptCard
        row={publishedZeroPriceCard}
        dict={ko}
        href="/admin/prompts/00000000-0000-4000-8000-000000000013"
        locale="ko"
      />,
    );
    expect(publishedHtml).toContain('data-card-price-missing');
    expect(publishedHtml).toContain('data-card-qc-untested');
    expect(publishedHtml).toContain('name="confirmFeature"');
    expect(publishedHtml).toContain('name="_op" value="prompt.feature"');
    expect(publishedHtml).toContain('data-card-feature="live-zero-price-tpl"');
  });

  it('surfaces high-contrast payment env banner, KRW+USD unit cost, and 1-click quick-recheck queue', async () => {
    const renderId = randomUUID();
    const orderId = randomUUID();
    await insertRenderJob(h.sql, {
      id: renderId,
      userId: FIXTURE_USERS.free.id,
      templateId,
      templateSlug: TEMPLATE,
      medium: 'video',
      engine: 'seedance-2.0',
      aspect: '9:16',
      locale: 'ko',
      inputKey: 'private/in.jpg',
      inputMime: 'image/jpeg',
    });
    await h.sql.query(
      `update render_jobs set status = 'failed', error_code = 'engine_error', cost_usd = 1.45, created_at = $2::timestamptz, finished_at = $2::timestamptz where id = $1`,
      [renderId, hoursAgo(1)],
    );
    await h.sql.query(
      `insert into billing_payments (id, user_id, environment, amount_krw, status, failure_code, payment_key, template_id, template_slug,
         order_name, aspect, locale, render_ref, input_key, input_mime, render_id, consent_at, approved_at, expires_at)
       values ($1, $2, 'live', 7900, 'refund_pending', 'refund_manual', $3, $4, $5, 'audit-2c payment', '9:16', 'ko', $6,
         'private/in.jpg', 'image/jpeg', $6, now(), now(), now() + interval '1 day')`,
      [orderId, FIXTURE_USERS.free.id, `live-${orderId}`, templateId, TEMPLATE, renderId],
    );

    vi.stubEnv('TOSS_CLIENT_KEY', 'live_gck_probe');
    vi.stubEnv('TOSS_SECRET_KEY', 'live_gsk_probe');

    const ledger = await loadPaymentLedger(
      h.sql,
      paymentLedgerFilter({}, { TOSS_CLIENT_KEY: 'live_gck_probe', TOSS_SECRET_KEY: 'live_gsk_probe' }),
    );
    expect(ledger.rows.find((r) => r.id === orderId)?.renderCostUsd).toBeCloseTo(1.45);

    const candidates = await loadRecentRecheckCandidates(h.sql, 'live');
    expect(candidates.some((c) => c.id === orderId)).toBe(true);

    const liveHtml = await html(PaymentChecksPage({ searchParams: Promise.resolve({}) }));
    expect(liveHtml).toContain('data-payment-env-banner="live"');
    expect(liveHtml).toContain(ko.adminConsole.payments.envBannerLive);
    expect(liveHtml).toContain(`data-payment-unit-cost="${orderId}"`);
    expect(liveHtml).toContain('$1.45');
    expect(liveHtml).toContain('data-payment-quick-recheck');
    expect(liveHtml).toContain(`data-quick-recheck-row="${orderId}"`);

    vi.stubEnv('TOSS_CLIENT_KEY', 'test_gck_probe');
    vi.stubEnv('TOSS_SECRET_KEY', 'test_gsk_probe');
    const testHtml = await html(PaymentChecksPage({ searchParams: Promise.resolve({}) }));
    expect(testHtml).toContain('data-payment-env-banner="test"');
    expect(testHtml).toContain(ko.adminConsole.payments.envBannerTest);
  });

  it('adds error-group filters and linked 7d KRW revenue beside USD cost on Render Board', async () => {
    const faceRenderId = randomUUID();
    const timeoutRenderId = randomUUID();
    const paidRenderId = randomUUID();
    const paidOrderId = randomUUID();

    for (const [id, status, extra] of [
      [faceRenderId, 'failed', ", error_code = 'face_check_failed'"],
      [timeoutRenderId, 'failed', ", error_code = 'provider_timeout'"],
      [paidRenderId, 'succeeded', ", cost_usd = 0.75, result_key = 'private/out.mp4', result_mime = 'video/mp4', share_token = 'tok-audit-2c', share_expires_at = now() + interval '1 day', finished_at = now()"],
    ] as const) {
      await insertRenderJob(h.sql, {
        id,
        userId: FIXTURE_USERS.free.id,
        templateId,
        templateSlug: TEMPLATE,
        medium: 'video',
        engine: 'seedance-2.0',
        aspect: '9:16',
        locale: 'ko',
        inputKey: 'private/in.jpg',
        inputMime: 'image/jpeg',
      });
      await h.sql.query(`update render_jobs set status = $2, created_at = $3::timestamptz ${extra} where id = $1`, [
        id,
        status,
        hoursAgo(2),
      ]);
    }
    await h.sql.query(
      `insert into billing_payments (id, user_id, environment, amount_krw, status, payment_key, template_id, template_slug,
         order_name, aspect, locale, render_ref, input_key, input_mime, render_id, consent_at, approved_at, expires_at)
       values ($1, $2, 'live', 5900, 'paid', $3, $4, $5, 'paid render 2c', '9:16', 'ko', $6,
         'private/in.jpg', 'image/jpeg', $6, now(), now(), now() + interval '1 day')`,
      [paidOrderId, FIXTURE_USERS.free.id, `live-${paidOrderId}`, templateId, TEMPLATE, paidRenderId],
    );

    const board = await loadRenderBoard(h.sql, renderBoardFilter({ error: 'face' }), NOW);
    expect(board.rows.map((r) => r.id)).toContain(faceRenderId);
    expect(board.rows.map((r) => r.id)).not.toContain(timeoutRenderId);
    expect(board.summary.recentPaidKrw).toBeGreaterThanOrEqual(5900);

    const markup = await html(RenderBoardPage({ searchParams: Promise.resolve({ error: 'timeout' }) }));
    expect(markup).toContain('data-render-error-filters');
    for (const group of RENDER_ERROR_GROUPS) {
      expect(markup).toContain(`data-filter="${group}"`);
    }
    expect(markup).toContain('name="error" value="timeout"');
    expect(markup).toContain('data-admin-render-summary');
    expect(markup).toContain(ko.adminConsole.renders.summary.revenueKrw);
    expect(markup).toContain('5,900원');
  });

  it('aligns campaign navigation lede, links Inbox & Brand workspace, and promotes Korean title over slug', async () => {
    expect(ko.admin.campaignsLede).not.toContain('별도 탭(브랜드 의뢰)');
    expect(ko.admin.campaignsLede).toContain('문의함');
    expect(ko.admin.campaignsLede).toContain('브랜드 작업공간');

    const campId = randomUUID();
    const slug = `spring-audit-${campId.slice(0, 8)}`;
    await h.sql.query(
      `insert into campaigns (id, slug, status, title, summary, host_name, platforms, slots, applications_close_at, post_deadline_at, payout, published_at)
       values ($1, $2, 'recruiting', $3::jsonb, $3::jsonb, 'AuditStudio', array['instagram'], 5, now() + interval '3 days', now() + interval '7 days', $4::jsonb, now())`,
      [
        campId,
        slug,
        JSON.stringify({ en: 'Spring Creator Campaign', ko: '봄맞이 크리에이터 캠페인' }),
        JSON.stringify({ model: 'flat', flatCents: 30000, currency: 'KRW', holdDays: 7 }),
      ],
    );

    const markup = await html(AdminCampaignsPage({ searchParams: Promise.resolve({}) }));
    expect(markup).toContain('data-campaign-brand-links');
    expect(markup).toContain('href="/admin/inquiries?kind=brand"');
    expect(markup).toContain('href="/admin/brand-workspace"');
    expect(markup).toContain(`data-campaign-title-link="${slug}"`);
    expect(markup).toContain(`data-campaign-slug="${slug}"`);
    const titleIdx = markup.indexOf(`data-campaign-title-link="${slug}"`);
    const slugIdx = markup.indexOf(`data-campaign-slug="${slug}"`);
    expect(titleIdx).toBeGreaterThan(-1);
    expect(slugIdx).toBeGreaterThan(titleIdx);
    expect(markup).toContain('봄맞이 크리에이터 캠페인');
  });
});
