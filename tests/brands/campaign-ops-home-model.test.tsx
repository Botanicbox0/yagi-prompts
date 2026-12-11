import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { RoomAlertItem } from '@/components/brand-rooms/seams';
import { CampaignOpsHome, type HomePerformancePostSummary } from '@/components/brand-workspace/home/campaign-ops-home';
import type { TeamHomeProject } from '@/components/brand-workspace/home/team-home';
import {
  APPROVED_CAMPAIGN_OPS_MEDIA,
  APPROVED_CAMPAIGN_OPS_MEDIA_FILES,
  buildOpsActionQueue,
  formatBudgetKrwCompact,
  formatDeadlineKst,
  formatWaitingAgeKst,
  resolveHomePrimaryAction,
  resolveLinearStageDots,
  resolveOpsProjectBadge,
  resolveProjectCoverFallback,
  resolveUnifiedOpsStage,
  sortPerformancePosts,
  summarizeCampaignPostsByProject,
  summarizePerformance,
} from '@/lib/brands/workspace/ops-home-model';
import { getDictionary } from '@/lib/i18n/dictionaries';

const ROOT = process.cwd();
const ORG = 'a0000000-0000-4000-8000-0000000000a1';
const ko = getDictionary('ko');

function baseCopy() {
  return {
    home: ko.brandHome,
    nav: ko.roomsShell.nav,
    space: ko.roomsShell.space,
    overview: ko.roomsShell.overview,
    inbox: ko.roomsChat.inbox,
  };
}

function defaultSteps() {
  return [
    { stage: 'requested' as const, state: 'current' as const, at: null },
    { stage: 'storyboard' as const, state: 'ahead' as const, at: null },
    { stage: 'draft' as const, state: 'ahead' as const, at: null },
    { stage: 'revision' as const, state: 'ahead' as const, at: null },
    { stage: 'done' as const, state: 'ahead' as const, at: null },
  ];
}

function assertNoNestedAnchors(html: string) {
  let depth = 0;
  for (const match of html.matchAll(/<(\/?)a\b[^>]*>/gi)) {
    if (match[1] === '/') {
      depth -= 1;
      expect(depth).toBeGreaterThanOrEqual(0);
    } else {
      depth += 1;
      expect(depth, `nested <a> near: ${match[0]}`).toBeLessThanOrEqual(1);
    }
  }
  expect(depth).toBe(0);
}

