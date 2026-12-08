import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

vi.mock('@/lib/supabase/middleware', () => ({
  updateSession: async (_request: NextRequest, headers: Headers) => ({ user: { id: 'member' }, response: NextResponse.next({ request: { headers } }) }),
  withCookies: (response: NextResponse) => response,
}));
vi.mock('@/lib/auth/dev-identity', () => ({ devIdentityUserId: () => null }));

import { middleware } from '@/middleware';

/**
 * The edge's copy of the store rule (spec §5.7): a request from a store binary that would start or complete
 * a web card payment is answered 403 before it reaches a route. The route handlers refuse the same requests
 * themselves (tests/mobile/store-policy.test.ts); this is the second fence.
 */
const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 TwingsIOS/1.0';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 TwingsAndroid/1.0';
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ID = '33333333-3333-4333-8333-333333333333';
const CHECKOUT_POSTS = [
  '/api/creator-subscriptions',
  '/api/creator-subscriptions/confirm',
  `/api/creator-subscriptions/${ID}/upgrade`,
  '/api/billing/toss/orders',
  `/api/billing/toss/orders/${ID}/retry`,
  '/api/billing/toss/confirm',
  '/api/billing/checkout',
];
const request = (path: string, method: string, userAgent: string, headers: Record<string, string> = {}) =>
  new NextRequest(`https://twings.app${path}`, { method, headers: { host: 'twings.app', 'user-agent': userAgent, origin: 'https://twings.app', ...headers } });
const passed = (response: NextResponse) => response.headers.get('x-middleware-next') === '1';

afterEach(() => vi.unstubAllEnvs());

describe('the store gate at the edge', () => {
  it.each(CHECKOUT_POSTS)('answers POST %s from the iOS and Android shells with 403 store_checkout_unavailable, never cached', async (path) => {
    for (const [userAgent, headers] of [[IOS, {}], [ANDROID, {}], ['Mozilla/5.0 TwingsApp/1.2 (iOS)', {}], [SAFARI, { 'x-twings-client': 'android-store' }]] as const) {
      const response = await middleware(request(path, 'POST', userAgent, headers));
      expect(response.status, `${userAgent} ${path}`).toBe(403);
      expect(await response.json()).toEqual({ ok: false, code: 'store_checkout_unavailable' });
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
      expect(passed(response)).toBe(false);
    }
  });

  it.each(CHECKOUT_POSTS)('lets POST %s from an ordinary browser, and from an installed PWA, through to its route', async (path) => {
    for (const userAgent of [SAFARI, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36']) {
      const response = await middleware(request(path, 'POST', userAgent));
      expect(response.status, `${userAgent} ${path}`).toBe(200);
      expect(passed(response)).toBe(true);
    }
  });

  it('blocks only payment-starting requests: a store binary can read, stop a renewal, ask for a refund, make, and use its own purchase routes', async () => {
    for (const [method, path] of [
      ['GET', `/api/creator-subscriptions/${ID}/upgrade?to=creator`],
      ['GET', `/api/creator-subscriptions/${ID}`],
      ['GET', `/api/billing/toss/orders/${ID}`],
      ['POST', `/api/creator-subscriptions/${ID}/cancel`],
      ['POST', `/api/creator-subscriptions/${ID}/refund`],
      ['POST', '/api/creator-subscriptions/renders'],
      ['POST', '/api/renders'],
      ['POST', '/api/mobile/iap/subscriptions/sync'],
      ['POST', '/api/mobile/iap/verify'],
      ['GET', '/api/mobile/iap/subscriptions'],
      ['GET', '/api/renders/access?template=x'],
    ] as const) {
      for (const userAgent of [IOS, ANDROID]) {
        const response = await middleware(request(path, method, userAgent));
        expect(passed(response), `${method} ${path}`).toBe(true);
      }
    }
  });

  it('lets the store’s own servers reach the notification endpoint: no shell, no session, no origin', async () => {
    const response = await middleware(new NextRequest('https://twings.app/api/mobile/iap/apple/notifications', { method: 'POST', headers: { host: 'twings.app', 'user-agent': 'App Store Server Notifications' } }));
    expect(passed(response)).toBe(true);
  });

  it('serves a store binary the billing pages themselves, where it is given the in-app screen instead of the card checkout', async () => {
    for (const path of ['/billing/subscription?plan=creator', `/billing/subscription/${ID}`, '/billing/subscription/upgrade?to=creator']) {
      const response = await middleware(request(path, 'GET', IOS));
      expect(passed(response), path).toBe(true);
      // The app surface: session-gated, never cached, never indexed. `/billing` covers the upgrade page too.
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
      expect(response.headers.get('location')).toBeNull();
    }
  });
});
