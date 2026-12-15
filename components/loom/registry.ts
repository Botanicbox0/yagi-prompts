import type { ComponentType } from 'react';
import type { LoomStudyMeta, LoomVariantId } from '@/lib/loom/types';
// @loom-registry-imports
import { STUDY_META as videoDiscoveryBarMeta } from './studies/video-discovery-bar/meta';
import VideoDiscoveryBarA from './studies/video-discovery-bar/variant-a';
import VideoDiscoveryBarB from './studies/video-discovery-bar/variant-b';
import VideoDiscoveryBarC from './studies/video-discovery-bar/variant-c';
import VideoDiscoveryBarD from './studies/video-discovery-bar/variant-d';

export interface LoomStudyEntry {
  meta: LoomStudyMeta;
  components: Record<LoomVariantId, ComponentType<{ state: string }>>;
}

export const LOOM_STUDIES: Record<string, LoomStudyEntry> = {
  // @loom-registry-entries
  'video-discovery-bar': {
    meta: videoDiscoveryBarMeta,
    components: {
      A: VideoDiscoveryBarA,
      B: VideoDiscoveryBarB,
      C: VideoDiscoveryBarC,
      D: VideoDiscoveryBarD,
    },
  },
};

export function listLoomStudies(): LoomStudyMeta[] {
  return Object.values(LOOM_STUDIES)
    .map((entry) => entry.meta)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getLoomStudy(slug: string): LoomStudyEntry | null {
  return LOOM_STUDIES[slug] ?? null;
}
