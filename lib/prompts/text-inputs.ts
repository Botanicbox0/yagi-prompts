import { z } from 'zod';

/**
 * Shared contract for per-template custom text input slots (`prompt_items.text_inputs` jsonb,
 * `render_jobs.custom_text_inputs` jsonb, `billing_payments.custom_text_inputs` jsonb — migration 0236).
 *
 * Pure, zero Node/DB imports so both browser UI components and server order/render pipelines
 * share the exact same schema and validation rules.
 *
 * Security boundaries:
 *   1. `toPublicTemplateTextInputs` drops `token` (e.g. `[CUSTOM_NAME]`) completely so internal
 *      prompt placeholders never leak into static `PromptCard` HTML or client bundles.
 *   2. `sanitizeCustomTextInputs` rejects control characters, newlines, template delimiters
 *      (`{{`, `}}`, `[`, `]`, `<`, `>`, `` ` ``, `\`), reference handle syntax (`@image1`), and
 *      prompt-injection overrides before any order is created or any engine call is made.
 *   3. `latin_name` permits only Latin letters, digits, spaces, `-`, `'`, `.` (max 24 chars).
 *   4. `applyCustomTextInputs` uses literal split/join substitution (no RegExp `$` replacement traps).
 */

export const TEMPLATE_TEXT_INPUT_PATTERNS = ['latin_name', 'free_short'] as const;
export type TemplateTextInputPattern = (typeof TEMPLATE_TEXT_INPUT_PATTERNS)[number];

export const TEMPLATE_TEXT_INPUT_MAX_SLOTS = 6;
export const TEMPLATE_TEXT_INPUT_MAX_LENGTH_CAP = 80;
export const TEMPLATE_TEXT_INPUT_LATIN_NAME_MAX_LENGTH = 24;
export const TEMPLATE_TEXT_INPUT_MAX_OPTIONS = 8;
const TEMPLATE_TEXT_INPUT_OPTION_PROMPT_MAX_LENGTH = 400;

const KEY_RE = /^[a-z][a-z0-9_]{0,31}$/;
const OPTION_VALUE_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const OPTION_PROMPT_UNSAFE_RE = /[\u0000-\u001F\u007F-\u009F\r\n\u2028\u2029]|\{\{|\}\}|@(?:image|audio|video)\s*\d+/i;
const DISALLOWED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const TemplateTextInputOptionSchema = z.object({
  value: z
    .string()
    .trim()
    .regex(OPTION_VALUE_RE, 'option value must be lowercase slug (max 32 chars)'),
  labelKo: z.string().trim().min(1).max(60),
  labelEn: z.string().trim().min(1).max(60),
  promptText: z
    .string()
    .trim()
    .min(1)
    .max(TEMPLATE_TEXT_INPUT_OPTION_PROMPT_MAX_LENGTH)
    .refine((value) => !OPTION_PROMPT_UNSAFE_RE.test(value), 'unsafe option promptText'),
});

export type TemplateTextInputOption = z.infer<typeof TemplateTextInputOptionSchema>;

export const TemplateTextInputSpecSchema = z
  .object({
    key: z
      .string()
      .trim()
      .regex(KEY_RE, 'key must be lowercase snake_case starting with a letter (max 32 chars)')
      .refine((value) => !DISALLOWED_KEYS.has(value), 'disallowed key'),
    token: z.string().trim().min(2).max(64),
    labelKo: z.string().trim().min(1).max(80),
    labelEn: z.string().trim().min(1).max(80),
    placeholderKo: z.string().trim().max(80).optional(),
    placeholderEn: z.string().trim().max(80).optional(),
    maxLength: z.number().int().min(1).max(TEMPLATE_TEXT_INPUT_MAX_LENGTH_CAP),
    pattern: z.enum(TEMPLATE_TEXT_INPUT_PATTERNS).default('free_short'),
    required: z.boolean().default(true),
    defaultValue: z.string().trim().max(TEMPLATE_TEXT_INPUT_MAX_LENGTH_CAP).optional(),
    options: z.array(TemplateTextInputOptionSchema).min(2).max(TEMPLATE_TEXT_INPUT_MAX_OPTIONS).optional(),
  })
  .superRefine((spec, ctx) => {
    if (!spec.options) return;
    const seen = new Set<string>();
    spec.options.forEach((opt, idx) => {
      if (seen.has(opt.value)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `duplicate option value: ${opt.value}`,
          path: ['options', idx, 'value'],
        });
      }
      seen.add(opt.value);
    });
    if (spec.defaultValue !== undefined && spec.defaultValue !== '' && !seen.has(spec.defaultValue)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `defaultValue must match one of options: ${spec.defaultValue}`,
        path: ['defaultValue'],
      });
    }
  });

