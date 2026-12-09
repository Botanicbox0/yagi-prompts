import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { campaignOpsV2En, campaignOpsV2Ko } from '@/messages/campaign-ops-v2';

const ROOT = process.cwd();

function collectCssFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectCssFiles(full));
    } else if (entry.name.endsWith('.css')) {
      results.push(full);
    }
  }
  return results;
}

function collectStrings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(collectStrings);
  if (value && typeof value === 'object') {
    return Object.values(value).flatMap(collectStrings);
  }
  return [];
}

describe('Brand Ops Obsidian Design System invariants', () => {
  const workspaceCss = fs.readFileSync(
    path.join(ROOT, 'app/(brand)/workspace.css'),
    'utf8',
  );

  it('defines every --ys-* variable referenced across Brand Ops CSS modules inside html[data-brand-workspace]', () => {
    const brandBlocks = [
      ...workspaceCss.matchAll(/html\[data-brand-workspace\]\s*\{([^}]+)\}/g),
    ]
      .map((m) => m[1] ?? '')
      .filter(Boolean);
    expect(brandBlocks.length).toBeGreaterThan(0);

    const defined = new Set<string>();
    for (const block of brandBlocks) {
      for (const m of block.matchAll(/(--ys-[a-z0-9-]+)\s*:/g)) {
        defined.add(m[1]!);
      }
    }

    const cssDirs = [
      path.join(ROOT, 'components/brand-workspace'),
      path.join(ROOT, 'app/(brand)'),
      path.join(ROOT, 'components/brand-rooms'),
    ];
    const cssFiles = cssDirs.flatMap(collectCssFiles);
    const missing: string[] = [];

    for (const file of cssFiles) {
      const content = fs.readFileSync(file, 'utf8');
      for (const match of content.matchAll(/var\((--ys-[a-z0-9-]+)/g)) {
        const token = match[1];
        if (!token) continue;
        if (!defined.has(token)) {
          missing.push(`${path.relative(ROOT, file)}: ${token}`);
        }
      }
    }

    expect(missing).toEqual([]);
  });

  it('contains zero rgba(17, 17, 20, ...) residue inside :where([data-brand-workspace])', () => {
    const darkScopeMatches = [
      ...workspaceCss.matchAll(
        /:where\(\[data-brand-workspace\]\)[^\n{]*\{[^}]*rgba\(17,\s*17,\s*20/gi,
      ),
    ];
    expect(darkScopeMatches.map((m) => m[0])).toEqual([]);
    expect(workspaceCss).not.toMatch(/html\[data-brand-workspace\][^\n]*rgba\(17,\s*17,\s*20/i);
  });

  it('contains zero legacy blue hex leaks (#0033ff, #3875c5, #3063a7, #2e5f9f) across Brand Ops and Rooms CSS', () => {
    const cssDirs = [
      path.join(ROOT, 'components/brand-workspace'),
      path.join(ROOT, 'app/(brand)'),
      path.join(ROOT, 'components/brand-rooms'),
    ];
    const cssFiles = cssDirs.flatMap(collectCssFiles);
    const leaks: string[] = [];

    for (const file of cssFiles) {
      const content = fs.readFileSync(file, 'utf8');
      if (/#0033ff|#3875c5|#3063a7|#2e5f9f/i.test(content)) {
        leaks.push(path.relative(ROOT, file));
      }
    }

    expect(leaks).toEqual([]);
  });

  it('keeps creator campaign track pills monochrome inside :where([data-brand-workspace])', () => {
    const match = workspaceCss.match(/:where\(\[data-brand-workspace\]\)\s*\.ys-track-pill\[data-track="creator"\]\s*\{([^}]*)\}/);
    expect(match?.[1]).toBeDefined();
    expect(match?.[1]).not.toMatch(/--ys-accent/i);
  });

  it('keeps customer/brand copy in messages/campaign-ops-v2.ts free of internal vendor terms', () => {
    const forbidden = /Slack|Meta API|크롤링|Frame\.io|브랜더진|RECIPE V2|STAGE 01/i;
    const allStrings = [
      ...collectStrings(campaignOpsV2En),
      ...collectStrings(campaignOpsV2Ko),
    ];
    const hits = allStrings.filter((line) => forbidden.test(line));
    expect(hits).toEqual([]);
  });
});
