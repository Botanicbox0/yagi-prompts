import { interpolate } from '@/lib/i18n/format';
import type { RenderVideoClip } from '@/lib/renders/frames';
import { ratioOf } from './result-media';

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
}: {
  clips: RenderVideoClip[];
  aspect: string;
  labels: ResultVideoClipsLabels;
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
            <li
              key={item.clip}
              data-render-video-clip={item.clip}
              className="overflow-hidden rounded-2xl border border-[#09090B]/[0.08] bg-white"
            >
              <video
                src={`${item.view}#t=0.1`}
                controls
                playsInline
                preload="metadata"
                style={{ aspectRatio: ratio.css }}
                className="block w-full bg-black object-contain"
              />
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <span className="text-xs font-semibold tabular-nums text-[#09090B]">{clipTitle}</span>
                <a
                  href={item.download}
                  download={item.filename}
                  data-clip-download={item.clip}
                  className="inline-flex min-h-8 items-center rounded-full border border-[#E4E4E7] bg-white px-3 text-xs font-medium text-[#09090B] transition-colors hover:border-[#D4D4D8] hover:bg-[#F4F4F5]"
                >
                  {labels.saveOne} ↓
                </a>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
