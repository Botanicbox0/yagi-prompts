'use client';

import { useEffect, useState } from 'react';

export type CommunityStreamTab = 'all' | 'posts' | 'works';

/**
 * Substack-style client underline filter for `/[locale]/blog` (Community).
 * Toggles `[data-stream-section="posts"]` and `[data-stream-section="works"]` inside
 * `[data-community-stream]` while preserving full static HTML (`revalidate = 3600`).
 */
export function CommunityStreamTabs({
  labels,
  hasWorks,
}: {
  labels: { all: string; posts: string; works: string };
  hasWorks: boolean;
}) {
  const [active, setActive] = useState<CommunityStreamTab>('all');

  useEffect(() => {
    const root = document.querySelector<HTMLElement>('[data-community-stream]');
    if (!root) return;
    const posts = root.querySelector<HTMLElement>('[data-stream-section="posts"]');
    const works = root.querySelector<HTMLElement>('[data-stream-section="works"]');
    if (posts) posts.hidden = active === 'works';
    if (works) works.hidden = active === 'posts';
  }, [active]);

  if (!hasWorks) return null;

  const tabs: Array<{ id: CommunityStreamTab; label: string }> = [
    { id: 'all', label: labels.all },
    { id: 'posts', label: labels.posts },
    { id: 'works', label: labels.works },
  ];

  return (
    <div
      role="tablist"
      aria-label={labels.all}
      data-community-stream-tabs
      className="flex items-center gap-6 border-b border-[#09090B]/[0.08]"
    >
      {tabs.map((tab) => {
        const current = active === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={current}
            data-stream-tab={tab.id}
            onClick={() => setActive(tab.id)}
            className={`relative inline-flex min-h-11 items-center pb-2 text-sm transition-colors ${
              current
                ? 'font-semibold text-[#09090B] after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-[#09090B]'
                : 'font-medium text-[#63636B] hover:text-[#09090B]'
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
