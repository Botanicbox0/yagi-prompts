import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ viewer: vi.fn(), sql: vi.fn(), schemaReady: vi.fn(), after: vi.fn(), pass: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), after: mocks.after }));
vi.mock('@/lib/auth/viewer', () => ({ getViewer: mocks.viewer }));
vi.mock('@/lib/db/connect', () => ({ getSqlRunner: mocks.sql }));
vi.mock('@/lib/renders/runtime', () => ({ runLiveRenderPass: mocks.pass }));
vi.mock('@/lib/creator-subscriptions/repo', async (original) => ({
  ...(await original<typeof import('@/lib/creator-subscriptions/repo')>()),
  storeSubscriptionSchemaReady: mocks.schemaReady,
}));

import { ANON_VIEWER } from '@/lib/auth/identity';
import {
  detectStorePlatform, STORE_CHECKOUT_UNAVAILABLE, storeCheckoutPolicy, storeCheckoutRefused, tossCheckoutBlocked,
} from '@/lib/mobile/store-bridge';
import { defaultStoreReceiptVerifier } from '@/lib/mobile/iap/verify';
import { appleTransactionPayload, makeAppleTestChain, signAppleJws } from '@/tests/helpers/apple-chain';
import { viewerOf } from '@/tests/helpers/admin';
import { POST as enroll } from '@/app/api/creator-subscriptions/route';
import { POST as confirmCard } from '@/app/api/creator-subscriptions/confirm/route';
import { GET as upgradeQuote, POST as upgrade } from '@/app/api/creator-subscriptions/[id]/upgrade/route';
import { POST as tossOrder } from '@/app/api/billing/toss/orders/route';
import { POST as tossRetry } from '@/app/api/billing/toss/orders/[id]/retry/route';
import { POST as tossConfirm } from '@/app/api/billing/toss/confirm/route';
import { POST as packOrder } from '@/app/api/billing/toss/credit-packs/orders/route';
import { POST as packConsent } from '@/app/api/billing/toss/credit-packs/orders/[id]/consent/route';
import { POST as packConfirm } from '@/app/api/billing/toss/credit-packs/confirm/route';
import { POST as legacyCheckout } from '@/app/api/billing/checkout/route';
import { GET as verifyGET, POST as verifyPOST } from '@/app/api/mobile/iap/verify/route';
import { GET as paywallGET } from '@/app/api/mobile/iap/subscriptions/route';
import { POST as syncPOST } from '@/app/api/mobile/iap/subscriptions/sync/route';
import { POST as noticePOST } from '@/app/api/mobile/iap/apple/notifications/route';

/**
 * The store rule (spec §5.6–§5.7): a store binary never reaches the web card checkout — refused in each route
 * handler here, and again at the edge (tests/middleware/store-gate.test.ts) — and the mobile purchase routes
 * answer only the shell they are for, never cached, never trusting what a request says about itself.
 */
const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 TwingsIOS/1.0';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 TwingsAndroid/1.0';
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ID = '33333333-3333-4333-8333-333333333333';
const ORIGIN = 'https://twings.app';
const params = { params: Promise.resolve({ id: ID }) };
const post = (path: string, userAgent: string, init: { origin?: string | null; body?: unknown; headers?: Record<string, string> } = {}) =>
  new Request(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: { 'user-agent': userAgent, 'content-type': 'application/json', ...(init.origin === null ? {} : { origin: init.origin ?? ORIGIN }), ...init.headers },
    body: JSON.stringify(init.body ?? {}),
  });
const get = (path: string, userAgent: string, headers: Record<string, string> = {}) => new Request(`${ORIGIN}${path}`, { headers: { 'user-agent': userAgent, ...headers } });
const privateHeaders = (response: Response) => {
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.viewer.mockResolvedValue(viewerOf('free'));
  mocks.sql.mockResolvedValue(null);
  mocks.schemaReady.mockResolvedValue(true);
});
afterEach(() => { vi.unstubAllEnvs(); });

