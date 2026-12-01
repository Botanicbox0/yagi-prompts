'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { fill } from '@/components/brand-studio/copy';
import { unevenWarning, type ExportPath, type ExportPathOverride } from '@/lib/brand-studio/editor-v2/decode-plan';
import { LAST_FRAME_QUIET_MAX, SOUND_BYTES_LIMIT, burnsCaptions, formatBytes, notIncluded, writesCaptionFile } from '@/lib/brand-studio/editor-v2/export-plan';
import { filmFrames, formatTimecode, type FrameClip, type FrameSequence } from '@/lib/brand-studio/editor-v2/frames';
import { audioClipCount } from '@/lib/brand-studio/editor-v2/audio-tracks';
import { hasOwnedOverlays } from '@/lib/brand-studio/editor-v2/tracks';
import { studioEditorTracksEn, studioEditorTracksKo, type StudioEditorTracksCopy } from '@/messages/studio-editor-tracks';
import { captionsToSrt, type EditorWorkspace } from '@/lib/brand-studio/editor-v2/model';
import { filmContents } from '@/lib/brand-studio/editor-v2/film-contents';
import { hasStoredOwnedOverlays, type StoredFilmView } from '@/lib/brand-studio/editor-v2/stored';
import { browserCanExport, plannedPath, type SourcePath } from './export-film';
import { cancelExport, exportJobSnapshot, idleExportJob, startExport, subscribeExportJob, watchExportJob, type ExportJob, type ExportRequest } from './export-job';
import { ExportKeep, type ExportKeepCopy, type KeepOptions } from './export-keep';
import { FilmContentsList } from './film-contents-list';
import { EditorIcon } from './icons';
import type { EditorApi } from './use-editor';
import styles from './editor-v2.module.css';

/**
 * The export sheet (docs/BRAND-EDITING-STUDIO-V2.md §6.4): what is still open, what the file will be,
 * what it will not carry, then one button. The export runs in the browser and frame by frame; the sheet
 * can be closed while it runs and editing goes on, because the file is made from the film as it was
 * when the button was pressed.
 *
 * On the organization's own film the file also carries what the stored film holds besides the cuts
 * (`api.filmForExport()`: captions, colour grade, music, sound effects, still overlays made in the
 * current editor), read when the sheet opens to name what cannot go in, and read again the moment the
 * export starts. The sample film's workspaces (findings, looks, titles, sample music, caption styles)
 * have no part in it there. People who may only look at the film cannot export it. An export of the
 * organization's own film leaves the current editor's 0-credit record once it makes its first picture
 * (export-job.ts, export-record.ts).
 *
 * `exportPath` is the developer's override for the proof (`?exportPath=seek|decoder`, read by the page), and
 * `autoDownload` `false` (`?exportDownload=off`) keeps the finished file from downloading by itself; the
 * sheet shows nothing of either.
 *
 * `keep` (the current editor's words for "에셋에 저장" and "검수 · 공유", and the film's name) gives the done state
 * those two actions (export-keep.tsx), on the organization's own film and for people who may change it only.
 */
/** J5: Attach `brandProjectId` onto `ExportRequest` only when a brand project is open (exact `main` object without it). */
export function exportStartRequest(
  base: Omit<ExportRequest, 'brandProjectId'>,
  brandProjectId?: string | null,
): ExportRequest {
  return brandProjectId ? { ...base, brandProjectId } : base;
}

