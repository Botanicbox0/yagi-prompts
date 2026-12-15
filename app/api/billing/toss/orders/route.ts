import { NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import {
  getTossContext,
  isSameOrigin,
  TOSS_HEADERS,
} from '@/lib/billing/toss-runtime';
import { createTossOrder } from '@/lib/billing/toss-service';
import { singlePurchaseOpen } from '@/lib/flags';
import { canStartRender } from '@/lib/renders/service';
import { bindOrderPhotos, orderPhotos, type OrderPhotosFailure } from '@/lib/renders/cast-form';
import { parseDirectorSpecInput } from '@/lib/template-director/schema';
import { isDialogueLanguage } from '@/lib/recipes/dialogue-compiler';
import { ORDER_EDIT_REFUSAL_STATUS, orderEditRefusal } from '@/lib/prompts/edits-closed';
import { parseCustomTextInputsPayload } from '@/lib/prompts/text-inputs';
import { parseSelectedFrames } from '@/lib/twings/selective-frames';
import { STORE_CHECKOUT_UNAVAILABLE, storeCheckoutRefused } from '@/lib/mobile/store-bridge';

/**
 * `POST /api/billing/toss/orders` — an order for one template, paid with the saved selfie.
 *
 * The photo never travels with the order any more (founder, 2026-10-22): the studio names the
 * selfie it showed (`selfieId`) and the server copies the CURRENT selfie's bytes into the order,
 * so a selfie replaced in another tab answers `selfie_required` instead of being charged for.
 */
export const dynamic = 'force-dynamic';
/** Refusals that are not a plain 400. */
const ORDER_PHOTO_STATUS: Partial<Record<OrderPhotosFailure, number>> = {
  // The saved photo's row is live but its file is gone: the studio asks for a photo again (no order exists).
  selfie_file_missing: 409,
  pet_file_missing: 409,
  not_found: 404,
  pet_check_unavailable: 503,
  adult_only: 403,
  adult_check_unavailable: 503,
  partner_check_unavailable: 503,
};
export async function POST(request: Request) {
  const json = (body: unknown, status: number) =>
    NextResponse.json(body, { status, headers: TOSS_HEADERS });
  if (storeCheckoutRefused(request))
    return json({ ok: false, code: STORE_CHECKOUT_UNAVAILABLE }, 403);
  if (!isSameOrigin(request))
    return json({ ok: false, code: 'forbidden' }, 403);
  const viewer = await getViewer();
  if (!viewer.userId) return json({ ok: false, code: 'sign_in_required' }, 401);
  if (!singlePurchaseOpen())
    return json({ ok: false, code: 'single_purchase_retired' }, 410);
  if (!canStartRender(viewer))
    return json({ ok: false, code: 'not_open' }, 403);
  try {
    const deps = await getTossContext();
    if (!deps) return json({ ok: false, code: 'unavailable' }, 503);
    const form = await request.formData();
    // Founder 2026-11-25 — an edit the template cannot take (no room at all, or this one too long): no order, nothing charged.
    const rawDirectorSpec = parseDirectorSpecInput(form.get('directorSpec'));
    const rawRecipeLang = form.get('recipeLanguage');
    const rawRecipeWardrobe = form.get('recipeWardrobe');
    const recipeLanguage = isDialogueLanguage(rawRecipeLang) ? rawRecipeLang : undefined;
    const recipeWardrobeId =
      typeof rawRecipeWardrobe === 'string' && /^[a-z][a-z0-9_]{0,23}$/.test(rawRecipeWardrobe.trim())
        ? rawRecipeWardrobe.trim()
        : undefined;
    const directorSpec =
      rawDirectorSpec || recipeLanguage || recipeWardrobeId
        ? {
            ...(rawDirectorSpec ?? { audioMode: 'ambient' as const }),
            ...(recipeLanguage ? { recipeLanguage } : {}),
            ...(recipeWardrobeId ? { recipeWardrobeId } : {}),
          }
        : null;
    const editRefusal = await orderEditRefusal(deps.sql, form, directorSpec);
    if (editRefusal) return json({ ok: false, code: editRefusal }, ORDER_EDIT_REFUSAL_STATUS[editRefusal]);
    // docs/CAST-CATEGORIES.md §3: which photo the order carries — the saved selfie (solo, couple,
    // person + pet) or the pet (pet-only) — and the second photo, if the template takes one.
    // A solo template keeps exactly the old rule: the saved selfie or `selfie_required`.
    // docs/PERSONAL-STUDIO.md §6.1–6.2 (switch on only): the 19+ and partner-photo refusals answer here too,
    // before createTossOrder — no order, nothing stored, nothing charged.
    const photos = await orderPhotos(deps.sql, deps.store, viewer.userId, form);
    if (!photos.ok) return json({ ok: false, code: photos.code }, ORDER_PHOTO_STATUS[photos.code] ?? 400);
    const result = await createTossOrder(deps, viewer, {
      templateSlug: String(form.get('template') ?? ''),
      aspect: String(form.get('aspect') ?? ''),
      // A name, never a price: the service prices it from the template row (lib/twings/resolution.ts).
      resolution: String(form.get('resolution') ?? ''),
      locale: String(form.get('locale') ?? ''),
      ...(photos.selfieId ? { selfieId: photos.selfieId } : {}),
      ...(photos.petSnapshot?.petId ? { petId: photos.petSnapshot.petId } : {}),
      ...(photos.petSnapshot?.petName ? { petName: photos.petSnapshot.petName } : {}),
      ...(photos.petSnapshot?.petGender ? { petGender: photos.petSnapshot.petGender } : {}),
      photo: photos.photo,
      selectedFrames: parseSelectedFrames(form.get('selectedFrames')),
      directorSpec,
      customTextInputs: parseCustomTextInputsPayload(form.get('customTextInputs')),
    });
    if (result.ok && photos.templateId) {
      await bindOrderPhotos(deps.sql, deps.store, { orderId: result.order.id, userId: viewer.userId, templateId: photos.templateId, extras: photos.extras, partnerConsent: photos.partnerConsent, now: new Date(), ...(photos.partnerCheck ? { partnerCheck: photos.partnerCheck } : {}) });
    }
    return result.ok
      ? json({ ok: true, href: `/billing/toss/${result.order.id}` }, 201)
      : json(result, 400);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: 'api_error',
        route: 'POST /api/billing/toss/orders',
        code: error instanceof Error ? error.name : 'unknown',
      }),
    );
    return json({ ok: false, code: 'unavailable' }, 503);
  }
}
