import { generateKeyPairSync, randomBytes, sign, X509Certificate, type KeyObject } from 'node:crypto';

/**
 * A three-certificate P-256 chain shaped like the App Store's (root → intermediate → leaf, with Apple's two
 * marker extensions), built here so the real verifier can be driven end to end without Apple's private keys.
 * The verifier is given THIS chain's root fingerprint in tests; production code pins Apple Root CA - G3.
 *
 * `node:crypto` cannot issue certificates, so the few DER structures an X.509 v3 certificate needs are
 * written out by hand below.
 */
const len = (n: number): Buffer => n < 0x80 ? Buffer.from([n]) : n < 0x100 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 0xff]);
const tlv = (tag: number, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([tag]), len(body.length), body]);
};
const seq = (...parts: Buffer[]) => tlv(0x30, ...parts);
const hex = (value: string) => Buffer.from(value.replace(/\s/g, ''), 'hex');
const integer = (value: Buffer) => tlv(0x02, value[0]! & 0x80 ? Buffer.concat([Buffer.from([0]), value]) : value);
const TRUE = tlv(0x01, Buffer.from([0xff]));
const two = (n: number) => String(n).padStart(2, '0');
// UTCTime: valid for 1950–2049, which covers every date these tests use.
const time = (date: Date) => tlv(0x17, Buffer.from(`${two(date.getUTCFullYear() % 100)}${two(date.getUTCMonth() + 1)}${two(date.getUTCDate())}${two(date.getUTCHours())}${two(date.getUTCMinutes())}${two(date.getUTCSeconds())}Z`));

const ECDSA_SHA256 = seq(hex('06 08 2A 86 48 CE 3D 04 03 02'));
const COMMON_NAME = hex('06 03 55 04 03');
const BASIC_CONSTRAINTS = hex('06 03 55 1D 13');
/** 1.2.840.113635.100.6.11.1 — App Store receipt signing (leaf). */
export const APPLE_LEAF_MARKER = hex('06 0A 2A 86 48 86 F7 63 64 06 0B 01');
/** 1.2.840.113635.100.6.2.1 — Apple Worldwide Developer Relations (intermediate). */
export const APPLE_INTERMEDIATE_MARKER = hex('06 0A 2A 86 48 86 F7 63 64 06 02 01');

const name = (commonName: string) => seq(tlv(0x31, seq(COMMON_NAME, tlv(0x0c, Buffer.from(commonName)))));
const caExtension = seq(BASIC_CONSTRAINTS, TRUE, tlv(0x04, seq(TRUE)));
const markerExtension = (marker: Buffer) => seq(marker, tlv(0x04, tlv(0x05)));

function certificate(input: {
  subject: string; issuer: string; publicKey: KeyObject; signer: KeyObject; notBefore: Date; notAfter: Date; extensions: Buffer[];
}): Buffer {
  const tbs = seq(
    tlv(0xa0, tlv(0x02, Buffer.from([2]))),
    integer(Buffer.concat([Buffer.from([0x01]), randomBytes(7)])),
    ECDSA_SHA256,
    name(input.issuer),
    seq(time(input.notBefore), time(input.notAfter)),
    name(input.subject),
    input.publicKey.export({ type: 'spki', format: 'der' }),
    ...(input.extensions.length ? [tlv(0xa3, seq(...input.extensions))] : []),
  );
  return seq(tbs, ECDSA_SHA256, tlv(0x03, Buffer.from([0]), sign('sha256', tbs, input.signer)));
}

export interface AppleTestChain {
  /** leaf, intermediate, root — base64 DER, the order a JWS header carries them in. */
  x5c: [string, string, string];
  leafKey: KeyObject;
  /** What `verifyAppleJws` is given as the trust anchor for this chain. */
  rootFingerprint256: string;
}

export function makeAppleTestChain(options: {
  notBefore?: Date; notAfter?: Date;
  /** Leave Apple's marker extension off one of the certificates. */
  leafMarker?: boolean; intermediateMarker?: boolean;
  /** The intermediate is not a CA (no basicConstraints). */
  intermediateCa?: boolean;
  /** The leaf is signed by a key that is not the intermediate's. */
  forgedLeaf?: boolean;
  leafCurve?: 'prime256v1' | 'secp384r1';
} = {}): AppleTestChain {
  const notBefore = options.notBefore ?? new Date('2020-01-01T00:00:00Z');
  const notAfter = options.notAfter ?? new Date('2040-01-01T00:00:00Z');
  const pair = (curve: 'prime256v1' | 'secp384r1' = 'prime256v1') => generateKeyPairSync('ec', { namedCurve: curve });
  const root = pair();
  const intermediate = pair();
  const leaf = pair(options.leafCurve);
  const rootDer = certificate({ subject: 'Test Root CA', issuer: 'Test Root CA', publicKey: root.publicKey, signer: root.privateKey, notBefore, notAfter, extensions: [caExtension] });
  const intermediateDer = certificate({
    subject: 'Test Intermediate', issuer: 'Test Root CA', publicKey: intermediate.publicKey, signer: root.privateKey, notBefore, notAfter,
    extensions: [...(options.intermediateCa === false ? [] : [caExtension]), ...(options.intermediateMarker === false ? [] : [markerExtension(APPLE_INTERMEDIATE_MARKER)])],
  });
  const leafDer = certificate({
    subject: 'Test Leaf', issuer: 'Test Intermediate', publicKey: leaf.publicKey, signer: options.forgedLeaf ? pair().privateKey : intermediate.privateKey, notBefore, notAfter,
    extensions: options.leafMarker === false ? [] : [markerExtension(APPLE_LEAF_MARKER)],
  });
  return {
    x5c: [leafDer.toString('base64'), intermediateDer.toString('base64'), rootDer.toString('base64')],
    leafKey: leaf.privateKey,
    rootFingerprint256: new X509Certificate(rootDer).fingerprint256,
  };
}

const b64url = (value: Buffer | string) => Buffer.from(value).toString('base64url');

/** A compact JWS over `payload`, signed by the chain's leaf the way the App Store signs (ES256, raw r‖s). */
export function signAppleJws(chain: AppleTestChain, payload: Record<string, unknown>, overrides: {
  header?: Record<string, unknown>; dsaEncoding?: 'ieee-p1363' | 'der'; signer?: KeyObject;
} = {}): string {
  const header = b64url(JSON.stringify({ alg: 'ES256', x5c: chain.x5c, ...overrides.header }));
  const body = b64url(JSON.stringify(payload));
  const signature = sign('sha256', Buffer.from(`${header}.${body}`), { key: overrides.signer ?? chain.leafKey, dsaEncoding: overrides.dsaEncoding ?? 'ieee-p1363' });
  return `${header}.${body}.${b64url(signature)}`;
}

/** A signed App Store transaction for one of the monthly plans, with sensible defaults a test overrides. */
export function appleTransactionPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const purchaseDate = Date.parse('2028-03-01T00:00:00Z');
  return {
    transactionId: '2000000000000001',
    originalTransactionId: '2000000000000001',
    bundleId: 'app.twings.client',
    productId: 'app.twings.sub.creator.monthly',
    type: 'Auto-Renewable Subscription',
    inAppOwnershipType: 'PURCHASED',
    environment: 'Production',
    purchaseDate,
    expiresDate: purchaseDate + 31 * 86400_000,
    signedDate: purchaseDate + 1000,
    price: 29_000_000,
    currency: 'KRW',
    storefront: 'KOR',
    transactionReason: 'PURCHASE',
    ...overrides,
  };
}
