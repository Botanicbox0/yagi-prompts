import { safeReturnPath } from '@/lib/auth/return-path';
import { BRAND_LANDING_PATH } from '@/lib/brands/workspace/home';
import { DESIGN_SYSTEM_MEDIA_FILES } from '@/lib/design/media-allowlist';
import { isLoomPath } from '@/lib/loom/access';

export type Surface = 'consumer' | 'admin' | 'brand' | 'brands' | 'unknown';
export const SURFACE_HEADER = 'x-twings-surface';
export const REQUEST_ORIGIN_HEADER = 'x-twings-request-origin';

/** Exact deployment names only; never trust a forwarded header or a *.vercel.app suffix. */
function deploymentHostnames(): Array<string | undefined> {
  return [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL];
}

function authority(raw: string, protocol: string): string | null {
  if (!raw || /[\\/\s,@#?]/.test(raw)) return null;
  try { return new URL(`${protocol}//${raw}`).host.toLowerCase(); } catch { return null; }
}

const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

function surfaceForUrl(url: URL, deploymentHosts: Array<string | undefined>): Surface {
  const hostname = url.hostname.toLowerCase();
  if (hostname === 'admin.twings.app' && !url.port) return 'admin';
  if (hostname === 'brand.twings.app' && !url.port) return 'brand';
  if (hostname === 'brands.twings.app' && !url.port) return 'brands';
  if (['twings.app', 'www.twings.app', 'yagi-prompts.vercel.app'].includes(hostname) && !url.port) return 'consumer';
  if (LOOPBACK.includes(hostname)) return 'consumer';
  if (!url.port && deploymentHosts.some(value => value && authority(value, 'https:') === hostname)) return 'consumer';
  return 'unknown';
}

/**
 * Next normalizes loopback URLs to localhost and its local server builds the middleware URL
 * from the listening hostname. Restore only an exact known Host in that one case. A remote
 * URL/Host conflict, an unknown authority, or different loopback ports still fails closed.
 */
export function resolveRequestUrl(url: URL, headers: Headers, deploymentHosts = deploymentHostnames()): URL | null {
  const rawHost = headers.get('host');
  if (rawHost === null) return surfaceForUrl(url, deploymentHosts) === 'unknown' ? null : url;
  const host = authority(rawHost, url.protocol);
  if (host === null) return null;
  const candidate = new URL(`${url.protocol}//${host}${url.pathname}${url.search}${url.hash}`);
  if (surfaceForUrl(candidate, deploymentHosts) === 'unknown') return null;
  if (host === url.host.toLowerCase()) return candidate;
  if (!LOOPBACK.includes(url.hostname)) return null;
  if (LOOPBACK.includes(candidate.hostname) && candidate.port !== url.port) return null;
  return candidate;
}

export function resolveSurface(url: URL, headers: Headers, deploymentHosts = deploymentHostnames()): Surface {
  const resolved = resolveRequestUrl(url, headers, deploymentHosts);
  return resolved === null ? 'unknown' : surfaceForUrl(resolved, deploymentHosts);
}

export function isAdminPath(pathname: string): boolean {
  return pathname === '/admin' || pathname.startsWith('/admin/');
}

const BASE_BRAND_PATH =
  /^\/brand\/(?:projects|members|invite|settings|billing|library|studio|usage|creators|identity|rooms|inbox|home|start)(?:\/|$)/;
const OPS_BRAND_PATH = /^\/brand\/(?:campaigns|production|meetings|templates)(?:\/|$)/;

/** Public logo files share /brand, but are not authenticated workspace routes. */
export function isBrandPath(
  pathname: string,
  env: Record<string, string | undefined> = process.env,
): boolean {
  // `usage`: the payment provider's return page for secondary usage (docs/SECONDARY-USAGE.md).
  // `creators`: the creator pool (docs/PLATFORM-2.0.md §17.3).
  // `identity`: the fixed brand identity layer, memory, and looks (docs/BRAND-PRODUCT.md §5).
  // `rooms`: messages and project rooms (docs/BRAND-ROOMS.md §3); each page gates itself.
  // `inbox`: the workspace 알림함 (docs/BRAND-PROJECT-SPINE.md §8; slice 4b); gates itself.
  // `home`: the workspace home; `start`: the default landing that picks it or `/brand` (docs/BRAND-STUDIO-V3.md §12).
  // `campaigns` / `production`: campaign ops C1 pages, allow-listed only when BRAND_CAMPAIGN_OPS=on.
  return (
    pathname === '/brand' ||
    BASE_BRAND_PATH.test(pathname) ||
    (env.BRAND_CAMPAIGN_OPS === 'on' && OPS_BRAND_PATH.test(pathname))
  );
}

const AUTH_METHODS: Record<string, readonly string[]> = {
  '/auth/choose': ['GET', 'HEAD'],
  '/auth/open-in-browser': ['GET', 'HEAD'],
  '/auth/signin': ['GET', 'HEAD'],
  '/auth/callback': ['GET', 'HEAD'],
  '/auth/signout': ['POST'],
};

export function adminRouteAllowed(pathname: string, method: string): boolean {
  const read = method === 'GET' || method === 'HEAD';
  if (AUTH_METHODS[pathname]?.includes(method)) return true;
  if (pathname === '/api/workspace-locale') return method === 'POST';
  if (/^\/api\/campaign-production\/[a-f0-9-]+\/media$/.test(pathname)) return read;
  if (/^\/api\/campaign-collaboration\/files\/[a-f0-9-]+$/.test(pathname)) return read;
  if (pathname === '/admin/do') return method === 'POST';
  if (isAdminPath(pathname)) return read;
  if (pathname === '/api/admin/staging-url') return method === 'POST';
  if (pathname === '/api/admin/prompts/qc/run') return read || method === 'POST' || method === 'DELETE';
  if (pathname === '/api/admin/prompts/qc/director') return method === 'POST';
  if (pathname === '/api/admin/prompts/qc/selfie') return read;
  if (pathname === '/api/admin/prompts/qc/import') return method === 'POST' || method === 'PUT';
  if (pathname === '/api/admin/mcp-tokens') return read || method === 'POST';
  if (pathname === '/api/admin/company-makers') return read || method === 'POST' || method === 'PATCH';
  if (pathname === '/api/admin/prompt-copilot') return method === 'POST';
  if (pathname === '/api/mcp') return read || method === 'POST' || method === 'DELETE' || method === 'OPTIONS';
  if (pathname === '/api/admin/reference-assets') return read || method === 'POST';
  if (/^\/api\/admin\/reference-assets\/ast_[0-9a-f]{32}$/.test(pathname)) return method === 'PATCH';
  if (/^\/api\/admin\/reference-assets\/ast_[0-9a-f]{32}\/media$/.test(pathname)) return read;
  // The team's deliverable upload for project rooms (docs/BRAND-ROOMS.md §6): an address, then local bytes.
  if (pathname === '/api/brand-rooms/reviews/upload') return method === 'POST' || method === 'PUT';
  if (pathname === '/api/admin/brand-workspace') return method === 'POST';
  if (/^\/api\/admin\/brand-workspace\/attachments\/[^/]+$/.test(pathname)) return method === 'POST';
  if (/^\/api\/admin\/media\/[^/]+$/.test(pathname)) return read;
  if (/^\/api\/admin\/screen-atlas\/(?:manifest\.json|[a-z0-9-]+-(?:desktop|mobile)\.webp)$/.test(pathname)) return read;
  if (/^\/api\/admin\/community\/[a-f0-9-]+\/media$/.test(pathname)) return read;
  if (/^\/api\/admin\/renders\/[a-f0-9-]+\/media$/i.test(pathname)) return read;
  // The handler rechecks the current studio role; brand reference files stay private.
  if (/^\/api\/brand-workspace\/attachments\/[^/]+$/.test(pathname)) return read;
  // Organization logos: the handler rechecks the studio role before any byte leaves storage.
  if (/^\/api\/brand-workspace\/organizations\/[^/]+\/logo$/.test(pathname)) return read;
  // Shortlist pictures (docs/BRAND-SHORTLIST.md): the handler rechecks the studio role or the campaign seat.
  if (/^\/api\/brand-workspace\/shortlist\/[a-f0-9-]+\/avatar$/.test(pathname)) return read;
  if (!read) return false;
  if (pathname.startsWith('/_next/static/')) return true;
  if (/^\/fonts\/[a-zA-Z0-9_./-]+\.(?:css|woff2?)$/.test(pathname)) return true;
  if (DESIGN_SYSTEM_MEDIA_FILES.has(pathname)) return true;
  return [
    '/favicon.ico',
    '/icon.png',
    '/apple-icon.png',
    '/brand/twings.svg',
    '/brand/twings-logo-pink.png',
    '/brand/twings-mark-pink.png',
    '/brand/twings-mark-black.png',
    '/brand/twings-mark-white.png',
    '/brand/twings-mark-mask.png',
    '/brand/yagi-mark-black.png',
    '/brand/yagi-mark-white.png',
    '/brand/yagi-mark-mask.png',
  ].includes(pathname);
}

/**
 * Public example media shown in the brand self-serve studio and workspace showcases.
 * Exact file names only: no other /reel path, extension or directory opens on the brand host.
 */
const STUDIO_DEMO_FILES = new Set([
  ...['designed-format.jpg', 'designed-format.mp4', 'different-person.jpg', 'different-person.mp4', 'reference-selfie.jpeg'].map((f) => `/reel/studio-demo/${f}`),
  // The editing studio's frame-numbered sample clip (lib/brand-studio/editor-v2/fixture.ts, `m7`).
  ...['frame-count-24.jpg', 'frame-count-24.mp4'].map((f) => `/reel/studio-demo/${f}`),
  ...[
    'vto-free-alley.webp',
    'vto-free-amber.webp',
    'vto-free-drape.webp',
    'vto-free-mirror.webp',
    'vto-free-sofa.webp',
    'vto-garment.webp',
    'vto-look-front.webp',
    'vto-look-side.webp',
    'vto-look-upper.webp',
    'vto-set-front.webp',
    'vto-set-side.webp',
    'vto-set-upper.webp',
  ].map((f) => `/reel/studio/${f}`),
  ...[
    'house-runway-1080p.mp4',
    'house-runway-1080p.jpg',
    'studio-editorial-blue-1080p.mp4',
    'studio-editorial-blue-1080p.jpg',
    'house-french-blue-hero-1080p.mp4',
    'house-french-blue-hero-1080p.jpg',
    'studio-rain-editorial-1080p.mp4',
    'studio-rain-editorial-1080p.jpg',
    'production-paris.mp4',
    'production-paris.jpg',
    'city-fashion.mp4',
    'city-fashion.jpg',
    'tea-editorial.mp4',
    'tea-editorial.jpg',
    'y2k-flip-phone.mp4',
    'y2k-flip-phone.jpg',
    'slot-1-subject-editorial.jpg',
    'slot-2-space-concrete-blue.jpg',
    'slot-3-pose-lowangle-lookbook.jpg',
    'slot-4-color-french-cobalt.jpg',
    'pin-texture-35mm-grain-weave.jpg',
    'swap-product-luxury-bottle.jpg',
    'verified-gpt-image-2-6.png',
    'verified-nano-banana-pro.png',
    'verified-seedream-5-0-pro.png',
  ].map((f) => `/reel/brands/${f}`),
  '/reel/campaigns/beauty-rose.mp4',
  '/reel/campaigns/beauty-rose.jpg',
  '/reel/campaigns/sakuranbo-yunseol.mp4',
  '/reel/campaigns/sakuranbo-yunseol.jpg',
  '/reel/campaigns/yunseol-face-ref.jpg',
  '/reel/campaigns/yagi-lipgloss-ref.jpg',
  '/reel/campaigns/sakuranbo-stage-ref.jpg',
  '/reel/onboarding/front-anchor-ref.jpg',
  '/reel/onboarding/fullbody-anchor-ref.jpg',
  '/reel/campaigns/fashion-garment-ref.jpg',
  '/reel/campaigns/highteen.mp4',
  '/reel/campaigns/highteen.jpg',
  '/reel/campaigns/retro-phone-01.mp4',
  '/reel/campaigns/retro-phone-01.jpg',
  '/reel/campaigns/retro-phone-02.jpg',
  ...[
    'c-logo-wide.webp',
    'c-logo-raw.webp',
    'c-logo-ours.webp',
    'c-garment-wide.webp',
    'c-garment-raw.webp',
    'c-garment-ours.webp',
    'c-skin-wide.webp',
    'c-skin-raw.webp',
    'c-skin-ours.webp',
    'cut-beads.webp',
    'cut-cheek.webp',
    'cut-hands.webp',
    'cut-mark.webp',
    'cut-pump.webp',
    'cut-scent.webp',
    'entry-fur.jpg',
    'entry-lead.jpg',
    'entry-zip.jpg',
    'look-carpet.webp',
    'look-drape.webp',
    'look-feather.webp',
    'look-knit.webp',
    'look-sculpt.webp',
    'look-street.webp',
    'yunseol-peach.jpg',
    'v7/film-tea.jpg',
    'v7/film-tutu.jpg',
    'v7/film-tutu.mp4',
    'v7/hero.jpg',
    'v7/hero.mp4',
    'v7/rx-beauty-orig.jpg',
    'v7/rx-beauty-orig.mp4',
    'v7/rx-beauty-product.jpg',
    'v7/rx-beauty-product.mp4',
    'v7/rx-beauty-world.jpg',
    'v7/rx-beauty-world.mp4',
    'v7/rx-runway-duo.jpg',
    'v7/rx-runway-duo.mp4',
    'v7/rx-runway-model.jpg',
    'v7/rx-runway-model.mp4',
    'v7/rx-runway-orig.jpg',
    'v7/rx-runway-orig.mp4',
    'v7/rx-runway-outfit.jpg',
    'v7/rx-runway-set.jpg',
  ].map((f) => `/reel/landing/${f}`),
  ...[
    'interview-90s-01.jpg',
    'interview-90s-01.mp4',
    'interview-90s-01-ref.jpg',
    'interview-90s-02.jpg',
    'interview-90s-02.mp4',
    'interview-90s-02-ref.jpg',
    'interview-90s-03.jpg',
    'interview-90s-03.mp4',
    'interview-90s-03-ref.jpg',
    'interview-90s-04.jpg',
    'interview-90s-04.mp4',
    'interview-90s-04-ref.jpg',
    'interview-90s-master.jpg',
    'interview-90s-master.mp4',
    'sakuranbo-01.jpg',
    'sakuranbo-01.mp4',
    'sakuranbo-01-ref.jpg',
    'sakuranbo-02.jpg',
    'sakuranbo-02.mp4',
    'sakuranbo-02-ref.jpg',
    'sakuranbo-03.jpg',
    'sakuranbo-03.mp4',
    'sakuranbo-03-ref.jpg',
    'sakuranbo-04.jpg',
    'sakuranbo-04.mp4',
    'sakuranbo-04-ref.jpg',
    'sakuranbo-clean-01.jpg',
    'sakuranbo-clean-01.mp4',
    'someones-x-01.jpg',
    'someones-x-01.mp4',
    'someones-x-01-ref.jpg',
    'someones-x-02.jpg',
    'someones-x-02.mp4',
    'someones-x-02-ref.jpg',
    'someones-x-03.jpg',
    'someones-x-03.mp4',
    'someones-x-03-ref.jpg',
    'someones-x-04.jpg',
    'someones-x-04.mp4',
    'someones-x-04-ref.jpg',
    'someones-x-master.jpg',
    'someones-x-master.mp4',
  ].map((f) => `/reel/viral/${f}`),
]);

export function brandRouteAllowed(pathname: string, method: string): boolean {
  const read = method === 'GET' || method === 'HEAD';
  if (/^\/api\/campaign-production\/[a-f0-9-]+\/media$/.test(pathname)) return read;
  if (AUTH_METHODS[pathname]?.includes(method)) return true;
  if (pathname === '/api/workspace-locale') return method === 'POST';
  if (isBrandPath(pathname)) return read;
  if (STUDIO_DEMO_FILES.has(pathname)) return read;
  if (pathname === '/api/brand-production') return method === 'POST';
  if (pathname === '/api/brand-meetings') return read || method === 'POST';
  if (pathname === '/api/brand-meetings/slots') return read;
  if (pathname === '/api/brand-templates') return read || method === 'POST';
  if (pathname === '/api/campaign-collaboration') return method === 'POST';
  // The creator pool's one action, "invite to a campaign" (docs/PLATFORM-2.0.md §17.3).
  if (pathname === '/api/brand-creators') return method === 'POST';
  if (pathname === '/api/campaign-funding') return read || method === 'POST';
  if (/^\/api\/campaign-collaboration\/files\/[a-f0-9-]+$/.test(pathname)) return read;
  if (/^\/api\/brand-production\/[a-f0-9-]+(?:\/media)?$/.test(pathname)) return read;
  if (pathname === '/api/brand-workspace') return read || method === 'POST';
  // Campaign Ops A2UI v0.9 brief director (POST only; same-origin + org auth checked in handler).
  if (pathname === '/api/brand-workspace/campaign-director') return method === 'POST';
  // Brand Project -> Consumer Multi-Creator Campaign Launch Bridge (0251/0252).
  if (pathname === '/api/brand/campaigns/launch') return method === 'POST';
  // The studio's campaign preparation (docs/BRAND-STAFF-ACCESS.md): the handler is admin-only and allowlisted.
  if (pathname === '/api/brand-workspace/studio') return method === 'POST';
  // Secondary-usage payment (docs/SECONDARY-USAGE.md): create/confirm by POST, status by GET.
  if (pathname === '/api/brand-workspace/usage') return read || method === 'POST';
  // The closed studio's "access request already sent" answer: members only, read only.
  if (pathname === '/api/brand-workspace/access-request') return read;
  // Brand B2B billing (docs/BRAND-PRODUCT.md §6.4): owner/admin read-only JSON, profile edit, code redemption, and requests.
  // The cron door (`/api/brand-billing/tick`) is deliberately NOT reachable on this host.
  if (pathname === '/api/brand-billing') return read;
  if (pathname === '/api/brand-billing/profile') return method === 'PUT';
  if (pathname === '/api/brand-billing/redeem') return method === 'POST';
  if (pathname === '/api/brand-billing/request') return method === 'POST';
  if (/^\/api\/brand-workspace\/attachments\/[^/]+$/.test(pathname)) return read || method === 'POST';
  if (/^\/api\/brand-workspace\/organizations\/[^/]+\/logo$/.test(pathname)) return read || method === 'POST';
  if (/^\/api\/brand-workspace\/shortlist\/[a-f0-9-]+\/avatar$/.test(pathname)) return read;
  // Brand studio v2 (docs/BRAND-STUDIO-V2.md): state, poll and operations; the local upload and media
  // gateways. Its provider webhook and account-lane door are deliberately NOT reachable on this host.
  if (pathname === '/api/brand-studio') return read || method === 'POST';
  // The review space (docs/BRAND-STUDIO-V3.md §7): list, one piece, and its comment operations.
  if (pathname === '/api/brand-studio/review') return read || method === 'POST';
  // The image screen's library rail: folders, likes (docs/BRAND-STUDIO-V3.md §4).
  if (pathname === '/api/brand-studio/library') return read || method === 'POST';
  // The workspace rail's credits and background-job summary (docs/BRAND-STUDIO-V3.md §3). Read only.
  if (pathname === '/api/brand-studio/summary') return read;
  // Same-origin authenticated clip/audio stream + TWINGS credit & chat operations for the video composer (docs/BRAND-VIDEO-COMPOSE-D.md §3).
  if (pathname === '/api/brand-studio/compose') return read || method === 'POST';
  if (pathname === '/api/brand-studio/post-production') return method === 'POST';
  if (pathname === '/api/brand-studio/share-bridge') return method === 'POST';
  if (pathname === '/api/brand-studio/video-projects') return read || method === 'POST';
  if (pathname === '/api/brand-studio/workflows') return read || method === 'POST';
  if (pathname === '/api/brand-studio/mcp-tokens') return read || method === 'POST';
  // The video prompt shield's pictures of a sent video prompt: a run's page by GET, a design's page by POST.
  if (pathname === '/api/brand-studio/prompt-image') return read || method === 'POST';
  // Remote MCP & OAuth 2.1 discovery/token doors (authenticated strictly via Bearer token / OAuth code, never browser cookies on /api/mcp).
  if (pathname === '/api/mcp') return read || method === 'POST' || method === 'DELETE' || method === 'OPTIONS';
  if (pathname === '/api/mcp/oauth/register' || pathname === '/api/mcp/oauth/token') return method === 'POST' || method === 'OPTIONS';
  if (pathname === '/api/mcp/oauth/authorize') return read || method === 'POST';
  if (pathname === '/.well-known/oauth-protected-resource' || pathname === '/.well-known/oauth-authorization-server') {
    return read || method === 'OPTIONS';
  }
  if (/^\/api\/brand-studio\/assets\/[a-f0-9-]{36}$/.test(pathname)) return method === 'POST';
  if (/^\/api\/brand-studio\/edit\/[A-Za-z0-9_-]{8,80}$/.test(pathname)) return method === 'POST';
  if (/^\/api\/brand-studio\/media\/st\/[a-f0-9]{64}\.(?:png|jpg|webp|mp4|mov|mp3|wav)$/.test(pathname)) return read;
  // Project room conversations (docs/BRAND-ROOMS.md §4): the stream, a thread, the lines about one thing
  // and the operations; the rail's and the inbox's unread summary; the local attachment gateway.
  if (pathname === '/api/brand-rooms/messages') return read || method === 'POST';
  if (pathname === '/api/brand-rooms/messages/upload') return method === 'POST';
  if (pathname === '/api/brand-rooms/summary') return read;
  // One project's pulse: a short stamp per part, so an open room re-reads only what changed (FEEDBACK §11).
  if (pathname === '/api/brand-rooms/pulse') return read;
  // Project room storyboards (docs/BRAND-ROOMS.md §5): boards, one board, operations, the local upload
  // gateway. The command-line door (/api/brand-rooms/ingest) is deliberately NOT reachable on this host.
  if (pathname === '/api/brand-rooms/storyboards') return read || method === 'POST';
  if (/^\/api\/brand-rooms\/storyboards\/upload\/[a-f0-9-]{36}$/.test(pathname)) return method === 'POST';
  // Project room deliverables and share links (docs/BRAND-ROOMS.md §6): stacks, one version, operations;
  // a link's list, create and revoke; the share page and its own door (view, passphrase, guest note).
  // The team's delivery upload (/api/brand-rooms/reviews/upload) is NOT reachable on this host.
  if (pathname === '/api/brand-rooms/reviews') return read || method === 'POST';
  if (pathname === '/api/brand-rooms/shares') return read || method === 'POST';
  if (pathname === '/api/brand-rooms/shares/public') return method === 'POST';
  // Inviting people to a project room and managing who has access (docs/BRAND-ROOMS-FEEDBACK.md §12).
  // Answers 404 while BRAND_ROOM_INVITES is off.
  if (pathname === '/api/brand-rooms/people') return read || method === 'POST';
  // Room notice settings in the inbox (docs/BRAND-ROOMS-FEEDBACK.md §10): the mail switch, and this
  // browser's push. Both answer 404 while BRAND_ROOM_NOTIFY is off. `/api/notify/push` stays closed here.
  if (pathname === '/api/brand-rooms/notice-prefs') return read || method === 'POST';
  if (pathname === '/api/brand-rooms/notice-push') return method === 'POST' || method === 'DELETE';
  // The service worker that shows those pushes, and the two icons its notifications carry. Exact files.
  if (pathname === '/sw.js' || pathname === '/icons/icon-192.png' || pathname === '/icons/badge-96.png') return read;
  if (isSharePath(pathname)) return read;
  return read && !pathname.startsWith('/api/') && !isAdminPath(pathname) && adminRouteAllowed(pathname, method);
}

/** A share link's page (`/s/<43-character token>`, docs/BRAND-ROOMS.md §6): no sign-in, no locale prefix. */
export function isSharePath(pathname: string): boolean {
  return /^\/s\/[A-Za-z0-9_-]{43}$/.test(pathname);
}

/** Cross-origin Bearer/OAuth MCP endpoints that do not use session cookies and accept external AI connector clients. */
export function isExternalMcpEndpoint(pathname: string): boolean {
  return (
    pathname === '/api/mcp' ||
    pathname === '/api/mcp/oauth/register' ||
    pathname === '/api/mcp/oauth/token' ||
    pathname === '/.well-known/oauth-protected-resource' ||
    pathname === '/.well-known/oauth-authorization-server'
  );
}

/** Former matcher exclusions now run only AFTER the host policy, preserving consumer behavior. */
export function bypassConsumerLocale(pathname: string): boolean {
  // Self-hosted photo hints are static assets. Keep the host boundary above intact.
  if (pathname === '/workers/photo-advice-v1.js' || pathname === '/models/face-landmarker-float16-v1.task' ||
    /^\/vendor\/face-1\.1\.0\/(?:vision_bundle\.js|wasm\/vision_wasm_(?:nosimd_)?internal\.(?:js|wasm))$/.test(pathname)) return true;
  if (pathname === '/llms.txt' || pathname === '/llms-full.txt') return true;
  if (
    pathname === '/.well-known/assetlinks.json' ||
    pathname === '/.well-known/apple-app-site-association' ||
    pathname === '/.well-known/oauth-protected-resource' ||
    pathname === '/.well-known/oauth-authorization-server'
  ) return true;
  // A share link's page is not a locale page and needs no session (docs/BRAND-ROOMS.md §6).
  if (isSharePath(pathname)) return true;
  // TWINGS LOOM (`/loom`) is a local/preview-only 4-variant sketch lab (hard-404 on production).
  if (isLoomPath(pathname)) return true;
  return /^\/(?:_next\/static|_next\/image|favicon\.ico|sitemap\.xml|robots\.txt|sw\.js|offline\.html|manifest\.webmanifest|fonts\/|\.storage\/|api\/|auth\/|r\/)/.test(pathname)
    || /\.(?:svg|png|jpg|jpeg|gif|webp|mp4|webm|woff2?)$/.test(pathname);
}

/**
 * Where a sign-in returns. On the brand host a missing or refused `next` goes to the landing resolver
 * (`/brand/start`, docs/BRAND-STUDIO-V3.md §12), which picks the home or `/brand` for this account; an
 * explicit brand path always wins.
 */
export function authReturnPath(raw: unknown, hostname: string, fallback: string): string {
  const base = hostname === 'admin.twings.app' ? '/admin' : hostname === 'brand.twings.app' ? BRAND_LANDING_PATH : fallback;
  const path = safeReturnPath(raw, base);
  const pathname = new URL(path, 'https://path.invalid').pathname;
  if (hostname === 'admin.twings.app' && !isAdminPath(pathname)) return '/admin';
  if (hostname === 'brand.twings.app' && !isBrandPath(pathname) && pathname !== '/api/mcp/oauth/authorize') return BRAND_LANDING_PATH;
  return path;
}

export function authFailurePath(hostname: string, locale: string, error: string, next?: string): string {
  const query = new URLSearchParams({ error });
  if (hostname === 'admin.twings.app' || hostname === 'brand.twings.app') {
    query.set('next', authReturnPath(next, hostname, hostname === 'brand.twings.app' ? BRAND_LANDING_PATH : '/admin'));
    query.set('locale', locale);
    return `/auth/choose?${query}`;
  }
  // Audit P1-5: a cancelled Kakao/Google consent from a template, apply or checkout path used to
  // drop the reader on home with no way back. `next` rides along, re-validated here (the callers
  // already did) so an unsafe value can never reach the notice band's sign-in retry link.
  query.set('next', authReturnPath(next, hostname, `/${locale}/video`));
  return `/${locale}?${query}`;
}

/** The browser Origin is checked even when Sec-Fetch-Site claims same-origin. */
export function sameOriginMutation(url: URL, headers: Headers): boolean {
  const origin = headers.get('origin');
  if (origin !== null) {
    try { if (new URL(origin).origin !== url.origin) return false; } catch { return false; }
  }
  const site = headers.get('sec-fetch-site');
  return site === null || site === 'same-origin' || site === 'none';
}
