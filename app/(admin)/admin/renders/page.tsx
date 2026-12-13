import { requireAdmin } from "@/lib/auth/viewer";
import { getSqlRunner } from "@/lib/db/connect";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { getLocaleFromHeaders } from "@/lib/i18n/server";
import { interpolate } from "@/lib/i18n/format";
import { AdminShell } from "@/components/admin/chrome";
import {
  AdminPageHeader,
  AdminTable,
  FilterPills,
  Pager,
  StatusPill,
} from "@/components/admin/patterns";
import {
  RENDER_ERROR_GROUPS,
  RENDER_MEDIA,
  RENDER_PAGE_SIZE,
  RENDER_STATUSES,
  loadRenderBoard,
  paymentTone,
  renderBoardFilter,
  renderBoardHref,
  renderTone,
} from "@/lib/admin/render-board";
import { formatAdminTime, formatCount, formatDuration, formatKrw, formatUsd, shortId } from "@/lib/admin/format";
import { CopyIdButton } from "@/components/admin/copy-text-button";

/**
 * `/admin/renders` — the render board (docs/ADMIN.md §7.1, PLATFORM-2.0 §10). Every render, newest
 * first, with its status, time, provider cost, the payment behind it and why it failed. Filters are
 * links and a GET form, so a filtered board is a URL an operator can send. Read-only.
 */
export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

