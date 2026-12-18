import '@/app/globals.css';
import '@/app/(admin)/workspace.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { fontVariables } from '@/app/fonts';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { getRequestLocale } from '@/lib/i18n/server';
import { RegisterServiceWorker } from '@/components/pwa/register-sw';
import { requestSurface } from '@/lib/routing/request-surface';
import { templatesHref } from '@/lib/prompts/links';
import { AppErrorCopyProvider } from '@/components/app/error-copy';
import { ViewerSessionProvider } from '@/components/app/viewer-session';
import { viewerHeaderSession } from '@/lib/auth/header-session';
import { BottomTabs } from '@/components/app/bottom-tabs';
import { TwingsAiConcierge } from '@/components/support/twings-ai-concierge';

/**
 * Root layout for the authenticated app surface (§4: `/library`, `/account`, `/billing/*`).
 * Unprefixed, `noindex`, and dynamic by contract — §3.4 puts every viewer-shaped route on
 * `force-dynamic` + `private, no-store` (middleware sets the header; this sets the render mode).
 */
export const dynamic = 'force-dynamic';

/**
 * F6 — same browser-chrome color as the marketing tree: separate root, same product. `viewport-fit:
 * cover` (docs/PLATFORM-2.0.md §5.2) hands the installed app the whole screen; app/globals.css pads
 * the page by the safe areas.
 */
export const viewport: Viewport = { themeColor: '#ffffff', viewportFit: 'cover' };

/**
 * A separate root layout means nothing is inherited from the marketing group — including the
 * `<title>`. Without this the browser tab on `/account` reads as a bare URL. The brand token comes
 * from the dictionary (`meta.siteName`), the one place M7 renamed.
 */
export async function generateMetadata(): Promise<Metadata> {
  const dict = getDictionary(await getRequestLocale());
  return {
    title: { default: dict.meta.siteName, template: `%s · ${dict.meta.siteName}` },
    robots: { index: false, follow: false },
    appleWebApp: { capable: true, title: dict.meta.siteName, statusBarStyle: 'default' },
  };
}

/**
 * `getRequestLocale`, not `getLocaleFromHeaders`: the header exists only where middleware ran,
 * and `/auth/open-in-browser` (F1) skips middleware session refresh after its host check. The full
 * chain reads the same cookie middleware would have — identical answers on every middleware-
 * covered route, and the right `<html lang>` on the one that is not.
 */
export default async function AppRootLayout({ children }: { children: ReactNode }) {
  const locale = await getRequestLocale();
  const { workspace } = await requestSurface();
  const { appError, appShell } = getDictionary(locale);
  return (
    <html lang={locale} className={fontVariables} data-workspace-admin={workspace || undefined}>
      <head>
        <link rel="stylesheet" href="/fonts/geist/geist.css" />
        <link rel="stylesheet" href="/fonts/pretendard/pretendard-dynamic-subset.css" />
        <link rel="stylesheet" href="/fonts/pretendard/pretendard-hangul-mono.css" />
      </head>
      <body>
        <AppErrorCopyProvider copy={{ locale, ...appError, homeHref: templatesHref(locale, 'video') }}>
          {/* Not awaited: the header's account island reads it with `use()`, so it streams in behind the
              header instead of holding the page (components/app/viewer-session.tsx). */}
          <ViewerSessionProvider session={workspace ? Promise.resolve(null) : viewerHeaderSession()}>
            {children}
          </ViewerSessionProvider>
        </AppErrorCopyProvider>
        {!workspace && <RegisterServiceWorker />}
        {!workspace && <TwingsAiConcierge locale={locale} />}
        {!workspace && <BottomTabs locale={locale} labels={appShell.tabs} />}
      </body>
    </html>
  );
}
