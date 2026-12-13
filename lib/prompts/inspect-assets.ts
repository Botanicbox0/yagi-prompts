import type { SqlRunner } from '@/lib/db/sql-runner';
import { loadPromptKeyframesBySlug, splitKeyframes, type VideoMark } from '@/lib/prompts/keyframes';
import { adminPromptPath } from '@/lib/prompts/links';
import type { FixedReferenceSnapshot } from '@/lib/prompts/qc-versions';
import type { TemplateCast, TemplateMedium } from '@/lib/prompts/schemas';
import { ASSET_HANDLE, type Recipe } from '@/lib/recipes/schema';
import type { PostProcessSpec } from '@/lib/renders/post-process-contract';
import { STUDIO_REF_ASSET_ID_RE } from '@/lib/renders/studio-reference-contract';
import { templateCardStyling } from '@/lib/template-director/compile-prompts';
import { declaredPartKeysOfPrompt } from '@/lib/template-director/parts-view';

/**
 * Full read-only embedded asset loader for `/admin/prompts/[id]/inspect` (`SPEC-2026-12-13` §3 & §6-3).
 *
 * Security / Privacy contract:
 *  - NEVER reads or returns raw storage keys (`storage_key`) or pre-signed URLs.
 *  - Every creator/studio embedded file is served strictly through `requireAdmin`-gated proxy
 *    routes (`/api/admin/format-assets/[id]/media` and `/api/admin/reference-assets/[id]/media`).
 *  - `(C) showcaseSourceFace` NEVER queries `render_jobs` test inputs; until an explicit
 *    showcase source-face schema column exists with creator consent, it returns `linked: false`.
 */

export interface InspectCreatorSlotAsset {
  slotKey: string;
  handle: string;
  role: string;
  kind: 'image' | 'video' | 'audio';
  mime: string | null;
  bytes: number | null;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  containsPerson: boolean;
  sourceTable: 'platform_format_assets' | 'studio_reference_assets' | 'missing';
  label: string | null;
  createdAt: string | null;
  mediaUrl: string;
  downloadUrl: string;
}

export interface InspectFixedRefAsset {
  assetId: string;
  position: number;
  slotKey: string;
  mode: string;
  usageNote: string;
  kind: 'image' | 'video' | 'audio';
  role: string;
  label: string;
  mime: string;
  durationSeconds: number | null;
  mediaUrl: string;
  downloadUrl: string;
}

export interface InspectShowcaseSourceFace {
  linked: false;
  reason: 'unlinked_no_source_column';
}

export interface InspectPartFrameCheck {
  partKey: string;
  marks: VideoMark[];
  missingMarks: boolean;
  duplicatesCover: boolean;
  editMarksHref: string;
}

export interface InspectPostProcessLogoSummary {
  assetId: string;
  position: string;
  widthPct: number;
  opacity: number;
  timing: string;
  endingSeconds: number;
  label: string | null;
  mime: string | null;
  width: number | null;
  height: number | null;
  mediaUrl: string;
  downloadUrl: string;
}

export interface InspectPostProcessAudioSummary {
  assetId: string;
  mode: string;
  volume: number;
  originalVolume: number;
  startSec: number;
  fadeOutSec: number;
  label: string | null;
  mime: string | null;
  durationSeconds: number | null;
  mediaUrl: string;
  downloadUrl: string;
}

export interface InspectPostProcessLutSummary {
  assetId: string;
  label: string | null;
  mime: string | null;
  mediaUrl: string;
  downloadUrl: string;
}

export interface InspectPostProcessSummary {
  enabled: boolean;
  renderer: string;
  audioLoudness: string;
  letterboxBlack: boolean;
  subtitlesCount: number;
  motionTemplateHtmlLength: number;
  logo: InspectPostProcessLogoSummary | null;
  audio: InspectPostProcessAudioSummary | null;
  lutAsset: InspectPostProcessLutSummary | null;
}

export interface PromptInspectAssetsBundle {
  creatorSlots: InspectCreatorSlotAsset[];
  fixedReferences: InspectFixedRefAsset[];
  showcaseSourceFace: InspectShowcaseSourceFace;
  partFrames: InspectPartFrameCheck[];
  editMarksHref: string;
  postProcess: InspectPostProcessSummary;
}

