import { CAMPAIGN_CURATED_FORMATS } from '@/lib/a2ui/surfaces/campaign-intake';
import type { RoomTrack } from '@/lib/brand-rooms/overview';
import { VIRAL_MULTI_FACE_TEMPLATES } from '@/lib/brands/workspace/ops-home-model';
import type { BrandProjectSummary } from '@/lib/brands/workspace/types';
import type { CampaignOpsCopy } from '@/messages/campaign-ops';
import type { CampaignOpsV2Copy } from '@/messages/campaign-ops-v2';
import type { BrandCopy } from '../action-form';
import type { CampaignListRooms } from '../campaign-list';
import { ProductionPipelineStrip } from '../motion/workflow-explainers';
import { ProcessStage } from '../process-stage';
import { CampaignOpsAfterHeader } from './header-after';
import {
  campaignOpsIntakeHref,
  campaignOpsPageState,
  campaignOpsStartHref,
  campaignOpsSteps,
  type CampaignOpsKind,
} from './model';
import { CampaignOpsList } from './ops-list';
import { BrandConsumerLaunchStrip } from './consumer-launch-strip';
import { ReelCard } from './reel-card';
import type { BrandLinkedCampaignSummary } from '@/lib/campaigns/brand-launch';
import s from './campaign-ops.module.css';

export interface CampaignOpsPageViewProps {
  kind: CampaignOpsKind;
  organizationId: string;
  projects: readonly BrandProjectSummary[];
  canRequest: boolean;
  locale: 'ko' | 'en';
  copy: CampaignOpsCopy;
  b: BrandCopy;
  rooms: CampaignListRooms;
  trackLabels: Record<RoomTrack, string>;
  selfStudioClosed?: boolean;
  opsCopy?: CampaignOpsV2Copy['ops'];
  linkedCampaigns?: readonly BrandLinkedCampaignSummary[];
}

