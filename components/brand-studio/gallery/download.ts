/**
 * Saving one or several studio files as real browser downloads without opening extra tabs.
 *
 * Studio images on the media domain (`media.twings.app/st/<64-hex>.<ext>`) live cross-origin where
 * HTML `<a download>` is ignored and R2 answers without CORS headers. The same-origin gateway
 * (`/api/brand-studio/media/st/<64-hex>.<ext>`) serves both `fetch()` blob reads and direct
 * `Content-Disposition: attachment` (`?download=1`) fallback saves.
 */
import type { StudioOutputView } from "@/lib/brand-studio/contracts";
import { corsMediaUrl } from "@/lib/brand-studio/cors-media-url";

const EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
};

const STUDIO_IMAGE_KEY_PATH = /^\/st\/[0-9a-f]{64}\.(png|jpg|webp)$/i;
const STUDIO_IMAGE_PROXY_PATH = /^\/api\/brand-studio\/media(\/st\/[0-9a-f]{64}\.(png|jpg|webp))$/i;

export interface StudioDownloadTarget {
  id: string;
  url: string;
  kind: "image" | "video" | "audio";
  name?: string | null;
}

function defaultPageOrigin(): string | null {
  return typeof location === "undefined" ? null : location.origin;
}

function isSameOriginUrl(url: string, pageOrigin: string | null = defaultPageOrigin()): boolean {
  if (!pageOrigin) return false;
  try {
    return new URL(url, pageOrigin).origin === pageOrigin;
  } catch {
    return false;
  }
}

/**
 * Returns the same-origin `/api/brand-studio/media/st/<64-hex>.<ext>` gateway path for any studio
 * image (cross-origin R2 URL or already proxied), or `null` for video/audio/non-studio URLs.
 */
export function studioImageProxyUrl(url: string, pageOrigin: string | null = defaultPageOrigin()): string | null {
  if (!url || /^(?:blob|data):/i.test(url)) return null;
  try {
    const parsed = new URL(url, pageOrigin ?? "https://twings.invalid");
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const keyMatch = STUDIO_IMAGE_KEY_PATH.exec(parsed.pathname);
    if (keyMatch) return `/api/brand-studio/media${keyMatch[0]}`;
    const proxyMatch = STUDIO_IMAGE_PROXY_PATH.exec(parsed.pathname);
    if (proxyMatch) return `/api/brand-studio/media${proxyMatch[1]}`;
    return null;
  } catch {
    return null;
  }
}

function sanitizeStem(raw: string): string {
  return raw
    .normalize("NFC")
    .split(/[/\\]/)
    .pop()!
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "")
    .replace(/\.[a-z0-9]{1,5}$/i, "")
    .replace(/^\.+|\.+$/g, "")
    .trim()
    .slice(0, 80)
    .trim();
}

export function studioDownloadFilename(target: StudioDownloadTarget, mime = ""): string {
  const fromMime = EXTENSIONS[mime.split(";")[0]!.trim().toLowerCase()];
  const fromUrl = /\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(target.url)?.[1]?.toLowerCase();
  const fallbackExt = target.kind === "video" ? "mp4" : target.kind === "audio" ? "mp3" : "png";
  const extension = fromMime ?? fromUrl ?? fallbackExt;
  const stem = target.name ? sanitizeStem(target.name) : "";
  return `${stem || `twings-${target.id.slice(0, 8)}`}.${extension}`;
}

/** `twings-<first 8 of the result id>.<type>`: the type from the file itself, else its address, else the kind. */
export function downloadName(output: Pick<StudioOutputView, "id" | "url" | "kind">, mime: string): string {
  return studioDownloadFilename(output, mime);
}

/**
 * Returns the safest `href` for an `<a download>` element: same-origin `?download=1` attachment URL
 * when `url` is a studio image (works even without JS or on right-click save), else the original `url`.
 */
export function studioDownloadHref(
  url: string,
  filename?: string | null,
  pageOrigin: string | null = defaultPageOrigin(),
): string {
  const proxy = studioImageProxyUrl(url, pageOrigin);
  if (!proxy) return url;
  return filename ? `${proxy}?download=1&name=${encodeURIComponent(filename)}` : `${proxy}?download=1`;
}

function triggerAnchor(href: string, name: string | null, openBlank: boolean): void {
  const link = document.createElement("a");
  link.href = href;
  link.rel = "noopener noreferrer";
  if (name) link.download = name;
  else link.download = "";
  if (openBlank) link.target = "_blank";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/**
 * Downloads a single studio image, video, or audio file directly to the user's device via same-origin
 * proxy / CORS blob download, never opening a new tab when same-origin or CORS succeeds.
 */
export async function downloadStudioFile(target: StudioDownloadTarget): Promise<{ fallback: boolean }> {
  const pageOrigin = defaultPageOrigin();
  const proxy = studioImageProxyUrl(target.url, pageOrigin);
  const sameOrigin = isSameOriginUrl(target.url, pageOrigin);
  const corsUrl = corsMediaUrl(target.url, pageOrigin);

  const attempts: Array<{ url: string; credentials: RequestCredentials }> = [];
  if (proxy) {
    attempts.push({ url: proxy, credentials: "same-origin" });
  }
  if (!proxy || !sameOrigin) {
    attempts.push({ url: corsUrl, credentials: sameOrigin ? "same-origin" : "omit" });
  }

  for (const attempt of attempts) {
    try {
      const response = await fetch(attempt.url, { credentials: attempt.credentials });
      if (!response.ok) continue;
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const mime = blob.type || response.headers.get("content-type") || "";
      triggerAnchor(objectUrl, studioDownloadFilename(target, mime), false);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
      return { fallback: false };
    } catch {
      // Try next candidate or attachment fallback.
    }
  }

  const filename = studioDownloadFilename(target, "");
  if (proxy) {
    triggerAnchor(studioDownloadHref(target.url, filename, pageOrigin), filename, false);
    return { fallback: false };
  }
  triggerAnchor(target.url, null, true);
  return { fallback: true };
}

/** Downloads each result in turn; resolves with how many could only be opened through the external link. */
export async function downloadOutputs(outputs: readonly StudioDownloadTarget[]): Promise<{ fallback: number }> {
  let fallback = 0;
  for (let i = 0; i < outputs.length; i += 1) {
    const res = await downloadStudioFile(outputs[i]!);
    if (res.fallback) fallback += 1;
    // Browsers drop downloads started in the same instant.
    if (i < outputs.length - 1) await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return { fallback };
}
