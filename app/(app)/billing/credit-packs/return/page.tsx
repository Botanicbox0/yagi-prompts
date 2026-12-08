import { AppHeader } from '@/components/app/app-header';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { CreditPackReturn } from '@/components/freestyle/credit-pack-return';
import { isLocale, type Locale } from '@/lib/i18n/config';
import { getDictionary } from '@/lib/i18n/dictionaries';

export const dynamic = 'force-dynamic';

export default async function CreditPackReturnPage({
  searchParams,
}: {
  searchParams: Promise<{ locale?: string }>;
}) {
  const { locale: rawLocale } = await searchParams;
  const locale: Locale = isLocale(rawLocale) ? rawLocale : 'ko';
  const dict = getDictionary(locale);

  return (
    <PersonalIdentity>
      <div data-section data-theme="light" className="section min-h-screen">
        <AppHeader locale={locale} dict={dict} rest="/billing/credit-packs/return" />
        <main id="main" className="mx-auto max-w-2xl px-6 py-24">
          <CreditPackReturn locale={locale} />
        </main>
      </div>
    </PersonalIdentity>
  );
}
