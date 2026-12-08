/**
 * TWINGS Native Store Bridge & Domain Association Contract
 * (docs/PLATFORM-2.0.md §5.1–§5.3 — PWA + iOS App Store + Google Play Store).
 *
 * Why this module exists:
 * 1. Both Apple App Store (Universal Links / Associated Domains) and Google Play Store
 *    (Trusted Web Activity / Android App Links) verify domain ownership via `/.well-known/*`
 *    JSON endpoints before allowing the native app shell to open `https://twings.app`
 *    without a browser address bar.
 * 2. Apple Guideline 3.1.1 and Google Play Payments policy forbid raw web PG checkout
 *    inside a store-distributed WebView for digital goods unless In-App Purchase (15–30%)
 *    or Korea alternative billing (26%) is used. So a store binary never reaches the web card
 *    checkout (`storeCheckoutPolicy`, `tossCheckoutBlocked`):
 *      · iOS (`store-iap`): monthly plans are sold as App Store auto-renewable subscriptions at their
 *        own store prices (lib/creator-subscriptions/plans.ts `appStoreAmountKrw`).
 *      · Android (`companion`): no purchase in the app yet — format discovery, native camera selfie
 *        capture, completion push notifications, render gallery/download/share, creator campaigns.
 *
 * This module is imported by the edge middleware: no Node API, no server-only import.
 */

export const DEFAULT_APP_BUNDLE_ID = 'app.twings.client';
export const DEFAULT_ANDROID_PACKAGE = 'app.twings.client';
export const DEFAULT_APPLE_TEAM_ID = 'TEAMID0000';

/** Default placeholder fingerprint when `ANDROID_SHA256_CERT_FINGERPRINTS` is not set yet. */
export const PLACEHOLDER_SHA256_FINGERPRINT =
  '00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00';

const SHA256_PATTERN = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;

export type StorePlatform = 'ios-store' | 'android-store' | 'pwa-standalone' | 'web';

export interface AndroidAssetLinkStatement {
  relation: string[];
  target: {
    namespace: 'android_app';
    package_name: string;
    sha256_cert_fingerprints: string[];
  };
}

export interface AppleAppSiteAssociation {
  applinks: {
    details: Array<{
      appIDs: string[];
      components: Array<{
        '/': string;
        exclude?: boolean;
        comment?: string;
      }>;
    }>;
  };
  webcredentials: {
    apps: string[];
  };
}

export function parseAndroidFingerprints(raw: string | undefined): string[] {
  if (!raw) return [PLACEHOLDER_SHA256_FINGERPRINT];
  const parsed = raw
    .split(',')
    .map((item) => item.trim().toUpperCase())
    .filter((item) => SHA256_PATTERN.test(item));
  return parsed.length > 0 ? parsed : [PLACEHOLDER_SHA256_FINGERPRINT];
}

