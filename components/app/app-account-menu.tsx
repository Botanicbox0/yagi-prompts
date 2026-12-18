'use client';

import { Suspense, use, type ReactNode } from 'react';
import type { Locale } from '@/lib/i18n/config';
import type { CreatorSession } from '@/lib/auth/observe-creator-session';
import { CreatorAccountView, useCreatorSession, type CreatorAccountLabels } from '@/components/nav/creator-account';
import { useViewerSessionPromise } from './viewer-session';

/**
 * Hides the personal | brand toggle on authenticated personal screens once signed in.
 * Passing `signedIn={true}` from a server page suppresses it immediately on SSR with zero flash.
 */
export function AppAudienceSwitch({
  ariaLabel,
  personalHref,
  brandHref,
  personalLabel,
  brandLabel,
  theme = 'light',
  signedIn,
}: {
  ariaLabel: string;
  personalHref: string;
  brandHref: string;
  personalLabel: string;
  brandLabel: string;
  theme?: 'light' | 'dark';
  signedIn?: boolean;
}) {
  const dark = theme === 'dark';
  const session = useCreatorSession(!signedIn);
  if (signedIn || session.signedIn) return null;

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      data-audience-switch
      className={`flex shrink-0 items-center gap-0.5 rounded-full p-0.5 text-[11px] font-semibold ${
        dark
          ? 'border border-white/[0.1] bg-[#17171C]/90'
          : 'border border-[#09090B]/[0.07] bg-[#F4F4F5]/90'
      }`}
    >
      <a
        href={personalHref}
        aria-current="page"
        data-audience="creator"
        className={`inline-flex h-7 min-h-7 items-center justify-center rounded-full px-2.5 transition-colors sm:px-3 ${
          dark ? 'bg-[#EFEFF1] text-[#09090B]' : 'bg-[#09090B] text-white'
        }`}
      >
        {personalLabel}
      </a>
      <a
        href={brandHref}
        data-audience="brand"
        className={`inline-flex h-7 min-h-7 items-center justify-center rounded-full px-2.5 transition-colors sm:px-3 ${
          dark
            ? 'text-[#EFEFF1]/65 hover:text-[#EFEFF1]'
            : 'text-[#52525B] hover:text-[#09090B]'
        }`}
      >
        {brandLabel}
      </a>
    </div>
  );
}

interface AppAccountMenuProps {
  labels: CreatorAccountLabels;
  signInHref: string;
  rendersCurrent?: boolean;
  mobileLocaleToggle?: ReactNode;
  theme?: 'light' | 'dark';
  locale?: Locale;
}

/** `내 결과물`, with the live count once the session answer brings one. */
function ResultsLink({
  label,
  activeCount,
  rendersCurrent,
  dark,
}: {
  label: string;
  activeCount: number;
  rendersCurrent: boolean;
  dark: boolean;
}) {
  return (
    <a
      href="/renders"
      data-nav-results
      aria-current={rendersCurrent ? 'page' : undefined}
      className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
        rendersCurrent
          ? dark
            ? 'border-[#EFEFF1] bg-[#EFEFF1] text-[#09090B]'
            : 'border-[#09090B] bg-[#09090B] text-white'
          : dark
            ? 'border-white/[0.12] bg-[#17171C] text-[#EFEFF1] hover:border-white/[0.28]'
            : 'border-[#09090B]/15 bg-[#F6F6F7] text-[#09090B] hover:border-[#09090B]/35'
      }`}
    >
      {activeCount > 0 ? (
        <span aria-hidden="true" className={`size-2 animate-pulse rounded-full motion-reduce:animate-none ${dark ? 'bg-[#EFEFF1]' : 'bg-[#09090B]'}`} />
      ) : null}
      <span>{label}</span>
      {activeCount > 0 ? (
        <span
          data-nav-results-count
          className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none font-bold tabular-nums ${dark ? 'bg-[#EFEFF1] text-[#09090B]' : 'bg-[#09090B] text-white'}`}
        >
          {activeCount}
        </span>
      ) : null}
    </a>
  );
}

function AccountMenu({
  labels,
  signInHref,
  rendersCurrent = false,
  mobileLocaleToggle,
  theme = 'light',
  locale = 'ko',
  initial,
}: AppAccountMenuProps & { initial?: CreatorSession }) {
  const dark = theme === 'dark';
  const session = useCreatorSession(true, initial);
  const activeCount = session.signedIn ? (session.activeRenders ?? 0) : 0;
  return (
    <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
      <ResultsLink label={labels.renders} activeCount={activeCount} rendersCurrent={rendersCurrent} dark={dark} />
      <CreatorAccountView
        session={session}
        labels={labels}
        signInHref={signInHref}
        mobileLocaleToggle={mobileLocaleToggle}
        theme={theme}
        locale={locale}
      />
    </div>
  );
}

/** The server's answer has arrived with the page: the menu starts from it. `null` = no verified viewer. */
function ResolvedAccountMenu({
  initialSession,
  ...props
}: AppAccountMenuProps & { initialSession: Promise<CreatorSession | null> }) {
  const initial = use(initialSession);
  return <AccountMenu {...props} {...(initial ? { initial } : {})} />;
}

/**
 * What stands in the account's place until the server's answer streams in, a few milliseconds
 * behind the header: the outline of the account control, never the sign-in button. Same footprint
 * as the control's avatar, so nothing moves when it is replaced.
 */
function PendingAccountMenu({ labels, rendersCurrent = false, theme = 'light' }: AppAccountMenuProps) {
  const dark = theme === 'dark';
  return (
    <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
      <ResultsLink label={labels.renders} activeCount={0} rendersCurrent={rendersCurrent} dark={dark} />
      <span
        data-creator-account-pending
        aria-hidden="true"
        className={`flex min-h-10 items-center rounded-full border p-1 ${
          dark ? 'border-white/[0.12] bg-[#17171C]' : 'border-[#E4E4E7] bg-white'
        }`}
      >
        <span className={`size-8 rounded-full ${dark ? 'bg-white/[0.12]' : 'bg-[#E4E4E7]'}`} />
      </span>
    </div>
  );
}

/**
 * Client island inside the server-rendered AppHeader so authenticated app pages share the same
 * live `내 결과물` badge and profile menu as MarketingNav without leaking session state into caches.
 *
 * `signedIn` comes from AppHeader on pages that are only reached with a session. The island used to
 * start anonymous everywhere, so those pages painted the sign-in button and swapped it for the
 * account menu once `/api/account/session` answered. On those pages it now starts from the server's
 * answer (`components/app/viewer-session.tsx`): the first thing drawn in the account's place is the
 * account, or its outline while the answer streams in. Everywhere else - a page an anonymous
 * visitor can reach, or a render with no `(app)` layout around it - it starts anonymous as before.
 */
export function AppAccountMenu({ signedIn = false, ...props }: AppAccountMenuProps & { signedIn?: boolean }) {
  const initialSession = useViewerSessionPromise();
  if (!signedIn || !initialSession) return <AccountMenu {...props} />;
  return (
    <Suspense fallback={<PendingAccountMenu {...props} />}>
      <ResolvedAccountMenu {...props} initialSession={initialSession} />
    </Suspense>
  );
}
