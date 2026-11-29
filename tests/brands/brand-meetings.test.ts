import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminHarness, expectOk, viewerOf, ADMIN_VIEWER, type AdminHarness } from '@/tests/helpers/admin';
import { runner } from '@/tests/helpers/pglite';
import { seedProfile } from '@/tests/helpers/billing';
import {
  createMeetingBooking,
  listAvailableMeetingSlots,
  listOrganizationMeetings,
} from '@/lib/brands/meetings/service';
import type { Viewer } from '@/lib/auth/identity';

const OWNER_ID = 'f0000000-0000-4000-8000-000000000002';
const OWNER_EMAIL = 'pro@playbook.test';
const ORG_ID = 'a0000000-0000-4000-8000-000000000111';

const ownerViewer: Viewer = {
  tier: 'pro',
  userId: OWNER_ID,
  email: OWNER_EMAIL,
  isAdmin: false,
  locale: 'ko',
};

describe('Brand Meeting Scheduler (PGlite)', () => {
  let h: AdminHarness;
  const futureStartsAt = new Date(Date.UTC(2030, 0, 7, 2, 0, 0)).toISOString(); // Monday 11:00 KST

  beforeEach(async () => {
    vi.stubEnv('BRAND_STUDIO_V2', 'on');
    vi.stubEnv('BRAND_ROOMS', 'on');
    vi.stubEnv('BRAND_CAMPAIGN_OPS', 'on');
    h = await adminHarness();
    const sql = runner(h.db);
    await seedProfile(sql, { id: ADMIN_VIEWER.userId!, email: ADMIN_VIEWER.email! });
    await seedProfile(sql, { id: OWNER_ID, email: OWNER_EMAIL });
    await sql.query(
      `insert into brand_organizations (id, name, created_by, request_id) values ($1, $2, $3, $4)`,
      [ORG_ID, 'Meeting Org', OWNER_ID, randomUUID()],
    );
    await sql.query(
      `insert into brand_memberships (id, organization_id, user_id, role) values ($1, $2, $3, 'owner')`,
      [randomUUID(), ORG_ID, OWNER_ID],
    );
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await h.close();
  });

  it('allows Seoul in-person/online while strictly blocking in-person for outside_seoul and overseas', async () => {
    const sql = runner(h.db);
    const now = new Date('2030-01-01T00:00:00Z');

    for (const region of ['outside_seoul', 'overseas'] as const) {
      const rejected = await createMeetingBooking(
        { sql, verifiedEmail: OWNER_EMAIL, now },
        ownerViewer,
        {
          organizationId: ORG_ID,
          contactName: 'Kim Brand',
          contactEmail: 'brand@example.com',
          region,
          format: 'in_person',
          startsAt: futureStartsAt,
        },
      );
      expect(rejected).toEqual({ ok: false, code: 'online_only_outside_seoul' });

      await expect(
        sql.query(
          `insert into brand_meeting_bookings
             (organization_id, requester_user_id, contact_name, contact_email, region, format, starts_at, ends_at)
           values ($1, $2, 'Bypass', 'bypass@example.com', $3, 'in_person', $4::timestamptz, $5::timestamptz)`,
          [ORG_ID, OWNER_ID, region, futureStartsAt, new Date(Date.parse(futureStartsAt) + 1800000).toISOString()],
        ),
      ).rejects.toThrow();
    }

    const okSeoul = await createMeetingBooking(
      { sql, verifiedEmail: OWNER_EMAIL, now },
      ownerViewer,
      {
        organizationId: ORG_ID,
        contactName: 'Kim Seoul',
        contactEmail: 'seoul@example.com',
        region: 'seoul',
        format: 'in_person',
        startsAt: futureStartsAt,
        budgetHint: '10,000,000 KRW',
      },
    );
    expect(okSeoul.ok).toBe(true);
    if (okSeoul.ok) {
      expect(okSeoul.booking.format).toBe('in_person');
      expect(okSeoul.booking.officeLocation).toBeTruthy();
    }

    const secondSlot = new Date(Date.parse(futureStartsAt) + 60 * 60 * 1000).toISOString();
    const okOverseas = await createMeetingBooking(
      { sql, verifiedEmail: OWNER_EMAIL, now },
      ownerViewer,
      {
        organizationId: ORG_ID,
        contactName: 'Global Brand',
        contactEmail: 'global@example.com',
        region: 'overseas',
        format: 'online',
        startsAt: secondSlot,
      },
    );
    expect(okOverseas.ok).toBe(true);
  });

  it('prevents double-booking the same slot, filters busy calendar slots, and routes admin lifecycle ops', async () => {
    const sql = runner(h.db);
    const now = new Date('2030-01-01T00:00:00Z');
    const slotStart = new Date('2030-01-07T02:00:00Z').toISOString(); // Monday 11:00 KST
    const busyCalendarStart = new Date('2030-01-07T01:00:00Z').toISOString(); // Monday 10:00 KST

    const first = await createMeetingBooking(
      { sql, verifiedEmail: OWNER_EMAIL, now },
      ownerViewer,
      {
        organizationId: ORG_ID,
        contactName: 'First Lead',
        contactEmail: 'lead@example.com',
        region: 'seoul',
        format: 'online',
        startsAt: slotStart,
      },
    );
    expect(first.ok).toBe(true);
    const bookingId = first.ok ? first.booking.id : '';

    const clash = await createMeetingBooking(
      { sql, verifiedEmail: OWNER_EMAIL, now },
      ownerViewer,
      {
        organizationId: ORG_ID,
        contactName: 'Second Lead',
        contactEmail: 'second@example.com',
        region: 'outside_seoul',
        format: 'online',
        startsAt: slotStart,
      },
    );
    expect(clash).toEqual({ ok: false, code: 'slot_taken' });

    const slots = await listAvailableMeetingSlots(sql, {
      fromDateKst: '2030-01-07',
      days: 1,
      now: new Date('2030-01-06T00:00:00Z'),
      busyLoader: async () => [
        {
          start: busyCalendarStart,
          end: new Date(Date.parse(busyCalendarStart) + 30 * 60 * 1000).toISOString(),
        },
      ],
    });
    expect(slots.some((s) => s.kstTime === '10:00')).toBe(false);
    expect(slots.some((s) => s.kstTime === '11:00')).toBe(false);
    expect(slots.some((s) => s.kstTime === '11:30')).toBe(true);

    // Non-admin cannot confirm
    const nonAdmin = await h.run('brandMeeting.confirm', { id: bookingId, meetUrl: 'https://meet.google.com/abc-defg-hij' }, viewerOf('pro'));
    expect(nonAdmin).toEqual({ ok: false, code: 'forbidden' });

    expectOk(await h.run('brandMeeting.confirm', { id: bookingId, meetUrl: 'https://meet.google.com/abc-defg-hij' }));
    expectOk(await h.run('brandMeeting.complete', { id: bookingId, adminNote: 'Scope confirmed' }));

    const listed = await listOrganizationMeetings({ sql, verifiedEmail: OWNER_EMAIL }, ownerViewer, ORG_ID);
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      expect(listed.meetings[0]?.status).toBe('completed');
      expect(listed.meetings[0]?.meetUrl).toBe('https://meet.google.com/abc-defg-hij');
    }
  });
});
