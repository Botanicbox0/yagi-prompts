'use client';

import { useRef, useState } from 'react';
import {
  COMPARE_LAB_PRESETS,
  COMPONENT_USAGE_CONTRACTS,
  MEDIA_LAB_PRESETS,
  type AspectLabPreset,
  type DesignTheme,
} from '@/lib/design/tokens';
import { Badge, Button, GenerativeLoader, Input, MediaCompareSlider, Tabs } from '@/components/ui';
import { TypographicPoster } from '@/components/prompts/poster';
import s from './board.module.css';

interface MediaLabSectionProps {
  theme: DesignTheme;
  locale: 'ko' | 'en';
}

type SourceMode = 'mix' | 'image' | 'video' | 'custom';
type FitMode = 'cover' | 'contain';
type FocalMode = '50% 15%' | '50% 50%';
type MediaStateMode = 'live' | 'latent' | 'skeleton' | 'error';

function AspectTileCard({
  preset,
  theme,
  locale,
  sourceMode,
  presetVariant,
  fit,
  focal,
  scrim,
  showOverlays,
  stateMode,
  customUrl,
  customKind,
}: {
  preset: AspectLabPreset;
  theme: DesignTheme;
  locale: 'ko' | 'en';
  sourceMode: SourceMode;
  presetVariant: 'A' | 'B';
  fit: FitMode;
  focal: FocalMode;
  scrim: boolean;
  showOverlays: boolean;
  stateMode: MediaStateMode;
  customUrl: string;
  customKind: 'image' | 'video';
}) {
  const ko = locale === 'ko';
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [pinnedPlay, setPinnedPlay] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [localError, setLocalError] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);

  const isVideo =
    sourceMode === 'custom'
      ? customKind === 'video'
      : sourceMode === 'video' || (sourceMode === 'mix' && (preset.id === '16:9' || preset.id === '9:16'));

  const resolvedSrc =
    sourceMode === 'custom' && customUrl.trim()
      ? customUrl.trim()
      : isVideo
        ? preset.video
        : presetVariant === 'A'
          ? preset.imageA
          : preset.imageB;

  const isPortrait = preset.id === '4:5' || preset.id === '9:16';
  const effectiveError = stateMode === 'error' || localError === resolvedSrc;
  const effectiveLatent = stateMode === 'latent';
  const effectiveLoading = stateMode === 'skeleton';

  const startHoverPlay = () => {
    setHovered(true);
    const vid = videoRef.current;
    if (!vid || effectiveLoading || effectiveError || effectiveLatent) return;
    if (vid.paused) {
      void vid.play().then(() => setPlaying(true)).catch(() => {});
    }
  };

  const stopHoverPlay = () => {
    setHovered(false);
    const vid = videoRef.current;
    if (!vid || pinnedPlay) return;
    if (!vid.paused) {
      vid.pause();
      setPlaying(false);
    }
  };

  const togglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      setPinnedPlay(true);
      void vid.play().then(() => setPlaying(true)).catch(() => {});
    } else {
      setPinnedPlay(false);
      vid.pause();
      setPlaying(false);
    }
  };

  return (
    <article className={s.mediaCard} data-aspect-card={preset.id}>
      <div
        className={s.mediaFrameStage}
        data-portrait={isPortrait ? 'true' : undefined}
        data-contain={fit === 'contain' ? 'true' : undefined}
        data-hover-autoplay={isVideo ? 'true' : undefined}
        onMouseEnter={isVideo ? startHoverPlay : undefined}
        onMouseLeave={isVideo ? stopHoverPlay : undefined}
        onFocus={isVideo ? startHoverPlay : undefined}
        onBlur={isVideo ? stopHoverPlay : undefined}
        style={{
          aspectRatio: preset.cssAspect,
          backgroundColor: fit === 'contain' ? (theme === 'light' ? '#F6F6F7' : '#101013') : 'var(--ds-bg-canvas)',
        }}
      >
        {effectiveLatent ? (
          <GenerativeLoader
            thumbnailSrc={preset.poster}
            aspectRatio={preset.cssAspect}
            activeStage={1}
            etaLabel="14s"
          />
        ) : effectiveLoading ? (
          <div className={s.mediaSkeletonBox} role="status" aria-label="Loading media">
            <div style={{ width: '56%', height: 12, borderRadius: 999, background: 'rgba(128,128,128,0.24)' }} />
            <div style={{ width: '36%', height: 10, borderRadius: 999, background: 'rgba(128,128,128,0.16)' }} />
          </div>
        ) : effectiveError ? (
          <div className={s.mediaErrorBox} role="alert">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="3" />
              <path d="M3 16l5-5 4 4 3-3 6 6" />
              <line x1="2" y1="2" x2="22" y2="22" />
            </svg>
            <div style={{ fontSize: 12.5, fontWeight: 600 }}>
              {ko ? '미디어를 불러오지 못했습니다' : 'Media failed to load'}
            </div>
            <Button size="sm" variant="secondary" onClick={() => setLocalError(null)}>
              {ko ? '다시 시도' : 'Retry'}
            </Button>
          </div>
        ) : isVideo ? (
          <video
            ref={videoRef}
            key={resolvedSrc}
            src={resolvedSrc}
            poster={sourceMode === 'custom' ? undefined : preset.poster}
            muted
            loop
            playsInline
            preload="metadata"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(event) => {
              const v = event.currentTarget;
              if (v.duration > 0) {
                setProgressPct(Math.min(100, (v.currentTime / v.duration) * 100));
              }
            }}
            onLoadedData={() => setLoadedSrc(resolvedSrc)}
            onError={() => setLocalError(resolvedSrc)}
            className={s.mediaElement}
            style={{
              objectFit: fit,
              objectPosition: focal,
              opacity: loadedSrc === resolvedSrc || sourceMode !== 'custom' ? 1 : 0.92,
            }}
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={resolvedSrc}
            src={resolvedSrc}
            alt={`${preset.label} specimen`}
            onLoad={() => setLoadedSrc(resolvedSrc)}
            onError={() => setLocalError(resolvedSrc)}
            className={s.mediaElement}
            style={{
              objectFit: fit,
              objectPosition: focal,
            }}
          />
        )}

        {/* Minimal Overlay: No debug top badges over imagery — bottom 4-Stop Scrim + Play only */}
        {!effectiveLoading && !effectiveError && !effectiveLatent && showOverlays && (
          <>
            {scrim && <div className={s.mediaScrim} aria-hidden="true" />}
            <div className={s.mediaOverlayBottom}>
              <div className={s.mediaOverlayText}>
                <p className={s.mediaOverlayTitle}>
                  {ko ? '서울 런웨이 에디토리얼' : 'Seoul Runway Editorial'}
                </p>
                <p className={s.mediaOverlayDesc}>
                  {ko ? preset.useCaseKo : preset.useCase}
                </p>
              </div>
              {isVideo && (
                <button
                  type="button"
                  data-playing={playing || hovered ? 'true' : undefined}
                  className={s.mediaPlayBtn}
                  onClick={togglePlay}
                  aria-label={playing ? (ko ? '일시정지' : 'Pause') : (ko ? '재생' : 'Play')}
                >
                  {playing ? (
                    <svg width="14" height="14" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                      <rect x="2" y="1.5" width="3" height="9" rx="0.5" />
                      <rect x="7" y="1.5" width="3" height="9" rx="0.5" />
                    </svg>
                  ) : (
                    <svg width="14" height="14" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true" style={{ marginLeft: 2 }}>
                      <path d="M3 1.6v8.8a.5.5 0 0 0 .76.43l7.04-4.4a.5.5 0 0 0 0-.86L3.76 1.17A.5.5 0 0 0 3 1.6Z" />
                    </svg>
                  )}
                </button>
              )}
            </div>
          </>
        )}

        {/* 2px Bottom Hairline Video Progress Bar */}
        {isVideo && !effectiveLoading && !effectiveError && !effectiveLatent && (
          <div className={s.mediaProgressTrack} aria-hidden="true">
            <div
              className={s.mediaProgressBar}
              data-video-progress-bar={preset.id}
              style={{ width: `${playing ? Math.max(progressPct, 6) : progressPct}%` }}
            />
          </div>
        )}
      </div>

      {/* Chromeless Metadata Line cleanly below frame */}
      <div className={s.mediaMetaRow}>
        <div>
          <strong style={{ fontSize: 13.5, color: 'var(--ds-text-primary)', fontVariantNumeric: 'tabular-nums' }}>
            {ko ? preset.labelKo : preset.label}
          </strong>
          <div style={{ fontSize: 11.5, color: 'var(--ds-text-muted)', fontVariantNumeric: 'tabular-nums' }}>
            {preset.dimensionsLabel}
          </div>
        </div>
        <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--ds-text-muted)', fontVariantNumeric: 'tabular-nums' }}>
          {isVideo ? (playing || hovered ? 'AUTOPLAY' : 'VIDEO') : 'IMAGE'} · {fit}
          {scrim ? ' · scrim' : ''}
        </span>
      </div>
    </article>
  );
}

