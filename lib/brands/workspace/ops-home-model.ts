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

export interface ViralStageCardSpec {
  id: string;
  titleKey: 'someones_x' | 'interview_90s' | 'sakuranbo' | 'wearable_look';
  video: string;
  poster: string;
  refImage?: string;
  aspect: '9/16' | '4/3' | '16/9';
  formatId: 'someones_x' | 'interview_90s' | 'sakuranbo' | 'wearable_look' | 'product_closeup';
}

export const APPROVED_VIRAL_RESET_MEDIA: readonly ViralStageCardSpec[] = [
  {
    id: 'interview-90s-01',
    titleKey: 'interview_90s',
    video: '/reel/viral/interview-90s-01.mp4',
    poster: '/reel/viral/interview-90s-01.jpg',
    refImage: '/reel/viral/interview-90s-01-ref.jpg',
    aspect: '4/3',
    formatId: 'interview_90s',
  },
  {
    id: 'someones-x-01',
    titleKey: 'someones_x',
    video: '/reel/viral/someones-x-01.mp4',
    poster: '/reel/viral/someones-x-01.jpg',
    refImage: '/reel/viral/someones-x-01-ref.jpg',
    aspect: '16/9',
    formatId: 'someones_x',
  },
  {
    id: 'sakuranbo-clean-01',
    titleKey: 'sakuranbo',
    video: '/reel/viral/sakuranbo-clean-01.mp4',
    poster: '/reel/viral/sakuranbo-clean-01.jpg',
    aspect: '16/9',
    formatId: 'sakuranbo',
  },
  {
    id: 'house-runway-1080p',
    titleKey: 'wearable_look',
    video: '/reel/brands/house-runway-1080p.mp4',
    poster: '/reel/brands/house-runway-1080p.jpg',
    refImage: '/reel/studio-demo/reference-selfie.jpeg',
    aspect: '9/16',
    formatId: 'wearable_look',
  },
] as const;

export interface ViralMultiFaceVariant {
  id: string;
  video: string;
  poster: string;
  refImage: string;
}

export interface ViralMultiFaceTemplateSpec {
  id: 'someones_x' | 'interview_90s' | 'sakuranbo';
  formatId: 'someones_x' | 'interview_90s' | 'sakuranbo';
  titleKey: 'someones_x' | 'interview_90s' | 'sakuranbo';
  aspect: '16/9' | '4/3';
  master: {
    video: string;
    poster: string;
  };
  variants: readonly [
    ViralMultiFaceVariant,
    ViralMultiFaceVariant,
    ViralMultiFaceVariant,
    ViralMultiFaceVariant,
  ];
}

