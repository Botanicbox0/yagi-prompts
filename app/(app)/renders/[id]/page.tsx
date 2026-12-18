import { after } from 'next/server';
import { notFound } from 'next/navigation';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { getLocaleFromHeaders } from '@/lib/i18n/server';
import { absoluteUrl } from '@/lib/seo/site-url';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { formatDate, interpolate } from '@/lib/i18n/format';
import { templateHref, templatesHref } from '@/lib/prompts/links';
import { getPromptCatalog } from '@/lib/prompts/public-catalog';
import { identityVerifyHref } from '@/lib/identity/links';
import { runLiveRenderPass } from '@/lib/renders/runtime';
import { didRefundStoreIapCredits } from '@/lib/mobile/iap/verify';
import { failureReason, loadOwnRender } from '@/lib/renders/service';
import { baseFailureCode } from '@/lib/renders/engines';
import { FEEDBACK_REASONS, loadRenderFeedback } from '@/lib/renders/feedback';
import { estimateRenderMinutes } from '@/lib/renders/eta';
import { loadRenderExtras } from '@/lib/renders/extras';
import { loadRenderFrames, loadRenderVideoClips } from '@/lib/renders/frames';
import { submitFeedbackAction } from './actions';
import { RENDERS_PATH, isShareExpired, renderHref, renderMediaHref, shareHref } from '@/lib/renders/share';
import { AppHeader } from '@/components/app/app-header';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { AutoRefresh } from '@/components/renders/auto-refresh';
import { ResultMedia } from '@/components/renders/result-media';
import { ResultFrames } from '@/components/renders/result-frames';
import { ResultVideoClips } from '@/components/renders/result-video-clips';
import { SaveFrames } from '@/components/renders/save-frames';
import { PosterCapture } from '@/components/renders/poster-capture';
import { RenderStages } from '@/components/renders/render-stages';
import { renderStage } from '@/components/renders/stage';
import { WaitBrowse, pickWaitCards } from '@/components/renders/wait-browse';
import { ShareResult } from '@/components/renders/share-result';
import { RenderIterateAndMonetize } from '@/components/renders/render-iterate-and-monetize';
import { TextSwap } from '@/components/ui/text-swap';
import { NotifyChoice } from '@/components/notify/notify-choice';
import { approvedCreator } from '@/lib/creator-platform/service';
import { makerBlogOpen } from '@/lib/posts/flag';
import { postEditorHref } from '@/lib/posts/links';

/**
 * `/renders/[id]` — the owner's result page. Queued or running: three named stages with a
 * measured estimate, a page that refreshes itself and nudges the queue (a film waiting on the
 * provider is polled here, so a reader who keeps the page open sees it finish without any cron),
 * and other formats to look at meanwhile. Finished: the object first, then download · share ·
 * one more (docs/PLATFORM-2.0.md §3.2-4·5) — a set's every picture in a strip, with "save all".
 * Failed: why, in their language, the refund, the way back.
 */
export const dynamic = 'force-dynamic';

/** A job still queued this long after it was created was not picked up by the enqueue request. */
const STRANDED_AFTER_MS = 45_000;

const ACTION_BASE = 'inline-flex min-h-11 items-center justify-center rounded-full px-5 py-1 text-center text-sm leading-tight font-semibold break-keep transition-colors duration-[160ms]';
const ACTION_PRIMARY = `${ACTION_BASE} bg-[#FF58AE] text-[#09090B] font-bold hover:bg-[#FF389F]`;
const ACTION_SECONDARY = `${ACTION_BASE} border border-[#09090B]/15 bg-white text-[#09090B] hover:border-[#09090B] hover:bg-[#F6F6F7]`;

