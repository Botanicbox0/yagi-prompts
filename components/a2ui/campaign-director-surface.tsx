'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import type { z } from 'zod';
import { TWINGS_CAMPAIGN_CATALOG_ID } from '@/lib/a2ui/protocol';
import type {
  A2uiCampaignChannel,
  A2uiCuratedFormatId,
  A2uiGoalIntent,
  A2uiIntakeStep,
  A2uiSelectionMode,
  A2uiTemplateRoute,
  ApprovalModeStepComponentSchema,
  BriefSummaryCardComponentSchema,
  BudgetScheduleStepComponentSchema,
  ChannelVolumeStepComponentSchema,
  GoalTemplateStepComponentSchema,
  StarterPromptBarComponentSchema,
} from '@/lib/a2ui/catalog';
import {
  applyA2uiMessages,
  createInitialA2uiState,
  readSurfaceValue,
  type A2uiEngineState,
} from '@/lib/a2ui/reducer';
import {
  CAMPAIGN_CURATED_FORMATS,
  CAMPAIGN_DIRECTOR_SURFACE_ID,
  CAMPAIGN_STARTER_PRESETS,
  buildCampaignIntakeSurface,
  compileProjectCreatePayloadFromA2ui,
  kstTodayIso,
} from '@/lib/a2ui/surfaces/campaign-intake';
import type { IntakeBudgetBand } from '@/lib/brands/workspace/intake-brief';
import { scopedHref } from '@/lib/brands/workspace/selection';
import s from './campaign-director-surface.module.css';

type StarterBarComp = z.infer<typeof StarterPromptBarComponentSchema>;
type GoalStepComp = z.infer<typeof GoalTemplateStepComponentSchema>;
type ChannelStepComp = z.infer<typeof ChannelVolumeStepComponentSchema>;
type BudgetStepComp = z.infer<typeof BudgetScheduleStepComponentSchema>;
type ApprovalStepComp = z.infer<typeof ApprovalModeStepComponentSchema>;
type SummaryCardComp = z.infer<typeof BriefSummaryCardComponentSchema>;

export function InstagramReelsBrandIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <linearGradient id="tw-ig-grad" x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#FD5949" />
          <stop offset="45%" stopColor="#D6249F" />
          <stop offset="100%" stopColor="#285AEB" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="20" height="20" rx="6" fill="url(#tw-ig-grad)" />
      <rect x="6.2" y="6.2" width="11.6" height="11.6" rx="3.4" fill="none" stroke="#FFFFFF" strokeWidth="1.6" />
      <circle cx="12" cy="12" r="2.9" fill="none" stroke="#FFFFFF" strokeWidth="1.6" />
      <circle cx="15.8" cy="8.3" r="0.95" fill="#FFFFFF" />
    </svg>
  );
}

export function TikTokBrandIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="2" y="2" width="20" height="20" rx="6" fill="#0B0C0E" stroke="rgba(255,255,255,0.14)" />
      <path
        d="M15.4 6.2c.6 1.2 1.6 2 2.9 2.2v2.2c-1.1-.05-2.1-.4-2.9-1v4.4a4.2 4.2 0 1 1-4.2-4.2c.3 0 .55.03.8.08v2.2a2.1 2.1 0 1 0 1.4 2V5.6h2v.6z"
        fill="#25F4EE"
        transform="translate(-0.55,-0.35)"
      />
      <path
        d="M15.4 6.2c.6 1.2 1.6 2 2.9 2.2v2.2c-1.1-.05-2.1-.4-2.9-1v4.4a4.2 4.2 0 1 1-4.2-4.2c.3 0 .55.03.8.08v2.2a2.1 2.1 0 1 0 1.4 2V5.6h2v.6z"
        fill="#FE2C55"
        transform="translate(0.55,0.35)"
      />
      <path
        d="M15.4 6.2c.6 1.2 1.6 2 2.9 2.2v2.2c-1.1-.05-2.1-.4-2.9-1v4.4a4.2 4.2 0 1 1-4.2-4.2c.3 0 .55.03.8.08v2.2a2.1 2.1 0 1 0 1.4 2V5.6h2v.6z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

export interface CampaignUnifiedFlowLaunch {
  initialStep?: A2uiIntakeStep;
  initialGoal?: A2uiGoalIntent;
  initialTemplateRoute?: A2uiTemplateRoute;
  initialPrompt?: string;
  restoreDraft?: boolean;
}

