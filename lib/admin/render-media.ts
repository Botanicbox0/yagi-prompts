import type { SqlRunner } from '@/lib/db/sql-runner';
import { publicContentUrl } from '@/lib/content/asset-url';
import { parsePhotoCheck, type PhotoCheck } from '@/lib/identity/photo-check-view';
import { adminMediaPath, promptAdminRef, promptGalleryAdminRef } from '@/lib/media/admin-authorize';
import { EDIT_SCOPES } from '@/lib/premium-editing/contract';
import { applyEditPlan, validateEditPlan } from '@/lib/premium-editing/guard';
import { promptGalleryRef } from '@/lib/prompts/links';
import { parsePromptMedia, toTemplateCast, type MediaKind, type TemplateMedium } from '@/lib/prompts/schemas';
import {
  applyCustomTextInputs,
  parseCustomTextInputsPayload,
  parseTemplateTextInputs,
  type CustomTextInputValues,
} from '@/lib/prompts/text-inputs';
import { resolveMakerFileMeta } from '@/lib/recipes/assets';
import { listJobOutputs, loadJobRecipe } from '@/lib/recipes/repo';
import { engineStepPrompt, type Recipe, type RecipeStep } from '@/lib/recipes/schema';
import { ALL_RENDER_SLOTS, type RenderSlot } from '@/lib/renders/cast-inputs';
import {
  parseCompiledPrompt,
  type CompiledPromptInputHandle,
  type CompiledPromptStepSnapshot,
} from '@/lib/renders/compiled-prompt';
import { renderFilename } from '@/lib/renders/frames';
import { buildRenderPrompt } from '@/lib/renders/prompt';
import { extensionFor } from '@/lib/renders/store';
import { loadRenderJobReferences } from '@/lib/renders/studio-references';
import { fixedVideoReferenceUrls } from '@/lib/renders/template-references';
import { toSunraReferenceSyntax } from '@/lib/sunra/seedance';
import { parseDirectorSpecInput, type PersonalDirectorSpec } from '@/lib/template-director/schema';

/**
 * Admin-only inspection read model & server-side object resolver for `/admin/renders/[id]`
 * and `/admin/inquiries`.
 *
 * Kept separate from `lib/admin/render-board.ts` so the board read model never carries storage
 * keys or feedback text, and so raw keys stay strictly server-side inside
 * `resolveAdminRenderMediaObject` -> `/api/admin/renders/[id]/media`.
 */

export type AdminRenderMediaKind =
  | 'input'
  | 'result'
  | 'slot'
  | 'reference'
  | 'recipe_asset'
  | 'campaign_ref'
  | 'sub_ref';

export type AdminRenderReferenceSource =
  | 'fixed_snapshot'
  | 'legacy_fixed'
  | 'recipe_asset'
  | 'template_audio'
  | 'campaign_product'
  | 'subscription_reference';

export interface AdminRenderReferenceItem {
  key: string;
  source: AdminRenderReferenceSource;
  kind: 'image' | 'video' | 'audio';
  handle: string;
  role: string;
  label: string;
  mode: string;
  mime: string;
  durationSeconds: number | null;
  viewUrl: string;
  downloadUrl: string;
}

export type AdminRenderPromptSource =
  | 'compiled_snapshot'
  | 'subscription_prepared'
  | 'recipe_snapshot'
  | 'version_reconstructed'
  | 'current_template_fallback';

export type AdminRenderPromptStep = CompiledPromptStepSnapshot;

export interface AdminRenderPromptInspection {
  source: AdminRenderPromptSource;
  mode: 'single' | 'recipe';
  templateVersion: number;
  capturedAt: string | null;
  promptText: string | null;
  steps: AdminRenderPromptStep[];
  customTextInputs: CustomTextInputValues | null;
  directorSpec: PersonalDirectorSpec | null;
  selectedFrames: number[] | null;
}

export interface AdminRenderSlotSummary {
  slot: RenderSlot;
  available: boolean;
  deletedAt: string | null;
}

