import { randomUUID } from 'node:crypto';
import type { Viewer } from '@/lib/auth/identity';
import type { SqlRunner } from '@/lib/db/sql-runner';
import { campaignOpsOpenForViewer } from '@/lib/brands/workspace/campaign-ops';
import { TEAM_PROJECTS } from '@/lib/brands/project-origin';
import { loadBrandWorkspaceScope } from '@/lib/brands/workspace/service';
import { campaignOpsV2Ready } from '@/lib/campaigns/ops-v2-schema';
import {
  createCalendarEvent,
  fetchCalendarBusyWindows,
  type CalendarBusyWindow,
} from './google-calendar';
import {
  CreateMeetingSchema,
  DEFAULT_SEOUL_OFFICE_LOCATION,
  type MeetingFormat,
  type MeetingRegion,
  type MeetingStatus,
} from './schemas';

export interface MeetingSlot {
  startsAt: string;
  endsAt: string;
  kstDate: string;
  kstTime: string;
}

export interface AvailabilityRule {
  weekday: number;
  startMinute: number;
  endMinute: number;
  lunchStartMinute: number;
  lunchEndMinute: number;
  slotMinutes: number;
  active: boolean;
}

export interface BrandMeetingBookingView {
  id: string;
  organizationId: string;
  organizationName?: string;
  projectId: string | null;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  region: MeetingRegion;
  format: MeetingFormat;
  startsAt: string;
  endsAt: string;
  timezone: string;
  topic: string;
  budgetHint: string;
  status: MeetingStatus;
  meetUrl: string | null;
  officeLocation: string | null;
  adminNote: string;
  createdAt: string;
}

export type MeetingOutcome<T> =
  | ({ ok: true } & T)
  | {
      ok: false;
      code:
        | 'unavailable'
        | 'sign_in_required'
        | 'forbidden'
        | 'not_found'
        | 'invalid'
        | 'slot_taken'
        | 'online_only_outside_seoul';
      detail?: string;
    };

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const MIN_LEAD_MS = 2 * 60 * 60 * 1000;

const DEFAULT_AVAILABILITY: readonly AvailabilityRule[] = [1, 2, 3, 4, 5].map((weekday) => ({
  weekday,
  startMinute: 10 * 60,
  endMinute: 18 * 60,
  lunchStartMinute: 12 * 60,
  lunchEndMinute: 13 * 60,
  slotMinutes: 30,
  active: true,
}));