describe('storeCheckoutPolicy and the paths it closes', () => {
  it('sells by card on the web, through the store on iOS, and nothing on Android', () => {
    expect(storeCheckoutPolicy('web')).toEqual({ platform: 'web', allowWebPgCheckout: true, mode: 'direct' });
    expect(storeCheckoutPolicy('pwa-standalone')).toEqual({ platform: 'pwa-standalone', allowWebPgCheckout: true, mode: 'direct' });
    expect(storeCheckoutPolicy('ios-store')).toEqual({ platform: 'ios-store', allowWebPgCheckout: false, mode: 'store-iap' });
    expect(storeCheckoutPolicy('android-store')).toEqual({ platform: 'android-store', allowWebPgCheckout: false, mode: 'companion' });
    expect(STORE_CHECKOUT_UNAVAILABLE).toBe('store_checkout_unavailable');
    expect(storeCheckoutRefused(get('/', IOS))).toBe(true);
    expect(storeCheckoutRefused(get('/', ANDROID))).toBe(true);
    expect(storeCheckoutRefused(get('/', SAFARI))).toBe(false);
    // The shell may also say who it is in a header, whatever its user agent reads.
    expect(storeCheckoutRefused(get('/', SAFARI, { 'x-twings-client': 'ios-store' }))).toBe(true);
    expect(detectStorePlatform({ userAgent: IOS })).toBe('ios-store');
  });

  it('names exactly the requests that start or complete a card payment', () => {
    const blocked = [
      '/api/creator-subscriptions', '/api/creator-subscriptions/', '/api/creator-subscriptions/confirm', `/api/creator-subscriptions/${ID}/upgrade`,
      '/api/billing/toss/credit-packs/orders', `/api/billing/toss/credit-packs/orders/${ID}/consent`, '/api/billing/toss/credit-packs/confirm',
      '/api/billing/toss/orders', `/api/billing/toss/orders/${ID}`, `/api/billing/toss/orders/${ID}/retry`, '/api/billing/toss/confirm', '/api/billing/checkout',
    ];
    for (const path of blocked) {
      for (const method of ['POST', 'post', 'PUT', 'PATCH', 'DELETE']) expect(tossCheckoutBlocked(path, method), `${method} ${path}`).toBe(true);
      // Reading is never blocked here: the order status page and the upgrade quote are answered by their own routes.
      for (const method of ['GET', 'HEAD', 'OPTIONS']) expect(tossCheckoutBlocked(path, method), `${method} ${path}`).toBe(false);
    }
    // A member can always stop a renewal or ask for a refund from the app, make with the plan they have, and read it.
    for (const path of [
      `/api/creator-subscriptions/${ID}/cancel`, `/api/creator-subscriptions/${ID}/refund`, `/api/creator-subscriptions/${ID}`, '/api/creator-subscriptions/renders',
      '/api/creator-subscriptions/availability', '/api/creator-subscriptions/tick', '/api/billing/toss/webhook', '/api/billing/portal', '/api/renders',
      '/api/mobile/iap/subscriptions/sync', '/api/mobile/iap/apple/notifications', '/api/mobile/iap/verify',
      `/api/creator-subscriptions/${ID}/upgrade/extra`, '/api/creator-subscriptions/confirm/extra', '/api/billing/toss/ordersx', '/billing/subscription',
    ]) expect(tossCheckoutBlocked(path, 'POST'), path).toBe(false);
  });
});

