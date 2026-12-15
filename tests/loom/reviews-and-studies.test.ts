import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
import { recordLoomStudyPick } from '@/lib/loom/pick-store';
import { loomPersonaUserId } from '@/lib/auth/loom-persona';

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

  it('records full multi-word Korean notes & referenceImages via recordLoomStudyPick without shell truncation', () => {
    const dir = mkdtempSync(join(os.tmpdir(), 'twings-loom-pick-'));
    tempDirs.push(dir);
    const metaDir = join(dir, 'components', 'loom', 'studies', 'sample-study');
    const tasteDir = join(dir, 'docs', 'design');
    mkdirSync(metaDir, { recursive: true });
    mkdirSync(tasteDir, { recursive: true });
    const metaPath = join(metaDir, 'meta.ts');
    const tastePath = join(tasteDir, 'TASTE.md');
    writeFileSync(
      metaPath,
      `export const studyMeta = {\n  slug: 'sample-study',\n  title: 'Sample',\n  route: '/ko',\n  targetFile: 'app/page.tsx',\n  selectedVariant: null,\n  selectedDesktopVariant: null,\n  selectedMobileVariant: null,\n  decisionNote: null,\n  referenceImages: [],\n};\n`,
      'utf8',
    );
    writeFileSync(tastePath, '# Taste\n', 'utf8');

    const fullNote = '공백이 여러 개 들어간 긴 메모도 절대 잘리지 않고 그대로 저장되어야 함';
    const result = recordLoomStudyPick({
      slug: 'sample-study',
      desktop: 'A',
      mobile: 'B',
      why: fullNote,
      referenceImages: ['docs/design/loom-refs/ref-1.png'],
      rootDir: dir,
    });

    expect(result.desktop).toBe('A');
    expect(result.mobile).toBe('B');
    expect(result.referenceImages).toEqual(['docs/design/loom-refs/ref-1.png']);
    const metaText = readFileSync(metaPath, 'utf8');
    expect(metaText).toContain(fullNote);
    expect(metaText).toContain('docs/design/loom-refs/ref-1.png');
    const tasteText = readFileSync(tastePath, 'utf8');
    expect(tasteText).toContain(fullNote);
    expect(tasteText).toContain('Desktop A안 · Mobile B안');
  });

  it('fences loomPersonaUserId strictly to local non-production TWINGS_LOOM=on sessions', () => {
    const devEnv: NodeJS.ProcessEnv = { NODE_ENV: 'development', TWINGS_LOOM: 'on', PLAYBOOK_MODE: 'local' };
    expect(loomPersonaUserId('admin', devEnv)).toBe('f0000000-0000-4000-8000-000000000003');
    expect(loomPersonaUserId('member', devEnv)).toBe('f0000000-0000-4000-8000-000000000001');
    expect(loomPersonaUserId('brand', devEnv)).toBe('f0000000-0000-4000-8000-000000000001');
    expect(loomPersonaUserId('anon', devEnv)).toBeNull();
    // Never active in production, without TWINGS_LOOM=on, or in cloud mode
    expect(loomPersonaUserId('admin', { NODE_ENV: 'production', TWINGS_LOOM: 'on', PLAYBOOK_MODE: 'local' })).toBeNull();
    expect(loomPersonaUserId('admin', { NODE_ENV: 'development', TWINGS_LOOM: 'off', PLAYBOOK_MODE: 'local' })).toBeNull();
    expect(loomPersonaUserId('admin', { NODE_ENV: 'development', TWINGS_LOOM: 'on', PLAYBOOK_MODE: 'cloud' })).toBeNull();
  });
});
