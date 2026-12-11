import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { getDictionary } from '@/lib/i18n/dictionaries';
import type { BrandProjectSummary } from '@/lib/brands/workspace/types';
import {
  IntakeBriefSchema,
  parseIntakeFormatPreset,
  parseIntakeParticipantMix,
} from '@/lib/brands/workspace/intake-brief';
import { CampaignOpsPageView } from '@/components/brand-workspace/campaign-ops/page-view';
import { WorkspaceTeamHome } from '@/components/brand-workspace/home/team-home';
import { IntakeBriefSummary } from '@/components/brand-workspace/intake-brief-summary';
import { ProjectIntakeWizard } from '@/components/brand-workspace/project-intake-wizard';
import { RoomOverview } from '@/components/brand-rooms/room/room-overview';
import { CreatorPoolView } from '@/components/brand-workspace/creator-pool';
import type { RoomOverview as RoomOverviewData, RoomTab } from '@/lib/brand-rooms/overview';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => '/brand/campaigns',
}));

const ko = getDictionary('ko');
const ORG = 'a0000000-0000-4000-8000-0000000000a1';
const PROJ = '10000000-0000-4000-8000-000000000001';
const PROD = '20000000-0000-4000-8000-000000000002';

const baseProject = (
  id: string,
  overrides: Partial<BrandProjectSummary> = {},
): BrandProjectSummary => ({
  id,
  organizationId: ORG,
  organizationName: 'Alpha fixture',
  title: 'Campaign Fixture',
  objective: 'Goal fixture',
  audience: '',
  budgetKrw: null,
  budgetTaxBasis: 'unspecified',
  criteria: { platforms: [], minFollowers: null, maxFollowers: null, primaryMetric: 'views', targetValue: null },
  status: 'active',
  productionMode: 'creator',
  startsOn: null,
  endsOn: null,
  coverUrl: null,
  clientVisible: true,
  revision: 1,
  createdAt: '2026-11-28T00:00:00.000Z',
  updatedAt: '2026-11-28T00:00:00.000Z',
  ...overrides,
});

describe('Campaign ops overhaul — /brand/campaigns & /brand/production views', () => {
  const rooms = {
    organizationId: ORG,
    unread: {},
    copy: ko.roomsShell.entry,
    list: ko.roomsShell.space.list,
  };

  it('renders media-first split hero, audience cards, and format presets on campaigns before state', () => {
    const html = renderToStaticMarkup(
      <CampaignOpsPageView
        kind="campaigns"
        organizationId={ORG}
        projects={[]}
        canRequest={true}
        locale="ko"
        copy={ko.campaignOps}
        b={ko.brandWorkspace}
        rooms={rooms}
        trackLabels={ko.roomsShell.room.tracks}
      />,
    );
    expect(html).toContain('data-campaign-ops-hero-media');
    expect(html).toContain('/reel/landing/yunseol-peach.jpg');
    expect(html).toContain('data-reel-play-chip');
    expect(html).toContain('data-campaign-ops-audience');
    expect(html).toContain('data-audience-card="influencers"');
    expect(html).toContain('data-audience-card="everyday"');
    expect(html).toContain('data-campaign-ops-formats');
    expect(html).toContain('→');
    expect(html).not.toContain('-&gt;');
    expect(html).toContain(`track=creator_campaign&amp;start=ops&amp;mix=influencers&amp;organizationId=${ORG}`);
    expect(html).toContain(`track=creator_campaign&amp;start=ops&amp;mix=everyday&amp;organizationId=${ORG}`);
    expect(html).toContain(`track=creator_campaign&amp;start=ops&amp;preset=wearable_look&amp;organizationId=${ORG}`);
    expect(html).toContain(`track=creator_campaign&amp;start=ops&amp;preset=beauty_closeup&amp;organizationId=${ORG}`);
    expect(html).toContain(`track=creator_campaign&amp;start=ops&amp;preset=trend_challenge&amp;organizationId=${ORG}`);
  });

  it('hides template track on production when selfStudioClosed is true and hides CTAs for viewers', () => {
    const prodClosedHtml = renderToStaticMarkup(
      <CampaignOpsPageView
        kind="production"
        organizationId={ORG}
        projects={[]}
        canRequest={true}
        locale="ko"
        copy={ko.campaignOps}
        b={ko.brandWorkspace}
        rooms={rooms}
        trackLabels={ko.roomsShell.room.tracks}
        selfStudioClosed={true}
      />,
    );
    expect(prodClosedHtml).toContain('data-production-track="studio_film"');
    expect(prodClosedHtml).not.toContain('data-production-track="template_build"');

    const viewerHtml = renderToStaticMarkup(
      <CampaignOpsPageView
        kind="campaigns"
        organizationId={ORG}
        projects={[]}
        canRequest={false}
        locale="ko"
        copy={ko.campaignOps}
        b={ko.brandWorkspace}
        rooms={rooms}
        trackLabels={ko.roomsShell.room.tracks}
      />,
    );
    expect(viewerHtml).not.toContain('data-campaign-ops-start');
    expect(viewerHtml).not.toContain('/brand/projects/new');
  });

  it('renders after quick format launcher and campaign detail link on campaigns cards without track label leak', () => {
    const html = renderToStaticMarkup(
      <CampaignOpsPageView
        kind="campaigns"
        organizationId={ORG}
        projects={[baseProject(PROJ)]}
        canRequest={true}
        locale="ko"
        copy={ko.campaignOps}
        b={ko.brandWorkspace}
        rooms={rooms}
        trackLabels={ko.roomsShell.room.tracks}
      />,
    );
    expect(html).toContain('data-state="after"');
    expect(html).toContain('data-campaign-ops-after-formats');
    expect(html).toContain('data-campaign-detail-link');
    expect(html).toContain(`href="/brand/projects/${PROJ}?organizationId=${ORG}"`);
    expect(html).not.toContain('data-project-track-label');
  });
});