export interface CampaignDirectorSurfaceProps {
  organizationId: string;
  organizationName: string;
  locale: 'ko' | 'en';
  mode: 'hero' | 'modal';
  canRequest: boolean;
  selfStudioClosed?: boolean;
  hasSavedDraft?: boolean;
  defaultContactValue?: string;
  heroEyebrow?: string;
  heroTitle?: string;
  heroSubtitle?: string;
  initialFormatId?: A2uiCuratedFormatId | null;
  selectionSeq?: number;
  autoExpand?: boolean;
  onExpandChange?: (expanded: boolean) => void;
  onOpenUnifiedFlow?: (launch: CampaignUnifiedFlowLaunch) => void;
  onResumeDraft?: () => void;
  onCreated?: (projectId: string) => void;
}

export function CampaignDirectorSurface(props: CampaignDirectorSurfaceProps) {
  const isEn = props.locale === 'en';
  const [expanded, setExpanded] = useState(Boolean(props.autoExpand || props.mode === 'modal'));
  const [selectedChip, setSelectedChip] = useState<A2uiGoalIntent | null>(null);
  const [a2uiState, setA2uiState] = useState<A2uiEngineState>(() =>
    applyA2uiMessages(
      createInitialA2uiState(),
      buildCampaignIntakeSurface({
        locale: props.locale,
        organizationName: props.organizationName,
        defaultContactValue: props.defaultContactValue ?? '',
        initialFormat: props.initialFormatId ?? undefined,
      }),
      'server',
    ),
  );
  const [directorLoading, setDirectorLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [directorStatusText, setDirectorStatusText] = useState<string | null>(null);
  const requestIdRef = useRef<string | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const contactInputRef = useRef<HTMLInputElement | null>(null);

  const surface = a2uiState.surfaces[CAMPAIGN_DIRECTOR_SURFACE_ID];
  const setExpandedSync = useCallback(
    (next: boolean) => {
      setExpanded(next);
      props.onExpandChange?.(next);
      if (next) {
        setTimeout(() => {
          titleInputRef.current?.focus();
        }, 40);
      }
    },
    [props],
  );

  // When a user selects a viral format from Screen 2, sync and open builder cleanly.
  useEffect(() => {
    if (!props.initialFormatId || !props.selectionSeq) return;
    setA2uiState((prev) =>
      applyA2uiMessages(
        prev,
        [
          {
            version: '0.9',
            type: 'updateDataModel',
            surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
            path: '/brief/formatId',
            value: props.initialFormatId,
          },
          {
            version: '0.9',
            type: 'updateDataModel',
            surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
            path: '/brief/templateRoute',
            value: 'twings_curated',
          },
        ],
        'user',
      ),
    );
    setSelectedChip('viral_launch');
    setExpandedSync(true);
    setErrorMsg(null);
  }, [props.initialFormatId, props.selectionSeq, setExpandedSync]);

  const setUserPointer = useCallback((path: string, value: unknown) => {
    requestIdRef.current = null;
    setErrorMsg(null);
    setA2uiState((prev) =>
      applyA2uiMessages(
        prev,
        [
          {
            version: '0.9',
            type: 'updateDataModel',
            surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
            path,
            value,
          },
        ],
        'user',
      ),
    );
  }, []);

  const promptText = readSurfaceValue<string>(surface, '/brief/promptText', '');
  const intent = readSurfaceValue<A2uiGoalIntent>(surface, '/brief/intent', 'viral_launch');
  const title = readSurfaceValue<string>(surface, '/brief/title', '');
  const summary = readSurfaceValue<string>(surface, '/brief/summary', '');
  const briefText = readSurfaceValue<string>(surface, '/brief/briefText', '');
  const templateRoute = readSurfaceValue<A2uiTemplateRoute>(surface, '/brief/templateRoute', 'twings_curated');
  const formatId = readSurfaceValue<A2uiCuratedFormatId>(surface, '/brief/formatId', 'someones_x');
  const channels = readSurfaceValue<A2uiCampaignChannel[]>(surface, '/brief/channels', ['instagram_reels', 'tiktok']);
  const quantity = readSurfaceValue<number>(surface, '/brief/quantity', 30);
  const budgetBand = readSurfaceValue<IntakeBudgetBand>(surface, '/brief/budgetBand', 'undecided');
  const dueOn = readSurfaceValue<string | null>(surface, '/brief/dueOn', null);
  const selectionMode = readSurfaceValue<A2uiSelectionMode>(surface, '/brief/selectionMode', 'brand_picks');
  const contactName = readSurfaceValue<string>(surface, '/brief/contactName', '');
  const contactValue = readSurfaceValue<string>(surface, '/brief/contactValue', '');
  const assistantNote = readSurfaceValue<string>(surface, '/brief/assistantNote', '');

  const starterBar = surface?.components.starter_bar as StarterBarComp | undefined;
  const goalStep = surface?.components.step_goal_template as GoalStepComp | undefined;
  const channelStep = surface?.components.step_channel_volume as ChannelStepComp | undefined;
  const budgetStep = surface?.components.step_budget_schedule as BudgetStepComp | undefined;
  const approvalStep = surface?.components.step_approval_mode as ApprovalStepComp | undefined;
  const summaryCard = surface?.components.summary_card as SummaryCardComp | undefined;

  const budgetConfirmed = Boolean(
    surface?.touchedPaths.has('/brief/budgetBand') || budgetBand !== 'undecided',
  );
  const quantityConfirmed = Boolean(
    surface?.touchedPaths.has('/brief/quantity') || selectedChip !== null || assistantNote || briefText.trim(),
  );
  const dueConfirmed = Boolean(dueOn);

  const applyPresetIntent = useCallback(
    (chipIntent: A2uiGoalIntent, seedPrompt: string) => {
      setErrorMsg(null);
      setDirectorStatusText(null);
      if (props.onOpenUnifiedFlow) {
        const route =
          !props.selfStudioClosed && chipIntent === 'own_template' ? 'brand_owned' : 'twings_curated';
        props.onOpenUnifiedFlow({
          initialStep: route === 'brand_owned' ? 'terms' : 'format',
          initialGoal: chipIntent,
          initialTemplateRoute: route,
          restoreDraft: false,
        });
        return;
      }
      setSelectedChip(chipIntent);
      const msgs = buildCampaignIntakeSurface({
        locale: props.locale,
        intent: chipIntent,
        promptText: seedPrompt,
        organizationName: props.organizationName,
        defaultContactValue: contactValue || props.defaultContactValue || '',
      });
      setA2uiState((prev) => applyA2uiMessages(prev, msgs, 'user'));
      setExpandedSync(true);
    },
    [
      contactValue,
      props.defaultContactValue,
      props.locale,
      props.onOpenUnifiedFlow,
      props.organizationName,
      props.selfStudioClosed,
      setExpandedSync,
    ],
  );

  const runPromptEnrichment = useCallback(
    async (rawPrompt: string) => {
      const trimmed = rawPrompt.trim().slice(0, 600);
      if (props.onOpenUnifiedFlow) {
        props.onOpenUnifiedFlow({
          initialStep: trimmed ? 'chat' : 'goal',
          initialGoal: 'viral_launch',
          initialTemplateRoute: 'twings_curated',
          initialPrompt: trimmed || undefined,
          restoreDraft: false,
        });
        return;
      }
      if (!trimmed) {
        setSelectedChip('viral_launch');
        setExpandedSync(true);
        return;
      }

      const localMsgs = buildCampaignIntakeSurface({
        locale: props.locale,
        promptText: trimmed,
        organizationName: props.organizationName,
        defaultContactValue: contactValue || props.defaultContactValue || '',
      });
      setA2uiState((prev) => applyA2uiMessages(prev, localMsgs, 'server'));
      setSelectedChip(null);
      setExpandedSync(true);
      setDirectorLoading(true);
      setDirectorStatusText(
        isEn ? 'Matching format and schedule fields from your prompt…' : '입력하신 내용에 맞춰 캠페인 조건을 정리하고 있습니다…',
      );

      try {
        const res = await fetch('/api/brand-workspace/campaign-director', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            organizationId: props.organizationId,
            locale: props.locale,
            promptText: trimmed,
            surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
            catalogId: TWINGS_CAMPAIGN_CATALOG_ID,
          }),
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok?: boolean;
          messages?: Parameters<typeof applyA2uiMessages>[1];
        };
        if (json.ok && Array.isArray(json.messages)) {
          setA2uiState((prev) => applyA2uiMessages(prev, json.messages ?? [], 'director'));
        }
      } catch {
        // Deterministic baseline already applied cleanly.
      } finally {
        setDirectorLoading(false);
        setDirectorStatusText(null);
      }
    },
    [contactValue, isEn, props.defaultContactValue, props.locale, props.organizationId, props.organizationName, setExpandedSync],
  );

  const handleComposerSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runPromptEnrichment(promptText);
  };

  const toggleChannel = (channel: A2uiCampaignChannel) => {
    const has = channels.includes(channel);
    if (has && channels.length === 1) return;
    const next = has ? channels.filter((c) => c !== channel) : [...channels, channel];
    setUserPointer('/brief/channels', next);
  };

  const handleFinalSubmit = async () => {
    if (!props.canRequest || submitting || !surface) return;
    if (!requestIdRef.current) {
      requestIdRef.current =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `req-${Date.now()}`;
    }

    const compiled = compileProjectCreatePayloadFromA2ui({
      organizationId: props.organizationId,
      requestId: requestIdRef.current,
      dataModel: surface.dataModel,
      locale: props.locale,
    });

    if (!compiled.ok) {
      setErrorMsg(compiled.message);
      if (compiled.field === 'title') titleInputRef.current?.focus();
      if (compiled.field === 'contactValue') contactInputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/brand-workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          operation: 'project.create',
          input: compiled.payload,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; id?: string; code?: string };
      if (!res.ok || !json.ok || typeof json.id !== 'string') {
        setErrorMsg(
          isEn
            ? 'Could not send the brief right now. Check your inputs and try again.'
            : '브리프 접수 중 문제가 발생했습니다. 입력 내용을 확인하고 다시 시도해 주세요.',
        );
        return;
      }
      props.onCreated?.(json.id);
      const nextUrl = scopedHref(`/brand/projects/${json.id}`, { id: props.organizationId });
      if (typeof window !== 'undefined') {
        window.location.assign(nextUrl);
      }
    } catch {
      setErrorMsg(
        isEn
          ? 'Network issue while sending brief. Please retry.'
          : '네트워크 오류로 접수가 완료되지 않았습니다. 다시 시도해 주세요.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const activeFormatMeta = useMemo(
    () => CAMPAIGN_CURATED_FORMATS.find((f) => f.id === formatId) ?? CAMPAIGN_CURATED_FORMATS[0]!,
    [formatId],
  );
  const activeBudgetLabel = useMemo(() => {
    if (!budgetConfirmed) {
      return isEn ? 'Undecided (confirm in step 3)' : '선택 전 · 상담 후 결정';
    }
    return budgetStep?.budgetOptions.find((b) => b.id === budgetBand)?.label ?? budgetBand;
  }, [budgetBand, budgetConfirmed, budgetStep, isEn]);

  const activeRouteLabel = useMemo(
    () => goalStep?.routes.find((r) => r.id === templateRoute)?.title ?? templateRoute,
    [goalStep, templateRoute],
  );
  const activeSelectionLabel = useMemo(
    () => approvalStep?.modes.find((m) => m.id === selectionMode)?.title ?? selectionMode,
    [approvalStep, selectionMode],
  );
  const channelSummaryText = useMemo(() => {
    const names = channels.map((ch) =>
      ch === 'instagram_reels'
        ? isEn
          ? 'Instagram Reels'
          : '인스타그램 릴스'
        : isEn
          ? 'TikTok'
          : '틱톡',
    );
    return names.join(' · ');
  }, [channels, isEn]);

  const showIdleHero = props.mode === 'hero' && !expanded;

  return (
    <div
      className={[
        s.root,
        props.mode === 'modal' ? s.rootModal : showIdleHero ? s.rootHeroIdle : s.rootExpanded,
      ].join(' ')}
      data-a2ui-surface={CAMPAIGN_DIRECTOR_SURFACE_ID}
      data-a2ui-expanded={expanded ? 'true' : 'false'}
    >
      {props.mode === 'hero' && !showIdleHero ? (
        <h1 className={s.srOnlyHeading}>{props.heroTitle || starterBar?.headline || ''}</h1>
      ) : null}

      {showIdleHero ? (
        <div className={s.heroPanel}>
          <p className={s.heroEyebrow}>{props.heroEyebrow || 'TWINGS'}</p>
          <h1 className={s.heroHeadline}>{props.heroTitle || starterBar?.headline || ''}</h1>
          <p className={s.heroSubtitle}>{props.heroSubtitle || starterBar?.subtitle || ''}</p>

          <form className={s.composerCard} onSubmit={handleComposerSubmit}>
            <textarea
              className={s.composerInput}
              rows={2}
              maxLength={600}
              value={promptText}
              onChange={(e) => setUserPointer('/brief/promptText', e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void runPromptEnrichment(promptText);
                }
              }}
              placeholder={starterBar?.placeholder}
              aria-label={starterBar?.placeholder || '캠페인 목표 입력'}
              data-a2ui-prompt-input="true"
            />

            <div className={s.composerFooter}>
              <div className={s.channelPillsInline}>
                <span className={s.channelLabelInline}>
                  <InstagramReelsBrandIcon size={15} />
                  <span>{isEn ? 'Instagram Reels' : '인스타그램 릴스'}</span>
                </span>
                <span className={s.channelLabelInline}>
                  <TikTokBrandIcon size={15} />
                  <span>{isEn ? 'TikTok' : '틱톡'}</span>
                </span>
              </div>

              {props.canRequest ? (
                <div className={s.composerActions}>
                  {props.hasSavedDraft && props.onResumeDraft ? (
                    <button
                      type="button"
                      className={s.resumeDraftBtn}
                      onClick={props.onResumeDraft}
                      data-home-resume-draft="true"
                    >
                      {isEn ? 'Resume saved brief →' : '작성 중 브리프 이어하기 →'}
                    </button>
                  ) : null}
                  <button
                    type="submit"
                    className="bs-btn"
                    data-variant="solid"
                    data-size="sm"
                    data-home-action="commission"
                    data-a2ui-configure="true"
                  >
                    {starterBar?.submitLabel || (isEn ? 'Configure' : '구성하기')}
                  </button>
                </div>
              ) : null}
            </div>
          </form>

          {starterBar ? (
            <div className={s.starterRow} role="group" aria-label={isEn ? 'Campaign presets' : '캠페인 빠른 시작'}>
              {starterBar.chips
                .filter((chip) => !props.selfStudioClosed || chip.id !== 'own_template')
                .map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  className={s.starterChip}
                  data-active={selectedChip === chip.id ? 'true' : 'false'}
                  data-a2ui-chip={chip.id}
                  aria-expanded="false"
                  onClick={() => applyPresetIntent(chip.id, chip.promptSeed)}
                >
                  <span className={s.starterChipTitle}>{chip.label}</span>
                  <span className={s.starterChipHint}>{chip.hint}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <div
          id="campaign-director-builder"
          className={[s.builderShell, props.mode === 'modal' ? s.builderShellModal : ''].filter(Boolean).join(' ')}
          data-a2ui-builder="true"
        >
          <div className={s.builderTopBar}>
            <form className={s.refineForm} onSubmit={handleComposerSubmit}>
              <input
                type="text"
                className={s.refineInput}
                value={promptText}
                onChange={(e) => setUserPointer('/brief/promptText', e.target.value)}
                placeholder={starterBar?.placeholder}
                aria-label={starterBar?.placeholder || '조건 한 줄 입력'}
                data-a2ui-refine-input="true"
              />
              <button
                type="submit"
                className={s.secondaryPill}
                disabled={directorLoading}
                data-a2ui-refine-submit="true"
              >
                {directorLoading ? (isEn ? 'Applying…' : '반영 중…') : (isEn ? 'Apply' : '조건 반영')}
              </button>
            </form>

            <div className={s.refineActions}>
              <div className={s.presetStrip}>
                {CAMPAIGN_STARTER_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className={s.presetMini}
                    data-active={selectedChip === preset.id ? 'true' : 'false'}
                    onClick={() => applyPresetIntent(preset.id, preset[props.locale].promptSeed)}
                  >
                    {preset[props.locale].label}
                  </button>
                ))}
              </div>

              {props.mode === 'hero' ? (
                <button
                  type="button"
                  className={s.secondaryPill}
                  onClick={() => setExpandedSync(false)}
                  aria-expanded="true"
                  aria-controls="campaign-director-builder"
                  aria-label={isEn ? 'Collapse brief builder' : '구성 화면 접기'}
                >
                  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                    <path d="M2.5 7.5 6 4l3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span>{isEn ? 'Collapse' : '접기'}</span>
                </button>
              ) : null}
            </div>
          </div>

          {directorStatusText || assistantNote ? (
            <div className={[s.statusNotice, directorLoading ? s.statusNoticeLive : ''].filter(Boolean).join(' ')}>
              <span>{directorStatusText || assistantNote}</span>
            </div>
          ) : null}

          <div className={s.workbenchGrid}>
            <div className={s.stepsColumn}>
              {/* Step 1: Goal & Template Route */}
              {goalStep ? (
                <section className={s.stepCard} data-a2ui-step="1">
                  <div className={s.stepHead}>
                    <div className={s.stepMeta}>
                      <h2 className={s.stepTitle}>01. {goalStep.title}</h2>
                      <p className={s.stepSub}>{goalStep.subtitle}</p>
                    </div>
                  </div>

                  <div className={s.fieldStack}>
                    <label className={s.fieldBlock}>
                      <span className={s.fieldLabel}>{isEn ? 'Campaign title' : '캠페인명'}</span>
                      <input
                        ref={titleInputRef}
                        type="text"
                        className={s.textInput}
                        value={title}
                        onChange={(e) => setUserPointer('/brief/title', e.target.value)}
                        placeholder={isEn ? 'e.g. Summer Serum 30 Reels Launch' : '예: 26SS 세럼 론칭 30편 바이럴'}
                        data-a2ui-field="title"
                      />
                    </label>

                    <label className={s.fieldBlock}>
                      <span className={s.fieldLabel}>{isEn ? 'Core objective' : '캠페인 핵심 목적'}</span>
                      <textarea
                        rows={2}
                        className={s.notesTextarea}
                        value={summary}
                        onChange={(e) => setUserPointer('/brief/summary', e.target.value)}
                        placeholder={isEn ? 'Product hook or awareness goal' : '신제품 인지도 확산 / 룩북 시딩 목표'}
                        data-a2ui-field="summary"
                      />
                    </label>
                  </div>

                  <div className={s.fieldBlock}>
                    <span className={s.fieldLabel}>{goalStep.routeLabel}</span>
                    <div className={s.optionGrid2}>
                      {goalStep.routes.map((route) => (
                        <button
                          key={route.id}
                          type="button"
                          className={s.optionCard}
                          data-selected={templateRoute === route.id ? 'true' : 'false'}
                          data-a2ui-route={route.id}
                          onClick={() => setUserPointer('/brief/templateRoute', route.id)}
                        >
                          <div className={s.optionTitleRow}>
                            <span className={s.optionTitle}>{route.title}</span>
                          </div>
                          <p className={s.optionDesc}>{route.desc}</p>
                        </button>
                      ))}
                    </div>
                  </div>

                  {templateRoute === 'twings_curated' ? (
                    <div className={s.fieldBlock}>
                      <span className={s.fieldLabel}>{goalStep.formatLabel}</span>
                      <div className={s.formatGrid}>
                        {goalStep.formats.map((fmt) => {
                          const selected = formatId === fmt.id;
                          return (
                            <button
                              key={fmt.id}
                              type="button"
                              className={s.formatCard}
                              data-selected={selected ? 'true' : 'false'}
                              data-a2ui-format={fmt.id}
                              onClick={() => setUserPointer('/brief/formatId', fmt.id)}
                            >
                              <div className={s.formatThumbFrame}>
                                {selected ? (
                                  <video
                                    key={fmt.videoUrl}
                                    src={fmt.videoUrl}
                                    poster={fmt.posterUrl}
                                    muted
                                    loop
                                    playsInline
                                    autoPlay
                                    className={s.formatThumbMedia}
                                  />
                                ) : (
                                  <img
                                    src={fmt.posterUrl}
                                    alt={fmt.title}
                                    loading="eager"
                                    className={[
                                      s.formatThumbMedia,
                                      fmt.id === 'sakuranbo' ? s.formatThumbMuted : '',
                                    ].filter(Boolean).join(' ')}
                                  />
                                )}
                              </div>
                              <span className={s.formatCardTitle}>{fmt.title}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                </section>
              ) : null}

              {/* Step 2: Instagram Reels + TikTok & Volume */}
              {channelStep ? (
                <section className={s.stepCard} data-a2ui-step="2">
                  <div className={s.stepHead}>
                    <div className={s.stepMeta}>
                      <h2 className={s.stepTitle}>02. {channelStep.title}</h2>
                      <p className={s.stepSub}>{channelStep.subtitle}</p>
                    </div>
                  </div>

                  <div className={s.optionGrid2}>
                    {channelStep.channels.map((ch) => {
                      const active = channels.includes(ch.id);
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          className={s.channelCard}
                          data-selected={active ? 'true' : 'false'}
                          aria-pressed={active}
                          data-a2ui-channel={ch.id}
                          onClick={() => toggleChannel(ch.id)}
                        >
                          <span className={s.channelIconWrap}>
                            {ch.id === 'instagram_reels' ? (
                              <InstagramReelsBrandIcon size={20} />
                            ) : (
                              <TikTokBrandIcon size={20} />
                            )}
                          </span>
                          <span className={s.channelBody}>
                            <span className={s.optionTitle}>{ch.label}</span>
                            <span className={s.optionDesc}>{ch.hint}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className={s.fieldBlock}>
                    <span className={s.fieldLabel}>{channelStep.quantityLabel}</span>
                    <div className={s.volumeRow}>
                      {channelStep.quantityPresets.map((presetQty) => (
                        <button
                          key={presetQty}
                          type="button"
                          className={s.volumePill}
                          data-selected={quantity === presetQty ? 'true' : 'false'}
                          data-a2ui-qty={presetQty}
                          onClick={() => setUserPointer('/brief/quantity', presetQty)}
                        >
                          {presetQty}{isEn ? '' : '편'}
                        </button>
                      ))}
                      <input
                        type="number"
                        min={1}
                        max={500}
                        className={s.volumeCustomInput}
                        value={quantity}
                        onChange={(e) => {
                          const parsed = Number.parseInt(e.target.value, 10);
                          if (Number.isFinite(parsed)) {
                            setUserPointer('/brief/quantity', Math.min(500, Math.max(1, parsed)));
                          }
                        }}
                        aria-label={channelStep.quantityLabel}
                      />
                    </div>
                  </div>
                </section>
              ) : null}

              {/* Step 3: Budget & Target Launch */}
              {budgetStep ? (
                <section className={s.stepCard} data-a2ui-step="3">
                  <div className={s.stepHead}>
                    <div className={s.stepMeta}>
                      <h2 className={s.stepTitle}>03. {budgetStep.title}</h2>
                      <p className={s.stepSub}>{budgetStep.subtitle}</p>
                    </div>
                  </div>

                  <div className={s.budgetGrid}>
                    {budgetStep.budgetOptions.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={s.budgetTile}
                        data-selected={budgetBand === opt.id ? 'true' : 'false'}
                        data-a2ui-budget={opt.id}
                        onClick={() => setUserPointer('/brief/budgetBand', opt.id)}
                      >
                        <span className={s.budgetTitle}>{opt.label}</span>
                        <span className={s.budgetHint}>{opt.hint}</span>
                      </button>
                    ))}
                  </div>

                  <div className={s.fieldGrid2}>
                    <label className={s.fieldBlock}>
                      <span className={s.fieldLabel}>{budgetStep.dueLabel}</span>
                      <input
                        type="date"
                        min={kstTodayIso()}
                        className={s.dateInput}
                        value={dueOn ?? ''}
                        onChange={(e) => setUserPointer('/brief/dueOn', e.target.value || null)}
                        data-a2ui-field="dueOn"
                      />
                    </label>

                    <label className={s.fieldBlock}>
                      <span className={s.fieldLabel}>{isEn ? 'Additional notes (optional)' : '추가 요청 메모 (선택)'}</span>
                      <input
                        type="text"
                        className={s.textInput}
                        value={briefText}
                        onChange={(e) => setUserPointer('/brief/briefText', e.target.value)}
                        placeholder={isEn ? 'Tone, product link, or must-have shots' : '필수 제품 컷, 레퍼런스 링크 또는 톤앤매너'}
                      />
                    </label>
                  </div>
                </section>
              ) : null}

              {/* Step 4: Creator Selection & Contact */}
              {approvalStep ? (
                <section className={s.stepCard} data-a2ui-step="4">
                  <div className={s.stepHead}>
                    <div className={s.stepMeta}>
                      <h2 className={s.stepTitle}>04. {approvalStep.title}</h2>
                      <p className={s.stepSub}>{approvalStep.subtitle}</p>
                    </div>
                  </div>

                  <div className={s.optionGrid2}>
                    {approvalStep.modes.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={s.optionCard}
                        data-selected={selectionMode === m.id ? 'true' : 'false'}
                        data-a2ui-selection={m.id}
                        onClick={() => setUserPointer('/brief/selectionMode', m.id)}
                      >
                        <div className={s.optionTitleRow}>
                          <span className={s.optionTitle}>{m.title}</span>
                        </div>
                        <p className={s.optionDesc}>{m.desc}</p>
                      </button>
                    ))}
                  </div>

                  <div className={s.fieldGrid2}>
                    <label className={s.fieldBlock}>
                      <span className={s.fieldLabel}>{isEn ? 'Contact person' : '담당자 성함'}</span>
                      <input
                        type="text"
                        className={s.textInput}
                        value={contactName}
                        onChange={(e) => setUserPointer('/brief/contactName', e.target.value)}
                        placeholder={isEn ? 'Your name' : '담당자명'}
                      />
                    </label>

                    <label className={s.fieldBlock}>
                      <span className={s.fieldLabel}>{isEn ? 'Reply email or phone' : '회신 이메일 · 연락처'}</span>
                      <input
                        ref={contactInputRef}
                        type="text"
                        className={s.textInput}
                        value={contactValue}
                        onChange={(e) => setUserPointer('/brief/contactValue', e.target.value)}
                        placeholder="team@brand.com"
                        data-a2ui-field="contactValue"
                      />
                    </label>
                  </div>
                </section>
              ) : null}
            </div>

            {/* Sticky Live Brief Summary */}
            {summaryCard ? (
              <aside className={s.summaryCard} aria-label={summaryCard.title} data-a2ui-summary="true">
                <h2 className={s.summaryTitle}>{summaryCard.title}</h2>

                <dl className={s.summaryList}>
                  <div className={s.summaryRow}>
                    <dt className={s.summaryTerm}>{isEn ? 'Title' : '캠페인명'}</dt>
                    <dd className={s.summaryVal} data-a2ui-summary-field="title">
                      {title || (isEn ? 'Untitled' : '미입력')}
                    </dd>
                  </div>
                  <div className={s.summaryRow}>
                    <dt className={s.summaryTerm}>{isEn ? 'Template' : '템플릿 방식'}</dt>
                    <dd className={s.summaryVal} data-a2ui-summary-field="route">
                      {activeRouteLabel}
                    </dd>
                  </div>
                  {templateRoute === 'twings_curated' ? (
                    <div className={s.summaryRow}>
                      <dt className={s.summaryTerm}>{isEn ? 'Format' : '참고 포맷'}</dt>
                      <dd className={s.summaryVal} data-a2ui-summary-field="format">
                        {activeFormatMeta[props.locale].title}
                      </dd>
                    </div>
                  ) : null}
                  <div className={s.summaryRow}>
                    <dt className={s.summaryTerm}>{isEn ? 'Channels' : '배포 채널'}</dt>
                    <dd className={s.summaryVal} data-a2ui-summary-field="channels">
                      {channelSummaryText}
                    </dd>
                  </div>
                  <div className={s.summaryRow}>
                    <dt className={s.summaryTerm}>{isEn ? 'Volume' : '희망 수량'}</dt>
                    <dd
                      className={[s.summaryVal, props.mode === 'modal' && !quantityConfirmed ? s.summaryValMuted : ''].filter(Boolean).join(' ')}
                      data-a2ui-summary-field="quantity"
                    >
                      {props.mode === 'modal' && !quantityConfirmed
                        ? isEn
                          ? `Select (${quantity} default)`
                          : `선택 전 (기본 ${quantity}편)`
                        : `${quantity}${isEn ? ' videos' : '편'}`}
                    </dd>
                  </div>
                  <div className={s.summaryRow}>
                    <dt className={s.summaryTerm}>{isEn ? 'Budget' : '예산 범위'}</dt>
                    <dd
                      className={[s.summaryVal, !budgetConfirmed ? s.summaryValMuted : ''].filter(Boolean).join(' ')}
                      data-a2ui-summary-field="budget"
                    >
                      {activeBudgetLabel}
                    </dd>
                  </div>
                  <div className={s.summaryRow}>
                    <dt className={s.summaryTerm}>{isEn ? 'Approval' : '승인 방식'}</dt>
                    <dd className={s.summaryVal} data-a2ui-summary-field="selection">
                      {activeSelectionLabel}
                    </dd>
                  </div>
                  <div className={s.summaryRow}>
                    <dt className={s.summaryTerm}>{isEn ? 'Target date' : '희망 일정'}</dt>
                    <dd
                      className={[s.summaryVal, !dueConfirmed ? s.summaryValMuted : ''].filter(Boolean).join(' ')}
                      data-a2ui-summary-field="dueOn"
                    >
                      {dueOn ? dueOn.replace(/-/g, '.') : isEn ? 'Flexible (undecided)' : '일정 미정'}
                    </dd>
                  </div>
                </dl>

                <p className={s.summaryNote}>{summaryCard.expectationNote}</p>

                {errorMsg ? (
                  <p className={s.errorBox} role="alert">
                    {errorMsg}
                  </p>
                ) : null}

                {props.canRequest ? (
                  <button
                    type="button"
                    className={`bs-btn ${s.submitBtn}`}
                    data-variant="solid"
                    data-size="md"
                    disabled={submitting}
                    onClick={() => void handleFinalSubmit()}
                    data-a2ui-submit="true"
                    data-home-action={props.mode === 'modal' ? 'commission' : undefined}
                  >
                    {submitting ? summaryCard.submittingLabel : summaryCard.submitLabel}
                  </button>
                ) : null}
              </aside>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