describe('Campaign Ops Home — pure domain helpers', () => {
  it('resolves project status badge without contradicting active or completed status', () => {
    expect(resolveOpsProjectBadge({ status: 'completed', stage: 'draft' })).toBe('done');
    expect(resolveOpsProjectBadge({ status: 'completed', stage: 'requested' })).toBe('done');
    expect(resolveOpsProjectBadge({ status: 'active', stage: 'requested' })).toBe('active');
    expect(resolveOpsProjectBadge({ status: 'active', stage: 'storyboard' })).toBe('storyboard');
    expect(resolveOpsProjectBadge({ status: 'active', stage: 'draft' })).toBe('draft');
    expect(resolveOpsProjectBadge({ status: 'active', stage: 'revision' })).toBe('revision');
    expect(resolveOpsProjectBadge({ status: 'requested', stage: 'requested' })).toBe('requested');
    expect(resolveOpsProjectBadge({ stage: 'requested' })).toBe('requested');
    expect(resolveOpsProjectBadge({ status: 'cancelled', stage: 'requested' })).toBe('unknown');
    expect(resolveOpsProjectBadge({ status: 'unexpected_status', stage: 'requested' })).toBe('unknown');
  });

  it('resolves unified ops stage across Wave 1 shortlist/content/posts and Wave 3 room milestones', () => {
    expect(resolveUnifiedOpsStage({ status: 'completed', stage: 'draft', publishedCount: 3 })).toBe('done');
    expect(resolveUnifiedOpsStage({ status: 'active', stage: 'requested', publishedCount: 2, pendingContentCount: 1 })).toBe('live');
    expect(resolveUnifiedOpsStage({ status: 'active', stage: 'requested', pendingContentCount: 1 })).toBe('draft');
    expect(resolveUnifiedOpsStage({ status: 'active', stage: 'revision' })).toBe('revision');
    expect(
      resolveUnifiedOpsStage({
        status: 'active',
        stage: 'requested',
        shortlist: { pendingCount: 2, pickedCount: 0, reviewingCount: 0, confirmedCount: 0, totalCount: 2 },
      }),
    ).toBe('shortlist');
    expect(resolveUnifiedOpsStage({ status: 'active', stage: 'storyboard' })).toBe('storyboard');
    expect(resolveUnifiedOpsStage({ status: 'active', stage: 'requested' })).toBe('active');
    expect(resolveUnifiedOpsStage({ status: 'requested', stage: 'requested' })).toBe('requested');
  });

  it('builds unified action queue prioritized across Wave 1, Wave 2, and Wave 3 decisions', () => {
    const queue = buildOpsActionQueue({
      reviews: [
        {
          id: 'rev-1',
          projectId: 'p-film',
          projectTitle: '런칭 필름',
          kind: 'draft',
          title: '최종본 v2',
          updatedAt: '2026-12-06T09:00:00Z',
          href: '/brand/rooms/p-film?review=t-1',
        },
      ],
      projects: [
        {
          id: 'p-camp',
          title: '26SS 시그니처 컬렉션',
          track: 'creator_campaign',
          pendingContentCount: 1,
          pendingContentTitle: '1차 컷',
          shortlist: { pendingCount: 2, pickedCount: 0, reviewingCount: 0, confirmedCount: 0, totalCount: 2 },
          unread: 3,
          projectHref: '/brand/projects/p-camp',
          roomHref: '/brand/rooms/p-camp',
        },
      ],
      meetings: [
        {
          id: 'm-1',
          topic: '캠페인 브리프 리뷰',
          startsAt: '2026-12-10T05:00:00Z',
          format: 'online',
          status: 'confirmed',
          meetUrl: 'https://meet.google.com/abc',
          href: '/brand/meetings',
        },
        {
          id: 'm-2',
          topic: '취소된 미팅',
          startsAt: '2026-12-09T05:00:00Z',
          format: 'in_person',
          status: 'cancelled',
          meetUrl: null,
          href: '/brand/meetings',
        },
      ],
    });

    expect(queue.map((item) => item.kind)).toEqual([
      'room_review',
      'content_review',
      'shortlist_pick',
      'room_unread',
      'meeting',
    ]);
    expect(queue[1]?.href).toBe('/brand/projects/p-camp#review');
    expect(queue[2]?.href).toBe('/brand/projects/p-camp#shortlist');
    expect(queue[4]?.meetingFormat).toBe('online');
    expect(queue[4]?.externalHref).toBe(true);
  });

  it('collapses room stages into 4 linear progress dots with inline revision flag', () => {
    const req = resolveLinearStageDots('requested', 'active');
    expect(req.currentIndex).toBe(1);
    expect(req.currentKey).toBe('requested');
    expect(req.isRevision).toBe(false);
    expect(req.dots.map((d) => d.state)).toEqual(['current', 'ahead', 'ahead', 'ahead']);

    const sb = resolveLinearStageDots('storyboard', 'active');
    expect(sb.currentIndex).toBe(2);
    expect(sb.dots.map((d) => d.state)).toEqual(['done', 'current', 'ahead', 'ahead']);

    const rev = resolveLinearStageDots('revision', 'active');
    expect(rev.currentIndex).toBe(3);
    expect(rev.currentKey).toBe('draft');
    expect(rev.isRevision).toBe(true);
    expect(rev.dots.map((d) => d.state)).toEqual(['done', 'done', 'current', 'ahead']);

    const done = resolveLinearStageDots('draft', 'completed');
    expect(done.currentIndex).toBe(4);
    expect(done.isRevision).toBe(false);
    expect(done.dots.map((d) => d.state)).toEqual(['done', 'done', 'done', 'done']);
  });

  it('calculates waiting age and KST deadlines cleanly across UTC midnight boundaries', () => {
    const dec7MorningKst = new Date('2026-12-06T15:01:00Z');
    expect(formatWaitingAgeKst('2026-12-06T14:59:59Z', dec7MorningKst, 'ko')).toBe('1일째 대기');
    expect(formatWaitingAgeKst('2026-12-06T14:59:59Z', dec7MorningKst, 'en')).toBe('1d waiting');
    expect(formatWaitingAgeKst('2026-12-06T15:00:00Z', dec7MorningKst, 'ko')).toBe('오늘 요청');
    expect(formatWaitingAgeKst('2026-12-06T15:00:00Z', dec7MorningKst, 'en')).toBe('Today');
    expect(formatWaitingAgeKst('2026-12-07T16:00:00Z', dec7MorningKst, 'ko')).toBeNull();
    expect(formatWaitingAgeKst('not-a-date', dec7MorningKst, 'ko')).toBeNull();

    expect(formatDeadlineKst('2026-12-07', dec7MorningKst, 'ko')).toEqual({
      dateLabel: '12.07',
      ddayLabel: '오늘 마감',
      daysLeft: 0,
      overdue: false,
    });
    expect(formatDeadlineKst('2026-12-12', dec7MorningKst, 'en')).toEqual({
      dateLabel: '12.12',
      ddayLabel: 'D-5',
      daysLeft: 5,
      overdue: false,
    });
    expect(formatDeadlineKst('2026-12-05', dec7MorningKst, 'ko')).toEqual({
      dateLabel: '12.05',
      ddayLabel: '마감 2일 지남',
      daysLeft: -2,
      overdue: true,
    });
    expect(formatDeadlineKst('2026-12-05', dec7MorningKst, 'en')?.ddayLabel).toBe('2d overdue');
    expect(formatDeadlineKst('invalid', dec7MorningKst, 'ko')).toBeNull();
  });

  it('formats KRW budgets concisely and resolves safe cover fallbacks', () => {
    expect(formatBudgetKrwCompact(3_000_000, 'ko')).toBe('300만원');
    expect(formatBudgetKrwCompact(120_000_000, 'ko')).toBe('1억 2,000만원');
    expect(formatBudgetKrwCompact(3_000_000, 'en')).toBe('₩3M');
    expect(formatBudgetKrwCompact(0, 'ko')).toBeNull();

    expect(
      resolveProjectCoverFallback({
        projectId: 'p1',
        track: 'creator_campaign',
        coverUrl: '/api/brand-workspace/attachments/cover-1',
      }),
    ).toEqual({
      poster: '/api/brand-workspace/attachments/cover-1',
      isFallback: false,
    });

    const filmFallback = resolveProjectCoverFallback({ projectId: 'p2', track: 'studio_film' });
    expect(filmFallback.isFallback).toBe(true);
    expect(APPROVED_CAMPAIGN_OPS_MEDIA_FILES).toContain(filmFallback.poster);
    expect(APPROVED_CAMPAIGN_OPS_MEDIA_FILES).toContain(filmFallback.video);
  });

  it('sorts posts deterministically by views DESC, measuredAt DESC, then id ASC', () => {
    const input = [
      { id: 'c', views: null, measuredAt: '2026-12-05T00:00:00Z' },
      { id: 'b', views: 1000, measuredAt: '2026-12-04T00:00:00Z' },
      { id: 'a', views: 1000, measuredAt: '2026-12-04T00:00:00Z' },
      { id: 'd', views: 2500, measuredAt: '2026-12-01T00:00:00Z' },
      { id: 'e', views: 1000, measuredAt: '2026-12-06T00:00:00Z' },
    ];
    const sorted = sortPerformancePosts(input);
    expect(sorted.map((p) => p.id)).toEqual(['d', 'e', 'a', 'b', 'c']);
    expect(input.map((p) => p.id)).toEqual(['c', 'b', 'a', 'd', 'e']);
  });

  it('tracks partial reaction and view measurement bases accurately', () => {
    const summary = summarizePerformance([
      { views: 1000, likes: 50, comments: 5 },
      { views: 500, likes: null, comments: null },
      { views: null, likes: 10, comments: null },
    ]);
    expect(summary).toEqual({
      totalPosts: 3,
      totalViews: 1500,
      totalReactions: 65,
      measuredViewsCount: 2,
      measuredReactionsCount: 2,
      hasPartialViews: true,
      hasPartialReactions: true,
    });

    const emptySummary = summarizePerformance([]);
    expect(emptySummary.totalPosts).toBe(0);
    expect(emptySummary.hasPartialReactions).toBe(false);

    const byProj = summarizeCampaignPostsByProject([
      { projectId: 'p1', views: 300 },
      { projectId: 'p1', views: null },
      { projectId: 'p2', views: 900 },
    ]);
    expect(byProj.get('p1')).toEqual({ postCount: 2, totalViews: 300, measuredViewsCount: 1 });
    expect(byProj.get('p2')).toEqual({ postCount: 1, totalViews: 900, measuredViewsCount: 1 });
  });

  it('resolves strictly one primary solid CTA based on review and permission state', () => {
    expect(resolveHomePrimaryAction({ reviewCount: 2, canRequest: true })).toBe('review');
    expect(resolveHomePrimaryAction({ reviewCount: 1, canRequest: false })).toBe('review');
    expect(resolveHomePrimaryAction({ reviewCount: 0, canRequest: true })).toBe('request');
    expect(resolveHomePrimaryAction({ reviewCount: 0, canRequest: false })).toBe('none');
  });
});

