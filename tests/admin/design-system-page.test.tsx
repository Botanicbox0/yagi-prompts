import { describe, expect, it, vi } from 'vitest';
import { prerender } from 'react-dom/static';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@/lib/routing/request-surface', () => ({
  requestSurface: async () => ({ admin: true }),
  publicHref: (path: string) => `https://twings.app${path}`,
}));

import { AdminShell } from '@/components/admin/chrome';
import { DesignSystemBoard } from '@/components/admin/design-system/board';
import { promptLabels } from '@/components/prompts/labels';
import { getDictionary, type Dictionary } from '@/lib/i18n/dictionaries';

async function html(node: React.ReactNode) {
  const { prelude } = await prerender(node);
  return new Response(prelude).text();
}

describe('/admin/design-system visual governance board', () => {
  it.each(['ko', 'en'] as const)('renders AdminShell + DesignSystemBoard in %s with isolated preview root and controls', async (locale) => {
    const dict = getDictionary(locale);
    const mediumTabsDict = {
      templates: { tabsLabel: dict.templates.tabsLabel },
      nav: { video: dict.nav.video, image: dict.nav.image },
    } as unknown as Dictionary;

    const markup = await html(
      <AdminShell dict={dict.admin} locale={locale} active="designSystem">
        <DesignSystemBoard
          locale={locale}
          title={dict.adminConsole.designSystem.title}
          lede={dict.adminConsole.designSystem.lede}
          promptLabels={promptLabels(dict)}
          mediumTabsDict={mediumTabsDict}
        />
      </AdminShell>,
    );

    expect(markup).toContain('data-admin-active="designSystem"');
    expect(markup).toContain('href="/admin/design-system"');
    expect(markup).toContain(dict.adminConsole.nav.designSystem);
    expect(markup).toContain('data-ds-board');
    expect(markup).toContain('data-ds-controls');
    expect(markup).toContain('data-ds-preview-root');
    expect(markup).toContain('data-ds-theme-toggle="light"');
    expect(markup).toContain('data-ds-theme-toggle="dark"');
    expect(markup).toContain('data-ds-theme-toggle="split"');
    expect(markup).toContain('data-ds-viewport-toggle="desktop"');
    expect(markup).toContain('data-ds-viewport-toggle="tablet"');
    expect(markup).toContain('data-ds-viewport-toggle="mobile"');
    expect(markup).toContain('data-ds-section-tab="foundations"');
    expect(markup).toContain('data-ds-section-tab="components"');
    expect(markup).toContain('data-ds-section-tab="media"');
    expect(markup).toContain('data-ds-section-tab="governance"');
    expect(markup).toContain('data-ds-section-tab="operate"');
  });

  it('imports canonical v2 primitives and live TWINGS production components (no mock HTML)', () => {
    const compSrc = readFileSync(
      join(process.cwd(), 'components', 'admin', 'design-system', 'components-section.tsx'),
      'utf8',
    );
    expect(compSrc).toContain("from '@/components/ui'");
    expect(compSrc).toContain("from '@/components/brand/twings-mark'");
    expect(compSrc).toContain("from '@/components/prompts/prompt-card'");
    expect(compSrc).toContain("from '@/components/templates/listing'");
    expect(compSrc).toContain("from '@/components/templates/make-sheet'");
  });

  it('guards closed Modal and Drawer native <dialog> elements, enforces sticky top:0, and exports Generative UX primitives', () => {
    const uiCss = readFileSync(
      join(process.cwd(), 'components', 'ui', 'tokens.module.css'),
      'utf8',
    );
    const boardCss = readFileSync(
      join(process.cwd(), 'components', 'admin', 'design-system', 'board.module.css'),
      'utf8',
    );
    const uiIndex = readFileSync(join(process.cwd(), 'components', 'ui', 'index.ts'), 'utf8');

    expect(uiCss).toMatch(/\.modalDialog:not\(\[open\]\),\s*\.drawerDialog:not\(\[open\]\)\s*\{[^}]*display:\s*none;/);
    expect(uiCss).toContain(".drawerDialog[open][data-side='right']");
    expect(uiCss).toContain(".drawerDialog[open][data-side='bottom']");
    expect(uiCss).toContain(".btn[data-variant='magic']");
    expect(uiCss).toContain('transform: scale(0.985)');

    expect(boardCss).toMatch(/\.controlBar\s*\{[^}]*top:\s*0;/);
    expect(uiIndex).toContain('GenerativeLoader');
    expect(uiIndex).toContain('FaceAnchorSlot');
    expect(uiIndex).toContain('MediaCompareSlider');
  });
});
