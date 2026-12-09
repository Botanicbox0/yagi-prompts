import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DESIGN_SYSTEM_MEDIA_FILES } from '@/lib/design/media-allowlist';
import {
  COMPARE_LAB_PRESETS,
  COMPONENT_USAGE_CONTRACTS,
  CONTRAST_MATRIX_DARK,
  CONTRAST_MATRIX_LIGHT,
  MEDIA_LAB_PRESETS,
  OPERATE_STATUS_MATRIX,
  PRIMITIVE_COLOR_SWATCHES,
  TOKENS,
  contrastRatio,
  wcagAssess,
} from '@/lib/design/tokens';
import { adminRouteAllowed } from '@/lib/routing/surfaces';

const tokensRaw = JSON.parse(readFileSync(join(process.cwd(), 'docs', 'design', 'tokens.json'), 'utf8')) as typeof TOKENS;
const designSystemDoc = readFileSync(join(process.cwd(), 'docs', 'design', 'DESIGN_SYSTEM.md'), 'utf8');
const agentsDoc = readFileSync(join(process.cwd(), 'AGENTS.md'), 'utf8');
const adminWorkspaceCss = readFileSync(join(process.cwd(), 'app', '(admin)', 'workspace.css'), 'utf8');

describe('TWINGS Design System v2.2 standardized tokens & contract', () => {
  it('follows W3C Design Tokens 2-tier format with OKLCH metadata and operate tier', () => {
    expect(tokensRaw.$extensions.twings.version).toBe('2.2.0');
    expect(tokensRaw.primitive.color).toBeDefined();
    expect(tokensRaw.semantic.light).toBeDefined();
    expect(tokensRaw.semantic.light.action.solid).toBeDefined();
    expect(tokensRaw.semantic.dark).toBeDefined();
    expect(tokensRaw.semantic.dark.action.solid).toBeDefined();
    expect(tokensRaw.semantic.density.compact).toBeDefined();
    expect(tokensRaw.semantic.operate).toBeDefined();
    expect(tokensRaw.semantic.operate.status.fail.fg).toBe('#A3392F');
    expect(tokensRaw.semantic.operate.status.warn.fg).toBe('#8A4B06');
    expect(tokensRaw.semantic.operate.status.hold.fg).toBe('#505058');
    expect(OPERATE_STATUS_MATRIX.map((item) => item.id)).toEqual([
      'op-action',
      'op-progress',
      'op-done',
      'op-warn',
      'op-hold',
      'op-fail',
      'op-muted',
    ]);

    expect(PRIMITIVE_COLOR_SWATCHES.length).toBeGreaterThanOrEqual(25);
    for (const swatch of PRIMITIVE_COLOR_SWATCHES) {
      expect(swatch.hex).toMatch(/^#[0-9A-F]{6}$/);
      expect(swatch.oklch).toMatch(/^oklch\(/);
    }
  });

  it('maps the 3 official product surfaces, enforces compact Admin density, and locks rule in AGENTS.md', () => {
    const surfaces = tokensRaw.$extensions.twings.surfaces;
    expect(surfaces.consumer.theme).toBe('light');
    expect(surfaces.consumer.density).toBe('default');
    expect(surfaces.brand.theme).toBe('dark');
    expect(surfaces.brand.density).toBe('default');
    expect(surfaces.admin.theme).toBe('light');
    expect(surfaces.admin.density).toBe('compact');

    expect(designSystemDoc).toContain('twings.app');
    expect(designSystemDoc).toContain('brand.twings.app');
    expect(designSystemDoc).toContain('admin.twings.app');
    expect(designSystemDoc).toContain('compact');
    expect(agentsDoc).toContain('docs/design/DESIGN_SYSTEM.md');
    expect(agentsDoc).toContain('components/ui/*');
  });

  it('passes WCAG AA (>= 4.5:1) on every approved Light and Dark semantic pair and flags white-on-pink as FAIL', () => {
    for (const pair of CONTRAST_MATRIX_LIGHT) {
      const result = wcagAssess(pair.fg, pair.bg, '#FFFFFF');
      if (pair.expectedPass) {
        expect(result.passesAA, pair.id).toBe(true);
        expect(result.ratio, pair.id).toBeGreaterThanOrEqual(4.5);
      } else {
        expect(result.passesAA, pair.id).toBe(false);
        expect(result.ratio, pair.id).toBeLessThan(3.0);
      }
    }

    for (const pair of CONTRAST_MATRIX_DARK) {
      const result = wcagAssess(pair.fg, pair.bg, '#08080A');
      expect(result.passesAA, pair.id).toBe(true);
      expect(result.ratio, pair.id).toBeGreaterThanOrEqual(4.5);
    }

    for (const pair of OPERATE_STATUS_MATRIX) {
      const result = wcagAssess(pair.fg, pair.bg, '#FFFFFF');
      expect(result.passesAA, pair.id).toBe(true);
      expect(result.ratio, pair.id).toBeGreaterThanOrEqual(4.5);
    }

    // Explicitly prove normalized v2.1 muted #63636B passes on #F6F6F7 while legacy #71717A failed
    expect(contrastRatio('#63636B', '#F6F6F7')).toBeGreaterThanOrEqual(5.5);
    expect(contrastRatio('#71717A', '#F4F4F5')).toBeLessThan(4.5);
  });

  it('documents Negative Constraints and all 10 canonical Usage Contracts (including Generative UX) in DESIGN_SYSTEM.md', () => {
    expect(COMPONENT_USAGE_CONTRACTS.length).toBe(10);
    expect(designSystemDoc).toContain('Negative Constraints');
    expect(designSystemDoc).toContain('#FFFFFF');
    expect(designSystemDoc).toContain('#FF58AE');
    expect(designSystemDoc).toContain('5%');
    for (const spec of COMPONENT_USAGE_CONTRACTS) {
      expect(designSystemDoc, spec.name).toContain(spec.source);
    }
  });

  it('serves every curated Media Lab and Before/After asset on admin GET/HEAD while excluding morphic and studio-demo files', () => {
    expect(MEDIA_LAB_PRESETS.map((p) => p.id)).toEqual(['21:9', '16:9', '4:3', '1:1', '4:5', '9:16']);

    for (const preset of MEDIA_LAB_PRESETS) {
      for (const path of [preset.imageA, preset.imageB, preset.video, preset.poster]) {
        expect(DESIGN_SYSTEM_MEDIA_FILES.has(path), `missing in allowlist: ${path}`).toBe(true);
      }
    }
    for (const cmp of COMPARE_LAB_PRESETS) {
      expect(DESIGN_SYSTEM_MEDIA_FILES.has(cmp.beforeSrc), `missing compare before: ${cmp.beforeSrc}`).toBe(true);
      expect(DESIGN_SYSTEM_MEDIA_FILES.has(cmp.afterSrc), `missing compare after: ${cmp.afterSrc}`).toBe(true);
    }

    for (const mediaPath of DESIGN_SYSTEM_MEDIA_FILES) {
      expect(mediaPath).not.toMatch(/morphic/i);
      expect(mediaPath).not.toContain('/reel/studio-demo/');
      expect(existsSync(join(process.cwd(), 'public', mediaPath)), `missing file on disk: ${mediaPath}`).toBe(true);
      expect(adminRouteAllowed(mediaPath, 'GET'), `GET ${mediaPath}`).toBe(true);
      expect(adminRouteAllowed(mediaPath, 'HEAD'), `HEAD ${mediaPath}`).toBe(true);
      expect(adminRouteAllowed(mediaPath, 'POST'), `POST ${mediaPath}`).toBe(false);
    }
  });

  it('keeps app/(admin)/workspace.css Operate CSS variables aligned with tokens.json and blocks pink leakage', () => {
    const cssLower = adminWorkspaceCss.toLowerCase();
    const expectedVars: Array<[string, string]> = [
      ['--admin-canvas', tokensRaw.primitive.color.neutral['100'].$value],
      ['--admin-surface-2', tokensRaw.primitive.color.neutral['100'].$value],
      ['--admin-paper', tokensRaw.primitive.color.neutral['0'].$value],
      ['--admin-ink', tokensRaw.primitive.color.neutral.inkLight.$value],
      ['--admin-muted', tokensRaw.primitive.color.neutral['500'].$value],
      ['--op-danger-ink', tokensRaw.semantic.operate.status.fail.fg],
      ['--op-danger-bg', tokensRaw.semantic.operate.status.fail.bg],
      ['--op-success-ink', tokensRaw.semantic.operate.status.done.fg],
      ['--op-success-bg', tokensRaw.semantic.operate.status.done.bg],
      ['--op-warn-ink', tokensRaw.semantic.operate.status.warn.fg],
      ['--op-warn-bg', tokensRaw.semantic.operate.status.warn.bg],
    ];
    for (const [cssVar, hex] of expectedVars) {
      expect(cssLower, cssVar).toContain(`${cssVar}: ${hex.toLowerCase()};`);
    }
    expect(cssLower).toContain('html[data-admin-console] .admin-console');
    expect(cssLower).toContain('--accent: #09090b;');
    expect(cssLower).toContain('--ys-select: #09090b;');
    expect(cssLower).toContain('--ys-select-soft: #ececef;');
    expect(cssLower).toContain('--ys-focus: #09090b;');
    expect(cssLower).toContain('--ys-accent-text: #09090b;');
    expect(cssLower).toContain('--ys-red: #09090b;');
    expect(cssLower).toContain('--ys-danger: var(--op-danger-ink);');
    expect(cssLower).toContain('html[data-admin-console] [data-ds-preview-root]');
    expect(cssLower).toContain('--accent: #ff58ae;');
  });
});
