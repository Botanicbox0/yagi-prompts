import { NextResponse } from 'next/server';
import { makerHandleOf } from '@/lib/makers/profile';
import type { PromptCard } from '@/lib/prompts/catalog';
import { cachedPromptCardsBySlugs } from '@/lib/prompts/cached-by-slugs';
import { getPromptCatalog } from '@/lib/prompts/public-catalog';
import { cachedPublicPost } from '@/lib/posts/cached-public';
import { makerBlogOpen } from '@/lib/posts/flag';
import { POST_SLUG_PATTERN } from '@/lib/posts/schema';

export const dynamic = 'force-dynamic';

const API_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
};

/**
 * `GET /api/posts/public/[handle]/[slug]` — safe public JSON projection for inline blog
 * expansion on creator profiles. Uses `cachedPublicPost` (tag-invalidated `unstable_cache` over
 * `toPublicBlocks`) + `Cache-Control: no-store` so unpublish, admin hide, or profile privacy
 * toggles take effect immediately while never leaking member-gated prompt text.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ handle: string; slug: string }> },
) {
  if (!makerBlogOpen()) {
    return NextResponse.json({ ok: false, code: 'not_found' }, { status: 404, headers: API_HEADERS });
  }

  const { handle: rawHandle, slug: rawSlug } = await context.params;
  let decodedHandle = rawHandle;
  let decodedSlug = rawSlug;
  try {
    decodedHandle = decodeURIComponent(rawHandle);
    decodedSlug = decodeURIComponent(rawSlug);
  } catch {
    return NextResponse.json({ ok: false, code: 'not_found' }, { status: 404, headers: API_HEADERS });
  }

  const handle = makerHandleOf(decodedHandle);
  const slug = decodedSlug.trim().toLowerCase();
  if (!handle || !POST_SLUG_PATTERN.test(slug)) {
    return NextResponse.json({ ok: false, code: 'not_found' }, { status: 404, headers: API_HEADERS });
  }

  const post = await cachedPublicPost(handle, slug);
  if (!post) {
    return NextResponse.json({ ok: false, code: 'not_found' }, { status: 404, headers: API_HEADERS });
  }

  const neededSlugs = new Set<string>();
  for (const block of post.blocks) {
    if (block.type === 'template') neededSlugs.add(block.slug);
  }

  const templatesBySlug: Record<string, PromptCard> = {};
  if (neededSlugs.size > 0) {
    const slugs = [...neededSlugs];
    const [catalog, referencedCards] = await Promise.all([
      getPromptCatalog(),
      cachedPromptCardsBySlugs(slugs),
    ]);
    for (const card of [...catalog.video, ...catalog.image]) {
      if (neededSlugs.has(card.slug)) {
        templatesBySlug[card.slug] = card;
      }
    }
    for (const card of referencedCards) {
      if (!templatesBySlug[card.slug] && (card.authorHandle === handle || card.origin === 'studio')) {
        templatesBySlug[card.slug] = card;
      }
    }
  }

  return NextResponse.json(
    { ok: true, post, templatesBySlug },
    { status: 200, headers: API_HEADERS },
  );
}
