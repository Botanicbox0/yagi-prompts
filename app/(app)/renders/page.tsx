import { after } from 'next/server';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { getLocaleFromHeaders } from '@/lib/i18n/server';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { signInHref } from '@/lib/billing/links';
import { templatesHref } from '@/lib/prompts/links';
import { getPromptCatalog } from '@/lib/prompts/public-catalog';
import { runLiveRenderPass } from '@/lib/renders/runtime';
import { listMyRenders } from '@/lib/renders/service';
import { enrichRenderGallery } from '@/lib/renders/gallery';
import { RENDERS_PATH } from '@/lib/renders/share';
import { AppHeader } from '@/components/app/app-header';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { AutoRefresh } from '@/components/renders/auto-refresh';
import { RenderGallery } from '@/components/renders/render-gallery';
import { TextSwap } from '@/components/ui/text-swap';

/**
 * `/renders` — everything the signed-in creator has made ("내 결과물"). Active jobs sit at the
 * top with live polling + ETA, finished results display as media cards with inline preview,
 * download, and share, and failed items link cleanly back to the template.
 */
export const dynamic = 'force-dynamic';

const STRANDED_AFTER_MS = 45_000;

export default async function MyRendersPage() {
  const [locale, viewer] = await Promise.all([getLocaleFromHeaders(), getViewer()]);
  const dict = getDictionary(locale);
  const r = dict.renders;
  const sql = await getSqlRunner();
  const [items, catalog] = await Promise.all([
    viewer.userId === null || sql === null ? Promise.resolve([]) : listMyRenders(sql, viewer.userId),
    getPromptCatalog().catch(() => null),
  ]);
  const galleryItems = await enrichRenderGallery(sql, items, { locale, catalog });

  const activePending = galleryItems.filter(
    (item) => item.job.status === 'queued' || item.job.status === 'running',
  );
  if (sql !== null && activePending.length > 0) {
    const targets = activePending.slice(0, 2);
    after(async () => {
      for (const item of targets) {
        const stranded =
          item.job.status === 'queued' && Date.now() - Date.parse(item.job.createdAt) > STRANDED_AFTER_MS;
        try {
          await runLiveRenderPass(
            sql,
            stranded
              ? { jobId: item.job.id, limit: 1, pollJobId: item.job.id }
              : { limit: 0, pollJobId: item.job.id },
          );
        } catch (error) {
          console.error(`[renders] list pass failed for ${item.job.id}`, error);
        }
      }
    });
  }

  const refreshSince = activePending[0]?.job.createdAt
    ?? galleryItems.find((item) => item.job.status === 'held')?.job.createdAt;

  return (
    <PersonalIdentity>
      <div data-section data-theme="light" className="section min-h-screen">
        <AppHeader locale={locale} dict={dict} rest={RENDERS_PATH} signedIn />
        {refreshSince ? <AutoRefresh since={refreshSince} /> : null}

        <main id="main" className="audience-shell py-12 lg:py-16">
          <header className="max-w-2xl">
            <h1 className="audience-title text-[#09090B]">{r.title}</h1>
            <p className="mt-3 text-base leading-relaxed text-[#52525B]">{r.lede}</p>
          </header>

          {viewer.userId === null ? (
            <div className="mt-8">
              <a
                href={signInHref(RENDERS_PATH, locale)}
                className="inline-flex min-h-12 items-center justify-center rounded-full bg-[#FF58AE] px-6 text-sm font-bold text-[#09090B] transition-colors hover:bg-[#FF389F]"
              >
                <TextSwap>{dict.auth.signIn} →</TextSwap>
              </a>
            </div>
          ) : galleryItems.length === 0 ? (
            <div
              data-renders-empty
              className="mt-10 flex flex-col items-start justify-between gap-5 rounded-[20px] border border-[#09090B]/[0.08] bg-[#F4F4F5] p-6 sm:flex-row sm:items-center sm:p-8"
            >
              <p className="text-sm leading-relaxed text-[#52525B]">{r.empty}</p>
              <a href={templatesHref(locale, 'video')} className="audience-button-quiet shrink-0 text-sm">
                <TextSwap>{r.browse} →</TextSwap>
              </a>
            </div>
          ) : (
            <div className="mt-10">
              <RenderGallery items={galleryItems} locale={locale} dict={dict} />
            </div>
          )}
        </main>
      </div>
    </PersonalIdentity>
  );
}
