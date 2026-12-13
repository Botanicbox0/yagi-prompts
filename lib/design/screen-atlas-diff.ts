import { posix } from 'node:path';
import { SCREEN_ATLAS, type ScreenAtlasEntry } from './screen-atlas';

export interface AtlasDiffResolution {
  screenIds: string[];
  fullResync: boolean;
  reasons: Record<string, string[]>;
  ignoredFiles: string[];
}

const GLOBAL_STYLE_OR_REGISTRY_FILES = new Set([
  'app/layout.tsx',
  'app/globals.css',
  'lib/design/tokens.ts',
  'lib/design/screen-atlas.ts',
  'docs/design/tokens.json',
]);

const COMPONENT_FOLDER_TO_DOMAINS: Record<string, readonly string[]> = {
  ad: ['campaigns', 'brands'],
  admin: ['admin'],
  app: ['account', 'renders', 'identity'],
  audience: ['routing'],
  auth: ['auth'],
  billing: ['billing', 'creator-subscriptions'],
  brand: ['brands'],
  'brand-rooms': ['brand-rooms'],
  'brand-studio': ['brand-studio'],
  'brand-workspace': ['brands', 'campaigns'],
  campaigns: ['campaigns'],
  community: ['creators', 'posts'],
  contests: ['contests'],
  creators: ['creators', 'creator-platform', 'makers'],
  freestyle: ['freestyle'],
  identity: ['identity'],
  landing: ['content'],
  library: ['renders', 'prompts'],
  makers: ['makers', 'recipes'],
  marketing: ['content', 'seo'],
  nav: ['routing'],
  notify: ['notify'],
  onboarding: ['account', 'identity'],
  playbook: ['prompts'],
  posts: ['posts'],
  preview: ['prompts', 'recipes'],
  prompts: ['prompts', 'recipes'],
  pwa: ['mobile'],
  recipes: ['recipes'],
  renders: ['renders'],
  support: ['content'],
  templates: ['prompts', 'twings'],
  twings: ['twings', 'prompts'],
};

const LIB_FOLDER_TO_DOMAINS: Record<string, readonly string[]> = {
  ark: ['engines', 'video', 'renders'],
  kling: ['engines', 'video'],
  sunra: ['engines', 'video', 'brand-studio'],
  pricing: ['twings', 'billing'],
};

function normalizePath(file: string): string {
  return file.trim().replaceAll('\\', '/').replace(/^\.\//, '');
}

function addReason(
  matched: Map<string, Set<string>>,
  screenId: string,
  reason: string,
) {
  let set = matched.get(screenId);
  if (!set) {
    set = new Set<string>();
    matched.set(screenId, set);
  }
  set.add(reason);
}

function isIgnorableFile(file: string): boolean {
  if (!file) return true;
  if (
    file.startsWith('tests/') ||
    file.startsWith('supabase/') ||
    file.startsWith('scripts/') ||
    file.startsWith('.github/')
  ) {
    return true;
  }
  if (file.startsWith('docs/') && file !== 'docs/design/tokens.json') {
    return true;
  }
  if (
    file.endsWith('.md') ||
    file.endsWith('.test.ts') ||
    file.endsWith('.test.tsx') ||
    file.endsWith('.spec.ts')
  ) {
    return true;
  }
  if (
    file.startsWith('lib/design/') &&
    file !== 'lib/design/tokens.ts' &&
    file !== 'lib/design/screen-atlas.ts'
  ) {
    return true;
  }
  return false;
}

/**
 * Resolve which `SCREEN_ATLAS` entries must be re-captured when a set of repository files changes.
 * Pure & deterministic so incremental sync (`atlas:sync:changed`) and `origin/main` auto-watch
 * avoid unnecessary full 142-screen recaptures.
 */
export function resolveChangedScreenIds(
  changedFiles: readonly string[],
  entries: readonly ScreenAtlasEntry[] = SCREEN_ATLAS,
): AtlasDiffResolution {
  const normalized = [...new Set(changedFiles.map(normalizePath).filter(Boolean))];
  const matched = new Map<string, Set<string>>();
  const ignoredFiles: string[] = [];
  const messageOnlyFiles: string[] = [];
  let fullResync = false;

  for (const file of normalized) {
    if (isIgnorableFile(file)) {
      ignoredFiles.push(file);
      continue;
    }

    if (file.startsWith('messages/')) {
      messageOnlyFiles.push(file);
      continue;
    }

    if (GLOBAL_STYLE_OR_REGISTRY_FILES.has(file)) {
      fullResync = true;
      for (const entry of entries) {
        addReason(matched, entry.id, `global:${file}`);
      }
      continue;
    }

    // 1. Direct route entry file (`app/**/page.tsx`)
    const directHits = entries.filter((entry) => normalizePath(entry.file) === file);
    if (directHits.length > 0) {
      for (const hit of directHits) {
        addReason(matched, hit.id, `page:${file}`);
      }
      continue;
    }

    // 2. Shared surface shells & route-subtree layouts/loading/error files
    if (file === 'components/app/app-header.tsx' || file === 'app/(app)/layout.tsx') {
      for (const entry of entries) {
        if (entry.surface === 'consumer-app') addReason(matched, entry.id, `shell:${file}`);
      }
      continue;
    }

    if (
      file === 'components/nav/site-nav.tsx' ||
      file === 'components/marketing/chrome.tsx' ||
      file === 'lib/navigation/audience.ts' ||
      file === 'app/(marketing)/[locale]/layout.tsx'
    ) {
      for (const entry of entries) {
        if (entry.surface === 'consumer-public') addReason(matched, entry.id, `nav:${file}`);
      }
      continue;
    }

    if (file.startsWith('app/')) {
      const dir = posix.dirname(file);
      const subtreeHits = entries.filter((entry) => normalizePath(entry.file).startsWith(`${dir}/`));
      if (subtreeHits.length > 0) {
        for (const hit of subtreeHits) {
          addReason(matched, hit.id, `subtree:${file}`);
        }
        continue;
      }
    }

    // 3. `components/<folder>/...` or `lib/<folder>/...` matched by domain metadata
    const segments = file.split('/');
    const top = segments[0];
    const folder = segments[1];
    if ((top === 'lib' || top === 'components') && folder) {
      const domainCandidates =
        top === 'components'
          ? (COMPONENT_FOLDER_TO_DOMAINS[folder] ?? [folder])
          : (LIB_FOLDER_TO_DOMAINS[folder] ?? [folder]);

      const domainHits = entries.filter((entry) =>
        domainCandidates.some((candidate) => entry.domains.includes(candidate)),
      );
      if (domainHits.length > 0) {
        for (const hit of domainHits) {
          addReason(matched, hit.id, `${top}:${folder}`);
        }
        continue;
      }
    }

    ignoredFiles.push(file);
  }

  // Only resync everything from dictionary edits if no specific route/component/lib files matched.
  if (matched.size === 0 && messageOnlyFiles.length > 0) {
    fullResync = true;
    for (const entry of entries) {
      addReason(matched, entry.id, `i18n:${messageOnlyFiles[0]}`);
    }
  }

  const orderedIds = entries
    .map((entry) => entry.id)
    .filter((id) => matched.has(id));

  const reasons: Record<string, string[]> = {};
  for (const id of orderedIds) {
    reasons[id] = [...(matched.get(id) ?? [])];
  }

  return {
    screenIds: orderedIds,
    fullResync,
    reasons,
    ignoredFiles,
  };
}
