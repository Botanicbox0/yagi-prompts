import { after } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { isSameOrigin } from '@/lib/billing/toss-runtime';
import { getSubscriptionLedger, premiumEditingOperational } from '@/lib/creator-subscriptions/runtime';
import { subscriptionQaAllowed } from '@/lib/creator-subscriptions/access';
import { MAX_SUBSCRIPTION_FORM_BYTES, logSubscriptionApiError, readBoundedBody, subscriptionFailure, subscriptionJson } from '@/lib/creator-subscriptions/http';
import { createSubscriptionRenderJob } from '@/lib/renders/service';
import { getRenderStore } from '@/lib/renders/store';
import { runLiveRenderPass } from '@/lib/renders/runtime';
import { renderHref } from '@/lib/renders/share';
import { identityVerifyHref } from '@/lib/identity/links';
import { parseSelectedFrames } from '@/lib/twings/selective-frames';
import { isSubscriptionVideoResolution } from '@/lib/twings/resolution';
import { parseCustomTextInputsPayload } from '@/lib/prompts/text-inputs';
import { parseDirectorSpecInput } from '@/lib/template-director/schema';
import { isDialogueLanguage } from '@/lib/recipes/dialogue-compiler';
import { castFormPhotos } from '@/lib/renders/cast-form';
import { ALL_RENDER_SLOTS, type RenderSlot, type SlotPhoto } from '@/lib/renders/cast-inputs';
import { extractFormCustomAudio } from '@/lib/renders/custom-audio';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;
const FIELDS = new Set([
  'requestId',
  'template',
  'locale',
  'ownFaceConsent',
  'selfieId',
  'photo',
  'editText',
  'references',
  'referencesConsent',
  'resolution',
  'aspect',
  'selectedFrames',
  'expectedCredits',
  'customTextInputs',
  'directorSpec',
  'petId',
  'petName',
  'petGender',
  'partnerConsent',
  'recipeLanguage',
  'recipeWardrobe',
  'slot_pet',
  'slot_partner',
  'slot_look_ref',
  'slot_prop_ref',
  'slot_scene_ref',
  'slot_audio_ref',
]);
/** The credits the member was shown: a plain positive integer, or the request is malformed. */
const CREDITS = /^[1-9]\d{0,8}$/;

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return subscriptionFailure('forbidden');
  const viewer = await getViewer();
  if (!viewer.userId) return subscriptionFailure('sign_in_required');
  try {
    // The ledger this member's plan lives in. No card configuration is needed to make with a plan the App
    // Store sells, and a QA viewer's Sandbox store purchase is read from `test` (getSubscriptionLedger).
    const deps = await getSubscriptionLedger(viewer);
    if (!deps) return subscriptionFailure('unavailable');
    if (deps.environment === 'test' && !subscriptionQaAllowed(viewer)) return subscriptionFailure('forbidden');
    const body = await readBoundedBody(request, MAX_SUBSCRIPTION_FORM_BYTES);
    if (!body) return subscriptionJson({ ok: false, code: 'references_too_large' }, 413);
    const contentType = request.headers.get('content-type') ?? '';
    if (!contentType.startsWith('multipart/form-data;')) return subscriptionFailure('bad_request');
    let form: FormData;
    try { form = await new Response(body as BodyInit, { headers: { 'Content-Type': contentType } }).formData(); }
    catch { return subscriptionFailure('bad_request'); }
    if ([...form.keys()].some(key => !FIELDS.has(key)) || [...FIELDS].some(key => key !== 'references' && form.getAll(key).length > 1)) return subscriptionFailure('bad_request');
    if (form.get('ownFaceConsent') !== '1') return subscriptionFailure('consent_required');
    const rawResolution = form.get('resolution');
    if (rawResolution !== null) {
      if (typeof rawResolution !== 'string') return subscriptionFailure('bad_request');
      if (rawResolution.trim() !== '' && !isSubscriptionVideoResolution(rawResolution.trim())) {
        return subscriptionFailure('bad_request');
      }
    }
    const rawAspect = form.get('aspect');
    if (rawAspect !== null) {
      if (typeof rawAspect !== 'string' || !/^\d{1,2}:\d{1,2}$/.test(rawAspect.trim())) {
        return subscriptionFailure('bad_request');
      }
    }
    const rawExpected = form.get('expectedCredits');
    if (rawExpected !== null && (typeof rawExpected !== 'string' || !CREDITS.test(rawExpected))) return subscriptionFailure('bad_request');
    const photos = form.get('photo');
    const rawReferences = form.getAll('references');
    if (rawReferences.length > 3) return subscriptionFailure('too_many_references');
    if (rawReferences.some(reference => !(reference instanceof File))) return subscriptionFailure('bad_reference');
    const rawEdit = form.get('editText');
    if (rawEdit !== null && typeof rawEdit !== 'string') return subscriptionFailure('bad_edit');
    const editText = typeof rawEdit === 'string' ? rawEdit : undefined;
    if ((editText?.trim() || rawReferences.length) && !await premiumEditingOperational(deps.sql, deps.environment)) return subscriptionFailure('editing_unavailable');
    const selfie = form.get('selfieId');
    const selectedFrames = parseSelectedFrames(form.get('selectedFrames'));
    const customTextInputs = parseCustomTextInputsPayload(form.get('customTextInputs'));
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
    const cast = await castFormPhotos(form);
    const forwardedSlots: Partial<Record<RenderSlot, SlotPhoto>> = {};
    for (const slot of ALL_RENDER_SLOTS) {
      if (cast.slots[slot]) forwardedSlots[slot] = cast.slots[slot];
    }
    const customAudio = await extractFormCustomAudio(form);
    const outcome = await createSubscriptionRenderJob({ sql: deps.sql, environment: deps.environment, store: await getRenderStore() }, viewer, {
      requestId: String(form.get('requestId') ?? ''), templateSlug: String(form.get('template') ?? ''),
      ownFaceConsent: true, locale: String(form.get('locale') ?? ''),
      selfieId: typeof selfie === 'string' && selfie ? selfie : undefined,
      ...(cast.petId ? { petId: cast.petId } : {}),
      ...(cast.petName ? { petName: cast.petName } : {}),
      ...(cast.petGender ? { petGender: cast.petGender } : {}),
      ...(cast.partnerConsent ? { partnerConsent: true } : {}),
      photo: photos instanceof File ? { bytes: new Uint8Array(await photos.arrayBuffer()), mime: photos.type } : null,
      editText, references: await Promise.all(rawReferences.map(async reference => ({ bytes: new Uint8Array(await (reference as File).arrayBuffer()), mime: (reference as File).type }))),
      referencesConsent: form.get('referencesConsent') === '1',
      ...(typeof rawResolution === 'string' && rawResolution.trim() ? { resolution: rawResolution.trim() } : {}),
      ...(typeof rawAspect === 'string' && rawAspect.trim() ? { aspect: rawAspect.trim() } : {}),
      ...(selectedFrames && selectedFrames.length > 0 ? { selectedFrames } : {}),
      ...(typeof rawExpected === 'string' ? { expectedCredits: Number(rawExpected) } : {}),
      ...(customTextInputs ? { customTextInputs } : {}),
      ...(directorSpec ? { directorSpec } : {}),
      ...(Object.keys(forwardedSlots).length > 0 ? { slots: forwardedSlots } : {}),
      ...(customAudio ? { customAudio } : {}),
    });
    if (!outcome.ok) return subscriptionFailure(outcome.code);
    if (outcome.held) return subscriptionJson({ ok: true, id: outcome.id, href: renderHref(outcome.id), held: true, verifyHref: identityVerifyHref(renderHref(outcome.id)) }, 201);
    after(async () => {
      try { await runLiveRenderPass(deps.sql, { jobId: outcome.id, limit: 1 }); }
      catch { /* The owned job remains queued for the authenticated polling/worker path. */ }
    });
    return subscriptionJson({ ok: true, id: outcome.id, href: renderHref(outcome.id), held: false }, 201);
  } catch (error) { logSubscriptionApiError('POST /api/creator-subscriptions/renders', error); return subscriptionFailure('unavailable'); }
}