export const VIRAL_MULTI_FACE_TEMPLATES: readonly ViralMultiFaceTemplateSpec[] = [
  {
    id: 'someones_x',
    formatId: 'someones_x',
    titleKey: 'someones_x',
    aspect: '16/9',
    master: {
      video: '/reel/viral/someones-x-master.mp4',
      poster: '/reel/viral/someones-x-master.jpg',
    },
    variants: [
      {
        id: 'someones-x-01',
        video: '/reel/viral/someones-x-01.mp4',
        poster: '/reel/viral/someones-x-01.jpg',
        refImage: '/reel/viral/someones-x-01-ref.jpg',
      },
      {
        id: 'someones-x-02',
        video: '/reel/viral/someones-x-02.mp4',
        poster: '/reel/viral/someones-x-02.jpg',
        refImage: '/reel/viral/someones-x-02-ref.jpg',
      },
      {
        id: 'someones-x-03',
        video: '/reel/viral/someones-x-03.mp4',
        poster: '/reel/viral/someones-x-03.jpg',
        refImage: '/reel/viral/someones-x-03-ref.jpg',
      },
      {
        id: 'someones-x-04',
        video: '/reel/viral/someones-x-04.mp4',
        poster: '/reel/viral/someones-x-04.jpg',
        refImage: '/reel/viral/someones-x-04-ref.jpg',
      },
    ],
  },
  {
    id: 'interview_90s',
    formatId: 'interview_90s',
    titleKey: 'interview_90s',
    aspect: '4/3',
    master: {
      video: '/reel/viral/interview-90s-master.mp4',
      poster: '/reel/viral/interview-90s-master.jpg',
    },
    variants: [
      {
        id: 'interview-90s-01',
        video: '/reel/viral/interview-90s-01.mp4',
        poster: '/reel/viral/interview-90s-01.jpg',
        refImage: '/reel/viral/interview-90s-01-ref.jpg',
      },
      {
        id: 'interview-90s-02',
        video: '/reel/viral/interview-90s-02.mp4',
        poster: '/reel/viral/interview-90s-02.jpg',
        refImage: '/reel/viral/interview-90s-02-ref.jpg',
      },
      {
        id: 'interview-90s-03',
        video: '/reel/viral/interview-90s-03.mp4',
        poster: '/reel/viral/interview-90s-03.jpg',
        refImage: '/reel/viral/interview-90s-03-ref.jpg',
      },
      {
        id: 'interview-90s-04',
        video: '/reel/viral/interview-90s-04.mp4',
        poster: '/reel/viral/interview-90s-04.jpg',
        refImage: '/reel/viral/interview-90s-04-ref.jpg',
      },
    ],
  },
  {
    id: 'sakuranbo',
    formatId: 'sakuranbo',
    titleKey: 'sakuranbo',
    aspect: '16/9',
    master: {
      video: '/reel/viral/sakuranbo-clean-01.mp4',
      poster: '/reel/viral/sakuranbo-clean-01.jpg',
    },
    variants: [
      {
        id: 'sakuranbo-01',
        video: '/reel/viral/sakuranbo-01.mp4',
        poster: '/reel/viral/sakuranbo-01.jpg',
        refImage: '/reel/viral/sakuranbo-01-ref.jpg',
      },
      {
        id: 'sakuranbo-02',
        video: '/reel/viral/sakuranbo-02.mp4',
        poster: '/reel/viral/sakuranbo-02.jpg',
        refImage: '/reel/viral/sakuranbo-02-ref.jpg',
      },
      {
        id: 'sakuranbo-03',
        video: '/reel/viral/sakuranbo-03.mp4',
        poster: '/reel/viral/sakuranbo-03.jpg',
        refImage: '/reel/viral/sakuranbo-03-ref.jpg',
      },
      {
        id: 'sakuranbo-04',
        video: '/reel/viral/sakuranbo-04.mp4',
        poster: '/reel/viral/sakuranbo-04.jpg',
        refImage: '/reel/viral/sakuranbo-04-ref.jpg',
      },
    ],
  },
] as const;