export type TemplateTextInputSpec = z.infer<typeof TemplateTextInputSpecSchema>;

/** Reusable discrete ambient bystander reaction language selector (server-side promptText substitution). */
export const AMBIENT_LANGUAGE_TEXT_INPUT_PRESET: TemplateTextInputSpec = {
  key: 'ambient_language',
  token: '[AMBIENT_SPEECH_DIRECTIVE]',
  labelKo: '주변 현장음 언어',
  labelEn: 'Ambient crowd language',
  maxLength: 32,
  pattern: 'free_short',
  required: true,
  defaultValue: 'ko',
  options: [
    {
      value: 'ko',
      labelKo: '한국어',
      labelEn: 'Korean',
      promptText:
        'startled and amazed street bystanders gasping and calling out short natural reactions in Korean ("헐, 저게 뭐야?!", "미쳤다, 저기 좀 봐!", delighted laughter and gasps)',
    },
    {
      value: 'en',
      labelKo: '영어 (NYC 현지)',
      labelEn: 'English (NYC)',
      promptText:
        'startled and delighted New York street bystanders gasping and calling out short natural reactions in American English ("Yo, what is that?!", "Oh my god, look at the size of it!", amazed laughter and cheers)',
    },
    {
      value: 'ja',
      labelKo: '일본어',
      labelEn: 'Japanese',
      promptText:
        'amazed street bystanders gasping and exclaiming short natural reactions in Japanese ("えっ、あれ何？！", "すごっ、でっか！", delighted laughter and gasps)',
    },
    {
      value: 'nonverbal',
      labelKo: '대사 없이 현장음만',
      labelEn: 'Ambient & gasps only',
      promptText:
        'wordless crowd gasps, breathless laughter, and distant amazed murmurs with zero intelligible spoken words in any language',
    },
  ],
};

export const TemplateTextInputsSchema = z
  .array(TemplateTextInputSpecSchema)
  .max(TEMPLATE_TEXT_INPUT_MAX_SLOTS)
  .superRefine((specs, ctx) => {
    const keys = new Set<string>();
    const tokens = new Set<string>();
    specs.forEach((spec, index) => {
      if (keys.has(spec.key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `duplicate text input key: ${spec.key}`,
          path: [index, 'key'],
        });
      }
      keys.add(spec.key);
      if (tokens.has(spec.token)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `duplicate text input token: ${spec.token}`,
          path: [index, 'token'],
        });
      }
      tokens.add(spec.token);
    });
  });

/**
 * Customer-safe discrete option projection (omits server-only `promptText`).
 */
export interface PublicTemplateTextInputOption {
  value: string;
  labelKo: string;
  labelEn: string;
}

/**
 * Customer-safe public projection placed on `PromptCard` and `StudioStyle`.
 * Intentionally omits `token` and option `promptText` so raw prompt markers never reach public HTML or client UI.
 */
export interface PublicTemplateTextInputSpec {
  key: string;
  labelKo: string;
  labelEn: string;
  placeholderKo?: string;
  placeholderEn?: string;
  maxLength: number;
  pattern: TemplateTextInputPattern;
  required: boolean;
  defaultValue?: string;
  options?: PublicTemplateTextInputOption[];
}

export type CustomTextInputValues = Record<string, string>;

export type CustomTextInputFieldReason = 'required' | 'too_long' | 'pattern' | 'unsafe';

export type CustomTextInputFieldValidation =
  | { ok: true; value: string }
  | { ok: false; code: 'text_input_required' | 'text_input_invalid'; reason: CustomTextInputFieldReason };

export type SanitizeCustomTextInputsResult =
  | { ok: true; values: CustomTextInputValues | null }
  | {
      ok: false;
      code: 'text_input_required' | 'text_input_invalid';
      key: string;
      reason: CustomTextInputFieldReason;
    };

