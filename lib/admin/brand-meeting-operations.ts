import { z } from 'zod';
import { parseKstDateTimeLocal } from '@/lib/campaigns/dates';
import { campaignOpsV2Ready } from '@/lib/campaigns/ops-v2-schema';
import { fail, ok, type AdminContext } from './context';
import * as f from './form';
import type { AdminOperation, ParseResult } from './operations';

function parsed<T>(schema: z.ZodType<T>, value: unknown): ParseResult<T> {
  const res = schema.safeParse(value);
  if (res.success) return { ok: true, value: res.data };
  return {
    ok: false,
    detail: res.error.issues.slice(0, 4).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; '),
  };
}

function optionalHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '__invalid__';
  } catch {
    return '__invalid__';
  }
}

const ConfirmSchema = z.object({
  id: z.string().uuid(),
  meetUrl: z.string().url().nullable(),
  officeLocation: z.string().trim().max(200).nullable(),
  adminNote: z.string().trim().max(1000).default(''),
});

const confirmMeeting: AdminOperation<z.infer<typeof ConfirmSchema>> = {
  parse(form) {
    const meetUrl = optionalHttpUrl(f.str(form, 'meetUrl'));
    if (meetUrl === '__invalid__') return { ok: false, detail: 'meetUrl: must be http(s) URL' };
    return parsed(ConfirmSchema, {
      id: f.str(form, 'id'),
      meetUrl,
      officeLocation: f.str(form, 'officeLocation') || null,
      adminNote: f.text(form, 'adminNote'),
    });
  },
  async run(ctx: AdminContext, input) {
    if (!(await campaignOpsV2Ready(ctx.sql))) return fail('not_available_yet');
    const { rows } = await ctx.sql.query<{ id: string }>(
      `update brand_meeting_bookings
          set status = 'confirmed',
              confirmed_by = $2,
              confirmed_at = coalesce(confirmed_at, now()),
              meet_url = coalesce($3, meet_url),
              office_location = coalesce($4, office_location),
              admin_note = case when $5 <> '' then $5 else admin_note end
        where id = $1
          and status in ('requested', 'rescheduled', 'confirmed')
        returning id`,
      [input.id, ctx.viewer.userId, input.meetUrl, input.officeLocation, input.adminNote],
    );
    if (!rows[0]) return fail('notFound');
    return ok('saved', { to: '/admin/meetings' });
  },
};

const RescheduleSchema = z.object({
  id: z.string().uuid(),
  startsAt: z.string().datetime(),
  durationMinutes: z.number().int().min(15).max(180).default(30),
  adminNote: z.string().trim().max(1000).default(''),
});

const rescheduleMeeting: AdminOperation<z.infer<typeof RescheduleSchema>> = {
  parse(form) {
    const rawStart = f.str(form, 'startsAt');
    let startsAt = parseKstDateTimeLocal(rawStart);
    if (!startsAt && rawStart) {
      const ms = Date.parse(rawStart);
      if (Number.isFinite(ms)) startsAt = new Date(ms).toISOString();
    }
    if (!startsAt) return { ok: false, detail: 'startsAt: valid KST date-time required' };
    const dur = Number.parseInt(f.str(form, 'durationMinutes') || '30', 10);
    return parsed(RescheduleSchema, {
      id: f.str(form, 'id'),
      startsAt,
      durationMinutes: Number.isFinite(dur) ? dur : 30,
      adminNote: f.text(form, 'adminNote'),
    });
  },
  async run(ctx: AdminContext, input) {
    if (!(await campaignOpsV2Ready(ctx.sql))) return fail('not_available_yet');
    const startsMs = Date.parse(input.startsAt);
    const endsAt = new Date(startsMs + input.durationMinutes * 60 * 1000).toISOString();
    try {
      const { rows } = await ctx.sql.query<{ id: string }>(
        `update brand_meeting_bookings
            set starts_at = $2::timestamptz,
                ends_at = $3::timestamptz,
                status = 'rescheduled',
                admin_note = case when $4 <> '' then $4 else admin_note end
          where id = $1
            and status in ('requested', 'confirmed', 'rescheduled')
          returning id`,
        [input.id, input.startsAt, endsAt, input.adminNote],
      );
      if (!rows[0]) return fail('notFound');
      return ok('saved', { to: '/admin/meetings' });
    } catch (err) {
      if ((err as { code?: string }).code === '23505') return fail('brandConflict', 'slot_taken');
      throw err;
    }
  },
};

