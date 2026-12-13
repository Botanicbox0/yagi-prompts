import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prerender } from 'react-dom/static';
import { insertPrompt } from '@/lib/prompts/repo';
import { TEMPLATE_STYLING_DEFAULT_BLOCK } from '@/lib/template-director/styling';
import { ADMIN_VIEWER, adminHarness, type AdminHarness } from '@/tests/helpers/admin';
import { runner } from '@/tests/helpers/pglite';

const mocks = vi.hoisted(() => ({
  sql: vi.fn(),
  viewer: vi.fn(),
  locale: vi.fn(),
  fx: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/viewer', () => ({
  requireAdmin: async () => mocks.viewer(),
}));
vi.mock('@/lib/db/connect', () => ({
  getSqlRunner: async () => mocks.sql(),
}));
vi.mock('@/lib/i18n/server', () => ({
  getLocaleFromHeaders: async () => mocks.locale(),
}));
vi.mock('@/lib/twings/fx-live', () => ({
  getCachedLiveUsdKrwRate: () => mocks.fx(),
}));
vi.mock('@/lib/routing/request-surface', () => ({
  requestSurface: async () => ({ admin: true, origin: 'https://admin.twings.app' }),
  publicHref: (path: string) => `https://twings.app${path}`,
}));

import AdminPricingPage from '@/app/(admin)/admin/pricing/page';

describe('/admin/pricing SSR & Operate White UI guarantees', () => {
  let harness: AdminHarness;

  beforeEach(async () => {
    harness = await adminHarness();
    const sql = runner(harness.db);
    mocks.sql.mockResolvedValue(sql);
    mocks.viewer.mockResolvedValue(ADMIN_VIEWER);
    mocks.locale.mockResolvedValue('ko');
    mocks.fx.mockResolvedValue({
      rateKrwPerUsd: 1384.5,
      source: 'live',
      fetchedAtIso: '2026-12-13T12:00:00.000Z',
      stale: false,
      fallbackReason: null,
    });

    await insertPrompt(sql, {
      id: randomUUID(),
      slug: 'pricing-demo-video',
      source: 'yagi',
      authorId: null,
      authorHandle: null,
      status: 'published',
      publishedAt: 'now',
      models: ['seedance-2.5'],
      title: 'Pricing Demo Film',
      titleKo: '단가 점검 데모 영상',
      promptText: `@Image1 walks calmly.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`,
      textVisibility: 'pro',
      media: null,
      useCase: ['lifestyle'],
      featured: false,
      medium: 'video',
      engine: 'seedance-2.5',
      aspectDefault: '9:16',
      runtimeSeconds: 10,
      priceCents: 690,
      priceKrw: 4200,
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await harness.close();
  });

  it('renders /admin/pricing in ko and en with model sources, 10s popover, FX status, CSV export, and zero pink leak', async () => {
    const koHtml = await new Response((await prerender(await AdminPricingPage())).prelude).text();
    expect(koHtml).toContain('data-admin-active="pricing"');
    expect(koHtml).toContain('data-admin-pricing');
    expect(koHtml).toContain('data-pricing-video-table');
    expect(koHtml).toContain('data-pricing-image-table');
    expect(koHtml).toContain('data-pricing-consistency-table');
    expect(koHtml).toContain('data-pricing-10s-popover="happywan-720p"');
    expect(koHtml).toContain('data-pricing-source="Sunra"');
    expect(koHtml).toContain('data-pricing-source="ModelArk"');
    expect(koHtml).toContain('data-pricing-source="Kling"');
    expect(koHtml).toContain('data-pricing-source="OpenAI"');
    expect(koHtml).toContain('data-pricing-source="Google"');
    expect(koHtml).toContain('data-pricing-fx-status="live"');
    expect(koHtml).toContain('data-pricing-export-csv');
    expect(koHtml).toContain('data-pricing-template-row="pricing-demo-video"');
    expect(koHtml).not.toContain('#FF58AE');

    mocks.locale.mockResolvedValue('en');
    mocks.fx.mockResolvedValue({
      rateKrwPerUsd: 1400,
      source: 'fallback',
      fetchedAtIso: '2026-12-13T12:00:00.000Z',
      stale: true,
      fallbackReason: 'fx_feed_unavailable',
    });
    const enHtml = await new Response((await prerender(await AdminPricingPage())).prelude).text();
    expect(enHtml).toContain('Model Pricing &amp; FX 1,380 Check');
    expect(enHtml).toContain('data-pricing-fx-status="fallback"');
    expect(enHtml).not.toContain('#FF58AE');
  });
});
