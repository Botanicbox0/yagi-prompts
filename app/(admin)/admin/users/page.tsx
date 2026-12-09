import { requireAdmin } from "@/lib/auth/viewer";
import { getSqlRunner } from "@/lib/db/connect";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { getLocaleFromHeaders } from "@/lib/i18n/server";
import { interpolate } from "@/lib/i18n/format";
import { AdminShell, OutcomeBanner } from "@/components/admin/chrome";
import {
  AdminPageHeader,
  AdminTable,
  FilterPills,
  Pager,
  StatusPill,
  type AdminTone,
} from "@/components/admin/patterns";
import {
  UserMessageProvider,
  UserMessageToolbar,
  UserRowMessageButton,
  UserSelectCheckbox,
} from "@/components/admin/user-message-composer";
import { isInboundReplyEnabled } from "@/lib/inquiries/reply-token";
import { USER_MESSAGE_MAX_BATCH } from "@/lib/inquiries/service";
import {
  USER_PAGE_SIZE,
  USER_ROLES,
  loadAdminUsers,
  socialTone,
  userFilter,
  userHref,
  type UserRole,
} from "@/lib/admin/users";
import { formatAdminTime, formatCount, formatKrw, shortId } from "@/lib/admin/format";
import { CopyIdButton } from "@/components/admin/copy-text-button";

/**
 * `/admin/users` — minimal-PII user directory (docs/ADMIN.md §7.3, PLATFORM-2.0 §10).
 * Shows the first eight characters of the account UUID, join date, roles, verified/submitted SNS
 * platform + follower count, active selfie count, paid order count, render count, and last activity.
 * Includes a zero-PII batch operational notice composer; never displays raw e-mail addresses or selfie photos.
 */
export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;
const one = (params: SearchParams, key: string): string | undefined => {
  const value = params[key];
  return typeof value === "string" ? value : undefined;
};

function formatUserMessageOutcomeDetail(
  messagingCopy: ReturnType<typeof getDictionary>["adminConsole"]["users"]["messaging"],
  rawDetail: string | undefined,
  locale: string,
): string | undefined {
  if (!rawDetail) return undefined;
  const match = rawDetail.match(/^user_message:(\d+):(\d+):(\d+):(\d+):(\d+):(\d+):(\d+)$/);
  if (!match) return rawDetail;
  const [, total, sent, failed, inApp, push, dup, missing] = match;
  const parts = [
    interpolate(messagingCopy.outcomeBase, {
      total: formatCount(Number(total), locale),
      sent: formatCount(Number(sent), locale),
    }),
  ];
  if (Number(inApp) > 0) parts.push(interpolate(messagingCopy.outcomeInApp, { count: formatCount(Number(inApp), locale) }));
  if (Number(push) > 0) parts.push(interpolate(messagingCopy.outcomePush, { count: formatCount(Number(push), locale) }));
  if (Number(failed) > 0) parts.push(interpolate(messagingCopy.outcomeFailed, { count: formatCount(Number(failed), locale) }));
  if (Number(dup) > 0) parts.push(interpolate(messagingCopy.outcomeDuplicate, { count: formatCount(Number(dup), locale) }));
  if (Number(missing) > 0) parts.push(interpolate(messagingCopy.outcomeMissing, { count: formatCount(Number(missing), locale) }));
  return parts.join(" · ");
}

function roleTone(role: UserRole): AdminTone {
  switch (role) {
    case "paid":
      return "done";
    case "admin":
      return "action";
    case "creative":
      return "done";
    case "social":
      return "progress";
    case "brand":
      return "hold";
  }
}

