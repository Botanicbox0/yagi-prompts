import type { SqlRunner } from '@/lib/db/sql-runner';
import { publicContentUrl } from '@/lib/content/asset-url';
import { parsePhotoCheck, type PhotoCheck } from '@/lib/identity/photo-check-view';
import { adminMediaPath, promptAdminRef, promptGalleryAdminRef } from '@/lib/media/admin-authorize';
import { promptGalleryRef } from '@/lib/prompts/links';
import { parsePromptMedia, type MediaKind } from '@/lib/prompts/schemas';
import { listJobOutputs } from '@/lib/recipes/repo';
import { ALL_RENDER_SLOTS, type RenderSlot } from '@/lib/renders/cast-inputs';
import { renderFilename } from '@/lib/renders/frames';
import { extensionFor } from '@/lib/renders/store';

/**
 * Admin-only inspection read model & server-side object resolver for `/admin/renders/[id]`
 * and `/admin/inquiries`.
 *
 * Kept separate from `lib/admin/render-board.ts` so the board read model never carries storage
 * keys or feedback text, and so raw keys stay strictly server-side inside
 * `resolveAdminRenderMediaObject` -> `/api/admin/renders/[id]/media`.
 */

export type AdminRenderMediaKind = 'input' | 'result' | 'slot';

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
const ALLOWED_INPUT_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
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

function isRenderSlot(value: string | null | undefined): value is RenderSlot {
  return typeof value === 'string' && (ALL_RENDER_SLOTS as readonly string[]).includes(value);
}

/**
 * Builds the admin-only media gateway URL for a render's input photo, result media, poster,
 * carousel frame, or slot reference. Never embeds raw storage keys or share tokens.
 */
export function adminRenderMediaHref(
  renderId: string,
  opts: {
    kind: AdminRenderMediaKind;
    frame?: number;
    poster?: boolean;
    download?: boolean;
    slot?: RenderSlot;
  },
): string {
  const query = new URLSearchParams();
  query.set('kind', opts.kind);
  if (opts.kind === 'slot' && opts.slot) {
    query.set('slot', opts.slot);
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
  kind: Extract<MediaKind, 'video' | 'poster'>,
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
  status: string;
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
            j.status,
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

/**
 * Loads safe display flags and metadata for the admin render inspection panel without exposing
 * raw storage keys, emails, or share tokens.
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

  const outputCount = hasResult ? (await listJobOutputs(sql, renderId)).length : 0;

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
