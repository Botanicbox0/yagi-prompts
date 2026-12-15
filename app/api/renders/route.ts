import { after, NextResponse } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { isLocale } from '@/lib/i18n/config';
import { runLiveRenderPass } from '@/lib/renders/runtime';
import { createRenderJob, type CreateRenderFailure } from '@/lib/renders/service';
import { renderHref } from '@/lib/renders/share';
import { identityVerifyHref } from '@/lib/identity/links';
import { getRenderStore } from '@/lib/renders/store';
import { readSavedSelfie } from '@/lib/identity/selfie-service';
import { castFormPhotos } from '@/lib/renders/cast-form';
import { extractFormCustomAudio } from '@/lib/renders/custom-audio';
import { recordAdultAnswerFromForm } from '@/lib/account/adult-confirmation';
import { parseDirectorSpecInput } from '@/lib/template-director/schema';
import { isDialogueLanguage } from '@/lib/recipes/dialogue-compiler';
import { readSavedPet } from '@/lib/identity/pet-service';
import { ORDER_EDIT_REFUSAL_STATUS, orderEditRefusal } from '@/lib/prompts/edits-closed';
import { parseCustomTextInputsPayload } from '@/lib/prompts/text-inputs';
import { parseSelectedFrames } from '@/lib/twings/selective-frames';

