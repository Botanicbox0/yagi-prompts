'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  IMAGE_ASPECTS,
  IMAGE_ENGINES,
  IMAGE_ENGINE_IDS,
  VIDEO_ASPECTS,
  VIDEO_ENGINES,
  enginesForMedium,
  isImageEngine,
  isVideoEngine,
  resolveEngine,
} from '@/lib/images/engines';
import { videoEngineSpec } from '@/lib/video/models';
import { formatPromptChars, promptCharLimit } from '@/lib/engines/prompt-limits';
import { interpolate } from '@/lib/i18n/format';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import type { CompanyMakerOption } from '@/lib/makers/company-handle';
import { CompanyMakerPicker } from '@/components/admin/company-maker-picker';
import type { AdminMcpClientSnippet, AdminMcpTokenWire } from '@/lib/admin/mcp-tokens';
import type { Visibility } from '@/lib/content/visibility';
import { visibilityOptions } from '@/components/admin/labels';
import {
  TEMPLATE_COPILOT_MAX_IMAGES,
  TEMPLATE_COPILOT_MAX_IMAGE_BYTES,
} from '@/lib/admin/template-copilot-limits';
import {
  buildAdminRecipeSlotMap,
  compileAdminWorkflowToRecipe,
  recipeToWorkflowSteps,
  type CopilotDraftValidation,
  type CopilotWorkflowStep,
  type TemplateCopilotDraft,
  type TemplateCopilotReply,
} from '@/lib/admin/template-copilot-contract';
import { fileToCopilotVisionImage, uploadStudioReferenceFile } from '@/lib/admin/upload-studio-reference';
import type { PromptRow } from '@/lib/prompts/repo';
import type { TemplateTextInputSpec } from '@/lib/prompts/text-inputs';
import {
  AUDIO_MAX_BYTES,
  DEFAULT_PROMPT_MODEL,
  PROMPT_TEXT_MAX,
  PROMPT_TEXT_MIN,
  TEMPLATE_CASTS,
  TEMPLATE_MEDIA,
  USE_CASES,
  USE_CASE_MAX,
  USE_CASE_MIN,
  VIDEO_MAX_BYTES,
  promptModelOptions,
  type TemplateCast,
  type TemplateMedium,
} from '@/lib/prompts/schemas';
import { isMakerEngine, isStudioRecipeEngine, type Recipe } from '@/lib/recipes/schema';
import {
  emptyPostProcessSpec,
  type PostProcessSpec,
} from '@/lib/renders/post-process-contract';
import {
  STUDIO_REF_MAX_ATTACHED,
  STUDIO_REF_ROLES,
  computeTemplateReferenceSlots,
  totalReferenceVideoSeconds,
  validatePromptFixedReferences,
  type PromptFixedReference,
  type StudioRefKind,
  type StudioRefRole,
  type StudioReferenceAsset,
} from '@/lib/renders/studio-reference-contract';
import { checkLockBlock, TEMPLATE_LOCK_EXAMPLE, lockRulesText } from '@/lib/template-director/locks';
import { checkStylingBlock, TEMPLATE_STYLING_DEFAULT_BLOCK } from '@/lib/template-director/styling';
import { centsForKrw } from '@/lib/recipes/pricing';
import { TEMPLATE_AUDIENCES, type TemplateAudience } from '@/lib/template-look/look';
import {
  checkTemplatePriceFloor,
  computeAutoTemplatePrices,
  computeTemplatePriceFloor,
} from '@/lib/twings/auto-price';
import { formatKrw, suggestedKrw } from '@/lib/twings/products';
import { MediaDrop, type MediaDropLabels } from '@/components/admin/media-drop';
import { TemplatePostProcess } from '@/components/admin/template-post-process';
import { TemplateStylingHelper } from '@/components/admin/template-styling-helper';
import { TemplateTextInputs } from '@/components/admin/template-text-inputs';
import { templateChatStudioEn, templateChatStudioKo } from '@/messages/template-chat-studio';
import { TemplateChatWorkbench, type TemplateChatEngineOption } from '@/components/recipes/template-chat-workbench';
import { ImportWorksModal, type ImportedAdminItem } from '@/components/recipes/import-works-modal';
import { maskOutfitFaceHairGreyInBrowser } from '@/components/recipes/outfit-grey-mask';
import { buildTwoPanelGarmentSheetPrompt } from '@/lib/recipes/sota-compile-guard';

const CONTROL_CLS = 'admin-input w-full px-3 py-2 text-[13px] outline-none';
const LABEL_CLS = 'admin-field-label block text-[12px] font-semibold';
const BTN_CLS = 'admin-btn';
const BTN_PRIMARY_CLS = 'admin-btn admin-btn-primary';

interface AttachedAssetItem {
  assetId: string;
  kind: StudioRefKind;
  role: StudioRefRole;
  label: string;
  mime: string;
  bytes: number;
  durationSeconds: number | null;
  reusable: boolean;
}

interface VisionImage {
  name: string;
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  base64: string;
}

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  draft?: TemplateCopilotDraft | null;
  validation?: CopilotDraftValidation | null;
  warnings?: string[];
  applied?: boolean;
}

export interface AdminTemplateStudioProps {
  mode: 'create' | 'edit';
  initialStage: 'workflow' | 'media';
  row: PromptRow | null;
  initialRecipe: Recipe | null;
  recipeTemplate?: boolean;
  look?: TemplateAudience;
  magi2Open: boolean;
  fixedReferences: PromptFixedReference[];
  reusableReferences: StudioReferenceAsset[];
  referencesSchemaReady: boolean;
  initialPostProcessSpec: PostProcessSpec | null;
  postProcessSchemaReady: boolean;
  initialTextInputs?: readonly TemplateTextInputSpec[];
  textInputsSchemaReady?: boolean;
  companyMakers: CompanyMakerOption[];
  companyMakerLocked: boolean;
  hasMarksEditor?: boolean;
  existingMedia?: {
    videoSrc?: string;
    posterSrc?: string;
    audioSrc?: string;
    posterFocus?: { x: number; y: number };
  };
  copy: {
    admin: Dictionary['admin'];
    templatesAspects: Dictionary['templates']['aspects'];
    useCaseLabels: Record<string, string>;
    templateLook: Dictionary['templateLook'];
    editSheetSlots: Dictionary['editSheet']['slots'];
    editSheetLocks: Dictionary['editSheet']['locks'];
    editSheetShotOne: string;
    editSheetShotRange: string;
  };
}

function fromFixedRef(ref: PromptFixedReference): AttachedAssetItem {
  return {
    assetId: ref.assetId,
    kind: ref.kind,
    role: ref.role,
    label: ref.label,
    mime: ref.mime,
    bytes: ref.bytes,
    durationSeconds: ref.durationSeconds,
    reusable: ref.reusable,
  };
}

function fromStudioAsset(asset: StudioReferenceAsset): AttachedAssetItem {
  return {
    assetId: asset.id,
    kind: asset.kind,
    role: asset.role,
    label: asset.label,
    mime: asset.mime,
    bytes: asset.bytes,
    durationSeconds: asset.durationSeconds,
    reusable: asset.reusable,
  };
}

function defaultRecipeEngineFor(kind: 'image' | 'video'): string {
  return kind === 'image' ? 'seedream-5.5' : 'happywan';
}

function recipeCompatibleVideoEngines(): string[] {
  return ['happywan', 'seedance-2.5', 'seedance-2.0'];
}

function recipeCompatibleImageEngines(): string[] {
  return IMAGE_ENGINE_IDS.filter((id) => isMakerEngine(id) || isStudioRecipeEngine(id));
}

function createBlankStep(
  index: number,
  kind: 'image' | 'video',
  aspect: string,
  cast: TemplateCast,
): CopilotWorkflowStep {
  const baseToken = cast === 'couple' ? '{{selfie}} and {{partner}}' : cast === 'pet' ? '{{pet}}' : '{{selfie}}';
  const prompt =
    kind === 'image'
      ? `${baseToken} in editorial studio portrait, match ambient light temperature and natural matte-satin skin micro-relief.`
      : `${baseToken} moving smoothly through the scene with natural motion physics and light-adaptive skin detail.\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`;
  return {
    id: `shot${index}`,
    kind,
    engine: defaultRecipeEngineFor(kind),
    aspect: kind === 'video' ? (aspect && ['9:16', '16:9', '4:5', '1:1'].includes(aspect) ? aspect : '9:16') : aspect || '4:5',
    ...(kind === 'video' ? { duration: 5, resolution: '720p' as const } : {}),
    prompt,
    inputAssetIds: [],
  };
}

