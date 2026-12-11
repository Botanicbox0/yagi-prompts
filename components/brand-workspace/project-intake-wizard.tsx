'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  INTAKE_ASPECT_RATIOS,
  INTAKE_BUDGET_BANDS,
  INTAKE_CAMPAIGN_MODES,
  INTAKE_CHANNELS,
  INTAKE_CONTACT_CHANNELS,
  INTAKE_FORMAT_STYLES,
  INTAKE_PARTICIPANT_MIXES,
  INTAKE_PARTICIPANT_SCALES,
  INTAKE_PAYOUT_MODELS,
  INTAKE_REVIEW_TIMINGS,
  INTAKE_SELECTION_MODES,
  INTAKE_TRACK_IDS,
  budgetKrwFromIntakeBand,
  extractIntakeSuggestions,
  extractTextFromBriefFile,
  normalizeClientHttpsUrl,
  objectiveFromIntakeBrief,
  parseAllowedIntakeTrack,
  productionModeForIntakeTrack,
  type IntakeAspectRatio,
  type IntakeBudgetBand,
  type IntakeBrief,
  type IntakeCampaignMode,
  type IntakeChannel,
  type IntakeContactChannel,
  type IntakeFormatStyle,
  type IntakeParticipantMix,
  type IntakeParticipantScale,
  type IntakePayoutModel,
  type IntakeReviewTiming,
  type IntakeSelectionMode,
  type IntakeTrackId,
} from '@/lib/brands/workspace/intake-brief';
import type { IntakeBriefCopy } from '@/messages/intake-brief';
import type { CampaignOpsV2Copy } from '@/messages/campaign-ops-v2';
import {
  MeetingScheduler,
  type PendingMeetingSelection,
} from '@/components/brand-workspace/meetings/meeting-scheduler';
import { interpolate } from '@/lib/i18n/format';
import styles from './project-intake-wizard.module.css';

export const INTAKE_DRAFT_KEY_PREFIX = 'twings_project_intake_draft_v1:';

const UPLOADABLE_ATTACHMENT_CAPS: Record<string, number> = {
  'image/jpeg': 15 * 1024 * 1024,
  'image/png': 15 * 1024 * 1024,
  'image/webp': 15 * 1024 * 1024,
  'video/mp4': 50_000_000,
  'video/webm': 50_000_000,
  'application/pdf': 20 * 1024 * 1024,
};

type StepKey = 'what' | 'materials' | 'terms';
const STEP_ORDER: readonly StepKey[] = ['what', 'materials', 'terms'];

interface ReferenceRow {
  url: string;
  note: string;
}

interface StudioAssetPick {
  id: string;
  name: string;
  kind: 'image' | 'video' | 'audio';
  thumbUrl: string | null;
  url: string;
}

interface DraftState {
  step: StepKey;
  track: IntakeTrackId;
  campaignMode: IntakeCampaignMode;
  participantMix: IntakeParticipantMix;
  selectionMode: IntakeSelectionMode;
  participantCap: string;
  formatStyle: IntakeFormatStyle;
  participantScale: IntakeParticipantScale;
  payoutModel: IntakePayoutModel;
  baseFeeHintKrw: string;
  viewBonusCapKrw: string;
  settlementWindowDays: number;
  reviewTiming: IntakeReviewTiming;
  freestyleGuidelinesText: string;
  templateExpectedCreators: string;
  templateUsageScope: string;
  budgetNote: string;
  title: string;
  summary: string;
  briefText: string;
  references: ReferenceRow[];
  studioAssetIds: string[];
  deliverableKind: string;
  duration: string;
  aspectRatios: IntakeAspectRatio[];
  quantity: string;
  channels: IntakeChannel[];
  startsOn: string;
  dueOn: string;
  budgetBand: IntakeBudgetBand;
  contactName: string;
  contactChannel: IntakeContactChannel;
  contactValue: string;
  approver: string;
}

const FORMAT_STYLE_MEDIA: Record<Exclude<IntakeFormatStyle, 'custom'>, string> = {
  wearable_look: '/reel/brands/house-runway-1080p.jpg',
  product_closeup: '/reel/landing/v7/rx-beauty-orig.jpg',
  trend_challenge: '/reel/campaigns/retro-phone-01.jpg',
  story_interview: '/reel/brands/studio-editorial-blue-1080p.jpg',
};

function initialDraft(
  defaultTrack: IntakeTrackId,
  initialMix?: IntakeParticipantMix,
  initialPreset?: IntakeFormatStyle,
  initialMode?: IntakeCampaignMode,
): DraftState {
  return {
    step: 'what',
    track: defaultTrack,
    campaignMode: initialMode ?? 'locked_format',
    participantMix: initialMix ?? 'mixed',
    selectionMode: 'brand_picks',
    participantCap: '30',
    formatStyle: initialPreset ?? 'wearable_look',
    participantScale: 'undecided',
    payoutModel: 'flat',
    baseFeeHintKrw: '',
    viewBonusCapKrw: '',
    settlementWindowDays: 7,
    reviewTiming: 'post_publish',
    freestyleGuidelinesText: '',
    templateExpectedCreators: '',
    templateUsageScope: '',
    budgetNote: '',
    title: '',
    summary: '',
    briefText: '',
    references: [{ url: '', note: '' }],
    studioAssetIds: [],
    deliverableKind: '',
    duration: '',
    aspectRatios: ['9:16'],
    quantity: '',
    channels: initialPreset ? ['instagram_reels', 'tiktok'] : defaultTrack === 'creator_campaign' ? ['instagram_reels', 'tiktok'] : [],
    startsOn: '',
    dueOn: '',
    budgetBand: 'undecided',
    contactName: '',
    contactChannel: 'email',
    contactValue: '',
    approver: '',
  };
}

function resolveInitialTrack(raw: string | undefined, allowTemplate: boolean): IntakeTrackId {
  return parseAllowedIntakeTrack(raw, allowTemplate) ?? 'creator_campaign';
}

function ratioText(copy: IntakeBriefCopy, ratio: IntakeAspectRatio): string {
  if (ratio === '9:16') return copy.ratios.r9x16;
  if (ratio === '4:5') return copy.ratios.r4x5;
  if (ratio === '1:1') return copy.ratios.r1x1;
  return copy.ratios.r16x9;
}