export const APPROVED_VIRAL_RESET_MEDIA_FILES: readonly string[] = [
  '/reel/viral/someones-x-master.mp4',
  '/reel/viral/someones-x-master.jpg',
  '/reel/viral/someones-x-01.mp4',
  '/reel/viral/someones-x-01.jpg',
  '/reel/viral/someones-x-01-ref.jpg',
  '/reel/viral/someones-x-02.mp4',
  '/reel/viral/someones-x-02.jpg',
  '/reel/viral/someones-x-02-ref.jpg',
  '/reel/viral/someones-x-03.mp4',
  '/reel/viral/someones-x-03.jpg',
  '/reel/viral/someones-x-03-ref.jpg',
  '/reel/viral/someones-x-04.mp4',
  '/reel/viral/someones-x-04.jpg',
  '/reel/viral/someones-x-04-ref.jpg',
  '/reel/viral/interview-90s-master.mp4',
  '/reel/viral/interview-90s-master.jpg',
  '/reel/viral/interview-90s-01.mp4',
  '/reel/viral/interview-90s-01.jpg',
  '/reel/viral/interview-90s-01-ref.jpg',
  '/reel/viral/interview-90s-02.mp4',
  '/reel/viral/interview-90s-02.jpg',
  '/reel/viral/interview-90s-02-ref.jpg',
  '/reel/viral/interview-90s-03.mp4',
  '/reel/viral/interview-90s-03.jpg',
  '/reel/viral/interview-90s-03-ref.jpg',
  '/reel/viral/interview-90s-04.mp4',
  '/reel/viral/interview-90s-04.jpg',
  '/reel/viral/interview-90s-04-ref.jpg',
  '/reel/viral/sakuranbo-clean-01.mp4',
  '/reel/viral/sakuranbo-clean-01.jpg',
  '/reel/viral/sakuranbo-01.mp4',
  '/reel/viral/sakuranbo-01.jpg',
  '/reel/viral/sakuranbo-01-ref.jpg',
  '/reel/viral/sakuranbo-02.mp4',
  '/reel/viral/sakuranbo-02.jpg',
  '/reel/viral/sakuranbo-02-ref.jpg',
  '/reel/viral/sakuranbo-03.mp4',
  '/reel/viral/sakuranbo-03.jpg',
  '/reel/viral/sakuranbo-03-ref.jpg',
  '/reel/viral/sakuranbo-04.mp4',
  '/reel/viral/sakuranbo-04.jpg',
  '/reel/viral/sakuranbo-04-ref.jpg',
  '/reel/brands/house-runway-1080p.mp4',
  '/reel/brands/house-runway-1080p.jpg',
  '/reel/brands/house-french-blue-hero-1080p.mp4',
  '/reel/brands/house-french-blue-hero-1080p.jpg',
  '/reel/brands/studio-editorial-blue-1080p.mp4',
  '/reel/brands/studio-editorial-blue-1080p.jpg',
  '/reel/brands/studio-rain-editorial-1080p.mp4',
  '/reel/brands/studio-rain-editorial-1080p.jpg',
  '/reel/studio-demo/reference-selfie.jpeg',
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

export interface ProjectShortlistSummary {
  pendingCount: number;
  pickedCount: number;
  reviewingCount: number;
  confirmedCount: number;
  totalCount: number;
}

export type UnifiedOpsStageKey =
  | 'done'
  | 'live'
  | 'shortlist'
  | 'draft'
  | 'revision'
  | 'storyboard'
  | 'active'
  | 'requested';

/**
 * Unified stage resolution across Wave 1 (content approvals, shortlist, live posts)
 * and Wave 3 room milestones. Prevents a campaign with live published creator posts from
 * mistakenly displaying "brief received".
 */
export function resolveUnifiedOpsStage(input: {
  status?: string | null;
  stage: RoomStage;
  publishedCount?: number;
  pendingContentCount?: number;
  shortlist?: ProjectShortlistSummary | null;
}): UnifiedOpsStageKey {
  const { status, stage, publishedCount = 0, pendingContentCount = 0, shortlist } = input;
  if (status === 'completed' || stage === 'done') return 'done';
  if (publishedCount > 0) return 'live';
  if (pendingContentCount > 0 || stage === 'draft') return 'draft';
  if (stage === 'revision') return 'revision';
  if ((shortlist?.pendingCount ?? 0) > 0 || (shortlist?.reviewingCount ?? 0) > 0) return 'shortlist';
  if (stage === 'storyboard') return 'storyboard';
  if (status === 'active') return 'active';
  return 'requested';
}

export type OpsActionQueueKind =
  | 'room_review'
  | 'content_review'
  | 'shortlist_pick'
  | 'room_unread'
  | 'meeting';

export interface OpsActionQueueItem {
  id: string;
  kind: OpsActionQueueKind;
  priority: number;
  projectId: string | null;
  title: string;
  subtitle: string;
  href: string;
  externalHref?: boolean;
  thumbnailUrl: string;
  count?: number;
  updatedAt: string | null;
  reviewKind?: 'storyboard' | 'draft';
  meetingFormat?: 'in_person' | 'online';
}

export interface OpsActionQueueProjectInput {
  id: string;
  title: string;
  track?: 'creator_campaign' | 'studio_film' | 'template_build' | 'other';
  pendingContentCount?: number;
  pendingContentTitle?: string | null;
  shortlist?: ProjectShortlistSummary | null;
  unread: number;
  coverUrl?: string | null;
  previewImageUrl?: string | null;
  projectHref: string;
  roomHref: string;
}

export interface OpsActionQueueReviewInput {
  id: string;
  projectId: string;
  projectTitle: string;
  kind: 'storyboard' | 'draft';
  title: string;
  updatedAt: string | null;
  href: string;
}

export interface OpsActionQueueMeetingInput {
  id: string;
  topic: string | null;
  startsAt: string;
  format: 'in_person' | 'online';
  status: 'requested' | 'confirmed' | 'rescheduled' | 'cancelled' | 'completed';
  meetUrl: string | null;
  href: string;
}

/**
 * Combines Wave 1 (pending content approvals & creator shortlist candidates),
 * Wave 2 (confirmed/requested meetings), and Wave 3 (room storyboard/draft reviews & unread chat)
 * into one prioritized decision feed.
 */
export function buildOpsActionQueue(input: {
  reviews: readonly OpsActionQueueReviewInput[];
  projects: readonly OpsActionQueueProjectInput[];
  meetings: readonly OpsActionQueueMeetingInput[];
}): OpsActionQueueItem[] {
  const projectById = new Map(input.projects.map((p) => [p.id, p]));
  const items: OpsActionQueueItem[] = [];

  for (const review of input.reviews) {
    const project = projectById.get(review.projectId);
    const media = resolveProjectCoverFallback({
      projectId: review.projectId,
      track: project?.track,
      coverUrl: project?.coverUrl,
      previewImageUrl: project?.previewImageUrl,
    });
    items.push({
      id: `room-review:${review.id}`,
      kind: 'room_review',
      priority: 0,
      projectId: review.projectId,
      title: review.projectTitle,
      subtitle: review.title,
      href: review.href,
      thumbnailUrl: media.poster,
      updatedAt: review.updatedAt,
      reviewKind: review.kind,
    });
  }

  for (const project of input.projects) {
    const media = resolveProjectCoverFallback({
      projectId: project.id,
      track: project.track,
      coverUrl: project.coverUrl,
      previewImageUrl: project.previewImageUrl,
    });

    if ((project.pendingContentCount ?? 0) > 0) {
      items.push({
        id: `content-review:${project.id}`,
        kind: 'content_review',
        priority: 1,
        projectId: project.id,
        title: project.title,
        subtitle: project.pendingContentTitle ?? '',
        href: `${project.projectHref}#review`,
        thumbnailUrl: media.poster,
        count: project.pendingContentCount,
        updatedAt: null,
      });
    }

    if ((project.shortlist?.pendingCount ?? 0) > 0) {
      items.push({
        id: `shortlist:${project.id}`,
        kind: 'shortlist_pick',
        priority: 2,
        projectId: project.id,
        title: project.title,
        subtitle: '',
        href: `${project.projectHref}#shortlist`,
        thumbnailUrl: media.poster,
        count: project.shortlist!.pendingCount,
        updatedAt: null,
      });
    }

    if (project.unread > 0) {
      items.push({
        id: `room-unread:${project.id}`,
        kind: 'room_unread',
        priority: 3,
        projectId: project.id,
        title: project.title,
        subtitle: '',
        href: project.roomHref,
        thumbnailUrl: media.poster,
        count: project.unread,
        updatedAt: null,
      });
    }
  }

  for (const meeting of input.meetings) {
    if (meeting.status !== 'requested' && meeting.status !== 'confirmed') continue;
    items.push({
      id: `meeting:${meeting.id}`,
      kind: 'meeting',
      priority: 4,
      projectId: null,
      title: meeting.topic?.trim() || '',
      subtitle: meeting.startsAt,
      href: meeting.meetUrl ?? meeting.href,
      externalHref: Boolean(meeting.meetUrl),
      thumbnailUrl: APPROVED_CAMPAIGN_OPS_MEDIA.productionPoster,
      updatedAt: meeting.startsAt,
      meetingFormat: meeting.format,
    });
  }

  return items.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    const aMs = parsedTimestamp(a.updatedAt);
    const bMs = parsedTimestamp(b.updatedAt);
    if (aMs !== bMs) {
      if (aMs === null) return 1;
      if (bMs === null) return -1;
      return a.kind === 'meeting' ? aMs - bMs : bMs - aMs;
    }
    return a.id.localeCompare(b.id);
  });
}

