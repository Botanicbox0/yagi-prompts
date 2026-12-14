import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const state = vi.hoisted(() => ({ auth: vi.fn(), setSession: vi.fn(), profile: vi.fn(), revoke: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: { signInWithPassword: state.auth, signOut: state.revoke } }) }));
vi.mock('@/lib/supabase/auth-client', () => ({ isAuthConfigured: () => true, supabaseUrl: () => 'https://fixture.supabase.co', supabaseAnonKey: () => 'test-only', createAuthServerClient: async () => ({ auth: { setSession: state.setSession, signOut: vi.fn() } }) }));
vi.mock('@/lib/supabase/data-client', () => ({ createDataClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: state.profile }) }) }) }) }));
import { POST } from '@/app/auth/review/login/route';
function request(host = 'twings.app', origin = `https://${host}`, body = 'email=pg-review%40twings.app&password=test-password&locale=ko', type = 'application/x-www-form-urlencoded') {
  return new NextRequest(`https://${host}/auth/review/login`, { method: 'POST', headers: { host, origin, 'content-type': type }, body });
}
describe('review login HTTP boundary', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns 404 when TWINGS_REVIEW_LOGIN is not enabled (default closed after Toss approval)', async () => {
    state.auth.mockClear();
    expect((await POST(request())).status).toBe(404);
    expect(state.auth).not.toHaveBeenCalled();
  });

  it('rejects cross-origin requests, workspace hosts, oversized bodies and wrong content type before authentication', async () => {
    vi.stubEnv('TWINGS_REVIEW_LOGIN', 'on');
    state.auth.mockClear();
    expect((await POST(request('twings.app', 'https://evil.invalid'))).status).toBe(403);
    expect((await POST(request('admin.twings.app'))).status).toBe(404);
    expect((await POST(request('brand.twings.app'))).status).toBe(404);
    expect((await POST(request('twings.app', 'https://twings.app', 'x'.repeat(4097)))).status).toBe(413);
    expect((await POST(request('twings.app', 'https://twings.app', '{}', 'application/json'))).status).toBe(415);
    expect(state.auth).not.toHaveBeenCalled();
  });
  it('sets the verified ordinary session and redirects without secrets in the URL', async () => {
    vi.stubEnv('TWINGS_REVIEW_LOGIN', 'on');
    state.auth.mockResolvedValue({ data: { user: { id: 'review-id', app_metadata: { purpose: 'toss_review' } }, session: { access_token: 'test-access', refresh_token: 'test-refresh' } }, error: null });
    state.profile.mockResolvedValue({ data: { is_admin: false }, error: null });
    state.setSession.mockResolvedValue({ error: null });
    const response = await POST(request());
    expect(response.status).toBe(303);
    // Founder 2026-10-22: a login lands on the formats, never on the account page.
    expect(response.headers.get('location')).toBe('https://twings.app/ko/video');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(state.setSession).toHaveBeenCalledWith({ access_token: 'test-access', refresh_token: 'test-refresh' });
  });
  it('returns the reviewer to the template they came from, and never to another origin', async () => {
    vi.stubEnv('TWINGS_REVIEW_LOGIN', 'on');
    state.auth.mockResolvedValue({ data: { user: { id: 'review-id', app_metadata: { purpose: 'toss_review' } }, session: { access_token: 'test-access', refresh_token: 'test-refresh' } }, error: null });
    state.profile.mockResolvedValue({ data: { is_admin: false }, error: null });
    state.setSession.mockResolvedValue({ error: null });
    const back = await POST(request('twings.app', 'https://twings.app', 'email=pg-review%40twings.app&password=test-password&locale=ko&next=%2Fko%2Ft%2Fseoul-90s%23make'));
    expect(back.headers.get('location')).toBe('https://twings.app/ko/t/seoul-90s#make');
    const forged = await POST(request('twings.app', 'https://twings.app', 'email=pg-review%40twings.app&password=test-password&locale=ko&next=https%3A%2F%2Fevil.example%2F'));
    expect(forged.headers.get('location')).toBe('https://twings.app/ko/video');
  });
  it('never commits a profile with admin access and returns only a generic error', async () => {
    vi.stubEnv('TWINGS_REVIEW_LOGIN', 'on');
    state.setSession.mockClear();
    state.auth.mockResolvedValue({ data: { user: { id: 'review-id', app_metadata: { purpose: 'toss_review' } }, session: { access_token: 'test-access', refresh_token: 'test-refresh' } }, error: null });
    state.profile.mockResolvedValue({ data: { is_admin: true }, error: null });
    const response = await POST(request());
    expect(response.headers.get('location')).toBe('https://twings.app/auth/review?locale=ko&error=invalid');
    expect(state.setSession).not.toHaveBeenCalled();
    expect(state.revoke).toHaveBeenCalledWith({ scope: 'local' });
  });
});
