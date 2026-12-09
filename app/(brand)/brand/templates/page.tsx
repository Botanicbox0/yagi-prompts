import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { brandContext } from '@/components/brand-workspace/context';
import { brandScope } from '@/components/brand-workspace/scope';
import { campaignOpsOpenForViewer } from '@/lib/brands/workspace/campaign-ops';
import { scopedHref } from '@/lib/brands/workspace/selection';
import { listOrgTemplatePasses } from '@/lib/brands/templates/service';
import { TemplatePassesView } from '@/components/brand-workspace/templates/template-passes-view';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const { dict } = await brandContext();
  return { title: dict.campaignOpsV2.templates.brandPageTitle };
}

export default async function BrandTemplatesPage({
  searchParams,
}: {
  searchParams: Promise<{ organizationId?: string | string[] }>;
}) {
  const [{ organizationId }, { sql, viewer, verifiedEmail, dict, locale, brandHost }] = await Promise.all([
    searchParams,
    brandContext(),
  ]);
  if (!sql) notFound();
  const { selection, choice } = await brandScope({ sql, verifiedEmail }, viewer, organizationId);
  if (selection.state === 'unavailable' || !choice || !campaignOpsOpenForViewer(choice)) {
    notFound();
  }

  const { passes, contracts } = await listOrgTemplatePasses(sql, choice.id);
  const inviteOrigin = brandHost ? 'https://twings.app' : '';

  return (
    <div data-brand-templates-page={choice.id}>
      <div className="bw-heading">
        <div>
          <a href={scopedHref('/brand/home', choice)}>← {dict.brandHome.nav.home}</a>
          <h1>{dict.campaignOpsV2.templates.brandPageTitle}</h1>
          <p>{dict.campaignOpsV2.templates.brandPageSubtitle}</p>
        </div>
      </div>

      <TemplatePassesView
        organizationId={choice.id}
        locale={locale === 'en' ? 'en' : 'ko'}
        passes={passes}
        contracts={contracts}
        inviteOrigin={inviteOrigin}
        copy={dict.campaignOpsV2.templates}
      />
    </div>
  );
}