export interface DeadlineKstInfo {
  dateLabel: string;
  ddayLabel: string;
  daysLeft: number;
  overdue: boolean;
}

/**
 * Formats a `YYYY-MM-DD` or ISO deadline in Asia/Seoul calendar days.
 */
export function formatDeadlineKst(
  endsOn: string | null | undefined,
  now: Date,
  locale: 'ko' | 'en',
): DeadlineKstInfo | null {
  if (!endsOn) return null;
  const trimmed = endsOn.trim();
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  let targetMs: number | null = null;
  let month: string;
  let day: string;
  let year: number;

  if (dateOnly) {
    year = Number(dateOnly[1]);
    const monthNum = Number(dateOnly[2]);
    const dayNum = Number(dateOnly[3]);
    targetMs = Date.UTC(year, monthNum - 1, dayNum);
    month = dateOnly[2] ?? '01';
    day = dateOnly[3] ?? '01';
  } else {
    const parsed = new Date(trimmed);
    targetMs = kstMidnightUtcMs(parsed);
    if (targetMs === null) return null;
    const parts = kstDayFormatter.formatToParts(parsed);
    year = Number(parts.find((p) => p.type === 'year')?.value);
    month = parts.find((p) => p.type === 'month')?.value ?? '01';
    day = parts.find((p) => p.type === 'day')?.value ?? '01';
  }

  const nowMs = kstMidnightUtcMs(now);
  if (nowMs === null) return null;

  const nowParts = kstDayFormatter.formatToParts(now);
  const nowYear = Number(nowParts.find((p) => p.type === 'year')?.value);
  const daysLeft = Math.round((targetMs - nowMs) / 86_400_000);
  const dateLabel = year === nowYear ? `${month}.${day}` : `${String(year).slice(-2)}.${month}.${day}`;

  let ddayLabel: string;
  if (daysLeft === 0) {
    ddayLabel = locale === 'en' ? 'Due today' : '오늘 마감';
  } else if (daysLeft > 0) {
    ddayLabel = `D-${daysLeft}`;
  } else {
    const abs = Math.abs(daysLeft);
    ddayLabel = locale === 'en' ? `${abs}d overdue` : `마감 ${abs}일 지남`;
  }

  return {
    dateLabel,
    ddayLabel,
    daysLeft,
    overdue: daysLeft < 0,
  };
}

