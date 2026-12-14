import type { PromptSource, PromptStatus, TemplateCast, TemplateMedium } from '@/lib/prompts/schemas';
import type { PublicTemplateTextInputSpec } from '@/lib/prompts/text-inputs';
import type { PublicTemplateLocks } from '@/lib/template-director/locks';
import type { TemplatePartRow } from '@/lib/template-director/parts-view';
import type { PersonalOwnStylePart } from '@/lib/template-director/schema';
import type { PublicTemplateStyling } from '@/lib/template-director/styling';

/**
 * Client-safe types and pure version-state / board-filter helpers for the QC board and test runner.
 * Kept separate from `qc-versions.ts` so client bundles never pull server crypto/DB modules.
 */
export const QC_VERDICTS = ['pass', 'fail', 'hold'] as const;
export type QcVerdict = (typeof QC_VERDICTS)[number];

export type QcReviewAuthorType = 'human' | 'ai';

export interface QcReviewNoteEntry {
  id: string;
  verdict: QcVerdict;
  note: string;
  authorType: QcReviewAuthorType;
  authorId: string | null;
  authorLabel: string | null;
  createdAt: string;
}

export const QC_BOARD_ORIGIN_FILTERS = ['all', 'internal', 'maker'] as const;
export type QcBoardOriginFilter = (typeof QC_BOARD_ORIGIN_FILTERS)[number];

export interface QcRunOutputFrame {
  position: number;
  stepId: string;
  mime: string;
}

export type QcVersionState = 'live' | 'stale' | 'unlisted';

export function qcVersionState(
  status: PromptStatus,
  runVersion: number,
  currentVersion: number,
): QcVersionState {
  if (status === 'published') {
    return runVersion === currentVersion ? 'live' : 'stale';
  }
  return 'unlisted';
}

export const QC_BOARD_MEDIUM_FILTERS = ['all', 'video', 'image'] as const;
export type QcBoardMediumFilter = (typeof QC_BOARD_MEDIUM_FILTERS)[number];

export const QC_BOARD_SORT_OPTIONS = ['latest', 'unreviewed', 'fail', 'name'] as const;
export type QcBoardSortOption = (typeof QC_BOARD_SORT_OPTIONS)[number];

export const QC_BOARD_LIVE_FILTERS = ['all', 'live', 'unlisted'] as const;
export type QcBoardLiveFilter = (typeof QC_BOARD_LIVE_FILTERS)[number];

export const QC_BOARD_VERDICT_FILTERS = ['all', 'unreviewed', 'pass', 'fail', 'hold'] as const;
export type QcBoardVerdictFilter = (typeof QC_BOARD_VERDICT_FILTERS)[number];

export const QC_BOARD_RESOLUTION_FILTERS = ['all', '480p', '720p', '1080p'] as const;
export type QcBoardResolutionFilter = (typeof QC_BOARD_RESOLUTION_FILTERS)[number];

export interface QcBoardFilter {
  origin?: QcBoardOriginFilter;
  medium?: QcBoardMediumFilter;
  live?: QcBoardLiveFilter;
  verdict: QcBoardVerdictFilter;
  resolution: QcBoardResolutionFilter | 'image';
  sort?: QcBoardSortOption;
  includeFailed?: boolean;
  query: string;
}

function oneParam(params: Record<string, string | string[] | undefined>, key: string): string {
  const value = params[key];
  return typeof value === 'string' ? value : Array.isArray(value) ? (value[0] ?? '') : '';
}

