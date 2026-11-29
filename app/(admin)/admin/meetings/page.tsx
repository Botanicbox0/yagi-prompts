import { requireAdmin } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { getLocaleFromHeaders } from '@/lib/i18n/server';
import { formatDate } from '@/lib/i18n/format';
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

const WEEKDAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'];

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
            {gcalConfigured ? v2.admin.calendarConfigured : v2.admin.calendarFallback}
          </StatusPill>
        }
        lede="서울은 대면/비대면 선택 가능, 서울 외 지역·해외는 비대면 화상 미팅만 허용됩니다."
      />

      <OutcomeBanner
        dict={dict.admin}
        ok={one(query, 'ok')}
        err={one(query, 'err')}
        detail={one(query, 'detail')}
      />

      <div className="space-y-6" data-admin-meetings-board>
        <Panel title={`예약 내역 (${bookings.length})`}>
          {!ready ? (
            <p className="font-mono text-code opacity-60">
              마이그레이션 0212/0213 적용 후 사용할 수 있습니다.
            </p>
          ) : bookings.length === 0 ? (
            <p className="font-mono text-code opacity-60">{v2.meetings.listEmpty}</p>
          ) : (
            <ul className="flex flex-col gap-4">
              {bookings.map((b) => (
                <li key={b.id} className="border border-hairline p-4" data-admin-meeting={b.id}>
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
                          {b.budget_hint ? `예산: ${b.budget_hint} · ` : ''}
                          {b.topic}
                        </p>
                      )}
                    </div>
                    <span className="font-mono text-xs uppercase opacity-70">
                      {v2.meetings.statuses[b.status as keyof typeof v2.meetings.statuses] ?? b.status}
                    </span>
                  </div>

                  {['requested', 'confirmed', 'rescheduled'].includes(b.status) && (
                    <div className="mt-4 grid gap-3 lg:grid-cols-3">
                      <OpForm op="brandMeeting.confirm" back="/admin/meetings" className="flex flex-col gap-2">
                        <input type="hidden" name="id" value={b.id} />
                        <Field label="Meet / 화상 URL">
                          <input
                            type="url"
                            name="meetUrl"
                            defaultValue={b.meet_url ?? ''}
                            placeholder={v2.admin.meetUrlPlaceholder}
                            className={INPUT}
                          />
                        </Field>
                        <Field label="대면 위치 메모">
                          <input
                            type="text"
                            name="officeLocation"
                            defaultValue={b.office_location ?? ''}
                            className={INPUT}
                          />
                        </Field>
                        <button type="submit" className={BUTTON_PRIMARY}>
                          {v2.admin.confirmMeetingCta}
                        </button>
                      </OpForm>

                      <OpForm op="brandMeeting.reschedule" back="/admin/meetings" className="flex flex-col gap-2">
                        <input type="hidden" name="id" value={b.id} />
                        <Field label="일정 변경 (KST)">
                          <input type="datetime-local" name="startsAt" required className={INPUT} />
                        </Field>
                        <Field label="메모">
                          <input type="text" name="adminNote" defaultValue={b.admin_note} className={INPUT} />
                        </Field>
                        <button type="submit" className={BUTTON}>
                          일정 변경
                        </button>
                      </OpForm>

                      <div className="flex flex-col justify-end gap-2">
                        <OpForm op="brandMeeting.complete" back="/admin/meetings">
                          <input type="hidden" name="id" value={b.id} />
                          <button type="submit" className={BUTTON}>
                            {v2.admin.completeMeetingCta}
                          </button>
                        </OpForm>
                        <OpForm op="brandMeeting.cancel" back="/admin/meetings">
                          <input type="hidden" name="id" value={b.id} />
                          <button type="submit" className={BUTTON}>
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
            <p className="font-mono text-code opacity-60">
              마이그레이션 적용 후 요일별 가능 시간을 수정할 수 있습니다.
            </p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {availability.map((rule) => (
                <OpForm
                  key={rule.weekday}
                  op="brandMeeting.availability.save"
                  back="/admin/meetings"
                  className="flex flex-wrap items-end gap-2 border border-hairline p-3"
                >
                  <input type="hidden" name="weekday" value={String(rule.weekday)} />
                  <strong className="w-8 font-mono text-sm">{WEEKDAY_LABELS[rule.weekday]}</strong>
                  <Field label="시작(분)">
                    <input type="number" name="startMinute" defaultValue={rule.startMinute} className={`${INPUT} w-20`} />
                  </Field>
                  <Field label="종료(분)">
                    <input type="number" name="endMinute" defaultValue={rule.endMinute} className={`${INPUT} w-20`} />
                  </Field>
                  <Field label="점심 시작">
                    <input type="number" name="lunchStartMinute" defaultValue={rule.lunchStartMinute} className={`${INPUT} w-20`} />
                  </Field>
                  <Field label="점심 종료">
                    <input type="number" name="lunchEndMinute" defaultValue={rule.lunchEndMinute} className={`${INPUT} w-20`} />
                  </Field>
                  <input type="hidden" name="slotMinutes" value={String(rule.slotMinutes)} />
                  <label className="flex items-center gap-1 font-mono text-xs">
                    <input type="checkbox" name="active" defaultChecked={rule.active} />
                    활성
                  </label>
                  <button type="submit" className={BUTTON}>
                    저장
                  </button>
                </OpForm>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </AdminShell>
  );
}
