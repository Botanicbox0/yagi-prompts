import { NextResponse, type NextRequest } from 'next/server';
import { updateSession, withCookies } from '@/lib/supabase/middleware';
import { devIdentityUserId } from '@/lib/auth/dev-identity';
import { LOOM_PERSONA_COOKIE, loomPersonaUserId } from '@/lib/auth/loom-persona';
import { chooseProviderHref } from '@/lib/auth/providers';
import {
  adminRouteAllowed,
  brandRouteAllowed,
  bypassConsumerLocale,
  isAdminPath,
  isBrandPath,
  isExternalMcpEndpoint,
  REQUEST_ORIGIN_HEADER,
  resolveRequestUrl,
  resolveSurface,
  sameOriginMutation,
  SURFACE_HEADER,
} from '@/lib/routing/surfaces';
import {
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE,
  LOCALE_HEADER,
  isAppPath,
  isLocale,
  isPlaybookDetailPath,
  isTemplatePassAppPath,
  localizedPath,
  resolveLocale,
  splitLocale,
} from '@/lib/i18n/config';
import { createNonce, needsWorkspaceCsp, NONCE_HEADER, workspaceCsp } from '@/lib/security/workspace-csp';
import { BRAND_LANDING_PATH } from '@/lib/brands/workspace/home';
import { STORE_CHECKOUT_UNAVAILABLE, storeCheckoutRefused, tossCheckoutBlocked } from '@/lib/mobile/store-bridge';
import { isLoomApiPath, isLoomLabOpen, isLoomPath } from '@/lib/loom/access';

/**
 * Edge middleware first checks the host/path boundary, including API/auth/static requests.
 * Routes that need the locale/session pipeline then follow the existing PLAN §7 contract:
 *   1. resolve the locale and publish it to the render as `x-playbook-locale`
 *   2. refresh the Supabase session (@supabase/ssr contract, lib/supabase/middleware.ts)
 *   3. hard-gate the app surface on session presence; 308-redirect unprefixed PUBLIC urls
 *
 * Two deliberate omissions, both logged for the Director:
 *   · `profile.locale` is not consulted HERE. RLS is deny-all, so the edge would need a
 *     service-role round trip on every request. The same `resolveLocale()` chain runs server-side
 *     with the profile in hand (lib/i18n/server.ts), and the OAuth callback writes the cookie from
 *     the profile at sign-in, so the edge always has the right answer by the second request.
 *   · `is_admin` is not checked here either — see app/(admin)/layout.tsx / requireAdmin().
 */

