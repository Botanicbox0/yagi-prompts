'use client';

import { useEffect, useRef, useState } from 'react';
import { createSubmitGuard } from './submit-guard';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import { formatCount, interpolate } from '@/lib/i18n/format';
import { KRW_PER_USD } from '@/lib/twings/products';
import { SelfieUploader } from '@/components/identity/selfie-uploader';
import { SelfieSheet, type SheetChoice } from '@/components/identity/selfie-sheet';
import type { SelfieLibrary, SelfieView } from '@/lib/identity/selfie-service';
import type { PetView } from '@/lib/identity/pet-service';
import {
  DIALOGUE_LANGUAGE_LABELS,
  resolveDefaultDialogueLanguage,
  type DialogueLanguage,
} from '@/lib/recipes/dialogue-compiler';
import { PremiumEditor } from './premium-editor';
import { TemplateDirectorPanel, type DirectorImageSetSpec } from './template-director-panel';
import type { PublicRecipe } from '@/lib/recipes/public';
import type { CustomDirectorRefSlot, PersonalDirectorSpec } from '@/lib/template-director/schema';
import { locksFromPublic, type PublicTemplateLocks } from '@/lib/template-director/locks';
import { explicitStyleParts, type OwnStylePart, type PublicTemplateStyling } from '@/lib/template-director/styling';
import { orderSpecField, type StyleChoice, type StyleChoices, type TemplatePartRow, type TemplatePartsCopy } from '@/lib/template-director/parts-view';
import { TemplatePartsCard } from './template-parts-card';
import { LookMismatch } from '@/components/template-look/look-mismatch';
import type { TemplateLook } from '@/lib/template-look/look';
import { shrinkPhoto } from '@/lib/images/client-photo';
export { shrinkPhoto } from '@/lib/images/client-photo';
import type { EditScope } from '@/lib/premium-editing/contract';
import { publishViewerSelfie } from '@/lib/twings/viewer-selfie';
import { publishViewerAccess, registerViewerAccessRefresh } from '@/lib/twings/viewer-access';
import { MAKE_FOCUS } from '@/components/templates/make-sheet';
import { CastPhotoFields, castPhotoHint, castPhotosReady, EMPTY_CAST_PHOTOS, type CastPhotoState } from './cast-photos';
import type { SubscriptionPlanId } from '@/lib/creator-subscriptions/types';
import { isEditEligiblePlan, SUBSCRIPTION_PLAN_IDS } from '@/lib/creator-subscriptions/plans';
import {
  detectStorePlatform,
  isNativeStoreApp,
  type StorePlatform,
} from '@/lib/mobile/store-bridge';
import { creditsRequiredForKrw, STORE_IAP_PACKS } from '@/lib/mobile/iap/catalog';
import { Input } from '@/components/ui/input';
import {
  effectiveMaxLength,
  sanitizeCustomTextInputs,
  validateCustomTextInputField,
  type CustomTextInputValues,
  type PublicTemplateTextInputSpec,
} from '@/lib/prompts/text-inputs';

/**
 * TWINGS — the make loop, as a four-step demo (founder, 2026-08-16: "사진만 넣으면 완성도 높은
 * 영상으로 변환된다는 걸 잘 보이게"), re-homed onto the template page (docs/TEMPLATES-IA.md).
 *
 * This is a MOCKUP and says so on screen. No file leaves the browser, no payment is taken, and the
 * film that plays at the end is the template's own published example rather than a render of the
 * uploaded face. Every one of those is stated in the UI, because a demo that lets someone believe
 * their photo was processed is not a demo — it is a lie with a progress bar.
 *
 * Two shapes: the catalogue shape (several styles, pick one) and the TEMPLATE shape (one style,
 * already chosen — the page you are on IS the choice), which skips the picking step entirely.
 * When the real render pipeline lands, only the rendering step changes.
 */

export interface StudioStyle {
  id: string;
  title: string;
  price: string;
  runtime: string;
  blurb: string;
  posterSrc: string | null;
  videoSrc: string | null;
  /** Where "see more" goes from the result — the catalogue this template belongs to. */
  moreHref: string;
  /** The aspects a visitor may pick for this style, and the one it opens in (founder, 2026-09-06). */
  aspects: Array<{ id: string; label: string }>;
  defaultAspect: string;
  /**
   * The resolutions this template sells, each with its server-set price (lib/twings/resolution.ts).
   * The first is the default (720p). Absent or one entry = no choice to make, nothing is shown.
   * The price here is display only — the server prices the order from the row, not from this.
   */
  resolutions?: Array<{ id: string; price: string }>;
  /** Optional multi-shot image set specification (e.g., 5-shot series) so the user can pick 1..N frames. */
  imageSetSpec?: DirectorImageSetSpec | null;
  /**
   * docs/CAST-CATEGORIES.md §3 — what this template asks for. Absent = the classic one-selfie template.
   * `selfie: false` is a pet-only template: no selfie panel at all, the pet photo is the one photo.
   */
  castInputs?: { selfie: boolean; pet: boolean; partner: boolean };
  /** Optional customer text inputs (0236), e.g. custom English name shown in the video. */
  textInputs?: readonly PublicTemplateTextInputSpec[];
}

/** A video template's style: it has an example film or a length (an image style has neither). */
export function isVideoStyle(style: Pick<StudioStyle, 'videoSrc' | 'runtime'>): boolean {
  return Boolean(style.videoSrc) || Number(style.runtime) > 0;
}

export interface StudioLabels {
  stepPhoto: string;
  stepStyle: string;
  stepPay: string;
  stepResult: string;
  dropZone: string;
  dropHint: string;
  changePhoto: string;
  chooseStyle: string;
  payCta: string;
  payNote: string;
  /** The template page before payment is wired: no mock, a promise with a date attached (founder, 2026-09-11). */
  closedTitle: string;
  closedBody: string;
  closedCta: string;
  closedDone: string;
  /**
   * The shop is open but nobody is signed in: offer the sale, not a waitlist — three example photos,
   * one line and one button (PLATFORM-2.0 §15.3-1; no drop zone before sign-in).
   */
  signedOutBody?: string;
  signedOutCta?: string;
  photoExamples?: { front: string; bright: string; solo: string };
  /** Said (to screen readers) while the access call has not answered; the skeleton shows the rest. */
  pending: string;
  /** The template page's one CTA and its closed twin, used by the phone's sticky bar. */
  makeCta?: string;
  makeCtaClosed?: string;
  /** The aspect folds to the template's default; this opens the rest. */
  otherAspect?: string;
  runtimeLabel: string;
  needPhoto: string;
  noStyles: string;
  moreTemplates: string;
  aspectLabel: string;
  resolutionLabel?: string;
  resolutionDefault?: string;
  resolutionNote?: string;
  /**
   * The words of the store binary's own credit sheet (single orders inside the app). Shown only while single
   * purchases are on sale; without these words the sheet is not rendered at all.
   */
  nativeCredits?: { badge: string; needed: string; body: string };
  /** Optional retry button label when `/api/renders/access` fails. */
  accessRetry?: string;
  /** Dictionary strings for per-template custom text inputs (0236). */
  textInputs?: {
    latinHint: string;
    shortHint: string;
    needRequired: string;
    invalidLatin: string;
    tooLong: string;
    unsafe: string;
  };
}

/**
 * The live make loop (docs/TEMPLATES-IA.md §8). When the server says this viewer may render for
 * real (`accessEndpoint` → `{ live: true }`), the pay step posts the photo to `endpoint` and the
 * browser moves to the result page. Otherwise the studio is CLOSED: it says payment opens soon and
 * offers one thing — an email the day it does (`interestEndpoint`). There is no demo any more
 * (founder, 2026-09-11): a mock progress bar on a paid product reads as a product that does not work.
 */
export interface StudioLive {
  endpoint: string;
  accessEndpoint: string;
  /** `POST` — records "tell me when it opens" for the signed-in viewer. */
  interestEndpoint: string;
  template: string;
  locale: string;
  /** Where a `sign_in_required` answer sends the reader (back to this template afterwards). */
  signinHref: string;
  /** Where an `identity_required` answer sends them: the one-time face check (docs §8.2). */
  identityHref: string;
  /** The one photo, uploaded inline and reused by every order (docs/IDENTITY-SELFIE.md). */
  selfie?: Dictionary['selfie'];
  /** docs/CAST-CATEGORIES.md §3 — the pet and partner photo fields' words. */
  cast?: Dictionary['cast']['photo'];
  subscription?: { copy: Dictionary['creatorSubscription']; editorCopy: Dictionary['premiumEditor'] };
  /**
   * docs/PERSONAL-STUDIO.md §3.1 — the edit sheet card's words, handed in only when `TWINGS_PERSONAL_EDIT_SHEET`
   * is on. Present, the director panel shows the sheet card and the order carries the sheet; absent, chips as before.
   */
  editSheet?: Dictionary['editSheet'];
  /**
   * docs/PERSONAL-STUDIO.md §3.3 (C2) — the template's locked parts (the catalogue card's public projection) and the
   * words that name them, handed in only when the template has a `Template locks:` block, with the flag on or off.
   */
  locks?: PublicTemplateLocks;
  lockCopy?: Dictionary['editSheet'];
  /**
   * docs/PERSONAL-STUDIO.md §3.4.9 (S2) — the template's styling (the catalogue card's public projection), handed in
   * only when the template declares one.
   */
  styling?: PublicTemplateStyling;
  /**
   * §3.4.4 · §3.4.9 (S2) — the parts the template declares (locks and styling), one row per part with the admin's
   * descriptions, and the words; handed in only when it declares any. Shown above the pay button, where the buyer picks
   * the template's or their own hair and makeup on a styled template.
   */
  parts?: { rows: TemplatePartRow[]; all: boolean; copy: TemplatePartsCopy };
  /**
   * docs/PERSONAL-STUDIO.md §3.4.10 — a template written for one style, and the line shown above the button when the
   * viewer picked the other one. Handed in only with `TWINGS_TEMPLATE_LOOK=on`; never blocks the button.
   */
  templateLook?: { look: TemplateLook; note: string };
  /**
   * Founder 2026-11-25 — the template's text leaves no room for edits (`PromptCard.editsClosed`): this one line stands
   * where the director panel would be, and the parts card offers no own-style choice. Absent = exactly as before.
   */
  editsClosed?: string;
  /**
   * Founder 2026-11-25 — the template's room for edits and what each "내 사진 그대로" switch adds (numbers only, from
   * `PromptCard.editRoom`): a switch that would not fit is disabled with the parts card's `tooLong` line.
   */
  editRoom?: { headroom: number; own: Partial<Record<OwnStylePart, number>> };
  labels: {
    badge: string;
    /** Operators render for real without a charge (founder, 2026-09-10). */
    operatorBadge: string;
    freeCta: string;
    submitting: string;
    identityNotice: string;
    identityPending: string;
    identityCta: string;
    errors: Record<string, string>;
  };
}

type Phase = 'photo' | 'style' | 'pay';

/** A monthly request never carries a raw prompt or client-selected output format. */
export function buildSubscriptionRenderForm(input: {
  requestId: string; template: string; locale: string; selfieId?: string | null; photo?: Blob | null;
  editText: string; references: Blob[]; referencesConsent: boolean;
  /** The resolution the member chose; left out, the server renders the template default (720p). */
  resolution?: string | null;
  /** Optional validated aspect ratio; left out to keep the template default. */
  aspect?: string | null;
  /** Optional 0-based frame indices for partial multi-shot image-set generation. */
  selectedFrames?: readonly number[] | null;
  /** The credits this screen showed for the make. The server refuses (`price_changed`) when its own quote differs. */
  expectedCredits?: number | null;
  /** Optional sanitized per-template custom text input values (0236). */
  customTextInputs?: CustomTextInputValues | null;
  /** Optional serialized PersonalDirectorSpec for Recipe v2 subscriber customization. */
  directorSpec?: string | null;
  /** Optional Recipe v2 slot file overrides (outfit, prop, scene). */
  slotFiles?: Partial<Record<CustomDirectorRefSlot, Blob>>;
  /** Optional custom audio reference file (`slot_audio_ref`). */
  customAudioFile?: Blob | null;
  /** Optional saved pet profile id (0249) + Recipe v3 language/wardrobe choices. */
  petId?: string | null;
  recipeLanguage?: DialogueLanguage | null;
  recipeWardrobe?: string | null;
}) {
  const form = new FormData();
  form.set('requestId', input.requestId);
  form.set('template', input.template);
  if (typeof input.expectedCredits === 'number' && Number.isSafeInteger(input.expectedCredits) && input.expectedCredits > 0) {
    form.set('expectedCredits', String(input.expectedCredits));
  }
  if (input.resolution) form.set('resolution', input.resolution);
  if (input.aspect) form.set('aspect', input.aspect);
  if (input.selectedFrames && input.selectedFrames.length > 0) {
    form.set('selectedFrames', JSON.stringify(input.selectedFrames));
  }
  if (input.customTextInputs && Object.keys(input.customTextInputs).length > 0) {
    form.set('customTextInputs', JSON.stringify(input.customTextInputs));
  }
  if (input.directorSpec) {
    form.set('directorSpec', input.directorSpec);
  }
  if (input.slotFiles) {
    for (const slot of ['look_ref', 'prop_ref', 'scene_ref'] as const) {
      const file = input.slotFiles[slot];
      if (file) {
        form.set(`slot_${slot}`, file, `${slot}.${file.type === 'image/png' ? 'png' : 'jpg'}`);
      }
    }
  }
  if (input.customAudioFile) {
    const audioName = input.customAudioFile instanceof File ? input.customAudioFile.name : 'custom-audio.mp3';
    form.set('slot_audio_ref', input.customAudioFile, audioName);
  }
  if (input.petId) form.set('petId', input.petId);
  if (input.recipeLanguage) form.set('recipeLanguage', input.recipeLanguage);
  if (input.recipeWardrobe) form.set('recipeWardrobe', input.recipeWardrobe);
  form.set('locale', input.locale);
  form.set('ownFaceConsent', '1');
  if (input.selfieId) form.set('selfieId', input.selfieId);
  else if (input.photo) form.set('photo', input.photo, input.photo.type === 'image/png' ? 'photo.png' : 'photo.jpg');
  if (input.editText.trim()) form.set('editText', input.editText.trim());
  if (input.references.length && input.referencesConsent) {
    form.set('referencesConsent', '1');
    input.references.forEach((reference, index) => form.append('references', reference, `reference-${index + 1}.${reference.type === 'image/png' ? 'png' : 'jpg'}`));
  }
  return form;
}

