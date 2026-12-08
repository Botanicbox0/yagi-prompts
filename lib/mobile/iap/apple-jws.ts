import { X509Certificate, verify as verifySignature } from 'node:crypto';
import type { SubscriptionPlanId } from '@/lib/creator-subscriptions/types';
import { DEFAULT_APP_BUNDLE_ID } from '@/lib/mobile/store-bridge';
import { APPLE_ROOT_CA_G3_SHA256 } from './apple-root-ca-g3';
import { planForAppleProduct } from './subscription-catalog';

/**
 * Verification of an App Store signed payload (JWS, ES256, certificate chain in `x5c`), with `node:crypto`
 * only. A payload is trusted only after ALL of these hold:
 *
 *   1. three base64url parts, within the size cap (16 KB for a transaction, 64 KB for a notification);
 *   2. header `alg` is ES256 and `x5c` is exactly three certificates;
 *   3. the third certificate IS Apple Root CA - G3 (SHA-256 fingerprint pinned in this repository);
 *   4. root signs itself, root issued and signed the intermediate, the intermediate issued and signed the leaf;
 *   5. the leaf carries Apple's App Store receipt-signing marker (1.2.840.113635.100.6.11.1) and the
 *      intermediate carries the WWDR marker (1.2.840.113635.100.6.2.1);
 *   6. the leaf key is EC P-256 and its 64-byte (r‖s) signature covers `header.payload`;
 *   7. `signedDate` is not in the future (5 minutes of clock skew) and inside every certificate's validity.
 *
 * Every failure is the same answer (`invalid_receipt`): the caller learns nothing about which check failed.
 * Not done here: OCSP/CRL revocation of the leaf or intermediate (no network call is made).
 */
export const APPLE_JWS_MAX_BYTES = 16 * 1024;
export const APPLE_NOTIFICATION_MAX_BYTES = 64 * 1024;
const FUTURE_SKEW_MS = 5 * 60_000;
const MAX_CERTIFICATE_BASE64 = 8 * 1024;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
// DER of the two marker OIDs as they appear inside a certificate's extension list.
const LEAF_MARKER = Buffer.from('060a2a864886f76364060b01', 'hex');
const INTERMEDIATE_MARKER = Buffer.from('060a2a864886f763640602 01'.replace(/\s/g, ''), 'hex');

export type AppleJwsResult =
  | { ok: true; payload: Record<string, unknown>; signedAt: Date }
  | { ok: false; code: 'invalid_receipt' };

export interface AppleJwsOptions {
  now?: Date;
  /** 16 KB unless the caller is verifying a notification envelope (64 KB). */
  maxBytes?: number;
  /**
   * The trust anchor's fingerprint. Production code never sets this: it exists so tests can verify the same
   * code path against a chain they generate, and no request value ever reaches it.
   */
  rootFingerprint256?: string;
}

const INVALID: AppleJwsResult = { ok: false, code: 'invalid_receipt' };
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const parseJson = (part: string): unknown => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

export function verifyAppleJws(compact: unknown, options: AppleJwsOptions = {}): AppleJwsResult {
  try {
    if (typeof compact !== 'string' || Buffer.byteLength(compact, 'utf8') > (options.maxBytes ?? APPLE_JWS_MAX_BYTES)) return INVALID;
    const parts = compact.split('.');
    if (parts.length !== 3 || parts.some((part) => !part || !BASE64URL.test(part))) return INVALID;
    const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];

    const header = parseJson(headerPart);
    if (!isRecord(header) || header.alg !== 'ES256' || !Array.isArray(header.x5c) || header.x5c.length !== 3) return INVALID;
    const chain = header.x5c as unknown[];
    if (chain.some((entry) => typeof entry !== 'string' || !entry || entry.length > MAX_CERTIFICATE_BASE64 || !BASE64.test(entry))) return INVALID;
    const [leaf, intermediate, root] = chain.map((entry) => new X509Certificate(Buffer.from(entry as string, 'base64'))) as [X509Certificate, X509Certificate, X509Certificate];

    const pinned = (options.rootFingerprint256 ?? APPLE_ROOT_CA_G3_SHA256).toUpperCase();
    if (root.fingerprint256.toUpperCase() !== pinned) return INVALID;
    if (!root.ca || !intermediate.ca) return INVALID;
    if (!root.verify(root.publicKey)) return INVALID;
    if (!intermediate.checkIssued(root) || !intermediate.verify(root.publicKey)) return INVALID;
    if (!leaf.checkIssued(intermediate) || !leaf.verify(intermediate.publicKey)) return INVALID;
    if (!leaf.raw.includes(LEAF_MARKER) || !intermediate.raw.includes(INTERMEDIATE_MARKER)) return INVALID;

    const key = leaf.publicKey;
    if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') return INVALID;
    const signature = Buffer.from(signaturePart, 'base64url');
    if (signature.length !== 64) return INVALID;
    if (!verifySignature('sha256', Buffer.from(`${headerPart}.${payloadPart}`), { key, dsaEncoding: 'ieee-p1363' }, signature)) return INVALID;

    // Only now is the payload read as Apple's.
    const payload = parseJson(payloadPart);
    if (!isRecord(payload) || typeof payload.signedDate !== 'number' || !Number.isFinite(payload.signedDate)) return INVALID;
    const signedAt = new Date(payload.signedDate);
    const now = options.now ?? new Date();
    if (!Number.isFinite(signedAt.getTime()) || signedAt.getTime() > now.getTime() + FUTURE_SKEW_MS) return INVALID;
    for (const certificate of [leaf, intermediate, root]) {
      const from = new Date(certificate.validFrom).getTime();
      const to = new Date(certificate.validTo).getTime();
      if (!Number.isFinite(from) || !Number.isFinite(to) || signedAt.getTime() < from || signedAt.getTime() > to) return INVALID;
    }
    return { ok: true, payload, signedAt };
  } catch {
    return INVALID;
  }
}