export default async function RenderBoardPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  // The layout's check is not enough on its own: a client navigation request can ask for this page
  // segment alone, and then the layout does not run. Every admin page verifies the admin itself.
  await requireAdmin();
  const [locale, params, sql] = await Promise.all([getLocaleFromHeaders(), searchParams, getSqlRunner()]);
  const dict = getDictionary(locale);
  const a = dict.admin;
  const c = dict.adminConsole;
  const r = c.renders;
  const filter = renderBoardFilter(params);
  const board = sql === null ? null : await loadRenderBoard(sql, filter);

  const allCount = board ? Object.values(board.byStatus).reduce((sum, n) => sum + n, 0) : 0;
  const first = board && board.total > 0 ? (filter.page - 1) * RENDER_PAGE_SIZE + 1 : 0;
  const last = board ? Math.min(filter.page * RENDER_PAGE_SIZE, board.total) : 0;

  return (
    <AdminShell dict={a} locale={locale} active="renders">
      <AdminPageHeader
        title={r.title}
        {...(board ? { count: formatCount(board.total, locale), countLabel: interpolate(r.count, { count: formatCount(board.total, locale) }) } : {})}
        lede={r.lede}
      />

      {board === null ? (
        <p role="status" className="admin-notice">
          {dict.adminWorkflow.unavailable}
        </p>
      ) : (
        <section className="admin-section" data-admin-render-board aria-label={r.title}>
          <div className="admin-stats" data-admin-render-summary>
            {(
              [
                [
                  r.summary.week,
                  [
                    [r.summary.recent, formatCount(board.summary.recent, locale), renderBoardHref(filter, { status: null })],
                    [r.summary.failed, formatCount(board.summary.failed, locale), renderBoardHref(filter, { status: "failed" })],
                    [r.summary.revenueKrw, formatKrw(board.summary.recentPaidKrw, locale), "/admin/payments?status=paid"],
                    [r.summary.cost, formatUsd(board.summary.costUsd), null],
                  ],
                ],
                [
                  r.summary.now,
                  [
                    [r.summary.held, formatCount(board.summary.held, locale), renderBoardHref(filter, { status: "held" })],
                    [r.summary.queued, formatCount(board.summary.queued, locale), renderBoardHref(filter, { status: "queued" })],
                    [r.summary.running, formatCount(board.summary.running, locale), renderBoardHref(filter, { status: "running" })],
                  ],
                ],
              ] as const
            ).map(([heading, stats]) => (
              <section key={heading} aria-label={heading}>
                <h2>{heading}</h2>
                <dl>
                  {stats.map(([label, value, href]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>
                        {href ? (
                          <a href={href} className="hover:underline">
                            {value}
                          </a>
                        ) : (
                          value
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>

          <div className="admin-toolbar">
            <FilterPills
              label={r.statusFilter}
              pills={[
                { key: "all", label: c.list.all, href: renderBoardHref(filter, { status: null }), count: formatCount(allCount, locale), current: filter.status === null },
                ...RENDER_STATUSES.map((status) => ({
                  key: status,
                  label: a.renderStatuses[status],
                  href: renderBoardHref(filter, { status }),
                  count: formatCount(board.byStatus[status], locale),
                  current: filter.status === status,
                })),
              ]}
            />
            <FilterPills
              label={r.mediumFilter}
              pills={[
                { key: "all-media", label: c.list.all, href: renderBoardHref(filter, { medium: null }), current: filter.medium === null },
                ...RENDER_MEDIA.map((medium) => ({
                  key: medium,
                  label: r.media[medium],
                  href: renderBoardHref(filter, { medium }),
                  current: filter.medium === medium,
                })),
              ]}
            />
            <div data-render-error-filters>
              <FilterPills
                label={r.errorGroupFilter}
                pills={[
                  {
                    key: "all-errors",
                    label: r.errorGroups.all,
                    href: renderBoardHref(filter, { errorGroup: null }),
                    current: filter.errorGroup === null,
                  },
                  ...RENDER_ERROR_GROUPS.map((group) => ({
                    key: group,
                    label: r.errorGroups[group],
                    href: renderBoardHref(filter, { status: "failed", errorGroup: group }),
                    current: filter.errorGroup === group,
                  })),
                ]}
              />
            </div>
            <form method="get" action="/admin/renders" className="admin-search" role="search">
              {filter.status ? <input type="hidden" name="status" value={filter.status} /> : null}
              {filter.medium ? <input type="hidden" name="medium" value={filter.medium} /> : null}
              {filter.errorGroup ? <input type="hidden" name="error" value={filter.errorGroup} /> : null}
              <input
                type="search"
                name="q"
                defaultValue={filter.query}
                placeholder={r.searchPlaceholder}
                aria-label={c.list.search}
              />
              <button type="submit" className="admin-btn">
                {c.list.find}
              </button>
              {filter.query || filter.status || filter.medium || filter.errorGroup ? (
                <a href="/admin/renders" className="admin-btn">
                  {c.list.clear}
                </a>
              ) : null}
            </form>
          </div>

          <AdminTable
            caption={r.title}
            empty={allCount === 0 ? r.emptyAll : r.empty}
            columns={[
              { key: "created", label: r.columns.created },
              { key: "template", label: r.columns.template },
              { key: "account", label: r.columns.account },
              { key: "engine", label: r.columns.engine },
              { key: "status", label: r.columns.status },
              { key: "payment", label: r.columns.payment },
              { key: "error", label: r.columns.error },
            ]}
            rows={board.rows.map((job) => {
              const title = (locale === "ko" ? job.templateTitleKo : null) ?? job.templateTitle ?? job.templateSlug;
              const durationText = formatDuration(job.startedAt ?? job.createdAt, job.finishedAt, locale);
              const costText = formatUsd(job.costUsd);
              const notifyText = r.notify[job.notifyStatus as keyof typeof r.notify] ?? job.notifyStatus;
              return {
                key: job.id,
                data: { "data-render-row": job.id, "data-status": job.status },
                cells: {
                  created: (
                    <span>
                      <span className="admin-nowrap">{formatAdminTime(job.createdAt, locale)}</span>
                      {durationText ? <span className="admin-cell-sub">{durationText}</span> : null}
                    </span>
                  ),
                  template: (
                    <div className="flex flex-col gap-0.5">
                      <a href={`/admin/renders/${job.id}`} className="admin-row-link">
                        <span>{title}</span>
                      </a>
                      <span className="admin-cell-sub flex flex-wrap items-center gap-1.5">
                        <span>{job.templateSlug}</span>
                        <span aria-hidden="true">·</span>
                        <CopyIdButton value={job.id} copyLabel={c.home.copyId} copiedLabel={c.home.copiedId} />
                      </span>
                    </div>
                  ),
                  account: (
                    <a href={`/admin/users?q=${shortId(job.userId)}`} className="admin-row-link" title={job.userId}>
                      <span>{job.userDisplayName ?? shortId(job.userId)}</span>
                      {job.userDisplayName ? <span className="admin-cell-sub">{shortId(job.userId)}</span> : null}
                    </a>
                  ),
                  engine: (
                    <span>
                      {job.engine}
                      <span className="admin-cell-sub">
                        {[
                          r.media[job.medium as "video" | "image"] ?? job.medium,
                          job.aspect,
                          job.resolution,
                          costText !== "—" ? costText : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                  ),
                  status: (
                    <span className="flex flex-col items-start gap-1">
                      <StatusPill tone={renderTone(job.status)}>{a.renderStatuses[job.status]}</StatusPill>
                      {job.feedbackStatus ? (
                        <a href={`/admin/renders/${job.id}#render-feedback`} className="admin-row-link">
                          <StatusPill tone={job.feedbackStatus === "new" ? "action" : "hold"}>
                            {interpolate(r.feedbackBadge, {
                              status:
                                a.feedbackStatuses[job.feedbackStatus as keyof typeof a.feedbackStatuses] ??
                                job.feedbackStatus,
                            })}
                          </StatusPill>
                        </a>
                      ) : null}
                    </span>
                  ),
                  payment: (
                    <span>
                      {job.paymentStatus ? (
                        job.paymentId ? (
                          <a href={`/admin/payments?q=${shortId(job.paymentId)}`} className="admin-row-link">
                            <StatusPill tone={paymentTone(job.paymentStatus, job.paymentFailure)}>
                              {c.payments.statuses[job.paymentStatus as keyof typeof c.payments.statuses] ?? job.paymentStatus}
                            </StatusPill>
                            <span className="admin-cell-sub">
                              {[
                                job.paymentAmountKrw !== null ? formatKrw(job.paymentAmountKrw, locale) : null,
                                r.kinds[job.kind],
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          </a>
                        ) : (
                          <>
                            <StatusPill tone={paymentTone(job.paymentStatus, job.paymentFailure)}>
                              {c.payments.statuses[job.paymentStatus as keyof typeof c.payments.statuses] ?? job.paymentStatus}
                            </StatusPill>
                            <span className="admin-cell-sub">{r.kinds[job.kind]}</span>
                          </>
                        )
                      ) : (
                        <span className="admin-cell-sub">{r.kinds[job.kind]}</span>
                      )}
                    </span>
                  ),
                  error: job.errorCode ? (
                    <span title={job.errorMessage ?? undefined}>
                      <code>{job.errorCode}</code>
                      {job.errorMessage ? <span className="admin-cell-sub">{job.errorMessage.slice(0, 80)}</span> : null}
                      <span className="admin-cell-sub">{r.columns.notify}: {notifyText}</span>
                    </span>
                  ) : (
                    <span className="admin-cell-sub">{r.columns.notify}: {notifyText}</span>
                  ),
                },
              };
            })}
          />

          {board.total > 0 ? (
            <Pager
              label={c.list.pages}
              summary={interpolate(c.list.range, {
                from: formatCount(first, locale),
                to: formatCount(last, locale),
                total: formatCount(board.total, locale),
              })}
              prev={filter.page > 1 ? renderBoardHref(filter, { page: filter.page - 1 }) : null}
              next={last < board.total ? renderBoardHref(filter, { page: filter.page + 1 }) : null}
              prevLabel={c.list.prev}
              nextLabel={c.list.next}
            />
          ) : null}
        </section>
      )}
    </AdminShell>
  );
}
