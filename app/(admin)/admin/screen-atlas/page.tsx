import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Metadata } from 'next';
import { AdminShell } from '@/components/admin/chrome';
import { ScreenAtlasBoard, type AtlasShotManifest } from '@/components/admin/screen-atlas/board';
import { requireAdmin } from '@/lib/auth/viewer';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { getLocaleFromHeaders } from '@/lib/i18n/server';
import { isLoomLabOpen } from '@/lib/loom/access';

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
  const loomOpen = isLoomLabOpen();

  return (
    <AdminShell dict={dict.admin} locale={locale} active="screenAtlas">
      {loomOpen ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#09090B]/10 bg-[#F6F6F7] px-4 py-3 text-xs text-[#52525B]">
          <span>
            <strong className="font-semibold text-[#09090B]">TWINGS LOOM (로컬/프리뷰 전용)</strong> — 수정할 화면의 프론트 4시안(Astra 6.3 포함)을 2~3분 안에 띄워 비교할 수 있습니다.
          </span>
          <a
            href="/loom"
            data-admin-loom-link
            className="inline-flex min-h-8 items-center rounded-full bg-[#09090B] px-3.5 font-semibold text-white hover:bg-zinc-800"
          >
            LOOM 4시안 랩 열기 ↗
          </a>
        </div>
      ) : null}
      <ScreenAtlasBoard
        locale={uiLocale}
        copy={dict.adminConsole.screenAtlas}
        manifest={manifest}
      />
    </AdminShell>
  );
}
