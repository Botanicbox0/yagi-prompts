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
  selectionNote?: string;
  states: readonly LoomStateOption[];
  variants: readonly LoomVariantSpec[];
}
