import { isGoogleEngine, isImageAspect, isImageEngine, isOpenAiEngine, isSunraImageEngine, isVideoAspect, isVideoEngine, type ImageAspect, type VideoAspect } from '@/lib/images/engines';
import type { RenderProvider } from '@/lib/renders/repo';
import { RenderFailure, runImageRender, startVideoRender, type EngineOutput, type RenderEngineDeps, type RenderPhoto, type StepReference } from '@/lib/renders/engines';
import { CUSTOM_REF_SLOTS, type CustomRefSlot } from '@/lib/renders/cast-inputs';
import type { PersonalAudioMode } from '@/lib/template-director/schema';
import { applyCustomTextInputs, type CustomTextInputValues, type TemplateTextInputSpec } from '@/lib/prompts/text-inputs';
import type { CompiledPromptInputHandle, CompiledPromptStepSnapshot } from '@/lib/renders/compiled-prompt';
import { toSunraReferenceSyntax } from '@/lib/sunra/seedance';
import { extensionFor, type RenderStore } from '@/lib/renders/store';
import { assetReference } from '@/lib/identity/service';
import { engineStepPrompt, identityPath, isMakerEngine, isStudioRecipeEngine, outputSteps, partnerInputs, personInputs, recipeOutputAudioSlot, SELFIE_SLOT, type Recipe, type RecipeStep, type VideoRecipeStep } from './schema';
import { compileRecipeStepDialogue, type DialogueLanguage, type DialoguePetGender } from './dialogue-compiler';
import type { PendingVideoTask, RecipeState, StepRecord } from './repo';

/**
 * Runs a recipe's steps for one render job (docs/PLATFORM-2.0.md §7.3), reusing the engine adapters
 * the single-prompt path uses — no second engine client, no second failure vocabulary.
 *
 *   · image steps finish here, in order; each result is stored privately as `{job}/step-{id}.{ext}`
 *     and recorded, so a retry (or the pass after a face-asset wait) resumes after the done steps;
 *   · a film step is always last: it is handed to ModelArk and the pass's poll finishes the job;
 *   · references keep the step's `inputs` order — the same order `engineStepPrompt` numbers.
 *
 * How a reference reaches the engine: OpenAI, Gemini, Kling and Seedream take bytes (photo, maker file,
 * earlier result; `identityPath` = 'bytes'). Seedance takes the customer's face — the selfie OR an
 * earlier result made from it — only as an `asset://` from their verified group (`person()`), never as bytes;
 * a maker file goes as a short-lived private URL (or a data URL when the store serves none). Nothing
 * here bypasses the face check: a face that is still being compared parks the job (`wait`), a
 * refused one fails it, and the bytes providers run their own moderation on what they receive.
 *
 * Every failure carries the step id, recorded on the row as `code:step`.
 */

export type PersonReference = { kind: 'asset'; assetId: string } | { kind: 'wait'; assetId: string };
export interface MakerFile { key: string; mime: string; kind: 'image' | 'video' | 'audio'; bytes: Uint8Array }

export interface StepPromptOverrideArgs {
  step: RecipeStep;
  prompt: string;
  isOutput: boolean;
  customSlots: CustomRefSlot[];
  audioMode?: PersonalAudioMode;
}

