'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import type { Dictionary } from '@/messages/en';
import { interpolate } from '@/lib/i18n/format';
import { RecipePricingError, isRoyalty, quoteRecipeBase, ROYALTY_DEFAULT_KRW, ROYALTY_MAX_KRW, ROYALTY_STEP_KRW } from '@/lib/recipes/pricing';
import { makeEarning } from '@/lib/twings/template-price';
import {
  engineStepPrompt,
  exportRecipe,
  INTRO_MAX,
  MAX_RECIPE_BYTES,
  MAX_VIDEO_SEGMENTS,
  OUTRO_MAX,
  PARTNER_SLOT,
  parseRecipe,
  PET_SLOT,
  recipeMedium,
  SELFIE_SLOT,
  type Recipe,
  type RecipeGuideStep,
  type RecipeIssue,
} from '@/lib/recipes/schema';
import { EDITOR_CASTS, type EditorCast } from '@/lib/recipes/editor-casts';
import { verifiedPromptCharLimit } from '@/lib/engines/prompt-limits';
import { sanitizeMakerPostProcessSpec } from '@/lib/recipes/post-process';
import type { MakerCopilotPatch } from '@/lib/makers/format-ai-contract';
import type { PostProcessSpec } from '@/lib/renders/post-process-contract';
import { toTemplateAudience, type TemplateAudience } from '@/lib/template-look/look';
import { BUTTON, BUTTON_OUTLINE, FIELD, HINT, PANEL } from '@/components/creators/styles';
import { KeyframePicker } from './keyframe-picker';
import type { VideoKeyframe } from '@/lib/prompts/keyframes';
import { imageTestRecipe } from '@/lib/recipes/test-render';
import { guideDraftsToGuideInput, guideFromRecipe, type GuideCardDraft } from './guide-editor';
import { RecipeStepsWorkbench } from './recipe-steps-workbench';
import { FormatCopilotPanel } from './format-copilot-panel';
import { FormatPostProcessCard } from './format-post-process-card';
import { buildTwoPanelGarmentSheetPrompt } from '@/lib/recipes/sota-compile-guard';
import { importVideoCreatorManifest } from '@/lib/recipes/manifest-import';
import { templateChatStudioEn, templateChatStudioKo } from '@/messages/template-chat-studio';
import { TemplateChatWorkbench, type TemplateChatEngineOption } from './template-chat-workbench';
import { ImportWorksModal, type ImportedPersonalPayload } from './import-works-modal';
import { captureVideoFrameDataUrl, compressPosterImageDataUrl } from './video-poster-capture';
import { maskOutfitFaceHairGreyInBrowser } from './outfit-grey-mask';

/**
 * TWINGS Creator Format Studio (`components/recipes/recipe-editor.tsx`):
 * 3-step visual builder on the left (1. Basics & result -> 2. References & steps -> 3. Test, pricing & publish)
 * + sticky right sidebar hosting AI Workflow Copilot and live Template Preview.
 */

type Copy = Dictionary['makerRecipe'];
export type EditorMedium = 'video' | 'image' | 'carousel';
export interface EngineOption { id: string; label: string; kind: 'image' | 'video'; minDuration?: number; maxDuration?: number; resolutions?: string[] }
export interface EditorFile { id: string; role: 'reference' | 'example'; kind: 'image' | 'video' | 'audio'; mime: string; containsPerson?: boolean }
export interface EditorTest { id: string; status: string; errorCode: string | null; outputs: number; createdAt: string }
export interface EditorDraft {
  status: 'draft' | 'submitted' | 'accepted' | 'rejected';
  title: string;
  titleKo: string | null;
  look?: TemplateAudience;
  recipe: unknown;
  exampleUrl: string | null;
  disclosure: { prompts: boolean; assets: boolean };
  presentation: 'make-first' | 'story-first';
  royaltyKrw: number;
  testRendersUsed: number;
  files: EditorFile[];
  tests: EditorTest[];
  revisionOf: string | null;
  keyframes?: VideoKeyframe[] | null;
  postProcessSpec?: PostProcessSpec | null;
  templateSlug?: string | null;
}
interface StepState { kind: 'image' | 'video'; engine: string; text: string; aspect: string; duration: number; resolution: '720p' | '1080p'; note?: string }
export interface RecipeNotes { intro: string; outro: string }
export interface VideoOutputOptions {
  useStitchedSegments?: boolean;
  audioRefIndex?: number | null;
  audioStartSeconds?: number;
  extras?: {
    hasDialogue?: boolean;
    options?: Recipe['options'];
    dialogue?: Recipe['dialogue'];
  };
}

interface StudioSnapshot {
  title: string;
  titleKo: string;
  medium: EditorMedium;
  look: TemplateAudience;
  steps: StepState[];
  notes: RecipeNotes;
  useStitchedSegments: boolean;
  audioRefIndex: number | null;
  audioStartSeconds: number;
  postProcessSpec: PostProcessSpec | null;
}

const ACTIONS = '/api/makers/formats';
const PENDING = new Set(['held', 'queued', 'running']);
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
};

function inferUploadMime(file: File): string {
  if (file.type) return file.type.toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return EXT_TO_MIME[ext] ?? 'application/octet-stream';
}