export interface AdminRenderMediaSummary {
  renderId: string;
  userDisplayName: string | null;
  hasInput: boolean;
  inputMime: string | null;
  hasResult: boolean;
  resultMime: string | null;
  hasPoster: boolean;
  outputCount: number;
  slots: AdminRenderSlotSummary[];
  references: AdminRenderReferenceItem[];
  promptInspection: AdminRenderPromptInspection;
  selfiePhotoCheck: PhotoCheck | null;
  feedbackId: string | null;
  feedbackMessage: string | null;
  templateVideoUrl: string | null;
  templatePosterUrl: string | null;
}

export interface AdminRenderMediaObject {
  key: string;
  mime: string;
  filename: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ASSET_HANDLE_RE = /^ast_[0-9a-f]{32}$/;
const ALLOWED_INPUT_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const ALLOWED_REFERENCE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/quicktime',
  'audio/mpeg',
  'audio/wav',
  'audio/mp4',
  'audio/aac',
]);
const ALLOWED_RESULT_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

function iso(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

function parseJsonValue(raw: unknown): unknown {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      return JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  return raw;
}

function parseStringList(raw: unknown): string[] {
  const parsed = parseJsonValue(raw);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((value): value is string => typeof value === 'string' && value.length > 0);
}

function parseSelectedFrames(raw: unknown): number[] | null {
  const parsed = parseJsonValue(raw);
  if (!Array.isArray(parsed)) return null;
  const nums = parsed.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0);
  return nums.length > 0 ? nums : null;
}

function isRenderSlot(value: string | null | undefined): value is RenderSlot {
  return typeof value === 'string' && (ALL_RENDER_SLOTS as readonly string[]).includes(value);
}

/**
 * Builds the admin-only media gateway URL for a render's input photo, result media, poster,
 * carousel frame, slot reference, or attached fixed/recipe/campaign reference. Never embeds raw
 * storage keys or share tokens.
 */
export function adminRenderMediaHref(
  renderId: string,
  opts: {
    kind: AdminRenderMediaKind;
    frame?: number;
    poster?: boolean;
    download?: boolean;
    slot?: RenderSlot;
    pos?: number;
    ref?: string;
  },
): string {
  const query = new URLSearchParams();
  query.set('kind', opts.kind);
  if (opts.kind === 'slot' && opts.slot) {
    query.set('slot', opts.slot);
  }
  if ((opts.kind === 'reference' || opts.kind === 'campaign_ref' || opts.kind === 'sub_ref') && opts.pos !== undefined) {
    query.set('pos', String(opts.pos));
  }
  if (opts.kind === 'recipe_asset' && opts.ref) {
    query.set('ref', opts.ref);
  }
  if (opts.kind === 'result') {
    if (opts.frame !== undefined) query.set('frame', String(opts.frame));
    if (opts.poster) query.set('poster', '1');
  }
  if (!opts.poster && opts.download) {
    query.set('download', '1');
  }
  return `/api/admin/renders/${encodeURIComponent(renderId)}/media?${query.toString()}`;
}

async function tablePresent(sql: SqlRunner, tableName: string): Promise<boolean> {
  const { rows } = await sql.query<{ ok: boolean }>(
    "select to_regclass('public.' || $1) is not null as ok",
    [tableName],
  );
  return rows[0]?.ok === true;
}

function resolvePromptAssetUrl(
  templateId: string | null,
  rawMedia: unknown,
  kind: Extract<MediaKind, 'video' | 'poster' | 'audio'>,
): string | null {
  const asset = parsePromptMedia(rawMedia)[kind];
  if (!asset) return null;
  if (asset.bucket === 'public-content' && asset.published_key) {
    const publicUrl = publicContentUrl(asset.published_key);
    if (publicUrl) return publicUrl;
  }
  if (templateId && asset.staging_key.length > 0) {
    return adminMediaPath(promptAdminRef(templateId, kind));
  }
  return null;
}

export function resolveAdminTemplateGallery(
  templateId: string | null,
  rawMedia: unknown,
): string[] {
  const gallery = parsePromptMedia(rawMedia).gallery ?? [];
  const urls: string[] = [];
  for (const [index, frame] of gallery.entries()) {
    const frameNum = index + 1;
    if (frame.bucket === 'public-content' && frame.published_key) {
      const publicUrl = publicContentUrl(frame.published_key);
      if (publicUrl) {
        urls.push(publicUrl);
        continue;
      }
      if (templateId && frame.staging_key.length > 0) {
        urls.push(adminMediaPath(promptGalleryAdminRef(templateId, frameNum)));
        continue;
      }
      if (templateId) {
        urls.push(`/api/prompts/media/${encodeURIComponent(promptGalleryRef(templateId, frameNum))}`);
      }
      continue;
    }
    if (templateId && frame.staging_key.length > 0) {
      urls.push(adminMediaPath(promptGalleryAdminRef(templateId, frameNum)));
    }
  }
  return urls;
}

