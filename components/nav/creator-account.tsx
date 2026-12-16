'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { IDENTITY_SELFIE_PATH } from '@/lib/identity/links';
import { CREATOR_WORKSPACE_PATH } from '@/lib/creator-platform/links';
import { makerHref } from '@/lib/makers/links';
import { postEditorHref } from '@/lib/posts/links';
import type { Locale } from '@/lib/i18n/config';
import { ANONYMOUS_SESSION, observeCreatorSession, type CreatorSession } from '@/lib/auth/observe-creator-session';
import { publishMakerSession } from '@/lib/makers/session-store';
import { publishLookSession } from '@/lib/template-look/store';

export interface CreatorAccountLabels {
  signIn: string;
  profile: string;
  accountSettings?: string;
  selfie: string;
  renders: string;
  campaigns: string;
  signOut: string;
  menu: string;
  fallbackName: string;
  makerStudio?: string;
  writePost?: string;
}

export function CreatorAccountView({
  session,
  labels,
  signInHref,
  mobileLocaleToggle,
  theme = 'light',
  locale = 'ko',
}: {
  session: CreatorSession;
  labels: CreatorAccountLabels;
  signInHref: string;
  mobileLocaleToggle?: ReactNode;
  theme?: 'light' | 'dark';
  locale?: Locale;
}) {
  const dark = theme === 'dark';
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!session.signedIn) return;
    const close = (event: PointerEvent) => { if (!details.current?.contains(event.target as Node)) details.current?.removeAttribute('open'); };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && details.current?.open) {
        details.current.removeAttribute('open'); details.current.querySelector('summary')?.focus();
      }
    };
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', escape); };
  }, [session.signedIn]);
  if (!session.signedIn) {
    return (
      <a
        data-creator-signin
        href={signInHref}
        className={`inline-flex min-h-9 items-center rounded-full px-4 py-1.5 text-[13px] font-semibold transition-colors ${
          dark
            ? 'bg-[#EFEFF1] text-[#09090B] hover:bg-white'
            : 'bg-[#09090B] text-white hover:bg-[#27272A]'
        }`}
      >
        {labels.signIn}
      </a>
    );
  }
  const name = session.displayName ?? labels.fallbackName;
  const publicMakerHref =
    session.maker?.active && session.maker.handle
      ? makerHref(locale, session.maker.handle)
      : null;
  const itemClass = dark
    ? 'flex min-h-10 items-center justify-between gap-2 rounded-xl px-3 text-[13px] font-medium text-[#EFEFF1] transition-colors hover:bg-white/[0.07]'
    : 'flex min-h-10 items-center justify-between gap-2 rounded-xl px-3 text-[13px] font-medium text-[#09090B] transition-colors hover:bg-[#F4F4F5]';
  const dividerClass = dark ? 'my-1.5 border-t border-white/[0.08]' : 'my-1.5 border-t border-[#09090B]/[0.08]';
  return (
    <details ref={details} data-creator-account className="relative">
      <summary
        aria-label={`${name} · ${labels.menu}`}
        className={`flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-full border p-1 lg:pr-3 [&::-webkit-details-marker]:hidden ${
          dark
            ? 'border-white/[0.12] bg-[#17171C] text-[#EFEFF1]'
            : 'border-[#E4E4E7] bg-white'
        }`}
      >
        <span
          aria-hidden="true"
          className={`relative flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
            dark ? 'bg-[#EFEFF1] text-[#09090B]' : 'bg-[#09090B] text-white'
          }`}
        >
          {Array.from(name)[0]?.toUpperCase()}
          <span className={`absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 bg-[#FF58AE] ${dark ? 'border-[#17171C]' : 'border-white'}`} />
        </span>
        <span className={`hidden max-w-24 truncate text-xs font-medium lg:block ${dark ? 'text-[#EFEFF1]' : 'text-[#09090B]'}`}>{name}</span>
        <span aria-hidden="true" className={`hidden text-xs lg:block ${dark ? 'text-[#EFEFF1]/60' : 'text-[#71717A]'}`}>⌄</span>
      </summary>
      <div
        role="menu"
        className={`absolute right-0 top-full z-[60] mt-2 w-56 rounded-2xl border p-1.5 shadow-lg ${
          dark
            ? 'border-white/[0.12] bg-[#101013] text-[#EFEFF1]'
            : 'border-[#09090B]/[0.09] bg-white text-[#09090B]'
        }`}
      >
        {publicMakerHref ? (
          <a role="menuitem" href={publicMakerHref} data-creator-public-profile className={itemClass}>
            <span>{labels.profile}</span>
            <span className={`max-w-24 truncate text-[11px] font-normal ${dark ? 'text-[#A1A1AA]' : 'text-[#71717A]'}`}>
              @{session.maker?.handle}
            </span>
          </a>
        ) : null}
        <a role="menuitem" href="/account" data-creator-account-settings className={itemClass}>
          <span>{labels.accountSettings ?? labels.profile}</span>
        </a>
        <a role="menuitem" href={IDENTITY_SELFIE_PATH} data-creator-selfie className={itemClass}>
          <span>{labels.selfie}</span>
        </a>

        <div className={dividerClass} />

        {labels.makerStudio && (
          <a role="menuitem" href={CREATOR_WORKSPACE_PATH} data-creator-studio className={itemClass}>
            <span>{labels.makerStudio}</span>
          </a>
        )}
        {labels.writePost && session.maker?.active && (
          <a role="menuitem" href={postEditorHref('new')} data-creator-write-post className={itemClass}>
            <span>{labels.writePost}</span>
          </a>
        )}
        <a role="menuitem" href="/campaigns/mine" className={itemClass}>
          <span>{labels.campaigns}</span>
        </a>

        {mobileLocaleToggle ? (
          <div data-mobile-locale-menu className={`mt-1.5 border-t px-3 py-2 md:hidden ${dark ? 'border-white/[0.08]' : 'border-[#09090B]/[0.08]'}`}>
            {mobileLocaleToggle}
          </div>
        ) : null}
        <form method="post" action="/auth/signout" className={`mt-1.5 border-t pt-1.5 ${dark ? 'border-white/[0.08]' : 'border-[#09090B]/[0.08]'}`}>
          <button
            type="submit"
            className={`flex min-h-10 w-full items-center rounded-xl px-3 text-left text-[13px] font-medium transition-colors ${
              dark ? 'text-[#A1A1AA] hover:bg-white/[0.07] hover:text-[#EFEFF1]' : 'text-[#63636B] hover:bg-[#F4F4F5] hover:text-[#09090B]'
            }`}
          >
            {labels.signOut}
          </button>
        </form>
      </div>
    </details>
  );
}

/**
 * `initial` is what the SERVER already verified for this request (the app header's first paint,
 * `lib/auth/header-session.ts`). The island still asks `/api/account/session` after hydration: that
 * answer adds the live render count, the maker handle and the template style, and replaces this one.
 */
export function useCreatorSession(enabled: boolean, initial: CreatorSession = ANONYMOUS_SESSION) {
  const [session, setSession] = useState<CreatorSession>(initial);
  useEffect(() => {
    if (!enabled) { setSession(ANONYMOUS_SESSION); return; }
    return observeCreatorSession({
      window, document, now: Date.now,
      fetch: signal => fetch('/api/account/session', { signal, credentials: 'same-origin', cache: 'no-store' }),
    }, (next) => {
      setSession(next);
      // docs/PERSONAL-STUDIO.md §3.4.10: the template style islands read this answer instead of asking again.
      publishLookSession(next);
      publishMakerSession(next);
    });
  }, [enabled]);
  return session;
}
