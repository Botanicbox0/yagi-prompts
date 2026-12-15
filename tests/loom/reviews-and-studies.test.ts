import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { LOOM_STUDIES, listLoomStudies } from '@/components/loom/registry';
import { EngineArchitectureMap } from '@/components/loom/engine-architecture-map';
import { SystemEfficiencyPanel } from '@/components/loom/system-efficiency-panel';
import { SCREEN_ATLAS } from '@/lib/design/screen-atlas';
import {
  buildAsideQaPrompt,
  buildLoomRepairBriefMarkdown,
} from '@/lib/loom/reviews';
import {
  addLoomPinComment,
  deleteLoomPinComment,
  readLoomReviewsStore,
  toggleLoomPinResolved,
  upsertLoomScreenReview,
} from '@/lib/loom/reviews-store';
import {
  LOOM_VARIANT_IDS,
  formatLoomDecisionBrief,
  formatLoomSelectionSummary,
  resolveLoomPicks,
} from '@/lib/loom/types';

const FORBIDDEN_PATTERN =
  /\{\{\s*(?:selfie|face)\s*\}\}|\b(?:RECIPE\s+V2|STAGE\s+01|PLAYBOOK_MODE|nhokkikjkzjalxqsbzuk)\b|#(?:ED1E1E|FAD204)\b/i;

describe('TWINGS LOOM studies registry & hygiene', () => {
  it('registers all 5 pillar studies with 4 clean variants each', () => {
    const studies = listLoomStudies();
    const slugs = studies.map((s) => s.slug);
    expect(slugs).toEqual(
      expect.arrayContaining([
        'template-customizer-make',
        'blog-sota-editor',
        'twing-studio-composer',
        'maker-fast-publish',
        'video-discovery-bar',
      ]),
    );

    for (const study of studies) {
      const entry = LOOM_STUDIES[study.slug];
      expect(entry).toBeDefined();
      expect(study.variants).toHaveLength(4);
      expect(study.states.length).toBeGreaterThan(0);

      for (const variantId of LOOM_VARIANT_IDS) {
        const Comp = entry!.components[variantId];
        for (const st of study.states) {
          const html = renderToStaticMarkup(createElement(Comp, { state: st.id }));
          expect(html.length).toBeGreaterThan(100);
          expect(html).not.toMatch(FORBIDDEN_PATTERN);
        }
      }
    }
  });

  it('renders EngineArchitectureMap and SystemEfficiencyPanel without forbidden tokens', () => {
    const engineHtml = renderToStaticMarkup(createElement(EngineArchitectureMap));
    expect(engineHtml).toContain('HappyWan');
    expect(engineHtml).toContain('autoMaskOutfitReference');
    expect(engineHtml).toContain('data-loom-engine-map');
    expect(engineHtml).not.toMatch(FORBIDDEN_PATTERN);

    const systemHtml = renderToStaticMarkup(createElement(SystemEfficiencyPanel));
    expect(systemHtml).toContain('npm run lint:fast');
    expect(systemHtml).toContain('data-loom-system-efficiency');
    expect(systemHtml).not.toMatch(FORBIDDEN_PATTERN);
  });

  it('formats independent Desktop and Mobile picks accurately', () => {
    const picks = resolveLoomPicks({
      selectedDesktopVariant: 'D',
      selectedMobileVariant: 'A',
    });
    expect(picks).toEqual({ desktop: 'D', mobile: 'A' });
    expect(formatLoomSelectionSummary('D', 'A')).toBe('Desktop D · Mobile A 확정');
    expect(
      formatLoomDecisionBrief({
        slug: 'template-customizer-make',
        targetFile: 'components/twings/studio.tsx',
        desktop: 'D',
        mobile: 'A',
        note: '데스크톱은 스플릿, 모바일은 아코디언',
      }),
    ).toBe(
      '[LOOM 확정] study=template-customizer-make desktop=D mobile=A target=components/twings/studio.tsx note="데스크톱은 스플릿, 모바일은 아코디언"',
    );
  });
});

describe('TWINGS LOOM repo-backed reviews & DOM pin comments', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('persists verdicts, notes, and DOM pin comments and builds AI repair & Aside QA briefs', () => {
    const dir = mkdtempSync(join(os.tmpdir(), 'twings-loom-reviews-'));
    tempDirs.push(dir);
    const storeFile = join(dir, 'loom-reviews.json');

    expect(readLoomReviewsStore(storeFile).screens).toEqual({});

    upsertLoomScreenReview(
      {
        screenId: 'consumer-template-detail',
        verdict: 'needs_edit',
        note: '크레딧 카드가 만드는 법보다 항상 위에 있어야 함',
      },
      storeFile,
    );

    const { pin } = addLoomPinComment(
      {
        screenId: 'consumer-template-detail',
        author: '대표',
        text: '의상 교체 버튼에 회색 얼굴 마스킹 안내 추가',
        selector: 'button[data-template-make]',
        elementText: '내 얼굴로 만들기',
        tagName: 'button',
        xPercent: 72.5,
        yPercent: 41.2,
        viewport: 'desktop',
      },
      storeFile,
    );

    const loaded = readLoomReviewsStore(storeFile);
    expect(loaded.screens['consumer-template-detail']?.pins).toHaveLength(1);
    expect(loaded.screens['consumer-template-detail']?.pins[0]?.id).toBe(pin.id);

    const brief = buildLoomRepairBriefMarkdown({
      entries: SCREEN_ATLAS,
      store: loaded,
    });
    expect(brief).toContain('[consumer-template-detail]');
    expect(brief).toContain('button[data-template-make]');
    expect(brief).toContain('의상 교체 버튼에 회색 얼굴 마스킹 안내 추가');

    const toggled = toggleLoomPinResolved(
      { screenId: 'consumer-template-detail', pinId: pin.id },
      storeFile,
    );
    expect(toggled.screens['consumer-template-detail']?.pins[0]?.resolved).toBe(true);

    const afterDelete = deleteLoomPinComment(
      { screenId: 'consumer-template-detail', pinId: pin.id },
      storeFile,
    );
    expect(afterDelete.screens['consumer-template-detail']?.pins).toHaveLength(0);

    const screen = SCREEN_ATLAS.find((s) => s.id === 'consumer-template-detail')!;
    const asidePrompt = buildAsideQaPrompt(screen);
    expect(asidePrompt).toContain('[Aside 라이브 브라우저 QA 요청]');
    expect(asidePrompt).toContain('https://twings.app');
  });
});
