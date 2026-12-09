import type { CampaignOpsV2Copy } from '@/messages/campaign-ops-v2';
import { campaignOpsIntakeHref } from '../campaign-ops/model';
import s from './workflow-explainers.module.css';

export function CampaignModeExplainer({
  copy,
  density = 'compact',
  organizationId,
  canRequest = false,
}: {
  copy: CampaignOpsV2Copy['ops']['explainers'];
  density?: 'rich' | 'compact';
  organizationId?: string;
  canRequest?: boolean;
}) {
  const modes: Array<{
    key: 'locked_format' | 'freestyle' | 'contest';
    poster: string;
    presetParam: 'wearable_look' | 'beauty_closeup' | 'trend_challenge';
  }> = [
    {
      key: 'locked_format',
      poster: '/reel/brands/house-runway-1080p.jpg',
      presetParam: 'wearable_look',
    },
    {
      key: 'freestyle',
      poster: '/reel/brands/studio-editorial-blue-1080p.jpg',
      presetParam: 'beauty_closeup',
    },
    {
      key: 'contest',
      poster: '/reel/brands/studio-rain-editorial-1080p.jpg',
      presetParam: 'trend_challenge',
    },
  ];

  return (
    <section
      className={`${s.explainerSection} ${density === 'rich' ? s.densityRich : s.densityCompact}`}
      aria-labelledby="ops-campaign-mode-explainer"
      data-campaign-mode-explainer=""
    >
      <div className={s.explainerHead}>
        <div>
          <h2 id="ops-campaign-mode-explainer" className={s.explainerTitle}>
            {copy.campaignsTitle}
          </h2>
          <p className={s.explainerSubtitle}>{copy.campaignsSubtitle}</p>
        </div>
      </div>

      <div className={s.modeGrid}>
        {modes.map((item) => {
          const text = copy.modes[item.key];
          const href =
            organizationId && canRequest
              ? campaignOpsIntakeHref(organizationId, {
                  track: 'creator_campaign',
                  preset: item.presetParam,
                })
              : undefined;
          return (
            <article key={item.key} className={s.modeCard} data-explainer-mode={item.key}>
              <div className={s.visualStage} aria-hidden="true">
                <img src={item.poster} alt="" loading="eager" decoding="async" className={s.stageBackdrop} />
                <div className={s.stageScrim} />
                {item.key === 'locked_format' ? (
                  <div className={s.lockedDiagram}>
                    <span className={s.masterCard}>9:16</span>
                    <span className={s.syncLine} />
                    <div className={s.fanOutCluster}>
                      <span className={s.cutSlice} />
                      <span className={s.cutSlice} />
                      <span className={s.cutSlice} />
                      <span className={s.cutSlice} />
                    </div>
                  </div>
                ) : item.key === 'freestyle' ? (
                  <div className={s.freestyleDiagram}>
                    <div className={s.morphFrame}>
                      <span className={s.frameCorner} />
                      <span className={s.ratioTag}>9:16 · 4:5 · 16:9</span>
                    </div>
                  </div>
                ) : (
                  <div className={s.contestDiagram}>
                    <div className={s.entryDots}>
                      <span className={s.entryDot} />
                      <span className={s.entryDot} />
                      <span className={s.entryDot} />
                      <span className={s.entryDot} />
                      <span className={s.entryDot} />
                    </div>
                    <span className={s.funnelStem} />
                    <span className={s.winnerPill}>★</span>
                  </div>
                )}
                <span className={s.stageLabel}>{text.ratioLabel}</span>
              </div>

              <div className={s.modeBody}>
                <div className={s.modeMetaRow}>
                  <span className={s.modeBadge}>{text.badge}</span>
                  <span className={s.modeMetricTag}>{text.metricTag}</span>
                </div>
                <h3 className={s.modeTitle}>
                  {href ? (
                    <a href={href} className={s.modeTitleLink}>
                      {text.title}
                    </a>
                  ) : (
                    text.title
                  )}
                </h3>
                <p className={s.modeDesc}>{text.desc}</p>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

export function ProductionPipelineStrip({
  copy,
}: {
  copy: CampaignOpsV2Copy['ops']['explainers'];
}) {
  const steps = [
    { key: 'brief', num: '01', label: copy.productionSteps.brief },
    { key: 'storyboard', num: '02', label: copy.productionSteps.storyboard },
    { key: 'draft', num: '03', label: copy.productionSteps.draft },
    { key: 'master', num: '04', label: copy.productionSteps.master },
  ];

  return (
    <section
      className={s.pipelineSection}
      aria-labelledby="ops-production-pipeline-strip"
      data-production-pipeline-strip=""
    >
      <div className={s.explainerHead}>
        <div>
          <h2 id="ops-production-pipeline-strip" className={s.explainerTitle}>
            {copy.productionTitle}
          </h2>
          <p className={s.explainerSubtitle}>{copy.productionSubtitle}</p>
        </div>
      </div>

      <div className={s.pipelineRail}>
        <div className={s.playheadTrack} aria-hidden="true">
          <span className={s.playheadSweep} />
        </div>
        <ol className={s.pipelineSteps}>
          {steps.map((step) => (
            <li key={step.key} className={s.pipelineNode} data-pipeline-step={step.key}>
              <span className={s.pipelineNum}>{step.num}</span>
              <span className={s.pipelineLabel}>{step.label}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function TemplateSeatRing({
  used,
  max,
  ariaLabel,
}: {
  used: number;
  max: number;
  ariaLabel: string;
}) {
  const safeMax = Math.max(1, max);
  const clamped = Math.max(0, Math.min(safeMax, used));
  const radius = 21;
  const circumference = 2 * Math.PI * radius;
  const ratio = clamped / safeMax;
  const dashOffset = circumference * (1 - ratio);

  return (
    <div className={s.seatRingWrap} role="img" aria-label={ariaLabel} data-template-seat-ring="">
      <svg viewBox="0 0 52 52" className={s.seatRingSvg} aria-hidden="true">
        <circle cx="26" cy="26" r={radius} className={s.seatRingTrack} />
        <circle
          cx="26"
          cy="26"
          r={radius}
          className={s.seatRingFill}
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          transform="rotate(-90 26 26)"
        />
      </svg>
      <span className={s.seatRingValue}>
        {used}/{max}
      </span>
    </div>
  );
}
