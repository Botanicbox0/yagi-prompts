'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { TwingsLogo } from '@/components/brand/twings-mark';
import { TextSwap } from '@/components/ui/text-swap';
import { useScroll } from '@/components/motion/scroll-provider';
import { type SectionTheme } from '@/lib/motion/geometry';
import type { Audience } from '@/lib/navigation/audience';
import { isPublicNavCurrent } from '@/lib/navigation/public-state';
import { CreatorAccountView, useCreatorSession, type CreatorAccountLabels } from './creator-account';
import { IDENTITY_SELFIE_PATH } from '@/lib/identity/links';
import { CREATOR_WORKSPACE_PATH } from '@/lib/creator-platform/links';
import { postEditorHref } from '@/lib/posts/links';

/**
 * The fixed 64px audience navigation stays white so both public experiences have one stable door.
 *   · Server HTML stays session-free. CreatorAccount reads a private session projection after
 *     hydration, so names never enter the shared marketing cache.
 *   · Below 1024 the links collapse into an accessible overlay menu.
 */

export interface NavLabels {
  brand: string;
  signIn: string;
  menu: string;
  close: string;
  primary: string;
  skipToContent: string;
}

export interface NavLink {
  href: string;
  label: string;
}

export function SiteNav({
  locale,
  labels,
  links,
  signInNext,
  localeToggle,
  initialTheme = 'light',
  scrollToLight = false,
  audience = 'creator', modes = [], audienceLabel, signInHref: explicitSignInHref, primary, accountLabels,
}: {
  locale: string;
  labels: NavLabels;
  /**
   * §13.2 — the nav's contents are decided by the SERVER (`components/marketing/chrome.tsx`), which
   * is where `PLAYBOOKS_IN_NAV` lives. Passing the resolved list keeps this client component free
   * of product policy and keeps the flag a one-line change in one file.
   */
  links: NavLink[];
  /** Where a sign-in returns to. `/prompts` is the v1.5 home; `/library` was the v1 one. */
  signInNext: string;
  localeToggle: ReactNode;
  initialTheme?: SectionTheme;
  scrollToLight?: boolean;
  audience?: Audience;
  modes?: Array<{ id: Audience; href: string; label: string }>;
  audienceLabel?: string;
  signInHref?: string;
  primary?: NavLink;
  accountLabels?: CreatorAccountLabels;
}) {
  const [scrolled, setScrolled] = useState(false);
  const [pastHero, setPastHero] = useState(false);
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const [hash, setHash] = useState('');
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const { lenis } = useScroll();
  const creatorSession = useCreatorSession(audience === 'creator');
  const current = (link: NavLink) => isPublicNavCurrent(link.href, pathname, hash);

  useEffect(() => {
    const restore = () => setHash(window.location.hash);
    restore();
    window.addEventListener('hashchange', restore);
    window.addEventListener('popstate', restore);
    return () => { window.removeEventListener('hashchange', restore); window.removeEventListener('popstate', restore); };
  }, [pathname]);

  // --- hairline appears once the page has moved (§4) -----------------------
  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 8);
      if (scrollToLight) setPastHero(window.scrollY > 440);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [scrollToLight]);

  // --- overlay menu: lock the scroller, close on Escape --------------------
  useEffect(() => {
    if (!open) return;
    lenis?.stop();
    document.documentElement.style.overflow = 'hidden';
    closeButtonRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
      if (event.key === 'Tab') {
        const controls = overlayRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])');
        if (!controls?.length) return;
        const first = controls[0]; const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.documentElement.style.overflow = '';
      lenis?.start();
      menuButtonRef.current?.focus();
    };
  }, [open, lenis]);

  // A resize past the overlay breakpoint must not leave a stuck, invisible dialog.
  useEffect(() => {
    if (!open) return;
    const onResize = () => {
      if (window.innerWidth >= 1024) setOpen(false);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [open]);

  const isCreator = audience === 'creator';
  const isObsidian = isCreator && initialTheme === 'dark' && !(scrollToLight && pastHero);
  const navTheme: 'light' | 'dark' = isObsidian ? 'dark' : 'light';
  const signInHref = explicitSignInHref ?? `/auth/signin?next=${encodeURIComponent(signInNext)}&locale=${locale}`;
  const modeLinks = (
    <div
      role="group"
      aria-label={audienceLabel}
      data-audience-switch
      className={
        isCreator
          ? `flex shrink-0 items-center gap-0.5 rounded-full p-0.5 text-[11px] font-semibold ${
              isObsidian
                ? 'border border-white/[0.1] bg-[#17171C]/90'
                : 'border border-[#09090B]/[0.07] bg-[#F4F4F5]/90'
            }`
          : 'flex shrink-0 items-center gap-0.5 rounded-full border border-hairline p-0.5 text-[11px] font-medium'
      }
    >
      {modes.map((mode) => (
        <a
          key={mode.id}
          href={mode.href}
          aria-current={mode.id === audience ? 'page' : undefined}
          data-audience={mode.id}
          className={
            isCreator
              ? `inline-flex h-7 min-h-7 items-center justify-center rounded-full px-2.5 transition-colors sm:px-3 ${
                  mode.id === audience
                    ? isObsidian
                      ? 'bg-[#EFEFF1] text-[#09090B]'
                      : 'bg-[#09090B] text-white'
                    : isObsidian
                      ? 'text-[#EFEFF1]/65 hover:text-[#EFEFF1]'
                      : 'text-[#52525B] hover:text-[#09090B]'
                }`
              : `inline-flex h-7 min-h-7 items-center justify-center rounded-full px-2.5 transition-colors sm:px-3 ${
                  mode.id === audience ? 'bg-black text-white' : 'hover:bg-black/5'
                }`
          }
        >
          {mode.label}
        </a>
      ))}
    </div>
  );

  return (
    <>
      <a
        href="#main"
        className={`${isCreator ? (isObsidian ? 'bg-[#101013] text-[#EFEFF1]' : 'bg-white text-[#09090B]') : 'bg-white text-accent'} sr-only px-4 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60]`}
      >
        {labels.skipToContent}
      </a>

      <header
        data-theme={navTheme}
        data-audience-nav={audience}
        className={[
          'fixed inset-x-0 top-0 z-50 h-16',
          isCreator
            ? isObsidian
              ? scrolled
                ? 'border-b border-white/[0.08] bg-[#08080A]/90 text-[#EFEFF1] backdrop-blur-[16px] backdrop-saturate-[1.4]'
                : 'border-b border-white/[0.06] bg-[#08080A]/90 text-[#EFEFF1] backdrop-blur-[16px] backdrop-saturate-[1.4]'
              : scrolled
                ? 'border-b border-[#09090B]/[0.08] bg-white/84 text-on-surface backdrop-blur-[16px] backdrop-saturate-[1.4]'
                : 'border-b border-transparent bg-white/84 text-on-surface backdrop-blur-[16px] backdrop-saturate-[1.4]'
            : scrolled
              ? 'border-b border-hairline bg-surface text-on-surface'
              : 'border-b border-transparent bg-surface text-on-surface',
        ].join(' ')}
      >
        <nav
          aria-label={labels.primary}
          className="mx-auto flex h-full max-w-shell items-center justify-between gap-2 px-4 sm:px-gutter"
        >
          {/* No aria-label: the wordmark's own `aria-label` IS the accessible name (2026-08-16 —
              the mark became the logotype, so the text beside it would have been the same word
              twice). Magnific-inspired left cluster: authoritative 20px lockup + left-aligned primary nav. */}
          <div className="flex min-w-0 items-center gap-6 xl:gap-9">
            <a
              href={audience === 'brand' ? `/${locale}/brands` : `/${locale}`}
              className={`flex min-h-10 shrink-0 items-center ${isObsidian ? 'text-[#EFEFF1]' : ''}`}
              title={labels.brand}
            >
              <TwingsLogo size={20} className="[&_[data-twings-mark]]:hidden min-[360px]:[&_[data-twings-mark]]:inline-block" />
            </a>
            <div className="hidden items-center gap-6 lg:flex xl:gap-7">
              {links.map((link) => {
                const isDirectStudio = isCreator && link.href.endsWith('/direct');
                return (
                  <a
                    key={link.href}
                    href={link.href}
                    aria-current={current(link) ? (link.href.includes('#') ? 'location' : 'page') : undefined}
                    className={
                      isCreator
                        ? `relative inline-flex min-h-10 items-center text-[13.5px] tracking-[-0.01em] whitespace-nowrap transition-colors after:pointer-events-none after:absolute after:inset-x-0 after:bottom-1.5 after:h-0.5 after:bg-current after:transition-opacity ${
                            current(link)
                              ? isObsidian
                                ? 'font-semibold text-[#EFEFF1] after:opacity-100'
                                : 'font-semibold text-[#09090B] after:opacity-100'
                              : isObsidian
                                ? 'font-medium text-[#EFEFF1]/70 after:opacity-0 hover:text-[#EFEFF1]'
                                : 'font-medium text-[#52525B] after:opacity-0 hover:text-[#09090B]'
                          }`
                        : `relative inline-flex min-h-10 items-center text-[13.5px] font-medium tracking-[-0.01em] whitespace-nowrap after:pointer-events-none after:absolute after:inset-x-0 after:bottom-1.5 after:h-0.5 after:bg-current after:transition-opacity ${
                            current(link) ? 'text-accent after:opacity-100' : 'after:opacity-0 hover:text-accent'
                          }`
                    }
                  >
                    <TextSwap>{link.label}</TextSwap>
                    {isDirectStudio && (
                      <span
                        aria-hidden="true"
                        data-nav-studio-dot
                        className="ml-1.5 inline-block size-1.5 shrink-0 rounded-full bg-accent-pink"
                      />
                    )}
                  </a>
                );
              })}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5 lg:gap-3">
          {(!isCreator || !creatorSession.signedIn) && modeLinks}
          <div className="hidden items-center gap-3 lg:flex">
            {localeToggle}
            {audience === 'brand' && <a
              href={signInHref}
              className="inline-flex min-h-9 items-center rounded-full border border-current px-4 py-1.5 text-[13px] font-medium"
            >
              <TextSwap>{labels.signIn}</TextSwap>
            </a>}
            {audience === 'brand' && primary && <a href={primary.href} className="inline-flex min-h-9 items-center rounded-full bg-black px-4 py-1.5 text-[13px] font-medium text-white">{primary.label} ↗</a>}
          </div>
          {audience === 'creator' && creatorSession.signedIn && accountLabels && (
            <div className="hidden lg:flex lg:items-center lg:gap-2.5">
              <a
                href="/renders"
                data-nav-results
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  isObsidian
                    ? 'border-white/[0.12] bg-[#17171C] text-[#EFEFF1] hover:border-white/[0.28]'
                    : 'border-[#09090B]/15 bg-[#F4F4F5] text-[#09090B] hover:border-[#09090B]/35'
                }`}
              >
                {(creatorSession.activeRenders ?? 0) > 0 && (
                  <span aria-hidden="true" className="size-2 animate-pulse rounded-full bg-[#FF58AE] motion-reduce:animate-none" />
                )}
                <span>{accountLabels.renders}</span>
                {(creatorSession.activeRenders ?? 0) > 0 && (
                  <span
                    data-nav-results-count
                    className="rounded-full bg-[#FF58AE] px-1.5 py-0.5 text-[10px] leading-none font-bold text-[#09090B] tabular-nums"
                  >
                    {creatorSession.activeRenders}
                  </span>
                )}
              </a>
              <CreatorAccountView session={creatorSession} labels={accountLabels} signInHref={signInHref} theme={navTheme} locale={locale === 'en' ? 'en' : 'ko'} />
            </div>
          )}
          {audience === 'creator' && !creatorSession.signedIn && accountLabels && (
            <div className="hidden lg:block">
              <CreatorAccountView session={creatorSession} labels={accountLabels} signInHref={signInHref} theme={navTheme} locale={locale === 'en' ? 'en' : 'ko'} />
            </div>
          )}

          {audience === 'creator' && creatorSession.signedIn && accountLabels && (
            <a
              href="/renders"
              data-nav-results-mobile
              className={`inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold lg:hidden ${
                isObsidian
                  ? 'border-white/[0.12] bg-[#17171C] text-[#EFEFF1]'
                  : 'border-[#09090B]/15 bg-[#F4F4F5] text-[#09090B]'
              }`}
            >
              {(creatorSession.activeRenders ?? 0) > 0 && (
                <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-[#FF58AE] motion-reduce:animate-none" />
              )}
              <span>{accountLabels.renders}</span>
              {(creatorSession.activeRenders ?? 0) > 0 && (
                <span className="rounded-full bg-[#FF58AE] px-1 py-0.5 text-[10px] leading-none font-bold text-[#09090B] tabular-nums">
                  {creatorSession.activeRenders}
                </span>
              )}
            </a>
          )}

          <button
            type="button"
            ref={menuButtonRef}
            onClick={() => setOpen(true)}
            aria-expanded={open}
            aria-controls="nav-overlay"
            aria-label={audience === 'creator' && creatorSession.signedIn && accountLabels ? `${creatorSession.displayName ?? accountLabels.fallbackName} · ${labels.menu}` : labels.menu}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center text-xs font-medium lg:hidden"
          >
            {audience === 'creator' && creatorSession.signedIn && accountLabels
              ? (
                <span
                  data-creator-mobile-account
                  aria-hidden="true"
                  className={`inline-flex items-center gap-1.5 rounded-full border py-1 pr-2.5 pl-1 ${
                    isObsidian ? 'border-white/[0.12] bg-[#17171C]' : 'border-[#09090B]/15 bg-[#F4F4F5]'
                  }`}
                >
                  <span className="flex size-7 items-center justify-center rounded-full bg-[#FF58AE] text-xs font-bold text-[#09090B]">
                    {Array.from(creatorSession.displayName ?? accountLabels.fallbackName)[0]?.toUpperCase()}
                  </span>
                  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className={`size-3.5 ${isObsidian ? 'text-[#EFEFF1]' : 'text-[#09090B]'}`}>
                    <path d="M2.5 5h11M2.5 8h11M2.5 11h11" />
                  </svg>
                </span>
              )
              : <TextSwap>{labels.menu}</TextSwap>}
          </button>
          </div>
        </nav>
      </header>

      {open && (
        <div
          id="nav-overlay"
          ref={overlayRef}
          role="dialog"
          aria-modal="true"
          aria-label={labels.primary}
          data-theme={navTheme}
          className={`fixed inset-0 z-[55] flex flex-col overflow-y-auto lg:hidden ${
            isObsidian ? 'bg-[#08080A] text-[#EFEFF1]' : 'bg-surface text-on-surface'
          }`}
        >
          <div className="flex h-16 items-center justify-between px-gutter">
            <span className={isCreator ? `text-base font-bold tracking-tight ${isObsidian ? 'text-[#EFEFF1]' : 'text-[#09090B]'}` : 'font-display text-[1.05rem] leading-none font-black uppercase'}>
              {labels.brand}
            </span>
            <button
              ref={closeButtonRef}
              type="button"
              onClick={() => setOpen(false)}
              className={
                isCreator
                  ? `inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-4 py-1.5 text-xs font-semibold ${
                      isObsidian ? 'bg-[#17171C] text-[#EFEFF1]' : 'bg-[#F6F6F7] text-[#09090B]'
                    }`
                  : 'inline-flex min-h-11 min-w-11 items-center justify-center font-label text-eyebrow uppercase'
              }
            >
              <TextSwap>{labels.close}</TextSwap>
            </button>
          </div>

          <div className="flex flex-1 flex-col justify-between px-gutter pt-10 pb-12">
            {(!isCreator || !creatorSession.signedIn) && <div className="mb-8 self-start" onClick={() => setOpen(false)}>{modeLinks}</div>}
            {audience === 'creator' && creatorSession.signedIn && accountLabels && (
              <p className={`mb-6 break-words text-sm font-semibold ${isObsidian ? 'text-[#EFEFF1]/65' : 'text-[#52525B]'}`}>
                {creatorSession.displayName ?? accountLabels.fallbackName}
              </p>
            )}
            <ul className="flex flex-col gap-6">
              {links.map((link) => (
                <li key={link.href}>
                  <a
                    href={link.href}
                    onClick={() => setOpen(false)}
                    aria-current={current(link) ? (link.href.includes('#') ? 'location' : 'page') : undefined}
                    className={`text-[clamp(1.7rem,7vw,3rem)] leading-tight font-semibold tracking-tight ${
                      current(link)
                        ? isCreator
                          ? `${isObsidian ? 'text-[#EFEFF1]' : 'text-[#09090B]'} underline decoration-2 underline-offset-8`
                          : 'text-accent'
                        : isCreator
                          ? isObsidian ? 'text-[#EFEFF1]/65' : 'text-[#52525B]'
                          : ''
                    }`}
                  >
                    <TextSwap>{link.label}</TextSwap>
                  </a>
                </li>
              ))}
              {audience === 'creator' && creatorSession.signedIn && accountLabels && creatorSession.maker?.active && creatorSession.maker.handle ? (
                <li>
                  <a
                    href={`/${locale === 'en' ? 'en' : 'ko'}/makers/${creatorSession.maker.handle}`}
                    onClick={() => setOpen(false)}
                    className="inline-block pt-5 text-lg font-medium underline underline-offset-4"
                  >
                    <TextSwap>{accountLabels.profile}</TextSwap>
                  </a>
                </li>
              ) : null}
              <li>
                <a
                  href={audience === 'creator' && creatorSession.signedIn ? '/account' : signInHref}
                  onClick={() => setOpen(false)}
                  className="inline-block pt-5 text-lg font-medium underline underline-offset-4"
                >
                  <TextSwap>{audience === 'creator' && creatorSession.signedIn && accountLabels ? (accountLabels.accountSettings ?? accountLabels.profile) : labels.signIn}</TextSwap>
                </a>
              </li>
              {audience === 'creator' && creatorSession.signedIn && accountLabels && <>
                <li><a href={IDENTITY_SELFIE_PATH} data-creator-selfie onClick={() => setOpen(false)} className="inline-flex min-h-11 items-center text-lg font-medium">{accountLabels.selfie}</a></li>
                {accountLabels.makerStudio && <li><a href={CREATOR_WORKSPACE_PATH} data-creator-studio onClick={() => setOpen(false)} className="inline-flex min-h-11 items-center text-lg font-medium">{accountLabels.makerStudio}</a></li>}
                {accountLabels.writePost && creatorSession.maker?.active && <li><a href={postEditorHref('new')} data-creator-write-post onClick={() => setOpen(false)} className="inline-flex min-h-11 items-center text-lg font-medium">{accountLabels.writePost}</a></li>}
                <li><a href="/campaigns/mine" onClick={() => setOpen(false)} className="inline-flex min-h-11 items-center text-lg font-medium">{accountLabels.campaigns}</a></li>
                <li><form method="post" action="/auth/signout"><button type="submit" className="min-h-11 text-sm opacity-60">{accountLabels.signOut}</button></form></li>
              </>}
              {audience === 'brand' && primary && <li><a onClick={() => setOpen(false)} href={primary.href} className="inline-flex min-h-12 items-center rounded-full bg-black px-6 text-sm font-medium text-white">{primary.label} ↗</a></li>}
            </ul>
            <div className="pt-10">{localeToggle}</div>
          </div>
        </div>
      )}
    </>
  );
}
