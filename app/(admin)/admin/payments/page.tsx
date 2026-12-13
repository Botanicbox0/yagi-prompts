import { requireAdmin } from "@/lib/auth/viewer";
import { getSqlRunner } from "@/lib/db/connect";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { getLocaleFromHeaders } from "@/lib/i18n/server";
import { interpolate } from "@/lib/i18n/format";
import { getTossGateway } from "@/lib/billing/toss-gateway";
import { AdminShell, BUTTON, BUTTON_PRIMARY, Field, INPUT, OpForm, OutcomeBanner, Panel } from "@/components/admin/chrome";
import { AdminPageHeader, AdminTable, FilterPills, MetricStrip, Pager, StatusPill } from "@/components/admin/patterns";
import {
  PAYMENT_PAGE_SIZE,
  PAYMENT_STATUS_FILTERS,
  loadPaymentLedger,
  loadRecentRecheckCandidates,
  paymentLedgerFilter,
  paymentLedgerHref,
  paymentTone,
  type PaymentEnvironment,
} from "@/lib/admin/render-board";
import { formatAdminTime, formatCount, formatKrw, formatUsd, shortId } from "@/lib/admin/format";
import { CopyIdButton } from "@/components/admin/copy-text-button";

/**
 * `/admin/payments` — full single-payment ledger & Toss check (docs/ADMIN.md §7.2, docs/PLATFORM-2.0.md §2.3).
 *
 * Scoped to the deployment's own Toss environment by default (`live` vs `test`), with filters for
 * status (`all`, `manual`, `paid`, `refund_pending`, `refunded`, `failed`, `pending`) and search by
 * order name, template, user name, or UUID prefix. Supports `billing.payment.recheck` for orders in
 * the active deployment environment.
 */
export const dynamic = "force-dynamic";

function one(params: Record<string, string | string[] | undefined>, key: string): string | undefined {
  const value = params[key];
  return typeof value === "string" ? value : undefined;
}

function activeGatewayKind(): PaymentEnvironment | null {
  try {
    return getTossGateway()?.kind ?? null;
  } catch {
    return null;
  }
}

