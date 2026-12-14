import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { adminMediaPath, promptAdminRef } from '@/lib/media/admin-authorize';
import { loadAllPrompts } from '@/lib/prompts/repo';
import { parsePromptMedia } from '@/lib/prompts/schemas';

export const dynamic = 'force-dynamic';

const HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

function notFound(): NextResponse {
  return new NextResponse(null, { status: 404, headers: HEADERS });
}

function sameOrigin(request: NextRequest): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site !== null) return site === 'same-origin' || site === 'none';
  const origin = request.headers.get('origin');
  if (origin === null) return true;
  try {
    return new URL(origin).host === request.headers.get('host');
  } catch {
    return false;
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    await requireAdmin();
  } catch {
    return notFound();
  }
  if (!sameOrigin(request)) return notFound();

  const sql = await getSqlRunner();
  if (!sql) {
    return NextResponse.json({ ok: false, code: 'unavailable' }, { status: 503, headers: HEADERS });
  }

  const allPrompts = await loadAllPrompts(sql);
  const templates = allPrompts
    .filter((row) => !row.deletedAt && !row.purgedAt)
    .slice(0, 25)
    .map((row) => {
      const media = parsePromptMedia(row.media);
      const posterUrl = media?.poster ? adminMediaPath(promptAdminRef(row.id, 'poster')) : null;
      const videoUrl = media?.video ? adminMediaPath(promptAdminRef(row.id, 'video')) : null;
      return {
        kind: 'template' as const,
        id: row.id,
        slug: row.slug,
        title: row.title,
        titleKo: row.titleKo,
        medium: row.medium,
        engine: row.engine,
        aspect: row.aspectDefault,
        runtimeSeconds: row.runtimeSeconds,
        promptText: row.promptText,
        previewUrl: posterUrl ?? videoUrl,
        posterUrl,
        videoUrl: row.medium === 'video' ? videoUrl : null,
      };
    });

  let renders: Array<{
    kind: 'staff_render';
    id: string;
    templateSlug: string;
    title: string;
    titleKo: string | null;
    medium: string;
    engine: string;
    aspect: string;
    promptText: string;
    createdAt: string;
  }> = [];

  try {
    const { rows } = await sql.query<{
      id: string;
      template_slug: string;
      medium: string;
      engine: string;
      aspect: string;
      title: string | null;
      title_ko: string | null;
      prompt_text: string | null;
      created_at: unknown;
    }>(
      `select r.id, r.template_slug, r.medium, r.engine, r.aspect,
              p.title, p.title_ko, p.prompt_text, r.created_at
         from render_jobs r
         left join prompt_items p on p.id = r.template_id
        where r.status = 'succeeded'
          and r.result_key is not null
          and (to_jsonb(r.*)->>'is_internal_test')::boolean is true
        order by r.created_at desc
        limit 20`,
    );
    renders = rows.map((row) => ({
      kind: 'staff_render' as const,
      id: row.id,
      templateSlug: row.template_slug,
      title: row.title ?? row.template_slug,
      titleKo: row.title_ko,
      medium: row.medium,
      engine: row.engine,
      aspect: row.aspect,
      promptText: row.prompt_text ?? '',
      createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    }));
  } catch {
    renders = [];
  }

  return NextResponse.json({ ok: true, templates, renders }, { headers: HEADERS });
}
