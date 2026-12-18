import { oncePerDatabase } from '@/lib/db/schema-ready';
import type { SqlRunner } from '@/lib/db/sql-runner';
import type { MakerFileMime } from '@/lib/recipes/assets';
import { makerAvatarSrc, makerWorkSrc } from '@/lib/makers/links';
import { avatarVersionOf, makerHandleOf } from '@/lib/makers/profile';
import { makerBlogOpen } from './flag';
import { PUBLIC_POST_SQL_FILTER } from './publish-policy';
import { postsReady } from './repo';
import {
  POST_SLUG_PATTERN,
  estimateReadingMinutes,
  parseInstagramPost,
  parsePostBlocks,
  type ParsedInstagramPost,
  type PostBlock,
  type PostPromptBlock,
} from './schema';

/**
 * Public read projection for maker blog posts (Batch 3).
 *
 * SECURITY BOUNDARY: `toPublicBlock` constructs every block field-by-field without spreading.
 * For `prompt` blocks it keeps ONLY `type`, `title`, and `kind` by default — `meta`, `prompt`,
 * and `note` never enter static HTML or the RSC payload unless the author explicitly opted that
 * card into `public: true`. Signed-in members unlock gated cards via `/api/posts/access`.
 */

export type PublicPostPromptBlock = {
  type: 'prompt';
  title: string;
  kind: 'image' | 'video';
  public?: true;
  meta?: string;
  prompt?: string;
  note?: string;
};

export type PublicPostBlock =
  | { type: 'heading'; text: string }
  | { type: 'text'; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'media'; workId: string; caption?: string }
  | PublicPostPromptBlock
  | { type: 'template'; slug: string }
  | { type: 'studio_preset'; slug: string; title?: string; badge?: string }
  | { type: 'instagram'; url: string };

export interface PublicPostMedia {
  id: string;
  kind: 'image' | 'video';
  src: string;
  width: number | null;
  height: number | null;
}

export interface PublicPostAuthor {
  handle: string;
  displayName: string | null;
  headline: string | null;
  avatar: string | null;
}

export interface PublicPostSummary {
  slug: string;
  title: string;
  summary: string | null;
  publishedAt: string | null;
  updatedAt: string;
  readingMinutes: number;
  cover: PublicPostMedia | null;
}

export interface PublicPost extends PublicPostSummary {
  author: PublicPostAuthor;
  blocks: PublicPostBlock[];
  works: Record<string, PublicPostMedia>;
}

export const FEED_POSTS_MAX = 60;

export interface PublicFeedLinkedAction {
  kind: 'template' | 'preset';
  slug: string;
  label?: string;
}

export interface PublicFeedLinkedPresetMeta {
  slug: string;
  medium: 'image' | 'video';
  aspect: string;
  modelId: string;
  durationSeconds: number | null;
}

export interface PublicFeedLinkedTemplateMeta {
  slug: string;
  medium: 'image' | 'video';
  aspect: string | null;
}

export interface PublicFeedPost extends PublicPostSummary {
  author: PublicPostAuthor;
  linkedAction?: PublicFeedLinkedAction | null;
  primaryMedium?: 'image' | 'video';
  firstVideoMedia?: PublicPostMedia | null;
  bodyMediaThumbs?: string[];
  linkedPresetMeta?: PublicFeedLinkedPresetMeta | null;
  linkedTemplateMeta?: PublicFeedLinkedTemplateMeta | null;
}

export interface TemplateStoryCard {
  handle: string;
  authorName: string | null;
  authorAvatar: string | null;
  slug: string;
  title: string;
  summary: string | null;
  publishedAt: string | null;
  cover: PublicPostMedia | null;
}

export interface SitemapPostEntry {
  handle: string;
  slug: string;
  updatedAt: string;
}

/**
 * Strips member-only prompt details (`meta`, `prompt`, `note`) by building the public object
 * field-by-field. Never spreads stored blocks.
 */
