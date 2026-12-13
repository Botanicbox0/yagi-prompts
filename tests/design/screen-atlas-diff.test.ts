import { describe, expect, it } from 'vitest';
import { resolveChangedScreenIds } from '@/lib/design/screen-atlas-diff';

describe('screen-atlas-diff', () => {
  it('maps direct page, component domain, and subtree files to bounded screen IDs while ignoring docs/tests', () => {
    const res = resolveChangedScreenIds([
      'app/(admin)/admin/prompts/[id]/inspect/page.tsx',
      'messages/ko.ts',
      'tests/design/screen-atlas-diff.test.ts',
      'docs/design/SPEC-EXAMPLE.md',
    ]);

    expect(res.fullResync).toBe(false);
    expect(res.screenIds).toEqual(['admin-prompt-inspect']);
    expect(res.reasons['admin-prompt-inspect']).toEqual([
      'page:app/(admin)/admin/prompts/[id]/inspect/page.tsx',
    ]);
  });

  it('matches component folders via domain mapping and treats global style files as full resync', () => {
    const postRes = resolveChangedScreenIds(['components/posts/post-editor.tsx']);
    expect(postRes.fullResync).toBe(false);
    expect(postRes.screenIds.length).toBeGreaterThan(0);
    expect(postRes.screenIds.length).toBeLessThan(20);
    expect(postRes.screenIds).toContain('app-creators-post-editor');

    const globalRes = resolveChangedScreenIds(['app/globals.css']);
    expect(globalRes.fullResync).toBe(true);
    expect(globalRes.screenIds.length).toBeGreaterThan(100);
  });

  it('triggers i18n full resync only when dictionary files changed alone', () => {
    const i18nOnly = resolveChangedScreenIds(['messages/ko.ts']);
    expect(i18nOnly.fullResync).toBe(true);
    expect(i18nOnly.screenIds.length).toBeGreaterThan(100);
  });
});
