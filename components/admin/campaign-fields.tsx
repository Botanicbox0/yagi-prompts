import type { Dictionary } from '@/lib/i18n/dictionaries';
import type { CampaignRow } from '@/lib/campaigns/repo';
import type { CampaignPrefill } from '@/lib/brands/workspace/campaign-terms';
import {
  CAMPAIGN_MODES,
  CAMPAIGN_PLATFORMS,
  CAMPAIGN_SELECTION_MODES,
  DELIVERABLES,
  DEFAULT_HOLD_DAYS,
  MEASUREMENT_MODES,
  PARTICIPANT_CAP_MAX,
  PAYOUT_MODELS,
  REVIEW_TIMINGS,
  SETTLEMENT_WINDOW_MAX,
  SETTLEMENT_WINDOW_MIN,
  SLOTS_MAX,
} from '@/lib/campaigns/schemas';
import { HOST_KINDS } from '@/lib/contests/schemas';
import { toKstDateTimeLocal } from '@/lib/campaigns/dates';
import { campaignLabels } from '@/components/campaigns/labels';
import { Field, INPUT, LABEL, LocalePair } from '@/components/admin/chrome';

/**
 * The campaign form body (docs/CAMPAIGNS.md §5) — shared by "new campaign" and the editor, so the
 * field list has exactly one spelling and `lib/admin/campaign-operations.ts#campaignFields` reads
 * what this renders. Money is typed in whole 원 (the schema's integer "cents" ARE 원 for KRW).
 */
