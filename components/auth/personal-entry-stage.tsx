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
  locale = 'ko',
}: {
  title: string;
  subtitle?: string;
  playLabel: string;
  pauseLabel: string;
  items?: readonly PersonalEntryShowcaseItem[];
  locale?: 'ko' | 'en';
}) {
  const { wall, playing, toggle } = useFilmWall();
  const isKo = locale === 'ko';

  const tiles: PersonalEntryShowcaseItem[] = [];
  const seen = new Set<string>();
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
    <section
      data-personal-auth-stage
      className={`${styles.stage} relative flex flex-col justify-between overflow-hidden rounded-3xl bg-[#08080A] text-[#EFEFF1]`}
    >
      <div className={`${styles.stageHead} relative z-10`}>
        <p className="mb-2 text-[11px] font-semibold tracking-[0.06em] text-[#D4D4D8] uppercase">
          TWINGS PERSONAL STUDIO
        </p>
        <p className={`${styles.title} ${styles.personalTitle} whitespace-pre-line break-keep`}>
          {title}
        </p>
        {subtitle ? (
          <p data-personal-auth-subtitle className={`${styles.personalSubtitle} break-keep`}>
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

      {/* Promoted Variant A proof chip: front portrait -> trend reels & 2K editorials */}
      <div
        data-personal-auth-proof
        className="pointer-events-none relative z-10 mt-auto mx-5 mb-5 inline-flex max-w-md items-center gap-3 rounded-2xl border border-white/[0.14] bg-[#101013]/88 p-3 backdrop-blur-md"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- official onboarding front portrait guide */}
        <img
          src="/reel/onboarding/front-anchor-ref.jpg"
          alt={isKo ? '정면 얼굴 참고 예시' : 'Front portrait example'}
          className="size-13 shrink-0 rounded-xl object-cover object-top"
        />
        <span aria-hidden="true" className="text-sm font-bold text-[#EFEFF1]">
          →
        </span>
        <div className="min-w-0 text-xs">
          <p className="font-bold text-white break-keep">
            {isKo ? '정면 사진 1장 → 트렌드 릴스 · 2K 화보' : '1 Front Photo → Trend Reels · 2K Editorials'}
          </p>
          <p className="mt-0.5 text-[#A1A1AA] break-keep">
            {isKo ? '본인만 열람 · 계정당 인물 자산 그룹 1개 암호화 보관' : 'Private to you · 1 encrypted identity group per account'}
          </p>
        </div>
      </div>
    </section>
  );
}