export default async function PaymentChecksPage(props?: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  // The layout's check is not enough on its own: a client navigation request can ask for this page
  // segment alone, and then the layout does not run. Every admin page verifies the admin itself.
  await requireAdmin();
  const [locale, sql, query] = await Promise.all([
    getLocaleFromHeaders(),
    getSqlRunner(),
    props?.searchParams ? props.searchParams : Promise.resolve({}),
  ]);
  const dict = getDictionary(locale);
  const a = dict.admin;
  const c = dict.adminConsole;
  const p = c.payments;

  const filter = paymentLedgerFilter(query);
  const otherEnv = filter.defaultEnvironment === "live" ? "test" : "live";
  const currentHref = paymentLedgerHref(filter);
  const gatewayKind = activeGatewayKind();

  const [ledger, recheckCandidates] =
    sql === null
      ? [null, []]
      : await Promise.all([
          loadPaymentLedger(sql, filter),
          gatewayKind !== null ? loadRecentRecheckCandidates(sql, gatewayKind, 6) : Promise.resolve([]),
        ]);
  const pillOrder = [filter.defaultEnvironment, otherEnv] as const;
  const first = ledger && ledger.total > 0 ? (filter.page - 1) * PAYMENT_PAGE_SIZE + 1 : 0;
  const last = ledger ? Math.min(filter.page * PAYMENT_PAGE_SIZE, ledger.total) : 0;

  return (
    <AdminShell dict={a} locale={locale} active="payments">
      <AdminPageHeader
        title={p.title}
        {...(ledger
          ? {
              count: formatCount(ledger.total, locale),
              countLabel: interpolate(c.home.waiting, { count: formatCount(ledger.total, locale) }),
            }
          : {})}
        lede={p.lede}
        actions={
          <StatusPill tone={filter.defaultEnvironment === "live" ? "action" : "hold"}>
            {interpolate(p.currentEnvBadge, { env: p.environments[filter.defaultEnvironment] })}
          </StatusPill>
        }
      />

      <OutcomeBanner
        dict={a}
        ok={one(query, "ok")}
        err={one(query, "err")}
        detail={one(query, "detail")}
      />

      <div
        data-payment-env-banner={filter.defaultEnvironment}
        role="status"
        className={
          filter.defaultEnvironment === "live"
            ? "mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#09090b] bg-[#09090b] px-4 py-2.5 text-[13px] font-medium text-white"
            : "mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-amber-400 bg-amber-50 px-4 py-2.5 text-[13px] font-medium text-amber-950"
        }
      >
        <span>
          {filter.defaultEnvironment === "live" ? p.envBannerLive : p.envBannerTest}
        </span>
      </div>

      {ledger ? (
        <div data-admin-payment-summary>
          <MetricStrip
            label={p.title}
            items={[
              {
                key: "revenue7d",
                label: p.summary.revenue7d,
                href: paymentLedgerHref(filter, { status: "paid" }),
                value: formatKrw(ledger.summary.recent7dPaidAmountKrw, locale),
                sub: interpolate(p.summary.countSuffix, {
                  count: formatCount(ledger.summary.recent7dPaidCount, locale),
                }),
                tone: ledger.summary.recent7dPaidCount > 0 ? "action" : undefined,
              },
              {
                key: "revenueTotal",
                label: p.summary.revenueTotal,
                href: paymentLedgerHref(filter, { status: "paid" }),
                value: formatKrw(ledger.summary.paidAmountKrw, locale),
                sub: interpolate(p.summary.countSuffix, {
                  count: formatCount(ledger.summary.paidCount, locale),
                }),
              },
              {
                key: "refunded",
                label: p.summary.refunded,
                href: paymentLedgerHref(filter, { status: "refunded" }),
                value: formatKrw(ledger.summary.refundedAmountKrw, locale),
                sub: interpolate(p.summary.countSuffix, {
                  count: formatCount(ledger.summary.refundedCount, locale),
                }),
              },
              {
                key: "manual",
                label: p.summary.manual,
                href: paymentLedgerHref(filter, { status: "manual" }),
                value: interpolate(p.summary.countSuffix, {
                  count: formatCount(ledger.summary.manualCount, locale),
                }),
                tone: ledger.summary.manualCount > 0 ? "action" : "done",
              },
            ]}
          />
        </div>
      ) : null}

      <div className="admin-toolbar">
        <FilterPills
          label={p.envFilterLabel}
          pills={pillOrder.map((env) => ({
            key: env,
            label: p.environments[env],
            href: paymentLedgerHref(filter, { environment: env }),
            ...(ledger ? { count: formatCount(ledger.byEnvironment[env], locale) } : {}),
            current: filter.environment === env,
          }))}
        />

        <FilterPills
          label={p.statusFilter}
          pills={PAYMENT_STATUS_FILTERS.map((status) => ({
            key: status,
            label: p.filters[status],
            href: paymentLedgerHref(filter, { status }),
            ...(ledger ? { count: formatCount(ledger.byStatus[status], locale) } : {}),
            current: filter.status === status,
          }))}
        />

        <form method="get" action="/admin/payments" className="admin-search" role="search">
          {filter.environment !== filter.defaultEnvironment ? (
            <input type="hidden" name="env" value={filter.environment} />
          ) : null}
          {filter.status !== "all" ? <input type="hidden" name="status" value={filter.status} /> : null}
          <input
            type="search"
            name="q"
            defaultValue={filter.query}
            placeholder={p.searchPlaceholder}
            aria-label={c.list.search}
          />
          <button type="submit" className="admin-btn">
            {c.list.find}
          </button>
          {filter.query || filter.status !== "all" ? (
            <a href={paymentLedgerHref(filter, { query: "", status: "all" })} className="admin-btn">
              {c.list.clear}
            </a>
          ) : null}
        </form>
      </div>

      {filter.environment !== filter.defaultEnvironment ? (
        <p role="status" className="admin-notice" data-admin-payments-other-env>
          {p.otherEnvNotice}
        </p>
      ) : null}

      {ledger === null ? (
        <p role="status" className="admin-notice">
          {dict.adminWorkflow.unavailable}
        </p>
      ) : (
        <section className="admin-section" data-admin-payments={ledger.rows.length} aria-label={p.title}>
          <AdminTable
            caption={p.title}
            empty={ledger.byStatus.all === 0 && !filter.query && filter.status === "all" ? p.emptyAll : p.empty}
            columns={[
              { key: "created", label: p.columns.created },
              { key: "order", label: p.columns.order },
              { key: "account", label: p.columns.account },
              { key: "amount", label: p.columns.amount, numeric: true },
              { key: "status", label: p.columns.status },
              { key: "render", label: p.columns.render },
              { key: "action", label: p.columns.action },
            ]}
            rows={ledger.rows.map((row) => {
              const reasonKey =
                row.failureCode && row.failureCode in p.reasons
                  ? (row.failureCode as keyof typeof p.reasons)
                  : null;
              const reason = reasonKey ? p.reasons[reasonKey] : null;
              const statusLabel = p.statuses[row.status as keyof typeof p.statuses] ?? row.status;
              const canRecheckRow =
                gatewayKind !== null &&
                row.environment === gatewayKind &&
                (row.hasPaymentKey || row.isManual);
              const metaParts = [
                row.templateSlug,
                p.environments[row.environment],
              ].filter(Boolean);
              const attemptsText =
                (row.refundAttempts ?? 0) > 0 || (row.fulfilAttempts ?? 0) > 0
                  ? interpolate(p.attempts, {
                      refund: String(row.refundAttempts ?? "—"),
                      fulfil: String(row.fulfilAttempts ?? "—"),
                    })
                  : null;

              return {
                key: row.id,
                data: {
                  "data-payment-row": row.id,
                  "data-status": row.status,
                  "data-environment": row.environment,
                  ...(row.failureCode ? { "data-reason": row.failureCode } : {}),
                },
                cells: {
                  created: <span className="admin-nowrap">{formatAdminTime(row.approvedAt ?? row.createdAt, locale)}</span>,
                  order: (
                    <div className="flex flex-col gap-0.5" title={row.id}>
                      <span>{row.orderName}</span>
                      <span className="admin-cell-sub flex flex-wrap items-center gap-1.5">
                        <span>{metaParts.join(" · ")}</span>
                        <span aria-hidden="true">·</span>
                        <CopyIdButton value={row.id} copyLabel={c.home.copyId} copiedLabel={c.home.copiedId} />
                      </span>
                    </div>
                  ),
                  account: row.userId ? (
                    <a
                      href={`/admin/users?q=${shortId(row.userId)}`}
                      className="admin-row-link"
                      title={row.userId}
                    >
                      <span>{row.userDisplayName ?? shortId(row.userId)}</span>
                      {row.userDisplayName ? <span className="admin-cell-sub">{shortId(row.userId)}</span> : null}
                    </a>
                  ) : (
                    "—"
                  ),
                  amount: (
                    <div className="flex flex-col gap-0.5 tabular-nums">
                      <span>{formatKrw(row.amountKrw, locale)}</span>
                      {row.renderCostUsd !== null ? (
                        <span className="admin-cell-sub" data-payment-unit-cost={row.id}>
                          {interpolate(p.providerCostSub, { usd: formatUsd(row.renderCostUsd) })}
                        </span>
                      ) : null}
                    </div>
                  ),
                  status: (
                    <span>
                      <StatusPill tone={paymentTone(row.status, row.isManual ? row.failureCode : null)}>
                        {row.isManual && reason ? reason.label : statusLabel}
                      </StatusPill>
                      {row.isManual && reason ? (
                        <span className="admin-cell-sub admin-cell-wrap">{reason.hint}</span>
                      ) : row.failureCode ? (
                        <span className="admin-cell-sub">
                          <code>{row.failureCode}</code>
                        </span>
                      ) : null}
                      {attemptsText ? <span className="admin-cell-sub">{attemptsText}</span> : null}
                    </span>
                  ),
                  render: row.renderId ? (
                    <a href={`/admin/renders/${row.renderId}`} className="admin-row-link" title={row.renderId}>
                      <span>{shortId(row.renderId)}</span>
                      {row.renderStatus ? (
                        <span className="admin-cell-sub">
                          {a.renderStatuses[row.renderStatus as keyof typeof a.renderStatuses] ?? row.renderStatus}
                        </span>
                      ) : null}
                    </a>
                  ) : (
                    p.noRender
                  ),
                  action: canRecheckRow ? (
                    <OpForm op="billing.payment.recheck" back={currentHref}>
                      <input type="hidden" name="paymentId" value={row.id} />
                      <button type="submit" className={BUTTON} data-size="sm" data-payment-recheck={row.id}>
                        {p.recheckButton}
                      </button>
                    </OpForm>
                  ) : (
                    <span className="admin-cell-sub">
                      {gatewayKind === null
                        ? p.recheckUnavailable
                        : row.environment !== gatewayKind
                          ? p.recheckOtherEnv
                          : "—"}
                    </span>
                  ),
                },
              };
            })}
          />

          {ledger.total > 0 ? (
            <Pager
              label={c.list.pages}
              summary={interpolate(c.list.range, {
                from: formatCount(first, locale),
                to: formatCount(last, locale),
                total: formatCount(ledger.total, locale),
              })}
              prev={filter.page > 1 ? paymentLedgerHref(filter, { page: filter.page - 1 }) : null}
              next={last < ledger.total ? paymentLedgerHref(filter, { page: filter.page + 1 }) : null}
              prevLabel={c.list.prev}
              nextLabel={c.list.next}
            />
          ) : null}
        </section>
      )}

      {sql !== null && gatewayKind !== null ? (
        <Panel title={p.recheckByIdHeading} id="payment-recheck">
          <p className="admin-lede">{p.recheckByIdHint}</p>
          <div
            data-payment-quick-recheck
            className="mt-4 rounded-[10px] border border-[var(--admin-line)] bg-[var(--admin-surface-subtle,#f6f6f7)] p-3.5"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-[13px] font-semibold text-[var(--admin-ink)]">{p.quickRecheckHeading}</h3>
              <span className="text-[11.5px] text-[var(--admin-muted)]">{p.quickRecheckHint}</span>
            </div>
            {recheckCandidates.length === 0 ? (
              <p className="mt-2 text-[12px] text-[var(--admin-muted)]">{p.quickRecheckEmpty}</p>
            ) : (
              <ul className="mt-3 flex flex-col divide-y divide-[var(--admin-line)] rounded-[8px] border border-[var(--admin-line)] bg-white">
                {recheckCandidates.map((item) => (
                  <li
                    key={item.id}
                    data-quick-recheck-row={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-[12.5px]"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <StatusPill tone={paymentTone(item.status, item.isManual ? item.failureCode : null)}>
                        {p.statuses[item.status as keyof typeof p.statuses] ?? item.status}
                      </StatusPill>
                      <span className="font-medium text-[var(--admin-ink)]">{item.orderName}</span>
                      <span className="tabular-nums text-[var(--admin-muted)]">{formatKrw(item.amountKrw, locale)}</span>
                      <code className="text-[11px] text-[var(--admin-muted)]">{shortId(item.id)}</code>
                      {item.failureCode ? (
                        <code className="text-[11px] text-[var(--admin-muted)]">{item.failureCode}</code>
                      ) : null}
                      {item.renderStatus ? (
                        <span className="text-[11px] text-[var(--admin-muted)]">
                          · {a.renderStatuses[item.renderStatus as keyof typeof a.renderStatuses] ?? item.renderStatus}
                        </span>
                      ) : null}
                    </div>
                    <OpForm op="billing.payment.recheck" back={currentHref}>
                      <input type="hidden" name="paymentId" value={item.id} />
                      <button type="submit" className={BUTTON} data-size="sm">
                        {p.recheckButton}
                      </button>
                    </OpForm>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <OpForm op="billing.payment.recheck" back={currentHref} className="mt-4 flex flex-wrap items-end gap-3">
            <div className="min-w-[260px] flex-1">
              <Field label={p.recheckByIdLabel}>
                <input
                  type="text"
                  name="paymentId"
                  required
                  pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
                  placeholder={p.recheckByIdPlaceholder}
                  className={INPUT}
                />
              </Field>
            </div>
            <button type="submit" className={BUTTON_PRIMARY}>
              {p.recheckByIdSubmit}
            </button>
          </OpForm>
        </Panel>
      ) : null}
    </AdminShell>
  );
}
