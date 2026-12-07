import 'server-only';
import { unstable_cache } from 'next/cache';
import { getSqlRunner } from '@/lib/db/connect';
import { resolveRuntimeMode } from '@/lib/runtime-mode';
import { loadPublicTemplateAssets, type PublicTemplateAsset } from './template-assets';

const cached = unstable_cache(
  async (templateId: string): Promise<PublicTemplateAsset[]> => {
    const sql = await getSqlRunner();
    return sql ? loadPublicTemplateAssets(sql, templateId) : [];
  },
  ['template-public-assets-v1', resolveRuntimeMode()],
  { tags: ['prompts'], revalidate: 3600 },
);

export async function cachedPublicTemplateAssets(templateId: string): Promise<PublicTemplateAsset[]> {
  try {
    return await cached(templateId);
  } catch {
    return [];
  }
}
