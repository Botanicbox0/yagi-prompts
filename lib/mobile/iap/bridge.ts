/**
 * The message contract between the web app and the iOS shell's store code (spec §5.8). Browser only; this
 * file has no server import and nothing here is trusted by the server — a purchase counts only once the
 * server has verified the signed transaction the shell hands back.
 *
 *   web → shell   window.webkit.messageHandlers.twingsStore.postMessage({ v: 1, id, action, … })
 *   shell → web   window.dispatchEvent(new CustomEvent('twings-store', { detail: { v: 1, id, … } }))
 *
 * Order of a purchase: products → purchase → POST /api/mobile/iap/subscriptions/sync → `finish` only after
 * the server answered ok. `pending` (a purchase waiting for someone's approval) is not a purchase.
 */
export const STORE_BRIDGE_VERSION = 1;
export const STORE_BRIDGE_EVENT = 'twings-store';
export const STORE_BRIDGE_HANDLER = 'twingsStore';
/** How long the store's own sheet may stay open before the web side stops waiting. */
export const STORE_PURCHASE_TIMEOUT_MS = 120_000;
const STORE_CALL_TIMEOUT_MS = 20_000;

export type StoreBridgeRequest =
  | { action: 'products'; productIds: string[] }
  | { action: 'purchase'; productId: string; appAccountToken: string }
  | { action: 'entitlements' }
  | { action: 'finish'; transactionId: string }
  | { action: 'manage' };

export interface StoreProduct { productId: string; displayPrice: string; price: number | null; currencyCode: string | null }
export type StorePurchase =
  | { status: 'purchased'; jws: string; transactionId: string }
  | { status: 'pending' | 'cancelled' | 'failed' };

type Handler = { postMessage(message: unknown): void };
type BridgeWindow = Window & { webkit?: { messageHandlers?: Record<string, Handler | undefined> } };

export class StoreBridgeError extends Error {
  constructor(readonly code: 'unavailable' | 'timeout' | 'failed' | 'malformed') { super(code); }
}

function handler(): Handler | null {
  if (typeof window === 'undefined') return null;
  const found = (window as BridgeWindow).webkit?.messageHandlers?.[STORE_BRIDGE_HANDLER];
  return found && typeof found.postMessage === 'function' ? found : null;
}

/** Whether this page runs inside a shell that can open the store's subscription sheet. */
export function storeBridgeAvailable(): boolean {
  return handler() !== null;
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

function call(request: StoreBridgeRequest, timeoutMs = STORE_CALL_TIMEOUT_MS): Promise<Record<string, unknown>> {
  const target = handler();
  if (!target) return Promise.reject(new StoreBridgeError('unavailable'));
  const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (run: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      window.removeEventListener(STORE_BRIDGE_EVENT, onReply);
      run();
    };
    const onReply = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      // Only the answer to THIS call: the shell's own pushes carry `id: null`.
      if (!isRecord(detail) || detail.v !== STORE_BRIDGE_VERSION || detail.id !== id) return;
      finish(() => detail.ok === true ? resolve(detail) : reject(new StoreBridgeError('failed')));
    };
    const timer = window.setTimeout(() => finish(() => reject(new StoreBridgeError('timeout'))), timeoutMs);
    window.addEventListener(STORE_BRIDGE_EVENT, onReply);
    try { target.postMessage({ v: STORE_BRIDGE_VERSION, id, ...request }); }
    catch { finish(() => reject(new StoreBridgeError('unavailable'))); }
  });
}

const signed = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 16 * 1024;

export const storeBridge = {
  /** The store's own localized prices for our products. An unknown product is simply absent from the answer. */
  async products(productIds: string[]): Promise<StoreProduct[]> {
    const reply = await call({ action: 'products', productIds });
    if (!Array.isArray(reply.products)) throw new StoreBridgeError('malformed');
    return reply.products.flatMap((entry): StoreProduct[] => isRecord(entry) && typeof entry.productId === 'string' && productIds.includes(entry.productId)
      && typeof entry.displayPrice === 'string' && entry.displayPrice.length > 0 && entry.displayPrice.length <= 40
      ? [{ productId: entry.productId, displayPrice: entry.displayPrice, price: typeof entry.price === 'number' && Number.isFinite(entry.price) ? entry.price : null,
        currencyCode: typeof entry.currencyCode === 'string' ? entry.currencyCode : null }] : []);
  },
  /** Opens the store's sheet. `appAccountToken` is the signed-in member's id: the store signs it into the transaction. */
  async purchase(productId: string, appAccountToken: string): Promise<StorePurchase> {
    const reply = await call({ action: 'purchase', productId, appAccountToken }, STORE_PURCHASE_TIMEOUT_MS);
    if (reply.status === 'purchased') {
      if (!signed(reply.jws) || typeof reply.transactionId !== 'string' || !reply.transactionId) throw new StoreBridgeError('malformed');
      return { status: 'purchased', jws: reply.jws, transactionId: reply.transactionId };
    }
    if (reply.status === 'pending' || reply.status === 'cancelled' || reply.status === 'failed') return { status: reply.status };
    throw new StoreBridgeError('malformed');
  },
  /** The signed transactions the store says this device currently holds (restore, launch, back to foreground). */
  async entitlements(): Promise<string[]> {
    const reply = await call({ action: 'entitlements' });
    if (!Array.isArray(reply.jws)) throw new StoreBridgeError('malformed');
    return reply.jws.filter(signed).slice(0, 10);
  },
  /** Tells the store the purchase was delivered. Called only after the server recorded it. */
  async finish(transactionId: string): Promise<void> {
    await call({ action: 'finish', transactionId });
  },
  /** Opens the store's own "manage subscriptions" sheet. */
  async manage(): Promise<void> {
    await call({ action: 'manage' });
  },
};

/** Transactions the store pushes on its own (a renewal while the app is open, an approved pending purchase). */
export function onStoreTransaction(listener: (jws: string) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onPush = (event: Event) => {
    const detail = (event as CustomEvent<unknown>).detail;
    if (isRecord(detail) && detail.v === STORE_BRIDGE_VERSION && detail.id === null && detail.action === 'transaction' && signed(detail.jws)) listener(detail.jws);
  };
  window.addEventListener(STORE_BRIDGE_EVENT, onPush);
  return () => window.removeEventListener(STORE_BRIDGE_EVENT, onPush);
}

/** Sends signed transactions to the server; resolves to whether it took them (the caller finishes only then). */
export async function syncStoreTransactions(signedTransactions: string[], options: { starterImageOnlyAck?: boolean } = {}): Promise<{ ok: boolean; code?: string }> {
  if (signedTransactions.length === 0) return { ok: true };
  const response = await fetch('/api/mobile/iap/subscriptions/sync', {
    method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ signedTransactions: signedTransactions.slice(0, 10), ...(options.starterImageOnlyAck ? { starterImageOnlyAck: true } : {}) }),
  });
  const data = await response.json().catch(() => ({})) as { ok?: boolean; code?: string };
  return response.ok && data.ok === true ? { ok: true } : { ok: false, code: typeof data.code === 'string' ? data.code : 'unavailable' };
}
