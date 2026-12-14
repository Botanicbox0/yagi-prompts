import { interpolate } from '@/lib/i18n/format';
import type { RenderVideoClip } from '@/lib/renders/frames';
import { ratioOf } from './media-aspect';
import { ResultClipTile } from './result-clip-tile';

export interface ResultVideoClipsLabels {
  /** "개별 클립 {n}개" / "{n} individual clips" */
  heading: string;
  /** Short helper explaining clips can be saved separately. */
  hint: string;
  /** "클립 {i}" / "Clip {i}" */
  clipLabel: string;
  /** "저장" / "Save" */
  saveOne: string;
}

/**
 * Individual scene clips of a stitched multi-clip video render. Shown below the stitched master so
 * buyers receive both the complete film and every generated clip separately.
 */
export function ResultVideoClips({
  clips,
  aspect,
  labels,
  retryLabel,
  errorHint,
}: {
  clips: RenderVideoClip[];
  aspect: string;
  labels: ResultVideoClipsLabels;
  retryLabel?: string;
  errorHint?: string;
}) {
  if (clips.length === 0) return null;
  const ratio = ratioOf(aspect);
  return (
    <section
      data-render-video-clips={clips.length}
      className="mt-10 border-t border-[#09090B]/[0.08] pt-8"
    >
      <div className="space-y-1">
        <h2 className="text-base font-bold tracking-tight text-[#09090B]">
          {interpolate(labels.heading, { n: clips.length })}
        </h2>
        <p className="text-xs leading-relaxed break-keep text-[#52525B]">{labels.hint}</p>
      </div>

      <ol className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {clips.map((item) => {
          const clipTitle = interpolate(labels.clipLabel, { i: String(item.clip).padStart(2, '0') });
          return (
            <ResultClipTile
              key={item.clip}
              clip={item}
              title={clipTitle}
              aspectCss={ratio.css}
              saveOneLabel={labels.saveOne}
              {...(retryLabel === undefined ? {} : { retryLabel })}
              {...(errorHint === undefined ? {} : { errorHint })}
            />
          );
        })}
      </ol>
    </section>
  );
}
