import type { RoomStage } from '@/components/brand-rooms/seams';
import type { ProjectShortlistSummary } from './ops-home-model';
import { campaignTimeline, type CampaignTimeline } from './timeline';
import type { BrandProjectDetail } from './types';

export type CanonicalOpsBadge =
  | 'done'
  | 'live'
  | 'draft'
  | 'revision'
  | 'shortlist'
  | 'storyboard'
  | 'active'
  | 'requested'
  | 'cancelled';

export interface CanonicalStageInput {
  status?: BrandProjectDetail['status'] | string | null;
  productionMode?: BrandProjectDetail['productionMode'];
  stage?: RoomStage | null;
  reportsCount?: number;
  publishedCount?: number;
  pendingContentCount?: number;
  shortlist?: ProjectShortlistSummary | null;
  participation?: BrandProjectDetail['participation'];
  contentsCount?: number;
}

export interface CanonicalProjectStage {
  badge: CanonicalOpsBadge;
  timelineCurrent: CampaignTimeline['current'];
}

/**
 * Single source of truth for campaign / production project stage resolution.
 * Never returns "brief received" or "recruiting" once live posts or reports exist.
 */
export function resolveCanonicalProjectStage(input: CanonicalStageInput): CanonicalProjectStage {
  const status = input.status ?? 'requested';
  const stage: RoomStage = input.stage ?? 'requested';
  const productionMode = input.productionMode ?? 'creator';
  const reportsCount = input.reportsCount ?? 0;
  const publishedCount = input.publishedCount ?? 0;
  const pendingContentCount = input.pendingContentCount ?? 0;
  const contentsCount = input.contentsCount ?? 0;

  const tl = campaignTimeline({
    status: (status === 'requested' || status === 'active' || status === 'completed' || status === 'cancelled'
      ? status
      : 'active') as BrandProjectDetail['status'],
    productionMode,
    reports: Array.from({ length: reportsCount }),
    posts: Array.from({ length: publishedCount }),
    contents: Array.from({ length: contentsCount + pendingContentCount }),
    participation: input.participation,
  });

  if (status === 'cancelled') {
    return { badge: 'cancelled', timelineCurrent: tl.current };
  }
  if (status === 'completed' || stage === 'done' || tl.current === 'done') {
    return { badge: 'done', timelineCurrent: tl.current };
  }
  if (publishedCount > 0) {
    return { badge: 'live', timelineCurrent: tl.current };
  }
  if (pendingContentCount > 0 || stage === 'draft') {
    return { badge: 'draft', timelineCurrent: tl.current };
  }
  if (stage === 'revision') {
    return { badge: 'revision', timelineCurrent: tl.current };
  }
  if ((input.shortlist?.pendingCount ?? 0) > 0 || (input.shortlist?.reviewingCount ?? 0) > 0) {
    return { badge: 'shortlist', timelineCurrent: tl.current };
  }
  if (stage === 'storyboard') {
    return { badge: 'storyboard', timelineCurrent: tl.current };
  }
  if (status === 'active') {
    return { badge: 'active', timelineCurrent: tl.current };
  }
  return { badge: 'requested', timelineCurrent: tl.current };
}
