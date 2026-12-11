import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => '/brand/projects/new',
  useSearchParams: () => new URLSearchParams(),
}));

import { getDictionary } from '@/lib/i18n/dictionaries';
import { CampaignOpsHome } from '@/components/brand-workspace/home/campaign-ops-home';
import { WorkspaceTeamHome } from '@/components/brand-workspace/home/team-home';
import { railModeSwitchEffect, railModeSwitchTarget } from '@/components/brand-workspace/rail-mode';
import { TemplatePassesView } from '@/components/brand-workspace/templates/template-passes-view';
import { MeetingScheduler, formatDatePillLabel } from '@/components/brand-workspace/meetings/meeting-scheduler';
import { ProjectIntakeWizard } from '@/components/brand-workspace/project-intake-wizard';
import { parseAllowedIntakeTrack } from '@/lib/brands/workspace/intake-brief';
import { mountDom, type MountedDom } from '@/tests/brands/_dom-harness';

const ORG = 'a0000000-0000-4000-8000-0000000000a1';
const mounted: MountedDom[] = [];

function patchSelectOptions(doc: MountedDom['document']) {
  const origCreate = doc.createElement.bind(doc);
  doc.createElement = ((tag: string) => {
    const el = origCreate(tag);
    if (String(tag).toLowerCase() === 'select' && !('options' in el)) {
      Object.defineProperty(el, 'options', {
        get() {
          return (el.children ?? []).filter((c) => c.tagName === 'OPTION');
        },
        configurable: true,
      });
    }
    return el;
  }) as MountedDom['document']['createElement'];
}