function toIso(val: Date | string | null | undefined): string {
  if (!val) return '';
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function overlaps(aStartMs: number, aEndMs: number, bStartMs: number, bEndMs: number): boolean {
  return aStartMs < bEndMs && bStartMs < aEndMs;
}

export async function loadAvailabilityRules(sql: SqlRunner): Promise<AvailabilityRule[]> {
  if (!(await campaignOpsV2Ready(sql))) return [...DEFAULT_AVAILABILITY];
  const { rows } = await sql.query<{
    weekday: number;
    start_minute: number;
    end_minute: number;
    lunch_start_minute: number;
    lunch_end_minute: number;
    slot_minutes: number;
    active: boolean;
  }>(
    `select weekday, start_minute, end_minute, lunch_start_minute, lunch_end_minute, slot_minutes, active
       from studio_meeting_availability
      order by weekday asc`,
  );
  if (rows.length === 0) return [...DEFAULT_AVAILABILITY];
  return rows.map((r) => ({
    weekday: r.weekday,
    startMinute: r.start_minute,
    endMinute: r.end_minute,
    lunchStartMinute: r.lunch_start_minute,
    lunchEndMinute: r.lunch_end_minute,
    slotMinutes: r.slot_minutes,
    active: r.active,
  }));
}

export async function listAvailableMeetingSlots(
  sql: SqlRunner,
  options?: {
    fromDateKst?: string;
    days?: number;
    now?: Date;
    busyLoader?: (fromIso: string, toIso: string) => Promise<CalendarBusyWindow[]>;
  },
): Promise<MeetingSlot[]> {
  const nowDate = options?.now ?? new Date();
  const days = Math.min(28, Math.max(1, options?.days ?? 14));
  const rules = await loadAvailabilityRules(sql);
  const rulesByDay = new Map(rules.map((r) => [r.weekday, r]));

  const nowKst = new Date(nowDate.getTime() + KST_OFFSET_MS);
  const startDayUtc = options?.fromDateKst
    ? new Date(`${options.fromDateKst}T00:00:00Z`)
    : new Date(Date.UTC(nowKst.getUTCFullYear(), nowKst.getUTCMonth(), nowKst.getUTCDate()));

  const windowFromIso = new Date(startDayUtc.getTime() - KST_OFFSET_MS).toISOString();
  const windowToIso = new Date(
    startDayUtc.getTime() + days * 24 * 60 * 60 * 1000 - KST_OFFSET_MS,
  ).toISOString();

  const ready = await campaignOpsV2Ready(sql);
  const existingRows = ready
    ? (
        await sql.query<{ starts_at: Date | string; ends_at: Date | string }>(
          `select starts_at, ends_at
             from brand_meeting_bookings
            where status in ('requested', 'confirmed')
              and ends_at > $1::timestamptz
              and starts_at < $2::timestamptz`,
          [windowFromIso, windowToIso],
        )
      ).rows
    : [];

  const externalBusy = await (options?.busyLoader ?? fetchCalendarBusyWindows)(
    windowFromIso,
    windowToIso,
  );

  const busyIntervals: Array<[number, number]> = [
    ...existingRows.map((r): [number, number] => [
      Date.parse(toIso(r.starts_at)),
      Date.parse(toIso(r.ends_at)),
    ]),
    ...externalBusy
      .map((w): [number, number] => [Date.parse(w.start), Date.parse(w.end)])
      .filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e > s),
  ];

  const minStartMs = nowDate.getTime() + MIN_LEAD_MS;
  const slots: MeetingSlot[] = [];

  for (let dayOffset = 0; dayOffset < days; dayOffset += 1) {
    const kstDay = new Date(startDayUtc.getTime() + dayOffset * 24 * 60 * 60 * 1000);
    const weekday = kstDay.getUTCDay();
    const rule = rulesByDay.get(weekday);
    if (!rule || !rule.active) continue;

    const kstDate = kstDay.toISOString().slice(0, 10);
    const step = rule.slotMinutes;
    for (let min = rule.startMinute; min + step <= rule.endMinute; min += step) {
      if (min < rule.lunchEndMinute && min + step > rule.lunchStartMinute) {
        continue;
      }
      const utcStartMs =
        Date.UTC(
          kstDay.getUTCFullYear(),
          kstDay.getUTCMonth(),
          kstDay.getUTCDate(),
          0,
          min,
          0,
          0,
        ) - KST_OFFSET_MS;
      const utcEndMs = utcStartMs + step * 60 * 1000;
      if (utcStartMs < minStartMs) continue;
      if (busyIntervals.some(([bs, be]) => overlaps(utcStartMs, utcEndMs, bs, be))) continue;

      const hh = String(Math.floor(min / 60)).padStart(2, '0');
      const mm = String(min % 60).padStart(2, '0');
      slots.push({
        startsAt: new Date(utcStartMs).toISOString(),
        endsAt: new Date(utcEndMs).toISOString(),
        kstDate,
        kstTime: `${hh}:${mm}`,
      });
    }
  }

  return slots;
}

async function authorizeBrandMember(
  sql: SqlRunner,
  viewer: Viewer,
  organizationId: string,
  requireWrite: boolean,
  verifiedEmail?: string,
) {
  if (!viewer.userId) return { ok: false as const, code: 'sign_in_required' as const };
  const scope = await loadBrandWorkspaceScope({ sql, verifiedEmail }, viewer);
  const choice = scope.choices.find((c) => c.id.toLowerCase() === organizationId.toLowerCase());
  if (!choice) return { ok: false as const, code: 'not_found' as const };
  if (!campaignOpsOpenForViewer(choice)) return { ok: false as const, code: 'unavailable' as const };
  if (requireWrite && choice.role !== 'owner' && choice.role !== 'editor') {
    return { ok: false as const, code: 'forbidden' as const };
  }
  return { ok: true as const, choice };
}

