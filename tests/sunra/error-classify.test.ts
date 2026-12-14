import { describe, expect, it } from 'vitest';
import { classifySunraRefusal } from '@/lib/sunra/error-classify';

describe('classifySunraRefusal', () => {
  it('detects copyright / trademark / IP refusals across code, reason, and message', () => {
    expect(classifySunraRefusal({ code: 'copyright', message: 'blocked' })).toBe('copyright');
    expect(
      classifySunraRefusal({
        code: 'failed',
        reason: '',
        message: 'Generation rejected: intellectual property policy for protected character',
      }),
    ).toBe('copyright');
    expect(
      classifySunraRefusal({
        code: 'PREDICTION_UNSAFE_CONTENT',
        reason: 'third-party IP infringement',
        message: 'Contains trademarked logo',
      }),
    ).toBe('copyright');
  });

  it('detects real-person / celebrity face policy blocks', () => {
    expect(
      classifySunraRefusal({
        code: 'content_policy_violation',
        reason: 'real-person likeness detected',
      }),
    ).toBe('real_person');
    expect(classifySunraRefusal({ message: 'Celebrity face policy triggered' })).toBe('real_person');
  });

  it('detects provider safety filter wording inside error.message even without unsafe code', () => {
    expect(
      classifySunraRefusal({
        code: 'PROVIDER_ERROR',
        message: 'Generation was declined by the provider safety filter. Please adjust your prompt.',
      }),
    ).toBe('safety_filter');
    expect(classifySunraRefusal({ moderated: true, code: 'bad_request' })).toBe('safety_filter');
    expect(classifySunraRefusal({ code: 'SENSITIVE_WORD_ERROR' })).toBe('safety_filter');
  });

  it('returns null for ordinary operational or validation errors', () => {
    expect(classifySunraRefusal({ code: 'rate_limited', message: 'Too many requests' })).toBeNull();
    expect(classifySunraRefusal({ code: 'insufficient_credit', message: 'Insufficient balance' })).toBeNull();
  });
});