describe('every web card checkout route refuses a store binary itself', () => {
  const routes: Array<[string, (userAgent: string, headers?: Record<string, string>) => Promise<Response>]> = [
    ['POST /api/creator-subscriptions', (ua, headers) => enroll(post('/api/creator-subscriptions', ua, { body: { planId: 'creator', consent: true, consentVersion: 'v' }, headers }))],
    ['POST /api/creator-subscriptions/confirm', (ua, headers) => confirmCard(post('/api/creator-subscriptions/confirm', ua, { body: { subscriptionId: ID, authKey: 'a', customerKey: 'c' }, headers }))],
    ['POST /api/creator-subscriptions/{id}/upgrade', (ua, headers) => upgrade(post(`/api/creator-subscriptions/${ID}/upgrade`, ua, { body: { toPlanId: 'creator' }, headers }), params)],
    ['POST /api/billing/toss/credit-packs/orders', (ua, headers) => packOrder(post('/api/billing/toss/credit-packs/orders', ua, { body: { units: 1 }, headers }))],
    ['POST /api/billing/toss/credit-packs/orders/{id}/consent', (ua, headers) => packConsent(post(`/api/billing/toss/credit-packs/orders/${ID}/consent`, ua, { body: { consent: true }, headers }), params)],
    ['POST /api/billing/toss/credit-packs/confirm', (ua, headers) => packConfirm(post('/api/billing/toss/credit-packs/confirm', ua, { body: { orderId: ID }, headers }))],
    ['POST /api/billing/toss/orders', (ua, headers) => tossOrder(post('/api/billing/toss/orders', ua, { headers }))],
    ['POST /api/billing/toss/orders/{id}/retry', (ua, headers) => tossRetry(post(`/api/billing/toss/orders/${ID}/retry`, ua, { headers }), params)],
    ['POST /api/billing/toss/confirm', (ua, headers) => tossConfirm(post('/api/billing/toss/confirm', ua, { body: { orderId: ID }, headers }))],
    ['POST /api/billing/checkout', (ua, headers) => legacyCheckout(post('/api/billing/checkout', ua, { headers }))],
  ];

  it.each(routes)('%s → 403 store_checkout_unavailable for the iOS and Android shells, before the session is read', async (_name, call) => {
    for (const [userAgent, headers] of [[IOS, undefined], [ANDROID, undefined], [SAFARI, { 'x-twings-client': 'ios-store' }]] as const) {
      const response = await call(userAgent, headers);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ ok: false, code: 'store_checkout_unavailable' });
      privateHeaders(response);
    }
    expect(mocks.viewer).not.toHaveBeenCalled();
    expect(mocks.sql).not.toHaveBeenCalled();
  });

  it.each(routes)('%s lets an ordinary browser past that gate', async (_name, call) => {
    const response = await call(SAFARI);
    // Whatever each route answers next (not configured here, retired, nothing to pay for), it is not the store refusal.
    const body = await response.json().catch(() => ({})) as { code?: string };
    expect(body.code).not.toBe('store_checkout_unavailable');
    expect([400, 401, 403, 404, 410, 503]).toContain(response.status);
    if (response.status === 403) expect(body.code).not.toBe(STORE_CHECKOUT_UNAVAILABLE);
  });

  it('refuses the upgrade quote to a store binary too, and to a cross-site reader', async () => {
    for (const userAgent of [IOS, ANDROID]) {
      const response = await upgradeQuote(get(`/api/creator-subscriptions/${ID}/upgrade?to=creator`, userAgent), params);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ ok: false, code: 'store_checkout_unavailable' });
      privateHeaders(response);
    }
    const crossSite = await upgradeQuote(get(`/api/creator-subscriptions/${ID}/upgrade?to=creator`, SAFARI, { 'sec-fetch-site': 'cross-site' }), params);
    expect(crossSite.status).toBe(403);
    expect(await crossSite.json()).toEqual({ ok: false, code: 'forbidden' });
    expect(mocks.viewer).not.toHaveBeenCalled();
    // Same origin: it goes on to the session…
    mocks.viewer.mockResolvedValueOnce(ANON_VIEWER);
    const anonymous = await upgradeQuote(get(`/api/creator-subscriptions/${ID}/upgrade?to=creator`, SAFARI, { 'sec-fetch-site': 'same-origin' }), params);
    expect(anonymous.status).toBe(401);
    privateHeaders(anonymous);
    // …and names a real plan, or is refused before any lookup.
    const badPlan = await upgradeQuote(get(`/api/creator-subscriptions/${ID}/upgrade?to=platinum`, SAFARI), params);
    expect(badPlan.status).toBe(400);
    const upgradePost = await upgrade(post(`/api/creator-subscriptions/${ID}/upgrade`, SAFARI, { origin: 'https://elsewhere.example', body: {} }), params);
    expect(upgradePost.status).toBe(403);
    expect(await upgradePost.json()).toEqual({ ok: false, code: 'forbidden' });
  });

  it('validates an upgrade request before it reaches the ledger', async () => {
    const valid = { toPlanId: 'creator', requestId: ID, consent: true, consentVersion: 'v', expectedAmountKrw: 20_000 };
    for (const body of [
      { ...valid, toPlanId: 'platinum' }, { ...valid, requestId: 'not-a-uuid' }, { ...valid, expectedAmountKrw: '20000' },
      { ...valid, expectedAmountKrw: 0 }, { ...valid, expectedAmountKrw: 1.5 },
    ]) expect((await upgrade(post(`/api/creator-subscriptions/${ID}/upgrade`, SAFARI, { body }), params)).status, JSON.stringify(body)).toBe(400);
    const unticked = await upgrade(post(`/api/creator-subscriptions/${ID}/upgrade`, SAFARI, { body: { ...valid, consent: false } }), params);
    expect(await unticked.json()).toEqual({ ok: false, code: 'consent_required' });
    // No card configuration on this deployment: closed, not an error page.
    const closed = await upgrade(post(`/api/creator-subscriptions/${ID}/upgrade`, SAFARI, { body: valid }), params);
    expect(closed.status).toBe(503);
    privateHeaders(closed);
  });
});

