import { z } from 'zod';
import {
  POST_HEADING_MAX,
  POST_LIST_ITEM_MAX,
  POST_LIST_MAX_ITEMS,
  POST_MAX_BLOCKS,
  POST_MEDIA_CAPTION_MAX,
  POST_PROMPT_MAX,
  POST_PROMPT_META_MAX,
  POST_PROMPT_MIN,
  POST_PROMPT_NOTE_MAX,
  POST_PROMPT_TITLE_MAX,
  POST_SUMMARY_MAX,
  POST_TEXT_MAX,
  POST_TITLE_MAX,
  type PostBlock,
} from '@/lib/posts/schema';

export const MAKER_POST_AI_MAX_HISTORY = 10;

export const MakerPostCopilotRequestSchema = z
  .object({
    locale: z.enum(['ko', 'en']),
    instruction: z.string().trim().min(1).max(1500),
    history: z
      .array(
        z
          .object({
            role: z.enum(['user', 'assistant']),
            text: z.string().max(1500),
          })
          .strict(),
      )
      .max(MAKER_POST_AI_MAX_HISTORY)
      .default([]),
    draft: z
      .object({
        title: z.string().max(POST_TITLE_MAX + 40),
        summary: z.string().max(POST_SUMMARY_MAX + 40),
        coverWorkId: z.string().max(64).nullable(),
        blocksCount: z.number().int().min(0).max(POST_MAX_BLOCKS + 10),
        blocks: z
          .array(
            z
              .object({
                type: z.string().max(24),
                summary: z.string().max(400),
              })
              .strict(),
          )
          .max(POST_MAX_BLOCKS)
          .default([]),
      })
      .strict(),
    works: z
      .array(
        z
          .object({
            id: z.string().max(64),
            kind: z.enum(['image', 'video']),
            label: z.string().max(120),
          })
          .strict(),
      )
      .max(40)
      .default([]),
    templates: z
      .array(
        z
          .object({
            slug: z.string().max(120),
            title: z.string().max(120),
          })
          .strict(),
      )
      .max(40)
      .default([]),
  })
  .strict();

export type MakerPostCopilotRequest = z.infer<typeof MakerPostCopilotRequestSchema>;

const RawPatchBlockSchema = z.object({
  type: z.enum(['heading', 'text', 'list', 'media', 'prompt', 'template']),
  text: z.string().optional(),
  items: z.array(z.string()).optional(),
  workId: z.string().optional(),
  caption: z.string().optional(),
  title: z.string().optional(),
  kind: z.enum(['image', 'video']).optional(),
  meta: z.string().optional(),
  prompt: z.string().optional(),
  note: z.string().optional(),
  slug: z.string().optional(),
});

export const MakerPostCopilotReplySchema = z.object({
  assistantMessage: z.string().trim().min(1).max(2500),
  patch: z
    .object({
      mode: z.enum(['append', 'replace']).optional(),
      title: z.string().optional(),
      summary: z.string().optional(),
      coverWorkId: z.string().nullable().optional(),
      blocks: z.array(RawPatchBlockSchema).max(POST_MAX_BLOCKS).optional(),
    })
    .nullable()
    .default(null),
});

export interface SanitizedMakerPostPatch {
  mode?: 'append' | 'replace';
  title?: string;
  summary?: string;
  coverWorkId?: string | null;
  blocks?: PostBlock[];
}

export interface MakerPostCopilotReply {
  assistantMessage: string;
  patch: SanitizedMakerPostPatch | null;
}

const stripSingleLine = (raw: string, max: number): string =>
  raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

const stripMultiLine = (raw: string, max: number): string =>
  raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);

/**
 * Sanitizes an LLM-proposed post draft patch against server-owned `workId`s and published
 * `templateSlug`s, clamping every string to `lib/posts/schema.ts` caps.
 */