export function toPublicBlock(block: PostBlock): PublicPostBlock {
  switch (block.type) {
    case 'heading':
      return { type: 'heading', text: block.text };
    case 'text':
      return { type: 'text', text: block.text };
    case 'list':
      return { type: 'list', items: [...block.items] };
    case 'media':
      return block.caption
        ? { type: 'media', workId: block.workId, caption: block.caption }
        : { type: 'media', workId: block.workId };
    case 'prompt':
      if (block.public === true) {
        return {
          type: 'prompt',
          title: block.title,
          kind: block.kind,
          public: true,
          ...(block.meta ? { meta: block.meta } : {}),
          prompt: block.prompt,
          ...(block.note ? { note: block.note } : {}),
        };
      }
      return { type: 'prompt', title: block.title, kind: block.kind };
    case 'template':
      return { type: 'template', slug: block.slug };
    case 'studio_preset':
      return {
        type: 'studio_preset',
        slug: block.slug,
        ...(block.title ? { title: block.title } : {}),
        ...(block.badge ? { badge: block.badge } : {}),
      };
    case 'instagram':
      return { type: 'instagram', url: block.url };
  }
}

export function toPublicBlocks(blocks: readonly PostBlock[]): PublicPostBlock[] {
  return blocks.map(toPublicBlock);
}

interface SummaryQueryRow {
  slug: string;
  title: string;
  summary: string | null;
  blocks: unknown;
  published_at: unknown;
  updated_at: unknown;
  cover_id: string | null;
  cover_kind: 'image' | 'video' | null;
  cover_mime: MakerFileMime | null;
  cover_width: number | null;
  cover_height: number | null;
}

function iso(value: unknown): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function nullableIso(value: unknown): string | null {
  return value === null || value === undefined ? null : iso(value);
}

function workFromColumns(row: {
  id: string | null;
  kind: 'image' | 'video' | null;
  mime: MakerFileMime | null;
  width: number | null;
  height: number | null;
}): PublicPostMedia | null {
  if (!row.id || !row.kind || !row.mime) return null;
  return {
    id: row.id,
    kind: row.kind,
    src: makerWorkSrc(row.id, row.mime),
    width: row.width,
    height: row.height,
  };
}

function firstMediaWorkId(blocks: readonly PublicPostBlock[]): string | null {
  for (const block of blocks) {
    if (block.type === 'media' && block.workId) return block.workId;
  }
  return null;
}

async function loadFallbackBlockMediaCovers(
  sql: SqlRunner,
  rows: ReadonlyArray<{ user_id: string; cover_id: string | null; blocks: readonly PublicPostBlock[] }>,
): Promise<Map<string, PublicPostMedia>> {
  const workIds = new Set<string>();
  for (const row of rows) {
    if (row.cover_id) continue;
    const wid = firstMediaWorkId(row.blocks);
    if (wid) workIds.add(wid);
  }
  const byWorkKey = new Map<string, PublicPostMedia>();
  if (workIds.size === 0) return byWorkKey;
  const { rows: workRows } = await sql.query<{
    id: string;
    user_id: string;
    kind: 'image' | 'video';
    mime: MakerFileMime;
    width: number | null;
    height: number | null;
  }>(
    `select id, user_id, kind, mime, width, height
       from maker_works
      where id = any($1::text[])`,
    [[...workIds]],
  );
  for (const work of workRows) {
    const media = workFromColumns(work);
    if (media) byWorkKey.set(`${work.user_id}:${work.id}`, media);
  }
  return byWorkKey;
}

export async function countPublicPostsByHandle(sql: SqlRunner, rawHandle: string): Promise<number> {
  if (!makerBlogOpen()) return 0;
  const handle = makerHandleOf(rawHandle);
  if (!handle || !(await postsReady(sql))) return 0;
  const { rows } = await sql.query<{ n: number }>(
    `select count(*)::int as n
       from creator_posts cp
       join platform_creators pc on pc.user_id = cp.user_id
      where pc.handle = $1 and ${PUBLIC_POST_SQL_FILTER}`,
    [handle],
  );
  return rows[0]?.n ?? 0;
}

