import { redirect } from 'next/navigation';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { getLocaleFromHeaders } from '@/lib/i18n/server';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { formatPostDate, interpolate } from '@/lib/i18n/format';
import { signInHref } from '@/lib/billing/links';
import { BUSINESS } from '@/lib/legal/documents';
import { platformAccess } from '@/lib/creator-platform/runtime';
import { openMakerEnabled } from '@/lib/makers/self-activate';
import { loadCreatorWorkspace } from '@/lib/creator-platform/onboarding';
import { CREATOR_APPLY_PATH, CREATOR_WORKSPACE_PATH, creatorProgramHref } from '@/lib/creator-platform/links';
import { AppHeader } from '@/components/app/app-header';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { FormatSubmitForm } from '@/components/creators/format-form';
import { OpenMakerCard } from '@/components/creators/open-maker-card';
import ds from '@/components/ui/tokens.module.css';
import { makerWorkSrc } from '@/lib/makers/links';
import { StudioCover, EarningsTable, FormatList, formatDate, recipeEditorHref } from '@/components/creators/workspace';
import { recipeSchemaReady } from '@/lib/recipes/repo';
import { BUTTON, BUTTON_OUTLINE, PANEL } from '@/components/creators/styles';
import { MakerProfilePanel } from '@/components/creators/maker-profile';
import { McpConnect, WorksManager } from '@/components/creators/creative-studio';
import { loadMakerSettings } from '@/lib/makers/profile';
import { listMakerWorks } from '@/lib/makers/works';
import { listMakerTokens } from '@/lib/makers/tokens';
import { makerStats } from '@/lib/makers/stats';
import { requestSurface } from '@/lib/routing/request-surface';
import { siteUrl } from '@/lib/seo/site-url';
import { makerBlogOpen } from '@/lib/posts/flag';
import { listMakerPostsForWorkspace } from '@/lib/posts/service';
import { makerBlogPostHref, postEditorHref } from '@/lib/posts/links';

/**
 * `/creators/workspace` — one screen per state: not applied, in review, declined, approved, revoked.
 *
 * Open whenever invited suppliers are (`TWINGS_FORMAT_CREATORS`), so the submission form that left
 * the community hub stays reachable even before 0051 or public applications are enabled. Every row
 * comes from the explicit allowlist in `loadCreatorWorkspace`.
 */
export const dynamic = 'force-dynamic';

type SearchParams = Record<string, string | string[] | undefined>;

