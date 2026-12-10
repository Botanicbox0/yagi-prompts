import { z } from 'zod';

/**
 * Native A2UI v0.9 Protocol Engine (https://a2ui.org/specification/v0_9/).
 *
 * Uses Zod v4 natively inside TWINGS (zero runtime dependency on `@a2ui/react`
 * whose transitive `zod@^3.25.76` peer conflicts with `zod@4.6.7`).
 * Strictly separates surface layout (`updateComponents`), runtime state (`updateDataModel`),
 * lifecycle (`createSurface` / `deleteSurface`), and interactive client events (`action`).
 */
export const A2UI_PROTOCOL_VERSION = 'a2ui/v0.9' as const;
export const TWINGS_CAMPAIGN_CATALOG_ID = 'https://twings.app/a2ui/catalogs/campaign-ops-v1' as const;

const SafeIdSchema = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[a-zA-Z0-9._:-]+$/);

export const JsonPointerSchema = z
  .string()
  .min(1)
  .max(160)
  .refine(
    (ptr) => ptr === '/' || (ptr.startsWith('/') && !ptr.includes('__proto__') && !ptr.includes('constructor') && !ptr.includes('prototype')),
    'Invalid JSON Pointer',
  );

export const A2uiComponentBaseSchema = z.object({
  id: SafeIdSchema,
  component: SafeIdSchema,
  weight: z.number().finite().positive().max(12).optional(),
});

export const A2uiCreateSurfaceMessageSchema = z.object({
  version: z.literal('0.9').default('0.9'),
  type: z.literal('createSurface'),
  surfaceId: SafeIdSchema,
  catalogId: z.string().min(1).max(200),
  title: z.string().max(160).optional(),
});

export const A2uiUpdateComponentsMessageSchema = z.object({
  version: z.literal('0.9').default('0.9'),
  type: z.literal('updateComponents'),
  surfaceId: SafeIdSchema,
  components: z.array(z.record(z.string(), z.unknown())).min(1).max(48),
});

export const A2uiUpdateDataModelMessageSchema = z.object({
  version: z.literal('0.9').default('0.9'),
  type: z.literal('updateDataModel'),
  surfaceId: SafeIdSchema,
  path: JsonPointerSchema.default('/'),
  value: z.unknown(),
});

export const A2uiDeleteSurfaceMessageSchema = z.object({
  version: z.literal('0.9').default('0.9'),
  type: z.literal('deleteSurface'),
  surfaceId: SafeIdSchema,
});

export const A2uiMessageSchema = z.discriminatedUnion('type', [
  A2uiCreateSurfaceMessageSchema,
  A2uiUpdateComponentsMessageSchema,
  A2uiUpdateDataModelMessageSchema,
  A2uiDeleteSurfaceMessageSchema,
]);

export type A2uiMessage = z.infer<typeof A2uiMessageSchema>;
export type A2uiCreateSurfaceMessage = z.infer<typeof A2uiCreateSurfaceMessageSchema>;
export type A2uiUpdateComponentsMessage = z.infer<typeof A2uiUpdateComponentsMessageSchema>;
export type A2uiUpdateDataModelMessage = z.infer<typeof A2uiUpdateDataModelMessageSchema>;
export type A2uiDeleteSurfaceMessage = z.infer<typeof A2uiDeleteSurfaceMessageSchema>;

export const A2uiUserActionSchema = z.object({
  type: z.literal('action'),
  surfaceId: SafeIdSchema,
  actionName: SafeIdSchema,
  sourceComponentId: SafeIdSchema,
  context: z.record(z.string(), z.unknown()).default({}),
});

export type A2uiUserAction = z.infer<typeof A2uiUserActionSchema>;

const FORBIDDEN_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

export function parseJsonPointer(pointer: string): string[] {
  if (pointer === '/' || pointer === '') return [];
  if (!pointer.startsWith('/')) {
    throw new Error(`Invalid JSON Pointer: ${pointer}`);
  }
  return pointer
    .slice(1)
    .split('/')
    .map((seg) => seg.replace(/~1/g, '/').replace(/~0/g, '~'))
    .filter((seg) => {
      if (FORBIDDEN_SEGMENTS.has(seg)) {
        throw new Error(`Forbidden pointer segment: ${seg}`);
      }
      return true;
    });
}

export function getByPointer(root: unknown, pointer: string): unknown {
  const segments = parseJsonPointer(pointer);
  let cur: unknown = root;
  for (const seg of segments) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

export function setByPointer(root: Record<string, unknown>, pointer: string, value: unknown): Record<string, unknown> {
  const segments = parseJsonPointer(pointer);
  if (segments.length === 0) {
    return value && typeof value === 'object' && !Array.isArray(value)
      ? { ...(value as Record<string, unknown>) }
      : { ...root };
  }

  const cloneRoot: Record<string, unknown> = { ...root };
  let cursor: Record<string, unknown> = cloneRoot;
  for (let i = 0; i < segments.length - 1; i += 1) {
    const key = segments[i]!;
    const existing = cursor[key];
    const next: Record<string, unknown> =
      existing && typeof existing === 'object' && !Array.isArray(existing)
        ? { ...(existing as Record<string, unknown>) }
        : {};
    cursor[key] = next;
    cursor = next;
  }
  const leaf = segments[segments.length - 1]!;
  cursor[leaf] = value;
  return cloneRoot;
}
