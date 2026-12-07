/**
 * Pure presentation and domain helpers for the Campaign Operations Home (`/brand/home` in team mode).
 * Zero React/DB dependencies so every state rule is deterministically unit-testable.
 */
import type { RoomStage } from '@/components/brand-rooms/seams';

export const APPROVED_CAMPAIGN_OPS_MEDIA = {
  campaignPoster: '/reel/brands/house-runway-1080p.jpg',
  campaignVideo: '/reel/brands/house-runway-1080p.mp4',
  productionPoster: '/reel/brands/house-french-blue-hero-1080p.jpg',
  productionVideo: '/reel/brands/house-french-blue-hero-1080p.mp4',
  templateRef: '/reel/studio-demo/reference-selfie.jpeg',
  templateResultPoster: '/reel/studio-demo/different-person.jpg',
  templateResultVideo: '/reel/studio-demo/different-person.mp4',
  showcase: [
    {
      id: 'wearable_look',
      mode: 'locked_format',
      preset: 'wearable_look',
      poster: '/reel/brands/house-runway-1080p.jpg',
      video: '/reel/brands/house-runway-1080p.mp4',
    },
    {
      id: 'editorial_blue',
      mode: 'freestyle',
      preset: 'custom',
      poster: '/reel/brands/studio-editorial-blue-1080p.jpg',
      video: '/reel/brands/studio-editorial-blue-1080p.mp4',
    },
    {
      id: 'rain_editorial',
      mode: 'contest',
      preset: 'trend_challenge',
      poster: '/reel/brands/studio-rain-editorial-1080p.jpg',
      video: '/reel/brands/studio-rain-editorial-1080p.mp4',
    },
  ],
} as const;

export const APPROVED_CAMPAIGN_OPS_MEDIA_FILES: readonly string[] = [
  APPROVED_CAMPAIGN_OPS_MEDIA.campaignPoster,
  APPROVED_CAMPAIGN_OPS_MEDIA.campaignVideo,
  APPROVED_CAMPAIGN_OPS_MEDIA.productionPoster,
  APPROVED_CAMPAIGN_OPS_MEDIA.productionVideo,
  APPROVED_CAMPAIGN_OPS_MEDIA.templateRef,
  APPROVED_CAMPAIGN_OPS_MEDIA.templateResultPoster,
  APPROVED_CAMPAIGN_OPS_MEDIA.templateResultVideo,
  APPROVED_CAMPAIGN_OPS_MEDIA.showcase[1].poster,
  APPROVED_CAMPAIGN_OPS_MEDIA.showcase[1].video,
  APPROVED_CAMPAIGN_OPS_MEDIA.showcase[2].poster,
  APPROVED_CAMPAIGN_OPS_MEDIA.showcase[2].video,
] as const;

export type OpsProjectBadgeKey =
  | 'done'
  | 'revision'
  | 'draft'
  | 'storyboard'
  | 'active'
  | 'requested'
  | 'unknown';

/**
 * Resolves the truthful home status badge by combining the project status with room artifact stage.
 * Keeps `roomStageOf()` untouched while ensuring `active` projects without storyboards show `진행 중`
 * instead of contradicting `/brand/campaigns`, and `completed` projects always read `완료`.
 */
export function resolveOpsProjectBadge(input: { status?: string | null; stage: RoomStage }): OpsProjectBadgeKey {
  const { status, stage } = input;
  if (status === 'completed') return 'done';
  if (stage === 'storyboard' || stage === 'draft' || stage === 'revision' || stage === 'done') {
    return stage;
  }
  if (stage === 'requested') {
    if (status === 'active') return 'active';
    if (status === 'requested' || status == null || status === '') return 'requested';
  }
  return 'unknown';
}

export type LinearStageKey = 'requested' | 'storyboard' | 'draft' | 'done';
export type LinearDotState = 'done' | 'current' | 'ahead';

export interface LinearStageDot {
  key: LinearStageKey;
  state: LinearDotState;
}

export interface LinearStageProgress {
  dots: readonly LinearStageDot[];
  currentIndex: 1 | 2 | 3 | 4;
  currentKey: LinearStageKey;
  isRevision: boolean;
}

const LINEAR_STAGE_ORDER: readonly LinearStageKey[] = ['requested', 'storyboard', 'draft', 'done'];

/**
 * Collapses the 5-value room stage into 4 linear progress dots without skipped-step gaps.
 * `revision` highlights step 3 (`draft`) as active alongside `isRevision: true`.
 */
export function resolveLinearStageDots(stage: RoomStage, status?: string | null): LinearStageProgress {
  if (status === 'completed' || stage === 'done') {
    return {
      dots: LINEAR_STAGE_ORDER.map((key) => ({ key, state: 'done' })),
      currentIndex: 4,
      currentKey: 'done',
      isRevision: false,
    };
  }

  const isRevision = stage === 'revision';
  const currentKey: LinearStageKey =
    stage === 'draft' || isRevision
      ? 'draft'
      : stage === 'storyboard'
        ? 'storyboard'
        : 'requested';

  const activeIdx = LINEAR_STAGE_ORDER.indexOf(currentKey);
  return {
    dots: LINEAR_STAGE_ORDER.map((key, idx) => ({
      key,
      state: idx < activeIdx ? 'done' : idx === activeIdx ? 'current' : 'ahead',
    })),
    currentIndex: (activeIdx + 1) as 1 | 2 | 3 | 4,
    currentKey,
    isRevision,
  };
}

