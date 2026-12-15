'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react';
import { interpolate } from '@/lib/i18n/format';
import { requestViewerAccessRefresh, serverViewerAccess, subscribeViewerAccess, viewerAccessSnapshot, type ViewerAccess } from '@/lib/twings/viewer-access';

export interface MakeLauncherLabels {
  /** The signed-out reader's one line where a price used to be (founder 2026-10-29). */
  subscribeCta: string;
  /** `{n} credits` — what a signed-in reader spends. */
  credits: string;
  makeCta: string;
  makeCtaClosed: string;
  retryAccess?: string;
}

const CTA = 'audience-button w-full';

interface MakeLauncherProps {
  credits: number | null;
  /** The single-purchase price, shown to everyone until subscriptions open (the terms promise it here). */
  price?: { value: string; label: string } | null;
  signinHref: string;
  labels: MakeLauncherLabels;
  children?: ReactNode;
  /** Above the cost: on a story-first template, "my selfie → this scene" after the recipe. */
  lead?: ReactNode;
  /** The phone bar waits until the reader has scrolled past the box, not while it is still ahead. */
  stickyAfter?: boolean;
}

/**
 * The template page's make box. Until subscriptions open it shows the single-purchase price and a plain
 * make CTA, because the terms promise that price here and Toss review forbids credits on the web (§19.2).
 * After that (founder, 2026-10-29: "가격을 토큰 베이스로", the make panel as a
 * pop-up). No won, no dollar: a signed-out reader sees "Subscribe to make it here", one tap to the
 * free sign-up that comes back to the make sheet; a signed-in reader sees what the template costs in
 * credits and opens the sheet (`#make`, components/templates/make-sheet.tsx). The facts arrive from
 * the server as children. Who the reader is comes from the studio's own access call
 * (lib/twings/viewer-access.ts) — no second request.
 *
 * On a phone the same CTA stays at the thumb while the box is off screen: under 768px, clear of the
 * home indicator, and `data-hide-tabs` so the installed app's tabs step aside. With `stickyAfter`
 * (the box follows the recipe) it waits until the box has gone by: the recipe is read first.
 */
export function MakeLauncher(props: MakeLauncherProps) {
  const access = useSyncExternalStore(subscribeViewerAccess, viewerAccessSnapshot, serverViewerAccess);
  return <MakeLauncherView {...props} access={access} />;
}

/** Stops premature navigation whenever access is still unresolved, even on repeated taps. */
export function handlePendingAccessTap(
  access: ViewerAccess | null,
  waitingAccess: boolean,
  preventDefault: () => void,
  startRefresh: () => void,
): boolean {
  if (access !== null) return false;
  preventDefault();
  if (!waitingAccess) startRefresh();
  return true;
}

/** The launcher for a known (or not yet known: `null`) reader. */
function viewerAccessAttr(access: ViewerAccess | null): 'unknown' | 'error' | 'member' | 'visitor' {
  if (access === null) return 'unknown';
  if (access.error) return 'error';
  return access.signedIn ? 'member' : 'visitor';
}

/** Only show the mobile fixed bottom bar after the reader has scrolled past the launcher CTA. */
export function shouldShowMakeStickyBar(box: 'in' | 'ahead' | 'passed', sheetOpen: boolean): boolean {
  return box === 'passed' && !sheetOpen;
}