export async function listPublicPostsByHandle(sql: SqlRunner, rawHandle: string): Promise<PublicPostSummary[]> {
  if (!makerBlogOpen()) return [];
  const handle = makerHandleOf(rawHandle);
  if (!handle || !(await postsReady(sql))) return [];

  const { rows } = await sql.query<SummaryQueryRow & { user_id: string }>(
    `select cp.user_id, cp.slug, cp.title, cp.summary, cp.blocks, cp.published_at, cp.updated_at,
            mw.id as cover_id, mw.kind as cover_kind, mw.mime as cover_mime,
            mw.width as cover_width, mw.height as cover_height
       from creator_posts cp
       join platform_creators pc on pc.user_id = cp.user_id
       left join maker_works mw on mw.id = cp.cover_work_id and mw.user_id = cp.user_id
      where pc.handle = $1 and ${PUBLIC_POST_SQL_FILTER}
      order by cp.published_at desc nulls last, cp.updated_at desc`,
    [handle],
  );

  const prepared = rows.map((row) => {
    const parsed = parsePostBlocks(row.blocks);
    const publicBlocks = parsed.ok ? toPublicBlocks(parsed.blocks) : [];
    return { row, publicBlocks };
  });
  const fallbackCovers = await loadFallbackBlockMediaCovers(
    sql,
    prepared.map(({ row, publicBlocks }) => ({
      user_id: row.user_id,
      cover_id: row.cover_id,
      blocks: publicBlocks,
    })),
  );

  return prepared.map(({ row, publicBlocks }) => {
    const explicitCover = workFromColumns({
      id: row.cover_id,
      kind: row.cover_kind,
      mime: row.cover_mime,
      width: row.cover_width,
      height: row.cover_height,
    });
    const fallbackWid = firstMediaWorkId(publicBlocks);
    return {
      slug: row.slug,
      title: row.title,
      summary: row.summary,
      publishedAt: nullableIso(row.published_at),
      updatedAt: iso(row.updated_at),
      readingMinutes: estimateReadingMinutes(row.title, row.summary, publicBlocks),
      cover: explicitCover ?? (fallbackWid ? fallbackCovers.get(`${row.user_id}:${fallbackWid}`) ?? null : null),
    };
  });
}