export interface RecipeRunContext {
  jobId: string;
  recipe: Recipe;
  /** The buyer's aspect, applied to the result step(s) when it fits that kind; the recipe's own otherwise. */
  outputAspect: string;
  state: RecipeState;
  store: RenderStore;
  engines: RenderEngineDeps;
  /** The customer's photo as stored on the job (`{job}/input.*`). */
  selfie: (RenderPhoto & { key: string }) | null;
  /** Optional non-person user slot files (`product | scene | look | mask` or customer `look_ref | prop_ref | scene_ref`). */
  userSlots?: Record<string, RenderPhoto & { key: string }>;
  /** Optional server-validated customer audio override (`slot_audio_ref`) stored in private `renders` storage. */
  customAudio?: { key: string; mime: 'audio/mpeg' | 'audio/wav' | 'audio/mp4' } | null;
  /** Seedance native audio mode chosen by the user (`ambient` = no BGM, `bgm` = scene-matched BGM). */
  audioMode?: PersonalAudioMode;
  /** Optional director hook to compile per-step prompts from `director_spec` + customization refs. */
  stepPromptOverride?: (args: StepPromptOverrideArgs) => Promise<string> | string;
  /** Optional persistence hook capturing the exact final prompt dispatched for each recipe step. */
  onStepPrompt?: (step: CompiledPromptStepSnapshot) => Promise<void>;
  /** Per-template custom text input specs & sanitized customer values (0236). */
  textInputs?: readonly TemplateTextInputSpec[];
  customTextInputs?: CustomTextInputValues | null;
  /** Snapshotted pet profile (`name`, `gender`) bound from `identity_pets` (0249) for dialogue compilation. */
  petProfile?: { id?: string | null; name: string; gender: DialoguePetGender } | null;
  /** Buyer-selected Recipe v3 options (`language`, `wardrobeId`) + viewer locale/region for default resolution. */
  recipeOptions?: { language?: DialogueLanguage | null; wardrobeId?: string | null; locale?: string | null; region?: string | null } | null;
  /** A maker file by its `ast_…` handle (private bucket), or null when it is gone. */
  makerFile(handle: string): Promise<MakerFile | null>;
  /** Lightweight maker asset metadata without downloading bytes (used for video/audio URLs). */
  makerFileMeta?(handle: string): Promise<{ key: string; mime: string; kind: 'image' | 'video' | 'audio' } | null>;
  /** The customer's face (selfie or a result made from it) as a verified-library asset. Throws RenderFailure on refusal. */
  person(photo: { bytes: Uint8Array; key: string }): Promise<PersonReference>;
  saveStep(stepId: string, record: StepRecord): Promise<void>;
  /** Records an in-flight video provider task for parallel multi-clip recipes (`batch:<jobId>`). */
  savePendingStep?(stepId: string, pending: PendingVideoTask): Promise<void>;
  callbackUrl?: string;
  /** True once this invocation has too little time left to start another step (a large set outlives one). */
  outOfTime?(): boolean;
  /** Route Seedance/MAGI-2 video steps through the direct Sunra URL lane instead of ModelArk identity assets. */
  videoLane?: 'sunra';
  /** Marks staff Sunra credit tests on internal `@yagiworkshop.xyz` runs. */
  staffTest?: boolean;
}

export interface RecipeResult { step: string; key: string; mime: string; bytes: number }
export interface RecipeBatchTask { step: string; taskId: string; provider: RenderProvider; seconds: number }
export type RecipeRun =
  | { kind: 'done'; results: RecipeResult[]; usd: number | null; assets: string[] }
  | { kind: 'handed'; step: string; taskId: string; provider: RenderProvider; seconds: number; usd: number | null; assets: string[] }
  | { kind: 'handed_batch'; tasks: RecipeBatchTask[]; provider: RenderProvider; usd: number | null; assets: string[] }
  | { kind: 'wait'; assetId: string }
  /** Stopped between two steps, done steps recorded; the next claim resumes after them. */
  | { kind: 'yield' };

const FILE_URL_TTL_SECONDS = 30 * 60;
const BATCH_DISPATCH_CONCURRENCY = 8;

function photoMime(mime: string): RenderPhoto['mime'] {
  return mime === 'image/png' || mime === 'image/webp' ? mime : 'image/jpeg';
}
function dataUrl(bytes: Uint8Array, mime: string): string {
  return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
}
function addUsd(a: number | null, b: number | null): number | null {
  return a === null && b === null ? null : Math.round(((a ?? 0) + (b ?? 0)) * 10000) / 10000;
}

/** Sum of the recorded steps' provider cost (the pass adds the film's when the poll finishes it). */
export function recordedUsd(state: RecipeState): number | null {
  return Object.values(state.steps ?? {}).reduce<number | null>((sum, record) => addUsd(sum, record.usd), null);
}

/** Next pending video step in execution order, or null when all video steps are recorded. */
export function nextPendingVideoStep(recipe: Recipe, state: RecipeState): VideoRecipeStep | null {
  const done = state.steps ?? {};
  for (const step of recipe.steps) {
    if (step.kind === 'video' && !done[step.id]) return step;
  }
  return null;
}

/** Reference video duration sum for a video step's creator video inputs. */
export function stepReferenceVideoSeconds(recipe: Recipe, step: VideoRecipeStep): number {
  let total = 0;
  for (const inputName of step.inputs) {
    const slot = recipe.slots[inputName];
    if (slot?.source === 'creator' && slot.kind === 'video') {
      total += slot.durationSeconds ?? step.params.duration;
    }
  }
  return total;
}

