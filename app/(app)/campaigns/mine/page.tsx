import { getViewer } from '@/lib/auth/viewer';
import { linkedParticipationIds } from '@/lib/campaigns/collaboration/service';
import { collaborationCopy } from '@/messages/campaign-collaboration';
import { getSqlRunner } from '@/lib/db/connect';
import { getLocaleFromHeaders } from '@/lib/i18n/server';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { formatDate, interpolate, localize } from '@/lib/i18n/format';
import { formatCampaignDateTime } from '@/lib/campaigns/dates';
import { signInHref } from '@/lib/billing/links';
import { loadMyCampaigns } from '@/lib/campaigns/service';
import { listUserTemplateContracts } from '@/lib/brands/templates/service';
import { payoutSentence } from '@/lib/campaigns/copy';
import { MY_CAMPAIGNS_PATH, campaignHref, campaignsHref, campaignMakePath } from '@/lib/campaigns/links';
import { renderHref } from '@/lib/renders/share';
import { applicationStep, formatWon } from '@/lib/campaigns/state';
import { URL_MAX } from '@/lib/campaigns/schemas';
import { AppHeader } from '@/components/app/app-header';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { OPEN_CAMPAIGNS_PATH } from '@/lib/influencers/rules';
import { campaignLabels } from '@/components/campaigns/labels';
import { TextSwap } from '@/components/ui/text-swap';
import { reportViewsAction, submitDraftAction, submitPostAction } from './actions';

/**
 * `/campaigns/mine` — every campaign the signed-in creator applied to, each with its five-step
 * bar, and the two forms a creator ever needs: the post link (when selected) and the seven-day
 * view count (when posted). The payout sentence here is the same one they applied under.
 */
export const dynamic = 'force-dynamic';

const INPUT = 'w-full rounded-xl border border-[#E4E4E7] bg-white px-3 py-2 text-sm text-[#09090B] outline-none transition-colors duration-[160ms] focus:border-[#FF58AE]';

type SearchParams = Record<string, string | string[] | undefined>;
const one = (params: SearchParams, key: string): string | undefined => {
  const value = params[key];
  return typeof value === 'string' ? value : undefined;
};