export function CampaignOpsPageView({
  kind,
  organizationId,
  projects,
  canRequest,
  locale,
  copy,
  b,
  rooms,
  trackLabels,
  selfStudioClosed = false,
  opsCopy,
  linkedCampaigns = [],
}: CampaignOpsPageViewProps) {
  const section = kind === 'campaigns' ? copy.campaigns : copy.production;
  const pageTitle = copy.rail[kind];
  const state = campaignOpsPageState(projects);
  const startHref = campaignOpsStartHref(kind, organizationId);
  const steps = campaignOpsSteps(kind, copy);

  const pHero = copy.production.hero;

  const viralFormatMap = new Map(CAMPAIGN_CURATED_FORMATS.map((fmt) => [fmt.id, fmt]));
  const recommendedFormats = VIRAL_MULTI_FACE_TEMPLATES.map((tpl) => {
    const meta = viralFormatMap.get(tpl.formatId);
    const localized = meta ? meta[locale] : { title: tpl.id, summary: '' };
    return {
      id: tpl.formatId,
      poster: tpl.master.poster,
      video: tpl.master.video,
      title: localized.title,
      summary: localized.summary,
    };
  });

  const activeCampaignCount = projects.filter((p) => p.status === 'active').length;
  const pendingCampaignCount = projects.reduce((sum, p) => sum + (p.overview?.pending ?? 0), 0);
  const publishedCampaignCount = projects.reduce((sum, p) => sum + (p.overview?.published ?? 0), 0);

  return (
    <div className={s.page} data-campaign-ops-page={kind} data-state={state}>
      {state === 'before' ? (
        kind === 'campaigns' ? (
          <>
            <header className={s.beforeHead}>
              <h1 className={s.pageTitle}>{pageTitle}</h1>
              <p className={s.lead}>{section.lead}</p>
            </header>

            <section className={s.emptyStage} data-campaign-ops-empty-stage="true">
              <div className={s.emptyStageCopy}>
                <span className={s.emptyEyebrow}>{copy.campaigns.emptyStage.eyebrow}</span>
                <h2 className={s.heroTitle}>{section.hero.title}</h2>
                <p className={s.heroBody}>{section.hero.body}</p>
                <ol className={s.emptyStepStrip}>
                  <li className={s.emptyStepPill}>{copy.campaigns.emptyStage.stepOne}</li>
                  <li className={s.emptyStepPill}>{copy.campaigns.emptyStage.stepTwo}</li>
                  <li className={s.emptyStepPill}>{copy.campaigns.emptyStage.stepThree}</li>
                </ol>
              </div>
              {canRequest ? (
                <div className={s.emptyStageAction}>
                  <a
                    href={startHref}
                    className={`bs-btn ${s.heroAction}`}
                    data-variant="solid"
                    data-size="md"
                    data-campaign-ops-start=""
                  >
                    {section.hero.cta}
                  </a>
                </div>
              ) : null}
            </section>

            <section
              className={s.sectionBlock}
              aria-labelledby="campaign-ops-formats-heading"
              data-campaign-ops-formats=""
            >
              <div className={s.sectionHead}>
                <h2 id="campaign-ops-formats-heading" className={s.sectionTitle}>
                  {copy.campaigns.emptyStage.recommendedTitle}
                </h2>
              </div>
              <div className={s.recommendedGrid}>
                {recommendedFormats.map((item) => (
                  <article key={item.id} className={s.recommendedCard} data-recommended-format={item.id}>
                    <ReelCard
                      poster={item.poster}
                      video={item.video}
                      alt={item.title}
                      ratio="16 / 9"
                    />
                    <div className={s.recommendedBody}>
                      <h3 className={s.cardTitle}>{item.title}</h3>
                      <p className={s.cardDesc}>{item.summary}</p>
                      {canRequest ? (
                        <a
                          href={campaignOpsIntakeHref(organizationId, {
                            track: 'creator_campaign',
                            format: item.id,
                          })}
                          className={`bs-btn ${s.cardCta}`}
                          data-variant="ghost"
                          data-size="sm"
                        >
                          <span>{copy.campaigns.emptyStage.recommendedCta}</span>
                          <span aria-hidden="true">→</span>
                        </a>
                      ) : null}
                    </div>
                  </article>
                ))}
              </div>
            </section>

            <details className={s.howDisclosure} data-campaign-ops-how="">
              <summary className={s.howSummary}>{section.how.title}</summary>
              <div className={s.howDisclosureBody}>
                <ProcessStage
                  steps={steps}
                  ariaLabel={section.how.title}
                  exampleCaption={section.how.example}
                  pic={copy.pic}
                  variant="page"
                />
              </div>
            </details>
          </>
        ) : (
          <>
            <header className={s.beforeHead}>
              <h1 className={s.pageTitle}>{pageTitle}</h1>
              <p className={s.lead}>{section.lead}</p>
            </header>

            <section className={`${s.hero} ${s.heroGrid}`} data-campaign-ops-hero="">
              <div className={s.heroMain}>
                <div className={s.heroCopy}>
                  <h2 className={s.heroTitle}>{section.hero.title}</h2>
                  <p className={s.heroBody}>{section.hero.body}</p>
                </div>
                <ul className={s.proofRow} aria-label={section.hero.title}>
                  <li className={s.proofChip}>{pHero.proofBoard}</li>
                  <li className={s.proofChip}>{pHero.proofReview}</li>
                  <li className={s.proofChip}>{pHero.proofArchive}</li>
                </ul>
                {canRequest ? (
                  <div className={s.heroActions}>
                    <a
                      href={startHref}
                      className={`bs-btn ${s.heroAction}`}
                      data-variant="solid"
                      data-size="md"
                      data-campaign-ops-start=""
                    >
                      {section.hero.cta}
                    </a>
                  </div>
                ) : null}
              </div>

              <div className={s.prodVisual} data-campaign-ops-hero-media="">
                <ReelCard
                  poster="/reel/brands/house-french-blue-hero-1080p.jpg"
                  video="/reel/brands/house-french-blue-hero-1080p.mp4"
                  alt={copy.production.tracks.film.title}
                  ratio="4 / 5"
                  autoPlay
                />
                <ReelCard
                  poster="/reel/brands/studio-editorial-blue-1080p.jpg"
                  video="/reel/brands/studio-editorial-blue-1080p.mp4"
                  alt={copy.production.tracks.template.title}
                  ratio="4 / 5"
                />
              </div>
            </section>

            <section
              className={s.sectionBlock}
              aria-labelledby="campaign-ops-tracks-heading"
              data-campaign-ops-tracks=""
            >
              <div className={s.sectionHead}>
                <h2 id="campaign-ops-tracks-heading" className={s.sectionTitle}>
                  {copy.production.tracks.title}
                </h2>
              </div>
              <div className={s.tracksGrid}>
                <article className={s.audienceCard} data-production-track="studio_film">
                  <ReelCard
                    poster="/reel/brands/house-french-blue-hero-1080p.jpg"
                    video="/reel/brands/house-french-blue-hero-1080p.mp4"
                    alt={copy.production.tracks.film.title}
                    ratio="4 / 5"
                    className={s.audienceMedia}
                  />
                  <div className={s.audienceBody}>
                    <h3 className={s.cardTitle}>{copy.production.tracks.film.title}</h3>
                    <p className={s.cardDesc}>{copy.production.tracks.film.body}</p>
                    {canRequest ? (
                      <a
                        href={campaignOpsIntakeHref(organizationId, { track: 'studio_film' })}
                        className={`bs-btn ${s.cardCta}`}
                        data-variant="ghost"
                        data-size="sm"
                      >
                        <span>{copy.production.tracks.film.cta}</span>
                        <span aria-hidden="true">→</span>
                      </a>
                    ) : null}
                  </div>
                </article>

                {!selfStudioClosed ? (
                  <article className={s.audienceCard} data-production-track="template_build">
                    <ReelCard
                      poster="/reel/brands/tea-editorial.jpg"
                      video="/reel/brands/tea-editorial.mp4"
                      alt={copy.production.tracks.template.title}
                      ratio="4 / 5"
                      className={s.audienceMedia}
                    />
                    <div className={s.audienceBody}>
                      <h3 className={s.cardTitle}>{copy.production.tracks.template.title}</h3>
                      <p className={s.cardDesc}>{copy.production.tracks.template.body}</p>
                      {canRequest ? (
                        <a
                          href={campaignOpsIntakeHref(organizationId, { track: 'template_build' })}
                          className={`bs-btn ${s.cardCta}`}
                          data-variant="ghost"
                          data-size="sm"
                        >
                          <span>{copy.production.tracks.template.cta}</span>
                          <span aria-hidden="true">→</span>
                        </a>
                      ) : null}
                    </div>
                  </article>
                ) : null}
              </div>
            </section>

            {opsCopy ? <ProductionPipelineStrip copy={opsCopy.explainers} /> : null}
            <section className={s.howSection} aria-labelledby="campaign-ops-how-heading" data-campaign-ops-how="">
              <h2 id="campaign-ops-how-heading" className={s.howTitle}>
                {section.how.title}
              </h2>
              <ProcessStage
                steps={steps}
                ariaLabel={section.how.title}
                exampleCaption={section.how.example}
                pic={copy.pic}
                variant="page"
              />
            </section>
          </>
        )
      ) : (
        <>
          <CampaignOpsAfterHeader
            title={pageTitle}
            howTitle={section.how.title}
            closeLabel={copy.shared.howClose}
            exampleCaption={section.how.example}
            steps={steps}
            pic={copy.pic}
            startHref={startHref}
            ctaLabel={section.hero.cta}
            canRequest={canRequest}
          />
          {kind === 'campaigns' ? (
            <section className={s.resultsStrip} data-campaign-ops-results-strip="true">
              <div className={s.resultsStatCard}>
                <span className={s.resultsStatLabel}>{copy.campaigns.resultsStrip.total}</span>
                <strong className={s.resultsStatValue}>{projects.length}</strong>
              </div>
              <div className={s.resultsStatCard}>
                <span className={s.resultsStatLabel}>{copy.campaigns.resultsStrip.active}</span>
                <strong className={s.resultsStatValue}>{activeCampaignCount}</strong>
              </div>
              <div className={s.resultsStatCard}>
                <span className={s.resultsStatLabel}>{copy.campaigns.resultsStrip.pending}</span>
                <strong className={s.resultsStatValue}>{pendingCampaignCount}</strong>
              </div>
              <div className={s.resultsStatCard}>
                <span className={s.resultsStatLabel}>{copy.campaigns.resultsStrip.published}</span>
                <strong className={s.resultsStatValue}>{publishedCampaignCount}</strong>
              </div>
            </section>
          ) : null}
          {kind === 'campaigns' && projects.length > 0 ? (
            <BrandConsumerLaunchStrip
              locale={locale}
              projects={projects.map((p) => ({ id: p.id, title: p.title, status: p.status }))}
              linked={linkedCampaigns}
              canLaunch={canRequest}
            />
          ) : null}
          {canRequest && kind === 'production' && !selfStudioClosed ? (
            <div className={s.afterQuickBar} data-campaign-ops-after-tracks="">
              <span className={s.afterQuickLabel}>{copy.production.tracks.title}</span>
              <div className={s.afterQuickChips}>
                <a href={campaignOpsIntakeHref(organizationId, { track: 'studio_film' })} className={s.quickChip}>
                  {copy.production.tracks.film.title}
                </a>
                <a href={campaignOpsIntakeHref(organizationId, { track: 'template_build' })} className={s.quickChip}>
                  {copy.production.tracks.template.title}
                </a>
              </div>
            </div>
          ) : null}
          <CampaignOpsList
            kind={kind}
            organizationId={organizationId}
            projects={projects}
            listTitle={section.list.title}
            listEmpty={section.list.empty}
            allLabel={copy.shared.filterAll}
            detailLabel={copy.campaigns.afterGuide.detailLink}
            b={b}
            locale={locale}
            rooms={rooms}
            trackLabels={trackLabels}
            opsCopy={opsCopy}
          />
          {opsCopy && kind === 'production' ? (
            <ProductionPipelineStrip copy={opsCopy.explainers} />
          ) : null}
        </>
      )}
    </div>
  );
}
