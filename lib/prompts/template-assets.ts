import { oncePerDatabase } from '@/lib/db/schema-ready';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { studioReferencesSchemaReady } from '@/lib/renders/studio-references';
import { parseDisclosure, recipeSchemaReady } from '@/lib/recipes/repo';
import { ASSET_HANDLE, parseRecipe, type Recipe } from '@/lib/recipes/schema';

export type TemplateAssetCategory = 'outfit' | 'dress' | 'scene' | 'character' | 'prop' | 'style' | 'asset';

export interface PublicTemplateAsset {
  id: string;
  key: string;
  category: TemplateAssetCategory;
  src: string;
}

export const MAX_PUBLIC_TEMPLATE_ASSETS = 4;

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const CATEGORY_ORDER: Record<TemplateAssetCategory, number> = {
  dress: 0,
  outfit: 0,
  character: 1,
  prop: 2,
  scene: 3,
  style: 4,
  asset: 5,
};

export function templateAssetPreviewHref(id: string): string {
  return `/template-media/${id}.webp`;
}

function matchCategory(token: string): TemplateAssetCategory | null {
  if (!token) return null;
  if (/\bdress\b|dress/.test(token)) return 'dress';
  if (/outfit|wardrobe|look|costume|clothing/.test(token)) return 'outfit';
  if (/room|scene|background|\bbg\b|location|\bset\b|stage/.test(token)) return 'scene';
  if (/rabbit|character|mascot|doll|plush|companion|subject/.test(token)) return 'character';
  if (/prop|product|item|object|accessory/.test(token)) return 'prop';
  if (/style|lighting/.test(token)) return 'style';
  return null;
}

export function classifyTemplateAssetCategory(slotKey: string, role?: string | null): TemplateAssetCategory {
  return matchCategory(slotKey.toLowerCase()) ?? matchCategory((role ?? '').toLowerCase()) ?? 'asset';
}

const tableProbes = new Map<string, ReturnType<typeof oncePerDatabase>>();

/** Kept once it is yes, per database and table (lib/db/schema-ready.ts). */
async function tableExists(sql: SqlRunner, name: string): Promise<boolean> {
  let probe = tableProbes.get(name);
  if (!probe) {
    probe = oncePerDatabase(async (runner) => {
      const { rows } = await runner.query<{ t: string | null }>('select to_regclass($1)::text as t', [`public.${name}`]);
      return Boolean(rows[0]?.t);
    });
    tableProbes.set(name, probe);
  }
  return probe(sql);
}

/**
 * Non-person image assets inserted into a template (outfit, dress, character/prop, scene), returned
 * only as metadata (`id`, `key`, `category`, thumbnail path `/template-media/{id}.webp`) for the
 * template page showcase strip. Video/audio guides and person photos are never returned.
 */
