import { rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { mediaEntries, parsePromptMedia } from '@/lib/prompts/schemas';
import { publicMediaR2Config, resolveRuntimeMode } from '@/lib/runtime-mode';
import { createR2PublicMediaStore } from '@/lib/storage/r2-public';
import { readServiceClientConfig } from '@/lib/supabase/service-client';

/**
 * Isolated media-object cleanup for 30-day purged templates (`lib/prompts/trash.ts`).
 *
 * Write-once storage drivers (`lib/storage/local-driver.ts`, `supabase-driver.ts`,
 * `r2-private.ts`) intentionally expose NO delete methods on published buckets (`releaseStaging`
 * only removes private staging objects). This module handles unreferenced content-addressed
 * `public-content/{sha256}.{ext}` objects ONLY after DB reference checks confirm zero active usages.
 */

const PUBLISHED_CONTENT_KEY_RE = /^[a-f0-9]{64}\.[a-z0-9]{2,10}$/i;

export interface ExtractedPromptMediaKeys {
  stagingKeys: string[];
  publishedKeys: string[];
}

export function extractPromptMediaKeys(rawMedia: unknown): ExtractedPromptMediaKeys {
  const parsed = parsePromptMedia(rawMedia);
  const staging = new Set<string>();
  const published = new Set<string>();

  const collect = (ref: { staging_key?: string; published_key?: string; bucket?: string } | undefined) => {
    if (!ref) return;
    if (ref.staging_key && ref.staging_key.startsWith('content/prompt/')) {
      staging.add(ref.staging_key);
    }
    if (ref.published_key && PUBLISHED_CONTENT_KEY_RE.test(ref.published_key)) {
      published.add(ref.published_key);
    }
  };

  for (const [, ref] of mediaEntries(parsed)) collect(ref);
  for (const ref of parsed.gallery ?? []) collect(ref);

  return {
    stagingKeys: [...staging],
    publishedKeys: [...published],
  };
}

/**
 * Removes an unreferenced object from `public-content` (local `.storage/public-content`, R2 public
 * media bucket, and/or Supabase Storage `public-content`). Returns true if at least one backend
 * delete call succeeded without error (missing 404 objects count as already cleaned).
 */
export async function deleteUnreferencedPublicObject(key: string): Promise<boolean> {
  if (!PUBLISHED_CONTENT_KEY_RE.test(key) || key.includes('..') || key.includes('/')) {
    return false;
  }

  if (resolveRuntimeMode(process.env) === 'local') {
    const root = resolve(process.env.STORAGE_LOCAL_ROOT ?? '.storage');
    const base = resolve(join(root, 'public-content'));
    const target = resolve(join(base, key));
    if (!target.startsWith(base + (process.platform === 'win32' ? '\\' : '/'))) {
      return false;
    }
    await rm(target, { force: true });
    return true;
  }

  let touched = false;
  const r2Config = publicMediaR2Config();
  if (r2Config) {
    await createR2PublicMediaStore(r2Config).delete(key);
    touched = true;
  }

  let hasSupabase = false;
  try {
    readServiceClientConfig();
    hasSupabase = true;
  } catch {
    hasSupabase = false;
  }
  if (hasSupabase) {
    const { createServiceClient } = await import('@/lib/supabase/service-client');
    const { error } = await createServiceClient().storage.from('public-content').remove([key]);
    if (error && !/not found/i.test(error.message)) {
      throw new Error(`public-content remove failed: ${key} — ${error.message}`);
    }
    touched = true;
  }

  return touched;
}