export async function loadPublicPostByHandleAndSlug(
  sql: SqlRunner,
  rawHandle: string,
  rawSlug: string,
): Promise<PublicPost | null> {
  if (!makerBlogOpen()) return null;
  const handle = makerHandleOf(rawHandle);
  const slug = rawSlug.trim().toLowerCase();
  if (!handle || !POST_SLUG_PATTERN.test(slug) || !(await postsReady(sql))) return null;

  const { rows } = await sql.query<
    SummaryQueryRow & {
      user_id: string;
      handle: string;
      display_name: string | null;
      headline: string | null;
      avatar_key: string | null;
    }
  >(
    `select cp.user_id, cp.slug, cp.title, cp.summary, cp.blocks, cp.published_at, cp.updated_at,
            pc.handle, to_jsonb(pc.*)->>'display_name' as display_name,
            to_jsonb(pc.*)->>'headline' as headline,
            to_jsonb(pc.*)->>'avatar_key' as avatar_key,
            mw.id as cover_id, mw.kind as cover_kind, mw.mime as cover_mime,
            mw.width as cover_width, mw.height as cover_height
       from creator_posts cp
       join platform_creators pc on pc.user_id = cp.user_id
       left join maker_works mw on mw.id = cp.cover_work_id and mw.user_id = cp.user_id
      where pc.handle = $1 and cp.slug = $2 and ${PUBLIC_POST_SQL_FILTER}
      limit 1`,
    [handle, slug],
  );
  const row = rows[0];
  if (!row) return null;

  const parsed = parsePostBlocks(row.blocks);
  const publicBlocks = parsed.ok ? toPublicBlocks(parsed.blocks) : [];

  const mediaIds = new Set<string>();
  if (row.cover_id) mediaIds.add(row.cover_id);
  for (const block of publicBlocks) {
    if (block.type === 'media') mediaIds.add(block.workId);
  }

  const works: Record<string, PublicPostMedia> = {};
  if (mediaIds.size > 0) {
    const workRes = await sql.query<{
      id: string;
      kind: 'image' | 'video';
      mime: MakerFileMime;
      width: number | null;
      height: number | null;
    }>(
      `select id, kind, mime, width, height
         from maker_works
        where user_id = $1 and id = any($2::text[])`,
      [row.user_id, [...mediaIds]],
    );
    for (const work of workRes.rows) {
      works[work.id] = {
        id: work.id,
        kind: work.kind,
        src: makerWorkSrc(work.id, work.mime),
        width: work.width,
        height: work.height,
      };
    }
  }

  const avatarVersion = avatarVersionOf(row.avatar_key);
  return {
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    publishedAt: nullableIso(row.published_at),
    updatedAt: iso(row.updated_at),
    readingMinutes: estimateReadingMinutes(row.title, row.summary, publicBlocks),
    cover: workFromColumns({
      id: row.cover_id,
      kind: row.cover_kind,
      mime: row.cover_mime,
      width: row.cover_width,
      height: row.cover_height,
    }),
    author: {
      handle: row.handle,
      displayName: row.display_name ?? null,
      headline: row.headline ?? null,
      avatar: avatarVersion ? makerAvatarSrc(row.handle, avatarVersion) : null,
    },
    blocks: publicBlocks,
    works,
  };
}

/**
 * Signed-in member endpoint loader (`/api/posts/access`): returns full blocks (including prompt
 * `meta`, `prompt`, `note`) ONLY for a currently public published post.
 */
export async function loadMemberPostBlocks(
  sql: SqlRunner,
  rawHandle: string,
  rawSlug: string,
): Promise<{ blocks: PostBlock[]; prompts: PostPromptBlock[] } | null> {
  if (!makerBlogOpen()) return null;
  const handle = makerHandleOf(rawHandle);
  const slug = rawSlug.trim().toLowerCase();
  if (!handle || !POST_SLUG_PATTERN.test(slug) || !(await postsReady(sql))) return null;

  const { rows } = await sql.query<{ blocks: unknown }>(
    `select cp.blocks
       from creator_posts cp
       join platform_creators pc on pc.user_id = cp.user_id
      where pc.handle = $1 and cp.slug = $2 and ${PUBLIC_POST_SQL_FILTER}
      limit 1`,
    [handle, slug],
  );
  const row = rows[0];
  if (!row) return null;

  const parsed = parsePostBlocks(row.blocks);
  if (!parsed.ok) return null;
  return {
    blocks: parsed.blocks,
    prompts: parsed.blocks.filter((block): block is PostPromptBlock => block.type === 'prompt'),
  };
}

/**
 * Stories displayed on a template page ("이 템플릿 이야기").
 * Strict authorship filter: returns ONLY public posts written by the template's own supplier
 * (`prompt_items.author_id` or accepted `platform_formats.user_id`), capped at 3.
 */