export async function loadPublicTemplateAssets(sql: SqlRunner, templateId: string): Promise<PublicTemplateAsset[]> {
  const { rows } = await sql.query<{
    id: string;
    source: string;
    recipe: unknown;
    disclosure: unknown;
  }>(
    `select p.id, p.source, to_jsonb(p.*)->'recipe' as recipe, to_jsonb(p.*)->'disclosure' as disclosure
       from prompt_items p
      where p.id = $1 and p.status = 'published' and p.audience = 'public'
      limit 1`,
    [templateId],
  );
  const row = rows[0];
  if (!row) return [];

  const [hasRecipes, hasStudioRefs, hasFormats, hasCreators] = await Promise.all([
    recipeSchemaReady(sql),
    studioReferencesSchemaReady(sql),
    tableExists(sql, 'platform_formats'),
    tableExists(sql, 'platform_creators'),
  ]);

  let acceptedFormat: { id: string; payout: string | null } | null = null;
  if (hasFormats) {
    const formatQuery = hasCreators
      ? `select f.id, to_jsonb(c.*)->>'payout' as payout
           from platform_formats f
           left join platform_creators c on c.user_id = f.user_id
          where f.template_id = $1 and f.status = 'accepted'
          limit 1`
      : `select f.id, null::text as payout
           from platform_formats f
          where f.template_id = $1 and f.status = 'accepted'
          limit 1`;
    const formatRes = await sql.query<{ id: string; payout: string | null }>(formatQuery, [row.id]);
    acceptedFormat = formatRes.rows[0] ?? null;
  }

  const isCompanyOrStudio = acceptedFormat === null ? row.source === 'yagi' : acceptedFormat.payout === 'company';
  const canPreviewMakerAssets = isCompanyOrStudio || parseDisclosure(row.disclosure).assets === true;

  const collected: PublicTemplateAsset[] = [];
  const seen = new Set<string>();

  if (row.recipe !== null && row.recipe !== undefined && canPreviewMakerAssets) {
    const parsed = parseRecipe(row.recipe, { studio: acceptedFormat === null });
    if (parsed.ok) {
      const slotEntries = Object.entries(parsed.recipe.slots).filter(
        (entry): entry is [string, Extract<Recipe['slots'][string], { source: 'creator' }>] =>
          entry[1].source === 'creator' && entry[1].kind === 'image',
      );
      const candidateHandles = slotEntries.map(([, slot]) => slot.asset);
      const validHandles = new Set<string>();

      if (candidateHandles.length > 0 && hasRecipes && (await tableExists(sql, 'platform_format_assets'))) {
        const formatAssets = await sql.query<{ id: string; mime: string }>(
          `select a.id, a.mime
             from platform_format_assets a
            where a.id = any($1::text[])
              and a.role = 'reference'
              and a.kind = 'image'
              and coalesce((to_jsonb(a.*)->>'contains_person')::boolean, false) = false`,
          [candidateHandles],
        );
        for (const asset of formatAssets.rows) {
          if (ALLOWED_IMAGE_MIMES.has(asset.mime)) validHandles.add(asset.id);
        }
      }

      if (candidateHandles.length > 0 && hasStudioRefs && isCompanyOrStudio) {
        const missing = candidateHandles.filter((id) => !validHandles.has(id));
        if (missing.length > 0) {
          const studioAssets = await sql.query<{ id: string; mime: string }>(
            `select a.id, a.mime
               from studio_reference_assets a
              where a.id = any($1::text[])
                and a.kind = 'image'
                and a.contains_person = false
                and a.archived_at is null`,
            [missing],
          );
          for (const asset of studioAssets.rows) {
            if (ALLOWED_IMAGE_MIMES.has(asset.mime)) validHandles.add(asset.id);
          }
        }
      }

      const recipeItems = slotEntries
        .filter(([, slot]) => validHandles.has(slot.asset))
        .map(([slotName, slot]) => ({
          id: slot.asset,
          key: slotName,
          category: classifyTemplateAssetCategory(slotName, slot.role),
          src: templateAssetPreviewHref(slot.asset),
        }))
        .sort((a, b) => CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category]);

      for (const item of recipeItems) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        collected.push(item);
        if (collected.length >= MAX_PUBLIC_TEMPLATE_ASSETS) return collected;
      }
    }
  }

  if (row.source === 'yagi' && isCompanyOrStudio && hasStudioRefs) {
    const refRows = await sql.query<{ id: string; role: string; mime: string; slot_key: string | null }>(
      `select a.id, a.role, a.mime, r.slot_key
         from prompt_item_references r
         join studio_reference_assets a on a.id = r.asset_id
        where r.prompt_id = $1
          and a.kind = 'image'
          and a.contains_person = false
          and a.archived_at is null
          and a.role <> 'logo'
        order by r.position asc`,
      [row.id],
    );
    for (const ref of refRows.rows) {
      if (!ALLOWED_IMAGE_MIMES.has(ref.mime) || seen.has(ref.id)) continue;
      seen.add(ref.id);
      collected.push({
        id: ref.id,
        key: ref.slot_key?.trim() || ref.role,
        category: classifyTemplateAssetCategory(ref.slot_key?.trim() || ref.role, ref.role),
        src: templateAssetPreviewHref(ref.id),
      });
      if (collected.length >= MAX_PUBLIC_TEMPLATE_ASSETS) break;
    }
  }

  return collected;
}

/**
 * Resolves the storage object for a public template asset thumbnail (`/template-media/{ast_...}.webp`).
 * Enforces strict boundaries: only non-person JPEG/PNG/WebP reference images belonging to a published
 * public studio/company template or an asset-disclosed creator template.
 */