export interface PublicPremiumEditBudget { limit: number; attempted: number; remaining: number }

/** Display only the period budget returned by the server; absent or inconsistent values stay unknown. */
export function parsePremiumEditBudget(value: unknown): PublicPremiumEditBudget | null {
  if (!value || typeof value !== 'object') return null;
  const input = value as Record<string, unknown>;
  if (typeof input.limit !== 'number' || !Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 1000 ||
    typeof input.attempted !== 'number' || !Number.isSafeInteger(input.attempted) || input.attempted < 0 ||
    typeof input.remaining !== 'number' || !Number.isSafeInteger(input.remaining) || input.remaining !== Math.max(0, input.limit - input.attempted)) return null;
  return { limit: input.limit, attempted: input.attempted, remaining: input.remaining };
}

export function PremiumEditBudgetNotice({ budget, limitReached = false, locale, copy }: {
  budget: PublicPremiumEditBudget | null; limitReached?: boolean; locale: string; copy: Dictionary['creatorSubscription'];
}) {
  const exhausted = limitReached || budget?.remaining === 0;
  const displayedBudget = budget && (!limitReached || budget.remaining === 0) ? budget : null;
  return <div data-premium-edit-budget={exhausted ? 'exhausted' : budget ? 'available' : 'unknown'} className="mt-5 space-y-2 rounded-xl border border-hairline p-4">
    {displayedBudget && <p data-premium-edit-remaining className="text-sm font-medium">{interpolate(copy.premiumEditRemaining, { remaining: formatCount(displayedBudget.remaining, locale), limit: formatCount(displayedBudget.limit, locale) })}</p>}
    {exhausted ? <p className="text-sm leading-relaxed">{copy.premiumEditLimitReached}</p> : !budget && <p className="text-sm leading-relaxed">{copy.premiumEditBudgetUnavailable}</p>}
    <p className="text-xs leading-relaxed opacity-65">{copy.premiumEditCountNotice}</p>
  </div>;
}

/** Selecting a payment mode changes this screen only. Payment starts at the separate pay button. */
export function SubscriptionPaymentChoice({ available, selected, price, copy, onSelect, disabled = false }: {
  available: boolean; selected: boolean; price: string; copy: Dictionary['creatorSubscription'];
  onSelect: (mode: 'monthly' | 'single') => void; disabled?: boolean;
}) {
  if (!available && !selected) return null;
  return <div data-subscription-payment-choice={selected ? 'single' : 'monthly'} className="mt-5 rounded-xl border border-hairline p-4">
    <p className="text-sm font-medium">{selected ? interpolate(copy.singlePaymentSelected, { price }) : interpolate(copy.singlePaymentBody, { price })}</p>
    <p className="mt-2 text-xs leading-relaxed opacity-70">{copy.singlePaymentOriginal}</p>
    <button data-subscription-payment-switch type="button" disabled={disabled} aria-pressed={selected} onClick={() => onSelect(selected ? 'monthly' : 'single')} className="mt-3 min-h-11 text-sm underline underline-offset-4 disabled:opacity-40">{selected ? copy.backToMonthly : copy.singlePaymentCta}</button>
  </div>;
}

/**
 * 720p or 1080p, each button naming its own price (docs/CREATOR-RESOLUTION.md). Nothing renders
 * with fewer than two options: a template without a 1080p price shows no choice at all.
 */
export function ResolutionPicker({
  options,
  selected,
  onSelect,
  labels,
}: {
  options: ReadonlyArray<{ id: string; price: string }>;
  selected: string | null;
  onSelect: (id: string) => void;
  labels: Pick<StudioLabels, 'resolutionLabel' | 'resolutionDefault' | 'resolutionNote'>;
}) {
  if (options.length < 2) return null;
  const current = selected ?? (options.some((o) => o.id === '720p') ? '720p' : options[0]!.id);
  const has720p = options.some((o) => o.id === '720p');
  return (
    <fieldset data-resolution-picker className="mt-5">
      <legend className="text-sm text-black/65">{labels.resolutionLabel}</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {options.map((option, index) => (
          <button
            key={option.id}
            type="button"
            data-resolution-option={option.id}
            aria-pressed={option.id === current}
            onClick={() => onSelect(option.id)}
            className={[
              'flex min-h-11 items-center gap-2 rounded-full border px-3.5 font-label text-[0.72rem] tracking-[0.12em] uppercase transition-colors',
              option.id === current ? 'border-[#09090B] bg-[#09090B] text-white' : 'border-hairline text-[#52525B] hover:border-[#09090B] hover:text-[#09090B]',
            ].join(' ')}
          >
            <span>{(has720p ? option.id === '720p' : index === 0) && labels.resolutionDefault ? `${option.id} · ${labels.resolutionDefault}` : option.id}</span>
            <span className="font-mono normal-case tracking-normal tabular-nums">{option.price}</span>
          </button>
        ))}
      </div>
      {labels.resolutionNote && <p className="mt-2 text-sm text-black/65">{labels.resolutionNote}</p>}
    </fieldset>
  );
}

/** What the access call settles; a test seam can hand it in so the server markup shows that state. */
export interface StudioAccessSnapshot {
  open: boolean;
  live: boolean;
  signedIn: boolean;
  /** Present only while the Sunra face switch is on (docs/PERSONAL-STUDIO.md §6.1); see /api/renders/access. */
  adultConfirmed?: boolean;
  /** `singlePurchaseOpen` of the access answer: single orders are on sale (the store binary's credit sheet follows it). */
  singlePurchaseOpen?: boolean;
  /** The access answer's verdict that this member's plan cannot make this template (an image-only plan, a film). */
  subscriptionVideoBlocked?: boolean;
  /** The access answer's verdict that monthly subscriptions are open on this site (used by test seam). */
  subscriptionOpen?: boolean;
  /** Whether the template can run on a monthly subscription (used by test seam). */
  subscriptionEligible?: boolean;
  /** The credits quoted for the make (used by test seam). */
  subscriptionCreditsRequired?: number | null;
  /** The member's plan as the access answer gives it: which plan, and who takes the payment. */
  subscription?: StudioSubscription | null;
}
export interface StudioSubscription {
  id?: string; periodStart?: string | null; hasAccess: boolean; planId: SubscriptionPlanId | null; monthlyCredits?: number; remainingCredits?: number;
  allowsVideo?: boolean; remainingPercent: number; status: string; provider?: 'toss' | 'apple';
}

