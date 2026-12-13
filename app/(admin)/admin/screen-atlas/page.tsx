import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Metadata } from 'next';
import { AdminShell } from '@/components/admin/chrome';
import { ScreenAtlasBoard, type AtlasShotManifest } from '@/components/admin/screen-atlas/board';
import { requireAdmin } from '@/lib/auth/viewer';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { getLocaleFromHeaders } from '@/lib/i18n/server';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const dict = getDictionary(await getLocaleFromHeaders());
  return { title: dict.adminConsole.screenAtlas.title };
}

async function readAtlasManifest(): Promise<AtlasShotManifest> {
  const path = join(process.cwd(), 'docs', 'design', 'atlas-shots', 'manifest.json');
  try {
    const raw = await readFile(path, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AtlasShotManifest>;
    return {
      capturedAt: typeof parsed.capturedAt === 'string' ? parsed.capturedAt : null,
      shots: Array.isArray(parsed.shots) ? parsed.shots.filter((s): s is string => typeof s === 'string') : [],
      resolvedSamplePaths:
        parsed.resolvedSamplePaths && typeof parsed.resolvedSamplePaths === 'object'
          ? parsed.resolvedSamplePaths
          : undefined,
    };
  } catch {
    return { capturedAt: null, shots: [] };
  }
}

export default async function AdminScreenAtlasPage() {
  await requireAdmin();
  const [locale, manifest] = await Promise.all([getLocaleFromHeaders(), readAtlasManifest()]);
  const dict = getDictionary(locale);
  const uiLocale: 'ko' | 'en' = locale === 'en' ? 'en' : 'ko';

  return (
    <AdminShell dict={dict.admin} locale={locale} active="screenAtlas">
      <ScreenAtlasBoard
        locale={uiLocale}
        copy={dict.adminConsole.screenAtlas}
        manifest={manifest}
      />
    </AdminShell>
  );
}