export async function resolvePublicTemplateAsset(
  sql: SqlRunner,
  handle: string,
): Promise<{ key: string; mime: string } | null> {
  if (!ASSET_HANDLE.test(handle)) return null;

  const [hasRecipes, hasFormats, hasCreators, hasStudioRefs] = await Promise.all([
    recipeSchemaReady(sql),
    tableExists(sql, 'platform_formats'),
    tableExists(sql, 'platform_creators'),
    studioReferencesSchemaReady(sql),
  ]);

  if (hasRecipes && hasFormats && (await tableExists(sql, 'platform_format_assets'))) {
    const creatorClause = hasCreators
      ? `(to_jsonb(c.*)->>'payout' = 'company' or coalesce((to_jsonb(p.*)->'disclosure'->>'assets')::boolean, false) = true)`
      : `coalesce((to_jsonb(p.*)->'disclosure'->>'assets')::boolean, false) = true`;
    const formatQuery = hasCreators
      ? `select a.storage_key, a.mime
           from platform_format_assets a
           join platform_formats f on f.id = a.format_id and f.status = 'accepted'
           join prompt_items p on p.id = f.template_id and p.status = 'published' and p.audience = 'public'
           left join platform_creators c on c.user_id = f.user_id
          where a.id = $1
            and a.role = 'reference'
            and a.kind = 'image'
            and a.mime in ('image/jpeg', 'image/png', 'image/webp')
            and coalesce((to_jsonb(a.*)->>'contains_person')::boolean, false) = false
            and ${creatorClause}
          limit 1`
      : `select a.storage_key, a.mime
           from platform_format_assets a
           join platform_formats f on f.id = a.format_id and f.status = 'accepted'
           join prompt_items p on p.id = f.template_id and p.status = 'published' and p.audience = 'public'
          where a.id = $1
            and a.role = 'reference'
            and a.kind = 'image'
            and a.mime in ('image/jpeg', 'image/png', 'image/webp')
            and coalesce((to_jsonb(a.*)->>'contains_person')::boolean, false) = false
            and ${creatorClause}
          limit 1`;
    const { rows } = await sql.query<{ storage_key: string; mime: string }>(formatQuery, [handle]);
    const match = rows[0];
    if (match && ALLOWED_IMAGE_MIMES.has(match.mime)) {
      return { key: match.storage_key, mime: match.mime };
    }
  }

  if (hasStudioRefs) {
    const undisclosedExternalExclusion =
      hasFormats && hasCreators
        ? `and not exists (
             select 1 from platform_formats f
             left join platform_creators c on c.user_id = f.user_id
             where f.template_id = p.id
               and f.status = 'accepted'
               and coalesce(to_jsonb(c.*)->>'payout', 'external') <> 'company'
               and coalesce((to_jsonb(p.*)->'disclosure'->>'assets')::boolean, false) = false
           )`
        : '';

    const { rows } = await sql.query<{ storage_key: string; mime: string }>(
      `select a.storage_key, a.mime
         from studio_reference_assets a
        where a.id = $1
          and a.kind = 'image'
          and a.mime in ('image/jpeg', 'image/png', 'image/webp')
          and a.contains_person = false
          and a.archived_at is null
          and (
            exists (
              select 1 from prompt_item_references r
              join prompt_items p on p.id = r.prompt_id
              where r.asset_id = a.id
                and a.role <> 'logo'
                and p.status = 'published'
                and p.audience = 'public'
                and p.source = 'yagi'
                ${undisclosedExternalExclusion}
            )
            or exists (
              select 1 from prompt_items p
              where p.status = 'published'
                and p.audience = 'public'
                and p.source = 'yagi'
                and to_jsonb(p.*)->'recipe' is not null
                and jsonb_typeof(to_jsonb(p.*)->'recipe'->'slots') = 'object'
                ${undisclosedExternalExclusion}
                and exists (
                  select 1 from jsonb_each(to_jsonb(p.*)->'recipe'->'slots') as s(k, v)
                  where v->>'source' = 'creator' and v->>'kind' = 'image' and v->>'asset' = a.id
                )
            )
          )
        limit 1`,
      [handle],
    );
    const match = rows[0];
    if (match && ALLOWED_IMAGE_MIMES.has(match.mime)) {
      return { key: match.storage_key, mime: match.mime };
    }
  }

  return null;
}
