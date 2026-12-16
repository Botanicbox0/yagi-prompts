import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { freestyleStudioOpen } from '@/lib/freestyle/flags';
import { freestyleJson } from '@/lib/freestyle/http';
import { createFreestyleMediaStore } from '@/lib/freestyle/media';
import { loadPublicFreestylePreset } from '@/lib/freestyle/presets';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ slug: string }> };

export async function GET(_request: Request, { params }: Context) {
  if (!freestyleStudioOpen()) {
    return freestyleJson({ ok: false, code: 'not_found' }, 404);
  }
  const sql = await getSqlRunner();
  if (!sql) {
    return freestyleJson({ ok: false, code: 'unavailable' }, 503);
  }
  const { slug } = await params;
  const viewer = await getViewer().catch(() => ({ userId: null }));
  const media = createFreestyleMediaStore();
  const preset = await loadPublicFreestylePreset(sql, slug, viewer.userId, media);
  if (!preset) {
    return freestyleJson({ ok: false, code: 'not_found' }, 404);
  }
  return freestyleJson({ ok: true, preset });
}