export function sanitizeMakerPostPatch(
  rawPatch: z.infer<typeof MakerPostCopilotReplySchema>['patch'],
  allowedWorkIds: ReadonlySet<string>,
  allowedTemplateSlugs: ReadonlySet<string>,
): SanitizedMakerPostPatch | null {
  if (!rawPatch) return null;

  const out: SanitizedMakerPostPatch = {};
  if (rawPatch.mode === 'append' || rawPatch.mode === 'replace') {
    out.mode = rawPatch.mode;
  }

  if (typeof rawPatch.title === 'string') {
    const cleanTitle = stripSingleLine(rawPatch.title, POST_TITLE_MAX);
    if (cleanTitle.length > 0) out.title = cleanTitle;
  }

  if (typeof rawPatch.summary === 'string') {
    const cleanSummary = stripSingleLine(rawPatch.summary, POST_SUMMARY_MAX);
    if (cleanSummary.length > 0) out.summary = cleanSummary;
  }

  if (rawPatch.coverWorkId === null) {
    out.coverWorkId = null;
  } else if (typeof rawPatch.coverWorkId === 'string') {
    const cleanCover = rawPatch.coverWorkId.trim();
    if (allowedWorkIds.has(cleanCover)) {
      out.coverWorkId = cleanCover;
    }
  }

  if (Array.isArray(rawPatch.blocks)) {
    const blocks: PostBlock[] = [];
    for (const rawBlock of rawPatch.blocks) {
      if (blocks.length >= POST_MAX_BLOCKS) break;
      switch (rawBlock.type) {
        case 'heading': {
          const text = stripSingleLine(rawBlock.text ?? '', POST_HEADING_MAX);
          if (text) blocks.push({ type: 'heading', text });
          break;
        }
        case 'text': {
          const text = stripMultiLine(rawBlock.text ?? '', POST_TEXT_MAX);
          if (text) blocks.push({ type: 'text', text });
          break;
        }
        case 'list': {
          const items = (rawBlock.items ?? [])
            .map((item) => stripSingleLine(item, POST_LIST_ITEM_MAX))
            .filter(Boolean)
            .slice(0, POST_LIST_MAX_ITEMS);
          if (items.length > 0) blocks.push({ type: 'list', items });
          break;
        }
        case 'media': {
          const workId = (rawBlock.workId ?? '').trim();
          if (!allowedWorkIds.has(workId)) break;
          const caption = rawBlock.caption ? stripSingleLine(rawBlock.caption, POST_MEDIA_CAPTION_MAX) : '';
          blocks.push(caption ? { type: 'media', workId, caption } : { type: 'media', workId });
          break;
        }
        case 'prompt': {
          const title = stripSingleLine(rawBlock.title ?? '', POST_PROMPT_TITLE_MAX);
          const prompt = stripMultiLine(rawBlock.prompt ?? '', POST_PROMPT_MAX);
          if (!title || prompt.length < POST_PROMPT_MIN) break;
          const meta = rawBlock.meta ? stripSingleLine(rawBlock.meta, POST_PROMPT_META_MAX) : '';
          const note = rawBlock.note ? stripMultiLine(rawBlock.note, POST_PROMPT_NOTE_MAX) : '';
          blocks.push({
            type: 'prompt',
            title,
            kind: rawBlock.kind === 'image' ? 'image' : 'video',
            prompt,
            ...(meta ? { meta } : {}),
            ...(note ? { note } : {}),
          });
          break;
        }
        case 'template': {
          const slug = (rawBlock.slug ?? '').trim();
          if (!allowedTemplateSlugs.has(slug)) break;
          blocks.push({ type: 'template', slug });
          break;
        }
      }
    }
    if (blocks.length > 0) out.blocks = blocks;
  }

  const hasChanges =
    out.title !== undefined ||
    out.summary !== undefined ||
    out.coverWorkId !== undefined ||
    out.blocks !== undefined;
  return hasChanges ? out : null;
}