describe('Campaign Ops v2 — Krea Action Home & rail mode switch', () => {
  afterEach(async () => {
    while (mounted.length > 0) {
      await mounted.pop()!.unmount();
    }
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

  it('renders State A viral hero stage, A2UI presets, IG/TikTok walkthrough, and strictly 1 solid CTA', () => {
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
    expect(html).toContain('data-home-hero-stage="true"');
    expect(html).toContain('data-a2ui-surface="twings-campaign-intake-v1"');
    expect(html).toContain('data-a2ui-chip="viral_launch"');
    expect(html).toContain('data-a2ui-chip="own_template"');
    expect(html).toContain('data-home-moat-proof="true"');
    expect(html).toContain('data-viral-template-tabs="true"');
    expect(html).toContain('data-moat-format="someones_x"');
    expect(html).toContain('data-moat-format="interview_90s"');
    expect(html).toContain('data-moat-format="sakuranbo"');
    expect(html).toContain('data-viral-variants-grid="someones_x"');
    expect(html.match(/data-viral-variant="/g) ?? []).toHaveLength(4);
    const moatSlice = html.slice(html.indexOf('data-home-moat-proof="true"'), html.indexOf('data-home-walkthrough="true"'));
    const variantsSlice = html.slice(html.indexOf('data-viral-variants-grid="someones_x"'), html.indexOf('data-home-walkthrough="true"'));
    expect(moatSlice).toContain('원본 포맷');
    expect(variantsSlice).toContain('원본');
    expect(variantsSlice).not.toMatch(/만 뷰|views|@[a-z0-9_]+/i);
    expect(html).toContain('data-home-walkthrough="true"');
    expect(html).toContain('data-home-meetings');
    expect(html).toContain('/brand/meetings');
    expect(html).toContain('인스타그램 릴스');
    expect(html).toContain('틱톡');
    expect(html.match(/data-variant="solid"/g) ?? []).toHaveLength(1);
    expect(html).not.toMatch(/A2UI|Gemini|AI 디렉터|\bSlack\b|Meta API|크롤링|Frame\.io|Morphic|브랜더진/);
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

  it('uses centered Door 3 portrait, stacked post metric cells, unified template CTA, and weekday meeting pills', () => {
    const dict = getDictionary('ko');
    const homeHtml = renderToStaticMarkup(
      <CampaignOpsHome
        organizationId={ORG}
        organizationName="야기 브랜드"
        locale="ko"
        projects={[]}
        totalProjects={0}
        campaignIds={[]}
        reviews={[]}
        posts={[
          {
            id: 'post-1',
            projectId: 'proj-1',
            projectTitle: '26SS 시그니처 컬렉션',
            url: 'https://instagram.com/p/demo',
            platform: 'instagram',
            handle: 'studio_persona_01',
            thumbnailUrl: null,
            views: 186400,
            likes: 8000,
            comments: 384,
            measuredAt: '2026-11-30T00:00:00Z',
          },
        ]}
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

    expect(homeHtml).toContain('data-home-state="active"');
    expect(homeHtml).toContain('data-home-performance-wall');
    expect(homeHtml).toContain('data-home-walkthrough-toggle="true"');
    expect(homeHtml).toContain('data-home-action="commission"');
    expect(homeHtml).toContain('/reel/brands/studio-rain-editorial-1080p.jpg');
    expect(homeHtml).toContain('<dl');
    expect(homeHtml).toContain('186,400');
    expect(homeHtml).toContain('8,000 · 384');
    expect(homeHtml.match(/data-variant="solid"/g) ?? []).toHaveLength(1);
    expect(homeHtml).not.toMatch(/A2UI|Gemini|AI 디렉터|\bSlack\b|Meta API|크롤링|Frame\.io|Morphic|브랜더진/);

    const templatesHtml = renderToStaticMarkup(
      <TemplatePassesView
        organizationId={ORG}
        locale="ko"
        passes={[]}
        contracts={[]}
        inviteOrigin="https://twings.app"
        copy={dict.campaignOpsV2.templates}
      />,
    );
    expect(templatesHtml).toContain('track=template_build&amp;start=ops');
    expect(templatesHtml).not.toContain('track=template_only');
    expect(parseAllowedIntakeTrack('template_only', true)).toBe('template_build');

    expect(formatDatePillLabel('2026-11-30', 'ko')).toBe('11/30 (월)');
    expect(formatDatePillLabel('2026-11-30', 'en')).toBe('Nov 30 (Mon)');
    const schedulerHtml = renderToStaticMarkup(
      <MeetingScheduler
        organizationId={ORG}
        locale="ko"
        copy={dict.campaignOpsV2.meetings}
        initialSlots={[
          {
            startsAt: '2026-11-30T01:00:00.000Z',
            endsAt: '2026-11-30T01:30:00.000Z',
            kstDate: '2026-11-30',
            kstTime: '10:00',
          },
        ]}
      />,
    );
    expect(schedulerHtml).toContain('11/30 (월)');
  });

  it('toggles Step 1 payout fields conditionally and renders asset thumbnails in Step 2', async () => {
    const dict = getDictionary('ko');
    const dom = await mountDom(
      <ProjectIntakeWizard
        copy={dict.intakeBrief}
        locale="ko"
        organizations={[{ id: ORG, name: 'Alpha fixture' }]}
        initialTrack="creator_campaign"
        opsStart
        opsV2Copy={{
          intake: dict.campaignOpsV2.intake,
          meetings: dict.campaignOpsV2.meetings,
        }}
        initialAssets={[
          {
            id: 'asset-1',
            name: 'perfume-bottle-hero.jpg',
            kind: 'image',
            thumbUrl: 'https://cdn.example/perfume-thumb.jpg',
            url: 'https://cdn.example/perfume.jpg',
          },
          {
            id: 'asset-2',
            name: 'brand-sound.mp3',
            kind: 'audio',
            thumbUrl: null,
            url: 'https://cdn.example/brand-sound.mp3',
          },
        ]}
      />,
    );
    mounted.push(dom);
    patchSelectOptions(dom.document);

    // Default payoutModel is 'flat': only baseFee shown
    expect(dom.query('[data-intake-payout-base]')).toBeTruthy();
    expect(dom.query('[data-intake-payout-cap]')).toBeNull();
    expect(dom.query('[data-intake-payout-window]')).toBeNull();

    // Switch to 'per_view': cap + window shown, base hidden
    await dom.click('[data-intake-payout="per_view"]');
    expect(dom.query('[data-intake-payout-base]')).toBeNull();
    expect(dom.query('[data-intake-payout-cap]')).toBeTruthy();
    expect(dom.query('[data-intake-payout-window]')).toBeTruthy();

    // Switch to 'hybrid': all three shown
    await dom.click('[data-intake-payout="hybrid"]');
    expect(dom.query('[data-intake-payout-base]')).toBeTruthy();
    expect(dom.query('[data-intake-payout-cap]')).toBeTruthy();
    expect(dom.query('[data-intake-payout-window]')).toBeTruthy();

    // Move to Step 2 and check thumbnail img + fallback badge
    await dom.setValue('[data-intake-title]', '테스트 캠페인 제목');
    await dom.setValue('[data-intake-summary]', '캠페인 목표 한 줄 요약');
    await dom.click('[data-intake-next]');

    const assetImg = dom.query('[data-intake-asset-pick="asset-1"] img');
    expect(assetImg?.getAttribute('src')).toBe('https://cdn.example/perfume-thumb.jpg');
    expect(dom.query('[data-intake-asset-pick="asset-2"]')?.textContent).toContain('AUD');
  });
});