describe('Campaign ops overhaul — WorkspaceTeamHome visual hub', () => {
  const steps = (['requested', 'storyboard', 'draft', 'revision', 'done'] as const).map((stage, i) => ({
    stage,
    state: (i === 0 ? 'current' : 'ahead') as 'current' | 'ahead',
    at: null,
  }));

  const homeCopy = {
    home: ko.brandHome,
    nav: ko.roomsShell.nav,
    space: ko.roomsShell.space,
    overview: ko.roomsShell.overview,
    inbox: ko.roomsChat.inbox,
  };

  it('omits campaign ops doors when campaignOps prop is absent and renders them when provided', () => {
    const plainHtml = renderToStaticMarkup(
      <WorkspaceTeamHome
        organizationId={ORG}
        organizationName="Alpha fixture"
        projects={[
          { id: PROJ, title: 'Creator One', stage: 'requested', steps, unread: 0 },
          { id: PROD, title: 'Film Two', stage: 'requested', steps, unread: 0 },
        ]}
        totalProjects={2}
        reviews={[]}
        canRequest={true}
        copy={homeCopy}
      />,
    );
    expect(plainHtml).not.toContain('data-home-campaign-doors');
    expect(plainHtml).not.toContain('data-home-campaign-detail');

    const opsHtml = renderToStaticMarkup(
      <WorkspaceTeamHome
        organizationId={ORG}
        organizationName="Alpha fixture"
        projects={[
          { id: PROJ, title: 'Creator One', stage: 'requested', steps, unread: 0 },
          { id: PROD, title: 'Film Two', stage: 'requested', steps, unread: 0 },
        ]}
        totalProjects={2}
        reviews={[]}
        canRequest={true}
        campaignOps={{ copy: ko.campaignOps.home, campaignIds: [PROJ] }}
        copy={homeCopy}
      />,
    );
    expect(opsHtml).toContain('data-campaign-ops-home-v2="true"');
    expect(opsHtml).toContain('data-home-state="active"');
    expect(opsHtml).toContain('data-home-walkthrough-toggle="true"');
    expect(opsHtml).toContain('data-home-action="commission"');
    expect(opsHtml).not.toContain('data-home-campaign-doors');
    expect(opsHtml).toContain(`data-home-campaign-detail="${PROJ}"`);
    expect(opsHtml).not.toContain(`data-home-campaign-detail="${PROD}"`);
    // Single primary Magnific Pink solid CTA across the viewport in ops mode.
    expect((opsHtml.match(/data-variant="solid"/g) ?? []).length).toBe(1);
  });
});

