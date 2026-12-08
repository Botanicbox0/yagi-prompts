'use client';

import { NEGATIVE_CONSTRAINTS, TOKENS, type DesignTheme } from '@/lib/design/tokens';
import { Badge, Card } from '@/components/ui';
import s from './board.module.css';

interface GovernanceSectionProps {
  theme: DesignTheme;
  locale: 'ko' | 'en';
}

export function GovernanceSection({ theme, locale }: GovernanceSectionProps) {
  const ko = locale === 'ko';
  const surfaces = TOKENS.$extensions.twings.surfaces;
  const deprecated = TOKENS.$extensions.twings.deprecatedAudit;
  const evolution = TOKENS.$extensions.twings.evolutionV21;
  const densityCompact = TOKENS.semantic.density.compact;
  const densityDefault = TOKENS.semantic.density.default;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ds-section-gap, 44px)' }}>
      {/* 1. 3-SURFACE OFFICIAL MAPPING */}
      <section className={s.secBlock} aria-labelledby={`ds-surfaces-${theme}`}>
        <header className={s.secHeader}>
          <div>
            <h2 id={`ds-surfaces-${theme}`} className={s.secTitle}>
              {ko ? '3-Surface 공식 테마 & 밀도 매핑 (AGENTS.md 고정)' : 'Official 3-Surface Theme & Density Mapping'}
            </h2>
            <p className={s.secSub}>
              {ko
                ? '앞으로 twings.app · brand.twings.app · admin.twings.app의 모든 신규 UI 작업은 docs/design/DESIGN_SYSTEM.md와 components/ui/*를 따릅니다.'
                : 'All new UI work across all 3 surfaces MUST follow docs/design/DESIGN_SYSTEM.md and components/ui/*.'}
            </p>
          </div>
          <Badge variant="neutral">v2.1 Mandate</Badge>
        </header>

        <div className={s.surfaceGrid}>
          <Card variant="surface">
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <strong style={{ fontSize: 15 }}>{ko ? '고객용 TWINGS' : 'Consumer TWINGS'}</strong>
              <Badge variant="neutral" size="sm">White · Default</Badge>
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--ds-text-muted)', fontVariantNumeric: 'tabular-nums' }}>
              {surfaces.consumer.host}
            </div>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--ds-text-body)' }}>
              {ko ? '순백(#FFFFFF) + 보조면(#F6F6F7). 크롬리스 미디어가 색을 담당하고, 매직 생성 버튼만 #FF58AE를 씁니다.' : surfaces.consumer.description}
            </p>
          </Card>

          <Card variant="surface">
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <strong style={{ fontSize: 15 }}>{ko ? '브랜드 TWINGS' : 'Brand TWINGS'}</strong>
              <Badge variant="neutral" size="sm">Dark · Default</Badge>
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--ds-text-muted)', fontVariantNumeric: 'tabular-nums' }}>
              {surfaces.brand.host} · {surfaces.brand.routeAlias}
            </div>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--ds-text-body)' }}>
              {ko ? '옵시디언 오프블랙(#08080A → #101013 → #17171C) 다크 표면 위 4-Stop 스크림 모션 에셋 중심 배치.' : surfaces.brand.description}
            </p>
          </Card>

          <Card variant="surface">
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <strong style={{ fontSize: 15 }}>{ko ? '관리자용 ADMIN TWINGS' : 'Admin TWINGS'}</strong>
              <Badge variant="accent-soft" size="sm">White · Compact</Badge>
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--ds-text-muted)', fontVariantNumeric: 'tabular-nums' }}>
              {surfaces.admin.host}
            </div>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--ds-text-body)' }}>
              {ko
                ? `semantic.light 컬러 + compact 밀도(버튼 ${densityCompact.controlHeightMd} vs 기본 ${densityDefault.controlHeightMd}, 테이블 행 ${densityCompact.tableRowHeight}).`
                : surfaces.admin.description}
            </p>
          </Card>
        </div>
      </section>

      {/* 2. V2.0 -> V2.1 FLEXIBLE EVOLUTION LOG */}
      <section className={s.secBlock} aria-labelledby={`ds-evo-${theme}`}>
        <header className={s.secHeader}>
          <div>
            <h2 id={`ds-evo-${theme}`} className={s.secTitle}>
              {ko ? 'v2.0 → v2.1 감도 진화 변경 로그 (tokens.json 동기화)' : 'v2.0 → v2.1 Editorial Evolution Log'}
            </h2>
            <p className={s.secSub}>
              {ko
                ? 'Magnific Pink(#FF58AE)와 3-Surface·WCAG AA 불변 기준은 유지하고, 뉴트럴 계층·타이포·라운드·물리감·핑크 독점성을 고도화했습니다.'
                : 'Upgraded neutrals, OLED dark depth, radii, typography, tactile press physics, and Magic-only pink split.'}
            </p>
          </div>
          <Badge variant="neutral">7 Upgrades</Badge>
        </header>

        <div style={{ display: 'grid', gap: 8 }}>
          {evolution.map((item) => (
            <div key={item.token} className={s.contrastRow}>
              <div style={{ display: 'grid', gap: 2, minWidth: 0 }}>
                <strong style={{ fontSize: 13, color: 'var(--ds-text-primary)', fontVariantNumeric: 'tabular-nums' }}>
                  {item.token}
                </strong>
                <span style={{ fontSize: 12, color: 'var(--ds-text-secondary)' }}>
                  {item.from} → <strong style={{ color: 'var(--ds-text-primary)' }}>{item.to}</strong>
                </span>
              </div>
              <span style={{ fontSize: 11.5, color: 'var(--ds-text-muted)' }}>
                {item.why}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* 3. NEGATIVE CONSTRAINTS (ANTI-SLOP) */}
      <section className={s.secBlock} aria-labelledby={`ds-antislop-${theme}`}>
        <header className={s.secHeader}>
          <div>
            <h2 id={`ds-antislop-${theme}`} className={s.secTitle}>
              {ko ? 'Negative Constraints (Anti-Slop 금지 규칙)' : 'Negative Constraints (Anti-Slop Rules)'}
            </h2>
            <p className={s.secSub}>
              {ko
                ? 'AI 코딩 에이전트 및 디자이너 리뷰 시 아래 규칙 위반은 즉시 반려됩니다.'
                : 'Violations of any rule below must be rejected in design & code review.'}
            </p>
          </div>
          <Badge variant="danger">Zero Tolerance</Badge>
        </header>

        <div className={s.grid2}>
          {NEGATIVE_CONSTRAINTS.map((item) => (
            <Card key={item.id} variant="surface">
              <strong style={{ fontSize: 13.5, color: 'var(--ds-text-primary)' }}>
                {ko ? item.ruleKo : item.rule}
              </strong>
              <div style={{ display: 'grid', gap: 6, fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>
                <div style={{ padding: '6px 10px', borderRadius: 8, background: 'var(--ds-status-danger-soft)', color: 'var(--ds-status-danger)' }}>
                  ✕ {item.bad}
                </div>
                <div style={{ padding: '6px 10px', borderRadius: 8, background: 'var(--ds-status-success-soft)', color: 'var(--ds-status-success)' }}>
                  ✓ {item.good}
                </div>
              </div>
            </Card>
          ))}
        </div>
      </section>

      {/* 4. STEP 1 LEGACY DRIFT AUDIT */}
      <section className={s.secBlock} aria-labelledby={`ds-audit-${theme}`}>
        <header className={s.secHeader}>
          <div>
            <h2 id={`ds-audit-${theme}`} className={s.secTitle}>
              {ko ? 'Step 1 기존 코드베이스 레거시 토큰 감사 기록' : 'Step 1 Legacy Drift Audit Log'}
            </h2>
            <p className={s.secSub}>
              {ko
                ? '기존 고객 페이지 스타일은 변경하지 않고 보존하며, 신규 UI에서는 아래 레거시 토큰 대신 v2.1 정본만 사용합니다.'
                : 'Existing production files remain untouched; new UI must adopt v2.1 replacements below.'}
            </p>
          </div>
        </header>

        <div style={{ display: 'grid', gap: 8 }}>
          {deprecated.map((row) => (
            <div key={row.token} className={s.contrastRow}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', alignItems: 'center' }}>
                <strong style={{ fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>{row.token}</strong>
                <Badge variant="neutral" size="sm">{row.generation}</Badge>
                <span style={{ fontSize: 12, color: 'var(--ds-text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                  {row.occurrences} hits
                </span>
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--ds-text-secondary)' }}>
                → {row.replacement}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
