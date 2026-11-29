import { createSign } from 'node:crypto';

/**
 * Server-side Google Calendar API v3 adapter using Web `fetch` and `node:crypto`.
 * Supports either OAuth2 refresh tokens (`GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET`,
 * `GOOGLE_CALENDAR_REFRESH_TOKEN`) OR Service Account JWT (`GOOGLE_CALENDAR_SERVICE_ACCOUNT_EMAIL`,
 * `GOOGLE_CALENDAR_PRIVATE_KEY`), targeting `GOOGLE_CALENDAR_ID` (defaults to `'primary'`).
 *
 * When unconfigured or unreachable, callers fall back cleanly to internal DB availability slots
 * and staff-assigned meeting links without failing bookings.
 */

export interface CalendarBusyWindow {
  start: string;
  end: string;
}

export interface CreateCalendarEventInput {
  summary: string;
  description: string;
  startsAt: string;
  endsAt: string;
  attendeeEmail: string;
  format: 'in_person' | 'online';
  officeLocation?: string | null;
  requestId: string;
}

export interface CreateCalendarEventResult {
  eventId: string | null;
  meetUrl: string | null;
}

function readEnv(env: Record<string, string | undefined>, key: string): string {
  return (env[key] ?? '').trim();
}

export function isGoogleCalendarConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const hasOAuth = Boolean(
    readEnv(env, 'GOOGLE_CALENDAR_CLIENT_ID') &&
      readEnv(env, 'GOOGLE_CALENDAR_CLIENT_SECRET') &&
      readEnv(env, 'GOOGLE_CALENDAR_REFRESH_TOKEN'),
  );
  const hasServiceAccount = Boolean(
    readEnv(env, 'GOOGLE_CALENDAR_SERVICE_ACCOUNT_EMAIL') &&
      readEnv(env, 'GOOGLE_CALENDAR_PRIVATE_KEY'),
  );
  return hasOAuth || hasServiceAccount;
}

function calendarId(env: Record<string, string | undefined>): string {
  return readEnv(env, 'GOOGLE_CALENDAR_ID') || 'primary';
}

function base64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function fetchAccessToken(
  env: Record<string, string | undefined>,
  fetchImpl: typeof fetch,
): Promise<string | null> {
  const clientId = readEnv(env, 'GOOGLE_CALENDAR_CLIENT_ID');
  const clientSecret = readEnv(env, 'GOOGLE_CALENDAR_CLIENT_SECRET');
  const refreshToken = readEnv(env, 'GOOGLE_CALENDAR_REFRESH_TOKEN');

  if (clientId && clientSecret && refreshToken) {
    const res = await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }).toString(),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as { access_token?: string } | null;
    return typeof data?.access_token === 'string' ? data.access_token : null;
  }

  const email = readEnv(env, 'GOOGLE_CALENDAR_SERVICE_ACCOUNT_EMAIL');
  const rawKey = readEnv(env, 'GOOGLE_CALENDAR_PRIVATE_KEY').replace(/\\n/g, '\n');
  if (!email || !rawKey) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64Url(
    JSON.stringify({
      iss: email,
      scope: 'https://www.googleapis.com/auth/calendar',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  );
  const signingInput = `${header}.${payload}`;
  const signer = createSign('RSA-SHA256');
  signer.update(signingInput);
  const signature = base64Url(signer.sign(rawKey));
  const assertion = `${signingInput}.${signature}`;

  const res = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  });
  if (!res.ok) return null;
  const data = (await res.json().catch(() => null)) as { access_token?: string } | null;
  return typeof data?.access_token === 'string' ? data.access_token : null;
}

export async function fetchCalendarBusyWindows(
  fromIso: string,
  toIso: string,
  options?: { env?: Record<string, string | undefined>; fetchImpl?: typeof fetch },
): Promise<CalendarBusyWindow[]> {
  const env = options?.env ?? process.env;
  const fetchImpl = options?.fetchImpl ?? fetch;
  if (!isGoogleCalendarConfigured(env)) return [];

  try {
    const token = await fetchAccessToken(env, fetchImpl);
    if (!token) return [];
    const targetId = calendarId(env);
    const res = await fetchImpl('https://www.googleapis.com/calendar/v3/freeBusy', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        timeMin: fromIso,
        timeMax: toIso,
        timeZone: 'Asia/Seoul',
        items: [{ id: targetId }],
      }),
    });
    if (!res.ok) return [];
    const body = (await res.json().catch(() => null)) as {
      calendars?: Record<string, { busy?: Array<{ start?: string; end?: string }> }>;
    } | null;
    const busyList = body?.calendars?.[targetId]?.busy ?? [];
    return busyList
      .filter((w): w is { start: string; end: string } => typeof w.start === 'string' && typeof w.end === 'string')
      .map((w) => ({ start: w.start, end: w.end }));
  } catch {
    return [];
  }
}

export async function createCalendarEvent(
  input: CreateCalendarEventInput,
  options?: { env?: Record<string, string | undefined>; fetchImpl?: typeof fetch },
): Promise<CreateCalendarEventResult> {
  const env = options?.env ?? process.env;
  const fetchImpl = options?.fetchImpl ?? fetch;
  if (!isGoogleCalendarConfigured(env)) return { eventId: null, meetUrl: null };

  try {
    const token = await fetchAccessToken(env, fetchImpl);
    if (!token) return { eventId: null, meetUrl: null };
    const targetId = encodeURIComponent(calendarId(env));
    const url = `https://www.googleapis.com/calendar/v3/calendars/${targetId}/events?conferenceDataVersion=1`;

    const payload: Record<string, unknown> = {
      summary: input.summary,
      description: input.description,
      start: { dateTime: input.startsAt, timeZone: 'Asia/Seoul' },
      end: { dateTime: input.endsAt, timeZone: 'Asia/Seoul' },
      attendees: input.attendeeEmail ? [{ email: input.attendeeEmail }] : [],
    };
    if (input.format === 'online') {
      payload.conferenceData = {
        createRequest: {
          requestId: input.requestId,
          conferenceSolutionKey: { type: 'hangoutsMeet' },
        },
      };
    } else if (input.officeLocation) {
      payload.location = input.officeLocation;
    }

    const res = await fetchImpl(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return { eventId: null, meetUrl: null };
    const data = (await res.json().catch(() => null)) as {
      id?: string;
      hangoutLink?: string;
      conferenceData?: { entryPoints?: Array<{ entryPointType?: string; uri?: string }> };
    } | null;
    const meetEntry = data?.conferenceData?.entryPoints?.find(
      (ep) => ep.entryPointType === 'video' && typeof ep.uri === 'string',
    )?.uri;
    return {
      eventId: typeof data?.id === 'string' ? data.id : null,
      meetUrl: meetEntry ?? (typeof data?.hangoutLink === 'string' ? data.hangoutLink : null),
    };
  } catch {
    return { eventId: null, meetUrl: null };
  }
}
