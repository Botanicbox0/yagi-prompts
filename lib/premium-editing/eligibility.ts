import type { PromptRow } from '@/lib/prompts/repo';
import { isVideoEngine, resolveEngine } from '@/lib/images/engines';
import type { Recipe } from '@/lib/recipes/schema';
import { isForSale } from '@/lib/twings/products';
import { engineOrdersOpen, type SubscriptionVideoResolution } from '@/lib/twings/resolution';
import { subscriptionCreditQuote, type SubscriptionQuoteBasis } from '@/lib/twings/subscription-credits';
import { videoModelFor } from '@/lib/renders/engines';
import { buildRenderPrompt } from '@/lib/renders/prompt';
import { fixedVideoReferenceUrls } from '@/lib/renders/template-references';
import type { EditScope } from './contract';
import { templateEditableScopes } from './guard';

export interface SubscriptionTemplateEligibility {
  /** `units` and `credits` are the same number (one unit is one credit); `providerUsd` and `basis` are what it was quoted on. */
  quote: {
    units: number;
    credits: number;
    baseCredits: number;
    raiseCredits: number;
    providerUsd: number;
    basis: SubscriptionQuoteBasis;
  };
  scopes: EditScope[];
  supportsEditing: boolean;
  resolution: SubscriptionVideoResolution | null;
  selectedFrames: number[] | null;
  /** The make runs a film step (the row's medium, or any film step of its recipe): an image-only plan may not start it. */
  requiresVideo: boolean;
}

/**
 * Server-only shared admission for access previews and subscription enqueueing.
 * Admits any published personal template (image or video) across open engines and resolutions
 * (`480p` Draft, `720p` Standard, `1080p` Master), returning exact credit cost and edit scopes.
 *
 * The credits come from `subscriptionCreditQuote` alone (lib/twings/subscription-credits.ts), so the
 * number a member is shown and the number reserved cannot differ. This function adds the sale gates
 * and the edit scopes.
 */
export function subscriptionTemplateEligibility(
  template: PromptRow,
  resolution?: SubscriptionVideoResolution | string | null,
  options?: {
    selectedFrames?: readonly number[] | null;
    recipe?: Recipe | null;
    /** Seconds of the template's fixed reference video (a film template without a recipe); billed with the film. */
    fixedReferenceVideoSeconds?: number;
    /** Optional maker-set raise in KRW (0..5,000원) honored across credit renders too. */
    royaltyKrw?: number | null;
  },
): SubscriptionTemplateEligibility | null {
  if (template.status !== 'published' || template.audience === 'brand' || !isForSale(template)) return null;
  if (!engineOrdersOpen(template)) return null;

  const recipe = options?.recipe ?? null;
  const quoted = subscriptionCreditQuote({
    template,
    recipe,
    resolution: resolution == null ? null : String(resolution),
    selectedFrames: options?.selectedFrames ?? null,
    ...(options?.fixedReferenceVideoSeconds !== undefined ? { fixedReferenceVideoSeconds: options.fixedReferenceVideoSeconds } : {}),
    ...(options?.royaltyKrw !== undefined ? { royaltyKrw: options.royaltyKrw } : {}),
  });
  if (!quoted) return null;
  const raiseCredits = quoted.raiseCredits ?? 0;
  const baseCredits = quoted.baseCredits ?? Math.max(0, quoted.credits - raiseCredits);
  const quote = {
    units: quoted.credits,
    credits: quoted.credits,
    baseCredits,
    raiseCredits,
    providerUsd: quoted.providerUsd,
    basis: quoted.basis,
  };

  if (template.medium === 'image') {
    return { quote, scopes: [], supportsEditing: false, resolution: null, selectedFrames: quoted.selectedFrames, requiresVideo: quoted.requiresVideo };
  }

  // The edit rule is unchanged; the enqueue path additionally refuses an edit on a recipe template.
  const engine = resolveEngine(template.engine, template.medium);
  const scopes = templateEditableScopes(template);
  const handles = buildRenderPrompt({ promptText: template.promptText, medium: template.medium, hasPhoto: true }).references;
  const fixed = fixedVideoReferenceUrls(template.id, 'https://twings.invalid');
  const supportsEditing = Boolean(
    isVideoEngine(engine) &&
      template.runtimeSeconds &&
      videoModelFor(engine, template.runtimeSeconds).model === 'seedance-2.5' &&
      scopes.length > 0 &&
      template.promptText.trim().length > 0 &&
      template.promptText.length <= 30000 &&
      !handles.images.some((n) => n > 1 + fixed.length) &&
      !/\b(?:video|audio)\s+\d\b/i.test(template.promptText),
  );

  return {
    quote,
    scopes: supportsEditing ? scopes : [],
    supportsEditing,
    resolution: quoted.resolution,
    selectedFrames: null,
    requiresVideo: quoted.requiresVideo,
  };
}
