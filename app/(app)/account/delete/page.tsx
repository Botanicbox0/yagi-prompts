import { redirect } from 'next/navigation';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { getLocaleFromHeaders } from '@/lib/i18n/server';
import { interpolate } from '@/lib/i18n/format';
import { BUSINESS } from '@/lib/legal/documents';
import { ACCOUNT_DELETE_PATH } from '@/lib/account/links';
import {
  deletionGraceDays,
  deletionHolds,
  deletionReady,
  openDeletionRequest,
  type DeletionHold,
  type DeletionRequest,
} from '@/lib/account/deletion';
import { AppHeader } from '@/components/app/app-header';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { DeletionFacts, DeletionHoldNotice, DeletionRequestStatus, deletionFlash } from '@/components/account/deletion';
import { deletionMailto } from '@/components/app/deletion-mailto';
import { cancelDeletion, requestDeletion } from './actions';

/**
 * `/account/delete` — the confirmation step of self-serve account deletion (docs/RUNBOOK-deletion.md;
 * Apple 5.1.1(v), Google Play's account-deletion policy). What goes, what stays, what would hold the
 * deletion back, one box and one button. No JavaScript: the form posts to a server action.
 *
 * Before 0064 is applied the page offers the mail request the account page always had, so the store
 * builds never show a dead end.
 */
export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false } };

type SearchParams = Record<string, string | string[] | undefined>;

export default async function AccountDeletePage({ searchParams }: { searchParams?: Promise<SearchParams> }) {
  const viewer = await getViewer();
  if (!viewer.userId) redirect(`/auth/choose?next=${encodeURIComponent(ACCOUNT_DELETE_PATH)}`);
  const [locale, params] = await Promise.all([getLocaleFromHeaders(), searchParams ?? Promise.resolve({} as SearchParams)]);
  const dict = getDictionary(locale);
  const copy = dict.accountDeletion;

  let ready = false;
  let open: DeletionRequest | null = null;
  let hold: DeletionHold[] = [];
  try {
    const sql = await getSqlRunner();
    if (sql && (await deletionReady(sql))) {
      ready = true;
      const [request, holds] = await Promise.all([openDeletionRequest(sql, viewer.userId), deletionHolds(sql, viewer.userId)]);
      open = request;
      // Read fresh on every view: a render that finished since the request no longer shows as a reason.
      hold = [...holds.wait, ...holds.review];
      if (open) open = { ...open, hold };
    }
  } catch { /* An unreachable database reads as "not ready": the mail request still works. */ }

  const flash = deletionFlash(copy, params.deletion);
  const days = String(deletionGraceDays());
  const state = !ready ? 'unavailable' : open ? open.status : 'form';

  return (
    <PersonalIdentity>
    <div data-section data-theme="light" className="section min-h-screen">
      <AppHeader locale={locale} dict={dict} rest={ACCOUNT_DELETE_PATH} signedIn />
      <main id="main" data-account-delete data-deletion-state={state} data-deletion-grace-days={days} className="mx-auto w-full max-w-2xl px-4 py-10 sm:px-8 sm:py-14">
        <p className="text-xs font-medium text-[#71717A]">{copy.eyebrow}</p>
        <h1 className="audience-title mt-3 text-[#09090B]">{open ? copy.requestedTitle : copy.title}</h1>
        {!open && <p className="mt-4 text-[0.9375rem] leading-relaxed text-[#52525B]">{interpolate(copy.lede, { days })}</p>}

        {flash && (
          <p role={flash.tone === 'error' ? 'alert' : 'status'} data-deletion-flash={flash.tone} className={`mt-6 text-sm ${flash.tone === 'error' ? 'text-accent' : ''}`}>
            {flash.text}
          </p>
        )}

        {open ? (
          <div className="mt-8">
            <DeletionRequestStatus copy={copy} locale={locale} request={open} cancel={cancelDeletion} titled={false} />
          </div>
        ) : (
          <>
            <div className="mt-10">
              <DeletionFacts copy={copy} />
            </div>
            <div className="mt-8">
              <DeletionHoldNotice copy={copy} hold={hold} />
            </div>
            {ready ? (
              <form action={requestDeletion} data-deletion-confirm className="mt-10 border-t border-hairline pt-8">
                <label htmlFor="deletion-confirm" className="flex items-start gap-3">
                  <input
                    id="deletion-confirm"
                    type="checkbox"
                    name="confirm"
                    value="yes"
                    required
                    className="mt-1 h-5 w-5 shrink-0"
                    style={{ accentColor: 'var(--accent)' }}
                  />
                  <span className="text-[0.9375rem] leading-relaxed">{interpolate(copy.confirmLabel, { days })}</span>
                </label>
                <button type="submit" className="mt-6 inline-flex min-h-12 items-center justify-center rounded-full bg-[#09090B] px-6 text-sm font-semibold text-white transition-colors duration-[160ms] hover:bg-[#27272A]">
                  {copy.submit}
                </button>
              </form>
            ) : (
              <div className="mt-10 border-t border-hairline pt-8">
                <p className="text-[0.9375rem] leading-relaxed">{interpolate(copy.errUnavailable, { email: BUSINESS.email })}</p>
                <a href={deletionMailto(dict.account, viewer.email)} data-deletion-mail className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-[#CC1573] underline-offset-4 hover:underline">
                  {copy.mailCta} →
                </a>
              </div>
            )}
          </>
        )}

        <p className="mt-10 text-sm"><a href="/account" className="inline-flex min-h-11 items-center underline underline-offset-4">← {copy.back}</a></p>
      </main>
    </div>
    </PersonalIdentity>
  );
}
