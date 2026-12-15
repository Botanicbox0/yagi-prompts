import { describe, expect, it } from 'vitest';
import { createFakeMailer } from '@/lib/notify/mailer-fake';
import {
  buildFxThresholdAlertEmail,
  evaluateFxThresholdAlert,
  FX_ALERT_THRESHOLD_KRW_PER_USD,
  runLiveFxThresholdAlertCheck
} from '@/lib/twings/fx-rate-alert';
import { SUBSCRIPTION_PLANS } from '@/lib/creator-subscriptions/plans';
import { NET_SHARE, quoteVideoResolutionTiers } from '@/lib/twings/template-price';

describe('USD/KRW > 1,400원 threshold guard and founder email alert', () => {
  it('stays silent when USD/KRW is at or below 1,400원', async () => {
    const at1380 = evaluateFxThresholdAlert({
      liveKrwPerUsd: 1380,
      now: new Date('2026-11-05T03:00:00Z')
    });
    expect(at1380.triggered).toBe(false);
    expect(at1380.baselineKrwPerUsd).toBe(1400);

    const at1400 = evaluateFxThresholdAlert({
      liveKrwPerUsd: 1400,
      now: new Date('2026-11-05T03:00:00Z')
    });
    expect(at1400.triggered).toBe(false);

    const mailer = createFakeMailer({ from: 'TWINGS <noreply@twings.app>' });
    const report = await runLiveFxThresholdAlertCheck({
      mailer,
      now: new Date('2026-11-05T03:00:00Z'),
      fetcher: async () =>
        new Response(JSON.stringify({ rates: { KRW: 1392.5 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
    });

    expect(report.checked).toBe(true);
    expect(report.triggered).toBe(false);
    expect(report.emailSent).toBe(false);
    expect(mailer.sent).toHaveLength(0);
  });

  it('triggers and sends one daily email to founder when USD/KRW exceeds 1,400원', async () => {
    expect(FX_ALERT_THRESHOLD_KRW_PER_USD).toBe(1400);

    const mailer = createFakeMailer({ from: 'TWINGS <noreply@twings.app>' });
    const report = await runLiveFxThresholdAlertCheck({
      mailer,
      now: new Date('2026-11-05T03:00:00Z'),
      fetcher: async () =>
        new Response(JSON.stringify({ rates: { KRW: 1435.25 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
    });

    expect(report.checked).toBe(true);
    expect(report.liveKrwPerUsd).toBe(1435.25);
    expect(report.triggered).toBe(true);
    expect(report.emailSent).toBe(true);
    expect(mailer.sent).toHaveLength(1);

    const sentMail = mailer.sent[0]!;
    expect(sentMail.to).toBe('hello@yagiworkshop.xyz');
    expect(sentMail.subject).toContain('1,435.25원 돌파');
    expect(sentMail.idempotencyKey).toBe('fx-alert-krw-1400:2026-11-05');
    expect(sentMail.text).toContain('10초 720p 단건 마진');
    expect(sentMail.text).toContain('10초 1080p 단건 마진');
    expect(sentMail.text).toContain('손익분기 환율');
  });

  it('computes break-even rates for the 1080p single card (~1,492원) and for the Creator plan per channel: web (~1,494원) and app store (~1,537원)', () => {
    const summary = evaluateFxThresholdAlert({
      liveKrwPerUsd: 1420,
      now: new Date('2026-11-05T03:00:00Z')
    });

    expect(summary.triggered).toBe(true);
    // 10s 1080p single card at 8% target margin: 9,900 KRW * 0.87509 = 8,663 KRW net / $5.6862 = ~1,523 KRW/USD
    expect(summary.breakEvenKrwPerUsd1080pSingleCard).toBeGreaterThanOrEqual(1515);
    expect(summary.breakEvenKrwPerUsd1080pSingleCard).toBeLessThanOrEqual(1530);

    // Both channels spend the same dollars: every Creator credit on video (2,180 cr).
    const film720 = quoteVideoResolutionTiers({ seconds: 10 }).tiers['720p'];
    const maxVideoUsd = (film720.providerUsd / film720.baseCredits) * SUBSCRIPTION_PLANS.creator.monthlyUnits;
    // Web: the web price after VAT and the 3.4% card fee (24,900원 → ~21,790원) ≈ 1,522 KRW/USD.
    const webNet = Math.round(SUBSCRIPTION_PLANS.creator.amountKrw * NET_SHARE);
    expect(summary.breakEvenKrwPerUsdCreatorPlanWeb).toBe(Math.floor(webNet / maxVideoUsd));
    expect(summary.breakEvenKrwPerUsdCreatorPlanWeb).toBeGreaterThanOrEqual(1510);
    expect(summary.breakEvenKrwPerUsdCreatorPlanWeb).toBeLessThanOrEqual(1535);
    // App store: ITS price, VAT off, then the store's 15% (29,000원 ÷ 1.1 × 0.85 ≈ 22,409원) ≈ 1,537 KRW/USD.
    const storeNet = Math.round((SUBSCRIPTION_PLANS.creator.appStoreAmountKrw / 1.1) * 0.85);
    expect(storeNet).toBe(22409);
    expect(summary.breakEvenKrwPerUsdCreatorPlanAppStore).toBe(Math.floor(storeNet / maxVideoUsd));
    expect(summary.breakEvenKrwPerUsdCreatorPlanAppStore).toBeGreaterThan(summary.breakEvenKrwPerUsdCreatorPlanWeb);
    // The old single field mixed the two (web net revenue under an app-store label); it is gone.
    expect(summary).not.toHaveProperty('breakEvenKrwPerUsdCreatorPlanStore');

    const email = buildFxThresholdAlertEmail({
      summary,
      toEmail: 'founder@yagiworkshop.xyz',
      originUrl: 'https://twings.app'
    });
    // One row per channel, each with its own number, and the price labels come from the live tier quote.
    expect(email.text).toContain(`크리에이터 구독 (웹 카드결제): ${summary.breakEvenKrwPerUsdCreatorPlanWeb.toLocaleString('ko-KR')}원`);
    expect(email.text).toContain(`크리에이터 구독 (앱스토어, 수수료 15%): ${summary.breakEvenKrwPerUsdCreatorPlanAppStore.toLocaleString('ko-KR')}원`);
    expect(email.text).toContain(`10초 720p 단건 마진 (${summary.video10s720p.singleCardPriceKrw.toLocaleString('ko-KR')}원)`);
    expect(email.text).toContain(`10초 1080p 단건 마진 (${summary.video10s1080p.singleCardPriceKrw.toLocaleString('ko-KR')}원)`);
    expect(summary.video10s720p.singleCardPriceKrw).toBe(quoteVideoResolutionTiers({ seconds: 10 }).tiers['720p'].totalKrw);
    expect(summary.video10s1080p.singleCardPriceKrw).toBe(quoteVideoResolutionTiers({ seconds: 10 }).tiers['1080p'].totalKrw);
    expect(email.to).toBe('founder@yagiworkshop.xyz');
    expect(email.html).toContain('1,420.00원');
    expect(email.html).toContain('https://admin.twings.app/admin');
    expect(email.text).toContain('https://admin.twings.app/admin');
    expect(email.unsubscribeUrl).toBe('https://admin.twings.app/admin');
  });
});