export function MediaLabSection({ theme, locale }: MediaLabSectionProps) {
  const ko = locale === 'ko';
  const [sourceMode, setSourceMode] = useState<SourceMode>('mix');
  const [presetVariant, setPresetVariant] = useState<'A' | 'B'>('A');
  const [fit, setFit] = useState<FitMode>('cover');
  const [focal, setFocal] = useState<FocalMode>('50% 15%');
  const [scrim, setScrim] = useState(true);
  const [showOverlays, setShowOverlays] = useState(true);
  const [stateMode, setStateMode] = useState<MediaStateMode>('live');
  const [draftUrl, setDraftUrl] = useState('');
  const [appliedUrl, setAppliedUrl] = useState('');
  const [customKind, setCustomKind] = useState<'image' | 'video'>('image');
  const [compareId, setCompareId] = useState<'relight-16x9' | 'skin-4x5'>('relight-16x9');

  const widePresets = MEDIA_LAB_PRESETS.filter((p) => ['21:9', '16:9', '4:3', '1:1'].includes(p.id));
  const portraitPresets = MEDIA_LAB_PRESETS.filter((p) => ['4:5', '9:16'].includes(p.id));
  const activeCompare = COMPARE_LAB_PRESETS.find((c) => c.id === compareId) ?? COMPARE_LAB_PRESETS[0]!;
  const compareContract = COMPONENT_USAGE_CONTRACTS.find((c) => c.id === 'compare-slider')!;

  const applyCustomUrl = () => {
    const trimmed = draftUrl.trim();
    if (!trimmed) return;
    setAppliedUrl(trimmed);
    if (/\.(mp4|webm|mov)(?:\?|$)/i.test(trimmed)) {
      setCustomKind('video');
    }
    setSourceMode('custom');
    setStateMode('live');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ds-section-gap, 44px)' }} data-ds-media-lab>
      <section className={s.secBlock} aria-labelledby={`ds-media-lab-${theme}`}>
        <header className={s.secHeader}>
          <div>
            <h2 id={`ds-media-lab-${theme}`} className={s.secTitle}>
              {ko ? '크롬리스 미디어 · 비율 검수 랩' : 'Chromeless Media & Aspect Ratio Lab'}
            </h2>
            <p className={s.secSub}>
              {ko
                ? '외곽 테두리를 없앤 20px 프레임 위에서 4-Stop 이징 스크림, 비디오 호버 2px 재생 바, Latent Blur 생성 대기를 검수합니다.'
                : 'Chromeless 20px frames with 4-stop eased scrim, hover autoplay + 2px progress hairline, and Latent Blur generation wait.'}
            </p>
          </div>
          <Badge variant="neutral">6 Aspect Ratios</Badge>
        </header>

        {/* Interactive Lab Controls (Strict Monochrome — Zero Pink Chrome) */}
        <div className={s.mediaToolbar}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
            <Tabs
              ariaLabel={ko ? '미디어 소스 선택' : 'Media source'}
              variant="segmented"
              value={sourceMode}
              onValueChange={(id) => setSourceMode(id as SourceMode)}
              items={[
                { id: 'mix', label: ko ? '믹스 (이미지+비디오)' : 'Mixed Assets' },
                { id: 'image', label: ko ? '이미지 전체' : 'Images Only' },
                { id: 'video', label: ko ? '비디오 전체' : 'Videos Only' },
                { id: 'custom', label: ko ? '외부 URL' : 'Custom URL' },
              ]}
            />

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <Button
                size="sm"
                variant={presetVariant === 'A' ? 'secondary' : 'ghost'}
                onClick={() => setPresetVariant((v) => (v === 'A' ? 'B' : 'A'))}
              >
                {ko ? `샘플 전환: 세트 ${presetVariant}` : `Sample Set ${presetVariant}`}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                data-media-fit-toggle={fit}
                onClick={() => setFit((f) => (f === 'cover' ? 'contain' : 'cover'))}
              >
                {fit === 'cover' ? 'object-cover' : 'object-contain'}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setFocal((p) => (p === '50% 15%' ? '50% 50%' : '50% 15%'))}
              >
                {focal === '50% 15%' ? (ko ? '초점 50% 15% (인물)' : 'Focus 50% 15%') : (ko ? '초점 50% 50% (중앙)' : 'Focus Center')}
              </Button>
              <Button
                size="sm"
                variant={scrim ? 'primary' : 'secondary'}
                onClick={() => setScrim((v) => !v)}
              >
                {scrim ? '4-Stop Scrim ON' : 'Scrim OFF'}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setShowOverlays((v) => !v)}
              >
                {showOverlays ? (ko ? '오버레이 숨기기' : 'Hide Overlays') : (ko ? '오버레이 보기' : 'Show Overlays')}
              </Button>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end', justifyContent: 'space-between' }}>
            <div style={{ flex: '1 1 320px', maxWidth: 560 }}>
              <Input
                label={ko ? '고대비 이미지 / 비디오 URL 직접 테스트' : 'Test Custom Image / Video URL'}
                placeholder="https://... or /reel/brands/studio-editorial-blue-1080p.jpg"
                value={draftUrl}
                onChange={(e) => setDraftUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') applyCustomUrl();
                }}
              />
            </div>
            <div className={s.mediaUrlRow}>
              <Tabs
                ariaLabel="Custom media kind"
                variant="segmented"
                value={customKind}
                onValueChange={(id) => setCustomKind(id as 'image' | 'video')}
                items={[
                  { id: 'image', label: 'Image' },
                  { id: 'video', label: 'Video' },
                ]}
              />
              <Button size="sm" variant="primary" onClick={applyCustomUrl} disabled={!draftUrl.trim()}>
                {ko ? 'URL 적용' : 'Apply URL'}
              </Button>
              {sourceMode === 'custom' && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setDraftUrl('');
                    setAppliedUrl('');
                    setSourceMode('mix');
                  }}
                >
                  {ko ? '초기화' : 'Reset'}
                </Button>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', paddingTop: 6, borderTop: '1px solid var(--ds-border-subtle)' }}>
            <span className={s.stateTag}>{ko ? '렌더 상태 시뮬레이션:' : 'State simulation:'}</span>
            <Tabs
              ariaLabel="Media loading state mode"
              variant="segmented"
              value={stateMode}
              onValueChange={(id) => setStateMode(id as MediaStateMode)}
              items={[
                { id: 'live', label: ko ? '정상 미디어' : 'Live Media' },
                { id: 'latent', label: ko ? 'AI 생성 대기 (Latent)' : 'AI Wait (Latent)' },
                { id: 'skeleton', label: ko ? '일반 로딩 (Skeleton)' : 'Skeleton' },
                { id: 'error', label: ko ? '오류 (Fallback)' : 'Error (Fallback)' },
              ]}
            />
          </div>
        </div>

        {/* Wide & Square Ratios: 21:9, 16:9, 4:3, 1:1 */}
        <div className={s.mediaGridWide}>
          {widePresets.map((preset) => (
            <AspectTileCard
              key={preset.id}
              preset={preset}
              theme={theme}
              locale={locale}
              sourceMode={sourceMode}
              presetVariant={presetVariant}
              fit={fit}
              focal={focal}
              scrim={scrim}
              showOverlays={showOverlays}
              stateMode={stateMode}
              customUrl={appliedUrl}
              customKind={customKind}
            />
          ))}
        </div>

        {/* Portrait Ratios: 4:5, 9:16 */}
        <div className={s.mediaGridPortrait}>
          {portraitPresets.map((preset) => (
            <AspectTileCard
              key={preset.id}
              preset={preset}
              theme={theme}
              locale={locale}
              sourceMode={sourceMode}
              presetVariant={presetVariant}
              fit={fit}
              focal={focal}
              scrim={scrim}
              showOverlays={showOverlays}
              stateMode={stateMode}
              customUrl={appliedUrl}
              customKind={customKind}
            />
          ))}
        </div>
      </section>

      {/* BEFORE / AFTER INTERACTIVE COMPARISON (MediaCompareSlider) */}
      <section className={s.secBlock} aria-labelledby={`ds-media-compare-${theme}`}>
        <header className={s.secHeader}>
          <div>
            <h3 id={`ds-media-compare-${theme}`} className={s.secTitleSm}>
              {ko ? 'Before / After 드래그 비교 뷰' : 'Interactive Before / After Comparison'}
            </h3>
            <p className={s.secSub}>
              {ko
                ? '중앙 핸들을 좌우로 드래그하거나 방향키(← / →)로 원본(Before)과 AI 결과(After)를 1:1 대조합니다.'
                : 'Drag the handle or press ArrowLeft/ArrowRight to wipe between source and generated result.'}
            </p>
          </div>
          <Tabs
            ariaLabel={ko ? '비교 샘플 전환' : 'Comparison preset'}
            variant="segmented"
            value={compareId}
            onValueChange={(v) => setCompareId(v as 'relight-16x9' | 'skin-4x5')}
            items={[
              { id: 'relight-16x9', label: '16:9 Relight' },
              { id: 'skin-4x5', label: '4:5 Skin Lock' },
            ]}
          />
        </header>

        <div className={s.contractSplit}>
          <div style={{ maxWidth: activeCompare.id === 'skin-4x5' ? 420 : '100%' }}>
            <MediaCompareSlider
              beforeSrc={activeCompare.beforeSrc}
              afterSrc={activeCompare.afterSrc}
              beforeLabel={activeCompare.beforeLabel}
              afterLabel={activeCompare.afterLabel}
              aspectRatio={activeCompare.aspectRatio}
            />
          </div>

          <aside className={s.contractBox} aria-label="MediaCompareSlider Usage Contract">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 13.5, color: 'var(--ds-text-primary)' }}>
                Usage Contract · {compareContract.name}
              </strong>
              <Badge variant="neutral" size="sm">{compareContract.source}</Badge>
            </div>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ds-text-secondary)' }}>
              {ko ? compareContract.summaryKo : compareContract.summary}
            </p>
            <ul className={s.contractList}>
              {(ko ? compareContract.doRulesKo : compareContract.doRules).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <div style={{ fontSize: 11.5, color: 'var(--ds-text-muted)', paddingTop: 6, borderTop: '1px solid var(--ds-border-subtle)' }}>
              A11y: {compareContract.a11y}
            </div>
          </aside>
        </div>
      </section>

      {/* Skeleton, Latent Blur & Error Fallback Reference Strip */}
      <section className={s.secBlock} aria-labelledby={`ds-media-states-${theme}`}>
        <header className={s.secHeader}>
          <div>
            <h3 id={`ds-media-states-${theme}`} className={s.secTitleSm}>
              {ko ? '생성 대기 · 오류 폴백 표준 비교' : 'Generative Wait & Error Fallback Specimens'}
            </h3>
            <p className={s.secSub}>
              {ko
                ? 'AI 생성 중에는 GenerativeLoader(Latent Blur + 스캔)를, 네트워크 로딩 시엔 CLS 0 스켈레톤을, 자산 오류 시엔 구조화된 폴백을 노출합니다.'
                : 'GenerativeLoader during synthesis, zero-CLS shimmer on network fetch, and TypographicPoster / Retry fallback on error.'}
            </p>
          </div>
        </header>
        <div className={s.grid3}>
          <div className={s.mediaCard}>
            <div className={s.mediaFrameStage} style={{ aspectRatio: '4 / 5' }}>
              <GenerativeLoader
                thumbnailSrc="/reel/brands/slot-1-subject-editorial.jpg"
                aspectRatio="4 / 5"
                activeStage={1}
                etaLabel="약 14초"
              />
            </div>
            <span className={s.stateTag}>1. GenerativeLoader (Latent Blur)</span>
          </div>

          <div className={s.mediaCard}>
            <div className={s.mediaFrameStage} style={{ aspectRatio: '4 / 5' }}>
              <div className={s.mediaErrorBox}>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="16" rx="3" />
                  <path d="M3 16l5-5 4 4 3-3 6 6" />
                  <line x1="2" y1="2" x2="22" y2="22" />
                </svg>
                <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                  {ko ? '영상/이미지를 불러올 수 없음' : 'Asset unavailable'}
                </span>
                <Button size="sm" variant="secondary">{ko ? '다시 시도' : 'Retry'}</Button>
              </div>
            </div>
            <span className={s.stateTag}>2. Error Fallback (Retry Mat)</span>
          </div>

          <div className={s.mediaCard}>
            <div className={s.mediaFrameStage} style={{ aspectRatio: '4 / 5' }}>
              <TypographicPoster
                title="Editorial Pink Studio"
                slug="editorial-pink-studio"
                kicker="4:5 · FALLBACK"
                ratio="4 / 5"
              />
            </div>
            <span className={s.stateTag}>3. TypographicPoster Fallback</span>
          </div>
        </div>
      </section>
    </div>
  );
}
