import 'server-only';
import type { Locale } from '@/lib/i18n/config';
import { cachedPublicBlogFeed } from '@/lib/posts/cached-public';
import type { PublicFeedPost } from '@/lib/posts/public';
import { getPromptCatalog } from '@/lib/prompts/public-catalog';
import type { PromptCard, PromptCatalog } from '@/lib/prompts/catalog';
import { templateHref } from '@/lib/prompts/links';

export interface RecreateItem {
  id: string;
  kind: 'blog' | 'template';
  title: string;
  authorHandle: string;
  authorName: string | null;
  detailHref: string;
  previewUrl: string;
  posterUrl: string | null;
  previewKind: 'image' | 'video';
  aspect: string;
  medium: 'image' | 'video';
  referenceThumbs: string[];
  safeDirectionHint: string;
  templateSlug?: string;
}

const ASPECT_RATIO_CHOICES = [
  { key: '9:16', value: 9 / 16 },
  { key: '3:4', value: 3 / 4 },
  { key: '1:1', value: 1 },
  { key: '4:3', value: 4 / 3 },
  { key: '16:9', value: 16 / 9 },
] as const;

function aspectFromDimensions(width: number | null | undefined, height: number | null | undefined, fallback: string): string {
  if (!width || !height || width <= 0 || height <= 0) return fallback;
  const ratio = width / height;
  let best: string = fallback;
  let bestDiff = Number.POSITIVE_INFINITY;
  for (const item of ASPECT_RATIO_CHOICES) {
    const diff = Math.abs(ratio - item.value);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = item.key;
    }
  }
  return best;
}

function buildBlogDirectionHint(post: PublicFeedPost, locale: Locale): string {
  const cleanTitle = post.title.replace(/\s+/g, ' ').trim();
  const cleanSummary = (post.summary ?? '').replace(/\s+/g, ' ').trim();
  if (cleanSummary.length >= 12) {
    return `${cleanTitle} — ${cleanSummary}`.slice(0, 160);
  }
  return locale === 'ko'
    ? `"${cleanTitle}" 작업 무드를 참고해 내 얼굴과 착장으로 새 장면을 만들어 보세요.`
    : `Recreate the visual mood of "${cleanTitle}" with your own face and styling.`;
}

function buildTemplateDirectionHint(card: PromptCard, locale: Locale): string {
  const displayTitle =
    locale === 'ko' && card.titleKo?.trim() ? card.titleKo.trim() : card.title.trim();
  return locale === 'ko'
    ? `"${displayTitle}" 분위기와 구도를 참고해 나만의 장면을 새로 만들어 보세요.`
    : `Recreate the framing and mood inspired by "${displayTitle}" for your own shot.`;
}

/**
 * Pure projection builder for the Tab 1 ("다시 만들기 / Recreate") showcase feed.
 * SECURITY BOUNDARY: Strictly uses public blog covers/summaries and public template cards
 * (`PromptCard` never contains `textVisibility: 'hidden'` prompts). Never forwards maker
 * prompt recipes into Twing Studio.
 */
function isImageThumbUrl(url: string): boolean {
  return !/\.(mp4|mov|webm)(?:[?#]|$)/i.test(url);
}

export function buildRecreateFeed(input: {
  posts: readonly PublicFeedPost[];
  catalog: PromptCatalog;
  locale: Locale;
  limit?: number;
}): RecreateItem[] {
  const limit = Math.max(1, Math.min(input.limit ?? 18, 24));
  const blogItems: RecreateItem[] = [];

  for (const post of input.posts) {
    if (!post.cover?.src) continue;
    const aspect = aspectFromDimensions(
      post.cover.width,
      post.cover.height,
      post.cover.kind === 'video' ? '9:16' : '3:4',
    );
    const refs = isImageThumbUrl(post.cover.src) ? [post.cover.src] : [];
    blogItems.push({
      id: `blog:${post.author.handle}:${post.slug}`,
      kind: 'blog',
      title: post.title,
      authorHandle: post.author.handle,
      authorName: post.author.displayName ?? post.author.handle,
      detailHref: `/${input.locale}/makers/${encodeURIComponent(post.author.handle)}/blog/${encodeURIComponent(post.slug)}`,
      previewUrl: post.cover.src,
      posterUrl: post.cover.kind === 'image' ? post.cover.src : null,
      previewKind: post.cover.kind,
      aspect,
      medium: post.cover.kind === 'video' ? 'video' : 'image',
      referenceThumbs: refs.slice(0, 3),
      safeDirectionHint: buildBlogDirectionHint(post, input.locale),
    });
  }

  const templateItems: RecreateItem[] = [];
  const seenSlugs = new Set<string>();
  const orderedCards = [...input.catalog.video, ...input.catalog.image];

  for (const card of orderedCards) {
    if (seenSlugs.has(card.slug)) continue;
    const preview = card.video?.src ?? card.poster?.src ?? null;
    if (!preview) continue;
    seenSlugs.add(card.slug);

    const isVideo = Boolean(card.video?.src);
    const displayTitle =
      input.locale === 'ko' && card.titleKo?.trim() ? card.titleKo.trim() : card.title;
    const thumbs: string[] = [];
    for (const frame of card.gallery ?? []) {
      if (frame.src && frame.src !== card.poster?.src && isImageThumbUrl(frame.src) && thumbs.length < 3 && !thumbs.includes(frame.src)) {
        thumbs.push(frame.src);
      }
    }

    templateItems.push({
      id: `tpl:${card.slug}`,
      kind: 'template',
      title: displayTitle,
      authorHandle: card.authorHandle ?? 'twings',
      authorName: card.authorHandle ? `@${card.authorHandle}` : 'TWINGS',
      detailHref: templateHref(input.locale, card.slug),
      previewUrl: preview,
      posterUrl: card.poster?.src ?? null,
      previewKind: isVideo ? 'video' : 'image',
      aspect: card.aspectDefault ?? (card.medium === 'video' ? '9:16' : '4:5'),
      medium: card.medium === 'video' ? 'video' : 'image',
      referenceThumbs: thumbs,
      safeDirectionHint: buildTemplateDirectionHint(card, input.locale),
      templateSlug: card.slug,
    });
  }

  const merged: RecreateItem[] = [];
  let bi = 0;
  let ti = 0;
  while (merged.length < limit && (bi < blogItems.length || ti < templateItems.length)) {
    if (bi < blogItems.length) {
      merged.push(blogItems[bi++]!);
    }
    if (merged.length < limit && ti < templateItems.length) {
      merged.push(templateItems[ti++]!);
    }
  }
  return merged;
}

export async function loadRecreateFeed(locale: Locale, limit = 18): Promise<RecreateItem[]> {
  const [posts, catalog] = await Promise.all([
    cachedPublicBlogFeed().catch(() => [] as PublicFeedPost[]),
    getPromptCatalog(),
  ]);
  return buildRecreateFeed({ posts, catalog, locale, limit });
}