/** Effective character cap for a spec (`latin_name` is hard-capped at 24 characters). */
export function effectiveMaxLength(
  spec: Pick<PublicTemplateTextInputSpec, 'maxLength' | 'pattern'>,
): number {
  const clamped = Math.max(1, Math.min(TEMPLATE_TEXT_INPUT_MAX_LENGTH_CAP, Math.floor(spec.maxLength)));
  return spec.pattern === 'latin_name'
    ? Math.min(clamped, TEMPLATE_TEXT_INPUT_LATIN_NAME_MAX_LENGTH)
    : clamped;
}

/** Tolerant parser for DB jsonb (`prompt_items.text_inputs`): null/absent/malformed → `[]`. */
export function parseTemplateTextInputs(raw: unknown): TemplateTextInputSpec[] {
  if (raw === null || raw === undefined) return [];
  let candidate: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      candidate = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  const parsed = TemplateTextInputsSchema.safeParse(candidate);
  return parsed.success ? parsed.data : [];
}

/** Public projection for `PromptCard` / consumer UI — drops internal `token` and option `promptText`. */
export function toPublicTemplateTextInputs(
  specs: readonly TemplateTextInputSpec[],
): PublicTemplateTextInputSpec[] {
  return specs.map((spec) => ({
    key: spec.key,
    labelKo: spec.labelKo,
    labelEn: spec.labelEn,
    ...(spec.placeholderKo ? { placeholderKo: spec.placeholderKo } : {}),
    ...(spec.placeholderEn ? { placeholderEn: spec.placeholderEn } : {}),
    maxLength: effectiveMaxLength(spec),
    pattern: spec.pattern,
    required: spec.required,
    ...(spec.defaultValue !== undefined ? { defaultValue: spec.defaultValue } : {}),
    ...(spec.options?.length
      ? {
          options: spec.options.map(({ value, labelKo, labelEn }) => ({
            value,
            labelKo,
            labelEn,
          })),
        }
      : {}),
  }));
}

/**
 * Parses a FormData JSON string or DB jsonb object into a plain `Record<string, string>`.
 * Prototype keys and non-string entries are ignored; returns `null` when absent or empty.
 */
export function parseCustomTextInputsPayload(raw: unknown): CustomTextInputValues | null {
  if (raw === null || raw === undefined) return null;
  let candidate: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      candidate = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return null;
  const out: CustomTextInputValues = {};
  let count = 0;
  for (const [key, value] of Object.entries(candidate as Record<string, unknown>)) {
    if (!KEY_RE.test(key) || DISALLOWED_KEYS.has(key)) continue;
    if (typeof value !== 'string') continue;
    if (count >= TEMPLATE_TEXT_INPUT_MAX_SLOTS * 2) break;
    out[key] = value;
    count += 1;
  }
  return count > 0 ? out : null;
}

