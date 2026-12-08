import { X509Certificate } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { APPLE_ROOT_CA_G3_PEM, APPLE_ROOT_CA_G3_SHA256 } from '@/lib/mobile/iap/apple-root-ca-g3';
import {
  APPLE_JWS_MAX_BYTES, APPLE_NOTIFICATION_MAX_BYTES, assertConsumableTransaction, assertSubscriptionTransaction, expectedAppleBundleId, verifyAppleJws,
} from '@/lib/mobile/iap/apple-jws';
import { APPLE_SUBSCRIPTION_PRODUCTS, isHigherAppleTier, planForAppleProduct } from '@/lib/mobile/iap/subscription-catalog';
import { SUBSCRIPTION_PLANS } from '@/lib/creator-subscriptions/plans';
import { appleTransactionPayload, makeAppleTestChain, signAppleJws } from '@/tests/helpers/apple-chain';

/**
 * The App Store's signature is the only thing that makes a purchase a purchase. These tests drive the real
 * verifier against a P-256 chain generated here (its root fingerprint is handed in), and pin the one thing a
 * generated chain cannot show: that production trusts Apple Root CA - G3 and nothing else.
 */
const INVALID = { ok: false, code: 'invalid_receipt' };
const now = new Date('2028-03-01T00:10:00Z');
const userId = '11111111-1111-4111-8111-111111111111';

describe('the pinned Apple root', () => {
  it('is Apple Root CA - G3, and the fingerprint constant is the fingerprint of the PEM in the repository', () => {
    const root = new X509Certificate(APPLE_ROOT_CA_G3_PEM);
    expect(root.fingerprint256).toBe(APPLE_ROOT_CA_G3_SHA256);
    expect(APPLE_ROOT_CA_G3_SHA256).toBe('63:34:3A:BF:B8:9A:6A:03:EB:B5:7E:9B:3F:5F:A7:BE:7C:4F:5C:75:6F:30:17:B3:A8:C4:88:C3:65:3E:91:79');
    expect(root.subject).toContain('CN=Apple Root CA - G3');
    expect(root.issuer).toBe(root.subject);
    expect(root.ca).toBe(true);
    expect(root.verify(root.publicKey)).toBe(true);
    expect(new Date(root.validTo).getUTCFullYear()).toBe(2039);
  });

  it('is the default trust anchor: a perfectly formed chain under any other root is refused', () => {
    const chain = makeAppleTestChain();
    const jws = signAppleJws(chain, appleTransactionPayload());
    expect(verifyAppleJws(jws, { now, rootFingerprint256: chain.rootFingerprint256 })).toMatchObject({ ok: true });
    // No trust anchor handed in = production's: Apple's root, which this chain does not end in.
    expect(verifyAppleJws(jws, { now })).toEqual(INVALID);
    expect(verifyAppleJws(jws, { now, rootFingerprint256: makeAppleTestChain().rootFingerprint256 })).toEqual(INVALID);
  });
});