describe('the consumable verify route does not believe what a request says about its environment (§5.6)', () => {
  const SECRET = 'sandbox-test-secret-0123456789';
  const buy = (body: Record<string, unknown>) => verifyPOST(post('/api/mobile/iap/verify', IOS, { body: { productId: 'twings.credits.1000', transactionId: 'tx-1', ...body } }));

  it('on the production deployment `environment: sandbox` plus the development secret is refused', async () => {
    vi.stubEnv('STORE_IAP_SANDBOX_SECRET', SECRET);
    vi.stubEnv('VERCEL_ENV', 'production');
    mocks.sql.mockResolvedValue({ query: vi.fn(), transaction: vi.fn() });
    for (const environment of ['sandbox', 'local', 'production', undefined]) {
      const response = await buy({ purchaseToken: SECRET, ...(environment ? { environment } : {}) });
      expect(response.status, String(environment)).toBe(503);
      expect(await response.json()).toEqual({ ok: false, code: 'iap_verifier_unconfigured' });
      privateHeaders(response);
    }
    // The verifier itself refuses the secret there, whatever environment it is handed.
    for (const environment of ['sandbox', 'local', 'production'] as const) {
      expect(await defaultStoreReceiptVerifier({ platform: 'ios', productId: 'twings.credits.1000', transactionId: 'tx-1', purchaseToken: SECRET, environment }))
        .toEqual({ ok: false, code: 'iap_verifier_unconfigured' });
    }
  });

  it('outside production the development secret still stands in for a receipt, and only when the request asks for it', async () => {
    vi.stubEnv('STORE_IAP_SANDBOX_SECRET', SECRET);
    vi.stubEnv('VERCEL_ENV', 'preview');
    expect(await defaultStoreReceiptVerifier({ platform: 'ios', productId: 'twings.credits.1000', transactionId: 'tx-1', purchaseToken: SECRET, environment: 'sandbox' }))
      .toMatchObject({ ok: true, environment: 'sandbox' });
    expect(await defaultStoreReceiptVerifier({ platform: 'ios', productId: 'twings.credits.1000', transactionId: 'tx-1', purchaseToken: SECRET, environment: 'production' }))
      .toEqual({ ok: false, code: 'iap_verifier_unconfigured' });
    expect(await defaultStoreReceiptVerifier({ platform: 'ios', productId: 'twings.credits.1000', transactionId: 'tx-1', purchaseToken: `wrong-${SECRET}`, environment: 'sandbox' }))
      .toEqual({ ok: false, code: 'iap_verifier_unconfigured' });
  });

  it('verifies an iOS signed transaction against the pinned Apple root: a well-formed forgery credits nothing', async () => {
    const chain = makeAppleTestChain();
    const member = viewerOf('free');
    const forged = signAppleJws(chain, appleTransactionPayload({ type: 'Consumable', productId: 'twings.credits.1000', transactionId: 'tx-1', appAccountToken: member.userId, expiresDate: undefined }));
    const input = { platform: 'ios' as const, productId: 'twings.credits.1000', transactionId: 'tx-1', signedPayload: forged, environment: 'production' as const, userId: member.userId! };
    expect(await defaultStoreReceiptVerifier(input)).toEqual({ ok: false, code: 'invalid_receipt' });
    // A signed payload is never bypassed by also sending the development secret.
    vi.stubEnv('STORE_IAP_SANDBOX_SECRET', SECRET);
    expect(await defaultStoreReceiptVerifier({ ...input, purchaseToken: SECRET, environment: 'sandbox' })).toEqual({ ok: false, code: 'invalid_receipt' });
    // …nor accepted without knowing who is signed in.
    expect(await defaultStoreReceiptVerifier({ ...input, userId: undefined })).toEqual({ ok: false, code: 'invalid_receipt' });
    const wallet = { query: vi.fn(), transaction: vi.fn() };
    mocks.sql.mockResolvedValue(wallet);
    mocks.viewer.mockResolvedValue(member);
    const response = await buy({ signedPayload: forged });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, code: 'invalid_receipt' });
    expect(wallet.transaction).not.toHaveBeenCalled();
  });

  it('still answers only a store shell', async () => {
    const response = await verifyGET(get('/api/mobile/iap/verify', SAFARI));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ ok: false, code: 'native_store_only' });
  });
});

