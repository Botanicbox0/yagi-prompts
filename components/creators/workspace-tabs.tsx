'use client';

import { useEffect, useState, type ReactNode } from 'react';

export type WorkspaceTabId = 'overview' | 'profile' | 'earnings' | 'connect';

export interface WorkspaceTabLabels {
  overview: string;
  profile: string;
  earnings: string;
  connect: string;
}

function tabFromHash(hash: string, hasConnect: boolean): WorkspaceTabId | null {
  const clean = hash.replace(/^#/, '').toLowerCase();
  if (clean === 'profile' || clean === 'works') return 'profile';
  if (clean === 'earnings' || clean === 'stats') return 'earnings';
  if (clean === 'connect' && hasConnect) return 'connect';
  if (clean === 'blog' || clean === 'submit' || clean === 'overview') return 'overview';
  return null;
}

/**
 * Clean segmented workspace switcher for `/creators/workspace`.
 *
 * Keeps all section trees mounted in SSR HTML (in canonical DOM order: overview → profile →
 * earnings → connect) using `hidden` on inactive panels so deep links (`#profile`, `#works`,
 * `#connect`), form submissions, and SSR contracts all work with zero clutter on screen.
 */
export function WorkspaceTabs({
  defaultTab = 'overview',
  labels,
  overview,
  profile,
  earnings,
  connect,
}: {
  defaultTab?: WorkspaceTabId;
  labels: WorkspaceTabLabels;
  overview: ReactNode;
  profile: ReactNode;
  earnings: ReactNode;
  connect?: ReactNode;
}) {
  const hasConnect = Boolean(connect);
  const [active, setActive] = useState<WorkspaceTabId>(defaultTab);

  useEffect(() => {
    const syncHash = () => {
      const target = tabFromHash(window.location.hash, hasConnect);
      if (target) setActive(target);
    };
    syncHash();
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  }, [hasConnect]);

  const tabs: Array<{ id: WorkspaceTabId; label: string }> = [
    { id: 'overview', label: labels.overview },
    { id: 'profile', label: labels.profile },
    { id: 'earnings', label: labels.earnings },
    ...(hasConnect ? [{ id: 'connect' as const, label: labels.connect }] : []),
  ];

  const select = (id: WorkspaceTabId) => {
    setActive(id);
    if (typeof window !== 'undefined') {
      const nextUrl = id === 'overview' ? window.location.pathname : `${window.location.pathname}#${id}`;
      window.history.replaceState(window.history.state, '', nextUrl);
    }
  };

  return (
    <div data-workspace-tabs className="space-y-8">
      <div
        role="tablist"
        aria-label={labels.overview}
        className="flex items-center gap-6 overflow-x-auto border-b border-[#09090B]/[0.08] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {tabs.map((tab) => {
          const isCurrent = active === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isCurrent}
              data-workspace-tab={tab.id}
              onClick={() => select(tab.id)}
              className={`relative inline-flex min-h-11 shrink-0 items-center pb-2 text-sm whitespace-nowrap transition-colors ${
                isCurrent
                  ? 'font-semibold text-[#09090B] after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-[#09090B]'
                  : 'font-medium text-[#63636B] hover:text-[#09090B]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" data-workspace-panel="overview" hidden={active !== 'overview'} className="space-y-8">
        {overview}
      </div>
      <div role="tabpanel" data-workspace-panel="profile" hidden={active !== 'profile'} className="space-y-8">
        {profile}
      </div>
      <div role="tabpanel" data-workspace-panel="earnings" hidden={active !== 'earnings'} className="space-y-8">
        {earnings}
      </div>
      {hasConnect ? (
        <div role="tabpanel" data-workspace-panel="connect" hidden={active !== 'connect'} className="space-y-8">
          {connect}
        </div>
      ) : null}
    </div>
  );
}
