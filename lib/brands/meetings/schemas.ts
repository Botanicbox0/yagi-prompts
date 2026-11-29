import { z } from 'zod';

export const MEETING_REGIONS = ['seoul', 'outside_seoul', 'overseas'] as const;
export type MeetingRegion = (typeof MEETING_REGIONS)[number];

export const MEETING_FORMATS = ['in_person', 'online'] as const;
export type MeetingFormat = (typeof MEETING_FORMATS)[number];

export const MEETING_STATUSES = [
  'requested',
  'confirmed',
  'rescheduled',
  'cancelled',
  'completed',
] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];

export const DEFAULT_SEOUL_OFFICE_LOCATION =
  '서울특별시 강남구 (예약 확정 시 상세 호수 및 방문 안내 전달)';

export function allowedFormatsForRegion(region: MeetingRegion): readonly MeetingFormat[] {
  return region === 'seoul' ? (['in_person', 'online'] as const) : (['online'] as const);
}

export function normalizeMeetingFormatForRegion(
  region: MeetingRegion,
  format: MeetingFormat,
): MeetingFormat {
  return region === 'seoul' ? format : 'online';
}

export const CreateMeetingSchema = z
  .object({
    organizationId: z.string().uuid(),
    projectId: z.string().uuid().nullable().optional(),
    contactName: z.string().trim().min(1).max(80),
    contactEmail: z.string().trim().email().max(254),
    contactPhone: z.string().trim().max(40).default(''),
    region: z.enum(MEETING_REGIONS),
    format: z.enum(MEETING_FORMATS),
    startsAt: z.string().datetime(),
    durationMinutes: z.number().int().refine((v) => v === 30 || v === 45 || v === 60).default(30),
    topic: z.string().trim().max(500).default(''),
    budgetHint: z.string().trim().max(120).default(''),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.region !== 'seoul' && val.format !== 'online') {
      ctx.addIssue({
        code: 'custom',
        path: ['format'],
        message: 'Outside-Seoul and overseas locations must use online video meetings',
      });
    }
  });

export type CreateMeetingInput = z.infer<typeof CreateMeetingSchema>;

export const AvailabilitySaveSchema = z
  .object({
    weekday: z.number().int().min(0).max(6),
    startMinute: z.number().int().min(0).max(1410),
    endMinute: z.number().int().min(30).max(1440),
    lunchStartMinute: z.number().int().min(0).max(1440).default(720),
    lunchEndMinute: z.number().int().min(0).max(1440).default(780),
    slotMinutes: z.number().int().refine((v) => v === 30 || v === 45 || v === 60).default(30),
    active: z.boolean().default(true),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.endMinute <= v.startMinute) {
      ctx.addIssue({ code: 'custom', path: ['endMinute'], message: 'endMinute must follow startMinute' });
    }
    if (v.lunchEndMinute < v.lunchStartMinute) {
      ctx.addIssue({ code: 'custom', path: ['lunchEndMinute'], message: 'lunchEndMinute invalid' });
    }
  });