export function TwingsStudio({
  styles,
  labels,
  initialStyleId,
  live,
  shopOpenHint = false,
  initialAccess,
  stickyBar = true,
  storePlatform,
}: {
  styles: StudioStyle[];
  labels: StudioLabels;
  /** Pre-chosen style (the template page); with exactly one style the picking step disappears. */
  initialStyleId?: string;
  /** The live make loop; absent (tests, the catalogue shape) the studio is closed. */
  live?: StudioLive;
  /**
   * `storefrontOpen()` from the server: only what the sticky bar says before the access call answers
   * ("내 사진으로 만들기" or "열리면 알림 받기"). Never opens anything by itself.
   */
  shopOpenHint?: boolean;
  initialAccess?: StudioAccessSnapshot;
  /** The phone's own sticky make bar. Off where the studio sits in a sheet with its own launcher. */
  stickyBar?: boolean;
  /** Native app store wrapper detection override (defaults to client UA detection). */
  storePlatform?: StorePlatform;
}) {
  const single = styles.length === 1;
  // docs/PLATFORM-2.0.md §3.1: the static page used to paint "closed" and flip once the access call
  // answered. Until it answers (or fails — closed is still the fallback), a neutral skeleton.
  const [accessKnown, setAccessKnown] = useState(initialAccess !== undefined || !live);
  const [accessError, setAccessError] = useState(false);
  const [phase, setPhase] = useState<Phase>('photo');
  // The saved photos are the photo (founder, 2026-10-22): `selfie` is the one the sheet offers (the
  // default), `chosenSelfie` the face this order uses once the person answers "이 얼굴로 만들까요?".
  const [selfie, setSelfie] = useState<SelfieView | null>(null);
  const [chosenSelfie, setChosenSelfie] = useState<SelfieView | null>(null);
  const [disclosedRecipe, setDisclosedRecipe] = useState<PublicRecipe | null>(null);
  const [directorDraft, setDirectorDraft] = useState<{
    directorSpec: PersonalDirectorSpec | null;
    slotFiles: Partial<Record<CustomDirectorRefSlot, File>>;
    customAudioFile?: File | null;
    estimatedSeconds?: number | null;
    estimatedCredits?: number | null;
  }>({ directorSpec: null, slotFiles: {}, customAudioFile: null, estimatedSeconds: null, estimatedCredits: null });
  const [mobileCreditAlertOpen, setMobileCreditAlertOpen] = useState(false);
  const [selfieJustSaved, setSelfieJustSaved] = useState(false);
  const [selfieEditing, setSelfieEditing] = useState(false);
  // A saved photo whose file could not be opened: never ordered with; a new photo replaces it.
  const [unreadableSelfieId, setUnreadableSelfieId] = useState<string | null>(null);
  const photo = chosenSelfie?.imageUrl ?? null;
  const [liveMode, setLiveMode] = useState(initialAccess?.live ?? false);
  const [charge, setCharge] = useState(true);
  const [signedIn, setSignedIn] = useState(initialAccess?.signedIn ?? false);
  // The shop's own state, separate from this viewer's: see /api/renders/access.
  const [shopOpen, setShopOpen] = useState(initialAccess?.open ?? false);
  const [aspectOpen, setAspectOpen] = useState(false);
  const [interest, setInterest] = useState(false);
  const [interestBusy, setInterestBusy] = useState(false);
  const [identityRequired, setIdentityRequired] = useState(false);
  const [identity, setIdentity] = useState('not_needed');
  const [submitting, setSubmitting] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [styleId, setStyleId] = useState<string>(initialStyleId ?? styles[0]?.id ?? '');
  const [aspect, setAspect] = useState<string>(styles.find((item) => item.id === (initialStyleId ?? styles[0]?.id))?.defaultAspect ?? styles[0]?.defaultAspect ?? '');
  const [resolution, setResolution] = useState<string>(styles.find((item) => item.id === (initialStyleId ?? styles[0]?.id))?.resolutions?.[0]?.id ?? '');
  const [subscription, setSubscription] = useState<StudioSubscription | null>(initialAccess?.subscription ?? null);
  const [singlePurchaseAvailable, setSinglePurchaseAvailable] = useState(initialAccess?.singlePurchaseOpen ?? false);
  const [subscriptionOpen, setSubscriptionOpen] = useState(initialAccess?.subscriptionOpen ?? false);
  const [subscriptionVideoBlocked, setSubscriptionVideoBlocked] = useState(initialAccess?.subscriptionVideoBlocked ?? false);
  // The server's word on whether this make runs a film step (a recipe's intermediate film counts); null = not answered.
  const [subscriptionRequiresVideo, setSubscriptionRequiresVideo] = useState<boolean | null>(null);
  // The frame selection the access call's credits were quoted for ('' = the whole set).
  const [quotedFramesKey, setQuotedFramesKey] = useState('');
  const refreshAccess = useRef<(() => Promise<void>) | null>(null);
  const [subscriptionCreditsRequired, setSubscriptionCreditsRequired] = useState<number | null>(initialAccess?.subscriptionCreditsRequired ?? null);
  const [subscriptionCreditsByResolution, setSubscriptionCreditsByResolution] = useState<Record<string, number> | null>(null);
  const [subscriptionEligible, setSubscriptionEligible] = useState(initialAccess?.subscriptionEligible ?? false);
  const [editing, setEditing] = useState(false);
  const [editFields, setEditFields] = useState<EditScope[]>([]);
  const [subscriptionUsePercent, setSubscriptionUsePercent] = useState<number | null>(null);
  const [subscriptionUseByResolution, setSubscriptionUseByResolution] = useState<Record<string, number> | null>(null);
  const [premiumEditBudget, setPremiumEditBudget] = useState<PublicPremiumEditBudget | null>(null);
  const [editRequestLimitReached, setEditRequestLimitReached] = useState(false);
  const [ownFaceConsent, setOwnFaceConsent] = useState(false);
  const [edit, setEdit] = useState({ editText: '', references: [] as File[], referencesConsent: false });
  const [paymentMode, setPaymentMode] = useState<'monthly' | 'single'>('monthly');
  const [usageExhausted, setUsageExhausted] = useState(false);
  const [selectedFrames, setSelectedFrames] = useState<number[] | null>(null);
  const [selectiveCreditsOverride, setSelectiveCreditsOverride] = useState<number | null>(null);
  // §3.4.9 (S2): the buyer's hair and makeup choice on a styled template ("템플릿 스타일" by default), and the make card's
  // "add an outfit photo" request to the edit panel.
  const [styleChoices, setStyleChoices] = useState<StyleChoices>({});
  const [outfitPhotoRequest, setOutfitPhotoRequest] = useState(0);
  const [selectivePriceOverride, setSelectivePriceOverride] = useState<string | null>(null);
  const [effectiveStorePlatform, setEffectiveStorePlatform] = useState<StorePlatform>(
    storePlatform ?? 'web',
  );
  useEffect(() => {
    if (storePlatform !== undefined) {
      setEffectiveStorePlatform(storePlatform);
      return;
    }
    if (typeof navigator !== 'undefined') {
      setEffectiveStorePlatform(detectStorePlatform({ userAgent: navigator.userAgent }));
    }
  }, [storePlatform]);
  const nativeStoreActive = isNativeStoreApp(effectiveStorePlatform);
  // The Android app sells nothing yet, so it gets one plain sentence and no way to a plan. The iOS app sells the
  // monthly plans itself: the same addresses the web uses open its in-app paywall there, never a card checkout.
  const storeNoSale = effectiveStorePlatform === 'android-store';
  const payRef = useRef<HTMLButtonElement>(null);
  const selfiePanelRef = useRef<HTMLDivElement>(null);
  const studioRef = useRef<HTMLElement>(null);
  const submitGuard = useRef(createSubmitGuard());
  const subscriptionRequestId = useRef<string | null>(null);
  const selfieEditingRef = useRef(false);
  const previousSelfieId = useRef<string | null>(null);
  // Bumped only when the access call reports a selfie this screen did not save itself (another tab).
  const [selfieEpoch, setSelfieEpoch] = useState(0);

  const chosen = styles.find((item) => item.id === styleId) ?? styles[0] ?? null;
  // docs/CAST-CATEGORIES.md §3: the selfie, the pet, the partner — whichever this template takes.
  const needs = chosen?.castInputs ?? { selfie: true, pet: false, partner: false };
  const needsCast = needs.pet || needs.partner;
  const [castPhotos, setCastPhotos] = useState<CastPhotoState>(EMPTY_CAST_PHOTOS);
  const [savedPets, setSavedPets] = useState<PetView[]>([]);
  const [recipeLanguage, setRecipeLanguage] = useState<DialogueLanguage | null>(null);
  const [recipeWardrobeId, setRecipeWardrobeId] = useState<string | null>(null);
  const textInputSpecs = chosen?.textInputs ?? [];
  const [customTextValues, setCustomTextValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const spec of styles.find((item) => item.id === (initialStyleId ?? styles[0]?.id))?.textInputs ?? []) {
      if (spec.defaultValue !== undefined) initial[spec.key] = spec.defaultValue;
      else if (spec.options?.length && spec.required) initial[spec.key] = spec.options[0]!.value;
    }
    return initial;
  });
  useEffect(() => {
    if (!textInputSpecs.length) return;
    setCustomTextValues((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const spec of textInputSpecs) {
        if (next[spec.key] !== undefined) continue;
        const fallback = spec.defaultValue ?? (spec.options?.length && spec.required ? spec.options[0]!.value : undefined);
        if (fallback !== undefined) {
          next[spec.key] = fallback;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [styleId, textInputSpecs]);
  const [touchedTextKeys, setTouchedTextKeys] = useState<Record<string, boolean>>({});
  const textInputCheck = sanitizeCustomTextInputs(textInputSpecs, customTextValues);
  const textInputsReady = textInputSpecs.length === 0 || textInputCheck.ok;
  // docs/PERSONAL-STUDIO.md §6.1: null = the access call carries no age field (switch off), so nothing is asked.
  const [adultConfirmed, setAdultConfirmed] = useState<boolean | null>(initialAccess?.adultConfirmed ?? null);
  const askAdult = needs.partner && adultConfirmed === false;
  const castReady = castPhotosReady(needs, castPhotos, askAdult);
  const selfieReady = !needs.selfie || chosenSelfie !== null;
  // The price the button names: the chosen resolution's, else a selective frame override, else the style's base price.
  const chosenResolution = chosen?.resolutions?.find((option) => option.id === resolution) ?? chosen?.resolutions?.[0] ?? null;
  const chosenPrice = selectivePriceOverride ?? chosenResolution?.price ?? chosen?.price ?? '';
  // A pet or couple template is a recipe template: no monthly edit path takes it (lib/renders/service.ts).
  const subscriptionAvailable = Boolean(live?.subscription && subscription?.hasAccess && subscriptionEligible && !subscriptionVideoBlocked) && needs.selfie && !needsCast;
  const monthly = subscriptionAvailable && paymentMode === 'monthly';
  const subscriptionCopy = live?.subscription?.copy;
  const subscriptionPlanId = subscription?.planId ?? null;
  const editorAvailable = monthly && subscriptionPlanId !== null && isEditEligiblePlan(subscriptionPlanId) && editing && editFields.length > 0;
  const editBudgetExhausted = editRequestLimitReached || premiumEditBudget?.remaining === 0;
  const editorOpen = editorAvailable && premiumEditBudget !== null && premiumEditBudget.remaining > 0 && !editRequestLimitReached;
  // A member picks the resolution too (`480p` Draft, `720p` Standard, `1080p` HD), falling back to legacy percentages.
  const creditEntries = Object.entries(subscriptionCreditsByResolution ?? {})
    .filter(([, credits]) => typeof credits === 'number' && Number.isFinite(credits) && credits > 0);
  const monthlyResolutions = creditEntries.length > 0
    ? creditEntries.map(([id, credits]) => ({
        id,
        price: `${credits.toLocaleString('en-US')} ${live?.locale === 'en' ? 'cr' : '크레딧'}`,
      }))
    : Object.entries(subscriptionUseByResolution ?? {})
        .filter(([, percent]) => typeof percent === 'number' && Number.isFinite(percent))
        .map(([id, percent]) => ({ id, price: `${Math.round(percent * 10) / 10}%` }));
  const monthlyResolution =
    monthlyResolutions.find((option) => option.id === resolution) ??
    monthlyResolutions.find((option) => option.id === '720p') ??
    monthlyResolutions[0] ??
    null;
  const monthlyUsePercent = monthlyResolution ? subscriptionUseByResolution?.[monthlyResolution.id] ?? subscriptionUsePercent : subscriptionUsePercent;
  const creditCostFromRes = monthlyResolution && subscriptionCreditsByResolution
    ? subscriptionCreditsByResolution[monthlyResolution.id] ?? null
    : null;
  // A partial frame selection is quoted by the server (the access call carries the selection). Until that answer
  // arrives, the panel's own estimate stands in; once it has, only the server's number is shown and sent.
  const framesKey = selectedFrames && selectedFrames.length > 0 ? selectedFrames.join(',') : '';
  const activeCredits = quotedFramesKey === framesKey
    ? creditCostFromRes ?? subscriptionCreditsRequired
    : selectiveCreditsOverride ?? creditCostFromRes ?? subscriptionCreditsRequired;
  const insufficientUsage =
    typeof subscription?.remainingCredits === 'number' && typeof activeCredits === 'number'
      ? subscription.remainingCredits < activeCredits
      : monthlyUsePercent !== null && (subscription?.remainingPercent ?? 0) < monthlyUsePercent;
  // §3.4.9 (S2): what the customer's edits change explicitly wins over the choice (the server rule, `ownChoiceFor`).
  const partRowsLive = live?.parts?.rows ?? [];
  // Founder 2026-11-25 — a "내 사진 그대로" switch that, with the switches already made, would not fit the clip.
  const editRoom = live?.editRoom;
  const mineBlocked: OwnStylePart[] = editRoom
    ? (['hair', 'makeup'] as const).filter((part) => {
        const cost = editRoom.own[part];
        if (cost === undefined) return false;
        const others = (['hair', 'makeup'] as const).filter((other) => other !== part && styleChoices[other] === 'mine');
        return cost + others.reduce((sum, other) => sum + (editRoom.own[other] ?? 0), 0) > editRoom.headroom;
      })
    : [];
  const overriddenParts = live?.parts
    ? explicitStyleParts(directorDraft.directorSpec, { sheet: live.editSheet ? directorDraft.directorSpec?.sheet ?? null : null })
    : [];

  useEffect(() => {
    const nextStyle = styles.find(item => item.id === initialStyleId) ?? styles[0];
    setStyleId(nextStyle?.id ?? '');
    setAspect(nextStyle?.defaultAspect ?? '');
    setResolution(nextStyle?.resolutions?.[0]?.id ?? '');
    setPaymentMode('monthly');
    setUsageExhausted(false);
    setEditRequestLimitReached(false);
    setOwnFaceConsent(false);
    setEdit({ editText: '', references: [], referencesConsent: false });
    subscriptionRequestId.current = null;
  }, [live?.template, initialStyleId, subscription?.id, subscription?.periodStart, subscription?.planId, subscription?.hasAccess, subscriptionEligible]);

  // Static page, per-viewer answer: ask once whether this reader renders for real, whether a
  // payment is taken, and whether this template needs their verified face first.
  const accessUrl = live
    ? `${live.accessEndpoint}?template=${encodeURIComponent(live.template)}&locale=${encodeURIComponent(live.locale)}${framesKey ? `&selectedFrames=${encodeURIComponent(framesKey)}` : ''}`
    : null;
  useEffect(() => {
    if (accessUrl === null) return;
    let cancelled = false;
    let latest = 0;
    const refresh = () => {
      const request = ++latest;
      setAccessError(false);
      return fetch(accessUrl, { cache: 'no-store', credentials: 'same-origin' })
      .then((response) => {
        if (!response.ok) throw new Error('access');
        return response.json();
      })
      .then((json: { open?: boolean; singlePurchaseOpen?: boolean; subscriptionOpen?: boolean; live?: boolean; charge?: boolean; identityRequired?: boolean; identity?: string; signedIn?: boolean; interest?: boolean; selfie?: SelfieView | null; pet?: PetView | null; pets?: PetView[]; subscription?: typeof subscription; subscriptionEligible?: boolean; subscriptionVideoBlocked?: boolean; subscriptionRequiresVideo?: boolean; subscriptionCreditsRequired?: number | null; subscriptionCreditsByResolution?: Record<string, number> | null; editing?: boolean; subscriptionUsePercent?: number | null; subscriptionUseByResolution?: Record<string, number> | null; editFields?: string[]; premiumEditBudget?: unknown; recipe?: PublicRecipe | null; adultConfirmed?: boolean }) => {
        if (cancelled || request !== latest) return;
        setAccessError(false);
        setAccessKnown(true);
        setAdultConfirmed(typeof json.adultConfirmed === 'boolean' ? json.adultConfirmed : null);
        if (Array.isArray(json.pets)) {
          setSavedPets(json.pets);
          const defaultPet = json.pets.find((p) => p.isDefault) ?? json.pets[0] ?? null;
          if (defaultPet) {
            setCastPhotos((prev) =>
              prev.petId || prev.pet
                ? prev
                : { ...prev, petId: defaultPet.id, petName: defaultPet.name, petGender: defaultPet.gender },
            );
          }
        }
        const selectable = json.recipe?.selectableOptions;
        if (selectable?.language?.choices?.length) {
          setRecipeLanguage((prev) =>
            prev && selectable.language!.choices.includes(prev)
              ? prev
              : resolveDefaultDialogueLanguage({
                  locale: live?.locale,
                  choices: selectable.language!.choices,
                  fallback: selectable.language!.defaultLanguage ?? null,
                }),
          );
        }
        if (selectable?.wardrobe?.choices?.length) {
          setRecipeWardrobeId((prev) =>
            prev && selectable.wardrobe!.choices.some((c) => c.id === prev)
              ? prev
              : (selectable.wardrobe!.defaultId ?? selectable.wardrobe!.choices[0]?.id ?? null),
          );
        }
        setLiveMode(json.live === true);
        setShopOpen(json.open === true);
        setSinglePurchaseAvailable(json.singlePurchaseOpen === true);
        setSubscriptionOpen(json.subscriptionOpen === true);
        setSubscriptionVideoBlocked(json.subscriptionVideoBlocked === true);
        setSubscriptionRequiresVideo(typeof json.subscriptionRequiresVideo === 'boolean' ? json.subscriptionRequiresVideo : null);
        setQuotedFramesKey(framesKey);
        setSubscriptionCreditsRequired(typeof json.subscriptionCreditsRequired === 'number' && Number.isFinite(json.subscriptionCreditsRequired) ? json.subscriptionCreditsRequired : null);
        setSubscriptionCreditsByResolution(json.subscriptionCreditsByResolution && typeof json.subscriptionCreditsByResolution === 'object' ? json.subscriptionCreditsByResolution : null);
        setCharge(json.charge !== false);
        setIdentityRequired(json.identityRequired === true);
        setIdentity(typeof json.identity === 'string' ? json.identity : 'not_needed');
        setSignedIn(json.signedIn === true);
        setDisclosedRecipe(json.recipe ?? null);
        // The template page's "my selfie → these results" strip shows the reader's own photo.
        publishViewerSelfie(json.signedIn === true ? (json.selfie?.imageUrl ?? null) : null);
        // …and its make launcher, outside the sheet, says credits or "subscribe" from this.
        publishViewerAccess({ signedIn: json.signedIn === true, live: json.live === true, error: false });
        // While the person is choosing a photo, a refresh must not yank the panel out from under them.
        // A different default (changed in another tab) asks the question again.
        const nextSelfie = json.selfie ?? null;
        if (!selfieEditingRef.current && (nextSelfie?.id ?? null) !== previousSelfieId.current) {
          previousSelfieId.current = nextSelfie?.id ?? null;
          subscriptionRequestId.current = null;
          setOwnFaceConsent(false);
          setSelfie(nextSelfie);
          setChosenSelfie(null);
          setSelfieJustSaved(false);
          setUnreadableSelfieId(null);
          setSelfieEpoch(epoch => epoch + 1);
          setPhase('photo');
        }
        setInterest(json.interest === true);
        setSubscription(json.subscription ?? null);
        setSubscriptionEligible(json.subscriptionEligible === true);
        setEditing(json.editing === true);
        setSubscriptionUsePercent(typeof json.subscriptionUsePercent === 'number' && Number.isFinite(json.subscriptionUsePercent) ? json.subscriptionUsePercent : null);
        setSubscriptionUseByResolution(json.subscriptionUseByResolution && typeof json.subscriptionUseByResolution === 'object' ? json.subscriptionUseByResolution : null);
        setEditFields((json.editFields ?? []).filter((field): field is EditScope => ['wardrobe_color', 'prop_color', 'background_palette', 'lighting_mood'].includes(field)));
        const editBudget = parsePremiumEditBudget(json.premiumEditBudget);
        setPremiumEditBudget(editBudget);
        if (editBudget) setEditRequestLimitReached(editBudget.remaining === 0);
      })
      .catch(() => {
        if (cancelled || request !== latest) return;
        setAccessError(true);
        setAccessKnown(true);
        publishViewerAccess({ signedIn: false, live: false, error: true });
      });
    };
    const onFocus = () => { void refresh(); };
    refreshAccess.current = refresh;
    registerViewerAccessRefresh(() => { void refresh(); });
    void refresh();
    window.addEventListener('focus', onFocus);
    window.addEventListener('pageshow', onFocus);
    return () => {
      cancelled = true;
      refreshAccess.current = null;
      registerViewerAccessRefresh(null);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pageshow', onFocus);
    };
    // `framesKey` is part of `accessUrl`: a new selection is a new URL and a new call.
  }, [accessUrl, single, framesKey]);

  const identityBlocked = liveMode && identityRequired && identity !== 'active';

  // The face for this order is settled (answered, picked, or just uploaded) and the pay button is
  // next: on a phone it sits below the photo, so bring it into view and hand it the focus.
  const settleSelfie = (face: SelfieView, offered: SelfieView | null, justSaved: boolean) => {
    selfieEditingRef.current = false;
    setSelfieEditing(false);
    if (face.id !== chosenSelfie?.id) { subscriptionRequestId.current = null; setOwnFaceConsent(false); }
    if (offered) { previousSelfieId.current = offered.id; setSelfie(offered); }
    setChosenSelfie(face);
    setSelfieJustSaved(justSaved);
    setUnreadableSelfieId(null);
    setLiveError(null);
    setPhase(current => current === 'photo' ? single ? 'pay' : 'style' : current);
    requestAnimationFrame(() => {
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const root = studioRef.current;
      const nextCast = root?.querySelector<HTMLElement>('[data-cast-photo-choose]');
      const nextInput = [...(root?.querySelectorAll<HTMLInputElement>('[data-template-text-inputs] input') ?? [])]
        .find((el) => el.required && !el.value.trim());
      const nextConsent = root?.querySelector<HTMLInputElement>('[data-subscription-own-face-consent]:not(:checked)');
      const readyPay = payRef.current && !payRef.current.disabled ? payRef.current : null;
      let target: HTMLElement | null = null;
      if (!castReady && nextCast) {
        target = nextCast;
      } else if (!textInputsReady && nextInput) {
        target = nextInput;
      } else if (subscriptionAvailable && !ownFaceConsent && nextConsent) {
        target = nextConsent;
      } else {
        target = readyPay ?? nextCast ?? nextInput ?? nextConsent ?? null;
      }
      if (!target) return;
      target.scrollIntoView({ block: 'center', behavior: reduced ? 'instant' : 'smooth' });
      target.focus({ preventScroll: true });
    });
  };
  // The first photo, uploaded right here: this order's face, no question asked (and the default, unless another tab got there first).
  const onSelfieSaved = (saved: SelfieView, _replaced: boolean, library: SelfieLibrary | null) =>
    settleSelfie(saved, library?.items.find(item => item.id === library.defaultId) ?? saved, true);
  // "이 얼굴로 만들까요?" answered: the offered face, another saved one, or a new one from the sheet.
  // A new upload may have replaced the default; the library (or the photo itself) says what to offer next.
  const onSelfieChosen = (face: SelfieView, how: SheetChoice, library: SelfieLibrary | null) => {
    const offered = library?.items.find(item => item.id === library.defaultId) ?? (face.isDefault ? face : null);
    settleSelfie(face, offered, how === 'upload');
  };
  // The sheet's chooser and the first upload report here; the pay button waits while they are open.
  const onSelfieEditing = (editing: boolean) => {
    selfieEditingRef.current = editing;
    setSelfieEditing(editing);
  };
  // The chosen photo is gone (deleted or replaced in another tab): ask again with what is saved now.
  const reloadSelfies = async (): Promise<SelfieView | null> => {
    previousSelfieId.current = null;
    setChosenSelfie(null);
    setSelfieJustSaved(false);
    setPhase('photo');
    let next: SelfieView | null = null;
    try {
      const response = await fetch('/api/identity/selfie', { cache: 'no-store', credentials: 'same-origin' });
      const data = (await response.json()) as Partial<SelfieLibrary> & { ok?: boolean };
      if (response.ok && data.ok === true && Array.isArray(data.items)) next = data.items.find(item => item.id === data.defaultId) ?? data.items[0] ?? null;
    } catch { /* no library: the uploader asks for a first photo */ }
    previousSelfieId.current = next?.id ?? null;
    setSelfie(next);
    setSelfieEpoch(epoch => epoch + 1);
    requestAnimationFrame(() => selfiePanelRef.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }));
    return next;
  };
  // The saved photo could not be opened (its image failed, or the order answered `selfie_file_missing`):
  // drop it from this order and go back to the photo step, which says so and takes a new photo.
  const markSelfieUnreadable = (face: SelfieView) => {
    publishViewerSelfie(null);
    setUnreadableSelfieId(face.id);
    setChosenSelfie(current => (current?.id === face.id ? null : current));
    setSelfieJustSaved(false);
    setPhase('photo');
  };

  const submitLive = async () => {
    if (!live || !chosen || !selfieReady || !castReady) return;
    if (!textInputsReady) {
      const nextTouched: Record<string, boolean> = {};
      for (const spec of textInputSpecs) nextTouched[spec.key] = true;
      setTouchedTextKeys(nextTouched);
      setLiveError(
        textInputCheck.ok
          ? null
          : textInputCheck.code === 'text_input_required'
            ? (live.labels.errors.text_input_required ?? labels.textInputs?.needRequired ?? null)
            : (live.labels.errors.text_input_invalid ?? labels.textInputs?.invalidLatin ?? null),
      );
      return;
    }
    if (subscriptionAvailable && !ownFaceConsent) return;
    if (monthly && (edit.editText.trim() || edit.references.length) && !editorOpen) {
      setLiveError((editorAvailable ? editBudgetExhausted ? subscriptionCopy?.premiumEditLimitReached : subscriptionCopy?.premiumEditBudgetUnavailable : subscriptionCopy?.studioEditUnavailable) ?? live.labels.errors.generic ?? null);
      return;
    }
    if (monthly && edit.references.length && !edit.referencesConsent) { setLiveError(subscriptionCopy?.studioReferencesConsent ?? live.labels.errors.generic ?? null); return; }
    // H3: a ref, not state — a second click in the same tick still sees the first one in flight.
    const guard = submitGuard.current;
    if (!guard.begin()) return;
    const go = (href: string) => {
      guard.leave();
      window.location.assign(href);
    };
    setSubmitting(true);
    setLiveError(null);
    try {
      let form: FormData;
      if (monthly) {
        const requestId = subscriptionRequestId.current ??= crypto.randomUUID();
        const references = await Promise.all(edit.references.map(file => shrinkPhoto(file, 700_000)));
        if (references.reduce((sum, file) => sum + file.size, 0) > 3_700_000) {
          setLiveError(subscriptionCopy?.studioReferenceLarge ?? live.labels.errors.generic ?? null);
          return;
        }
        const orderSpec = orderSpecField(directorDraft.directorSpec, partRowsLive, styleChoices, overriddenParts);
        const shrunkSlotFiles: Partial<Record<CustomDirectorRefSlot, Blob>> = {};
        for (const slot of ['look_ref', 'prop_ref', 'scene_ref'] as const) {
          const customFile = directorDraft.slotFiles[slot];
          if (customFile) {
            shrunkSlotFiles[slot] = await shrinkPhoto(customFile, 1_400_000);
          }
        }
        form = buildSubscriptionRenderForm({
          requestId,
          template: live.template,
          locale: live.locale,
          selfieId: chosenSelfie!.id,
          editText: edit.editText,
          references,
          referencesConsent: edit.referencesConsent,
          resolution: monthlyResolution?.id ?? null,
          aspect: chosen && aspect && aspect !== chosen.defaultAspect ? aspect : null,
          selectedFrames,
          expectedCredits: activeCredits,
          ...(textInputCheck.ok && textInputCheck.values ? { customTextInputs: textInputCheck.values } : {}),
          ...(orderSpec !== null ? { directorSpec: orderSpec } : {}),
          ...(Object.keys(shrunkSlotFiles).length > 0 ? { slotFiles: shrunkSlotFiles } : {}),
          ...(directorDraft.customAudioFile ? { customAudioFile: directorDraft.customAudioFile } : {}),
          ...(needs.pet && castPhotos.petId ? { petId: castPhotos.petId } : {}),
          ...(recipeLanguage ? { recipeLanguage } : {}),
          ...(recipeWardrobeId ? { recipeWardrobe: recipeWardrobeId } : {}),
        });
      } else {
        form = new FormData();
        form.set('template', live.template);
        form.set('aspect', aspect);
        if (chosenResolution) form.set('resolution', chosenResolution.id);
        if (selectedFrames && selectedFrames.length > 0) {
          form.set('selectedFrames', selectedFrames.join(','));
        }
        if (textInputCheck.ok && textInputCheck.values) {
          form.set('customTextInputs', JSON.stringify(textInputCheck.values));
        }
        // §3.4.9 (S2): the hair or makeup the buyer keeps as their own rides the spec as `own`; with none chosen the
        // spec is exactly the panel's (`withOwnChoice` hands the same value back), so the request is as before.
        const orderSpec = orderSpecField(directorDraft.directorSpec, partRowsLive, styleChoices, overriddenParts);
        if (orderSpec !== null) {
          form.set('directorSpec', orderSpec);
        }
        for (const slot of ['look_ref', 'prop_ref', 'scene_ref'] as const) {
          const customFile = directorDraft.slotFiles[slot];
          if (customFile) {
            form.set(`slot_${slot}`, await shrinkPhoto(customFile, 1_400_000));
          }
        }
        if (directorDraft.customAudioFile) {
          form.set('slot_audio_ref', directorDraft.customAudioFile, directorDraft.customAudioFile.name);
        }
        form.set('locale', live.locale);
        if (recipeLanguage) form.set('recipeLanguage', recipeLanguage);
        if (recipeWardrobeId) form.set('recipeWardrobe', recipeWardrobeId);
        if (needs.selfie && chosenSelfie) form.set('selfieId', chosenSelfie.id);
        // The pet and partner photos travel with this request (a pet-only order's one photo is the pet).
        if (needs.pet && castPhotos.petId && !castPhotos.pet) {
          form.set('petId', castPhotos.petId);
        } else if (needs.pet && castPhotos.pet) {
          form.set('slot_pet', await shrinkPhoto(castPhotos.pet, 1_400_000));
          if (castPhotos.petName?.trim()) form.set('petName', castPhotos.petName.trim());
          if (castPhotos.petGender) form.set('petGender', castPhotos.petGender);
        }
        if (needs.partner && castPhotos.partner) {
          form.set('slot_partner', await shrinkPhoto(castPhotos.partner, 1_400_000));
          if (castPhotos.partnerConsent) form.set('partnerConsent', 'yes');
          if (askAdult && castPhotos.birthYear) form.set('birthYear', castPhotos.birthYear);
          if (askAdult && castPhotos.adultAttested) form.set('adultAttested', 'yes');
        }
      }
      // Behind the face check: hold the job with its photo and go verify — the callback starts it.
      if (identityBlocked && !monthly) form.set('hold', '1');
      const response = await fetch(monthly ? '/api/creator-subscriptions/renders' : charge ? '/api/billing/toss/orders' : live.endpoint, { method: 'POST', body: form, credentials: 'same-origin' });
      const json = (await response.json().catch(() => ({}))) as { ok?: boolean; href?: string; code?: string; held?: boolean; verifyHref?: string };
      if (response.ok && json.ok === true && json.held === true) {
        go(typeof json.verifyHref === 'string' ? json.verifyHref : live.identityHref);
        return;
      }
      if (response.ok && json.ok === true && typeof json.href === 'string') {
        subscriptionRequestId.current = null;
        go(json.href);
        return;
      }
      if (json.code === 'sign_in_required') {
        go(live.signinHref);
        return;
      }
      if (json.code === 'identity_required') {
        go(live.identityHref);
        return;
      }
      // The chosen photo was deleted or replaced elsewhere: ask again right here, keeping the order's choices.
      if (json.code === 'selfie_required') {
        const remaining = await reloadSelfies();
        setLiveError((remaining ? live.selfie?.libraryChanged : undefined) ?? live.labels.errors.selfie_required ?? live.labels.errors.generic ?? 'error');
        return;
      }
      // The saved photo's file is gone (no order was made): the photo step says so and takes a new one.
      if (json.code === 'selfie_file_missing' && chosenSelfie) {
        markSelfieUnreadable(chosenSelfie);
        requestAnimationFrame(() => selfiePanelRef.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }));
        return;
      }
      if (monthly && ['insufficient_usage', 'usage_exhausted'].includes(json.code ?? '')) setUsageExhausted(true);
      if (monthly && json.code === 'edit_request_limit') setEditRequestLimitReached(true);
      // The template changed after this screen quoted it: nothing was reserved. Show the new credits before a second try.
      if (monthly && json.code === 'price_changed') void refreshAccess.current?.();
      const monthlyErrors: Record<string, string | undefined> = {
        price_changed: subscriptionCopy?.studioPriceChanged,
        insufficient_usage: subscriptionCopy?.studioExhausted, usage_exhausted: subscriptionCopy?.studioExhausted,
        video_plan_required: subscriptionCopy?.videoPlanRequiredBody,
        edit_unavailable: subscriptionCopy?.studioEditUnavailable, editing_unavailable: subscriptionCopy?.studioEditUnavailable,
        invalid_edit: subscriptionCopy?.studioEditInvalid, edit_rejected: subscriptionCopy?.studioEditInvalid,
        edit_refused: subscriptionCopy?.studioEditInvalid, bad_edit: subscriptionCopy?.studioEditInvalid,
        edit_in_progress: subscriptionCopy?.studioEditPending,
        edit_request_limit: subscriptionCopy?.premiumEditLimitReached,
        bad_reference: subscriptionCopy?.studioReferenceInvalid, too_many_references: subscriptionCopy?.studioReferenceInvalid,
        references_too_large: subscriptionCopy?.studioReferenceLarge, edit_too_large: subscriptionCopy?.studioReferenceLarge,
        unsupported_template: subscriptionCopy?.studioNotIncluded,
        reference_consent_required: subscriptionCopy?.studioReferencesConsent,
        request_too_large: subscriptionCopy?.studioReferenceLarge,
        consent_required: subscriptionCopy?.studioConsentHint,
        text_input_required: live.labels.errors.text_input_required ?? labels.textInputs?.needRequired,
        text_input_invalid: live.labels.errors.text_input_invalid ?? labels.textInputs?.invalidLatin,
      };
      setLiveError((monthly ? monthlyErrors[json.code ?? ''] : undefined) ?? live.labels.errors[json.code ?? ''] ?? subscriptionCopy?.error ?? live.labels.errors.generic ?? 'error');
    } catch {
      setLiveError(live.labels.errors.generic ?? 'error');
    } finally {
      // Navigating away: keep the button disabled until the next page replaces this one.
      if (guard.finish()) setSubmitting(false);
    }
  };

  // "Tell me when it opens": signed out, the door; signed in, one POST and the button says so.
  const registerInterest = async () => {
    if (!live || interest || interestBusy) return;
    if (!signedIn) {
      window.location.assign(live.signinHref);
      return;
    }
    setInterestBusy(true);
    try {
      const response = await fetch(live.interestEndpoint, { method: 'POST', credentials: 'same-origin' });
      if (response.status === 401) {
        window.location.assign(live.signinHref);
        return;
      }
      if (response.ok) setInterest(true);
    } catch {
      /* the button simply stays; nothing was promised */
    } finally {
      setInterestBusy(false);
    }
  };

  // A style whose template is unpublished is dropped upstream; with none left, an empty grid and a
  // permanently disabled button would read as a broken page rather than a closed one.
  if (styles.length === 0) {
    return (
      <section data-twings-studio data-phase="empty" className="mt-10 border-t border-hairline pt-8">
        <p className="max-w-detail text-body opacity-70">{labels.noStyles}</p>
      </section>
    );
  }

  // The template page on a phone: price and the one CTA stay at the thumb until the card is in view.
  const sticky = stickyBar && single && live && chosen ? (
    <MakeStickyBar
      price={monthly ? null : chosenPrice}
      label={!accessKnown ? (shopOpenHint ? labels.makeCta : labels.makeCtaClosed) : liveMode ? labels.makeCta : shopOpen && !signedIn ? labels.signedOutCta : labels.makeCtaClosed}
      studioRef={studioRef}
      phaseKey={`${accessKnown}:${liveMode}:${shopOpen}:${signedIn}`}
    />
  ) : null;

  // Before the access call answers: where the photo and the button will be, nothing more. Matches
  // the footprint of the signed-out state (compact button when photo examples live outside, or full).
  if (!accessKnown) {
    return (
      <section ref={studioRef} data-twings-studio data-phase="pending" data-single={single ? 'true' : 'false'} data-live="false" aria-busy="true" className="mt-4 scroll-mt-24">
        <p role="status" className="sr-only">{labels.pending}</p>
        <div data-studio-pending aria-hidden="true" className="flex flex-col gap-3">
          {labels.photoExamples && (
            <div className="grid grid-cols-3 gap-2">
              {[0, 1, 2].map((index) => (
                <div key={index} className="aspect-[4/5] animate-pulse rounded-[20px] bg-black/[0.06] motion-reduce:animate-none" />
              ))}
            </div>
          )}
          {labels.signedOutBody && (
            <div className="h-4 w-3/4 animate-pulse rounded bg-black/[0.06] motion-reduce:animate-none" />
          )}
          <div className="h-12 w-full animate-pulse rounded bg-black/[0.08] motion-reduce:animate-none" />
        </div>
        {sticky}
      </section>
    );
  }

  if (accessError && live) {
    const retryLabel = live.selfie?.retry ?? labels.accessRetry ?? (live.locale === 'en' ? 'Retry' : '다시 시도');
    const errorMessage = live.selfie?.loadError ?? live.labels.errors.generic;
    return (
      <section ref={studioRef} data-twings-studio data-phase="error" data-studio-access-error data-single={single ? 'true' : 'false'} data-live="false" className="mt-4 scroll-mt-24">
        <div className="rounded-[20px] bg-[#F6F6F7] p-4 sm:p-5">
          <p role="alert" className="text-sm leading-relaxed text-[#09090B]">{errorMessage}</p>
          <button
            type="button"
            data-studio-access-retry
            onClick={() => {
              setAccessKnown(false);
              setAccessError(false);
              void refreshAccess.current?.();
            }}
            className="mt-3 inline-flex min-h-11 items-center justify-center rounded-full bg-[#09090B] px-5 text-sm font-semibold text-white transition-[background-color,transform] duration-[120ms] hover:bg-[#27272A] active:scale-[0.985]"
          >
            {retryLabel}
          </button>
        </div>
        {sticky}
      </section>
    );
  }

  // 토스 심사 체크리스트의 "판매 가능한 상품 1개 이상"은 로그인 전 화면에서 판정된다. 상점이 열려
  // 있는데 이 방문자가 로그인하지 않았을 뿐이라면, 대기자 명단이 아니라 판매를 제안한다.
  if (!liveMode && live && shopOpen && !signedIn && labels.signedOutCta) {
    const examples = labels.photoExamples
      ? [
          { id: 'front', src: '/images/portrait-guide/recommended.webp', label: labels.photoExamples.front, crop: 'object-cover' },
          { id: 'bright', src: '/images/portrait-guide/clear-face.webp', label: labels.photoExamples.bright, crop: 'object-[50%_20%]' },
          { id: 'solo', src: '/images/portrait-guide/front-facing.webp', label: labels.photoExamples.solo, crop: 'object-[50%_18%] scale-150' },
        ]
      : [];
    const hasAboveCta = examples.length > 0 || Boolean(labels.signedOutBody);
    return (
      <section ref={studioRef} data-twings-studio data-phase="signed-out" data-single={single ? 'true' : 'false'} data-live="false" data-shop-open="true" className="mt-4 scroll-mt-24">
        {examples.length > 0 && (
          <ul data-studio-photo-examples className="grid grid-cols-3 gap-2">
            {examples.map((example) => (
              <li key={example.id} data-studio-photo-example={example.id}>
                <figure>
                  <div className="aspect-[4/5] overflow-hidden rounded-xl bg-black/5">
                    {/* eslint-disable-next-line @next/next/no-img-element -- the public photo guide */}
                    <img src={example.src} alt="" width={160} height={200} loading="lazy" className={`h-full w-full object-cover ${example.crop}`} />
                  </div>
                  <figcaption className="mt-1.5 flex items-center gap-1 text-sm">
                    <span aria-hidden="true" className="text-accent">✓</span>{example.label}
                  </figcaption>
                </figure>
              </li>
            ))}
          </ul>
        )}
        {labels.signedOutBody && (
          <p data-studio-signed-out className={`${examples.length > 0 ? 'mt-4 ' : ''}text-[0.95rem] leading-relaxed`}>{labels.signedOutBody}</p>
        )}
        <a
          data-studio-signin
          data-make-cta="card"
          href={live.signinHref}
          className={`${hasAboveCta ? 'mt-4 ' : ''}flex min-h-12 w-full items-center justify-center rounded-full bg-[#FF58AE] px-5 font-label text-[0.85rem] font-bold tracking-[0.06em] text-[#09090B] uppercase transition-colors hover:bg-[#FF389F]`}
        >
          {labels.signedOutCta}
        </a>
        {sticky}
      </section>
    );
  }

  // Signed-in Starter plan on a video template: clear image-only upgrade notice, and the one way up from here.
  if (signedIn && subscriptionVideoBlocked && subscriptionCopy && live) {
    /**
     * Where "make this" leads for a member whose plan makes no video:
     *   · on the web, a card subscriber on Starter goes straight to the upgrade to Creator (the difference is
     *     charged, the period stays); anyone else compares the plans;
     *   · in the iOS app the same address is the in-app paywall — the page never sends a card checkout to a
     *     store binary — and a card subscriber, who cannot change plan there, gets no button;
     *   · in the Android app nothing is sold, so there is one plain sentence and no button.
     */
    const iosApp = effectiveStorePlatform === 'ios-store';
    const cardStarter = (subscription?.provider ?? 'toss') === 'toss' && subscription?.planId === 'starter';
    const upgradeHref = nativeStoreActive
      ? (iosApp && subscription?.provider === 'apple' ? '/billing/subscription/upgrade?to=creator' : null)
      : cardStarter ? '/billing/subscription/upgrade?to=creator' : `/${live.locale}/pricing#monthly`;
    const offersUpgrade = upgradeHref !== null && (nativeStoreActive || cardStarter);
    return (
      <section ref={studioRef} data-twings-studio data-phase="video-plan-required" data-single={single ? 'true' : 'false'} data-live="false" data-subscription-video-blocked className="mt-5 scroll-mt-24">
        <div className="rounded-xl border border-hairline bg-black/[0.03] p-4">
          <p className="text-[0.95rem] font-semibold">{nativeStoreActive && !iosApp ? subscriptionCopy.videoPlanRequiredNative : subscriptionCopy.videoPlanRequiredTitle}</p>
          {(!nativeStoreActive || iosApp) && (
            <p className="mt-1.5 text-sm leading-relaxed text-black/75">
              {nativeStoreActive ? subscriptionCopy.videoPlanRequiredNative : subscriptionCopy.videoPlanRequiredBody}
            </p>
          )}
        </div>
        {upgradeHref !== null && (
          <a
            href={upgradeHref}
            data-make-cta="card"
            data-video-plan-upgrade={offersUpgrade ? 'creator' : undefined}
            className="mt-4 flex min-h-12 w-full items-center justify-center rounded-full bg-[#FF58AE] px-5 font-label text-[0.85rem] font-bold tracking-[0.06em] text-[#09090B] uppercase transition-colors hover:bg-[#FF389F]"
          >
            {offersUpgrade ? subscriptionCopy.videoPlanUpgradeCta : subscriptionCopy.browsePlans}
          </a>
        )}
        {sticky}
      </section>
    );
  }

  // Signed-in non-subscriber while subscriptions are open and standalone single purchases are retired.
  if (signedIn && !liveMode && subscriptionOpen && !singlePurchaseAvailable && subscriptionCopy && live) {
    // A template that makes a film: say before anyone subscribes that the image-only plan cannot make it, and send
    // the button to a plan that can. The server's answer wins; before it, the style's own shape (a film has a length).
    const videoTemplate = subscriptionRequiresVideo ?? (chosen ? isVideoStyle(chosen) : false);
    return (
      <section ref={studioRef} data-twings-studio data-phase="subscribe-required" data-single={single ? 'true' : 'false'} data-live="false" data-studio-subscribe-required className="mt-5 scroll-mt-24">
        <div className="rounded-xl border border-hairline bg-black/[0.03] p-4">
          <p className="text-[0.95rem] font-semibold">
            {storeNoSale ? subscriptionCopy.studioSubscribeNative : subscriptionCopy.studioSubscribeTitle}
          </p>
          {!storeNoSale && (
            <p className="mt-1.5 text-sm leading-relaxed text-black/75">{subscriptionCopy.studioSubscribeBody}</p>
          )}
          {!storeNoSale && videoTemplate && (
            <p data-starter-image-only="studio" className="mt-2 text-sm leading-relaxed font-medium">{subscriptionCopy.studioSubscribeVideoNote}</p>
          )}
        </div>
        {!storeNoSale && (
          <a
            href={
              videoTemplate
                ? `/billing/subscription?plan=creator&locale=${live.locale}`
                : effectiveStorePlatform === 'ios-store'
                  ? `/billing/subscription?locale=${live.locale}`
                  : `/${live.locale}/pricing#monthly`
            }
            data-make-cta="card"
            className="mt-4 flex min-h-12 w-full items-center justify-center rounded-full bg-[#FF58AE] px-5 font-label text-[0.85rem] font-bold tracking-[0.06em] text-[#09090B] uppercase transition-colors hover:bg-[#FF389F]"
          >
            {videoTemplate ? subscriptionCopy.studioSubscribeVideoCta : subscriptionCopy.studioSubscribeCta}
          </a>
        )}
        {sticky}
      </section>
    );
  }

  // Closed: generation is not open to this reader. One honest sentence pair and the one thing it can
  // offer — an email the day it opens.
  if (!liveMode || !live) {
    return (
      <section ref={studioRef} data-twings-studio data-phase="closed" data-single={single ? 'true' : 'false'} data-live="false" className="mt-5 scroll-mt-24">
        <div data-studio-closed className="rounded-xl bg-black/[0.04] p-4">
          <p className="text-[0.95rem] font-semibold">{labels.closedTitle}</p>
          <p className="mt-1.5 text-sm leading-relaxed text-black/75">{labels.closedBody}</p>
        </div>
        <button
          type="button"
          data-studio-interest={interest ? 'done' : 'open'}
          data-make-cta="card"
          disabled={!live || interest || interestBusy}
          onClick={() => void registerInterest()}
          className="mt-4 flex min-h-12 w-full items-center justify-center rounded-full border border-current px-5 font-label text-[0.85rem] tracking-[0.1em] uppercase transition-opacity hover:opacity-70 disabled:opacity-60"
        >
          {interest ? labels.closedDone : labels.closedCta}
        </button>
        {sticky}
      </section>
    );
  }

  // The step bar: three steps on a template page (the choice is the page), four in the catalogue.
  const steps = single
    ? [labels.stepPhoto, monthly && subscriptionCopy ? subscriptionCopy.studioReview : labels.stepPay, labels.stepResult]
    : [labels.stepPhoto, labels.stepStyle, monthly && subscriptionCopy ? subscriptionCopy.studioReview : labels.stepPay, labels.stepResult];
  const stepIndex = (() => {
    if (phase === 'photo') return 0;
    if (single) return 1;
    return phase === 'style' ? 1 : 2;
  })();

  return (
    <section data-twings-studio data-phase={phase} data-single={single ? 'true' : 'false'} data-aspect={monthly ? undefined : aspect} data-resolution={monthly ? undefined : chosenResolution?.id ?? ''} data-live={liveMode ? 'true' : 'false'} data-live-charge={liveMode && charge && !monthly ? 'true' : 'false'} data-subscription-render={monthly ? 'true' : 'false'} ref={studioRef} className="mt-5 scroll-mt-24">
      {/* The one honest label the whole screen hangs on: where the result goes, and whether a payment is taken. */}
      <p
        data-live-badge
        className="inline-block rounded-full border border-[#ECECEF] bg-[#F6F6F7] px-3.5 py-1.5 font-label text-[0.68rem] font-semibold tracking-[0.12em] text-[#CC1573] uppercase"
      >
        {monthly && subscriptionCopy ? subscriptionCopy.studioBadge : charge ? live.labels.badge : live.labels.operatorBadge}
      </p>

      <ol className="mt-4 flex flex-wrap gap-x-6 gap-y-2 font-label text-[0.72rem] tracking-[0.12em] uppercase">
        {steps.map((label, index) => (
          <li
            key={label}
            data-step={index}
            aria-current={index === stepIndex ? 'step' : undefined}
            className={index <= stepIndex ? 'text-accent' : 'text-black/55'}
          >
            {index + 1}. {label}
          </li>
        ))}
      </ol>

      {/* The template page stacks photo over pay: the make card is one column wide (PLATFORM-2.0 §15.3-1). */}
      <div className={single ? 'mt-5 flex flex-col gap-5' : 'mt-6 grid gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]'}>
        {/* The photo column: "이 얼굴로 만들까요?" over the saved photos, or the uploader when there is none. */}
        {needs.selfie && <div ref={selfiePanelRef} data-selfie-panel data-selfie-present={selfie ? 'true' : 'false'} className={single ? 'scroll-mt-24' : 'scroll-mt-6 border border-hairline p-5'}>
          <h3 className="text-sm font-semibold">{live.selfie?.panelTitle ?? labels.stepPhoto}</h3>
          {live.selfie ? (
            <div className="mt-3">
              {unreadableSelfieId && (
                <p data-selfie-missing role="alert" className="mb-3 text-sm text-accent">{live.labels.errors.selfie_file_missing ?? live.labels.errors.generic}</p>
              )}
              {selfie && selfie.id !== unreadableSelfieId ? (
                <SelfieSheet
                  key={`${selfieEpoch}:${selfie.id}`}
                  copy={live.selfie}
                  locale={live.locale}
                  suggested={selfie}
                  chosen={chosenSelfie}
                  justSaved={selfieJustSaved}
                  signinHref={live.signinHref}
                  onChoose={onSelfieChosen}
                  onEditingChange={onSelfieEditing}
                  onImageError={markSelfieUnreadable}
                />
              ) : (
                <SelfieUploader
                  key={selfieEpoch}
                  copy={live.selfie}
                  locale={live.locale}
                  initial={null}
                  // The offered photo cannot be opened: the new one takes its place (a full library has no free slot).
                  replaceId={selfie?.id ?? null}
                  signinHref={live.signinHref}
                  onSaved={onSelfieSaved}
                  onEditingChange={onSelfieEditing}
                />
              )}
            </div>
          ) : (
            <p className="mt-4 text-sm leading-relaxed opacity-70">{labels.dropHint}</p>
          )}
        </div>}
        {needsCast && live.cast && (
          <CastPhotoFields
            need={needs}
            value={castPhotos}
            onChange={(next) => {
              setCastPhotos(next);
              setLiveError(null);
              if (castPhotosReady(needs, next, askAdult) && selfieReady) setPhase((current) => (current === 'photo' ? (single ? 'pay' : 'style') : current));
            }}
            copy={live.cast}
            disabled={submitting}
            adult={askAdult}
            savedPets={savedPets}
            enablePetVault={signedIn}
            onPetsUpdated={setSavedPets}
          />
        )}
        {disclosedRecipe?.selectableOptions?.language?.choices?.length && live.cast ? (
          <div data-recipe-language-picker className="space-y-2">
            <p className="text-xs font-semibold text-[#09090B]">{live.cast.recipeLanguageLabel}</p>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={live.cast.recipeLanguageLabel}>
              {disclosedRecipe.selectableOptions.language.choices.map((lang) => {
                const active = recipeLanguage === lang;
                return (
                  <button
                    key={lang}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-recipe-language-option={lang}
                    disabled={submitting}
                    onClick={() => {
                      subscriptionRequestId.current = null;
                      setRecipeLanguage(lang);
                    }}
                    className={`min-h-9 rounded-full border px-3.5 text-xs font-medium transition-colors ${
                      active
                        ? 'border-[#09090B] bg-[#09090B] text-white'
                        : 'border-black/15 bg-white text-[#09090B] hover:border-black/40'
                    }`}
                  >
                    {DIALOGUE_LANGUAGE_LABELS[lang].native}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
        {disclosedRecipe?.selectableOptions?.wardrobe?.choices?.length && live.cast ? (
          <div data-recipe-wardrobe-picker className="space-y-2">
            <p className="text-xs font-semibold text-[#09090B]">{live.cast.recipeWardrobeLabel}</p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={live.cast.recipeWardrobeLabel}>
              {disclosedRecipe.selectableOptions.wardrobe.choices.map((choice) => {
                const active = recipeWardrobeId === choice.id;
                const label = live.locale === 'en' ? choice.labelEn : choice.labelKo;
                return (
                  <button
                    key={choice.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-recipe-wardrobe-option={choice.id}
                    disabled={submitting}
                    onClick={() => {
                      subscriptionRequestId.current = null;
                      setRecipeWardrobeId(choice.id);
                    }}
                    className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'border-[#09090B] bg-[#09090B] text-white'
                        : 'border-black/15 bg-white text-[#09090B] hover:border-black/40'
                    }`}
                  >
                    {choice.imageUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element -- authenticated maker asset preview */
                      <img src={choice.imageUrl} alt="" className="h-6 w-6 rounded-md object-cover" />
                    ) : null}
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
            {disclosedRecipe.selectableOptions.wardrobe.neckDownGuard ? (
              <p className="text-[11px] text-black/55">{live.cast.recipeWardrobeNeckDownHint}</p>
            ) : null}
          </div>
        ) : null}
        {textInputSpecs.length > 0 && (
          <div data-template-text-inputs className="space-y-4">
            {textInputSpecs.map((spec, index) => {
              const isKo = live.locale !== 'en';
              const value = customTextValues[spec.key] ?? '';
              const maxLen = effectiveMaxLength(spec);
              const validation = validateCustomTextInputField(spec, value);
              const showErr = !validation.ok && (Boolean(touchedTextKeys[spec.key]) || value.length > 0);
              const errorText = showErr
                ? validation.reason === 'required'
                  ? (labels.textInputs?.needRequired ?? live.labels.errors.text_input_required)
                  : validation.reason === 'too_long'
                    ? (labels.textInputs?.tooLong ? interpolate(labels.textInputs.tooLong, { max: String(maxLen) }) : live.labels.errors.text_input_invalid)
                    : validation.reason === 'pattern'
                      ? (labels.textInputs?.invalidLatin ?? live.labels.errors.text_input_invalid)
                      : (labels.textInputs?.unsafe ?? live.labels.errors.text_input_invalid)
                : undefined;
              if (spec.options && spec.options.length > 0) {
                const labelText = isKo ? spec.labelKo : spec.labelEn;
                const activeValue = value || spec.defaultValue || spec.options[0]!.value;
                return (
                  <div key={spec.key} className="space-y-2">
                    <p className="text-[13px] font-medium text-[#09090B]">
                      {labelText}
                    </p>
                    <div
                      role="radiogroup"
                      aria-label={labelText}
                      className="flex flex-wrap gap-2"
                    >
                      {spec.options.map((opt) => {
                        const isSelected = activeValue === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            disabled={submitting}
                            data-text-input-index={index}
                            data-text-input-choice={opt.value}
                            onClick={() => {
                              subscriptionRequestId.current = null;
                              setLiveError(null);
                              setTouchedTextKeys((prev) => ({ ...prev, [spec.key]: true }));
                              setCustomTextValues((prev) => ({ ...prev, [spec.key]: opt.value }));
                            }}
                            className={
                              isSelected
                                ? 'min-h-11 rounded-full border border-[#09090B] bg-[#09090B] px-3.5 py-2 text-[13px] font-medium text-white transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3875C5] disabled:opacity-40'
                                : 'min-h-11 rounded-full border border-black/15 bg-white px-3.5 py-2 text-[13px] font-medium text-[#09090B]/80 transition-colors hover:border-black/35 hover:text-[#09090B] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3875C5] disabled:opacity-40'
                            }
                          >
                            {isKo ? opt.labelKo : opt.labelEn}
                          </button>
                        );
                      })}
                    </div>
                    {errorText ? (
                      <p role="alert" className="text-xs text-[#DC2626]">
                        {errorText}
                      </p>
                    ) : null}
                  </div>
                );
              }
              const helperText =
                spec.pattern === 'latin_name'
                  ? labels.textInputs?.latinHint
                    ? interpolate(labels.textInputs.latinHint, { max: String(maxLen) })
                    : undefined
                  : labels.textInputs?.shortHint
                    ? interpolate(labels.textInputs.shortHint, { max: String(maxLen) })
                    : undefined;
              return (
                <Input
                  key={spec.key}
                  data-text-input-index={index}
                  label={isKo ? spec.labelKo : spec.labelEn}
                  placeholder={isKo ? spec.placeholderKo : spec.placeholderEn}
                  value={value}
                  maxLength={maxLen}
                  required={spec.required}
                  disabled={submitting}
                  autoComplete="off"
                  spellCheck={false}
                  helperText={helperText}
                  error={errorText}
                  onBlur={() => setTouchedTextKeys((prev) => ({ ...prev, [spec.key]: true }))}
                  onChange={(event) => {
                    const nextVal = event.target.value;
                    subscriptionRequestId.current = null;
                    setLiveError(null);
                    setCustomTextValues((prev) => ({ ...prev, [spec.key]: nextVal }));
                  }}
                />
              );
            })}
          </div>
        )}
        <div className="flex flex-col">
          {(phase === 'photo' || phase === 'style' || phase === 'pay') && (
            <>
              {/* The template page: the choice is made, and the make card above states its price and facts. */}
              {single && chosen ? null : (
                <>
                  <p className="font-label text-label uppercase">{labels.chooseStyle}</p>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {styles.map((style) => (
                      <button
                        key={style.id}
                        type="button"
                        disabled={submitting}
                        data-style-option={style.id}
                        aria-pressed={style.id === styleId}
                        onClick={() => {
                          setStyleId(style.id);
                          setAspect(style.defaultAspect);
                          setResolution(style.resolutions?.[0]?.id ?? '');
                          subscriptionRequestId.current = null;
                          if (photo) setPhase('pay');
                        }}
                        className={[
                          'flex flex-col border text-left transition-opacity',
                          style.id === styleId ? 'border-accent' : 'border-hairline opacity-70 hover:opacity-100',
                        ].join(' ')}
                      >
                        <span className="block aspect-video overflow-hidden bg-black">
                          {style.posterSrc && (
                            // eslint-disable-next-line @next/next/no-img-element -- public bucket object
                            <img src={style.posterSrc} alt="" className="h-full w-full object-cover" />
                          )}
                        </span>
                        <span className="flex flex-col gap-1 p-3">
                          <span className="font-display text-[1.15rem] leading-[1] font-black uppercase">{style.title}</span>
                          {/* 2026-11-24 (founder): genre words say nothing about a video, so a video card leaves them out. */}
                          {!isVideoStyle(style) && style.blurb && <span className="font-mono text-[0.72rem] opacity-55">{style.blurb}</span>}
                          <span className="mt-1 flex items-baseline justify-between font-label text-[0.7rem] tracking-[0.12em] uppercase">
                            {!monthly && <span className="text-accent">{style.price}</span>}
                            {/* 2026-11-24: an unknown length says nothing rather than "0초". */}
                            {Number(style.runtime) > 0 && <span className="opacity-45">{labels.runtimeLabel.replace('{seconds}', style.runtime)}</span>}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}

              {/* The aspect: the template's own by default, folded; the rest one press away ("다른 비율"). */}
              {chosen && chosen.aspects.length > 1 && (
                <fieldset data-aspect-picker data-aspect-open={aspectOpen ? 'true' : 'false'} className="mt-1">
                  <legend className="sr-only">{labels.aspectLabel}</legend>
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <p><span aria-hidden="true" className="text-black/65">{labels.aspectLabel}</span> <strong data-aspect-current className="font-semibold">{chosen.aspects.find((option) => option.id === aspect)?.label ?? aspect}</strong></p>
                    {labels.otherAspect && (
                      <button type="button" data-aspect-toggle aria-expanded={aspectOpen} aria-controls="studio-aspect-options" onClick={() => setAspectOpen((value) => !value)} className="inline-flex min-h-11 shrink-0 items-center text-sm underline underline-offset-4">
                        {labels.otherAspect}
                      </button>
                    )}
                  </div>
                  <div id="studio-aspect-options" hidden={Boolean(labels.otherAspect) && !aspectOpen} className="mt-2 flex flex-wrap gap-2">
                    {chosen.aspects.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        data-aspect-option={option.id}
                        aria-pressed={option.id === aspect}
                        onClick={() => setAspect(option.id)}
                        className={[
                          'inline-flex min-h-11 items-center rounded-full border px-3.5 font-label text-[0.72rem] tracking-[0.12em] uppercase transition-colors',
                          option.id === aspect ? 'border-[#09090B] bg-[#09090B] text-white' : 'border-hairline text-[#52525B] hover:border-[#09090B] hover:text-[#09090B]',
                        ].join(' ')}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}

              {/* The resolution: 720p unless the reader asks for 1080p, each with the price it costs. */}
              {!monthly && chosen && (
                <ResolutionPicker options={chosen.resolutions ?? []} selected={chosenResolution?.id ?? null} onSelect={setResolution} labels={labels} />
              )}

              {monthly && subscriptionCopy && <div data-subscription-studio-summary className="mt-5 space-y-3">
                <p className="text-sm font-medium">
                  {typeof subscription?.remainingCredits === 'number' && typeof subscription?.monthlyCredits === 'number'
                    ? interpolate(subscriptionCopy.remainingCredits, {
                        remaining: formatCount(subscription.remainingCredits, live.locale),
                        total: formatCount(subscription.monthlyCredits, live.locale),
                      })
                    : interpolate(subscriptionCopy.studioRemaining, { percent: String(Math.max(0, Math.min(100, Math.round(subscription?.remainingPercent ?? 0)))) })}
                </p>
                {monthlyResolutions.length > 1 && <ResolutionPicker options={monthlyResolutions} selected={monthlyResolution?.id ?? null} onSelect={(id) => { setResolution(id); subscriptionRequestId.current = null; }} labels={{ resolutionLabel: labels.resolutionLabel, resolutionDefault: labels.resolutionDefault }} />}
                {typeof activeCredits === 'number' ? (
                  <p className="text-sm opacity-70">{interpolate(subscriptionCopy.studioCreditsEstimate, { credits: formatCount(activeCredits, live.locale) })}</p>
                ) : monthlyUsePercent !== null && (
                  <p className="text-sm opacity-70">{interpolate(subscriptionCopy.studioEstimate, { percent: String(Math.round(monthlyUsePercent * 10) / 10) })}</p>
                )}
                {!singlePurchaseAvailable && (insufficientUsage || usageExhausted) && (() => {
                  const iosApp = effectiveStorePlatform === 'ios-store';
                  const currentPlanIdx = subscription?.planId ? SUBSCRIPTION_PLAN_IDS.indexOf(subscription.planId) : -1;
                  const nextHigherPlan = currentPlanIdx >= 0 ? (SUBSCRIPTION_PLAN_IDS[currentPlanIdx + 1] ?? null) : null;
                  const cardCanUpgrade = !nativeStoreActive && (subscription?.provider ?? 'toss') === 'toss' && nextHigherPlan !== null;
                  const exhaustedHref = storeNoSale
                    ? null
                    : iosApp
                      ? (subscription?.provider === 'apple' ? '/billing/subscription' : null)
                      : cardCanUpgrade
                        ? `/billing/subscription/upgrade?to=${nextHigherPlan}`
                        : `/${live.locale}/pricing#monthly`;
                  const exhaustedCtaLabel = (iosApp || cardCanUpgrade) ? subscriptionCopy.upgradeLink : subscriptionCopy.browsePlans;
                  return (
                    <div data-subscription-credits-exhausted className="rounded-xl border border-hairline p-4 text-sm">
                      <p className="font-medium">
                        {storeNoSale ? subscriptionCopy.studioSubscribeNative : subscriptionCopy.studioCreditsExhausted}
                      </p>
                      {exhaustedHref !== null && (
                        <a href={exhaustedHref} className="mt-2 inline-block underline underline-offset-4">
                          {exhaustedCtaLabel}
                        </a>
                      )}
                    </div>
                  );
                })()}
              </div>}
              {subscriptionAvailable && subscriptionCopy && <SubscriptionPaymentChoice
                available={singlePurchaseAvailable && charge && (insufficientUsage || usageExhausted)}
                selected={paymentMode === 'single'}
                price={chosenPrice}
                copy={subscriptionCopy}
                disabled={submitting}
                onSelect={mode => {
                  setPaymentMode(mode);
                  setEdit({ editText: '', references: [], referencesConsent: false });
                  subscriptionRequestId.current = null;
                  setLiveError(null);
                }}
              />}
              {editorAvailable && subscriptionCopy && <PremiumEditBudgetNotice budget={premiumEditBudget} limitReached={editRequestLimitReached} locale={live.locale} copy={subscriptionCopy} />}
              {editorOpen && live.subscription && <PremiumEditor
                copy={live.subscription.editorCopy}
                allowedFields={editFields}
                value={edit}
                disabled={submitting}
                onChange={value => {
                  subscriptionRequestId.current = null;
                  setLiveError(null);
                  setEdit(value);
                }}
              />}
              {monthly && subscriptionPlanId !== null && isEditEligiblePlan(subscriptionPlanId) && !editorAvailable && subscriptionCopy && <p className="mt-5 text-sm leading-relaxed opacity-65">{editing ? subscriptionCopy.studioTemplateEditsUnavailable : subscriptionCopy.studioPreparingEdits}</p>}
              {monthly && !editorOpen && (edit.editText || edit.references.length > 0) && subscriptionCopy && <button type="button" className="mt-3 self-start text-sm underline underline-offset-4" onClick={() => { setEdit({ editText: '', references: [], referencesConsent: false }); subscriptionRequestId.current = null; }}>{subscriptionCopy.studioRemoveChanges}</button>}
              {!editorOpen && live.editsClosed && (
                <p data-edits-closed className="mt-5 text-sm leading-relaxed opacity-70">{live.editsClosed}</p>
              )}
              {!editorOpen && !live.editsClosed && (
                <TemplateDirectorPanel
                  locale={live.locale}
                  templateId={chosen?.id ?? live.template}
                  imageSetSpec={chosen?.imageSetSpec ?? null}
                  medium={chosen?.videoSrc ? 'video' : 'image'}
                  baseRuntimeSeconds={chosen && Number(chosen.runtime) > 0 ? Number(chosen.runtime) : null}
                  baseCredits={typeof activeCredits === 'number' ? activeCredits : null}
                  disclosedRecipe={disclosedRecipe}
                  onDraftChange={setDirectorDraft}
                  editSheet={live.editSheet}
                  locks={live.locks ?? null}
                  lockCopy={live.lockCopy ?? null}
                  {...(live.styling ? { styling: live.styling } : {})}
                  {...(live.parts ? { outfitPhotoRequest } : {})}
                  onSelectedFramesChange={(indices, quote) => {
                    setSelectedFrames(indices);
                    if (quote.isPartialSelection) {
                      setSelectiveCreditsOverride(quote.baseCredits);
                      setSelectivePriceOverride(
                        live.locale === 'ko'
                          ? `${quote.totalKrw.toLocaleString('ko-KR')}원`
                          : `$${(Math.ceil((quote.totalKrw / KRW_PER_USD) * 100) / 100).toFixed(2)}`
                      );
                    } else {
                      setSelectiveCreditsOverride(null);
                      setSelectivePriceOverride(null);
                    }
                  }}
                  disabled={submitting}
                />
              )}

              {/* §3.4.4 · §3.4.9 (S2): what the template decides, right above the button and outside the folding panel. */}
              {live.parts && (
                <TemplatePartsCard
                  rows={live.parts.rows}
                  all={live.parts.all}
                  copy={live.parts.copy}
                  choices={styleChoices}
                  {...(monthly || live.editsClosed ? {} : { onChoose: (part: OwnStylePart, choice: StyleChoice) => setStyleChoices((current) => ({ ...current, [part]: choice })) })}
                  overridden={overriddenParts}
                  mineBlocked={mineBlocked}
                  outfitPhoto={{
                    open: !editorOpen && !live.editsClosed && !locksFromPublic(live.locks).refs.includes('look_ref'),
                    attached: Boolean(directorDraft.slotFiles.look_ref),
                    onAdd: () => setOutfitPhotoRequest((n) => n + 1),
                  }}
                  disabled={submitting}
                />
              )}

              <div className="mt-auto pt-6">
                {/* The store binary's credit sheet belongs to single orders: it exists only while those are on sale
                    (`singlePurchaseOpen`), never beside the monthly plans, and its words come from the dictionary. */}
                {nativeStoreActive && singlePurchaseAvailable && labels.nativeCredits && chosen && !monthly && (() => {
                  const koMatch = /([\d,]+)\s*원/.exec(chosenPrice);
                  const usdMatch = /\$([\d.]+)/.exec(chosenPrice);
                  const estimatedKrw = koMatch?.[1]
                    ? Number(koMatch[1].replace(/,/g, ''))
                    : usdMatch?.[1]
                      ? Math.round(Number(usdMatch[1]) * KRW_PER_USD)
                      : 1900;
                  const creditsNeeded = creditsRequiredForKrw(estimatedKrw);
                  const isKo = live?.locale !== 'en';
                  return (
                    <div
                      data-native-iap-sheet={effectiveStorePlatform}
                      className="mb-4 rounded-[20px] border border-[#ECECEF] bg-[#F6F6F7] p-4 text-[#09090B]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#CC1573]">{labels.nativeCredits.badge}</span>
                        <span className="font-mono text-xs font-bold tabular-nums">
                          {interpolate(labels.nativeCredits.needed, { credits: formatCount(creditsNeeded, isKo ? 'ko' : 'en') })}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#52525B]" style={{ wordBreak: 'keep-all' }}>
                        {labels.nativeCredits.body}
                      </p>
                      <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                        {STORE_IAP_PACKS.map((pack) => (
                          <div
                            key={pack.productId}
                            data-iap-sku={pack.productId}
                            className="rounded-lg border border-[#E4E4E7] bg-white px-2.5 py-2 text-[0.72rem]"
                          >
                            <p className="font-semibold text-[#09090B]">
                              {isKo ? pack.labelKo : pack.labelEn}
                            </p>
                            <p className="mt-0.5 font-mono text-[0.68rem] text-[#52525B] tabular-nums">
                              {pack.retailKrw.toLocaleString('ko-KR')}원
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
                {subscriptionAvailable && subscriptionCopy && <label className="mb-5 flex cursor-pointer items-start gap-3 text-sm leading-relaxed"><input data-subscription-own-face-consent type="checkbox" checked={ownFaceConsent} disabled={submitting} onChange={event => setOwnFaceConsent(event.target.checked)} className="mt-1 size-4 shrink-0 accent-black" /><span>{subscriptionCopy.studioConsent}</span></label>}
                {identityBlocked && live && (
                  <p data-identity-notice={identity} className="mb-3 border border-accent px-4 py-3 text-[0.9rem] leading-relaxed">
                    {identity === 'pending' ? live.labels.identityPending : live.labels.identityNotice}
                  </p>
                )}
                {live.templateLook && <LookMismatch template={live.templateLook.look} note={live.templateLook.note} className="mb-3" />}
                {mobileCreditAlertOpen && (
                  <div
                    role="alertdialog"
                    aria-modal="false"
                    data-mobile-credit-alert
                    className="mb-3 rounded-[18px] border border-[#09090B] bg-[#09090B] p-4 text-white"
                  >
                    <p className="text-xs font-bold">
                      {live.locale === 'en' ? 'Confirm final credit usage' : '최종 크레딧 소모 안내'}
                    </p>
                    <p className="mt-1.5 text-xs leading-relaxed text-white/80">
                      {live.locale === 'en'
                        ? `Your custom edits may adjust the video to ${directorDraft.estimatedSeconds ?? chosen?.runtime ?? '10'}s. Estimated final usage: ${directorDraft.estimatedCredits ?? activeCredits ?? '-'} cr.`
                        : `추가 수정 요청과 첨부 레퍼런스에 따라 영상 길이가 약 ${directorDraft.estimatedSeconds ?? (Number(chosen?.runtime) > 0 ? chosen?.runtime : '10')}초로 조정될 수 있습니다. 최종 예상 소모량은 ${typeof (directorDraft.estimatedCredits ?? activeCredits) === 'number' ? `${(directorDraft.estimatedCredits ?? activeCredits)!.toLocaleString('ko-KR')}크레딧` : chosenPrice}입니다.`}
                    </p>
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        data-mobile-credit-confirm
                        disabled={submitting}
                        onClick={() => {
                          setMobileCreditAlertOpen(false);
                          void submitLive();
                        }}
                        className="inline-flex min-h-10 flex-1 items-center justify-center rounded-full bg-[#FF58AE] px-4 text-xs font-bold text-[#09090B]"
                      >
                        {live.locale === 'en' ? 'Confirm & make' : '확인 후 만들기'}
                      </button>
                      <button
                        type="button"
                        data-mobile-credit-cancel
                        disabled={submitting}
                        onClick={() => setMobileCreditAlertOpen(false)}
                        className="inline-flex min-h-10 items-center justify-center rounded-full border border-white/25 px-3.5 text-xs font-medium text-white/85"
                      >
                        {live.locale === 'en' ? 'Cancel' : '취소'}
                      </button>
                    </div>
                  </div>
                )}
                <button
                  ref={payRef}
                  type="button"
                  data-pay-cta
                  disabled={!selfieReady || !castReady || !textInputsReady || selfieEditing || !chosen || submitting || (subscriptionAvailable && !ownFaceConsent) || (monthly && (edit.references.length > 0 && (!edit.referencesConsent || !edit.editText.trim())))}
                  aria-describedby={selfieReady && castReady && textInputsReady ? undefined : 'studio-cta-hint'}
                  onClick={() => {
                    const hasCustomEdits =
                      Boolean(directorDraft.directorSpec) ||
                      Object.keys(directorDraft.slotFiles).length > 0 ||
                      Boolean(directorDraft.customAudioFile);
                    const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 768;
                    if (isMobileViewport && hasCustomEdits && !mobileCreditAlertOpen) {
                      setMobileCreditAlertOpen(true);
                      return;
                    }
                    void submitLive();
                  }}
                  data-make-cta="card"
                  className="flex min-h-12 w-full items-center justify-center rounded-full bg-[#FF58AE] px-5 py-3 font-label text-[0.9rem] font-bold tracking-[0.06em] text-[#09090B] uppercase transition-colors hover:bg-[#FF389F] disabled:bg-[#ECECEF] disabled:text-[#63636B]"
                >
                  {submitting
                    ? live.labels.submitting
                    : identityBlocked
                      ? live.labels.identityCta
                      : monthly && subscriptionCopy
                        ? subscriptionCopy.studioCreate
                      : !charge
                        ? live.labels.freeCta
                        : chosen
                          ? labels.payCta.replace('{price}', chosenPrice)
                          : labels.payCta}
                </button>
                {nativeStoreActive ? null : (
                  <p className="mt-3 text-sm leading-relaxed text-black/70">{monthly && subscriptionCopy ? subscriptionCopy.studioNote : labels.payNote}</p>
                )}
                {liveError && (
                  <p data-live-error role="alert" className="mt-2 text-sm text-accent">
                    {liveError}
                  </p>
                )}
                {needs.selfie && !chosenSelfie && (
                  <p id="studio-cta-hint" data-studio-hint className="mt-2 text-sm text-accent">
                    {selfie ? live.selfie?.needChoice ?? labels.needPhoto : live.selfie?.needSelfie ?? labels.needPhoto}
                  </p>
                )}
                {selfieReady && live.cast && castPhotoHint(needs, castPhotos, live.cast, askAdult) && (
                  <p id="studio-cta-hint" data-studio-hint data-cast-hint className="mt-2 text-sm text-accent">
                    {castPhotoHint(needs, castPhotos, live.cast, askAdult)}
                  </p>
                )}
                {selfieReady && castReady && !textInputsReady && (
                  <p id="studio-cta-hint" data-studio-hint data-text-input-hint className="mt-2 text-sm text-accent">
                    {!textInputCheck.ok && textInputCheck.code === 'text_input_required'
                      ? (labels.textInputs?.needRequired ?? live.labels.errors.text_input_required)
                      : (labels.textInputs?.invalidLatin ?? live.labels.errors.text_input_invalid)}
                  </p>
                )}
                {subscriptionAvailable && photo && !ownFaceConsent && subscriptionCopy && <p className="mt-2 text-xs text-accent">{subscriptionCopy.studioConsentHint}</p>}
                {monthly && edit.references.length > 0 && !edit.editText.trim() && subscriptionCopy && <p className="mt-2 text-xs text-accent">{subscriptionCopy.studioNeedEditText}</p>}
              </div>
            </>
          )}
        </div>
      </div>
      {sticky}
    </section>
  );
}

/**
 * The phone's sticky make bar (docs/PLATFORM-2.0.md §3.2-2, §15.3-1): price and the one CTA at the
 * thumb while the make card is off screen. Under 768px only, clear of the home indicator (`pb-safe`),
 * and it declares `data-hide-tabs` so the installed app's bottom tabs step aside for it
 * (components/app/bottom-tabs.tsx). It slides away while the studio (the card's photo and button
 * area) is on screen, so it never covers the card's own buttons (the 2026-10-07 rule: nothing fixed
 * over the pay button) yet still shows on a first screen that reaches only the price. Pressing it
 * scrolls the studio into view and hands the focus to the first thing to press there.
 */
function MakeStickyBar({ price, label, studioRef, phaseKey }: { price: string | null; label: string | undefined; studioRef: React.RefObject<HTMLElement | null>; phaseKey: string }) {
  const [cardInView, setCardInView] = useState(false);
  // The studio element changes with the phase (skeleton → signed out / closed / live): `phaseKey`
  // re-runs this after each commit, when the ref already points at the current one.
  useEffect(() => {
    const target = studioRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setCardInView(entry?.isIntersecting ?? false), { rootMargin: '0px 0px -72px 0px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [studioRef, phaseKey]);

  const go = (event: React.MouseEvent<HTMLAnchorElement>) => {
    const area = studioRef.current;
    if (!area) return;
    event.preventDefault();
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    area.scrollIntoView({ block: 'start', behavior: reduced ? 'instant' : 'smooth' });
    const target = area.querySelector<HTMLElement>(MAKE_FOCUS) ?? area;
    target?.focus({ preventScroll: true });
    if (window.location.hash !== '#make') window.history.replaceState(null, '', '#make');
  };

  if (!label) return null;
  return (
    <div
      data-make-sticky
      data-hide-tabs
      data-make-sticky-state={cardInView ? 'away' : 'shown'}
      aria-hidden={cardInView ? 'true' : undefined}
      inert={cardInView ? true : undefined}
      className={[
        'fixed inset-x-0 bottom-0 z-40 border-t border-hairline bg-surface/95 px-4 pt-3 pb-safe backdrop-blur md:hidden',
        'transition-transform duration-200 ease-out motion-reduce:transition-none',
        cardInView ? 'translate-y-full' : 'translate-y-0',
      ].join(' ')}
    >
      <div className="mx-auto flex max-w-xl items-center gap-4">
        {price && <p data-make-sticky-price className="shrink-0 font-display text-[1.35rem] leading-none font-black tabular-nums">{price}</p>}
        <a href="#make" data-make-cta="sticky" onClick={go} className="flex min-h-12 flex-1 items-center justify-center rounded-full bg-[#FF58AE] px-4 font-label text-[0.85rem] font-bold tracking-[0.06em] text-[#09090B] uppercase transition-colors hover:bg-[#FF389F]">{label}</a>
      </div>
    </div>
  );
}
