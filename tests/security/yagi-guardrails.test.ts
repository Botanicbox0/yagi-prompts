import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { scanYagiGuardrails } from '@/scripts/check-yagi-guardrails';

const tempDirs: string[] = [];

function createFixture(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'twings-guardrails-'));
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const full = join(dir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content, 'utf8');
  }
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('YAGI static AST guardrails', () => {
  it('passes cleanly on the live TWINGS repository with zero violations', () => {
    expect(scanYagiGuardrails(process.cwd())).toEqual([]);
  });

  it('blocks Higgsfield imports, identifiers, and API URLs', () => {
    const root = createFixture({
      'lib/media/bad.ts': [
        "import client from '@higgsfield/cli';",
        "export const endpoint = 'https://mcp.higgsfield.ai/v1';",
        'export const higgsfield_client = client;',
      ].join('\n'),
    });
    const violations = scanYagiGuardrails(root);
    expect(violations.filter((v) => v.rule === 'no-higgsfield').length).toBeGreaterThanOrEqual(3);
  });

  it('blocks NEXT_PUBLIC secret-like environment variable references', () => {
    const root = createFixture({
      'components/billing/leak.tsx': [
        'export const a = process.env.NEXT_PUBLIC_TOSS_SECRET_KEY;',
        "export const b = process.env['NEXT_PUBLIC_SUPABASE_SERVICE_ROLE'];",
        'export const safe = process.env.NEXT_PUBLIC_APP_URL;',
      ].join('\n'),
    });
    const violations = scanYagiGuardrails(root);
    const rules = violations.filter((v) => v.rule === 'no-public-secret-env');
    expect(rules).toHaveLength(2);
  });

  it('blocks retired YAGI v1.2 red/gold hex tokens in app and components', () => {
    const root = createFixture({
      'app/(marketing)/[locale]/bad.css': '.banner { color: #ED1E1E; background: #fad204; }',
      'components/ui/bad.tsx': 'export const accent = "#ed1e1e";',
    });
    const violations = scanYagiGuardrails(root);
    expect(violations.filter((v) => v.rule === 'no-retired-yagi-palette')).toHaveLength(3);
  });

  it('blocks internal pipeline tokens in public copy while allowing admin internals', () => {
    const root = createFixture({
      'messages/ko.ts': [
        "export const ko = { hero: 'RECIPE V2 {{selfie}} STAGE 01' };",
      ].join('\n'),
      'components/prompts/card.tsx': 'export function Card() { return <p>PLAYBOOK_MODE</p>; }',
      'app/(admin)/admin/debug/page.tsx': "export const label = 'RECIPE V2 STAGE 01';",
    });
    const violations = scanYagiGuardrails(root);
    const publicLeaks = violations.filter(
      (v) => v.rule === 'no-internal-pipeline-leak-in-public-copy',
    );
    expect(publicLeaks).toHaveLength(2);
    expect(publicLeaks.every((v) => !v.file.startsWith('app/(admin)/'))).toBe(true);
  });
});