function mapBookingRow(r: Record<string, unknown>): BrandMeetingBookingView {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    ...(r.organization_name ? { organizationName: String(r.organization_name) } : {}),
    projectId: r.project_id ? String(r.project_id) : null,
    contactName: String(r.contact_name),
    contactEmail: String(r.contact_email),
    contactPhone: String(r.contact_phone ?? ''),
    region: r.region as MeetingRegion,
    format: r.format as MeetingFormat,
    startsAt: toIso(r.starts_at as Date | string),
    endsAt: toIso(r.ends_at as Date | string),
    timezone: String(r.timezone ?? 'Asia/Seoul'),
    topic: String(r.topic ?? ''),
    budgetHint: String(r.budget_hint ?? ''),
    status: r.status as MeetingStatus,
    meetUrl: r.meet_url ? String(r.meet_url) : null,
    officeLocation: r.office_location ? String(r.office_location) : null,
    adminNote: String(r.admin_note ?? ''),
    createdAt: toIso(r.created_at as Date | string),
  };
}

export async function createMeetingBooking(
  deps: {
    sql: SqlRunner;
    verifiedEmail?: string;
    now?: Date;
    calendarCreator?: typeof createCalendarEvent;
  },
  viewer: Viewer,
  rawInput: unknown,
): Promise<MeetingOutcome<{ booking: BrandMeetingBookingView }>> {
  if (!(await campaignOpsV2Ready(deps.sql))) return { ok: false, code: 'unavailable' };

  const pre = rawInput as { region?: unknown; format?: unknown } | null;
  if (pre && typeof pre === 'object' && pre.region !== 'seoul' && pre.format === 'in_person') {
    return { ok: false, code: 'online_only_outside_seoul' };
  }

  const parsed = CreateMeetingSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'invalid',
      detail: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
    };
  }
  const input = parsed.data;
  const auth = await authorizeBrandMember(
    deps.sql,
    viewer,
    input.organizationId,
    true,
    deps.verifiedEmail,
  );
  if (!auth.ok) return { ok: false, code: auth.code };

  const startsMs = Date.parse(input.startsAt);
  const nowMs = (deps.now ?? new Date()).getTime();
  if (!Number.isFinite(startsMs) || startsMs < nowMs + 60 * 60 * 1000) {
    return { ok: false, code: 'invalid', detail: 'startsAt must be in the future' };
  }
  const endsAt = new Date(startsMs + input.durationMinutes * 60 * 1000).toISOString();
  const normalizedStartsAt = new Date(startsMs).toISOString();

  if (input.projectId) {
    const projectOk = (
      await deps.sql.query<{ id: string }>(
        `select p.id from brand_projects p where p.id = $1 and p.organization_id = $2 and ${TEAM_PROJECTS('p')}`,
        [input.projectId, input.organizationId],
      )
    ).rows[0];
    if (!projectOk) return { ok: false, code: 'not_found' };
  }

  const id = randomUUID();
  const officeLocation = input.format === 'in_person' ? DEFAULT_SEOUL_OFFICE_LOCATION : null;

  try {
    const row = await deps.sql.transaction(async (tx) => {
      const clash = (
        await tx.query<{ id: string }>(
          `select id
             from brand_meeting_bookings
            where status in ('requested', 'confirmed')
              and starts_at < $2::timestamptz
              and ends_at > $1::timestamptz
            limit 1
            for update`,
          [normalizedStartsAt, endsAt],
        )
      ).rows[0];
      if (clash) {
        const err = new Error('slot_taken');
        err.name = 'SlotTaken';
        throw err;
      }

      const inserted = (
        await tx.query<Record<string, unknown>>(
          `insert into brand_meeting_bookings
             (id, organization_id, project_id, requester_user_id, contact_name, contact_email,
              contact_phone, region, format, starts_at, ends_at, topic, budget_hint, office_location)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz, $11::timestamptz, $12, $13, $14)
           returning *`,
          [
            id,
            input.organizationId,
            input.projectId ?? null,
            viewer.userId,
            input.contactName,
            input.contactEmail.toLowerCase(),
            input.contactPhone,
            input.region,
            input.format,
            normalizedStartsAt,
            endsAt,
            input.topic,
            input.budgetHint,
            officeLocation,
          ],
        )
      ).rows[0]!;
      return inserted;
    });

    const calendarRes = await (deps.calendarCreator ?? createCalendarEvent)({
      summary: `[TWINGS] ${auth.choice.name} · ${input.contactName}`,
      description: [
        `브랜드: ${auth.choice.name}`,
        `담당자: ${input.contactName} (${input.contactEmail})`,
        input.budgetHint ? `구상 예산: ${input.budgetHint}` : null,
        input.topic ? `안건: ${input.topic}` : null,
      ]
        .filter(Boolean)
        .join('\n'),
      startsAt: normalizedStartsAt,
      endsAt,
      attendeeEmail: input.contactEmail.toLowerCase(),
      format: input.format,
      officeLocation,
      requestId: id,
    }).catch(() => ({ eventId: null, meetUrl: null }));

    if (calendarRes.eventId || calendarRes.meetUrl) {
      const updated = (
        await deps.sql.query<Record<string, unknown>>(
          `update brand_meeting_bookings
              set google_calendar_event_id = coalesce($2, google_calendar_event_id),
                  meet_url = coalesce($3, meet_url)
            where id = $1
            returning *`,
          [id, calendarRes.eventId, calendarRes.meetUrl],
        )
      ).rows[0];
      if (updated) return { ok: true, booking: mapBookingRow(updated) };
    }

    return { ok: true, booking: mapBookingRow(row) };
  } catch (error) {
    if (error instanceof Error && error.name === 'SlotTaken') {
      return { ok: false, code: 'slot_taken' };
    }
    const code = (error as { code?: string }).code;
    if (code === '23505') return { ok: false, code: 'slot_taken' };
    if (code === '23514') return { ok: false, code: 'online_only_outside_seoul' };
    throw error;
  }
}

