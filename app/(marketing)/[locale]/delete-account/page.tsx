import type { Metadata } from 'next';
import { DEFAULT_LOCALE, LOCALES, isLocale, type Locale } from '@/lib/i18n/config';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { interpolate } from '@/lib/i18n/format';
import { BUSINESS } from '@/lib/legal/documents';
import { legalHref } from '@/lib/legal/links';
import { ACCOUNT_DELETE_PATH, ACCOUNT_DELETION_REST } from '@/lib/account/links';
import { deletionGraceDays } from '@/lib/account/deletion';
import { localeAlternates } from '@/lib/seo/playbook-metadata';
import { MarketingFooter, MarketingNav } from '@/components/marketing/chrome';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { DeletionFacts } from '@/components/account/deletion';
import { deletionMailto } from '@/components/app/deletion-mailto';

/**
 * `/[locale]/delete-account` — how to delete a TWINGS account, readable without signing in
 * (docs/RUNBOOK-deletion.md). Google Play's listing asks for exactly this URL; Apple's reviewer
 * reaches the same request inside the app at `/account/delete`.
 *
 * STATIC, like the legal pages: nothing on it is viewer-shaped, and a store reviewer has to reach it
 * with no session and no JavaScript. Every promise on it comes from the privacy policy's §3.
 */
export const dynamic = 'force-static';
export const revalidate = 3600;

type Props = { params: Promise<{ locale: string }> };

export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const copy = getDictionary(locale).accountDeletion;
  return {
    // The root layout appends " · TWINGS"; the brand is not repeated in front of it.
    title: copy.metaTitle,
    description: copy.publicDescription,
    alternates: { canonical: `/${locale}${ACCOUNT_DELETION_REST}`, languages: localeAlternates(ACCOUNT_DELETION_REST) },
  };
}

export default async function DeleteAccountPage({ params }: Props) {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  const copy = dict.accountDeletion;
  const days = String(deletionGraceDays());

  return (
    <PersonalIdentity>
      <MarketingNav locale={locale} dict={dict} rest={ACCOUNT_DELETION_REST} initialTheme="light" />
      <main id="main" data-account-deletion-page data-section data-theme="light" className="section">
        <div className="audience-shell pt-28 pb-24 lg:pt-32 lg:pb-28">
          <div className="max-w-detail">
            <p className="text-xs font-medium text-[#71717A]">{copy.eyebrow}</p>
            <h1 className="audience-title mt-4 text-[#09090B]">{copy.publicTitle}</h1>
            <p data-service-definition className="mt-5 text-[0.9375rem] leading-relaxed text-[#52525B]">{interpolate(copy.publicDefinition, { days })}</p>

            <section data-deletion-steps aria-labelledby="deletion-how" className="mt-14">
              <h2 id="deletion-how" className="text-xl font-semibold text-[#09090B]">{copy.howHeading}</h2>
              <ol className="mt-4 list-decimal space-y-2 pl-5 text-[0.9375rem] leading-relaxed text-[#52525B]">
                {copy.howSteps.map((step) => <li key={step}>{step}</li>)}
              </ol>
              <a href={ACCOUNT_DELETE_PATH} data-deletion-signin className="mt-6 inline-flex min-h-12 items-center justify-center rounded-full bg-[#FF58AE] px-6 text-sm font-semibold text-[#09090B] transition-colors duration-[160ms] hover:bg-[#FF389F]">
                {copy.signinCta} →
              </a>
            </section>

            <section data-deletion-mail aria-labelledby="deletion-mail" className="mt-12 border-t border-[#09090B]/[0.08] pt-8">
              <h2 id="deletion-mail" className="text-xl font-semibold text-[#09090B]">{copy.mailHeading}</h2>
              <p className="mt-3 text-[0.9375rem] leading-relaxed text-[#52525B]">{interpolate(copy.mailBody, { email: BUSINESS.email })}</p>
              <a href={deletionMailto(dict.account, null)} className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-[#CC1573] underline-offset-4 hover:underline">
                {copy.mailCta} →
              </a>
            </section>

            <div className="mt-12 border-t border-[#09090B]/[0.08] pt-8">
              <DeletionFacts copy={copy} questions />
            </div>

            <section data-deletion-time aria-labelledby="deletion-time" className="mt-12 border-t border-[#09090B]/[0.08] pt-8">
              <h2 id="deletion-time" className="text-xl font-semibold text-[#09090B]">{copy.timeHeading}</h2>
              <p className="mt-3 text-[0.9375rem] leading-relaxed text-[#52525B]">{interpolate(copy.timeBody, { days })}</p>
              <a href={legalHref(locale, 'privacy')} data-deletion-privacy className="mt-4 inline-block text-sm font-medium text-[#09090B] underline underline-offset-4">
                {copy.privacyLink} →
              </a>
            </section>
          </div>
        </div>
      </main>
      <MarketingFooter locale={locale} dict={dict} />
    </PersonalIdentity>
  );
}
