import { randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { SqlRunner } from '@/lib/db/sql-runner';
import type { Viewer } from '@/lib/auth/identity';
import { extensionFor, type RenderStore } from '@/lib/renders/store';
import type { StorageDriver } from '@/lib/storage';
import { demand, PlatformError } from '@/lib/creator-platform/contract';
import { FORMAT_REVISION_SETTING, canonicalJson, recipeSha256 } from '@/lib/creator-platform/format-revision';
import { approvedCreator, companyCreator, lockUser } from '@/lib/creator-platform/service';
import { canonicalPost } from '@/lib/creator-platform/social';
import { currentSelfie, savedSelfiePhoto } from '@/lib/identity/selfie-service';
import { currentPet, petSchemaReady, readSavedPet, type PetGender } from '@/lib/identity/pet-service';
import { SAMPLE_TEST_PET, sampleTestPetPngBytes } from './sample-pet';
import {
  PRESIGN_HOURLY_LIMIT,
  PRESIGN_PENDING_MAX,
  UPLOAD_ID,
  UPLOAD_STORAGE_KEY,
  UPLOAD_TTL_SECONDS,
  makerWorkUploadsReady,
} from '@/lib/makers/works';
import { markPromptQcNeedsHuman, markPromptQcPending } from '@/lib/prompts/qc-gate';
import { savePromptPostProcessSpec, setPromptCast, setPromptLook } from '@/lib/prompts/repo';
import { defaultTimelineKeyframes, parseVideoKeyframes, type VideoKeyframe } from '@/lib/prompts/keyframes';
import { createRecipeSandboxRender } from '@/lib/renders/service';
import { PostProcessSpecSchema, type PostProcessSpec } from '@/lib/renders/post-process-contract';
import { TEMPLATE_AUDIENCES, toTemplateAudience, type TemplateAudience } from '@/lib/template-look/look';
import { makerBlogOpen } from '@/lib/posts/flag';
import {
  MAKER_AV_FILE_MAX_BYTES,
  MAKER_FILE_MAX_BYTES,
  MAKER_FORMAT_MAX_BYTES,
  MAKER_PRESIGN_TTL_SECONDS,
  MAKER_REFERENCE_FILES,
  deleteMakerFiles,
  listMakerFiles,
  sniffMakerFile,
  storeMakerFile,
  type MakerAsset,
  type MakerAssetRole,
  type MakerFileMime,
} from './assets';
import { parseStoredMakerPostProcessSpec, sanitizeMakerPostProcessSpec } from './post-process';
import { RecipePricingError, centsForKrw, isRoyalty, price1080KrwFor, quoteRecipeBase, ROYALTY_DEFAULT_KRW } from './pricing';
import { parseDisclosure, parsePresentation, recipeSchemaReady, type Disclosure, type Presentation } from './repo';
import {
  MAX_RECIPE_BYTES,
  legacyPromptText,
  parseRecipe,
  primaryStep,
  recipeCast,
  recipeMedium,
  recipeRuntimeSeconds,
  type Recipe,
  type RecipeIssue,
  type RecipeMedium,
} from './schema';
import { publishExampleAsset, selfPublishFormat, selfPublishOpen } from './self-publish';
import { imageTestRecipe } from './test-render';

/**
 * The maker editor's server half (`/creators/workspace/formats/{new|id}`, docs/PLATFORM-2.0.md §7.4).
 *
 *   save             draft creation / update (with optional `look` + sanitized `postProcessSpec`)
 *   files            direct upload OR presigned R2 lease upload for large MP4/MOV assets (auto-creates draft on fresh ids)
 *   test             sandbox image-step render with the maker's saved photo (up to 3/format)
 *   submit           legacy moderation queue submission
 *   publish          machine-checked instant publish to prompt_items
 *   updatePublished  post-publish self-editing by the format owner (migration 0220 audited + txid-stamped guard)
 */

export const MAKER_TEST_RENDERS = 3;
export const MAKER_DRAFTS_PER_DAY = 3;
export const MAKER_UPDATE_PUBLISHED_ACTION = 'maker.updatePublished';

const FORMAT_ALLOWED_MIMES = new Set<MakerFileMime>([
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
const PRESIGNABLE_MIMES = new Set<MakerFileMime>([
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

const Title = z.string().trim().min(3).max(120);
const Optional = z.string().trim().max(120).optional();
const DisclosureInput = z.object({ prompts: z.boolean(), assets: z.boolean() }).strict();

export const MakerSaveInput = z.object({
  action: z.literal('save'),
  id: z.uuid(),
  title: Title,
  titleKo: Optional,
  look: z.enum(TEMPLATE_AUDIENCES).optional(),
  recipe: z.unknown(),
  example: z.string().trim().max(2048).default(''),
  disclosure: DisclosureInput,
  presentation: z.enum(['make-first', 'story-first']),
  royalty: z.number().int(),
  revisionOf: z.uuid().optional(),
  postProcessSpec: z.unknown().nullable().optional(),
}).strict();

export const MakerUpdatePublishedInput = z.object({
  action: z.literal('updatePublished'),
  id: z.uuid(),
  title: Title,
  titleKo: Optional,
  look: z.enum(TEMPLATE_AUDIENCES).default('any'),
  recipe: z.unknown(),
  example: z.string().trim().max(2048).default(''),
  disclosure: DisclosureInput,
  presentation: z.enum(['make-first', 'story-first']),
  royalty: z.number().int(),
  postProcessSpec: z.unknown().nullable().optional(),
  posterDataUrl: z.string().max(3_200_000).optional(),
}).strict();

export const MakerActionInput = z.discriminatedUnion('action', [
  MakerSaveInput,
  MakerUpdatePublishedInput,
  z.object({ action: z.literal('submit'), id: z.uuid(), rights: z.literal(true) }).strict(),
  z.object({
    action: z.literal('publish'),
    id: z.uuid(),
    rights: z.literal(true),
    catalogListed: z.boolean().optional(),
    posterDataUrl: z.string().max(3_200_000).optional(),
  }).strict(),
  z.object({ action: z.literal('test'), id: z.uuid(), selfieId: z.uuid().optional(), petId: z.uuid().optional() }).strict(),
  z.object({ action: z.literal('deleteFile'), id: z.uuid(), file: z.string().regex(/^ast_[0-9a-f]{32}$/) }).strict(),
]);
export type MakerActionInput = z.infer<typeof MakerActionInput>;

export interface MakerAccess { creators: boolean }

export class RecipeRejected extends PlatformError {
  constructor(readonly issues: RecipeIssue[]) { super('recipe_invalid'); }
}

/** Checks whether `platform_formats.look` + `post_process_spec` (migration 0220) exist. */
export async function creatorFormatColumnsReady(sql: SqlRunner): Promise<boolean> {
  const { rows } = await sql.query<{ ready: boolean }>(
    `select (
       select count(*) from information_schema.columns
        where table_schema = 'public'
          and table_name = 'platform_formats'
          and column_name in ('look', 'post_process_spec')
     ) = 2 as ready`,
  );
  return rows[0]?.ready === true;
}

/** Checks whether full migration 0220 (columns + `maker.updatePublished` DB guard) is applied. */
export async function creatorFormatStudioSchemaReady(sql: SqlRunner): Promise<boolean> {
  const [colsReady, guardRes] = await Promise.all([
    creatorFormatColumnsReady(sql),
    sql.query<{ ok: boolean }>(
      `select exists(
         select 1 from pg_proc p
          join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public'
           and p.proname = 'platform_private_format'
           and p.prosrc like '%maker.updatePublished%'
       ) as ok`,
    ),
  ]);
  return colsReady && guardRes.rows[0]?.ok === true;
}

export async function makerGate(sql: SqlRunner, viewer: Viewer, access: MakerAccess): Promise<string> {
  demand(viewer.userId, 'sign_in_required');
  demand(access.creators, 'not_open');
  demand(await recipeSchemaReady(sql), 'not_open');
  demand(await approvedCreator(sql, viewer.userId), 'forbidden');
  return viewer.userId;
}

function validatePostProcessInput(raw: unknown): PostProcessSpec | null {
  if (raw === null || raw === undefined) return null;
  const parsed = PostProcessSpecSchema.safeParse(raw);
  demand(parsed.success, 'invalid');
  return sanitizeMakerPostProcessSpec(parsed.data);
}

interface DraftRow {
  id: string;
  user_id: string;
  status: string;
  title: string;
  title_ko: string | null;
  recipe_v2: unknown;
  example_url: string | null;
  disclosure: unknown;
  presentation: string;
  royalty_krw: number | null;
  test_renders_used: number;
  revision_of: string | null;
  review_note?: string | null;
  medium: 'image' | 'video';
  template_id: string | null;
  look?: string | null;
  post_process_spec?: unknown;
}

const FORMAT_SELECT = `
  id, user_id, status, title, title_ko, recipe_v2, example_url, disclosure, presentation,
  royalty_krw, test_renders_used, revision_of, medium, template_id,
  coalesce(to_jsonb(f.*)->>'look', 'any') as look,
  to_jsonb(f.*)->'post_process_spec' as post_process_spec
`;

async function ownFormat(sql: SqlRunner, userId: string, id: string, lock = false): Promise<DraftRow> {
  const { rows } = await sql.query<DraftRow>(
    `select ${FORMAT_SELECT} from platform_formats f where f.id=$1${lock ? ' for update' : ''}`,
    [id],
  );
  const row = rows[0];
  demand(row && row.user_id === userId, 'not_found');
  return row;
}

export interface UploadDraftMeta {
  title?: unknown;
  titleKo?: unknown;
  look?: unknown;
  medium?: unknown;
}

/**
 * Ensures the caller owns a writable (`draft` or `accepted`) format row before storing an upload.
 * Fresh `/formats/new` sessions auto-create a bounded draft row so uploading media never blocks on missing a title,
 * while preserving any title, Korean title, look, or medium already typed in the editor.
 */
async function ensureWritableFormatForUpload(
  tx: SqlRunner,
  userId: string,
  formatId: string,
  draftMeta?: UploadDraftMeta,
): Promise<DraftRow> {
  await lockUser(tx, userId);
  const existing = await tx.query<DraftRow>(
    `select ${FORMAT_SELECT} from platform_formats f where f.id=$1 for update`,
    [formatId],
  );
  const row = existing.rows[0];
  if (row) {
    demand(row.user_id === userId, 'not_found');
    demand(row.status === 'draft' || row.status === 'accepted', 'conflict');
    return row;
  }
  const count = await tx.query<{ n: number }>(
    "select count(*)::int n from platform_formats where user_id=$1 and created_at>now()-interval '1 day'",
    [userId],
  );
  demand(count.rows[0]!.n < MAKER_DRAFTS_PER_DAY, 'rate_limited');
  const rawTitle = typeof draftMeta?.title === 'string' ? draftMeta.title.trim().slice(0, 120) : '';
  const rawTitleKo = typeof draftMeta?.titleKo === 'string' ? draftMeta.titleKo.trim().slice(0, 120) : '';
  const initialTitle = rawTitle || rawTitleKo || 'Untitled draft';
  const initialTitleKo = rawTitleKo || null;
  const initialMedium: 'image' | 'video' = draftMeta?.medium === 'image' ? 'image' : 'video';
  const initialLook = toTemplateAudience(draftMeta?.look);
  const studioColsReady = await creatorFormatColumnsReady(tx);
  if (studioColsReady) {
    const inserted = await tx.query<DraftRow>(
      `insert into platform_formats(id,user_id,title,title_ko,recipe,recipe_v2,example_url,medium,status,disclosure,presentation,royalty_krw,look)
       values($1,$2,$3,$4,'',null,null,$5,'draft','{"prompts":false,"assets":false}'::jsonb,'make-first',0,$6)
       returning id,user_id,status,title,title_ko,recipe_v2,example_url,disclosure,presentation,royalty_krw,test_renders_used,revision_of,medium,template_id`,
      [formatId, userId, initialTitle, initialTitleKo, initialMedium, initialLook],
    );
    return { ...inserted.rows[0]!, look: initialLook, post_process_spec: null };
  }
  const inserted = await tx.query<DraftRow>(
    `insert into platform_formats(id,user_id,title,title_ko,recipe,recipe_v2,example_url,medium,status,disclosure,presentation,royalty_krw)
     values($1,$2,$3,$4,'',null,null,$5,'draft','{"prompts":false,"assets":false}'::jsonb,'make-first',0)
     returning id,user_id,status,title,title_ko,recipe_v2,example_url,disclosure,presentation,royalty_krw,test_renders_used,revision_of,medium,template_id`,
    [formatId, userId, initialTitle, initialTitleKo, initialMedium],
  );
  return { ...inserted.rows[0]!, look: 'any', post_process_spec: null };
}

/** The full check a submission, publish, or test render needs: valid schema, then owned matching files. */
async function checkedRecipe(sql: SqlRunner, formatId: string, recipeRaw: unknown): Promise<{ recipe: Recipe; medium: RecipeMedium }> {
  const checked = parseRecipe(recipeRaw);
  if (!checked.ok) throw new RecipeRejected(checked.issues);
  const files = new Map(
    (await listMakerFiles(sql, formatId))
      .filter((file) => file.role === 'reference')
      .map((file) => [file.id, file]),
  );
  const issues: RecipeIssue[] = [];
  for (const [name, slot] of Object.entries(checked.recipe.slots)) {
    if (slot.source !== 'creator') continue;
    const file = files.get(slot.asset);
    if (!file || file.kind !== slot.kind) issues.push({ code: 'unknown_input', slot: name });
  }
  if (issues.length) throw new RecipeRejected(issues);
  return { recipe: checked.recipe, medium: checked.medium };
}

export async function makerAction(
  deps: { sql: SqlRunner; store: RenderStore; storage?: StorageDriver },
  viewer: Viewer,
  raw: unknown,
  access: MakerAccess,
): Promise<{ id: string; renderId?: string; skipped?: string[]; templateId?: string; slug?: string; priceKrw?: number; recipeChanged?: boolean }> {
  const parsed = MakerActionInput.safeParse(raw);
  demand(parsed.success, 'invalid');
  const input = parsed.data;
  const userId = await makerGate(deps.sql, viewer, access);

  if (input.action === 'save') {
    demand(isRoyalty(input.royalty), 'invalid');
    demand(Buffer.byteLength(JSON.stringify(input.recipe ?? null), 'utf8') <= MAX_RECIPE_BYTES, 'too_large');
    demand(input.recipe && typeof input.recipe === 'object' && !Array.isArray(input.recipe) && (input.recipe as { version?: unknown }).version === 2, 'invalid');
    const example = input.example ? canonicalPost(input.example)?.url ?? null : null;
    demand(!input.example || example, 'bad_example');
    const postProcessSpec = validatePostProcessInput(input.postProcessSpec);
    const look = toTemplateAudience(input.look);
    const medium = (() => {
      const checked = parseRecipe(input.recipe);
      return checked.ok && recipeMedium(checked.recipe) === 'video' ? 'video' : 'image';
    })();

    return deps.sql.transaction(async (tx) => {
      await lockUser(tx, userId);
      const isCompany = await companyCreator(tx, userId);
      const effectiveRoyalty = isCompany ? 0 : input.royalty;
      const studioColsReady = await creatorFormatColumnsReady(tx);
      const old = await tx.query<{ user_id: string; status: string }>(
        'select user_id,status from platform_formats where id=$1 for update',
        [input.id],
      );
      if (old.rows[0]) {
        demand(old.rows[0].user_id === userId, 'not_found');
        demand(old.rows[0].status === 'draft', 'conflict');
        if (studioColsReady) {
          await tx.query(
            `update platform_formats
                set title=$2, title_ko=$3, recipe_v2=$4::jsonb, example_url=$5, disclosure=$6::jsonb,
                    presentation=$7, royalty_krw=$8, medium=$9, look=$10, post_process_spec=$11::jsonb, updated_at=now()
              where id=$1`,
            [
              input.id,
              input.title,
              input.titleKo || null,
              JSON.stringify(input.recipe),
              example,
              JSON.stringify(input.disclosure),
              input.presentation,
              effectiveRoyalty,
              medium,
              look,
              postProcessSpec === null ? null : JSON.stringify(postProcessSpec),
            ],
          );
        } else {
          await tx.query(
            `update platform_formats
                set title=$2, title_ko=$3, recipe_v2=$4::jsonb, example_url=$5, disclosure=$6::jsonb,
                    presentation=$7, royalty_krw=$8, medium=$9, updated_at=now()
              where id=$1`,
            [
              input.id,
              input.title,
              input.titleKo || null,
              JSON.stringify(input.recipe),
              example,
              JSON.stringify(input.disclosure),
              input.presentation,
              effectiveRoyalty,
              medium,
            ],
          );
        }
        return { id: input.id };
      }

      const count = await tx.query<{ n: number }>(
        "select count(*)::int n from platform_formats where user_id=$1 and created_at>now()-interval '1 day'",
        [userId],
      );
      demand(count.rows[0]!.n < MAKER_DRAFTS_PER_DAY, 'rate_limited');
      if (input.revisionOf) {
        demand((await tx.query("select id from platform_formats where id=$1 and user_id=$2 and status='rejected'", [input.revisionOf, userId])).rows.length, 'not_found');
      }
      if (studioColsReady) {
        await tx.query(
          `insert into platform_formats(id,user_id,title,title_ko,recipe,recipe_v2,example_url,medium,status,disclosure,presentation,royalty_krw,revision_of,look,post_process_spec)
           values($1,$2,$3,$4,'',$5::jsonb,$6,$7,'draft',$8::jsonb,$9,$10,$11,$12,$13::jsonb)`,
          [
            input.id,
            userId,
            input.title,
            input.titleKo || null,
            JSON.stringify(input.recipe),
            example,
            medium,
            JSON.stringify(input.disclosure),
            input.presentation,
            effectiveRoyalty,
            input.revisionOf ?? null,
            look,
            postProcessSpec === null ? null : JSON.stringify(postProcessSpec),
          ],
        );
      } else {
        await tx.query(
          `insert into platform_formats(id,user_id,title,title_ko,recipe,recipe_v2,example_url,medium,status,disclosure,presentation,royalty_krw,revision_of)
           values($1,$2,$3,$4,'',$5::jsonb,$6,$7,'draft',$8::jsonb,$9,$10,$11)`,
          [
            input.id,
            userId,
            input.title,
            input.titleKo || null,
            JSON.stringify(input.recipe),
            example,
            medium,
            JSON.stringify(input.disclosure),
            input.presentation,
            effectiveRoyalty,
            input.revisionOf ?? null,
          ],
        );
      }
      return { id: input.id };
    });
  }

  if (input.action === 'deleteFile') {
    return deps.sql.transaction(async (tx) => {
      const row = await ownFormat(tx, userId, input.id, true);
      demand(row.status === 'draft' || row.status === 'accepted', 'conflict');
      if (row.status === 'accepted') {
        const { rows: targetRows } = await tx.query<{ role: string }>(
          'select role from platform_format_assets where format_id=$1 and id=$2',
          [input.id, input.file],
        );
        demand(targetRows[0]?.role !== 'example', 'conflict');
        const parsedRecipe = parseRecipe(row.recipe_v2);
        demand(parsedRecipe.ok, 'conflict');
        const inUse = Object.values(parsedRecipe.recipe.slots).some(
          (slot) => slot.source === 'creator' && slot.asset === input.file,
        );
        demand(!inUse, 'conflict');
        const activeSnap = await tx.query<{ n: number }>(
          `select count(*)::int as n
             from render_job_recipes r
             join render_jobs j on j.id = r.render_id
            where (r.format_id = $1 or ($2::uuid is not null and j.template_id = $2::uuid))
              and j.status in ('held', 'queued', 'running')
              and r.recipe::text like '%' || $3 || '%'`,
          [input.id, row.template_id ?? null, input.file],
        );
        demand((activeSnap.rows[0]?.n ?? 0) === 0, 'conflict');
      }
      const removed =
        (await deleteMakerFiles(tx, deps.store, input.id, 'reference', input.file)) +
        (await deleteMakerFiles(tx, deps.store, input.id, 'example', input.file));
      demand(removed, 'not_found');
      return { id: input.id };
    });
  }

  if (input.action === 'submit') {
    return deps.sql.transaction(async (tx) => {
      const row = await ownFormat(tx, userId, input.id, true);
      if (row.status === 'submitted') return { id: input.id };
      demand(row.status === 'draft', 'conflict');
      const { medium } = await checkedRecipe(tx, row.id, row.recipe_v2);
      const isCompany = await companyCreator(tx, userId);
      const effectiveRoyalty = isCompany ? 0 : row.royalty_krw;
      demand(effectiveRoyalty !== null && isRoyalty(effectiveRoyalty), 'invalid');
      const files = await listMakerFiles(tx, row.id);
      demand(row.example_url || files.some((file) => file.role === 'example'), 'example_required');
      await tx.query(
        "update platform_formats set status='submitted',medium=$2,royalty_krw=$3,rights_at=now(),updated_at=now() where id=$1",
        [row.id, medium === 'video' ? 'video' : 'image', effectiveRoyalty],
      );
      return { id: input.id };
    });
  }

  if (input.action === 'publish') {
    demand(selfPublishOpen(), 'not_open');
    if (input.catalogListed === false) {
      demand(makerBlogOpen(), 'not_open');
    }
    const storage = deps.storage;
    demand(storage, 'unavailable');
    return deps.sql.transaction(async (tx) => {
      const row = await ownFormat(tx, userId, input.id, true);
      if (row.status === 'accepted') {
        const { rows } = await tx.query<{ template_id: string; slug: string }>(
          'select f.template_id,p.slug from platform_formats f join prompt_items p on p.id=f.template_id where f.id=$1',
          [row.id],
        );
        return { id: row.id, templateId: rows[0]?.template_id, slug: rows[0]?.slug };
      }
      demand(row.status === 'draft' || row.status === 'submitted', 'conflict');
      const { recipe } = await checkedRecipe(tx, row.id, row.recipe_v2);
      return selfPublishFormat(tx, { store: deps.store, storage }, userId, row, recipe, {
        ...(input.catalogListed !== undefined ? { catalogListed: input.catalogListed } : {}),
        ...(input.posterDataUrl ? { posterDataUrl: input.posterDataUrl } : {}),
      });
    });
  }

  if (input.action === 'updatePublished') {
    demand(selfPublishOpen(), 'not_open');
    const storage = deps.storage;
    demand(storage, 'unavailable');
    demand(isRoyalty(input.royalty), 'invalid');
    demand(Buffer.byteLength(JSON.stringify(input.recipe ?? null), 'utf8') <= MAX_RECIPE_BYTES, 'too_large');
    const example = input.example ? canonicalPost(input.example)?.url ?? null : null;
    demand(!input.example || example, 'bad_example');
    const postProcessSpec = validatePostProcessInput(input.postProcessSpec);
    const look = toTemplateAudience(input.look);

    return deps.sql.transaction(async (tx) => {
      demand(await creatorFormatStudioSchemaReady(tx), 'unavailable');
      await lockUser(tx, userId);
      const row = await ownFormat(tx, userId, input.id, true);
      demand(row.status === 'accepted' && row.template_id, 'conflict');
      const templateId = row.template_id!;

      const { recipe } = await checkedRecipe(tx, row.id, input.recipe);
      const isCompany = await companyCreator(tx, userId);
      const effectiveRoyalty = isCompany ? 0 : input.royalty;
      const primary = primaryStep(recipe);
      const runtimeSeconds = recipeRuntimeSeconds(recipe);
      const priceKrw = quoteRecipeBase(recipe, effectiveRoyalty).proposedKrw;
      const price1080Krw = price1080KrwFor(recipe, priceKrw);

      const { rows: exampleFiles } = await tx.query<{ storage_key: string; mime: string; kind: 'image' | 'video'; sha256: string }>(
        "select storage_key, mime, kind, sha256 from platform_format_assets where format_id=$1 and role='example' order by created_at desc limit 1",
        [row.id],
      );
      const exampleFile = exampleFiles[0];
      demand(exampleFile, 'example_file_required');
      if (!imageTestRecipe(recipe).ok) {
        demand(exampleFile.kind === 'video', 'example_film_required');
      }

      const { rows: promptRows } = await tx.query<{
        id: string;
        slug: string;
        title: string;
        title_ko: string | null;
        prompt_text: string;
        medium: string;
        engine: string | null;
        aspect_default: string | null;
        runtime_seconds: number | null;
        media: unknown;
        recipe: unknown;
      }>(
        `select id, slug, title, title_ko, prompt_text, medium, engine, aspect_default, runtime_seconds, media,
                to_jsonb(p.*)->'recipe' as recipe
           from prompt_items p where p.id=$1 for update`,
        [templateId],
      );
      const existingPrompt = promptRows[0];
      demand(existingPrompt, 'not_found');

      const { rows: activeOrders } = await tx.query<{ n: number }>(
        `select count(*)::int as n from render_jobs j
          where j.template_id = $1
            and j.status in ('held', 'queued', 'running')
            and not exists (select 1 from render_job_recipes r where r.render_id = j.id)`,
        [templateId],
      );
      demand((activeOrders[0]?.n ?? 0) === 0, 'conflict');

      const existingMedia = existingPrompt.media as { video?: { sha256?: string }; poster?: { sha256?: string } } | null;
      const existingSha = exampleFile.kind === 'video' ? existingMedia?.video?.sha256 : existingMedia?.poster?.sha256;
      const nextMedia =
        existingSha && existingSha === exampleFile.sha256 && !input.posterDataUrl
          ? existingPrompt.media
          : (await publishExampleAsset(deps.store, storage, templateId, exampleFile, input.posterDataUrl)).media;

      demand(existingPrompt.recipe !== null && existingPrompt.recipe !== undefined, 'conflict');
      const oldRecipe = existingPrompt.recipe;
      const nextPromptText = legacyPromptText(recipe);
      const recipeChanged = canonicalJson(oldRecipe) !== canonicalJson(recipe);
      const beforeSha256 = recipeSha256(oldRecipe);
      const afterSha256 = recipeSha256(recipe);
      const auditId = randomUUID();

      await tx.query(
        'insert into platform_audit (id, actor_id, entity_id, action, reason, details) values ($1, $2, $3, $4, $5, $6::jsonb)',
        [
          auditId,
          userId,
          templateId,
          MAKER_UPDATE_PUBLISHED_ACTION,
          'Creator updated published format',
          JSON.stringify({
            formatId: row.id,
            slug: existingPrompt.slug,
            recipeChanged,
            beforeSha256,
            afterSha256,
            look,
          }),
        ],
      );

      if (recipeChanged) {
        await tx.query(
          `insert into platform_format_revisions (id, format_id, template_id, actor_id, audit_id, reason, before, after, before_sha256, after_sha256, prompt_text_before, prompt_text_after)
           values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10, $11, $12)`,
          [
            randomUUID(),
            row.id,
            templateId,
            userId,
            auditId,
            'Creator updated published format',
            JSON.stringify(oldRecipe),
            JSON.stringify(recipe),
            beforeSha256,
            afterSha256,
            existingPrompt.prompt_text,
            nextPromptText,
          ],
        );
      }

      await tx.query('select set_config($1, $2, true)', [FORMAT_REVISION_SETTING, auditId]);
      try {
        await tx.query(
          `update platform_formats
              set title=$2, title_ko=$3, recipe=$4, recipe_v2=$5::jsonb, example_url=$6,
                  disclosure=$7::jsonb, presentation=$8, royalty_krw=$9, medium=$10,
                  look=$11, post_process_spec=$12::jsonb, updated_at=now()
            where id=$1`,
          [
            row.id,
            input.title,
            input.titleKo || null,
            nextPromptText,
            JSON.stringify(recipe),
            example,
            JSON.stringify(input.disclosure),
            input.presentation,
            effectiveRoyalty,
            primary.kind,
            look,
            postProcessSpec === null ? null : JSON.stringify(postProcessSpec),
          ],
        );
        await tx.query(
          `update prompt_items
              set title=$2, title_ko=$3, prompt_text=$4, models=$5, medium=$6, engine=$7, aspect_default=$8,
                  runtime_seconds=$9, price_krw=$10, price_cents=$11, price_1080_krw=$12, price_1080_cents=$13,
                  media=$14::jsonb, recipe=$15::jsonb, disclosure=$16::jsonb, presentation=$17, updated_at=now()
            where id=$1`,
          [
            templateId,
            input.title,
            input.titleKo || null,
            nextPromptText,
            [primary.engine],
            primary.kind,
            primary.engine,
            primary.params.aspect,
            runtimeSeconds,
            priceKrw,
            centsForKrw(priceKrw),
            price1080Krw,
            price1080Krw > 0 ? centsForKrw(price1080Krw) : 0,
            JSON.stringify(nextMedia),
            JSON.stringify(recipe),
            JSON.stringify(input.disclosure),
            input.presentation,
          ],
        );
        const cast = recipeCast(recipe);
        await setPromptCast(tx, templateId, cast);
        await setPromptLook(tx, templateId, look);
        await savePromptPostProcessSpec(tx, templateId, postProcessSpec);
        if (recipeChanged) {
          const { rows: schemaFlags } = await tx.query<{
            has_version: boolean;
            versions_table: boolean;
          }>(
            `select exists (
               select 1 from information_schema.columns
                where table_schema = 'public'
                  and table_name = 'prompt_items'
                  and column_name = 'version_number'
             ) as has_version,
             (to_regclass('public.prompt_item_versions') is not null) as versions_table`,
          );
          let targetVersion = 1;
          if (schemaFlags[0]?.has_version === true) {
            const { rows: curRows } = await tx.query<{ version_number: number }>(
              `select coalesce(version_number, 1)::int as version_number from prompt_items where id = $1`,
              [templateId],
            );
            const curVer = Math.max(1, Number(curRows[0]?.version_number ?? 1));
            const nextVer = curVer + 1;
            if (schemaFlags[0]?.versions_table === true) {
              await tx.query(
                `insert into prompt_item_versions (
                   prompt_id, version_number, title, title_ko, prompt_text,
                   medium, engine, runtime_seconds, aspect_default,
                   recipe, fixed_references, post_process_spec, spec_hash, change_note, created_by
                 )
                 values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, '[]'::jsonb, null, $11, null, $12)
                 on conflict (prompt_id, version_number) do nothing`,
                [
                  templateId,
                  curVer,
                  existingPrompt.title,
                  existingPrompt.title_ko,
                  existingPrompt.prompt_text,
                  existingPrompt.medium === 'image' ? 'image' : 'video',
                  existingPrompt.engine,
                  existingPrompt.runtime_seconds,
                  existingPrompt.aspect_default,
                  JSON.stringify(oldRecipe),
                  beforeSha256,
                  userId,
                ],
              );
              await tx.query(
                `insert into prompt_item_versions (
                   prompt_id, version_number, title, title_ko, prompt_text,
                   medium, engine, runtime_seconds, aspect_default,
                   recipe, fixed_references, post_process_spec, spec_hash, change_note, created_by
                 )
                 values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, '[]'::jsonb, null, $11, $12, $13)
                 on conflict (prompt_id, version_number) do update set
                   title = excluded.title,
                   title_ko = excluded.title_ko,
                   prompt_text = excluded.prompt_text,
                   medium = excluded.medium,
                   engine = excluded.engine,
                   runtime_seconds = excluded.runtime_seconds,
                   aspect_default = excluded.aspect_default,
                   recipe = excluded.recipe,
                   spec_hash = excluded.spec_hash,
                   change_note = excluded.change_note,
                   created_by = excluded.created_by,
                   created_at = now()`,
                [
                  templateId,
                  nextVer,
                  input.title,
                  input.titleKo || null,
                  nextPromptText,
                  primary.kind,
                  primary.engine,
                  runtimeSeconds,
                  primary.params.aspect,
                  JSON.stringify(recipe),
                  afterSha256,
                  'Creator updated published format',
                  userId,
                ],
              );
            }
            await tx.query(
              `update prompt_items set version_number = $2 where id = $1`,
              [templateId, nextVer],
            );
            targetVersion = nextVer;
          }
          if (cast === 'solo' || cast === 'couple') {
            await markPromptQcPending(tx, templateId);
          } else {
            await markPromptQcNeedsHuman(tx, templateId, targetVersion);
          }
        }
        if (runtimeSeconds !== null) {
          try {
            const { rows: kfRows } = await tx.query<{ keyframes: unknown }>(
              "select coalesce(to_jsonb(f.*)->'keyframes', 'null'::jsonb) as keyframes from platform_formats f where f.id=$1",
              [row.id],
            );
            const keyframes = parseVideoKeyframes(kfRows[0]?.keyframes ?? null) ?? defaultTimelineKeyframes(runtimeSeconds);
            await tx.query('update prompt_items set keyframes=$2::jsonb where id=$1', [templateId, JSON.stringify(keyframes)]);
          } catch {
            /* Pre-0088 schemas lack keyframes column. */
          }
        } else {
          await tx.query('update prompt_items set keyframes=null where id=$1', [templateId]).catch(() => undefined);
        }
      } finally {
        await tx.query('select set_config($1, $2, true)', [FORMAT_REVISION_SETTING, '']);
      }

      return { id: row.id, templateId, slug: existingPrompt.slug, priceKrw, recipeChanged };
    });
  }

  // test: the maker's own saved photo through the real pipeline, at most three times a format.
  // Pet templates use the maker's saved pet (`petId` or default `identity_pets`) or the built-in
  // `SAMPLE_TEST_PET` profile so makers can test pet recipes without hitting `cast_test_unavailable`.
  return deps.sql.transaction(async (tx) => {
    await lockUser(tx, userId);
    const row = await ownFormat(tx, userId, input.id, true);
    demand(row.status === 'draft' || row.status === 'submitted', 'conflict');
    const { recipe } = await checkedRecipe(tx, row.id, row.recipe_v2);
    const cast = recipeCast(recipe);
    demand(cast === 'solo' || cast === 'pet', 'cast_test_unavailable');
    const test = imageTestRecipe(recipe);
    demand(test.ok, 'video_test_unavailable');
    const used = await tx.query<{ n: number }>(
      'update platform_formats set test_renders_used=test_renders_used+1 where id=$1 and test_renders_used<$2 returning test_renders_used n',
      [row.id, MAKER_TEST_RENDERS],
    );
    demand(used.rows.length, 'test_limit');

    let petPhoto: { bytes: Uint8Array; mime: string } | null = null;
    let petProfile: { id?: string | null; name: string; gender: PetGender } | null = null;
    if (cast === 'pet') {
      const requestedPetId = input.petId ?? ((await petSchemaReady(tx)) ? (await currentPet(tx, userId))?.id : undefined);
      if (requestedPetId) {
        const savedPet = await readSavedPet(tx, deps.store, userId, requestedPetId);
        if (savedPet.ok) {
          petPhoto = savedPet.photo;
          petProfile = savedPet.pet;
        }
      }
      if (!petPhoto) {
        petPhoto = { bytes: await sampleTestPetPngBytes(), mime: SAMPLE_TEST_PET.mime };
        petProfile = {
          id: null,
          name: viewer.locale === 'en' ? SAMPLE_TEST_PET.nameEn : SAMPLE_TEST_PET.name,
          gender: SAMPLE_TEST_PET.gender,
        };
      }
    }

    const needsSelfie = Boolean(test.recipe.slots.selfie);
    let primaryPhoto: { bytes: Uint8Array; mime: string };
    let usedSelfieId: string | undefined;
    if (needsSelfie) {
      const selfieId = input.selfieId ?? (await currentSelfie(tx, userId))?.id;
      demand(selfieId, 'selfie_required');
      const photo = await savedSelfiePhoto(tx, deps.store, userId, selfieId);
      demand(photo, 'selfie_required');
      primaryPhoto = photo;
      usedSelfieId = selfieId;
    } else {
      demand(petPhoto, 'selfie_required');
      primaryPhoto = petPhoto;
    }

    const created = await createRecipeSandboxRender(
      { sql: tx, store: deps.store },
      {
        userId,
        locale: viewer.locale ?? null,
        formatId: row.id,
        purpose: 'maker_test',
        recipe: test.recipe,
        photo: primaryPhoto,
        ...(usedSelfieId ? { selfieId: usedSelfieId } : {}),
        ...(needsSelfie && petPhoto ? { extraSlots: { pet: petPhoto } } : {}),
        ...(petProfile ? { petProfile } : {}),
      },
    );
    demand(created.ok, 'selfie_required');
    return { id: row.id, renderId: created.id, skipped: test.skipped };
  });
}

export async function uploadMakerFile(
  deps: { sql: SqlRunner; store: RenderStore },
  viewer: Viewer,
  input: { formatId: string; role: MakerAssetRole; bytes: Uint8Array; containsPerson?: boolean; draftMeta?: UploadDraftMeta },
  access: MakerAccess,
): Promise<MakerAsset> {
  demand(z.uuid().safeParse(input.formatId).success, 'not_found');
  const userId = await makerGate(deps.sql, viewer, access);
  return deps.sql.transaction(async (tx) => {
    const row = await ensureWritableFormatForUpload(tx, userId, input.formatId, input.draftMeta);
    const stored = await storeMakerFile(tx, deps.store, {
      formatId: row.id,
      userId,
      role: input.role,
      bytes: input.bytes,
      containsPerson: input.containsPerson,
    });
    demand(stored.ok, stored.ok ? 'invalid' : stored.code);
    return stored.asset;
  });
}

export type PresignMakerFormatUploadResult =
  | { mode: 'presigned'; uploadId: string; uploadUrl: string; mime: MakerFileMime; expiresInSeconds: number }
  | { mode: 'direct'; mime: MakerFileMime };

/** Mints a short-lived R2 PUT URL for image/video format assets using `maker_work_uploads` orphan-sweep leases. */
export async function presignMakerFormatUpload(
  deps: { sql: SqlRunner; store: RenderStore },
  viewer: Viewer,
  input: { formatId: string; role: MakerAssetRole; mime: unknown; bytes: unknown; draftMeta?: UploadDraftMeta },
  access: MakerAccess,
): Promise<PresignMakerFormatUploadResult> {
  demand(z.uuid().safeParse(input.formatId).success, 'not_found');
  const userId = await makerGate(deps.sql, viewer, access);
  demand(typeof input.mime === 'string' && FORMAT_ALLOWED_MIMES.has(input.mime as MakerFileMime), 'bad_file');
  const mime = input.mime as MakerFileMime;
  demand(!(input.role === 'example' && mime.startsWith('audio/')), 'bad_file');
  const size = typeof input.bytes === 'number' ? Math.floor(input.bytes) : NaN;
  const maxBytes = mime.startsWith('image/') ? MAKER_FILE_MAX_BYTES : MAKER_AV_FILE_MAX_BYTES;
  demand(Number.isFinite(size) && size > 0, 'bad_file');
  demand(size <= maxBytes, 'too_large');

  if (!deps.store.signedUploadUrl || !PRESIGNABLE_MIMES.has(mime) || !(await makerWorkUploadsReady(deps.sql))) {
    return { mode: 'direct', mime };
  }

  const uploadId = `upl_${randomBytes(16).toString('hex')}`;
  const key = `${userId}/${uploadId}.${extensionFor(mime)}`;
  demand(UPLOAD_STORAGE_KEY.test(key), 'invalid');

  try {
    await deps.sql.transaction(async (tx) => {
      const row = await ensureWritableFormatForUpload(tx, userId, input.formatId, input.draftMeta);
      const [totalsRes, leaseStatsRes] = await Promise.all([
        tx.query<{ n: number; total: string }>(
          `select count(*) filter (where role='reference')::int n, coalesce(sum(bytes),0)::text total
             from platform_format_assets where format_id=$1`,
          [row.id],
        ),
        tx.query<{ hourly: number; active: number; active_bytes: string }>(
          `select count(*) filter (where created_at > now() - interval '1 hour')::int as hourly,
                  count(*) filter (where completed_at is null and swept_at is null and expires_at > now())::int as active,
                  coalesce(sum(bytes) filter (where completed_at is null and swept_at is null and expires_at > now()), 0)::text as active_bytes
             from maker_work_uploads
            where user_id = $1`,
          [userId],
        ),
      ]);
      const totals = totalsRes.rows[0]!;
      const leases = leaseStatsRes.rows[0]!;
      demand(
        leases.hourly < PRESIGN_HOURLY_LIMIT &&
          leases.active < PRESIGN_PENDING_MAX &&
          (input.role !== 'reference' || totals.n < MAKER_REFERENCE_FILES) &&
          Number(totals.total) + size <= MAKER_FORMAT_MAX_BYTES,
        'limit_reached',
      );
      await tx.query(
        `insert into maker_work_uploads (upload_id, user_id, storage_key, mime, bytes, expires_at)
         values ($1, $2, $3, $4, $5, now() + ($6::text || ' seconds')::interval)`,
        [uploadId, userId, key, mime, size, String(UPLOAD_TTL_SECONDS)],
      );
    });
  } catch (err) {
    if ((err as { code?: string } | null)?.code === '23514') {
      return { mode: 'direct', mime };
    }
    throw err;
  }

  let uploadUrl: string | null = null;
  try {
    uploadUrl = await deps.store.signedUploadUrl(key, mime, size, MAKER_PRESIGN_TTL_SECONDS);
  } catch (err) {
    await deps.sql.query('delete from maker_work_uploads where upload_id = $1', [uploadId]).catch(() => undefined);
    throw err;
  }
  if (!uploadUrl) {
    await deps.sql.query('delete from maker_work_uploads where upload_id = $1', [uploadId]).catch(() => undefined);
    return { mode: 'direct', mime };
  }
  return { mode: 'presigned', uploadId, uploadUrl, mime, expiresInSeconds: MAKER_PRESIGN_TTL_SECONDS };
}

/** Finalizes a presigned browser upload: validates lease, magic bytes, image sanitization, and writes `platform_format_assets`. */
export async function completeMakerFormatUpload(
  deps: { sql: SqlRunner; store: RenderStore },
  viewer: Viewer,
  input: { formatId: string; uploadId: unknown; role: MakerAssetRole; mime: unknown; containsPerson?: boolean },
  access: MakerAccess,
): Promise<MakerAsset> {
  demand(z.uuid().safeParse(input.formatId).success, 'not_found');
  const userId = await makerGate(deps.sql, viewer, access);
  demand(await makerWorkUploadsReady(deps.sql), 'unavailable');
  demand(typeof input.uploadId === 'string' && UPLOAD_ID.test(input.uploadId), 'invalid');
  demand(typeof input.mime === 'string' && PRESIGNABLE_MIMES.has(input.mime as MakerFileMime), 'bad_file');

  const uploadId = input.uploadId;
  const declaredMime = input.mime as MakerFileMime;
  demand(!(input.role === 'example' && declaredMime.startsWith('audio/')), 'bad_file');
  const lease = (
    await deps.sql.query<{
      storage_key: string;
      mime: string;
      bytes: number;
      expired: boolean;
      done: boolean;
    }>(
      `select storage_key,
              mime,
              bytes,
              (expires_at <= now() or swept_at is not null) as expired,
              (completed_at is not null) as done
         from maker_work_uploads
        where upload_id = $1 and user_id = $2`,
      [uploadId, userId],
    )
  ).rows[0];
  demand(lease && !lease.expired && !lease.done, 'not_found');
  demand(UPLOAD_STORAGE_KEY.test(lease.storage_key), 'invalid');
  if (lease.mime !== declaredMime) {
    await deps.store.delete?.(lease.storage_key).catch(() => undefined);
    throw new PlatformError('bad_file');
  }

  const rawKey = lease.storage_key;
  const maxBytes = declaredMime.startsWith('image/') ? MAKER_FILE_MAX_BYTES : MAKER_AV_FILE_MAX_BYTES;
  try {
    const info = deps.store.head ? await deps.store.head(rawKey) : null;
    if (!info && deps.store.head) throw new PlatformError('not_found');
    if (info && (info.bytes <= 0 || info.bytes > maxBytes || info.bytes !== lease.bytes)) {
      throw new PlatformError(info.bytes > maxBytes ? 'too_large' : 'bad_file');
    }
    if (deps.store.readRange) {
      const header = await deps.store.readRange(rawKey, 0, 63).catch(() => new Uint8Array(0));
      const headerMime = sniffMakerFile(header);
      if (!headerMime || !PRESIGNABLE_MIMES.has(headerMime) || headerMime.split('/')[0] !== declaredMime.split('/')[0]) {
        throw new PlatformError('bad_file');
      }
    }
    const bytes = await deps.store.read(rawKey).catch(() => {
      throw new PlatformError('not_found');
    });
    demand(bytes.byteLength === lease.bytes, 'bad_file');

    return await deps.sql.transaction(async (tx) => {
      const row = await ensureWritableFormatForUpload(tx, userId, input.formatId);
      const claimed = await tx.query(
        `update maker_work_uploads
            set completed_at = now()
          where upload_id = $1
            and user_id = $2
            and completed_at is null
            and swept_at is null
            and expires_at > now()
          returning upload_id`,
        [uploadId, userId],
      );
      demand(claimed.rows.length > 0, 'not_found');
      const stored = await storeMakerFile(tx, deps.store, {
        formatId: row.id,
        userId,
        role: input.role,
        bytes,
        containsPerson: input.containsPerson,
      });
      demand(stored.ok, stored.ok ? 'invalid' : stored.code);
      return stored.asset;
    });
  } finally {
    if (UPLOAD_STORAGE_KEY.test(rawKey)) {
      await deps.store.delete?.(rawKey).catch(() => undefined);
    }
  }
}

export interface MakerTestRender { id: string; status: string; errorCode: string | null; outputs: number; createdAt: string }
export interface MakerDraft {
  id: string;
  status: 'draft' | 'submitted' | 'accepted' | 'rejected';
  title: string;
  titleKo: string | null;
  look: TemplateAudience;
  recipe: unknown;
  exampleUrl: string | null;
  disclosure: Disclosure;
  presentation: Presentation;
  royaltyKrw: number;
  testRendersUsed: number;
  files: MakerAsset[];
  tests: MakerTestRender[];
  revisionOf: string | null;
  keyframes?: VideoKeyframe[] | null;
  postProcessSpec?: PostProcessSpec | null;
  templateSlug?: string | null;
}

/** The editor's state for one of the viewer's own formats — the recipe goes back to its own author only. */
export async function loadMakerDraft(sql: SqlRunner, viewer: Viewer, id: string, access: MakerAccess): Promise<MakerDraft | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const userId = await makerGate(sql, viewer, access);
  try {
    const [row, isCompany] = await Promise.all([ownFormat(sql, userId, id), companyCreator(sql, userId)]);
    let keyframes: VideoKeyframe[] | null = null;
    try {
      const { rows: kfRows } = await sql.query<{ keyframes: unknown }>(
        "select coalesce(to_jsonb(f.*)->'keyframes', 'null'::jsonb) as keyframes from platform_formats f where f.id=$1 and f.user_id=$2",
        [id, userId],
      );
      keyframes = parseVideoKeyframes(kfRows[0]?.keyframes ?? null);
    } catch {
      keyframes = null;
    }
    let templateSlug: string | null = null;
    if (row.template_id) {
      const { rows: slugRows } = await sql.query<{ slug: string }>(
        'select slug from prompt_items where id=$1',
        [row.template_id],
      );
      templateSlug = slugRows[0]?.slug ?? null;
    }
    const tests = await sql.query<{ id: string; status: string; error_code: string | null; outputs: number; created_at: unknown }>(
      `select j.id,j.status,j.error_code,(select count(*)::int from render_job_outputs o where o.render_id=j.id) outputs,j.created_at
         from render_job_recipes r join render_jobs j on j.id=r.render_id
        where r.format_id=$1 and r.purpose='maker_test' and j.user_id=$2
        order by j.created_at desc limit 10`,
      [id, userId],
    );
    return {
      id: row.id,
      status: row.status as MakerDraft['status'],
      title: row.title,
      titleKo: row.title_ko,
      look: toTemplateAudience(row.look),
      recipe: row.recipe_v2,
      exampleUrl: row.example_url,
      disclosure: parseDisclosure(row.disclosure),
      presentation: parsePresentation(row.presentation),
      royaltyKrw: isCompany ? 0 : (row.royalty_krw ?? ROYALTY_DEFAULT_KRW),
      testRendersUsed: row.test_renders_used,
      files: await listMakerFiles(sql, id),
      revisionOf: row.revision_of,
      keyframes,
      postProcessSpec: parseStoredMakerPostProcessSpec(row.post_process_spec),
      templateSlug,
      tests: tests.rows.map((t) => ({
        id: t.id,
        status: t.status,
        errorCode: t.error_code,
        outputs: t.outputs,
        createdAt: t.created_at instanceof Date ? t.created_at.toISOString() : String(t.created_at),
      })),
    };
  } catch (error) {
    if (error instanceof PlatformError && error.code === 'not_found') return null;
    throw error;
  }
}

/** For the editor's price line: the floor and the proposal, never a price the maker sets. */
export function previewQuote(recipeRaw: unknown, royalty: number): ReturnType<typeof quoteRecipeBase> | null {
  const checked = parseRecipe(recipeRaw);
  if (!checked.ok || !isRoyalty(royalty)) return null;
  try {
    return quoteRecipeBase(checked.recipe, royalty);
  } catch (error) {
    if (error instanceof RecipePricingError) return null;
    throw error;
  }
}
