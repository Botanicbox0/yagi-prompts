import { describe, expect, it } from 'vitest';
import { billingBoundary, SUBSCRIPTION_PLANS } from '@/lib/creator-subscriptions/plans';

describe('immutable subscription billing terms', () => {
  it('keeps 4-tier unified credit plan prices and credit allocations independent of cost quote changes', () => {
    expect(SUBSCRIPTION_PLANS.starter).toMatchObject({ amountKrw: 4900, monthlyUnits: 430, allowsVideo: false });
    expect(SUBSCRIPTION_PLANS.creator).toMatchObject({ amountKrw: 24900, monthlyUnits: 2180, allowsVideo: true });
    expect(SUBSCRIPTION_PLANS.pro).toMatchObject({ amountKrw: 49000, monthlyUnits: 4300, allowsVideo: true, allowsPromptEditing: true });
    expect(SUBSCRIPTION_PLANS.ultra).toMatchObject({ amountKrw: 99000, monthlyUnits: 8700, allowsVideo: true, allowsPromptEditing: true });
  });
  it('clamps February while preserving the original January 31 anchor in Korea', () => {
    const anchor = new Date('2028-01-31T00:30:00+09:00');
    expect(billingBoundary(anchor, 1).toISOString()).toBe('2028-02-28T15:30:00.000Z');
    expect(billingBoundary(anchor, 2).toISOString()).toBe('2028-03-30T15:30:00.000Z');
  });
});
