import { requireAdmin } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { getLocaleFromHeaders } from '@/lib/i18n/server';
import { listCompanyMakers } from '@/lib/makers/company';
import { adminMediaPath, promptAdminRef } from '@/lib/media/admin-authorize';
import { loadAllPrompts, loadTrashedPrompts, type PromptRow } from '@/lib/prompts/repo';
import { loadOverLimitTemplates } from '@/lib/prompts/prompt-length';
import { loadTemplateQcSummaryMap } from '@/lib/prompts/qc-versions';
import { parsePromptMedia } from '@/lib/prompts/schemas';
import { daysUntilPurge, PROMPT_TRASH_GRACE_DAYS } from '@/lib/prompts/trash';
import { recipeSchemaReady } from '@/lib/recipes/repo';
import { publicHref, requestSurface } from '@/lib/routing/request-surface';
import {
  ADMIN_PROMPTS_PATH,
  ADMIN_PROMPTS_QC_PATH,
  ADMIN_PROMPT_NEW_PATH,
  adminPromptInspectPath,
  adminPromptPath,
} from '@/lib/prompts/links';
import { AdminShell, BUTTON, OpForm, OutcomeBanner } from '@/components/admin/chrome';
import { AdminPageHeader } from '@/components/admin/patterns';
import { formatCount, formatDate, interpolate } from '@/lib/i18n/format';
import { CompanyMakerPicker } from '@/components/admin/company-maker-picker';
import { AdminPosterFrame } from '@/components/admin/poster-frame';
import { PromptCard } from '@/components/admin/prompt-fields';

/**
 * `/admin/prompts` — the BOARD (rebuilt 2026-08-15).
 *
 * Founder direction, with a reference screenshot: "관리자 페이지에서 프롬프트 등록하는 거 방식
 * 불편함. 내가 스크롤 계속 내려서 추가 등록해야 해서… 지금 공개된 프롬프트 박스로 볼 수 있고 새로
 * 추가 가능한 구조."
 */
export const dynamic = 'force-dynamic';

type SearchParams = Record<string, string | string[] | undefined>;

const one = (params: SearchParams, key: string): string | undefined => {
  const value = params[key];
  return typeof value === 'string' ? value : undefined;
};

/** The tabs, in working order: what needs a decision first, then what is live, then 30-day trash. */
const TABS = ['all', 'pending', 'published', 'archived', 'rejected', 'trash'] as const;
type Tab = (typeof TABS)[number];

const MEDIA_FILTERS = ['all', 'video', 'image'] as const;
type MediumFilter = (typeof MEDIA_FILTERS)[number];

const SOURCE_FILTERS = ['all', 'yagi', 'community', 'featured'] as const;
type SourceFilter = (typeof SOURCE_FILTERS)[number];

function isTab(value: string | undefined): value is Tab {
  return value !== undefined && (TABS as readonly string[]).includes(value);
}

function isMediumFilter(value: string | undefined): value is MediumFilter {
  return value !== undefined && (MEDIA_FILTERS as readonly string[]).includes(value);
}

function isSourceFilter(value: string | undefined): value is SourceFilter {
  return value !== undefined && (SOURCE_FILTERS as readonly string[]).includes(value);
}

function inTab(row: PromptRow, tab: Tab): boolean {
  return tab === 'all' ? true : row.status === tab;
}

function inMedium(row: PromptRow, medium: MediumFilter): boolean {
  return medium === 'all' ? true : row.medium === medium;
}

function inSource(row: PromptRow, source: SourceFilter): boolean {
  if (source === 'all') return true;
  if (source === 'featured') return row.featured;
  return row.source === source;
}

/** Substring over the fields a moderator actually remembers: both titles, the slug, the handle. */
function matches(row: PromptRow, query: string): boolean {
  if (query === '') return true;
  const hay = [row.title, row.titleKo ?? '', row.slug, row.authorHandle ?? '']
    .join(' ')
    .toLowerCase();
  return hay.includes(query);
}

