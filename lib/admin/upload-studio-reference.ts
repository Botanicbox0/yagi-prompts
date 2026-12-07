'use client';

import { uploadMime } from '@/lib/admin/direct-upload';
import {
  maxBytesForStudioRefKind,
  studioRefKindForMime,
  type StudioRefKind,
  type StudioRefRole,
  type StudioReferenceAsset,
} from '@/lib/renders/studio-reference-contract';

const MULTIPART_MAX_BYTES = 4 * 1024 * 1024;

export function defaultStudioRoleForKind(kind: StudioRefKind): StudioRefRole {
  if (kind === 'video') return 'motion';
  if (kind === 'audio') return 'audio';
  return 'product';
}

export function probeBrowserMediaDuration(file: File, kind: StudioRefKind): Promise<number | null> {
  if (kind === 'image' || typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const el = document.createElement(kind === 'video' ? 'video' : 'audio');
    const objectUrl = URL.createObjectURL(file);
    let settled = false;
    const done = (value: number | null) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(objectUrl);
      resolve(value);
    };
    const timer = setTimeout(() => done(null), 4000);
    el.preload = 'metadata';
    el.onloadedmetadata = () => {
      clearTimeout(timer);
      const sec = Number.isFinite(el.duration) && el.duration > 0 ? Math.round(el.duration * 100) / 100 : null;
      done(sec);
    };
    el.onerror = () => {
      clearTimeout(timer);
      done(null);
    };
    el.src = objectUrl;
  });
}

function putSignedFile(url: string, file: File, mime: string, onProgress: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url, true);
    xhr.setRequestHeader('Content-Type', mime);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`PUT ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error('network_error'));
    xhr.send(file);
  });
}

export async function uploadStudioReferenceFile(args: {
  file: File;
  label?: string;
  role?: StudioRefRole;
  reusable?: boolean;
  onProgress?: (pct: number) => void;
}): Promise<StudioReferenceAsset> {
  const { file, onProgress } = args;
  const mime = uploadMime(file.name, file.type).split(';')[0]!.trim().toLowerCase();
  const kind = studioRefKindForMime(mime);
  if (!kind) {
    throw new Error('bad_file');
  }
  if (file.size <= 0 || file.size > maxBytesForStudioRefKind(kind)) {
    throw new Error('too_large');
  }

  onProgress?.(5);
  const label = (args.label ?? file.name.replace(/\.[^.]+$/, '')).trim() || file.name;
  const role = args.role ?? defaultStudioRoleForKind(kind);
  const reusable = args.reusable ?? false;
  const durationSeconds = await probeBrowserMediaDuration(file, kind);

  const postMultipart = async () => {
    const fd = new FormData();
    fd.set('file', file);
    fd.set('label', label);
    fd.set('role', role);
    fd.set('reusable', reusable ? 'true' : 'false');
    if (durationSeconds !== null) fd.set('durationSeconds', String(durationSeconds));
    const res = await fetch('/api/admin/reference-assets', { method: 'POST', body: fd });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      asset?: StudioReferenceAsset;
      error?: string;
    };
    if (!res.ok || !json.ok || !json.asset) {
      throw new Error(json.error ?? 'upload_failed');
    }
    onProgress?.(100);
    return json.asset;
  };

  if (file.size <= MULTIPART_MAX_BYTES && kind === 'image') {
    return postMultipart();
  }

  const presignRes = await fetch('/api/admin/reference-assets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'presign', mime, bytes: file.size }),
  });
  const presignJson = (await presignRes.json().catch(() => ({}))) as {
    ok?: boolean;
    direct?: boolean;
    assetId?: string;
    storageKey?: string;
    uploadUrl?: string | null;
    error?: string;
  };
  if (!presignRes.ok || !presignJson.ok || !presignJson.assetId || !presignJson.storageKey) {
    throw new Error(presignJson.error ?? 'presign_failed');
  }

  if (presignJson.direct && presignJson.uploadUrl) {
    await putSignedFile(presignJson.uploadUrl, file, mime, (pct) => onProgress?.(pct));
    const doneRes = await fetch('/api/admin/reference-assets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'complete',
        assetId: presignJson.assetId,
        storageKey: presignJson.storageKey,
        label,
        role,
        reusable,
        durationSeconds,
      }),
    });
    const doneJson = (await doneRes.json().catch(() => ({}))) as {
      ok?: boolean;
      asset?: StudioReferenceAsset;
      error?: string;
    };
    if (!doneRes.ok || !doneJson.ok || !doneJson.asset) {
      throw new Error(doneJson.error ?? 'complete_failed');
    }
    onProgress?.(100);
    return doneJson.asset;
  }

  return postMultipart();
}

export async function fileToCopilotVisionImage(
  file: File,
  maxBytes: number,
): Promise<{ name: string; mime: 'image/jpeg' | 'image/png' | 'image/webp'; base64: string } | null> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return null;
  const readRaw = () =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => reject(new Error('file_read_failed'));
      reader.readAsDataURL(file);
    });

  if (file.size <= maxBytes) {
    return {
      name: file.name,
      mime: file.type as 'image/jpeg' | 'image/png' | 'image/webp',
      base64: await readRaw(),
    };
  }

  // Scale down images > maxBytes in browser so 12MB reference photos still enter Gemini chat vision.
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxEdge = 1600;
      const scale = Math.min(1, maxEdge / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round((img.width || 1) * scale));
      const h = Math.max(1, Math.round((img.height || 1) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
      resolve({ name: file.name, mime: 'image/jpeg', base64: dataUrl });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(null);
    };
    img.src = objectUrl;
  });
}