describe('verifyAppleJws', () => {
  const chain = makeAppleTestChain();
  const trust = { now, rootFingerprint256: chain.rootFingerprint256 };

  it('accepts a payload signed by the leaf of a marked three-certificate P-256 chain, and returns what was signed', () => {
    const payload = appleTransactionPayload({ appAccountToken: userId });
    const verified = verifyAppleJws(signAppleJws(chain, payload), trust);
    expect(verified).toEqual({ ok: true, payload, signedAt: new Date(payload.signedDate as number) });
  });

  it('refuses a signature or a payload changed by one byte', () => {
    const jws = signAppleJws(chain, appleTransactionPayload());
    const [header, payload, signature] = jws.split('.') as [string, string, string];
    const flipped = (part: string, at: number) => {
      const bytes = Buffer.from(part, 'base64url'); bytes[at] = bytes[at]! ^ 0x01; return bytes.toString('base64url');
    };
    expect(verifyAppleJws(`${header}.${payload}.${flipped(signature, 10)}`, trust)).toEqual(INVALID);
    expect(verifyAppleJws(`${header}.${flipped(payload, 20)}.${signature}`, trust)).toEqual(INVALID);
    // A different, validly encoded payload under the old signature: a plan the buyer did not pay for.
    const other = Buffer.from(JSON.stringify(appleTransactionPayload({ productId: 'app.twings.sub.ultra.monthly' }))).toString('base64url');
    expect(verifyAppleJws(`${header}.${other}.${signature}`, trust)).toEqual(INVALID);
    expect(verifyAppleJws(jws, trust)).toMatchObject({ ok: true });
  });

  it('refuses any algorithm but ES256, and any chain that is not exactly three certificates', () => {
    const payload = appleTransactionPayload();
    for (const alg of ['none', 'HS256', 'RS256', 'ES384', 'es256']) expect(verifyAppleJws(signAppleJws(chain, payload, { header: { alg } }), trust), alg).toEqual(INVALID);
    expect(verifyAppleJws(signAppleJws(chain, payload, { header: { x5c: chain.x5c.slice(0, 2) } }), trust)).toEqual(INVALID);
    expect(verifyAppleJws(signAppleJws(chain, payload, { header: { x5c: [...chain.x5c, chain.x5c[2]] } }), trust)).toEqual(INVALID);
    expect(verifyAppleJws(signAppleJws(chain, payload, { header: { x5c: [] } }), trust)).toEqual(INVALID);
    expect(verifyAppleJws(signAppleJws(chain, payload, { header: { x5c: 'not-an-array' } }), trust)).toEqual(INVALID);
    expect(verifyAppleJws(signAppleJws(chain, payload, { header: { x5c: [chain.x5c[0], 'not base64!', chain.x5c[2]] } }), trust)).toEqual(INVALID);
    // The same three certificates in another order: the leaf is not where a leaf must be.
    expect(verifyAppleJws(signAppleJws(chain, payload, { header: { x5c: [chain.x5c[1], chain.x5c[0], chain.x5c[2]] } }), trust)).toEqual(INVALID);
  });

  it('refuses a chain without Apple’s markers, with a non-CA intermediate, or with a leaf the intermediate did not sign', () => {
    const payload = appleTransactionPayload();
    for (const [label, broken] of [
      ['no leaf marker', makeAppleTestChain({ leafMarker: false })],
      ['no intermediate marker', makeAppleTestChain({ intermediateMarker: false })],
      ['intermediate is not a CA', makeAppleTestChain({ intermediateCa: false })],
      ['leaf signed by another key', makeAppleTestChain({ forgedLeaf: true })],
      ['leaf key on another curve', makeAppleTestChain({ leafCurve: 'secp384r1' })],
    ] as const) {
      expect(verifyAppleJws(signAppleJws(broken, payload), { now, rootFingerprint256: broken.rootFingerprint256 }), label).toEqual(INVALID);
    }
    // A leaf from one chain presented under another chain's intermediate and root.
    const other = makeAppleTestChain();
    const mixed = { ...other, x5c: [chain.x5c[0], other.x5c[1], other.x5c[2]] as [string, string, string], leafKey: chain.leafKey };
    expect(verifyAppleJws(signAppleJws(mixed, payload), { now, rootFingerprint256: other.rootFingerprint256 })).toEqual(INVALID);
    // The right chain, signed by a key that is not the leaf's.
    expect(verifyAppleJws(signAppleJws(chain, payload, { signer: other.leafKey }), trust)).toEqual(INVALID);
  });

  it('refuses a DER-encoded signature: the store signs raw 64-byte r‖s', () => {
    const der = signAppleJws(chain, appleTransactionPayload(), { dsaEncoding: 'der' });
    expect(Buffer.from(der.split('.')[2]!, 'base64url').length).not.toBe(64);
    expect(verifyAppleJws(der, trust)).toEqual(INVALID);
  });

  it('refuses a signing date in the future (beyond five minutes of skew) or outside any certificate’s validity', () => {
    const at = (signedDate: number) => verifyAppleJws(signAppleJws(chain, appleTransactionPayload({ signedDate })), trust);
    expect(at(now.getTime() + 4 * 60_000)).toMatchObject({ ok: true });
    expect(at(now.getTime() + 6 * 60_000)).toEqual(INVALID);
    expect(verifyAppleJws(signAppleJws(chain, { ...appleTransactionPayload(), signedDate: 'yesterday' }), trust)).toEqual(INVALID);
    const { signedDate: _omitted, ...unsigned } = appleTransactionPayload();
    expect(verifyAppleJws(signAppleJws(chain, unsigned), trust)).toEqual(INVALID);
    // Certificates that expired before the payload was signed.
    const expired = makeAppleTestChain({ notBefore: new Date('2020-01-01T00:00:00Z'), notAfter: new Date('2027-01-01T00:00:00Z') });
    expect(verifyAppleJws(signAppleJws(expired, appleTransactionPayload()), { now, rootFingerprint256: expired.rootFingerprint256 })).toEqual(INVALID);
    // …and ones not valid yet when it was signed.
    const early = makeAppleTestChain({ notBefore: new Date('2029-01-01T00:00:00Z') });
    expect(verifyAppleJws(signAppleJws(early, appleTransactionPayload()), { now, rootFingerprint256: early.rootFingerprint256 })).toEqual(INVALID);
    // A payload signed while they were valid still verifies after they have expired: the signing date is what is checked.
    expect(verifyAppleJws(signAppleJws(expired, appleTransactionPayload({ signedDate: Date.parse('2026-06-01T00:00:00Z') })), { now, rootFingerprint256: expired.rootFingerprint256 })).toMatchObject({ ok: true });
  });

  it('refuses anything that is not three base64url parts within the size cap, without throwing', () => {
    for (const bad of [undefined, null, 42, {}, '', 'a.b', 'a.b.c.d', '..', 'a..c', 'a.b.c', 'héader.payload.sig', `${'a'.repeat(10)}.${'b'.repeat(10)}.`]) {
      expect(verifyAppleJws(bad as unknown, trust), String(bad)).toEqual(INVALID);
    }
    const large = signAppleJws(chain, appleTransactionPayload({ padding: 'x'.repeat(APPLE_JWS_MAX_BYTES) }));
    expect(Buffer.byteLength(large)).toBeGreaterThan(APPLE_JWS_MAX_BYTES);
    expect(verifyAppleJws(large, trust)).toEqual(INVALID);
    // A notification envelope may be larger, up to its own cap.
    expect(verifyAppleJws(large, { ...trust, maxBytes: APPLE_NOTIFICATION_MAX_BYTES })).toMatchObject({ ok: true });
    const huge = signAppleJws(chain, appleTransactionPayload({ padding: 'x'.repeat(APPLE_NOTIFICATION_MAX_BYTES) }));
    expect(verifyAppleJws(huge, { ...trust, maxBytes: APPLE_NOTIFICATION_MAX_BYTES })).toEqual(INVALID);
  });
});

