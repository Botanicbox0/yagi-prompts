import { requireAdmin } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { getLocaleFromHeaders } from '@/lib/i18n/server';
import { formatDate, interpolate } from '@/lib/i18n/format';
import { campaignOpsV2Ready } from '@/lib/campaigns/ops-v2-schema';
import { isGoogleCalendarConfigured } from '@/lib/brands/meetings/google-calendar';
import { loadAvailabilityRules } from '@/lib/brands/meetings/service';
import {
  AdminShell,
  BUTTON,
  BUTTON_PRIMARY,
  Field,
  INPUT,
  OpForm,
  OutcomeBanner,
  Panel,
} from '@/components/admin/chrome';
import { AdminPageHeader, StatusPill } from '@/components/admin/patterns';

export const dynamic = 'force-dynamic';

type SearchParams = Record<string, string | string[] | undefined>;
const one = (params: SearchParams, key: string): string | undefined => {
  const v = params[key];
  return typeof v === 'string' ? v : undefined;
};

function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export default async function AdminMeetingsPage({
  searchParams,
}: {
  searchParams?: Promise<SearchParams>;
}) {
  const [, sql, locale, query] = await Promise.all([
    requireAdmin(),
    getSqlRunner(),
    getLocaleFromHeaders(),
    searchParams ?? Promise.resolve({} as SearchParams),
  ]);
  const dict = getDictionary(locale);
  const v2 = dict.campaignOpsV2;
  const mt = dict.adminConsole.meetings;
  const gcalConfigured = isGoogleCalendarConfigured();
  const ready = sql ? await campaignOpsV2Ready(sql) : false;

  const [bookings, availability] =
    sql && ready
      ? await Promise.all([
          sql
            .query<{
              id: string;
              organization_id: string;
              organization_name: string;
              contact_name: string;
              contact_email: string;
              contact_phone: string;
              region: string;
              format: string;
              starts_at: string;
              ends_at: string;
              topic: string;
              budget_hint: string;
              status: string;
              meet_url: string | null;
              office_location: string | null;
              admin_note: string;
            }>(
              `select b.*, o.name as organization_name
                 from brand_meeting_bookings b
                 join brand_organizations o on o.id = b.organization_id
                order by b.starts_at desc
                limit 100`,
            )
            .then((r) => r.rows),
          loadAvailabilityRules(sql),
        ])
      : [[], []];

  return (
    <AdminShell dict={dict.admin} locale={locale} active="brandWorkspace">
      <AdminPageHeader
        back={{ href: '/admin/brand-workspace', label: dict.adminConsole.nav.brandWorkspace }}
        title={v2.admin.meetingsTitle}
        status={
          <StatusPill tone={gcalConfigured ? 'done' : 'progress'}>
            {gcalConfigured ? mt.calendarConfigured : mt.calendarFallback}
          </StatusPill>
        }
        lede={mt.lede}
      />

      <OutcomeBanner
        dict={dict.admin}
        ok={one(query, 'ok')}
        err={one(query, 'err')}
        detail={one(query, 'detail')}
      />

      <div className="space-y-6" data-admin-meetings-board>
        <Panel title={interpolate(mt.bookingsHeading, { count: String(bookings.length) })}>
          {!ready ? (
            <div className="admin-notice">{mt.migrationRequired}</div>
          ) : bookings.length === 0 ? (
            <div className="admin-empty">{v2.meetings.listEmpty}</div>
          ) : (
            <ul className="flex flex-col gap-4">
              {bookings.map((b) => (
                <li key={b.id} className="rounded-[12px] border border-hairline p-4" data-admin-meeting={b.id}>
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold">
                        {b.organization_name} · {b.contact_name} ({b.contact_email})
                      </p>
                      <p className="mt-1 font-mono text-code opacity-75">
                        {formatDate(b.starts_at, locale)} · {v2.meetings.regions[b.region as keyof typeof v2.meetings.regions] ?? b.region} ·{' '}
                        {v2.meetings.formats[b.format as keyof typeof v2.meetings.formats] ?? b.format}
                      </p>
                      {(b.topic || b.budget_hint) && (
                        <p className="mt-1 text-xs opacity-70">
                          {b.budget_hint ? `${mt.budgetPrefix}: ${b.budget_hint} · ` : ''}
                          {b.topic}
                        </p>
                      )}
                    </div>
                    <StatusPill tone={b.status === 'confirmed' ? 'done' : b.status === 'cancelled' ? 'fail' : 'hold'}>
                      {v2.meetings.statuses[b.status as keyof typeof v2.meetings.statuses] ?? b.status}
                    </StatusPill>
                  </div>

                  {['requested', 'confirmed', 'rescheduled'].includes(b.status) && (
                    <div className="mt-4 grid gap-3 lg:grid-cols-3">
                      <OpForm op="brandMeeting.confirm" back="/admin/meetings" className="flex flex-col gap-2">
                        <input type="hidden" name="id" value={b.id} />
                        <Field label={mt.meetUrlLabel}>
                          <input
                            type="url"
                            name="meetUrl"
                            defaultValue={b.meet_url ?? ''}
                            placeholder={v2.admin.meetUrlPlaceholder}
                            className={INPUT}
                          />
                        </Field>
                        <Field label={mt.officeLocationLabel}>
                          <input
                            type="text"
                            name="officeLocation"
                            defaultValue={b.office_location ?? ''}
                            className={INPUT}
                          />
                        </Field>
                        <button type="submit" className={BUTTON_PRIMARY} data-size="sm">
                          {v2.admin.confirmMeetingCta}
                        </button>
                      </OpForm>

                      <OpForm op="brandMeeting.reschedule" back="/admin/meetings" className="flex flex-col gap-2">
                        <input type="hidden" name="id" value={b.id} />
                        <Field label={mt.rescheduleAtLabel}>
                          <input type="datetime-local" name="startsAt" required className={INPUT} />
                        </Field>
                        <Field label={mt.noteLabel}>
                          <input type="text" name="adminNote" defaultValue={b.admin_note} className={INPUT} />
                        </Field>
                        <button type="submit" className={BUTTON} data-size="sm">
                          {mt.rescheduleCta}
                        </button>
                      </OpForm>

                      <div className="flex flex-col justify-end gap-2">
                        <OpForm op="brandMeeting.complete" back="/admin/meetings">
                          <input type="hidden" name="id" value={b.id} />
                          <button type="submit" className={BUTTON} data-size="sm">
                            {v2.admin.completeMeetingCta}
                          </button>
                        </OpForm>
                        <OpForm op="brandMeeting.cancel" back="/admin/meetings">
                          <input type="hidden" name="id" value={b.id} />
                          <button type="submit" className={BUTTON} data-size="sm">
                            {v2.admin.cancelMeetingCta}
                          </button>
                        </OpForm>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={v2.admin.availabilityTitle}>
          {!ready ? (
            <div className="admin-notice">{mt.migrationRequired}</div>
          ) : (
            <>
              <p className="mb-3 text-[12.5px] text-[var(--admin-muted)]">{mt.availabilityLede}</p>
              <div className="flex flex-col divide-y divide-[var(--admin-line)]">
                {availability.map((rule) => {
                  const hoursSummary = `${formatMinutes(rule.startMinute)}–${formatMinutes(rule.endMinute)} (${interpolate(mt.lunchWindowLabel, {
                    range: `${formatMinutes(rule.lunchStartMinute)}–${formatMinutes(rule.lunchEndMinute)}`,
                  })})`;
                  return (
                    <OpForm
                      key={rule.weekday}
                      op="brandMeeting.availability.save"
                      back="/admin/meetings"
                      className="flex flex-wrap items-end justify-between gap-3 py-3 first:pt-1 last:pb-1"
                    >
                      <input type="hidden" name="weekday" value={String(rule.weekday)} />
                      <input type="hidden" name="slotMinutes" value={String(rule.slotMinutes)} />
                      <div className="min-w-[200px]">
                        <strong className="text-[13.5px] font-semibold text-[var(--admin-ink)]">
                          {mt.weekdays[rule.weekday]}
                        </strong>
                        <span className="ml-2 font-mono text-[12px] text-[var(--admin-muted)] tabular-nums">
                          {hoursSummary}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-end gap-2">
                        <Field label={mt.startMinuteLabel}>
                          <input type="number" name="startMinute" defaultValue={rule.startMinute} className={`${INPUT} w-20 tabular-nums`} />
                        </Field>
                        <Field label={mt.endMinuteLabel}>
                          <input type="number" name="endMinute" defaultValue={rule.endMinute} className={`${INPUT} w-20 tabular-nums`} />
                        </Field>
                        <Field label={mt.lunchStartLabel}>
                          <input type="number" name="lunchStartMinute" defaultValue={rule.lunchStartMinute} className={`${INPUT} w-20 tabular-nums`} />
                        </Field>
                        <Field label={mt.lunchEndLabel}>
                          <input type="number" name="lunchEndMinute" defaultValue={rule.lunchEndMinute} className={`${INPUT} w-20 tabular-nums`} />
                        </Field>
                        <label className="flex h-8 cursor-pointer items-center gap-1.5 px-1 text-[12px] font-medium text-[var(--admin-body)]">
                          <input type="checkbox" name="active" defaultChecked={rule.active} className="h-3.5 w-3.5 accent-[#09090B]" />
                          {mt.activeLabel}
                        </label>
                        <button type="submit" className={BUTTON} data-size="sm">
                          {mt.saveRuleCta}
                        </button>
                      </div>
                    </OpForm>
                  );
                })}
              </div>
            </>
          )}
        </Panel>
      </div>
    </AdminShell>
  );
}