export function buildAndroidAssetLinks(
  env: Record<string, string | undefined> = process.env,
): AndroidAssetLinkStatement[] {
  const packageName = env.ANDROID_PACKAGE_NAME?.trim() || DEFAULT_ANDROID_PACKAGE;
  const fingerprints = parseAndroidFingerprints(env.ANDROID_SHA256_CERT_FINGERPRINTS);
  return [
    {
      relation: [
        'delegate_permission/common.handle_all_urls',
        'delegate_permission/common.get_login_creds',
      ],
      target: {
        namespace: 'android_app',
        package_name: packageName,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ];
}

export function buildAppleAppSiteAssociation(
  env: Record<string, string | undefined> = process.env,
): AppleAppSiteAssociation {
  const teamId = env.APPLE_TEAM_ID?.trim() || DEFAULT_APPLE_TEAM_ID;
  const bundleId = env.IOS_BUNDLE_ID?.trim() || DEFAULT_APP_BUNDLE_ID;
  const appId = `${teamId}.${bundleId}`;
  return {
    applinks: {
      details: [
        {
          appIDs: [appId],
          components: [
            { '/': '/admin/*', exclude: true, comment: 'Admin console stays in browser' },
            { '/': '/brand/*', exclude: true, comment: 'Brand workspace stays on brand.twings.app' },
            { '/': '/api/*', exclude: true, comment: 'API endpoints' },
            { '/': '/ko/*', comment: 'Korean consumer catalogue & templates' },
            { '/': '/en/*', comment: 'English consumer catalogue & templates' },
            { '/': '/renders/*', comment: 'Owner render status & finished works' },
            { '/': '/renders', comment: 'Owner render gallery' },
            { '/': '/account', comment: 'Account & selfie library' },
            { '/': '/identity/*', comment: 'Selfie & social verification' },
            { '/': '/campaigns/*', comment: 'Creator campaign participation' },
            { '/': '/r/*', comment: 'Shared render links' },
            { '/': '/auth/callback', comment: 'OAuth callback' },
          ],
        },
      ],
    },
    webcredentials: {
      apps: [appId],
    },
  };
}

/**
 * Detects whether the current viewer is inside the iOS App Store wrapper, Google Play TWA/Capacitor
 * wrapper, installed PWA standalone shell, or regular browser tab.
 */
export function detectStorePlatform(input: {
  userAgent?: string | null;
  standalone?: boolean;
  clientHeader?: string | null;
}): StorePlatform {
  const header = (input.clientHeader ?? '').toLowerCase();
  if (header === 'ios-store') return 'ios-store';
  if (header === 'android-store') return 'android-store';

  const ua = input.userAgent ?? '';
  if (/TwingsIOS\//i.test(ua) || /TwingsApp\/[^\s]*\s*\(iOS\)/i.test(ua)) return 'ios-store';
  if (/TwingsAndroid\//i.test(ua) || /TwingsApp\/[^\s]*\s*\(Android\)/i.test(ua)) return 'android-store';
  if (input.standalone) return 'pwa-standalone';
  return 'web';
}

export function isNativeStoreApp(
  platform: StorePlatform,
): platform is 'ios-store' | 'android-store' {
  return platform === 'ios-store' || platform === 'android-store';
}

export function detectStorePlatformFromRequest(
  request: Pick<Request, 'headers'>,
): StorePlatform {
  return detectStorePlatform({
    userAgent: request.headers.get('user-agent'),
    clientHeader: request.headers.get('x-twings-client'),
  });
}

export interface StoreCheckoutPolicy {
  platform: StorePlatform;
  /** Whether direct Toss Payments web widget checkout is allowed in this surface. */
  allowWebPgCheckout: boolean;
  /**
   * `direct`: standard web / installed PWA card checkout.
   * `store-iap`: the iOS store binary — plans are bought through the store's own subscription sheet.
   * `companion`: the Android store binary — nothing is sold in the app; selfies, push notifications,
   * finished renders and creator campaigns only.
   */
  mode: 'direct' | 'companion' | 'store-iap';
}

export function storeCheckoutPolicy(platform: StorePlatform): StoreCheckoutPolicy {
  if (platform === 'ios-store') return { platform, allowWebPgCheckout: false, mode: 'store-iap' };
  if (platform === 'android-store') return { platform, allowWebPgCheckout: false, mode: 'companion' };
  return {
    platform,
    allowWebPgCheckout: true,
    mode: 'direct',
  };
}

/** The refusal a store binary gets from every web card checkout request. */
export const STORE_CHECKOUT_UNAVAILABLE = 'store_checkout_unavailable';

const TOSS_CHECKOUT_PATHS: readonly RegExp[] = [
  /^\/api\/creator-subscriptions\/?$/,
  /^\/api\/creator-subscriptions\/confirm\/?$/,
  /^\/api\/creator-subscriptions\/[^/]+\/upgrade\/?$/,
  /^\/api\/billing\/toss\/credit-packs(?:\/.*)?$/,
  /^\/api\/billing\/toss\/orders(?:\/.*)?$/,
  /^\/api\/billing\/toss\/confirm\/?$/,
  /^\/api\/billing\/checkout\/?$/,
];

/**
 * Whether this request starts or completes a web card payment: enrolling in a plan, registering the card,
 * upgrading, and the single-order checkout. Reads (GET/HEAD) are never blocked here, and neither is stopping
 * a renewal or asking for a refund — a member can always do those from the app. Pure and edge-safe.
 */
export function tossCheckoutBlocked(pathname: string, method: string): boolean {
  const verb = method.toUpperCase();
  if (verb === 'GET' || verb === 'HEAD' || verb === 'OPTIONS') return false;
  return TOSS_CHECKOUT_PATHS.some((pattern) => pattern.test(pathname));
}

/** A route handler's own copy of the middleware gate: is this caller a store binary that may not pay by card? */
export function storeCheckoutRefused(request: Pick<Request, 'headers'>): boolean {
  return !storeCheckoutPolicy(detectStorePlatformFromRequest(request)).allowWebPgCheckout;
}
