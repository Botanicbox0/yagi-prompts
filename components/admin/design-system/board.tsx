'use client';

import { useEffect, useRef, useState } from 'react';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import {
  getThemeCssVars,
  VIEWPORT_PRESETS,
  type DesignDensity,
  type DesignTheme,
  type ViewportPreset,
} from '@/lib/design/tokens';
import { dsTokenStyles } from '@/components/ui';
import type { PromptLabels } from '@/components/prompts/labels';
import { FoundationsSection } from './foundations-section';
import { ComponentsSection } from './components-section';
import { MediaLabSection } from './media-lab-section';
import { GovernanceSection } from './governance-section';
import { OperateSection } from './operate-section';
import s from './board.module.css';

export type BoardThemeMode = 'light' | 'dark' | 'split';
export type BoardSectionId = 'foundations' | 'components' | 'media' | 'governance' | 'operate';

export interface DesignSystemBoardProps {
  locale: 'ko' | 'en';
  title: string;
  lede: string;
  promptLabels: PromptLabels;
  mediumTabsDict: Dictionary;
}

function PreviewPane({
  theme,
  viewport,
  density,
  activeSection,
  locale,
  isPrimaryPane,
  promptLabels,
  mediumTabsDict,
  onCopyToken,
}: {
  theme: DesignTheme;
  viewport: ViewportPreset;
  density: DesignDensity;
  activeSection: BoardSectionId;
  locale: 'ko' | 'en';
  isPrimaryPane: boolean;
  promptLabels: PromptLabels;
  mediumTabsDict: Dictionary;
  onCopyToken: (text: string) => void;
}) {
  const ko = locale === 'ko';
  const preset = VIEWPORT_PRESETS.find((v) => v.id === viewport)!;
  const surfaceLabel =
    theme === 'light'
      ? density === 'compact'
        ? ko
          ? 'ADMIN · White Compact'
          : 'ADMIN · White Compact'
        : ko
          ? '고객용 TWINGS · White UI'
          : 'Consumer · White UI'
      : ko
        ? '브랜드 TWINGS · Dark UI'
        : 'Brand · Dark UI';

  return (
    <div className={s.viewportChrome} data-ds-viewport-frame={viewport} data-ds-pane-theme={theme}>
      <div className={s.viewportBar} data-bar-theme={theme}>
        <span>{surfaceLabel}</span>
        <span className={s.viewportBarMeta}>
          {preset.label} · {density}
        </span>
      </div>

      {/* Isolated Preview Container: resets Admin CSS interference and reacts via @container ds-preview */}
      <div
        data-ds-preview-root
        data-ds-theme={theme}
        data-ds-density={density}
        data-theme={theme}
        className={`${dsTokenStyles.dsRoot} ${s.previewHost}`}
        style={getThemeCssVars(theme, density)}
      >
        <div className={s.previewInner}>
          {activeSection === 'foundations' && (
            <FoundationsSection theme={theme} locale={locale} onCopyToken={onCopyToken} />
          )}
          {activeSection === 'components' && (
            <ComponentsSection
              theme={theme}
              locale={locale}
              isPrimaryPane={isPrimaryPane}
              promptLabels={promptLabels}
              mediumTabsDict={mediumTabsDict}
            />
          )}
          {activeSection === 'media' && <MediaLabSection theme={theme} locale={locale} />}
          {activeSection === 'governance' && <GovernanceSection theme={theme} locale={locale} />}
        </div>
      </div>
    </div>
  );
}