describe('Campaign ops overhaul — IntakeBriefSchema, wizard options, and summary', () => {
  it('parses URL presets and validates optional campaign object cleanly', () => {
    expect(parseIntakeFormatPreset('beauty_closeup')).toBe('product_closeup');
    expect(parseIntakeFormatPreset('wearable_look')).toBe('wearable_look');
    expect(parseIntakeFormatPreset('invalid')).toBeNull();
    expect(parseIntakeParticipantMix('everyday')).toBe('everyday_users');
    expect(parseIntakeParticipantMix('influencers')).toBe('influencers');

    const validCampaign = IntakeBriefSchema.parse({
      track: 'creator_campaign',
      summary: 'Launch vertical video campaign',
      contact: { name: 'Kim', value: 'brand@example.test' },
      campaign: {
        participantMix: 'influencers',
        selectionMode: 'studio_picks',
        formatStyle: 'product_closeup',
        participantScale: 'medium',
      },
    });
    expect(validCampaign.campaign?.participantMix).toBe('influencers');
    expect(validCampaign.campaign?.formatStyle).toBe('product_closeup');

    const legacyWithoutCampaign = IntakeBriefSchema.parse({
      track: 'studio_film',
      summary: 'Brand hero cut',
      contact: { name: 'Kim', value: 'brand@example.test' },
    });
    expect(legacyWithoutCampaign.campaign).toBeUndefined();

    const summaryHtml = renderToStaticMarkup(<IntakeBriefSummary brief={validCampaign} locale="ko" />);
    expect(summaryHtml).toContain(ko.intakeBrief.summaryCard.participantMix);
    expect(summaryHtml).toContain(ko.intakeBrief.campaignOptions.participantMix.influencers.title);
    expect(summaryHtml).toContain(ko.intakeBrief.campaignOptions.formatStyle.product_closeup);
  });

  it('renders Step 1 campaign options only for creator_campaign and preselects preset/mix', () => {
    const campaignWizardHtml = renderToStaticMarkup(
      <ProjectIntakeWizard
        copy={ko.intakeBrief}
        organizations={[{ id: ORG, name: 'Alpha fixture' }]}
        initialTrack="creator_campaign"
        initialPreset="product_closeup"
        initialMix="everyday_users"
        opsStart={true}
        initialAssets={[]}
      />,
    );
    expect(campaignWizardHtml).toContain('data-intake-campaign-options');
    expect(campaignWizardHtml).toMatch(/data-active="true"[^>]*data-intake-mix="everyday_users"/);
    expect(campaignWizardHtml).toMatch(/data-active="true"[^>]*data-intake-format-style="product_closeup"/);
    expect(campaignWizardHtml).toContain('/reel/brands/house-runway-1080p.jpg');

    const filmWizardHtml = renderToStaticMarkup(
      <ProjectIntakeWizard
        copy={ko.intakeBrief}
        organizations={[{ id: ORG, name: 'Alpha fixture' }]}
        initialTrack="studio_film"
        initialAssets={[]}
      />,
    );
    expect(filmWizardHtml).not.toContain('data-intake-campaign-options');
  });
});

