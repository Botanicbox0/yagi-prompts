import { publicContentUrl } from '@/lib/content/asset-url';
import { oncePerDatabase } from '@/lib/db/schema-ready';
import type { SqlRunner } from '@/lib/db/sql-runner';
import type { TemplateMedium } from '@/lib/prompts/schemas';

/**
 * Approved additional face-to-result examples (`template_public_examples`, 0240) shown softly
 * beneath a template's own main example on `/[locale]/t/[slug]`.
 *
 * Strict privacy boundary: returns ONLY `is_visible = true` rows for `status = 'published'` and
 * `audience = 'public'` templates whose keys live in `public-content`, with zero raw keys, render
 * IDs, QC notes, or internal subject names.
 */

export const MAX_PUBLIC_TEMPLATE_EXAMPLES = 4;

export interface PublicTemplateExample {
  id: string;
  medium: TemplateMedium;
  aspect: string;
  resultUrl: string;
  posterUrl: string | null;
  inputThumbUrl: string | null;
}

/** 0240 — kept once it is yes (lib/db/schema-ready.ts). */
const examplesTableReady = oncePerDatabase(async (sql: SqlRunner): Promise<boolean> => {
  const { rows: tableRows } = await sql.query<{ present: boolean }>(
    `select to_regclass('public.template_public_examples') is not null as present`,
  );
  return Boolean(tableRows[0]?.present);
});

export async function loadPublicTemplateExamples(
  sql: SqlRunner,
  templateId: string,
): Promise<PublicTemplateExample[]> {
  if (!(await examplesTableReady(sql))) return [];

  const { rows } = await sql.query<{
    id: string;
    medium: TemplateMedium;
    aspect: string;
    input_published_key: string | null;
    result_published_key: string;
    poster_published_key: string | null;
  }>(
    `select e.id, e.medium, e.aspect,
            e.input_published_key, e.result_published_key, e.poster_published_key
       from template_public_examples e
       join prompt_items p on p.id = e.prompt_id
       join template_qc_subjects s on s.id = e.subject_id
      where e.prompt_id = $1
        and e.is_visible = true
        and p.status = 'published'
        and p.audience = 'public'
        and coalesce((to_jsonb(p.*)->>'deleted_at') is null, true)
        and s.allow_public_example = true
        and e.version_number = coalesce((to_jsonb(p.*)->>'version_number')::integer, 1)
      order by e.sort_order asc, e.created_at desc
      limit $2`,
    [templateId, MAX_PUBLIC_TEMPLATE_EXAMPLES],
  );

  const items: PublicTemplateExample[] = [];
  for (const row of rows) {
    const resultUrl = publicContentUrl(row.result_published_key);
    if (!resultUrl) continue;
    items.push({
      id: row.id,
      medium: row.medium === 'image' ? 'image' : 'video',
      aspect: row.aspect || '9:16',
      resultUrl,
      posterUrl: row.poster_published_key ? publicContentUrl(row.poster_published_key) : null,
      inputThumbUrl: row.input_published_key ? publicContentUrl(row.input_published_key) : null,
    });
  }
  return items;
}
