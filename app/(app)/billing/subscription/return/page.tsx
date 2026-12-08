import { getViewer } from '@/lib/auth/viewer';
import { getRequestLocale } from '@/lib/i18n/server';
import { isLocale } from '@/lib/i18n/config';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { SubscriptionReturn } from '@/components/billing/subscription-return';
import { NativeStoreSubscription } from '@/components/billing/native-store-subscription';
import { isNativeStoreApp } from '@/lib/mobile/store-bridge';
import { requestStorePlatform } from '@/lib/mobile/store-platform-server';

export const dynamic = 'force-dynamic';
export default async function SubscriptionReturnPage({ searchParams }: { searchParams: Promise<{ locale?: string }> }) {
  const requested = (await searchParams).locale;
  const locale = isLocale(requested) ? requested : await getRequestLocale();
  const platform = await requestStorePlatform();
  if (isNativeStoreApp(platform)) {
    const viewer = await getViewer();
    return <NativeStoreSubscription platform={platform} viewer={viewer} locale={locale} />;
  }
  return <main id="main" className="mx-auto min-h-screen max-w-2xl px-5 py-24 sm:px-8"><SubscriptionReturn locale={locale} copy={getDictionary(locale).creatorSubscription} /></main>;
}
