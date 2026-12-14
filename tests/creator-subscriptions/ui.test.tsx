import { describe, expect, it, vi } from 'vitest';
import { Children, isValidElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { SubscriptionPlanComparison } from '@/components/twings/subscription-plan-comparison';
import { parseSubscriptionAvailability } from '@/components/twings/subscription-availability';
import { SubscriptionStatus, nextPlanUp, subscriptionActionMessage } from '@/components/billing/subscription-status';
import { SubscriptionAuthorization, SubscriptionCheckout } from '@/components/billing/subscription-checkout';
import { readSubscriptionReturn } from '@/components/billing/subscription-return';
import { SubscriptionUpgrade, upgradeMessage } from '@/components/billing/subscription-upgrade';
import { StoreSubscriptionPaywall } from '@/components/billing/store-subscription-paywall';
import { buildSubscriptionRenderForm, parsePremiumEditBudget, PremiumEditBudgetNotice, SubscriptionPaymentChoice } from '@/components/twings/studio';

const plans = [
  { id: 'starter' as const, price: '4,900원', monthlyCredits: 430, allowsVideo: false, imageMakes: { min: 53, max: 61 }, draft10sCount: 0, filmCounts: { 10: 0, 15: 0, 30: 0 } },
  { id: 'creator' as const, price: '24,900원', monthlyCredits: 2180, allowsVideo: true, imageMakes: { min: 272, max: 311 }, draft10sCount: 27, filmCounts: { 10: 13, 15: 9, 30: 4 } },
  { id: 'pro' as const, price: '49,000원', monthlyCredits: 4300, allowsVideo: true, imageMakes: { min: 537, max: 614 }, draft10sCount: 54, filmCounts: { 10: 27, 15: 18, 30: 9 } },
  { id: 'ultra' as const, price: '99,000원', monthlyCredits: 8700, allowsVideo: true, imageMakes: { min: 1087, max: 1242 }, draft10sCount: 110, filmCounts: { 10: 55, 15: 37, 30: 18 } },
];
const ready = {
  status: 'open' as const,
  version: 'v2',
  plans: {
    starter: { status: 'open' as const },
    creator: { status: 'open' as const },
    pro: { status: 'preparing' as const },
    ultra: { status: 'preparing' as const },
  },
  editing: 'preparing' as const,
};

describe('monthly plans follow server readiness', () => {
  it('opens only verified plans and shows 4-tier unified credits', () => {
    const html = renderToStaticMarkup(<SubscriptionPlanComparison plans={plans} copy={getDictionary('ko').pricing} browseHref="/ko/video" initialAvailability={ready} />);
    expect(html).toContain('href="/billing/subscription?plan=starter"');
    expect(html).toContain('href="/billing/subscription?plan=creator"');
    expect(html).not.toContain('href="/billing/subscription?plan=pro"');
    expect(html).not.toContain('href="/billing/subscription?plan=ultra"');
    expect(html).toContain('data-subscription-plan-status="preparing"');
    expect(html).not.toMatch(/monthlyUnits|Seedance|ModelArk/);
  });
  it('defaults to 10s 720p HappyWan counts and shows image counts as sheet ranges with basis', () => {
    for (const locale of ['ko', 'en'] as const) {
      const copy = getDictionary(locale).pricing;
      const html = renderToStaticMarkup(<SubscriptionPlanComparison plans={plans} copy={copy} browseHref={`/${locale}/video`} initialAvailability={ready} />);
      // Default SSR length is 10s (720p).
      expect(html).toContain(locale === 'ko' ? '월 최대 13편' : 'Up to 13/mo');
      expect(html).toContain(locale === 'ko' ? '10초 720p 영상만 만들 때' : 'Making only 10s 720p videos');
      // The fixed wording, on the Starter card only.
      expect(html.match(/data-starter-image-only="card"/g)).toHaveLength(1);
      const starterCard = html.slice(html.indexOf('data-subscription-plan="starter"'), html.indexOf('data-subscription-plan="creator"'));
      expect(starterCard).toContain('data-starter-image-only="card"');
      expect(starterCard).toContain(copy.subscriptionStarterNoVideo);
      expect(copy.subscriptionStarterNoVideo).toBe(locale === 'ko' ? '이미지 전용 · 영상 생성 불가' : 'Image only · no video generation');
      expect(starterCard).toContain(locale === 'ko' ? '이미지 약 53~61장' : 'About 53–61 images');
      expect(html).toContain(locale === 'ko' ? '이미지 약 272~311장' : 'About 272–311 images');
      expect(html).not.toMatch(/단일 이미지 최대|이미지 세트 최대|Up to [0-9,]+ image sets/);
      expect(html).toContain('data-subscription-count-basis="catalog"');
      expect(html).toContain(copy.subscriptionImageBasisCatalog);
      expect(html).not.toContain(copy.subscriptionImageBasisSingle);
      expect(copy.subscriptionCountBasis).toContain(locale === 'ko' ? '이미지 환산 장 수는 1장 생성 기준' : 'Image counts are converted per individual image sheet');
    }
    // No image template on sale: one reference cost, one number, and the basis line says which.
    const copy = getDictionary('ko').pricing;
    const single = renderToStaticMarkup(<SubscriptionPlanComparison plans={plans.map(plan => ({ ...plan, imageMakes: { min: 53, max: 53 } }))} copy={copy} browseHref="/ko/video" initialAvailability={ready} imageBasis="single" />);
    expect(single).toContain('이미지 약 53장');
    expect(single).not.toContain('53~53');
    expect(single).toContain('data-subscription-count-basis="single"');
    expect(single).toContain(copy.subscriptionImageBasisSingle);
    expect(single).not.toContain(copy.subscriptionImageBasisCatalog);
  });
  it('fails closed for incomplete or untrusted responses', () => {
    expect(parseSubscriptionAvailability({ status: 'open' }).status).toBe('preparing');
    expect(parseSubscriptionAvailability({ ...ready, plans: { ...ready.plans, creator: { status: 'invalid' } } }).status).toBe('preparing');
    expect(parseSubscriptionAvailability(ready)).toEqual(ready);
  });
  it('preserves the configured edit limit and closes editing (without closing Pro/Ultra credits) for an invalid limit', () => {
    const allOpen = {
      ...ready,
      plans: {
        starter: { status: 'open' as const },
        creator: { status: 'open' as const },
        pro: { status: 'open' as const },
        ultra: { status: 'open' as const },
      },
      editing: 'open' as const,
    };
    expect(parseSubscriptionAvailability({ ...allOpen, premiumEditRequestsPerPeriod: 37 })).toEqual({ ...allOpen, premiumEditRequestsPerPeriod: 37 });
    for (const limit of [null, 0, 1.5, 1001, '37']) {
      const availability = parseSubscriptionAvailability({ ...allOpen, premiumEditRequestsPerPeriod: limit });
      expect(availability.plans.creator.status).toBe('open');
      expect(availability.plans.pro.status).toBe('open');
      expect(availability.editing).toBe('preparing');
      expect(availability.premiumEditRequestsPerPeriod).toBeNull();
    }
  });
  it('shows the real configured edit limit and counting rule only when editing is open', () => {
    const copy = getDictionary('ko').pricing;
    const allOpen = {
      ...ready,
      plans: {
        starter: { status: 'open' as const },
        creator: { status: 'open' as const },
        pro: { status: 'open' as const },
        ultra: { status: 'open' as const },
      },
      editing: 'open' as const,
      premiumEditRequestsPerPeriod: 1000,
    };
    const html = renderToStaticMarkup(<SubscriptionPlanComparison plans={plans} copy={copy} browseHref="/ko/video" initialAvailability={allOpen} />);
    expect(html).toContain('href="/billing/subscription?plan=pro"');
    expect(html).toContain('href="/billing/subscription?plan=ultra"');
    expect(html).toContain('월 최대 1,000회');
    expect(html).toContain(copy.subscriptionEditCountNotice);
    const preparing = renderToStaticMarkup(<SubscriptionPlanComparison plans={plans} copy={copy} browseHref="/ko/video" initialAvailability={{ ...ready, premiumEditRequestsPerPeriod: 1000 }} />);
    expect(preparing).not.toContain('data-premium-edit-request-limit');
    const legacy = renderToStaticMarkup(<SubscriptionPlanComparison plans={plans} copy={copy} browseHref="/ko/video" initialAvailability={ready} />);
    expect(legacy).not.toContain('data-premium-edit-request-limit');
  });
});

describe('Premium edit request budget', () => {
  it('shows actual remaining requests and explains that started failed interpretations also count', () => {
    const copy = getDictionary('ko').creatorSubscription;
    const budget = { limit: 1000, attempted: 993, remaining: 7 };
    expect(parsePremiumEditBudget(budget)).toEqual(budget);
    const html = renderToStaticMarkup(<PremiumEditBudgetNotice budget={budget} locale="ko" copy={copy} />);
    expect(html).toContain('7회 남음');
    expect(html).toContain('총 1,000회');
    expect(html).toContain(copy.premiumEditCountNotice);
    expect(html).not.toContain(copy.premiumEditLimitReached);
  });
  it('never invents a request budget and keeps the original-template explanation available', () => {
    const copy = getDictionary('en').creatorSubscription;
    for (const value of [undefined, null, { limit: 20, attempted: 3, remaining: 18 }, { limit: 0, attempted: 0, remaining: 0 }]) expect(parsePremiumEditBudget(value)).toBeNull();
    const unknown = renderToStaticMarkup(<PremiumEditBudgetNotice budget={null} locale="en" copy={copy} />);
    expect(unknown).toContain(copy.premiumEditBudgetUnavailable);
    expect(unknown).not.toContain('data-premium-edit-remaining');
    const exhausted = renderToStaticMarkup(<PremiumEditBudgetNotice budget={{ limit: 20, attempted: 20, remaining: 0 }} locale="en" copy={copy} />);
    expect(exhausted).toContain(copy.premiumEditLimitReached);
    const latestError = renderToStaticMarkup(<PremiumEditBudgetNotice budget={{ limit: 20, attempted: 19, remaining: 1 }} limitReached locale="en" copy={copy} />);
    expect(latestError).toContain(copy.premiumEditLimitReached);
    expect(latestError).not.toContain('data-premium-edit-remaining');
  });
});

describe('private subscription summary', () => {
  const paid = { id: 'sub', planId: 'creator' as const, environment: 'live' as const, status: 'active' as const, cancelAtPeriodEnd: false, periodStart: '2026-10-09T00:00:00Z', periodEnd: '2026-11-09T00:00:00Z', nextBillingAt: '2026-11-09T00:00:00Z', monthlyCredits: 2180, remainingCredits: 807, usedCredits: 1373, allowsVideo: true, remainingPercent: 37, usedPercent: 63, hasAccess: true, provider: 'toss' as const };
  it('shows actual ledger credits and a scheduled cancellation', () => {
    const copy = getDictionary('ko').creatorSubscription;
    const html = renderToStaticMarkup(<SubscriptionStatus initial={{ ...paid, cancelAtPeriodEnd: true, nextBillingAt: null }} locale="ko" copy={copy} />);
    expect(html).toContain('807 / 2,180');
    expect(html).toContain(copy.cancellationScheduled);
    expect(html).not.toContain('<button data-subscription-cancel');
    expect(html).not.toContain('월 최대 4편');
    // A renewal that has been stopped is not offered an upgrade (the server refuses it: cancel_scheduled).
    expect(html).not.toContain('data-subscription-upgrade');
  });
  it('offers a card subscriber the next plan up, and nothing above Ultra', () => {
    for (const locale of ['ko', 'en'] as const) {
      const copy = getDictionary(locale).creatorSubscription;
      const html = renderToStaticMarkup(<SubscriptionStatus initial={paid} locale={locale} copy={copy} />);
      expect(html).toContain('data-subscription-upgrade');
      expect(html).toContain('href="/billing/subscription/upgrade?to=pro"');
      expect(html).toContain(copy.upgradeLink);
      expect(html).toContain('data-subscription-cancel');
      expect(html).not.toContain('data-subscription-store-managed');
    }
    const copy = getDictionary('ko').creatorSubscription;
    expect(renderToStaticMarkup(<SubscriptionStatus initial={{ ...paid, planId: 'starter', allowsVideo: false }} locale="ko" copy={copy} />)).toContain('href="/billing/subscription/upgrade?to=creator"');
    expect(renderToStaticMarkup(<SubscriptionStatus initial={{ ...paid, planId: 'ultra' }} locale="ko" copy={copy} />)).not.toContain('data-subscription-upgrade');
    // No access (a payment that needs attention, a period that ended): nothing to add credits to.
    expect(renderToStaticMarkup(<SubscriptionStatus initial={{ ...paid, status: 'past_due' }} locale="ko" copy={copy} />)).not.toContain('data-subscription-upgrade');
    expect(nextPlanUp('starter')).toBe('creator');
    expect(nextPlanUp('pro')).toBe('ultra');
    expect(nextPlanUp('ultra')).toBeNull();
  });
  it('shows a plan the App Store sells with the store’s own guidance, and none of the card controls', () => {
    for (const locale of ['ko', 'en'] as const) {
      const copy = getDictionary(locale).creatorSubscription;
      const html = renderToStaticMarkup(<SubscriptionStatus initial={{ ...paid, planId: 'starter', allowsVideo: false, provider: 'apple' }} locale={locale} copy={copy} />);
      expect(html).toContain('data-subscription-store-managed');
      expect(html).toContain(copy.storeManagedNotice);
      for (const control of ['data-subscription-cancel', 'data-subscription-refund', 'data-subscription-upgrade']) expect(html, control).not.toContain(control);
      // Credits and dates are the same ledger, whoever takes the payment.
      expect(html).toContain('data-subscription-usage');
      expect(html).toContain(copy.nextBilling);
      // The store's sheet opens only from a shell that has the bridge; a server render offers no button for it.
      expect(html).not.toContain('data-subscription-store-manage=');
      expect(subscriptionActionMessage('store_managed', copy)).toBe(copy.storeManagedNotice);
    }
  });
  it('routes an unsubscribed account card per store shell without leaking /pricing into mobile store shells', () => {
    for (const locale of ['ko', 'en'] as const) {
      const copy = getDictionary(locale).creatorSubscription;
      const web = renderToStaticMarkup(<SubscriptionStatus initial={null} locale={locale} copy={copy} />);
      expect(web).toContain('data-subscription-status="none"');
      expect(web).toContain(`href="/${locale}/pricing#monthly"`);
      expect(web).toContain(copy.browsePlans);

      const ios = renderToStaticMarkup(<SubscriptionStatus initial={null} locale={locale} copy={copy} storePlatform="ios-store" />);
      expect(ios).toContain('data-subscription-status="none"');
      expect(ios).toContain('href="/billing/subscription"');
      expect(ios).toContain(copy.browsePlans);
      expect(ios).not.toContain('/pricing');

      const android = renderToStaticMarkup(<SubscriptionStatus initial={null} locale={locale} copy={copy} storePlatform="android-store" />);
      expect(android).toContain('data-subscription-status="none"');
      expect(android).toContain(copy.noSubscription);
      expect(android).not.toContain('<a ');
      expect(android).not.toContain('/pricing');
      expect(android).not.toContain('/billing/');
    }
  });
  it('distinguishes pending refunds from pending charges', () => {
    const copy = getDictionary('ko').creatorSubscription;
    expect(subscriptionActionMessage('refund_pending', copy)).toBe(copy.refundPending);
    expect(subscriptionActionMessage('payment_pending', copy)).toBe(copy.paymentPending);
  });
});

describe('reviewed subscription enrollment', () => {
  it('discloses real admin QA charges and the accepted Pro edit limit before unchecked consent', () => {
    const copy = getDictionary('ko').creatorSubscription;
    const html = renderToStaticMarkup(<SubscriptionCheckout planId="pro" locale="ko" copy={copy} price="49,000원" monthlyCredits={4300} allowsVideo consentVersion="reviewed-v1" available liveQa premiumEditLimit={37} />);
    expect(html).toContain(copy.liveQaMode);
    expect(html).not.toContain(copy.testMode);
    expect(html).toContain('4,300');
    expect(html).toContain('월 최대 37회');
    expect(html).toContain(copy.premiumEditCountNotice);
    expect(html.indexOf('월 최대 37회')).toBeLessThan(html.indexOf('data-subscription-consent'));
    expect(html).toMatch(/data-subscription-consent="true"[^>]*type="checkbox"[^>]*\/>/);
    expect(html).not.toMatch(/data-subscription-consent="true"[^>]*checked/);
    expect(html).toMatch(/data-subscription-enroll="true"[^>]*disabled/);
  });
  it('Starter checkout: the image-only notice, the way to Creator and a required acknowledgement before the start button', () => {
    for (const locale of ['ko', 'en'] as const) {
      const copy = getDictionary(locale).creatorSubscription;
      const html = renderToStaticMarkup(<SubscriptionCheckout planId="starter" locale={locale} copy={copy} price="4,900원" monthlyCredits={430} allowsVideo={false} consentVersion="reviewed-v1" available />);
      const prose = html.replaceAll('&#x27;', "'").replaceAll('&amp;', '&');
      expect(html).toContain('data-starter-image-only="checkout"');
      expect(prose).toContain(copy.starterNoVideoNotice);
      expect(copy.starterNoVideoNotice).toContain(locale === 'ko' ? '이미지 전용 · 영상 생성 불가' : 'image only · no video generation');
      expect(prose).toContain(`href="/billing/subscription?plan=creator&locale=${locale}"`);
      expect(prose).toContain(copy.starterSwitchToCreator);
      // The acknowledgement is its own unchecked box, before the terms consent and the (disabled) start button.
      expect(html).toMatch(/data-starter-ack="true"[^>]*type="checkbox"[^>]*\/>/);
      expect(html).not.toMatch(/data-starter-ack="true"[^>]*checked/);
      expect(prose).toContain(copy.starterAck);
      expect(html.indexOf('data-starter-image-only="checkout"')).toBeLessThan(html.indexOf('data-starter-ack'));
      expect(html.indexOf('data-starter-ack')).toBeLessThan(html.indexOf('data-subscription-enroll'));
      expect(html).toMatch(/data-subscription-enroll="true"[^>]*disabled/);
    }
    // A plan that makes video carries none of it.
    const creator = renderToStaticMarkup(<SubscriptionCheckout planId="creator" locale="ko" copy={getDictionary('ko').creatorSubscription} price="24,900원" monthlyCredits={2180} allowsVideo consentVersion="reviewed-v1" available />);
    expect(creator).not.toContain('data-starter-image-only');
    expect(creator).not.toContain('data-starter-ack');
  });
  it('Starter card step: the same notice and the way to Creator, shown again before the card is registered', () => {
    const copy = getDictionary('ko').creatorSubscription;
    const html = renderToStaticMarkup(<SubscriptionAuthorization subscriptionId="sub" customerKey="customer" clientKey="public-key-placeholder" locale="ko" copy={copy} price="4,900원" planName="스타터 플랜" imageOnly />);
    expect(html).toContain('data-starter-image-only="authorize"');
    expect(html).toContain(copy.starterNoVideoNotice);
    expect(html.replaceAll('&amp;', '&')).toContain('href="/billing/subscription?plan=creator&locale=ko"');
    expect(html.indexOf('data-starter-image-only="authorize"')).toBeLessThan(html.indexOf('data-subscription-register'));
    const video = renderToStaticMarkup(<SubscriptionAuthorization subscriptionId="sub" customerKey="customer" clientKey="public-key-placeholder" locale="ko" copy={copy} price="24,900원" planName="크리에이터 플랜" />);
    expect(video).not.toContain('data-starter-image-only');
  });
  it('keeps the real-charge warning and stored request limit visible before card registration', () => {
    const copy = getDictionary('en').creatorSubscription;
    const html = renderToStaticMarkup(<SubscriptionAuthorization subscriptionId="sub" customerKey="customer" clientKey="public-key-placeholder" locale="en" copy={copy} price="₩49,000" planName="Premium" liveQa premiumEditLimit={37} />);
    const prose = html.replaceAll('&#x27;', "'");
    expect(prose).toContain(copy.liveQaMode);
    expect(prose).not.toContain(copy.testMode);
    expect(prose).toContain('Up to 37 custom edit requests per month');
    expect(prose).toContain(copy.premiumEditCountNotice);
    expect(prose.indexOf('Up to 37 custom edit requests per month')).toBeLessThan(prose.indexOf('data-subscription-register'));
  });
});

function findPaymentSwitch(node: ReactNode): { onClick: () => void } | null {
  if (!isValidElement<{ children?: ReactNode; 'data-subscription-payment-switch'?: boolean; onClick?: () => void }>(node)) return null;
  if (node.props['data-subscription-payment-switch'] && node.props.onClick) return { onClick: node.props.onClick };
  for (const child of Children.toArray(node.props.children)) {
    const button = findPaymentSwitch(child);
    if (button) return button;
  }
  return null;
}

describe('exhausted monthly usage', () => {
  it('offers the actual separate price and needs an explicit choice without sending a payment request', () => {
    const onSelect = vi.fn();
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    try {
      const copy = getDictionary('ko').creatorSubscription;
      const element = SubscriptionPaymentChoice({ available: true, selected: false, price: '6,200원', copy, onSelect });
      const html = renderToStaticMarkup(element);
      expect(html).toContain('6,200원');
      expect(html).toContain(copy.singlePaymentCta);
      expect(html).toContain('aria-pressed="false"');
      expect(html).toContain('type="button"');
      expect(onSelect).not.toHaveBeenCalled();
      findPaymentSwitch(element)!.onClick();
      expect(onSelect).toHaveBeenCalledExactlyOnceWith('single');
      expect(network).not.toHaveBeenCalled();
      const selected = renderToStaticMarkup(<SubscriptionPaymentChoice available selected price="6,200원" copy={copy} onSelect={onSelect} />);
      expect(selected).toContain(copy.backToMonthly);
      expect(selected).toContain('data-subscription-payment-choice="single"');
    } finally { vi.unstubAllGlobals(); }
  });
  it('does not offer an unavailable separate payment mode', () => {
    expect(renderToStaticMarkup(<SubscriptionPaymentChoice available={false} selected={false} price="6,200원" copy={getDictionary('ko').creatorSubscription} onSelect={() => {}} />)).toBe('');
  });
});

describe('subscription return credentials', () => {
  it('removes credentials before returning them for the one server confirmation', () => {
    let cleanUrl = '';
    const value = readSubscriptionReturn('https://twings.app/billing/subscription/return?authKey=secret&customerKey=customer&state=sub&locale=ko', href => { cleanUrl = href; });
    expect(cleanUrl).toBe('/billing/subscription/return?locale=ko');
    expect(value).toEqual({ subscriptionId: 'sub', authKey: 'secret', customerKey: 'customer' });
  });
  it('also scrubs an incomplete authorization URL', () => {
    let cleanUrl = '';
    expect(readSubscriptionReturn('https://twings.app/billing/subscription/return?authKey=secret', href => { cleanUrl = href; })).toBeNull();
    expect(cleanUrl).toBe('/billing/subscription/return');
  });
});

describe('monthly render request boundary', () => {
  it('sends consent and a stable submission id, without overriding the template format', () => {
    const form = buildSubscriptionRenderForm({ requestId: 'stable-request', template: 'film', locale: 'ko', selfieId: 'selfie', editText: '셔츠를 파란색으로 바꿔주세요.', references: [], referencesConsent: false });
    expect(form.get('requestId')).toBe('stable-request');
    expect(form.get('ownFaceConsent')).toBe('1');
    expect(form.get('selfieId')).toBe('selfie');
    expect(form.get('editText')).toBe('셔츠를 파란색으로 바꿔주세요.');
    for (const key of ['aspect', 'resolution', 'prompt', 'rawPrompt', 'referenceConsent', 'expectedCredits']) expect(form.has(key)).toBe(false);
  });
  it('carries the credits the screen showed, so the server can refuse a make whose price changed', () => {
    const base = { requestId: 'stable-request', template: 'film', locale: 'ko', selfieId: 'selfie', editText: '', references: [], referencesConsent: false };
    expect(buildSubscriptionRenderForm({ ...base, expectedCredits: 345 }).get('expectedCredits')).toBe('345');
    // Unknown, zero or fractional: nothing is sent, and the server quotes on its own.
    for (const expectedCredits of [null, undefined, 0, -3, 1.5, Number.NaN]) expect(buildSubscriptionRenderForm({ ...base, expectedCredits }).has('expectedCredits')).toBe(false);
  });
});

describe('plan upgrade confirmation', () => {
  const options = [
    { planId: 'creator' as const, amountKrw: 20_000, amount: '20,000원', proratedCreditKrw: 4_900, proratedCredit: '4,900원', remainingDays: 30, totalDays: 30, unitsDelta: 2180, newPeriodEnd: '2026-12-09T00:00:00Z', newMonthlyPrice: '24,900원' },
    { planId: 'pro' as const, amountKrw: 44_100, amount: '44,100원', proratedCreditKrw: 4_900, proratedCredit: '4,900원', remainingDays: 30, totalDays: 30, unitsDelta: 4300, newPeriodEnd: '2026-12-09T00:00:00Z', newMonthlyPrice: '49,000원' },
  ];
  const render = (locale: 'ko' | 'en', props: Partial<Parameters<typeof SubscriptionUpgrade>[0]> = {}) => renderToStaticMarkup(
    <SubscriptionUpgrade subscriptionId="sub" locale={locale} copy={getDictionary(locale).creatorSubscription} currentPlanId="starter" options={options} initialPlanId="creator"
      periodEnd="2026-11-09T00:00:00Z" nextBillingAt="2026-12-09T00:00:00Z" consentVersion="terms-v4" {...props} />);

  it('says what is charged now, prorated credit deduction, full reset credits, new end date and reset next payment — before an unticked consent', () => {
    for (const locale of ['ko', 'en'] as const) {
      const copy = getDictionary(locale).creatorSubscription;
      const html = render(locale);
      expect(html).toContain('data-subscription-upgrade="ready"');
      expect(html).toContain('data-subscription-upgrade-plan="creator"');
      expect(html).toContain(copy.planNames.starter);
      const resetDate = locale === 'ko' ? '2026년 12월 9일' : 'Dec 9, 2026';
      for (const [marker, text] of [
        ['data-upgrade-amount', copy.upgradePayNow.replace('{price}', '20,000원')],
        ['data-upgrade-proration', copy.upgradeProration.replace('{credit}', '4,900원').replace('{days}', '30')],
        ['data-upgrade-credits', copy.upgradeCreditsAdded.replace('{credits}', '2,180')],
        ['data-upgrade-expiry', copy.upgradeExpiry.replace('{date}', resetDate)],
        ['data-upgrade-next', copy.upgradeNextBilling.replace('{date}', resetDate).replace('{price}', '24,900원')],
      ] as const) {
        expect(html, marker).toContain(marker);
        expect(html, marker).toContain(text);
      }
      expect(html).toContain(copy.upgradeConsent);
      expect(html).toContain(copy.upgradeConfirm.replace('{price}', '20,000원'));
      expect(html).toMatch(/<input[^>]*data-upgrade-consent[^>]*type="checkbox"/);
      expect(html).not.toMatch(/<input[^>]*data-upgrade-consent[^>]*checked/);
      expect(html).toMatch(/<button[^>]*data-upgrade-confirm[^>]*disabled/);
      expect(html).toContain('href="/billing/subscription/terms"');
      // Every higher plan the server quoted is offered; the one asked for is the one selected.
      expect(html.match(/name="upgrade-plan"/g)).toHaveLength(2);
      expect(html.match(/<input[^>]*value="creator"[^>]*>/)?.[0]).toContain('checked');
      expect(html.match(/<input[^>]*value="pro"[^>]*>/)?.[0]).not.toContain('checked');
      expect(html).not.toMatch(/Toss|토스|billingKey|customerKey/);
    }
    expect(render('ko', { initialPlanId: 'pro' })).toContain('data-subscription-upgrade-plan="pro"');
    // A plan that was not quoted cannot be pre-selected into the request.
    expect(render('ko', { initialPlanId: 'ultra' })).toContain('data-subscription-upgrade-plan="creator"');
  });

  it('offers nothing when the server quoted nothing, and says why in the member’s words', () => {
    const copy = getDictionary('ko').creatorSubscription;
    const none = render('ko', { options: [], refusal: null });
    expect(none).toContain('data-subscription-upgrade="unavailable"');
    expect(none).toContain(copy.upgradeNone);
    expect(none).not.toContain('data-upgrade-confirm');
    for (const [code, message] of [
      ['cancel_scheduled', copy.upgradeCancelScheduled], ['renewal_imminent', copy.upgradeRenewalImminent], ['store_managed', copy.upgradeStoreManaged],
      ['period_expired', copy.upgradePeriodExpired], ['not_upgradable', copy.upgradeNotUpgradable], ['payment_pending', copy.paymentPending],
    ] as const) {
      expect(render('ko', { options: [], refusal: code }), code).toContain(message);
      expect(upgradeMessage(code, copy), code).toBe(message);
    }
    expect(upgradeMessage('price_changed', copy)).toBe(copy.upgradePriceChanged);
    expect(upgradeMessage('not_open', copy)).toBe(copy.upgradeNotOpen);
    expect(upgradeMessage('upgrade_refunded', copy)).toBe(copy.upgradeRefunded);
    expect(upgradeMessage('refund_pending', copy)).toBe(copy.upgradeRefundPending);
    expect(upgradeMessage('payment_failed', copy)).toBe(copy.paymentFailed);
    expect(upgradeMessage('payment_review_required', copy)).toBe(copy.paymentReviewRequired);
    expect(upgradeMessage(undefined, copy)).toBe(copy.error);
  });

  it('renders scheduled downgrade notice, cancel scheduled downgrade action, and downgrade trigger button in account status', () => {
    for (const locale of ['ko', 'en'] as const) {
      const copy = getDictionary(locale).creatorSubscription;
      const scheduledHtml = renderToStaticMarkup(
        <SubscriptionStatus locale={locale} copy={copy} initial={{
          id: 'sub', planId: 'pro', status: 'active', environment: 'live', cancelAtPeriodEnd: false,
          periodStart: '2026-10-09T00:00:00Z', periodEnd: '2026-11-09T00:00:00Z', nextBillingAt: '2026-11-09T00:00:00Z',
          remainingPercent: 80, usedPercent: 20, hasAccess: true, monthlyCredits: 4300, remainingCredits: 3440, usedCredits: 860,
          allowsVideo: true, scheduledPlanId: 'creator', scheduledPlanAt: '2026-10-15T00:00:00Z', provider: 'toss',
        }} />,
      );
      expect(scheduledHtml).toContain('data-subscription-downgrade-scheduled="creator"');
      expect(scheduledHtml).toContain('data-subscription-downgrade-cancel');
      expect(scheduledHtml).toContain('data-subscription-downgrade-open');
      expect(scheduledHtml).toContain('data-subscription-upgrade');
      expect(scheduledHtml).toContain(locale === 'ko' ? '24,900원' : '₩24,900');
    }
  });
});

describe('inside a store binary', () => {
  const storePlans = plans.map(plan => ({ ...plan, appStorePrice: { starter: '5,700원', creator: '29,000원', pro: '57,000원', ultra: '115,000원' }[plan.id], appStoreProductId: `app.twings.sub.${plan.id}.monthly` }));
  const comparison = (locale: 'ko' | 'en', storePlatform?: 'ios-store' | 'android-store') =>
    renderToStaticMarkup(<SubscriptionPlanComparison plans={storePlans} copy={getDictionary(locale).pricing} browseHref={`/${locale}/video`} initialAvailability={ready} {...(storePlatform ? { storePlatform } : {})} />);

  it('the plan table shows the in-app price on iOS, never the web price, and leads to the in-app paywall', () => {
    for (const locale of ['ko', 'en'] as const) {
      const copy = getDictionary(locale).pricing;
      const html = comparison(locale, 'ios-store');
      expect(html).toContain('data-store-platform="ios-store"');
      for (const price of ['5,700원', '29,000원', '57,000원', '115,000원']) expect(html, price).toContain(price);
      for (const webPrice of ['4,900원', '24,900원', '49,000원', '99,000원']) expect(html, webPrice).not.toContain(webPrice);
      expect(html.match(/data-subscription-price="app"/g)).toHaveLength(4);
      expect(html).not.toContain('data-subscription-price="web"');
      // The web's tax line, sale status and "register your card" sentence are not shown in the app.
      expect(html).not.toContain(copy.subscriptionTax);
      expect(html).not.toContain(copy.subscriptionOpenBody);
      expect(html).not.toContain(copy.subscriptionOpenStatus);
      expect(html).toContain(copy.subscriptionOpenBodyApp);
      // Every plan's button opens the in-app paywall (the page itself decides whether the sale is on).
      for (const id of ['starter', 'creator', 'pro', 'ultra']) expect(html, id).toContain(`href="/billing/subscription?plan=${id}"`);
      expect(html).not.toMatch(/https?:\/\//);
      // Starter stays image only, in the same words.
      expect(html).toContain('data-starter-image-only="card"');
    }
  });

  it('the plan table shows no price and no purchase path on Android', () => {
    for (const locale of ['ko', 'en'] as const) {
      const copy = getDictionary(locale).pricing;
      const html = comparison(locale, 'android-store');
      expect(html).toContain('data-store-platform="android-store"');
      expect(html).not.toContain('data-subscription-price');
      for (const price of ['4,900원', '24,900원', '5,700원', '29,000원']) expect(html, price).not.toContain(price);
      expect(html).not.toContain('/billing/subscription');
      expect(html).not.toContain(copy.subscriptionTax);
      expect(html).not.toContain(copy.subscriptionOpenBody);
      expect(html).toContain(copy.subscriptionUnavailable);
      expect(html.match(new RegExp(`href="/${locale}/video"`, 'g'))).toHaveLength(4);
    }
  });

  it('the web table is unchanged: web prices, the tax line, and enrollment only for open plans', () => {
    const html = comparison('ko');
    expect(html).toContain('data-store-platform="web"');
    expect(html.match(/data-subscription-price="web"/g)).toHaveLength(4);
    for (const price of ['4,900원', '24,900원', '49,000원', '99,000원']) expect(html, price).toContain(price);
    for (const appPrice of ['5,700원', '29,000원', '57,000원', '115,000원']) expect(html, appPrice).not.toContain(appPrice);
    expect(html).toContain(getDictionary('ko').pricing.subscriptionTax);
    expect(html).not.toContain(getDictionary('ko').pricing.subscriptionOpenBodyApp);
  });

  const products = [
    { planId: 'starter' as const, productId: 'app.twings.sub.starter.monthly', monthlyCredits: 430, allowsVideo: false, fallbackPrice: '5,700원' },
    { planId: 'creator' as const, productId: 'app.twings.sub.creator.monthly', monthlyCredits: 2180, allowsVideo: true, fallbackPrice: '29,000원' },
    { planId: 'pro' as const, productId: 'app.twings.sub.pro.monthly', monthlyCredits: 4300, allowsVideo: true, fallbackPrice: '57,000원' },
    { planId: 'ultra' as const, productId: 'app.twings.sub.ultra.monthly', monthlyCredits: 8700, allowsVideo: true, fallbackPrice: '115,000원' },
  ];
  const paywall = (locale: 'ko' | 'en', props: Partial<Parameters<typeof StoreSubscriptionPaywall>[0]> = {}) => renderToStaticMarkup(
    <StoreSubscriptionPaywall copy={getDictionary(locale).creatorSubscription} locale={locale} products={products} appAccountToken="11111111-1111-4111-8111-111111111111"
      enabled subscription={null} {...props} />);

  it('the paywall lists the four plans with the in-app price, the Starter notice, the renewal terms and no way to the web checkout', () => {
    for (const locale of ['ko', 'en'] as const) {
      const copy = getDictionary(locale).creatorSubscription;
      const html = paywall(locale);
      expect(html.match(/data-store-plan="/g)).toHaveLength(4);
      for (const price of ['5,700원', '29,000원', '57,000원', '115,000원']) expect(html, price).toContain(copy.monthlyPrice.replace('{price}', price));
      // The image-only plan carries the fixed notice here too, on its own card only.
      expect(html.match(/data-starter-image-only="store"/g)).toHaveLength(1);
      const starter = html.slice(html.indexOf('data-store-plan="starter"'), html.indexOf('data-store-plan="creator"'));
      expect(starter).toContain(copy.starterNoVideoNotice);
      expect(starter.toLowerCase()).toContain(locale === 'ko' ? '이미지 전용 · 영상 생성 불가' : 'image only · no video generation');
      // What an auto-renewing plan must say before the purchase: it renews, how to stop it, and the terms.
      expect(html).toContain(copy.storeRenewalNotice);
      expect(html).toContain(copy.noRollover);
      expect(html).toContain(copy.storeUpgradeUsageNotice);
      expect(html).toContain('href="/billing/subscription/terms"');
      // Nothing here leads to, names or hints at a purchase outside the app.
      expect(html).not.toMatch(/https?:\/\/|\/pricing|\/billing\/subscription\?|tosspayments|Toss|토스|In-App Purchase|StoreKit|카드 등록|register (?:my|your) card/i);
      // Outside the shell (a server render, a browser) there is no store sheet to open, so no purchase button.
      expect(html).toContain('data-store-paywall="preparing"');
      expect(html).not.toContain('data-store-buy');
      expect(html).toContain(copy.storePreparing);
    }
  });

  it('the paywall offers no purchase while the sale is off or the member already pays by card', () => {
    const copy = getDictionary('ko').creatorSubscription;
    const off = paywall('ko', { enabled: false });
    expect(off).toContain('data-store-paywall="preparing"');
    expect(off).toContain(copy.storePreparing);
    expect(off).not.toContain('data-store-buy');
    const blocked = paywall('ko', { blockedReason: 'toss_subscription_exists' });
    expect(blocked).toContain('data-store-paywall="blocked"');
    expect(blocked).toContain('data-store-paywall-blocked');
    expect(blocked).toContain(copy.storeBlockedExisting);
    expect(blocked).not.toContain('data-store-buy');
    expect(blocked).not.toContain(copy.storePreparing);
    // The member's own store plan is marked as theirs.
    const current = paywall('ko', { subscription: { id: 'sub', planId: 'creator', status: 'active', environment: 'live', cancelAtPeriodEnd: false, periodStart: '2026-10-09T00:00:00Z', periodEnd: '2026-11-09T00:00:00Z', nextBillingAt: '2026-11-09T00:00:00Z', remainingPercent: 100, usedPercent: 0, hasAccess: true, monthlyCredits: 2180, remainingCredits: 2180, usedCredits: 0, allowsVideo: true, provider: 'apple' } });
    expect(current.match(/data-store-plan-current/g)).toHaveLength(1);
    expect(current.slice(current.indexOf('data-store-plan="creator"'), current.indexOf('data-store-plan="pro"'))).toContain(copy.storeCurrent);
  });
});