export default async function AdminUsersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  // The layout's check is not enough on its own: a client navigation request can ask for this page
  // segment alone, and then the layout does not run. Every admin page verifies the admin itself.
  await requireAdmin();
  const [locale, params, sql] = await Promise.all([getLocaleFromHeaders(), searchParams, getSqlRunner()]);
  const dict = getDictionary(locale);
  const a = dict.admin;
  const c = dict.adminConsole;
  const u = c.users;
  const filter = userFilter(params);
  const directory = sql === null ? null : await loadAdminUsers(sql, filter);

  const first = directory && directory.total > 0 ? (filter.page - 1) * USER_PAGE_SIZE + 1 : 0;
  const last = directory ? Math.min(filter.page * USER_PAGE_SIZE, directory.total) : 0;
  const okParam = one(params, "ok");
  const errParam = one(params, "err");
  const rawDetail = one(params, "detail");
  const bannerDetail = errParam ? rawDetail : formatUserMessageOutcomeDetail(u.messaging, rawDetail, locale);
  const backHref = userHref(filter, {});
  const inboundEnabled = isInboundReplyEnabled();
  const recipients = directory
    ? directory.rows.map((user) => ({
        id: user.id,
        shortId: shortId(user.id),
        label: user.displayName || shortId(user.id),
        maskedEmail: user.maskedEmail,
      }))
    : [];
  const snippets = [
    {
      label: u.messaging.snippetNoticeLabel,
      subject: u.messaging.snippetNoticeSubject,
      body: u.messaging.snippetNoticeBody,
    },
    {
      label: u.messaging.snippetFeedbackLabel,
      subject: u.messaging.snippetFeedbackSubject,
      body: u.messaging.snippetFeedbackBody,
    },
    {
      label: u.messaging.snippetFollowUpLabel,
      subject: u.messaging.snippetFollowUpSubject,
      body: u.messaging.snippetFollowUpBody,
    },
  ];

  return (
    <AdminShell dict={a} locale={locale} active="users">
      <AdminPageHeader
        title={u.title}
        {...(directory
          ? {
              count: formatCount(directory.total, locale),
              countLabel: interpolate(u.count, { count: formatCount(directory.total, locale) }),
            }
          : {})}
        lede={u.lede}
      />

      <OutcomeBanner dict={a} ok={okParam} err={errParam} detail={bannerDetail} showDetailForOk />

      {directory === null ? (
        <p role="status" className="admin-notice">
          {dict.adminWorkflow.unavailable}
        </p>
      ) : (
        <section className="admin-section" data-admin-users aria-label={u.title}>
          <div className="admin-toolbar">
            <FilterPills
              label={u.roleFilter}
              pills={[
                {
                  key: "all",
                  label: c.list.all,
                  href: userHref(filter, { role: null }),
                  count: formatCount(directory.allCount, locale),
                  current: filter.role === null,
                },
                ...USER_ROLES.map((role) => ({
                  key: role,
                  label: u.roles[role],
                  href: userHref(filter, { role }),
                  count: formatCount(directory.byRole[role], locale),
                  current: filter.role === role,
                })),
              ]}
            />
            <form method="get" action="/admin/users" className="admin-search" role="search">
              {filter.role ? <input type="hidden" name="role" value={filter.role} /> : null}
              <input
                type="search"
                name="q"
                defaultValue={filter.query}
                placeholder={u.searchPlaceholder}
                aria-label={c.list.search}
              />
              <button type="submit" className="admin-btn">
                {c.list.find}
              </button>
              {filter.query ? (
                <a href={userHref(filter, { query: "" })} className="admin-btn">
                  {c.list.clear}
                </a>
              ) : null}
            </form>
          </div>

          <UserMessageProvider recipients={recipients} maxBatch={USER_MESSAGE_MAX_BATCH}>
            <UserMessageToolbar
              back={backHref}
              inboundEnabled={inboundEnabled}
              copy={u.messaging}
              snippets={snippets}
            />
            <AdminTable
              caption={u.title}
              empty={directory.allCount === 0 ? u.emptyAll : u.empty}
              columns={[
                { key: "select", label: u.columns.select },
                { key: "account", label: u.columns.account },
                { key: "timeline", label: u.columns.timeline },
                { key: "roles", label: u.columns.roles },
                { key: "socials", label: u.columns.socials },
                { key: "activity", label: u.columns.activity },
                { key: "actions", label: u.columns.actions },
              ]}
              rows={directory.rows.map((user) => ({
                key: user.id,
                data: {
                  "data-user-row": shortId(user.id),
                  "data-roles": user.roles.join(",") || "member",
                },
                cells: {
                  select: (
                    <UserSelectCheckbox
                      userId={user.id}
                      label={interpolate(u.messaging.rowAria, {
                        label: user.displayName || shortId(user.id),
                      })}
                    />
                  ),
                  account: (
                    <div>
                      {user.displayName ? (
                        <div className="font-medium text-[var(--admin-ink)]" data-user-display-name>
                          {user.displayName}
                        </div>
                      ) : null}
                      <CopyIdButton value={user.id} copyLabel={c.home.copyId} copiedLabel={c.home.copiedId} />
                      {user.maskedEmail ? (
                        <span className="admin-cell-sub" data-user-masked-email>
                          {user.maskedEmail}
                        </span>
                      ) : null}
                      {user.creativeHandle ? (
                        <span className="admin-cell-sub">@{user.creativeHandle}</span>
                      ) : null}
                    </div>
                  ),
                  timeline: (
                    <span className="admin-nowrap">
                      <span>{formatAdminTime(user.createdAt, locale)}</span>
                      <span className="admin-cell-sub">{formatAdminTime(user.lastActiveAt, locale)}</span>
                    </span>
                  ),
                  roles:
                    user.roles.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {user.roles.map((role) => (
                          <StatusPill key={role} tone={roleTone(role)}>
                            {u.roles[role]}
                          </StatusPill>
                        ))}
                      </div>
                    ) : (
                      <StatusPill tone="hold">{u.roles.member}</StatusPill>
                    ),
                  socials:
                    user.socials.length > 0 ? (
                      <div className="flex flex-col gap-1">
                        {user.socials.map((s, idx) => (
                          <span key={`${s.platform}-${idx}`} className="flex flex-wrap items-center gap-1.5">
                            <StatusPill tone={socialTone(s.status)}>
                              {u.platforms[s.platform]} · {u.socialStatuses[s.status]}
                            </StatusPill>
                            {s.followerCount !== null ? (
                              <span className="admin-cell-sub">
                                {interpolate(u.followers, { count: formatCount(s.followerCount, locale) })}
                              </span>
                            ) : null}
                          </span>
                        ))}
                      </div>
                    ) : (
                      "—"
                    ),
                  activity: (
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] tabular-nums">
                      <span className="text-[var(--admin-muted)]">
                        {u.columns.selfies} <strong className="font-medium text-[var(--admin-ink)]">{formatCount(user.selfieCount, locale)}</strong>
                      </span>
                      {user.paidOrderCount > 0 ? (
                        <a href={`/admin/payments?q=${shortId(user.id)}`} className="font-medium text-[var(--admin-ink)] hover:underline">
                          {u.columns.orders} {formatCount(user.paidOrderCount, locale)} ({formatKrw(user.paidTotalKrw, locale)})
                        </a>
                      ) : (
                        <span className="text-[var(--admin-muted)]">
                          {u.columns.orders} {formatCount(user.paidOrderCount, locale)}
                        </span>
                      )}
                      {user.renderCount > 0 ? (
                        <a href={`/admin/renders?q=${shortId(user.id)}`} className="font-medium text-[var(--admin-ink)] hover:underline">
                          {u.columns.renders} {formatCount(user.renderCount, locale)}
                        </a>
                      ) : (
                        <span className="text-[var(--admin-muted)]">
                          {u.columns.renders} {formatCount(user.renderCount, locale)}
                        </span>
                      )}
                    </div>
                  ),
                  actions: <UserRowMessageButton userId={user.id} label={u.messaging.rowButton} />,
                },
              }))}
            />
          </UserMessageProvider>

          {directory.total > 0 ? (
            <Pager
              label={c.list.pages}
              summary={interpolate(c.list.range, {
                from: formatCount(first, locale),
                to: formatCount(last, locale),
                total: formatCount(directory.total, locale),
              })}
              prev={filter.page > 1 ? userHref(filter, { page: filter.page - 1 }) : null}
              next={last < directory.total ? userHref(filter, { page: filter.page + 1 }) : null}
              prevLabel={c.list.prev}
              nextLabel={c.list.next}
            />
          ) : null}
        </section>
      )}
    </AdminShell>
  );
}