/**
 * Formats KRW project budgets into scannable Korean (`300만원`, `1억 2,000만원`) or English (`₩3M`).
 */
export function formatBudgetKrwCompact(budgetKrw: number | null | undefined, locale: 'ko' | 'en'): string | null {
  if (typeof budgetKrw !== 'number' || !Number.isFinite(budgetKrw) || budgetKrw <= 0) return null;
  if (locale === 'en') {
    if (budgetKrw >= 1_000_000) {
      const m = budgetKrw / 1_000_000;
      return `₩${Number.isInteger(m) ? m : Number(m.toFixed(1))}M`;
    }
    if (budgetKrw >= 1_000) {
      return `₩${Math.round(budgetKrw / 1_000)}K`;
    }
    return `₩${Math.round(budgetKrw).toLocaleString('en-US')}`;
  }

  const man = Math.round(budgetKrw / 10_000);
  if (man < 1) {
    return `${Math.round(budgetKrw).toLocaleString('ko-KR')}원`;
  }
  if (man >= 10_000) {
    const eok = Math.floor(man / 10_000);
    const remMan = man % 10_000;
    return remMan > 0 ? `${eok}억 ${remMan.toLocaleString('ko-KR')}만원` : `${eok}억원`;
  }
  return `${man.toLocaleString('ko-KR')}만원`;
}

export interface ProjectCoverMedia {
  poster: string;
  video?: string;
  isFallback: boolean;
}

function stableIndex(seed: string, length: number): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return hash % length;
}

/**
 * Returns the brand's uploaded cover or latest preview image when available,
 * otherwise picks a verified TWINGS house media poster+video matching the track.
 */
export function resolveProjectCoverFallback(input: {
  projectId: string;
  track?: 'creator_campaign' | 'studio_film' | 'template_build' | 'other';
  coverUrl?: string | null;
  previewImageUrl?: string | null;
}): ProjectCoverMedia {
  const custom = input.coverUrl?.trim() || input.previewImageUrl?.trim();
  if (custom) {
    return { poster: custom, isFallback: false };
  }
  if (input.track === 'studio_film') {
    return {
      poster: APPROVED_CAMPAIGN_OPS_MEDIA.productionPoster,
      video: APPROVED_CAMPAIGN_OPS_MEDIA.productionVideo,
      isFallback: true,
    };
  }
  if (input.track === 'template_build') {
    return {
      poster: APPROVED_CAMPAIGN_OPS_MEDIA.templateResultPoster,
      video: APPROVED_CAMPAIGN_OPS_MEDIA.templateResultVideo,
      isFallback: true,
    };
  }
  const slot =
    APPROVED_CAMPAIGN_OPS_MEDIA.showcase[
      stableIndex(input.projectId, APPROVED_CAMPAIGN_OPS_MEDIA.showcase.length)
    ] ?? APPROVED_CAMPAIGN_OPS_MEDIA.showcase[0];
  return {
    poster: slot.poster,
    video: slot.video,
    isFallback: true,
  };
}