export function DesignSystemBoard({
  locale,
  title,
  lede,
  promptLabels,
  mediumTabsDict,
}: DesignSystemBoardProps) {
  const ko = locale === 'ko';
  const [themeMode, setThemeMode] = useState<BoardThemeMode>('light');
  const [viewport, setViewport] = useState<ViewportPreset>('desktop');
  const [density, setDensity] = useState<DesignDensity>('default');
  const [activeSection, setActiveSection] = useState<BoardSectionId>('foundations');
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopyToken = (text: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedText(text);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopiedText(null), 2400);
  };

  const sections: ReadonlyArray<{ id: BoardSectionId; label: string }> = [
    { id: 'foundations', label: ko ? 'Foundations' : 'Foundations' },
    { id: 'components', label: ko ? 'Components' : 'Components' },
    { id: 'media', label: ko ? 'Media Lab' : 'Media Lab' },
    { id: 'governance', label: ko ? '3-Surface · 원칙' : '3-Surface · Rules' },
    { id: 'operate', label: ko ? 'Admin Operate' : 'Admin Operate' },
  ];

  return (
    <div className={s.board} data-ds-board>
      {/* Top Sticky Global Control Bar */}
      <section className={s.controlBar} data-ds-controls aria-label={title}>
        <div className={s.controlTop}>
          <div className={s.titleGroup}>
            <h1 className={s.boardTitle}>{title}</h1>
            <span className={s.boardVersion}>v2.2 Operate + Editorial · tokens.json · WCAG AA</span>
          </div>

          <div className={s.controlsRow}>
            {/* Theme Toggle */}
            <div className={s.segGroup} role="group" aria-label={ko ? '테마 모드' : 'Theme mode'}>
              {(
                [
                  { id: 'light', label: 'Light', titleAttr: 'Light' },
                  { id: 'dark', label: 'Dark', titleAttr: 'Dark' },
                  { id: 'split', label: 'Split', titleAttr: ko ? 'Split View (화이트·다크 비교)' : 'Split View' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  title={opt.titleAttr}
                  data-ds-theme-toggle={opt.id}
                  aria-pressed={themeMode === opt.id}
                  onClick={() => setThemeMode(opt.id)}
                  className={s.segBtn}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Viewport Toggle */}
            <div className={s.segGroup} role="group" aria-label={ko ? '뷰포트 크기' : 'Viewport size'}>
              {VIEWPORT_PRESETS.map((vp) => (
                <button
                  key={vp.id}
                  type="button"
                  title={vp.label}
                  data-ds-viewport-toggle={vp.id}
                  aria-pressed={viewport === vp.id}
                  onClick={() => setViewport(vp.id)}
                  className={s.segBtn}
                >
                  {vp.compactLabel}
                </button>
              ))}
            </div>

            {/* Density Toggle */}
            <div className={s.segGroup} role="group" aria-label={ko ? '밀도 모드' : 'Density'}>
              {(
                [
                  { id: 'default', label: ko ? '기본' : 'Default' },
                  { id: 'compact', label: ko ? 'Admin 컴팩트' : 'Compact' },
                ] as const
              ).map((d) => (
                <button
                  key={d.id}
                  type="button"
                  data-ds-density-toggle={d.id}
                  aria-pressed={density === d.id}
                  onClick={() => setDensity(d.id)}
                  className={s.segBtn}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className={s.controlNav}>
          <div className={s.sectionTabs} role="tablist" aria-label={ko ? '디자인 시스템 섹션' : 'Design system sections'}>
            {sections.map((sec) => (
              <button
                key={sec.id}
                type="button"
                role="tab"
                data-ds-section-tab={sec.id}
                aria-selected={activeSection === sec.id}
                onClick={() => setActiveSection(sec.id)}
                className={s.sectionTab}
              >
                {sec.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <p className={s.statusHint} style={{ margin: '2px 0 0' }}>{lede}</p>

      {/* Admin Operate Specimen rendered in real Admin CSS context (outside preview isolation) */}
      {activeSection === 'operate' && (
        <OperateSection locale={locale} onCopyToken={handleCopyToken} />
      )}

      {/* Isolated Preview Container Stage */}
      <div
        className={s.canvasScroller}
        hidden={activeSection === 'operate' || undefined}
      >
        <div
          className={s.stageGrid}
          data-layout={themeMode === 'split' ? 'split' : 'single'}
          data-viewport={viewport}
        >
          {(themeMode === 'light' || themeMode === 'split') && (
            <PreviewPane
              theme="light"
              viewport={viewport}
              density={density}
              activeSection={activeSection}
              locale={locale}
              isPrimaryPane
              promptLabels={promptLabels}
              mediumTabsDict={mediumTabsDict}
              onCopyToken={handleCopyToken}
            />
          )}
          {(themeMode === 'dark' || themeMode === 'split') && (
            <PreviewPane
              theme="dark"
              viewport={viewport}
              density={density}
              activeSection={activeSection}
              locale={locale}
              isPrimaryPane={themeMode === 'dark'}
              promptLabels={promptLabels}
              mediumTabsDict={mediumTabsDict}
              onCopyToken={handleCopyToken}
            />
          )}
        </div>
      </div>

      {copiedText && (
        <div role="status" aria-live="polite" className={s.toastCopied} data-ds-copy-toast>
          {ko ? `복사됨: ${copiedText}` : `Copied: ${copiedText}`}
        </div>
      )}
    </div>
  );
}
