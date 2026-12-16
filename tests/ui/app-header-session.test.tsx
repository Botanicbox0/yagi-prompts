import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AppAccountMenu } from '@/components/app/app-account-menu';
import { AppHeader } from '@/components/app/app-header';
import { ViewerSessionProvider } from '@/components/app/viewer-session';
import type { CreatorAccountLabels } from '@/components/nav/creator-account';
import type { CreatorSession } from '@/lib/auth/observe-creator-session';
import { ko } from '@/messages/ko';

const labels: CreatorAccountLabels = {
  signIn: '로그인',
  profile: '내 프로필',
  accountSettings: '계정 및 구독',
  selfie: '내 얼굴 설정',
  renders: '내 결과물',
  campaigns: '참여 캠페인',
  signOut: '로그아웃',
  menu: '계정 메뉴',
  fallbackName: '회원님',
};

/** A promise React reads synchronously, as it does one that arrived resolved with the page. */
function arrived<T>(value: T): Promise<T> {
  return Object.assign(Promise.resolve(value), { status: 'fulfilled' as const, value });
}
const stillStreaming = () => new Promise<CreatorSession | null>(() => {});

/** What the `(app)` root layout does around every page. */
const inAppLayout = (session: Promise<CreatorSession | null>, page: ReactElement) =>
  renderToStaticMarkup(<ViewerSessionProvider session={session}>{page}</ViewerSessionProvider>);

describe('the app header never paints the sign-in button for a signed-in viewer', () => {
  it('starts from the server answer: the account menu with the name, no sign-in button', () => {
    const html = inAppLayout(
      arrived<CreatorSession | null>({ signedIn: true, displayName: '윤설' }),
      <AppHeader locale="ko" dict={ko} rest="/renders" signedIn />,
    );
    expect(html).toContain('data-creator-account');
    expect(html).toContain('윤설');
    expect(html).toContain('data-nav-results');
    expect(html).not.toContain('data-creator-signin');
    expect(html).not.toContain('data-creator-account-pending');
    expect(html).not.toContain('data-audience-switch');
  });

  it('shows the outline of the account, not the sign-in button, while the answer is still streaming in', () => {
    for (const theme of ['light', 'dark'] as const) {
      const html = inAppLayout(stillStreaming(), <AppHeader locale="ko" dict={ko} rest="/creators/workspace" theme={theme} signedIn />);
      expect(html).toContain('data-creator-account-pending');
      expect(html).toContain('data-nav-results');
      expect(html).not.toContain('data-creator-signin');
      expect(html).not.toContain('data-audience-switch');
    }
    const island = inAppLayout(stillStreaming(), <AppAccountMenu labels={labels} signInHref="/auth/signin" signedIn />);
    expect(island).not.toContain('로그인');
  });

  it('falls back to the sign-in button when the server found no verified viewer (an expired session)', () => {
    const html = inAppLayout(
      arrived<CreatorSession | null>(null),
      <AppAccountMenu labels={labels} signInHref="/auth/signin?next=%2Frenders" signedIn />,
    );
    expect(html).toContain('data-creator-signin');
    expect(html).toContain('next=%2Frenders');
    expect(html).not.toContain('data-creator-account-pending');
  });

  it('keeps starting anonymous on a page that did not say the viewer is signed in, whatever the layout knows', () => {
    const html = inAppLayout(
      arrived<CreatorSession | null>({ signedIn: true, displayName: '윤설' }),
      <AppHeader locale="ko" dict={ko} rest="/campaigns/open" />,
    );
    expect(html).toContain('data-creator-signin');
    expect(html).toContain('data-audience-switch');
    expect(html).not.toContain('윤설');
  });

  it('keeps starting anonymous outside the app layout, where there is no server answer to read', () => {
    const html = renderToStaticMarkup(<AppHeader locale="ko" dict={ko} rest="/renders" signedIn />);
    expect(html).toContain('data-creator-signin');
    expect(html).not.toContain('data-creator-account-pending');
  });
});

describe('the cached marketing tree stays session-free', () => {
  const root = process.cwd();
  function sources(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return sources(path);
      return /\.tsx?$/.test(name) ? [path] : [];
    });
  }
  const importing = (pattern: RegExp) =>
    [join(root, 'components'), join(root, 'app')]
      .flatMap(sources)
      .filter((path) => pattern.test(readFileSync(path, 'utf8')))
      .map((path) => relative(root, path).split(sep).join('/'))
      .sort();

  it('only the app root layout reads the viewer for a first paint, and only the app account island consumes it', () => {
    expect(importing(/from ['"]@\/lib\/auth\/header-session['"]/)).toEqual(['app/(app)/layout.tsx']);
    expect(importing(/\bViewerSessionProvider\b/)).toEqual(['app/(app)/layout.tsx', 'components/app/viewer-session.tsx']);
    expect(importing(/\buseViewerSessionPromise\b/)).toEqual([
      'components/app/app-account-menu.tsx',
      'components/app/viewer-session.tsx',
    ]);
  });

  it('the layout does not wait for the viewer before sending the page', () => {
    const layout = readFileSync(join(root, 'app', '(app)', 'layout.tsx'), 'utf8');
    expect(layout).toContain(
      '<ViewerSessionProvider session={workspace ? Promise.resolve(null) : viewerHeaderSession()}>',
    );
    expect(layout).not.toMatch(/await\s+viewerHeaderSession\(/);
  });

  it('the marketing nav and chrome never render the app header or read the viewer', () => {
    for (const file of [['components', 'nav', 'site-nav.tsx'], ['components', 'marketing', 'chrome.tsx']]) {
      const source = readFileSync(join(root, ...file), 'utf8');
      expect(source).not.toContain('app-header');
      expect(source).not.toContain('viewer-session');
    }
    const marketing = sources(join(root, 'app', '(marketing)')).filter((path) =>
      /components\/app\/(app-header|viewer-session)|auth\/header-session/.test(readFileSync(path, 'utf8')),
    );
    expect(marketing).toEqual([]);
  });
});
