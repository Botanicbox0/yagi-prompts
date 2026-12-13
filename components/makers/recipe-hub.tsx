import type { Dictionary } from '@/messages/en';
import { interpolate } from '@/lib/i18n/format';

/**
 * A maker page's line for followers who arrive from the maker's post (2026-10-29, founder): this is
 * their own page, and it gives away the prompts behind their posts. Shown only while at least one of
 * their published templates actually shows its prompt — the claim follows the data.
 */
export function MakerRecipeHub({
  handle,
  openRecipes,
  copy,
  theme = 'light',
}: {
  handle: string;
  openRecipes: number;
  copy: Dictionary['makers'];
  theme?: 'light' | 'dark';
}) {
  if (openRecipes < 1) return null;
  const dark = theme === 'dark';
  return (
    <div
      data-maker-recipe-hub
      className={`mt-6 max-w-2xl rounded-2xl border p-4 sm:p-5 ${
        dark ? 'border-[#27272A] bg-[#101013]' : 'border-hairline bg-surface'
      }`}
    >
      <p className="flex flex-wrap items-center gap-2 text-xs">
        <span
          className={`rounded-full px-2.5 py-1 font-semibold ${
            dark ? 'bg-[#EFEFF1] text-[#08080A]' : 'bg-black text-white'
          }`}
        >
          {copy.recipeBadge}
        </span>
        <span data-maker-recipe-count className={`font-medium ${dark ? 'text-[#A1A1AA]' : 'text-black/70'}`}>
          {interpolate(copy.recipeCount, { count: String(openRecipes) })}
        </span>
      </p>
      <p className={`mt-2.5 text-sm leading-relaxed ${dark ? 'text-[#D4D4D8]' : 'text-black/80'}`}>
        {interpolate(copy.recipeLine, { handle })}
      </p>
    </div>
  );
}
