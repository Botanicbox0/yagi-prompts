import 'server-only';
import { unstable_cache } from 'next/cache';
import { getSqlRunner } from '@/lib/db/connect';
import { resolveRuntimeMode } from '@/lib/runtime-mode';
import { loadPublicTemplateExamples, type PublicTemplateExample } from './public-examples';

const cached = unstable_cache(
  async (templateId: string): Promise<PublicTemplateExample[]> => {
    const sql = await getSqlRunner();
    return sql ? loadPublicTemplateExamples(sql, templateId) : [];
  },
  ['template-public-examples-v1', resolveRuntimeMode()],
  { tags: ['prompts'], revalidate: 3600 },
);

export async function cachedPublicTemplateExamples(
  templateId: string,
): Promise<PublicTemplateExample[]> {
  try {
    return await cached(templateId);
  } catch {
    return [];
  }
}