/**
 * Resolves safe admin-viewable URLs for a template's reference video & poster without exposing
 * raw storage keys (`staging_key`, `published_key`).
 */
export function resolveAdminTemplatePreview(
  templateId: string | null,
  rawMedia: unknown,
): { videoUrl: string | null; posterUrl: string | null } {
  return {
    videoUrl: resolvePromptAssetUrl(templateId, rawMedia, 'video'),
    posterUrl: resolvePromptAssetUrl(templateId, rawMedia, 'poster'),
  };
}

interface JobMediaRow {
  id: string;
  user_display_name: string | null;
  template_id: string | null;
  template_slug: string;
  template_media: unknown;
  template_prompt_text: string | null;
  template_cast: string | null;
  template_text_inputs: unknown;
  medium: TemplateMedium;
  engine: string;
  provider: string | null;
  status: string;
  template_version: number;
  compiled_prompt: unknown;
  custom_text_inputs: unknown;
  director_spec: unknown;
  selected_frames: unknown;
  input_key: string | null;
  input_mime: string | null;
  result_key: string | null;
  result_mime: string | null;
  poster_key: string | null;
  identity_selfie_id: string | null;
  payment_input_key: string | null;
  payment_input_mime: string | null;
  feedback_id: string | null;
  feedback_message: string | null;
}

async function loadJobMediaRow(sql: SqlRunner, renderId: string): Promise<JobMediaRow | null> {
  if (!UUID.test(renderId)) return null;
  const { rows } = await sql.query<JobMediaRow>(
    `select j.id,
            nullif(btrim(pr.display_name), '') as user_display_name,
            j.template_id,
            j.template_slug,
            pi.media as template_media,
            pi.prompt_text as template_prompt_text,
            to_jsonb(pi.*)->>'cast_kind' as template_cast,
            to_jsonb(pi.*)->'text_inputs' as template_text_inputs,
            j.medium,
            j.engine,
            j.provider,
            j.status,
            coalesce((to_jsonb(j.*)->>'template_version')::int, 1) as template_version,
            to_jsonb(j.*)->'compiled_prompt' as compiled_prompt,
            to_jsonb(j.*)->'custom_text_inputs' as custom_text_inputs,
            to_jsonb(j.*)->'director_spec' as director_spec,
            to_jsonb(j.*)->'selected_frames' as selected_frames,
            j.input_key,
            j.input_mime,
            j.result_key,
            j.result_mime,
            to_jsonb(j) ->> 'poster_key' as poster_key,
            to_jsonb(j) ->> 'identity_selfie_id' as identity_selfie_id,
            case
              when (to_jsonb(bp) ->> 'input_deleted_at') is null then bp.input_key
              else null
            end as payment_input_key,
            bp.input_mime as payment_input_mime,
            fb.id as feedback_id,
            fb.message as feedback_message
       from render_jobs j
       left join profiles pr on pr.id = j.user_id
       left join prompt_items pi on pi.id = j.template_id
       left join lateral (
         select input_key, input_mime, input_deleted_at
           from billing_payments
          where render_id = j.id
          order by created_at desc
          limit 1
       ) bp on true
       left join render_feedback fb on fb.render_id = j.id
      where j.id = $1`,
    [renderId],
  );
  return rows[0] ?? null;
}

