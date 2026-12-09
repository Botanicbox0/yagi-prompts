import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { brandContext } from '@/components/brand-workspace/context';
import { brandScope } from '@/components/brand-workspace/scope';
import { campaignOpsOpenForViewer } from '@/lib/brands/workspace/campaign-ops';
import { scopedHref } from '@/lib/brands/workspace/selection';
import {
  listAvailableMeetingSlots,
  listOrganizationMeetings,
} from '@/lib/brands/meetings/service';
import { BrandMeetingsClient } from '@/components/brand-workspace/meetings/brand-meetings-client';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const { dict } = await brandContext();
  return { title: dict.campaignOpsV2.meetings.pageTitle };
}

export default async function BrandMeetingsPage({
  searchParams,
}: {
  searchParams: Promise<{ organizationId?: string | string[] }>;
}) {
  const [{ organizationId }, { sql, viewer, verifiedEmail, dict, locale }] = await Promise.all([
    searchParams,
    brandContext(),
  ]);
  if (!sql) notFound();
  const { selection, choice } = await brandScope({ sql, verifiedEmail }, viewer, organizationId);
  if (selection.state === 'unavailable' || !choice || !campaignOpsOpenForViewer(choice)) {
    notFound();
  }

  const canWrite = choice.role === 'owner' || choice.role === 'editor';
  const [slots, listResult] = await Promise.all([
    canWrite ? listAvailableMeetingSlots(sql, { days: 14 }).catch(() => []) : Promise.resolve([]),
    listOrganizationMeetings({ sql, verifiedEmail }, viewer, choice.id),
  ]);

  const meetings = listResult.ok ? listResult.meetings : [];

  return (
    <div data-brand-meetings-page={choice.id}>
      <div className="bw-heading">
        <div>
          <a href={scopedHref('/brand/home', choice)}>← {dict.brandHome.nav.home}</a>
          <h1>{dict.campaignOpsV2.meetings.pageTitle}</h1>
          <p>{dict.campaignOpsV2.meetings.pageSubtitle}</p>
        </div>
      </div>

      <BrandMeetingsClient
        organizationId={choice.id}
        locale={locale === 'en' ? 'en' : 'ko'}
        canWrite={canWrite}
        initialSlots={slots}
        initialMeetings={meetings}
        copy={dict.campaignOpsV2.meetings}
      />
    </div>
  );
}