export function CampaignFields({
  row,
  prefill = null,
  dict,
  styleSlugs,
}: {
  row: CampaignRow | null;
  /** "New campaign" from a brand's wizard request (docs/PLATFORM-2.0.md §16.3): starting values only. */
  prefill?: CampaignPrefill | null;
  dict: Dictionary;
  /** Published studio styles, for the format picker's datalist. */
  styleSlugs: string[];
}) {
  const a = dict.admin;
  const labels = campaignLabels(dict);
  // An existing row always wins; a brand request only fills a new form.
  const src = row ?? prefill;
  const payout = src?.payout ?? null;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={a.fieldCampaignSlug} hint={a.campaignSlugHint}>
          <input type="text" name="slug" required defaultValue={row?.slug ?? ''} className={INPUT} />
        </Field>
        <Field label={a.fieldStyleSlug} hint={a.styleSlugHint}>
          <input type="text" name="styleSlug" list="campaign-style-slugs" defaultValue={src?.styleSlug ?? ''} className={INPUT} />
          <datalist id="campaign-style-slugs">
            {styleSlugs.map((slug) => (
              <option key={slug} value={slug} />
            ))}
          </datalist>
        </Field>
        <Field label={a.fieldHostName}>
          <input type="text" name="hostName" required defaultValue={src?.hostName ?? ''} className={INPUT} />
        </Field>
        <Field label={a.fieldHostKind} hint={a.hostKindHint}>
          <select name="hostKind" defaultValue={row?.hostKind ?? 'brand'} className={INPUT}>
            {HOST_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {a.hostKinds[kind]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={a.fieldHostUrl}>
          <input type="url" name="hostUrl" placeholder="https://" defaultValue={row?.hostUrl ?? ''} className={INPUT} />
        </Field>
        <Field label={a.fieldBudget} hint={a.budgetHint}>
          <input type="number" name="budgetCents" min={0} step={1} defaultValue={src?.budgetCents ?? ''} className={INPUT} />
        </Field>
      </div>

      <LocalePair label={a.fieldCampaignTitle} name="title" value={src?.title ?? null} multiline rows={2} />
      <LocalePair label={a.fieldCampaignSummary} name="summary" value={src?.summary ?? null} multiline />
      <LocalePair label={a.fieldCampaignBrief} name="brief" value={src?.brief ?? null} hint={a.campaignBriefHint} multiline rows={8} />

      {/* The deliverable: where, what, how many, by when. */}
      <div className="grid gap-3 sm:grid-cols-2">
        <fieldset>
          <legend className={LABEL}>{a.fieldPlatforms}</legend>
          <div className="mt-1.5 flex flex-wrap gap-4">
            {CAMPAIGN_PLATFORMS.map((platform) => (
              <label key={platform} className="flex items-center gap-2 font-mono text-code">
                <input
                  type="checkbox"
                  name="platforms"
                  value={platform}
                  defaultChecked={src ? src.platforms.includes(platform) : platform === 'instagram'}
                />
                {labels.platform[platform]}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label={a.fieldDeliverable}>
          <select name="deliverable" defaultValue={row?.deliverable ?? 'reel'} className={INPUT}>
            {DELIVERABLES.map((deliverable) => (
              <option key={deliverable} value={deliverable}>
                {labels.deliverable[deliverable]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={a.fieldSlots} hint={a.slotsHint}>
          <input type="number" name="slots" required min={1} max={SLOTS_MAX} step={1} defaultValue={src?.slots ?? 5} className={INPUT} />
        </Field>
        <div />
        <Field label={a.fieldApplicationsCloseAt} hint={a.campaignDatesHint}>
          <input type="datetime-local" name="applicationsCloseAt" defaultValue={toKstDateTimeLocal(src?.applicationsCloseAt)} className={INPUT} />
        </Field>
        <Field label={a.fieldPostDeadlineAt}>
          <input type="datetime-local" name="postDeadlineAt" defaultValue={toKstDateTimeLocal(src?.postDeadlineAt)} className={INPUT} />
        </Field>
      </div>

      {/* The fee rule (§4). Whole 원; the schema refuses a hybrid whose cap is below its flat part. */}
      <fieldset className="grid gap-3 border-t border-hairline pt-4 sm:grid-cols-3">
        <legend className={LABEL}>{a.fieldPayoutModel}</legend>
        <p className="font-mono text-[0.72rem] opacity-50 sm:col-span-3">{a.payoutHint}</p>
        <Field label={a.fieldPayoutModel}>
          <select name="payoutModel" defaultValue={payout?.model ?? 'hybrid'} className={INPUT}>
            {PAYOUT_MODELS.map((model) => (
              <option key={model} value={model}>
                {a.payoutModels[model]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={a.fieldPayoutFlat}>
          <input type="number" name="payoutFlat" min={0} step={1} defaultValue={payout?.flatCents ?? ''} className={INPUT} />
        </Field>
        <Field label={a.fieldPayoutPerK}>
          <input type="number" name="payoutPerK" min={0} step={1} defaultValue={payout?.perThousandViewsCents ?? ''} className={INPUT} />
        </Field>
        <Field label={a.fieldPayoutMin}>
          <input type="number" name="payoutMin" min={0} step={1} defaultValue={payout?.minCents ?? ''} className={INPUT} />
        </Field>
        <Field label={a.fieldPayoutMax}>
          <input type="number" name="payoutMax" min={0} step={1} defaultValue={payout?.maxCents ?? ''} className={INPUT} />
        </Field>
        <Field label={a.fieldHoldDays}>
          <input type="number" name="holdDays" min={0} max={60} step={1} defaultValue={payout?.holdDays ?? DEFAULT_HOLD_DAYS} className={INPUT} />
        </Field>
      </fieldset>

      {/* What the post must carry. */}
      <div className="grid gap-3 border-t border-hairline pt-4 sm:grid-cols-2">
        <Field label={a.fieldHashtags} hint={a.requirementsHint}>
          <input type="text" name="hashtags" defaultValue={src?.requirements.hashtags.join(' ') ?? ''} placeholder="#twings #광고" className={INPUT} />
        </Field>
        <Field label={a.fieldMentions}>
          <input type="text" name="mentions" defaultValue={src?.requirements.mentions.join(' ') ?? ''} placeholder="@twings.app" className={INPUT} />
        </Field>
        <label className="flex items-center gap-2 font-mono text-code sm:col-span-2">
          <input type="checkbox" name="disclosure" defaultChecked={src ? src.requirements.disclosure : true} />
          {a.fieldDisclosure}
        </label>
      </div>

      {/* Campaign Ops v2 structure, Open UGC cap, pre-publish gate & D+7~14 studio measurement */}
      <div className="grid gap-3 border-t border-hairline pt-4 sm:grid-cols-3">
        <Field label="캠페인 방식 (v2)">
          <select name="campaignMode" defaultValue={row?.campaignMode ?? 'locked_format'} className={INPUT}>
            {CAMPAIGN_MODES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </Field>
        <Field label="참여자 선정 방식">
          <select name="selectionMode" defaultValue={row?.selectionMode ?? 'brand_selects'} className={INPUT}>
            {CAMPAIGN_SELECTION_MODES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Open UGC 참여 상한" hint={`1–${PARTICIPANT_CAP_MAX} (open_ugc일 때 필수)`}>
          <input
            type="number"
            name="participantCap"
            min={1}
            max={PARTICIPANT_CAP_MAX}
            step={1}
            defaultValue={row?.participantCap ?? ''}
            className={INPUT}
          />
        </Field>
        <Field label="검수 시점">
          <select name="reviewTiming" defaultValue={row?.reviewTiming ?? 'post_publish'} className={INPUT}>
            {REVIEW_TIMINGS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </Field>
        <Field label="성과 측정 주체">
          <select name="measurementMode" defaultValue={row?.measurementMode ?? 'studio_crawl'} className={INPUT}>
            {MEASUREMENT_MODES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </Field>
        <Field label="정산 확인 윈도우 (D+일)">
          <input
            type="number"
            name="settlementWindowDays"
            min={SETTLEMENT_WINDOW_MIN}
            max={SETTLEMENT_WINDOW_MAX}
            step={1}
            defaultValue={row?.settlementWindowDays ?? 14}
            className={INPUT}
          />
        </Field>
        <Field label="캠페인 총 보너스 상한 (원)">
          <input
            type="number"
            name="budgetCapCents"
            min={0}
            step={1}
            defaultValue={row?.budgetCapCents ?? ''}
            className={INPUT}
          />
        </Field>
        <Field label="연결 공모전 UUID (선택)">
          <input
            type="text"
            name="contestId"
            defaultValue={row?.contestId ?? ''}
            placeholder="UUID (contest 모드일 때 선택)"
            className={INPUT}
          />
        </Field>
        <div className="sm:col-span-3">
          <Field label="Freestyle 가이드라인 (줄바꿈으로 구분)">
            <textarea
              name="guidelines"
              rows={3}
              defaultValue={row?.guidelines?.join('\n') ?? ''}
              placeholder="제품 질감 3초 내 노출&#10;#광고 필수 표기"
              className={INPUT}
            />
          </Field>
        </div>
      </div>
    </>
  );
}