export function ExportSheet({
  api,
  exportPath = null,
  autoDownload = true,
  keep = null,
  brandProjectId,
  tracksCopy = null,
  locale = 'ko',
}: {
  api: EditorApi;
  exportPath?: ExportPathOverride;
  autoDownload?: boolean;
  keep?: { copy: ExportKeepCopy; title: string } | null;
  brandProjectId?: string | null;
  tracksCopy?: StudioEditorTracksCopy | null;
  locale?: 'ko' | 'en';
}) {
  const { copy, doc, sequence } = api;
  const e = copy.export;
  const job = useSyncExternalStore(subscribeExportJob, exportJobSnapshot, idleExportJob);
  const keepOptions: KeepOptions | null =
    keep && api.real && !api.readOnly && api.organizationId
      ? { organizationId: api.organizationId, canSave: true, title: keep.title, copy: keep.copy, onSaved: api.noteSavedAsset }
      : null;
  const [supported, setSupported] = useState(true);
  const [view, setView] = useState<StoredFilmView | null>(null);
  /** The path each uneven footage will take: through the decoder it follows its own timestamps (spec F, F5). */
  const [paths, setPaths] = useState<Record<string, ExportPath>>({});
  useEffect(() => setSupported(browserCanExport()), []);
  useEffect(() => watchExportJob(), []);
  const { real, filmForExport, variableRates } = api;
  useEffect(() => {
    if (real) setView(filmForExport());
  }, [real, filmForExport, sequence]);
  useEffect(() => {
    if (!real) return;
    let alive = true;
    const uneven = [...new Set(sequence.clips.map((clip) => clip.srcUrl))].filter((src) => variableRates[src]);
    const ratesOf = (src: string) => sequence.clips.filter((clip) => clip.srcUrl === src).map((clip) => clip.sourceFps);
    void Promise.all(uneven.map(async (src) => [src, await plannedPath(src, exportPath, ratesOf(src)).catch((): ExportPath => 'seek')] as const)).then((entries) => {
      if (alive && entries.length > 0) setPaths((current) => ({ ...current, ...Object.fromEntries(entries) }));
    });
    return () => {
      alive = false;
    };
  }, [real, sequence, variableRates, exportPath]);

  // The sample film's document (looks, titles, music, sound fixes, caption output) says nothing about a real film.
  const sampleDoc = real ? null : doc;
  const open = real ? [] : (Object.keys(api.openCount) as EditorWorkspace[]).filter((workspace) => api.openCount[workspace] > 0);
  const openTotal = open.reduce((sum, workspace) => sum + api.openCount[workspace], 0);
  const frames = filmFrames(sequence);
  const empty = frames === 0;
  const missing = useMemo(
    () => notIncluded({ sequence, doc: sampleDoc, extras: real ? (view?.film ?? null) : null }),
    [sequence, sampleDoc, real, view],
  );
  const running = job.status === 'running';
  const uneven = real ? unevenClipOnSeek(sequence, variableRates, paths) : undefined;
  const storedHasOwnedOverlays = useMemo(
    () => api.storedHasOwnedOverlays || hasStoredOwnedOverlays(view?.film),
    [api.storedHasOwnedOverlays, view],
  );
  const viewContents = useMemo(
    () => (real && view ? filmContents(view.sequence, view.film, view.anchor) : null),
    [real, view],
  );
  const ownedAudioCount = api.tracksOpen ? audioClipCount(view ? view.sequence : sequence) : 0;
  const block = exportBlockOf({
    real,
    readOnly: api.readOnly,
    empty,
    supported,
    sequence,
    unknownRates: api.unknownRates,
    missingSources: api.missingSources,
    storedHasOwnedOverlays,
  });
  const blocked = block !== null;

  const start = () => {
    if (blocked || running) return;
    // The stored film as it is the moment export starts, with whatever waited to be saved written first.
    // Its captions are the ones burned in: exactly what is stored, each at its offset into its cut.
    const film = real ? filmForExport() : null;
    startExport(
      exportStartRequest(
        {
          sequence: film ? film.sequence : sequence,
          reframe: doc.reframe,
          // A real film is framed like the current editor's file (and v2's preview of it): no control of its own yet.
          framing: real ? 'current' : 'reframe',
          extras: film ? film.film : null,
          burnCaptions: burnsCaptions(sampleDoc),
          captionText: writesCaptionFile(sampleDoc, sequence) ? captionsToSrt(sequence.captions, sequence.fps) : null,
          notify: (outcome) => api.say(outcome === 'done' ? e.toastDone : e.toastFailed),
          path: exportPath,
          download: autoDownload,
          // The organization's own film leaves the current editor's export record; the sample film has none.
          recordFor: real ? api.organizationId : null,
        },
        brandProjectId,
      ),
    );
  };

  return (
    <div className={styles.exportSheet} role="dialog" aria-label={e.heading} data-editor-export-sheet data-editor-export-status={job.status}>
      <header className={styles.panelHead}>
        <h2>{e.heading}</h2>
        <button type="button" className={styles.iconBtn} onClick={() => api.setExportOpen(false)} aria-label={copy.assist.dismiss} title={copy.assist.dismiss}>
          <EditorIcon name="close" />
        </button>
      </header>
      {!real && (
        <section className={styles.section}>
          <h3>{e.checks}</h3>
          <p className={styles.note}>{openTotal > 0 ? fill(e.open, { count: openTotal }) : e.clear}</p>
          {open.length > 0 && (
            <ul className={styles.findings}>
              {open.map((workspace) => (
                <li key={workspace} className={styles.finding}>
                  <p>{copy.workspaces[workspace]} · {api.openCount[workspace]}</p>
                  <button
                    type="button"
                    className={styles.fixBtn}
                    onClick={() => {
                      api.setWorkspace(workspace);
                      api.setExportOpen(false);
                    }}
                  >
                    {e.show}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <dl className={styles.exportFacts}>
        <div>
          <dt>{copy.cut.film.shape}</dt>
          <dd>{sequence.aspect} · {sequence.fps} fps · {e.file}</dd>
        </div>
        <div>
          <dt>{e.length}</dt>
          <dd data-editor-export-length>{formatTimecode(frames, sequence.fps)}</dd>
        </div>
        <div>
          <dt>{e.captions}</dt>
          <dd>{sequence.captions.length > 0 ? copy.captions.output[sampleDoc ? sampleDoc.captionSettings.output : 'burn'] : e.captionsNone}</dd>
        </div>
      </dl>
      {viewContents && (
        <section className={styles.section} data-editor-export-contents>
          <h3>{e.contents.heading}</h3>
          <FilmContentsList contents={{ ...viewContents, overlays: 0 }} copy={copy} gradeNames={api.gradeNames} withCuts />
          {api.tracksOpen && viewContents.overlays > 0 && (
            <ul className={styles.filmContents} data-editor-contents-owned="overlays">
              <li data-editor-contents-row="overlays">
                {fill(
                  tracksCopy?.export.contentsOverlays ??
                    (locale === 'ko' ? studioEditorTracksKo.export.contentsOverlays : studioEditorTracksEn.export.contentsOverlays),
                  { count: viewContents.overlays },
                )}
              </li>
            </ul>
          )}
          {api.tracksOpen && ownedAudioCount > 0 && (
            <ul className={styles.filmContents} data-editor-contents-owned="audio">
              <li data-editor-contents-row="audio">
                {fill(
                  tracksCopy?.export.contentsAudio ??
                    (locale === 'ko' ? studioEditorTracksKo.export.contentsAudio : studioEditorTracksEn.export.contentsAudio),
                  { count: ownedAudioCount },
                )}
              </li>
            </ul>
          )}
        </section>
      )}
      {missing.length > 0 && (
        <section className={styles.section} data-editor-export-missing={missing.join(' ')}>
          <h3>{e.missingHeading}</h3>
          <ul className={styles.exportMissing}>
            {missing.map((key) => (
              <li key={key}>{e.missing[key]}</li>
            ))}
          </ul>
        </section>
      )}
      <ExportStatus job={job} copy={e} keep={keepOptions} />
      {running ? (
        <button type="button" className={styles.fixBtn} onClick={cancelExport} data-editor-export-cancel>
          {e.cancel}
        </button>
      ) : (
        <>
          {block && (
            <p className={styles.note} data-editor-export-blocked={block.as}>
              {exportBlockSentence(copy, block, tracksCopy, locale)}
            </p>
          )}
          {!blocked && uneven && (
            <p className={styles.note} data-editor-export-variable>
              {fill(e.variable, { clip: uneven.label })}
            </p>
          )}
          <button type="button" className={styles.exportBtn} onClick={start} disabled={blocked} data-editor-export-start>
            <EditorIcon name="download" />
            {job.status === 'failed' && job.reason !== 'cancelled' ? e.retry : e.start}
          </button>
        </>
      )}
    </div>
  );
}

type ExportCopy = EditorApi['copy']['export'];

/**
 * Why the export cannot start, in this order: only looking, nothing to export, a browser that cannot, a cut
 * whose file is confirmed missing (`missing`, audit A4: a 404 the organization's record confirms), a cut whose footage rate is not measured yet (`rate`: it
 * cannot be exported frame-exactly). The last two are the organization's film only, and name the first such cut.
 */
export type ExportBlock =
  | { as: 'read-only' | 'empty' | 'unsupported' | 'overlay-tracks'; clip: null }
  | { as: 'missing' | 'rate'; clip: FrameClip };

export function exportBlockOf(input: {
  real: boolean;
  readOnly: boolean;
  empty: boolean;
  supported: boolean;
  sequence: FrameSequence;
  unknownRates: Readonly<Record<string, true>>;
  missingSources: Readonly<Record<string, true>>;
  /** S5: true when the stored film carries v2-owned overlay blocks, even if the tracks switch was later closed. */
  storedHasOwnedOverlays?: boolean;
}): ExportBlock | null {
  if (input.readOnly) return { as: 'read-only', clip: null };
  if (input.empty) return { as: 'empty', clip: null };
  if (!input.supported) return { as: 'unsupported', clip: null };
  // C3 + S5: block export whenever editor-v2-owned overlay clips are present in the sequence OR stored film.
  // Legacy video overlays (no `frameV2`) are never blocked and keep today's export notice.
  if (hasOwnedOverlays(input.sequence) || input.storedHasOwnedOverlays) return { as: 'overlay-tracks', clip: null };
  if (!input.real) return null;
  const missing = input.sequence.clips.find((clip) => input.missingSources[clip.srcUrl]);
  if (missing) return { as: 'missing', clip: missing };
  const unmeasured = input.sequence.clips.find((clip) => input.unknownRates[clip.srcUrl]);
  return unmeasured ? { as: 'rate', clip: unmeasured } : null;
}

export function exportBlockSentence(
  copy: EditorApi['copy'],
  block: ExportBlock,
  tracksCopy?: StudioEditorTracksCopy | null,
  locale: 'ko' | 'en' = 'ko',
): string {
  switch (block.as) {
    case 'read-only':
      return copy.real.readOnly;
    case 'empty':
      return copy.export.empty;
    case 'unsupported':
      return copy.export.unsupported;
    case 'overlay-tracks': {
      const fallback = locale === 'ko'
        ? studioEditorTracksKo.export.blocked
        : studioEditorTracksEn.export.blocked;
      return tracksCopy?.export.blocked ?? fallback;
    }
    case 'missing':
      return fill(copy.export.sourceMissing, { clip: block.clip.label });
    case 'rate':
      return fill(copy.export.rateUnknown, { clip: block.clip.label });
  }
}

/**
 * The cut the "frames are not evenly spaced, a few may differ" line names: footage that is uneven AND will
 * be seeked (or whose path is not known yet). Through the decoder the file follows the footage's own
 * timestamps, so the line would not be true there (spec F, F5).
 */
export function unevenClipOnSeek(sequence: FrameSequence, variable: Readonly<Record<string, true>>, paths: Readonly<Record<string, ExportPath>>): FrameClip | undefined {
  return sequence.clips.find((clip) => unevenWarning(!!variable[clip.srcUrl], paths[clip.srcUrl] ?? null));
}

/** `decoder` / `seek` when every source took that path whole, `mixed` otherwise (for the proof). */
function pathSummary(paths: readonly SourcePath[]): 'decoder' | 'seek' | 'mixed' | 'none' {
  if (paths.length === 0) return 'none';
  if (paths.every((entry) => entry.seeked === 0 && entry.path === 'decoder')) return 'decoder';
  if (paths.every((entry) => entry.decoded === 0 && entry.path === 'seek')) return 'seek';
  return 'mixed';
}

export function ExportStatus({ job, copy: e, keep = null }: { job: ExportJob; copy: ExportCopy; keep?: KeepOptions | null }) {
  if (job.status === 'running') {
    const { phase, done, total } = job.progress;
    const share = total > 0 ? done / total : 0;
    const percent = Math.round(phase === 'video' ? share * 90 : phase === 'audio' ? 90 + share * 8 : 98 + share * 2);
    const label = phase === 'video' ? fill(e.progressVideo, { done, total }) : phase === 'audio' ? e.progressAudio : e.progressWriting;
    return (
      <div
        className={styles.exportRun}
        data-editor-export-progress={phase === 'video' ? `${done}/${total}` : phase}
        data-editor-export-path-now={job.progress.path ?? ''}
        data-editor-export-restarts={job.restarts}
      >
        <div className={styles.exportBar} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <i style={{ width: `${percent}%` }} />
        </div>
        <p className={styles.exportCount} aria-live="polite">{label}</p>
        {job.restarts > 0 && (
          <p className={styles.note} role="status" data-editor-export-restarted={job.restartedPhase ?? 'video'}>
            {job.restartedPhase === 'audio' ? e.restartedSound : e.restarted}
          </p>
        )}
        {job.slow && (
          <p className={styles.note} role="status" data-editor-export-slow>
            {e.slowWindow}
          </p>
        )}
        <p className={styles.note}>{e.keepEditing}</p>
      </div>
    );
  }
  if (job.status === 'done') {
    return (
      <div
        className={styles.exportRun}
        data-editor-export-done={job.filename}
        data-editor-export-ms={job.elapsedMs}
        data-editor-export-path={pathSummary(job.paths)}
        data-editor-export-restarts={job.restarts}
        data-editor-export-paths={JSON.stringify(job.paths.map(({ clip, path, reason, decoded, seeked, bytesRead, fileBytes, requests, reopened, reclaimed }) => ({ clip, path, reason, decoded, seeked, bytesRead, fileBytes, requests, reopened, reclaimed })))}
      >
        <p className={styles.exportCount} role="status">{e.done}</p>
        <p className={styles.note}>{fill(e.doneFacts, { size: formatBytes(job.bytes), length: formatTimecode(job.frames, job.fps) })}</p>
        {job.warnings.map((warning, index) =>
          warning.kind === 'soundPosition' ? (
            <p key={`${warning.kind}-${index}`} className={styles.note} data-editor-export-warning={warning.kind}>
              {fill(e.warnSoundPosition, { clip: warning.clip })}
            </p>
          ) : warning.kind === 'lastFrame' && warning.pictures <= LAST_FRAME_QUIET_MAX ? (
            <p key={`${warning.kind}-${index}`} className={styles.note} data-editor-export-warning={warning.kind} data-editor-export-filled={warning.frames}>
              {fill(e.warnLastFrame, { clip: warning.clip, count: warning.frames })}
            </p>
          ) : warning.kind === 'lastFrame' ? (
            // More than a couple of missing pictures is not a quiet note: the person should look at that part.
            <p key={`${warning.kind}-${index}`} className={styles.exportError} role="alert" data-editor-export-warning={warning.kind} data-editor-export-filled={warning.frames}>
              {fill(e.warnLastFrameMany, { clip: warning.clip, count: warning.frames })}
            </p>
          ) : (
            <p key={`${warning.kind}-${index}`} className={styles.exportError} role="alert" data-editor-export-warning={warning.kind}>
              {fill(e.warnSound, { clip: warning.clip })}
            </p>
          ),
        )}
        <p className={styles.exportLinks}>
          <a href={job.url} download={job.filename} data-editor-export-again>
            {e.downloadAgain}
          </a>
          {job.captionFile && (
            <a href={job.captionFile.url} download={job.captionFile.filename} data-editor-export-captions>
              {e.captionFile}
            </a>
          )}
        </p>
        {keep && <ExportKeep job={job} options={keep} />}
      </div>
    );
  }
  if (job.status === 'failed') {
    // A sound that could not be read is named, with what to do about it (audit A5).
    const sound = job.reason === 'sound' && job.sound && job.clip ? job.sound : null;
    const soundLine = sound === 'music' ? e.failed.soundMusic : sound === 'effect' ? e.failed.soundEffect : sound === 'cut' ? e.failed.soundCut : null;
    const sentence =
      job.reason === 'frame'
        ? fill(e.failed.frame, { time: formatTimecode(job.frame ?? 0, job.fps), clip: job.clip ?? '' })
        : job.reason === 'load'
          ? fill(e.failed.load, { clip: job.clip ?? '' })
          : job.reason === 'memory'
            ? fill(e.failed.memory, { total: formatBytes(job.bytes ?? 0), limit: formatBytes(SOUND_BYTES_LIMIT) })
            : soundLine
              ? fill(soundLine, { name: job.clip ?? '' })
              : e.failed[job.reason];
    return (
      <p
        className={job.reason === 'cancelled' ? styles.note : styles.exportError}
        role={job.reason === 'cancelled' ? 'status' : 'alert'}
        data-editor-export-failed={job.reason}
        data-editor-export-sound={sound ?? undefined}
      >
        {sentence}
      </p>
    );
  }
  return null;
}