async function uploadWorkspaceAttachment(projectId: string, file: File): Promise<string | null> {
  const cap = UPLOADABLE_ATTACHMENT_CAPS[file.type];
  if (!cap || file.size <= 0 || file.size > cap) return null;
  const reserveRes = await fetch('/api/brand-workspace', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      operation: 'attachment.reserve',
      input: {
        projectId,
        purpose: 'workspace',
        requestId: crypto.randomUUID(),
        name: file.name.replace(/[\\/<>:"|?*]/g, '_').slice(0, 160),
        mime: file.type,
        sizeBytes: file.size,
      },
    }),
  });
  const reserved = (await reserveRes.json().catch(() => null)) as
    | { ok?: boolean; id?: string; direct?: boolean; url?: string }
    | null;
  if (!reserveRes.ok || !reserved?.ok || !reserved.id) return null;

  const putUrl = reserved.direct && reserved.url ? reserved.url : `/api/brand-workspace/attachments/${reserved.id}`;
  const putRes = await fetch(putUrl, {
    method: reserved.direct ? 'PUT' : 'POST',
    headers: { 'Content-Type': file.type },
    body: file,
  });
  if (!putRes.ok) return null;

  const completeRes = await fetch('/api/brand-workspace', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      operation: 'attachment.complete',
      input: { id: reserved.id },
    }),
  });
  const completed = (await completeRes.json().catch(() => null)) as { ok?: boolean } | null;
  return completeRes.ok && completed?.ok ? reserved.id : null;
}