function tagged(error: unknown, step: string): RenderFailure {
  const failure = error instanceof RenderFailure ? error : new RenderFailure('engine_error', error instanceof Error ? error.message : String(error), false);
  return new RenderFailure(failure.code, `[${step}] ${failure.message}`, failure.retryable, step);
}

function isSunraRecipeVideoStep(step: RecipeStep): boolean {
  if (step.kind !== 'video') return false;
  return step.engine === 'seedance-2.0' || step.engine === 'seedance-2.5' || step.engine === 'magi-2' || step.engine === 'happywan';
}

export async function runRecipe(ctx: RecipeRunContext): Promise<RecipeRun> {
  const { recipe } = ctx;
  const person = personInputs(recipe);
  // docs/CAST-CATEGORIES.md §4: a partner's face (or anything made from it) never reaches the verified
  // library — that library is the account's own face. The recipe rules refuse it; this refuses it again.
  const partners = partnerInputs(recipe);
  const shown = new Set(outputSteps(recipe));
  const records: Record<string, StepRecord> = { ...(ctx.state.steps ?? {}) };
  const pending: Record<string, PendingVideoTask> = { ...(ctx.state.pending ?? {}) };
  const assets: string[] = [];
  let usd = recordedUsd(ctx.state);
  let ranOne = false;

  const videoSteps = recipe.steps.filter((step): step is VideoRecipeStep => step.kind === 'video');
  const useParallelVideoBatch = videoSteps.length > 1 && Boolean(ctx.savePendingStep);

  // Deduplicate verified-library person asset lookups within a single pass (critical for 8-clip recipes).
  const personCache = new Map<string, PersonReference>();
  const resolvePerson = async (photo: { bytes: Uint8Array; key: string }): Promise<PersonReference> => {
    const cached = personCache.get(photo.key);
    if (cached) return cached;
    const ref = await ctx.person(photo);
    personCache.set(photo.key, ref);
    return ref;
  };

  const prepareStep = async (step: RecipeStep) => {
    if (!isMakerEngine(step.engine) && !isStudioRecipeEngine(step.engine)) {
      throw new RenderFailure('engine_error', `engine ${step.engine} is not a recipe engine`, false);
    }
    const gathered = await gather(ctx, step, records);
    const inputs = gathered.inputs;
    const customSlots: CustomRefSlot[] = [...gathered.replacedCustomSlots];
    if (ctx.userSlots && (shown.has(step.id) || (step.kind === 'image' && recipe.steps.length === 1))) {
      for (const slotName of CUSTOM_REF_SLOTS) {
        if (step.inputs.includes(slotName) || customSlots.includes(slotName)) continue;
        const customFile = ctx.userSlots[slotName];
        if (!customFile) continue;
        customSlots.push(slotName);
        inputs.push({
          name: slotName,
          key: customFile.key,
          mime: customFile.mime,
          kind: 'image',
          bytes: customFile.bytes,
        });
      }
    }
    const useSunraVideoStep = (ctx.videoLane === 'sunra' || step.engine === 'happywan') && isSunraRecipeVideoStep(step);
    if (
      ctx.customAudio &&
      !gathered.replacedAudio &&
      step.kind === 'video' &&
      shown.has(step.id) &&
      recipeOutputAudioSlot(recipe) === null &&
      useSunraVideoStep &&
      (step.engine as string) !== 'magi-2'
    ) {
      inputs.push({
        name: 'audio_ref',
        key: ctx.customAudio.key,
        mime: ctx.customAudio.mime,
        kind: 'audio',
        bytes: new Uint8Array(0),
      });
    }
    const viaAsset = !useSunraVideoStep && identityPath(step.engine) === 'asset';
    if (viaAsset && step.inputs.some((input) => partners.has(input))) {
      throw new RenderFailure('engine_error', 'a partner photo never goes to the verified library', false);
    }
    const rawPrompt = engineStepPrompt(recipe, step);
    const dialogueCompiled =
      recipe.hasDialogue || recipe.dialogue || recipe.options || ctx.petProfile
        ? compileRecipeStepDialogue({
            prompt: rawPrompt,
            hasDialogue: recipe.hasDialogue,
            isVideoStep: step.kind === 'video',
            language: ctx.recipeOptions?.language ?? null,
            locale: ctx.recipeOptions?.locale ?? null,
            region: ctx.recipeOptions?.region ?? null,
            petName: ctx.petProfile?.name ?? null,
            petGender: ctx.petProfile?.gender ?? null,
            wardrobeId: ctx.recipeOptions?.wardrobeId ?? null,
            options: recipe.options,
            dialogue: recipe.dialogue,
          })
        : rawPrompt;
    const overriddenPrompt = ctx.stepPromptOverride
      ? await ctx.stepPromptOverride({
          step,
          prompt: dialogueCompiled,
          isOutput: shown.has(step.id),
          customSlots,
          audioMode: ctx.audioMode,
        })
      : dialogueCompiled;
    const prompt = applyCustomTextInputs(overriddenPrompt, ctx.textInputs ?? [], ctx.customTextInputs);
    return { inputs, useSunraVideoStep, viaAsset, prompt };
  };

  const buildVideoReferences = async (
    inputs: GatheredInput[],
    viaAsset: boolean,
    useSunraVideoStep: boolean,
  ): Promise<{ waitAssetId: string } | { references: Array<{ type: 'image' | 'video' | 'audio'; url: string }> }> => {
    const references: Array<{ type: 'image' | 'video' | 'audio'; url: string }> = [];
    for (const input of inputs) {
      if (person.has(input.name) && viaAsset) {
        const ref = await resolvePerson({ bytes: input.bytes, key: input.key });
        if (ref.kind === 'wait') return { waitAssetId: ref.assetId };
        assets.push(ref.assetId);
        references.push({ type: 'image', url: assetReference(ref.assetId) });
        continue;
      }
      if (person.has(input.name) && !useSunraVideoStep) {
        // A bytes provider (Kling): the face goes as the bytes themselves, never a storage URL.
        references.push({ type: 'image', url: dataUrl(input.bytes, input.mime) });
        continue;
      }
      const url = await ctx.store.url(input.key, FILE_URL_TTL_SECONDS);
      if (input.kind === 'video') {
        if (url === null) throw new RenderFailure('engine_error', 'a reference film needs a storage URL the provider can fetch', false);
        references.push({ type: 'video', url });
      } else if (input.kind === 'audio') {
        if (url === null) throw new RenderFailure('engine_error', 'a reference audio needs a storage URL the provider can fetch', false);
        references.push({ type: 'audio', url });
      } else {
        if (useSunraVideoStep && url === null) {
          throw new RenderFailure('engine_error', 'a Sunra reference needs a storage URL the provider can fetch', false);
        }
        references.push({ type: 'image', url: url ?? dataUrl(input.bytes, input.mime) });
      }
    }
    return { references };
  };

  for (const step of recipe.steps) {
    if (useParallelVideoBatch && step.kind === 'video') continue;
    if (records[step.id]) continue;
    // Never before the first step of a pass, so every pass moves the job forward.
    if (ranOne && ctx.outOfTime?.()) return { kind: 'yield' };
    ranOne = true;
    try {
      const { inputs, useSunraVideoStep, viaAsset, prompt } = await prepareStep(step);

      if (step.kind === 'image') {
        if (!isImageEngine(step.engine)) throw new RenderFailure('engine_error', `unknown image engine ${step.engine}`, false);
        const sunraImage = isSunraImageEngine(step.engine);
        const references: StepReference[] = [];
        for (const input of inputs) {
          if (input.kind === 'audio') throw new RenderFailure('engine_error', 'audio references apply to video steps only', false);
          if (person.has(input.name) && viaAsset) {
            const ref = await resolvePerson({ bytes: input.bytes, key: input.key });
            if (ref.kind === 'wait') return { kind: 'wait', assetId: ref.assetId };
            assets.push(ref.assetId);
            references.push({ kind: 'url', url: assetReference(ref.assetId) });
          } else if (sunraImage) {
            const url = await ctx.store.url(input.key, FILE_URL_TTL_SECONDS);
            references.push(url !== null ? { kind: 'url', url } : { kind: 'bytes', bytes: input.bytes, mime: photoMime(input.mime) });
          } else references.push({ kind: 'bytes', bytes: input.bytes, mime: photoMime(input.mime) });
        }
        const aspect: ImageAspect = shown.has(step.id) && isImageAspect(ctx.outputAspect) ? ctx.outputAspect : step.params.aspect;
        const lead = (isOpenAiEngine(step.engine) || isGoogleEngine(step.engine)) && references.length > 1 ? 'The reference images are numbered in the order given: Image 1 is the first.\n\n' : '';
        const sentPrompt = `${lead}${prompt}`;
        await ctx.onStepPrompt?.({
          stepId: step.id,
          kind: step.kind,
          engine: step.engine,
          prompt: sentPrompt,
          inputs: summarizeRecipeStepInputs(inputs),
          aspect,
        }).catch(() => {});
        const output: EngineOutput = await runImageRender({ engine: step.engine, prompt: sentPrompt, aspect, photo: null, assetId: null, references }, ctx.engines);
        const key = `${ctx.jobId}/step-${step.id.replace(/_/g, '-')}.${extensionFor(output.mime)}`;
        await ctx.store.put(key, output.bytes, output.mime);
        const record: StepRecord = { key, mime: output.mime, bytes: output.bytes.byteLength, usd: output.costUsd };
        await ctx.saveStep(step.id, record);
        records[step.id] = record;
        usd = addUsd(usd, output.costUsd);
        continue;
      }

      if (!isVideoEngine(step.engine)) throw new RenderFailure('engine_error', `unknown video engine ${step.engine}`, false);
      const refResult = await buildVideoReferences(inputs, viaAsset, useSunraVideoStep);
      if ('waitAssetId' in refResult) return { kind: 'wait', assetId: refResult.waitAssetId };
      const aspect: VideoAspect = shown.has(step.id) && isVideoAspect(ctx.outputAspect) ? ctx.outputAspect : step.params.aspect;
      const referenceVideoSeconds = stepReferenceVideoSeconds(recipe, step);
      const generateAudio = recipeOutputAudioSlot(recipe) === null;
      const sentPrompt = dispatchedVideoStepPrompt(prompt, inputs, useSunraVideoStep, step.engine);
      await ctx.onStepPrompt?.({
        stepId: step.id,
        kind: step.kind,
        engine: step.engine,
        prompt: sentPrompt,
        inputs: summarizeRecipeStepInputs(inputs),
        aspect,
        resolution: step.params.resolution,
        seconds: step.params.duration,
      }).catch(() => {});
      const started = await startVideoRender({
        engine: step.engine, prompt, aspect, seconds: step.params.duration, photo: null, assetId: null,
        references: refResult.references, resolution: step.params.resolution,
        ...(referenceVideoSeconds > 0 ? { referenceVideoSeconds } : {}),
        ...(generateAudio ? {} : { generateAudio: false }),
        ...(useSunraVideoStep ? { lane: 'sunra' as const, ...(ctx.staffTest ? { staffTest: true } : {}) } : {}),
        ...(ctx.callbackUrl ? { callbackUrl: ctx.callbackUrl } : {}),
      }, ctx.engines);
      return { kind: 'handed', step: step.id, taskId: started.taskId, provider: started.provider, seconds: started.seconds, usd, assets };
    } catch (error) {
      throw tagged(error, step.id);
    }
  }

  if (useParallelVideoBatch) {
    const toDispatch = videoSteps.filter((step) => !records[step.id] && !pending[step.id]);
    if (toDispatch.length > 0) {
      if (ranOne && ctx.outOfTime?.()) return { kind: 'yield' };
      const generateAudio = recipeOutputAudioSlot(recipe) === null;
      const prepared: Array<{
        step: VideoRecipeStep;
        prompt: string;
        aspect: VideoAspect;
        references: Array<{ type: 'image' | 'video' | 'audio'; url: string }>;
        referenceVideoSeconds: number;
        useSunraVideoStep: boolean;
      }> = [];

      // Prepare references and verify person assets once before submitting any video task.
      for (const step of toDispatch) {
        try {
          if (!isVideoEngine(step.engine)) throw new RenderFailure('engine_error', `unknown video engine ${step.engine}`, false);
          const { inputs, useSunraVideoStep, viaAsset, prompt } = await prepareStep(step);
          const refResult = await buildVideoReferences(inputs, viaAsset, useSunraVideoStep);
          if ('waitAssetId' in refResult) return { kind: 'wait', assetId: refResult.waitAssetId };
          const aspect: VideoAspect = shown.has(step.id) && isVideoAspect(ctx.outputAspect) ? ctx.outputAspect : step.params.aspect;
          const referenceVideoSeconds = stepReferenceVideoSeconds(recipe, step);
          await ctx.onStepPrompt?.({
            stepId: step.id,
            kind: step.kind,
            engine: step.engine,
            prompt: dispatchedVideoStepPrompt(prompt, inputs, useSunraVideoStep, step.engine),
            inputs: summarizeRecipeStepInputs(inputs),
            aspect,
            resolution: step.params.resolution,
            seconds: step.params.duration,
          }).catch(() => {});
          prepared.push({
            step,
            prompt,
            aspect,
            references: refResult.references,
            referenceVideoSeconds,
            useSunraVideoStep,
          });
        } catch (error) {
          throw tagged(error, step.id);
        }
      }

      const dispatchFailures: RenderFailure[] = [];
      let cursor = 0;
      const workerCount = Math.min(BATCH_DISPATCH_CONCURRENCY, prepared.length);
      await Promise.all(
        Array.from({ length: workerCount }, async () => {
          while (cursor < prepared.length) {
            const idx = cursor++;
            const item = prepared[idx]!;
            try {
              const started = await startVideoRender({
                engine: item.step.engine as Parameters<typeof startVideoRender>[0]['engine'],
                prompt: item.prompt,
                aspect: item.aspect,
                seconds: item.step.params.duration,
                photo: null,
                assetId: null,
                references: item.references,
                resolution: item.step.params.resolution,
                ...(item.referenceVideoSeconds > 0 ? { referenceVideoSeconds: item.referenceVideoSeconds } : {}),
                ...(generateAudio ? {} : { generateAudio: false }),
                ...(item.useSunraVideoStep ? { lane: 'sunra' as const, ...(ctx.staffTest ? { staffTest: true } : {}) } : {}),
                ...(ctx.callbackUrl ? { callbackUrl: ctx.callbackUrl } : {}),
              }, ctx.engines);
              const taskRecord: PendingVideoTask = {
                taskId: started.taskId,
                provider: started.provider,
                seconds: started.seconds,
              };
              await ctx.savePendingStep!(item.step.id, taskRecord);
              pending[item.step.id] = taskRecord;
            } catch (error) {
              dispatchFailures.push(tagged(error, item.step.id));
            }
          }
        }),
      );

      if (dispatchFailures.length > 0) {
        const fatal = dispatchFailures.find((failure) => !failure.retryable);
        throw fatal ?? dispatchFailures[0]!;
      }
    }

    const activeTasks: RecipeBatchTask[] = [];
    for (const step of videoSteps) {
      if (records[step.id]) continue;
      const task = pending[step.id];
      if (task) {
        activeTasks.push({
          step: step.id,
          taskId: task.taskId,
          provider: task.provider,
          seconds: task.seconds,
        });
      }
    }
    if (activeTasks.length > 0) {
      return {
        kind: 'handed_batch',
        tasks: activeTasks,
        provider: activeTasks[0]!.provider,
        usd,
        assets,
      };
    }
  }

  const results = outputSteps(recipe).map((id) => {
    const record = records[id];
    if (!record) throw new RenderFailure('bad_output', `[${id}] the step left no result`, false, id);
    return { step: id, key: record.key, mime: record.mime, bytes: record.bytes };
  });
  return { kind: 'done', results, usd, assets };
}