export function RecipeEditor({
  copy,
  formatId,
  draft,
  engines,
  aspects,
  hasSelfie,
  selfieHref,
  workspaceHref,
  testLimit,
  revisionOf,
  locale,
  selfPublish = false,
  company = false,
  casts = ['solo'],
}: {
  copy: Copy;
  formatId: string;
  draft: EditorDraft | null;
  engines: EngineOption[];
  aspects: { image: string[]; video: string[] };
  hasSelfie: boolean;
  selfieHref: string;
  workspaceHref: string;
  testLimit: number;
  revisionOf?: string;
  locale: string;
  selfPublish?: boolean;
  company?: boolean;
  casts?: readonly EditorCast[];
}) {
  const sCopy = copy.studio;
  const chatCopy = locale === 'en' ? templateChatStudioEn : templateChatStudioKo;
  const imageEngines = engines.filter((e) => e.kind === 'image');
  const videoEngines = engines.filter((e) => e.kind === 'video');
  const label = useMemo(
    () => ({
      selfie: `[${copy.selfieLabel}]`,
      pet: `[${copy.petLabel}]`,
      partner: `[${copy.partnerLabel}]`,
      reference: (n: number) => `[${interpolate(copy.referenceLabel, { n: String(n) })}]`,
      step: (n: number) => `[${interpolate(copy.stepResultLabel, { n: String(n) })}]`,
    }),
    [copy],
  );
  const newStep = useCallback(
    (kind: 'image' | 'video', preferredId?: string): StepState => {
      const pool = kind === 'image' ? imageEngines : videoEngines;
      const preferred =
        (preferredId ? pool.find((e) => e.id === preferredId) : undefined) ??
        pool.find((e) => e.id === (kind === 'video' ? 'happywan' : 'seedream-5.5')) ??
        pool[0]!;
      return {
        kind,
        engine: preferred.id,
        text: '',
        aspect: kind === 'image' ? aspects.image[0]! : aspects.video[0]!,
        duration: kind === 'video' ? Math.min(5, preferred.maxDuration ?? 5) : 5,
        resolution: '720p',
      };
    },
    [imageEngines, videoEngines, aspects],
  );

  const [files, setFiles] = useState<EditorFile[]>(draft?.files ?? []);
  const references = files.filter((f) => f.role === 'reference');
  const audioReferences = references
    .map((file, i) => ({ file, index: i + 1 }))
    .filter((entry) => entry.file.kind === 'audio');
  const exampleFile = files.find((f) => f.role === 'example') ?? null;

  const [initial] = useState(() => fromRecipe(draft?.recipe, draft?.files ?? [], label));
  const [medium, setMedium] = useState<EditorMedium>(initial?.medium ?? 'video');
  const [look, setLook] = useState<TemplateAudience>(toTemplateAudience(draft?.look));
  const [cast, setCast] = useState<EditorCast>(initial?.cast ?? 'solo');
  const offered = EDITOR_CASTS.filter((c) => c === 'solo' || casts.includes(c) || c === initial?.cast);
  const [steps, setSteps] = useState<StepState[]>(initial?.steps ?? [newStep('video')]);
  const [notes, setNotes] = useState<RecipeNotes>(initial?.notes ?? { intro: '', outro: '' });
  const [guideCards, setGuideCards] = useState<GuideCardDraft[]>(() => guideFromRecipe(draft?.recipe, draft?.files ?? [], label));
  const [useStitchedSegments, setUseStitchedSegments] = useState<boolean>(initial?.useStitchedSegments ?? false);
  const [audioRefIndex, setAudioRefIndex] = useState<number | null>(initial?.audioRefIndex ?? null);
  const [audioStartSeconds, setAudioStartSeconds] = useState<number>(initial?.audioStartSeconds ?? 0);
  const [postProcessSpec, setPostProcessSpec] = useState<PostProcessSpec | null>(() =>
    sanitizeMakerPostProcessSpec(draft?.postProcessSpec),
  );

  const [title, setTitle] = useState(draft?.title ?? '');
  const [titleKo, setTitleKo] = useState(draft?.titleKo ?? '');
  const [primaryTitle, setPrimaryTitle] = useState<string>(() =>
    locale === 'ko' ? draft?.titleKo || draft?.title || '' : draft?.title || draft?.titleKo || '',
  );
  const [showCounterpart, setShowCounterpart] = useState<boolean>(() => Boolean(draft?.title && draft?.titleKo));
  const [translating, setTranslating] = useState(false);
  const [translateHint, setTranslateHint] = useState<string | null>(null);
  const counterpartEditedRef = useRef(Boolean(draft?.title && draft?.titleKo));
  const translateReqSeq = useRef(0);

  const [example, setExample] = useState(draft?.exampleUrl ?? '');
  const [disclosure, setDisclosure] = useState(draft?.disclosure ?? { prompts: false, assets: false });
  const [presentation, setPresentation] = useState<'make-first' | 'story-first'>(draft?.presentation ?? 'make-first');
  const [royalty, setRoyalty] = useState(company ? 0 : (draft?.royaltyKrw ?? ROYALTY_DEFAULT_KRW));
  const [priceText, setPriceText] = useState<string | null>(null);
  const [rights, setRights] = useState(draft?.status === 'accepted');
  const [status, setStatus] = useState<EditorDraft['status'] | null>(draft?.status ?? null);
  const [tests, setTests] = useState<EditorTest[]>(draft?.tests ?? []);
  const [used, setUsed] = useState(draft?.testRendersUsed ?? 0);
  const [busy, setBusy] = useState<null | 'save' | 'upload' | 'test' | 'submit' | 'publish' | 'update'>(null);
  const [uploadStage, setUploadStage] = useState<string | null>(null);
  const [dragTarget, setDragTarget] = useState<null | 'example' | 'reference'>(null);
  const [containsPerson, setContainsPerson] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(
    initial?.missingFile ? { tone: 'error', text: copy.importMissingFile } : null,
  );
  const [ready, setReady] = useState(false);
  const [activeStep, setActiveStep] = useState<1 | 2 | 3>(1);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [engineMode, setEngineMode] = useState<'auto' | 'manual'>(() => {
    const first = initial?.steps[initial.steps.length - 1];
    if (!first) return 'auto';
    if (first.kind === 'video' && (first.engine === 'happywan' || first.engine === 'seedance-2.5')) return 'auto';
    if (first.kind === 'image' && (first.engine === 'seedream-5.5' || first.engine === 'gpt-image-2.6-flare' || first.engine === 'gpt-image-2.5-flare')) return 'auto';
    return 'manual';
  });
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [manifestExtras, setManifestExtras] = useState<{
    hasDialogue?: boolean;
    options?: Recipe['options'];
    dialogue?: Recipe['dialogue'];
  } | null>(() => {
    const raw = draft?.recipe as Partial<Recipe> | null | undefined;
    if (!raw || typeof raw !== 'object') return null;
    if (!raw.hasDialogue && !raw.options && !raw.dialogue) return null;
    return {
      ...(raw.hasDialogue ? { hasDialogue: raw.hasDialogue } : {}),
      ...(raw.options ? { options: raw.options } : {}),
      ...(raw.dialogue ? { dialogue: raw.dialogue } : {}),
    };
  });
  const manifestInputRef = useRef<HTMLInputElement | null>(null);
  const [greyMaskOutfitOnUpload, setGreyMaskOutfitOnUpload] = useState(false);
  const [capturedPoster, setCapturedPoster] = useState<{ dataUrl: string; auto: boolean } | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<StudioSnapshot | null>(null);
  const textareas = useRef<Array<HTMLTextAreaElement | null>>([]);
  useEffect(() => setReady(true), []);

  const isPublished = status === 'accepted';
  const editable = status === null || status === 'draft' || isPublished;
  const videoStepCount = steps.filter((s) => s.kind === 'video').length;
  const effectiveAudioRefIndex =
    audioRefIndex && references[audioRefIndex - 1]?.kind === 'audio' ? audioRefIndex : null;
  const totalVideoDuration = useMemo(
    () =>
      steps.filter((s) => s.kind === 'video').reduce((sum, step) => sum + step.duration, 0) || 10,
    [steps],
  );

  const recipe = useMemo(
    () =>
      toRecipe(steps, medium, references, label, notes, cast, guideDraftsToGuideInput(guideCards), {
        useStitchedSegments: useStitchedSegments || videoStepCount > 1,
        audioRefIndex: effectiveAudioRefIndex,
        audioStartSeconds,
        ...(manifestExtras ? { extras: manifestExtras } : {}),
      }),
    [steps, medium, references, label, notes, cast, guideCards, useStitchedSegments, videoStepCount, effectiveAudioRefIndex, audioStartSeconds, manifestExtras],
  );

  const checked = useMemo(() => parseRecipe(recipe), [recipe]);
  const effectiveRoyalty = company ? 0 : royalty;
  const quote = useMemo(() => {
    if (!checked.ok || !isRoyalty(effectiveRoyalty)) return null;
    try {
      return quoteRecipeBase(checked.recipe, effectiveRoyalty);
    } catch (error) {
      if (error instanceof RecipePricingError) return null;
      throw error;
    }
  }, [checked, effectiveRoyalty]);

  const won = (n: number) => interpolate(copy.royaltyValue, { amount: n.toLocaleString(locale === 'ko' ? 'ko-KR' : 'en-US') });
  const typed = priceText === null ? null : Number(priceText);
  const priceIssue =
    !company && quote && typed !== null
      ? typed < quote.floorKrw
        ? interpolate(copy.priceTooLow, { amount: won(quote.floorKrw) })
        : typed > quote.floorKrw + ROYALTY_MAX_KRW
          ? interpolate(copy.priceTooHigh, { amount: won(quote.floorKrw + ROYALTY_MAX_KRW) })
          : typed % ROYALTY_STEP_KRW
            ? copy.priceStep
            : null
      : null;
  const earning = quote ? makeEarning({ medium: quote.medium, providerUsd: quote.providerUsd, priceKrw: quote.proposedKrw, company }) : null;
  function changePrice(text: string) {
    if (company) return;
    setPriceText(text);
    const value = Number(text);
    if (quote && text.trim() && isRoyalty(value - quote.floorKrw)) setRoyalty(value - quote.floorKrw);
  }

  const translateTitleNow = useCallback(
    async (rawText: string, force = false): Promise<{ titleEn: string; titleKo: string } | null> => {
      const trimmed = rawText.trim();
      if (trimmed.length < 2) return null;
      if (!force && counterpartEditedRef.current) return null;
      const seq = ++translateReqSeq.current;
      setTranslating(true);
      setTranslateHint(null);
      try {
        const res = await fetch(`${ACTIONS}/translate-title`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: trimmed }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          titleEn?: string;
          titleKo?: string;
        };
        if (seq !== translateReqSeq.current) return null;
        if (!res.ok || !body.ok || !body.titleEn || !body.titleKo) {
          setTranslateHint(sCopy.translateFallbackHint);
          return null;
        }
        setTitle(body.titleEn);
        setTitleKo(body.titleKo);
        setShowCounterpart(true);
        setTranslateHint(sCopy.translatedNote);
        return { titleEn: body.titleEn, titleKo: body.titleKo };
      } catch {
        setTranslateHint(sCopy.translateFallbackHint);
        return null;
      } finally {
        if (seq === translateReqSeq.current) setTranslating(false);
      }
    },
    [sCopy.translateFallbackHint, sCopy.translatedNote],
  );

  async function handleManifestFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const rawText = await file.text();
      const assetHandlesByKey: Record<string, string> = {};
      references.forEach((ref, idx) => {
        if (ref.kind === 'image') assetHandlesByKey[`ref${idx + 1}`] = ref.id;
      });
      const imported = importVideoCreatorManifest(rawText, { assetHandlesByKey });
      if (!imported.ok) {
        setNotice({ tone: 'error', text: imported.error });
        return;
      }
      setTitle(imported.title);
      setTitleKo(imported.titleKo);
      setPrimaryTitle(locale === 'ko' ? imported.titleKo : imported.title);
      setMedium(recipeMedium(imported.recipe));
      setCast(
        imported.castKind === 'pet'
          ? imported.recipe.slots.selfie
            ? 'pet_with_me'
            : 'pet'
          : imported.castKind === 'couple'
            ? 'couple'
            : 'solo',
      );
      setUseStitchedSegments('segments' in imported.recipe.output);
      setSteps(
        imported.recipe.steps.map((step) => ({
          kind: step.kind,
          engine: step.engine,
          text: step.prompt
            .replace(/\{\{\s*selfie\s*\}\}/g, label.selfie)
            .replace(/\{\{\s*pet\s*\}\}/g, label.pet ?? label.selfie)
            .replace(/\{\{\s*partner\s*\}\}/g, label.partner ?? label.selfie),
          aspect: step.params.aspect,
          duration: step.kind === 'video' ? step.params.duration : 10,
          resolution: step.kind === 'video' ? step.params.resolution : '720p',
          note: step.note ?? '',
        })),
      );
      setManifestExtras(
        imported.recipe.hasDialogue || imported.recipe.options || imported.recipe.dialogue
          ? {
              ...(imported.recipe.hasDialogue ? { hasDialogue: imported.recipe.hasDialogue } : {}),
              ...(imported.recipe.options ? { options: imported.recipe.options } : {}),
              ...(imported.recipe.dialogue ? { dialogue: imported.recipe.dialogue } : {}),
            }
          : null,
      );
      const missingSummary =
        imported.missingAssets.length > 0
          ? locale === 'ko'
            ? ` · 참조 에셋 ${imported.missingAssets.length}개를 업로드해 연결해 주세요.`
            : ` · Upload ${imported.missingAssets.length} reference asset(s) to bind.`
          : '';
      setNotice({
        tone: 'ok',
        text:
          (locale === 'ko'
            ? `매니페스트(${imported.recipe.steps.length}개 스텝)를 불러왔습니다`
            : `Imported manifest (${imported.recipe.steps.length} step(s))`) + missingSummary,
      });
    } catch {
      setNotice({ tone: 'error', text: locale === 'ko' ? '매니페스트 파일을 읽지 못했습니다.' : 'Could not read manifest file.' });
    }
  }

  function handlePrimaryTitleChange(val: string) {
    setPrimaryTitle(val);
    const hasHangul = /[가-힣]/.test(val);
    if (hasHangul) {
      setTitleKo(val);
    } else {
      setTitle(val);
    }
  }

  const primaryIsKorean = /[가-힣]/.test(primaryTitle);

  useEffect(() => {
    const trimmed = primaryTitle.trim();
    if (!ready || !editable || trimmed.length < 2 || counterpartEditedRef.current) return;
    const hasHangul = /[가-힣]/.test(trimmed);
    const counterpartMissing = hasHangul ? title.trim().length < 2 : titleKo.trim().length < 2;
    if (!counterpartMissing) return;
    const handle = window.setTimeout(() => {
      void translateTitleNow(trimmed);
    }, 750);
    return () => window.clearTimeout(handle);
  }, [primaryTitle, title, titleKo, ready, editable, translateTitleNow]);

  const errorText = (code: unknown) =>
    copy.errors[(typeof code === 'string' ? code : 'unavailable') as keyof Copy['errors']] ?? copy.errors.unavailable;

  async function post(body: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    try {
      const response = await fetch(ACTIONS, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (response.ok) return result;
      setNotice({ tone: 'error', text: errorText(result.code) });
    } catch {
      setNotice({ tone: 'error', text: copy.errors.unavailable });
    }
    return null;
  }

  async function resolveTitlesForSubmit(): Promise<{ enTitle: string; koTitle: string } | null> {
    let resolvedEn = title.trim();
    let resolvedKo = titleKo.trim();
    const rawPrimary = primaryTitle.trim();

    if (rawPrimary.length >= 2 && (resolvedEn.length < 3 || resolvedKo.length < 1)) {
      const translated = await translateTitleNow(rawPrimary, false);
      if (translated) {
        resolvedEn = translated.titleEn.trim();
        resolvedKo = translated.titleKo.trim();
      }
    }
    if (resolvedEn.length < 3 && resolvedKo.length >= 3) {
      resolvedEn = resolvedKo;
      setTitle(resolvedKo);
    }
    if (resolvedEn.length < 3 && rawPrimary.length >= 3) {
      resolvedEn = rawPrimary;
      setTitle(rawPrimary);
    }
    if (resolvedEn.length < 3) {
      setNotice({ tone: 'error', text: copy.errors.title_required });
      setActiveStep(1);
      return null;
    }
    return { enTitle: resolvedEn, koTitle: resolvedKo };
  }

  async function save(quiet = false): Promise<boolean> {
    if (!editable) return true;
    if (isPublished) return true;
    if (priceIssue) {
      setNotice({ tone: 'error', text: priceIssue });
      return false;
    }
    const resolved = await resolveTitlesForSubmit();
    if (!resolved) return false;
    const cleanPostProcess = medium === 'video' ? sanitizeMakerPostProcessSpec(postProcessSpec) : null;
    const ok = await post({
      action: 'save',
      id: formatId,
      title: resolved.enTitle,
      titleKo: resolved.koTitle,
      look,
      recipe,
      example: example.trim(),
      disclosure,
      presentation,
      royalty: effectiveRoyalty,
      postProcessSpec: cleanPostProcess,
      ...(revisionOf ?? draft?.revisionOf ? { revisionOf: revisionOf ?? draft?.revisionOf } : {}),
    });
    if (!ok) return false;
    setStatus('draft');
    if (!quiet) setNotice({ tone: 'ok', text: copy.saved });
    return true;
  }

  async function updatePublished() {
    if (!isPublished) return;
    if (priceIssue) {
      setNotice({ tone: 'error', text: priceIssue });
      return;
    }
    const resolved = await resolveTitlesForSubmit();
    if (!resolved) return;
    const cleanPostProcess = medium === 'video' ? sanitizeMakerPostProcessSpec(postProcessSpec) : null;
    await run('update', async () => {
      const result = await post({
        action: 'updatePublished',
        id: formatId,
        title: resolved.enTitle,
        titleKo: resolved.koTitle,
        look,
        recipe,
        example: example.trim(),
        disclosure,
        presentation,
        royalty: effectiveRoyalty,
        postProcessSpec: cleanPostProcess,
        ...(capturedPoster?.dataUrl ? { posterDataUrl: capturedPoster.dataUrl } : {}),
      });
      if (result) {
        setNotice({ tone: 'ok', text: copy.updatedPublished });
      }
    });
  }

  async function run<T>(kind: NonNullable<typeof busy>, task: () => Promise<T>) {
    if (busy) return;
    setBusy(kind);
    setNotice(null);
    try {
      await task();
    } finally {
      setBusy(null);
    }
  }

  async function uploadSingleFile(role: 'reference' | 'example', rawFile: File): Promise<EditorFile | null> {
    const file =
      role === 'reference' && greyMaskOutfitOnUpload && rawFile.type.startsWith('image/')
        ? await maskOutfitFaceHairGreyInBrowser(rawFile, 32)
        : rawFile;
    const mime = inferUploadMime(file);
    const refPerson = role === 'reference' && containsPerson;
    const draftTitle = title.trim() || titleKo.trim() || undefined;
    const draftTitleKo = titleKo.trim() || undefined;
    const draftMedium: 'image' | 'video' = medium === 'video' ? 'video' : 'image';
    setUploadStage(sCopy.uploadPreparing);
    const presignRes = await fetch(`${ACTIONS}/${formatId}/files/presign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role,
        mime,
        bytes: file.size,
        ...(draftTitle ? { title: draftTitle } : {}),
        ...(draftTitleKo ? { titleKo: draftTitleKo } : {}),
        look,
        medium: draftMedium,
      }),
    });
    const presignData = (await presignRes.json().catch(() => ({}))) as {
      mode?: 'presigned' | 'direct';
      uploadId?: string;
      uploadUrl?: string;
      mime?: string;
      code?: string;
    };
    if (!presignRes.ok) {
      setNotice({ tone: 'error', text: errorText(presignData.code) });
      return null;
    }

    let uploaded: EditorFile | undefined;
    if (presignData.mode === 'presigned' && presignData.uploadUrl && presignData.uploadId) {
      const putRes = await fetch(presignData.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': presignData.mime || mime },
        body: file,
      });
      if (!putRes.ok) {
        setNotice({ tone: 'error', text: copy.errors.unavailable });
        return null;
      }
      setUploadStage(sCopy.uploadFinalizing);
      const completeRes = await fetch(`${ACTIONS}/${formatId}/files/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uploadId: presignData.uploadId,
          role,
          mime: presignData.mime || mime,
          containsPerson: refPerson,
        }),
      });
      const completeData = (await completeRes.json().catch(() => ({}))) as { file?: EditorFile; code?: string };
      if (!completeRes.ok || !completeData.file) {
        setNotice({ tone: 'error', text: errorText(completeData.code) });
        return null;
      }
      uploaded = completeData.file;
    } else {
      const params = new URLSearchParams({ role, look, medium: draftMedium });
      if (refPerson) params.set('containsPerson', '1');
      if (draftTitle) params.set('title', draftTitle);
      if (draftTitleKo) params.set('titleKo', draftTitleKo);
      const directRes = await fetch(`${ACTIONS}/${formatId}/files?${params.toString()}`, {
        method: 'POST',
        headers: { 'Content-Type': mime },
        body: file,
      });
      const directData = (await directRes.json().catch(() => ({}))) as { file?: EditorFile; code?: string };
      if (!directRes.ok || !directData.file) {
        setNotice({ tone: 'error', text: errorText(directData.code) });
        return null;
      }
      uploaded = directData.file;
    }

    if (uploaded) {
      setFiles((current) =>
        [...current.filter((f) => role === 'reference' || f.role !== 'example'), uploaded!].filter(
          (f, i, all) => all.findIndex((g) => g.id === f.id) === i,
        ),
      );
      if (status === null) setStatus('draft');
      if (role === 'example' && file.type.startsWith('video/')) {
        void captureVideoFrameDataUrl(file, 0.15).then((shot) => {
          if (shot) setCapturedPoster({ dataUrl: shot.dataUrl, auto: true });
        });
      }
      return uploaded;
    }
    return null;
  }

  async function attachFromCopilot(
    file: File,
    role: 'reference' | 'example',
  ): Promise<{ id: string; kind: 'image' | 'video' | 'audio'; mime: string } | null> {
    if (disabled || busy) return null;
    try {
      const saved = await uploadSingleFile(role, file);
      return saved ? { id: saved.id, kind: saved.kind, mime: saved.mime } : null;
    } catch {
      setNotice({ tone: 'error', text: copy.errors.unavailable });
      return null;
    } finally {
      setUploadStage(null);
    }
  }

  async function promoteExistingAssetToExample(assetId: string) {
    if (disabled || busy) return;
    const found = files.find((f) => f.id === assetId);
    if (!found || found.kind === 'audio') return;
    await run('upload', async () => {
      try {
        const res = await fetch(`/api/makers/files/${assetId}`);
        if (!res.ok) {
          setNotice({ tone: 'error', text: copy.errors.unavailable });
          return;
        }
        const blob = await res.blob();
        const ext =
          found.mime === 'video/quicktime'
            ? 'mov'
            : found.kind === 'video'
              ? 'mp4'
              : found.mime === 'image/png'
                ? 'png'
                : found.mime === 'image/webp'
                  ? 'webp'
                  : 'jpg';
        const file = new File([blob], `example.${ext}`, { type: found.mime });
        await uploadSingleFile('example', file);
      } catch {
        setNotice({ tone: 'error', text: copy.errors.unavailable });
      } finally {
        setUploadStage(null);
      }
    });
  }

  async function promoteTestResultToExample(testRenderId: string) {
    if (disabled || busy) return;
    await run('upload', async () => {
      try {
        const res = await fetch(`/api/makers/renders/${testRenderId}/0`);
        if (!res.ok) {
          setNotice({ tone: 'error', text: copy.errors.unavailable });
          return;
        }
        const contentType = res.headers.get('content-type')?.split(';')[0]?.trim() || 'image/png';
        const blob = await res.blob();
        const ext =
          contentType === 'video/mp4'
            ? 'mp4'
            : contentType === 'image/jpeg'
              ? 'jpg'
              : contentType === 'image/webp'
                ? 'webp'
                : 'png';
        const file = new File([blob], `test-result.${ext}`, { type: contentType });
        await uploadSingleFile('example', file);
      } catch {
        setNotice({ tone: 'error', text: copy.errors.unavailable });
      } finally {
        setUploadStage(null);
      }
    });
  }

  async function uploadFiles(role: 'reference' | 'example', picked: File[]) {
    if (!picked.length) return;
    await run('upload', async () => {
      try {
        const list = role === 'example' ? [picked[0]!] : picked;
        for (const file of list) {
          await uploadSingleFile(role, file);
        }
      } catch {
        setNotice({ tone: 'error', text: copy.errors.unavailable });
      } finally {
        setUploadStage(null);
      }
    });
  }

  function handleFileInput(role: 'reference' | 'example', event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = '';
    void uploadFiles(role, picked);
  }

  function handleDrop(role: 'reference' | 'example', event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragTarget(null);
    if (disabled || busy) return;
    const picked = Array.from(event.dataTransfer?.files ?? []);
    void uploadFiles(role, picked);
  }

  async function removeFile(id: string) {
    await run('upload', async () => {
      if (await post({ action: 'deleteFile', id: formatId, file: id })) {
        setFiles((current) => current.filter((f) => f.id !== id));
      }
    });
  }

  const refreshTests = useCallback(async () => {
    try {
      const response = await fetch(`${ACTIONS}?id=${formatId}`, { cache: 'no-store' });
      if (!response.ok) return;
      const result = (await response.json()) as {
        tests?: EditorTest[];
        testRendersUsed?: number;
        status?: EditorDraft['status'];
      };
      if (result.tests) setTests(result.tests);
      if (typeof result.testRendersUsed === 'number') setUsed(result.testRendersUsed);
      if (result.status) setStatus(result.status);
    } catch {
      /* Polls again on next interval. */
    }
  }, [formatId]);

  useEffect(() => {
    if (!tests.some((t) => PENDING.has(t.status))) return;
    const timer = window.setInterval(() => void refreshTests(), 8000);
    return () => window.clearInterval(timer);
  }, [tests, refreshTests]);

  async function testRender() {
    await run('test', async () => {
      if (!(await save(true))) return;
      if (await post({ action: 'test', id: formatId })) await refreshTests();
    });
  }

  async function publish() {
    await run('publish', async () => {
      if (!(await save(true))) return;
      const result = await post({
        action: 'publish',
        id: formatId,
        rights: true,
        ...(capturedPoster?.dataUrl ? { posterDataUrl: capturedPoster.dataUrl } : {}),
      });
      if (result && typeof result.slug === 'string') window.location.assign(`/${locale}/t/${result.slug}`);
    });
  }

  async function submit() {
    await run('submit', async () => {
      if (!(await save(true))) return;
      if (await post({ action: 'submit', id: formatId, rights: true })) window.location.assign(`${workspaceHref}?ok=format`);
    });
  }

  function exportJson() {
    const blob = new Blob([exportRecipe(recipe)], { type: 'application/json' });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = `twings-recipe-${formatId.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(href);
  }

  async function importJson(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || file.size > MAX_RECIPE_BYTES) {
      if (file) setNotice({ tone: 'error', text: copy.importFailed });
      return;
    }
    const text = await file.text();
    const loaded = fromRecipe(text, files, label);
    if (!loaded) {
      setNotice({ tone: 'error', text: copy.importFailed });
      return;
    }
    setMedium(loaded.medium);
    setSteps(loaded.steps);
    setNotes(loaded.notes);
    setCast(loaded.cast);
    setUseStitchedSegments(loaded.useStitchedSegments);
    setAudioRefIndex(loaded.audioRefIndex);
    setAudioStartSeconds(loaded.audioStartSeconds);
    setGuideCards(guideFromRecipe(text, files, label));
    setNotice(loaded.missingFile ? { tone: 'error', text: copy.importMissingFile } : null);
  }

  function changeMedium(next: EditorMedium) {
    setMedium(next);
    if (next !== 'video') {
      setUseStitchedSegments(false);
    }
    setSteps((current) => {
      if (next === 'video') {
        const existingImages = current.filter((s) => s.kind === 'image').slice(0, 1);
        const existingVideos = current.filter((s) => s.kind === 'video');
        return [...existingImages, ...(existingVideos.length ? existingVideos : [newStep('video')])];
      }
      const images = current.filter((s) => s.kind === 'image');
      return next === 'image' ? [images[0] ?? newStep('image')] : images.length ? images.slice(0, 10) : [newStep('image')];
    });
  }

  const update = (index: number, patch: Partial<StepState>) =>
    setSteps((current) => current.map((s, i) => (i === index ? { ...s, ...patch } : s)));

  function insert(index: number, token: string) {
    const area = textareas.current[index];
    const text = steps[index]!.text;
    const start = area?.selectionStart ?? text.length;
    const end = area?.selectionEnd ?? text.length;
    update(index, { text: `${text.slice(0, start)}${token}${text.slice(end)}` });
    requestAnimationFrame(() => {
      area?.focus();
      area?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  function applyCopilotPatch(patch: MakerCopilotPatch) {
    setUndoSnapshot({
      title,
      titleKo,
      medium,
      look,
      steps,
      notes,
      useStitchedSegments,
      audioRefIndex,
      audioStartSeconds,
      postProcessSpec,
    });
    if (patch.title) setTitle(patch.title);
    if (patch.titleKo) setTitleKo(patch.titleKo);
    if (patch.title || patch.titleKo) {
      const nextPrimary = locale === 'ko' ? patch.titleKo || patch.title || primaryTitle : patch.title || patch.titleKo || primaryTitle;
      setPrimaryTitle(nextPrimary);
      if (patch.title && patch.titleKo) {
        setShowCounterpart(true);
        counterpartEditedRef.current = true;
      }
    }
    if (patch.medium) setMedium(patch.medium);
    if (patch.look) setLook(patch.look);
    if (patch.intro !== undefined || patch.outro !== undefined) {
      setNotes((curr) => ({
        intro: patch.intro !== undefined ? patch.intro : curr.intro,
        outro: patch.outro !== undefined ? patch.outro : curr.outro,
      }));
    }
    if (patch.steps?.length) {
      setSteps(
        patch.steps.map((s) => ({
          kind: s.kind,
          engine: s.engine,
          text: s.text,
          aspect: s.aspect,
          duration: s.duration,
          resolution: s.resolution,
          ...(s.note ? { note: s.note } : {}),
        })),
      );
      if (!patch.medium) {
        if (patch.steps.some((s) => s.kind === 'video')) setMedium('video');
        else if (patch.steps.length > 1) setMedium('carousel');
        else setMedium('image');
      }
    }
    if (patch.useStitchedSegments !== undefined) setUseStitchedSegments(patch.useStitchedSegments);
    if (patch.audioRefIndex !== undefined) setAudioRefIndex(patch.audioRefIndex);
    if (patch.audioStartSeconds !== undefined) setAudioStartSeconds(patch.audioStartSeconds);
    if (patch.postProcessSpec !== undefined) setPostProcessSpec(sanitizeMakerPostProcessSpec(patch.postProcessSpec));
  }

  function undoCopilotPatch() {
    if (!undoSnapshot) return;
    setTitle(undoSnapshot.title);
    setTitleKo(undoSnapshot.titleKo);
    setPrimaryTitle(locale === 'ko' ? undoSnapshot.titleKo || undoSnapshot.title : undoSnapshot.title || undoSnapshot.titleKo);
    setMedium(undoSnapshot.medium);
    setLook(undoSnapshot.look);
    setSteps(undoSnapshot.steps);
    setNotes(undoSnapshot.notes);
    setUseStitchedSegments(undoSnapshot.useStitchedSegments);
    setAudioRefIndex(undoSnapshot.audioRefIndex);
    setAudioStartSeconds(undoSnapshot.audioStartSeconds);
    setPostProcessSpec(undoSnapshot.postProcessSpec);
    setUndoSnapshot(null);
  }

  const workbenchEngines = useMemo<TemplateChatEngineOption[]>(
    () => engines.map((e) => ({ id: e.id, label: e.label, kind: e.kind })),
    [engines],
  );
  const manualEngineId =
    steps[steps.length - 1]?.engine ?? (medium === 'video' ? 'happywan' : 'seedream-5.5');
  const firstImageRefIndex = references.findIndex((f) => f.kind === 'image');

  function handleSelectStarter(choice: 'video' | 'image' | 'import') {
    if (choice === 'import') {
      setImportModalOpen(true);
      return;
    }
    if (choice === 'video') {
      changeMedium('video');
      if (engineMode === 'auto') {
        setSteps((current) =>
          current.map((s) => (s.kind === 'video' ? { ...s, engine: 'happywan' } : s)),
        );
      }
      return;
    }
    changeMedium('image');
    if (engineMode === 'auto') {
      setSteps((current) =>
        current.map((s) => (s.kind === 'image' ? { ...s, engine: 'seedream-5.5' } : s)),
      );
    }
  }

  function handleChangeEngineMode(mode: 'auto' | 'manual') {
    setEngineMode(mode);
    if (mode === 'auto') {
      const targetEngine = medium === 'video' ? 'happywan' : 'seedream-5.5';
      if (engines.some((e) => e.id === targetEngine)) {
        setSteps((current) =>
          current.map((s, idx) =>
            idx === current.length - 1 ? { ...s, engine: targetEngine } : s,
          ),
        );
      }
    }
  }

  function handleChangeManualEngine(engineId: string) {
    setEngineMode('manual');
    const selectedKind = engines.find((e) => e.id === engineId)?.kind;
    setSteps((current) =>
      current.map((s, idx) =>
        idx === current.length - 1 && (!selectedKind || s.kind === selectedKind)
          ? { ...s, engine: engineId }
          : s,
      ),
    );
  }

  function addTwoPanelGarmentSheetStep() {
    if (firstImageRefIndex < 0) return;
    const refToken = label.reference(firstImageRefIndex + 1);
    const stepResultToken = label.step(1);
    const tailText = steps[steps.length - 1]?.text ?? '';
    const sheetPrompt = buildTwoPanelGarmentSheetPrompt(refToken, tailText);
    const sheetStep: StepState = {
      kind: 'image',
      engine: imageEngines.find((e) => e.id === 'nano-banana-3')?.id ?? 'nano-banana-3',
      text: sheetPrompt,
      aspect: '16:9',
      duration: 5,
      resolution: '720p',
    };
    setSteps((current) => {
      const withoutLeadingSheet = current[0]?.kind === 'image' ? current.slice(1) : current;
      const updatedVideos = withoutLeadingSheet.map((s, idx) => {
        if (idx !== 0 && s.kind !== 'video') return s;
        let nextText = s.text.includes(refToken) ? s.text.split(refToken).join(stepResultToken) : s.text;
        if (!nextText.includes(label.selfie)) {
          nextText = `${label.selfie} ${nextText}`.trim();
        }
        if (!nextText.includes(stepResultToken)) {
          nextText = `${nextText}\n\nWear the person-free front/back outfit shown in ${stepResultToken}.`.trim();
        }
        return { ...s, text: nextText };
      });
      return [sheetStep, ...(updatedVideos.length ? updatedVideos : [newStep('video')])];
    });
    setActiveStep(2);
  }

  function handleImportedPersonal(payload: ImportedPersonalPayload) {
    setFiles(payload.files);
    if (payload.title) setTitle(payload.title);
    if (payload.titleKo) setTitleKo(payload.titleKo);
    const primary = locale === 'ko' ? payload.titleKo || payload.title : payload.title || payload.titleKo || '';
    setPrimaryTitle(primary);
    setShowCounterpart(Boolean(payload.title && payload.titleKo));
    counterpartEditedRef.current = Boolean(payload.title && payload.titleKo);
    setMedium(payload.medium);
    const loaded = fromRecipe(payload.recipe, payload.files, label);
    if (loaded) {
      setSteps(loaded.steps);
      setNotes(loaded.notes);
      setCast(loaded.cast);
      setUseStitchedSegments(loaded.useStitchedSegments);
      setAudioRefIndex(loaded.audioRefIndex);
      setAudioStartSeconds(loaded.audioStartSeconds);
    }
    setCapturedPoster(null);
    const importedVideo = payload.files.find((f) => f.role === 'example' && f.kind === 'video');
    if (importedVideo) {
      void captureVideoFrameDataUrl(`/api/makers/files/${importedVideo.id}`, 0.15).then((shot) => {
        if (shot) setCapturedPoster({ dataUrl: shot.dataUrl, auto: true });
      });
    }
    if (status === null) setStatus('draft');
  }

  function handleCaptureExamplePoster() {
    if (!exampleFile || exampleFile.kind !== 'video') return;
    void captureVideoFrameDataUrl(`/api/makers/files/${exampleFile.id}`, 0.15).then((shot) => {
      if (shot) setCapturedPoster({ dataUrl: shot.dataUrl, auto: true });
    });
  }

  function handlePosterFilePick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !file.type.startsWith('image/')) return;
    void compressPosterImageDataUrl(file).then((dataUrl) => {
      if (dataUrl) {
        setCapturedPoster({ dataUrl, auto: false });
      }
    });
  }

  const issueText = (issue: RecipeIssue) => {
    const at = issue.step ? steps.findIndex((_, i) => `step${i + 1}` === issue.step) : -1;
    const where = at >= 0 ? `${interpolate(copy.stepLabel, { n: String(at + 1) })} · ` : '';
    return `${where}${copy.issues[issue.code] ?? copy.errors.invalid}`;
  };

  const testsLeft = Math.max(0, testLimit - used);
  const untestable = checked.ok && !imageTestRecipe(checked.recipe).ok;
  const publishReady = untestable ? exampleFile?.kind === 'video' : tests.some((t) => t.status === 'succeeded');
  const disabled = !ready || !editable;

  const howBlock = (
    <section data-preview-how className="space-y-3 rounded-2xl border border-hairline p-4">
      <p className="text-sm font-semibold">{copy.previewHow}</p>
      {disclosure.prompts
        ? steps.map((step, i) => (
            <div key={i} className="space-y-1">
              <p className="text-xs opacity-60">
                {interpolate(copy.stepLabel, { n: String(i + 1) })} · {step.kind === 'image' ? copy.stepImage : copy.stepVideo}
              </p>
              <p className="whitespace-pre-wrap break-words rounded-lg bg-on-surface/5 p-3 text-xs leading-relaxed">
                {step.text || '…'}
              </p>
            </div>
          ))
        : null}
      {disclosure.prompts && guideCards.length > 0 ? (
        <p className="text-xs text-[#71717A] tabular-nums">{interpolate(copy.how.clipCount, { n: String(guideCards.length) })}</p>
      ) : null}
      {disclosure.assets && references.length ? (
        <ul className="flex flex-wrap gap-2">
          {references.map((f, i) => (
            <li key={f.id}>
              <FileThumb file={f} alt={label.reference(i + 1)} />
            </li>
          ))}
        </ul>
      ) : null}
      {!disclosure.prompts && !disclosure.assets ? <p className="text-xs opacity-60">{copy.previewPrivate}</p> : null}
    </section>
  );

  const exampleBlock = (
    <section data-preview-example className="space-y-2">
      <p className="text-xs opacity-60">{copy.previewExample}</p>
      {exampleFile ? (
        <FileThumb file={exampleFile} alt={copy.previewExample} large />
      ) : example ? (
        <a
          href={example}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="block break-all rounded-2xl border border-hairline p-4 text-sm underline underline-offset-4"
        >
          {example} ↗
        </a>
      ) : (
        <p className="rounded-2xl border border-dashed border-hairline p-6 text-center text-xs opacity-60">
          {copy.previewNoExample}
        </p>
      )}
    </section>
  );

  const makeBlock = (
    <section data-preview-make className="space-y-3 rounded-2xl border border-hairline p-4">
      <p className="font-display text-[1.6rem] leading-none font-black">{quote ? won(quote.proposedKrw) : '—'}</p>
      <span className={`${BUTTON} w-full`} aria-disabled="true">
        {copy.previewMake}
      </span>
    </section>
  );

  const lookLabel = (value: TemplateAudience) =>
    value === 'female' ? sCopy.lookFemale : value === 'male' ? sCopy.lookMale : sCopy.lookAny;

  const stepTabs = [
    { step: 1 as const, label: sCopy.step1, done: Boolean(exampleFile || example) && primaryTitle.trim().length >= 2 },
    { step: 2 as const, label: sCopy.step2, done: checked.ok },
    { step: 3 as const, label: sCopy.step3, done: isPublished || publishReady },
  ];

  return (
    <div
      data-recipe-editor
      data-recipe-status={status ?? 'new'}
      className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.4fr)_21rem] xl:grid-cols-[minmax(0,1.45fr)_23rem]"
    >
      <noscript>
        <p className="rounded-xl border border-hairline p-4 text-sm">{copy.needsScript}</p>
      </noscript>

      <div className="min-w-0 space-y-4">
        {/* Slim 44px Paper White Top Control Bar */}
        <header className="flex min-h-11 flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E4E4E7] bg-white px-3.5 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={workspaceHref}
              className="inline-flex min-h-8 items-center rounded-full border border-[#E4E4E7] bg-[#F6F6F7] px-3 text-xs font-medium text-[#09090B] hover:border-[#09090B]"
            >
              ← {copy.back}
            </a>
            <span className="rounded-full bg-[#F6F6F7] px-2.5 py-0.5 text-[11px] font-medium text-[#52525B]">
              {isPublished ? sCopy.publishedLiveLink : copy.draftState}
            </span>
            <span className="rounded-full border border-[#E4E4E7] px-2.5 py-0.5 text-[11px] font-medium text-[#09090B]">
              {medium === 'video' ? chatCopy.starterVideo : chatCopy.starterImage}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-studio-preview-toggle
              aria-pressed={previewOpen}
              onClick={() => setPreviewOpen((v) => !v)}
              className={`min-h-8 rounded-full border px-3 text-xs font-medium transition-colors ${
                previewOpen
                  ? 'border-[#09090B] bg-[#09090B] text-white'
                  : 'border-[#E4E4E7] bg-white text-[#52525B] hover:border-[#09090B] hover:text-[#09090B]'
              }`}
            >
              {sCopy.tabPreview}
            </button>

            <button
              type="button"
              data-studio-advanced-drawer-toggle
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((v) => !v)}
              className={`min-h-8 rounded-full border px-3 text-xs font-medium transition-colors ${
                advancedOpen
                  ? 'border-[#09090B] bg-[#09090B] text-white'
                  : 'border-[#E4E4E7] bg-[#F6F6F7] text-[#09090B] hover:border-[#09090B]'
              }`}
            >
              {advancedOpen ? sCopy.copilot.closeDetailsDrawer : sCopy.copilot.openDetailsDrawer}
            </button>

            <details data-recipe-more-menu className="relative">
              <summary
                aria-label={sCopy.moreOptions}
                className="inline-flex min-h-8 cursor-pointer list-none items-center rounded-full border border-[#E4E4E7] bg-white px-2.5 text-xs font-semibold text-[#52525B] hover:border-[#09090B] hover:text-[#09090B] [&::-webkit-details-marker]:hidden"
              >
                ⋯
              </summary>
              <div className="absolute right-0 top-full z-30 mt-2 w-56 space-y-2 rounded-2xl border border-[#E4E4E7] bg-white p-3 shadow-lg">
                <p className="text-[11px] font-semibold text-[#71717A]">{copy.json}</p>
                <button type="button" onClick={exportJson} className={`${BUTTON_OUTLINE} min-h-9 w-full px-3 text-xs`}>
                  {copy.exportJson}
                </button>
                <label
                  className={`${BUTTON_OUTLINE} min-h-9 w-full cursor-pointer px-3 text-xs ${
                    disabled ? 'pointer-events-none opacity-40' : ''
                  }`}
                >
                  {copy.importJson}
                  <input type="file" accept="application/json,.json" className="sr-only" disabled={disabled} onChange={(e) => void importJson(e)} />
                </label>
              </div>
            </details>

            {editable ? (
              isPublished ? (
                <button
                  type="button"
                  disabled={!ready || !!busy || !rights || !checked.ok || !exampleFile}
                  onClick={() => void updatePublished()}
                  className="inline-flex min-h-8 items-center rounded-full bg-[#09090B] px-3.5 text-xs font-semibold text-white disabled:opacity-40"
                >
                  {busy === 'update' ? copy.updatingPublished : copy.editPublishedCta}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!ready || !!busy}
                  onClick={() => void run('save', () => save())}
                  className="inline-flex min-h-8 items-center rounded-full bg-[#09090B] px-3.5 text-xs font-semibold text-white disabled:opacity-40"
                >
                  {busy === 'save' ? copy.saving : copy.save}
                </button>
              )
            ) : null}
          </div>
        </header>

        {isPublished ? (
          <div
            data-recipe-published-banner
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4E4E7] bg-white px-4 py-2.5 text-xs text-[#09090B]"
          >
            <div className="space-y-0.5">
              <p className="font-semibold">{sCopy.publishedBanner}</p>
              <p className="text-[#63636B]">{copy.editPublishedHint}</p>
            </div>
            {draft?.templateSlug ? (
              <a
                href={`/${locale}/t/${draft.templateSlug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-8 shrink-0 items-center rounded-full border border-[#E4E4E7] bg-[#F6F6F7] px-3 text-xs font-semibold text-[#09090B] hover:border-[#09090B]"
              >
                {sCopy.publishedLiveLink} ↗
              </a>
            ) : null}
          </div>
        ) : null}

        {notice ? (
          <p
            role={notice.tone === 'error' ? 'alert' : 'status'}
            className={`rounded-xl border px-4 py-3 text-xs ${
              notice.tone === 'error'
                ? 'border-[#09090B] bg-white font-medium text-[#09090B]'
                : 'border-[#E4E4E7] bg-white text-[#09090B]'
            }`}
          >
            {notice.text}
          </p>
        ) : null}

        {!editable ? (
          <p role="status" className="rounded-xl bg-on-surface/5 p-4 text-sm">
            {copy.readOnly}
          </p>
        ) : null}

        {/* Minimal Chat-First AI Copilot Studio Canvas */}
        <FormatCopilotPanel
          copy={sCopy.copilot}
          chatCopy={chatCopy}
          locale={locale === 'en' ? 'en' : 'ko'}
          disabled={disabled}
          medium={medium}
          look={look}
          engineMode={engineMode}
          manualEngine={manualEngineId}
          engines={workbenchEngines}
          firstImageRefIndex={firstImageRefIndex}
          hasGarmentSheetStep={steps.length > 1 && steps[0]?.kind === 'image'}
          exampleFileId={exampleFile?.id ?? null}
          succeededTestId={tests.find((t) => t.status === 'succeeded' && t.outputs > 0)?.id ?? null}
          canRunCloudTest={!disabled && !busy && checked.ok && testsLeft > 0}
          testingCloud={busy === 'test'}
          testsLeft={testsLeft}
          canUndo={undoSnapshot !== null}
          modelPreference={engineMode === 'auto' ? 'auto' : manualEngineId}
          onSelectStarter={handleSelectStarter}
          onChangeLook={setLook}
          onChangeEngineMode={handleChangeEngineMode}
          onChangeManualEngine={handleChangeManualEngine}
          onAddGarmentSheet={addTwoPanelGarmentSheetStep}
          onRunCloudTest={() => void testRender()}
          onAttachMediaToFormat={attachFromCopilot}
          onPromoteAssetToExample={promoteExistingAssetToExample}
          onPromoteTestResultToExample={promoteTestResultToExample}
          onApplyPatch={applyCopilotPatch}
          onUndoPatch={undoCopilotPatch}
          currentState={{
            title: title || primaryTitle,
            titleKo: titleKo || undefined,
            medium,
            look,
            steps: steps.map((s) => ({
              kind: s.kind,
              engine: s.engine,
              text: s.text,
              aspect: s.aspect,
              duration: s.duration,
              resolution: s.resolution,
            })),
            references: references.map((file, i) => ({
              index: i + 1,
              kind: file.kind,
              containsPerson: Boolean(file.containsPerson),
            })),
          }}
        />

        {/* Collapsible Details Drawer (preserves legacy 3-step controls, MCP, post-process, pricing & tests) */}
        <div
          data-studio-advanced-drawer
          className={advancedOpen ? 'space-y-6 rounded-2xl border border-[#E4E4E7] bg-white p-5' : 'hidden'}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#09090B]/[0.08] bg-[#F4F4F5]/75 p-2">
            <div role="tablist" aria-label={copy.steps} className="flex flex-wrap items-center gap-1.5">
              {stepTabs.map((item) => {
                const active = activeStep === item.step;
                return (
                  <button
                    key={item.step}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-studio-step-tab={item.step}
                    onClick={() => setActiveStep(item.step)}
                    className={`inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-[#09090B] text-white'
                        : 'bg-transparent text-[#52525B] hover:bg-white hover:text-[#09090B]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`inline-flex size-5 items-center justify-center rounded-full text-[11px] tabular-nums ${
                        active ? 'bg-white text-[#09090B]' : item.done ? 'bg-[#09090B]/[0.12] text-[#09090B]' : 'bg-white text-[#71717A]'
                      }`}
                    >
                      {item.done && !active ? '✓' : item.step}
                    </span>
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <section data-studio-step="1" className={activeStep === 1 ? 'space-y-5' : 'hidden'}>
            <fieldset disabled={disabled} className="space-y-5">
              <TemplateChatWorkbench
                variant="personal"
                copy={chatCopy}
                medium={medium === 'video' ? 'video' : 'image'}
                look={look}
                engineMode={engineMode}
                manualEngine={manualEngineId}
                engines={workbenchEngines}
                disabled={disabled}
                onSelectStarter={handleSelectStarter}
                onChangeLook={setLook}
                onChangeEngineMode={handleChangeEngineMode}
                onChangeManualEngine={handleChangeManualEngine}
              />

            <details className="rounded-2xl border border-[#ECECEF] bg-white px-4 py-3 text-xs">
              <summary className="cursor-pointer font-semibold text-[#09090B]">
                {chatCopy.mcpTogglePersonal}
              </summary>
              <div className="mt-2.5 space-y-2 border-t border-[#ECECEF] pt-2.5 text-[#52525B]">
                <p className="leading-relaxed">{chatCopy.mcpIntroPersonal}</p>
                <a
                  href={workspaceHref}
                  className="inline-flex min-h-8 items-center rounded-full border border-[#E4E4E7] bg-[#F6F6F7] px-3 text-[11px] font-semibold text-[#09090B] hover:border-[#09090B]"
                >
                  {chatCopy.mcpWorkspaceLink} ↗
                </a>
              </div>
            </details>

            {medium === 'video' ? (
              <p
                data-video-maker-desktop-only
                className="rounded-xl border border-[#E4E4E7] bg-[#F4F4F5] p-3 text-xs leading-relaxed text-[#52525B] lg:hidden"
              >
                {locale === 'en'
                  ? 'Video template authoring (reference video/audio & multi-cut timelines) is optimized for desktop web; image templates can be authored anywhere.'
                  : '레퍼런스 영상·오디오와 멀티 클립을 다루는 영상 템플릿 제작은 데스크톱 웹에 최적화되어 있어요. 이미지 템플릿은 모바일에서도 바로 만들 수 있습니다.'}
              </p>
            ) : null}

            <section className={PANEL}>
              <div className={medium !== 'video' ? 'flex flex-wrap items-center gap-2' : 'hidden'}>
                <span className="text-xs text-[#71717A]">{sCopy.imageFormatLabel}:</span>
                <button
                  type="button"
                  data-recipe-medium="image"
                  onClick={() => changeMedium('image')}
                  className={`min-h-8 rounded-full border px-3 text-xs font-medium ${
                    medium === 'image' ? 'border-[#09090B] bg-[#09090B] text-white' : 'border-hairline text-[#52525B]'
                  }`}
                >
                  {sCopy.imageSingle}
                </button>
                <label
                  data-recipe-medium="carousel"
                  className={`inline-flex min-h-8 cursor-pointer items-center rounded-full border px-3 text-xs font-medium ${
                    medium === 'carousel' ? 'border-[#09090B] bg-[#09090B] text-white' : 'border-hairline text-[#52525B]'
                  }`}
                >
                  <input
                    type="radio"
                    name="medium"
                    value="carousel"
                    checked={medium === 'carousel'}
                    onChange={() => changeMedium('carousel')}
                    className="sr-only"
                  />
                  {sCopy.imageCarousel}
                </label>
              </div>
              {offered.length > 1 ? (
                <div role="radiogroup" aria-label={copy.cast} data-recipe-cast-picker className="space-y-2 border-t border-hairline pt-4">
                  <p className="text-sm font-semibold text-[#09090B]">{copy.cast}</p>
                  <div className="flex flex-wrap gap-2">
                    {offered.map((c) => (
                      <label
                        key={c}
                        data-recipe-cast={c}
                        className={`inline-flex min-h-11 cursor-pointer items-center rounded-full border px-4 text-sm ${
                          cast === c ? 'border-[#09090B] bg-[#09090B] text-white' : 'border-hairline text-[#52525B]'
                        }`}
                      >
                        <input
                          type="radio"
                          name="cast"
                          value={c}
                          checked={cast === c}
                          onChange={() => setCast(c)}
                          className="sr-only"
                        />
                        {c === 'solo'
                          ? copy.castSolo
                          : c === 'pet'
                            ? copy.castPet
                            : c === 'pet_with_me'
                              ? copy.castPetWithMe
                              : copy.castCouple}
                      </label>
                    ))}
                  </div>
                  <span className={HINT}>{copy.castHint}</span>
                </div>
              ) : null}
            </section>
          </fieldset>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setActiveStep(2)}
              className="audience-button px-6 text-sm"
            >
              {chatCopy.advancedToggle} →
            </button>
          </div>
        </section>

        {/* =================================================================
            STEP 2: Reference Assets + Steps Workbench + Multi-Clip BGM + Finishing + Keyframes
           ================================================================= */}
        <section data-studio-step="2" className={activeStep === 2 ? 'space-y-6' : 'hidden'}>
          <div className="space-y-1">
            <h2 className="text-xl font-semibold text-[#09090B]">{sCopy.step2Title}</h2>
            <p className="text-xs leading-relaxed text-[#71717A]">{sCopy.step2Body}</p>
          </div>

          <fieldset disabled={disabled} className="space-y-6">
            <section data-recipe-files className={PANEL}>
              <h3 className="text-lg font-semibold">{copy.files}</h3>
              <p className="text-xs leading-relaxed opacity-60">{copy.filesHint}</p>

              {references.length ? (
                <ul className="flex flex-wrap gap-3">
                  {references.map((f, i) => (
                    <li key={f.id} data-recipe-file={f.id} className="space-y-1 text-xs">
                      <FileThumb file={f} alt={label.reference(i + 1)} />
                      <p>
                        {label.reference(i + 1)} ·{' '}
                        {f.kind === 'image'
                          ? copy.fileImage
                          : f.kind === 'audio'
                            ? sCopy.refAudioBadge
                            : copy.fileVideo}
                        {f.containsPerson ? ` · ${sCopy.refPersonBadge}` : ''}
                      </p>
                      <button type="button" onClick={() => void removeFile(f.id)} className="underline underline-offset-4">
                        {copy.removeFile}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}

              <div className="space-y-2">
                <label className="flex cursor-pointer items-center gap-2 text-xs text-[#52525B]">
                  <input
                    type="checkbox"
                    data-ref-contains-person
                    checked={containsPerson}
                    onChange={(e) => setContainsPerson(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#09090B]"
                  />
                  <span>
                    {locale === 'en'
                      ? 'Contains person face (view-only, original download disabled)'
                      : '인물 얼굴 포함 (화면 보기만 허용·원본 다운로드 제외)'}
                  </span>
                </label>

                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#09090B]">
                  <input
                    type="checkbox"
                    data-outfit-grey-mask-toggle
                    checked={greyMaskOutfitOnUpload}
                    onChange={(e) => setGreyMaskOutfitOnUpload(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#09090B]"
                  />
                  <span>{chatCopy.garmentGreyMaskToggle}</span>
                </label>

                {medium === 'video' && firstImageRefIndex >= 0 ? (
                  <button
                    type="button"
                    data-add-two-panel-garment-step
                    onClick={addTwoPanelGarmentSheetStep}
                    className="inline-flex min-h-8 items-center rounded-full border border-[#09090B] bg-white px-3.5 text-xs font-semibold text-[#09090B] hover:bg-[#F4F4F5]"
                  >
                    + {chatCopy.garmentSheetAction}
                  </button>
                ) : null}
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragTarget('reference');
                }}
                onDragLeave={() => setDragTarget(null)}
                onDrop={(e) => handleDrop('reference', e)}
                className={`rounded-2xl border-2 border-dashed p-4 text-center transition-colors ${
                  dragTarget === 'reference'
                    ? 'border-[#09090B] bg-[#F4F4F5]'
                    : 'border-[#09090B]/[0.14] bg-[#FAFAFA]'
                }`}
              >
                <label className="flex cursor-pointer flex-col items-center gap-1.5 py-2">
                  <span className="text-xs font-semibold text-[#09090B]">
                    {busy === 'upload' ? (uploadStage ?? copy.uploading) : sCopy.refDropTitle}
                  </span>
                  <span className="text-[11px] text-[#71717A]">{sCopy.refDropHint}</span>
                  <input
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,audio/mpeg,audio/wav,audio/mp4,audio/aac"
                    className="sr-only"
                    onChange={(e) => handleFileInput('reference', e)}
                  />
                </label>
              </div>
            </section>
          </fieldset>

          {medium === 'video' && videoStepCount > 1 ? (
            <div
              data-recipe-stitched-banner
              className="rounded-2xl border border-[#09090B]/[0.12] bg-[#FAFAFA] px-4 py-3 text-xs text-[#09090B]"
            >
              <p className="font-semibold">
                {interpolate(sCopy.stitchedBadge, { n: String(videoStepCount) })}
              </p>
              <p className="mt-0.5 text-[#71717A]">{sCopy.stitchedHint}</p>
            </div>
          ) : null}

          <RecipeStepsWorkbench
            copy={copy}
            locale={locale}
            medium={medium}
            disabled={disabled}
            steps={steps}
            guideCards={guideCards}
            recipe={recipe}
            engines={engines}
            aspects={aspects}
            tokensForStep={(stepIndex) => [
              ...castTokens(cast, label),
              ...references.flatMap((file, i) => (file.kind === 'audio' ? [] : [label.reference(i + 1)])),
              ...steps
                .slice(0, stepIndex)
                .filter((s) => s.kind === 'image')
                .map((_, i) => label.step(i + 1)),
            ]}
            clipTokens={[
              ...castTokens(cast, label),
              ...references.flatMap((file, i) => (file.kind !== 'audio' && `ref${i + 1}` in recipe.slots ? [label.reference(i + 1)] : [])),
              ...steps.filter((s) => s.kind === 'image').map((_, i) => label.step(i + 1)),
            ]}
            stepSentLength={(index) => sentLength(recipe, index)}
            textareasRef={textareas}
            onUpdateStep={update}
            onRemoveStep={(index) => setSteps((current) => current.filter((_, i) => i !== index))}
            onAddImageStep={() => setSteps((current) => [newStep('image'), ...current])}
            onAddVideoStep={() => {
              setUseStitchedSegments(true);
              setSteps((current) => [...current, newStep('video')]);
            }}
            canAddVideoStep={videoStepCount < MAX_VIDEO_SEGMENTS}
            addVideoStepLabel={sCopy.addVideoStep}
            onAddFrame={() => setSteps((current) => [...current, newStep('image')])}
            onInsertStepToken={insert}
            onChangeGuideCards={setGuideCards}
          />

          {medium === 'video' ? (
            <fieldset disabled={disabled} className="space-y-6">
              <section data-recipe-bgm className={PANEL}>
                <h3 className="text-base font-semibold text-[#09090B]">{sCopy.bgmHeading}</h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-sm">
                    {sCopy.bgmSelectLabel}
                    <select
                      data-recipe-bgm-select
                      value={effectiveAudioRefIndex ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const next = raw ? Number(raw) : null;
                        setAudioRefIndex(next);
                        if (next) setUseStitchedSegments(true);
                      }}
                      className={FIELD}
                    >
                      <option value="">{sCopy.bgmNone}</option>
                      {audioReferences.map(({ index }) => (
                        <option key={index} value={index}>
                          {label.reference(index)} · {sCopy.refAudioBadge}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-sm">
                    {sCopy.bgmStartLabel}
                    <input
                      type="number"
                      min={0}
                      max={600}
                      step="0.5"
                      disabled={!effectiveAudioRefIndex}
                      value={audioStartSeconds}
                      onChange={(e) => setAudioStartSeconds(Math.max(0, Math.min(600, Number(e.target.value) || 0)))}
                      className={`${FIELD} tabular-nums`}
                    />
                  </label>
                </div>
                <p className={HINT}>{sCopy.bgmHint}</p>
              </section>

              <FormatPostProcessCard
                copy={sCopy.postProcess}
                value={postProcessSpec}
                disabled={disabled}
                maxDurationSeconds={Math.max(30, totalVideoDuration)}
                onChange={setPostProcessSpec}
              />

              <KeyframePicker
                formatId={formatId}
                durationSeconds={totalVideoDuration}
                title={locale === 'ko' && titleKo.trim() ? titleKo : title}
                initialKeyframes={draft?.keyframes ?? null}
                exampleVideoSrc={exampleFile?.kind === 'video' ? `/api/makers/files/${exampleFile.id}` : null}
                locale={locale}
                disabled={disabled}
                onBeforeSave={() => save(true)}
              />
            </fieldset>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button type="button" onClick={() => setActiveStep(1)} className={BUTTON_OUTLINE}>
              ← {sCopy.prevStep}
            </button>
            <button type="button" onClick={() => setActiveStep(3)} className="audience-button px-6 text-sm">
              {sCopy.nextStep}: {sCopy.step3} →
            </button>
          </div>
        </section>

        {/* =================================================================
            STEP 3: Disclosure & Intro + Price & Earnings + Checks + Test Render + CTA
           ================================================================= */}
        <section data-studio-step="3" className={activeStep === 3 ? 'space-y-6' : 'hidden'}>
          <div className="space-y-1">
            <h2 className="text-xl font-semibold text-[#09090B]">{sCopy.step3Title}</h2>
            <p className="text-xs leading-relaxed text-[#71717A]">{sCopy.step3Body}</p>
          </div>

          <fieldset disabled={disabled} className="space-y-6">
            <section className={PANEL}>
              <fieldset className="space-y-2">
                <legend className="text-sm font-semibold">{copy.disclosure}</legend>
                <label className="flex items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    checked={disclosure.prompts}
                    onChange={(e) => setDisclosure({ ...disclosure, prompts: e.target.checked })}
                  />
                  {copy.disclosurePrompts}
                </label>
                <label className="flex items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    checked={disclosure.assets}
                    onChange={(e) => setDisclosure({ ...disclosure, assets: e.target.checked })}
                  />
                  {copy.disclosureAssets}
                </label>
                <span className={HINT}>{copy.disclosureHint}</span>
              </fieldset>
              <label className="block text-sm" data-recipe-intro-field>
                {copy.intro}
                <textarea
                  value={notes.intro}
                  onChange={(e) => setNotes({ ...notes, intro: e.target.value })}
                  rows={3}
                  maxLength={INTRO_MAX}
                  className={FIELD}
                />
                <span className={HINT}>{copy.introHint}</span>
              </label>
              <label className="block text-sm" data-recipe-outro-field>
                {copy.outro}
                <textarea
                  value={notes.outro}
                  onChange={(e) => setNotes({ ...notes, outro: e.target.value })}
                  rows={2}
                  maxLength={OUTRO_MAX}
                  className={FIELD}
                />
                <span className={HINT}>{copy.outroHint}</span>
              </label>
              <fieldset className="space-y-2">
                <legend className="text-sm font-semibold">{copy.presentation}</legend>
                {(['make-first', 'story-first'] as const).map((p) => (
                  <label key={p} className="flex items-center gap-3 text-sm">
                    <input
                      type="radio"
                      name="presentation"
                      checked={presentation === p}
                      onChange={() => setPresentation(p)}
                    />
                    {p === 'make-first' ? copy.makeFirst : copy.storyFirst}
                  </label>
                ))}
              </fieldset>
            </section>

            <section data-recipe-price className={PANEL}>
              {quote ? (
                company ? (
                  <div data-recipe-price-auto="company" className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center rounded-full bg-[#09090B] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-white">
                        {locale === 'en' ? 'AUTO · 8% margin auto-priced' : 'AUTO · 8% 마진 자동 책정'}
                      </span>
                      <span className="font-mono text-sm font-bold text-[#09090B] tabular-nums">
                        {quote.baseCredits} cr · {won(quote.floorKrw)}
                      </span>
                    </div>
                    <p className={HINT}>
                      <span data-recipe-price-base={quote.floorKrw} className="tabular-nums">
                        {interpolate(copy.priceBase, { amount: won(quote.floorKrw) })}
                      </span>{' '}
                      ·{' '}
                      {locale === 'en'
                        ? 'In-house accounts automatically price from engine, duration, resolution, and frame count (100% company settlement).'
                        : '인하우스 계정은 엔진·길이·해상도·장수 기준 8% 마진 자동 가격으로 고정됩니다 (100% 회사 정산).'}
                    </p>
                    <p data-recipe-earning="company" className="text-sm">
                      {copy.earningCompany}
                    </p>
                  </div>
                ) : (
                  <>
                    <label className="block text-sm font-semibold">
                      {copy.priceLabel}
                      <input
                        type="number"
                        inputMode="numeric"
                        data-recipe-price-input
                        min={quote.floorKrw}
                        max={quote.floorKrw + ROYALTY_MAX_KRW}
                        step={ROYALTY_STEP_KRW}
                        value={priceText ?? String(quote.proposedKrw)}
                        onChange={(e) => changePrice(e.target.value)}
                        onBlur={() => {
                          if (!priceIssue) setPriceText(null);
                        }}
                        aria-invalid={priceIssue ? true : undefined}
                        className={`${FIELD} tabular-nums`}
                      />
                    </label>
                    <p className={HINT}>
                      <span data-recipe-price-base={quote.floorKrw} className="tabular-nums">
                        {interpolate(copy.priceBase, { amount: won(quote.floorKrw) })}
                      </span>{' '}
                      · {copy.priceBaseHint}
                    </p>
                    {priceIssue ? (
                      <p role="alert" className="text-sm text-[#09090B] font-medium">
                        {priceIssue}
                      </p>
                    ) : null}
                    {earning ? (
                      <div data-recipe-earning={earning.creator} className="space-y-1 border-t border-hairline pt-4">
                        <p className="font-display text-[1.6rem] leading-none font-black tabular-nums">
                          {interpolate(copy.earningOne, { amount: won(earning.creator) })}
                        </p>
                        <p className="text-sm tabular-nums opacity-80">
                          {interpolate(copy.earningMany, {
                            n: (100).toLocaleString(locale === 'ko' ? 'ko-KR' : 'en-US'),
                            amount: won(earning.creator * 100),
                          })}
                        </p>
                        <p className={HINT}>{copy.earningRaise}</p>
                        <p className={HINT}>
                          {copy.earningRule} {copy.earningEstimate} {copy.earningSettle}
                        </p>
                      </div>
                    ) : null}
                  </>
                )
              ) : (
                <p className="text-sm">{copy.priceUnknown}</p>
              )}
            </section>
          </fieldset>

          <section data-recipe-issues className={PANEL}>
            <h3 className="text-lg font-semibold">{copy.checks}</h3>
            {checked.ok ? (
              <p className="text-sm">{copy.checksOk}</p>
            ) : (
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {[...new Set(checked.issues.map(issueText))].map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            )}
          </section>

          <section data-recipe-test className={PANEL}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-lg font-semibold">{copy.test}</h3>
              <span className="text-xs tabular-nums opacity-70">{interpolate(copy.testLeft, { n: String(testsLeft) })}</span>
            </div>
            <p className="text-xs leading-relaxed opacity-60">{interpolate(copy.testHint, { limit: String(testLimit) })}</p>
            {untestable ? (
              <p data-recipe-test-video-only className="text-sm">
                {copy.testVideoOnly}
              </p>
            ) : null}
            {!hasSelfie ? (
              <p className="text-sm">
                {copy.testNeedsSelfie}{' '}
                <a href={selfieHref} className="underline underline-offset-4">
                  {copy.selfieLink}
                </a>
              </p>
            ) : null}
            <button
              type="button"
              data-recipe-test-start
              disabled={
                !ready ||
                !!busy ||
                !hasSelfie ||
                !testsLeft ||
                !checked.ok ||
                untestable ||
                (status !== null && status !== 'draft' && status !== 'submitted')
              }
              onClick={() => void testRender()}
              className={BUTTON}
            >
              {busy === 'test' ? copy.saving : copy.testCta}
            </button>
            {tests.length ? (
              <ul className="space-y-3">
                {tests.map((test) => (
                  <li key={test.id} data-recipe-test-render={test.id} data-status={test.status} className="space-y-2 border-t border-hairline pt-3 text-sm">
                    <p className="flex flex-wrap items-baseline justify-between gap-2">
                      <span>{copy.testStatus[test.status as keyof Copy['testStatus']] ?? test.status}</span>
                      <a href={`/renders/${test.id}`} className="text-xs underline underline-offset-4">
                        {copy.testOpen}
                      </a>
                    </p>
                    {test.status === 'succeeded' && test.outputs ? (
                      <ul className="flex flex-wrap gap-2">
                        {Array.from({ length: test.outputs }, (_, n) => (
                          <li key={n}>
                            <a href={`/api/makers/renders/${test.id}/${n}`} target="_blank" rel="noopener noreferrer" className="text-xs underline underline-offset-4">
                              {interpolate(copy.testFrame, { n: String(n + 1) })}
                            </a>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs opacity-60">{copy.testNone}</p>
            )}
          </section>

          {editable ? (
            <section className={PANEL}>
              {isPublished ? (
                <p className="text-xs text-[#71717A]">{sCopy.publishedRightsPrechecked}</p>
              ) : null}
              <label className="flex items-start gap-3 text-sm leading-relaxed">
                <input
                  type="checkbox"
                  checked={rights}
                  onChange={(e) => setRights(e.target.checked)}
                  className="mt-1"
                  disabled={!ready}
                />
                {copy.rights}
              </label>

              <div className="flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => setActiveStep(2)} className={BUTTON_OUTLINE}>
                  ← {sCopy.prevStep}
                </button>
                {isPublished ? (
                  <button
                    type="button"
                    data-recipe-update-published
                    disabled={!ready || !!busy || !rights || !checked.ok || !exampleFile}
                    onClick={() => void updatePublished()}
                    className="audience-button px-6 text-sm disabled:opacity-40"
                  >
                    {busy === 'update' ? copy.updatingPublished : copy.updatePublished}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={!ready || !!busy}
                      onClick={() => void run('save', () => save())}
                      className={BUTTON_OUTLINE}
                    >
                      {busy === 'save' ? copy.saving : copy.save}
                    </button>
                    {selfPublish ? (
                      <button
                        type="button"
                        data-recipe-publish
                        disabled={!ready || !!busy || !rights || !checked.ok || !exampleFile || !publishReady}
                        onClick={() => void publish()}
                        className="audience-button px-6 text-sm disabled:opacity-40"
                      >
                        {busy === 'publish' ? copy.publishing : copy.publish}
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-recipe-submit
                        disabled={!ready || !!busy || !rights || !checked.ok}
                        onClick={() => void submit()}
                        className="audience-button px-6 text-sm disabled:opacity-40"
                      >
                        {busy === 'submit' ? copy.submitting : copy.submit}
                      </button>
                    )}
                  </>
                )}
              </div>
              {selfPublish && !isPublished ? <p className={HINT}>{copy.publishHint}</p> : null}
            </section>
          ) : null}
        </section>
        </div>
      </div>

      {/* Right Sticky Rail: 3 Equal-Height Paper White Cards + Collapsible Preview */}
      <aside data-template-deliverable-panel className="space-y-3 lg:sticky lg:top-4">
        <fieldset
          disabled={disabled}
          className="grid gap-3 lg:min-h-[38rem] lg:grid-rows-[minmax(12rem,1fr)_minmax(11rem,1fr)_auto]"
        >
          {/* Card 1: Final Result Media */}
          <section className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[#E4E4E7] bg-white p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#09090B]">{chatCopy.deliverableExampleLabel}</p>
              <div className="flex items-center gap-2">
                <input
                  ref={manifestInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="sr-only"
                  onChange={(e) => void handleManifestFileChange(e)}
                />
                <button
                  type="button"
                  data-import-manifest-button
                  onClick={() => manifestInputRef.current?.click()}
                  className="text-[11px] font-medium text-[#63636B] underline underline-offset-4 hover:text-[#09090B]"
                >
                  {locale === 'ko' ? '매니페스트 JSON' : 'Import JSON'}
                </button>
                <button
                  type="button"
                  onClick={() => setImportModalOpen(true)}
                  className="text-[11px] font-medium text-[#63636B] underline underline-offset-4 hover:text-[#09090B]"
                >
                  {chatCopy.deliverableImportBtn}
                </button>
              </div>
            </div>

            <div
              data-example-dropzone
              onDragOver={(e) => {
                e.preventDefault();
                setDragTarget('example');
              }}
              onDragLeave={() => setDragTarget(null)}
              onDrop={(e) => handleDrop('example', e)}
              className={`my-2 flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed px-3 py-2 text-center transition-colors ${
                dragTarget === 'example'
                  ? 'border-[#09090B] bg-[#F6F6F7]'
                  : 'border-[#E4E4E7] bg-[#F6F6F7]/70'
              }`}
            >
              {exampleFile ? (
                <div className="flex w-full items-center gap-3">
                  <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl [&_img]:h-20 [&_img]:w-20 [&_video]:h-20 [&_video]:w-20">
                    <FileThumb file={exampleFile} alt={copy.exampleUploaded} />
                  </div>
                  <div className="flex flex-1 flex-wrap items-center gap-2 text-xs">
                    <label className="inline-flex min-h-8 cursor-pointer items-center rounded-full border border-[#E4E4E7] bg-white px-3 text-[11px] font-medium text-[#09090B] hover:border-[#09090B]">
                      {busy === 'upload' ? (uploadStage ?? copy.uploading) : sCopy.exampleReplace}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime"
                        className="sr-only"
                        onChange={(e) => handleFileInput('example', e)}
                      />
                    </label>
                    {!isPublished ? (
                      <button
                        type="button"
                        onClick={() => void removeFile(exampleFile.id)}
                        className="text-[11px] text-[#63636B] underline underline-offset-4 hover:text-[#09090B]"
                      >
                        {copy.removeFile}
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : (
                <label className="flex w-full cursor-pointer flex-col items-center justify-center gap-1 py-2">
                  <span className="text-xs font-medium text-[#09090B]">
                    {busy === 'upload' ? (uploadStage ?? copy.uploading) : chatCopy.deliverableExampleMinimalHint}
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime"
                    className="sr-only"
                    onChange={(e) => handleFileInput('example', e)}
                  />
                </label>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {editable && !untestable ? (
                  <button
                    type="button"
                    data-deliverable-cloud-render
                    disabled={!ready || !!busy || !checked.ok || testsLeft <= 0}
                    onClick={() => void testRender()}
                    className="inline-flex min-h-7 items-center rounded-full border border-[#E4E4E7] bg-[#F6F6F7] px-2.5 text-[11px] font-medium text-[#09090B] transition-colors hover:border-[#09090B] disabled:opacity-45"
                  >
                    {busy === 'test'
                      ? locale === 'en'
                        ? 'Rendering…'
                        : '클라우드 생성 중…'
                      : locale === 'en'
                        ? `Cloud sample (${testsLeft})`
                        : `클라우드 샘플 생성 (${testsLeft})`}
                  </button>
                ) : null}
                {(() => {
                  const succeededId = tests.find((t) => t.status === 'succeeded' && t.outputs > 0)?.id;
                  if (!succeededId || !editable) return null;
                  return (
                    <button
                      type="button"
                      data-deliverable-promote-test
                      disabled={!!busy}
                      onClick={() => void promoteTestResultToExample(succeededId)}
                      className="inline-flex min-h-7 items-center rounded-full bg-[#09090B] px-2.5 text-[11px] font-semibold text-white disabled:opacity-45"
                    >
                      {locale === 'en' ? 'Use sample' : '샘플을 완성본으로'}
                    </button>
                  );
                })()}
              </div>
              <details className="text-[11px] text-[#63636B]">
                <summary className="cursor-pointer underline underline-offset-4">{sCopy.exampleUrlToggle}</summary>
                <input
                  type="url"
                  inputMode="url"
                  aria-label={copy.exampleUrl}
                  value={example}
                  onChange={(e) => setExample(e.target.value)}
                  maxLength={2048}
                  className={`${FIELD} mt-1.5`}
                />
              </details>
            </div>
          </section>

          {/* Card 2: Main Poster */}
          <section
            data-deliverable-poster
            className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[#E4E4E7] bg-white p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#09090B]">{chatCopy.deliverablePosterLabel}</p>
              {capturedPoster?.auto ? (
                <span className="rounded-full bg-[#F6F6F7] px-2.5 py-0.5 text-[10px] font-medium text-[#63636B]">
                  {chatCopy.deliverablePosterAutoBadge}
                </span>
              ) : null}
            </div>

            <div className="my-2 flex flex-1 items-center gap-3 overflow-hidden">
              {capturedPoster ? (
                <img
                  src={capturedPoster.dataUrl}
                  alt={chatCopy.deliverablePosterLabel}
                  className="aspect-[4/5] h-24 shrink-0 rounded-xl border border-[#E4E4E7] object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center rounded-xl border border-dashed border-[#E4E4E7] bg-[#F6F6F7]/70 px-3 text-center text-xs text-[#63636B]">
                  {chatCopy.deliverablePosterMinimalHint}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {exampleFile?.kind === 'video' ? (
                <button
                  type="button"
                  onClick={handleCaptureExamplePoster}
                  className="inline-flex min-h-8 items-center rounded-full border border-[#E4E4E7] bg-white px-3 text-[11px] font-medium text-[#09090B] hover:border-[#09090B]"
                >
                  {chatCopy.deliverablePosterCaptureBtn}
                </button>
              ) : null}
              <label className="inline-flex min-h-8 cursor-pointer items-center rounded-full border border-[#E4E4E7] bg-[#F6F6F7] px-3 text-[11px] font-medium text-[#09090B] hover:border-[#09090B]">
                {chatCopy.deliverablePosterReplaceBtn}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={handlePosterFilePick}
                />
              </label>
            </div>
          </section>

          {/* Card 3: Target Gender Picker + Title + Direct Publish */}
          <section className="flex flex-col justify-between gap-3 overflow-hidden rounded-2xl border border-[#E4E4E7] bg-white p-4">
            {/* Target Gender Selector directly above Title */}
            <div data-deliverable-look-picker className="space-y-1.5">
              <p className="text-xs font-semibold text-[#09090B]">
                {locale === 'en'
                  ? 'Target gender for this template?'
                  : '해당 콘텐츠의 타겟 성별이 있나요?'}
              </p>
              <div
                role="radiogroup"
                aria-label={locale === 'en' ? 'Target gender' : '타겟 성별'}
                className="grid grid-cols-3 gap-1.5"
              >
                {(
                  [
                    { id: 'female' as const, label: locale === 'en' ? 'Women' : '여성' },
                    { id: 'male' as const, label: locale === 'en' ? 'Men' : '남성' },
                    { id: 'any' as const, label: locale === 'en' ? 'Both' : '둘 다' },
                  ]
                ).map((option) => {
                  const active = look === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-deliverable-look={option.id}
                      disabled={disabled}
                      onClick={() => setLook(option.id)}
                      className={`min-h-9 rounded-full border px-2 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-[#09090B] bg-[#09090B] text-white'
                          : 'border-[#E4E4E7] bg-[#F6F6F7] text-[#52525B] hover:border-[#09090B] hover:text-[#09090B]'
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 border-t border-[#E4E4E7] pt-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#09090B]">{sCopy.primaryTitleLabel}</span>
                <button
                  type="button"
                  data-recipe-translate-title
                  disabled={disabled || translating || (primaryTitle.trim().length < 2 && title.trim().length < 2 && titleKo.trim().length < 2)}
                  onClick={() => void translateTitleNow(titleKo.trim() || title.trim() || primaryTitle.trim(), true)}
                  className="inline-flex min-h-7 items-center rounded-full border border-[#E4E4E7] px-2.5 text-[11px] font-medium text-[#09090B] hover:border-[#09090B] disabled:opacity-40"
                >
                  {translating ? sCopy.translating : chatCopy.deliverableTranslateBtn}
                </button>
              </div>

              <input
                data-deliverable-title-ko
                aria-label={chatCopy.deliverableTitleKoLabel}
                {...(locale === 'ko'
                  ? { 'data-recipe-primary-title': true }
                  : { 'data-recipe-counterpart-title': true })}
                value={titleKo}
                onChange={(e) => {
                  const next = e.target.value;
                  setTitleKo(next);
                  if (locale === 'ko' || !title.trim()) {
                    handlePrimaryTitleChange(next);
                  } else {
                    counterpartEditedRef.current = true;
                  }
                }}
                onBlur={(e) => {
                  const next = e.target.value.trim();
                  if (next.length >= 2 && !title.trim()) {
                    void translateTitleNow(next, false);
                  }
                }}
                minLength={2}
                maxLength={120}
                placeholder={chatCopy.deliverableTitleKoPlaceholder}
                className={FIELD}
              />

              <input
                data-deliverable-title-en
                aria-label={chatCopy.deliverableTitleEnLabel}
                {...(locale === 'en'
                  ? { 'data-recipe-primary-title': true }
                  : { 'data-recipe-counterpart-title': true })}
                value={title}
                onChange={(e) => {
                  const next = e.target.value;
                  setTitle(next);
                  if (locale === 'en' || !titleKo.trim()) {
                    setPrimaryTitle(next);
                  } else {
                    counterpartEditedRef.current = true;
                  }
                }}
                onBlur={(e) => {
                  const next = e.target.value.trim();
                  if (next.length >= 2 && !titleKo.trim()) {
                    void translateTitleNow(next, false);
                  }
                }}
                minLength={2}
                maxLength={120}
                placeholder={chatCopy.deliverableTitleEnPlaceholder}
                className={FIELD}
              />
            </div>

            {!company && quote ? (
              <div data-deliverable-pricing-control className="space-y-2 border-t border-[#E4E4E7] pt-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#09090B]">
                    {locale === 'en' ? 'Creator pricing & 80% payout' : '내 판매 가격 · 80% 수익 설정'}
                  </span>
                  <span className="font-mono text-xs font-bold text-[#09090B] tabular-nums">
                    {quote.baseCredits + Math.ceil((royalty * 0.87509) / 10 - 1e-9)} cr · {won(quote.proposedKrw)}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={0}
                    max={ROYALTY_MAX_KRW}
                    step={ROYALTY_STEP_KRW}
                    value={royalty}
                    disabled={disabled}
                    aria-label={locale === 'en' ? 'Creator add-on price' : '메이커 추가 수익 설정'}
                    data-deliverable-royalty-slider
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      if (isRoyalty(next)) {
                        setRoyalty(next);
                      }
                    }}
                    className="h-1.5 flex-1 cursor-pointer accent-[#09090B]"
                  />
                  <span className="w-16 text-right font-mono text-[11px] text-[#52525B] tabular-nums">
                    +{royalty.toLocaleString('ko-KR')}원
                  </span>
                </div>
                <p className="text-[11px] leading-snug text-[#63636B]">
                  {locale === 'en'
                    ? `Base ${quote.baseCredits} cr + add-on · Est. creator payout ${earning ? won(earning.creator) : '—'}/make (80% net margin)`
                    : `기본 ${quote.baseCredits} cr + 추가 수익 · 1회 생성당 내 예상 수익 ${earning ? won(earning.creator) : '—'} (순마진 80%)`}
                </p>
              </div>
            ) : company && quote ? (
              <div data-deliverable-pricing-auto className="space-y-1.5 border-t border-[#E4E4E7] pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center rounded-full bg-[#09090B] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                    {locale === 'en' ? 'AUTO · 8% margin auto-priced' : 'AUTO · 8% 마진 자동 책정'}
                  </span>
                  <span className="font-mono text-xs font-bold text-[#09090B] tabular-nums">
                    {quote.baseCredits} cr · {won(quote.floorKrw)}
                  </span>
                </div>
                <p className="text-[11px] leading-snug text-[#63636B]">
                  {locale === 'en'
                    ? '100% company settlement · automatically calculated from recipe specs.'
                    : '100% 회사 정산 · 레시피 기준 8% 마진 자동 가격 적용'}
                </p>
              </div>
            ) : null}

            {editable ? (
              <div className="space-y-2 border-t border-[#E4E4E7] pt-3">
                {selfPublish && !isPublished ? (
                  <button
                    type="button"
                    data-deliverable-publish-cta
                    disabled={!ready || !!busy}
                    onClick={() => {
                      if (rights && checked.ok && exampleFile) {
                        void publish();
                      } else {
                        setAdvancedOpen(true);
                        setActiveStep(3);
                      }
                    }}
                    className="flex min-h-11 w-full items-center justify-center rounded-full bg-[#FF58AE] px-4 text-xs font-bold text-[#09090B] transition-colors hover:bg-[#FF389F] disabled:opacity-45"
                  >
                    {busy === 'publish'
                      ? copy.publishing
                      : locale === 'en'
                        ? 'Publish template now'
                        : '지금 바로 템플릿 공개하기'}
                  </button>
                ) : null}
                <div className="flex items-center gap-2">
                  {!isPublished ? (
                    <button
                      type="button"
                      disabled={!ready || !!busy}
                      onClick={() => void run('save', () => save())}
                      className={`${BUTTON_OUTLINE} min-h-8 flex-1 text-xs`}
                    >
                      {busy === 'save' ? copy.saving : copy.save}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      setAdvancedOpen(true);
                      setActiveStep(3);
                    }}
                    className="inline-flex min-h-8 flex-1 items-center justify-center rounded-full bg-[#09090B] px-3 text-xs font-semibold text-white"
                  >
                    {sCopy.step3} →
                  </button>
                </div>
                {selfPublish && !isPublished ? (
                  <p className="text-center text-[11px] leading-relaxed text-[#71717A]">
                    {locale === 'en'
                      ? 'Publishes immediately; automated post-QC only pauses if an issue is found.'
                      : '대기 없이 즉시 공개됩니다. 사후 자동 검수 미통과 시에만 비공개로 전환됩니다.'}
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="text-[11px] text-[#63636B]">{translateHint ?? chatCopy.deliverableTitleMinimalHint}</p>
            )}
          </section>
        </fieldset>

        <section
          data-recipe-preview
          data-presentation={presentation}
          className={previewOpen ? `${PANEL} space-y-3` : 'hidden'}
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">{copy.preview}</h2>
            <span className="rounded-full bg-[#F4F4F5] px-2.5 py-0.5 text-[11px] font-medium text-[#52525B]">
              {lookLabel(look)}
            </span>
          </div>
          <p className="text-xs opacity-60">{copy.previewHint}</p>
          <p className="font-display text-[1.6rem] leading-[0.95] font-black uppercase">
            {(locale === 'ko' && (titleKo || primaryTitle)) || title || '—'}
          </p>
          {presentation === 'story-first' ? (
            <>
              {howBlock}
              {exampleBlock}
              {makeBlock}
            </>
          ) : (
            <>
              {exampleBlock}
              {makeBlock}
              {howBlock}
            </>
          )}
        </section>
      </aside>

      <ImportWorksModal
        open={importModalOpen}
        mode="personal"
        formatId={formatId}
        copy={chatCopy}
        onClose={() => setImportModalOpen(false)}
        onImportedPersonal={handleImportedPersonal}
      />
    </div>
  );
}

function FileThumb({ file, alt, large = false }: { file: EditorFile; alt: string; large?: boolean }) {
  const src = `/api/makers/files/${file.id}`;
  const size = large ? 'w-full max-h-80' : 'h-20 w-20';
  if (file.kind === 'image') {
    return <img src={src} alt={alt} className={`${size} rounded-xl border border-hairline object-cover`} loading="lazy" />;
  }
  if (file.kind === 'audio') {
    return (
      <audio
        src={src}
        aria-label={alt}
        controls
        preload="metadata"
        className={large ? 'w-full' : 'h-12 w-44 rounded-lg border border-hairline'}
      />
    );
  }
  return (
    <video
      src={src}
      aria-label={alt}
      className={`${size} rounded-xl border border-hairline object-cover`}
      muted
      playsInline
      preload="metadata"
      controls={large}
    />
  );
}

type Labels = { selfie: string; pet?: string; partner?: string; reference: (n: number) => string; step: (n: number) => string };

const USER_SLOT = { kind: 'image', source: 'user', required: true } as const;
function castSlots(cast: EditorCast): Array<[string, Record<string, unknown>]> {
  if (cast === 'pet') return [[PET_SLOT, { ...USER_SLOT, role: 'pet' }]];
  if (cast === 'pet_with_me') return [[SELFIE_SLOT, USER_SLOT], [PET_SLOT, { ...USER_SLOT, role: 'pet' }]];
  if (cast === 'couple') return [[SELFIE_SLOT, USER_SLOT], [PARTNER_SLOT, { ...USER_SLOT, role: 'partner' }]];
  return [[SELFIE_SLOT, USER_SLOT]];
}

export function castTokens(cast: EditorCast, label: Labels): string[] {
  return castSlots(cast).map(([name]) =>
    name === PET_SLOT ? label.pet ?? label.selfie : name === PARTNER_SLOT ? label.partner ?? label.selfie : label.selfie,
  );
}

export function toRecipe(
  steps: StepState[],
  medium: EditorMedium,
  references: EditorFile[],
  label: Labels,
  notes?: RecipeNotes,
  cast: EditorCast = 'solo',
  guide?: RecipeGuideStep[],
  videoOutput?: VideoOutputOptions,
): Recipe {
  const customer = castSlots(cast);
  const pairs: Array<[string, string]> = [
    ...customer.map(([name], i) => [castTokens(cast, label)[i]!, name] as [string, string]),
    ...references.map((_, i) => [label.reference(i + 1), `ref${i + 1}`] as [string, string]),
  ];
  let images = 0;
  steps.forEach((step, i) => {
    if (step.kind === 'image') pairs.push([label.step(++images), `step${i + 1}`]);
  });
  const pattern = new RegExp(pairs.map(([text]) => escape(text)).sort((a, b) => b.length - a.length).join('|'), 'g');
  const names = new Map(pairs);
  const used = new Set<string>();
  const built = steps.map((step, i) => {
    const inputs: string[] = [];
    const prompt = step.text.replace(pattern, (match) => {
      const name = names.get(match)!;
      if (!inputs.includes(name)) inputs.push(name);
      used.add(name);
      return `{{${name}}}`;
    });
    const params =
      step.kind === 'image'
        ? { aspect: step.aspect }
        : { aspect: step.aspect, duration: step.duration, resolution: step.resolution };
    const note = step.note?.trim();
    return { id: `step${i + 1}`, kind: step.kind, engine: step.engine, inputs, prompt, ...(note ? { note } : {}), params };
  });

  const slots: Record<string, unknown> = Object.fromEntries(customer);
  references.forEach((file, i) => {
    if (used.has(`ref${i + 1}`)) slots[`ref${i + 1}`] = { kind: file.kind, source: 'creator', asset: file.id };
  });

  const videoSteps = built.filter((s) => s.kind === 'video');
  const audioRefIndex = videoOutput?.audioRefIndex ?? null;
  const audioFile = audioRefIndex && audioRefIndex >= 1 ? references[audioRefIndex - 1] : undefined;
  const hasAudioRef = medium === 'video' && audioFile?.kind === 'audio';
  const useStitched = medium === 'video' && (Boolean(videoOutput?.useStitchedSegments) || videoSteps.length > 1 || hasAudioRef);

  let output: Record<string, unknown>;
  if (medium === 'carousel') {
    output = { frames: built.map((s) => s.id) };
  } else if (useStitched && videoSteps.length > 0) {
    const segments = videoSteps.map((s) => ({ from: s.id }));
    if (hasAudioRef && audioRefIndex) {
      const audioSlot = `ref${audioRefIndex}`;
      slots[audioSlot] = { kind: 'audio', source: 'creator', asset: audioFile!.id };
      output = {
        segments,
        audio: audioSlot,
        ...(videoOutput?.audioStartSeconds && videoOutput.audioStartSeconds > 0
          ? { audioStartSeconds: videoOutput.audioStartSeconds }
          : {}),
      };
    } else {
      output = { segments };
    }
  } else {
    output = { from: built[built.length - 1]?.id ?? 'step1' };
  }

  const intro = notes?.intro.trim();
  const outro = notes?.outro.trim();
  const written = intro || outro ? { notes: { ...(intro ? { intro } : {}), ...(outro ? { outro } : {}) } } : {};
  const imageStepIds = new Set(built.filter((s) => s.kind === 'image').map((s) => s.id));
  const guidePairs = pairs.filter(([, name]) => name in slots || imageStepIds.has(name));
  const guidePattern = guidePairs.length
    ? new RegExp(guidePairs.map(([text]) => escape(text)).sort((a, b) => b.length - a.length).join('|'), 'g')
    : null;
  const guideNames = new Map(guidePairs);
  const preservedGuide = guide?.length
    ? {
        guide: guide.map((item) => {
          const meta = item.meta?.trim();
          const note = item.note?.trim();
          const prompt = guidePattern ? item.prompt.replace(guidePattern, (match) => `{{${guideNames.get(match)!}}}`) : item.prompt;
          return {
            title: item.title.trim(),
            kind: item.kind,
            ...(meta ? { meta } : {}),
            prompt,
            ...(note ? { note } : {}),
          };
        }),
      }
    : {};
  const extras = videoOutput?.extras;
  const hasV3Extras = Boolean(extras?.hasDialogue || extras?.options || extras?.dialogue);
  return {
    version: hasV3Extras ? 3 : 2,
    slots,
    steps: built,
    output,
    ...written,
    ...preservedGuide,
    ...(extras?.hasDialogue ? { hasDialogue: extras.hasDialogue } : {}),
    ...(extras?.options ? { options: extras.options } : {}),
    ...(extras?.dialogue ? { dialogue: extras.dialogue } : {}),
  } as unknown as Recipe;
}

function sentLength(recipe: Recipe, index: number): number {
  const step = recipe.steps[index];
  if (!step) return 0;
  const written = step.prompt.trim();
  if (verifiedPromptCharLimit(step.engine) === null) return written.length;
  try {
    return engineStepPrompt(recipe, { ...step, prompt: written }).length;
  } catch {
    return written.length;
  }
}

export function fromRecipe(
  raw: unknown,
  files: EditorFile[],
  label: Labels,
): {
  medium: EditorMedium;
  steps: StepState[];
  missingFile: boolean;
  notes: RecipeNotes;
  cast: EditorCast;
  guide?: RecipeGuideStep[];
  useStitchedSegments: boolean;
  audioRefIndex: number | null;
  audioStartSeconds: number;
} | null {
  if (raw === null || raw === undefined) return null;
  const checked = parseRecipe(raw);
  const recipe = checked.ok ? checked.recipe : lenient(raw);
  if (!recipe) return null;
  const references = files.filter((f) => f.role === 'reference');
  let missingFile = false;
  const imageIndex = new Map<string, number>();
  let images = 0;
  recipe.steps.forEach((step) => {
    if (step.kind === 'image') imageIndex.set(step.id, ++images);
  });
  const steps = recipe.steps.map((step) => ({
    kind: step.kind,
    engine: step.engine,
    note: typeof step.note === 'string' ? step.note : '',
    aspect: step.params.aspect,
    duration: step.kind === 'video' ? step.params.duration : 10,
    resolution: step.kind === 'video' ? step.params.resolution : ('720p' as const),
    text: step.prompt.replace(/\{\{\s*([a-z][a-z0-9_]*)\s*\}\}/g, (_m, name: string) => {
      if (name === SELFIE_SLOT) return label.selfie;
      const slot = recipe.slots[name];
      if (slot?.role === 'pet') return label.pet ?? label.selfie;
      if (slot?.role === 'partner') return label.partner ?? label.selfie;
      if (slot?.source === 'creator') {
        const at = references.findIndex((f) => f.id === slot.asset);
        if (at < 0) {
          missingFile = true;
          return `[?]`;
        }
        return label.reference(at + 1);
      }
      const n = imageIndex.get(name);
      return n ? label.step(n) : recipe.hasDialogue || recipe.dialogue || recipe.options ? `{{${name}}}` : `[?]`;
    }),
  }));

  const notes = {
    intro: typeof recipe.notes?.intro === 'string' ? recipe.notes.intro : '',
    outro: typeof recipe.notes?.outro === 'string' ? recipe.notes.outro : '',
  };
  const roles = Object.values(recipe.slots).map((slot) => slot.role);
  const cast: EditorCast = roles.includes('partner')
    ? 'couple'
    : roles.includes('pet')
      ? recipe.slots[SELFIE_SLOT]
        ? 'pet_with_me'
        : 'pet'
      : 'solo';
  const guide =
    Array.isArray(recipe.guide) && recipe.guide.length > 0
      ? recipe.guide
          .filter((item): item is RecipeGuideStep => typeof item === 'object' && item !== null)
          .map((item) => ({ ...item }))
      : undefined;

  const useStitchedSegments = 'segments' in recipe.output;
  let audioRefIndex: number | null = null;
  let audioStartSeconds = 0;
  if ('segments' in recipe.output && recipe.output.audio) {
    const audioSlot = recipe.slots[recipe.output.audio];
    if (audioSlot?.source === 'creator') {
      const at = references.findIndex((f) => f.id === audioSlot.asset);
      if (at < 0) missingFile = true;
      else audioRefIndex = at + 1;
    }
    if (typeof recipe.output.audioStartSeconds === 'number') {
      audioStartSeconds = recipe.output.audioStartSeconds;
    }
  }

  return {
    medium: checked.ok
      ? recipeMedium(recipe)
      : 'frames' in recipe.output
        ? 'carousel'
        : recipe.steps.some((s) => s.kind === 'video')
          ? 'video'
          : 'image',
    steps,
    missingFile,
    notes,
    cast,
    ...(guide?.length ? { guide } : {}),
    useStitchedSegments,
    audioRefIndex,
    audioStartSeconds,
  };
}

function lenient(raw: unknown): Recipe | null {
  try {
    const value = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Recipe;
    if ((value?.version !== 2 && value?.version !== 3) || !Array.isArray(value.steps) || !value.steps.length || typeof value.slots !== 'object' || !value.output) {
      return null;
    }
    if (value.steps.some((s) => (s.kind !== 'image' && s.kind !== 'video') || typeof s.prompt !== 'string' || !s.params || typeof s.engine !== 'string')) {
      return null;
    }
    return value;
  } catch {
    return null;
  }
}
