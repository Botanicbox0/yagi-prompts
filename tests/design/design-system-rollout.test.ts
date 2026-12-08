import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

describe('TWINGS Design System v2.1 live rollout (3 surfaces)', () => {
  it('enforces v2.1 Admin Compact tokens, fixes #0026cc cobalt hover, and uses monochrome AA primary buttons', () => {
    const adminCss = read('app/(admin)/workspace.css');
    expect(adminCss).not.toMatch(/#0026cc/i);
    expect(adminCss).toContain('--admin-canvas: #f6f6f7;');
    expect(adminCss).toContain('--admin-muted: #63636b;');
    expect(adminCss).toContain('--admin-ease: cubic-bezier(0.16, 1, 0.3, 1);');
    expect(adminCss).toMatch(/\.admin-btn-primary\s*\{[^}]*background:\s*var\(--admin-ink\);[^}]*color:\s*#ffffff;/);
    expect(adminCss).toMatch(/\.admin-btn:active\s*\{[^}]*transform:\s*scale\(0\.985\);/);
  });

  it('applies v2.1 Expo-out motion, 120ms tactile detent, dark pink focus outline, and monochrome primary button on consumer CSS', () => {
    const globalsCss = read('app/globals.css');
    expect(globalsCss).toContain('--ease-editorial: cubic-bezier(0.16, 1, 0.3, 1);');
    expect(globalsCss).toContain('--duration-tactile: 120ms;');
    expect(globalsCss).toMatch(/\[data-theme='dark'\]\s*:focus-visible\s*\{\s*outline-color:\s*var\(--color-blue\);\s*\}/);
    expect(globalsCss).toContain('.audience-button:active { background: var(--accent-pink-active); transform: scale(0.985); }');
    expect(globalsCss).toContain('.audience-button-primary');
  });

  it('aligns live consumer prompt card, make launcher, and make sheet to v2.1 concentric radii', () => {
    const promptCard = read('components/prompts/prompt-card.tsx');
    const launcher = read('components/templates/make-launcher.tsx');
    const sheet = read('components/templates/make-sheet.tsx');
    const pill = read('components/prompts/pill.ts');

    expect(promptCard).toContain('rounded-[20px]');
    expect(promptCard).toContain('group-active:scale-[0.985]');
    expect(pill).toContain('active:scale-[0.985]');
    expect(launcher).toContain('rounded-[20px] bg-[#F6F6F7]');
    expect(sheet).toContain('rounded-t-[28px]');
    expect(sheet).toContain('md:rounded-[28px]');
  });

  it('upgrades brand.twings.app dark workspace to the Obsidian 3-step ladder (#08080a / #101013 / #17171c) and v2.1 radii', () => {
    const brandCss = read('app/(brand)/workspace.css');
    expect(brandCss).toContain('--ys-canvas: #08080a;');
    expect(brandCss).toContain('--ys-surface: #101013;');
    expect(brandCss).toContain('--ys-panel: #17171c;');
    expect(brandCss).toContain('--ys-ink: #efeff1;');
    expect(brandCss).toContain('--ys-focus: var(--ys-accent);');
    expect(brandCss).toContain('--ys-r-card: 20px;');
  });
});
