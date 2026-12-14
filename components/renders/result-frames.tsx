import { interpolate } from '@/lib/i18n/format';
import type { RenderFrame } from '@/lib/renders/frames';
import { DEFAULT_CHROME, ratioOf } from './media-aspect';
import { ResultFrameTile } from './result-frame-tile';

/**
 * A set's pictures, in the order they were made, as one horizontal strip (lib/renders/frames.ts).
 * Each picture is sized like a single result (`ResultMedia`'s rule: the screen height minus
 * `--result-chrome`) but never wider than most of the strip, so the next picture shows at the edge
 * and says "there is more" without a word. Plain CSS scroll-snap with per-frame retry/loading mats;
 * every picture carries its own save link, which works before (and without) the "save all" button.
 */
export interface ResultFramesLabels {
  /** "{i} of {n}" — the picture's alt suffix. */
  position: string;
  /** "Save photo {i}" — the save link's name for a screen reader. */
  saveOne: string;
  /** "Swipe to see all {n}." */
  hint: string;
}

export function ResultFrames({
  frames,
  aspect,
  alt,
  labels,
  retryLabel,
  errorHint,
}: {
  frames: RenderFrame[];
  aspect: string;
  alt: string;
  labels: ResultFramesLabels;
  retryLabel?: string;
  errorHint?: string;
}) {
  const ratio = ratioOf(aspect);
  const n = frames.length;
  const width = `min(84%, max(13rem, calc((100svh - var(--result-chrome, ${DEFAULT_CHROME})) * ${ratio.w} / ${ratio.h})))`;
  return (
    <div>
      <ol data-result-frames={n} className="flex snap-x snap-mandatory gap-2 overflow-x-auto overscroll-x-contain pb-2">
        {frames.map((frame) => (
          <li key={frame.frame} data-result-frame={frame.frame} className="relative shrink-0 snap-start" style={{ width }}>
            <ResultFrameTile
              frame={frame}
              total={n}
              aspectCss={ratio.css}
              alt={`${alt} · ${interpolate(labels.position, { i: frame.frame, n })}`}
              saveOneLabel={interpolate(labels.saveOne, { i: frame.frame })}
              {...(retryLabel === undefined ? {} : { retryLabel })}
              {...(errorHint === undefined ? {} : { errorHint })}
            />
          </li>
        ))}
      </ol>
      <p className="mt-2 text-xs text-[#63636B]">{interpolate(labels.hint, { n })}</p>
    </div>
  );
}