const NoteOnlySchema = z.object({
  id: z.string().uuid(),
  adminNote: z.string().trim().max(1000).default(''),
});

const cancelMeeting: AdminOperation<z.infer<typeof NoteOnlySchema>> = {
  parse(form) {
    return parsed(NoteOnlySchema, { id: f.str(form, 'id'), adminNote: f.text(form, 'adminNote') });
  },
  async run(ctx: AdminContext, input) {
    if (!(await campaignOpsV2Ready(ctx.sql))) return fail('not_available_yet');
    const { rows } = await ctx.sql.query<{ id: string }>(
      `update brand_meeting_bookings
          set status = 'cancelled',
              cancelled_at = now(),
              admin_note = case when $2 <> '' then $2 else admin_note end
        where id = $1
          and status in ('requested', 'confirmed', 'rescheduled')
        returning id`,
      [input.id, input.adminNote],
    );
    if (!rows[0]) return fail('notFound');
    return ok('saved', { to: '/admin/meetings' });
  },
};

const completeMeeting: AdminOperation<z.infer<typeof NoteOnlySchema>> = {
  parse(form) {
    return parsed(NoteOnlySchema, { id: f.str(form, 'id'), adminNote: f.text(form, 'adminNote') });
  },
  async run(ctx: AdminContext, input) {
    if (!(await campaignOpsV2Ready(ctx.sql))) return fail('not_available_yet');
    const { rows } = await ctx.sql.query<{ id: string }>(
      `update brand_meeting_bookings
          set status = 'completed',
              admin_note = case when $2 <> '' then $2 else admin_note end
        where id = $1
          and status in ('requested', 'confirmed', 'rescheduled')
        returning id`,
      [input.id, input.adminNote],
    );
    if (!rows[0]) return fail('notFound');
    return ok('saved', { to: '/admin/meetings' });
  },
};

const AvailabilitySchema = z
  .object({
    weekday: z.number().int().min(0).max(6),
    startMinute: z.number().int().min(0).max(1410),
    endMinute: z.number().int().min(30).max(1440),
    lunchStartMinute: z.number().int().min(0).max(1440),
    lunchEndMinute: z.number().int().min(0).max(1440),
    slotMinutes: z.union([z.literal(30), z.literal(45), z.literal(60)]),
    active: z.boolean(),
  })
  .refine((v) => v.endMinute > v.startMinute, { message: 'endMinute must follow startMinute' })
  .refine((v) => v.lunchEndMinute >= v.lunchStartMinute, { message: 'lunchEndMinute must follow lunchStartMinute' });

const saveAvailability: AdminOperation<z.infer<typeof AvailabilitySchema>> = {
  parse(form) {
    return parsed(AvailabilitySchema, {
      weekday: Number.parseInt(f.str(form, 'weekday'), 10),
      startMinute: Number.parseInt(f.str(form, 'startMinute'), 10),
      endMinute: Number.parseInt(f.str(form, 'endMinute'), 10),
      lunchStartMinute: Number.parseInt(f.str(form, 'lunchStartMinute') || '720', 10),
      lunchEndMinute: Number.parseInt(f.str(form, 'lunchEndMinute') || '780', 10),
      slotMinutes: Number.parseInt(f.str(form, 'slotMinutes') || '30', 10),
      active: f.bool(form, 'active'),
    });
  },
  async run(ctx: AdminContext, input) {
    if (!(await campaignOpsV2Ready(ctx.sql))) return fail('not_available_yet');
    await ctx.sql.query(
      `insert into studio_meeting_availability
         (weekday, start_minute, end_minute, lunch_start_minute, lunch_end_minute, slot_minutes, active)
       values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (weekday) do update set
         start_minute = excluded.start_minute,
         end_minute = excluded.end_minute,
         lunch_start_minute = excluded.lunch_start_minute,
         lunch_end_minute = excluded.lunch_end_minute,
         slot_minutes = excluded.slot_minutes,
         active = excluded.active`,
      [
        input.weekday,
        input.startMinute,
        input.endMinute,
        input.lunchStartMinute,
        input.lunchEndMinute,
        input.slotMinutes,
        input.active,
      ],
    );
    return ok('saved', { to: '/admin/meetings' });
  },
};

export const BRAND_MEETING_OPERATIONS = {
  'brandMeeting.confirm': confirmMeeting,
  'brandMeeting.reschedule': rescheduleMeeting,
  'brandMeeting.cancel': cancelMeeting,
  'brandMeeting.complete': completeMeeting,
  'brandMeeting.availability.save': saveAvailability,
} as const;
