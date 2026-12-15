import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { SCREEN_ATLAS } from '@/lib/design/screen-atlas';
import { isLoomLabOpen, isLoomLocalStudioAllowed } from '@/lib/loom/access';
import { readLoomReviewsStore } from '@/lib/loom/reviews-store';
import { listLoomStudies } from '@/components/loom/registry';
import { LoomCommandCenter, type LoomCenterTab } from '@/components/loom/command-center';

export const dynamic = 'force-dynamic';

const VALID_TABS = new Set<LoomCenterTab>(['studies', 'atlas', 'engine', 'system']);

async function readResolvedSamplePaths(): Promise<Record<string, string>> {
  try {
    const raw = await readFile(join(process.cwd(), 'docs', 'design', 'atlas-shots', 'manifest.json'), 'utf8');
    const parsed = JSON.parse(raw) as { resolvedSamplePaths?: Record<string, string> };
    return parsed.resolvedSamplePaths && typeof parsed.resolvedSamplePaths === 'object'
      ? parsed.resolvedSamplePaths
      : {};
  } catch {
    return {};
  }
}

export default async function LoomIndexPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  if (!isLoomLabOpen()) notFound();
  const params = searchParams ? await searchParams : {};
  const rawTab = typeof params.tab === 'string' ? params.tab : 'studies';
  const initialTab: LoomCenterTab = VALID_TABS.has(rawTab as LoomCenterTab)
    ? (rawTab as LoomCenterTab)
    : 'studies';

  const studies = listLoomStudies();
  const host = (await headers()).get('host');
  const localStudio = isLoomLocalStudioAllowed(process.env, host);
  const reviewsStore = readLoomReviewsStore();
  const resolvedSamplePaths = await readResolvedSamplePaths();

  return (
    <LoomCommandCenter
      initialTab={initialTab}
      studies={studies}
      screens={SCREEN_ATLAS}
      initialReviewsStore={reviewsStore}
      resolvedSamplePaths={resolvedSamplePaths}
      localStudio={localStudio}
    />
  );
}
