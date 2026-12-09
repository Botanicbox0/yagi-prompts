import { getSqlRunner } from "@/lib/db/connect";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { getLocaleFromHeaders } from "@/lib/i18n/server";
import { interpolate } from "@/lib/i18n/format";
import { requireAdmin } from "@/lib/auth/viewer";
import { AdminShell } from "@/components/admin/chrome";
import { AdminPageHeader, MetricStrip, QueueCard } from "@/components/admin/patterns";
import { AdminQuickSearch } from "@/components/admin/admin-quick-search";
import { ADMIN_PROMPTS_PATH, ADMIN_PROMPTS_QC_PATH, ADMIN_PROMPT_NEW_PATH } from "@/lib/prompts/links";
import { formatCount, formatKrw } from "@/lib/admin/format";
import {
  ADMIN_QUEUE_GROUPS,
  adminNextActions,
  adminQueueStates,
  type AdminQueueGroup,
} from "@/lib/admin/queues";
import { loadAdminQueues } from "@/lib/admin/queue-load";

/**
 * `/admin` — the queue & business pulse (docs/ADMIN.md §2.2).
 * Shows 7d revenue/renders/open-inquiries/users at a glance when connected, urgent action queues
 * across all domains first, and active customer/brand queues before folded dormant queues.
 */
export const dynamic = "force-dynamic";

const ACTIVE_QUEUE_GROUPS: readonly AdminQueueGroup[] = ["customers", "brands"];
const DORMANT_QUEUE_GROUPS: readonly AdminQueueGroup[] = ADMIN_QUEUE_GROUPS.filter(
  (group) => !ACTIVE_QUEUE_GROUPS.includes(group),
);