describe('Campaign Ops Home — media allowlist & CSS hygiene guards', () => {
  it('uses only verified non-Morphic house assets present on disk', () => {
    expect(APPROVED_CAMPAIGN_OPS_MEDIA_FILES).toHaveLength(11);
    for (const relPath of APPROVED_CAMPAIGN_OPS_MEDIA_FILES) {
      expect(relPath.toLowerCase()).not.toContain('morphic');
      const fullPath = join(ROOT, 'public', ...relPath.replace(/^\//, '').split('/'));
      expect(existsSync(fullPath), `missing asset ${fullPath}`).toBe(true);
    }
    expect(APPROVED_CAMPAIGN_OPS_MEDIA.showcase).toHaveLength(3);

    const tsx = readFileSync(
      join(ROOT, 'components', 'brand-workspace', 'home', 'campaign-ops-home.tsx'),
      'utf8',
    );
    expect(tsx).not.toMatch(/\/reel\/landing\/v7\//);
    expect(tsx).not.toMatch(/\/reel\/campaigns\//);
    expect(tsx.toLowerCase()).not.toContain('morphic');
  });

  it('keeps campaign-ops-home.module.css strictly monochrome, tokenized, and within the 4-size / 2-weight discipline', () => {
    const css = readFileSync(
      join(ROOT, 'components', 'brand-workspace', 'home', 'campaign-ops-home.module.css'),
      'utf8',
    ).replace(/\/\*[\s\S]*?\*\//g, '');

    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/\b(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color-mix)\s*\(/i);
    expect(css).not.toMatch(/(?<![-a-zA-Z0-9_])(?:white|black|red|blue|pink|green|gray|grey)(?![-a-zA-Z0-9_])/i);
    expect(css).not.toMatch(/--ys-(?:accent|brand|red|danger)/i);

    const fontSizes = [...css.matchAll(/font-size:\s*([0-9.]+)px/g)].map((m) => Number(m[1]));
    expect(fontSizes.length).toBeGreaterThan(0);
    for (const px of fontSizes) {
      expect([12, 13, 14, 15, 17, 22, 28], `unexpected font-size ${px}px`).toContain(px);
    }

    const fontWeights = [...css.matchAll(/font-weight:\s*(\d+)/g)].map((m) => Number(m[1]));
    expect(fontWeights.length).toBeGreaterThan(0);
    for (const weight of fontWeights) {
      expect([500, 650], `unexpected font-weight ${weight}`).toContain(weight);
    }
  });
});

describe('Campaign Ops Home — state matrix UI invariants', () => {
  const renderHome = (overrides: Partial<Parameters<typeof CampaignOpsHome>[0]> = {}) =>
    renderToStaticMarkup(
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
        nowIso="2026-12-07T09:00:00Z"
        v2={ko.campaignOpsV2.home}
        meetingFormats={ko.campaignOpsV2.meetings.formats}
        meetingStatuses={ko.campaignOpsV2.meetings.statuses}
        campaignDetailLabel={ko.brandHome.lines.projects}
        copy={baseCopy()}
        {...overrides}
      />,
    );

  it('renders State A Krea floating stage, native A2UI director, Viral Moat Proof, and 5-step walkthrough with 0 KPI tiles', () => {
    const html = renderHome();
    expect(html).toContain('data-home-state="fresh"');
    expect(html).toContain('data-home-hero-stage="true"');
    expect(html).toContain('data-a2ui-surface="twings-campaign-intake-v1"');
    expect(html).toContain('data-home-moat-proof="true"');
    expect(html).toContain('data-home-walkthrough="true"');
    expect(html).not.toContain('data-ops-kpi-strip');
    expect(html).not.toContain('data-home-campaign-doors');
    expect(html).toContain('영상 9편 · 200만 뷰+ · 파생 오가닉 콘텐츠 300건+');
    expect(html.match(/data-variant="solid"/g) ?? []).toHaveLength(1);
    expect(html).not.toMatch(/A2UI|Gemini|AI 디렉터|Slack|Meta API|크롤링|Frame\.io|Morphic|브랜더진/);
    assertNoNestedAnchors(html);
  });

  it('renders active cockpit queue, live 5-stage campaign rows, A2UI launch trigger, and strictly 1 solid CTA without KPI boxes', () => {
    const reviews: RoomAlertItem[] = [
      {
        id: 'rev-1',
        kind: 'review',
        projectId: 'proj-film',
        projectTitle: '런칭 필름',
        targetId: 't-1',
        title: '시안 v2 확인 대기',
        version: 2,
        openNotes: 1,
        updatedAt: '2026-12-06T09:00:00Z',
      },
      {
        id: 'rev-2',
        kind: 'storyboard',
        projectId: 'proj-film',
        projectTitle: '런칭 필름',
        targetId: 't-2',
        title: '스토리보드 v1',
        version: 1,
        openNotes: 0,
        updatedAt: '2026-12-07T01:00:00Z',
      },
    ];
    const projects: TeamHomeProject[] = [
      {
        id: 'proj-camp',
        title: 'FW 캠페인',
        status: 'active',
        track: 'creator_campaign',
        stage: 'requested',
        steps: defaultSteps(),
        unread: 0,
        pendingContentCount: 1,
        pendingContentTitle: '크리에이터 컷',
        publishedCount: 1,
        budgetKrw: 3_000_000,
        endsOn: '2026-12-12',
        shortlist: { pendingCount: 2, pickedCount: 0, reviewingCount: 0, confirmedCount: 0, totalCount: 2 },
      },
      {
        id: 'proj-film',
        title: '런칭 필름',
        status: 'active',
        track: 'studio_film',
        stage: 'revision',
        steps: defaultSteps(),
        unread: 0,
      },
    ];
    const posts: HomePerformancePostSummary[] = [
      {
        id: 'post-1',
        projectId: 'proj-camp',
        projectTitle: 'FW 캠페인',
        url: 'https://instagram.com/p/1',
        platform: 'instagram',
        handle: 'studio_persona_01',
        thumbnailUrl: null,
        views: 186400,
        likes: 8000,
        comments: 384,
        measuredAt: '2026-12-07T00:00:00Z',
      },
    ];

    const editorHtml = renderHome({ projects, totalProjects: 2, campaignIds: ['proj-camp'], reviews, posts, canRequest: true });
    expect(editorHtml).toContain('data-home-state="active"');
    expect(editorHtml).not.toContain('data-ops-kpi-strip');
    expect(editorHtml).not.toContain('data-home-campaign-doors');
    expect(editorHtml).toContain('data-home-walkthrough-toggle="true"');
    expect(editorHtml).toContain('data-home-primary-review');
    expect(editorHtml.match(/data-variant="solid"/g) ?? []).toHaveLength(1);
    expect(editorHtml).toContain('data-home-action="commission"');
    expect(editorHtml.indexOf('data-home-team-waiting')).toBeLessThan(editorHtml.indexOf('data-home-projects'));
    expect(editorHtml).toContain('1일째 대기');
    expect(editorHtml).toContain('오늘 요청');
    expect(editorHtml).toContain('data-ops-badge="live"');
    expect(editorHtml).toContain('게시 중');
    expect(editorHtml).toContain('4 / 5 · 제작·게시');
    expect(editorHtml).not.toContain('>접수<');
    expect(editorHtml).toContain('12.12 · D-5 · 300만원');
    expect(editorHtml).toContain('#shortlist');
    expect(editorHtml).toContain('#review');
    expect(editorHtml).toContain('186,400');
    expect(editorHtml).toContain('8,000 · 384');
    expect(editorHtml).toContain('data-ops-stage="draft"');
    expect(editorHtml).toContain(`>${ko.campaignOpsV2.home.revisionTag}<`);
    assertNoNestedAnchors(editorHtml);

    const viewerHtml = renderHome({ projects, totalProjects: 2, campaignIds: ['proj-camp'], reviews, posts, canRequest: false });
    expect(viewerHtml).toContain('data-home-primary-review');
    expect(viewerHtml.match(/data-variant="solid"/g) ?? []).toHaveLength(0);
    expect(viewerHtml).not.toContain('data-home-action="commission"');
    assertNoNestedAnchors(viewerHtml);
  });

  it('renders 0 solid buttons for read-only viewers with 0 reviews and renders unread chat waiting rows', () => {
    const projects: TeamHomeProject[] = [
      { id: 'proj-chat', title: '뷰티 룸', status: 'requested', stage: 'requested', steps: defaultSteps(), unread: 3 },
    ];
    const html = renderHome({ projects, totalProjects: 1, canRequest: false, reviews: [] });
    expect(html).toContain('data-home-team-waiting="1"');
    expect(html).toContain('data-home-chat="proj-chat"');
    expect(html.match(/data-variant="solid"/g) ?? []).toHaveLength(0);
    assertNoNestedAnchors(html);
  });

  it('caps the 4-card visual reel wall at top 4 posts, marks partial metrics, and renders viewAllPerformance when >4', () => {
    const posts: HomePerformancePostSummary[] = [1, 2, 3, 4, 5, 6].map((n) => ({
      id: `post-${n}`,
      projectId: 'proj-1',
      projectTitle: '캠페인',
      url: `https://instagram.com/p/${n}`,
      platform: 'instagram',
      handle: `very_long_creator_handle_number_${n}`,
      thumbnailUrl: null,
      views: n * 1000,
      likes: n === 5 ? null : n * 10,
      comments: null,
      measuredAt: '2026-12-07T00:00:00Z',
    }));

    const html = renderHome({ posts, canRequest: true });
    expect(html).toContain('5개 게시물 기준');
    expect(html).toContain(ko.campaignOpsV2.home.performanceWall.viewAllPerformance);
    expect(html).toContain('@very_long_creator_handle_number_6');
    expect(html).toContain('@very_long_creator_handle_number_3');
    expect(html).not.toContain('@very_long_creator_handle_number_2');
    expect(html).not.toContain('@very_long_creator_handle_number_1');
    expect(html).toContain(`aria-label="${ko.campaignOpsV2.home.performanceWall.unmeasuredLabel}"`);
    assertNoNestedAnchors(html);
  });
});