export function expectedAppleBundleId(env: Record<string, string | undefined> = process.env): string {
  return env.IOS_BUNDLE_ID?.trim() || DEFAULT_APP_BUNDLE_ID;
}

/** The fields the ledger reads from a signed transaction. Built only from a payload `verifyAppleJws` accepted. */
export interface AppleTransaction {
  transactionId: string;
  originalTransactionId: string;
  productId: string;
  bundleId: string;
  environment: 'Production' | 'Sandbox';
  type: string;
  purchaseDate: Date;
  expiresDate: Date | null;
  signedDate: Date;
  /** The TWINGS user id the purchase was made for (`appAccountToken`), lowercase UUID, when the store carries it. */
  appAccountToken: string | null;
  revocationDate: Date | null;
  inAppOwnershipType: string | null;
  priceMilli: number | null;
  currency: string | null;
  storefront: string | null;
  transactionReason: string | null;
}
export interface AppleSubscriptionTransaction extends AppleTransaction {
  planId: SubscriptionPlanId;
  expiresDate: Date;
}

const LOWER_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const storeId = (value: unknown): string | null => {
  const text = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  return typeof text === 'string' && text.length > 0 && text.length <= 160 && !/\s/.test(text) ? text : null;
};
const date = (value: unknown): Date | null => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
};
const shortText = (value: unknown, max = 40): string | null => typeof value === 'string' && value.length > 0 && value.length <= max ? value : null;

function readTransaction(payload: Record<string, unknown>): AppleTransaction | null {
  const transactionId = storeId(payload.transactionId);
  const originalTransactionId = storeId(payload.originalTransactionId);
  const productId = shortText(payload.productId, 200);
  const bundleId = shortText(payload.bundleId, 200);
  const purchaseDate = date(payload.purchaseDate);
  const signedDate = date(payload.signedDate);
  const environment = payload.environment;
  if (!transactionId || !originalTransactionId || !productId || !bundleId || !purchaseDate || !signedDate
    || (environment !== 'Production' && environment !== 'Sandbox') || typeof payload.type !== 'string') return null;
  if (payload.appAccountToken !== undefined && payload.appAccountToken !== null
    && (typeof payload.appAccountToken !== 'string' || !LOWER_UUID.test(payload.appAccountToken))) return null;
  if (payload.revocationDate !== undefined && payload.revocationDate !== null && !date(payload.revocationDate)) return null;
  if (payload.expiresDate !== undefined && payload.expiresDate !== null && !date(payload.expiresDate)) return null;
  return {
    transactionId, originalTransactionId, productId, bundleId, environment, type: payload.type, purchaseDate, signedDate,
    expiresDate: date(payload.expiresDate),
    appAccountToken: typeof payload.appAccountToken === 'string' ? payload.appAccountToken : null,
    revocationDate: date(payload.revocationDate),
    inAppOwnershipType: shortText(payload.inAppOwnershipType),
    priceMilli: typeof payload.price === 'number' && Number.isSafeInteger(payload.price) && payload.price >= 0 ? payload.price : null,
    currency: shortText(payload.currency, 8),
    storefront: shortText(payload.storefront, 8),
    transactionReason: shortText(payload.transactionReason),
  };
}

/**
 * A verified payload as one of OUR auto-renewable subscription transactions, or `null`. The strict form
 * (the default) is what a purchase sent by the app must satisfy; a server notification may describe a
 * revoked transaction or one without an account token, so its caller relaxes exactly those two checks.
 */
export function assertSubscriptionTransaction(payload: Record<string, unknown>, options: {
  bundleId?: string; allowRevoked?: boolean; requireAccountToken?: boolean;
} = {}): AppleSubscriptionTransaction | null {
  const transaction = readTransaction(payload);
  if (!transaction) return null;
  if (transaction.bundleId !== (options.bundleId ?? expectedAppleBundleId())) return null;
  if (transaction.type !== 'Auto-Renewable Subscription') return null;
  const planId = planForAppleProduct(transaction.productId);
  if (!planId) return null;
  // Family sharing is off for these products: only the buyer's own purchase counts.
  if (transaction.inAppOwnershipType !== 'PURCHASED') return null;
  if (transaction.revocationDate && !options.allowRevoked) return null;
  if (!transaction.expiresDate || transaction.purchaseDate.getTime() >= transaction.expiresDate.getTime()) return null;
  if (!transaction.appAccountToken && options.requireAccountToken !== false) return null;
  return { ...transaction, planId, expiresDate: transaction.expiresDate };
}

/** A verified payload as the one consumable purchase the app says it made, for this user, or `null`. */
export function assertConsumableTransaction(payload: Record<string, unknown>, expected: {
  bundleId?: string; productId: string; transactionId: string; appAccountToken: string;
}): AppleTransaction | null {
  const transaction = readTransaction(payload);
  if (!transaction) return null;
  if (transaction.bundleId !== (expected.bundleId ?? expectedAppleBundleId())) return null;
  if (transaction.type !== 'Consumable' || transaction.revocationDate) return null;
  if (transaction.productId !== expected.productId || transaction.transactionId !== expected.transactionId) return null;
  if (!transaction.appAccountToken || transaction.appAccountToken !== expected.appAccountToken.toLowerCase()) return null;
  return transaction;
}
