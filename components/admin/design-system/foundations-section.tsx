'use client';

import { useState } from 'react';
import {
  CONTRAST_MATRIX_DARK,
  CONTRAST_MATRIX_LIGHT,
  PRIMITIVE_COLOR_SWATCHES,
  SEMANTIC_TOKENS_DARK,
  SEMANTIC_TOKENS_LIGHT,
  TOKENS,
  wcagAssess,
  type DesignTheme,
} from '@/lib/design/tokens';
import { Badge, Button, Card } from '@/components/ui';
import s from './board.module.css';

interface FoundationsSectionProps {
  theme: DesignTheme;
  locale: 'ko' | 'en';
  onCopyToken: (text: string) => void;
}

export function FoundationsSection({ theme, locale, onCopyToken }: FoundationsSectionProps) {
  const ko = locale === 'ko';
  const [motionPlaying, setMotionPlaying] = useState(false);
  const [activeCurve, setActiveCurve] = useState<'all' | 'fast' | 'base' | 'slow'>('all');
  const [simulateReducedMotion, setSimulateReducedMotion] = useState(false);

  const semanticList = theme === 'light' ? SEMANTIC_TOKENS_LIGHT : SEMANTIC_TOKENS_DARK;
  const neutralSemanticList = semanticList.filter((tok) => !tok.role.startsWith('accent.'));
  const accentSemanticList = semanticList.filter((tok) => tok.role.startsWith('accent.'));
  const contrastMatrix = theme === 'light' ? CONTRAST_MATRIX_LIGHT : CONTRAST_MATRIX_DARK;
  const backdropBase = theme === 'light' ? '#FFFFFF' : '#08080A';

  const triggerMotion = (tier: 'all' | 'fast' | 'base' | 'slow') => {
    setActiveCurve(tier);
    setMotionPlaying((prev) => !prev);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ds-section-gap, 40px)' }}>
      {/* 1. COLOR TOKENS & WCAG MATRIX */}
      <section className={s.secBlock} aria-labelledby={`ds-color-${theme}`}>
        <header className={s.secHeader}>
          <div>
            <h2 id={`ds-color-${theme}`} className={s.secTitle}>
              {ko ? '컬러 토큰 · OKLCH · WCAG 대비 검증' : 'Color Tokens · OKLCH · Contrast QA'}
            </h2>
            <p className={s.secSub}>
              {ko
                ? '스와치를 클릭하면 토큰명 · HEX · OKLCH가 복사됩니다. 95% 무채색 + 5% 이하 Magnific Pink(#FF58AE).'
                : 'Click any swatch to copy token name, HEX, and OKLCH. 95% monochrome + <=5% Magnific Pink (#FF58AE).'}
            </p>
          </div>
          <Badge variant="neutral">{theme === 'light' ? 'semantic.light' : 'semantic.dark'}</Badge>
        </header>

        {/* Semantic Surface Swatches (Monochrome Foundations first so fold preserves <=5% pink budget) */}
        <div>
          <p className={s.stateTag} style={{ marginBottom: 8 }}>
            {ko ? `Monochrome Surfaces & Ink (${theme === 'light' ? '화이트 표면' : '다크 표면'})` : `Monochrome Surfaces & Ink (${theme})`}
          </p>
          <div className={s.gridAuto}>
            {neutralSemanticList.map((tok) => (
              <button
                key={tok.role}
                type="button"
                className={s.swatchCard}
                onClick={() =>
                  onCopyToken(`${tok.tokenPath} | ${tok.value}${tok.oklch ? ` | ${tok.oklch}` : ''}`)
                }
              >
                <div className={s.swatchChip}>
                  <span className={s.swatchFill} style={{ background: tok.value }} />
                </div>
                <div className={s.swatchBody}>
                  <span className={s.swatchName}>{tok.role}</span>
                  <span className={s.swatchMeta}>{tok.value}</span>
                  {tok.oklch && <span className={s.swatchOklch}>{tok.oklch}</span>}
                </div>
              </button>
            ))}
          </div>

          <p className="mb-2 mt-4 text-[11px] font-semibold tracking-[0.02em] text-[var(--ds-text-muted)]">
            {ko ? '5% 매직 포인트 토큰 (생성 CTA · 활성 얼굴 링 전용)' : '5% Magic Accent Strip (Magic CTA & Face-Anchor Only)'}
          </p>
          <div className="grid gap-2 sm:grid-cols-3">
            {accentSemanticList.map((tok) => (
              <button
                key={tok.role}
                type="button"
                onClick={() =>
                  onCopyToken(`${tok.tokenPath} | ${tok.value}${tok.oklch ? ` | ${tok.oklch}` : ''}`)
                }
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '8px 10px',
                  borderRadius: 10,
                  border: '1px solid var(--ds-border-subtle)',
                  background: 'var(--ds-bg-surface)',
                  textAlign: 'left',
                  cursor: 'pointer',
                }}
              >
                <span
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: 999,
                    background: tok.value,
                    flexShrink: 0,
                  }}
                />
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ds-text-primary)' }}>{tok.role}</span>
                <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--ds-text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                  {tok.value}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Primitive Scale Swatches */}
        <div>
          <p className={s.stateTag} style={{ marginBottom: 8 }}>
            {ko ? 'Primitive Palette (Neutral · Magnific Pink · Status)' : 'Primitive Palette (Neutral · Magnific Pink · Status)'}
          </p>
          <div className={s.gridAuto}>
            {PRIMITIVE_COLOR_SWATCHES.map((swatch) => (
              <button
                key={swatch.name}
                type="button"
                className={s.swatchCard}
                onClick={() => onCopyToken(`${swatch.tokenPath} | ${swatch.hex} | ${swatch.oklch}`)}
                title={swatch.description}
              >
                <div className={s.swatchChip}>
                  <span className={s.swatchFill} style={{ background: swatch.hex }} />
                </div>
                <div className={s.swatchBody}>
                  <span className={s.swatchName}>{swatch.name}</span>
                  <span className={s.swatchMeta}>{swatch.hex}</span>
                  <span className={s.swatchOklch}>{swatch.oklch}</span>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Automated WCAG Contrast Ratio Matrix */}
        <div>
          <p className={s.stateTag} style={{ marginBottom: 8 }}>
            {ko ? '자동 대비율(WCAG 2.1) Pass / Fail 검증 매트릭스' : 'Automated WCAG 2.1 Contrast Ratio Matrix'}
          </p>
          <div className={s.contrastGrid}>
            {contrastMatrix.map((pair) => {
              const res = wcagAssess(pair.fg, pair.bg, backdropBase);
              const badgeVariant = res.passesAA ? 'success' : 'danger';
              return (
                <div key={pair.id} className={s.contrastRow}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <span
                      className={s.contrastSample}
                      style={{ backgroundColor: pair.bg, color: pair.fg }}
                    >
                      Aa 가
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: 'var(--ds-text-primary)' }}>
                        {ko ? pair.labelKo : pair.label}
                      </p>
                      <p style={{ margin: '2px 0 0', fontSize: 11.5, color: 'var(--ds-text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                        {pair.fgLabel} on {pair.bgLabel}
                      </p>
                      {(pair.note || pair.noteKo) && (
                        <p style={{ margin: '2px 0 0', fontSize: 11, color: res.passesAA ? 'var(--ds-status-success)' : 'var(--ds-status-danger)' }}>
                          {ko ? pair.noteKo : pair.note}
                        </p>
                      )}
                    </div>
                  </div>
                  <Badge variant={badgeVariant} size="sm">
                    {res.ratio.toFixed(2)}:1 · {res.passesAA ? `PASS (${res.grade})` : 'FAIL'}
                  </Badge>
                </div>
              );
            })}
          </div>
        </div>

        {/* Dark Elevation Luminance Steps & 5% Pink Budget Gauge */}
        <div className={s.grid2}>
          <Card variant="surface">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 14 }}>
                {ko ? '다크모드 표면 명도 단차 (OKLCH Step · v2.1)' : 'Dark Surface Luminance Hierarchy'}
              </strong>
              <Badge variant="neutral" size="sm">08080A → 101013 → 17171C</Badge>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
              {[
                { name: 'Canvas', hex: '#08080A', l: 'L 13.5%' },
                { name: 'Surface', hex: '#101013', l: 'L 17.4%' },
                { name: 'Elevated', hex: '#17171C', l: 'L 20.7%' },
              ].map((step) => (
                <div
                  key={step.name}
                  style={{
                    background: step.hex,
                    color: '#EFEFF1',
                    padding: '12px 10px',
                    borderRadius: 10,
                    border: '1px solid rgba(255,255,255,0.07)',
                    boxShadow: 'inset 0 1px 0 0 rgba(255,255,255,0.07)',
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 600 }}>{step.name}</div>
                  <div style={{ fontSize: 11, opacity: 0.72, fontVariantNumeric: 'tabular-nums' }}>
                    {step.hex} · {step.l}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card variant="surface">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 14 }}>
                {ko ? '포인트 컬러 5% 예산 상한 (매직 액션 독점)' : '5% Pink Budget · Magic Action Exclusive'}
              </strong>
              <Badge variant="accent-soft" size="sm">Max 5%</Badge>
            </div>
            <div className={s.budgetTrack} role="img" aria-label="95% monochrome, <=5% Magnific Pink">
              <div style={{ width: '95%', background: theme === 'light' ? '#ECECEF' : '#24242B' }} />
              <div style={{ width: '5%', background: '#FF58AE' }} />
            </div>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ds-text-secondary)' }}>
              {ko
                ? '일반 확인·적용·저장은 모노크롬(#09090B/#EFEFF1)으로 두고, "내 얼굴로 만들기"·"AI 생성하기"·활성 얼굴 링에만 #FF58AE를 배정합니다.'
                : 'Reserve #FF58AE strictly for 1 Magic AI Creation/Checkout CTA, active Face-Anchor ring, and :focus-visible.'}
            </p>
          </Card>
        </div>
      </section>

      {/* 2. TYPOGRAPHY */}
      <section className={s.secBlock} aria-labelledby={`ds-type-${theme}`}>
        <header className={s.secHeader}>
          <div>
            <h2 id={`ds-type-${theme}`} className={s.secTitle}>
              {ko ? '타이포그래피 (Pretendard Variable 단일 패밀리)' : 'Typography (Pretendard Variable)'}
            </h2>
            <p className={s.secSub}>
              {ko
                ? '모든 제목·본문·수치에 word-break: keep-all과 tabular-nums 고정폭 숫자를 적용합니다.'
                : 'Single typeface with word-break: keep-all for Korean and tabular-nums for aligned metrics.'}
            </p>
          </div>
          <Badge variant="neutral">keep-all · tabular-nums</Badge>
        </header>

        <div style={{ display: 'grid', gap: 10 }}>
          {Object.entries(TOKENS.primitive.typography.scale).map(([key, item]) => {
            const spec = item.$value;
            return (
              <div key={key} className={s.typeSpecimen}>
                <div className={s.typeMetaRow}>
                  <strong style={{ color: 'var(--ds-text-primary)', textTransform: 'uppercase' }}>{key}</strong>
                  <span>Desktop {spec.fontSize} / Mobile {spec.fontSizeMobile}</span>
                  <span>Weight {spec.fontWeight}</span>
                  <span>LH {spec.lineHeight}</span>
                  <span>Tracking {spec.letterSpacing}</span>
                </div>
                <div
                  style={{
                    fontSize: spec.fontSize,
                    fontWeight: spec.fontWeight,
                    lineHeight: spec.lineHeight,
                    letterSpacing: spec.letterSpacing,
                    color: key === 'meta' ? 'var(--ds-text-muted)' : key === 'body' ? 'var(--ds-text-body)' : 'var(--ds-text-primary)',
                    fontVariantNumeric: key === 'meta' ? 'tabular-nums' : undefined,
                  }}
                >
                  {ko
                    ? key === 'meta'
                      ? '4:5 · 5초 · ₩1,900 · 2,000,000+ 조회수'
                      : '내 얼굴 한 장으로 트렌드 포맷의 주인공이 되세요'
                    : key === 'meta'
                      ? '4:5 · 5s · ₩1,900 · 2,000,000+ views'
                      : 'Lead every trend format with one authentic portrait'}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. LAYOUT, SPACING, RADIUS & ELEVATION */}
      <section className={s.secBlock} aria-labelledby={`ds-layout-${theme}`}>
        <header className={s.secHeader}>
          <div>
            <h2 id={`ds-layout-${theme}`} className={s.secTitle}>
              {ko ? '간격 · 동심원 라운드 · 엘리베이션' : 'Spacing · Concentric Radius · Elevation'}
            </h2>
            <p className={s.secSub}>
              {ko
                ? 'Light는 면 대비 + 데이라이트 그림자, Dark는 명도 단차 + 1px 반투명 보더 + 상단 인셋으로 계층을 나눕니다.'
                : 'Light uses surface contrast + daylight shadows; Dark uses luminance steps + 1px border + top inset.'}
            </p>
          </div>
          <Badge variant="neutral">4px Grid · Concentric</Badge>
        </header>

        <div className={s.grid2}>
          <Card variant="surface">
            <strong style={{ fontSize: 13.5 }}>{ko ? 'Spacing Scale (4px 기준)' : 'Spacing Scale (4px base)'}</strong>
            <div style={{ display: 'grid', gap: 8 }}>
              {Object.entries(TOKENS.primitive.spacing).map(([token, val]) => (
                <div key={token} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ minWidth: 112, flexShrink: 0, whiteSpace: 'nowrap', fontSize: 12, color: 'var(--ds-text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                    space.{token} ({val.$value})
                  </span>
                  <div className={s.spacingBar} style={{ width: val.$value }} />
                </div>
              ))}
            </div>
          </Card>

          <Card variant="surface">
            <strong style={{ fontSize: 13.5 }}>{ko ? 'Concentric Border Radius (6단)' : 'Concentric Border Radius'}</strong>
            <div className={s.grid3}>
              {Object.entries(TOKENS.primitive.radius).map(([key, r]) => (
                <div
                  key={key}
                  style={{
                    padding: '12px 10px',
                    borderRadius: r.$value,
                    background: 'var(--ds-bg-elevated)',
                    border: '1px solid var(--ds-border-hover)',
                    textAlign: 'center',
                  }}
                >
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>{key}</div>
                  <div style={{ fontSize: 11, color: 'var(--ds-text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                    {r.$value}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>

        {/* Elevation Comparison */}
        <div className={s.grid3}>
          <Card variant="surface">
            <span className={s.stateTag}>surface</span>
            <strong style={{ fontSize: 14 }}>{ko ? '기본 표면 카드' : 'Base Surface Card'}</strong>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ds-text-secondary)' }}>
              {theme === 'light'
                ? '#F6F6F7 surface + 1px rgba(9,9,11,0.08)'
                : '#101013 surface + 1px rgba(255,255,255,0.07) + inset top'}
            </p>
          </Card>
          <Card variant="elevated">
            <span className={s.stateTag}>elevated</span>
            <strong style={{ fontSize: 14 }}>{ko ? '상승 패널 · 모달' : 'Elevated Panel / Modal'}</strong>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ds-text-secondary)' }}>
              {theme === 'light'
                ? '#FFFFFF + multi-layered daylight shadow'
                : '#17171C + 1px border + specular top highlight'}
            </p>
          </Card>
          <div
            style={{
              padding: 'var(--ds-card-pad)',
              borderRadius: '16px',
              background: 'var(--ds-bg-glass)',
              backdropFilter: 'blur(16px) saturate(140%)',
              WebkitBackdropFilter: 'blur(16px) saturate(140%)',
              border: '1px solid var(--ds-border-subtle)',
              boxShadow: 'var(--ds-inset-top), var(--ds-elev-float)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <span className={s.stateTag}>sticky glass</span>
            <strong style={{ fontSize: 14 }}>{ko ? '내비게이션 · 플로팅 바' : 'Sticky Header / Dock'}</strong>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ds-text-secondary)' }}>
              backdrop-filter: blur(16px)
            </p>
          </div>
        </div>
      </section>

      {/* 4. INTERACTIVE MOTION LAB */}
      <section className={s.secBlock} aria-labelledby={`ds-motion-${theme}`}>
        <header className={s.secHeader}>
          <div>
            <h2 id={`ds-motion-${theme}`} className={s.secTitle}>
              {ko ? '모션 토큰 인터랙티브 랩' : 'Interactive Motion Lab'}
            </h2>
            <p className={s.secSub}>
              {ko
                ? '클릭하여 Press(120ms), Micro(160ms), Modal(280ms), Stage(520ms) 커브를 테스트하세요. transition: all 금지.'
                : 'Click to trigger Press (120ms), Micro (160ms), Modal (280ms), and Stage (520ms). Never transition: all.'}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button size="sm" variant="secondary" onClick={() => setSimulateReducedMotion((v) => !v)}>
              {ko ? `저모션 모드: ${simulateReducedMotion ? 'ON (0ms)' : 'OFF'}` : `Reduced Motion: ${simulateReducedMotion ? 'ON (0ms)' : 'OFF'}`}
            </Button>
            <Button size="sm" variant="primary" onClick={() => triggerMotion('all')}>
              {ko ? '전체 모션 실행' : 'Play All'}
            </Button>
          </div>
        </header>

        <div style={{ display: 'grid', gap: 10 }}>
          {(
            [
              {
                id: 'fast',
                title: ko ? 'Tactile Press + Micro (120ms / 160ms · --ease-editorial)' : 'Tactile Press + Micro (120ms / 160ms)',
                detail: 'cubic-bezier(0.16, 1, 0.3, 1) — scale(0.985) detent, CTA & chip luminance',
                dur: '160ms',
                curve: 'cubic-bezier(0.16, 1, 0.3, 1)',
              },
              {
                id: 'base',
                title: ko ? 'Modal / Drawer Open (280ms · --ease-symmetric)' : 'Modal / Drawer Open (280ms · --ease-symmetric)',
                detail: 'cubic-bezier(0.65, 0, 0.35, 1) — Drawer, sheet, media 1.018× hover zoom',
                dur: '280ms',
                curve: 'cubic-bezier(0.65, 0, 0.35, 1)',
              },
              {
                id: 'slow',
                title: ko ? 'Page / Stage Transition (520ms · --ease-editorial)' : 'Page / Stage Transition (520ms · --ease-editorial)',
                detail: 'cubic-bezier(0.16, 1, 0.3, 1) — Scroll reveal, max 60ms stagger',
                dur: '520ms',
                curve: 'cubic-bezier(0.16, 1, 0.3, 1)',
              },
            ] as const
          ).map((item) => {
            const active = motionPlaying && (activeCurve === 'all' || activeCurve === item.id);
            const effDur = simulateReducedMotion ? '0ms' : item.dur;
            return (
              <div key={item.id} className={s.motionStage}>
                <div style={{ minWidth: 0, flex: '1 1 190px' }}>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ds-text-primary)' }}>{item.title}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--ds-text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                    {item.detail} ({effDur})
                  </div>
                </div>
                <div className={s.motionTrack}>
                  <div
                    className={s.motionPuck}
                    data-active={active ? 'true' : 'false'}
                    style={{ transition: `transform ${effDur} ${item.curve}` }}
                  />
                </div>
                <Button size="sm" variant="secondary" onClick={() => triggerMotion(item.id)}>
                  {ko ? '실행' : 'Trigger'}
                </Button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