export function ProjectIntakeWizard({
  copy,
  locale = 'ko',
  organizations,
  initialTrack,
  selfStudioClosed = false,
  opsStart = false,
  initialPreset,
  initialMix,
  initialMode,
  initialAssets,
  opsV2Copy,
}: {
  copy: IntakeBriefCopy;
  locale?: 'ko' | 'en';
  organizations: Array<{ id: string; name: string }>;
  initialTrack?: string;
  /** True for non-subscribing commissioned clients (`self_studio` denied): hides `template_build`. */
  selfStudioClosed?: boolean;
  /** True only on `&start=ops` when Campaign Ops C1 is open for the selected org. */
  opsStart?: boolean;
  initialPreset?: IntakeFormatStyle;
  initialMix?: IntakeParticipantMix;
  initialMode?: IntakeCampaignMode;
  initialAssets?: StudioAssetPick[];
  opsV2Copy?: { intake: CampaignOpsV2Copy['intake']; meetings: CampaignOpsV2Copy['meetings'] };
}) {
  const router = useRouter();
  const [organizationId, setOrganizationId] = useState(organizations[0]?.id ?? '');
  const availableTracks = useMemo(
    () => INTAKE_TRACK_IDS.filter((t) => (selfStudioClosed ? t !== 'template_build' : true)),
    [selfStudioClosed],
  );
  const opsRequestedTrack = opsStart ? parseAllowedIntakeTrack(initialTrack, !selfStudioClosed) : null;
  const defaultTrack = resolveInitialTrack(initialTrack, !selfStudioClosed);
  const [draft, setDraft] = useState<DraftState>(() =>
    initialDraft(defaultTrack, initialMix, initialPreset, initialMode),
  );
  const [bookMeeting, setBookMeeting] = useState(false);
  const [pendingMeeting, setPendingMeeting] = useState<PendingMeetingSelection | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [extractedFileTexts, setExtractedFileTexts] = useState<Record<string, string>>({});
  const [hasSavedDraft, setHasSavedDraft] = useState(false);
  const [autofillBusy, setAutofillBusy] = useState(false);
  const [autofillMessage, setAutofillMessage] = useState<string | null>(null);
  const [studioAssets, setStudioAssets] = useState<StudioAssetPick[]>(initialAssets ?? []);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const requestIdRef = useRef<string | null>(null);

  const storageKey = `${INTAKE_DRAFT_KEY_PREFIX}${organizationId}`;
  const [activeStorageKey, setActiveStorageKey] = useState<string>(storageKey);
  const activeKeyRef = useRef<string>(storageKey);

  const clearOpsDrafts = useCallback(() => {
    if (!organizationId || typeof window === 'undefined') return;
    for (const trackId of INTAKE_TRACK_IDS) {
      try {
        window.localStorage.removeItem(`${storageKey}:ops:${trackId}`);
      } catch {}
    }
  }, [organizationId, storageKey]);

  // Restore saved browser draft for this organization on mount / org switch.
  useEffect(() => {
    if (!organizationId || typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(storageKey);
      const parsed = raw ? (JSON.parse(raw) as Partial<DraftState>) : null;
      const savedTrack =
        parsed && typeof parsed === 'object' && parsed.track && availableTracks.includes(parsed.track)
          ? parsed.track
          : null;

      if (opsStart && opsRequestedTrack) {
        const opsKey = `${storageKey}:ops:${opsRequestedTrack}`;
        if (savedTrack === opsRequestedTrack && parsed && typeof parsed === 'object') {
          try {
            window.localStorage.removeItem(opsKey);
          } catch {}
          activeKeyRef.current = storageKey;
          setActiveStorageKey(storageKey);
          setDraft((prev) => ({
            ...prev,
            ...parsed,
            track: savedTrack,
            ...(initialMix ? { participantMix: initialMix } : {}),
            ...(initialPreset ? { formatStyle: initialPreset } : {}),
          }));
          setHasSavedDraft(true);
          return;
        }
        // Main draft is absent or a different track: isolate this ops request under :ops:<track>.
        activeKeyRef.current = opsKey;
        setActiveStorageKey(opsKey);
        const opsRaw = window.localStorage.getItem(opsKey);
        const opsParsed = opsRaw ? (JSON.parse(opsRaw) as Partial<DraftState>) : null;
        if (opsParsed && typeof opsParsed === 'object') {
          setDraft({
            ...initialDraft(opsRequestedTrack, initialMix, initialPreset, initialMode),
            ...opsParsed,
            track: opsRequestedTrack,
            ...(initialMix ? { participantMix: initialMix } : {}),
            ...(initialPreset ? { formatStyle: initialPreset } : {}),
            ...(initialMode ? { campaignMode: initialMode } : {}),
          });
          setHasSavedDraft(true);
        } else {
          setDraft(initialDraft(opsRequestedTrack, initialMix, initialPreset, initialMode));
          setHasSavedDraft(false);
        }
        return;
      }

      activeKeyRef.current = storageKey;
      setActiveStorageKey(storageKey);
      if (!raw || !parsed || typeof parsed !== 'object') {
        setHasSavedDraft(false);
        return;
      }
      setDraft((prev) => ({
        ...prev,
        ...parsed,
        track: savedTrack ?? prev.track,
      }));
      setHasSavedDraft(true);
    } catch {
      // Ignore corrupt storage entries.
    }
  }, [organizationId, storageKey, availableTracks, opsStart, opsRequestedTrack, initialMix, initialPreset]);

  // Persist draft edits automatically.
  useEffect(() => {
    if (!organizationId || typeof window === 'undefined') return;
    const meaningful = Boolean(
      draft.title.trim() ||
        draft.summary.trim() ||
        draft.briefText.trim() ||
        draft.contactName.trim() ||
        draft.contactValue.trim(),
    );
    if (!meaningful) return;
    const targetKey = activeKeyRef.current || activeStorageKey;
    try {
      window.localStorage.setItem(targetKey, JSON.stringify(draft));
      setHasSavedDraft(true);
    } catch {
      // Ignore storage quota errors.
    }
  }, [draft, organizationId, activeStorageKey]);

  // Load Brand Asset Hub items so the client can pick existing packshots/logos in Step 2.
  useEffect(() => {
    if (initialAssets !== undefined || !organizationId || typeof window === 'undefined') return;
    let active = true;
    void fetch(`/api/brand-studio?organizationId=${encodeURIComponent(organizationId)}`, {
      headers: { Accept: 'application/json' },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { ok?: boolean; assets?: StudioAssetPick[] } | null) => {
        if (active && data?.ok && Array.isArray(data.assets)) {
          setStudioAssets(data.assets);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [initialAssets, organizationId]);

  const update = useCallback(<K extends keyof DraftState>(key: K, value: DraftState[K]) => {
    requestIdRef.current = null;
    setError(null);
    setDraft((prev) => ({ ...prev, [key]: value }));
  }, []);

  const clearSavedDraft = () => {
    const targetKey = activeKeyRef.current || activeStorageKey;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(targetKey);
        if (targetKey === storageKey) clearOpsDrafts();
      } catch {}
    }
    setDraft(initialDraft(opsStart && opsRequestedTrack ? opsRequestedTrack : defaultTrack, initialMix, initialPreset));
    setFiles([]);
    setExtractedFileTexts({});
    setHasSavedDraft(false);
    setAutofillMessage(null);
    setError(null);
  };

  const applySuggestionsFromText = useCallback(
    (combinedText: string) => {
      const found = extractIntakeSuggestions(combinedText);
      if (found.matchedFields.length === 0) {
        setAutofillMessage(copy.fields.autofillNone);
        return;
      }
      setDraft((prev) => ({
        ...prev,
        title: prev.title.trim() ? prev.title : (found.title ?? prev.title),
        summary: prev.summary.trim() ? prev.summary : (found.summary ?? prev.summary),
        duration: prev.duration.trim() ? prev.duration : (found.duration ?? prev.duration),
        aspectRatios: found.aspectRatios && found.aspectRatios.length > 0 ? found.aspectRatios : prev.aspectRatios,
        quantity: prev.quantity.trim() ? prev.quantity : found.quantity !== undefined ? String(found.quantity) : prev.quantity,
        channels: found.channels && found.channels.length > 0 ? [...new Set([...prev.channels, ...found.channels])] : prev.channels,
        startsOn: prev.startsOn || found.startsOn || '',
        dueOn: prev.dueOn || found.dueOn || '',
        budgetBand: prev.budgetBand !== 'undecided' ? prev.budgetBand : (found.budgetBand ?? prev.budgetBand),
        contactChannel: prev.contactValue.trim() ? prev.contactChannel : (found.contactChannel ?? prev.contactChannel),
        contactValue: prev.contactValue.trim() ? prev.contactValue : (found.contactValue ?? prev.contactValue),
      }));
      setAutofillMessage(interpolate(copy.fields.autofillDone, { count: found.matchedFields.length }));
    },
    [copy.fields.autofillDone, copy.fields.autofillNone],
  );

  const handlePickedFiles = async (picked: File[]) => {
    if (!picked.length) return;
    setError(null);
    const nextFiles = [...files, ...picked].slice(0, 10);
    setFiles(nextFiles);
    setAutofillBusy(true);
    try {
      const texts: Record<string, string> = { ...extractedFileTexts };
      for (const file of picked) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const extracted = await extractTextFromBriefFile(file.name, file.type, bytes);
        if (extracted) texts[file.name] = extracted;
      }
      setExtractedFileTexts(texts);
      const mergedText = [draft.briefText, ...Object.values(texts)].filter(Boolean).join('\n\n');
      if (mergedText.trim()) {
        // If briefText was empty and we extracted text from a non-PDF doc (e.g. DOCX/PPTX/TXT), populate briefText too so nothing is lost.
        const docOnlyText = Object.values(texts).filter(Boolean).join('\n\n').slice(0, 8000);
        if (!draft.briefText.trim() && docOnlyText) {
          setDraft((prev) => ({ ...prev, briefText: docOnlyText }));
        }
        applySuggestionsFromText(mergedText);
      }
    } finally {
      setAutofillBusy(false);
    }
  };

  const runManualAutofill = () => {
    const mergedText = [draft.briefText, ...Object.values(extractedFileTexts)].filter(Boolean).join('\n\n');
    applySuggestionsFromText(mergedText);
  };

  const validateStep = (target: StepKey): string | null => {
    if (target === 'what') {
      if (draft.title.trim().length < 3) return copy.errors.titleShort;
      if (draft.summary.trim().length < 3) return copy.errors.summaryShort;
    }
    if (target === 'materials') {
      for (const ref of draft.references) {
        if (ref.url.trim() && !normalizeClientHttpsUrl(ref.url.trim())) {
          return copy.errors.badReferenceUrl;
        }
      }
    }
    if (target === 'terms') {
      if (draft.startsOn && draft.dueOn && draft.dueOn < draft.startsOn) {
        return copy.errors.dueBeforeStart;
      }
      if (!draft.contactName.trim() || !draft.contactValue.trim()) {
        return copy.errors.contactRequired;
      }
    }
    return null;
  };

  const goStep = (next: StepKey) => {
    const currentIdx = STEP_ORDER.indexOf(draft.step);
    const nextIdx = STEP_ORDER.indexOf(next);
    if (nextIdx > currentIdx) {
      for (let i = currentIdx; i < nextIdx; i += 1) {
        const problem = validateStep(STEP_ORDER[i]!);
        if (problem) {
          setError(problem);
          return;
        }
      }
    }
    setError(null);
    update('step', next);
  };

  const submitBrief = async () => {
    if (submitting) return;
    for (const step of STEP_ORDER) {
      const problem = validateStep(step);
      if (problem) {
        update('step', step);
        setError(problem);
        return;
      }
    }
    const cleanReferences = draft.references
      .filter((r) => r.url.trim().length > 0)
      .map((r) => ({ url: normalizeClientHttpsUrl(r.url.trim())!, note: r.note.trim().slice(0, 500) }));

    const qtyNum = draft.quantity.trim() ? Number(draft.quantity.trim()) : null;
    const parsedQty = qtyNum !== null && Number.isInteger(qtyNum) && qtyNum >= 1 && qtyNum <= 500 ? qtyNum : null;

    const mergedNotes = [
      draft.briefText.trim(),
      ...Object.entries(extractedFileTexts)
        .filter(([name]) => !UPLOADABLE_ATTACHMENT_CAPS[files.find((f) => f.name === name)?.type ?? ''])
        .map(([, content]) => content.trim()),
    ]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 8000);

    const capInt = draft.participantCap.trim() ? Number.parseInt(draft.participantCap.trim(), 10) : null;
    const baseFeeInt = draft.baseFeeHintKrw.trim() ? Number.parseInt(draft.baseFeeHintKrw.replace(/[,\s]/g, ''), 10) : null;
    const bonusCapInt = draft.viewBonusCapKrw.trim() ? Number.parseInt(draft.viewBonusCapKrw.replace(/[,\s]/g, ''), 10) : null;
    const expectedCreatorsInt = draft.templateExpectedCreators.trim()
      ? Number.parseInt(draft.templateExpectedCreators.trim(), 10)
      : null;
    const freestyleGuidelines = draft.freestyleGuidelinesText
      .split('\n')
      .map((line) => line.trim().slice(0, 160))
      .filter(Boolean)
      .slice(0, 12);

    const intakeBrief: IntakeBrief = {
      version: 1,
      track: draft.track,
      summary: draft.summary.trim().slice(0, 500),
      briefText: mergedNotes,
      briefFileNames: files.map((f) => f.name.slice(0, 160)).slice(0, 10),
      briefAttachmentIds: [],
      studioAssetIds: draft.studioAssetIds.slice(0, 20),
      deliverables: {
        kind: draft.deliverableKind.trim().slice(0, 120),
        duration: draft.duration.trim().slice(0, 60),
        aspectRatios: draft.aspectRatios,
        quantity: parsedQty,
        channels: draft.channels,
      },
      schedule: {
        startsOn: draft.startsOn || null,
        dueOn: draft.dueOn || null,
      },
      budgetBand: draft.budgetBand,
      ...(draft.budgetNote.trim() ? { budgetNote: draft.budgetNote.trim().slice(0, 200) } : {}),
      contact: {
        name: draft.contactName.trim().slice(0, 80),
        channel: draft.contactChannel,
        value: draft.contactValue.trim().slice(0, 160),
        approver: draft.approver.trim().slice(0, 120),
      },
      ...(draft.track === 'creator_campaign'
        ? {
            campaign: {
              campaignMode: draft.campaignMode,
              participantMix: draft.participantMix,
              selectionMode: draft.selectionMode,
              ...(draft.selectionMode === 'open_ugc' && capInt && capInt >= 1 && capInt <= 5000
                ? { participantCap: capInt }
                : {}),
              formatStyle: draft.formatStyle,
              participantScale: draft.participantScale,
              payoutModel: draft.payoutModel,
              ...(draft.payoutModel !== 'per_view' && baseFeeInt !== null && Number.isFinite(baseFeeInt) && baseFeeInt >= 0
                ? { baseFeeHintKrw: baseFeeInt }
                : {}),
              ...(draft.payoutModel !== 'flat' && bonusCapInt !== null && Number.isFinite(bonusCapInt) && bonusCapInt >= 0
                ? { viewBonusCapKrw: bonusCapInt }
                : {}),
              settlementWindowDays:
                draft.payoutModel === 'flat' ? 7 : Math.min(14, Math.max(7, draft.settlementWindowDays || 7)),
              reviewTiming: draft.reviewTiming,
              ...(freestyleGuidelines.length > 0 ? { freestyleGuidelines } : {}),
            },
          }
        : {}),
      ...(draft.track === 'template_build'
        ? {
            templatePass: {
              ...(expectedCreatorsInt !== null && Number.isFinite(expectedCreatorsInt) && expectedCreatorsInt >= 1
                ? { expectedCreators: expectedCreatorsInt }
                : {}),
              usageScope: draft.templateUsageScope.trim().slice(0, 500),
            },
          }
        : {}),
    };

    if (!requestIdRef.current) requestIdRef.current = crypto.randomUUID();
    setSubmitting(true);
    setError(null);

    const audienceSummary =
      draft.track === 'creator_campaign'
        ? `${copy.campaignOptions.participantMix[draft.participantMix].title} · ${copy.campaignOptions.participantScale[draft.participantScale]}`
        : '';

    try {
      const response = await fetch('/api/brand-workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'project.create',
          input: {
            organizationId,
            requestId: requestIdRef.current,
            title: draft.title.trim().slice(0, 120),
            objective: objectiveFromIntakeBrief(intakeBrief),
            audience: audienceSummary,
            budgetKrw: budgetKrwFromIntakeBand(intakeBrief.budgetBand),
            budgetTaxBasis: 'unspecified',
            startsOn: intakeBrief.schedule.startsOn,
            endsOn: intakeBrief.schedule.dueOn,
            productionMode: productionModeForIntakeTrack(intakeBrief.track),
            referenceLinks: cleanReferences,
            intakeBrief,
          },
        }),
      });
      const result = (await response.json().catch(() => null)) as { ok?: boolean; id?: string } | null;
      if (!response.ok || !result?.ok || !result.id) {
        setError(copy.errors.submitFailed);
        setSubmitting(false);
        return;
      }

      const projectId = result.id;
      const uploadedIds: string[] = [];
      for (const file of files) {
        const attId = await uploadWorkspaceAttachment(projectId, file).catch(() => null);
        if (attId) uploadedIds.push(attId);
      }
      if (uploadedIds.length > 0) {
        await fetch('/api/brand-workspace', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            operation: 'intake.attachFiles',
            input: { projectId, attachmentIds: uploadedIds },
          }),
        }).catch(() => {});
      }

      if (opsStart && bookMeeting && pendingMeeting) {
        await fetch('/api/brand-meetings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'create',
            input: {
              organizationId,
              projectId,
              contactName: pendingMeeting.contactName,
              contactEmail: pendingMeeting.contactEmail,
              contactPhone: pendingMeeting.contactPhone,
              region: pendingMeeting.region,
              format: pendingMeeting.format,
              startsAt: pendingMeeting.startsAt,
              topic: pendingMeeting.topic || draft.title.trim(),
              budgetHint: pendingMeeting.budgetHint || draft.budgetNote.trim(),
            },
          }),
        }).catch(() => {});
      }

      if (typeof window !== 'undefined') {
        const targetKey = activeKeyRef.current || activeStorageKey;
        try {
          window.localStorage.removeItem(targetKey);
          if (targetKey === storageKey) clearOpsDrafts();
        } catch {}
      }
      router.push(`/brand/rooms/${projectId}?organizationId=${encodeURIComponent(organizationId)}`);
      router.refresh();
    } catch {
      setError(copy.errors.submitFailed);
      setSubmitting(false);
    }
  };

  const toggleRatio = (ratio: IntakeAspectRatio) => {
    update(
      'aspectRatios',
      draft.aspectRatios.includes(ratio)
        ? draft.aspectRatios.filter((r) => r !== ratio)
        : [...draft.aspectRatios, ratio],
    );
  };

  const toggleChannel = (channel: IntakeChannel) => {
    update(
      'channels',
      draft.channels.includes(channel)
        ? draft.channels.filter((c) => c !== channel)
        : [...draft.channels, channel],
    );
  };

  const toggleAsset = (assetId: string) => {
    update(
      'studioAssetIds',
      draft.studioAssetIds.includes(assetId)
        ? draft.studioAssetIds.filter((id) => id !== assetId)
        : [...draft.studioAssetIds, assetId],
    );
  };

  return (
    <div className={styles.wizard} data-project-intake data-intake-step={draft.step} data-wizard-organization={organizationId}>
      <div className={styles.topBar}>
        <nav className={styles.stepNav} aria-label={copy.stepsLabel}>
          <ol className={styles.stepList}>
            {STEP_ORDER.map((key) => {
              const active = draft.step === key;
              return (
                <li key={key} data-current={active ? 'true' : undefined}>
                  <button
                    type="button"
                    className={`${styles.stepButton}${active ? ` ${styles.stepButtonActive}` : ''}`}
                    aria-current={active ? 'step' : undefined}
                    onClick={() => goStep(key)}
                    data-intake-step-tab={key}
                  >
                    {copy.steps[key]}
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
        {hasSavedDraft ? (
          <div className="bw-row" data-intake-draft-status>
            <span className="bw-muted">{copy.draftSaved}</span>
            <button type="button" className="bw-button" onClick={clearSavedDraft} data-intake-clear-draft>
              {copy.clearDraft}
            </button>
          </div>
        ) : null}
      </div>

      {organizations.length > 1 ? (
        <div className="bw-panel bw-form">
          <label>
            {copy.fields.organization}
            <select value={organizationId} onChange={(e) => setOrganizationId(e.target.value)}>
              {organizations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}

      {draft.step === 'what' ? (
        <section className="bw-panel bw-form" data-intake-panel="what">
          <fieldset className="bw-fieldset">
            <legend>{copy.tracksLabel}</legend>
            <div className={styles.trackGrid} role="radiogroup" aria-label={copy.tracksLabel}>
              {availableTracks.map((trackId) => {
                const active = draft.track === trackId;
                return (
                  <button
                    key={trackId}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`${styles.trackCard}${active ? ` ${styles.trackCardActive}` : ''}`}
                    data-active={active ? 'true' : undefined}
                    data-intake-track={trackId}
                    onClick={() => update('track', trackId)}
                  >
                    <h3 className={styles.trackCardTitle}>{copy.tracks[trackId].title}</h3>
                    <p className={styles.trackCardLine}>{copy.tracks[trackId].line}</p>
                  </button>
                );
              })}
            </div>
          </fieldset>

          {draft.track === 'creator_campaign' ? (
            <div className={styles.campaignBox} data-intake-campaign-options="">
              <div className={styles.campaignBoxHead}>
                <strong className={styles.campaignBoxTitle}>{copy.campaignOptions.sectionTitle}</strong>
                <p className={styles.campaignBoxNote}>{copy.campaignOptions.reassurance}</p>
              </div>

              {opsV2Copy ? (
                <fieldset className="bw-fieldset" data-intake-campaign-modes="">
                  <legend>{opsV2Copy.intake.campaignModesTitle}</legend>
                  <p className="bw-muted">{opsV2Copy.intake.campaignModesHint}</p>
                  <div className={styles.optionGridThree} role="radiogroup" aria-label={opsV2Copy.intake.campaignModesTitle}>
                    {INTAKE_CAMPAIGN_MODES.map((modeId) => {
                      const active = draft.campaignMode === modeId;
                      return (
                        <button
                          key={modeId}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`${styles.optionCard}${active ? ` ${styles.optionCardActive}` : ''}`}
                          data-active={active ? 'true' : undefined}
                          data-intake-campaign-mode={modeId}
                          onClick={() => update('campaignMode', modeId)}
                        >
                          <div className={styles.optionCardHead}>
                            <h4 className={styles.optionCardTitle}>{opsV2Copy.intake.campaignModes[modeId].title}</h4>
                            <span className={styles.optionMark} aria-hidden="true" />
                          </div>
                          <p className={styles.optionCardLine}>{opsV2Copy.intake.campaignModes[modeId].desc}</p>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              ) : null}

              <fieldset className="bw-fieldset">
                <legend>{copy.campaignOptions.participantMixLabel}</legend>
                <div className={styles.optionGridThree} role="radiogroup" aria-label={copy.campaignOptions.participantMixLabel}>
                  {INTAKE_PARTICIPANT_MIXES.map((mixId) => {
                    const active = draft.participantMix === mixId;
                    return (
                      <button
                        key={mixId}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`${styles.optionCard}${active ? ` ${styles.optionCardActive}` : ''}`}
                        data-active={active ? 'true' : undefined}
                        data-intake-mix={mixId}
                        onClick={() => update('participantMix', mixId)}
                      >
                        <div className={styles.optionCardHead}>
                          <h4 className={styles.optionCardTitle}>{copy.campaignOptions.participantMix[mixId].title}</h4>
                          <span className={styles.optionMark} aria-hidden="true" />
                        </div>
                        <p className={styles.optionCardLine}>{copy.campaignOptions.participantMix[mixId].line}</p>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <fieldset className="bw-fieldset">
                <legend>{copy.campaignOptions.selectionModeLabel}</legend>
                <div className={styles.optionGridThree} role="radiogroup" aria-label={copy.campaignOptions.selectionModeLabel}>
                  {INTAKE_SELECTION_MODES.map((modeId) => {
                    const active = draft.selectionMode === modeId;
                    return (
                      <button
                        key={modeId}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`${styles.optionCard}${active ? ` ${styles.optionCardActive}` : ''}`}
                        data-active={active ? 'true' : undefined}
                        data-intake-selection={modeId}
                        onClick={() => update('selectionMode', modeId)}
                      >
                        <div className={styles.optionCardHead}>
                          <h4 className={styles.optionCardTitle}>{copy.campaignOptions.selectionMode[modeId].title}</h4>
                          <span className={styles.optionMark} aria-hidden="true" />
                        </div>
                        <p className={styles.optionCardLine}>{copy.campaignOptions.selectionMode[modeId].line}</p>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {opsV2Copy && draft.selectionMode === 'open_ugc' ? (
                <label data-intake-ugc-cap="">
                  {opsV2Copy.intake.participantCapLabel}
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    value={draft.participantCap}
                    onChange={(e) => update('participantCap', e.target.value)}
                  />
                  <span className="bw-muted">{opsV2Copy.intake.participantCapHint}</span>
                </label>
              ) : null}

              {opsV2Copy ? (
                <>
                  <fieldset className="bw-fieldset" data-intake-payout-models="">
                    <legend>{opsV2Copy.intake.payoutModelTitle}</legend>
                    <div className={styles.optionGridThree} role="radiogroup" aria-label={opsV2Copy.intake.payoutModelTitle}>
                      {INTAKE_PAYOUT_MODELS.map((pm) => {
                        const active = draft.payoutModel === pm;
                        return (
                          <button
                            key={pm}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            className={`${styles.optionCard}${active ? ` ${styles.optionCardActive}` : ''}`}
                            data-active={active ? 'true' : undefined}
                            data-intake-payout={pm}
                            onClick={() => update('payoutModel', pm)}
                          >
                            <div className={styles.optionCardHead}>
                              <h4 className={styles.optionCardTitle}>{opsV2Copy.intake.payoutModels[pm].title}</h4>
                              <span className={styles.optionMark} aria-hidden="true" />
                            </div>
                            <p className={styles.optionCardLine}>{opsV2Copy.intake.payoutModels[pm].desc}</p>
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>

                  <div className="bw-grid">
                    {draft.payoutModel !== 'per_view' ? (
                      <label data-intake-payout-base="">
                        {opsV2Copy.intake.baseFeeLabel}
                        <input
                          type="number"
                          min={0}
                          step={1000}
                          value={draft.baseFeeHintKrw}
                          onChange={(e) => update('baseFeeHintKrw', e.target.value)}
                        />
                      </label>
                    ) : null}
                    {draft.payoutModel !== 'flat' ? (
                      <label data-intake-payout-cap="">
                        {opsV2Copy.intake.viewBonusCapLabel}
                        <input
                          type="number"
                          min={0}
                          step={1000}
                          value={draft.viewBonusCapKrw}
                          onChange={(e) => update('viewBonusCapKrw', e.target.value)}
                        />
                      </label>
                    ) : null}
                    {draft.payoutModel !== 'flat' ? (
                      <label data-intake-payout-window="">
                        {opsV2Copy.intake.settlementWindowLabel}
                        <select
                          value={draft.settlementWindowDays}
                          onChange={(e) => update('settlementWindowDays', Number.parseInt(e.target.value, 10) || 7)}
                        >
                          {[7, 10, 14].map((days) => (
                            <option key={days} value={days}>
                              {interpolate(opsV2Copy.intake.settlementWindowOption, { days })}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}
                  </div>

                  <fieldset className="bw-fieldset" data-intake-review-timing="">
                    <legend>{opsV2Copy.intake.reviewTimingLabel}</legend>
                    <div className={styles.trackGrid} role="radiogroup" aria-label={opsV2Copy.intake.reviewTimingLabel}>
                      {INTAKE_REVIEW_TIMINGS.map((rt) => {
                        const active = draft.reviewTiming === rt;
                        return (
                          <button
                            key={rt}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            className={`${styles.optionCard}${active ? ` ${styles.optionCardActive}` : ''}`}
                            data-active={active ? 'true' : undefined}
                            data-intake-review-option={rt}
                            onClick={() => update('reviewTiming', rt)}
                          >
                            <div className={styles.optionCardHead}>
                              <h4 className={styles.optionCardTitle}>{opsV2Copy.intake.reviewTimings[rt].title}</h4>
                              <span className={styles.optionMark} aria-hidden="true" />
                            </div>
                            <p className={styles.optionCardLine}>{opsV2Copy.intake.reviewTimings[rt].desc}</p>
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>

                  <label data-intake-freestyle-guidelines="">
                    {opsV2Copy.intake.freestyleGuidelinesLabel}
                    <textarea
                      rows={3}
                      value={draft.freestyleGuidelinesText}
                      placeholder={opsV2Copy.intake.freestyleGuidelinesPlaceholder}
                      onChange={(e) => update('freestyleGuidelinesText', e.target.value)}
                    />
                  </label>
                </>
              ) : null}

              <fieldset className="bw-fieldset">
                <legend>{copy.campaignOptions.formatStyleLabel}</legend>
                <div className={styles.formatVisualGrid} role="radiogroup" aria-label={copy.campaignOptions.formatStyleLabel}>
                  {INTAKE_FORMAT_STYLES.map((styleId) => {
                    const active = draft.formatStyle === styleId;
                    const thumb = styleId === 'custom' ? null : FORMAT_STYLE_MEDIA[styleId];
                    return (
                      <button
                        key={styleId}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`${styles.formatVisualCard}${active ? ` ${styles.formatVisualCardActive}` : ''}`}
                        data-active={active ? 'true' : undefined}
                        data-intake-format-style={styleId}
                        onClick={() => update('formatStyle', styleId)}
                      >
                        {thumb ? (
                          <img
                            src={thumb}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            className={styles.formatVisualThumb}
                          />
                        ) : (
                          <span className={styles.formatVisualCustom} aria-hidden="true">+</span>
                        )}
                        <span className={styles.formatVisualLabel}>
                          <span>{copy.campaignOptions.formatStyle[styleId]}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <fieldset className="bw-fieldset">
                <legend>{copy.campaignOptions.participantScaleLabel}</legend>
                <div className={styles.chipGroup} role="radiogroup" aria-label={copy.campaignOptions.participantScaleLabel}>
                  {INTAKE_PARTICIPANT_SCALES.map((scaleId) => {
                    const active = draft.participantScale === scaleId;
                    return (
                      <button
                        key={scaleId}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`${styles.chip}${active ? ` ${styles.chipSelected}` : ''}`}
                        data-intake-scale={scaleId}
                        onClick={() => update('participantScale', scaleId)}
                      >
                        {copy.campaignOptions.participantScale[scaleId]}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            </div>
          ) : null}

          {opsV2Copy && draft.track === 'template_build' ? (
            <div className={styles.campaignBox} data-intake-template-options="">
              <div className={styles.campaignBoxHead}>
                <strong className={styles.campaignBoxTitle}>{opsV2Copy.intake.templateBuildNoticeTitle}</strong>
                <p className={styles.campaignBoxNote}>{opsV2Copy.intake.templateBuildNoticeBody}</p>
              </div>
              <div className="bw-grid">
                <label>
                  {opsV2Copy.intake.templateSeatEstimateLabel}
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    value={draft.templateExpectedCreators}
                    onChange={(e) => update('templateExpectedCreators', e.target.value)}
                  />
                </label>
                <label>
                  {opsV2Copy.intake.templateContractScopeLabel}
                  <input
                    value={draft.templateUsageScope}
                    maxLength={500}
                    placeholder={opsV2Copy.intake.templateContractScopePlaceholder}
                    onChange={(e) => update('templateUsageScope', e.target.value)}
                  />
                </label>
              </div>
            </div>
          ) : null}

          <label>
            {copy.fields.projectTitle}
            <input
              value={draft.title}
              minLength={3}
              maxLength={120}
              placeholder={copy.fields.projectTitlePlaceholder}
              onChange={(e) => update('title', e.target.value)}
              data-intake-title
            />
          </label>

          <label>
            {copy.fields.summary}
            <textarea
              rows={3}
              maxLength={500}
              value={draft.summary}
              placeholder={copy.fields.summaryPlaceholder}
              onChange={(e) => update('summary', e.target.value)}
              data-intake-summary
            />
          </label>

          <div className={styles.actions}>
            <span />
            <button type="button" className="bw-button bw-primary" onClick={() => goStep('materials')} data-intake-next>
              {copy.actions.next}
            </button>
          </div>
        </section>
      ) : null}

      {draft.step === 'materials' ? (
        <section className="bw-panel bw-form" data-intake-panel="materials">
          <div
            className={styles.dropzone}
            onDragOver={(e) => {
              e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              const dropped = Array.from(e.dataTransfer.files);
              if (dropped.length) void handlePickedFiles(dropped);
            }}
            data-intake-dropzone
          >
            <strong>{copy.fields.briefFiles}</strong>
            <p className="bw-muted">{copy.fields.briefFilesHint}</p>
            <div className="bw-row" style={{ marginTop: '0.75rem' }}>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                hidden
                accept=".pdf,.pptx,.docx,.hwpx,.txt,.md,.csv,image/png,image/jpeg,image/webp,video/mp4,application/pdf"
                onChange={(e) => {
                  const picked = e.target.files ? Array.from(e.target.files) : [];
                  e.target.value = '';
                  if (picked.length) void handlePickedFiles(picked);
                }}
                data-intake-file-input
              />
              <button type="button" className="bw-button" onClick={() => fileInputRef.current?.click()}>
                {copy.fields.chooseFiles}
              </button>
              {(files.length > 0 || draft.briefText.trim().length > 0) ? (
                <button
                  type="button"
                  className="bw-button bw-primary"
                  disabled={autofillBusy}
                  onClick={runManualAutofill}
                  data-intake-autofill
                >
                  {autofillBusy ? copy.fields.autofilling : copy.fields.autofillFromBrief}
                </button>
              ) : null}
            </div>

            {files.length > 0 ? (
              <ul className="bw-list" style={{ marginTop: '0.75rem' }} data-intake-file-list>
                {files.map((file, idx) => (
                  <li key={`${file.name}-${idx}`} className="bw-row">
                    <span>{file.name}</span>
                    <button
                      type="button"
                      className="bw-button"
                      onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      {copy.fields.removeFile}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}

            {autofillMessage ? (
              <p className="bw-note" role="status" style={{ marginTop: '0.75rem' }} data-intake-autofill-notice>
                {autofillMessage}
              </p>
            ) : null}
          </div>

          <label>
            {copy.fields.briefText}
            <textarea
              rows={6}
              maxLength={8000}
              value={draft.briefText}
              placeholder={copy.fields.briefTextPlaceholder}
              onChange={(e) => update('briefText', e.target.value)}
              data-intake-brief-text
            />
          </label>

          <fieldset className="bw-fieldset">
            <legend>{copy.fields.referenceLinks}</legend>
            {draft.references.map((ref, idx) => (
              <div key={idx} className="bw-grid" style={{ marginBottom: '0.5rem' }}>
                <input
                  type="url"
                  value={ref.url}
                  placeholder={copy.fields.referenceUrlPlaceholder}
                  onChange={(e) => {
                    const next = [...draft.references];
                    next[idx] = { ...next[idx]!, url: e.target.value };
                    update('references', next);
                  }}
                  data-intake-ref-url={idx}
                />
                <input
                  value={ref.note}
                  maxLength={500}
                  placeholder={copy.fields.referenceNotePlaceholder}
                  onChange={(e) => {
                    const next = [...draft.references];
                    next[idx] = { ...next[idx]!, note: e.target.value };
                    update('references', next);
                  }}
                />
              </div>
            ))}
            {draft.references.length < 10 ? (
              <button
                type="button"
                className="bw-button"
                onClick={() => update('references', [...draft.references, { url: '', note: '' }])}
              >
                {copy.fields.addReference}
              </button>
            ) : null}
          </fieldset>

          <fieldset className="bw-fieldset" data-intake-studio-assets>
            <legend>{copy.fields.studioAssets}</legend>
            <p className="bw-muted">{copy.fields.studioAssetsHint}</p>
            {studioAssets.length === 0 ? (
              <p className="bw-muted">{copy.fields.studioAssetsEmpty}</p>
            ) : (
              <div className={styles.assetPickGrid} role="group" aria-label={copy.fields.studioAssets}>
                {studioAssets.slice(0, 24).map((asset) => {
                  const selected = draft.studioAssetIds.includes(asset.id);
                  const previewSrc = asset.thumbUrl || (asset.kind === 'image' ? asset.url : null);
                  return (
                    <button
                      key={asset.id}
                      type="button"
                      className={`${styles.assetPickCard}${selected ? ` ${styles.assetPickCardSelected}` : ''}`}
                      aria-pressed={selected}
                      onClick={() => toggleAsset(asset.id)}
                      data-intake-asset-pick={asset.id}
                      title={asset.name}
                    >
                      {previewSrc ? (
                        <img
                          src={previewSrc}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className={styles.assetPickThumb}
                        />
                      ) : (
                        <span className={styles.assetPickFallback} aria-hidden="true">
                          {asset.kind === 'video' ? 'VID' : asset.kind === 'audio' ? 'AUD' : 'IMG'}
                        </span>
                      )}
                      <span className={styles.assetPickMeta}>
                        <span className={styles.assetPickName}>{asset.name}</span>
                        <span className={styles.assetPickKind}>{asset.kind}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </fieldset>

          <div className={styles.actions}>
            <button type="button" className="bw-button" onClick={() => goStep('what')}>
              {copy.actions.prev}
            </button>
            <button type="button" className="bw-button bw-primary" onClick={() => goStep('terms')} data-intake-next>
              {copy.actions.next}
            </button>
          </div>
        </section>
      ) : null}

      {draft.step === 'terms' ? (
        <section className="bw-panel bw-form" data-intake-panel="terms">
          {draft.track === 'creator_campaign' ? (
            <div className={styles.campaignStepSummary} data-intake-terms-summary="">
              <strong>{copy.campaignOptions.sectionTitle}</strong>
              <span>
                {copy.campaignOptions.participantMix[draft.participantMix].title} ·{' '}
                {copy.campaignOptions.selectionMode[draft.selectionMode].title} ·{' '}
                {copy.campaignOptions.formatStyle[draft.formatStyle]} ·{' '}
                {copy.campaignOptions.participantScale[draft.participantScale]}
              </span>
            </div>
          ) : null}
          <div className="bw-grid">
            <label>
              {copy.fields.deliverableKind}
              <input
                value={draft.deliverableKind}
                maxLength={120}
                placeholder={copy.fields.deliverableKindPlaceholder}
                onChange={(e) => update('deliverableKind', e.target.value)}
                data-intake-deliverable-kind
              />
            </label>
            <label>
              {copy.fields.duration}
              <input
                value={draft.duration}
                maxLength={60}
                placeholder={copy.fields.durationPlaceholder}
                onChange={(e) => update('duration', e.target.value)}
                data-intake-duration
              />
            </label>
            <label>
              {copy.fields.quantity}
              <input
                type="number"
                min={1}
                max={500}
                value={draft.quantity}
                placeholder={copy.fields.quantityPlaceholder}
                onChange={(e) => update('quantity', e.target.value)}
                data-intake-quantity
              />
            </label>
          </div>

          <fieldset className="bw-fieldset">
            <legend>{copy.fields.aspectRatios}</legend>
            <div className={styles.chipGroup}>
              {INTAKE_ASPECT_RATIOS.map((ratio) => {
                const selected = draft.aspectRatios.includes(ratio);
                return (
                  <button
                    key={ratio}
                    type="button"
                    className={`${styles.chip}${selected ? ` ${styles.chipSelected}` : ''}`}
                    aria-pressed={selected}
                    onClick={() => toggleRatio(ratio)}
                    data-intake-ratio={ratio}
                  >
                    {ratioText(copy, ratio)}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <fieldset className="bw-fieldset">
            <legend>{copy.fields.channels}</legend>
            <div className={styles.chipGroup}>
              {INTAKE_CHANNELS.map((channel) => {
                const selected = draft.channels.includes(channel);
                return (
                  <button
                    key={channel}
                    type="button"
                    className={`${styles.chip}${selected ? ` ${styles.chipSelected}` : ''}`}
                    aria-pressed={selected}
                    onClick={() => toggleChannel(channel)}
                    data-intake-channel={channel}
                  >
                    {copy.channels[channel]}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="bw-grid">
            <label>
              {copy.fields.startsOn}
              <input
                type="date"
                value={draft.startsOn}
                onChange={(e) => update('startsOn', e.target.value)}
                data-intake-starts-on
              />
            </label>
            <label>
              {copy.fields.dueOn}
              <input
                type="date"
                value={draft.dueOn}
                onChange={(e) => update('dueOn', e.target.value)}
                data-intake-due-on
              />
            </label>
          </div>

          <fieldset className="bw-fieldset" data-intake-budget-group>
            <legend>{copy.fields.budgetBand}</legend>
            <div className={styles.chipGroup} role="radiogroup" aria-label={copy.fields.budgetBand}>
              {INTAKE_BUDGET_BANDS.map((band) => {
                const active = draft.budgetBand === band;
                return (
                  <button
                    key={band}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`${styles.chip}${active ? ` ${styles.chipSelected}` : ''}`}
                    aria-pressed={active}
                    onClick={() => update('budgetBand', band)}
                    data-intake-budget={band}
                  >
                    {copy.budgets[band]}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {opsV2Copy ? (
            <label data-intake-budget-note="">
              {opsV2Copy.intake.budgetHintLabel}
              <input
                value={draft.budgetNote}
                maxLength={200}
                placeholder={opsV2Copy.intake.budgetHintPlaceholder}
                onChange={(e) => update('budgetNote', e.target.value)}
              />
            </label>
          ) : null}

          <div className="bw-grid">
            <label>
              {copy.fields.contactName}
              <input
                value={draft.contactName}
                maxLength={80}
                placeholder={copy.fields.contactNamePlaceholder}
                onChange={(e) => update('contactName', e.target.value)}
                data-intake-contact-name
              />
            </label>
            <label>
              {copy.fields.contactChannel}
              <select
                value={draft.contactChannel}
                onChange={(e) => update('contactChannel', e.target.value as IntakeContactChannel)}
                data-intake-contact-channel
              >
                {INTAKE_CONTACT_CHANNELS.map((ch) => (
                  <option key={ch} value={ch}>
                    {copy.contactChannels[ch]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {copy.fields.contactValue}
              <input
                value={draft.contactValue}
                maxLength={160}
                placeholder={copy.fields.contactValuePlaceholder}
                onChange={(e) => update('contactValue', e.target.value)}
                data-intake-contact-value
              />
            </label>
            <label>
              {copy.fields.approver}
              <input
                value={draft.approver}
                maxLength={120}
                placeholder={copy.fields.approverPlaceholder}
                onChange={(e) => update('approver', e.target.value)}
                data-intake-approver
              />
            </label>
          </div>

          {opsV2Copy ? (
            <div className={styles.campaignBox} data-intake-meeting-step="">
              <div className={styles.campaignBoxHead}>
                <strong className={styles.campaignBoxTitle}>{opsV2Copy.intake.meetingStepTitle}</strong>
                <p className={styles.campaignBoxNote}>{opsV2Copy.intake.meetingStepBody}</p>
              </div>
              <label className={styles.checkboxRow}>
                <input
                  type="checkbox"
                  className={styles.checkboxInput}
                  checked={bookMeeting}
                  onChange={(e) => setBookMeeting(e.target.checked)}
                  data-intake-book-meeting-toggle
                />
                <span>{opsV2Copy.intake.meetingToggleLabel}</span>
              </label>
              {bookMeeting ? (
                <MeetingScheduler
                  organizationId={organizationId}
                  copy={opsV2Copy.meetings}
                  locale={locale}
                  mode="embedded"
                  prefillContact={{
                    name: draft.contactName,
                    email: draft.contactChannel === 'email' ? draft.contactValue : '',
                    phone: draft.contactChannel === 'phone' ? draft.contactValue : '',
                    topic: draft.title,
                    budgetHint: draft.budgetNote,
                  }}
                  onSelectionChange={setPendingMeeting}
                />
              ) : null}
            </div>
          ) : null}

          <div className={styles.actions}>
            <button type="button" className="bw-button" onClick={() => goStep('materials')}>
              {copy.actions.prev}
            </button>
            <button
              type="button"
              className="bw-button bw-primary"
              disabled={submitting}
              onClick={() => void submitBrief()}
              data-intake-submit
            >
              {submitting ? copy.actions.submitting : copy.actions.submit}
            </button>
          </div>
        </section>
      ) : null}

      {error ? (
        <p role="alert" className="bw-error" data-intake-error>
          {error}
        </p>
      ) : null}
    </div>
  );
}
