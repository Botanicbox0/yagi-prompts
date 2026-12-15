'use client';

import { useState } from 'react';
import type { BrandLinkedCampaignSummary } from '@/lib/campaigns/brand-launch';
import { interpolate } from '@/lib/i18n/format';
import { BRAND_CAMPAIGN_BRIDGE_COPY } from '@/messages/brand-campaign-bridge';

export interface BrandConsumerLaunchStripProps {
  locale: 'ko' | 'en';
  projects: ReadonlyArray<{ id: string; title: string; status: string }>;
  linked: ReadonlyArray<BrandLinkedCampaignSummary>;
  canLaunch: boolean;
}

export function BrandConsumerLaunchStrip({
  locale,
  projects,
  linked: initialLinked,
  canLaunch,
}: BrandConsumerLaunchStripProps) {
  const copy = BRAND_CAMPAIGN_BRIDGE_COPY[locale === 'en' ? 'en' : 'ko'];
  const numLocale = locale === 'en' ? 'en-US' : 'ko-KR';
  const [linkedMap, setLinkedMap] = useState<Record<string, BrandLinkedCampaignSummary>>(() =>
    Object.fromEntries(initialLinked.map((item) => [item.brandProjectId, item])),
  );
  const unlinkedProjects = projects.filter((p) => !linkedMap[p.id]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    unlinkedProjects[0]?.id ?? projects[0]?.id ?? '',
  );
  const [selectionMode, setSelectionMode] = useState<'open_ugc' | 'brand_selects'>('open_ugc');
  const [participantCap, setParticipantCap] = useState<string>('100');
  const [perPostKrw, setPerPostKrw] = useState<string>('30000');
  const [publishNow, setPublishNow] = useState<boolean>(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const linkedList = Object.values(linkedMap);
  if (projects.length === 0 || (!canLaunch && linkedList.length === 0)) return null;

  const parsedCap = Number.parseInt(participantCap, 10);
  const parsedReward = Number.parseInt(perPostKrw, 10);
  const capValid = Number.isInteger(parsedCap) && parsedCap >= 1 && parsedCap <= 5000;
  const rewardValid = Number.isInteger(parsedReward) && parsedReward >= 0 && parsedReward <= 50_000_000;
  const alreadyLinked = Boolean(selectedProjectId && linkedMap[selectedProjectId]);
  const maxTotalBudgetKrw = capValid && rewardValid ? parsedCap * parsedReward : null;
  const canSubmit = !busy && Boolean(selectedProjectId) && !alreadyLinked && capValid && rewardValid;

  async function handleLaunch() {
    if (!canSubmit) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/brand/campaigns/launch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandProjectId: selectedProjectId,
          selectionMode,
          participantCap: parsedCap,
          perPostKrw: parsedReward,
          platforms: ['instagram'],
          publishImmediately: publishNow,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        campaignId?: string;
        slug?: string;
        status?: string;
        participantCap?: number;
      };
      if (!res.ok || !data.ok || !data.campaignId || !data.slug) {
        setFeedback({ tone: 'err', text: copy.errFailed });
        return;
      }
      const proj = projects.find((p) => p.id === selectedProjectId);
      const nextStatus = data.status ?? (publishNow ? 'recruiting' : 'draft');
      const nextMap: Record<string, BrandLinkedCampaignSummary> = {
        ...linkedMap,
        [selectedProjectId]: {
          campaignId: data.campaignId,
          slug: data.slug,
          titleKo: proj?.title ?? data.slug,
          titleEn: proj?.title ?? data.slug,
          status: nextStatus,
          selectionMode,
          participantCap: data.participantCap ?? parsedCap,
          appliedCount: 0,
          selectedCount: 0,
          postedCount: 0,
          brandProjectId: selectedProjectId,
          publicUrlPath: `/ko/campaigns/${data.slug}`,
        },
      };
      setLinkedMap(nextMap);
      const nextUnlinked = projects.find((p) => !nextMap[p.id]);
      if (nextUnlinked) setSelectedProjectId(nextUnlinked.id);
      setFeedback({ tone: 'ok', text: publishNow ? copy.okLive : copy.okDraft });
    } catch {
      setFeedback({ tone: 'err', text: copy.errNetwork });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      data-brand-consumer-campaign-bridge
      className="mt-5 rounded-2xl border border-[#E4E4E7] bg-white p-5 shadow-[0_1px_2px_rgba(9,9,11,0.04)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#3063A7]">
            {copy.eyebrow}
          </p>
          <h2 className="mt-1 text-[16px] font-semibold tracking-tight text-[#09090B]">
            {copy.title}
          </h2>
          <p className="mt-1 text-xs text-[#52525B]">{copy.subtitle}</p>
        </div>
      </div>

      {linkedList.length > 0 && (
        <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
          {linkedList.map((item) => {
            const isLive = item.status === 'recruiting' || item.status === 'running';
            return (
              <div
                key={item.campaignId}
                data-linked-consumer-campaign={item.slug}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#ECECEF] bg-[#FAFAFB] px-3.5 py-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-xs font-semibold text-[#09090B]">
                      {locale === 'en' ? item.titleEn : item.titleKo}
                    </p>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        isLive ? 'bg-[#EEF4FC] text-[#3063A7]' : 'bg-[#F4F4F5] text-[#52525B]'
                      }`}
                    >
                      {isLive ? copy.liveBadge : copy.draftBadge}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#52525B]">
                    {interpolate(
                      item.selectionMode === 'open_ugc' ? copy.openUgcLabel : copy.brandSelectsLabel,
                      { cap: item.participantCap.toLocaleString(numLocale) },
                    )}
                    {' · '}
                    {interpolate(copy.statsLine, {
                      applied: String(item.appliedCount),
                      selected: String(item.selectedCount),
                      posted: String(item.postedCount),
                    })}
                  </p>
                </div>
                {isLive ? (
                  <a
                    href={`https://twings.app${item.publicUrlPath}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-8 items-center rounded-full border border-[#3875C5]/35 bg-[#EEF4FC] px-3 text-[11px] font-semibold text-[#3063A7] hover:bg-[#DCE9FA]"
                  >
                    {copy.viewLive}
                  </a>
                ) : (
                  <a
                    href={`/brand/projects/${item.brandProjectId}`}
                    className="inline-flex min-h-8 items-center rounded-full border border-[#D4D4D8] bg-white px-3 text-[11px] font-medium text-[#52525B] hover:text-[#09090B]"
                  >
                    {copy.openProject}
                  </a>
                )}
              </div>
            );
          })}
        </div>
      )}

      {canLaunch && (
        <div className="mt-4 space-y-3 border-t border-[#ECECEF] pt-4">
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium text-[#52525B]">{copy.projectLabel}</span>
              <select
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className="min-h-10 rounded-xl border border-[#D4D4D8] bg-white px-2.5 text-xs text-[#09090B]"
              >
                {projects.map((p) => {
                  const isLinked = Boolean(linkedMap[p.id]);
                  return (
                    <option key={p.id} value={p.id} disabled={isLinked}>
                      {p.title}
                      {isLinked ? copy.linkedSuffix : ''}
                    </option>
                  );
                })}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium text-[#52525B]">{copy.modeLabel}</span>
              <select
                value={selectionMode}
                onChange={(e) => setSelectionMode(e.target.value as 'open_ugc' | 'brand_selects')}
                className="min-h-10 rounded-xl border border-[#D4D4D8] bg-white px-2.5 text-xs text-[#09090B]"
              >
                <option value="open_ugc">{copy.modeOpenUgc}</option>
                <option value="brand_selects">{copy.modeBrandSelects}</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium text-[#52525B]">{copy.capLabel}</span>
              <input
                type="number"
                min={1}
                max={5000}
                value={participantCap}
                onChange={(e) => setParticipantCap(e.target.value)}
                className={`min-h-10 rounded-xl border bg-white px-2.5 text-xs text-[#09090B] ${
                  capValid ? 'border-[#D4D4D8]' : 'border-rose-400'
                }`}
              />
              {!capValid && <span className="text-[11px] text-rose-600">{copy.capError}</span>}
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium text-[#52525B]">{copy.rewardLabel}</span>
              <input
                type="number"
                min={0}
                step={5000}
                value={perPostKrw}
                onChange={(e) => setPerPostKrw(e.target.value)}
                className={`min-h-10 rounded-xl border bg-white px-2.5 text-xs text-[#09090B] ${
                  rewardValid ? 'border-[#D4D4D8]' : 'border-rose-400'
                }`}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#ECECEF] bg-[#FAFAFB] px-3.5 py-2.5">
            <div className="space-y-1">
              <p data-launch-budget-preview className="text-xs font-semibold text-[#09090B]">
                {maxTotalBudgetKrw !== null
                  ? interpolate(copy.budgetPreview, {
                      cap: parsedCap.toLocaleString(numLocale),
                      reward: parsedReward.toLocaleString(numLocale),
                      total: maxTotalBudgetKrw.toLocaleString(numLocale),
                    })
                  : copy.budgetInvalid}
              </p>
              <div className="inline-flex rounded-full border border-[#D4D4D8] bg-white p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setPublishNow(false)}
                  className={`rounded-full px-3 py-1 font-semibold transition-colors ${
                    !publishNow ? 'bg-[#09090B] text-white' : 'text-[#52525B]'
                  }`}
                >
                  {copy.saveDraftTab}
                </button>
                <button
                  type="button"
                  onClick={() => setPublishNow(true)}
                  className={`rounded-full px-3 py-1 font-semibold transition-colors ${
                    publishNow ? 'bg-[#3875C5] text-white' : 'text-[#52525B]'
                  }`}
                >
                  {copy.publishNowTab}
                </button>
              </div>
            </div>

            <button
              type="button"
              data-brand-launch-consumer-campaign
              disabled={!canSubmit}
              onClick={() => void handleLaunch()}
              className={`inline-flex min-h-10 items-center justify-center rounded-xl px-5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-45 ${
                publishNow ? 'bg-[#3875C5]' : 'bg-[#09090B]'
              }`}
            >
              {busy
                ? copy.working
                : alreadyLinked
                  ? copy.alreadyLinked
                  : publishNow
                    ? copy.ctaPublish
                    : copy.ctaDraft}
            </button>
          </div>
        </div>
      )}

      {feedback && (
        <p
          role="status"
          className={`mt-2.5 text-xs font-medium ${
            feedback.tone === 'ok' ? 'text-[#3063A7]' : 'text-rose-600'
          }`}
        >
          {feedback.text}
        </p>
      )}
    </section>
  );
}
