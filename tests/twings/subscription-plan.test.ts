import { describe, expect, it } from 'vitest';
import {
  CREATOR_PLANS,
  quoteSubscriptionVideo,
  subscriptionEconomics,
  templateSubscriptionQuote,
} from '@/lib/twings/subscription-plan';

describe('4-tier unified credit subscription design (5~8% target net margin)', () => {
  it('defines Starter (4,900/430cr image-only), Creator (24,900/2,180cr), Pro (49,000/4,300cr), Ultra (99,000/8,700cr)', () => {
    expect(CREATOR_PLANS.starter).toMatchObject({ priceKrw: 4900, appStorePriceKrw: 5700, monthlyCredits: 430, allowsVideo: false });
    expect(CREATOR_PLANS.creator).toMatchObject({ priceKrw: 24900, appStorePriceKrw: 29000, monthlyCredits: 2180, allowsVideo: true });
    expect(CREATOR_PLANS.pro).toMatchObject({ priceKrw: 49000, appStorePriceKrw: 57000, monthlyCredits: 4300, allowsVideo: true, promptEditing: 'planned' });
    expect(CREATOR_PLANS.ultra).toMatchObject({ priceKrw: 99000, appStorePriceKrw: 115000, monthlyCredits: 8700, allowsVideo: true, promptEditing: 'planned' });
    for (const plan of Object.values(CREATOR_PLANS)) expect(plan.status).toBe('preparing');

    for (const planId of ['creator', 'pro', 'ultra'] as const) {
      const econ = subscriptionEconomics({ planId });
      expect(econ.marginRate, `${planId} marginRate`).toBeGreaterThanOrEqual(0.073);
      expect(econ.marginRate, `${planId} marginRate`).toBeLessThanOrEqual(0.095);
    }
    const starterEcon = subscriptionEconomics({ planId: 'starter' });
    expect(starterEcon.marginRate, 'starter marginRate').toBeGreaterThanOrEqual(0.075);
    expect(starterEcon.marginRate, 'starter marginRate').toBeLessThanOrEqual(0.10);
  });

  it('quotes 480p Draft, 720p Standard, and 1080p HD capacity accurately on HappyWan 10s baseline (8% margin) across Creator, Pro, and Ultra', () => {
    expect(quoteSubscriptionVideo({ seconds: 10, resolution: '480p', aspect: '9:16' }, 'starter')?.maxPerMonth).toBe(0);
    expect(quoteSubscriptionVideo({ seconds: 10, resolution: '480p', aspect: '9:16' }, 'creator')?.maxPerMonth).toBe(27);
    expect(quoteSubscriptionVideo({ seconds: 10, resolution: '720p', aspect: '9:16' }, 'creator')?.maxPerMonth).toBe(13);
    expect(quoteSubscriptionVideo({ seconds: 15, resolution: '720p', aspect: '9:16' }, 'creator')?.maxPerMonth).toBe(9);
    expect(quoteSubscriptionVideo({ seconds: 30, resolution: '720p', aspect: '9:16' }, 'creator')?.maxPerMonth).toBe(4);

    expect(quoteSubscriptionVideo({ seconds: 10, resolution: '720p', aspect: '9:16' }, 'pro')?.maxPerMonth).toBe(26);
    expect(quoteSubscriptionVideo({ seconds: 15, resolution: '720p', aspect: '9:16' }, 'pro')?.maxPerMonth).toBe(17);
    expect(quoteSubscriptionVideo({ seconds: 30, resolution: '720p', aspect: '9:16' }, 'pro')?.maxPerMonth).toBe(8);

    expect(quoteSubscriptionVideo({ seconds: 10, resolution: '720p', aspect: '9:16' }, 'ultra')?.maxPerMonth).toBe(54);
    expect(quoteSubscriptionVideo({ seconds: 10, resolution: '1080p', aspect: '9:16' }, 'ultra')?.maxPerMonth).toBe(27);
  });

  it('prices HappyWan 10s/15s/30s (and Seedance 2.5 when explicitly passed) across 480p, 720p, and 1080p at 8% margin', () => {
    const q10 = quoteSubscriptionVideo({ seconds: 10, resolution: '720p', aspect: '16:9' })!;
    expect(q10.providerTokens).toBeNull();
    expect(q10.providerUsd).toBeCloseTo(1.05, 6);
    expect(q10.credits).toBe(160);
    expect(q10.maxPerMonth).toBe(13);

    expect(quoteSubscriptionVideo({ seconds: 15, resolution: '720p', aspect: '9:16' })?.credits).toBe(240);
    expect(quoteSubscriptionVideo({ seconds: 15, resolution: '720p', aspect: '9:16' })?.maxPerMonth).toBe(9);
    expect(quoteSubscriptionVideo({ seconds: 30, resolution: '720p', aspect: '16:9' })?.credits).toBe(480);

    const draft = quoteSubscriptionVideo({ seconds: 10, resolution: '480p', aspect: '9:16' })!;
    expect(draft.credits).toBe(80);
    expect(draft.maxPerMonth).toBe(27);

    const seedanceQ10 = quoteSubscriptionVideo({ seconds: 10, resolution: '720p', aspect: '16:9', model: 'seedance-2.5' })!;
    expect(seedanceQ10.providerTokens).toBe(216000);
    expect(seedanceQ10.credits).toBe(352);
    expect(seedanceQ10.maxPerMonth).toBe(6);
  });

  it('accounts for 25-second 4:3 and 1080p independently', () => {
    const quote = quoteSubscriptionVideo({ seconds: 25, resolution: '720p', aspect: '4:3' })!;
    expect(quote.providerUsd).toBeCloseTo(2.625, 6);
    expect(quote.credits).toBe(400);
    expect(quote.maxPerMonth).toBe(5);

    const hd = quoteSubscriptionVideo({ seconds: 10, resolution: '1080p', aspect: '9:16' })!;
    expect(hd.providerUsd).toBeCloseTo(2.1, 6);
    expect(hd.credits).toBe(320);
    expect(hd.maxPerMonth).toBe(6);
  });

  it('quotes images on Starter and above, blocks video on Starter, and refuses invalid templates', () => {
    for (const seconds of [NaN, Infinity, 0, 3, 31, 10.5]) {
      expect(quoteSubscriptionVideo({ seconds, resolution: '720p', aspect: '16:9' })).toBeNull();
    }
    for (const aspect of ['adaptive', '__proto__', 'constructor', '4:5']) {
      expect(quoteSubscriptionVideo({ seconds: 10, resolution: '720p', aspect })).toBeNull();
    }
    const videoTemplate = { medium: 'video' as const, engine: 'seedance-2.5', runtimeSeconds: 15, aspectDefault: '9:16' };
    expect(templateSubscriptionQuote(videoTemplate, 'creator')?.credits).toBe(528);
    expect(templateSubscriptionQuote(videoTemplate, 'creator', '480p')?.credits).toBe(235);
    expect(templateSubscriptionQuote(videoTemplate, 'starter')).toBeNull();

    const imageTemplate = { medium: 'image' as const, engine: 'nano-banana-2.1', runtimeSeconds: null, aspectDefault: '3:4', gallery: [] };
    expect(templateSubscriptionQuote(imageTemplate, 'starter')?.credits).toBe(8);
    expect(templateSubscriptionQuote(imageTemplate, 'starter')?.maxPerMonth).toBe(53);

    expect(templateSubscriptionQuote({ ...videoTemplate, runtimeSeconds: null })).toBeNull();
    expect(templateSubscriptionQuote({ ...videoTemplate, runtimeSeconds: 0 })).toBeNull();
    expect(templateSubscriptionQuote({ ...videoTemplate, aspectDefault: 'adaptive' })).toBeNull();
    expect(templateSubscriptionQuote({ ...videoTemplate, engine: 'magi-2', runtimeSeconds: 10 }, 'creator', '720p')).toBeNull();
    expect(templateSubscriptionQuote({ ...videoTemplate, engine: 'seedance-2.0', runtimeSeconds: 25 }, 'creator')?.maxPerMonth).toBe(2);
  });
});
