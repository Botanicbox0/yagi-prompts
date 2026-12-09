import type { RoomTrack } from '@/lib/brand-rooms/overview';
import type { BrandProjectSummary } from '@/lib/brands/workspace/types';
import type { CampaignOpsCopy } from '@/messages/campaign-ops';
import type { CampaignOpsV2Copy } from '@/messages/campaign-ops-v2';
import type { BrandCopy } from '../action-form';
import type { CampaignListRooms } from '../campaign-list';
import {
  CampaignModeExplainer,
  ProductionPipelineStrip,
} from '../motion/workflow-explainers';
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
import { ReelCard } from './reel-card';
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
}: CampaignOpsPageViewProps) {
  const section = kind === 'campaigns' ? copy.campaigns : copy.production;
  const pageTitle = copy.rail[kind];
  const state = campaignOpsPageState(projects);
  const startHref = campaignOpsStartHref(kind, organizationId);
  const steps = campaignOpsSteps(kind, copy);

  const cHero = copy.campaigns.hero;
  const pHero = copy.production.hero;

  const formatStarters = [
    {
      key: 'wearable' as const,
      preset: 'wearable_look' as const,
      poster: '/reel/brands/house-runway-1080p.jpg',
      video: '/reel/brands/house-runway-1080p.mp4',
      text: copy.campaigns.formats.wearable,
    },
    {
      key: 'beauty' as const,
      preset: 'beauty_closeup' as const,
      poster: '/reel/landing/v7/rx-beauty-world.jpg',
      video: '/reel/landing/v7/rx-beauty-world.mp4',
      text: copy.campaigns.formats.beauty,
    },
    {
      key: 'challenge' as const,
      preset: 'trend_challenge' as const,
      poster: '/reel/campaigns/highteen.jpg',
      video: '/reel/campaigns/highteen.mp4',
      text: copy.campaigns.formats.challenge,
    },
  ];

  return (
    <div className={s.page} data-campaign-ops-page={kind} data-state={state}>
      {state === 'before' ? (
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
                {kind === 'campaigns' ? (
                  <>
                    <li className={s.proofChip}>{cHero.proofShip}</li>
                    <li className={s.proofChip}>{cHero.proofPeople}</li>
                    <li className={s.proofChip}>{cHero.proofSafety}</li>
                  </>
                ) : (
                  <>
                    <li className={s.proofChip}>{pHero.proofBoard}</li>
                    <li className={s.proofChip}>{pHero.proofReview}</li>
                    <li className={s.proofChip}>{pHero.proofArchive}</li>
                  </>
                )}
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

            {kind === 'campaigns' ? (
              <div className={s.heroVisual} data-campaign-ops-hero-media="">
                <div className={s.transformInput}>
                  <ReelCard
                    poster="/reel/landing/yunseol-peach.jpg"
                    alt={cHero.visualInputLabel}
                    ratio="4 / 5"
                    className={s.transformPoster}
                  />
                  <span className={s.visualCaption}>{cHero.visualInputLabel}</span>
                </div>
                <span className={s.transformArrow} aria-hidden="true">
                  →
                </span>
                <div className={s.transformOutputs}>
                  <div className={s.transformGrid}>
                    <ReelCard
                      poster="/reel/landing/v7/rx-runway-duo.jpg"
                      video="/reel/landing/v7/rx-runway-duo.mp4"
                      alt={cHero.visualOutputLabel}
                      ratio="4 / 5"
                      autoPlay
                    />
                    <ReelCard
                      poster="/reel/landing/v7/rx-runway-model.jpg"
                      video="/reel/landing/v7/rx-runway-model.mp4"
                      alt={cHero.visualOutputLabel}
                      ratio="4 / 5"
                    />
                    <ReelCard
                      poster="/reel/campaigns/retro-phone-01.jpg"
                      video="/reel/campaigns/retro-phone-01.mp4"
                      alt={cHero.visualOutputLabel}
                      ratio="4 / 5"
                    />
                  </div>
                  <span className={s.visualCaption}>{cHero.visualOutputLabel}</span>
                </div>
              </div>
            ) : (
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
            )}
          </section>

          {kind === 'campaigns' ? (
            <>
              <section
                className={s.sectionBlock}
                aria-labelledby="campaign-ops-audience-heading"
                data-campaign-ops-audience=""
              >
                <div className={s.sectionHead}>
                  <h2 id="campaign-ops-audience-heading" className={s.sectionTitle}>
                    {copy.campaigns.audience.title}
                  </h2>
                  <p className={s.sectionSub}>{copy.campaigns.audience.subtitle}</p>
                </div>
                <div className={s.audienceGrid}>
                  <article className={s.audienceCard} data-audience-card="influencers">
                    <ReelCard
                      poster="/reel/brands/city-fashion.jpg"
                      video="/reel/brands/city-fashion.mp4"
                      alt={copy.campaigns.audience.influencers.title}
                      ratio="4 / 5"
                      className={s.audienceMedia}
                    />
                    <div className={s.audienceBody}>
                      <h3 className={s.cardTitle}>{copy.campaigns.audience.influencers.title}</h3>
                      <p className={s.cardDesc}>{copy.campaigns.audience.influencers.body}</p>
                      <ul className={s.bulletList}>
                        <li>{copy.campaigns.audience.influencers.pointOne}</li>
                        <li>{copy.campaigns.audience.influencers.pointTwo}</li>
                      </ul>
                      {canRequest ? (
                        <a
                          href={campaignOpsIntakeHref(organizationId, {
                            track: 'creator_campaign',
                            mix: 'influencers',
                          })}
                          className={`bs-btn ${s.cardCta}`}
                          data-variant="ghost"
                          data-size="sm"
                        >
                          <span>{copy.campaigns.audience.influencers.cta}</span>
                          <span aria-hidden="true">→</span>
                        </a>
                      ) : null}
                    </div>
                  </article>

                  <article className={s.audienceCard} data-audience-card="everyday">
                    <ReelCard
                      poster="/reel/brands/y2k-flip-phone.jpg"
                      video="/reel/brands/y2k-flip-phone.mp4"
                      alt={copy.campaigns.audience.everyday.title}
                      ratio="4 / 5"
                      className={s.audienceMedia}
                    />
                    <div className={s.audienceBody}>
                      <h3 className={s.cardTitle}>{copy.campaigns.audience.everyday.title}</h3>
                      <p className={s.cardDesc}>{copy.campaigns.audience.everyday.body}</p>
                      <ul className={s.bulletList}>
                        <li>{copy.campaigns.audience.everyday.pointOne}</li>
                        <li>{copy.campaigns.audience.everyday.pointTwo}</li>
                      </ul>
                      {canRequest ? (
                        <a
                          href={campaignOpsIntakeHref(organizationId, {
                            track: 'creator_campaign',
                            mix: 'everyday',
                          })}
                          className={`bs-btn ${s.cardCta}`}
                          data-variant="ghost"
                          data-size="sm"
                        >
                          <span>{copy.campaigns.audience.everyday.cta}</span>
                          <span aria-hidden="true">→</span>
                        </a>
                      ) : null}
                    </div>
                  </article>
                </div>
              </section>

              <section
                className={s.sectionBlock}
                aria-labelledby="campaign-ops-formats-heading"
                data-campaign-ops-formats=""
              >
                <div className={s.sectionHead}>
                  <h2 id="campaign-ops-formats-heading" className={s.sectionTitle}>
                    {copy.campaigns.formats.title}
                  </h2>
                  <p className={s.sectionSub}>{copy.campaigns.formats.subtitle}</p>
                </div>
                <div className={s.formatsGrid}>
                  {formatStarters.map((item) => (
                    <article key={item.key} className={s.formatCard} data-format-preset={item.preset}>
                      <ReelCard
                        poster={item.poster}
                        video={item.video}
                        alt={item.text.title}
                        ratio="4 / 5"
                        label={item.text.meta}
                      />
                      <div className={s.formatCopy}>
                        <h3 className={s.cardTitle}>{item.text.title}</h3>
                        <p className={s.cardDesc}>{item.text.body}</p>
                        {canRequest ? (
                          <a
                            href={campaignOpsIntakeHref(organizationId, {
                              track: 'creator_campaign',
                              preset: item.preset,
                            })}
                            className={`bs-btn ${s.cardCta}`}
                            data-variant="ghost"
                            data-size="sm"
                          >
                            <span>{copy.campaigns.formats.cta}</span>
                            <span aria-hidden="true">→</span>
                          </a>
                        ) : null}
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            </>
          ) : (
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
          )}

          {opsCopy && kind === 'campaigns' ? (
            <CampaignModeExplainer
              copy={opsCopy.explainers}
              density="rich"
              organizationId={organizationId}
              canRequest={canRequest}
            />
          ) : null}
          {opsCopy && kind === 'production' ? (
            <ProductionPipelineStrip copy={opsCopy.explainers} />
          ) : null}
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
          {canRequest && kind === 'campaigns' ? (
            <div className={s.afterQuickBar} data-campaign-ops-after-formats="">
              <span className={s.afterQuickLabel}>{copy.campaigns.afterGuide.title}</span>
              <div className={s.afterQuickChips}>
                <a
                  href={campaignOpsIntakeHref(organizationId, {
                    track: 'creator_campaign',
                    mix: 'influencers',
                  })}
                  className={s.quickChip}
                >
                  {copy.campaigns.audience.influencers.title}
                </a>
                <a
                  href={campaignOpsIntakeHref(organizationId, {
                    track: 'creator_campaign',
                    mix: 'everyday',
                  })}
                  className={s.quickChip}
                >
                  {copy.campaigns.audience.everyday.title}
                </a>
                {formatStarters.map((item) => (
                  <a
                    key={item.key}
                    href={campaignOpsIntakeHref(organizationId, {
                      track: 'creator_campaign',
                      preset: item.preset,
                    })}
                    className={s.quickChip}
                  >
                    {item.text.title}
                  </a>
                ))}
              </div>
            </div>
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
          {opsCopy && kind === 'campaigns' ? (
            <CampaignModeExplainer
              copy={opsCopy.explainers}
              density="compact"
              organizationId={organizationId}
              canRequest={canRequest}
            />
          ) : null}
          {opsCopy && kind === 'production' ? (
            <ProductionPipelineStrip copy={opsCopy.explainers} />
          ) : null}
        </>
      )}
    </div>
  );
}