describe('Campaign ops overhaul — RoomOverview campaign bridge and CreatorPoolView showcase', () => {
  const overviewData: RoomOverviewData = {
    stage: 'requested',
    received: false,
    empty: true,
    steps: (['requested', 'storyboard', 'draft', 'revision', 'done'] as const).map((stage, i) => ({
      stage,
      state: i === 0 ? 'current' : 'ahead',
      at: null,
    })),
    counts: { storyboard: 0, review: 0, chat: 0 },
    todos: [],
    activity: [],
  };
  const href = (tab: RoomTab) => `/brand/rooms/${PROJ}?tab=${tab}`;

  it('renders RoomOverview bridge only when campaignBridge is passed', () => {
    const plainHtml = renderToStaticMarkup(
      <RoomOverview overview={overviewData} copy={ko.roomsShell.overview} locale="ko" href={href} />,
    );
    expect(plainHtml).not.toContain('data-room-campaign-bridge');

    const bridgedHtml = renderToStaticMarkup(
      <RoomOverview
        overview={overviewData}
        copy={ko.roomsShell.overview}
        locale="ko"
        href={href}
        campaignBridge={{
          detailBaseHref: `/brand/projects/${PROJ}?organizationId=${ORG}`,
          copy: ko.campaignOps.roomBridge,
        }}
      />,
    );
    expect(bridgedHtml).toContain('data-room-campaign-bridge');
    expect(bridgedHtml).toContain(`href="/brand/projects/${PROJ}?organizationId=${ORG}#shortlist"`);
    expect(bridgedHtml).toContain(`href="/brand/projects/${PROJ}?organizationId=${ORG}#reports"`);

    const countedEmptyShortlist = renderToStaticMarkup(
      <RoomOverview
        overview={overviewData}
        copy={ko.roomsShell.overview}
        locale="ko"
        href={href}
        campaignBridge={{
          detailBaseHref: `/brand/projects/${PROJ}?organizationId=${ORG}`,
          copy: ko.campaignOps.roomBridge,
          counts: { shortlist: 0, applicants: 4, review: 2, reports: 1 },
        }}
      />,
    );
    expect(countedEmptyShortlist).not.toContain('data-bridge-link="shortlist"');
    expect(countedEmptyShortlist).toContain('data-bridge-link="performance"');
    expect(countedEmptyShortlist).toContain('data-bridge-link="applicants"');
    expect(countedEmptyShortlist).toContain('>4<');
    expect(countedEmptyShortlist).toContain('>2<');

    const countedWithShortlist = renderToStaticMarkup(
      <RoomOverview
        overview={overviewData}
        copy={ko.roomsShell.overview}
        locale="ko"
        href={href}
        campaignBridge={{
          detailBaseHref: `/brand/projects/${PROJ}?organizationId=${ORG}`,
          copy: ko.campaignOps.roomBridge,
          counts: { shortlist: 3, applicants: 0, review: 0, reports: 0 },
        }}
      />,
    );
    expect(countedWithShortlist).toContain('data-bridge-link="shortlist"');
    expect(countedWithShortlist).toContain('>3<');
  });

  it('renders CreatorPoolView recruiting showcase on closed and empty open pools, never on forbidden', () => {
    const showcase = {
      copy: ko.campaignOps.creatorsShowcase,
      startHref: `/brand/projects/new?track=creator_campaign&start=ops&organizationId=${ORG}`,
      canRequest: true,
    };

    const closedWithShowcase = renderToStaticMarkup(
      <CreatorPoolView pool={{ state: 'closed' }} query={{ q: '', platform: null, band: null }} b={ko.brandWorkspace} locale="ko" organizationId={ORG} showcase={showcase} />,
    );
    expect(closedWithShowcase).toContain('data-creator-showcase');
    expect(closedWithShowcase).toContain('data-creator-showcase-cta');

    const openEmptyWithShowcase = renderToStaticMarkup(
      <CreatorPoolView
        pool={{ state: 'open', canInvite: true, truncated: false, campaigns: [], cards: [] }}
        query={{ q: '', platform: null, band: null }}
        b={ko.brandWorkspace}
        locale="ko"
        organizationId={ORG}
        showcase={showcase}
      />,
    );
    expect(openEmptyWithShowcase).toContain('data-creator-showcase');

    const forbiddenHtml = renderToStaticMarkup(
      <CreatorPoolView pool={{ state: 'forbidden' }} query={{ q: '', platform: null, band: null }} b={ko.brandWorkspace} locale="ko" organizationId={ORG} showcase={showcase} />,
    );
    expect(forbiddenHtml).not.toContain('data-creator-showcase');
  });
});
