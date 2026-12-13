'use client';

import { ClipCard, type ClipCardLabels } from '@/components/recipes/clip-card';
import { usePostAccess } from './post-access-context';

export interface PostPromptCardLabels {
  gateTitle: string;
  gateCta: string;
  card: ClipCardLabels;
}

/**
 * Renders a blog prompt block:
 *   - Public prompt (`publicBlock` supplied): full `ClipCard` rendered immediately in SSR HTML for all visitors.
 *   - Member-gated prompt, signed-out: numbered title + sign-in CTA ONLY (no condition line, no prompt text, no tip).
 *   - Member-gated prompt, signed-in: full `ClipCard` once `/api/posts/access` resolves.
 */
export function PostPromptCard({
  promptIndex,
  promptNumber,
  title,
  publicBlock = null,
  signinHref,
  labels,
  theme = 'light',
}: {
  promptIndex: number;
  promptNumber: number;
  title: string;
  publicBlock?: {
    title: string;
    meta?: string | null;
    note?: string | null;
    prompt: string;
  } | null;
  signinHref: string;
  labels: PostPromptCardLabels;
  theme?: 'light' | 'dark';
}) {
  const access = usePostAccess();
  const unlocked = publicBlock ?? access?.prompts?.[promptIndex] ?? null;
  const dark = theme === 'dark';

  if (unlocked) {
    return (
      <ClipCard
        as="article"
        number={promptNumber}
        title={unlocked.title}
        meta={unlocked.meta ?? null}
        note={unlocked.note ?? null}
        noteMarker="guide"
        prompt={unlocked.prompt}
        labels={labels.card}
        theme={theme}
        itemAttr={{ 'data-recipe-guide-step': promptNumber }}
      />
    );
  }

  return (
    <div
      data-maker-blog-prompt-locked={promptNumber}
      className={`rounded-[16px] border p-5 ${dark ? 'border-[#27272A] bg-[#101013]' : 'border-[#09090B]/[0.08] bg-white'}`}
    >
      <div className="flex items-baseline gap-2.5">
        <span
          data-clip-number
          className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${dark ? 'bg-[#18181C] text-[#EFEFF1]' : 'bg-[#F4F4F5] text-[#09090B]'}`}
        >
          {String(promptNumber).padStart(2, '0')}
        </span>
        <h3 className={`min-w-0 break-keep text-[15px] font-semibold leading-[1.35] tracking-[-0.015em] sm:text-base ${dark ? 'text-[#EFEFF1]' : 'text-[#09090B]'}`}>
          {title}
        </h3>
      </div>

      <div className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 ${dark ? 'bg-[#18181C]' : 'bg-[#F4F4F5]'}`}>
        <p className={`break-keep text-xs font-medium ${dark ? 'text-[#A1A1AA]' : 'text-[#52525B]'}`}>{labels.gateTitle}</p>
        <a
          data-maker-blog-prompt-gate-cta
          href={signinHref}
          className={`inline-flex min-h-10 shrink-0 items-center rounded-full px-4 text-xs font-semibold transition-colors ${dark ? 'bg-[#EFEFF1] text-[#08080A] hover:bg-[#D4D4D8]' : 'bg-white text-[#09090B] ring-1 ring-[#09090B]/[0.12] hover:bg-[#E4E4E7]'}`}
        >
          {labels.gateCta}
        </a>
      </div>
    </div>
  );
}
