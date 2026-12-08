import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DEFAULT_LOCALE, LOCALES, isLocale, type Locale } from '@/lib/i18n/config';
import { getDictionary } from '@/lib/i18n/dictionaries';
import {
  ESCROW,
  LEGAL_DOCS,
  LEGAL_EFFECTIVE,
  businessRows,
  isLegalDoc,
  legalDocument,
} from '@/lib/legal/documents';
import { legalHref } from '@/lib/legal/links';
import { MarketingFooter, MarketingNav } from '@/components/marketing/chrome';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { Markdown } from '@/components/playbook/markdown';
import { subscriptionLegalDocument } from '@/lib/creator-subscriptions/legal-projection';
import { cachedSubscriptionTermsApproved } from '@/lib/creator-subscriptions/cached-availability';
import { SUBSCRIPTION_TERMS_VERSION } from '@/lib/creator-subscriptions/legal';
import { singlePurchaseOpen } from '@/lib/flags';

/**
 * `/[locale]/legal/[doc]` — 이용약관 · 환불정책 · 개인정보처리방침.
 *
 * STATIC and indexable, and both of those are requirements rather than preferences: a payment
 * provider's merchant review (and 전자상거래법 §21) expects these to be reachable by anyone at a
 * stable URL, without a session and without JavaScript. There is nothing viewer-shaped on the page,
 * so it is prerendered for every locale × document at build time.
 *
 * One route for three documents: they share a frame, a seller block and an effective date, and
 * three near-identical page files would be three places for that frame to drift.
 */
export const dynamic = 'force-static';
export const revalidate = 3600;

interface RouteParams {
  params: Promise<{ locale: string; doc: string }>;
}

export function generateStaticParams() {
  return LOCALES.flatMap((locale) => LEGAL_DOCS.map((doc) => ({ locale, doc })));
}

export async function generateMetadata({ params }: RouteParams): Promise<Metadata> {
  const { locale: rawLocale, doc } = await params;
  const locale: Locale = isLocale(rawLocale) ? rawLocale : DEFAULT_LOCALE;
  if (!isLegalDoc(doc)) return {};
  const document = subscriptionLegalDocument(doc, locale, await cachedSubscriptionTermsApproved(), { singlePurchase: singlePurchaseOpen() });
  const rest = `/legal/${doc}`;
  return {
    title: document.title,
    description: document.summary,
    alternates: {
      canonical: `/${locale}${rest}`,
      languages: { en: `/en${rest}`, ko: `/ko${rest}`, 'x-default': `/en${rest}` },
    },
  };
}

export default async function LegalPage({ params }: RouteParams) {
  const { locale: rawLocale, doc } = await params;
  const locale: Locale = isLocale(rawLocale) ? rawLocale : DEFAULT_LOCALE;
  if (!isLegalDoc(doc)) notFound();

  const dict = getDictionary(locale);
  const termsApproved = await cachedSubscriptionTermsApproved();
  // While a template can still be bought one at a time, the single-purchase articles stay and the monthly terms follow them.
  const document = subscriptionLegalDocument(doc, locale, termsApproved, { singlePurchase: singlePurchaseOpen() });
  const rows = businessRows(locale);

  return (
    <PersonalIdentity>
      <MarketingNav locale={locale} dict={dict} rest={`/legal/${doc}`} initialTheme="light" />

      <main id="main" data-section data-theme="light" data-subscription-legal-status={doc === 'privacy' && !termsApproved ? undefined : termsApproved ? 'approved' : 'preparing'} className="section">
        <div className="audience-shell pt-28 pb-24 lg:pt-32 lg:pb-28">
          <div className="max-w-detail">
            <p className="text-xs font-medium text-[#71717A]">{dict.legal.eyebrow}</p>
            <h1 className="audience-title mt-4 text-[#09090B]">
              {document.title}
            </h1>
            <p className="mt-5 text-[0.9375rem] leading-relaxed text-[#52525B]">{document.summary}</p>
            <p className="mt-3 text-xs font-medium text-[#71717A] tabular-nums">
              {termsApproved ? dict.legal.baseEffective : dict.legal.effective} {LEGAL_EFFECTIVE}
            </p>
            {termsApproved && <p data-subscription-legal-version className="mt-2 text-xs text-[#71717A] tabular-nums">{dict.legal.subscriptionVersion} · {SUBSCRIPTION_TERMS_VERSION}</p>}

            {/* The sibling documents, so a reviewer reaches all three from any one of them. */}
            <nav aria-label={dict.legal.eyebrow} className="mt-8 flex flex-wrap gap-2">
              {LEGAL_DOCS.map((name) => (
                <a
                  key={name}
                  href={legalHref(locale, name)}
                  data-legal-link={name}
                  aria-current={name === doc ? 'page' : undefined}
                  className={[
                    'inline-flex min-h-10 items-center rounded-full border px-4 text-xs font-semibold transition-colors duration-[160ms]',
                    name === doc
                      ? 'border-[#09090B] bg-[#09090B] text-white'
                      : 'border-[#E4E4E7] bg-white text-[#09090B] hover:border-[#D4D4D8] hover:bg-[#F4F4F5]',
                  ].join(' ')}
                >
                  {legalDocument(name, locale).title}
                </a>
              ))}
            </nav>

            <article data-legal-body className="mt-12">
              <Markdown source={document.body} />
            </article>

            {/* 전자상거래법 §21 — the seller block, identical under every document. */}
            <section data-business-info className="mt-16 border-t border-[#09090B]/[0.08] pt-8">
              <h2 className="text-base font-semibold text-[#09090B]">{dict.legal.businessHeading}</h2>
              <dl className="mt-5 grid gap-x-8 gap-y-2.5 text-sm sm:grid-cols-[auto_1fr] tabular-nums">
                {rows.map(([label, value]) => (
                  <div key={label} className="contents">
                    <dt className="text-[#71717A]">{label}</dt>
                    <dd className="text-[#09090B]">{value}</dd>
                  </div>
                ))}
              </dl>

              {/* 전자상거래법 §13 — the escrow enrolment is shown, and the mark opens the bank's own record. */}
              <a
                href={ESCROW.href}
                target="_blank"
                rel="noopener noreferrer"
                data-escrow-mark
                className="mt-6 inline-flex items-center gap-4 text-[#52525B] transition-opacity duration-[160ms] hover:opacity-100"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- the bank hosts the mark */}
                <img src={ESCROW.mark} alt={dict.legal.escrowAlt} width={60} height={60} className="rounded-lg" />
                <span className="max-w-[26rem] text-xs leading-relaxed text-[#52525B]">
                  {dict.legal.escrowMark}
                </span>
              </a>
            </section>
          </div>
        </div>
      </main>

      <MarketingFooter locale={locale} dict={dict} />
    </PersonalIdentity>
  );
}