const CONTROL_OR_NEWLINE_RE = /[\u0000-\u001F\u007F-\u009F\r\n\u2028\u2029]/;
const DELIMITER_OR_SYNTAX_RE = /\{\{|\}\}|[\[\]<>`\\]/;
const HANDLE_TOKEN_RE = /@(?:image|audio|video)\s*\d+/i;
const PROMPT_INJECTION_RE =
  /\b(?:ignore\s+(?:all\s+|any\s+)?(?:previous|prior|above)|disregard\s+(?:all\s+|any\s+)?(?:previous|prior|above|instructions?)|system\s*prompt|override\s+(?:instructions?|prompt)|developer\s+message|verbatim\s*:|sole\s+identity|reference\s+image)\b/i;

/** Latin letters, digits, spaces, hyphen, apostrophe, and period; must contain >= 1 letter or digit. */
const LATIN_NAME_CHARS_RE = /^[A-Za-z0-9 '\-.]+$/;
const LATIN_NAME_ALNUM_RE = /[A-Za-z0-9]/;

export function hasUnsafeTextInput(raw: string): boolean {
  return (
    CONTROL_OR_NEWLINE_RE.test(raw) ||
    DELIMITER_OR_SYNTAX_RE.test(raw) ||
    HANDLE_TOKEN_RE.test(raw) ||
    PROMPT_INJECTION_RE.test(raw)
  );
}

/**
 * Validates and normalizes one customer text input against its spec.
 * Used on both the client (inline form feedback) and the server (`sanitizeCustomTextInputs`).
 */
export function validateCustomTextInputField(
  spec: Pick<PublicTemplateTextInputSpec, 'maxLength' | 'pattern' | 'required' | 'defaultValue' | 'options'>,
  rawValue: string | undefined,
): CustomTextInputFieldValidation {
  const source = rawValue !== undefined ? rawValue : (spec.defaultValue ?? '');
  if (CONTROL_OR_NEWLINE_RE.test(source)) {
    return { ok: false, code: 'text_input_invalid', reason: 'unsafe' };
  }
  const normalized = source.trim().replace(/ {2,}/g, ' ');
  if (normalized.length === 0) {
    if (spec.required !== false) {
      return { ok: false, code: 'text_input_required', reason: 'required' };
    }
    return { ok: true, value: '' };
  }
  if (hasUnsafeTextInput(normalized)) {
    return { ok: false, code: 'text_input_invalid', reason: 'unsafe' };
  }
  if (spec.options && spec.options.length > 0) {
    const allowed = spec.options.some((opt) => opt.value === normalized);
    if (!allowed) {
      return { ok: false, code: 'text_input_invalid', reason: 'pattern' };
    }
    return { ok: true, value: normalized };
  }
  const maxLen = effectiveMaxLength(spec);
  if (normalized.length > maxLen) {
    return { ok: false, code: 'text_input_invalid', reason: 'too_long' };
  }
  if (spec.pattern === 'latin_name') {
    if (!LATIN_NAME_CHARS_RE.test(normalized) || !LATIN_NAME_ALNUM_RE.test(normalized)) {
      return { ok: false, code: 'text_input_invalid', reason: 'pattern' };
    }
  }
  return { ok: true, value: normalized };
}

/**
 * Server-side sanitizer/validator for all custom text inputs declared by a template.
 * Templates without `text_inputs` ignore incoming values and return `{ ok: true, values: null }`.
 */
export function sanitizeCustomTextInputs(
  specs: readonly Pick<
    PublicTemplateTextInputSpec,
    'key' | 'maxLength' | 'pattern' | 'required' | 'defaultValue' | 'options'
  >[],
  rawValues: CustomTextInputValues | null | undefined,
): SanitizeCustomTextInputsResult {
  if (specs.length === 0) {
    return { ok: true, values: null };
  }
  const clean: CustomTextInputValues = {};
  let hasAny = false;
  for (const spec of specs) {
    const raw = rawValues && Object.hasOwn(rawValues, spec.key) ? rawValues[spec.key] : undefined;
    const checked = validateCustomTextInputField(spec, raw);
    if (!checked.ok) {
      return { ok: false, code: checked.code, key: spec.key, reason: checked.reason };
    }
    if (checked.value.length > 0) {
      clean[spec.key] = checked.value;
      hasAny = true;
    }
  }
  return { ok: true, values: hasAny ? clean : null };
}

/**
 * Substitutes every declared spec's `token` in `prompt` with the validated customer value (or `defaultValue`).
 * For option-backed slots, substitutes the server-side `matchedOption.promptText` instead of the short key.
 * Uses literal `split().join()` so `$&`, `$1`, etc. in customer input can never behave as regex backreferences.
 */
export function applyCustomTextInputs(
  prompt: string,
  specs: readonly TemplateTextInputSpec[],
  values: CustomTextInputValues | null | undefined,
): string {
  if (!prompt || specs.length === 0) return prompt;
  let result = prompt;
  for (const spec of specs) {
    const raw = values && Object.hasOwn(values, spec.key) ? values[spec.key] : undefined;
    const checked = validateCustomTextInputField(spec, raw);
    if (!checked.ok || checked.value.length === 0) continue;
    const replacement = spec.options?.length
      ? spec.options.find((opt) => opt.value === checked.value)?.promptText
      : checked.value;
    if (!replacement) continue;
    if (result.includes(spec.token)) {
      result = result.split(spec.token).join(replacement);
    }
  }
  return result;
}
