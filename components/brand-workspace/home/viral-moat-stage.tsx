'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CampaignDirectorSurface,
  type CampaignUnifiedFlowLaunch,
  InstagramReelsBrandIcon,
  TikTokBrandIcon,
} from '@/components/a2ui/campaign-director-surface';
import {
  CampaignA2uiIntakeFlow,
  type IntakeSessionGuardState,
} from '@/components/a2ui/campaign-intake-flow';
import type { A2uiCuratedFormatId } from '@/lib/a2ui/catalog';
import { hasActiveIntakeDraft } from '@/lib/a2ui/intake-draft';
import { scopedHref } from '@/lib/brands/workspace/selection';
import { VIRAL_MULTI_FACE_TEMPLATES } from '@/lib/brands/workspace/ops-home-model';
import { getCampaignIntakeV2Copy } from '@/messages/campaign-intake-v2';
import type { CampaignOpsV2Copy } from '@/messages/campaign-ops-v2';
import s from './viral-moat-stage.module.css';

type ResetOnboardingCopy = CampaignOpsV2Copy['home']['resetOnboarding'];
type ActiveCockpitCopy = CampaignOpsV2Copy['home']['activeCockpit'];

interface AmbientStageSlot {
  id: string;
  slotClass: string;
  poster: string;
  video?: string;
  alt: string;
}

const HERO_AMBIENT_SLOTS: readonly AmbientStageSlot[] = [
  {
    id: 'runway-poster',
    slotClass: s.slotLeftTop ?? '',
    poster: '/reel/brands/house-runway-1080p.jpg',
    alt: 'Runway 9:16 brand lookbook sample',
  },
  {
    id: 'someones-x-loop',
    slotClass: s.slotLeftMid ?? '',
    poster: '/reel/viral/someones-x-01.jpg',
    video: '/reel/viral/someones-x-01.mp4',
    alt: 'Viral character reel format sample',
  },
  {
    id: 'interview-90s-loop',
    slotClass: s.slotLeftBottom ?? '',
    poster: '/reel/viral/interview-90s-01.jpg',
    video: '/reel/viral/interview-90s-01.mp4',
    alt: 'Retro 90s street interview format sample',
  },
  {
    id: 'someones-x-pair-loop',
    slotClass: s.slotRightTop ?? '',
    poster: '/reel/viral/someones-x-02.jpg',
    video: '/reel/viral/someones-x-02.mp4',
    alt: 'Reality character transformation reel sample',
  },
  {
    id: 'french-blue-poster',
    slotClass: s.slotRightMid ?? '',
    poster: '/reel/brands/house-french-blue-hero-1080p.jpg',
    alt: 'French blue 9:16 studio hero sample',
  },
  {
    id: 'interview-pair-poster',
    slotClass: s.slotRightBottom ?? '',
    poster: '/reel/viral/interview-90s-02.jpg',
    alt: '90s street interview second creator sample',
  },
];

