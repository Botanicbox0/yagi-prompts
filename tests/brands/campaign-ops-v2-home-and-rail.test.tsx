import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { CampaignOpsHome } from '@/components/brand-workspace/home/campaign-ops-home';
import { WorkspaceTeamHome } from '@/components/brand-workspace/home/team-home';
import { railModeSwitchEffect, railModeSwitchTarget } from '@/components/brand-workspace/rail-mode';

const ORG = 'a0000000-0000-4000-8000-0000000000a1';

describe('Campaign Ops v2 — Krea Action Home & rail mode switch', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('routes 캠페인 운영 switch directly to /brand/home when campaignOps is enabled', () => {
    const items = ['opsCampaigns', 'production', 'campaigns', 'creators'] as const;
    const hrefOf = (id: string) => `/brand/${id}`;

    expect(
      railModeSwitchTarget('/brand/studio', 'team', items, hrefOf, {
        campaignOps: true,
        homeHref: '/brand/home',
      }),
    ).toBe('/brand/home');

    expect(
      railModeSwitchEffect({
        path: '/brand/studio',
        next: 'team',
        items,
        hrefOf,
        pageFollowsMode: true,
        campaignOps: true,
        homeHref: '/brand/home?organizationId=org-1',
      }),
    ).toEqual({
      kind: 'navigate',
      href: '/brand/home?organizationId=org-1',
    });

    expect(
      railModeSwitchEffect({
        path: '/brand/home',
        next: 'team',
        items,
        hrefOf,
        pageFollowsMode: true,
        campaignOps: true,
        homeHref: '/brand/home?organizationId=org-1',
      }),
    ).toEqual({
      kind: 'refresh',
    });
  });

  it('renders Krea Action Home with 3 action doors, sub-modes, showcase fallback and strictly 1 solid CTA', () => {
    const dict = getDictionary('ko');
    const html = renderToStaticMarkup(
      <CampaignOpsHome
        organizationId={ORG}
        organizationName="야기 브랜드"
        locale="ko"
        projects={[]}
        totalProjects={0}
        campaignIds={[]}
        reviews={[]}
        posts={[]}
        upcomingMeetings={[]}
        canRequest
        v2={dict.campaignOpsV2.home}
        meetingFormats={dict.campaignOpsV2.meetings.formats}
        meetingStatuses={dict.campaignOpsV2.meetings.statuses}
        campaignDetailLabel={dict.brandHome.lines.projects}
        copy={{
          home: dict.brandHome,
          nav: dict.roomsShell.nav,
          space: dict.roomsShell.space,
          overview: dict.roomsShell.overview,
          inbox: dict.roomsChat.inbox,
        }}
      />,
    );

    expect(html).toContain('data-campaign-ops-home-v2="true"');
    expect(html).toContain('data-home-meetings');
    expect(html).toContain('track=creator_campaign');
    expect(html).toContain('mode=locked_format');
    expect(html).toContain('mode=freestyle');
    expect(html).toContain('mode=contest');
    expect(html).toContain('track=studio_film');
    expect(html).toContain('data-home-door="production"');
    expect(html).toContain('track=template_build');
    expect(html).toContain('data-home-door="template"');
    expect(html).toContain('/brand/meetings');
    expect(html).toContain('/brand/templates');
    expect(html).toContain('$30');
    expect(html.match(/data-variant="solid"/g) ?? []).toHaveLength(1);
    expect(html).not.toMatch(/\bSlack\b|Meta API|크롤링|Frame\.io/);
  });

  it('keeps legacy WorkspaceTeamHome untouched when campaignOps prop is omitted', () => {
    const dict = getDictionary('ko');
    const html = renderToStaticMarkup(
      <WorkspaceTeamHome
        organizationId={ORG}
        organizationName="레거시 브랜드"
        projects={[]}
        totalProjects={0}
        reviews={[]}
        canRequest
        copy={{
          home: dict.brandHome,
          nav: dict.roomsShell.nav,
          space: dict.roomsShell.space,
          overview: dict.roomsShell.overview,
          inbox: dict.roomsChat.inbox,
        }}
      />,
    );
    expect(html).not.toContain('data-campaign-ops-home');
    expect(html).not.toContain('data-action-doors');
  });
});
