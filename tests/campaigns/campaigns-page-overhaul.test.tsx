import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { CampaignCard, CampaignCatalog } from '@/lib/campaigns/catalog';
import { EMPTY_PROMPT_CATALOG, type PromptCard, type PromptCatalog } from '@/lib/prompts/catalog';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { CampaignCardView } from '@/components/campaigns/card';
import { campaignLabels } from '@/components/campaigns/labels';
import { CampaignHeroShowcase, CreatorCampaignHub } from '@/components/campaigns/creator-campaign-hub';
import { CampaignRail, CampaignsEmptyState, CampaignSteps } from '@/components/campaigns/rails';

const mocks = vi.hoisted(() => ({
  getCampaignCatalog: vi.fn<() => Promise<CampaignCatalog>>(),
  getPromptCatalog: vi.fn<() => Promise<PromptCatalog>>(),
}));

vi.mock('@/lib/campaigns/public-catalog', () => ({
  getCampaignCatalog: mocks.getCampaignCatalog,
}));

vi.mock('@/lib/prompts/public-catalog', () => ({
  getPromptCatalog: mocks.getPromptCatalog,
}));

vi.mock('@/components/marketing/chrome', () => ({
  MarketingNav: () => <nav data-mock-nav="true" />,
  MarketingFooter: () => <footer data-mock-footer="true" />,
}));

vi.mock('@/lib/seo/faq-section', () => ({
  FaqSection: ({ placement }: { placement: string }) => <section data-faq-catalog={placement} />,
}));

import CampaignsListingPage from '@/app/(marketing)/[locale]/campaigns/page';
import CampaignDetailPage from '@/app/(marketing)/[locale]/campaigns/[slug]/page';

function makeCampaign(overrides: Partial<CampaignCard> = {}): CampaignCard {
  return {
    id: '00000000-0000-4000-8000-000000000101',
    slug: 'autumn-outerwear-reel',
    status: 'recruiting',
    title: { ko: '가을 아우터 릴스 캠페인', en: 'Autumn Outerwear Reel Campaign' },
    summary: { ko: '정면 사진 1장으로 브랜드 룩북 릴스를 완성하고 게시합니다.', en: 'Star in the brand lookbook reel with one portrait photo.' },
    brief: { ko: '제품 착용 장면이 2초 이상 보이도록 게시해 주세요.', en: 'Keep the outerwear visible for at least 2 seconds.' },
    hostName: 'TWINGS Studio',
    hostKind: 'brand',
    hostUrl: null,
    styleSlug: 'house-runway',
    platforms: ['instagram', 'tiktok'],
    deliverable: 'reel',
    slots: 10,
    slotsTaken: 3,
    applicationsCloseAt: '2026-12-20T09:00:00.000Z',
    postDeadlineAt: '2026-12-30T09:00:00.000Z',
    requirements: { disclosure: true, hashtags: ['twings', 'lookbook'], mentions: ['twings_kr'] },
    publishedAt: '2026-11-28T00:00:00.000Z',
    campaignMode: 'locked_format',
    selectionMode: 'brand_selects',
    participantCap: null,
    reviewTiming: 'post_publish',
    settlementWindowDays: 7,
    measurementMode: 'studio_crawl',
    guidelines: [],
    ...overrides,
  };
}

function makeStyle(): PromptCard {
  return {
    id: '00000000-0000-4000-8000-000000000201',
    slug: 'house-runway',
    title: 'House Runway',
    titleKo: '하우스 런웨이',
    medium: 'video',
    source: 'yagi',
    poster: { src: '/reel/brands/house-runway-1080p.jpg', w: 1080, h: 1920 },
    video: { src: '/reel/brands/house-runway-1080p.mp4', w: 1080, h: 1920 },
  } as PromptCard;
}

