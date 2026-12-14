import { z } from 'zod';
import type { MakerCopilotPatch } from '@/lib/makers/format-ai-contract';
import type { TemplateAudience } from '@/lib/template-look/look';

/**
 * Interactive workflow block catalog for Creator Format Studio (`/creators/workspace/formats/{new|id}`).
 * Internal block types stay out of customer-facing copy.
 */

export const MediumStarterBlockSchema = z.object({
  kind: z.literal('medium_starter'),
  selectedMedium: z.enum(['video', 'image', 'carousel']),
});
export type MediumStarterBlock = z.infer<typeof MediumStarterBlockSchema>;

export const GarmentStrategyBlockSchema = z.object({
  kind: z.literal('garment_strategy'),
  recommended: z.enum(['two_panel_sheet', 'grey_masked_direct']),
  applied: z.boolean(),
  firstImageRefIndex: z.number().int().min(1).max(6),
});
export type GarmentStrategyBlock = z.infer<typeof GarmentStrategyBlockSchema>;

export const WorkflowSummaryBlockSchema = z.object({
  kind: z.literal('workflow_summary'),
  medium: z.enum(['video', 'image', 'carousel']),
  look: z.enum(['female', 'male', 'any']),
  stepCount: z.number().int().min(1).max(10),
  engineLabel: z.string(),
  applied: z.boolean(),
});
export type WorkflowSummaryBlock = z.infer<typeof WorkflowSummaryBlockSchema>;

export const MediaPromoteBlockSchema = z.object({
  kind: z.literal('media_promote'),
  assetId: z.string(),
  name: z.string(),
  mediaKind: z.enum(['image', 'video']),
  alreadyExample: z.boolean(),
});
export type MediaPromoteBlock = z.infer<typeof MediaPromoteBlockSchema>;

export type CreatorFormatInteractiveBlock =
  | MediumStarterBlock
  | GarmentStrategyBlock
  | WorkflowSummaryBlock
  | MediaPromoteBlock;

export function buildGarmentStrategyBlock(input: {
  medium: 'video' | 'image' | 'carousel';
  firstImageRefIndex: number;
  hasGarmentSheetStep: boolean;
}): GarmentStrategyBlock | null {
  if (input.medium !== 'video' || input.firstImageRefIndex < 0) return null;
  return {
    kind: 'garment_strategy',
    recommended: 'two_panel_sheet',
    applied: input.hasGarmentSheetStep,
    firstImageRefIndex: input.firstImageRefIndex + 1,
  };
}

export function summarizePatchForInteractiveCard(
  patch: MakerCopilotPatch,
  fallback: { medium: 'video' | 'image' | 'carousel'; look: TemplateAudience; applied: boolean },
): WorkflowSummaryBlock {
  const medium = patch.medium ?? fallback.medium;
  const look = patch.look ?? fallback.look;
  const stepCount = patch.steps?.length ?? 1;
  const tailEngine = patch.steps?.[patch.steps.length - 1]?.engine;
  const engineLabel =
    tailEngine === 'happywan'
      ? 'HappyWan'
      : tailEngine === 'seedance-2.5'
        ? 'Seedance 2.5'
        : tailEngine === 'nano-banana-3'
          ? 'Nano Banana 3'
          : tailEngine === 'gpt-image-2.6-flare'
            ? 'GPT Image 2.6 Flare'
            : tailEngine === 'seedream-5.5'
              ? 'Seedream 5.5'
              : medium === 'video'
                ? 'HappyWan'
                : 'Seedream 5.5';
  return {
    kind: 'workflow_summary',
    medium,
    look,
    stepCount,
    engineLabel,
    applied: fallback.applied,
  };
}
