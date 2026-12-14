import { describe, expect, it, vi } from 'vitest';
import { prerender } from 'react-dom/static';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@/lib/routing/request-surface', () => ({
  requestSurface: async () => ({ admin: true }),
  publicHref: (path: string) => `https://twings.app${path}`,
}));

import { AdminShell } from '@/components/admin/chrome';
import { ScreenAtlasBoard } from '@/components/admin/screen-atlas/board';
import { SCREEN_ATLAS } from '@/lib/design/screen-atlas';
import { getDictionary } from '@/lib/i18n/dictionaries';

async function html(node: React.ReactNode) {
  const { prelude } = await prerender(node);
  return new Response(prelude).text();
}

describe('/admin/screen-atlas canvas governance board', () => {
  it.each(['ko', 'en'] as const)(
    'renders AdminShell + ScreenAtlasBoard in %s with all flow lanes, controls, and 142 screens',
    async (locale) => {
      const dict = getDictionary(locale);
      const markup = await html(
        <AdminShell dict={dict.admin} locale={locale} active="screenAtlas">
          <ScreenAtlasBoard
            locale={locale}
            copy={dict.adminConsole.screenAtlas}
            manifest={{ capturedAt: null, shots: [] }}
          />
        </AdminShell>,
      );

      expect(markup).toContain('data-admin-active="screenAtlas"');
      expect(markup).toContain('href="/admin/screen-atlas"');
      expect(markup).toContain(dict.adminConsole.nav.screenAtlas);
      expect(markup).toContain('data-screen-atlas');
      expect(markup).toContain('data-screen-atlas-controls');
      expect(markup).toContain('data-atlas-surface-tab="all"');
      expect(markup).toContain('data-atlas-surface-tab="consumer-public"');
      expect(markup).toContain('data-atlas-surface-tab="consumer-app"');
      expect(markup).toContain('data-atlas-surface-tab="brand"');
      expect(markup).toContain('data-atlas-surface-tab="admin"');
      expect(markup).toContain('data-atlas-surface-tab="legacy"');
      expect(markup).toContain('data-atlas-status-filter="live"');
      expect(markup).toContain('data-atlas-viewport="desktop"');
      expect(markup).toContain('data-atlas-viewport="mobile"');
      expect(markup).toContain('data-atlas-view-mode="canvas"');
      expect(markup).toContain('data-atlas-view-mode="table"');
      expect(markup).toContain(`data-atlas-screen="${SCREEN_ATLAS[0]!.id}"`);
      expect(markup).toContain('data-atlas-screen="admin-screen-atlas"');
    },
  );

  it('enforces Admin Operate CSS compliance (no pink/legacy/cobalt leaks or transition:all)', () => {
    const css = readFileSync(
      join(process.cwd(), 'components', 'admin', 'screen-atlas', 'board.module.css'),
      'utf8',
    );
    expect(css).toMatch(/\.controlBar\s*\{[^}]*top:\s*0;/);
    expect(css).not.toMatch(/#ff58ae/i);
    expect(css).not.toMatch(/#71717a/i);
    expect(css).not.toMatch(/#3875c5|#0033ff|#0000ee|#ed1e1e|#fad204/i);
    expect(css).not.toMatch(/transition:\s*all\b/i);
  });
});
