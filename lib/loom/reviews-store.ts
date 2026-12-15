import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  normalizeReviewsStore,
  sanitizeVerdict,
  type LoomPinComment,
  type LoomReviewsStoreData,
  type LoomViewportKind,
} from './reviews';
import type { ReviewVerdict } from '@/lib/design/screen-atlas';

export const LOOM_REVIEWS_PATH = resolve(process.cwd(), 'docs', 'design', 'loom-reviews.json');

export function readLoomReviewsStore(filePath = LOOM_REVIEWS_PATH): LoomReviewsStoreData {
  if (!existsSync(filePath)) {
    return normalizeReviewsStore(null);
  }
  try {
    const raw = readFileSync(filePath, 'utf8');
    return normalizeReviewsStore(JSON.parse(raw));
  } catch {
    return normalizeReviewsStore(null);
  }
}

export function writeLoomReviewsStore(data: LoomReviewsStoreData, filePath = LOOM_REVIEWS_PATH): LoomReviewsStoreData {
  const normalized: LoomReviewsStoreData = {
    ...normalizeReviewsStore(data),
    updatedAt: new Date().toISOString(),
  };
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
  return normalized;
}

export function upsertLoomScreenReview(
  args: { screenId: string; verdict?: ReviewVerdict; note?: string },
  filePath = LOOM_REVIEWS_PATH,
): LoomReviewsStoreData {
  const store = readLoomReviewsStore(filePath);
  const existing = store.screens[args.screenId] ?? {
    verdict: 'unreviewed' as ReviewVerdict,
    note: '',
    updatedAt: new Date().toISOString(),
    pins: [],
  };
  store.screens[args.screenId] = {
    verdict: args.verdict !== undefined ? sanitizeVerdict(args.verdict) : existing.verdict,
    note: args.note !== undefined ? args.note : existing.note,
    updatedAt: new Date().toISOString(),
    pins: existing.pins,
  };
  return writeLoomReviewsStore(store, filePath);
}

export function addLoomPinComment(
  args: {
    screenId: string;
    author?: string;
    text: string;
    selector?: string;
    elementText?: string;
    tagName?: string;
    styleSummary?: string;
    xPercent: number;
    yPercent: number;
    viewport: LoomViewportKind;
  },
  filePath = LOOM_REVIEWS_PATH,
): { store: LoomReviewsStoreData; pin: LoomPinComment } {
  const store = readLoomReviewsStore(filePath);
  const existing = store.screens[args.screenId] ?? {
    verdict: 'needs_edit' as ReviewVerdict,
    note: '',
    updatedAt: new Date().toISOString(),
    pins: [],
  };
  const pin: LoomPinComment = {
    id: `pin-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    author: args.author?.trim() || '대표',
    text: args.text.trim(),
    selector: args.selector?.trim() || '',
    elementText: (args.elementText ?? '').trim().slice(0, 180),
    tagName: (args.tagName ?? 'div').toLowerCase(),
    styleSummary: args.styleSummary?.trim() || undefined,
    xPercent: Math.max(0, Math.min(100, args.xPercent)),
    yPercent: Math.max(0, Math.min(100, args.yPercent)),
    viewport: args.viewport === 'mobile' ? 'mobile' : 'desktop',
    resolved: false,
    createdAt: new Date().toISOString(),
  };
  store.screens[args.screenId] = {
    ...existing,
    verdict: existing.verdict === 'unreviewed' ? 'needs_edit' : existing.verdict,
    updatedAt: new Date().toISOString(),
    pins: [...existing.pins, pin],
  };
  return { store: writeLoomReviewsStore(store, filePath), pin };
}

export function toggleLoomPinResolved(
  args: { screenId: string; pinId: string },
  filePath = LOOM_REVIEWS_PATH,
): LoomReviewsStoreData {
  const store = readLoomReviewsStore(filePath);
  const existing = store.screens[args.screenId];
  if (!existing) return store;
  store.screens[args.screenId] = {
    ...existing,
    updatedAt: new Date().toISOString(),
    pins: existing.pins.map((pin) => (pin.id === args.pinId ? { ...pin, resolved: !pin.resolved } : pin)),
  };
  return writeLoomReviewsStore(store, filePath);
}

export function deleteLoomPinComment(
  args: { screenId: string; pinId: string },
  filePath = LOOM_REVIEWS_PATH,
): LoomReviewsStoreData {
  const store = readLoomReviewsStore(filePath);
  const existing = store.screens[args.screenId];
  if (!existing) return store;
  store.screens[args.screenId] = {
    ...existing,
    updatedAt: new Date().toISOString(),
    pins: existing.pins.filter((pin) => pin.id !== args.pinId),
  };
  return writeLoomReviewsStore(store, filePath);
}
