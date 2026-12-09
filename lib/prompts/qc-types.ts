import type { PromptStatus, TemplateCast, TemplateMedium } from '@/lib/prompts/schemas';
import type { PublicTemplateLocks } from '@/lib/template-director/locks';
import type { TemplatePartRow } from '@/lib/template-director/parts-view';
import type { PersonalOwnStylePart } from '@/lib/template-director/schema';
import type { PublicTemplateStyling } from '@/lib/template-director/styling';

/**
 * Client-safe types and pure version-state helpers for the QC board and test runner.
 * Kept separate from `qc-versions.ts` so client bundles never pull server crypto/DB modules.
 */
export const QC_VERDICTS = ['pass', 'fail', 'hold'] as const;
export type QcVerdict = (typeof QC_VERDICTS)[number];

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

export interface QcTestableTemplate {
  id: string;
  slug: string;
  title: string;
  titleKo: string | null;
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
}
