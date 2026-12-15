export type LoomVariantId = 'A' | 'B' | 'C' | 'D';

export const LOOM_VARIANT_IDS: readonly LoomVariantId[] = ['A', 'B', 'C', 'D'] as const;

export type LoomEngineId = 'gemini' | 'claude' | 'astra-6.3';

export interface LoomVariantSpec {
  id: LoomVariantId;
  label: string;
  engine: LoomEngineId;
  thesis: string;
  highlights: readonly string[];
}

export interface LoomStateOption {
  id: string;
  label: string;
}

export interface LoomStudyMeta {
  slug: string;
  title: string;
  screenId: string;
  targetFile: string;
  samplePath: string;
  surface: 'consumer' | 'brand' | 'admin';
  theme: 'light' | 'dark';
  brief: string;
  createdAt: string;
  status: 'reviewing' | 'selected';
  selectedVariant?: LoomVariantId;
  selectedDesktopVariant?: LoomVariantId;
  selectedMobileVariant?: LoomVariantId;
  selectionNote?: string;
  referenceImages?: readonly string[];
  states: readonly LoomStateOption[];
  variants: readonly LoomVariantSpec[];
}

export function resolveLoomPicks(
  meta: Pick<LoomStudyMeta, 'selectedVariant' | 'selectedDesktopVariant' | 'selectedMobileVariant'>,
): { desktop: LoomVariantId | null; mobile: LoomVariantId | null } {
  const desktop = meta.selectedDesktopVariant ?? meta.selectedVariant ?? null;
  const mobile = meta.selectedMobileVariant ?? meta.selectedVariant ?? null;
  return { desktop, mobile };
}

export function formatLoomSelectionSummary(
  desktop: LoomVariantId | null,
  mobile: LoomVariantId | null,
): string {
  if (!desktop && !mobile) return '4시안 비교 중';
  const d = desktop ?? mobile!;
  const m = mobile ?? desktop!;
  if (d === m) return `${d}안 확정`;
  return `Desktop ${d} · Mobile ${m} 확정`;
}

export function formatLoomDecisionBrief(args: {
  slug: string;
  targetFile: string;
  desktop: LoomVariantId | null;
  mobile: LoomVariantId | null;
  note?: string;
  referenceImages?: readonly string[];
}): string {
  if (!args.desktop && !args.mobile) return '';
  const d = args.desktop ?? args.mobile!;
  const m = args.mobile ?? args.desktop!;
  const cleanNote = args.note?.trim() ?? '';
  const refs = (args.referenceImages ?? []).map((r) => r.trim()).filter(Boolean);
  const pickSegment = d === m ? `pick=${d}` : `desktop=${d} mobile=${m}`;
  const refSegment = refs.length > 0 ? ` refs=${JSON.stringify(refs)}` : '';
  return `[LOOM 확정] study=${args.slug} ${pickSegment} target=${args.targetFile}${cleanNote ? ` note="${cleanNote}"` : ''}${refSegment}`;
}
