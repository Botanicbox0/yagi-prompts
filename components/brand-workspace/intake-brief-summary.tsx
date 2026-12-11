import type { IntakeBrief } from '@/lib/brands/workspace/intake-brief';
import type { IntakeBriefCopy } from '@/messages/intake-brief';
import { intakeBriefEn, intakeBriefKo } from '@/messages/intake-brief';
import { interpolate } from '@/lib/i18n/format';

function ratioLabel(copy: IntakeBriefCopy, ratio: IntakeBrief['deliverables']['aspectRatios'][number]): string {
  switch (ratio) {
    case '9:16':
      return copy.ratios.r9x16;
    case '4:5':
      return copy.ratios.r4x5;
    case '1:1':
      return copy.ratios.r1x1;
    case '16:9':
      return copy.ratios.r16x9;
  }
}

function campaignModeLabel(
  mode: NonNullable<IntakeBrief['campaign']>['campaignMode'],
  locale: string,
): string {
  const isEn = locale === 'en';
  switch (mode) {
    case 'locked_format':
      return isEn ? 'Locked format' : '고정 포맷 확산';
    case 'freestyle':
      return isEn ? 'Freestyle' : '자유 구성';
    case 'contest':
      return isEn ? 'Contest' : '콘테스트';
  }
}

function payoutModelLabel(
  model: NonNullable<NonNullable<IntakeBrief['campaign']>['payoutModel']>,
  locale: string,
): string {
  const isEn = locale === 'en';
  switch (model) {
    case 'flat':
      return isEn ? 'Flat fee' : '고정 단가';
    case 'hybrid':
      return isEn ? 'Hybrid' : '기본 + 성과';
    case 'per_view':
      return isEn ? 'Per view' : '조회수 비례';
  }
}

function reviewTimingLabel(
  timing: NonNullable<NonNullable<IntakeBrief['campaign']>['reviewTiming']>,
  locale: string,
): string {
  const isEn = locale === 'en';
  switch (timing) {
    case 'pre_publish':
      return isEn ? 'Pre-publish review' : '게시 전 검수';
    case 'post_publish':
      return isEn ? 'Post-publish check' : '게시 후 확인';
  }
}