const NO_STORE = 'private, no-store';

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const requestUrl = resolveRequestUrl(new URL(request.url), request.headers);
  let surface = resolveSurface(new URL(request.url), request.headers);
  const privateHeaders = { 'Cache-Control': NO_STORE, 'X-Robots-Tag': 'noindex, nofollow' };
  if (surface === 'unknown' || requestUrl === null) return new NextResponse(null, { status: 404, headers: privateHeaders });
  if (
    process.env.NODE_ENV !== 'production' &&
    process.env.PLAYBOOK_MODE === 'local' &&
    isLoomLabOpen() &&
    !isLoomPath(pathname) &&
    !isLoomApiPath(pathname) &&
    (requestUrl.hostname === 'localhost' || requestUrl.hostname === '127.0.0.1')
  ) {
    const loomSurfaceParam = request.nextUrl.searchParams.get('__loom_surface');
    if (loomSurfaceParam === 'personal' || loomSurfaceParam === 'consumer') surface = 'consumer';
    else if (loomSurfaceParam === 'brand') surface = 'brand';
    else if (loomSurfaceParam === 'admin') surface = 'admin';
  }
  if ((isLoomPath(pathname) || isLoomApiPath(pathname)) && (!isLoomLabOpen() || surface !== 'consumer')) {
    return new NextResponse(null, { status: 404, headers: privateHeaders });
  }
  if (['admin', 'brand', 'brands'].includes(surface) && pathname === '/robots.txt' && ['GET', 'HEAD'].includes(request.method)) {
    return new NextResponse(request.method === 'HEAD' ? null : 'User-agent: *\nDisallow: /\n', {
      headers: { ...privateHeaders, 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
  // The historical plural host only redirects navigation. Never carry OAuth codes or POSTs.
  if (surface === 'brands') {
    if (!['GET', 'HEAD'].includes(request.method) || (pathname !== '/' && !isBrandPath(pathname))) return new NextResponse(null, { status: 404, headers: privateHeaders });
    const target = new URL('https://brand.twings.app');
    target.pathname = pathname === '/' ? BRAND_LANDING_PATH : pathname;
    if (pathname !== '/') target.search = search;
    return NextResponse.redirect(target, { status: 308, headers: privateHeaders });
  }
  if (surface === 'brand') {
    if (pathname === '/' && ['GET', 'HEAD'].includes(request.method)) {
      // The bare host is the default landing (docs/BRAND-STUDIO-V3.md §12): home or `/brand`, per account.
      return NextResponse.redirect(new URL(BRAND_LANDING_PATH, requestUrl), { status: 307, headers: privateHeaders });
    }
    if (
      !brandRouteAllowed(pathname, request.method) ||
      (!['GET', 'HEAD'].includes(request.method) && !isExternalMcpEndpoint(pathname) && !sameOriginMutation(requestUrl, request.headers))
    ) return new NextResponse(null, { status: 404, headers: privateHeaders });
  }
  if (surface === 'admin') {
    if (pathname === '/' && ['GET', 'HEAD'].includes(request.method)) {
      const target = new URL(requestUrl); target.pathname = '/admin'; target.search = '';
      return NextResponse.redirect(target, { status: 307, headers: privateHeaders });
    }
    if ((pathname === '/design-system' || pathname === '/design-system/') && ['GET', 'HEAD'].includes(request.method)) {
      const target = new URL(requestUrl); target.pathname = '/admin/design-system'; target.search = '';
      return NextResponse.redirect(target, { status: 307, headers: privateHeaders });
    }
    if ((pathname === '/screen-atlas' || pathname === '/screen-atlas/') && ['GET', 'HEAD'].includes(request.method)) {
      const target = new URL(requestUrl); target.pathname = '/admin/screen-atlas'; target.search = '';
      return NextResponse.redirect(target, { status: 307, headers: privateHeaders });
    }
    if (!adminRouteAllowed(pathname, request.method) ||
      (!['GET', 'HEAD'].includes(request.method) && !sameOriginMutation(requestUrl, request.headers))) {
      return new NextResponse(null, { status: 404, headers: privateHeaders });
    }
  }
  // A store binary never reaches the web card checkout (lib/mobile/store-bridge.ts). The route handlers
  // refuse the same requests themselves; this is the second fence, before any session or route work.
  if (tossCheckoutBlocked(pathname, request.method) && storeCheckoutRefused(request)) {
    return NextResponse.json({ ok: false, code: STORE_CHECKOUT_UNAVAILABLE }, { status: 403, headers: privateHeaders });
  }
  const { locale: urlLocale, rest } = splitLocale(pathname);
  // App paths are unprefixed (`/creators/workspace`, `/account`, `/identity/social`); redirect
  // locale-prefixed hits like `/ko/creators/workspace` cleanly to `/creators/workspace` instead of 404ing.
  // Exclude `/[locale]/t/[slug]` which is a public consumer template page (distinct from unprefixed `/t/[code]` brand passes).
  if (
    surface === 'consumer' &&
    urlLocale &&
    isAppPath(rest) &&
    !isTemplatePassAppPath(rest) &&
    ['GET', 'HEAD'].includes(request.method)
  ) {
    const target = new URL(requestUrl);
    target.pathname = rest;
    const redirectRes = NextResponse.redirect(target, { status: 307, headers: privateHeaders });
    redirectRes.cookies.set(LOCALE_COOKIE, urlLocale, { path: '/', maxAge: LOCALE_COOKIE_MAX_AGE, sameSite: 'lax' });
    return redirectRes;
  }
  const cookieLocale = request.cookies.get(LOCALE_COOKIE)?.value ?? null;
  const authEntry = ['/auth/choose', '/auth/signin', '/auth/open-in-browser'].includes(pathname);
  const explicitLocale = authEntry ? request.nextUrl.searchParams.get('locale') : null;
  const brandEntry = surface === 'brand' || isBrandPath(pathname) || (authEntry && isBrandPath(request.nextUrl.searchParams.get('next') ?? ''));
  const locale = resolveLocale({
    urlLocale: isLocale(explicitLocale) ? explicitLocale : urlLocale,
    cookieLocale,
    countryCode: brandEntry ? request.headers.get('x-vercel-ip-country') : null,
    acceptLanguage: request.headers.get('accept-language'),
  });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(LOCALE_HEADER, locale);
  // Overwrite client-supplied context. Server components may use these for same-host auth links.
  requestHeaders.set(SURFACE_HEADER, surface);
  requestHeaders.set(REQUEST_ORIGIN_HEADER, requestUrl.origin);
  // Workspace pages get a strict nonce CSP (lib/security/workspace-csp.ts). Next.js reads the nonce
  // from the request's CSP header, so one the browser sent is never passed through.
  requestHeaders.delete('content-security-policy');
  requestHeaders.delete('content-security-policy-report-only');
  requestHeaders.delete(NONCE_HEADER);
  const nonce = needsWorkspaceCsp(surface, pathname) ? createNonce() : null;
  const csp = nonce ? workspaceCsp(nonce) : null;
  if (nonce && csp) {
    requestHeaders.set('content-security-policy', csp);
    requestHeaders.set(NONCE_HEADER, nonce);
  }
  const secured = <T extends NextResponse>(response: T): T => {
    if (csp) response.headers.set('Content-Security-Policy', csp);
    return response;
  };

  // No locale/session work for OAuth exchanges, APIs, public render tokens or asset bytes.
  // Unlike the old matcher exclusion, this cannot bypass the workspace host policy above.
  if (bypassConsumerLocale(pathname) || (surface === 'admin' && !isAdminPath(pathname))) {
    const response = NextResponse.next({ request: { headers: requestHeaders } });
    // Remember the chooser URL's locale; never persist the raw country or IP address.
    if (pathname === '/auth/choose' && isLocale(explicitLocale)) {
      response.cookies.set(LOCALE_COOKIE, explicitLocale, { path: '/', maxAge: LOCALE_COOKIE_MAX_AGE, sameSite: 'lax' });
    }
    if (surface === 'admin' || surface === 'brand' || isLoomPath(pathname) || isLoomApiPath(pathname)) {
      for (const [key, value] of Object.entries(privateHeaders)) response.headers.set(key, value);
    }
    return secured(response);
  }

  const { response, user } = await updateSession(request, requestHeaders);

  // --- app surface: session required, never cached, never indexed ---------
  if (isAppPath(pathname) || isBrandPath(pathname)) {
    response.headers.set('Cache-Control', NO_STORE);
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');

    // The edge gate is on SESSION PRESENCE only (`is_admin`/tier are resolved server-side). The dev
    // identity has to be honoured here too, or `/account` and `/billing/*` would bounce during a
    // local render-verify even though every component below would resolve the right viewer. Same
    // fences as everywhere else: dead code under NODE_ENV=production, explicit env otherwise.
    // Invitation landings expose only public campaign terms or no organization data. Their
    // clients must capture the fragment before OAuth; acceptance still requires an authenticated API.
    const invitationLanding = (pathname === '/brand/invite' || /^\/campaigns\/[^/]+\/join\/?$/.test(pathname))
      && ['GET', 'HEAD'].includes(request.method);
    const localDevUid =
      devIdentityUserId() ?? loomPersonaUserId(request.cookies.get(LOOM_PERSONA_COOKIE)?.value);
    if (!invitationLanding && !user && localDevUid === null) {
      const target = new URL(requestUrl);
      if (surface === 'admin' || surface === 'brand' || isBrandPath(pathname)) {
        if (!['GET', 'HEAD'].includes(request.method)) return withCookies(new NextResponse(null, { status: 404, headers: privateHeaders }), response);
        const chooser = new URL(chooseProviderHref(`${pathname}${search}`, locale), target.origin);
        return withCookies(NextResponse.redirect(chooser, { headers: privateHeaders }), response);
      }
      target.pathname = localizedPath(locale, '/');
      target.search = '';
      target.searchParams.set('signin', '1');
      target.searchParams.set('next', `${pathname}${search}`);
      return withCookies(NextResponse.redirect(target, { headers: privateHeaders }), response);
    }
    return secured(response);
  }

  // docs/PLATFORM-2.0.md §20 — `twings.app/@handle` (a bio link, a DM) opens the creative's page in
  // the reader's language. Temporary on purpose: the language is the reader's, not the address's.
  const short = /^\/(?:@|%40)([A-Za-z0-9_]{3,20})\/?$/.exec(rest);
  if (short && ['GET', 'HEAD'].includes(request.method)) {
    const target = new URL(requestUrl);
    target.pathname = localizedPath(locale, `/makers/${short[1]!.toLowerCase()}`);
    return withCookies(NextResponse.redirect(target, 307), response);
  }

  // --- public surface: locale-prefixed, 308 on the unprefixed form --------
  if (urlLocale === null) {
    const target = new URL(requestUrl);
    target.pathname = localizedPath(locale, rest);
    // 308: permanent + method-preserving, so the canonical URL is unambiguous for crawlers.
    return withCookies(NextResponse.redirect(target, 308), response);
  }

  // §3.4: the one public route still shaped per viewer never enters a cache. Indexable, but
  // never stored: the two are independent properties and §3.3/§3.9 ask for both. (The prompt and
  // contest details that shared this branch left with the prompt site, 2026-09-05.)
  if (isPlaybookDetailPath(rest)) {
    response.headers.set('Cache-Control', NO_STORE);
  }

  // A visited prefix is an explicit choice — remember it so the chain short-circuits next time.
  if (cookieLocale !== urlLocale) {
    response.cookies.set(LOCALE_COOKIE, urlLocale, {
      path: '/',
      maxAge: LOCALE_COOKIE_MAX_AGE,
      sameSite: 'lax',
    });
  }

  return response;
}

export const config = {
  // Every request must pass the host boundary; the old exclusions live in bypassConsumerLocale.
  matcher: ['/:path*'],
};
