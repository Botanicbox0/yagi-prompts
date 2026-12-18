/**
 * The media vocabulary of a template, without zod.
 *
 * `lib/prompts/links.ts` is imported by client islands on every listing and on `/renders`; it needs
 * these two values to parse a media ref and nothing else from `./schemas`. Importing them from the
 * schema module put zod (~28 kB gzip) into those browser bundles, so they live here and
 * `./schemas` re-exports them for the server callers that validate with them.
 */

/** A set's example frames: a recipe caps at ten steps, the gallery at ten images. */
export const PROMPT_GALLERY_MAX = 10;

export const MEDIA_KINDS = ['poster', 'video', 'audio'] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];
