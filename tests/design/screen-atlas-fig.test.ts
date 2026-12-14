import { describe, expect, it } from 'vitest';
import {
  ALL_ATLAS_CAPTURE_SCREENS,
  AUTHENTICATED_ATLAS_COMPANIONS,
  SCREEN_ATLAS,
} from '@/lib/design/screen-atlas';
import {
  ATLAS_FIG_GEOMETRY,
  ATLAS_FIG_SANDBOX_PAGE,
  buildOpenPencilCommentsBriefMarkdown,
  computeAllAtlasFigLayouts,
  computeAtlasFigPageLayout,
  formatAtlasCardFrameName,
  formatAtlasForkFrameName,
  getAtlasFigPages,
  matchCommentToScreen,
  matchesSurfaceTrack,
  parseScreenIdFromNodeName,
} from '@/lib/design/screen-atlas-fig-layout';

describe('screen-atlas-fig-layout', () => {
  it('partitions every SCREEN_ATLAS route across 4 active surface pages plus 1 separated legacy page without duplicates or gaps', () => {
    const pages = getAtlasFigPages(SCREEN_ATLAS);
    expect(pages.map((p) => p.pageKey)).toEqual([
      'consumer-public',
      'consumer-app',
      'brand',
      'admin',
      'legacy',
    ]);

    const seenIds = new Set<string>();
    for (const page of pages) {
      expect(page.entries.length).toBeGreaterThan(0);
      expect(page.pageName).toContain(`(${page.entries.length})`);
      for (const entry of page.entries) {
        if (page.pageKey === 'legacy') {
          expect(entry.status).toBe('legacy');
        } else {
          expect(entry.status).not.toBe('legacy');
        }
        expect(seenIds.has(entry.id)).toBe(false);
        seenIds.add(entry.id);
      }
    }

    expect(seenIds.size).toBe(SCREEN_ATLAS.length);
  });

  it('produces non-overlapping lane headers and dynamic-height 1:1 screen cards on every page', () => {
    const sampleDims = {
      'consumer-home-desktop.webp': { width: 1440, height: 2400 },
      'consumer-home-mobile.webp': { width: 780, height: 3400 },
      'consumer-video-catalog-desktop.webp': { width: 1440, height: 1200 },
    };
    const layouts = computeAllAtlasFigLayouts(SCREEN_ATLAS, sampleDims);
    expect(layouts).toHaveLength(5);

    const publicLayout = layouts.find((l) => l.pageKey === 'consumer-public')!;
    const homeCard = publicLayout.cards.find((c) => c.entry.id === 'consumer-home')!;
    expect(homeCard.width).toBe(1920);
    expect(homeCard.desktopHeight).toBe(2400);
    expect(homeCard.mobileHeight).toBe(1700);
    expect(homeCard.height).toBe(
      ATLAS_FIG_GEOMETRY.DESKTOP_RECT.y + 2400 + ATLAS_FIG_GEOMETRY.CARD_FOOTER_HEIGHT,
    );

    const lane1 = publicLayout.lanes[0]!;
    const lane2 = publicLayout.lanes[1]!;
    expect(lane2.y).toBeGreaterThanOrEqual(
      homeCard.y + homeCard.height + ATLAS_FIG_GEOMETRY.LANE_GAP_Y,
    );
    expect(lane1.cards.length).toBeGreaterThan(0);

    for (const layout of layouts) {
      const boxes: Array<{ x: number; y: number; width: number; height: number }> = [];
      for (const lane of layout.lanes) {
        boxes.push({ x: lane.x, y: lane.y, width: lane.width, height: lane.height });
        for (const card of lane.cards) {
          boxes.push({ x: card.x, y: card.y, width: card.width, height: card.height });
        }
      }

      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i]!;
          const b = boxes[j]!;
          const overlaps =
            a.x < b.x + b.width &&
            a.x + a.width > b.x &&
            a.y < b.y + b.height &&
            a.y + a.height > b.y;
          expect(overlaps).toBe(false);
        }
      }
    }

    const empty = computeAtlasFigPageLayout([], 'admin', '04 · 어드민 (0)');
    expect(empty.totalHeight).toBe(0);
  });

  it('parses screen IDs, matches 1:1 viewport regions, and filters comments by surface track', () => {
    const home = SCREEN_ATLAS.find((item) => item.id === 'consumer-home')!;
    const brandHome = SCREEN_ATLAS.find((item) => item.id === 'brand-home')!;
    const frameName = formatAtlasCardFrameName(home, '/ko');
    expect(frameName).toContain('[consumer-home]');
    expect(parseScreenIdFromNodeName(frameName)).toBe('consumer-home');

    const layouts = computeAllAtlasFigLayouts(SCREEN_ATLAS);
    const publicLayout = layouts.find((l) => l.pageKey === 'consumer-public')!;
    const brandLayout = layouts.find((l) => l.pageKey === 'brand')!;
    const homeCard = publicLayout.cards.find((c) => c.entry.id === 'consumer-home')!;
    const brandCard = brandLayout.cards.find((c) => c.entry.id === 'brand-home')!;

    // 1) Pinned on the card frame over Desktop 1440px preview area
    const desktopPin = matchCommentToScreen(
      {
        id: 'cmt-1',
        author: 'Claude Fable 5.2',
        text: '히어로 버튼 문구 더 명확하게',
        page: publicLayout.pageName,
        node: { id: 'node-1', name: frameName },
        position: {
          x: homeCard.x + ATLAS_FIG_GEOMETRY.DESKTOP_RECT.x + 900,
          y: homeCard.y + ATLAS_FIG_GEOMETRY.DESKTOP_RECT.y + 80,
        },
      },
      layouts,
    );
    expect(desktopPin.entry?.id).toBe('consumer-home');
    expect(desktopPin.matchMethod).toBe('node_name');
    expect(desktopPin.viewportHint).toBe('desktop');

    // 2) Unpinned comment dropped inside Mobile 390px preview area
    const mobileBbox = matchCommentToScreen(
      {
        id: 'cmt-2',
        author: 'Antigravity',
        text: '모바일 여백 16px로 줄이기',
        page: publicLayout.pageName,
        node: null,
        position: {
          x: homeCard.x + ATLAS_FIG_GEOMETRY.MOBILE_RECT.x + 80,
          y: homeCard.y + ATLAS_FIG_GEOMETRY.MOBILE_RECT.y + 100,
        },
      },
      layouts,
    );
    expect(mobileBbox.entry?.id).toBe('consumer-home');
    expect(mobileBbox.matchMethod).toBe('bbox');
    expect(mobileBbox.viewportHint).toBe('mobile');

    // 3) Unpinned comment slightly outside the card bounds (< 400px)
    const nearby = matchCommentToScreen(
      {
        id: 'cmt-3',
        author: 'Founder',
        text: '옆 흐름으로 연결',
        page: '01 · 개인 공개',
        position: {
          x: homeCard.x + homeCard.width + 24,
          y: homeCard.y + 100,
        },
      },
      layouts,
    );
    expect(nearby.entry?.id).toBe('consumer-home');
    expect(nearby.matchMethod).toBe('nearest');

    const brandComment = matchCommentToScreen(
      {
        id: 'cmt-4',
        author: 'Claude Fable 5.2',
        text: '브랜드 온보딩 진행률 표시 필요',
        page: brandLayout.pageName,
        node: { id: 'node-b1', name: formatAtlasCardFrameName(brandHome, '/brand/home') },
        position: {
          x: brandCard.x + 200,
          y: brandCard.y + 300,
        },
      },
      layouts,
    );

    expect(matchesSurfaceTrack('consumer-public', 'consumer')).toBe(true);
    expect(matchesSurfaceTrack('shared', 'brand')).toBe(true);
    expect(matchesSurfaceTrack('admin', 'brand')).toBe(false);

    const consumerBrief = buildOpenPencilCommentsBriefMarkdown(
      [desktopPin, mobileBbox, brandComment],
      { surfaceTrack: 'consumer' },
    );
    expect(consumerBrief).toContain('`consumer-home`');
    expect(consumerBrief).not.toContain('`brand-home`');
    expect(consumerBrief).toContain('app/(marketing)/[locale]/page.tsx');

    const brandBrief = buildOpenPencilCommentsBriefMarkdown(
      [desktopPin, mobileBbox, brandComment],
      { surfaceTrack: 'brand' },
    );
    expect(brandBrief).toContain('`brand-home`');
    expect(brandBrief).not.toContain('`consumer-home`');

    // Locked main mirror & sandbox 05 fork node parsing compatibility
    expect(ATLAS_FIG_SANDBOX_PAGE.pageKey).toBe('sandbox');
    expect(ATLAS_FIG_SANDBOX_PAGE.prefix).toBe('✏️ 05 ·');
    const forkName = formatAtlasForkFrameName(home, '/ko');
    expect(parseScreenIdFromNodeName(forkName)).toBe('consumer-home');
    const lockedPin = matchCommentToScreen(
      {
        id: 'cmt-locked-1',
        author: 'Founder',
        text: '잠긴 01 페이지 코멘트 테스트',
        page: '🔒 01 · 개인 공개 (23)',
        position: {
          x: homeCard.x + homeCard.width + 24,
          y: homeCard.y + 100,
        },
      },
      layouts,
    );
    expect(lockedPin.entry?.id).toBe('consumer-home');
    expect(lockedPin.pageKey).toBe('consumer-public');
  });

  it('includes 8 signed-in companion journeys in consumer-app and moves retired single-order Toss routes to legacy', () => {
    expect(AUTHENTICATED_ATLAS_COMPANIONS).toHaveLength(8);
    const companionIds = new Set<string>();
    for (const entry of AUTHENTICATED_ATLAS_COMPANIONS) {
      expect(entry.id.startsWith('auth-')).toBe(true);
      expect(entry.authRole).toBe('member');
      expect(entry.surface).toBe('consumer-app');
      expect(entry.flowId).toBe('app-signed-in-journeys');
      expect(entry.status).toBe('live');
      expect(companionIds.has(entry.id)).toBe(false);
      companionIds.add(entry.id);
    }

    const pages = getAtlasFigPages(ALL_ATLAS_CAPTURE_SCREENS);
    const consumerAppPage = pages.find((p) => p.pageKey === 'consumer-app')!;
    const legacyPage = pages.find((p) => p.pageKey === 'legacy')!;

    for (const id of [
      'auth-consumer-home',
      'auth-consumer-direct',
      'auth-consumer-pricing',
      'auth-consumer-template-make',
      'auth-consumer-maker-profile',
      'auth-consumer-campaign-detail',
      'auth-creator-format-new',
      'auth-creator-post-new',
    ]) {
      expect(consumerAppPage.entries.some((e) => e.id === id)).toBe(true);
    }

    expect(legacyPage.entries.some((e) => e.id === 'app-billing-toss-checkout')).toBe(true);
    expect(legacyPage.entries.some((e) => e.id === 'app-billing-toss-return')).toBe(true);
    expect(consumerAppPage.entries.some((e) => e.id === 'app-billing-toss-checkout')).toBe(false);
  });
});