export function IntakeBriefSummary({
  brief,
  locale = 'ko',
  copy: providedCopy,
}: {
  brief: IntakeBrief;
  locale?: string;
  copy?: IntakeBriefCopy;
}) {
  const copy = providedCopy ?? (locale === 'en' ? intakeBriefEn : intakeBriefKo);
  const s = copy.summaryCard;
  const d = brief.deliverables;
  const deliverableParts = [
    d.kind,
    d.duration,
    d.aspectRatios.map((r) => ratioLabel(copy, r)).join(', '),
    d.quantity !== null ? interpolate(s.quantityUnit, { count: d.quantity }) : '',
    d.channels.map((ch) => copy.channels[ch]).join(', '),
  ].filter(Boolean);

  const scheduleLine =
    brief.schedule.startsOn || brief.schedule.dueOn
      ? `${brief.schedule.startsOn ?? s.unspecified} ~ ${brief.schedule.dueOn ?? s.unspecified}`
      : s.unspecified;

  return (
    <dl className="bw-meta bw-terms-summary" data-intake-brief-summary>
      <div>
        <dt>{s.track}</dt>
        <dd>
          <strong>{copy.tracks[brief.track].title}</strong>
        </dd>
      </div>
      {brief.campaign ? (
        <>
          {brief.campaign.campaignMode ? (
            <div>
              <dt>{locale === 'en' ? 'Campaign mode' : '캠페인 운영 방식'}</dt>
              <dd>{campaignModeLabel(brief.campaign.campaignMode, locale)}</dd>
            </div>
          ) : null}
          <div>
            <dt>{s.participantMix}</dt>
            <dd>{copy.campaignOptions.participantMix[brief.campaign.participantMix].title}</dd>
          </div>
          <div>
            <dt>{s.selectionMode}</dt>
            <dd>
              {copy.campaignOptions.selectionMode[brief.campaign.selectionMode].title}
              {brief.campaign.selectionMode === 'open_ugc' && brief.campaign.participantCap
                ? ` (${brief.campaign.participantCap})`
                : ''}
            </dd>
          </div>
          <div>
            <dt>{s.formatStyle}</dt>
            <dd>{copy.campaignOptions.formatStyle[brief.campaign.formatStyle]}</dd>
          </div>
          <div>
            <dt>{s.participantScale}</dt>
            <dd>{copy.campaignOptions.participantScale[brief.campaign.participantScale]}</dd>
          </div>
          {brief.campaign.settlementWindowDays || brief.campaign.payoutModel || brief.campaign.reviewTiming ? (
            <div>
              <dt>{locale === 'en' ? 'Measurement & review' : '정산 · 검수 방식'}</dt>
              <dd>
                {[
                  brief.campaign.settlementWindowDays ? `D+${brief.campaign.settlementWindowDays}` : null,
                  brief.campaign.payoutModel ? payoutModelLabel(brief.campaign.payoutModel, locale) : null,
                  brief.campaign.reviewTiming ? reviewTimingLabel(brief.campaign.reviewTiming, locale) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </dd>
            </div>
          ) : null}
          {brief.campaign.freestyleGuidelines && brief.campaign.freestyleGuidelines.length > 0 ? (
            <div>
              <dt>{locale === 'en' ? 'Required guidelines' : '필수 가이드라인'}</dt>
              <dd>{brief.campaign.freestyleGuidelines.join(' · ')}</dd>
            </div>
          ) : null}
        </>
      ) : null}
      {brief.templatePass ? (
        <div>
          <dt>{locale === 'en' ? 'Template pass plan' : '전용 템플릿 규모'}</dt>
          <dd>
            {brief.templatePass.expectedCreators ? `${brief.templatePass.expectedCreators} · ` : ''}
            {brief.templatePass.usageScope || s.unspecified}
          </dd>
        </div>
      ) : null}
      {brief.budgetNote ? (
        <div>
          <dt>{locale === 'en' ? 'Budget note' : '구상 예산 메모'}</dt>
          <dd>{brief.budgetNote}</dd>
        </div>
      ) : null}
      <div>
        <dt>{s.goal}</dt>
        <dd className="bw-prose">{brief.summary}</dd>
      </div>
      {brief.briefText ? (
        <div>
          <dt>{s.briefNotes}</dt>
          <dd className="bw-prose" style={{ whiteSpace: 'pre-wrap' }}>
            {brief.briefText}
          </dd>
        </div>
      ) : null}
      <div>
        <dt>{s.deliverables}</dt>
        <dd>{deliverableParts.length > 0 ? deliverableParts.join(' · ') : s.unspecified}</dd>
      </div>
      <div>
        <dt>{s.schedule}</dt>
        <dd>{scheduleLine}</dd>
      </div>
      <div>
        <dt>{s.budget}</dt>
        <dd>{copy.budgets[brief.budgetBand]}</dd>
      </div>
      <div>
        <dt>{s.contact}</dt>
        <dd>
          {brief.contact.name} · {copy.contactChannels[brief.contact.channel]} ({brief.contact.value})
          {brief.contact.approver ? ` · ${s.approverPrefix}: ${brief.contact.approver}` : ''}
        </dd>
      </div>
      {brief.briefFileNames.length > 0 ? (
        <div>
          <dt>{s.files}</dt>
          <dd>{brief.briefFileNames.join(', ')}</dd>
        </div>
      ) : null}
      {brief.studioAssetIds.length > 0 ? (
        <div>
          <dt>{interpolate(s.brandAssets, { count: brief.studioAssetIds.length })}</dt>
          <dd>{brief.studioAssetIds.length}</dd>
        </div>
      ) : null}
    </dl>
  );
}
