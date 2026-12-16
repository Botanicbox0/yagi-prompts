import { after, NextResponse } from 'next/server';
import { isStaffViewer } from '@/lib/auth/identity';
import { getViewer } from '@/lib/auth/viewer';
import { storefrontOpen } from '@/lib/auth/purchase-gate';
import { getSqlRunner } from '@/lib/db/connect';
import { assetLibraryMode, identityStatusFor, needsLiveness } from '@/lib/identity/service';
import { resolveEngine } from '@/lib/images/engines';
import { loadPreferences } from '@/lib/notify/preferences';
import { loadPromptBySlug } from '@/lib/prompts/repo';
import { canStartRender, shouldUseStaffSunraLane } from '@/lib/renders/service';
import { currentSelfie, selfieView, type SelfieView } from '@/lib/identity/selfie-service';
import { petLibrary, petLimit, petSchemaReady, type PetView } from '@/lib/identity/pet-service';
import { getSubscriptionSummary, subscriptionUsePercent as usePercentOf } from '@/lib/creator-subscriptions/repo';
import { subscriptionQaAllowed } from '@/lib/creator-subscriptions/access';
import { cachedSubscriptionAvailability } from '@/lib/creator-subscriptions/cached-availability';
import { billingConfigFromEnv } from '@/lib/creator-subscriptions/gateway';
import { isEditEligiblePlan } from '@/lib/creator-subscriptions/plans';
import { premiumEditingOperational } from '@/lib/creator-subscriptions/runtime';
import { subscriptionTemplateEligibility } from '@/lib/premium-editing/eligibility';
import type { SubscriptionSummary } from '@/lib/creator-subscriptions/types';
import type { EditScope } from '@/lib/premium-editing/contract';
import { getPremiumEditBudget, type PremiumEditBudget } from '@/lib/premium-editing/budget';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { loadPublicRecipe, recordRecipeOpen, type PublicRecipe } from '@/lib/recipes/public';
import { publicRecipeText } from '@/lib/template-director/public-text';
import { loadTemplateRecipe } from '@/lib/recipes/repo';
import { recipeNeedsIdentity } from '@/lib/recipes/schema';
import { personalSunraFacesOpen, singlePurchaseOpen } from '@/lib/flags';
import { subscriptionQuoteResolutions } from '@/lib/twings/subscription-credits';
import { parseSelectedFrames } from '@/lib/twings/selective-frames';
import { totalReferenceVideoSeconds } from '@/lib/renders/studio-reference-contract';
import { listPromptReferences } from '@/lib/renders/studio-references';
import { isAdultConfirmed } from '@/lib/account/adult-confirmation';
import { resolveLedgerEnvironment } from '@/lib/mobile/iap/apple-subscriptions';
import { loadTemplateMakerRoyaltyMeta } from '@/lib/creator-platform/payouts-service';

export const dynamic = 'force-dynamic';

