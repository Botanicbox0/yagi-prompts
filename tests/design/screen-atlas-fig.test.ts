import { describe, expect, it } from 'vitest';
import { SCREEN_ATLAS } from '@/lib/design/screen-atlas';
import {
  ATLAS_FIG_GEOMETRY,
  buildOpenPencilCommentsBriefMarkdown,
  computeAllAtlasFigLayouts,
  formatAtlasCardFrameName,
  getAtlasFigPages,
  matchCommentToScreen,
  parseScreenIdFromNodeName,
} from '@/lib/design/screen-atlas-fig-layout';

describe('screen-atlas-fig-layout', () => {
  it('partitions every SCREEN_ATLAS route across 4 surface pages without duplicates or gaps', () => {
    const pages = getAtlasFigPages(SCREEN_ATLAS);
    expect(pages.map((p) => p.pageKey)).toEqual([
      'consumer-public',
      'consumer-app',
      'brand',
      'admin',
    ]);

    const seenIds = new Set<string>();
    for (const page of pages) {
      expect(page.entries.length).toBeGreaterThan(0);
      expect(page.pageName).toContain(`(${page.entries.length})`);
      for (const entry of page.entries) {
        expect(seenIds.has(entry.id)).toBe(false);
        seenIds.add(entry.id);
      }
    }

    expect(seenIds.size).toBe(SCREEN_ATLAS.length);
  });

  it('produces non-overlapping lane headers and screen cards on every page', () => {
    const layouts = computeAllAtlasFigLayouts(SCREEN_ATLAS);
    expect(layouts).toHaveLength(4);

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
  });

  it('parses screen IDs and matches pinned, bbox, and nearby unpinned comments to screens', () => {
    const home = SCREEN_ATLAS.find((item) => item.id === 'consumer-home')!;
    const frameName = formatAtlasCardFrameName(home, '/ko');
    expect(frameName).toContain('[consumer-home]');
    expect(parseScreenIdFromNodeName(frameName)).toBe('consumer-home');

    const layouts = computeAllAtlasFigLayouts(SCREEN_ATLAS);
    const publicLayout = layouts.find((l) => l.pageKey === 'consumer-public')!;
    const homeCard = publicLayout.cards.find((c) => c.entry.id === 'consumer-home')!;

    // 1) Pinned on the card frame over Desktop preview area
    const desktopPin = matchCommentToScreen(
      {
        id: 'cmt-1',
        author: 'Founder',
        text: '히어로 버튼 문구 더 명확하게',
        page: publicLayout.pageName,
        node: { id: 'node-1', name: frameName },
        position: {
          x: homeCard.x + ATLAS_FIG_GEOMETRY.DESKTOP_RECT.x + 120,
          y: homeCard.y + ATLAS_FIG_GEOMETRY.DESKTOP_RECT.y + 80,
        },
      },
      layouts,
    );
    expect(desktopPin.entry?.id).toBe('consumer-home');
    expect(desktopPin.matchMethod).toBe('node_name');
    expect(desktopPin.viewportHint).toBe('desktop');

    // 2) Unpinned comment dropped inside Mobile preview area
    const mobileBbox = matchCommentToScreen(
      {
        id: 'cmt-2',
        author: 'Founder',
        text: '모바일 여백 16px로 줄이기',
        page: publicLayout.pageName,
        node: null,
        position: {
          x: homeCard.x + ATLAS_FIG_GEOMETRY.MOBILE_RECT.x + 40,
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

    const md = buildOpenPencilCommentsBriefMarkdown([desktopPin, mobileBbox]);
    expect(md).toContain('`consumer-home`');
    expect(md).toContain('app/(marketing)/[locale]/page.tsx');
    expect(md).toContain('npm run atlas:comments -- --resolve cmt-1');
    expect(md).toContain('npm run atlas:sync -- --screen consumer-home');
  });
});
