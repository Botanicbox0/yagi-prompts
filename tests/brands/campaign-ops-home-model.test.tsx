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
  formatWaitingAgeKst,
  resolveHomePrimaryAction,
  resolveLinearStageDots,
  resolveOpsProjectBadge,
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

  it('calculates waiting age using Asia/Seoul calendar days cleanly across UTC midnight boundaries', () => {
    // 2026-12-06T14:59:59Z is 2026-12-06 23:59:59 KST; 2026-12-06T15:01:00Z is 2026-12-07 00:01:00 KST.
    const dec7MorningKst = new Date('2026-12-06T15:01:00Z');
    expect(formatWaitingAgeKst('2026-12-06T14:59:59Z', dec7MorningKst, 'ko')).toBe('1일째 대기');
    expect(formatWaitingAgeKst('2026-12-06T14:59:59Z', dec7MorningKst, 'en')).toBe('1d waiting');
    expect(formatWaitingAgeKst('2026-12-06T15:00:00Z', dec7MorningKst, 'ko')).toBe('오늘 요청');
    expect(formatWaitingAgeKst('2026-12-06T15:00:00Z', dec7MorningKst, 'en')).toBe('Today');
    expect(formatWaitingAgeKst('2026-12-07T16:00:00Z', dec7MorningKst, 'ko')).toBeNull();
    expect(formatWaitingAgeKst('not-a-date', dec7MorningKst, 'ko')).toBeNull();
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
    // Non-mutating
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

  it('keeps campaign-ops-home.module.css strictly monochrome, tokenized, and within the 3-size / 2-weight discipline', () => {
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
      expect([13, 15, 22], `unexpected font-size ${px}px`).toContain(px);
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

  it('orders fresh brands tracks-first with sample showcase and 0 fake numbers', () => {
    const html = renderHome();
    expect(html).toContain('data-home-state="fresh"');
    expect(html).toContain('data-ops-showcase-sample="true"');
    expect(html).toContain(ko.campaignOpsV2.home.performanceWall.sampleLabel);
    expect(html.indexOf('data-home-campaign-doors')).toBeLessThan(html.indexOf('data-ops-showcase-sample="true"'));
    expect(html.match(/data-variant="solid"/g) ?? []).toHaveLength(1);
    assertNoNestedAnchors(html);
  });

  it('gives the first waiting review the single solid pink CTA for both editors and read-only viewers', () => {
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
        projectId: 'proj-camp',
        projectTitle: 'FW 캠페인',
        targetId: 't-2',
        title: '스토리보드 v1',
        version: 1,
        openNotes: 0,
        updatedAt: '2026-12-07T01:00:00Z',
      },
    ];
    const projects: TeamHomeProject[] = [
      { id: 'proj-camp', title: 'FW 캠페인', status: 'active', stage: 'requested', steps: defaultSteps(), unread: 0 },
      { id: 'proj-film', title: '런칭 필름', status: 'active', stage: 'revision', steps: defaultSteps(), unread: 0 },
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
    expect(editorHtml).toContain('data-home-primary-review');
    expect(editorHtml.match(/data-variant="solid"/g) ?? []).toHaveLength(1);
    expect(editorHtml.indexOf('data-home-team-waiting')).toBeLessThan(editorHtml.indexOf('data-home-campaign-doors'));
    expect(editorHtml).toContain('1일째 대기');
    expect(editorHtml).toContain('오늘 요청');
    expect(editorHtml).toContain('data-ops-badge="active"');
    expect(editorHtml).toContain('진행 중');
    expect(editorHtml).toContain('게시 1 · 조회 186,400');
    expect(editorHtml).toContain('data-ops-stage="draft"');
    expect(editorHtml).toContain(`>${ko.campaignOpsV2.home.revisionTag}<`);
    assertNoNestedAnchors(editorHtml);

    const viewerHtml = renderHome({ projects, totalProjects: 2, campaignIds: ['proj-camp'], reviews, posts, canRequest: false });
    expect(viewerHtml).toContain('data-home-primary-review');
    expect(viewerHtml.match(/data-variant="solid"/g) ?? []).toHaveLength(1);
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

  it('caps the single-column performance ledger at top 5 posts, marks partial metrics, and renders viewAllPerformance when >5', () => {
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
    expect(html).not.toContain('@very_long_creator_handle_number_1');
    expect(html).toContain(`aria-label="${ko.campaignOpsV2.home.performanceWall.unmeasuredLabel}"`);
    assertNoNestedAnchors(html);
  });
});
