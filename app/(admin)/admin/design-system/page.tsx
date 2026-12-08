import type { Metadata } from 'next';
import { AdminShell } from '@/components/admin/chrome';
import { DesignSystemBoard } from '@/components/admin/design-system/board';
import { promptLabels } from '@/components/prompts/labels';
import { requireAdmin } from '@/lib/auth/viewer';
import { getDictionary, type Dictionary } from '@/lib/i18n/dictionaries';
import { getLocaleFromHeaders } from '@/lib/i18n/server';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const dict = getDictionary(await getLocaleFromHeaders());
  return { title: dict.adminConsole.designSystem.title };
}

export default async function AdminDesignSystemPage() {
  await requireAdmin();
  const locale = await getLocaleFromHeaders();
  const dict = getDictionary(locale);
  const copy = dict.adminConsole.designSystem;
  const uiLocale: 'ko' | 'en' = locale === 'en' ? 'en' : 'ko';

  // Pass only the minimal slice required by MediumTabs so RSC payload stays lean.
  const mediumTabsDict = {
    templates: { tabsLabel: dict.templates.tabsLabel },
    nav: { video: dict.nav.video, image: dict.nav.image },
  } as unknown as Dictionary;

  return (
    <AdminShell dict={dict.admin} locale={locale} active="designSystem">
      <DesignSystemBoard
        locale={uiLocale}
        title={copy.title}
        lede={copy.lede}
        promptLabels={promptLabels(dict)}
        mediumTabsDict={mediumTabsDict}
      />
    </AdminShell>
  );
}
