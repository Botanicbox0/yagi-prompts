import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SCREEN_ATLAS,
  SCREEN_FLOW_LANES,
  atlasSummaryCounts,
  buildAgentReviewBriefMarkdown,
  groupScreensByFlow,
  type ScreenReviewState,
  type ScreenStateKind,
} from '@/lib/design/screen-atlas';

function collectAppPages(dir: string, root: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectAppPages(full, root));
    } else if (entry.name === 'page.tsx') {
      out.push(relative(root, full).replaceAll('\\', '/'));
    }
  }
  return out.sort();
}

describe('TWINGS Web Screen Atlas manifest', () => {
  const root = process.cwd();
  const diskPages = collectAppPages(join(root, 'app'), root);

  it('maintains an exact 1:1 bijection between app/**/page.tsx on disk and SCREEN_ATLAS', () => {
    const manifestFiles = SCREEN_ATLAS.map((entry) => entry.file).sort();
    const missingFromManifest = diskPages.filter((file) => !manifestFiles.includes(file));
    const missingFromDisk = manifestFiles.filter((file) => !diskPages.includes(file));

    expect(missingFromManifest).toEqual([]);
    expect(missingFromDisk).toEqual([]);
    expect(new Set(manifestFiles).size).toBe(diskPages.length);
  });

  it('has unique slug-safe ids, valid flow lanes, matching surfaces, non-empty bilingual metadata, and domains', () => {
    const laneMap = new Map(SCREEN_FLOW_LANES.map((lane) => [lane.id, lane]));
    const ids = new Set<string>();

    expect(SCREEN_FLOW_LANES.length).toBeGreaterThanOrEqual(16);

    for (const entry of SCREEN_ATLAS) {
      expect(entry.id).toMatch(/^[a-z0-9-]+$/);
      expect(ids.has(entry.id), `duplicate id: ${entry.id}`).toBe(false);
      ids.add(entry.id);

      const lane = laneMap.get(entry.flowId);
      expect(lane, `missing flow lane ${entry.flowId} for ${entry.id}`).toBeDefined();
      expect(lane?.surface, `surface mismatch for ${entry.id}`).toBe(entry.surface);

      expect(entry.routePattern.trim().length, `empty routePattern for ${entry.id}`).toBeGreaterThan(0);
      expect(entry.samplePath.trim().length, `empty samplePath for ${entry.id}`).toBeGreaterThan(0);
      expect(entry.title.ko.trim().length, `empty title.ko for ${entry.id}`).toBeGreaterThan(0);
      expect(entry.title.en.trim().length, `empty title.en for ${entry.id}`).toBeGreaterThan(0);
      expect(entry.intent.ko.trim().length, `empty intent.ko for ${entry.id}`).toBeGreaterThan(0);
      expect(entry.intent.en.trim().length, `empty intent.en for ${entry.id}`).toBeGreaterThan(0);
      expect(entry.primaryAction.ko.trim().length, `empty primaryAction.ko for ${entry.id}`).toBeGreaterThan(0);
      expect(entry.primaryAction.en.trim().length, `empty primaryAction.en for ${entry.id}`).toBeGreaterThan(0);
      expect(entry.domains.length, `empty domains for ${entry.id}`).toBeGreaterThanOrEqual(1);
    }
  });

  it('validates LOOM requiredStates and designDecisions metadata and ensures core mobile funnel coverage', () => {
    const allowedStates = new Set<ScreenStateKind>(['loading', 'empty', 'error', 'sheet', 'auth_gate']);
    const byId = new Map(SCREEN_ATLAS.map((entry) => [entry.id, entry]));

    for (const entry of SCREEN_ATLAS) {
      if (entry.requiredStates) {
        expect(new Set(entry.requiredStates).size, `duplicate requiredStates on ${entry.id}`).toBe(
          entry.requiredStates.length,
        );
        for (const state of entry.requiredStates) {
          expect(allowedStates.has(state), `invalid state ${state} on ${entry.id}`).toBe(true);
        }
      }
      if (entry.designDecisions) {
        for (const decision of entry.designDecisions) {
          expect(decision.trim().length, `empty designDecision on ${entry.id}`).toBeGreaterThan(0);
        }
      }
    }

    for (const coreId of [
      'consumer-home',
      'consumer-template-detail',
      'app-identity-selfie',
      'app-render-detail',
      'consumer-direct-studio',
    ]) {
      const entry = byId.get(coreId);
      expect(entry, `missing core screen ${coreId}`).toBeDefined();
      expect(entry?.requiredStates?.length ?? 0, `missing requiredStates on ${coreId}`).toBeGreaterThanOrEqual(1);
      expect(entry?.designDecisions?.length ?? 0, `missing designDecisions on ${coreId}`).toBeGreaterThanOrEqual(1);
    }
  });

  it('groups screens into ordered flow lanes and computes accurate summary counts', () => {
    const grouped = groupScreensByFlow();
    const totalGrouped = grouped.reduce((sum, group) => sum + group.screens.length, 0);
    expect(totalGrouped).toBe(SCREEN_ATLAS.length);

    const summary = atlasSummaryCounts();
    expect(summary.total).toBe(SCREEN_ATLAS.length);
    expect(summary.byStatus.live + summary.byStatus.flag_off + summary.byStatus.legacy).toBe(
      SCREEN_ATLAS.length,
    );
  });

  it('exports an agent-ready Markdown review brief referencing source paths, domains, notes, and OpenPencil CLI commands', () => {
    const reviews: ScreenReviewState = {
      'consumer-home': {
        verdict: 'needs_edit',
        note: '히어로 아래 추천 템플릿 CTA 간격을 더 좁히고 싶음',
        updatedAt: '2026-12-12T10:00:00Z',
      },
      'app-legacy-library': {
        verdict: 'merge_or_drop',
        note: '레거시 플레이북 보관함은 개인 템플릿 흐름에서 완전히 정리 검토',
        updatedAt: '2026-12-12T10:05:00Z',
      },
      'brand-studio-home': {
        verdict: 'approved',
        note: '의도대로 동작함',
        updatedAt: '2026-12-12T10:06:00Z',
      },
    };

    const briefKo = buildAgentReviewBriefMarkdown(reviews, 'ko');
    expect(briefKo).toContain('app/(marketing)/[locale]/page.tsx');
    expect(briefKo).toContain('app/(app)/library/page.tsx');
    expect(briefKo).toContain('히어로 아래 추천 템플릿 CTA 간격을 더 좁히고 싶음');
    expect(briefKo).toContain('npm run canvas -- pull consumer-home');
    expect(briefKo).toContain('prompts');
    expect(briefKo).toContain('Required states');
    expect(briefKo).toContain('Design decisions');
    expect(briefKo).not.toContain('의도대로 동작함');

    const briefEn = buildAgentReviewBriefMarkdown(reviews, 'en');
    expect(briefEn).toContain('app/(marketing)/[locale]/page.tsx');
    expect(briefEn).toContain('npm run canvas -- pull consumer-home');
  });
});
