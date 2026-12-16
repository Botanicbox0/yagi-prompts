'use client';

import type { ReactNode } from 'react';
import type { Locale } from '@/lib/i18n/config';
import { CreatorAccountView, useCreatorSession, type CreatorAccountLabels } from '@/components/nav/creator-account';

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

/**
 * Client island inside the server-rendered AppHeader so authenticated app pages share the same
 * live `내 결과물` badge and profile menu as MarketingNav without leaking session state into caches.
 */
export function AppAccountMenu({
  labels,
  signInHref,
  rendersCurrent = false,
  mobileLocaleToggle,
  theme = 'light',
  locale = 'ko',
}: {
  labels: CreatorAccountLabels;
  signInHref: string;
  rendersCurrent?: boolean;
  mobileLocaleToggle?: ReactNode;
  theme?: 'light' | 'dark';
  locale?: Locale;
}) {
  const dark = theme === 'dark';
  const session = useCreatorSession(true);
  const activeCount = session.signedIn ? (session.activeRenders ?? 0) : 0;
  return (
    <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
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
        <span>{labels.renders}</span>
        {activeCount > 0 ? (
          <span
            data-nav-results-count
            className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none font-bold tabular-nums ${dark ? 'bg-[#EFEFF1] text-[#09090B]' : 'bg-[#09090B] text-white'}`}
          >
            {activeCount}
          </span>
        ) : null}
      </a>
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
