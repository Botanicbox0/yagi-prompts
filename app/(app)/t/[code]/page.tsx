import { notFound } from 'next/navigation';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { getLocaleFromHeaders } from '@/lib/i18n/server';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { formatDate, interpolate } from '@/lib/i18n/format';
import { signInHref } from '@/lib/billing/links';
import { AppHeader } from '@/components/app/app-header';
import { loadTemplatePassForViewer } from '@/lib/brands/templates/service';
import { TemplatePassClient } from '@/components/campaigns/template-pass-client';

export const dynamic = 'force-dynamic';
export const metadata = {
  robots: { index: false, follow: false },
  referrer: 'no-referrer' as const,
};

export default async function TemplatePassPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const [{ code }, viewer, locale, sql] = await Promise.all([
    params,
    getViewer(),
    getLocaleFromHeaders(),
    getSqlRunner(),
  ]);
  const dict = getDictionary(locale);
  const t = dict.campaignOpsV2.templates.consumer;
  const path = `/t/${encodeURIComponent(code)}`;
  if (!sql) notFound();

  const data = await loadTemplatePassForViewer(sql, code, viewer.userId);
  if (!data) notFound();

  const { pass, expired, seatsFull, contract } = data;
  const signedMeta = contract
    ? interpolate(t.receiptMeta, {
        name: contract.signerName,
        date: formatDate(contract.signedAt, locale) ?? contract.signedAt.slice(0, 10),
      })
    : null;

  return (
    <div data-section data-theme="light" className="section min-h-screen">
      <AppHeader locale={locale} dict={dict} rest={path} />

      <main id="main" className="band py-16 lg:py-20" data-template-pass-page={pass.code}>
        <div className="mx-auto max-w-2xl">
          <p className="font-label text-eyebrow uppercase text-accent">{t.eyebrow}</p>
          <p className="mt-2 font-mono text-xs opacity-60">{pass.organizationName}</p>
          <h1 className="mt-3 font-display text-title font-black uppercase">{pass.title}</h1>

          {expired ? (
            <div className="mt-8 rounded-xl border border-hairline p-6" data-template-pass-expired>
              <h2 className="text-base font-semibold">{t.unavailableTitle}</h2>
            </div>
          ) : !viewer.userId ? (
            <div className="mt-8 rounded-xl border border-hairline p-6" data-template-pass-signin>
              <h2 className="text-lg font-semibold">{t.signInTitle}</h2>
              <p className="mt-3 text-sm leading-relaxed opacity-75">{t.signInBody}</p>
              <a
                href={signInHref(path, locale)}
                className="mt-6 inline-block rounded-full bg-accent px-6 py-3 font-label text-label text-white uppercase"
              >
                {t.signInCta} →
              </a>
            </div>
          ) : seatsFull ? (
            <div className="mt-8 rounded-xl border border-hairline p-6" data-template-pass-full>
              <h2 className="text-lg font-semibold">{t.seatsFullTitle}</h2>
              <p className="mt-2 text-sm opacity-75">{t.seatsFullBody}</p>
            </div>
          ) : (
            <>
              <section className="mt-8 rounded-xl border border-hairline p-6" data-template-pass-contract>
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-hairline pb-4">
                  <div>
                    <p className="font-label text-eyebrow uppercase opacity-60">{t.contractTitle}</p>
                    <h2 className="mt-1 text-lg font-semibold">{pass.contractTitle}</h2>
                  </div>
                  <span className="font-mono text-xs opacity-60">
                    {interpolate(t.contractVersion, { version: pass.contractVersion })}
                  </span>
                </div>
                {pass.usageScope ? (
                  <p className="mt-4 text-xs font-medium opacity-75">
                    {t.usageScope}: {pass.usageScope}
                  </p>
                ) : null}
                <pre className="mt-4 max-h-80 overflow-y-auto whitespace-pre-wrap break-words font-sans text-sm leading-relaxed opacity-85">
                  {pass.contractBody}
                </pre>
              </section>

              <TemplatePassClient
                code={pass.code}
                styleSlug={pass.styleSlug}
                locale={locale}
                copy={t}
                signed={contract ? { signerName: contract.signerName, signedAt: contract.signedAt } : null}
                signedMeta={signedMeta}
              />
            </>
          )}
        </div>
      </main>
    </div>
  );
}