export default async function RenderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const query = (await searchParams) ?? {};
  const [locale, viewer, sql] = await Promise.all([getLocaleFromHeaders(), getViewer(), getSqlRunner()]);
  const dict = getDictionary(locale);
  const r = dict.renders;
  if (sql === null) notFound();

  const view = await loadOwnRender(sql, viewer, id);
  if (view === null) notFound();
  const { job } = view;
  const title = locale === 'ko' && view.templateTitleKo ? view.templateTitleKo : view.templateTitle;
  const held = job.status === 'held';
  const pending = job.status === 'queued' || job.status === 'running';
  const finished = job.status === 'succeeded' || job.status === 'failed';
  // "Not happy with the result?" — what they said before, and whether they just said it.
  const [feedback, storeIapRefunded] = finished
    ? await Promise.all([
        loadRenderFeedback(sql, job.id),
        job.status === 'failed' ? didRefundStoreIapCredits(sql, job.id).catch(() => false) : Promise.resolve(false),
      ])
    : [null, false];
  const feedbackOutcome = typeof query.feedback === 'string' ? query.feedback : null;
  // 0055: when the provider's "done" was seen (the third stage) and whether the film has its frame.
  const extras = pending || job.status === 'succeeded' ? await loadRenderExtras(sql, job.id) : null;
  const stage = pending ? renderStage({ ...job, finishingAt: extras?.finishingAt ?? null }) : null;
  const [eta, catalog] = stage === null
    ? [null, null]
    : await Promise.all([
        estimateRenderMinutes(sql, { engine: job.engine, templateId: job.templateId, medium: job.medium }),
        getPromptCatalog().catch(() => null),
      ]);
  const waitingPoster = catalog
    ? [...(catalog.video ?? []), ...(catalog.image ?? [])].find((item) => item.slug === job.templateSlug)?.poster?.src ?? null
    : null;

  if (pending) {
    // The page is the tick when nothing else is: a film waiting on the provider gets polled, and
    // a job the enqueue request never ran (a cold start that died) gets claimed — after the
    // response, so the reader is never made to wait on it.
    const stranded = job.status === 'queued' && Date.now() - Date.parse(job.createdAt) > STRANDED_AFTER_MS;
    after(async () => {
      try {
        await runLiveRenderPass(sql, stranded ? { jobId: job.id, limit: 1, pollJobId: job.id } : { limit: 0, pollJobId: job.id });
      } catch (error) {
        console.error(`[renders] page pass failed for ${job.id}`, error);
      }
    });
  }

  const mediaSrc = renderMediaHref(job.id);
  const downloadSrc = renderMediaHref(job.id, { download: true });
  const templateUrl = templateHref(locale, job.templateSlug);
  const shareUrl =
    job.shareToken && job.shareExpiresAt && !isShareExpired(job.shareExpiresAt, new Date())
      ? absoluteUrl(shareHref(job.id, job.shareToken))
      : null;
  const ready = job.status === 'succeeded' && job.resultMime !== null;
  // A set (an image recipe with several pictures) shows them all; multi-clip videos show individual clips below the stitched film.
  const [frames, videoClips] = ready
    ? await Promise.all([loadRenderFrames(sql, job), loadRenderVideoClips(sql, job)])
    : [[], []];
  const showWritePost =
    ready &&
    makerBlogOpen() &&
    Boolean(viewer.userId) &&
    (await approvedCreator(sql, viewer.userId!).catch(() => false));
  const set = frames.length > 1;
  // The share card's frame comes from the owner's browser (no ffmpeg on the server): once, quietly.
  const captureFrame = ready && job.resultMime!.startsWith('video/') && shareUrl !== null && extras?.ready === true && extras.posterKey === null;

  return (
    <PersonalIdentity>
    <div data-section data-theme="light" className="section min-h-screen">
      <AppHeader locale={locale} dict={dict} rest={`${RENDERS_PATH}/${job.id}`} signedIn />
      {(pending || held) && <AutoRefresh since={job.createdAt} />}

      <main id="main" data-render={job.id} data-status={job.status} className={`band ${ready ? 'pt-2 pb-16 lg:pt-6 lg:pb-20' : 'py-16 lg:py-20'}`}>
        <a href={RENDERS_PATH} className="inline-flex min-h-11 items-center text-xs font-medium text-[#63636B] hover:text-[#09090B]">
          ← {r.title}
        </a>

        {/* §3.2-5: the object first, sized so a portrait film and the row of actions share the
            first screen (`--result-chrome` is what sits above the film, plus the row on a phone).
            On a desktop the actions sit beside the film, at its foot. */}
        {ready && (
          <div
            data-render-result-wrap
            className={
              set
                ? 'mt-1 [--result-chrome:19.5rem] lg:[--result-chrome:18.5rem]'
                : 'mt-1 [--result-chrome:18.5rem] lg:flex lg:items-end lg:gap-10 lg:[--result-cap:40rem] lg:[--result-chrome:11.5rem]'
            }
          >
            <div className={set ? undefined : 'lg:shrink-0'}>
              {set ? (
                <ResultFrames frames={frames} aspect={job.aspect} alt={title} labels={r.frames} retryLabel={dict.selfie.retry} errorHint={r.mediaLoadErrorImage} />
              ) : (
                <ResultMedia src={mediaSrc} mime={job.resultMime!} aspect={job.aspect} alt={title} retryLabel={dict.selfie.retry} errorHint={job.resultMime!.startsWith('video/') ? r.mediaLoadErrorVideo : r.mediaLoadErrorImage} />
              )}
              {captureFrame && <PosterCapture renderId={job.id} src={mediaSrc} />}
            </div>
            <section data-render-result className={set ? 'mt-4 max-w-detail' : 'mt-4 max-w-2xl lg:mt-0 lg:min-w-0 lg:flex-1 lg:pb-1'}>
              <h1 className="text-[1.45rem] leading-tight font-bold tracking-[-0.025em] break-keep text-[#09090B] sm:text-[1.75rem]">{title}</h1>
              <p className="mt-1.5 text-xs text-[#63636B] tabular-nums">
                {set ? interpolate(r.frames.count, { n: frames.length }) : dict.nav[job.medium]} · {job.aspect} · {formatDate(job.finishedAt ?? job.createdAt, locale) ?? ''}
              </p>
              {job.shareExpiresAt && shareUrl && (
                <p className="mt-2 text-xs text-[#09090B] opacity-70 tabular-nums">
                  {interpolate(r.shareNote, { date: formatDate(job.shareExpiresAt, locale) ?? '' })}
                </p>
              )}

              {/* Primary actions: Download (single pink CTA) · Share · One More · Twing Studio */}
              <div data-result-actions className="mt-5 grid grid-cols-2 items-stretch gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5">
                {set ? (
                  <SaveFrames frames={frames} label={interpolate(r.frames.saveAll, { n: frames.length })} againLabel={r.frames.saveAgain} className={`${ACTION_PRIMARY}${shareUrl ? '' : ' col-span-2'}`} />
                ) : (
                  <a href={downloadSrc} data-result-action="download" data-render-download className={`${ACTION_PRIMARY}${shareUrl ? '' : ' col-span-2'}`}>
                    {r.download} ↓
                  </a>
                )}
                {shareUrl && (
                  <ShareResult
                    url={shareUrl}
                    title={title}
                    className={ACTION_SECONDARY}
                    labels={{ share: r.share, copied: r.shareCopied, failed: r.shareFailed }}
                  />
                )}
                <a href={templatesHref(locale, job.medium === 'image' ? 'image' : 'video')} data-result-action="again" className={`${ACTION_SECONDARY} col-span-2`}>
                  {r.oneMore}
                </a>
                <a href={`/${locale}/direct?fromRender=${encodeURIComponent(job.id)}`} data-result-action="studio" className={`${ACTION_SECONDARY} col-span-2 sm:col-span-1`}>
                  {dict.nav.direct} →
                </a>
              </div>

              <RenderIterateAndMonetize renderId={job.id} locale={locale} showWritePost={showWritePost} writePostLabel={r.writePost} />
            </section>
          </div>
        )}

        {ready && videoClips.length > 0 && (
          <ResultVideoClips clips={videoClips} aspect={job.aspect} labels={r.videoClips} retryLabel={dict.selfie.retry} errorHint={r.mediaLoadErrorVideo} />
        )}

        {!ready && (
          <>
            <p className="mt-6 text-xs font-medium text-[#63636B]">{r.detailEyebrow}</p>
            <h1 className="audience-title mt-4 text-[#09090B]">{title}</h1>
            <p className="mt-4 text-xs text-[#63636B] tabular-nums">
              {dict.nav[job.medium]} · {job.aspect} · {formatDate(job.createdAt, locale) ?? ''}
            </p>
          </>
        )}

        {stage !== null && eta !== null && <RenderStages stage={stage} minutes={eta.minutes} dict={dict} posterSrc={waitingPoster} aspect={job.aspect} />}

        {held && (
          <section data-render-held className="mt-10 max-w-detail border-t border-[#09090B]/[0.08] pt-8">
            <p className="audience-heading text-[#09090B]">{r.heldTitle}</p>
            <p className="mt-4 text-[0.9375rem] leading-relaxed text-[#52525B]">{r.heldBody}</p>
            <a href={identityVerifyHref(renderHref(job.id))} data-identity-door className="mt-8 inline-flex min-h-12 items-center justify-center rounded-full bg-[#09090B] px-6 text-sm font-semibold text-white transition-colors duration-[160ms] hover:bg-[#27272A]">
              <TextSwap>{dict.identity.start} →</TextSwap>
            </a>
          </section>
        )}

        <NotifyChoice dict={dict} context="render" status={job.status} />

        {job.status === 'failed' && (
          <section data-render-failed className="mt-10 max-w-detail border-t border-[#09090B]/[0.08] pt-8">
            <p className="audience-heading text-[#09090B]">{r.failedTitle}</p>
            <p className="mt-4 text-[0.9375rem] text-[#09090B]">{failureReason(job.errorCode, locale)}</p>
            {/* The refund is the sentence a reader looks for first after a failure: full ink, framed. */}
            <p
              data-render-refund
              data-store-iap-refunded={storeIapRefunded || undefined}
              className="mt-4 border-l-2 border-[#09090B] pl-3 text-[0.9375rem] text-[#09090B]"
            >
              {storeIapRefunded ? r.email.creditsRestored : r.notCharged}
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              {(baseFailureCode(job.errorCode) === 'identity_required' || baseFailureCode(job.errorCode) === 'face_policy') && (
                <a href={identityVerifyHref(`${templateUrl}#make`)} data-identity-door className="inline-flex min-h-12 items-center justify-center rounded-full bg-[#09090B] px-6 text-sm font-semibold text-white transition-colors duration-[160ms] hover:bg-[#27272A]">
                  <TextSwap>{dict.identity.start} →</TextSwap>
                </a>
              )}
              <a href={`${templateUrl}#make`} className="inline-flex min-h-12 items-center justify-center rounded-full border border-[#ECECEF] bg-white px-6 text-sm font-medium text-[#09090B] transition-colors duration-[160ms] hover:border-[#D4D4D8] hover:bg-[#F6F6F7]">
                <TextSwap>{r.makeAgain} →</TextSwap>
              </a>
            </div>
          </section>
        )}

        {stage !== null && catalog !== null && (
          <WaitBrowse cards={pickWaitCards(catalog, { medium: job.medium, exclude: job.templateSlug })} locale={locale} dict={dict} />
        )}

        {/* Promoted LOOM Variant A: Quiet collapsible quality issue disclosure so celebration stays front & center */}
        {finished && (
          <details
            id="feedback"
            data-render-feedback={feedback ? feedback.status : 'none'}
            open={feedbackOutcome !== null || job.status === 'failed' ? true : undefined}
            className="mt-8 max-w-detail scroll-mt-24 rounded-2xl border border-[#09090B]/[0.08] bg-white px-5 py-4"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-xs font-semibold text-[#52525B] [&::-webkit-details-marker]:hidden">
              <span>{r.feedback.title} · {locale === 'ko' ? '품질 문제 신고 및 크레딧 복구 안내' : 'Report a quality issue & credit review'}</span>
              <span aria-hidden="true" className="text-[#63636B]">▾</span>
            </summary>

            <div className="mt-4 border-t border-[#09090B]/[0.06] pt-4">
              <p className="text-xs leading-relaxed text-[#63636B]">{r.aiNote}</p>
              <p className="mt-3 text-sm leading-relaxed text-[#52525B]">{r.feedback.lede}</p>

              {feedbackOutcome === 'sent' && (
                <div data-feedback-sent role="status" className="mt-4 rounded-2xl border border-[#FF58AE] bg-[#FFF5FA] px-4 py-3">
                  <p className="text-sm font-semibold text-[#09090B]">{r.feedback.sentTitle}</p>
                  <p className="mt-1 text-[0.9rem] text-[#52525B]">{r.feedback.sentBody}</p>
                </div>
              )}
              {feedbackOutcome !== null && feedbackOutcome !== 'sent' && (
                <p data-feedback-error={feedbackOutcome === 'invalid' ? 'invalid' : 'unavailable'} role="alert" className="mt-4 rounded-2xl border border-[#CC1573]/30 bg-[#FFF5FA] px-4 py-3 text-[0.9rem] text-[#CC1573]">
                  {feedbackOutcome === 'invalid' ? r.feedback.errInvalid : r.feedback.errUnavailable}
                </p>
              )}
              {feedback && feedbackOutcome !== 'sent' && (
                <p data-feedback-existing className="mt-4 text-xs text-[#63636B] tabular-nums">
                  {interpolate(r.feedback.existing, { date: formatDate(feedback.updatedAt, locale) ?? '', status: r.feedback.statuses[feedback.status] })}
                </p>
              )}

              <form action={submitFeedbackAction} data-feedback-form className="mt-5 flex flex-col gap-5">
                <input type="hidden" name="renderId" value={job.id} />
                <fieldset>
                  <legend className="sr-only">{r.feedback.title}</legend>
                  <div className="flex flex-col gap-2">
                    {FEEDBACK_REASONS.map((reason) => (
                      <label key={reason} className="flex min-h-11 items-center gap-3 text-[0.95rem]">
                        <input type="radio" name="reason" value={reason} required defaultChecked={feedback?.reason === reason} className="h-4 w-4" style={{ accentColor: 'var(--accent)' }} />
                        {r.feedback.reasons[reason]}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <label>
                  <span className="block text-xs font-medium text-[#52525B]">{r.feedback.message}</span>
                  <textarea name="message" rows={3} maxLength={2000} defaultValue={feedback?.message ?? ''} className="mt-2 w-full rounded-[20px] border border-[#ECECEF] bg-white px-4 py-3 text-body outline-none transition-colors duration-[160ms] focus:border-[#09090B]" />
                  <span className="mt-1 block text-xs text-[#63636B]">{r.feedback.messageHint}</span>
                </label>
                <div>
                  <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full border border-[#ECECEF] bg-white px-5 text-sm font-medium text-[#09090B] transition-colors duration-[160ms] hover:border-[#D4D4D8] hover:bg-[#F6F6F7]">
                    {r.feedback.submit} →
                  </button>
                </div>
              </form>
            </div>
          </details>
        )}
        {finished&&process.env.TWINGS_COMMUNITY==='on'?<a href={`/community?render=${job.id}`} className="mt-8 inline-flex min-h-12 items-center rounded-full border border-[#ECECEF] bg-white px-6 py-3 text-sm font-medium text-[#09090B] transition-colors duration-[160ms] hover:bg-[#F6F6F7]">{dict.community.ratingTitle}</a>:null}
      </main>
    </div>
    </PersonalIdentity>
  );
}