/**
 * `POST /api/renders` — the studio hands over the photo, the template and the aspect; the
 * answer is the result page's address (docs/TEMPLATES-IA.md §8).
 *
 * The request does not wait for the render. It stores the photo, queues the job, answers 201,
 * and THEN runs the pass in `after()` — the same function invocation, after the response, inside
 * the function's own time budget. An image finishes there (a minute or two); a film is handed to
 * ModelArk and finished by a later pass (callback, result-page poll or cron).
 *
 * The photo is the viewer's saved selfie (`selfieId`, docs/IDENTITY-SELFIE.md); an operator's
 * tooling may still post a `photo` file directly. Vercel refuses request bodies above ~4.5MB
 * before any of this code runs, so the size discipline lives in the browser.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const HEADERS: Record<string, string> = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

const STATUS: Record<CreateRenderFailure, number> = {
  sign_in_required: 401,
  not_open: 403,
  not_found: 404,
  not_for_sale: 409,
  bad_aspect: 400,
  bad_resolution: 400,
  bad_photo: 400,
  photo_too_large: 413,
  rate_limited: 429,
  identity_required: 403,
  slot_missing: 400,
  bad_slot_photo: 400,
  bad_custom_audio: 400,
  partner_consent_required: 400,
  not_a_pet: 400,
  pet_check_unavailable: 503,
  pet_file_missing: 409,
  text_input_required: 400,
  text_input_invalid: 400,
  // docs/PERSONAL-STUDIO.md §6.1–6.2 — only while the Sunra face switch is on.
  adult_confirmation_required: 400,
  adult_only: 403,
  adult_check_unavailable: 503,
  partner_not_one_person: 400,
  partner_unclear: 400,
  partner_minor: 400,
  partner_screen: 400,
  partner_check_unavailable: 503,
};

function json(body: unknown, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: HEADERS });
}

export async function POST(request: Request): Promise<NextResponse> {
  const viewer = await getViewer();
  if (viewer.userId === null) return json({ ok: false, code: 'sign_in_required' }, 401);

  const sql = await getSqlRunner();
  if (sql === null) return json({ ok: false, code: 'unavailable' }, 503);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ ok: false, code: 'bad_request' }, 400);
  }
  // Founder 2026-11-25 — an edit the template cannot take (no room at all, or this one too long) is refused before anything is read or made.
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
  const editRefusal = await orderEditRefusal(sql, form, directorSpec);
  if (editRefusal) return json({ ok: false, code: editRefusal }, ORDER_EDIT_REFUSAL_STATUS[editRefusal]);
  const photo = form.get('photo');
  const rawLocale = form.get('locale');
  const store = await getRenderStore();
  const selfieId = String(form.get('selfieId') ?? '');
  const read = !(photo instanceof File) && selfieId ? await readSavedSelfie(sql, store, viewer.userId, selfieId) : null;
  // A saved photo whose file is gone is 409, like the paid order: the studio asks for a photo again.
  if (read && !read.ok) return json({ ok: false, code: read.code }, read.code === 'selfie_file_missing' ? 409 : 400);
  const saved = read?.ok ? read.photo : null;
  // docs/CAST-CATEGORIES.md §3: the pet or partner photo. A pet-only template has no selfie: its pet
  // is the one photo. The service checks the template's cast (couples 404 while their flag is off).
  const cast = await castFormPhotos(form);
  const customAudio = await extractFormCustomAudio(form);
  let savedPetPhoto: { bytes: Uint8Array; mime: string } | null = null;
  let resolvedPetId: string | undefined;
  let resolvedPetName = cast.petName;
  let resolvedPetGender = cast.petGender;
  let petVerified = false;
  if (cast.petId && !cast.slots.pet) {
    const petRead = await readSavedPet(sql, store, viewer.userId, cast.petId);
    if (!petRead.ok) {
      return json({ ok: false, code: petRead.code }, petRead.code === 'pet_file_missing' ? 409 : 400);
    }
    savedPetPhoto = petRead.photo;
    resolvedPetId = petRead.pet.id;
    resolvedPetName = petRead.pet.name;
    resolvedPetGender = petRead.pet.gender;
    petVerified = true;
    cast.slots.pet = petRead.photo;
  }
  const primary =
    saved ??
    (photo instanceof File ? { bytes: new Uint8Array(await photo.arrayBuffer()), mime: photo.type } : null) ??
    (selfieId ? null : (cast.slots.pet ?? savedPetPhoto ?? null));
  // docs/PERSONAL-STUDIO.md §6.1 — switch on only: the 19+ answer is stored once, here; the service reads it.
  await recordAdultAnswerFromForm(sql, viewer.userId, form);

  const outcome = await createRenderJob({ sql, store }, viewer, {
    templateSlug: String(form.get('template') ?? ''),
    aspect: String(form.get('aspect') ?? ''),
    photo: primary,
    selfieId: saved ? selfieId : undefined,
    petId: resolvedPetId,
    petName: resolvedPetName,
    petGender: resolvedPetGender,
    petVerified,
    slots: cast.slots,
    partnerConsent: cast.partnerConsent,
    locale: typeof rawLocale === 'string' && isLocale(rawLocale) ? rawLocale : null,
    holdForIdentity: form.get('hold') === '1',
    // Read only on an operator's free render; a paid render takes the order's own value.
    resolution: typeof form.get('resolution') === 'string' ? String(form.get('resolution')) : null,
    selectedFrames: parseSelectedFrames(form.get('selectedFrames')),
    directorSpec,
    customAudio,
    customTextInputs: parseCustomTextInputsPayload(form.get('customTextInputs')),
  });
  if (!outcome.ok) return json(outcome, STATUS[outcome.code]);

  // Held behind the face check: nothing to run yet. The verify page brings the person back to
  // this job's page, and the identity callback releases it the moment they are verified.
  if (outcome.held) {
    return json({ ok: true, id: outcome.id, href: renderHref(outcome.id), held: true, verifyHref: identityVerifyHref(renderHref(outcome.id)) }, 201);
  }

  after(async () => {
    try {
      await runLiveRenderPass(sql, { jobId: outcome.id, limit: 1 });
    } catch (error) {
      // The job stays queued; the next tick or the owner's page picks it up.
      console.error(`[renders] pass after enqueue failed for ${outcome.id}`, error);
    }
  });

  return json({ ok: true, id: outcome.id, href: renderHref(outcome.id), held: false }, 201);
}
