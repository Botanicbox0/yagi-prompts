import { randomUUID } from 'node:crypto';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SoundStudio, type SoundStudioProps } from '@/components/brand-studio/sound/sound-studio';
import { SANDBOXED_CLIENT_ORG_IDS } from '@/lib/brands/features';
import { billingPlanCatalogue } from '@/lib/brands/billing-page-data';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { allowance } from '../ui/fixtures';

const ORG = '00000000-0000-4000-8000-0000000000ac';
const OTHER_ORG = '00000000-0000-4000-8000-0000000000ad';

const mocks = vi.hoisted(() => ({
  studioRouteContext: vi.fn(),
  loadSoundStudio: vi.fn(),
  assertBrandFeature: vi.fn(),
  loadStudioSpine: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  redirect: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));
vi.mock('@/components/brand-workspace/context', () => ({ brandContext: vi.fn() }));
vi.mock('@/components/brand-workspace/scope', () => ({ brandScope: vi.fn() }));
vi.mock('@/components/brand-studio/route-context', () => ({ studioRouteContext: mocks.studioRouteContext }));
vi.mock('@/lib/brand-studio/sound/load', () => ({ loadSoundStudio: mocks.loadSoundStudio }));
vi.mock('@/lib/brand-studio/open-project-server', () => ({ loadStudioSpine: mocks.loadStudioSpine }));
vi.mock('@/lib/brands/entitlements', async () => {
  const actual = await vi.importActual<typeof import('@/lib/brands/entitlements')>('@/lib/brands/entitlements');
  return { ...actual, assertBrandFeature: mocks.assertBrandFeature };
});

describe('/brand/studio/sound composer v2 page gate (B4)', () => {
  const dict = getDictionary('ko');
  const choice = { id: ORG, name: 'Fixture brand', role: 'owner', denied: [] as string[] };

  beforeEach(() => {
    mocks.studioRouteContext.mockReset();
    mocks.loadSoundStudio.mockReset();
    mocks.assertBrandFeature.mockReset();
    mocks.loadStudioSpine.mockReset();
    mocks.loadStudioSpine.mockResolvedValue(null);
    mocks.loadSoundStudio.mockResolvedValue({
      tracks: [],
      jobs: [],
      videos: [],
      allowance: allowance({ capKrw: 50_000, usedKrw: 0 }),
    });
    mocks.assertBrandFeature.mockResolvedValue(undefined);
    mocks.studioRouteContext.mockResolvedValue({
      choice,
      access: { staff: false },
      locale: 'ko',
      dict,
      deps: { sql: {} },
      viewer: { userId: randomUUID() },
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const callPage = async (orgId = ORG) => {
    const StudioSoundPage = (await import('@/app/(brand)/brand/studio/sound/page')).default;
    return (await StudioSoundPage({
      searchParams: Promise.resolve({ organizationId: orgId }),
    })) as ReactElement<SoundStudioProps>;
  };

  it('passes exact 16 props with zero v2 payload or v2 markers when closed (unset, empty, or other org)', async () => {
    vi.stubEnv('BRAND_SOUND_STUDIO', 'on');
    for (const flag of [undefined, '', OTHER_ORG, '*', 'all']) {
      if (flag === undefined) delete process.env.BRAND_SOUND_COMPOSER_V2_ORGS;
      else vi.stubEnv('BRAND_SOUND_COMPOSER_V2_ORGS', flag);

      const element = await callPage();
      expect(element.type).toBe(SoundStudio);
      expect(Object.keys(element.props).sort()).toEqual([
        'audioMaxMb',
        'billingCopy',
        'canCreate',
        'copy',
        'creditsCopy',
        'hrefs',
        'initialAllowance',
        'initialJobs',
        'initialTab',
        'initialTracks',
        'initialVideos',
        'locale',
        'maxMode',
        'organizationId',
        'organizationName',
        'planCatalogue',
      ]);
      expect(element.props.composerV2).toBeUndefined();

      const html = renderToStaticMarkup(element);
      expect(html).not.toContain('data-sound-layout="v2"');
      expect(html).not.toContain('data-sound-composer-v2');
      expect(html).not.toContain('MiniMax Music 3.0');
    }
  });

  it('passes composerV2 with dict.studioSoundV2 and emits data-sound-layout="v2" when org is listed', async () => {
    vi.stubEnv('BRAND_SOUND_STUDIO', 'on');
    vi.stubEnv('BRAND_SOUND_COMPOSER_V2_ORGS', ORG);

    const element = await callPage();
    expect(element.type).toBe(SoundStudio);
    expect(element.props.composerV2).toEqual({ copy: dict.studioSoundV2 });

    const html = renderToStaticMarkup(element);
    expect(html).toContain('data-sound-layout="v2"');
    expect(html).not.toContain('data-sound-composer-open');
  });

  it('still 404s sandboxed and sound-denied organizations even when listed in BRAND_SOUND_COMPOSER_V2_ORGS', async () => {
    const sandboxedOrg = [...SANDBOXED_CLIENT_ORG_IDS][0]!;
    vi.stubEnv('BRAND_SOUND_STUDIO', 'on');
    vi.stubEnv('BRAND_SOUND_COMPOSER_V2_ORGS', `${sandboxedOrg},${ORG}`);

    // Sandboxed org fails studioRouteContext first.
    mocks.studioRouteContext.mockRejectedValueOnce(new Error('NEXT_NOT_FOUND'));
    await expect(callPage(sandboxedOrg)).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mocks.loadSoundStudio).not.toHaveBeenCalled();

    // Sound-denied org fails assertBrandFeature before composerV2 check.
    const { BrandFeatureDenied } = await vi.importActual<typeof import('@/lib/brands/entitlements')>('@/lib/brands/entitlements');
    mocks.assertBrandFeature.mockRejectedValueOnce(new BrandFeatureDenied('sound'));
    await expect(callPage(ORG)).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mocks.loadSoundStudio).not.toHaveBeenCalled();
  });

  it('keeps SoundStudio SSR output free of v2 markers when composerV2 prop is omitted', () => {
    const html = renderToStaticMarkup(
      <SoundStudio
        organizationId={ORG}
        organizationName="Fixture brand"
        locale="ko"
        copy={dict.studioSound}
        billingCopy={dict.brandBilling.customer}
        planCatalogue={billingPlanCatalogue()}
        initialTab="music"
        creditsCopy={dict.brandStudio.credits}
        initialTracks={[]}
        initialJobs={[]}
        initialVideos={[]}
        initialAllowance={allowance({ capKrw: 50_000, usedKrw: 0 })}
        maxMode={false}
        canCreate
        audioMaxMb={20}
        hrefs={{ page: '/brand/studio/sound', compose: '/brand/studio/compose', video: '/brand/studio/video' }}
      />,
    );
    expect(html).not.toContain('data-sound-layout="v2"');
    expect(html).toContain('data-sound-composer-open');
  });
});