describe('the in-app subscription routes', () => {
  it('answer the iOS shell only: a browser, a PWA and the Android shell get 403 native_store_only', async () => {
    for (const userAgent of [SAFARI, ANDROID]) {
      const paywall = await paywallGET(get('/api/mobile/iap/subscriptions', userAgent));
      expect(paywall.status).toBe(403);
      expect(await paywall.json()).toEqual({ ok: false, code: 'native_store_only' });
      privateHeaders(paywall);
      const sync = await syncPOST(post('/api/mobile/iap/subscriptions/sync', userAgent, { body: { signedTransactions: ['x.y.z'] } }));
      expect(sync.status).toBe(403);
      expect(await sync.json()).toEqual({ ok: false, code: 'native_store_only' });
      privateHeaders(sync);
    }
    expect(mocks.viewer).not.toHaveBeenCalled();
  });

  it('need a same-origin request, a signed-in member and the sale switch (or a QA viewer), in that order', async () => {
    const crossSite = await syncPOST(post('/api/mobile/iap/subscriptions/sync', IOS, { origin: 'https://elsewhere.example', body: { signedTransactions: ['x.y.z'] } }));
    expect(crossSite.status).toBe(403);
    expect(await crossSite.json()).toEqual({ ok: false, code: 'forbidden' });
    expect((await paywallGET(get('/api/mobile/iap/subscriptions', IOS, { 'sec-fetch-site': 'cross-site' }))).status).toBe(403);
    expect(mocks.viewer).not.toHaveBeenCalled();

    mocks.viewer.mockResolvedValue(ANON_VIEWER);
    expect((await paywallGET(get('/api/mobile/iap/subscriptions', IOS))).status).toBe(401);
    expect((await syncPOST(post('/api/mobile/iap/subscriptions/sync', IOS, { body: { signedTransactions: ['x.y.z'] } }))).status).toBe(401);

    mocks.viewer.mockResolvedValue(viewerOf('free'));
    for (const response of [await paywallGET(get('/api/mobile/iap/subscriptions', IOS)), await syncPOST(post('/api/mobile/iap/subscriptions/sync', IOS, { body: { signedTransactions: ['x.y.z'] } }))]) {
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ ok: false, code: 'not_open' });
      privateHeaders(response);
    }
    expect(mocks.sql).not.toHaveBeenCalled();

    // On sale, but this deployment's ledger is not ready (no database, or before the migration): closed.
    vi.stubEnv('APPLE_IAP_SUBSCRIPTIONS', 'on');
    expect((await paywallGET(get('/api/mobile/iap/subscriptions', IOS))).status).toBe(503);
    mocks.sql.mockResolvedValue({ query: vi.fn(), transaction: vi.fn() });
    mocks.schemaReady.mockResolvedValue(false);
    const notReady = await syncPOST(post('/api/mobile/iap/subscriptions/sync', IOS, { body: { signedTransactions: ['x.y.z'] } }));
    expect(notReady.status).toBe(503);
    expect(await notReady.json()).toEqual({ ok: false, code: 'unavailable' });
  });

  it('refuse a malformed or unverifiable sync before any write', async () => {
    vi.stubEnv('APPLE_IAP_SUBSCRIPTIONS', 'on');
    const ledger = { query: vi.fn(), transaction: vi.fn() };
    mocks.sql.mockResolvedValue(ledger);
    const sync = (body: unknown) => syncPOST(post('/api/mobile/iap/subscriptions/sync', IOS, { body }));
    for (const body of [{}, { signedTransactions: 'x.y.z' }, { signedTransactions: [] }, { signedTransactions: Array.from({ length: 11 }, () => 'x.y.z') }, []]) {
      const response = await sync(body);
      expect(response.status, JSON.stringify(body).slice(0, 40)).toBe(400);
      expect(await response.json()).toEqual({ ok: false, code: 'bad_request' });
    }
    const chain = makeAppleTestChain();
    const forged = await sync({ signedTransactions: [signAppleJws(chain, appleTransactionPayload({ appAccountToken: viewerOf('free').userId }))] });
    expect(forged.status).toBe(400);
    expect(await forged.json()).toEqual({ ok: false, code: 'invalid_receipt' });
    privateHeaders(forged);
    expect(ledger.transaction).not.toHaveBeenCalled();
    expect(ledger.query).not.toHaveBeenCalled();
  });
});

