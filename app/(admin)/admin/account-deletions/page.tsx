import { getSqlRunner } from '@/lib/db/connect';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { getLocaleFromHeaders } from '@/lib/i18n/server';
import { requireAdmin } from '@/lib/auth/viewer';
import { loadDeletionQueue } from '@/lib/account/deletion';
import { AdminShell, OutcomeBanner } from '@/components/admin/chrome';
import { AdminPageHeader, MetricStrip } from '@/components/admin/patterns';
import { AccountDeletionQueue } from '@/components/admin/account-deletion-queue';
import { formatCount } from '@/lib/admin/format';

/**
 * `/admin/account-deletions` — self-serve deletion requests: what the daily pass is waiting on or
 * could not finish (docs/RUNBOOK-deletion.md). Before 0064 the queue says the table is missing instead of
 * failing the page.
 */
export const dynamic = 'force-dynamic';

type SearchParams = Record<string, string | string[] | undefined>;
const one = (params: SearchParams, key: string) => (typeof params[key] === 'string' ? (params[key] as string) : undefined);

export default async function AdminAccountDeletionsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [locale, params, sql] = await Promise.all([getLocaleFromHeaders(), searchParams, getSqlRunner(), requireAdmin()]);
  const dict = getDictionary(locale);
  const copy = dict.accountDeletion.admin;
  const queue = sql === null ? null : await loadDeletionQueue(sql).catch(() => null);
  const now = new Date();
  const overdueCount = queue ? queue.open.filter((i) => new Date(i.dueAt).getTime() < now.getTime()).length : 0;
  return (
    <AdminShell dict={dict.admin} locale={locale} active="accountDeletions">
      <AdminPageHeader
        title={copy.title}
        {...(queue ? { count: formatCount(queue.open.length, locale) } : {})}
        lede={copy.hint}
      />
      <div className="mt-4 space-y-6">
        <OutcomeBanner dict={dict.admin} ok={one(params, 'ok')} err={one(params, 'err')} detail={one(params, 'detail')} />
        {queue !== null && (
          <MetricStrip
            label={copy.title}
            items={[
              {
                key: 'open',
                label: copy.statuses.requested,
                value: formatCount(queue.open.length, locale),
                tone: queue.open.length > 0 ? 'action' : 'done',
              },
              {
                key: 'overdue',
                label: copy.overdue,
                value: formatCount(overdueCount, locale),
                tone: overdueCount > 0 ? 'fail' : undefined,
              },
              {
                key: 'closed',
                label: copy.closed,
                value: formatCount(queue.closed.length, locale),
              },
            ]}
          />
        )}
        <AccountDeletionQueue copy={copy} locale={locale} queue={queue} now={now} copyIdLabel={dict.adminConsole.home.copyId} copiedIdLabel={dict.adminConsole.home.copiedId} />
      </div>
    </AdminShell>
  );
}