export function ViralMoatShowcase(props: {
  copy: ResetOnboardingCopy['moatSection'];
  canRequest: boolean;
  onSelectFormat?: (formatId: A2uiCuratedFormatId) => void;
}) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const activeSpec = VIRAL_MULTI_FACE_TEMPLATES[selectedIdx] ?? VIRAL_MULTI_FACE_TEMPLATES[0]!;
  const activeCopy = props.copy.examples[activeSpec.titleKey];
  const shortLabel = props.copy.shortNames[activeSpec.titleKey];
  const aspectCss = activeSpec.aspect === '4/3' ? '4 / 3' : '16 / 9';

  return (
    <section
      className={s.editorialSection}
      aria-labelledby="viral-moat-heading"
      data-home-moat-proof="true"
    >
      <div className={s.sectionIntro}>
        <div className={s.introCopy}>
          <p className={s.eyebrow}>{props.copy.eyebrow}</p>
          <h2 id="viral-moat-heading" className={s.sectionHeading}>
            {props.copy.title}
          </h2>
          <p className={s.sectionSub}>{props.copy.subtitle}</p>
        </div>
        <span className={s.milestonePill}>{props.copy.statsPill}</span>
      </div>

      <div
        className={s.templateTabs}
        role="tablist"
        aria-label={props.copy.eyebrow}
        data-viral-template-tabs="true"
      >
        {VIRAL_MULTI_FACE_TEMPLATES.map((tpl, idx) => {
          const tplCopy = props.copy.examples[tpl.titleKey];
          const isSelected = idx === selectedIdx;
          return (
            <button
              key={tpl.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              className={s.templateTabBtn}
              data-selected={isSelected ? 'true' : 'false'}
              data-moat-format={tpl.formatId}
              onClick={() => setSelectedIdx(idx)}
            >
              <span className={s.templateTabThumb}>
                <img
                  src={tpl.master.poster}
                  alt={tplCopy.title}
                  loading="eager"
                  className={s.templateTabImg}
                />
              </span>
              <span className={s.templateTabMeta}>
                <span className={s.templateTabTag}>{tplCopy.tag}</span>
                <span className={s.templateTabTitle}>{props.copy.shortNames[tpl.titleKey]}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className={s.expansionGrid} data-active-template={activeSpec.id}>
        <div className={s.masterCol}>
          <div className={s.masterMediaBox} style={{ aspectRatio: aspectCss }}>
            <video
              key={`master-${activeSpec.id}`}
              src={activeSpec.master.video}
              poster={activeSpec.master.poster}
              muted
              loop
              playsInline
              autoPlay
              className={s.moatVideo}
            />
            <span className={s.masterPill}>{props.copy.masterBadge}</span>
          </div>

          <div className={s.moatDetailBox}>
            <h3 className={s.moatDetailTitle}>{activeCopy.title}</h3>
            <p className={s.moatDetailCopy}>{activeCopy.summary}</p>
            <p className={s.moatNote}>{props.copy.compareNote}</p>

            {props.canRequest && props.onSelectFormat ? (
              <div className={s.actionRow}>
                <button
                  type="button"
                  className={s.outlineCta}
                  data-moat-launch={activeSpec.formatId}
                  onClick={() => props.onSelectFormat?.(activeSpec.formatId)}
                >
                  {props.copy.useFormatCta} →
                </button>
              </div>
            ) : null}
          </div>
        </div>

        <div className={s.expansionBridge} aria-hidden="true">
          <span className={s.bridgeBadge}>{props.copy.expansionArrowLabel}</span>
          <span className={s.bridgeArrow}>→</span>
        </div>

        <div className={s.variantsCol}>
          <div className={s.variantsHeader}>
            <span className={s.variantsHeading}>{props.copy.variantsHeading}</span>
          </div>

          <div className={s.variantsGrid} data-viral-variants-grid={activeSpec.id}>
            {activeSpec.variants.map((variant) => (
              <figure
                key={variant.id}
                className={s.variantCard}
                style={{ aspectRatio: aspectCss }}
                data-viral-variant={variant.id}
              >
                <video
                  src={variant.video}
                  poster={variant.poster}
                  muted
                  loop
                  playsInline
                  autoPlay
                  className={s.variantVideo}
                />
                <span className={s.variantTemplateTag}>{shortLabel}</span>
                <div className={s.variantSelfiePip}>
                  <span className={s.variantSelfieLabel}>{props.copy.selfieBadge}</span>
                  <img
                    src={variant.refImage}
                    alt={`${shortLabel} ${props.copy.selfieBadge}`}
                    loading="eager"
                    className={s.variantSelfieImg}
                  />
                </div>
              </figure>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

export function CampaignWalkthroughStage(props: {
  copy: ResetOnboardingCopy['walkthroughSection'];
  locale: 'ko' | 'en';
}) {
  const [stepIdx, setStepIdx] = useState(0);
  const current = props.copy.steps[stepIdx] ?? props.copy.steps[0]!;
  const isEn = props.locale === 'en';

  return (
    <section
      className={s.editorialSection}
      aria-labelledby="walkthrough-stage-heading"
      data-home-walkthrough="true"
    >
      <div className={s.sectionIntro}>
        <div className={s.introCopy}>
          <p className={s.eyebrow}>{props.copy.eyebrow}</p>
          <h2 id="walkthrough-stage-heading" className={s.sectionHeading}>
            {props.copy.title}
          </h2>
          <p className={s.sectionSub}>{props.copy.subtitle}</p>
        </div>
      </div>

      <div className={s.walkthroughGrid}>
        <div className={s.stepsRail} role="tablist" aria-label={props.copy.title}>
          {props.copy.steps.map((step, idx) => {
            const active = idx === stepIdx;
            return (
              <button
                key={step.badge}
                type="button"
                role="tab"
                aria-selected={active}
                className={s.stepBtn}
                data-selected={active ? 'true' : 'false'}
                data-walkthrough-step={idx + 1}
                onClick={() => setStepIdx(idx)}
              >
                <span className={s.stepBtnBadge}>{step.badge}</span>
                <span className={s.stepBtnTitle}>{step.title}</span>
                <p className={s.stepBtnDesc}>{step.desc}</p>
              </button>
            );
          })}
        </div>

        <div className={s.stageCanvas} aria-live="polite">
          <div className={s.stageHeader}>
            <span className={s.stageHighlightVal}>{current.title}</span>
          </div>

          <div className={s.stageVisualBody}>
            {stepIdx === 0 ? (
              <div className={s.stageCompareGrid}>
                <div className={s.stageMockCard}>
                  <p className={s.stageMockTitle}>{isEn ? 'Product & Purpose' : '제품과 캠페인 목적'}</p>
                  <p className={s.stageMockDesc}>
                    {isEn
                      ? 'Specify whether you are launching a hero product, seasonal lookbook, or brand challenge.'
                      : '신제품 론칭, 룩북 시딩, 챌린지 확산 중 원하는 목표를 고릅니다.'}
                  </p>
                </div>
                <div className={s.stageMockCard}>
                  <p className={s.stageMockTitle}>{isEn ? 'Scale & Budget Range' : '콘텐츠 수량 · 예산 범위'}</p>
                  <p className={s.stageMockDesc}>
                    {isEn
                      ? 'Pick target creator videos (10–100+) and an indicative budget range to align quickly.'
                      : '희망 콘텐츠 수량(10~100편+)과 예산대를 남기면 바로 맞춤 제안을 구성합니다.'}
                  </p>
                </div>
              </div>
            ) : null}

            {stepIdx === 1 ? (
              <div className={s.stageCompareGrid}>
                <div className={s.stageMockCard}>
                  <p className={s.stageMockTitle}>
                    {isEn ? 'Recommended / Custom Format' : 'TWINGS 포맷 추천 · 맞춤 제작'}
                  </p>
                  <p className={s.stageMockDesc}>
                    {isEn
                      ? 'Proven short-form pacing and camera framing customized around your product.'
                      : '바이럴 반응이 검증된 컷·리듬 구조에 브랜드 제품과 톤을 맞춰 제안합니다.'}
                  </p>
                </div>
                <div className={s.stageMockCard}>
                  <p className={s.stageMockTitle}>
                    {isEn ? 'Brand-Built Template' : '브랜드 직접 제작 템플릿'}
                  </p>
                  <p className={s.stageMockDesc}>
                    {isEn
                      ? 'Bring templates created inside Studio directly into creator casting.'
                      : '브랜드가 직접 제작한 템플릿을 확인 후 그대로 인원 모집으로 연결합니다.'}
                  </p>
                </div>
              </div>
            ) : null}

            {stepIdx === 2 ? (
              <div className={s.stageCompareGrid}>
                <div className={s.stageMockCard}>
                  <p className={s.stageMockTitle}>{isEn ? 'Brand Approves Participants' : '브랜드 직접 승인'}</p>
                  <p className={s.stageMockDesc}>
                    {isEn
                      ? 'Inspect applicant profiles, past reels, and mood fit before confirming slots.'
                      : '모집된 지원자의 계정과 무드를 룸에서 직접 보고 한 명씩 승인합니다.'}
                  </p>
                </div>
                <div className={s.stageMockCard}>
                  <p className={s.stageMockTitle}>{isEn ? 'TWINGS Team Managed' : 'TWINGS 팀 일임 승인'}</p>
                  <p className={s.stageMockDesc}>
                    {isEn
                      ? 'Delegate creator selection so rollout starts immediately without review delays.'
                      : '브랜드 조건에 맞는 인원을 TWINGS 팀이 선별·승인해 지체 없이 진행합니다.'}
                  </p>
                </div>
              </div>
            ) : null}

            {stepIdx === 3 ? (
              <div className={s.channelDualGrid}>
                <div className={s.channelVisualCard}>
                  <div className={s.channelVisualMedia}>
                    <img
                      src="/reel/brands/house-runway-1080p.jpg"
                      alt={isEn ? 'Instagram Reels 9:16 publish preview' : '인스타그램 릴스 9:16 게시 화면'}
                      className={s.stageMediaImg}
                    />
                  </div>
                  <div className={s.channelFeatureHead}>
                    <InstagramReelsBrandIcon size={24} />
                    <div>
                      <p className={s.stageMockTitle}>{isEn ? 'Instagram Reels' : '인스타그램 릴스'}</p>
                      <p className={s.stageMockDesc}>
                        {isEn ? '9:16 vertical feed & explore reach' : '9:16 세로 피드 · 탐색 탭'}
                      </p>
                    </div>
                  </div>
                </div>
                <div className={s.channelVisualCard}>
                  <div className={s.channelVisualMedia}>
                    <img
                      src="/reel/brands/studio-editorial-blue-1080p.jpg"
                      alt={isEn ? 'TikTok 9:16 challenge publish preview' : '틱톡 9:16 챌린지 게시 화면'}
                      className={s.stageMediaImg}
                    />
                  </div>
                  <div className={s.channelFeatureHead}>
                    <TikTokBrandIcon size={24} />
                    <div>
                      <p className={s.stageMockTitle}>{isEn ? 'TikTok' : '틱톡'}</p>
                      <p className={s.stageMockDesc}>
                        {isEn ? 'Sound-synced 9:16 organic spread' : '트렌드 사운드 기반 9:16 확산'}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {stepIdx === 4 ? (
              <div className={s.stageMediaRow}>
                <div className={s.stageMediaTile}>
                  <img
                    src="/reel/brands/house-runway-1080p.jpg"
                    alt="Creator lookbook reel"
                    className={s.stageMediaImg}
                  />
                </div>
                <div className={s.stageMediaTile}>
                  <img
                    src="/reel/brands/studio-editorial-blue-1080p.jpg"
                    alt="Studio mood reel"
                    className={s.stageMediaImg}
                  />
                </div>
                <div className={s.stageMediaTile}>
                  <img
                    src="/reel/brands/studio-rain-editorial-1080p.jpg"
                    alt="Secondary usage ad cut"
                    className={s.stageMediaImg}
                  />
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}

const EMPTY_GUARD: IntakeSessionGuardState = {
  dirty: false,
  submitting: false,
  attachedCount: 0,
  createdProjectId: null,
};

function useIntakeModalGuard(isOpen: boolean, onForceClose: () => void) {
  const [guard, setGuard] = useState<IntakeSessionGuardState>(EMPTY_GUARD);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const guardRef = useRef(guard);
  guardRef.current = guard;
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const handleGuardChange = useCallback((next: IntakeSessionGuardState) => {
    setGuard(next);
  }, []);

  const requestClose = useCallback(() => {
    const cur = guardRef.current;
    if (cur.submitting) return;
    if (cur.dirty || cur.attachedCount > 0 || cur.createdProjectId) {
      setCloseConfirmOpen(true);
    } else {
      setCloseConfirmOpen(false);
      onForceClose();
    }
  }, [onForceClose]);

  const confirmClose = useCallback(() => {
    if (guardRef.current.submitting) return;
    setCloseConfirmOpen(false);
    onForceClose();
  }, [onForceClose]);

  const cancelClose = useCallback(() => {
    setCloseConfirmOpen(false);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setCloseConfirmOpen(false);
      setGuard(EMPTY_GUARD);
      return;
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const dialog = dialogRef.current;
    if (dialog && (!document.activeElement || !dialog.contains(document.activeElement))) {
      dialog.focus({ preventScroll: true });
    }

    const handleKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        requestClose();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not(:disabled), [href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) {
          e.preventDefault();
          dialogRef.current.focus();
          return;
        }
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (e.shiftKey) {
          if (document.activeElement === first || document.activeElement === dialogRef.current) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [isOpen, requestClose]);

  return {
    guard,
    closeConfirmOpen,
    dialogRef,
    handleGuardChange,
    requestClose,
    confirmClose,
    cancelClose,
  };
}

function ModalCloseConfirmBar(props: {
  locale: 'ko' | 'en';
  organizationId: string;
  roomsOpen?: boolean;
  guard: IntakeSessionGuardState;
  onKeepEditing: () => void;
  onConfirmClose: () => void;
}) {
  const c = getCampaignIntakeV2Copy(props.locale).closeConfirm;
  const createdId = props.guard.createdProjectId;
  const desc = createdId
    ? c.bodyCreated
    : props.guard.attachedCount > 0
      ? c.bodyFiles.replace('{count}', String(props.guard.attachedCount))
      : c.bodySaved;

  return (
    <div className={s.closeConfirmBar} role="alertdialog" aria-label={c.title} data-intake-close-confirm-bar="true">
      <div className={s.closeConfirmCopy}>
        <p className={s.closeConfirmTitle}>{c.title}</p>
        <p className={s.closeConfirmDesc}>{desc}</p>
      </div>
      <div className={s.closeConfirmActions}>
        <button
          type="button"
          className={s.utilityPillBtn}
          onClick={props.onKeepEditing}
          data-intake-close-keep="true"
        >
          {c.keepEditing}
        </button>
        {createdId ? (
          <a
            href={scopedHref(
              props.roomsOpen === false ? `/brand/projects/${createdId}` : `/brand/rooms/${createdId}`,
              { id: props.organizationId },
            )}
            className="bs-btn"
            data-variant="solid"
            data-size="sm"
          >
            {c.openRoom}
          </a>
        ) : null}
        <button
          type="button"
          className={s.outlineCta}
          onClick={props.onConfirmClose}
          data-intake-close-confirm="true"
        >
          {c.confirmClose}
        </button>
      </div>
    </div>
  );
}

export function BrandCampaignOnboardingClient(props: {
  organizationId: string;
  organizationName: string;
  locale: 'ko' | 'en';
  canRequest: boolean;
  roomsOpen?: boolean;
  selfStudioClosed?: boolean;
  defaultContactValue?: string;
  copy: ResetOnboardingCopy;
}) {
  const heroRef = useRef<HTMLDivElement | null>(null);
  const [heroExpanded, setHeroExpanded] = useState(false);
  const [hasSavedDraft, setHasSavedDraft] = useState(false);
  const [modalLaunch, setModalLaunch] = useState<
    (CampaignUnifiedFlowLaunch & { initialFormatId?: A2uiCuratedFormatId; seq: number }) | null
  >(null);

  const forceCloseModal = useCallback(() => setModalLaunch(null), []);
  const modal = useIntakeModalGuard(Boolean(modalLaunch), forceCloseModal);

  useEffect(() => {
    if (typeof window === 'undefined' || modalLaunch) return;
    setHasSavedDraft(hasActiveIntakeDraft(window.localStorage, props.organizationId));
  }, [modalLaunch, props.organizationId]);

  const handleOpenFromHero = useCallback((launch: CampaignUnifiedFlowLaunch) => {
    setHeroExpanded(false);
    setModalLaunch((prev) => ({
      ...launch,
      seq: (prev?.seq ?? 0) + 1,
    }));
  }, []);

  const handleResumeDraft = useCallback(() => {
    setHeroExpanded(false);
    setModalLaunch((prev) => ({
      initialStep: 'goal',
      restoreDraft: true,
      seq: (prev?.seq ?? 0) + 1,
    }));
  }, []);

  const handleSelectFormatFromProof = useCallback((formatId: A2uiCuratedFormatId) => {
    setHeroExpanded(false);
    setModalLaunch((prev) => ({
      initialStep: 'terms',
      initialGoal: 'viral_launch',
      initialTemplateRoute: 'twings_curated',
      initialFormatId: formatId,
      restoreDraft: false,
      seq: (prev?.seq ?? 0) + 1,
    }));
  }, []);

  return (
    <div className={s.onboardingRoot}>
      <section
        ref={heroRef}
        className={[s.heroStage, heroExpanded ? s.heroStageExpanded : ''].filter(Boolean).join(' ')}
        aria-label={props.copy.heroAriaLabel}
        data-home-hero-stage="true"
      >
        <div
          className={[s.ambientLayer, heroExpanded ? s.ambientLayerHidden : ''].filter(Boolean).join(' ')}
          aria-hidden="true"
          data-home-ambient-stage="true"
        >
          {HERO_AMBIENT_SLOTS.map((slot) => (
            <figure key={slot.id} className={[s.ambientCard, slot.slotClass].join(' ')}>
              {slot.video ? (
                <video
                  src={slot.video}
                  poster={slot.poster}
                  muted
                  loop
                  playsInline
                  autoPlay
                  className={s.ambientMedia}
                />
              ) : (
                <img
                  src={slot.poster}
                  alt={slot.alt}
                  loading="eager"
                  className={s.ambientMedia}
                />
              )}
            </figure>
          ))}
        </div>

        <div className={s.heroVignette} aria-hidden="true" />

        <CampaignDirectorSurface
          organizationId={props.organizationId}
          organizationName={props.organizationName}
          locale={props.locale}
          mode="hero"
          canRequest={props.canRequest}
          selfStudioClosed={props.selfStudioClosed}
          hasSavedDraft={hasSavedDraft}
          defaultContactValue={props.defaultContactValue}
          heroEyebrow={props.copy.eyebrow}
          heroTitle={props.copy.title}
          heroSubtitle={props.copy.subtitle}
          onExpandChange={setHeroExpanded}
          onOpenUnifiedFlow={handleOpenFromHero}
          onResumeDraft={handleResumeDraft}
        />
      </section>

      <ViralMoatShowcase
        copy={props.copy.moatSection}
        canRequest={props.canRequest}
        onSelectFormat={handleSelectFormatFromProof}
      />

      <CampaignWalkthroughStage
        copy={props.copy.walkthroughSection}
        locale={props.locale}
      />

      {modalLaunch ? (
        <div
          className={s.modalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-label={props.locale === 'en' ? 'New campaign brief' : '새 캠페인 의뢰'}
          data-a2ui-launch-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) modal.requestClose();
          }}
        >
          <div className={s.modalDialog} ref={modal.dialogRef} tabIndex={-1}>
            {modal.closeConfirmOpen ? (
              <ModalCloseConfirmBar
                locale={props.locale}
                organizationId={props.organizationId}
                roomsOpen={props.roomsOpen}
                guard={modal.guard}
                onKeepEditing={modal.cancelClose}
                onConfirmClose={modal.confirmClose}
              />
            ) : null}

            <CampaignA2uiIntakeFlow
              key={modalLaunch.seq}
              organizationId={props.organizationId}
              organizationName={props.organizationName}
              locale={props.locale}
              canRequest={props.canRequest}
              roomsOpen={props.roomsOpen}
              selfStudioClosed={props.selfStudioClosed}
              defaultContactValue={props.defaultContactValue}
              initialStep={modalLaunch.initialStep}
              initialGoal={modalLaunch.initialGoal}
              initialFormatId={modalLaunch.initialFormatId}
              initialTemplateRoute={modalLaunch.initialTemplateRoute}
              initialPrompt={modalLaunch.initialPrompt}
              restoreDraft={modalLaunch.restoreDraft}
              mode="modal"
              onClose={modal.requestClose}
              onSessionGuardChange={modal.handleGuardChange}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function ActiveCampaignHeaderShell(props: {
  organizationId: string;
  organizationName: string;
  locale: 'ko' | 'en';
  canRequest: boolean;
  roomsOpen?: boolean;
  selfStudioClosed?: boolean;
  defaultContactValue?: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  activeCopy: ActiveCockpitCopy;
  walkthroughCopy: ResetOnboardingCopy['walkthroughSection'];
  headerClassName: string;
  identityClassName: string;
  eyebrowClassName: string;
  headingClassName: string;
  leadClassName: string;
  actionsClassName: string;
}) {
  const [guideOpen, setGuideOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  const forceCloseModal = useCallback(() => setModalOpen(false), []);
  const modal = useIntakeModalGuard(modalOpen, forceCloseModal);

  return (
    <>
      <header className={props.headerClassName}>
        <div className={props.identityClassName}>
          <p className={props.eyebrowClassName}>{props.eyebrow}</p>
          <h1 className={props.headingClassName}>{props.title}</h1>
          <p className={props.leadClassName}>{props.subtitle}</p>
        </div>

        <div className={props.actionsClassName}>
          <div className={s.activeToolbar}>
            <button
              type="button"
              className={s.utilityPillBtn}
              aria-expanded={guideOpen}
              onClick={() => setGuideOpen((v) => !v)}
              data-home-walkthrough-toggle="true"
            >
              {guideOpen ? props.activeCopy.walkthroughHideLabel : props.activeCopy.walkthroughToggleLabel}
            </button>

            {props.canRequest ? (
              <button
                type="button"
                className="bs-btn"
                data-variant="solid"
                data-size="sm"
                data-home-action="commission"
                onClick={() => setModalOpen(true)}
              >
                {props.activeCopy.launchNewCta}
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {guideOpen ? (
        <CampaignWalkthroughStage copy={props.walkthroughCopy} locale={props.locale} />
      ) : null}

      {modalOpen ? (
        <div
          className={s.modalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-labelledby="active-a2ui-modal-title"
          data-a2ui-launch-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) modal.requestClose();
          }}
        >
          <div className={s.modalDialog} ref={modal.dialogRef} tabIndex={-1}>
            <div className={s.modalHeader}>
              <div>
                <h2 id="active-a2ui-modal-title" className={s.modalTitle}>
                  {props.activeCopy.modalTitle}
                </h2>
                <p className={s.modalSub}>{props.activeCopy.modalSubtitle}</p>
              </div>
              <button
                type="button"
                className={s.utilityPillBtn}
                disabled={modal.guard.submitting}
                onClick={modal.requestClose}
                aria-label={props.activeCopy.closeModalLabel}
              >
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                  <path d="M2.5 2.5 9.5 9.5M9.5 2.5 2.5 9.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
                <span>{props.activeCopy.closeModalLabel}</span>
              </button>
            </div>

            {modal.closeConfirmOpen ? (
              <ModalCloseConfirmBar
                locale={props.locale}
                organizationId={props.organizationId}
                roomsOpen={props.roomsOpen}
                guard={modal.guard}
                onKeepEditing={modal.cancelClose}
                onConfirmClose={modal.confirmClose}
              />
            ) : null}

            <CampaignA2uiIntakeFlow
              organizationId={props.organizationId}
              organizationName={props.organizationName}
              locale={props.locale}
              canRequest={props.canRequest}
              roomsOpen={props.roomsOpen}
              selfStudioClosed={props.selfStudioClosed}
              defaultContactValue={props.defaultContactValue}
              initialStep="goal"
              restoreDraft
              mode="modal"
              onSessionGuardChange={modal.handleGuardChange}
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