export default async function MyCampaignsPage({ searchParams }: { searchParams?: Promise<SearchParams> }) {
  const [locale, viewer, query] = await Promise.all([getLocaleFromHeaders(), getViewer(), searchParams ?? Promise.resolve({} as SearchParams)]);
  const dict = getDictionary(locale);
  const c = dict.campaigns;
  const v2c = dict.campaignOpsV2.consumer;
  const labels = campaignLabels(dict);
  const sql = await getSqlRunner();
  const [mine, signedTemplates] =
    viewer.userId === null || sql === null
      ? [[], []]
      : await Promise.all([
          loadMyCampaigns({ sql }, viewer.userId),
          listUserTemplateContracts(sql, viewer.userId),
        ]);
  const linked = sql ? await linkedParticipationIds(sql, mine.map(({ application }) => application.id)) : new Set<string>();
  const ok = one(query, 'ok');
  const err = one(query, 'err');
  const steps = [c.stepApplied, c.stepSelected, c.stepPosted, c.stepVerified, c.stepPaid];

  const notice = (() => {
    if (ok === 'posted') return c.postSaved;
    if (ok === 'draft') return v2c.draftWaitingBadge;
    if (ok === 'views') return c.viewsSaved;
    switch (err) {
      case 'production_required':
        return c.production.errors.production_required;
      case 'draft_approval_required':
        return v2c.draftRequiredBody;
      case 'sign_in_required':
        return c.errSignIn;
      case 'wrong_platform':
        return c.errWrongPlatform;
      case 'not_open':
        return c.errPostNotOpen;
      case 'not_selected':
      case 'not_posted':
      case 'not_found':
        return c.errNotFound;
      case 'invalid':
        return c.errInvalid;
      default:
        return null;
    }
  })();

  return (
    <PersonalIdentity>
    <div data-section data-theme="light" className="section min-h-screen">
      <AppHeader locale={locale} dict={dict} rest={MY_CAMPAIGNS_PATH} signedIn />

      <main id="main" className="band py-16 lg:py-20">
        <p className="text-xs font-medium text-[#71717A]">{c.eyebrow}</p>
        <h1 className="audience-title mt-4 text-[#09090B]">{c.mineTitle}</h1>
        <p className="mt-6 max-w-detail text-[0.9375rem] leading-relaxed text-[#52525B]">{c.mineLede}</p>
        <a href={OPEN_CAMPAIGNS_PATH} data-open-campaigns-link className="mt-4 inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">{dict.social.browse} →</a>

        {notice && (
          <p role="status" data-mine-notice={ok ?? err} className={`mt-6 max-w-detail rounded-2xl border px-4 py-3 text-[0.95rem] ${err ? 'text-[#CC1573] border-[#CC1573]/40 bg-[#FFF5FA]' : 'border-[#E4E4E7]'}`}>
            {notice}
          </p>
        )}

        {viewer.userId === null ? (
          <a href={signInHref(MY_CAMPAIGNS_PATH, locale)} className="mt-10 inline-flex min-h-12 items-center justify-center rounded-full bg-[#FF58AE] px-6 text-sm font-semibold text-[#09090B] transition-colors duration-[160ms] hover:bg-[#FF389F]">
            <TextSwap>{dict.auth.signIn} →</TextSwap>
          </a>
        ) : mine.length === 0 ? (
          <div className="mt-10 max-w-detail border-t border-[#09090B]/[0.08] pt-8">
            <p className="text-[0.9375rem] text-[#52525B]">{c.mineEmpty}</p>
            <a href={campaignsHref(locale)} className="mt-6 inline-flex min-h-11 items-center text-sm font-semibold text-[#CC1573] underline-offset-4 hover:underline">
              <TextSwap>{c.mineBrowse} →</TextSwap>
            </a>
          </div>
        ) : (
          <ul className="mt-10 flex flex-col gap-6">
            {mine.map(({ application, campaign, canPost, canReportViews, production }) => {
              const step = applicationStep(application.status);
              const title = localize(campaign.title, locale);
              return (
                <li key={application.id} id={application.id} data-my-campaign={campaign.slug} data-status={application.status} className="rounded-[20px] border border-[#09090B]/[0.08] bg-white p-6">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <a href={campaignHref(locale, campaign.slug)} className="text-lg font-bold tracking-tight text-[#09090B] hover:underline">
                        {title}
                      </a>
                      <p className="mt-2 text-xs text-[#71717A] tabular-nums">
                        {campaign.hostName} · {campaign.payout ? payoutSentence(campaign.payout, locale, labels.payout) : '—'}
                      </p>
                    </div>
                    <span data-app-status={application.status} className="rounded-full border border-[#E4E4E7] bg-[#F4F4F5] px-3 py-1 text-xs font-medium text-[#09090B]">
                      {c.appStatus[application.status]}
                    </span>
                  </div>

                  {/* The five steps, the current one in the accent. */}
                  {linked.has(application.id) && <a className="mt-4 inline-block text-sm font-semibold text-[#CC1573] underline" href={`/campaigns/participations/${application.id}`}>{collaborationCopy(locale).open} →</a>}
                  <ol className="mt-6 grid grid-cols-5 gap-2 text-[0.7rem] font-medium tabular-nums">
                    {steps.map((label, index) => (
                      <li key={label} className={`border-t-2 pt-2 ${index + 1 <= step ? 'border-[#FF58AE] text-[#09090B] font-semibold' : 'border-[#E4E4E7] text-[#71717A]'}`}>
                        {index + 1}. {label}
                      </li>
                    ))}
                  </ol>

                  {application.status === 'rejected' && application.rejectReason && (
                    <p className="mt-5 text-xs font-medium text-[#CC1573]">
                      {c.rejectedReason}: {application.rejectReason}
                    </p>
                  )}

                  {production && <div data-campaign-production className="mt-6 rounded-2xl border border-[#E4E4E7] bg-[#FAFAFA] p-5">
                    <p className="text-sm text-[#52525B]">{c.production.sponsored}</p>
                    <div className="mt-3 flex flex-wrap gap-3">
                      {production.canCreate && <a href={campaignMakePath(campaign.slug)} className="inline-flex min-h-11 items-center justify-center rounded-full bg-[#FF58AE] px-5 text-sm font-semibold text-[#09090B] transition-colors duration-[160ms] hover:bg-[#FF389F]">{c.production.create} →</a>}
                      {production.job && <a href={renderHref(production.job.id)} className="inline-flex min-h-11 items-center justify-center rounded-full border border-[#E4E4E7] bg-white px-5 text-sm font-medium text-[#09090B] transition-colors duration-[160ms] hover:bg-[#F4F4F5]">{c.production.result} · {c.production.states[production.job.status as keyof typeof c.production.states]} →</a>}
                    </div>
                    {!production.canCreate && !production.job && (() => {
                      const scheduleDate = campaign.postDeadlineAt ? formatCampaignDateTime(campaign.postDeadlineAt, locale) : null;
                      return (
                        <>
                          <p className="mt-3 text-sm opacity-60">{c.production.errors[production.blockedReason as keyof typeof c.production.errors] ?? c.production.unavailable}</p>
                          {scheduleDate && (
                            <p data-production-schedule-hint className="mt-1.5 text-xs text-[#71717A] tabular-nums">
                              {interpolate(c.production.scheduleHint, { date: scheduleDate })}
                            </p>
                          )}
                        </>
                      );
                    })()}
                    {production.job?.status === 'failed' && !production.canCreate && <p className="mt-3 text-sm opacity-60">{c.production.retryPending}</p>}
                  </div>}
                  {canPost && campaign.reviewTiming === 'pre_publish' && application.draftApprovedAt === null && (
                    <form action={submitDraftAction} data-draft-form className="mt-6 flex flex-col gap-3 rounded-xl border border-hairline p-5">
                      <input type="hidden" name="id" value={application.id} />
                      <strong className="text-sm">{v2c.draftRequiredTitle}</strong>
                      <p className="text-sm opacity-75">{application.draftUrl ? v2c.draftWaitingBadge : v2c.draftRequiredBody}</p>
                      <label className="block">
                        <span className="block font-label text-eyebrow uppercase opacity-60">{v2c.draftUrlLabel}</span>
                        <input
                          type="url"
                          name="draftUrl"
                          required
                          maxLength={URL_MAX}
                          defaultValue={application.draftUrl ?? ''}
                          placeholder="https://..."
                          className={`${INPUT} mt-2`}
                        />
                      </label>
                      <div>
                        <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full border border-[#E4E4E7] bg-white px-5 text-sm font-medium text-[#09090B] transition-colors duration-[160ms] hover:bg-[#F4F4F5]">
                          {application.draftUrl ? v2c.draftResubmitCta : v2c.draftSubmitCta}
                        </button>
                      </div>
                    </form>
                  )}

                  {canPost && (campaign.reviewTiming !== 'pre_publish' || application.draftApprovedAt !== null) && (
                    <form action={submitPostAction} data-post-form className="mt-6 flex flex-col gap-3 border-t border-hairline pt-5">
                      <input type="hidden" name="id" value={application.id} />
                      {campaign.reviewTiming === 'pre_publish' && application.draftApprovedAt !== null ? (
                        <p className="text-xs font-medium text-accent">{v2c.draftApprovedBadge}</p>
                      ) : campaign.selectionMode === 'open_ugc' && application.status === 'selected' ? (
                        <p className="text-xs font-medium text-accent">{v2c.instantSelectedNotice}</p>
                      ) : null}
                      <div>
                        <strong className="text-sm">{v2c.linkGuideTitle}</strong>
                        <p className="mt-1 text-xs opacity-70">
                          {interpolate(v2c.linkGuideBody, { days: String(campaign.settlementWindowDays) })}
                        </p>
                      </div>
                      <label className="block">
                        <span className="block font-label text-eyebrow uppercase opacity-60">{c.fieldPostUrl}</span>
                        <input type="url" name="postUrl" required maxLength={URL_MAX} defaultValue={application.postUrl ?? ''} placeholder="https://www.instagram.com/reel/…" className={`${INPUT} mt-2`} />
                        <span className="mt-1.5 block font-mono text-[0.72rem] opacity-45">
                          {interpolate(c.postHint, {
                            platforms: campaign.platforms.map((p) => labels.platform[p]).join(', '),
                            date: formatCampaignDateTime(campaign.postDeadlineAt, locale) ?? '',
                          })}
                        </span>
                      </label>
                      <label className="flex items-start gap-2.5 text-xs leading-relaxed opacity-85">
                        <input type="checkbox" name="disclosureConfirmed" required defaultChecked={application.disclosureConfirmed} className="mt-0.5" />
                        <span>{v2c.disclosureCheckbox}</span>
                      </label>
                      <div>
                        <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full bg-[#FF58AE] px-6 text-sm font-semibold text-[#09090B] transition-colors duration-[160ms] hover:bg-[#FF389F]">
                          <TextSwap>{application.status === 'rejected' ? c.postResubmit : c.postSubmit}</TextSwap>
                        </button>
                      </div>
                    </form>
                  )}

                  {(application.status === 'posted' || application.status === 'verified' || application.status === 'paid') && application.postUrl && (
                    <p className="mt-5 font-mono text-[0.78rem] break-all opacity-70">
                      <a href={application.postUrl} target="_blank" rel="noopener noreferrer nofollow" className="text-accent">
                        {application.postUrl} ↗
                      </a>
                    </p>
                  )}

                  {(application.status === 'posted' || application.status === 'verified' || application.status === 'paid') &&
                    campaign.measurementMode !== 'creator_self' && (
                      <section className="mt-5 rounded-xl border border-hairline p-4" data-studio-measurement-timeline>
                        <p className="font-label text-eyebrow uppercase text-accent">
                          {interpolate(v2c.measurementTitle, { days: String(campaign.settlementWindowDays) })}
                        </p>
                        <ol className="mt-3 grid grid-cols-3 gap-2 font-mono text-[0.7rem]">
                          {v2c.measurementTimeline.map((label, idx) => {
                            const reached =
                              idx === 0 ||
                              (idx === 1 && (application.viewsSnapshot !== null || application.status === 'verified' || application.status === 'paid')) ||
                              (idx === 2 && application.status === 'paid');
                            return (
                              <li key={label} className={`border-t-2 pt-2 ${reached ? 'border-accent text-accent' : 'border-hairline opacity-45'}`}>
                                {interpolate(label, { days: String(campaign.settlementWindowDays) })}
                              </li>
                            );
                          })}
                        </ol>
                        {application.viewsSnapshot !== null ? (
                          <p className="mt-3 font-mono text-xs">
                            {interpolate(v2c.latestMetricsLabel, {
                              views: application.viewsSnapshot.toLocaleString(locale),
                              likes: (application.latestLikes ?? 0).toLocaleString(locale),
                              comments: (application.latestComments ?? 0).toLocaleString(locale),
                            })}
                          </p>
                        ) : null}
                        {application.computedBonusCents !== null ? (
                          <p className="mt-1 font-mono text-xs text-accent">
                            {interpolate(v2c.estimatedBonusLabel, {
                              amount: formatWon(application.computedBonusCents, locale),
                            })}
                          </p>
                        ) : null}
                        {application.settlementLockAt ? (
                          <p className="mt-1 font-mono text-xs opacity-65">
                            {interpolate(v2c.settlementDateLabel, {
                              date: formatDate(application.settlementLockAt, locale) ?? '',
                            })}
                          </p>
                        ) : null}
                        <p className="mt-2 text-xs opacity-60">{v2c.noSelfReportNeeded}</p>
                      </section>
                    )}

                  {application.status === 'verified' && application.holdUntil && (
                    <p data-hold-until className="mt-3 font-mono text-[0.78rem] opacity-70">
                      {interpolate(c.holdUntilLine, { date: formatDate(application.holdUntil, locale) ?? '' })}
                    </p>
                  )}

                  {canReportViews && (
                    <form action={reportViewsAction} data-views-form className="mt-5 flex flex-wrap items-end gap-3">
                      <input type="hidden" name="id" value={application.id} />
                      <label className="block">
                        <span className="block font-label text-eyebrow uppercase opacity-60">{c.fieldViews}</span>
                        <input type="number" name="views" min={0} step={1} defaultValue={application.viewsSnapshot ?? ''} className={`${INPUT} mt-2 w-48`} />
                      </label>
                      <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full border border-[#E4E4E7] bg-white px-4 text-xs font-medium text-[#09090B] transition-colors duration-[160ms] hover:bg-[#F4F4F5]">
                        {c.viewsSubmit}
                      </button>
                      <span className="basis-full font-mono text-[0.72rem] opacity-45">{c.viewsHint}</span>
                    </form>
                  )}

                  {application.status === 'paid' && application.payoutCents !== null && (
                    <p data-paid-line className="mt-5 font-mono text-[0.85rem]">
                      {interpolate(c.paidLine, { amount: formatWon(application.payoutCents, locale), date: formatDate(application.paidAt, locale) ?? '' })}
                      {application.payoutRef ? ` · ${application.payoutRef}` : ''}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {viewer.userId !== null && signedTemplates.length > 0 && (
          <section className="mt-14 border-t border-hairline pt-10" data-my-signed-template-contracts>
            <h2 className="font-display text-xl font-bold uppercase">{v2c.signedTemplatesTitle}</h2>
            <ul className="mt-5 grid gap-4 sm:grid-cols-2">
              {signedTemplates.map((item) => (
                <li key={item.contractId} className="border border-hairline p-5">
                  <p className="font-mono text-xs opacity-60">{item.organizationName}</p>
                  <strong className="mt-1 block text-base">{item.passTitle}</strong>
                  <p className="mt-1 text-xs opacity-70">{item.contractTitle}</p>
                  <p className="mt-2 font-mono text-xs opacity-60">
                    {formatDate(item.signedAt, locale) ?? item.signedAt.slice(0, 10)}
                  </p>
                  <a
                    href={`/t/${encodeURIComponent(item.passCode)}`}
                    className="mt-4 inline-block font-label text-xs uppercase text-accent underline"
                  >
                    {dict.campaignOpsV2.templates.consumer.launchGeneratorCta} →
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
    </PersonalIdentity>
  );
}