interface GatheredInput { name: string; key: string; mime: string; kind: 'image' | 'video' | 'audio'; bytes: Uint8Array }

function summarizeRecipeStepInputs(inputs: readonly GatheredInput[]): CompiledPromptInputHandle[] {
  let images = 0;
  let videos = 0;
  let audios = 0;
  return inputs.map((input) => ({
    handle:
      input.kind === 'video'
        ? `@Video${++videos}`
        : input.kind === 'audio'
          ? `@Audio${++audios}`
          : `@Image${++images}`,
    name: input.name,
    kind: input.kind,
  }));
}

function dispatchedVideoStepPrompt(
  prompt: string,
  inputs: readonly GatheredInput[],
  useSunraVideoStep: boolean,
  engine: string,
): string {
  if (!useSunraVideoStep || engine === 'magi-2') return prompt;
  let images = 0;
  let videos = 0;
  let audios = 0;
  for (const input of inputs) {
    if (input.kind === 'video') videos += 1;
    else if (input.kind === 'audio') audios += 1;
    else images += 1;
  }
  return toSunraReferenceSyntax(prompt, { images, videos, audios });
}

function creatorImageOverrideSlot(name: string, slot: Recipe['slots'][string] | undefined): CustomRefSlot | null {
  if (!slot || slot.source !== 'creator' || slot.kind !== 'image') return null;
  const role = 'role' in slot ? slot.role : undefined;
  const lower = name.toLowerCase();
  if (role === 'look' || lower === 'outfit' || lower === 'look' || lower === 'wardrobe') return 'look_ref';
  if (role === 'product' || lower === 'prop' || lower === 'product') return 'prop_ref';
  if (role === 'scene' || lower === 'scene' || lower === 'room' || lower === 'background') return 'scene_ref';
  return null;
}