async function loadSelfieRow(
  sql: SqlRunner,
  selfieId: string | null,
): Promise<{ inputKey: string | null; photoCheck: PhotoCheck | null } | null> {
  if (!selfieId || !UUID.test(selfieId)) return null;
  if (!(await tablePresent(sql, 'identity_selfies'))) return null;
  const { rows } = await sql.query<{ input_key: string | null; photo_check: unknown }>(
    `select input_key, to_jsonb(s) -> 'photo_check' as photo_check
       from identity_selfies s
      where s.id = $1`,
    [selfieId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    inputKey: row.input_key ?? null,
    photoCheck: parsePhotoCheck(row.photo_check),
  };
}

function recipeStepInputHandles(recipe: Recipe, step: RecipeStep): CompiledPromptInputHandle[] {
  let images = 0;
  let videos = 0;
  let audios = 0;
  return step.inputs.map((name) => {
    const kind = recipe.slots[name]?.kind ?? 'image';
    const handle =
      kind === 'video'
        ? `@Video${++videos}`
        : kind === 'audio'
          ? `@Audio${++audios}`
          : `@Image${++images}`;
    return { handle, name, kind };
  });
}

function reconstructRecipeSteps(
  recipe: Recipe,
  provider: string | null,
  textInputsRaw: unknown,
  customTextInputs: CustomTextInputValues | null,
): AdminRenderPromptStep[] {
  const specs = parseTemplateTextInputs(parseJsonValue(textInputsRaw));
  const useSunra = provider === 'sunra';
  return recipe.steps.map((step) => {
    const raw = engineStepPrompt(recipe, step);
    const withText = applyCustomTextInputs(raw, specs, customTextInputs);
    const inputs = recipeStepInputHandles(recipe, step);
    const prompt =
      useSunra && step.kind === 'video' && step.engine !== 'magi-2'
        ? toSunraReferenceSyntax(withText, {
            images: inputs.filter((item) => item.kind === 'image').length,
            videos: inputs.filter((item) => item.kind === 'video').length,
            audios: inputs.filter((item) => item.kind === 'audio').length,
          })
        : withText;
    return {
      stepId: step.id,
      kind: step.kind,
      engine: step.engine,
      prompt,
      inputs,
      aspect: step.params.aspect,
      ...(step.kind === 'video'
        ? { resolution: step.params.resolution, seconds: step.params.duration }
        : {}),
    };
  });
}

/**
 * Loads safe display flags, all attached references, and full prompt inspection data for
 * `/admin/renders/[id]` without exposing raw storage keys, emails, or share tokens.
 */
export async function loadAdminRenderMediaSummary(
  sql: SqlRunner,
  renderId: string,
): Promise<AdminRenderMediaSummary | null> {
  const row = await loadJobMediaRow(sql, renderId);
  if (!row) return null;

  const selfie = await loadSelfieRow(sql, row.identity_selfie_id);
  const hasInput = Boolean(row.input_key || row.payment_input_key || selfie?.inputKey);
  const inputMime = row.input_mime ?? row.payment_input_mime ?? (selfie?.inputKey ? 'image/png' : null);
  const hasResult = row.status === 'succeeded' && Boolean(row.result_key && row.result_mime);
  const hasPoster = Boolean(row.poster_key);

  const [outputs, jobRecipe, fixedRefs] = await Promise.all([
    hasResult ? listJobOutputs(sql, renderId) : Promise.resolve([]),
    loadJobRecipe(sql, renderId).catch(() => null),
    loadRenderJobReferences(sql, renderId).catch(() => []),
  ]);
  const outputCount = outputs.length;

  let slots: AdminRenderSlotSummary[] = [];
  if (await tablePresent(sql, 'render_slot_inputs')) {
    const { rows: slotRows } = await sql.query<{ slot: string; deleted_at: Date | string | null }>(
      `select slot, deleted_at
         from render_slot_inputs
        where render_id = $1
        order by created_at asc`,
      [renderId],
    );
    slots = slotRows
      .filter((item): item is { slot: RenderSlot; deleted_at: Date | string | null } => isRenderSlot(item.slot))
      .map((item) => ({
        slot: item.slot,
        available: item.deleted_at === null,
        deletedAt: iso(item.deleted_at),
      }));
  }

  // Collect all auxiliary input files in engine reference order.
  const references: AdminRenderReferenceItem[] = [];
  let imageCounter = hasInput ? 1 : 0;
  let videoCounter = 0;
  let audioCounter = 0;
  const nextHandle = (kind: 'image' | 'video' | 'audio'): string => {
    if (kind === 'video') return `@video${++videoCounter}`;
    if (kind === 'audio') return `@audio${++audioCounter}`;
    return `@image${++imageCounter}`;
  };

  for (const ref of fixedRefs) {
    references.push({
      key: `ref:${ref.position}`,
      source: 'fixed_snapshot',
      kind: ref.kind,
      handle: nextHandle(ref.kind),
      role: ref.role || ref.kind,
      label: ref.label || ref.role || ref.kind,
      mode: ref.mode,
      mime: ref.mime,
      durationSeconds: ref.durationSeconds,
      viewUrl: adminRenderMediaHref(row.id, { kind: 'reference', pos: ref.position }),
      downloadUrl: adminRenderMediaHref(row.id, { kind: 'reference', pos: ref.position, download: true }),
    });
  }

  if (fixedRefs.length === 0 && !jobRecipe?.recipe && row.template_id) {
    const legacyUrls = fixedVideoReferenceUrls(row.template_id, 'https://twings.app');
    for (const [idx, url] of legacyUrls.entries()) {
      references.push({
        key: `legacy:${idx}`,
        source: 'legacy_fixed',
        kind: 'image',
        handle: nextHandle('image'),
        role: 'product',
        label: row.template_slug,
        mode: 'reference',
        mime: 'image/jpeg',
        durationSeconds: null,
        viewUrl: url,
        downloadUrl: url,
      });
    }
  }

  if (jobRecipe?.recipe) {
    const studioHas = await tablePresent(sql, 'studio_reference_assets');
    const studioLabels = new Map<string, string>();
    const creatorEntries = Object.entries(jobRecipe.recipe.slots).filter(
      (entry): entry is [string, Extract<Recipe['slots'][string], { source: 'creator' }>] =>
        entry[1].source === 'creator',
    );
    if (studioHas && creatorEntries.length > 0) {
      const ids = creatorEntries.map(([, slot]) => slot.asset).filter((id) => ASSET_HANDLE_RE.test(id));
      if (ids.length > 0) {
        const { rows: assetRows } = await sql.query<{ id: string; label: string }>(
          `select id, label from studio_reference_assets where id = any($1::text[])`,
          [ids],
        );
        for (const r of assetRows) studioLabels.set(r.id, r.label);
      }
    }
    for (const [slotName, slot] of creatorEntries) {
      const meta = await resolveMakerFileMeta(sql, slot.asset).catch(() => null);
      const fallbackMime =
        slot.kind === 'video' ? 'video/mp4' : slot.kind === 'audio' ? 'audio/mpeg' : 'image/jpeg';
      references.push({
        key: `recipe:${slot.asset}`,
        source: 'recipe_asset',
        kind: slot.kind,
        handle: slotName,
        role: slotName,
        label: studioLabels.get(slot.asset) ?? slotName,
        mode: 'reference',
        mime: meta?.mime ?? fallbackMime,
        durationSeconds: slot.durationSeconds ?? null,
        viewUrl: adminRenderMediaHref(row.id, { kind: 'recipe_asset', ref: slot.asset }),
        downloadUrl: adminRenderMediaHref(row.id, { kind: 'recipe_asset', ref: slot.asset, download: true }),
      });
    }
  }

  if (!references.some((item) => item.kind === 'audio') && !jobRecipe?.recipe && row.template_id) {
    const templateAudioUrl = resolvePromptAssetUrl(row.template_id, row.template_media, 'audio');
    if (templateAudioUrl) {
      const parsedMedia = parsePromptMedia(row.template_media);
      references.push({
        key: 'template-audio',
        source: 'template_audio',
        kind: 'audio',
        handle: nextHandle('audio'),
        role: 'audio',
        label: row.template_slug,
        mode: 'reference',
        mime: parsedMedia.audio?.mime ?? 'audio/mpeg',
        durationSeconds: null,
        viewUrl: templateAudioUrl,
        downloadUrl: templateAudioUrl,
      });
    }
  }

  if (await tablePresent(sql, 'campaign_render_jobs')) {
    const { rows: campRows } = await sql.query<{ reference_keys: unknown }>(
      `select reference_keys from campaign_render_jobs where render_id = $1`,
      [row.id],
    );
    const campKeys = parseStringList(campRows[0]?.reference_keys);
    for (let idx = 0; idx < campKeys.length; idx += 1) {
      const pos = idx + 1;
      references.push({
        key: `campaign:${pos}`,
        source: 'campaign_product',
        kind: 'image',
        handle: nextHandle('image'),
        role: 'product',
        label: `campaign-product-${pos}`,
        mode: 'reference',
        mime: 'image/jpeg',
        durationSeconds: null,
        viewUrl: adminRenderMediaHref(row.id, { kind: 'campaign_ref', pos }),
        downloadUrl: adminRenderMediaHref(row.id, { kind: 'campaign_ref', pos, download: true }),
      });
    }
  }

  let subscriptionRow: {
    base_prompt: string;
    edit_status: string;
    prepared_plan: unknown;
    reference_keys: unknown;
    references_deleted_at: Date | string | null;
  } | null = null;
  if (await tablePresent(sql, 'creator_subscription_renders')) {
    const { rows: subRows } = await sql.query<{
      base_prompt: string;
      edit_status: string;
      prepared_plan: unknown;
      reference_keys: unknown;
      references_deleted_at: Date | string | null;
    }>(
      `select base_prompt, edit_status, prepared_plan, reference_keys, references_deleted_at
         from creator_subscription_renders
        where render_ref = $1`,
      [row.id],
    );
    subscriptionRow = subRows[0] ?? null;
    const subKeys =
      subscriptionRow && subscriptionRow.references_deleted_at === null
        ? parseStringList(subscriptionRow.reference_keys)
        : [];
    const refCount = subKeys.length;
    for (let idx = 0; idx < refCount; idx += 1) {
      const pos = idx + 1;
      references.push({
        key: `sub:${pos}`,
        source: 'subscription_reference',
        kind: 'image',
        handle: nextHandle('image'),
        role: 'look',
        label: `edit-reference-${pos}`,
        mode: 'edit',
        mime: 'image/jpeg',
        durationSeconds: null,
        viewUrl: adminRenderMediaHref(row.id, { kind: 'sub_ref', pos }),
        downloadUrl: adminRenderMediaHref(row.id, { kind: 'sub_ref', pos, download: true }),
      });
    }
  }

  const customTextInputs = parseCustomTextInputsPayload(parseJsonValue(row.custom_text_inputs));
  const directorSpec = parseDirectorSpecInput(parseJsonValue(row.director_spec));
  const selectedFrames = parseSelectedFrames(row.selected_frames);
  const templateVersion = Number(row.template_version) || 1;
  const compiled = parseCompiledPrompt(row.compiled_prompt);

  let promptInspection: AdminRenderPromptInspection;
  if (compiled) {
    promptInspection = {
      source: 'compiled_snapshot',
      mode: compiled.mode,
      templateVersion,
      capturedAt: compiled.capturedAt || null,
      promptText: compiled.mode === 'single' ? (compiled.prompt ?? null) : null,
      steps: compiled.mode === 'recipe' ? (compiled.steps ?? []) : [],
      customTextInputs,
      directorSpec,
      selectedFrames,
    };
  } else {
    const plan =
      subscriptionRow?.edit_status === 'prepared'
        ? validateEditPlan(parseJsonValue(subscriptionRow.prepared_plan), EDIT_SCOPES)
        : null;
    if (subscriptionRow && plan?.approved) {
      const specs = parseTemplateTextInputs(parseJsonValue(row.template_text_inputs));
      const reconstructed = applyCustomTextInputs(
        applyEditPlan(subscriptionRow.base_prompt, plan),
        specs,
        customTextInputs,
      );
      promptInspection = {
        source: 'subscription_prepared',
        mode: 'single',
        templateVersion,
        capturedAt: null,
        promptText: reconstructed,
        steps: [],
        customTextInputs,
        directorSpec,
        selectedFrames,
      };
    } else if (jobRecipe?.recipe) {
      promptInspection = {
        source: 'recipe_snapshot',
        mode: 'recipe',
        templateVersion,
        capturedAt: null,
        promptText: null,
        steps: reconstructRecipeSteps(
          jobRecipe.recipe,
          row.provider,
          row.template_text_inputs,
          customTextInputs,
        ),
        customTextInputs,
        directorSpec,
        selectedFrames,
      };
    } else {
      let versionPromptText: string | null = null;
      if (row.template_id && (await tablePresent(sql, 'prompt_item_versions'))) {
        const { rows: verRows } = await sql.query<{ prompt_text: string }>(
          `select prompt_text from prompt_item_versions where prompt_id = $1 and version_number = $2`,
          [row.template_id, templateVersion],
        );
        versionPromptText = verRows[0]?.prompt_text ?? null;
      }

      const rawBase = versionPromptText ?? row.template_prompt_text;
      let builtPromptText: string | null = null;
      if (rawBase && rawBase.trim()) {
        const specs = parseTemplateTextInputs(parseJsonValue(row.template_text_inputs));
        const built = buildRenderPrompt({
          promptText: rawBase,
          medium: row.medium,
          hasPhoto: hasInput,
          cast: toTemplateCast(row.template_cast),
          textInputs: specs,
          customTextInputs,
        });
        builtPromptText =
          row.provider === 'sunra' && row.medium === 'video' && row.engine !== 'magi-2'
            ? toSunraReferenceSyntax(built.text, {
                images: Math.max(imageCounter, built.references.images.length),
                videos: Math.max(videoCounter, built.references.videos.length),
                audios: Math.max(audioCounter, built.references.audios.length),
              })
            : built.text;
      }

      promptInspection = {
        source: versionPromptText ? 'version_reconstructed' : 'current_template_fallback',
        mode: 'single',
        templateVersion,
        capturedAt: null,
        promptText: builtPromptText,
        steps: [],
        customTextInputs,
        directorSpec,
        selectedFrames,
      };
    }
  }

  const templatePreview = resolveAdminTemplatePreview(row.template_id, row.template_media);
  const rawName = row.user_display_name?.trim() ?? '';
  const userDisplayName = rawName && !rawName.includes('@') ? rawName : null;

  return {
    renderId: row.id,
    userDisplayName,
    hasInput,
    inputMime,
    hasResult,
    resultMime: hasResult ? row.result_mime : null,
    hasPoster,
    outputCount,
    slots,
    references,
    promptInspection,
    selfiePhotoCheck: selfie?.photoCheck ?? null,
    feedbackId: row.feedback_id ?? null,
    feedbackMessage: row.feedback_message ?? null,
    templateVideoUrl: templatePreview.videoUrl,
    templatePosterUrl: templatePreview.posterUrl,
  };
}

/**
 * Server-side storage key resolver for `/api/admin/renders/[id]/media`. Only invoked after
 * `requireAdmin` / `viewer.isAdmin` passes.
 */
export async function resolveAdminRenderMediaObject(
  sql: SqlRunner,
  args: {
    renderId: string;
    kind: AdminRenderMediaKind;
    frame?: number | null;
    poster?: boolean;
    slot?: string | null;
    pos?: number | null;
    ref?: string | null;
  },
): Promise<AdminRenderMediaObject | null> {
  const row = await loadJobMediaRow(sql, args.renderId);
  if (!row) return null;

  const shortRender = row.id.slice(0, 8);

  if (args.kind === 'input') {
    if (args.poster || (args.frame !== undefined && args.frame !== null)) return null;
    const candidates: Array<{ key: string | null; mime: string | null }> = [
      { key: row.input_key, mime: row.input_mime },
      { key: row.payment_input_key, mime: row.payment_input_mime },
    ];
    if (row.identity_selfie_id) {
      const selfie = await loadSelfieRow(sql, row.identity_selfie_id);
      if (selfie?.inputKey) {
        candidates.push({ key: selfie.inputKey, mime: 'image/png' });
      }
    }
    for (const candidate of candidates) {
      if (candidate.key && candidate.mime && ALLOWED_INPUT_MIMES.has(candidate.mime)) {
        return {
          key: candidate.key,
          mime: candidate.mime,
          filename: `twings-${row.template_slug}-${shortRender}-input.${extensionFor(candidate.mime)}`,
        };
      }
    }
    return null;
  }

  if (args.kind === 'slot') {
    if (args.poster || (args.frame !== undefined && args.frame !== null)) return null;
    if (!isRenderSlot(args.slot)) return null;
    if (!(await tablePresent(sql, 'render_slot_inputs'))) return null;
    const { rows: slotRows } = await sql.query<{ storage_key: string; mime: string }>(
      `select storage_key, mime
         from render_slot_inputs
        where render_id = $1 and slot = $2 and deleted_at is null`,
      [row.id, args.slot],
    );
    const slotRow = slotRows[0];
    if (!slotRow || !ALLOWED_INPUT_MIMES.has(slotRow.mime)) return null;
    return {
      key: slotRow.storage_key,
      mime: slotRow.mime,
      filename: `twings-${row.template_slug}-${shortRender}-${args.slot}.${extensionFor(slotRow.mime)}`,
    };
  }

  if (args.kind === 'reference') {
    const pos = args.pos ?? null;
    if (!pos || !Number.isInteger(pos) || pos < 1 || pos > 24) return null;
    const refs = await loadRenderJobReferences(sql, row.id).catch(() => []);
    const target = refs.find((item) => item.position === pos);
    if (!target || !ALLOWED_REFERENCE_MIMES.has(target.mime)) return null;
    return {
      key: target.storageKey,
      mime: target.mime,
      filename: `twings-${row.template_slug}-${shortRender}-ref-${pos}.${extensionFor(target.mime)}`,
    };
  }

  if (args.kind === 'recipe_asset') {
    const handle = args.ref ?? '';
    if (!ASSET_HANDLE_RE.test(handle)) return null;
    const jobRecipe = await loadJobRecipe(sql, row.id).catch(() => null);
    if (!jobRecipe?.recipe) return null;
    const bound = Object.values(jobRecipe.recipe.slots).some(
      (slot) => slot.source === 'creator' && slot.asset === handle,
    );
    if (!bound) return null;
    const meta = await resolveMakerFileMeta(sql, handle).catch(() => null);
    if (!meta || !ALLOWED_REFERENCE_MIMES.has(meta.mime)) return null;
    return {
      key: meta.key,
      mime: meta.mime,
      filename: `twings-${row.template_slug}-${shortRender}-${handle.slice(0, 12)}.${extensionFor(meta.mime)}`,
    };
  }

  if (args.kind === 'campaign_ref') {
    const pos = args.pos ?? null;
    if (!pos || !Number.isInteger(pos) || pos < 1 || pos > 3) return null;
    if (!(await tablePresent(sql, 'campaign_render_jobs'))) return null;
    const { rows } = await sql.query<{ reference_keys: unknown }>(
      `select reference_keys from campaign_render_jobs where render_id = $1`,
      [row.id],
    );
    const key = parseStringList(rows[0]?.reference_keys)[pos - 1] ?? null;
    if (!key) return null;
    return {
      key,
      mime: 'image/jpeg',
      filename: `twings-${row.template_slug}-${shortRender}-campaign-${pos}.jpg`,
    };
  }

  if (args.kind === 'sub_ref') {
    const pos = args.pos ?? null;
    if (!pos || !Number.isInteger(pos) || pos < 1 || pos > 3) return null;
    if (!(await tablePresent(sql, 'creator_subscription_renders'))) return null;
    const { rows } = await sql.query<{
      reference_keys: unknown;
      references_deleted_at: Date | string | null;
    }>(
      `select reference_keys, references_deleted_at from creator_subscription_renders where render_ref = $1`,
      [row.id],
    );
    const subRow = rows[0];
    if (!subRow || subRow.references_deleted_at !== null) return null;
    const key = parseStringList(subRow.reference_keys)[pos - 1] ?? null;
    if (!key) return null;
    return {
      key,
      mime: 'image/jpeg',
      filename: `twings-${row.template_slug}-${shortRender}-sub-${pos}.jpg`,
    };
  }

  // kind === 'result'
  if (row.status !== 'succeeded' || !row.result_key || !row.result_mime) return null;

  const frame = args.frame ?? null;
  const poster = args.poster === true;
  if (poster && frame !== null) return null;

  if (poster) {
    if (!row.poster_key) return null;
    return {
      key: row.poster_key,
      mime: 'image/jpeg',
      filename: `twings-${row.template_slug}-${shortRender}-poster.jpg`,
    };
  }

  const output =
    frame === null
      ? null
      : (await listJobOutputs(sql, row.id)).find((item) => item.position === frame - 1) ?? null;
  if (frame !== null && frame > 1 && output === null) return null;

  const key = output?.key ?? row.result_key;
  const mime = output?.mime ?? row.result_mime;
  if (!ALLOWED_RESULT_MIMES.has(mime)) return null;

  return {
    key,
    mime,
    filename: renderFilename({ id: row.id, templateSlug: row.template_slug }, mime, frame),
  };
}