export interface SortablePerformancePost {
  id: string;
  views: number | null;
  measuredAt: string | null;
}

const isFiniteMetric = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const parsedTimestamp = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
};

/**
 * Deterministic sort: `views` DESC (unmeasured last) -> `measuredAt` DESC (missing last) -> `id` ASC.
 */
export function sortPerformancePosts<T extends SortablePerformancePost>(posts: readonly T[]): T[] {
  return [...posts].sort((a, b) => {
    const aHasViews = isFiniteMetric(a.views);
    const bHasViews = isFiniteMetric(b.views);
    if (aHasViews !== bHasViews) return aHasViews ? -1 : 1;
    if (aHasViews && bHasViews && a.views !== b.views) return b.views! - a.views!;

    const aTime = parsedTimestamp(a.measuredAt);
    const bTime = parsedTimestamp(b.measuredAt);
    if (aTime !== bTime) {
      if (aTime === null) return 1;
      if (bTime === null) return -1;
      return bTime - aTime;
    }

    return a.id.localeCompare(b.id);
  });
}

export interface PerformanceSummaryInput {
  views: number | null;
  likes: number | null;
  comments: number | null;
}

export interface PerformanceSummary {
  totalPosts: number;
  totalViews: number;
  totalReactions: number;
  measuredViewsCount: number;
  measuredReactionsCount: number;
  hasPartialViews: boolean;
  hasPartialReactions: boolean;
}

export function summarizePerformance(posts: readonly PerformanceSummaryInput[]): PerformanceSummary {
  let totalViews = 0;
  let totalReactions = 0;
  let measuredViewsCount = 0;
  let measuredReactionsCount = 0;

  for (const post of posts) {
    if (isFiniteMetric(post.views)) {
      totalViews += post.views;
      measuredViewsCount += 1;
    }
    const hasLikes = isFiniteMetric(post.likes);
    const hasComments = isFiniteMetric(post.comments);
    if (hasLikes || hasComments) {
      totalReactions += (hasLikes ? post.likes! : 0) + (hasComments ? post.comments! : 0);
      measuredReactionsCount += 1;
    }
  }

  const totalPosts = posts.length;
  return {
    totalPosts,
    totalViews,
    totalReactions,
    measuredViewsCount,
    measuredReactionsCount,
    hasPartialViews: totalPosts > 0 && measuredViewsCount > 0 && measuredViewsCount < totalPosts,
    hasPartialReactions: totalPosts > 0 && measuredReactionsCount > 0 && measuredReactionsCount < totalPosts,
  };
}

export interface CampaignProjectMetricSummary {
  postCount: number;
  totalViews: number;
  measuredViewsCount: number;
}

export function summarizeCampaignPostsByProject(
  posts: readonly { projectId: string; views: number | null }[],
): Map<string, CampaignProjectMetricSummary> {
  const byProject = new Map<string, CampaignProjectMetricSummary>();
  for (const post of posts) {
    const prev = byProject.get(post.projectId) ?? { postCount: 0, totalViews: 0, measuredViewsCount: 0 };
    const hasViews = isFiniteMetric(post.views);
    byProject.set(post.projectId, {
      postCount: prev.postCount + 1,
      totalViews: prev.totalViews + (hasViews ? post.views! : 0),
      measuredViewsCount: prev.measuredViewsCount + (hasViews ? 1 : 0),
    });
  }
  return byProject;
}

const kstDayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function kstMidnightUtcMs(date: Date): number | null {
  if (Number.isNaN(date.getTime())) return null;
  const parts = kstDayFormatter.formatToParts(date);
  const year = Number(parts.find((p) => p.type === 'year')?.value);
  const month = Number(parts.find((p) => p.type === 'month')?.value);
  const day = Number(parts.find((p) => p.type === 'day')?.value);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  return Date.UTC(year, month - 1, day);
}

/**
 * Formats waiting age using Asia/Seoul calendar days (`0` -> 오늘 요청/Today, `n >= 1` -> N일째 대기/Nd waiting).
 * Runs with a server-supplied `now` timestamp so SSR and hydration never drift.
 */
export function formatWaitingAgeKst(
  updatedAt: string | null | undefined,
  now: Date,
  locale: 'ko' | 'en',
): string | null {
  if (!updatedAt) return null;
  const updatedMs = kstMidnightUtcMs(new Date(updatedAt));
  const nowMs = kstMidnightUtcMs(now);
  if (updatedMs === null || nowMs === null) return null;
  const diffDays = Math.round((nowMs - updatedMs) / 86_400_000);
  if (diffDays < 0) return null;
  if (diffDays === 0) return locale === 'en' ? 'Today' : '오늘 요청';
  return locale === 'en' ? `${diffDays}d waiting` : `${diffDays}일째 대기`;
}

export type HomePrimaryAction = 'review' | 'request' | 'none';

/**
 * Enforces strictly at most ONE solid Magnific Pink CTA on the Campaign Ops Home.
 * When reviews are waiting, the first review CTA owns solid pink even for read-only reviewers.
 */
export function resolveHomePrimaryAction(input: { reviewCount: number; canRequest: boolean }): HomePrimaryAction {
  if (input.reviewCount > 0) return 'review';
  if (input.canRequest) return 'request';
  return 'none';
}
