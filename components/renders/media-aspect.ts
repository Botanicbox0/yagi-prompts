export const DEFAULT_CHROME = '12rem';

export function ratioOf(aspect: string): { css: string; w: number; h: number } {
  const match = /^(\d+):(\d+)$/.exec(aspect);
  const w = match ? Number(match[1]) : 4;
  const h = match ? Number(match[2]) : 5;
  return { css: `${w} / ${h}`, w, h };
}
