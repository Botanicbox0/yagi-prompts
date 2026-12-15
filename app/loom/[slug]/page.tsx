import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { isLoomLabOpen, isLoomLocalStudioAllowed } from '@/lib/loom/access';
import { getLoomStudy } from '@/components/loom/registry';
import { LoomWorkbench } from '@/components/loom/workbench';

export const dynamic = 'force-dynamic';

export default async function LoomStudyPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  if (!isLoomLabOpen()) notFound();
  const { slug } = await params;
  const study = getLoomStudy(slug);
  if (!study) notFound();

  const host = (await headers()).get('host');
  const localStudio = isLoomLocalStudioAllowed(process.env, host);

  return <LoomWorkbench meta={study.meta} localStudio={localStudio} />;
}