export default async function AdminHomePage() {
  const [locale, sql, viewer] = await Promise.all([
    getLocaleFromHeaders(),
    getSqlRunner(),
    requireAdmin(),
  ]);
  const dict = getDictionary(locale);
  const a = dict.admin;
  const w = dict.adminWorkflow;
  const c = dict.adminConsole;

  const loaded = sql === null ? null : await loadAdminQueues(sql, viewer, new Date());
  const counts = loaded?.counts ?? {};
  const pulse = loaded?.pulse ?? null;
  const next = adminNextActions(counts);
  const states = adminQueueStates(counts);
  const waiting = next.reduce((sum, queue) => sum + queue.count, 0);
  const risk = loaded?.risk ?? null;
  const waitingText = interpolate(c.home.waiting, { count: waiting.toLocaleString(locale) });

  const openInquiriesCount =
    counts.feedback === undefined && counts.inquiries === undefined && counts.supportAwaitingReply === undefined
      ? null
      : (counts.feedback ?? 0) + (counts.inquiries ?? 0) + (counts.supportAwaitingReply ?? 0);

  const dormantStates = states.filter((state) => DORMANT_QUEUE_GROUPS.includes(state.group));
  const dormantWaiting = dormantStates.reduce((sum, state) => sum + (state.count ?? 0), 0);
  const dormantHasActivity = dormantStates.some((state) => state.count === null || state.count > 0);

  const riskNotes =
    risk === null
      ? []
      : !risk.ready
        ? [w.riskUnavailable]
        : [
            ...(!risk.enabled ? [w.riskDisabled] : []),
            ...(risk.enabled && risk.workerUnavailable ? [w.riskWorker] : []),
            ...(risk.dead > 0 ? [interpolate(w.riskDead, { count: risk.dead.toLocaleString(locale) })] : []),
          ];

  return (
    <AdminShell dict={a} locale={locale} active="home">
      <AdminPageHeader
        title={c.home.title}
        {...(sql !== null && waiting > 0
          ? { count: waiting.toLocaleString(locale), countLabel: waitingText }
          : {})}
        lede={c.home.lede}
        actions={
          // Discoverability (2026-09-25): keep template registration beside daily management & QC shortcuts.
          <div data-admin-template-actions className="admin-action-row">
            <a href={ADMIN_PROMPT_NEW_PATH} data-admin-new-template className="admin-btn admin-btn-primary">
              + {a.promptsNew}
            </a>
            <a href={ADMIN_PROMPTS_PATH} className="admin-btn">
              {a.dashTemplateManage}
            </a>
            <a href={ADMIN_PROMPTS_QC_PATH} className="admin-btn">
              {c.nav.promptsQc}
            </a>
            <details className="admin-overflow">
              <summary className="admin-btn cursor-pointer list-none">
                {c.home.shortcutsLabel} ▾
              </summary>
              <ul className="admin-overflow-menu">
                <li>
                  <a href="/admin/inquiries">{c.nav.inquiries}</a>
                </li>
                <li>
                  <a href="/admin/payments">{c.nav.payments}</a>
                </li>
                <li>
                  <a href="/admin/meetings">{dict.campaignOpsV2.admin.meetingsNav}</a>
                </li>
                <li>
                  <a href="/admin/brand-workspace/templates">{dict.campaignOpsV2.admin.templatesNav}</a>
                </li>
              </ul>
            </details>
          </div>
        }
      />

      {sql !== null && pulse ? (
        <div data-admin-home-pulse>
          <MetricStrip
            label={c.home.pulse.heading}
            items={[
              {
                key: "revenue7d",
                label: c.home.pulse.revenue7d,
                href: "/admin/payments",
                value: pulse.recent7dPaidKrw !== null ? formatKrw(pulse.recent7dPaidKrw, locale) : c.home.unknown,
                sub:
                  pulse.totalPaidKrw !== null
                    ? interpolate(c.home.pulse.revenueSub, {
                        env: c.payments.environments[pulse.environment],
                        count: formatCount(pulse.recent7dPaidCount ?? 0, locale),
                        total: formatKrw(pulse.totalPaidKrw, locale),
                      })
                    : undefined,
                tone: (pulse.recent7dPaidCount ?? 0) > 0 ? "action" : undefined,
              },
              {
                key: "renders7d",
                label: c.home.pulse.renders7d,
                href: "/admin/renders",
                value:
                  pulse.recent7dRenders !== null
                    ? interpolate(c.home.pulse.renderCountSuffix, {
                        count: formatCount(pulse.recent7dRenders, locale),
                      })
                    : c.home.unknown,
                sub:
                  pulse.recent7dSucceeded !== null && pulse.recent7dFailed !== null
                    ? interpolate(c.home.pulse.rendersSub, {
                        ok: formatCount(pulse.recent7dSucceeded, locale),
                        failed: formatCount(pulse.recent7dFailed, locale),
                      })
                    : undefined,
                tone: (pulse.recent7dFailed ?? 0) > 0 ? "fail" : undefined,
              },
              {
                key: "openInquiries",
                label: c.home.pulse.openInquiries,
                href: "/admin/inquiries",
                value:
                  openInquiriesCount !== null
                    ? interpolate(c.home.pulse.inboxCountSuffix, {
                        count: formatCount(openInquiriesCount, locale),
                      })
                    : c.home.unknown,
                sub: interpolate(c.home.pulse.inquiriesSub, {
                  feedback: formatCount(counts.feedback ?? 0, locale),
                  brand: formatCount(counts.inquiries ?? 0, locale),
                  support: formatCount(counts.supportAwaitingReply ?? 0, locale),
                }),
                tone: (openInquiriesCount ?? 0) > 0 ? "action" : "done",
              },
              {
                key: "users",
                label: c.home.pulse.users,
                href: "/admin/users",
                value: pulse.totalUsers !== null ? formatCount(pulse.totalUsers, locale) : c.home.unknown,
                sub:
                  pulse.recent7dUsers !== null
                    ? interpolate(c.home.pulse.usersSub, {
                        recent: formatCount(pulse.recent7dUsers, locale),
                        paid: formatCount(pulse.paidUsers ?? 0, locale),
                      })
                    : undefined,
              },
            ]}
          />
        </div>
      ) : null}

      <AdminQuickSearch
        heading={c.home.quickSearchHeading}
        targetLabel={c.home.quickSearchTargetLabel}
        findLabel={c.list.find}
        targets={[
          {
            id: "renders",
            label: c.nav.renders,
            action: "/admin/renders",
            placeholder: c.home.quickSearchRenders,
          },
          {
            id: "payments",
            label: c.nav.payments,
            action: "/admin/payments",
            placeholder: c.home.quickSearchPayments,
          },
          {
            id: "users",
            label: c.nav.users,
            action: "/admin/users",
            placeholder: c.home.quickSearchUsers,
          },
          {
            id: "prompts",
            label: c.nav.prompts,
            action: ADMIN_PROMPTS_PATH,
            placeholder: c.home.quickSearchPrompts,
          },
          {
            id: "inquiries",
            label: c.nav.inquiries,
            action: "/admin/inquiries",
            placeholder: c.home.quickSearchInquiries,
          },
        ]}
      />

      <section className="admin-section" data-admin-next-actions aria-labelledby="admin-next-heading">
        <h2 id="admin-next-heading">{c.home.nextHeading}</h2>
        {sql === null ? (
          <p role="status" className="admin-notice">
            {w.unavailable}
          </p>
        ) : next.length === 0 ? (
          <p className="admin-empty">{c.home.empty}</p>
        ) : (
          <ol className="admin-next-list">
            {next.map((queue) => (
              <li key={queue.key} data-admin-task={queue.key}>
                <div className="admin-next-text">
                  <h3>{w.tasks[queue.key].title}</h3>
                  <p>
                    {w.tasks[queue.key].hint}{" "}
                    <span className="admin-visually-hidden">
                      {interpolate(c.home.waiting, { count: queue.count.toLocaleString(locale) })}
                    </span>
                  </p>
                </div>
                <span className="admin-next-count" aria-hidden="true">
                  {queue.count.toLocaleString(locale)}
                </span>
                <a
                  href={queue.href}
                  className="admin-btn"
                  data-size="sm"
                >
                  {w.tasks[queue.key].action}
                </a>
              </li>
            ))}
          </ol>
        )}
      </section>

      {sql !== null && (
        <section className="admin-section" data-admin-queue-board aria-labelledby="admin-board-heading">
          <h2 id="admin-board-heading">{c.home.boardHeading}</h2>
          <div className="admin-board-grid">
            {ACTIVE_QUEUE_GROUPS.map((group) => (
              <QueueCard
                key={group}
                title={c.queueGroups[group]}
                locale={locale}
                collapseZero
                labels={{
                  clear: c.home.clear,
                  unknown: c.home.unknown,
                  unknownHint: c.home.unknownHint,
                  showZero: c.home.showZeroQueues,
                }}
                rows={states
                  .filter((state) => state.group === group)
                  .map((state) => ({
                    key: state.key,
                    label: c.queues[state.key],
                    href: state.href,
                    count: state.count,
                  }))}
              />
            ))}
          </div>

          <details
            className="admin-dormant-queues"
            data-admin-dormant-queues
            open={dormantHasActivity || undefined}
          >
            <summary>
              <span>{c.home.dormantQueuesHeading}</span>
              <span className="admin-count-chip">
                {dormantWaiting > 0
                  ? interpolate(c.home.waiting, { count: dormantWaiting.toLocaleString(locale) })
                  : c.home.clear}
              </span>
            </summary>
            <div className="divide-y divide-[var(--admin-line)]">
              {DORMANT_QUEUE_GROUPS.map((group) => (
                <div key={group} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[12.5px]">
                  <span className="font-semibold text-[var(--admin-ink)]">{c.queueGroups[group]}</span>
                  <div className="flex flex-wrap items-center gap-3">
                    {states
                      .filter((state) => state.group === group)
                      .map((state) => (
                        <a
                          key={state.key}
                          href={state.href}
                          data-admin-queue={state.key}
                          data-count={state.count === null ? "unknown" : state.count}
                          className="inline-flex items-center gap-1.5 text-[var(--admin-body)] hover:text-[var(--admin-ink)] hover:underline"
                        >
                          <span>{c.queues[state.key]}</span>
                          <span className="font-medium tabular-nums text-[var(--admin-ink)]">
                            {state.count === null ? c.home.unknown : state.count === 0 ? c.home.clear : state.count.toLocaleString(locale)}
                          </span>
                        </a>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          </details>
        </section>
      )}

      {riskNotes.length > 0 && (
        <section className="admin-section" data-admin-risk-status aria-labelledby="admin-system-heading">
          <h2 id="admin-system-heading">{c.home.systemHeading}</h2>
          <ul className="admin-system-list">
            {riskNotes.map((note) => (
              <li key={note}>
                <a href="/admin/risk">{note}</a>
              </li>
            ))}
          </ul>
        </section>
      )}

      <details className="admin-help">
        <summary>{w.startHeading}</summary>
        <p className="admin-help-lede">{w.startHint}</p>
        <ol>
          {(
            [
              ["brand", "/admin/brand-workspace"],
              ["campaign", "/admin/campaigns/new"],
              ["participants", "/admin/campaigns"],
            ] as const
          ).map(([key, href]) => (
            <li key={key}>
              <div>
                <h3>{w.start[key].title}</h3>
                <p>{w.start[key].hint}</p>
              </div>
              <a href={href} className="admin-btn">
                {w.start[key].action}
              </a>
            </li>
          ))}
        </ol>
      </details>
    </AdminShell>
  );
}
