/**
 * Classifies Sunra / upstream generation refusal errors across `code`, `reason`, and `message`
 * so customers receive honest, actionable explanations instead of opaque "unavailable" messages.
 */

export type SunraRefusalKind = 'copyright' | 'real_person' | 'safety_filter';

const UNSAFE_CODES = new Set([
  'unsafe_content',
  'PREDICTION_UNSAFE_CONTENT',
  'content_policy_violation',
  'copyright',
  'SENSITIVE_WORD_ERROR',
]);

const COPYRIGHT_RE =
  /copyright|trademark|intellectual[-_ ]?property|\bip[-_ ]?(?:violation|infringement|policy|protected)\b|protected[-_ ]?(?:character|brand|work)|third[-_ ]?party[-_ ]?(?:ip|rights|character)|dmca|unauthorized[-_ ]?(?:character|likeness|brand)/i;

const REAL_PERSON_RE =
  /real[-_ ]?person|celebrity|public[-_ ]?figure|identifiable[-_ ]?(?:person|face)|face[-_ ]?policy/i;

const SAFETY_FILTER_RE =
  /moderation|unsafe|sensitive|content[-_ ]?policy|safety[-_ ]?(?:filter|policy|check|system)|policy[-_ ]?violation|declined by the provider/i;

export interface SunraRefusalInput {
  code?: string | null;
  reason?: string | null;
  message?: string | null;
  moderated?: boolean;
}

export function classifySunraRefusal(input: SunraRefusalInput): SunraRefusalKind | null {
  const code = (input.code ?? '').trim();
  const reason = (input.reason ?? '').trim();
  const message = (input.message ?? '').trim();
  const combined = [code, reason, message].filter(Boolean).join(' ');

  if (combined && COPYRIGHT_RE.test(combined)) {
    return 'copyright';
  }
  if (combined && REAL_PERSON_RE.test(combined)) {
    return 'real_person';
  }
  if (input.moderated === true || UNSAFE_CODES.has(code) || (combined && SAFETY_FILTER_RE.test(combined))) {
    return 'safety_filter';
  }
  return null;
}