async function gather(
  ctx: RecipeRunContext,
  step: RecipeStep,
  records: Record<string, StepRecord>,
): Promise<{ inputs: GatheredInput[]; replacedCustomSlots: CustomRefSlot[]; replacedAudio: boolean }> {
  const inputs: GatheredInput[] = [];
  const replacedCustomSlots: CustomRefSlot[] = [];
  let replacedAudio = false;
  for (const name of step.inputs) {
    if (name === SELFIE_SLOT) {
      if (!ctx.selfie) throw new RenderFailure('identity_required', 'the job has no photo', false);
      inputs.push({ name, key: ctx.selfie.key, mime: ctx.selfie.mime, kind: 'image', bytes: ctx.selfie.bytes });
      continue;
    }
    const slot = ctx.recipe.slots[name];
    if (slot?.source === 'user') {
      const file = ctx.userSlots?.[name];
      if (!file) throw new RenderFailure('engine_error', `user slot ${name} is missing`, false);
      inputs.push({ name, key: file.key, mime: file.mime, kind: 'image', bytes: file.bytes });
      continue;
    }
    if (slot?.source === 'creator') {
      const imageOverride = creatorImageOverrideSlot(name, slot);
      if (imageOverride && ctx.userSlots?.[imageOverride]) {
        const overrideFile = ctx.userSlots[imageOverride]!;
        inputs.push({ name, key: overrideFile.key, mime: overrideFile.mime, kind: 'image', bytes: overrideFile.bytes });
        if (!replacedCustomSlots.includes(imageOverride)) replacedCustomSlots.push(imageOverride);
        continue;
      }
      if (slot.kind === 'audio' && ctx.customAudio) {
        inputs.push({ name, key: ctx.customAudio.key, mime: ctx.customAudio.mime, kind: 'audio', bytes: new Uint8Array(0) });
        replacedAudio = true;
        continue;
      }
      if ((slot.kind === 'video' || slot.kind === 'audio') && ctx.makerFileMeta) {
        const meta = await ctx.makerFileMeta(slot.asset);
        if (!meta || meta.kind !== slot.kind) throw new RenderFailure('engine_error', `maker file ${slot.asset} is missing`, false);
        inputs.push({ name, key: meta.key, mime: meta.mime, kind: meta.kind, bytes: new Uint8Array(0) });
        continue;
      }
      let effectiveAssetHandle = slot.asset;
      const wardrobeCfg = ctx.recipe.options?.wardrobe;
      if (
        slot.kind === 'image' &&
        wardrobeCfg &&
        ctx.recipeOptions?.wardrobeId &&
        (wardrobeCfg.slot === name || (!wardrobeCfg.slot && imageOverride === 'look_ref'))
      ) {
        const chosen = wardrobeCfg.choices.find((c) => c.id === ctx.recipeOptions?.wardrobeId);
        if (chosen?.asset) effectiveAssetHandle = chosen.asset;
      }
      const file = await ctx.makerFile(effectiveAssetHandle);
      if (!file || file.kind !== slot.kind) throw new RenderFailure('engine_error', `maker file ${effectiveAssetHandle} is missing`, false);
      inputs.push({ name, key: file.key, mime: file.mime, kind: file.kind, bytes: file.bytes });
      continue;
    }
    const record = records[name];
    if (!record) throw new RenderFailure('engine_error', `step ${name} has not run`, false);
    inputs.push({ name, key: record.key, mime: record.mime, kind: 'image', bytes: await ctx.store.read(record.key) });
  }
  return { inputs, replacedCustomSlots, replacedAudio };
}