export async function listTemplateStories(
  sql: SqlRunner,
  templateId: string,
  limit = 3,
): Promise<TemplateStoryCard[]> {
  if (!makerBlogOpen() || !(await postsReady(sql))) return [];
  const { rows } = await sql.query<{
    handle: string;
    display_name: string | null;
    avatar_key: string | null;
    slug: string;
    title: string;
    summary: string | null;
    published_at: unknown;
    cover_id: string | null;
    cover_kind: 'image' | 'video' | null;
    cover_mime: MakerFileMime | null;
    cover_width: number | null;
    cover_height: number | null;
  }>(
    `select pc.handle,
            to_jsonb(pc.*)->>'display_name' as display_name,
            to_jsonb(pc.*)->>'avatar_key' as avatar_key,
            cp.slug, cp.title, cp.summary, cp.published_at,
            mw.id as cover_id, mw.kind as cover_kind, mw.mime as cover_mime,
            mw.width as cover_width, mw.height as cover_height
       from creator_post_templates cpt
       join creator_posts cp on cp.id = cpt.post_id
       join prompt_items pi on pi.id = cpt.template_id
       join platform_creators pc on pc.user_id = cp.user_id
       left join maker_works mw on mw.id = cp.cover_work_id and mw.user_id = cp.user_id
      where cpt.template_id = $1
        and ${PUBLIC_POST_SQL_FILTER}
        and pi.status = 'published'
        and pi.audience = 'public'
        and (
          pi.author_id = cp.user_id
          or exists (
            select 1 from platform_formats f
             where f.template_id = pi.id and f.user_id = cp.user_id and f.status = 'accepted'
          )
        )
      order by cp.published_at desc nulls last, cp.updated_at desc
      limit $2`,
    [templateId, Math.max(1, Math.min(limit, 3))],
  );

  return rows.map((row) => {
    const avatarVersion = avatarVersionOf(row.avatar_key);
    return {
      handle: row.handle,
      authorName: row.display_name ?? null,
      authorAvatar: avatarVersion ? makerAvatarSrc(row.handle, avatarVersion) : null,
      slug: row.slug,
      title: row.title,
      summary: row.summary,
      publishedAt: nullableIso(row.published_at),
      cover: workFromColumns({
        id: row.cover_id,
        kind: row.cover_kind,
        mime: row.cover_mime,
        width: row.cover_width,
        height: row.cover_height,
      }),
    };
  });
}

export async function listPublicPostsForSitemap(sql: SqlRunner): Promise<SitemapPostEntry[]> {
  if (!makerBlogOpen() || !(await postsReady(sql))) return [];
  const { rows } = await sql.query<{ handle: string; slug: string; updated_at: unknown }>(
    `select pc.handle, cp.slug, cp.updated_at
       from creator_posts cp
       join platform_creators pc on pc.user_id = cp.user_id
      where ${PUBLIC_POST_SQL_FILTER}
      order by cp.published_at desc nulls last, cp.updated_at desc`,
  );
  return rows.map((row) => ({
    handle: row.handle,
    slug: row.slug,
    updatedAt: iso(row.updated_at),
  }));
}

/** Kept once it is yes (lib/db/schema-ready.ts). */
const formatsTableReady = oncePerDatabase(async (sql: SqlRunner): Promise<boolean> => {
  const { rows } = await sql.query<{ exists: boolean }>(
    `select to_regclass('public.platform_formats') is not null as exists`,
  );
  return rows[0]?.exists === true;
});

/**
 * Reads `platform_formats.example_url` for an accepted template and returns the normalized
 * Instagram post/reel metadata if the supplier provided an Instagram link. No new column needed.
 */
export async function loadTemplateOriginalInstagram(
  sql: SqlRunner,
  templateId: string,
): Promise<ParsedInstagramPost | null> {
  if (!makerBlogOpen()) return null;
  if (!(await formatsTableReady(sql))) return null;

  const { rows: formatRows } = await sql.query<{ example_url: string | null }>(
    `select f.example_url
       from platform_formats f
       join prompt_items pi on pi.id = f.template_id
      where f.template_id = $1
        and f.status = 'accepted'
        and pi.status = 'published'
        and pi.audience = 'public'
      limit 1`,
    [templateId],
  );
  const url = formatRows[0]?.example_url;
  return url ? parseInstagramPost(url) : null;
}

/**
 * Finds the newest published creator blog post written by the template's own author (or studio)
 * that embeds `templateSlug`. Prevents third-party posts from hijacking `/t/[slug]` redirects.
 */