describe('what a verified payload must be to count as one of our purchases', () => {
  const payload = (overrides: Record<string, unknown> = {}) => appleTransactionPayload({ appAccountToken: userId, ...overrides });

  it('reads a monthly-plan transaction for our app, bought for one member', () => {
    expect(assertSubscriptionTransaction(payload())).toMatchObject({
      transactionId: '2000000000000001', originalTransactionId: '2000000000000001', planId: 'creator', environment: 'Production',
      appAccountToken: userId, priceMilli: 29_000_000, currency: 'KRW', storefront: 'KOR', revocationDate: null,
    });
    expect(assertSubscriptionTransaction(payload({ productId: 'app.twings.sub.starter.monthly', environment: 'Sandbox' }))).toMatchObject({ planId: 'starter', environment: 'Sandbox' });
    expect(expectedAppleBundleId({})).toBe('app.twings.client');
    expect(expectedAppleBundleId({ IOS_BUNDLE_ID: ' com.example.app ' })).toBe('com.example.app');
    expect(assertSubscriptionTransaction(payload({ bundleId: 'com.example.app' }), { bundleId: 'com.example.app' })).not.toBeNull();
  });

  it.each([
    ['another app', { bundleId: 'com.someone.else' }],
    ['a consumable', { type: 'Consumable' }],
    ['a product that is not a plan', { productId: 'twings.credits.1000' }],
    ['an unknown environment', { environment: 'Xcode' }],
    ['a family-shared purchase', { inAppOwnershipType: 'FAMILY_SHARED' }],
    ['a revoked purchase', { revocationDate: Date.parse('2028-03-02T00:00:00Z') }],
    ['no expiry', { expiresDate: undefined }],
    ['an expiry before the purchase', { expiresDate: Date.parse('2028-02-01T00:00:00Z') }],
    ['no account token', { appAccountToken: undefined }],
    ['an uppercase account token', { appAccountToken: userId.toUpperCase().replace(/1/g, 'A') }],
    ['an account token that is not a UUID', { appAccountToken: 'member-1' }],
    ['a transaction id with a space', { transactionId: '2000 0001' }],
    ['a transaction id over 160 characters', { transactionId: '9'.repeat(161) }],
    ['no original transaction id', { originalTransactionId: '' }],
    ['a purchase date that is not a number', { purchaseDate: '2028-03-01' }],
  ])('refuses %s', (_label, overrides) => {
    expect(assertSubscriptionTransaction(payload(overrides))).toBeNull();
  });

  it('lets a server notification describe a revoked purchase, or one that names no member — and nothing else', () => {
    const revoked = payload({ revocationDate: Date.parse('2028-03-02T00:00:00Z'), appAccountToken: undefined });
    expect(assertSubscriptionTransaction(revoked)).toBeNull();
    expect(assertSubscriptionTransaction(revoked, { allowRevoked: true, requireAccountToken: false })).toMatchObject({ appAccountToken: null, planId: 'creator' });
    expect(assertSubscriptionTransaction(payload({ type: 'Consumable' }), { allowRevoked: true, requireAccountToken: false })).toBeNull();
    expect(assertSubscriptionTransaction(payload({ bundleId: 'com.someone.else' }), { allowRevoked: true, requireAccountToken: false })).toBeNull();
  });

  it('accepts a consumable only as the exact purchase the app named, for the member signed in', () => {
    const consumable = payload({ type: 'Consumable', productId: 'twings.credits.3000', transactionId: 'tx-300', expiresDate: undefined });
    const expected = { productId: 'twings.credits.3000', transactionId: 'tx-300', appAccountToken: userId };
    expect(assertConsumableTransaction(consumable, expected)).toMatchObject({ transactionId: 'tx-300', productId: 'twings.credits.3000' });
    expect(assertConsumableTransaction(consumable, { ...expected, productId: 'twings.credits.10000' })).toBeNull();
    expect(assertConsumableTransaction(consumable, { ...expected, transactionId: 'tx-301' })).toBeNull();
    expect(assertConsumableTransaction(consumable, { ...expected, appAccountToken: '22222222-2222-4222-8222-222222222222' })).toBeNull();
    expect(assertConsumableTransaction(payload({ productId: 'twings.credits.3000', transactionId: 'tx-300' }), expected)).toBeNull();
    expect(assertConsumableTransaction({ ...consumable, revocationDate: Date.parse('2028-03-02T00:00:00Z') }, expected)).toBeNull();
    expect(assertConsumableTransaction({ ...consumable, appAccountToken: undefined }, expected)).toBeNull();
  });
});