export async function listOrganizationMeetings(
  deps: { sql: SqlRunner; verifiedEmail?: string },
  viewer: Viewer,
  organizationId: string,
): Promise<MeetingOutcome<{ meetings: BrandMeetingBookingView[] }>> {
  if (!(await campaignOpsV2Ready(deps.sql))) return { ok: false, code: 'unavailable' };
  const auth = await authorizeBrandMember(
    deps.sql,
    viewer,
    organizationId,
    false,
    deps.verifiedEmail,
  );
  if (!auth.ok) return { ok: false, code: auth.code };

  const { rows } = await deps.sql.query<Record<string, unknown>>(
    `select * from brand_meeting_bookings
      where organization_id = $1
      order by starts_at desc
      limit 50`,
    [organizationId],
  );
  return { ok: true, meetings: rows.map(mapBookingRow) };
}

export async function cancelMeetingBooking(
  deps: { sql: SqlRunner; verifiedEmail?: string },
  viewer: Viewer,
  organizationId: string,
  bookingId: string,
): Promise<MeetingOutcome<{ id: string }>> {
  if (!(await campaignOpsV2Ready(deps.sql))) return { ok: false, code: 'unavailable' };
  const auth = await authorizeBrandMember(
    deps.sql,
    viewer,
    organizationId,
    true,
    deps.verifiedEmail,
  );
  if (!auth.ok) return { ok: false, code: auth.code };

  const { rows } = await deps.sql.query<{ id: string }>(
    `update brand_meeting_bookings
        set status = 'cancelled',
            cancelled_at = now()
      where id = $1
        and organization_id = $2
        and status in ('requested', 'confirmed', 'rescheduled')
      returning id`,
    [bookingId, organizationId],
  );
  if (!rows[0]) return { ok: false, code: 'not_found' };
  return { ok: true, id: rows[0].id };
}
