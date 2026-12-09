'use client';

import { useEffect } from 'react';
import { adminNavScrollLeft } from '@/lib/admin/nav-scroll';

/**
 * Progressive enhancement only: the server still owns every navigation link.
 * Reveals the active nav entry on mobile horizontal strip and vertical desktop rail.
 */
export function AdminNavigationScroll({ active }: { active: string }) {
  useEffect(() => {
    const nav = document.querySelector<HTMLElement>('[data-admin-navigation]');
    const item = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !item) return;
    let disposed = false;
    const reveal = () => {
      if (disposed) return;
      if (window.matchMedia('(max-width: 899px)').matches) {
        const container = nav.getBoundingClientRect(),
          current = item.getBoundingClientRect();
        const origin = container.left + nav.clientLeft;
        nav.scrollLeft = adminNavScrollLeft({
          scrollLeft: nav.scrollLeft,
          clientWidth: nav.clientWidth,
          scrollWidth: nav.scrollWidth,
          itemLeft: current.left - origin + nav.scrollLeft,
          itemRight: current.right - origin + nav.scrollLeft,
        });
      } else {
        const container = nav.getBoundingClientRect();
        const current = item.getBoundingClientRect();
        const itemTop = current.top - container.top + nav.scrollTop;
        const targetTop = itemTop - (nav.clientHeight - current.height) / 2;
        nav.scrollTop = Math.max(0, Math.min(targetTop, Math.max(0, nav.scrollHeight - nav.clientHeight)));
      }
    };
    reveal();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(reveal);
    observer?.observe(nav);
    observer?.observe(item);
    window.addEventListener('resize', reveal);
    // A late font can shift preceding labels without changing the active label's own width.
    void document.fonts?.ready.then(reveal);
    return () => {
      disposed = true;
      observer?.disconnect();
      window.removeEventListener('resize', reveal);
    };
  }, [active]);
  return null;
}
