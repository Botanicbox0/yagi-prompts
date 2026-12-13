'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { IDENTITY_SELFIE_PATH } from '@/lib/identity/links';
import { CREATOR_WORKSPACE_PATH } from '@/lib/creator-platform/links';
import { postEditorHref } from '@/lib/posts/links';
import { ANONYMOUS_SESSION, observeCreatorSession, type CreatorSession } from '@/lib/auth/observe-creator-session';
import { publishMakerSession } from '@/lib/makers/session-store';
import { publishLookSession } from '@/lib/template-look/store';

export interface CreatorAccountLabels {
  signIn: string;
  profile: string;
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
}: {
  session: CreatorSession;
  labels: CreatorAccountLabels;
  signInHref: string;
  mobileLocaleToggle?: ReactNode;
  theme?: 'light' | 'dark';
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
        className={`inline-flex min-h-10 items-center rounded-full border px-3 py-2 text-xs font-medium transition-colors sm:px-4 ${
          dark
            ? 'border-white/[0.18] text-[#EFEFF1] hover:border-white/[0.34] hover:bg-white/[0.06]'
            : 'border-current'
        }`}
      >
        {labels.signIn}
      </a>
    );
  }
  const name = session.displayName ?? labels.fallbackName;
  const itemClass = dark
    ? 'flex min-h-11 items-center rounded-xl px-3 text-[#EFEFF1] hover:bg-white/[0.07]'
    : 'flex min-h-11 items-center rounded-xl px-3 hover:bg-black/5';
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
        className={`absolute right-0 top-full z-[60] mt-2 min-w-48 rounded-2xl border p-2 text-sm shadow-lg ${
          dark
            ? 'border-white/[0.12] bg-[#101013] text-[#EFEFF1]'
            : 'border-hairline bg-white'
        }`}
      >
        <a href="/account" className={itemClass}>{labels.profile}</a>
        <a href={IDENTITY_SELFIE_PATH} data-creator-selfie className={itemClass}>{labels.selfie}</a>
        <a href="/renders" className={itemClass}>{labels.renders}</a>
        <a href="/campaigns/mine" className={itemClass}>{labels.campaigns}</a>
        {labels.makerStudio && <a href={CREATOR_WORKSPACE_PATH} data-creator-studio className={itemClass}>{labels.makerStudio}</a>}
        {labels.writePost && session.maker?.active && <a href={postEditorHref('new')} data-creator-write-post className={itemClass}>{labels.writePost}</a>}
        {mobileLocaleToggle ? (
          <div data-mobile-locale-menu className={`mt-1 border-t px-3 py-2 md:hidden ${dark ? 'border-white/[0.08]' : 'border-hairline'}`}>
            {mobileLocaleToggle}
          </div>
        ) : null}
        <form method="post" action="/auth/signout" className={`mt-1 border-t pt-1 ${dark ? 'border-white/[0.08]' : 'border-hairline'}`}>
          <button
            type="submit"
            className={`flex min-h-11 w-full items-center rounded-xl px-3 text-left opacity-70 ${
              dark ? 'text-[#EFEFF1] hover:bg-white/[0.07]' : 'hover:bg-black/5'
            }`}
          >
            {labels.signOut}
          </button>
        </form>
      </div>
    </details>
  );
}

export function useCreatorSession(enabled: boolean) {
  const [session, setSession] = useState<CreatorSession>(ANONYMOUS_SESSION);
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