export async function findPrimaryBlogPostForTemplate(
  sql: SqlRunner,
  templateSlug: string,
): Promise<{ handle: string; slug: string } | null> {
  if (!makerBlogOpen() || !(await postsReady(sql))) return null;
  const { rows } = await sql.query<{ handle: string; slug: string }>(
    `select pc.handle, cp.slug
       from creator_post_templates cpt
       join prompt_items pi on pi.id = cpt.template_id
       join creator_posts cp on cp.id = cpt.post_id
       join platform_creators pc on pc.user_id = cp.user_id
      where pi.slug = $1
        and pi.status = 'published'
        and pi.audience = 'public'
        and ${PUBLIC_POST_SQL_FILTER}
        and (
          pi.author_id = cp.user_id
          or exists (
            select 1 from platform_formats f
             where f.template_id = pi.id and f.user_id = cp.user_id and f.status = 'accepted'
          )
          or (pi.author_id is null and pi.source = 'yagi' and to_jsonb(pc.*)->>'payout' = 'company')
        )
      order by cp.published_at desc nulls last, cp.updated_at desc
      limit 1`,
    [templateSlug],
  );
  return rows[0] ?? null;
}

const VIDEO_FEED_TITLE_CUE_RE =
  /\b(?:happywan|seedance|kling|veo|sora|wan\s*2(?:\.\d)?|1080p|720p|480p|i2v|t2v|v2v)\b|(?:영상\s*제작|모션\s*리믹스|릴스\s*제작|비디오\s*제작)/i;