interface FormatAssetMetaRow {
  id: string;
  role: string;
  kind: 'image' | 'video' | 'audio';
  mime: string;
  bytes: number;
  created_at: unknown;
  contains_person: boolean;
}

interface StudioAssetMetaRow {
  id: string;
  kind: 'image' | 'video' | 'audio';
  role: string;
  label: string;
  mime: string;
  bytes: number;
  width: number | null;
  height: number | null;
  duration_seconds: string | number | null;
  contains_person: boolean;
  created_at: unknown;
}

function iso(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

function num(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatAssetMediaUrl(handle: string): string {
  return `/api/admin/format-assets/${encodeURIComponent(handle)}/media`;
}

function refAssetMediaUrl(assetId: string): string {
  return `/api/admin/reference-assets/${encodeURIComponent(assetId)}/media`;
}

export async function loadAllPromptInspectAssets(
  sql: SqlRunner | null,
  args: {
    promptId: string;
    slug: string;
    medium: TemplateMedium;
    cast: TemplateCast;
    promptText: string;
    rawRecipe: unknown;
    recipe: Recipe | null;
    fixedReferences: readonly FixedReferenceSnapshot[];
    postProcessSpec: PostProcessSpec | null;
    posterUrl: string | null;
  },
): Promise<PromptInspectAssetsBundle> {
  const editMarksHref = `${adminPromptPath(args.promptId)}#template-marks-panel`;
  const emptyPostProcess: InspectPostProcessSummary = {
    enabled: Boolean(args.postProcessSpec?.enabled),
    renderer: args.postProcessSpec?.renderer ?? 'ffmpeg',
    audioLoudness: args.postProcessSpec?.audioLoudness ?? 'keep',
    letterboxBlack: args.postProcessSpec?.letterboxBlack ?? true,
    subtitlesCount: args.postProcessSpec?.subtitles?.length ?? 0,
    motionTemplateHtmlLength: args.postProcessSpec?.motionTemplateHtml?.length ?? 0,
    logo: null,
    audio: null,
    lutAsset: null,
  };

  // Resolve creator slots declared in the recipe (`source === 'creator'`)
  const declaredSlots: Array<{
    slotKey: string;
    handle: string;
    role: string;
    kind: 'image' | 'video' | 'audio';
  }> = [];
  if (args.recipe) {
    for (const [slotKey, slot] of Object.entries(args.recipe.slots)) {
      if (slot.source === 'creator') {
        declaredSlots.push({
          slotKey,
          handle: slot.asset,
          role: slot.role ?? 'reference',
          kind: slot.kind,
        });
      }
    }
  }

  // Collect all asset handles across creator slots, platform_formats, and postProcessSpec
  const handleSet = new Set<string>(declaredSlots.map((s) => s.handle));
  const studioAssetIdSet = new Set<string>();
  if (args.postProcessSpec?.enabled) {
    if (args.postProcessSpec.logo?.assetId && STUDIO_REF_ASSET_ID_RE.test(args.postProcessSpec.logo.assetId)) {
      studioAssetIdSet.add(args.postProcessSpec.logo.assetId);
    }
    if (args.postProcessSpec.audio?.assetId && STUDIO_REF_ASSET_ID_RE.test(args.postProcessSpec.audio.assetId)) {
      studioAssetIdSet.add(args.postProcessSpec.audio.assetId);
    }
  }

  const rawLutAssetId =
    args.postProcessSpec &&
    typeof (args.postProcessSpec as unknown as Record<string, unknown>).lutAssetId === 'string' &&
    STUDIO_REF_ASSET_ID_RE.test(String((args.postProcessSpec as unknown as Record<string, unknown>).lutAssetId))
      ? String((args.postProcessSpec as unknown as Record<string, unknown>).lutAssetId)
      : null;
  if (rawLutAssetId) studioAssetIdSet.add(rawLutAssetId);

  const formatMetaByHandle = new Map<string, FormatAssetMetaRow>();
  const studioMetaById = new Map<string, StudioAssetMetaRow>();
  const extraFormatAssets: FormatAssetMetaRow[] = [];

  if (sql !== null) {
    const { rows: tableRows } = await sql.query<{
      platform_formats: boolean;
      platform_format_assets: boolean;
      studio_reference_assets: boolean;
    }>(
      `select
         to_regclass('public.platform_formats') is not null as platform_formats,
         to_regclass('public.platform_format_assets') is not null as platform_format_assets,
         to_regclass('public.studio_reference_assets') is not null as studio_reference_assets`,
    );
    const tables = tableRows[0];

    // Also include files attached to the linked platform_formats row (references + uploaded example)
    if (tables?.platform_formats && tables?.platform_format_assets) {
      try {
        const { rows: attachedRows } = await sql.query<FormatAssetMetaRow>(
          `select a.id, a.role, a.kind, a.mime, a.bytes, a.created_at,
                  coalesce((to_jsonb(a.*)->>'contains_person')::boolean, false) as contains_person
             from platform_format_assets a
             join platform_formats f on f.id = a.format_id
            where f.template_id = $1
            order by a.created_at asc`,
          [args.promptId],
        );
        for (const r of attachedRows) {
          formatMetaByHandle.set(r.id, r);
          if (!handleSet.has(r.id)) {
            extraFormatAssets.push(r);
            handleSet.add(r.id);
          }
        }
      } catch {
        // Ignore if schema varies in a snapshot DB
      }
    }

    const handles = [...handleSet].filter((h) => ASSET_HANDLE.test(h));
    if (handles.length > 0 && tables?.platform_format_assets) {
      try {
        const { rows } = await sql.query<FormatAssetMetaRow>(
          `select a.id, a.role, a.kind, a.mime, a.bytes, a.created_at,
                  coalesce((to_jsonb(a.*)->>'contains_person')::boolean, false) as contains_person
             from platform_format_assets a
            where a.id = any($1::text[])`,
          [handles],
        );
        for (const r of rows) formatMetaByHandle.set(r.id, r);
      } catch {
        // Ignore if absent
      }
    }

    const studioLookupIds = [...new Set([...handles, ...studioAssetIdSet])];
    if (studioLookupIds.length > 0 && tables?.studio_reference_assets) {
      try {
        const { rows } = await sql.query<StudioAssetMetaRow>(
          `select id, kind, role, label, mime, bytes, width, height, duration_seconds, contains_person, created_at
             from studio_reference_assets
            where id = any($1::text[]) and archived_at is null`,
          [studioLookupIds],
        );
        for (const r of rows) studioMetaById.set(r.id, r);
      } catch {
        // Ignore if absent
      }
    }
  }

  const creatorSlots: InspectCreatorSlotAsset[] = [];
  for (const slot of declaredSlots) {
    const fmt = formatMetaByHandle.get(slot.handle);
    const studio = studioMetaById.get(slot.handle);
    const mediaUrl = formatAssetMediaUrl(slot.handle);
    creatorSlots.push({
      slotKey: slot.slotKey,
      handle: slot.handle,
      role: studio?.role ?? fmt?.role ?? slot.role,
      kind: fmt?.kind ?? studio?.kind ?? slot.kind,
      mime: fmt?.mime ?? studio?.mime ?? null,
      bytes: fmt ? Number(fmt.bytes) : studio ? Number(studio.bytes) : null,
      width: studio?.width ?? null,
      height: studio?.height ?? null,
      durationSeconds: num(studio?.duration_seconds),
      containsPerson: Boolean(fmt?.contains_person || studio?.contains_person),
      sourceTable: fmt
        ? 'platform_format_assets'
        : studio
          ? 'studio_reference_assets'
          : 'missing',
      label: studio?.label ?? null,
      createdAt: iso(fmt?.created_at ?? studio?.created_at),
      mediaUrl,
      downloadUrl: `${mediaUrl}?download=1`,
    });
  }

  for (const extra of extraFormatAssets) {
    const mediaUrl = formatAssetMediaUrl(extra.id);
    creatorSlots.push({
      slotKey: extra.role === 'example' ? 'format_example' : 'format_asset',
      handle: extra.id,
      role: extra.role,
      kind: extra.kind,
      mime: extra.mime,
      bytes: Number(extra.bytes),
      width: null,
      height: null,
      durationSeconds: null,
      containsPerson: Boolean(extra.contains_person),
      sourceTable: 'platform_format_assets',
      label: null,
      createdAt: iso(extra.created_at),
      mediaUrl,
      downloadUrl: `${mediaUrl}?download=1`,
    });
  }

  const fixedReferences: InspectFixedRefAsset[] = args.fixedReferences.map((ref) => {
    const mediaUrl = refAssetMediaUrl(ref.assetId);
    const kind: 'image' | 'video' | 'audio' =
      ref.kind === 'video' ? 'video' : ref.kind === 'audio' ? 'audio' : 'image';
    return {
      assetId: ref.assetId,
      position: ref.position,
      slotKey: ref.slotKey,
      mode: ref.mode,
      usageNote: ref.usageNote,
      kind,
      role: ref.role,
      label: ref.label,
      mime: ref.mime,
      durationSeconds: ref.durationSeconds,
      mediaUrl,
      downloadUrl: `${mediaUrl}?download=1`,
    };
  });

  // (D) Part styling frames + duplicate-with-cover detection
  const cardStyling = templateCardStyling({
    promptText: args.promptText,
    recipe: args.rawRecipe,
    recipeReady: args.rawRecipe !== null,
    cast: args.cast,
  });
  const declaredParts = declaredPartKeysOfPrompt(args.promptText, cardStyling);
  const keyframes = sql ? ((await loadPromptKeyframesBySlug(sql, args.slug).catch(() => null)) ?? []) : [];
  const marksByPart = new Map<string, VideoMark[]>();
  for (const mark of splitKeyframes(keyframes).marks) {
    const list = marksByPart.get(mark.part) ?? [];
    list.push(mark);
    marksByPart.set(mark.part, list);
  }
  const partFrames: InspectPartFrameCheck[] = declaredParts.map((partKey) => {
    const partMarks = marksByPart.get(partKey) ?? [];
    const missingMarks = partMarks.length === 0;
    const duplicatesCover =
      partMarks.length > 0 &&
      partMarks.some(
        (m) =>
          (m.thumbUrl && args.posterUrl && m.thumbUrl === args.posterUrl) ||
          (args.medium === 'video' && m.timeSeconds <= 0.1 && !m.thumbUrl),
      );
    return {
      partKey,
      marks: partMarks,
      missingMarks,
      duplicatesCover,
      editMarksHref,
    };
  });

  // (E) Post-process assets resolved with studio metadata
  if (args.postProcessSpec?.enabled) {
    if (args.postProcessSpec.logo?.assetId) {
      const logo = args.postProcessSpec.logo;
      const meta = studioMetaById.get(logo.assetId);
      const mediaUrl = refAssetMediaUrl(logo.assetId);
      emptyPostProcess.logo = {
        assetId: logo.assetId,
        position: logo.position,
        widthPct: logo.widthPct,
        opacity: logo.opacity,
        timing: logo.timing,
        endingSeconds: logo.endingSeconds,
        label: meta?.label ?? null,
        mime: meta?.mime ?? null,
        width: meta?.width ?? null,
        height: meta?.height ?? null,
        mediaUrl,
        downloadUrl: `${mediaUrl}?download=1`,
      };
    }
    if (args.postProcessSpec.audio?.assetId) {
      const audio = args.postProcessSpec.audio;
      const meta = studioMetaById.get(audio.assetId);
      const mediaUrl = refAssetMediaUrl(audio.assetId);
      emptyPostProcess.audio = {
        assetId: audio.assetId,
        mode: audio.mode,
        volume: audio.volume,
        originalVolume: audio.originalVolume,
        startSec: audio.startSec,
        fadeOutSec: audio.fadeOutSec,
        label: meta?.label ?? null,
        mime: meta?.mime ?? null,
        durationSeconds: num(meta?.duration_seconds),
        mediaUrl,
        downloadUrl: `${mediaUrl}?download=1`,
      };
    }
    if (rawLutAssetId) {
      const meta = studioMetaById.get(rawLutAssetId);
      const mediaUrl = refAssetMediaUrl(rawLutAssetId);
      emptyPostProcess.lutAsset = {
        assetId: rawLutAssetId,
        label: meta?.label ?? null,
        mime: meta?.mime ?? null,
        mediaUrl,
        downloadUrl: `${mediaUrl}?download=1`,
      };
    }
  }

  return {
    creatorSlots,
    fixedReferences,
    showcaseSourceFace: {
      linked: false,
      reason: 'unlinked_no_source_column',
    },
    partFrames,
    editMarksHref,
    postProcess: emptyPostProcess,
  };
}
