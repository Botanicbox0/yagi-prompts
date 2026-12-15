'use client';

import type { CSSProperties } from 'react';
import { FilmPauseButton, useFilmWall } from './brand-entry-stage';
import styles from './brand-entry.module.css';

export interface PersonalEntryShowcaseItem {
  id: string;
  title: string;
  posterSrc: string;
  videoSrc?: string | null;
  badge?: string;
}

/** Curated signature films paired with live public templates on the 2×3 wall. */
const FALLBACK_FILMS: readonly PersonalEntryShowcaseItem[] = [
  { id: 'entry-lead', title: 'Seoul Night Lead', posterSrc: '/reel/landing/entry-lead.jpg', videoSrc: '/reel/landing/entry-lead.mp4' },
  { id: 'entry-fur', title: 'Winter Editorial', posterSrc: '/reel/landing/entry-fur.jpg', videoSrc: '/reel/landing/entry-fur.mp4' },
  { id: 'entry-zip', title: 'Studio Motion', posterSrc: '/reel/landing/entry-zip.jpg', videoSrc: '/reel/landing/entry-zip.mp4' },
];

/** Beside the personal sign-in door. Auth stays server-rendered; this island renders the curated 2×3 template wall. */
export function PersonalEntryStage({
  title,
  subtitle,
  playLabel,
  pauseLabel,
  items = [],
}: {
  title: string;
  subtitle?: string;
  playLabel: string;
  pauseLabel: string;
  items?: readonly PersonalEntryShowcaseItem[];
}) {
  const { wall, playing, toggle } = useFilmWall();

  const tiles: PersonalEntryShowcaseItem[] = [];
  const seen = new Set<string>();
  // Reserve at least 1 slot for the signature lead film so the 2×3 wall pairs live public templates with motion.
  for (const item of items) {
    if (tiles.length >= 5) break;
    if (!item.posterSrc || seen.has(item.id)) continue;
    seen.add(item.id);
    tiles.push(item);
  }
  for (const fallback of FALLBACK_FILMS) {
    if (tiles.length >= 6) break;
    if (seen.has(fallback.id)) continue;
    seen.add(fallback.id);
    tiles.push(fallback);
  }

  const hasVideo = tiles.some((tile) => Boolean(tile.videoSrc));

  return (
    <section data-personal-auth-stage className={styles.stage}>
      <div className={styles.stageHead}>
        <p className={`${styles.title} ${styles.personalTitle}`}>{title}</p>
        {subtitle ? (
          <p data-personal-auth-subtitle className={styles.personalSubtitle}>
            {subtitle}
          </p>
        ) : null}
      </div>
      {hasVideo ? (
        <FilmPauseButton
          playing={playing}
          playLabel={playLabel}
          pauseLabel={pauseLabel}
          onToggle={toggle}
          marker={{ 'data-personal-auth-pause': true }}
        />
      ) : null}
      <div
        ref={wall}
        data-personal-auth-wall={tiles.length}
        className={`${styles.wall} ${tiles.length > 3 ? styles.personalWall : styles.faces}`}
        aria-hidden="true"
      >
        {tiles.map((tile, index) => (
          <div key={tile.id} className={styles.tile} style={{ '--i': index } as CSSProperties}>
            {tile.videoSrc ? (
              <video
                src={tile.videoSrc}
                poster={tile.posterSrc}
                muted
                loop
                playsInline
                preload="metadata"
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element -- public template showcase tile
              <img src={tile.posterSrc} alt="" loading="eager" />
            )}
            <div className={styles.tileCaption}>
              <span className={styles.tileTitle}>{tile.title}</span>
              {tile.badge ? <span className={styles.tileBadge}>{tile.badge}</span> : null}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