export function MakeLauncherView({ credits, price = null, signinHref, labels, children, lead, stickyAfter = false, access }: MakeLauncherProps & { access: ViewerAccess | null }) {
  const boxRef = useRef<HTMLElement>(null);
  const ctaWrapRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<'in' | 'ahead' | 'passed'>('in');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [waitingAccess, setWaitingAccess] = useState(false);

  useEffect(() => {
    const target = ctaWrapRef.current ?? boxRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        setBox(entry.isIntersecting ? 'in' : entry.boundingClientRect.top < 64 ? 'passed' : 'ahead');
      },
      { rootMargin: '-64px 0px 0px 0px', threshold: 0 },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const dialog = document.querySelector<HTMLDialogElement>('dialog[data-make-sheet]');
    if (!dialog) return;
    const sync = () => setSheetOpen(dialog.open);
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(dialog, { attributes: true, attributeFilter: ['open'] });
    dialog.addEventListener('close', sync);
    return () => {
      observer.disconnect();
      dialog.removeEventListener('close', sync);
    };
  }, []);

  useEffect(() => {
    if (!waitingAccess) return;
    if (access !== null) {
      setWaitingAccess(false);
      if (access.signedIn) {
        if (window.location.hash !== '#make') window.history.replaceState(null, '', '#make');
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      } else if (!access.error) {
        window.location.assign(signinHref);
      }
      return;
    }
    const timer = window.setTimeout(() => setWaitingAccess(false), 2000);
    return () => window.clearTimeout(timer);
  }, [access, signinHref, waitingAccess]);

  void stickyAfter;
  const shouldShowSticky = shouldShowMakeStickyBar(box, sheetOpen);
  const boxInView = !shouldShowSticky;

  const accessError = access?.error === true;
  const signedIn = access?.signedIn === true;
  const cost = !price && signedIn && credits !== null ? interpolate(labels.credits, { n: String(credits) }) : null;

  const onPendingClick = (event: MouseEvent<HTMLAnchorElement>) => {
    handlePendingAccessTap(
      access,
      waitingAccess,
      () => event.preventDefault(),
      () => {
        setWaitingAccess(true);
        requestViewerAccessRefresh();
      },
    );
  };

  const cta = (where: 'launcher' | 'sticky') => {
    if (accessError) {
      return (
        <button
          type="button"
          data-make-cta={where}
          data-make-retry
          onClick={() => {
            setWaitingAccess(true);
            requestViewerAccessRefresh();
          }}
          className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-[#09090B] px-6 text-sm font-semibold text-white transition-[background-color,transform] duration-[120ms] hover:bg-[#27272A] active:scale-[0.985]"
        >
          {labels.retryAccess ?? labels.makeCta}
        </button>
      );
    }
    if (signedIn) {
      return <a href="#make" data-make-cta={where} className={CTA}>{access?.live ? labels.makeCta : labels.makeCtaClosed}</a>;
    }
    return (
      <a href={signinHref} data-make-cta={where} data-make-subscribe aria-busy={waitingAccess || undefined} onClick={onPendingClick} className={CTA}>
        {labels.subscribeCta}
      </a>
    );
  };

  return (
    <>
      <section ref={boxRef} data-template-make-launcher data-viewer={viewerAccessAttr(access)} className="mt-6 rounded-[20px] bg-[#F6F6F7] p-5 shadow-none sm:p-6">
        {lead && <div data-make-lead className="mb-5">{lead}</div>}
        {cost && <p data-template-credits className="font-display text-[2rem] leading-none font-bold tabular-nums">{cost}</p>}
        {price && (
          <div className="flex flex-wrap items-center gap-2.5">
            <p data-template-price className="font-display text-[2rem] leading-none font-bold tabular-nums">{price.value}</p>
            <span className="rounded-full bg-white px-2.5 py-1 text-xs font-medium text-[#52525B]">{price.label}</span>
          </div>
        )}
        <div className={cost || price ? 'mt-2.5' : ''}>{children}</div>
        <div ref={ctaWrapRef} className="mt-4">{cta('launcher')}</div>
      </section>
      <div
        data-make-sticky
        data-hide-tabs
        data-make-sticky-state={boxInView ? 'away' : 'shown'}
        aria-hidden={boxInView ? 'true' : undefined}
        inert={boxInView ? true : undefined}
        className={[
          'fixed inset-x-0 bottom-0 z-40 border-t border-[#09090B]/[0.08] bg-white/84 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-[16px] backdrop-saturate-[1.4] md:hidden',
          'transition-transform duration-200 ease-out motion-reduce:transition-none',
          boxInView ? 'translate-y-full' : 'translate-y-0',
        ].join(' ')}
      >
        <div className="mx-auto flex max-w-xl items-center gap-4">
          {cost && <p data-make-sticky-credits className="shrink-0 font-display text-[1.2rem] leading-none font-bold tabular-nums">{cost}</p>}
          {price && <p data-make-sticky-price className="shrink-0 font-display text-[1.2rem] leading-none font-bold tabular-nums">{price.value}</p>}
          <div className="flex-1">{cta('sticky')}</div>
        </div>
      </div>
    </>
  );
}
