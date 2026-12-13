/**
 * docs/PLATFORM-2.0.md §15.3-5 — one selected-state style for the catalog's controls. The medium
 * segment (영상 · 이미지) was a square outlined tab and the use-case filter a pill; both are now this
 * pill, so "selected" looks the same wherever the reader meets it.
 */
const BASE =
  'inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 py-2 text-xs font-medium whitespace-nowrap transition-[color,background-color,border-color,transform] duration-[120ms] ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.985] motion-reduce:transition-none motion-reduce:active:scale-100';

export function pillClassName(on: boolean): string {
  // Selected is the ink fill, unselected a white chip with the line (components/brand-studio/v7.module.css `.chip`).
  return `${BASE} ${on ? 'border-transparent bg-black text-white' : 'border-hairline bg-white hover:border-black/40'}`;
}

/**
 * Editorial underline tab style for primary medium switching (TWINGS v2.1).
 * Separates page-level navigation from filter segmented tracks below.
 */
const MEDIUM_TAB_BASE =
  'relative inline-flex min-h-11 shrink-0 items-center pb-3 pt-1 text-[15px] tracking-[-0.015em] whitespace-nowrap transition-[color,transform] duration-[120ms] ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.985] motion-reduce:transition-none motion-reduce:active:scale-100';

export function mediumTabClassName(on: boolean): string {
  return `${MEDIUM_TAB_BASE} ${
    on
      ? "font-semibold text-[#09090B] after:absolute after:inset-x-0 after:-bottom-px after:h-[2px] after:bg-[#09090B] after:content-['']"
      : 'font-medium text-[#63636B] hover:text-[#09090B]'
  }`;
}

/**
 * Connected subtle surface track holding filter segments (`p-1` + `min-h-9` = `44px` total control height).
 */
export const SEGMENT_TRACK_CLASS =
  'inline-flex shrink-0 items-center gap-0.5 rounded-[10px] bg-[#F6F6F7] p-1';

const SEGMENT_ITEM_BASE =
  'inline-flex min-h-9 shrink-0 items-center justify-center rounded-[7px] px-3.5 text-[13px] tracking-[-0.01em] whitespace-nowrap tabular-nums transition-[color,background-color,transform] duration-[120ms] ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.985] motion-reduce:transition-none motion-reduce:active:scale-100';

export function segmentItemClassName(on: boolean): string {
  return `${SEGMENT_ITEM_BASE} ${
    on
      ? 'bg-[#09090B] font-semibold text-white'
      : 'bg-transparent font-medium text-[#63636B] hover:bg-[#ECECEF] hover:text-[#09090B]'
  }`;
}

const FILTER_MENU_BASE =
  'inline-flex min-h-11 shrink-0 cursor-pointer appearance-none items-center rounded-[10px] pl-3.5 pr-9 text-[13px] tracking-[-0.01em] whitespace-nowrap transition-[color,background-color,transform] duration-[120ms] ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.985] motion-reduce:transition-none motion-reduce:active:scale-100';

export function filterMenuClassName(on: boolean): string {
  return `${FILTER_MENU_BASE} ${
    on
      ? 'bg-[#09090B] font-semibold text-white'
      : 'bg-[#F6F6F7] font-medium text-[#09090B] hover:bg-[#ECECEF]'
  }`;
}
