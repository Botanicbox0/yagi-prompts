'use client';

import { CreatorAccountView, useCreatorSession, type CreatorAccountLabels } from '@/components/nav/creator-account';

/**
 * Client island inside the server-rendered AppHeader so authenticated app pages share the same
 * live profile menu as MarketingNav without leaking session state into static caches.
 */
export function AppAccountMenu({
  labels,
  signInHref,
}: {
  labels: CreatorAccountLabels;
  signInHref: string;
}) {
  const session = useCreatorSession(true);
  return <CreatorAccountView session={session} labels={labels} signInHref={signInHref} />;
}
