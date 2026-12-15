import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { getLocaleFromHeaders } from '@/lib/i18n/server';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { formatDate } from '@/lib/i18n/format';
import { signInHref } from '@/lib/billing/links';
import { IDENTITY_VERIFY_PATH, identityVerifyHref, safeNextPath } from '@/lib/identity/links';
import { loadIdentityGroup } from '@/lib/identity/service';
import { RENDERS_PATH } from '@/lib/renders/share';
import { AppHeader } from '@/components/app/app-header';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { TextSwap } from '@/components/ui/text-swap';
import { startVerificationAction } from './actions';

/**
 * `/identity/verify?next=…` — the one-time face check (docs/TEMPLATES-IA.md §8.2).
 *
 * The page says plainly why it exists (the film engine refuses a real person's photo unless the
 * person has verified), what will happen (a BytePlus page, in English, a minute with the camera),
 * and where the person stands: not yet · in progress (reopen) · done (go back and make) · failed
 * (try again). One form, no JavaScript; the bank's page does the rest.
 */
export const dynamic = 'force-dynamic';

type SearchParams = Record<string, string | string[] | undefined>;
const one = (params: SearchParams, key: string): string | undefined => {
  const value = params[key];
  return typeof value === 'string' ? value : undefined;
};

export default async function VerifyIdentityPage({ searchParams }: { searchParams?: Promise<SearchParams> }) {
  const [locale, viewer, sql, query] = await Promise.all([getLocaleFromHeaders(), getViewer(), getSqlRunner(), searchParams ?? Promise.resolve({} as SearchParams)]);
  const dict = getDictionary(locale);
  const t = dict.identity;
  const requestedNext = safeNextPath(one(query, 'next'));
  const next = requestedNext ?? RENDERS_PATH;
  const result = one(query, 'result');
  const err = one(query, 'err');
  const group = viewer.userId !== null && sql !== null ? await loadIdentityGroup(sql, viewer.userId) : null;
  const status = group?.status ?? 'none';

  const errLine = (() => {
    switch (err) {
      case 'unavailable':
        return t.err.unavailable;
      case 'no_capacity':
        return t.err.no_capacity;
      case 'bank_error':
        return t.err.bank_error;
      case 'already_active':
        return t.err.already_active;
      default:
        return null;
    }
  })();

  return (
    <PersonalIdentity>
    <div data-section data-theme="light" className="section min-h-screen">
      {/* Audit P2-12: switching language keeps the page's return path (the transient
          result/err outcome is not replayed). */}
      <AppHeader locale={locale} dict={dict} rest={identityVerifyHref(requestedNext)} signedIn />

      <main id="main" data-identity-status={status} className="band py-16 lg:py-20">
        <p className="text-xs font-medium text-[#71717A]">{t.eyebrow}</p>

        {viewer.userId === null ? (
          <>
            <h1 className="audience-title mt-4 text-[#09090B]">{t.title}</h1>
            <a href={signInHref(`${IDENTITY_VERIFY_PATH}?next=${encodeURIComponent(next)}`, locale)} className="mt-10 inline-flex min-h-12 items-center justify-center rounded-full bg-[#FF58AE] px-6 text-sm font-semibold text-[#09090B] transition-colors duration-[160ms] hover:bg-[#FF389F]">
              <TextSwap>{dict.auth.signIn} →</TextSwap>
            </a>
          </>
        ) : status === 'active' ? (
          <section data-identity-done>
            <h1 className="audience-title mt-4 text-[#09090B]">{t.doneTitle}</h1>
            <p className="mt-5 max-w-detail text-[0.9375rem] leading-relaxed text-[#52525B]">{t.doneBody}</p>
            {group?.verifiedAt && <p className="mt-3 text-xs text-[#71717A] tabular-nums">{formatDate(group.verifiedAt, locale)}</p>}
            <a href={next} data-identity-back className="mt-10 inline-flex min-h-12 items-center justify-center rounded-full bg-[#FF58AE] px-6 text-sm font-semibold text-[#09090B] transition-colors duration-[160ms] hover:bg-[#FF389F]">
              <TextSwap>{t.backToMake} →</TextSwap>
            </a>
          </section>
        ) : (
          <section>
            <h1 className="audience-title mt-4 text-[#09090B]">{status === 'pending' ? t.pendingTitle : result === 'failed' || status === 'failed' ? t.failedTitle : t.title}</h1>
            <p className="mt-5 max-w-detail text-[0.9375rem] leading-relaxed text-[#52525B]">
              {status === 'pending' ? t.pendingBody : result === 'failed' || status === 'failed' ? t.failedBody : t.body}
            </p>

            <ol className="mt-8 max-w-detail flex flex-col gap-3 border-t border-[#09090B]/[0.08] pt-6 text-sm tabular-nums text-[#09090B]">
              <li>1. {t.steps.camera}</li>
              <li>2. {t.steps.english}</li>
              <li>3. {t.steps.minute}</li>
            </ol>

            {errLine && (
              <p role="status" data-identity-error={err} className="mt-6 max-w-detail rounded-2xl border border-[#CC1573]/30 bg-[#FFF5FA] px-4 py-3 text-[0.95rem] text-[#CC1573]">
                {errLine}
              </p>
            )}

            <div className="mt-8 flex flex-wrap items-center gap-4">
              {status === 'pending' && group?.h5Link && (
                <a href={group.h5Link} data-identity-resume className="inline-flex min-h-12 items-center justify-center rounded-full bg-[#FF58AE] px-6 text-sm font-semibold text-[#09090B] transition-colors duration-[160ms] hover:bg-[#FF389F]">
                  <TextSwap>{t.resume} →</TextSwap>
                </a>
              )}
              <form action={startVerificationAction} data-identity-start>
                <input type="hidden" name="next" value={next} />
                <button type="submit" className={status === 'pending' && group?.h5Link ? 'inline-flex min-h-12 items-center justify-center rounded-full border border-[#E4E4E7] bg-white px-6 text-sm font-medium text-[#09090B] transition-colors duration-[160ms] hover:bg-[#F4F4F5]' : 'inline-flex min-h-12 items-center justify-center rounded-full bg-[#FF58AE] px-6 text-sm font-semibold text-[#09090B] transition-colors duration-[160ms] hover:bg-[#FF389F]'}>
                  <TextSwap>{status === 'pending' ? t.restart : status === 'failed' || result === 'failed' ? t.retry : t.start} →</TextSwap>
                </button>
              </form>
            </div>

            <p className="mt-8 max-w-detail text-xs leading-relaxed text-[#71717A]">{t.privacy}</p>
          </section>
        )}
      </main>
    </div>
    </PersonalIdentity>
  );
}
