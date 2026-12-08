import 'server-only';
import {
  createLocalMediaStore,
  createR2MediaStore,
  isStudioMediaKey,
  mimeForStudioKey,
  studioMediaAttachmentHeader,
  type StudioMediaStore,
} from '@/lib/brand-studio/media-store';
import { publicMediaR2Config, resolveRuntimeMode, type EnvLike } from '@/lib/runtime-mode';

export const FREESTYLE_LOCAL_MEDIA_ROUTE = '/api/freestyle/media';

export { isStudioMediaKey, mimeForStudioKey, studioMediaAttachmentHeader };

/**
 * Freestyle Studio media store:
 * - In cloud mode with R2 configured (`PUBLIC_MEDIA_BASE_URL` + R2 keys), writes directly to public R2 with unguessable 256-bit keys.
 * - In local mode (or when R2 is not configured), writes to `.storage/content/st/...` and serves via `/api/freestyle/media/...`.
 */
export function createFreestyleMediaStore(env: EnvLike = process.env): StudioMediaStore {
  if (resolveRuntimeMode(env) === 'cloud') {
    const r2 = createR2MediaStore(env, publicMediaR2Config(env));
    if (r2) return r2;
  }
  const local = createLocalMediaStore();
  return {
    kind: local.kind,
    put: local.put,
    read: local.read,
    delete: local.delete,
    url: (key) => `${FREESTYLE_LOCAL_MEDIA_ROUTE}/${key}`,
  };
}

/**
 * Resolves a stored media key into a URL reachable by an external provider (Sunra).
 * In cloud mode (R2), `media.url(key)` is already an `https://` CDN address.
 */
export function freestyleProviderMediaUrl(
  media: StudioMediaStore,
  key: string,
  appOrigin: string | null = null,
): string {
  const url = media.url(key);
  if (/^https?:\/\//i.test(url)) return url;
  return appOrigin ? `${appOrigin.replace(/\/$/, '')}${url}` : url;
}