describe('the store products of the four plans', () => {
  it('derives one product per plan from the plan table, ranked ultra = 1 down to starter = 4', () => {
    expect(APPLE_SUBSCRIPTION_PRODUCTS.map(product => [product.planId, product.productId, product.level])).toEqual([
      ['starter', 'app.twings.sub.starter.monthly', 4],
      ['creator', 'app.twings.sub.creator.monthly', 3],
      ['pro', 'app.twings.sub.pro.monthly', 2],
      ['ultra', 'app.twings.sub.ultra.monthly', 1],
    ]);
    for (const product of APPLE_SUBSCRIPTION_PRODUCTS) {
      const plan = SUBSCRIPTION_PLANS[product.planId];
      expect(product).toMatchObject({ productId: plan.appStoreProductId, monthlyCredits: plan.monthlyUnits, allowsVideo: plan.allowsVideo, fallbackPriceKrw: plan.appStoreAmountKrw });
      expect(planForAppleProduct(product.productId)).toBe(product.planId);
    }
    expect(APPLE_SUBSCRIPTION_PRODUCTS.filter(product => !product.allowsVideo).map(product => product.planId)).toEqual(['starter']);
    for (const unknown of ['app.twings.sub.creator.yearly', 'twings.credits.1000', '', null, 7]) expect(planForAppleProduct(unknown)).toBeNull();
  });

  it('knows which move is an upgrade', () => {
    expect(isHigherAppleTier('creator', 'starter')).toBe(true);
    expect(isHigherAppleTier('ultra', 'pro')).toBe(true);
    expect(isHigherAppleTier('starter', 'creator')).toBe(false);
    expect(isHigherAppleTier('pro', 'pro')).toBe(false);
  });
});