export function qcBoardFilter(
  params: Record<string, string | string[] | undefined>,
): QcBoardFilter & {
  origin: QcBoardOriginFilter;
  medium: QcBoardMediumFilter;
  live: QcBoardLiveFilter;
  sort: QcBoardSortOption;
  includeFailed: boolean;
} {
  const rawOrigin = oneParam(params, 'origin').trim();
  const origin: QcBoardOriginFilter = (QC_BOARD_ORIGIN_FILTERS as readonly string[]).includes(rawOrigin)
    ? (rawOrigin as QcBoardOriginFilter)
    : 'all';
  const rawMedium = oneParam(params, 'medium').trim();
  const rawResolution = oneParam(params, 'resolution').trim();
  const medium: QcBoardMediumFilter = (QC_BOARD_MEDIUM_FILTERS as readonly string[]).includes(rawMedium)
    ? (rawMedium as QcBoardMediumFilter)
    : rawResolution === 'image'
      ? 'image'
      : 'all';
  const rawLive = oneParam(params, 'live').trim();
  const live: QcBoardLiveFilter = (QC_BOARD_LIVE_FILTERS as readonly string[]).includes(rawLive)
    ? (rawLive as QcBoardLiveFilter)
    : 'all';
  const rawVerdict = oneParam(params, 'verdict').trim();
  const verdict: QcBoardVerdictFilter = (QC_BOARD_VERDICT_FILTERS as readonly string[]).includes(rawVerdict)
    ? (rawVerdict as QcBoardVerdictFilter)
    : 'all';
  const resolution: QcBoardResolutionFilter =
    medium !== 'image' && (QC_BOARD_RESOLUTION_FILTERS as readonly string[]).includes(rawResolution)
      ? (rawResolution as QcBoardResolutionFilter)
      : 'all';
  const rawSort = oneParam(params, 'sort').trim();
  const sort: QcBoardSortOption = (QC_BOARD_SORT_OPTIONS as readonly string[]).includes(rawSort)
    ? (rawSort as QcBoardSortOption)
    : 'latest';
  const rawFailed = oneParam(params, 'failed').trim();
  const includeFailed = rawFailed === '1' || rawFailed === 'true';
  const query = oneParam(params, 'q').trim().slice(0, 120);
  return { origin, medium, live, verdict, resolution, sort, includeFailed, query };
}

export function qcBoardHref(filter: QcBoardFilter, patch: Partial<QcBoardFilter>): string {
  const next: QcBoardFilter = { ...filter, ...patch };
  if (next.medium === 'image' && patch.resolution === undefined) {
    next.resolution = 'all';
  }
  const qs = new URLSearchParams();
  if (next.origin && next.origin !== 'all') qs.set('origin', next.origin);
  if (next.medium && next.medium !== 'all') qs.set('medium', next.medium);
  if (next.live && next.live !== 'all') qs.set('live', next.live);
  if (next.verdict !== 'all') qs.set('verdict', next.verdict);
  if (next.resolution !== 'all' && next.medium !== 'image') qs.set('resolution', next.resolution);
  if (next.sort && next.sort !== 'latest') qs.set('sort', next.sort);
  if (next.includeFailed) qs.set('failed', '1');
  if (next.query) qs.set('q', next.query);
  const str = qs.toString();
  return str ? `/admin/prompts/qc?${str}` : '/admin/prompts/qc';
}

export interface QcTestableTemplate {
  id: string;
  slug: string;
  title: string;
  titleKo: string | null;
  source: PromptSource;
  authorHandle: string | null;
  status: PromptStatus;
  medium: TemplateMedium;
  engine: string | null;
  currentVersion: number;
  runtimeSeconds: number | null;
  cast: TemplateCast;
  defaultAspect: string;
  aspects: Array<{ id: string; label: string }>;
  resolutions: Array<{ id: string; label: string }>;
  castInputs: { selfie: boolean; pet: boolean; partner: boolean };
  locks: PublicTemplateLocks | null;
  styling: PublicTemplateStyling | null;
  partRows: TemplatePartRow[];
  partsAllLocked: boolean;
  editsClosed: boolean;
  editRoom: { headroom: number; own: Partial<Record<PersonalOwnStylePart, number>> } | null;
  templateVideoUrl: string | null;
  templatePosterUrl: string | null;
  templateGalleryUrls?: string[];
  textInputs?: PublicTemplateTextInputSpec[];
  look?: 'any' | 'female' | 'male';
  estimatedQcUsd?: number | null;
  estimatedQcKrw?: number | null;
  unattachedRefs?: string[];
}
