import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from '@/middleware';
import { refusalMessage } from '@/components/admin/prompt-create-feedback';
import { LOCALE_COOKIE } from '@/lib/i18n/config';

describe('Phase 4 Aside QA bug fixes', () => {
  it('redirects locale-prefixed app routes like /ko/creators/workspace to /creators/workspace with LOCALE_COOKIE', async () => {
    const req = new NextRequest('https://twings.app/ko/creators/workspace?tab=payouts', {
      method: 'GET',
      headers: { host: 'twings.app' },
    });
    const res = await middleware(req);
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('https://twings.app/creators/workspace?tab=payouts');
    expect(res.cookies.get(LOCALE_COOKIE)?.value).toBe('ko');
  });

  it('redirects /en/identity/social to /identity/social preserving locale cookie', async () => {
    const req = new NextRequest('https://twings.app/en/identity/social', {
      method: 'GET',
      headers: { host: 'twings.app' },
    });
    const res = await middleware(req);
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('https://twings.app/identity/social');
    expect(res.cookies.get(LOCALE_COOKIE)?.value).toBe('en');
  });

  it('never redirects public consumer template routes /ko/t/<slug> or /en/t/<slug>', async () => {
    for (const url of ['https://twings.app/ko/t/neon-alley-dolly', 'https://twings.app/en/t/neon-alley-dolly']) {
      const req = new NextRequest(url, {
        method: 'GET',
        headers: { host: 'twings.app' },
      });
      const res = await middleware(req);
      expect(res.status, url).not.toBe(307);
      expect(res.headers.get('location'), url).toBeNull();
    }
  });

  it('keeps refusalMessage backward compatible for lock-block callers', () => {
    const labels = {
      useCase: '용도를 선택하세요',
      poster: '포스터를 올려주세요',
      invalid: '입력값을 확인하세요',
      upload: '업로드 실패',
      session: '세션 만료',
      uncertain: '알 수 없는 오류',
      retained: '유지됨',
      publishing: '게시 중',
    };
    expect(refusalMessage({ ok: false, code: 'invalid', detail: 'runtimeSeconds: out of range' }, labels)).toEqual({
      message: '입력값을 확인하세요',
      lock: null,
    });
  });
});