export default async function AdminPromptsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  // The layout's check is not enough on its own: a client navigation request can ask for this page
  // segment alone, and then the layout does not run. Every admin page verifies the admin itself.
  await requireAdmin();
  const [locale, params, sql, surface] = await Promise.all([
    getLocaleFromHeaders(),
    searchParams,
    getSqlRunner(),
    requestSurface().catch(() => ({ admin: false, brand: false, workspace: false, origin: null })),
  ]);
  const dict = getDictionary(locale);
  const a = dict.admin;
  const c = dict.adminConsole;
  const [rows, trashedRows, companyMakers, qcSummaryMap] = await Promise.all([
    sql === null ? Promise.resolve<PromptRow[]>([]) : loadAllPrompts(sql),
    sql === null ? Promise.resolve<PromptRow[]>([]) : loadTrashedPrompts(sql).catch(() => []),
    sql === null ? Promise.resolve([]) : listCompanyMakers(sql).catch(() => []),
    sql === null ? Promise.resolve(new Map()) : loadTemplateQcSummaryMap(sql).catch(() => new Map()),
  ]);
  const makerProfileBase = publicHref(`/${locale}/makers`, surface.admin);
  // Founder 2026-11-25: published templates with a Seedance 2.5 clip over 15,000 characters, found from lengths only.
  // A marker, not the gate: if the lengths cannot be read the list shows without it.
  const overLimit = sql === null ? new Map<string, number>() : await recipeSchemaReady(sql).then((ready) => loadOverLimitTemplates(sql, ready)).catch(() => new Map<string, number>());

  const rawTab = one(params, 'tab');
  const tab: Tab = isTab(rawTab) ? rawTab : 'all';
  const rawMedium = one(params, 'medium');
  const medium: MediumFilter = isMediumFilter(rawMedium) ? rawMedium : 'all';
  const rawSource = one(params, 'source');
  const source: SourceFilter = isSourceFilter(rawSource) ? rawSource : 'all';
  const query = (one(params, 'q') ?? '').trim().toLowerCase();

  const counts: Record<Tab, number> = {
    all: rows.length,
    pending: rows.filter((row) => row.status === 'pending').length,
    published: rows.filter((row) => row.status === 'published').length,
    archived: rows.filter((row) => row.status === 'archived').length,
    rejected: rows.filter((row) => row.status === 'rejected').length,
    trash: trashedRows.length,
  };
  const sourcePool = tab === 'trash' ? trashedRows : rows;
  const shown = sourcePool.filter(
    (row) =>
      (tab === 'trash' || inTab(row, tab)) &&
      inMedium(row, medium) &&
      inSource(row, source) &&
      matches(row, query)
  );

  const buildHref = (next: {
    tab?: Tab;
    medium?: MediumFilter;
    source?: SourceFilter;
  }) => {
    const t = next.tab ?? tab;
    const m = next.medium ?? medium;
    const s = next.source ?? source;
    const search = new URLSearchParams();
    if (t !== 'all') search.set('tab', t);
    if (m !== 'all') search.set('medium', m);
    if (s !== 'all') search.set('source', s);
    if (query !== '') search.set('q', query);
    const rest = search.toString();
    return rest === '' ? ADMIN_PROMPTS_PATH : `${ADMIN_PROMPTS_PATH}?${rest}`;
  };

  return (
    <AdminShell dict={a} locale={locale} active="prompts">
      <AdminPageHeader
        title={a.promptsHeading}
        count={formatCount(shown.length, locale)}
        countLabel={a.promptsCount.replace('{count}', String(shown.length))}
        lede={a.promptsLede}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <a href={ADMIN_PROMPTS_QC_PATH} data-prompts-qc-link className="admin-btn">
              {c.nav.promptsQc}
            </a>
            <a href={ADMIN_PROMPT_NEW_PATH} data-prompt-new className="admin-btn admin-btn-primary">
              + {a.promptsNew}
            </a>
          </div>
        }
      />

      <OutcomeBanner
        dict={a}
        {...(one(params, 'ok') ? { ok: one(params, 'ok')! } : {})}
        {...(one(params, 'err') ? { err: one(params, 'err')! } : {})}
        {...(one(params, 'detail') ? { detail: one(params, 'detail')! } : {})}
      />

      <CompanyMakerPicker
        mode="manager"
        initialMakers={companyMakers}
        makerProfileBase={makerProfileBase}
        labels={a.companyMakerManager}
      />

      <div className="admin-toolbar mt-6">
        <nav className="admin-filters" aria-label={a.promptsFilterLabel}>
          <ul>
            {TABS.map((value) => (
              <li key={value}>
                <a
                  href={buildHref({ tab: value })}
                  data-tab={value}
                  data-filter={value}
                  data-empty={counts[value] === 0 ? 'true' : undefined}
                  aria-current={value === tab ? 'true' : undefined}
                >
                  {a.promptTabs[value]}
                  <span className="admin-filter-count">{formatCount(counts[value], locale)}</span>
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <nav className="admin-filters" aria-label={c.prompts.mediumFilter}>
          <ul>
            {MEDIA_FILTERS.map((value) => (
              <li key={value}>
                <a
                  href={buildHref({ medium: value })}
                  data-medium-filter={value}
                  aria-current={value === medium ? 'true' : undefined}
                >
                  {value === 'all' ? c.list.all : a.templateMedia[value]}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <nav className="admin-filters" aria-label={c.prompts.sourceFilter}>
          <ul>
            {SOURCE_FILTERS.map((value) => (
              <li key={value}>
                <a
                  href={buildHref({ source: value })}
                  data-source-filter={value}
                  aria-current={value === source ? 'true' : undefined}
                >
                  {c.prompts.sources[value]}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        {/* A GET form: the query lands in the URL, which is what makes a filtered board shareable
            and survivable across the redirect every mutation performs. */}
        <form method="get" action={ADMIN_PROMPTS_PATH} className="admin-search" role="search">
          {tab !== 'all' && <input type="hidden" name="tab" value={tab} />}
          {medium !== 'all' && <input type="hidden" name="medium" value={medium} />}
          {source !== 'all' && <input type="hidden" name="source" value={source} />}
          <input
            type="search"
            name="q"
            defaultValue={query}
            placeholder={a.promptsSearch}
            aria-label={a.promptsSearch}
          />
          <button type="submit" className="admin-btn">
            {c.list.find}
          </button>
          {(query !== '' || tab !== 'all' || medium !== 'all' || source !== 'all') && (
            <a href={ADMIN_PROMPTS_PATH} className="admin-btn">
              {c.list.clear}
            </a>
          )}
        </form>
      </div>

      {tab === 'trash' && (
        <p data-prompt-trash-banner className="mt-3 rounded-[10px] border border-hairline px-3.5 py-2.5 text-[13px] opacity-80">
          {interpolate(a.promptTrash.trashBanner, { days: PROMPT_TRASH_GRACE_DAYS })}
        </p>
      )}

      {shown.length === 0 ? (
        <p className="admin-empty mt-6">
          {tab === 'trash' ? a.promptTrash.trashEmpty : rows.length === 0 ? a.publishedEmpty : a.promptsNoMatch}
        </p>
      ) : tab === 'trash' ? (
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shown.map((row) => {
            const media = parsePromptMedia(row.media);
            const poster = media.poster ? adminMediaPath(promptAdminRef(row.id, 'poster')) : null;
            const titleText = row.titleKo || row.title;
            const daysLeft = daysUntilPurge(row.purgeAfter);
            const priorLabel = row.deletedFromStatus ? a.statusLabels[row.deletedFromStatus] : a.statusLabels.archived;
            return (
              <li
                key={row.id}
                data-prompt-trash-card={row.id}
                data-trash-slug={row.slug}
                className="flex flex-col overflow-hidden rounded-[14px] bg-white shadow-[var(--admin-ring)]"
              >
                <a href={adminPromptPath(row.id)} className="block border-b border-hairline bg-black">
                  {poster ? (
                    <AdminPosterFrame src={poster} focus={media.posterFocus} />
                  ) : (
                    <div className="flex aspect-square items-center justify-center overflow-hidden">
                      <span className="px-4 text-center font-mono text-[0.7rem] break-all text-white/45">
                        {row.slug || row.id.slice(0, 8)}
                      </span>
                    </div>
                  )}
                </a>
                <div className="flex flex-1 flex-col gap-2 p-3.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
                    <span data-trash-days={daysLeft} className="admin-pill" data-tone="fail">
                      {interpolate(a.promptTrash.daysRemaining, { days: daysLeft })}
                    </span>
                    <span className="admin-pill" data-tone="hold">
                      {priorLabel}
                    </span>
                  </div>
                  <a href={adminPromptPath(row.id)} className="text-[13.5px] font-semibold leading-snug break-words text-[var(--admin-ink)]">
                    {titleText}
                  </a>
                  <p className="text-[11.5px] text-[var(--admin-muted)] tabular-nums">
                    {interpolate(a.promptTrash.deletedAt, { date: formatDate(row.deletedAt, locale) ?? '—' })}
                    {' · '}
                    {interpolate(a.promptTrash.purgeAfter, { date: formatDate(row.purgeAfter, locale) ?? '—' })}
                  </p>
                  <div className="mt-auto border-t border-[var(--admin-line)] pt-2.5">
                    <OpForm op="prompt.restore" back={`${ADMIN_PROMPTS_PATH}?tab=trash`}>
                      <input type="hidden" name="id" value={row.id} />
                      <button type="submit" data-prompt-restore={row.slug} className={BUTTON}>
                        {a.promptTrash.restoreButton}
                      </button>
                    </OpForm>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shown.map((row) => (
            <PromptCard
              key={row.id}
              row={row}
              dict={dict}
              href={adminPromptPath(row.id)}
              inspectHref={adminPromptInspectPath(row.id)}
              qcSummary={qcSummaryMap.get(row.id)}
              locale={locale}
              {...(overLimit.has(row.id) ? { overLimit: overLimit.get(row.id)! } : {})}
            />
          ))}
        </ul>
      )}
    </AdminShell>
  );
}