export function AdminTemplateStudio({
  mode,
  initialStage,
  row,
  initialRecipe,
  recipeTemplate,
  look,
  magi2Open,
  fixedReferences,
  reusableReferences,
  referencesSchemaReady,
  initialPostProcessSpec,
  postProcessSchemaReady,
  initialTextInputs,
  textInputsSchemaReady = false,
  companyMakers,
  companyMakerLocked,
  hasMarksEditor = false,
  existingMedia,
  copy,
}: AdminTemplateStudioProps) {
  const a = copy.admin;
  const ts = a.templateStudio;
  const chatCopy = a.promptsNew === 'New template' ? templateChatStudioEn : templateChatStudioKo;
  const creating = mode === 'create';
  const isRecipeTemplate = recipeTemplate ?? Boolean(initialRecipe);
  const formAnchorRef = useRef<HTMLDivElement>(null);
  const saveModeInputRef = useRef<HTMLInputElement>(null);
  const publishNowInputRef = useRef<HTMLInputElement>(null);
  const chatAssetInputRef = useRef<HTMLInputElement>(null);

  const [stage, setStage] = useState<'workflow' | 'media'>(initialStage);
  const [saveMode, setSaveMode] = useState<'draft' | 'publish'>(
    row?.status === 'pending' ? 'draft' : 'publish',
  );

  const hydratedRecipe = useMemo(
    () => (initialRecipe ? recipeToWorkflowSteps(initialRecipe) : null),
    [initialRecipe],
  );

  // Core template blueprint state
  const [title, setTitle] = useState(row?.title ?? '');
  const [titleKo, setTitleKo] = useState(row?.titleKo ?? '');
  const [slug, setSlug] = useState(row?.slug ?? '');
  const [handle, setHandle] = useState(row?.authorHandle ?? '');
  const [medium, setMedium] = useState<TemplateMedium>(row?.medium ?? 'video');
  const [cast, setCast] = useState<TemplateCast>(row?.cast ?? 'solo');
  const [audienceLook, setAudienceLook] = useState<TemplateAudience>(look ?? 'any');
  const [companyMakerId, setCompanyMakerId] = useState<string>(() =>
    row?.authorId && companyMakers.some((m) => m.userId === row.authorId) ? row.authorId : '',
  );
  const [engine, setEngine] = useState<string>(row?.engine ?? '');
  const [aspectDefault, setAspectDefault] = useState<string>(row?.aspectDefault ?? '9:16');
  const [runtimeSeconds, setRuntimeSeconds] = useState<string>(
    row?.runtimeSeconds != null ? String(row.runtimeSeconds) : '',
  );
  const [models, setModels] = useState<string[]>(row?.models ?? (creating ? ['happywan'] : [DEFAULT_PROMPT_MODEL]));
  const [promptText, setPromptText] = useState<string>(row?.promptText ?? '');
  const [useCases, setUseCases] = useState<string[]>(
    row?.useCase && row.useCase.length > 0 ? row.useCase : creating ? ['short-film'] : [],
  );
  const modelOptions = useMemo(
    () => promptModelOptions([...(row?.models ?? []), ...models]),
    [row?.models, models],
  );
  const initialPriceAutoSync = creating || ((row?.priceKrw ?? 0) === 0 && (row?.priceCents ?? 0) === 0);
  const initialAutoPrices = initialPriceAutoSync
    ? computeAutoTemplatePrices({
        medium: row?.medium ?? 'video',
        engine: row?.engine ?? null,
        runtimeSeconds: row?.runtimeSeconds ?? null,
        aspectDefault: row?.aspectDefault ?? '9:16',
        referenceVideoSeconds: totalReferenceVideoSeconds(fixedReferences),
        recipe: initialRecipe ?? null,
      })
    : null;
  const [priceAutoSync, setPriceAutoSync] = useState<boolean>(initialPriceAutoSync);
  const [priceCents, setPriceCents] = useState<string>(
    String(initialPriceAutoSync && initialAutoPrices ? initialAutoPrices.priceCents : (row?.priceCents ?? 0)),
  );
  const [priceKrw, setPriceKrw] = useState<string>(
    String(initialPriceAutoSync && initialAutoPrices ? initialAutoPrices.priceKrw : (row?.priceKrw ?? 0)),
  );
  const [price1080Cents, setPrice1080Cents] = useState<string>(
    String(initialPriceAutoSync && initialAutoPrices ? initialAutoPrices.price1080Cents : (row?.price1080Cents ?? 0)),
  );
  const [price1080Krw, setPrice1080Krw] = useState<string>(
    String(initialPriceAutoSync && initialAutoPrices ? initialAutoPrices.price1080Krw : (row?.price1080Krw ?? 0)),
  );
  const [textVisibility, setTextVisibility] = useState<Visibility>(
    row?.textVisibility ?? (creating ? 'pro' : 'public'),
  );
  const [featured, setFeatured] = useState<boolean>(row?.featured ?? false);
  const [sourceUrl, setSourceUrl] = useState<string>(row?.sourceUrl ?? '');
  const [processMd, setProcessMd] = useState<string>(row?.processMd ?? '');
  const [processMdKo, setProcessMdKo] = useState<string>(row?.processMdKo ?? '');
  const [aiPriceSuggestion, setAiPriceSuggestion] = useState<{ p720: number; p1080: number } | null>(null);

  // Workflow mode: single cut vs multi-clip Recipe v2
  const [workflowMode, setWorkflowMode] = useState<'single' | 'recipe'>(() =>
    hydratedRecipe && (hydratedRecipe.steps.length > 1 || Boolean(hydratedRecipe.outputAudioAssetId))
      ? 'recipe'
      : 'single',
  );
  const [workflowSteps, setWorkflowSteps] = useState<CopilotWorkflowStep[]>(() =>
    hydratedRecipe && hydratedRecipe.steps.length > 0
      ? hydratedRecipe.steps
      : [createBlankStep(1, row?.medium ?? 'video', row?.aspectDefault ?? '9:16', row?.cast ?? 'solo')],
  );
  const [outputAudioAssetId, setOutputAudioAssetId] = useState<string>(
    hydratedRecipe?.outputAudioAssetId ?? '',
  );
  const [outputAudioStartSec, setOutputAudioStartSec] = useState<string>(
    hydratedRecipe?.outputAudioStartSec != null ? String(hydratedRecipe.outputAudioStartSec) : '0',
  );

  // Asset library + attached reference items (up to 24)
  const [assetLibrary, setAssetLibrary] = useState<StudioReferenceAsset[]>(() => [...reusableReferences]);
  const [attachedRefs, setAttachedRefs] = useState<AttachedAssetItem[]>(() => {
    const base = fixedReferences.map(fromFixedRef);
    const seen = new Set(base.map((b) => b.assetId));
    if (hydratedRecipe) {
      for (const id of hydratedRecipe.assetIds) {
        if (!seen.has(id)) {
          const hit = reusableReferences.find((r) => r.id === id);
          if (hit) {
            base.push(fromStudioAsset(hit));
            seen.add(id);
          }
        }
      }
      if (hydratedRecipe.outputAudioAssetId && !seen.has(hydratedRecipe.outputAudioAssetId)) {
        const audioHit = reusableReferences.find((r) => r.id === hydratedRecipe.outputAudioAssetId);
        if (audioHit) base.push(fromStudioAsset(audioHit));
      }
    }
    return base;
  });

  // Live PostProcess state mirror for summary card
  const [livePostProcess, setLivePostProcess] = useState<PostProcessSpec>(
    () => initialPostProcessSpec ?? emptyPostProcessSpec(),
  );

  // Chat + upload + library + MCP UI state
  const [messages, setMessages] = useState<ChatTurn[]>([
    { id: 'welcome', role: 'assistant', content: ts.chatWelcome },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [visionImages, setVisionImages] = useState<VisionImage[]>([]);
  const [dropActive, setDropActive] = useState(false);
  const [uploadingPct, setUploadingPct] = useState<number | null>(null);
  const [assetError, setAssetError] = useState<string | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryFilter, setLibraryFilter] = useState<'all' | StudioRefKind>('all');
  const [mcpOpen, setMcpOpen] = useState(false);
  const [mcpLoaded, setMcpLoaded] = useState(false);
  const [mcpTokens, setMcpTokens] = useState<AdminMcpTokenWire[]>([]);
  const [mcpOrigin, setMcpOrigin] = useState('');
  const [mcpLabel, setMcpLabel] = useState('');
  const [mcpClient, setMcpClient] = useState<'claude' | 'codex' | 'antigravity'>('claude');
  const [mcpMinting, setMcpMinting] = useState(false);
  const [mcpCreatedToken, setMcpCreatedToken] = useState<string | null>(null);
  const [mcpSnippets, setMcpSnippets] = useState<AdminMcpClientSnippet[]>([]);
  const [mcpCopied, setMcpCopied] = useState(false);
  const [draftCheckError, setDraftCheckError] = useState<string | null>(null);
  const [engineMode, setEngineMode] = useState<'auto' | 'manual'>(() => (!row?.engine ? 'auto' : 'manual'));
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [greyMaskOutfitOnUpload, setGreyMaskOutfitOnUpload] = useState(false);
  const [translatingTitle, setTranslatingTitle] = useState(false);
  const [translateTitleHint, setTranslateTitleHint] = useState<string | null>(null);
  const translateTitleSeqRef = useRef(0);

  // Sync from PromptCreateFeedback draft restore / clear
  useEffect(() => {
    const form = formAnchorRef.current?.closest('form');
    if (!form) return;
    const onFormRootInput = (ev: Event) => {
      if (ev.target instanceof HTMLTextAreaElement && ev.target.name === 'promptText') {
        setPromptText(ev.target.value);
        return;
      }
      if (ev.target !== form) return;
      const val = (name: string) => {
        const el = form.elements.namedItem(name);
        return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement
          ? el.value
          : null;
      };
      const t = val('title');
      if (t !== null) setTitle(t);
      const tk = val('titleKo');
      if (tk !== null) setTitleKo(tk);
      const p = val('promptText');
      if (p !== null) setPromptText(p);
      const su = val('sourceUrl');
      if (su !== null) setSourceUrl(su);
      const pm = val('processMd');
      if (pm !== null) setProcessMd(pm);
      const pmk = val('processMdKo');
      if (pmk !== null) setProcessMdKo(pmk);
    };
    const onClear = () => {
      setTitle('');
      setTitleKo('');
      setPromptText('');
      setSourceUrl('');
      setProcessMd('');
      setProcessMdKo('');
      setUseCases([]);
    };
    form.addEventListener('input', onFormRootInput);
    window.addEventListener('twings:prompt-draft-clear', onClear);
    return () => {
      form.removeEventListener('input', onFormRootInput);
      window.removeEventListener('twings:prompt-draft-clear', onClear);
    };
  }, []);

  const hasUnlistedAuthor = Boolean(
    row?.authorId && !companyMakers.some((maker) => maker.userId === row.authorId),
  );
  const makerLocked = companyMakerLocked || hasUnlistedAuthor;

  const offeredVideoEngines = enginesForMedium('video', { includeMagi2: magi2Open });
  const offeredAllEngines: readonly string[] = [...offeredVideoEngines, ...IMAGE_ENGINE_IDS];
  const preservedEngine = row?.engine && !offeredAllEngines.includes(row.engine) ? row.engine : null;

  // Live Recipe compilation when in recipe mode
  const compiledRecipe = useMemo(() => {
    if (workflowMode !== 'recipe') return null;
    return compileAdminWorkflowToRecipe({
      cast,
      workflowSteps,
      attachedAssets: attachedRefs.map((item) => ({
        assetId: item.assetId,
        kind: item.kind,
        role: item.role,
        label: item.label,
        durationSeconds: item.durationSeconds,
      })),
      outputAudioAssetId: outputAudioAssetId || null,
      outputAudioStartSec: Number(outputAudioStartSec) || 0,
    });
  }, [workflowMode, cast, workflowSteps, attachedRefs, outputAudioAssetId, outputAudioStartSec]);

  const effectiveMedium: TemplateMedium =
    workflowMode === 'recipe' && compiledRecipe?.ok ? compiledRecipe.medium : medium;
  const effectiveEngine: string | null =
    workflowMode === 'recipe' && compiledRecipe?.ok ? compiledRecipe.engine : engine || null;
  const recipeStepDurationSum = useMemo(() => {
    const sum = workflowSteps.reduce(
      (acc, step) => acc + (step.kind === 'video' && Number(step.duration) > 0 ? Math.round(Number(step.duration)) : 0),
      0,
    );
    return sum > 0 ? sum : null;
  }, [workflowSteps]);
  const effectiveRuntime: number | null =
    workflowMode === 'recipe'
      ? (compiledRecipe?.ok ? compiledRecipe.runtimeSeconds : recipeStepDurationSum)
      : medium === 'video'
        ? (Number(runtimeSeconds) > 0 ? Math.round(Number(runtimeSeconds)) : null)
        : null;
  const effectivePromptFallback =
    workflowMode === 'recipe' && compiledRecipe?.ok ? compiledRecipe.legacyPromptText : promptText;

  // Slot numbering & validation for single-cut mode
  const slotPlan = useMemo(
    () =>
      computeTemplateReferenceSlots({
        cast,
        items: attachedRefs.map((item) => ({
          assetId: item.assetId,
          kind: item.kind,
          role: item.role,
          label: item.label,
          durationSeconds: item.durationSeconds,
          reusable: item.reusable,
        })),
      }),
    [cast, attachedRefs],
  );
  const refValidation = useMemo(
    () =>
      workflowMode === 'single'
        ? validatePromptFixedReferences({
            medium,
            cast,
            engine: engine || null,
            promptText,
            items: attachedRefs.map((item) => ({
              assetId: item.assetId,
              kind: item.kind,
              role: item.role,
              label: item.label,
              durationSeconds: item.durationSeconds,
              reusable: item.reusable,
            })),
          })
        : { ok: true, errors: [] as string[], warnings: [] as string[] },
    [workflowMode, medium, cast, engine, promptText, attachedRefs],
  );
  const videoSeconds = useMemo(() => totalReferenceVideoSeconds(attachedRefs), [attachedRefs]);

  const serializedFixedRefs = useMemo(() => {
    if (!referencesSchemaReady) return '';
    if (workflowMode === 'recipe') return '[]';
    return JSON.stringify(attachedRefs.map((i) => ({ assetId: i.assetId, role: i.role })));
  }, [referencesSchemaReady, workflowMode, attachedRefs]);

  const serializedRecipeJson = useMemo(() => {
    if (workflowMode === 'recipe') {
      return compiledRecipe?.ok ? JSON.stringify(compiledRecipe.recipe) : '';
    }
    return initialRecipe ? 'null' : '';
  }, [workflowMode, compiledRecipe, initialRecipe]);

  const lockCheck = useMemo(() => checkLockBlock(promptText), [promptText]);
  const stylingCheck = useMemo(() => checkStylingBlock(promptText), [promptText]);

  // Live deterministic auto-pricing & cost-floor calculation for Stage 2 pricing box
  const pricingInput = useMemo(
    () => ({
      medium: effectiveMedium,
      engine: effectiveEngine,
      runtimeSeconds: effectiveRuntime,
      aspectDefault: aspectDefault || '9:16',
      referenceVideoSeconds: videoSeconds,
      recipe: workflowMode === 'recipe' && compiledRecipe?.ok ? compiledRecipe.recipe : null,
      imageFrames: workflowMode === 'recipe' ? Math.max(1, workflowSteps.length) : 1,
    }),
    [
      effectiveMedium,
      effectiveEngine,
      effectiveRuntime,
      aspectDefault,
      videoSeconds,
      workflowMode,
      compiledRecipe,
      workflowSteps.length,
    ],
  );
  const autoPrices = useMemo(() => computeAutoTemplatePrices(pricingInput), [pricingInput]);
  const priceFloor = useMemo(() => computeTemplatePriceFloor(pricingInput), [pricingInput]);
  const needsRuntime =
    effectiveMedium === 'video' &&
    !(workflowMode === 'recipe' && compiledRecipe?.ok) &&
    (effectiveRuntime === null || effectiveRuntime <= 0);
  const priceFloorViolation = useMemo(() => {
    const krw = Math.max(0, Math.round(Number(priceKrw) || 0));
    const krw1080 = effectiveMedium === 'image' ? 0 : Math.max(0, Math.round(Number(price1080Krw) || 0));
    const check = checkTemplatePriceFloor({ priceKrw: krw, price1080Krw: krw1080 }, pricingInput);
    if (check.ok) return null;
    if (priceFloor === null) {
      return needsRuntime ? ts.priceNeedsRuntime : interpolate(ts.priceBelowFloor, { floor: '—' });
    }
    if (krw > 0 && krw < priceFloor.priceKrw) {
      return interpolate(ts.priceBelowFloor, { floor: formatKrw(priceFloor.priceKrw) });
    }
    if (krw1080 > 0 && priceFloor.price1080Krw > 0 && krw1080 < priceFloor.price1080Krw) {
      return interpolate(ts.price1080BelowFloor, { floor: formatKrw(priceFloor.price1080Krw) });
    }
    return ts.priceNeedsRuntime;
  }, [
    priceKrw,
    price1080Krw,
    effectiveMedium,
    pricingInput,
    priceFloor,
    needsRuntime,
    ts.priceNeedsRuntime,
    ts.priceBelowFloor,
    ts.price1080BelowFloor,
  ]);

  useEffect(() => {
    if (!priceAutoSync || !autoPrices) return;
    setPriceKrw(String(autoPrices.priceKrw));
    setPriceCents(String(autoPrices.priceCents));
    setPrice1080Krw(String(autoPrices.price1080Krw));
    setPrice1080Cents(String(autoPrices.price1080Cents));
  }, [priceAutoSync, autoPrices]);

  // Keep `models` checkboxes automatically aligned with the active studio engine on create so operators
  // never submit a HappyWan template tagged with a stale default Seedance model checkbox.
  useEffect(() => {
    if (!creating) return;
    const syncedModel = effectiveEngine || (effectiveMedium === 'video' ? 'happywan' : 'seedream-5.5');
    setModels((prev) => (prev.length === 1 && prev[0] === syncedModel ? prev : [syncedModel]));
  }, [creating, effectiveEngine, effectiveMedium]);

  // 750ms debounced auto-translation when typing Korean title without an English title yet.
  useEffect(() => {
    const trimmed = titleKo.trim();
    if (trimmed.length < 2 || title.trim().length > 0) return;
    const timer = window.setTimeout(() => {
      void translateAdminTitle(trimmed, false);
    }, 750);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [titleKo, title]);

  const liveCostFloor = useMemo(() => {
    if (!autoPrices) return null;
    if (autoPrices.mode === 'image' || autoPrices.mode === 'recipe-image') {
      const eng = resolveEngine(effectiveEngine, 'image');
      if (!isImageEngine(eng)) return null;
      const frames = workflowMode === 'recipe' ? Math.max(1, workflowSteps.length) : 1;
      return {
        kind: 'image' as const,
        engineLabel: IMAGE_ENGINES[eng].label,
        frames,
        proposed: autoPrices.priceKrw,
      };
    }
    if (
      autoPrices.mode === 'video-1080' ||
      autoPrices.mode === 'recipe-video-1080' ||
      autoPrices.price1080Krw === 0
    ) {
      return { kind: 'video1080' as const, p1080: autoPrices.priceKrw };
    }
    return { kind: 'videoDual' as const, p720: autoPrices.priceKrw, p1080: autoPrices.price1080Krw };
  }, [autoPrices, effectiveEngine, workflowMode, workflowSteps.length]);

  function addAssetToLibraryAndAttach(asset: StudioReferenceAsset, autoBindRole = true) {
    setAssetLibrary((prev) => (prev.some((a) => a.id === asset.id) ? prev : [asset, ...prev]));
    if (!autoBindRole) return;
    if (asset.kind === 'audio' && asset.role === 'audio') {
      // Also attach to attachedRefs so chat sees it and user can choose post-process BGM OR recipe audio
    }
    setAttachedRefs((prev) => {
      if (prev.some((p) => p.assetId === asset.id)) return prev;
      if (prev.length >= STUDIO_REF_MAX_ATTACHED) return prev;
      return [...prev, fromStudioAsset(asset)];
    });
  }

  const workbenchEngines = useMemo<TemplateChatEngineOption[]>(
    () => [
      ...offeredVideoEngines.map((id) => ({
        id,
        label: VIDEO_ENGINES[id as keyof typeof VIDEO_ENGINES]?.label ?? id,
        kind: 'video' as const,
      })),
      ...IMAGE_ENGINE_IDS.map((id) => ({
        id,
        label: IMAGE_ENGINES[id].label,
        kind: 'image' as const,
      })),
    ],
    [offeredVideoEngines],
  );

  async function translateAdminTitle(rawText: string, force = false) {
    const trimmed = rawText.trim();
    if (trimmed.length < 2) return;
    if (!force && title.trim() && titleKo.trim()) return;
    const seq = ++translateTitleSeqRef.current;
    setTranslatingTitle(true);
    setTranslateTitleHint(null);
    try {
      const res = await fetch('/api/admin/translate-title', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: trimmed }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        titleEn?: string;
        titleKo?: string;
      };
      if (seq !== translateTitleSeqRef.current) return;
      if (!res.ok || !json.ok || !json.titleEn || !json.titleKo) {
        setTranslateTitleHint(chatCopy.deliverableTitleHint);
        return;
      }
      if (force || !title.trim()) setTitle(json.titleEn);
      if (force || !titleKo.trim()) setTitleKo(json.titleKo);
      setTranslateTitleHint(chatCopy.deliverableTitleHint);
    } finally {
      if (seq === translateTitleSeqRef.current) setTranslatingTitle(false);
    }
  }

  function handleAdminStarter(choice: 'video' | 'image' | 'import') {
    if (choice === 'import') {
      setImportModalOpen(true);
      return;
    }
    setMedium(choice);
    setAspectDefault(choice === 'video' ? '9:16' : '4:5');
    if (engineMode === 'auto') {
      setEngine('');
      setWorkflowSteps((prev) =>
        prev.map((step, i) =>
          i === prev.length - 1
            ? {
                ...step,
                kind: choice,
                engine: choice === 'video' ? 'happywan' : 'seedream-5.5',
                aspect: choice === 'video' ? '9:16' : '4:5',
              }
            : step,
        ),
      );
    }
  }

  function handleAdminEngineMode(nextMode: 'auto' | 'manual') {
    setEngineMode(nextMode);
    if (nextMode === 'auto') {
      setEngine('');
      const targetEngine = effectiveMedium === 'video' ? 'happywan' : 'seedream-5.5';
      setWorkflowSteps((prev) =>
        prev.map((step, i) =>
          i === prev.length - 1 ? { ...step, engine: targetEngine } : step,
        ),
      );
    }
  }

  function handleAdminManualEngine(engineId: string) {
    setEngineMode('manual');
    setEngine(engineId);
    setWorkflowSteps((prev) =>
      prev.map((step, i) => (i === prev.length - 1 ? { ...step, engine: engineId } : step)),
    );
  }

  function addAdminTwoPanelGarmentStep() {
    const firstImg = attachedRefs.find((ref) => ref.kind === 'image');
    if (!firstImg) return;
    const targetVideoEngine = engineMode === 'manual' && engine && isVideoEngine(engine) ? engine : 'happywan';
    const targetSpec = videoEngineSpec(targetVideoEngine);
    const dur =
      Number(runtimeSeconds) > 0
        ? Math.min(targetSpec.maxDurationSeconds, Math.max(targetSpec.minDurationSeconds, Math.round(Number(runtimeSeconds))))
        : 5;
    const basePrompt = promptText.trim();
    setWorkflowMode('recipe');
    setWorkflowSteps([
      {
        id: 'garment_sheet',
        kind: 'image',
        engine: 'nano-banana-3',
        aspect: '16:9',
        prompt: buildTwoPanelGarmentSheetPrompt('@Image1', basePrompt),
        inputAssetIds: [firstImg.assetId],
      },
      {
        id: 'shot2',
        kind: 'video',
        engine: targetVideoEngine,
        aspect: aspectDefault || '9:16',
        duration: dur,
        resolution: '720p',
        prompt: `Keep the exact facial features, bone structure, hairline, and natural skin tone of {{selfie}}. Dress {{selfie}} in the person-free 2-panel front/back garment sheet {{garment_sheet}}. ${basePrompt}\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`.trim(),
        inputAssetIds: [],
      },
    ]);
  }

  function handleImportedAdmin(item: ImportedAdminItem) {
    setTitle(item.title || '');
    setTitleKo(item.titleKo ?? '');
    const importedMedium: TemplateMedium = item.medium === 'image' ? 'image' : 'video';
    setMedium(importedMedium);
    if (item.engine) {
      setEngineMode('manual');
      setEngine(item.engine);
    } else {
      setEngineMode('auto');
      setEngine('');
    }
    setAspectDefault(item.aspect ?? (importedMedium === 'image' ? '4:5' : '9:16'));
    setRuntimeSeconds(item.runtimeSeconds != null ? String(item.runtimeSeconds) : '');
    setPromptText(item.promptText || '');
    setWorkflowMode('single');
    if (item.title && !item.titleKo) {
      void translateAdminTitle(item.title, false);
    } else if (!item.title && item.titleKo) {
      void translateAdminTitle(item.titleKo, false);
    }
  }

  async function handleChatOrBlueprintFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    if (!referencesSchemaReady) {
      setAssetError(a.fixedReferences.schemaPending);
      return;
    }
    setAssetError(null);
    const newVisionImgs: VisionImage[] = [];
    for (const rawFile of Array.from(fileList)) {
      const file =
        greyMaskOutfitOnUpload && rawFile.type.startsWith('image/')
          ? await maskOutfitFaceHairGreyInBrowser(rawFile, 32)
          : rawFile;
      try {
        const asset = await uploadStudioReferenceFile({
          file,
          reusable: true,
          onProgress: (pct) => setUploadingPct(pct),
        });
        addAssetToLibraryAndAttach(asset, true);
        if (asset.kind === 'image') {
          const vision = await fileToCopilotVisionImage(file, TEMPLATE_COPILOT_MAX_IMAGE_BYTES);
          if (vision) newVisionImgs.push(vision);
        }
      } catch (err) {
        const code = err instanceof Error ? err.message : 'upload_failed';
        setAssetError(code === 'person_not_allowed' ? a.fixedReferences.uploadPersonBlocked : a.fixedReferences.uploadFailed);
      } finally {
        setUploadingPct(null);
      }
    }
    if (newVisionImgs.length > 0) {
      setVisionImages((prev) => [...prev, ...newVisionImgs].slice(0, TEMPLATE_COPILOT_MAX_IMAGES));
    }
    if (chatAssetInputRef.current) chatAssetInputRef.current.value = '';
  }

  function applyDraftToBlueprint(draft: TemplateCopilotDraft, turnId?: string) {
    const nextMedium = draft.medium ?? medium;
    const nextCast = draft.cast ?? cast;
    const nextEngine = draft.engine ?? (engine || null);
    const nextAspect =
      draft.aspectDefault ?? (aspectDefault || (nextMedium === 'image' ? '4:5' : '9:16'));
    const nextRuntime =
      draft.runtimeSeconds != null
        ? draft.runtimeSeconds
        : nextMedium === 'video'
          ? (Number(runtimeSeconds) > 0 ? Math.round(Number(runtimeSeconds)) : null)
          : null;
    const nextAudioAssetId =
      draft.outputAudioAssetId !== undefined ? (draft.outputAudioAssetId ?? '') : outputAudioAssetId;
    const nextAudioStartSec =
      draft.outputAudioStartSec != null ? draft.outputAudioStartSec : (Number(outputAudioStartSec) || 0);

    let nextAttachedRefs = attachedRefs;
    if (draft.fixedReferenceIds && draft.fixedReferenceIds.length > 0) {
      const next: AttachedAssetItem[] = [];
      for (const id of draft.fixedReferenceIds) {
        const hit =
          attachedRefs.find((r) => r.assetId === id) ??
          (() => {
            const lib = assetLibrary.find((l) => l.id === id);
            return lib ? fromStudioAsset(lib) : null;
          })();
        if (hit && !next.some((n) => n.assetId === hit.assetId)) next.push(hit);
      }
      if (next.length > 0) nextAttachedRefs = next;
    }

    const nextWorkflowMode =
      draft.workflowSteps && draft.workflowSteps.length > 0
        ? 'recipe'
        : draft.promptText
          ? 'single'
          : workflowMode;
    const nextWorkflowSteps =
      draft.workflowSteps && draft.workflowSteps.length > 0 ? draft.workflowSteps : workflowSteps;
    const nextCompiled =
      nextWorkflowMode === 'recipe' && nextWorkflowSteps.length > 0
        ? compileAdminWorkflowToRecipe({
            cast: nextCast,
            workflowSteps: nextWorkflowSteps,
            attachedAssets: nextAttachedRefs.map((item) => ({
              assetId: item.assetId,
              kind: item.kind,
              role: item.role,
              label: item.label,
              durationSeconds: item.durationSeconds,
            })),
            outputAudioAssetId: nextAudioAssetId || null,
            outputAudioStartSec: nextAudioStartSec,
          })
        : null;
    const nextAutoPrices = computeAutoTemplatePrices({
      medium: nextCompiled?.ok ? nextCompiled.medium : nextMedium,
      engine: nextCompiled?.ok ? nextCompiled.engine : nextEngine,
      runtimeSeconds: nextCompiled?.ok ? nextCompiled.runtimeSeconds : nextRuntime,
      aspectDefault: nextCompiled?.ok ? nextCompiled.aspectDefault : nextAspect,
      referenceVideoSeconds: totalReferenceVideoSeconds(nextAttachedRefs),
      recipe: nextCompiled?.ok ? nextCompiled.recipe : null,
      imageFrames: nextWorkflowMode === 'recipe' ? Math.max(1, nextWorkflowSteps.length) : 1,
    });

    if (draft.title) setTitle(draft.title);
    if (draft.titleKo) setTitleKo(draft.titleKo);
    if (draft.slug && mode === 'edit') setSlug(draft.slug);
    if (draft.medium) setMedium(draft.medium);
    if (draft.cast) setCast(draft.cast);
    if (draft.look) setAudienceLook(draft.look);
    if (draft.engine) setEngine(draft.engine);
    if (draft.aspectDefault) setAspectDefault(draft.aspectDefault);
    if (draft.runtimeSeconds != null) setRuntimeSeconds(String(draft.runtimeSeconds));
    if (draft.promptText) setPromptText(draft.promptText);
    if (draft.processMd !== undefined && draft.processMd !== null) setProcessMd(draft.processMd);
    if (draft.processMdKo !== undefined && draft.processMdKo !== null) setProcessMdKo(draft.processMdKo);
    if (draft.suggestedPriceKrw != null && draft.suggestedPriceKrw > 0) {
      const nextCents = draft.suggestedPriceCents ?? centsForKrw(draft.suggestedPriceKrw);
      const next1080Krw = draft.suggestedPrice1080Krw ?? 0;
      const next1080Cents =
        draft.suggestedPrice1080Cents ?? (next1080Krw > 0 ? centsForKrw(next1080Krw) : 0);
      setPriceKrw(String(draft.suggestedPriceKrw));
      setPriceCents(String(nextCents));
      setPrice1080Krw(String(next1080Krw));
      setPrice1080Cents(String(next1080Cents));
      setAiPriceSuggestion({
        p720: draft.suggestedPriceKrw,
        p1080: next1080Krw > 0 ? next1080Krw : draft.suggestedPriceKrw,
      });
      setPriceAutoSync(
        nextAutoPrices != null &&
          draft.suggestedPriceKrw === nextAutoPrices.priceKrw &&
          next1080Krw === nextAutoPrices.price1080Krw,
      );
    } else {
      setPriceAutoSync(true);
      if (nextAutoPrices) {
        setPriceKrw(String(nextAutoPrices.priceKrw));
        setPriceCents(String(nextAutoPrices.priceCents));
        setPrice1080Krw(String(nextAutoPrices.price1080Krw));
        setPrice1080Cents(String(nextAutoPrices.price1080Cents));
      }
    }
    if (draft.useCase && draft.useCase.length > 0) {
      setUseCases(draft.useCase.slice(0, USE_CASE_MAX));
    }
    if (nextAttachedRefs !== attachedRefs) {
      setAttachedRefs(nextAttachedRefs);
    }
    if (draft.workflowSteps && draft.workflowSteps.length > 0) {
      setWorkflowMode('recipe');
      setWorkflowSteps(draft.workflowSteps);
      if (draft.outputAudioAssetId !== undefined) {
        setOutputAudioAssetId(draft.outputAudioAssetId ?? '');
      }
      if (draft.outputAudioStartSec != null) {
        setOutputAudioStartSec(String(draft.outputAudioStartSec));
      }
    } else if (draft.promptText) {
      setWorkflowMode('single');
    }
    if (draft.postProcessSpec !== undefined) {
      window.dispatchEvent(
        new CustomEvent('twings:apply-post-process', { detail: { spec: draft.postProcessSpec } }),
      );
    }
    if (turnId) {
      setMessages((prev) => prev.map((m) => (m.id === turnId ? { ...m, applied: true } : m)));
    }
  }

  async function handleSendChat(overridePrompt?: string) {
    const text = (overridePrompt ?? chatInput).trim();
    if (!text || chatSending) return;
    setChatError(null);

    const userTurn: ChatTurn = { id: `u-${Date.now()}`, role: 'user', content: text };
    const nextTurns = [...messages, userTurn];
    setMessages(nextTurns);
    if (!overridePrompt) setChatInput('');
    setChatSending(true);

    try {
      const res = await fetch('/api/admin/prompt-copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextTurns
            .filter((t) => t.id !== 'welcome')
            .map((t) => ({ role: t.role, content: t.content })),
          currentForm: {
            title: title || undefined,
            titleKo: titleKo || undefined,
            slug: slug || undefined,
            medium: effectiveMedium,
            cast,
            engine: effectiveEngine,
            aspectDefault: aspectDefault || null,
            runtimeSeconds: effectiveRuntime,
            promptText: promptText || undefined,
          },
          attachedReferences: attachedRefs.map((ref) => ({
            assetId: ref.assetId,
            kind: ref.kind,
            role: ref.role,
            label: ref.label,
            durationSeconds: ref.durationSeconds,
          })),
          attachedImages: visionImages.map(({ mime, base64 }) => ({ mime, base64 })),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        message?: string;
        detail?: string;
        reply?: TemplateCopilotReply;
        validation?: CopilotDraftValidation | null;
      };
      if (!json.ok || !json.reply) {
        setChatError(json.message ?? json.detail ?? a.errInvalid);
        return;
      }
      const turnId = `a-${Date.now()}`;
      const assistantTurn: ChatTurn = {
        id: turnId,
        role: 'assistant',
        content: json.reply.assistantMessage,
        draft: json.reply.draft,
        validation: json.validation,
        warnings: json.reply.warnings,
        applied: Boolean(json.reply.draft),
      };
      setMessages((prev) => [...prev, assistantTurn]);
      if (json.reply.draft) {
        applyDraftToBlueprint(json.reply.draft);
      }
    } catch {
      setChatError(a.mediaUploadFailed);
    } finally {
      setChatSending(false);
    }
  }

  async function loadMcpPanel() {
    if (mcpLoaded) return;
    try {
      const res = await fetch('/api/admin/mcp-tokens', { cache: 'no-store' });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        origin?: string;
        tokens?: AdminMcpTokenWire[];
        snippets?: AdminMcpClientSnippet[];
      };
      if (res.ok && json.ok) {
        setMcpTokens(json.tokens ?? []);
        setMcpOrigin(json.origin ?? '');
        setMcpSnippets(json.snippets ?? []);
        setMcpLoaded(true);
      }
    } catch {
      // ignore
    }
  }

  async function handleMintMcpToken() {
    if (mcpMinting) return;
    setMcpMinting(true);
    try {
      const res = await fetch('/api/admin/mcp-tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'mint',
          clientId: mcpClient,
          label: mcpLabel.trim() || undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        token?: string;
        record?: AdminMcpTokenWire;
      };
      if (res.ok && json.ok && json.record) {
        setMcpCreatedToken(json.token ?? null);
        setMcpTokens((prev) => [json.record!, ...prev]);
        setMcpLabel('');
      }
    } finally {
      setMcpMinting(false);
    }
  }

  async function handleRevokeMcpToken(id: string) {
    const res = await fetch('/api/admin/mcp-tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'revoke', id }),
    });
    if (res.ok) {
      setMcpTokens((prev) => prev.filter((t) => t.id !== id));
    }
  }

  function insertIntoSinglePrompt(token: string) {
    setPromptText((prev) => {
      const needsSpace = prev.length > 0 && !/[\s\n]$/.test(prev);
      return `${prev}${needsSpace ? ' ' : ''}${token} `;
    });
  }

  function insertTokenIntoStep(stepIndex: number, token: string) {
    setWorkflowSteps((prev) =>
      prev.map((step, i) => {
        if (i !== stepIndex) return step;
        const needsSpace = step.prompt.length > 0 && !/[\s\n]$/.test(step.prompt);
        return { ...step, prompt: `${step.prompt}${needsSpace ? ' ' : ''}${token} ` };
      }),
    );
  }

  function toggleAssetInStep(stepIndex: number, assetId: string) {
    setWorkflowSteps((prev) =>
      prev.map((step, i) => {
        if (i !== stepIndex) return step;
        const has = step.inputAssetIds.includes(assetId);
        const nextIds = has
          ? step.inputAssetIds.filter((id) => id !== assetId)
          : [...step.inputAssetIds, assetId].slice(0, 6);
        return { ...step, inputAssetIds: nextIds };
      }),
    );
  }

  function prepareSaveMode(nextMode: 'draft' | 'publish', publishPending = false): boolean {
    setDraftCheckError(null);
    if (workflowMode === 'recipe' && compiledRecipe && !compiledRecipe.ok) {
      setDraftCheckError(compiledRecipe.errors.join(' · '));
      return false;
    }
    if (priceFloorViolation) {
      setDraftCheckError(priceFloorViolation);
      return false;
    }
    if (saveModeInputRef.current) saveModeInputRef.current.value = nextMode;
    if (publishNowInputRef.current) publishNowInputRef.current.value = publishPending ? '1' : '';
    setSaveMode(nextMode);
    return true;
  }

  const dropLabels: MediaDropLabels = {
    videoZone: a.mediaVideoZone,
    videoReplace: a.mediaVideoReplace,
    posterHeading: creating ? `${a.fieldPromptPoster} · ${a.requiredMark}` : a.fieldPromptPoster,
    frameScrub: a.mediaFrameScrub,
    framePick: a.mediaFramePick,
    framePicked: a.mediaFramePicked,
    frameLoading: a.mediaFrameLoading,
    frameUnavailable: a.mediaFrameUnavailable,
    posterZone: a.mediaPosterZone,
    posterPicked: a.mediaPosterPicked,
    posterHint: a.mediaPosterHint,
    cropHeading: a.mediaCropHeading,
    cropHint: a.mediaCropHint,
    cropPosition: a.mediaCropPosition,
    audioHeading: a.fieldPromptAudio,
    audioZone: a.mediaAudioZone,
    audioSaved: a.mediaAudioSaved,
    audioLoading: a.mediaAudioLoading,
    audioUnavailable: a.mediaAudioUnavailable,
    uploading: a.mediaUploading,
    uploaded: a.mediaUploaded,
    uploadedRetained: a.mediaUploadedRetained,
    uploadFailed: a.mediaUploadFailed,
    uploadTooLarge: a.mediaUploadTooLarge
      .replace('{videoMb}', String(VIDEO_MAX_BYTES / (1024 * 1024)))
      .replace('{audioMb}', String(AUDIO_MAX_BYTES / (1024 * 1024))),
    uploadBadType: a.mediaUploadBadType,
    uploadSession: a.mediaUploadSession,
    blockedUploading: a.mediaBlockedUploading,
    blockedFailed: a.mediaBlockedFailed,
  };

  const slotTokenMap = useMemo(() => buildAdminRecipeSlotMap(workflowSteps), [workflowSteps]);
  const audioAssets = assetLibrary.filter((aItem) => aItem.kind === 'audio');
  const attachedIdsSet = new Set(attachedRefs.map((i) => i.assetId));
  const filteredLibrary = assetLibrary.filter(
    (asset) => libraryFilter === 'all' || asset.kind === libraryFilter,
  );
  const activeMcpSnippet = mcpSnippets.find((s) => s.clientId === mcpClient) ?? mcpSnippets[0];

  const lockedPartSummary =
    lockCheck.state === 'ok'
      ? (() => {
          const product = lockCheck.locks.named.includes('product');
          return [
            ...lockCheck.locks.named.map((k) => copy.editSheetLocks[k]),
            ...lockCheck.locks.slots
              .filter((slot) => !(slot === 'prop' && product))
              .map((k) => copy.editSheetSlots[k]),
            ...lockCheck.locks.shots.map((r) =>
              r.from === r.to
                ? interpolate(copy.editSheetShotOne, { n: r.from })
                : interpolate(copy.editSheetShotRange, { from: r.from, to: r.to }),
            ),
          ];
        })()
      : [];
  const stylingPartSummary =
    stylingCheck.state === 'ok'
      ? [
          ...stylingCheck.styling.styled.map((part) =>
            interpolate(a.templateStylingStyled, { part: copy.editSheetSlots[part] }),
          ),
          ...stylingCheck.styling.photo.map((part) =>
            interpolate(a.templateStylingPhoto, { part: copy.editSheetSlots[part] }),
          ),
        ]
      : [];

  return (
    <div ref={formAnchorRef} data-admin-template-studio className="flex flex-col gap-5">
      <input ref={saveModeInputRef} type="hidden" name="saveMode" defaultValue={saveMode} />
      <input ref={publishNowInputRef} type="hidden" name="publishNow" defaultValue="" />
      <input type="hidden" name="fixedReferencesJson" value={serializedFixedRefs} />
      <input type="hidden" name="recipeJson" value={serializedRecipeJson} />

      {/* Top 2-Stage Stepper */}
      <nav
        aria-label="Template Studio Workflow Stages"
        data-studio-stepper
        className="grid gap-3 sm:grid-cols-2"
      >
        <button
          type="button"
          data-studio-stage-tab="workflow"
          onClick={() => setStage('workflow')}
          className={`flex flex-col items-start gap-1 rounded-[10px] border p-3.5 text-left transition-colors ${
            stage === 'workflow'
              ? 'border-[var(--admin-ink)] bg-[var(--admin-surface-2)]'
              : 'border-hairline opacity-75 hover:opacity-100'
          }`}
        >
          <span
            className={`font-mono text-[11px] font-semibold uppercase ${
              stage === 'workflow' ? 'text-[var(--admin-ink)]' : 'text-[var(--admin-muted)]'
            }`}
          >
            {ts.stage1Number}
          </span>
          <span className="text-[14px] font-semibold">{ts.stage1Title}</span>
          <span className="text-[12px] opacity-70">{ts.stage1Hint}</span>
        </button>

        <button
          type="button"
          data-studio-stage-tab="media"
          onClick={() => setStage('media')}
          className={`flex flex-col items-start gap-1 rounded-[10px] border p-3.5 text-left transition-colors ${
            stage === 'media'
              ? 'border-[var(--admin-ink)] bg-[var(--admin-surface-2)]'
              : 'border-hairline opacity-75 hover:opacity-100'
          }`}
        >
          <span
            className={`font-mono text-[11px] font-semibold uppercase ${
              stage === 'media' ? 'text-[var(--admin-ink)]' : 'text-[var(--admin-muted)]'
            }`}
          >
            {ts.stage2Number}
          </span>
          <span className="text-[14px] font-semibold">{ts.stage2Title}</span>
          <span className="text-[12px] opacity-70">{ts.stage2Hint}</span>
        </button>
      </nav>

      {/* UNIFIED 2-PANE STUDIO: Left Chat & Blueprint Column + Right Sticky Deliverable Panel */}
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.25fr)_25rem]">
        <div data-studio-stage="workflow" className="flex min-w-0 flex-col gap-4">
          <TemplateChatWorkbench
            variant="admin"
            copy={chatCopy}
            medium={effectiveMedium === 'video' ? 'video' : 'image'}
            look={audienceLook}
            engineMode={engineMode}
            manualEngine={engine || (effectiveMedium === 'video' ? 'happywan' : 'seedream-5.5')}
            engines={workbenchEngines}
            onSelectStarter={handleAdminStarter}
            onChangeLook={setAudienceLook}
            onChangeEngineMode={handleAdminEngineMode}
            onChangeManualEngine={handleAdminManualEngine}
          />

          {/* Workflow Chat + Unified Drag-and-Drop Asset Uploader */}
          <section className="flex flex-col gap-4 rounded-[12px] border border-hairline bg-[var(--surface)]/30 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-hairline pb-3">
            <div>
              <h3 className="text-[15px] font-semibold">{ts.chatHeading}</h3>
              <p className="mt-1 text-[12px] opacity-75">{ts.chatSubheading}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                const next = !mcpOpen;
                setMcpOpen(next);
                if (next) void loadMcpPanel();
              }}
              className="admin-btn border border-hairline px-2.5 py-1 font-mono text-[11px]"
            >
              {ts.chatMcpToggle}
            </button>
          </div>

          {mcpOpen && (
            <div className="flex flex-col gap-3 rounded-[8px] border border-hairline bg-white p-3 text-[12px]">
              <p className="opacity-80">{a.templateCopilot.mcpIntro}</p>
              <div className="flex flex-wrap gap-2">
                {(['claude', 'codex', 'antigravity'] as const).map((cid) => (
                  <button
                    key={cid}
                    type="button"
                    onClick={() => setMcpClient(cid)}
                    className={`rounded border px-2 py-1 font-mono text-[11px] uppercase ${
                      mcpClient === cid
                        ? 'border-[var(--admin-ink)] bg-[#ECECEF] font-semibold text-[var(--admin-ink)]'
                        : 'border-hairline'
                    }`}
                  >
                    {cid}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={mcpLabel}
                  onChange={(ev) => setMcpLabel(ev.target.value)}
                  placeholder={a.templateCopilot.mcpMintLabel}
                  className="min-w-0 flex-1 rounded border border-hairline px-2.5 py-1.5 text-[12px]"
                />
                <button
                  type="button"
                  disabled={mcpMinting}
                  onClick={() => void handleMintMcpToken()}
                  className={BTN_PRIMARY_CLS}
                >
                  {mcpMinting ? a.templateCopilot.mcpMinting : a.templateCopilot.mcpMintButton}
                </button>
              </div>
              {mcpCreatedToken && (
                <div className="rounded border border-[var(--admin-line-strong)] bg-[var(--admin-surface-2)] p-2.5">
                  <p className="font-mono text-[11px] font-semibold text-[var(--admin-ink)]">
                    {a.templateCopilot.mcpTokenCreatedTitle}
                  </p>
                  <div className="mt-1 flex items-center gap-2">
                    <code className="min-w-0 flex-1 overflow-x-auto font-mono text-[11px]">
                      {mcpCreatedToken}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(mcpCreatedToken);
                        setMcpCopied(true);
                        setTimeout(() => setMcpCopied(false), 1500);
                      }}
                      className="admin-btn px-2 py-0.5 font-mono text-[11px]"
                    >
                      {mcpCopied ? a.templateCopilot.mcpCopied : a.templateCopilot.mcpCopyToken}
                    </button>
                  </div>
                </div>
              )}
              {activeMcpSnippet && (
                <pre className="max-h-32 overflow-auto rounded border border-hairline p-2 font-mono text-[10.5px]">
                  {activeMcpSnippet.configText.replace('<YOUR_TWADM_TOKEN>', mcpCreatedToken ?? '<YOUR_TWADM_TOKEN>')}
                </pre>
              )}
              {mcpTokens.length > 0 && (
                <ul className="flex flex-col gap-1 border-t border-hairline pt-2 font-mono text-[11px]">
                  {mcpTokens.map((tok) => (
                      <li key={tok.id} className="flex items-center justify-between gap-2">
                        <span>
                          {tok.label} · {tok.tokenPrefix}… ({mcpOrigin || 'admin.twings.app'})
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleRevokeMcpToken(tok.id)}
                          className="admin-text-danger underline"
                        >
                          {a.templateCopilot.mcpRevoke}
                        </button>
                      </li>
                    ))}
                </ul>
              )}
              <p className="font-mono text-[10.5px] opacity-60">{a.templateCopilot.mcpSecurityNote}</p>
            </div>
          )}

          {/* Chat Message Stream */}
          <div className="flex max-h-[380px] flex-col gap-2.5 overflow-y-auto rounded-[8px] border border-hairline bg-white p-3">
            {messages.map((turn) => (
              <div
                key={turn.id}
                className={`flex flex-col gap-1.5 rounded-[8px] p-3 text-[13px] ${
                  turn.role === 'user'
                    ? 'ml-6 border border-hairline bg-[var(--surface)]/40'
                    : 'mr-4 border border-hairline bg-white'
                }`}
              >
                <p className="whitespace-pre-wrap leading-relaxed">{turn.content}</p>
                {turn.validation && turn.validation.errors.length > 0 && (
                  <p className="font-mono text-[11px] admin-text-danger">
                    {turn.validation.errors.join(' · ')}
                  </p>
                )}
                {turn.warnings && turn.warnings.length > 0 && (
                  <p className="font-mono text-[11px] opacity-75">
                    {turn.warnings.join(' · ')}
                  </p>
                )}
                {turn.draft && (
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-2">
                    <span className="font-mono text-[11px] opacity-75">
                      {turn.draft.titleKo || turn.draft.title}
                      {turn.draft.workflowSteps?.length
                        ? ` · ${turn.draft.workflowSteps.length} cuts`
                        : turn.draft.engine
                          ? ` · ${turn.draft.engine}`
                          : ''}
                    </span>
                    <button
                      type="button"
                      data-size="sm"
                      onClick={() => applyDraftToBlueprint(turn.draft!, turn.id)}
                      className="admin-btn border-[var(--admin-ink)] font-mono text-[11px] font-semibold text-[var(--admin-ink)]"
                    >
                      {turn.applied ? ts.chatAppliedDraft : ts.chatApplyDraft}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Quick Starters */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
            <span className="font-mono opacity-60">{ts.quickPromptsLabel}</span>
            <button
              type="button"
              onClick={() =>
                void handleSendChat(
                  '첨부된 에셋을 바탕으로 9:16 세로 릴스 단일 컷 워크플로우와 엔딩 로고·BGM 후첨 스펙을 설계해줘.',
                )
              }
              className="rounded border border-[var(--admin-line-strong)] px-2 py-1 hover:border-[var(--admin-ink)]"
            >
              {ts.quickPrompts.portraitReel}
            </button>
            <button
              type="button"
              onClick={() =>
                void handleSendChat(
                  '2개의 영상 컷(workflowSteps)을 연결하고 외장 BGM을 붙이는 멀티클립 레시피로 설계해줘.',
                )
              }
              className="rounded border border-[var(--admin-line-strong)] px-2 py-1 hover:border-[var(--admin-ink)]"
            >
              {ts.quickPrompts.multiClip}
            </button>
            <button
              type="button"
              onClick={() =>
                void handleSendChat(
                  '4:5 인스타그램 화보용 고화질 인물 스틸컷 템플릿 워크플로우를 설계해줘.',
                )
              }
              className="rounded border border-[var(--admin-line-strong)] px-2 py-1 hover:border-[var(--admin-ink)]"
            >
              {ts.quickPrompts.imageSet}
            </button>
          </div>

          {/* Unified Drag-and-Drop Asset Zone inside Chat */}
          <div
            onDragOver={(ev) => {
              ev.preventDefault();
              setDropActive(true);
            }}
            onDragLeave={() => setDropActive(false)}
            onDrop={(ev) => {
              ev.preventDefault();
              setDropActive(false);
              void handleChatOrBlueprintFiles(ev.dataTransfer.files);
            }}
            className={`flex flex-col gap-2.5 rounded-[10px] border-2 border-dashed p-3 transition-colors ${
              dropActive ? 'border-[var(--admin-ink)] bg-[#F2F2F5]' : 'border-hairline bg-white'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                ref={chatAssetInputRef}
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,audio/mpeg,audio/wav,audio/mp4,audio/aac,.mp3,.wav,.m4a,.aac"
                className="sr-only"
                onChange={(ev) => void handleChatOrBlueprintFiles(ev.target.files)}
              />
              <button
                type="button"
                disabled={!referencesSchemaReady || uploadingPct !== null}
                onClick={() => chatAssetInputRef.current?.click()}
                className={BTN_CLS}
              >
                {uploadingPct !== null
                  ? ts.chatUploading.replace('{percent}', String(uploadingPct))
                  : ts.chatDropBtn}
              </button>
              <button
                type="button"
                disabled={!referencesSchemaReady}
                onClick={() => setLibraryOpen((o) => !o)}
                className="font-mono text-[11.5px] underline opacity-80 hover:opacity-100"
              >
                {ts.chatLibraryBtn.replace('{count}', String(assetLibrary.length))}
              </button>
            </div>
            <p className="text-[11.5px] opacity-65">
              {dropActive ? ts.chatDropActive : a.fixedReferences.dropZone}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline/60 pt-2">
              <label className="flex cursor-pointer items-center gap-1.5 text-[11.5px] font-medium text-[#09090B]">
                <input
                  type="checkbox"
                  data-outfit-grey-mask-toggle
                  checked={greyMaskOutfitOnUpload}
                  onChange={(ev) => setGreyMaskOutfitOnUpload(ev.target.checked)}
                  className="h-3.5 w-3.5 accent-[#09090B]"
                />
                <span>{chatCopy.garmentGreyMaskToggle}</span>
              </label>
              {effectiveMedium === 'video' && attachedRefs.some((r) => r.kind === 'image') ? (
                <button
                  type="button"
                  data-add-two-panel-garment-step
                  onClick={addAdminTwoPanelGarmentStep}
                  className="rounded border border-[var(--admin-ink)] bg-white px-2.5 py-1 text-[11px] font-semibold text-[var(--admin-ink)] hover:bg-[#ECECEF]"
                >
                  + {chatCopy.garmentSheetAction}
                </button>
              ) : null}
            </div>
            {assetError && <p className="font-mono text-[11.5px] font-medium text-[var(--admin-ink)]">{assetError}</p>}

            {libraryOpen && (
              <div className="flex flex-col gap-2 rounded border border-hairline p-2.5">
                <div className="flex flex-wrap gap-1.5">
                  {(['all', 'image', 'video', 'audio'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setLibraryFilter(f)}
                      className={`rounded border px-2 py-0.5 font-mono text-[10.5px] ${
                        libraryFilter === f
                          ? 'border-[var(--admin-ink)] bg-[#ECECEF] font-semibold text-[var(--admin-ink)]'
                          : 'border-hairline'
                      }`}
                    >
                      {f === 'all'
                        ? a.fixedReferences.libraryAll
                        : f === 'image'
                          ? a.fixedReferences.libraryImage
                          : f === 'video'
                            ? a.fixedReferences.libraryVideo
                            : a.fixedReferences.libraryAudio}
                    </button>
                  ))}
                </div>
                {filteredLibrary.length === 0 ? (
                  <p className="text-[11.5px] opacity-65">{a.fixedReferences.libraryEmpty}</p>
                ) : (
                  <ul className="grid max-h-40 gap-1.5 overflow-y-auto sm:grid-cols-2">
                    {filteredLibrary.map((asset) => {
                      const already = attachedIdsSet.has(asset.id);
                      return (
                        <li
                          key={asset.id}
                          className="flex items-center justify-between gap-2 rounded border border-hairline px-2 py-1 text-[11.5px]"
                        >
                          <span className="truncate font-mono">
                            [{asset.kind.toUpperCase()}] {asset.label}
                          </span>
                          <button
                            type="button"
                            disabled={already || attachedRefs.length >= STUDIO_REF_MAX_ATTACHED}
                            onClick={() => addAssetToLibraryAndAttach(asset, true)}
                            className="shrink-0 font-mono text-[10.5px] font-semibold text-[var(--admin-ink)] underline disabled:opacity-40"
                          >
                            {already ? a.fixedReferences.libraryAttached : a.fixedReferences.libraryAttach}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {/* Chat Prompt Composer */}
            <div className="flex flex-col gap-2 border-t border-hairline pt-2.5 sm:flex-row">
              <textarea
                rows={3}
                value={chatInput}
                onChange={(ev) => setChatInput(ev.target.value)}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) {
                    ev.preventDefault();
                    void handleSendChat();
                  }
                }}
                placeholder={ts.chatPlaceholder}
                className={`${CONTROL_CLS} min-w-0 flex-1 bg-white`}
              />
              <button
                type="button"
                disabled={chatSending || !chatInput.trim()}
                onClick={() => void handleSendChat()}
                className={`${BTN_PRIMARY_CLS} shrink-0 self-end`}
              >
                {chatSending ? ts.chatSending : ts.chatSend}
              </button>
            </div>
            {chatError && <p className="font-mono text-[11.5px] font-medium text-[var(--admin-ink)]">{chatError}</p>}
          </div>
        </section>

        {/* COLLAPSIBLE ADVANCED WORKFLOW BLUEPRINT */}
        <details open={!creating} className="rounded-[12px] border border-hairline bg-white">
          <summary className="cursor-pointer px-4 py-3 text-[13px] font-semibold text-[#09090B]">
            {chatCopy.advancedToggle}
          </summary>
          <section className="flex flex-col gap-4 border-t border-hairline p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
              <h3 className="text-[15px] font-semibold">{ts.blueprintHeading}</h3>
              <div className="inline-flex rounded border border-hairline p-0.5 font-mono text-[11px]">
                <button
                  type="button"
                  onClick={() => setWorkflowMode('single')}
                  className={`rounded px-2.5 py-1 ${
                    workflowMode === 'single' ? 'bg-[#ECECEF] font-semibold text-[var(--admin-ink)]' : 'opacity-75'
                  }`}
                >
                  {ts.modeSingle}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWorkflowMode('recipe');
                    if (workflowSteps.length === 0) {
                      setWorkflowSteps([createBlankStep(1, medium, aspectDefault || '9:16', cast)]);
                    }
                  }}
                  className={`rounded px-2.5 py-1 ${
                    workflowMode === 'recipe' ? 'bg-[#ECECEF] font-semibold text-[var(--admin-ink)]' : 'opacity-75'
                  }`}
                >
                  {interpolate(ts.modeRecipe, { count: workflowSteps.length })}
                </button>
              </div>
            </div>

            {/* Core Configuration Strip */}
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="admin-field block">
              <span className={LABEL_CLS}>{a.fieldTemplateMedium}</span>
              <select
                name="medium"
                value={effectiveMedium}
                onChange={(ev) => setMedium(ev.target.value as TemplateMedium)}
                className={`mt-1 ${CONTROL_CLS}`}
              >
                {TEMPLATE_MEDIA.map((m) => (
                  <option key={m} value={m}>
                    {a.templateMedia[m]}
                  </option>
                ))}
              </select>
            </label>
            <label className="admin-field block">
              <span className={LABEL_CLS}>{a.fieldTemplateCast}</span>
              <select
                name="cast"
                value={cast}
                data-admin-cast
                onChange={(ev) => setCast(ev.target.value as TemplateCast)}
                className={`mt-1 ${CONTROL_CLS}`}
              >
                {TEMPLATE_CASTS.map((c) => (
                  <option key={c} value={c}>
                    {a.templateCasts[c]}
                  </option>
                ))}
              </select>
            </label>
            {look !== undefined && (
              <label className="admin-field block">
                <span className={LABEL_CLS}>{copy.templateLook.adminLabel}</span>
                <select
                  name="look"
                  value={audienceLook}
                  data-admin-look
                  onChange={(ev) => setAudienceLook(ev.target.value as TemplateAudience)}
                  className={`mt-1 ${CONTROL_CLS}`}
                >
                  {TEMPLATE_AUDIENCES.map((val) => (
                    <option key={val} value={val}>
                      {val === 'any' ? copy.templateLook.adminAny : copy.templateLook[val]}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="admin-field block">
              <span className={LABEL_CLS}>{a.fieldTemplateEngine}</span>
              <select
                name="engine"
                value={workflowMode === 'recipe' && effectiveEngine ? effectiveEngine : engine}
                onChange={(ev) => setEngine(ev.target.value)}
                className={`mt-1 ${CONTROL_CLS}`}
              >
                <option value="">{a.templateEngineDefault}</option>
                {offeredVideoEngines.map((id) => (
                  <option key={id} value={id}>
                    {a.templateMedia.video} · {id === 'magi-2' ? VIDEO_ENGINES[id].label : id}
                  </option>
                ))}
                {IMAGE_ENGINE_IDS.map((id) => (
                  <option key={id} value={id}>
                    {a.templateMedia.image} · {IMAGE_ENGINES[id].label}
                  </option>
                ))}
                {preservedEngine && (
                  <option value={preservedEngine}>
                    {isVideoEngine(preservedEngine)
                      ? `${a.templateMedia.video} · ${VIDEO_ENGINES[preservedEngine].label} (${a.templateEngineOff})`
                      : `${preservedEngine} (${a.templateEngineOff})`}
                  </option>
                )}
              </select>
              {magi2Open && (
                <p data-admin-engine-hint="magi-2" className="mt-1 font-mono text-[0.72rem] opacity-70">
                  {a.templateEngineMagi2Hint}
                </p>
              )}
            </label>
            <label className="admin-field block">
              <span className={LABEL_CLS}>{a.fieldTemplateAspect}</span>
              <select
                name="aspectDefault"
                value={aspectDefault}
                onChange={(ev) => setAspectDefault(ev.target.value)}
                className={`mt-1 ${CONTROL_CLS}`}
              >
                <option value="">{a.templateAspectDefault}</option>
                {[...new Set([...IMAGE_ASPECTS, ...VIDEO_ASPECTS])].map((asp) => (
                  <option key={asp} value={asp}>
                    {copy.templatesAspects[asp as keyof typeof copy.templatesAspects] ?? asp}
                  </option>
                ))}
              </select>
            </label>
            <label className="admin-field block">
              <span className={LABEL_CLS}>{a.fieldTemplateRuntime}</span>
              <input
                type="number"
                name="runtimeSeconds"
                min={1}
                step={1}
                value={workflowMode === 'recipe' && effectiveRuntime ? String(effectiveRuntime) : runtimeSeconds}
                onChange={(ev) => setRuntimeSeconds(ev.target.value)}
                className={`mt-1 ${CONTROL_CLS}`}
              />
            </label>
          </div>

          {(creating || row?.source === 'yagi') && (
            <CompanyMakerPicker
              mode="selector"
              initialMakers={companyMakers}
              value={companyMakerId}
              onChange={(nextId) => {
                setCompanyMakerId(nextId);
                if (nextId) setPriceAutoSync(true);
              }}
              locked={makerLocked}
              lockedAuthorId={row?.authorId ?? ''}
              lockedHandle={row?.authorHandle ?? null}
              onMakerUpdated={(updated, prevHandle) => {
                if (
                  companyMakerId === updated.userId &&
                  (handle === prevHandle || handle === `@${prevHandle}` || handle === '')
                ) {
                  setHandle(updated.publicProfile ? updated.handle : '');
                }
              }}
              labels={a.companyMakerManager}
            />
          )}

          {/* Attached Fixed Reference Chips (up to 24) */}
          <div className="flex flex-col gap-2 rounded-[8px] border border-hairline bg-[var(--surface)]/30 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-semibold uppercase">
                {ts.attachedAssetsHeading.replace('{count}', String(attachedRefs.length))}
              </span>
              {videoSeconds > 0 && (
                <span className="font-mono text-[11px] opacity-70">
                  {a.fixedReferences.videoCostNote.replace('{seconds}', String(videoSeconds))}
                </span>
              )}
            </div>
            {attachedRefs.length === 0 ? (
              <p className="text-[11.5px] opacity-65">{ts.attachedAssetsEmpty}</p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {attachedRefs.map((item, idx) => {
                  const chip = slotPlan.chips[idx];
                  return (
                    <li
                      key={item.assetId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-hairline bg-white px-2.5 py-1.5 text-[11.5px]"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        {workflowMode === 'single' && chip && (
                          <button
                            type="button"
                            onClick={() => insertIntoSinglePrompt(chip.token)}
                            className="rounded border border-[var(--admin-line-strong)] bg-[var(--admin-surface-2)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--admin-ink)]"
                          >
                            {chip.token}
                          </button>
                        )}
                        <span className="truncate font-medium">{item.label}</span>
                        <span className="font-mono text-[10.5px] opacity-60">
                          {item.kind}{item.durationSeconds ? ` ${Math.round(item.durationSeconds)}s` : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label={item.label}
                          value={item.role}
                          onChange={(ev) =>
                            setAttachedRefs((prev) =>
                              prev.map((r) =>
                                r.assetId === item.assetId ? { ...r, role: ev.target.value as StudioRefRole } : r,
                              ),
                            )
                          }
                          className="rounded border border-hairline px-1.5 py-0.5 font-mono text-[10.5px]"
                        >
                          {STUDIO_REF_ROLES.map((roleOpt) => (
                            <option key={roleOpt} value={roleOpt}>
                              {a.fixedReferences.roles[roleOpt]}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            setAttachedRefs((prev) => prev.filter((r) => r.assetId !== item.assetId))
                          }
                          className="font-mono text-[10.5px] text-[var(--admin-muted)] hover:text-[var(--admin-ink)]"
                        >
                          {a.fixedReferences.remove}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Workflow Body: Single-Cut Prompt OR Multi-Clip Recipe v2 Builder */}
          {workflowMode === 'single' ? (
            <div className="flex flex-col gap-3">
              <p className="text-[11.5px] opacity-70">{ts.singleCutHint}</p>
              {!isRecipeTemplate && (
                <TemplateStylingHelper
                  copy={a.stylingHelper}
                  partLabels={{ hair: copy.editSheetSlots.hair, makeup: copy.editSheetSlots.makeup }}
                  initialPrompt={promptText}
                  initialCast={cast}
                />
              )}
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="font-mono opacity-65">{a.fixedReferences.tokensLabel}:</span>
                {slotPlan.customerTokens.map((tok, i) => (
                  <button
                    key={tok}
                    type="button"
                    onClick={() => insertIntoSinglePrompt(tok)}
                    className="rounded border border-[var(--admin-line-strong)] px-2 py-0.5 font-mono hover:border-[var(--admin-ink)]"
                  >
                    {tok} ({i === 0 ? a.fixedReferences.customerSelfie : a.fixedReferences.customerPartner})
                  </button>
                ))}
                {slotPlan.chips.map((chip) => (
                  <button
                    key={chip.assetId}
                    type="button"
                    onClick={() => insertIntoSinglePrompt(chip.token)}
                    className="rounded border border-[var(--admin-line-strong)] px-2 py-0.5 font-mono text-[var(--admin-ink)] hover:border-[var(--admin-ink)]"
                  >
                    {chip.token} · {chip.label}
                  </button>
                ))}
              </div>
              {!refValidation.ok && (
                <p className="font-mono text-[11.5px] font-medium text-[var(--admin-ink)]">
                  {refValidation.errors.join(' · ')}
                </p>
              )}
              {refValidation.ok && refValidation.warnings.length > 0 && (
                <p className="font-mono text-[11px] opacity-70">
                  {interpolate(a.fixedReferences.unusedWarning, { tokens: refValidation.warnings.join(', ') })}
                </p>
              )}
              <label className="admin-field block">
                <span className={LABEL_CLS}>
                  {a.fieldPromptBody} · {formatPromptChars(promptText.length)} / {formatPromptChars(PROMPT_TEXT_MAX)}
                </span>
                <textarea
                  name="promptText"
                  rows={10}
                  required={!compiledRecipe?.ok}
                  minLength={PROMPT_TEXT_MIN}
                  maxLength={PROMPT_TEXT_MAX}
                  value={promptText}
                  onChange={(ev) => setPromptText(ev.target.value)}
                  className={`mt-1 font-mono ${CONTROL_CLS}`}
                />
              </label>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {/* Hidden fallback promptText populated by compiled recipe */}
              <textarea
                name="promptText"
                readOnly
                className="sr-only"
                aria-hidden
                value={effectivePromptFallback}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11.5px] opacity-70">{ts.recipeHint}</p>
                <button
                  type="button"
                  disabled={workflowSteps.length >= 6}
                  onClick={() =>
                    setWorkflowSteps((prev) => [
                      ...prev,
                      createBlankStep(prev.length + 1, medium, aspectDefault || '9:16', cast),
                    ])
                  }
                  className={BTN_CLS}
                >
                  + {ts.addStep}
                </button>
              </div>

              {workflowSteps.map((step, stepIdx) => {
                const slotIdsForStep = step.inputAssetIds
                  .map((id) => attachedRefs.find((r) => r.assetId === id))
                  .filter((r): r is AttachedAssetItem => Boolean(r));
                const stepCharCap = promptCharLimit(step.engine);
                const compatibleEngines =
                  step.kind === 'image' ? recipeCompatibleImageEngines() : recipeCompatibleVideoEngines();

                return (
                  <div
                    key={`${step.id}-${stepIdx}`}
                    className="flex flex-col gap-2.5 rounded-[8px] border border-hairline bg-[var(--surface)]/25 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[11.5px] font-semibold">
                        #{stepIdx + 1} · {step.id}
                      </span>
                      <div className="flex items-center gap-2">
                        <select
                          value={step.kind}
                          onChange={(ev) => {
                            const nextKind = ev.target.value === 'image' ? 'image' : 'video';
                            setWorkflowSteps((prev) =>
                              prev.map((s, idx) =>
                                idx === stepIdx
                                  ? {
                                      ...s,
                                      kind: nextKind,
                                      engine: defaultRecipeEngineFor(nextKind),
                                      aspect: nextKind === 'image' ? '4:5' : '9:16',
                                      ...(nextKind === 'video' ? { duration: 5, resolution: '720p' as const } : {}),
                                    }
                                  : s,
                              ),
                            );
                          }}
                          className="rounded border border-hairline px-2 py-1 font-mono text-[11px]"
                        >
                          <option value="video">{ts.stepKindVideo}</option>
                          <option value="image">{ts.stepKindImage}</option>
                        </select>
                        {workflowSteps.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setWorkflowSteps((prev) => prev.filter((_, idx) => idx !== stepIdx))
                            }
                            className="font-mono text-[11px] admin-text-danger underline"
                          >
                            {ts.removeStep}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-4">
                      <select
                        value={step.engine}
                        onChange={(ev) =>
                          setWorkflowSteps((prev) =>
                            prev.map((s, idx) => (idx === stepIdx ? { ...s, engine: ev.target.value } : s)),
                          )
                        }
                        className="rounded border border-hairline px-2 py-1 font-mono text-[11px] sm:col-span-2"
                      >
                        {compatibleEngines.map((eng) => (
                          <option key={eng} value={eng}>
                            {eng}
                          </option>
                        ))}
                      </select>
                      <select
                        value={step.aspect}
                        onChange={(ev) =>
                          setWorkflowSteps((prev) =>
                            prev.map((s, idx) => (idx === stepIdx ? { ...s, aspect: ev.target.value } : s)),
                          )
                        }
                        className="rounded border border-hairline px-2 py-1 font-mono text-[11px]"
                      >
                        {(step.kind === 'image' ? IMAGE_ASPECTS : VIDEO_ASPECTS).map((asp) => (
                          <option key={asp} value={asp}>
                            {asp}
                          </option>
                        ))}
                      </select>
                      {step.kind === 'video' && (() => {
                        const stepSpec = isVideoEngine(step.engine) ? videoEngineSpec(step.engine) : null;
                        const minSec = stepSpec?.minDurationSeconds ?? 2;
                        const maxSec = stepSpec?.maxDurationSeconds ?? 45;
                        return (
                          <input
                            type="number"
                            min={minSec}
                            max={maxSec}
                            value={step.duration ?? 5}
                            onChange={(ev) =>
                              setWorkflowSteps((prev) =>
                                prev.map((s, idx) =>
                                  idx === stepIdx
                                    ? { ...s, duration: Math.max(minSec, Math.min(maxSec, Number(ev.target.value) || 5)) }
                                    : s,
                                ),
                              )
                            }
                            aria-label={ts.stepDuration}
                            className="rounded border border-hairline px-2 py-1 font-mono text-[11px]"
                          />
                        );
                      })()}
                    </div>

                    {step.kind === 'video' && (
                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <label className="flex flex-col gap-0.5">
                          <span className="opacity-65">{ts.stepTrimStart}</span>
                          <input
                            type="number"
                            min={0}
                            max={45}
                            step={0.1}
                            value={step.trimStartSec ?? ''}
                            onChange={(ev) =>
                              setWorkflowSteps((prev) =>
                                prev.map((s, idx) =>
                                  idx === stepIdx
                                    ? { ...s, trimStartSec: ev.target.value === '' ? undefined : Number(ev.target.value) }
                                    : s,
                                ),
                              )
                            }
                            className="rounded border border-hairline px-2 py-1 font-mono text-[11px]"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5">
                          <span className="opacity-65">{ts.stepTrimEnd}</span>
                          <input
                            type="number"
                            min={0.1}
                            max={45}
                            step={0.1}
                            value={step.trimEndSec ?? ''}
                            onChange={(ev) =>
                              setWorkflowSteps((prev) =>
                                prev.map((s, idx) =>
                                  idx === stepIdx
                                    ? { ...s, trimEndSec: ev.target.value === '' ? undefined : Number(ev.target.value) }
                                    : s,
                                ),
                              )
                            }
                            className="rounded border border-hairline px-2 py-1 font-mono text-[11px]"
                          />
                        </label>
                      </div>
                    )}

                    {/* Per-step attached reference toggles */}
                    {attachedRefs.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        {attachedRefs
                          .filter((r) => r.kind === 'image' || step.kind === 'video')
                          .map((r) => {
                            const selected = step.inputAssetIds.includes(r.assetId);
                            return (
                              <button
                                key={r.assetId}
                                type="button"
                                onClick={() => toggleAssetInStep(stepIdx, r.assetId)}
                                className={`rounded border px-2 py-0.5 font-mono ${
                                  selected
                                    ? 'border-[var(--admin-ink)] bg-[#ECECEF] font-semibold text-[var(--admin-ink)]'
                                    : 'border-hairline opacity-70'
                                }`}
                              >
                                {selected ? '✓ ' : '+ '}
                                {r.label}
                              </button>
                            );
                          })}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                      <span className="font-mono opacity-65">{ts.stepTokensHint}</span>
                      <button
                        type="button"
                        onClick={() => insertTokenIntoStep(stepIdx, '{{selfie}}')}
                        className="rounded border border-hairline px-1.5 py-0.5 font-mono"
                      >
                        {'{{selfie}}'}
                      </button>
                      {cast === 'couple' && (
                        <button
                          type="button"
                          onClick={() => insertTokenIntoStep(stepIdx, '{{partner}}')}
                          className="rounded border border-hairline px-1.5 py-0.5 font-mono"
                        >
                          {'{{partner}}'}
                        </button>
                      )}
                      {cast === 'pet' && (
                        <button
                          type="button"
                          onClick={() => insertTokenIntoStep(stepIdx, '{{pet}}')}
                          className="rounded border border-hairline px-1.5 py-0.5 font-mono"
                        >
                          {'{{pet}}'}
                        </button>
                      )}
                      {stepIdx > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            insertTokenIntoStep(stepIdx, `{{${workflowSteps[stepIdx - 1]!.id}}}`)
                          }
                          className="rounded border border-hairline px-1.5 py-0.5 font-mono"
                        >
                          {`{{${workflowSteps[stepIdx - 1]!.id}}}`}
                        </button>
                      )}
                      {slotIdsForStep.map((item) => {
                        const tokName = slotTokenMap.get(item.assetId);
                        if (!tokName) return null;
                        const tok = `{{${tokName}}}`;
                        return (
                          <button
                            key={item.assetId}
                            type="button"
                            onClick={() => insertTokenIntoStep(stepIdx, tok)}
                            className="rounded border border-[var(--admin-line-strong)] bg-[var(--admin-surface-2)] px-1.5 py-0.5 font-mono text-[var(--admin-ink)]"
                          >
                            {tok}
                          </button>
                        );
                      })}
                      {cast !== 'pet' && checkStylingBlock(step.prompt).state === 'none' && (
                        <button
                          type="button"
                          onClick={() => insertTokenIntoStep(stepIdx, `\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`)}
                          className="rounded border border-[var(--admin-line-strong)] bg-[var(--admin-surface-2)] px-1.5 py-0.5 font-mono text-[var(--admin-ink)]"
                        >
                          + Template styling
                        </button>
                      )}
                    </div>

                    <textarea
                      rows={5}
                      value={step.prompt}
                      onChange={(ev) =>
                        setWorkflowSteps((prev) =>
                          prev.map((s, idx) => (idx === stepIdx ? { ...s, prompt: ev.target.value } : s)),
                        )
                      }
                      className={`font-mono ${CONTROL_CLS} bg-white text-[12px]`}
                    />
                    <span className="font-mono text-[10.5px] opacity-60">
                      {formatPromptChars(step.prompt.length)} / {formatPromptChars(stepCharCap)}
                    </span>
                  </div>
                );
              })}

              {/* Recipe-level BGM stitching selector */}
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-[11.5px]">
                  <span className="font-mono opacity-75">{ts.recipeAudioLabel}</span>
                  <select
                    value={outputAudioAssetId}
                    onChange={(ev) => setOutputAudioAssetId(ev.target.value)}
                    className="rounded border border-hairline px-2 py-1.5 text-[12px]"
                  >
                    <option value="">{ts.recipeAudioNone}</option>
                    {audioAssets.map((aud) => (
                      <option key={aud.id} value={aud.id}>
                        {aud.label}{aud.durationSeconds ? ` (${Math.round(aud.durationSeconds)}s)` : ''}
                      </option>
                    ))}
                  </select>
                </label>
                {outputAudioAssetId && (
                  <label className="flex flex-col gap-1 text-[11.5px]">
                    <span className="font-mono opacity-75">{a.postProcess.audioStartSec}</span>
                    <input
                      type="number"
                      min={0}
                      max={600}
                      step={0.5}
                      value={outputAudioStartSec}
                      onChange={(ev) => setOutputAudioStartSec(ev.target.value)}
                      className="rounded border border-hairline px-2 py-1.5 text-[12px]"
                    />
                  </label>
                )}
              </div>

              {compiledRecipe && (
                <p
                  className={`rounded border px-2.5 py-1.5 font-mono text-[11px] ${
                    compiledRecipe.ok
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800'
                      : 'border-[var(--op-danger-ink)] bg-[var(--op-danger-bg)] admin-text-danger'
                  }`}
                >
                  {compiledRecipe.ok
                    ? interpolate(ts.recipeValidBadge, {
                        medium: compiledRecipe.medium,
                        runtime: compiledRecipe.runtimeSeconds ? `${compiledRecipe.runtimeSeconds}s` : 'image',
                      })
                    : `${ts.recipeCompileErrorPrefix} ${compiledRecipe.errors.join(' · ')}`}
                </p>
              )}
            </div>
          )}

          {row !== null && (
            <div className="flex flex-col gap-1">
              {lockCheck.state === 'ok' && (
                <p data-template-locks="ok" className="font-mono text-[0.72rem] opacity-70">
                  {interpolate(a.templateLocksLine, { parts: lockedPartSummary.join(' · ') })}
                </p>
              )}
              {stylingCheck.state === 'ok' && (
                <p data-template-styling="ok" className="font-mono text-[0.72rem] opacity-70">
                  {interpolate(a.templateStylingLine, { parts: stylingPartSummary.join(' · ') })}
                </p>
              )}
              {stylingCheck.state === 'malformed' && (
                <p data-template-styling="malformed" className="font-mono text-[0.72rem] admin-text-danger">
                  {a.templateStylingMalformed}
                </p>
              )}
              {stylingCheck.state === 'none' && cast !== 'pet' && !isRecipeTemplate && workflowMode === 'single' && (
                <div className="flex flex-wrap items-center gap-2">
                  <p data-template-styling="missing" className="font-mono text-[0.72rem] admin-text-danger">
                    {a.templateStylingMissing}
                  </p>
                  <button
                    type="button"
                    data-insert-default-styling
                    onClick={() =>
                      setPromptText((prev) =>
                        prev.includes('Template styling:')
                          ? prev
                          : `${prev.trimEnd()}\n\n${TEMPLATE_STYLING_DEFAULT_BLOCK}`.trim(),
                      )
                    }
                    className="rounded border border-hairline bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--admin-ink)] hover:bg-[var(--admin-wash)]"
                  >
                    + 기본 스타일링 블록 넣기
                  </button>
                </div>
              )}
              {(lockCheck.state === 'malformed' || lockCheck.state === 'header_typo') && (
                <p data-template-locks={lockCheck.state} className="font-mono text-[0.72rem] admin-text-danger">
                  {lockCheck.state === 'malformed' ? a.templateLocksAll : a.templateLocksTypo}
                </p>
              )}
            </div>
          )}

          {/* Post-Process (Logo PNG + External BGM Replace/Mix + Subtitles + Loudness) */}
          <TemplatePostProcess
            initialSpec={initialPostProcessSpec}
            reusableAssets={assetLibrary}
            schemaReady={postProcessSchemaReady}
            labels={a.postProcess}
            uploadPersonBlockedLabel={a.fixedReferences.uploadPersonBlocked}
            uploadFailedLabel={a.fixedReferences.uploadFailed}
            onSpecChange={setLivePostProcess}
            onAssetUploaded={(uploaded) => addAssetToLibraryAndAttach(uploaded, false)}
          />

          <TemplateTextInputs
            initialItems={initialTextInputs ?? row?.textInputs ?? []}
            schemaReady={textInputsSchemaReady}
            promptText={workflowMode === 'single' ? promptText : undefined}
            labels={a.textInputs}
          />

          {draftCheckError && (
            <p className="rounded border border-[var(--op-danger-ink)] bg-[var(--op-danger-bg)] px-3 py-2 font-mono text-[12px] admin-text-danger">
              {draftCheckError}
            </p>
          )}

          {/* Stage 1 Primary Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3">
            <button
              type="submit"
              formNoValidate
              data-confirm-workflow-draft
              onClick={(ev) => {
                if (!prepareSaveMode('draft', false)) {
                  ev.preventDefault();
                }
              }}
              className={BTN_PRIMARY_CLS}
            >
              {ts.confirmWorkflowDraft}
            </button>
            <button
              type="button"
              data-go-media-stage
              onClick={() => setStage('media')}
              className={BTN_CLS}
            >
              {ts.goToMediaStep}
            </button>
          </div>
          </section>
        </details>
        </div>

        {/* RIGHT STICKY DELIVERABLE SIDE PANEL */}
        <div
          data-studio-stage="media"
          data-template-deliverable-panel
          className="flex flex-col gap-4 xl:sticky xl:top-[68px]"
        >
        {row?.status === 'pending' && (
          <div
            data-confirmed-draft-banner
            className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--admin-line-strong)] bg-[var(--admin-surface-2)] p-3.5"
          >
            <div>
              <p className="text-[13.5px] font-semibold text-[var(--admin-ink)]">{ts.confirmedBannerTitle}</p>
              <p className="mt-0.5 text-[12px] opacity-80">{ts.confirmedBannerBody}</p>
            </div>
            <span className="rounded border border-[var(--admin-line-strong)] bg-white px-2 py-0.5 font-mono text-[11px] text-[var(--admin-ink)]">
              {ts.draftStatusPending}
            </span>
          </div>
        )}

        {/* Confirmed Workflow Summary Card + Quick Cast / Look Controls */}
        <section
          data-admin-quick-cast-look
          className="flex flex-col gap-3 rounded-[10px] border border-hairline bg-[var(--surface)]/30 p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-col gap-1">
              <span className="font-mono text-[11px] font-semibold uppercase opacity-65">
                {ts.workflowSummaryHeading}
              </span>
              <p className="text-[14px] font-semibold">
                {titleKo || title || '—'}{title && titleKo ? ` (${title})` : ''}
              </p>
              <div className="flex flex-wrap gap-1.5 font-mono text-[11px] opacity-75">
                <span>{a.templateMedia[effectiveMedium]}</span>
                <span>· {a.templateCasts[cast]}</span>
                <span>· {effectiveEngine || a.templateEngineDefault}</span>
                <span>· {aspectDefault || '—'}</span>
                {effectiveRuntime && <span>· {effectiveRuntime}s</span>}
                <span>
                  · {workflowMode === 'recipe' ? `${workflowSteps.length} steps (Recipe)` : `${attachedRefs.length} refs`}
                </span>
                {livePostProcess.enabled && livePostProcess.audio && <span>· BGM ({livePostProcess.audio.mode})</span>}
                {livePostProcess.enabled && livePostProcess.logo && <span>· Logo PNG</span>}
                {livePostProcess.enabled && livePostProcess.subtitles.length > 0 && (
                  <span>· {livePostProcess.subtitles.length} subtitles</span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setStage('workflow')}
              className={BTN_CLS}
            >
              {ts.backToWorkflow}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t border-hairline pt-2.5 text-[11px]">
            <div className="flex items-center gap-1" role="group" aria-label={a.fieldTemplateCast}>
              <span className="font-mono opacity-65">{a.fieldTemplateCast}</span>
              {TEMPLATE_CASTS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCast(c)}
                  className={`rounded-full border px-2 py-0.5 font-medium ${
                    cast === c
                      ? 'border-[var(--admin-ink)] bg-[var(--admin-ink)] text-white'
                      : 'border-hairline bg-white text-[var(--admin-ink)] opacity-75 hover:opacity-100'
                  }`}
                >
                  {a.templateCasts[c]}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1" role="group" aria-label={chatCopy.lookQuestion}>
              <span className="font-mono opacity-65">타겟</span>
              {TEMPLATE_AUDIENCES.map((aud) => (
                <button
                  key={aud}
                  type="button"
                  onClick={() => setAudienceLook(aud)}
                  className={`rounded-full border px-2 py-0.5 font-medium ${
                    audienceLook === aud
                      ? 'border-[var(--admin-ink)] bg-[var(--admin-ink)] text-white'
                      : 'border-hairline bg-white text-[var(--admin-ink)] opacity-75 hover:opacity-100'
                  }`}
                >
                  {aud === 'female' ? chatCopy.lookFemale : aud === 'male' ? chatCopy.lookMale : chatCopy.lookAny}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Result Video + Frame-Scrubbing Poster Capture / Poster Image Upload */}
        <section className="rounded-[12px] border border-hairline bg-white p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[14px] font-semibold">{ts.mediaAndPosterHeading}</h3>
            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="font-mono text-[11.5px] font-semibold text-[var(--admin-ink)] underline underline-offset-4"
            >
              {chatCopy.deliverableImportBtn}
            </button>
          </div>
          <MediaDrop
            labels={dropLabels}
            videoName="video"
            posterName="poster"
            audioName="audio"
            {...(existingMedia?.videoSrc ? { existingVideoSrc: existingMedia.videoSrc } : {})}
            {...(existingMedia?.posterSrc ? { existingPosterSrc: existingMedia.posterSrc } : {})}
            {...(existingMedia?.posterFocus ? { existingPosterFocus: existingMedia.posterFocus } : {})}
            {...(existingMedia?.audioSrc ? { existingAudioSrc: existingMedia.audioSrc } : {})}
          />
          {hasMarksEditor &&
            (lockCheck.state === 'ok' ||
              (stylingCheck.state === 'ok' && stylingCheck.styling.styled.length > 0)) && (
              <div
                data-studio-marks-callout
                className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-hairline bg-[var(--surface)]/40 px-3 py-2 text-[12px]"
              >
                <span className="font-medium">{ts.marksCalloutTitle}</span>
                <a
                  href="#template-marks-panel"
                  className="font-mono text-[11.5px] font-semibold text-[var(--admin-ink)] underline underline-offset-4"
                >
                  {ts.marksCalloutCta}
                </a>
              </div>
            )}
        </section>

        {/* Bilingual Auto-Translated Deliverable Titles (KO + EN editable) */}
        <section className="flex flex-col gap-3 rounded-[12px] border border-hairline bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[14px] font-semibold">{chatCopy.deliverableHeading}</h3>
            <button
              type="button"
              disabled={translatingTitle || (titleKo.trim().length < 2 && title.trim().length < 2)}
              onClick={() => void translateAdminTitle(titleKo.trim() || title.trim(), true)}
              className="admin-btn border border-hairline px-2.5 py-1 text-[11px] disabled:opacity-40"
            >
              {translatingTitle ? chatCopy.composerRunning : chatCopy.deliverableTranslateBtn}
            </button>
          </div>

          <label className="admin-field block">
            <span className={LABEL_CLS}>{a.fieldPromptTitleKo}</span>
            <input
              type="text"
              name="titleKo"
              data-deliverable-title-ko
              required={creating}
              value={titleKo}
              onChange={(ev) => setTitleKo(ev.target.value)}
              onBlur={(ev) => {
                const next = ev.target.value.trim();
                if (next.length >= 2 && !title.trim()) {
                  void translateAdminTitle(next, false);
                }
              }}
              placeholder={chatCopy.deliverableTitleKoPlaceholder}
              className={`mt-1 ${CONTROL_CLS}`}
            />
          </label>

          <label className="admin-field block">
            <span className={LABEL_CLS}>{a.fieldPromptTitle}</span>
            <input
              type="text"
              name="title"
              data-deliverable-title-en
              required
              minLength={3}
              value={title}
              onChange={(ev) => setTitle(ev.target.value)}
              onBlur={(ev) => {
                const next = ev.target.value.trim();
                if (next.length >= 2 && !titleKo.trim()) {
                  void translateAdminTitle(next, false);
                }
              }}
              placeholder={chatCopy.deliverableTitleEnPlaceholder}
              className={`mt-1 ${CONTROL_CLS}`}
            />
          </label>

          <p className="text-[11px] text-[var(--admin-muted)]">
            {translateTitleHint ?? chatCopy.deliverableTitleHint}
          </p>
        </section>

        {/* Classification, Pricing, Visibility & Publish */}
        <section className="flex flex-col gap-4 rounded-[12px] border border-hairline bg-white p-4">
          <h3 className="text-[14px] font-semibold">{ts.classificationHeading}</h3>

          <div {...(creating ? { 'data-required-field': 'useCase' } : {})}>
            <span className={LABEL_CLS}>
              {a.colUseCase}
              {creating && ` · ${a.requiredMark}`}
            </span>
            {creating && (
              <p className="mt-1 font-mono text-[0.72rem] opacity-50">
                {interpolate(a.useCaseRequiredHint, { min: USE_CASE_MIN, max: USE_CASE_MAX })}
              </p>
            )}
            <div className="mt-1.5 flex flex-wrap gap-2">
              {USE_CASES.map((val) => {
                const checked = useCases.includes(val);
                return (
                  <label
                    key={val}
                    className="flex items-center gap-1.5 border border-hairline px-2 py-1 font-label text-[0.62rem] tracking-[0.1em] uppercase"
                  >
                    <input
                      type="checkbox"
                      name="useCase"
                      value={val}
                      checked={checked}
                      onChange={(ev) => {
                        setUseCases((prev) =>
                          ev.target.checked
                            ? [...new Set([...prev, val])]
                            : prev.filter((item) => item !== val),
                        );
                      }}
                      className="h-3 w-3"
                      style={{ accentColor: '#09090b' }}
                    />
                    {copy.useCaseLabels[val] ?? val}
                  </label>
                );
              })}
            </div>
          </div>

          <div
            data-auto-price-sync={priceAutoSync ? 'true' : 'false'}
            className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-hairline bg-[var(--surface)]/40 px-3 py-2 text-[12px]"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[0.72rem] font-medium">
                {priceAutoSync ? ts.autoPriceBadge : ts.autoPriceManualBadge}
              </span>
              {companyMakerId && priceAutoSync && (
                <span
                  data-company-auto-price="true"
                  className="rounded-full bg-[var(--admin-ink)] px-2 py-0.5 font-mono text-[10px] font-semibold text-white"
                >
                  {a.promptsNew === 'New template'
                    ? 'AUTO · In-house 8% margin sync'
                    : 'AUTO · 사내 계정 8% 마진 자동 동기화'}
                </span>
              )}
            </div>
            {!priceAutoSync && autoPrices && (
              <button
                type="button"
                data-auto-price-reset
                onClick={() => {
                  setPriceAutoSync(true);
                  setPriceKrw(String(autoPrices.priceKrw));
                  setPriceCents(String(autoPrices.priceCents));
                  setPrice1080Krw(String(autoPrices.price1080Krw));
                  setPrice1080Cents(String(autoPrices.price1080Cents));
                }}
                className="font-mono text-[11.5px] font-semibold text-[var(--admin-ink)] underline underline-offset-4"
              >
                {ts.autoPriceResetBtn}
              </button>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <label className="admin-field block">
              <span className={LABEL_CLS}>{a.fieldTemplatePrice}</span>
              <input
                type="number"
                name="priceCents"
                min={0}
                step={1}
                value={priceCents}
                onChange={(ev) => {
                  setPriceAutoSync(false);
                  setPriceCents(ev.target.value);
                }}
                className={`mt-1 ${CONTROL_CLS}`}
              />
            </label>
            <label className="admin-field block">
              <span className={LABEL_CLS}>{a.fieldTemplatePriceKrw}</span>
              <input
                type="number"
                name="priceKrw"
                min={0}
                step={100}
                value={priceKrw}
                placeholder={String(suggestedKrw(Number(priceCents) || 0))}
                onChange={(ev) => {
                  setPriceAutoSync(false);
                  setPriceKrw(ev.target.value);
                }}
                className={`mt-1 ${CONTROL_CLS}`}
              />
            </label>
            <label className="admin-field block">
              <span className={LABEL_CLS}>{a.fieldTemplatePrice1080}</span>
              <input
                type="number"
                name="price1080Cents"
                min={0}
                step={1}
                value={price1080Cents}
                onChange={(ev) => {
                  setPriceAutoSync(false);
                  setPrice1080Cents(ev.target.value);
                }}
                className={`mt-1 ${CONTROL_CLS}`}
              />
            </label>
            <label className="admin-field block">
              <span className={LABEL_CLS}>{a.fieldTemplatePrice1080Krw}</span>
              <input
                type="number"
                name="price1080Krw"
                min={0}
                step={100}
                value={price1080Krw}
                onChange={(ev) => {
                  setPriceAutoSync(false);
                  setPrice1080Krw(ev.target.value);
                }}
                className={`mt-1 ${CONTROL_CLS}`}
              />
            </label>
          </div>

          {priceFloorViolation && (
            <p
              data-price-below-floor
              role="alert"
              className="rounded-[6px] border border-[var(--op-danger-ink)] bg-[var(--op-danger-bg)] px-3 py-2 font-mono text-[0.75rem] font-medium admin-text-danger"
            >
              {priceFloorViolation}
            </p>
          )}
          {!liveCostFloor && needsRuntime && !priceFloorViolation && (
            <p data-price-needs-runtime className="font-mono text-[0.72rem] opacity-70">
              {ts.priceNeedsRuntime}
            </p>
          )}
          {liveCostFloor && (
            <p
              data-cost-floor={
                liveCostFloor.kind === 'image'
                  ? String(liveCostFloor.proposed)
                  : liveCostFloor.kind === 'video1080'
                    ? String(liveCostFloor.p1080)
                    : `${liveCostFloor.p720}/${liveCostFloor.p1080}`
              }
              className="font-mono text-[0.72rem] opacity-70"
            >
              {liveCostFloor.kind === 'image'
                ? interpolate(a.templateImageCostFloor, {
                    engine: liveCostFloor.engineLabel,
                    frames: String(liveCostFloor.frames),
                    price: formatKrw(liveCostFloor.proposed),
                  })
                : liveCostFloor.kind === 'video1080'
                  ? interpolate(a.templateCostFloor1080Only, { p1080: formatKrw(liveCostFloor.p1080) })
                  : interpolate(a.templateCostFloor, {
                      p720: formatKrw(liveCostFloor.p720),
                      p1080: formatKrw(liveCostFloor.p1080),
                    })}
            </p>
          )}
          {aiPriceSuggestion && (
            <p className="font-mono text-[0.72rem] text-[var(--admin-muted)]">
              {interpolate(ts.aiSuggestPriceNotice, {
                p720: formatKrw(aiPriceSuggestion.p720),
                p1080: formatKrw(aiPriceSuggestion.p1080),
              })}
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="admin-field block">
              <span className={LABEL_CLS}>{a.fieldPromptVisibility}</span>
              <select
                name="textVisibility"
                value={textVisibility}
                onChange={(ev) => setTextVisibility(ev.target.value as Visibility)}
                className={`mt-1 ${CONTROL_CLS}`}
              >
                {visibilityOptions(a).map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 font-label text-eyebrow uppercase">
                <input
                  type="checkbox"
                  name="featured"
                  checked={featured}
                  onChange={(ev) => setFeatured(ev.target.checked)}
                  className="h-3.5 w-3.5"
                  style={{ accentColor: '#09090b' }}
                />
                {a.fieldPromptFeatured}
              </label>
            </div>
          </div>

          {/* Models Checkboxes */}
          <div>
            <span className={LABEL_CLS}>{a.fieldItemModel}</span>
            <p data-model-tag-hint className="mt-1 font-mono text-[0.72rem] opacity-70">
              {ts.modelTagHint}
            </p>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {modelOptions.map((model) => {
                const checked = models.includes(model.id);
                return (
                  <label
                    key={model.id}
                    className="flex items-center gap-1.5 border border-hairline px-2 py-1 font-mono text-[11px]"
                  >
                    <input
                      type="checkbox"
                      name="models"
                      value={model.id}
                      checked={checked}
                      onChange={(ev) =>
                        setModels((prev) =>
                          ev.target.checked
                            ? [...new Set([...prev, model.id])]
                            : prev.filter((m) => m !== model.id),
                        )
                      }
                      className="h-3 w-3"
                      style={{ accentColor: '#09090b' }}
                    />
                    {model.label}
                  </label>
                );
              })}
            </div>
          </div>

          <details className="rounded border border-hairline p-3">
            <summary className="cursor-pointer font-mono text-[11.5px] font-semibold">
              {ts.advancedMetaToggle}
            </summary>
            <div className="mt-3 flex flex-col gap-3">
              {!creating && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="admin-field block">
                    <span className={LABEL_CLS}>{a.fieldPromptSlug}</span>
                    <input
                      type="text"
                      name="slug"
                      required
                      minLength={3}
                      value={slug}
                      onChange={(ev) => setSlug(ev.target.value)}
                      className={`mt-1 ${CONTROL_CLS}`}
                    />
                  </label>
                  <label className="admin-field block">
                    <span className={LABEL_CLS}>{a.fieldPromptHandle}</span>
                    <input
                      type="text"
                      name="handle"
                      value={handle}
                      onChange={(ev) => setHandle(ev.target.value)}
                      className={`mt-1 ${CONTROL_CLS}`}
                    />
                  </label>
                </div>
              )}
              <label className="admin-field block">
                <span className={LABEL_CLS}>{a.fieldSourceUrl}</span>
                <input
                  type="url"
                  name="sourceUrl"
                  value={sourceUrl}
                  onChange={(ev) => setSourceUrl(ev.target.value)}
                  className={`mt-1 ${CONTROL_CLS}`}
                />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="admin-field block">
                  <span className={LABEL_CLS}>{a.fieldProcess}</span>
                  <textarea
                    name="processMd"
                    rows={5}
                    value={processMd}
                    onChange={(ev) => setProcessMd(ev.target.value)}
                    className={`mt-1 ${CONTROL_CLS}`}
                  />
                </label>
                <label className="admin-field block">
                  <span className={LABEL_CLS}>{a.fieldProcessKo}</span>
                  <textarea
                    name="processMdKo"
                    rows={5}
                    value={processMdKo}
                    onChange={(ev) => setProcessMdKo(ev.target.value)}
                    className={`mt-1 ${CONTROL_CLS}`}
                  />
                </label>
              </div>
              <details data-template-locks-help className="border border-hairline p-2.5 text-[11px]">
                <summary className="cursor-pointer font-mono">{a.templateLocksHelp}</summary>
                <p className="mt-1.5 font-mono opacity-70">{lockRulesText(a.lockRules)}</p>
                <pre className="mt-1.5 overflow-auto border border-hairline p-2 font-mono whitespace-pre-wrap select-all">
                  {TEMPLATE_LOCK_EXAMPLE}
                </pre>
              </details>
            </div>
          </details>

          {/* Stage 2 Final Actions */}
          <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-[12px] border border-[var(--admin-line-strong)] bg-white/95 p-3 shadow-[var(--admin-daylight)] backdrop-blur">
            {creating ? (
              <>
                <button
                  type="submit"
                  data-template-publish
                  disabled={Boolean(priceFloorViolation)}
                  onClick={(ev) => {
                    if (!prepareSaveMode('publish', false)) ev.preventDefault();
                  }}
                  className={`${BTN_PRIMARY_CLS} disabled:cursor-not-allowed disabled:opacity-45`}
                >
                  {a.publishPrompt}
                </button>
                <button
                  type="submit"
                  formNoValidate
                  disabled={Boolean(priceFloorViolation)}
                  onClick={(ev) => {
                    if (!prepareSaveMode('draft', false)) ev.preventDefault();
                  }}
                  className={`${BTN_CLS} disabled:cursor-not-allowed disabled:opacity-45`}
                >
                  {ts.saveDraftChanges}
                </button>
              </>
            ) : row?.status === 'pending' ? (
              <>
                <button
                  type="submit"
                  data-template-publish
                  disabled={Boolean(priceFloorViolation)}
                  onClick={(ev) => {
                    if (!prepareSaveMode('publish', true)) ev.preventDefault();
                  }}
                  className={`${BTN_PRIMARY_CLS} disabled:cursor-not-allowed disabled:opacity-45`}
                >
                  {a.publishPrompt}
                </button>
                <button
                  type="submit"
                  formNoValidate
                  disabled={Boolean(priceFloorViolation)}
                  onClick={(ev) => {
                    if (!prepareSaveMode('draft', false)) ev.preventDefault();
                  }}
                  className={`${BTN_CLS} disabled:cursor-not-allowed disabled:opacity-45`}
                >
                  {ts.saveDraftChanges}
                </button>
              </>
            ) : (
              <button
                type="submit"
                disabled={Boolean(priceFloorViolation)}
                onClick={(ev) => {
                  if (!prepareSaveMode('publish', false)) ev.preventDefault();
                }}
                className={`${BTN_PRIMARY_CLS} disabled:cursor-not-allowed disabled:opacity-45`}
              >
                {a.saveEdits}
              </button>
            )}
          </div>
        </section>
      </div>
      </div>

      <ImportWorksModal
        open={importModalOpen}
        mode="admin"
        copy={chatCopy}
        onClose={() => setImportModalOpen(false)}
        onImportedAdmin={handleImportedAdmin}
      />
    </div>
  );
}