describe('campaigns listing & detail overhaul', () => {
  it('verifies every showcase 9:16 reel video and poster exists in public/', () => {
    const assets = [
      'public/reel/brands/house-runway-1080p.mp4',
      'public/reel/brands/house-runway-1080p.jpg',
      'public/reel/landing/v7/feed-blue.mp4',
      'public/reel/landing/v7/feed-blue.jpg',
      'public/reel/campaigns/retro-phone-01.mp4',
      'public/reel/campaigns/retro-phone-01.jpg',
      'public/reel/landing/v7/film-runway.mp4',
      'public/reel/landing/v7/film-runway.jpg',
      'public/reel/landing/entry-zip.mp4',
      'public/reel/landing/entry-zip.jpg',
      'public/reel/campaigns/retro-phone-02.mp4',
      'public/reel/campaigns/retro-phone-02.jpg',
      'public/reel/campaigns/sakuranbo-yunseol.mp4',
      'public/reel/campaigns/sakuranbo-yunseol.jpg',
    ];
    for (const rel of assets) {
      expect(existsSync(join(process.cwd(), rel)), rel).toBe(true);
    }
  });

  it('renders /ko/campaigns and /en/campaigns empty state cleanly with PersonalIdentity, 1 h1, and zero legacy blue/simulator', async () => {
    mocks.getCampaignCatalog.mockResolvedValue({ campaigns: [], totals: { live: 0, recruiting: 0 } });
    mocks.getPromptCatalog.mockResolvedValue(EMPTY_PROMPT_CATALOG);

    for (const locale of ['ko', 'en'] as const) {
      const element = await CampaignsListingPage({ params: Promise.resolve({ locale }) });
      const html = renderToStaticMarkup(element);

      expect(html.match(/<h1\b/g)?.length).toBe(1);
      expect(html).toContain('data-personal-identity');
      expect(html).toContain('data-campaigns');
      expect(html).toContain('data-campaigns-hero');
      expect(html).toContain('data-campaign-hero-media');
      expect(html).toContain('data-creators');
      expect(html).toContain('data-campaigns-empty');
      expect(html).toContain('data-campaigns-empty-cta');
      expect(html).toContain('data-creator-campaign-hub');
      expect(html).toContain('data-campaign-format-preview');
      expect(html).toContain('data-campaign-tracks');
      expect(html).toContain('data-campaign-track="open"');
      expect(html).toContain('data-campaign-track="influencer"');
      expect(html).toContain('data-campaign-steps');
      expect(html).toContain('data-legacy-brand-entry');
      expect(html).toContain('data-faq-catalog="campaign"');
      expect(html).toContain('data-my-campaigns');
      expect(html).toContain('href="/campaigns/open"');
      expect(html).toContain('href="/identity/selfie"');
      expect(html).toContain('data-influencer-soon');
      expect(html).toContain('data-social-coming-soon');
      expect(html).not.toContain('href="/identity/social"');

      // Zero legacy blue, zero YAGI red, zero fake text simulator
      expect(html).not.toMatch(/#3875c5|#3063a7|#f3f7fa|#e8eff7|#ed1e1e/i);
      expect(html).not.toContain('data-campaign-guide-simulator');
    }
  });

  it('renders live recruiting and running campaigns immediately below hero without price leaks on cards', async () => {
    const recruiting = makeCampaign({ slug: 'recruiting-one', status: 'recruiting' });
    const running = makeCampaign({ id: '00000000-0000-4000-8000-000000000102', slug: 'running-one', status: 'running' });
    const style = makeStyle();

    mocks.getCampaignCatalog.mockResolvedValue({
      campaigns: [recruiting, running],
      totals: { live: 2, recruiting: 1 },
    });
    mocks.getPromptCatalog.mockResolvedValue({
      ...EMPTY_PROMPT_CATALOG,
      yagi: [style],
    });

    const element = await CampaignsListingPage({ params: Promise.resolve({ locale: 'ko' }) });
    const html = renderToStaticMarkup(element);

    expect(html).toContain('href="#creators"');
    expect(html).toContain('data-campaign-rail="recruiting"');
    expect(html).toContain('data-campaign-rail="running"');
    expect(html).toContain('data-campaign-card="recruiting-one"');
    expect(html).toContain('data-campaign-card="running-one"');
    expect(html).toContain('data-card-slots');
    expect(html).not.toContain('data-campaigns-empty');
    expect(html).not.toContain('원고료: ');
    expect(html).not.toContain('—');
  });

  it('renders live TWINGS Sakuranbo 16:9 campaign lead stage without 4:5 crop or overlay pills', async () => {
    const sakuranbo = makeCampaign({
      id: '00000000-0000-4000-8000-000000000109',
      slug: 'twings-sakuranbo-promo',
      title: { ko: 'TWINGS 사쿠란보 댄스 릴스 캠페인', en: 'TWINGS Sakuranbo Dance Reels Campaign' },
      hostName: 'TWINGS',
      hostKind: 'platform',
      styleSlug: 'sakuranbo-pixel-cherry-cube',
      slots: 15,
      slotsTaken: 4,
    });
    const style = {
      ...makeStyle(),
      id: '00000000-0000-4000-8000-000000000209',
      slug: 'sakuranbo-pixel-cherry-cube',
      title: 'Sakuranbo Pixel Cherry Cube',
      titleKo: '사쿠란보 · Pixel Cherry Cube',
      poster: { src: '/reel/campaigns/sakuranbo-yunseol.jpg', w: 1280, h: 720 },
      video: { src: '/reel/campaigns/sakuranbo-yunseol.mp4', w: 1280, h: 720 },
    } as PromptCard;

    mocks.getCampaignCatalog.mockResolvedValue({
      campaigns: [sakuranbo],
      totals: { live: 1, recruiting: 1 },
    });
    mocks.getPromptCatalog.mockResolvedValue({
      ...EMPTY_PROMPT_CATALOG,
      yagi: [style],
    });

    const listingEl = await CampaignsListingPage({ params: Promise.resolve({ locale: 'ko' }) });
    const listingHtml = renderToStaticMarkup(listingEl);
    expect(listingHtml).toContain('data-campaign-lead');
    expect(listingHtml).toContain('data-campaign-card="twings-sakuranbo-promo"');
    expect(listingHtml).toContain('aspect-ratio:1280 / 720');
    expect(listingHtml).not.toContain('aspect-[4/5]');
    expect(listingHtml).not.toContain('—');

    const detailEl = await CampaignDetailPage({
      params: Promise.resolve({ locale: 'ko', slug: sakuranbo.slug }),
    });
    const detailHtml = renderToStaticMarkup(detailEl);
    expect(detailHtml).toContain('aspect-ratio:1280 / 720');
    expect(detailHtml).toContain('data-campaign-showcase');
    expect(detailHtml).toContain('snap-mandatory');
    expect(detailHtml.replace(/<[^>]+>/g, '')).toContain('01 / 02');
    expect(detailHtml).not.toContain('—');
  });

  it('renders modernized CampaignDetailPage wrapped in PersonalIdentity', async () => {
    const campaign = makeCampaign();
    const style = makeStyle();
    mocks.getCampaignCatalog.mockResolvedValue({
      campaigns: [campaign],
      totals: { live: 1, recruiting: 1 },
    });
    mocks.getPromptCatalog.mockResolvedValue({
      ...EMPTY_PROMPT_CATALOG,
      yagi: [style],
    });

    const element = await CampaignDetailPage({
      params: Promise.resolve({ locale: 'ko', slug: campaign.slug }),
    });
    const html = renderToStaticMarkup(element);

    expect(html.match(/<h1\b/g)?.length).toBe(1);
    expect(html).toContain('data-personal-identity');
    expect(html).toContain('data-status-chip="recruiting"');
    expect(html).toContain('data-campaign-facts');
    expect(html).toContain('data-campaign-apply');
    expect(html).toContain('data-campaign-format');
    expect(html).toContain('data-campaign-make');
    expect(html).toContain('data-campaign-brief');
    expect(html).toContain('data-campaign-requirements');
    expect(html).toContain('data-campaign-steps');
    expect(html).toContain('#twings');
    expect(html).toContain('@twings_kr');
    expect(html).not.toMatch(/#3875c5|#3063a7|#f3f7fa|#e8eff7|#ed1e1e/i);
  });

  it('keeps CampaignCardView, CampaignRail, CampaignsEmptyState, CampaignSteps, and CampaignHeroShowcase clean', () => {
    const dict = getDictionary('ko');
    const labels = campaignLabels(dict);
    const card = makeCampaign();
    const style = makeStyle();
    const cardHtml = renderToStaticMarkup(
      <CampaignCardView card={card} style={style} locale="ko" labels={labels} now={Date.parse('2026-12-10T00:00:00Z')} />,
    );
    expect(cardHtml).toContain('aspect-[4/5]');
    expect(cardHtml).toContain('data-card-slots');
    expect(cardHtml).toContain('D-11');

    const emptyHtml = renderToStaticMarkup(
      <CampaignsEmptyState title={dict.campaigns.emptyTitle} body={dict.campaigns.emptyBody} cta={dict.campaigns.emptyCta} href="/account" />,
    );
    expect(emptyHtml).toContain('data-campaigns-empty');

    const stepsHtml = renderToStaticMarkup(
      <CampaignSteps heading={dict.campaigns.hub.stepsHeading} steps={[dict.campaigns.hub.steps.step1, dict.campaigns.hub.steps.step2, dict.campaigns.hub.steps.step3, dict.campaigns.hub.steps.step4]} />,
    );
    expect(stepsHtml).toContain('data-campaign-steps');
    expect(stepsHtml).toContain('검수 후 정산');
    expect(stepsHtml).not.toContain('>04<');

    const railHtml = renderToStaticMarkup(
      <CampaignRail id="recruiting" heading={dict.campaigns.railRecruiting} lede={dict.campaigns.railRecruitingLede} cards={[card]} styles={new Map([[style.slug, style]])} locale="ko" labels={labels} now={Date.now()} />,
    );
    expect(railHtml).toContain('data-campaign-rail="recruiting"');

    const heroHtml = renderToStaticMarkup(<CampaignHeroShowcase copy={dict.campaigns.hub} />);
    expect(heroHtml).toContain('data-campaign-hero-media');
    expect(heroHtml).toContain('data-campaign-example="sakuranbo-yunseol"');
    expect(heroHtml).not.toContain('—');

    const hubHtml = renderToStaticMarkup(<CreatorCampaignHub locale="ko" influencersReady />);
    expect(hubHtml).toContain('data-creator-campaign-hub');
    expect(hubHtml).toContain('data-social-connect-cta');
    expect(hubHtml).toContain('href="/identity/social"');
  });
});
