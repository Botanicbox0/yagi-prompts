import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { COST_ASSUMPTIONS } from '@/lib/twings/cost-model';
import { FX_ALERT_THRESHOLD_KRW_PER_USD } from '@/lib/twings/fx-rate-alert';
import {
  creditsAtFx,
  formatRepricingReportCsv,
  formatRepricingReportMarkdown,
  priceKrwAtFx,
  simulateTemplateRepricingFx1380,
  type RepriceTemplateInput,
} from '@/lib/twings/reprice-fx1380';
import { CREATOR_PLANS, subscriptionEconomics } from '@/lib/twings/subscription-plan';
import {
  FOUNDER_CREDIT_PLANS,
  baseCredits,
  baseKrw,
} from '@/lib/twings/template-price';

describe('FX 1,400 -> 1,380 read-only repricing simulator & contract guardrails', () => {
  it('leaves live COST_ASSUMPTIONS (1,400), FX alert threshold, and 4-tier subscription contracts completely unchanged', () => {
    expect(COST_ASSUMPTIONS.krwPerUsd).toBe(1400);
    expect(FX_ALERT_THRESHOLD_KRW_PER_USD).toBe(1400);
    expect(FOUNDER_CREDIT_PLANS.starter.monthlyCredits).toBe(430);
    expect(FOUNDER_CREDIT_PLANS.creator.monthlyCredits).toBe(2180);
    expect(FOUNDER_CREDIT_PLANS.pro.monthlyCredits).toBe(4300);
    expect(FOUNDER_CREDIT_PLANS.ultra.monthlyCredits).toBe(8700);
    expect(CREATOR_PLANS.creator.krwPerUsd).toBe(1400);
    expect(subscriptionEconomics({ planId: 'creator' }).marginKrw).toBeGreaterThan(0);
  });

  it('reproduces template-price.ts baseCredits and baseKrw bit-for-bit at krwPerUsd=1400', () => {
    for (const usd of [0.035, 0.0524, 0.092, 0.4, 2.3112, 5.71]) {
      for (const medium of ['image', 'video'] as const) {
        for (const level of ['min', 'target'] as const) {
          expect(creditsAtFx(usd, medium, 1400, level)).toBe(
            baseCredits({ medium, providerUsd: usd }, level),
          );
          expect(priceKrwAtFx(usd, medium, 1400, level)).toBe(
            baseKrw({ medium, providerUsd: usd }, level),
          );
        }
      }
    }
  });

  it('computes 1,400 vs 1,380 diffs, community 80:20 platform split, live deficit flags, and unpriced/unquotable rows', () => {
    const inputs: RepriceTemplateInput[] = [
      {
        id: randomUUID(),
        slug: 'beauty-ad-film',
        title: 'Beauty Ad',
        titleKo: '가상 뷰티 광고',
        status: 'published',
        source: 'yagi',
        payoutMode: 'company',
        medium: 'video',
        engine: 'seedance-2.5',
        runtimeSeconds: 10,
        aspectDefault: '9:16',
        priceKrw: 4200,
        price1080Krw: 9700,
      },
      {
        id: randomUUID(),
        slug: 'community-thin-margin',
        title: 'Maker Tight',
        titleKo: '메이커 빠듯한 가격',
        status: 'published',
        source: 'community',
        payoutMode: 'creator',
        medium: 'video',
        engine: 'seedance-2.5',
        runtimeSeconds: 10,
        aspectDefault: '9:16',
        priceKrw: 3700,
        price1080Krw: 0,
      },
      {
        id: randomUUID(),
        slug: 'editorial-5-shots',
        title: 'Editorial 5 Shots',
        titleKo: '화보 5컷',
        status: 'published',
        source: 'yagi',
        payoutMode: 'company',
        medium: 'image',
        engine: 'nano-banana-2.1',
        runtimeSeconds: null,
        aspectDefault: '4:5',
        priceKrw: 600,
        price1080Krw: 0,
        imageFrames: 5,
      },
      {
        id: randomUUID(),
        slug: 'missing-runtime-video',
        title: 'Missing Runtime',
        titleKo: '길이 누락',
        status: 'pending',
        source: 'yagi',
        payoutMode: 'company',
        medium: 'video',
        engine: 'seedance-2.0',
        runtimeSeconds: null,
        aspectDefault: '9:16',
        priceKrw: 0,
        price1080Krw: 0,
      },
      {
        id: randomUUID(),
        slug: 'unpriced-draft-img',
        title: 'Draft Img',
        titleKo: '미책정 이미지',
        status: 'pending',
        source: 'yagi',
        payoutMode: 'company',
        medium: 'image',
        engine: 'seedream-5.0-lite',
        runtimeSeconds: null,
        aspectDefault: '4:5',
        priceKrw: 0,
        price1080Krw: 0,
        imageFrames: 1,
      },
    ];

    const report = simulateTemplateRepricingFx1380(inputs, {
      liveFxKrwPerUsd: 1470,
      now: new Date('2026-12-13T12:00:00.000Z'),
    });

    expect(report.readOnlyNotice).toContain('SIMULATION_ONLY');
    expect(report.baselineFx).toBe(1400);
    expect(report.proposedFx).toBe(1380);
    expect(report.liveFxKrwPerUsd).toBe(1470);
    // beauty-ad-film (720p + 1080p) + community-thin-margin + editorial-5-shots + missing-runtime-video + unpriced-draft-img = 6 rows.
    expect(report.rows).toHaveLength(6);

    const beauty720 = report.rows.find((r) => r.slug === 'beauty-ad-film' && r.tier === '720p')!;
    const beauty1080 = report.rows.find((r) => r.slug === 'beauty-ad-film' && r.tier === '1080p')!;
    expect(beauty720.proposed1380Krw!).toBeLessThanOrEqual(beauty720.proposed1400Krw!);
    expect(beauty720.credits1380!).toBeLessThanOrEqual(beauty720.credits1400!);
    expect(beauty1080.providerUsd!).toBeGreaterThan(beauty720.providerUsd!);

    const makerRow = report.rows.find((r) => r.slug === 'community-thin-margin')!;
    expect(makerRow.isExternalMaker).toBe(true);
    // At 1,470 FX, 3,700 KRW (net ~3,238 KRW) vs ~$2.3112*1470 (~3,398 KRW) hits deficit_live!
    expect(makerRow.status).toBe('deficit_live');
    expect(makerRow.cardLiveGrossMarginPct!).toBeLessThan(0);

    const imgRow = report.rows.find((r) => r.slug === 'editorial-5-shots')!;
    expect(imgRow.medium).toBe('image');
    expect(imgRow.imageFrames).toBe(5);
    expect(imgRow.status).toBe('ok');

    expect(report.rows.find((r) => r.slug === 'missing-runtime-video')?.status).toBe('unquotable');
    expect(report.rows.find((r) => r.slug === 'unpriced-draft-img')?.status).toBe('unpriced');
    expect(report.summary.deficitLiveRows).toBeGreaterThanOrEqual(1);
    expect(report.summary.unquotableRows).toBe(1);
    expect(report.summary.unpricedRows).toBe(1);
  });

  it('neutralizes CSV formula injection and escapes Markdown pipe characters cleanly', () => {
    const evil: RepriceTemplateInput[] = [
      {
        id: randomUUID(),
        slug: 'safe-slug',
        title: '=CMD|calc',
        titleKo: '+cmd|attack | pipe',
        status: 'published',
        source: 'yagi',
        medium: 'image',
        engine: 'nano-banana-2.1',
        runtimeSeconds: null,
        aspectDefault: '4:5',
        priceKrw: 300,
        price1080Krw: 0,
        imageFrames: 1,
      },
      {
        id: randomUUID(),
        slug: '  =HYPERLINK("http://evil")',
        title: 'Leading Space Formula',
        titleKo: '선행 공백 수식 테스트',
        status: 'published',
        source: 'yagi',
        medium: 'image',
        engine: 'nano-banana-2.1',
        runtimeSeconds: null,
        aspectDefault: '4:5',
        priceKrw: 300,
        price1080Krw: 0,
        imageFrames: 1,
      },
    ];
    const report = simulateTemplateRepricingFx1380(evil, {
      liveFxKrwPerUsd: 1380,
      now: new Date('2026-12-13T12:00:00.000Z'),
    });
    const csv = formatRepricingReportCsv(report);
    expect(csv.startsWith('\uFEFFslug,')).toBe(true);
    // Prefixed with single quote so Excel never executes `+cmd|attack`.
    expect(csv).toContain("'+cmd|attack | pipe");
    expect(csv).toContain(`"'  =HYPERLINK(`);

    const md = formatRepricingReportMarkdown(report);
    expect(md).toContain('시뮬레이션 전용');
    expect(md).toContain('+cmd\\|attack \\| pipe');
  });
});