export default async function CreatorWorkspacePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [viewer, sql, locale, query] = await Promise.all([getViewer(), getSqlRunner(), getLocaleFromHeaders(), searchParams]);
  if (!viewer.userId) redirect(signInHref(CREATOR_WORKSPACE_PATH, locale));
  const dict = getDictionary(locale), t = dict.creatorProgram;
  const [access, openMaker] = sql
    ? await Promise.all([platformAccess(sql), openMakerEnabled(sql)])
    : [null, false];
  const creatorsOpen = Boolean(access?.creators || openMaker);
  // docs/PLATFORM-2.0.md §7.4: with 0059 the submission is the recipe editor; before it, the older form.
  // A failed probe means the older form, never a broken page.
  const recipeEditor = !!sql && creatorsOpen && await recipeSchemaReady(sql).catch(() => false);
  const data = sql && creatorsOpen ? await loadCreatorWorkspace(sql, viewer, { onboarding: !!access?.onboarding, examples: recipeEditor }) : null;
  const shell = (state: string, children: React.ReactNode) => <PersonalIdentity><div data-section data-theme="light" className="section min-h-screen">
    <AppHeader locale={locale} dict={dict} rest={CREATOR_WORKSPACE_PATH} />
    <main id="main" data-creator-workspace data-creator-state={state} className={`${ds.dsRoot} mx-auto w-full max-w-[1080px] px-5 pt-8 pb-20 sm:px-8 lg:pt-12`}>
      <h1 className="text-3xl font-bold tracking-[-0.035em] sm:text-[38px]">{t.workspaceTitle}</h1>
      {state !== 'approved' && <p className="mt-3 max-w-2xl text-base text-[var(--ds-text-muted)]">{t.workspaceLede}</p>}
      {query.ok === 'applied' || query.ok === 'format' ? <p role="status" className="mt-8 max-w-2xl rounded-xl border border-hairline p-4 text-sm">{query.ok === 'applied' ? t.applied : t.formatSent}</p> : null}
      <div className="mt-6 space-y-10">{children}</div>
    </main>
  </div></PersonalIdentity>;
  if (!data || !access) return shell('unavailable', <p role="status">{t.unavailable}</p>);

  const { application, creator } = data;
  const note = (text: string | null) => text ? <div className="rounded-xl bg-on-surface/5 p-4"><p className="text-xs font-medium opacity-60">{t.noteFromStudio}</p><p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed">{text}</p></div> : null;
  const records = <>
    <section className={PANEL}><h2 className="text-xl font-semibold">{t.formatsHeading}</h2><FormatList formats={data.formats} dict={dict} locale={locale} canRevise={!!creator?.active && data.onboarding} recipeEditor={recipeEditor && !!creator?.active} /></section>
    <EarningsTable earnings={data.earnings} dict={dict} locale={locale} />
  </>;

  if (creator?.active) {
    const c = dict.community;
    // Only the strings the island renders cross the RSC boundary.
    const formCopy = { formatName: c.formatName, medium: c.medium, video: c.video, image: c.image, example: c.example, recipe: c.recipe, rights: c.rights, busy: c.busy, submitFormat: c.submitFormat, error: c.error, errors: c.errors, formatNeedsScript: c.formatNeedsScript };
    const revising = typeof query.revise === 'string' && data.onboarding ? data.formats.find((f) => f.id === query.revise && f.status === 'rejected') : undefined;
    const makerSettings = sql ? await loadMakerSettings(sql, viewer.userId) : null;
    // docs/PLATFORM-2.0.md §20: works, agent tokens and recipe opens exist once 0065 is applied.
    const extended = !!sql && !!makerSettings?.extended;
    const blogEnabled = makerBlogOpen();
    const [works, tokens, stats, posts] = await Promise.all([
      extended && sql ? listMakerWorks(sql, viewer.userId) : Promise.resolve([]),
      extended && sql ? listMakerTokens(sql, viewer.userId) : Promise.resolve([]),
      extended && sql ? makerStats(sql, viewer.userId) : Promise.resolve([]),
      blogEnabled && sql ? listMakerPostsForWorkspace(sql, viewer.userId) : Promise.resolve([]),
    ]);
    // The agent setup shows this host's address (a preview deploy shows its own); outside a request, the site's.
    const origin = extended ? (await requestSurface().then((surface) => surface.origin).catch(() => null)) ?? siteUrl() : siteUrl();
    const p = t;
    const b = dict.makerBlog;
    const workIndex = new Map(works.map((work) => [work.id, work]));
    return shell('approved', <>
      <section id="submit" className="scroll-mt-24 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          {blogEnabled && <a href={postEditorHref('new')} data-creative-blog-new className={BUTTON}>+ {b.workspaceNewCta}</a>}
          {recipeEditor && <a href={recipeEditorHref('new', revising?.id)} data-recipe-new className={blogEnabled ? BUTTON_OUTLINE : BUTTON}>
            + {revising ? interpolate(t.revisionHeading, { title: revising.title }) : t.newTemplate}
          </a>}
          {revising && <a href={CREATOR_WORKSPACE_PATH} className="inline-flex min-h-11 items-center text-sm underline underline-offset-4">{t.cancelRevision}</a>}
          <nav className="flex gap-4 text-sm text-[var(--ds-text-muted)] sm:ml-auto [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center [&_a:hover]:text-zinc-950">
            <a href="#profile">{t.profile.heading}</a>
            {extended && <><a href="#works">{p.works.heading}</a><a href="#connect">{b.aiDockTabMcp}</a></>}
          </nav>
        </div>
        {application?.status === 'approved' ? note(application.decisionNote) : null}
        {!recipeEditor && <details open={!!revising} className="max-w-2xl space-y-4">
          <summary className="cursor-pointer py-2 text-lg font-semibold">{revising ? interpolate(t.revisionHeading, { title: revising.title }) : t.newTemplate}</summary>
          <p className="text-sm leading-relaxed text-[var(--ds-text-muted)]">{dict.community.formatHint}</p>
          <FormatSubmitForm key={revising?.id ?? 'new'} copy={formCopy} revision={revising && { id: revising.id, title: revising.title, medium: revising.medium, exampleUrl: revising.exampleUrl ?? '' }} />
        </details>}
      </section>
      {blogEnabled && (
        <section id="blog" data-creative-blog className={`scroll-mt-24 ${PANEL}`}>
          <h2 className="text-xl font-semibold tracking-tight">{b.workspaceHeading}</h2>
          {!posts.length ? (
            <p className="text-sm opacity-65">{b.workspaceEmpty}</p>
          ) : (
            <ul className="grid gap-x-9 gap-y-6 lg:grid-cols-2">
              {posts.map((post) => {
                const cover = post.coverWorkId ? workIndex.get(post.coverWorkId) : undefined;
                const statusText =
                  post.status === 'published'
                    ? b.statusPublished
                    : post.status === 'hidden'
                      ? b.statusHidden
                      : b.statusDraft;
                const liveHref =
                  post.status === 'published' && makerSettings?.publicProfile && makerSettings?.handle
                    ? makerBlogPostHref(locale, makerSettings.handle, post.slug)
                    : null;
                return (
                  <li
                    key={post.id}
                    data-creative-blog-row={post.id}
                    data-status={post.status}
                    className="flex items-start gap-4"
                  >
                    <a href={postEditorHref(post.id)} aria-label={post.title}><StudioCover title={post.title} src={cover && makerWorkSrc(cover.id, cover.mime)} video={cover?.kind === 'video'} /></a>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="line-clamp-2 text-[17px] font-semibold tracking-tight [overflow-wrap:anywhere]">{post.title}</h3>
                        <span className="inline-flex min-h-6 items-center rounded-full bg-[var(--ds-bg-surface)] px-2.5 text-xs font-medium text-[var(--ds-text-secondary)]">
                          {statusText}
                        </span>
                      </div>
                      <p className="text-xs opacity-60 tabular-nums">
                        {formatPostDate(post.updatedAt, locale)}
                      </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <a href={postEditorHref(post.id)} className="inline-flex min-h-10 items-center text-[13px] font-semibold underline-offset-4 hover:underline">
                        {b.workspaceEdit}
                      </a>
                      {liveHref ? (
                        <a
                          href={liveHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-11 items-center px-3 text-sm underline underline-offset-4"
                        >
                          {b.workspaceViewLive} ↗
                        </a>
                      ) : null}
                    </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
      {records}
      <p className="text-xs text-[var(--ds-text-muted)]">{interpolate(t.approvedLine, { date: formatDate(creator.registeredAt, locale), contract: creator.contractVersion })}</p>
      <MakerProfilePanel settings={makerSettings} dict={dict} locale={locale} saved={query.ok === 'profile'} error={typeof query.profile === 'string' ? query.profile : null} />
      {extended && <>
        <section id="works" data-creative-works-panel className={`scroll-mt-24 ${PANEL}`}>
          <h2 className="text-xl font-semibold">{p.works.heading}</h2>
          <p className="text-sm leading-relaxed opacity-70">{p.works.lede}</p>
          <WorksManager initial={works.map((work) => ({ id: work.id, kind: work.kind, title: work.title, caption: work.caption, linkUrl: work.linkUrl }))} copy={p.works} />
        </section>
        <section id="stats" data-creative-stats className={`scroll-mt-24 ${PANEL}`}>
          <h2 className="text-xl font-semibold">{p.stats.heading}</h2>
          <p className="text-sm leading-relaxed opacity-70">{p.stats.lede}</p>
          {stats.length === 0 ? <p className="text-sm opacity-60">{p.stats.empty}</p> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[28rem] text-left text-sm">
                <thead className="text-xs opacity-60"><tr><th className="py-2 font-medium">{p.stats.colTemplate}</th><th className="py-2 text-right font-medium">{p.stats.colMembers}</th><th className="py-2 text-right font-medium">{p.stats.col7d}</th><th className="py-2 text-right font-medium">{p.stats.colOpens}</th></tr></thead>
                <tbody className="divide-y divide-hairline">{stats.map((row) => (
                  <tr key={row.slug}><td className="py-2.5"><a href={`/${locale}/t/${row.slug}`} className="underline-offset-4 hover:underline">{row.title}</a></td><td className="py-2.5 text-right tabular-nums">{row.members}</td><td className="py-2.5 text-right tabular-nums">{row.members7d}</td><td className="py-2.5 text-right tabular-nums">{row.opens}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </section>
        <section id="connect" data-creative-connect className={`scroll-mt-24 ${PANEL}`}>
          <h2 className="text-xl font-semibold">{p.connect.heading}</h2>
          <p className="text-sm leading-relaxed opacity-70">{p.connect.lede}</p>
          <McpConnect initial={tokens} endpoint={`${origin}/api/mcp`} locale={locale} copy={p.connect} />
        </section>
      </>}
    </>);
  }
  // A revoked supplier may apply again: show that application's state next to their read-only records.
  // A decline from before the supplier row existed belongs to an earlier history, not this one.
  const reviewing = application?.status === 'submitted' ? application : null;
  const declined = application?.status === 'declined' && (!creator || new Date(application.createdAt) > new Date(creator.registeredAt)) ? application : null;
  const reviewingCard = reviewing && <section data-creator-application-state="submitted" className={PANEL}>
    <h2 className="text-xl font-semibold">{t.reviewingTitle}</h2>
    <p className="text-sm leading-relaxed opacity-70">{t.reviewingBody}</p>
    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
      <dt className="opacity-60">{t.fieldName}</dt><dd className="break-words">{reviewing.displayName}</dd>
      <dt className="opacity-60">{t.fields.portfolioUrl}</dt><dd className="break-all">{reviewing.portfolioUrl}</dd>
      <dt className="opacity-60">{t.fieldMediums}</dt>
      <dd>{reviewing.mediums.map((medium) => dict.community[medium]).join(' · ')}</dd>
      {reviewing.sampleCount > 0 && <>
        <dt className="opacity-60">{t.fields.samples}</dt>
        <dd>{reviewing.sampleCount}</dd>
      </>}
    </dl>
    <p className="text-xs opacity-60">{interpolate(t.sentOn, { date: formatDate(reviewing.createdAt, locale) })}</p>
  </section>;
  const declinedCard = declined && <section data-creator-application-state="declined" className={PANEL}>
    <h2 className="text-xl font-semibold">{t.declinedTitle}</h2>
    {note(declined.decisionNote)}
    {declined.decidedAt ? <p className="text-xs opacity-60">{formatDate(declined.decidedAt, locale)}</p> : null}
    {access.applications ? <><a href={CREATOR_APPLY_PATH} className={BUTTON}>{t.reapply} →</a><p className="text-xs opacity-60">{t.reapplyLimit}</p></> : null}
  </section>;

  if (creator) return shell('revoked', <>
    <section className={PANEL}>
      <h2 className="text-xl font-semibold">{t.revokedTitle}</h2>
      <p className="text-sm leading-relaxed opacity-70">{interpolate(t.revokedBody, { email: BUSINESS.email })}</p>
      {access.applications && !reviewing && !declined ? <a href={CREATOR_APPLY_PATH} className={BUTTON}>{t.reapply} →</a> : null}
    </section>
    {reviewingCard}{declinedCard}
    {records}
  </>);
  if (reviewingCard) return shell('submitted', reviewingCard);
  if (openMaker) {
    return shell('open_maker', <>
      {declinedCard}
      <OpenMakerCard locale={locale} workspaceHref={CREATOR_WORKSPACE_PATH} copy={t.openMaker} />
      {data.formats.length > 0 ? records : null}
    </>);
  }
  if (declinedCard) return shell('declined', declinedCard);
  return shell('none', access.applications ? <section className={PANEL}>
    <p className="text-base leading-relaxed">{t.notApplied}</p>
    <div className="flex flex-wrap items-center gap-4"><a href={CREATOR_APPLY_PATH} className={BUTTON}>{t.cta} →</a><a href={creatorProgramHref(locale)} className={BUTTON_OUTLINE}>{t.programLink}</a></div>
  </section> : <p role="status">{t.unavailable}</p>);
}