const HEADERS: Record<string, string> = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function GET(request: Request): Promise<NextResponse> {
  const viewer = await getViewer();
  const staff = isStaffViewer(viewer);
  let live = canStartRender(viewer);
  const slug = new URL(request.url).searchParams.get('template');
  const signedIn = viewer.userId !== null;

  let identityRequired = false;
  let identity: string = 'not_needed';
  let interest = false;
  let selfie: SelfieView | null = null;
  let pet: PetView | null = null;
  let pets: PetView[] = [];
  let subscription: SubscriptionSummary | null = null;
  let subscriptionEligible = false;
  let subscriptionVideoBlocked = false;
  /**
   * The make runs a film step, so an image-only plan cannot start it (shown before anyone subscribes).
   * `null` = not judged here (no quote for this template or viewer): the screen falls back to the template's own shape.
   */
  let subscriptionRequiresVideo: boolean | null = null;
  // The frames a member picked on an image set: the quote below is for exactly those (`0,2,4`).
  const selectedFrames = parseSelectedFrames(new URL(request.url).searchParams.get('selectedFrames') ?? '');
  let subscriptionCreditsRequired: number | null = null;
  let subscriptionCreditsByResolution: Record<string, number> | null = null;
  let subscriptionUsePercent: number | null = null;
  let subscriptionUseByResolution: Record<string, number> | null = null;
  let editing = false;
  let editFields: EditScope[] = [];
  let premiumEditBudget: PremiumEditBudget | null = null;
  let recipe: PublicRecipe | null = null;
  const askAdult = personalSunraFacesOpen();
  let adultConfirmed = false;
  const localeParam = new URL(request.url).searchParams.get('locale');
  const locale = localeParam === 'ko' ? 'ko' : 'en';

  const availability = await cachedSubscriptionAvailability().catch(() => null);
  const subscriptionOpen = availability?.status === 'open';

  if (viewer.userId !== null) {
    const sql = await getSqlRunner();
    if (sql !== null) {
      const [selfieRow, prefs, candidate, petVault] = await Promise.all([
        currentSelfie(sql, viewer.userId).catch(() => null),
        loadPreferences(sql, viewer.userId),
        slug ? loadPromptBySlug(sql, slug) : Promise.resolve(null),
        petSchemaReady(sql)
          .then((ready) => (ready ? petLibrary(sql, viewer.userId!, petLimit()) : null))
          .catch(() => null),
      ]);
      selfie = selfieRow ? selfieView(selfieRow) : null;
      pets = petVault?.items ?? [];
      pet = pets[0] ?? null;
      interest = prefs?.newPlaybook === true;
      if (askAdult) adultConfirmed = await isAdultConfirmed(sql, viewer.userId);
      const statusAllowed =
        candidate?.status === undefined ||
        candidate.status === 'published' ||
        (staff && candidate.status === 'pending');
      const template =
        candidate &&
        candidate.audience !== 'brand' &&
        !candidate.deletedAt &&
        !candidate.purgedAt &&
        statusAllowed
          ? candidate
          : null;
      let templateRecipe: Awaited<ReturnType<typeof loadTemplateRecipe>> = null;
      if (template !== null) {
        const mr = getDictionary(locale).makerRecipe;
        // What the reader is shown and what the make is quoted on: two reads of one template, side by side.
        const [shownRecipe, quotedRecipe] = await Promise.all([
          loadPublicRecipe(sql, template.id, {
            selfie: mr.selfieLabel,
            reference: mr.referenceLabel,
            step: mr.stepResultLabel,
          }).catch(() => null),
          loadTemplateRecipe(sql, template.id),
        ]);
        recipe = publicRecipeText(shownRecipe);
        templateRecipe = quotedRecipe;
        const userId = viewer.userId;
        if (recipe) after(() => recordRecipeOpen(sql, template.id, userId));
      }
      try {
        // The same ledger the enqueue path charges (getSubscriptionLedger): a QA viewer's Sandbox store plan reads `test`.
        const environment = await resolveLedgerEnvironment(viewer, sql, billingConfigFromEnv()?.kind ?? 'live');
        if (environment === 'live' || subscriptionQaAllowed(viewer)) {
          subscription = await getSubscriptionSummary(sql, viewer.userId, { environment });
          // The same inputs the enqueue path quotes on (lib/renders/service.ts), so the number shown is the number reserved.
          const [references, makerMeta] = await Promise.all([
            template && !templateRecipe && template.medium === 'video' ? listPromptReferences(sql, template.id) : null,
            template ? loadTemplateMakerRoyaltyMeta(sql, template.id) : null,
          ]);
          const fixedReferenceVideoSeconds = references ? totalReferenceVideoSeconds(references) : 0;
          const quoteOptions = {
            recipe: templateRecipe,
            fixedReferenceVideoSeconds,
            royaltyKrw: makerMeta?.royaltyKrw ?? 0,
          };
          const eligibility = template ? subscriptionTemplateEligibility(template, null, { ...quoteOptions, selectedFrames }) : null;
          subscriptionEligible = Boolean(eligibility);
          subscriptionRequiresVideo = eligibility ? eligibility.requiresVideo : null;
          if (subscription?.hasAccess && eligibility) {
            subscriptionVideoBlocked = eligibility.requiresVideo && !subscription.allowsVideo;
            if (!subscriptionVideoBlocked) {
              live = true;
              subscriptionCreditsRequired = eligibility.quote.credits;
              // The summary above is this member's paid period: its capacity is the one every quote is a share of.
              const capacity = subscription.monthlyCredits;
              subscriptionUsePercent = usePercentOf(capacity, eligibility.quote.units);
              if (template && template.medium === 'video') {
                const byResolutionPercent: Record<string, number> = {};
                const byResolutionCredits: Record<string, number> = {};
                for (const res of subscriptionQuoteResolutions(template, templateRecipe)) {
                  const resEligibility = subscriptionTemplateEligibility(template, res, quoteOptions);
                  if (!resEligibility) continue;
                  byResolutionCredits[res] = resEligibility.quote.credits;
                  const pct = usePercentOf(capacity, resEligibility.quote.units);
                  if (pct !== null) byResolutionPercent[res] = pct;
                }
                if (Object.keys(byResolutionCredits).length > 0) {
                  subscriptionCreditsByResolution = byResolutionCredits;
                }
                if (Object.keys(byResolutionPercent).length > 0) {
                  subscriptionUseByResolution = byResolutionPercent;
                }
              }
              editing = Boolean(
                isEditEligiblePlan(subscription.planId) &&
                  eligibility.supportsEditing &&
                  (await premiumEditingOperational(sql, environment)),
              );
              editFields = editing ? eligibility.scopes : [];
              if (editing) premiumEditBudget = await getPremiumEditBudget(sql, viewer.userId, { environment });
            }
          }
        }
      } catch { /* Retaining safe fallback when ledger read is unavailable. */ }
      if (template !== null) {
        const mode = assetLibraryMode();
        const resolved = resolveEngine(template.engine, template.medium);
        const usesStaffSunra = staff && shouldUseStaffSunraLane(template, templateRecipe, resolved);
        identityRequired = usesStaffSunra
          ? false
          : templateRecipe
            ? mode === 'liveness' && recipeNeedsIdentity(templateRecipe)
            : needsLiveness(resolved, mode);
        if (identityRequired) identity = await identityStatusFor(sql, viewer.userId, mode);
      }
    }
  }

  return NextResponse.json(
    {
      open: singlePurchaseOpen() ? storefrontOpen() : subscriptionOpen,
      singlePurchaseOpen: storefrontOpen(),
      subscriptionOpen,
      live,
      charge: singlePurchaseOpen() && canStartRender(viewer) && !staff,
      identityRequired,
      identity,
      signedIn,
      interest,
      selfie,
      pet,
      pets,
      subscription,
      subscriptionEligible,
      subscriptionVideoBlocked,
      subscriptionRequiresVideo,
      subscriptionCreditsRequired,
      subscriptionCreditsByResolution,
      subscriptionUsePercent,
      subscriptionUseByResolution,
      editing,
      editFields,
      premiumEditBudget,
      recipe,
      ...(askAdult ? { adultConfirmed } : {}),
    },
    { headers: HEADERS },
  );
}
