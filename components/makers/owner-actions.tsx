'use client';

import { useSyncExternalStore } from 'react';
import {
  makerSessionSnapshot,
  serverMakerSessionSnapshot,
  subscribeMakerSession,
} from '@/lib/makers/session-store';

function useIsActiveMakerOwner(handle: string): boolean {
  const session = useSyncExternalStore(
    subscribeMakerSession,
    makerSessionSnapshot,
    serverMakerSessionSnapshot,
  );
  return Boolean(session.signedIn && session.active && session.handle && session.handle === handle);
}

const QUIET_OWNER_ACTION_LIGHT =
  'inline-flex min-h-11 items-center justify-center rounded-full border border-[#09090B]/15 bg-[#FFFFFF] px-4 text-sm font-medium whitespace-nowrap text-[#09090B] transition-colors hover:border-[#09090B]/30 hover:bg-[#F4F4F5]';
const QUIET_OWNER_ACTION_DARK =
  'inline-flex min-h-11 items-center justify-center rounded-full border border-[#27272A] bg-[#18181C] px-4 text-sm font-medium whitespace-nowrap text-[#EFEFF1] transition-colors hover:border-[#3F3F46] hover:bg-[#27272A]';

export function MakerProfileOwnerActions({
  handle,
  writeHref,
  editHref,
  studioHref,
  labels,
  theme = 'light',
}: {
  handle: string;
  writeHref: string;
  editHref: string;
  studioHref?: string;
  labels: {
    writePost: string;
    editProfile: string;
    createStudio?: string;
  };
  theme?: 'light' | 'dark';
}) {
  if (!useIsActiveMakerOwner(handle)) return null;
  const pill = theme === 'dark' ? QUIET_OWNER_ACTION_DARK : QUIET_OWNER_ACTION_LIGHT;

  return (
    <>
      {studioHref && labels.createStudio ? (
        <a href={studioHref} data-maker-owner-create className={pill}>
          {labels.createStudio}
        </a>
      ) : null}
      <a href={writeHref} data-maker-owner-write className={pill}>
        {labels.writePost}
      </a>
      <a href={editHref} data-maker-owner-edit className={pill}>
        {labels.editProfile}
      </a>
    </>
  );
}

export function MakerBlogEmptyOwnerCta({
  handle,
  writeHref,
  label,
}: {
  handle: string;
  writeHref: string;
  label: string;
}) {
  if (!useIsActiveMakerOwner(handle)) return null;

  return (
    <div className="mt-5">
      <a
        href={writeHref}
        data-maker-owner-first-post
        className="inline-flex min-h-11 items-center justify-center rounded-full bg-[#FF58AE] px-6 text-sm font-semibold whitespace-nowrap text-[#09090B] transition-colors hover:bg-[#FF389F]"
      >
        {label}
      </a>
    </div>
  );
}
