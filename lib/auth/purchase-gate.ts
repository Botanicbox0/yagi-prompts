import { isStaffViewer, type Viewer } from '@/lib/auth/identity';
import { RENDER_PIPELINE_MODE, singlePurchaseOpen, type RenderPipelineMode } from '@/lib/flags';

/**
 * The ONE answer to "may this viewer buy and start a single one-time render right now", shared by
 * the Toss order/confirm service, consent route and order page. Staff always retain internal free
 * test access; public one-time creation is retired unless `TWINGS_SINGLE_PURCHASE=on`.
 */
export function purchaseOpenFor(
  viewer: Viewer,
  mode: RenderPipelineMode = RENDER_PIPELINE_MODE,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (viewer.userId === null) return false;
  if (isStaffViewer(viewer)) return true;
  if (!singlePurchaseOpen(env)) return false;
  if (mode === 'on') return true;
  return mode === 'review' && viewer.review === true;
}

/**
 * Does the legacy one-time purchase STOREFRONT read as open — a real won price and single-buy CTA?
 * Always false unless `TWINGS_SINGLE_PURCHASE=on` AND `RENDER_PIPELINE_PUBLIC` is `'review'` or `'on'`.
 */
export function storefrontOpen(
  mode: RenderPipelineMode = RENDER_PIPELINE_MODE,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (!singlePurchaseOpen(env)) return false;
  // Named states only: an unset or unrecognised mode is CLOSED, never open by omission.
  return mode === 'review' || mode === 'on';
}