export async function listPublicBlogFeed(sql: SqlRunner, limit = FEED_POSTS_MAX): Promise<PublicFeedPost[]> {
  if (!makerBlogOpen() || !(await postsReady(sql))) return [];
  const safeLimit = Math.max(1, Math.min(limit, FEED_POSTS_MAX));

  const { rows } = await sql.query<
    SummaryQueryRow & {
      user_id: string;
      handle: string;
      display_name: string | null;
      headline: string | null;
      avatar_key: string | null;
    }
  >(
    `select cp.user_id, cp.slug, cp.title, cp.summary, cp.blocks, cp.published_at, cp.updated_at,
            pc.handle, to_jsonb(pc.*)->>'display_name' as display_name,
            to_jsonb(pc.*)->>'headline' as headline,
            to_jsonb(pc.*)->>'avatar_key' as avatar_key,
            mw.id as cover_id, mw.kind as cover_kind, mw.mime as cover_mime,
            mw.width as cover_width, mw.height as cover_height
       from creator_posts cp
       join platform_creators pc on pc.user_id = cp.user_id
       left join maker_works mw on mw.id = cp.cover_work_id and mw.user_id = cp.user_id
      where ${PUBLIC_POST_SQL_FILTER}
      order by cp.published_at desc nulls last, cp.updated_at desc
      limit $1`,
    [safeLimit],
  );

  const prepared = rows.map((row) => {
    const parsed = parsePostBlocks(row.blocks);
    const publicBlocks = parsed.ok ? toPublicBlocks(parsed.blocks) : [];
    const mediaWorkIds: string[] = [];
    let presetSlug: string | null = null;
    let templateSlug: string | null = null;
    let linkedAction: PublicFeedLinkedAction | null = null;

    for (const block of publicBlocks) {
      if (block.type === 'media' && block.workId && mediaWorkIds.length < 8) {
        mediaWorkIds.push(block.workId);
      } else if (block.type === 'studio_preset' && !presetSlug) {
        presetSlug = block.slug.trim().toLowerCase();
        linkedAction = { kind: 'preset', slug: presetSlug, ...(block.title ? { label: block.title } : {}) };
      } else if (block.type === 'template' && !templateSlug) {
        templateSlug = block.slug.trim().toLowerCase();
        if (!linkedAction) {
          linkedAction = { kind: 'template', slug: templateSlug };
        }
      }
    }

    return { row, publicBlocks, mediaWorkIds, presetSlug, templateSlug, linkedAction };
  });

  const allMediaIds = new Set<string>();
  const allPresetSlugs = new Set<string>();
  const allTemplateSlugs = new Set<string>();
  for (const entry of prepared) {
    for (const wid of entry.mediaWorkIds) allMediaIds.add(wid);
    if (entry.presetSlug) allPresetSlugs.add(entry.presetSlug);
    if (entry.templateSlug) allTemplateSlugs.add(entry.templateSlug);
  }

  const [worksByKey, presetMetaBySlug, templateMetaBySlug] = await Promise.all([
    allMediaIds.size > 0
      ? sql
          .query<{
            id: string;
            user_id: string;
            kind: 'image' | 'video';
            mime: MakerFileMime;
            width: number | null;
            height: number | null;
          }>(
            `select id, user_id, kind, mime, width, height
               from maker_works
              where id = any($1::text[])`,
            [[...allMediaIds]],
          )
          .then((res) => {
            const map = new Map<string, PublicPostMedia>();
            for (const work of res.rows) {
              const media = workFromColumns(work);
              if (media) map.set(`${work.user_id}:${work.id}`, media);
            }
            return map;
          })
          .catch(() => new Map<string, PublicPostMedia>())
      : Promise.resolve(new Map<string, PublicPostMedia>()),
    allPresetSlugs.size > 0
      ? sql
          .query<{ ready: boolean }>(
            "select to_regclass('public.freestyle_studio_presets') is not null as ready",
          )
          .then(async (reg) => {
            const map = new Map<string, PublicFeedLinkedPresetMeta>();
            if (reg.rows[0]?.ready !== true) return map;
            const res = await sql.query<{
              slug: string;
              medium: 'image' | 'video';
              aspect: string;
              model_id: string;
              duration_seconds: number | null;
            }>(
              `select slug, medium, aspect, model_id, duration_seconds
                 from freestyle_studio_presets
                where slug = any($1::text[])
                  and status = 'published'
                  and rights_agreed_at is not null`,
              [[...allPresetSlugs]],
            );
            for (const p of res.rows) {
              map.set(p.slug.toLowerCase(), {
                slug: p.slug,
                medium: p.medium === 'video' ? 'video' : 'image',
                aspect: p.aspect,
                modelId: p.model_id,
                durationSeconds: p.duration_seconds,
              });
            }
            return map;
          })
          .catch(() => new Map<string, PublicFeedLinkedPresetMeta>())
      : Promise.resolve(new Map<string, PublicFeedLinkedPresetMeta>()),
    allTemplateSlugs.size > 0
      ? sql
          .query<{
            slug: string;
            medium: string | null;
            aspect: string | null;
          }>(
            `select slug,
                    coalesce(to_jsonb(pi.*)->>'medium', 'image') as medium,
                    to_jsonb(pi.*)->>'aspect_ratio' as aspect
               from prompt_items pi
              where slug = any($1::text[])
                and status = 'published'
                and audience = 'public'`,
            [[...allTemplateSlugs]],
          )
          .then((res) => {
            const map = new Map<string, PublicFeedLinkedTemplateMeta>();
            for (const t of res.rows) {
              map.set(t.slug.toLowerCase(), {
                slug: t.slug,
                medium: t.medium === 'video' ? 'video' : 'image',
                aspect: t.aspect ?? null,
              });
            }
            return map;
          })
          .catch(() => new Map<string, PublicFeedLinkedTemplateMeta>())
      : Promise.resolve(new Map<string, PublicFeedLinkedTemplateMeta>()),
  ]);

  return prepared.map(({ row, publicBlocks, mediaWorkIds, presetSlug, templateSlug, linkedAction }) => {
    const avatarVersion = avatarVersionOf(row.avatar_key);
    const explicitCover = workFromColumns({
      id: row.cover_id,
      kind: row.cover_kind,
      mime: row.cover_mime,
      width: row.cover_width,
      height: row.cover_height,
    });
    const bodyWorks: PublicPostMedia[] = [];
    for (const wid of mediaWorkIds) {
      const work = worksByKey.get(`${row.user_id}:${wid}`);
      if (work) bodyWorks.push(work);
    }

    const cover = explicitCover ?? bodyWorks[0] ?? null;
    const firstVideoMedia =
      explicitCover?.kind === 'video'
        ? explicitCover
        : bodyWorks.find((w) => w.kind === 'video') ?? null;

    const bodyMediaThumbs: string[] = [];
    if (cover?.kind === 'image') bodyMediaThumbs.push(cover.src);
    for (const w of bodyWorks) {
      if (w.kind === 'image' && !bodyMediaThumbs.includes(w.src) && bodyMediaThumbs.length < 3) {
        bodyMediaThumbs.push(w.src);
      }
    }

    const linkedPresetMeta = presetSlug ? presetMetaBySlug.get(presetSlug) ?? null : null;
    const linkedTemplateMeta = templateSlug ? templateMetaBySlug.get(templateSlug) ?? null : null;

    const promptBlocks = publicBlocks.filter(
      (b): b is PublicPostPromptBlock => b.type === 'prompt',
    );
    const hasVideoPromptBlock = promptBlocks.some((b) => b.kind === 'video');
    const hasOnlyImagePromptBlocks =
      promptBlocks.length > 0 && promptBlocks.every((b) => b.kind === 'image');

    let primaryMedium: 'image' | 'video';
    if (linkedPresetMeta) {
      primaryMedium = linkedPresetMeta.medium;
    } else if (linkedTemplateMeta) {
      primaryMedium = linkedTemplateMeta.medium;
    } else if (firstVideoMedia || hasVideoPromptBlock) {
      primaryMedium = 'video';
    } else if (
      !hasOnlyImagePromptBlocks &&
      VIDEO_FEED_TITLE_CUE_RE.test(`${row.title} ${row.summary ?? ''}`)
    ) {
      primaryMedium = 'video';
    } else {
      primaryMedium = 'image';
    }

    return {
      slug: row.slug,
      title: row.title,
      summary: row.summary,
      publishedAt: nullableIso(row.published_at),
      updatedAt: iso(row.updated_at),
      readingMinutes: estimateReadingMinutes(row.title, row.summary, publicBlocks),
      cover,
      author: {
        handle: row.handle,
        displayName: row.display_name ?? null,
        headline: row.headline ?? null,
        avatar: avatarVersion ? makerAvatarSrc(row.handle, avatarVersion) : null,
      },
      ...(linkedAction ? { linkedAction } : {}),
      primaryMedium,
      ...(firstVideoMedia ? { firstVideoMedia } : {}),
      ...(bodyMediaThumbs.length > 0 ? { bodyMediaThumbs } : {}),
      ...(linkedPresetMeta ? { linkedPresetMeta } : {}),
      ...(linkedTemplateMeta ? { linkedTemplateMeta } : {}),
    };
  });
}

export async function countPublicPostsByAllHandles(sql: SqlRunner): Promise<Record<string, number>> {
  if (!makerBlogOpen() || !(await postsReady(sql))) return {};
  const { rows } = await sql.query<{ handle: string; n: number }>(
    `select pc.handle, count(*)::int as n
       from creator_posts cp
       join platform_creators pc on pc.user_id = cp.user_id
      where ${PUBLIC_POST_SQL_FILTER}
      group by pc.handle`,
  );
  return Object.fromEntries(rows.map((row) => [row.handle, row.n]));
}

export function splitFeaturedFeedPost(posts: readonly PublicFeedPost[]): {
  featured: PublicFeedPost | null;
  grid: PublicFeedPost[];
} {
  const index = posts.findIndex((post) => post.cover !== null);
  if (index === -1) return { featured: null, grid: [...posts] };
  return {
    featured: posts[index]!,
    grid: posts.filter((_, i) => i !== index),
  };
}