describe('the store notification endpoint', () => {
  const send = (body: BodyInit, headers: Record<string, string> = {}) => noticePOST(new Request(`${ORIGIN}/api/mobile/iap/apple/notifications`, { method: 'POST', body, headers }));

  it('needs no session and no origin: the signature is the authentication, and a bad one is 400', async () => {
    const ledger = { query: vi.fn(), transaction: vi.fn() };
    mocks.sql.mockResolvedValue(ledger);
    const chain = makeAppleTestChain();
    const forged = signAppleJws(chain, { notificationType: 'SUBSCRIBED', notificationUUID: 'forged', signedDate: Date.now() - 1000,
      data: { bundleId: 'app.twings.client', environment: 'Production', signedTransactionInfo: signAppleJws(chain, appleTransactionPayload()) } });
    for (const body of [JSON.stringify({ signedPayload: forged }), JSON.stringify({ signedPayload: 'not.a.jws' }), JSON.stringify({ signedPayload: 7 }), JSON.stringify({}), JSON.stringify([forged]), 'not json']) {
      const response = await send(body);
      expect(response.status, body.slice(0, 30)).toBe(400);
      expect(await response.json()).toEqual({ ok: false, code: 'invalid_receipt' });
      privateHeaders(response);
    }
    expect(mocks.viewer).not.toHaveBeenCalled();
    expect(ledger.transaction).not.toHaveBeenCalled();
    expect(ledger.query).not.toHaveBeenCalled();
  });

  it('caps the body at 64 KB, by the bytes actually sent', async () => {
    const tooLarge = await send(JSON.stringify({ signedPayload: 'a'.repeat(64 * 1024) }));
    expect(tooLarge.status).toBe(413);
    privateHeaders(tooLarge);
    // A Content-Length that understates the body does not get it read.
    const understated = await send(JSON.stringify({ signedPayload: 'a'.repeat(70 * 1024) }), { 'content-length': '10' });
    expect(understated.status).toBe(413);
    expect(mocks.sql).not.toHaveBeenCalled();
  });

  it('answers 503 while the ledger is not ready or cannot be read, so the store sends it again', async () => {
    mocks.sql.mockResolvedValue(null);
    expect((await send(JSON.stringify({ signedPayload: 'a.b.c' }))).status).toBe(503);
    mocks.sql.mockResolvedValue({ query: vi.fn(), transaction: vi.fn() });
    mocks.schemaReady.mockResolvedValue(false);
    expect((await send(JSON.stringify({ signedPayload: 'a.b.c' }))).status).toBe(503);
    mocks.schemaReady.mockRejectedValue(new Error('timeout exceeded when trying to connect'));
    const failed = await send(JSON.stringify({ signedPayload: 'a.b.c' }));
    expect(failed.status).toBe(503);
    // Nothing about the failure leaves the server.
    expect(await failed.text()).toBe('{"ok":false,"code":"unavailable"}');
    privateHeaders(failed);
  });
});
