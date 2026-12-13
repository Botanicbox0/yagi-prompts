'use client';

import { useRef, useState, useSyncExternalStore, type DragEvent } from 'react';
import { makerCoverSrc } from '@/lib/makers/links';
import {
  makerSessionSnapshot,
  serverMakerSessionSnapshot,
  subscribeMakerSession,
} from '@/lib/makers/session-store';
import { OBSIDIAN_COVER_FALLBACK } from './identity';

export interface ObsidianCoverBannerLabels {
  uploadCta: string;
  dropHint: string;
  uploading: string;
  updated: string;
  notMakerError: string;
  workspaceLink: string;
  uploadError: string;
}

/**
 * Wide Obsidian Image-4 profile cover banner.
 * Supports click-to-upload and drag-and-drop -> `POST /api/makers/works?kind=cover`
 * for the hydrated active creator (`ownerHandle`) or direct owner `/account` view (`canEditDirectly`).
 * Emits zero `data-maker-owner-*` markup during anonymous SSR on public pages.
 */
export function ObsidianCoverBanner({
  initialSrc,
  ownerHandle,
  canEditDirectly = false,
  workspaceProfileHref,
  labels,
}: {
  initialSrc: string | null;
  ownerHandle?: string;
  canEditDirectly?: boolean;
  workspaceProfileHref: string;
  labels: ObsidianCoverBannerLabels;
}) {
  const session = useSyncExternalStore(
    subscribeMakerSession,
    makerSessionSnapshot,
    serverMakerSessionSnapshot,
  );
  const editable = canEditDirectly || Boolean(
    ownerHandle && session.signedIn && session.active && session.handle === ownerHandle,
  );

  const inputRef = useRef<HTMLInputElement>(null);
  const [uploadedSrc, setUploadedSrc] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorState, setErrorState] = useState<'not_maker' | 'failed' | null>(null);

  const activeSrc = uploadedSrc ?? initialSrc;

  async function uploadCoverFile(file: File | undefined | null) {
    if (!file || uploading) return;
    setUploading(true);
    setErrorState(null);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/makers/works?kind=cover', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': file.type || 'image/jpeg' },
        body: file,
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        coverVersion?: string;
      };
      if (res.status === 403 || data.code === 'not_maker' || data.code === 'forbidden') {
        setErrorState('not_maker');
        return;
      }
      if (!res.ok || !data.ok || !data.coverVersion) {
        setErrorState('failed');
        return;
      }
      const nextSrc = ownerHandle
        ? makerCoverSrc(ownerHandle, data.coverVersion)
        : `/api/makers/media/cover-me?v=${encodeURIComponent(data.coverVersion)}`;
      setUploadedSrc(nextSrc);
      setStatusMessage(labels.updated);
    } catch {
      setErrorState('failed');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  function onDragOver(event: DragEvent<HTMLDivElement>) {
    if (!editable) return;
    event.preventDefault();
    if (!dragging) setDragging(true);
  }

  function onDragLeave(event: DragEvent<HTMLDivElement>) {
    if (!editable) return;
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDragging(false);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    if (!editable) return;
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    void uploadCoverFile(file);
  }

  return (
    <div
      data-creative-cover={activeSrc ? 'photo' : 'none'}
      onDragOver={editable ? onDragOver : undefined}
      onDragLeave={editable ? onDragLeave : undefined}
      onDrop={editable ? onDrop : undefined}
      className={[
        'group relative -mx-[var(--spacing-gutter)] overflow-hidden sm:mx-0 sm:rounded-[1.75rem]',
        activeSrc ? 'aspect-[2/1] sm:aspect-[3/1]' : 'h-28 sm:h-48',
        dragging
          ? 'ring-2 ring-[#FF58AE]'
          : 'sm:ring-1 sm:ring-white/[0.08]',
      ].join(' ')}
      style={activeSrc ? undefined : { background: OBSIDIAN_COVER_FALLBACK }}
    >
      {/* Decoration: heading below names the profile, so `alt` stays empty cleanly. */}
      {activeSrc && (
        // eslint-disable-next-line @next/next/no-img-element -- gateway-served 2:1 cover
        <img
          src={activeSrc}
          alt=""
          width={1800}
          height={900}
          fetchPriority="high"
          decoding="async"
          className="h-full w-full object-cover"
        />
      )}

      {editable && (
        <>
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(event) => void uploadCoverFile(event.target.files?.[0])}
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08080A]/65 via-transparent to-transparent" />
          <div
            className={
              activeSrc
                ? 'absolute right-4 bottom-4 flex flex-wrap items-center justify-end gap-2 sm:right-6 sm:bottom-5'
                : 'absolute inset-0 flex flex-col items-center justify-center gap-2 px-4'
            }
          >
            {dragging && (
              <span className="rounded-full bg-[#08080A]/85 px-3 py-1.5 text-xs font-medium text-[#EFEFF1] backdrop-blur-md">
                {labels.dropHint}
              </span>
            )}
            <button
              type="button"
              data-maker-owner-cover-edit
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
              className="inline-flex min-h-10 items-center gap-2 rounded-full border border-white/15 bg-[#101013]/85 px-4 text-xs font-semibold text-[#EFEFF1] backdrop-blur-md transition-colors hover:border-[#FF58AE]/60 hover:bg-[#18181C] disabled:opacity-50"
            >
              {!activeSrc && !uploading && <span aria-hidden="true">+</span>}
              {uploading ? labels.uploading : labels.uploadCta}
            </button>
          </div>
          {(statusMessage || errorState) && (
            <div className="absolute top-3 right-3 left-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#101013]/90 px-3.5 py-2 text-xs text-[#EFEFF1] backdrop-blur-md sm:left-auto sm:max-w-md">
              <span>
                {statusMessage ??
                  (errorState === 'not_maker' ? labels.notMakerError : labels.uploadError)}
              </span>
              {errorState === 'not_maker' && (
                <a
                  href={workspaceProfileHref}
                  className="shrink-0 font-semibold text-[#FF58AE] underline underline-offset-4"
                >
                  {labels.workspaceLink}
                </a>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
