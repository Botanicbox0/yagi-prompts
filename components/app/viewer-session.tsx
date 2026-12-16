'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { CreatorSession } from '@/lib/auth/observe-creator-session';

/**
 * The server's own answer about the viewer, for the app header's first paint.
 *
 * Handed down by the `(app)` root layout as a PROMISE (`lib/auth/header-session.ts`): the layout does
 * not wait for it, so it costs the page nothing, and it streams in behind the header. The account
 * island reads it with `use()` instead of starting anonymous and correcting itself after
 * `/api/account/session` answers - which is what painted the sign-in button on signed-in pages.
 *
 * Only the `(app)` tree provides it. That tree is `force-dynamic` and `private, no-store`; the
 * cached marketing tree has no provider, so its nav cannot read a viewer into shared HTML.
 * `null` in the promise = no verified viewer.
 */
const ViewerSessionContext = createContext<Promise<CreatorSession | null> | null>(null);

export function ViewerSessionProvider({
  session,
  children,
}: {
  session: Promise<CreatorSession | null>;
  children: ReactNode;
}) {
  return <ViewerSessionContext.Provider value={session}>{children}</ViewerSessionContext.Provider>;
}

/** `null` outside the `(app)` layout: the caller then starts anonymous, as every island always did. */
export function useViewerSessionPromise(): Promise<CreatorSession | null> | null {
  return useContext(ViewerSessionContext);
}
