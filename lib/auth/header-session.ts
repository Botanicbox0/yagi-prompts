import 'server-only';
import { cache } from 'react';
import { displayNameOf, loadCreatorProfile } from '@/lib/creators/profile';
import { getSqlRunner } from '@/lib/db/connect';
import { getSessionUser } from '@/lib/supabase/auth-client';
import type { CreatorSession } from './observe-creator-session';
import { getViewer } from './viewer';

/**
 * What the app header may show of the signed-in viewer on its FIRST paint: that they are signed in,
 * and their display name.
 *
 * Only for the authenticated app tree (`app/(app)/*`: `force-dynamic`, `private, no-store`). The
 * marketing tree is cached and shared, so its nav keeps starting anonymous and asks
 * `/api/account/session` after hydration - nothing here may be rendered into those pages.
 *
 * The same answer `/api/account/session` gives for these two fields (the profile's name, then the
 * provider's), from the same verified session. It never rejects: `null` means "no verified viewer",
 * and the header island then starts anonymous exactly as before. Memoised per request, so a page
 * that renders the header twice pays one profile read.
 */
export const viewerHeaderSession = cache(async (): Promise<CreatorSession | null> => {
  try {
    const viewer = await getViewer();
    if (!viewer.userId) return null;
    const [user, sql] = await Promise.all([getSessionUser(), getSqlRunner()]);
    const profile = sql ? await loadCreatorProfile(sql, viewer.userId).catch(() => null) : null;
    // A local dev identity with no profile row is not a signed-in person (the session route's rule).
    if (!user && !profile) return null;
    return {
      signedIn: true,
      displayName:
        profile?.displayName ??
        displayNameOf(user?.user_metadata?.full_name) ??
        displayNameOf(user?.user_metadata?.name),
    };
  } catch {
    return null;
  }
});
