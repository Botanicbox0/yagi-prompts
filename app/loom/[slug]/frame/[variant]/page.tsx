import { notFound } from 'next/navigation';
import { isLoomLabOpen } from '@/lib/loom/access';
import { LOOM_VARIANT_IDS, type LoomVariantId } from '@/lib/loom/types';
import { getLoomStudy } from '@/components/loom/registry';
import { PersonalIdentity } from '@/components/audience/personal-identity';

export const dynamic = 'force-dynamic';

export default async function LoomVariantFramePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; variant: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!isLoomLabOpen()) notFound();
  const [{ slug, variant: rawVariant }, query] = await Promise.all([params, searchParams]);
  const study = getLoomStudy(slug);
  const variant = rawVariant.toUpperCase() as LoomVariantId;
  if (!study || !LOOM_VARIANT_IDS.includes(variant)) notFound();

  const VariantComponent = study.components[variant];
  const state = typeof query.state === 'string' && query.state.trim() ? query.state.trim() : (study.meta.states[0]?.id ?? 'default');

  return (
    <PersonalIdentity>
      <div data-loom-frame={`${slug}:${variant}`} data-theme={study.meta.theme}>
        <VariantComponent state={state} />
      </div>
    </PersonalIdentity>
  );
}
