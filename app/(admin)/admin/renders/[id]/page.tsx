import { requireAdmin } from "@/lib/auth/viewer";
import { notFound } from "next/navigation";
import { getSqlRunner } from "@/lib/db/connect";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { getLocaleFromHeaders } from "@/lib/i18n/server";
import { interpolate } from "@/lib/i18n/format";
import { AdminShell, BUTTON, BUTTON_PRIMARY, ConfirmCheck, Field, INPUT, OpForm, OutcomeBanner } from "@/components/admin/chrome";
import { AdminPageHeader, FactList, StatusPill, Timeline } from "@/components/admin/patterns";
import { RenderDetailGallery } from "@/components/admin/render-detail-gallery";
import { RenderPromptPanel } from "@/components/admin/render-prompt-panel";
import { getTossGateway } from "@/lib/billing/toss-gateway";
import { formatDirectorSpecSummaryLines } from "@/lib/template-director/summary-lines";
import {
  canResendRenderNotice,
  canRetryRender,
  loadRenderDetail,
  paymentTone,
  renderTone,
} from "@/lib/admin/render-board";
import { adminRenderMediaHref, loadAdminRenderMediaSummary } from "@/lib/admin/render-media";
import { formatAdminTime, formatKrw, formatUsd, shortId } from "@/lib/admin/format";
import { CopyIdButton } from "@/components/admin/copy-text-button";

/**
 * `/admin/renders/[id]` — one render (docs/ADMIN.md §7.1): what it was, what it cost, the payment
 * behind it and when each step happened. The action bar only links to the lists that act on it;
 * retry and email re-send wait for the review in docs/ADMIN.md §8.
 */
export const dynamic = "force-dynamic";

function oneParam(params: Record<string, string | string[] | undefined>, key: string): string | undefined {
  const value = params[key];
  return typeof value === "string" ? value : undefined;
}

export default async function RenderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  // The layout's check is not enough on its own: a client navigation request can ask for this page
  // segment alone, and then the layout does not run. Every admin page verifies the admin itself.
  await requireAdmin();
  const [{ id }, locale, sql, query] = await Promise.all([
    params,
    getLocaleFromHeaders(),
    getSqlRunner(),
    searchParams ? searchParams : Promise.resolve({}),
  ]);
  if (sql === null) notFound();
  const [job, media] = await Promise.all([
    loadRenderDetail(sql, id),
    loadAdminRenderMediaSummary(sql, id),
  ]);
  if (job === null) notFound();

  let gatewayKind: string | null = null;
  try {
    gatewayKind = getTossGateway()?.kind ?? null;
  } catch {
    gatewayKind = null;
  }

  const dict = getDictionary(locale);
  const a = dict.admin;
  const c = dict.adminConsole;
  const r = c.renders;
  const title = (locale === "ko" ? job.templateTitleKo : null) ?? job.templateTitle ?? job.templateSlug;
  const when = (value: string | null) => (value ? formatAdminTime(value, locale) : null);
  const manual = job.payment?.failureCode && ["refund_manual", "partial_balance", "fulfil_manual"].includes(job.payment.failureCode);
  const canRetry = canRetryRender({
    status: job.status,
    errorCode: job.errorCode,
    paymentStatus: job.payment?.status ?? null,
  });
  const canResend = canResendRenderNotice({ status: job.status });
  const feedbackReasons = dict.renders.feedback.reasons as Record<string, string>;
  const mp = r.mediaPanel;
  const hasTemplatePreview = Boolean(media?.templateVideoUrl || media?.templatePosterUrl);
  const liveSlotCount = media ? media.slots.filter((item) => item.available).length : 0;
  const totalInputCount = (media?.hasInput ? 1 : 0) + liveSlotCount + (media?.references.length ?? 0);
  const directorLines = formatDirectorSpecSummaryLines(media?.promptInspection.directorSpec, dict);
  const mono = (value: string) => <code className="admin-id">{value}</code>;

  return (
    <AdminShell dict={a} locale={locale} active="renders">
      <AdminPageHeader
        back={{ href: "/admin/renders", label: r.title }}
        title={title}
        status={<StatusPill tone={renderTone(job.status)}>{a.renderStatuses[job.status]}</StatusPill>}
        lede={`${interpolate(r.detailLede, { id: shortId(job.id), kind: r.kinds[job.kind] })}${media?.userDisplayName ? ` · ${media.userDisplayName}` : ""}`}
        actions={
          <div className="admin-action-row" data-admin-render-actions>
            <a href={`/admin/prompts/${job.templateId}`} className="admin-btn">
              {r.openTemplate}
            </a>
            {job.feedbackStatus ? (
              <a href="/admin/inquiries?kind=feedback&status=all" className="admin-btn">
                {r.openFeedback}
              </a>
            ) : null}
            {manual ? (
              <a href="/admin/payments" className="admin-btn admin-btn-primary">
                {r.openPayments}
              </a>
            ) : null}
          </div>
        }
      />

      <OutcomeBanner
        dict={a}
        ok={oneParam(query, "ok")}
        err={oneParam(query, "err")}
        detail={oneParam(query, "detail")}
      />

      <section className="admin-section" data-admin-render-media aria-labelledby="render-media-heading">
        <h2 id="render-media-heading">{mp.heading}</h2>
        <div className="admin-render-media-grid" data-columns={hasTemplatePreview ? "3" : "2"}>
          <div className="admin-render-media-card" data-admin-render-input>
            <div className="admin-render-media-head">
              <h3>{mp.inputTitle}</h3>
              <span className="admin-cell-sub">
                {[
                  media?.hasInput ? mp.primaryRoleLabel : null,
                  media?.inputMime ?? null,
                  totalInputCount > 0 ? interpolate(mp.allInputsHeading, { count: String(totalInputCount) }) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </div>
            {media?.hasInput ? (
              <>
                <div className="admin-render-preview-frame">
                  <img
                    src={adminRenderMediaHref(job.id, { kind: "input" })}
                    alt={mp.inputTitle}
                    className="admin-render-preview-img"
                  />
                </div>
                <div className="admin-action-row">
                  <a
                    href={adminRenderMediaHref(job.id, { kind: "input" })}
                    target="_blank"
                    rel="noreferrer"
                    className="admin-btn"
                  >
                    {mp.openOriginal}
                  </a>
                  <a
                    href={adminRenderMediaHref(job.id, { kind: "input", download: true })}
                    className="admin-btn"
                  >
                    {mp.downloadInput}
                  </a>
                </div>
              </>
            ) : (
              <p className="admin-empty">{mp.noInput}</p>
            )}

            {media?.selfiePhotoCheck ? (
              <div
                className="admin-render-photo-check"
                data-admin-render-photo-check={media.selfiePhotoCheck.status}
              >
                <div className="admin-render-media-head">
                  <span>{mp.photoCheckHeading}</span>
                  <StatusPill
                    tone={
                      media.selfiePhotoCheck.status === "good"
                        ? "done"
                        : media.selfiePhotoCheck.status === "check"
                          ? "hold"
                          : "action"
                    }
                  >
                    {mp.photoCheckStatuses[media.selfiePhotoCheck.status]}
                  </StatusPill>
                </div>
                {media.selfiePhotoCheck.issues.length > 0 ? (
                  <ul className="admin-render-photo-check-list">
                    {media.selfiePhotoCheck.issues.map((issue) => (
                      <li key={issue}>{dict.selfie.photoCheck.issues[issue]}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            {media && media.slots.length > 0 ? (
              <div className="admin-render-slot-grid" data-admin-render-slots>
                <h4>{mp.slotsHeading}</h4>
                <div className="admin-render-slot-items">
                  {media.slots.map((slotItem) => (
                    <div key={slotItem.slot} className="admin-render-slot-item" data-render-slot={slotItem.slot}>
                      <span className="admin-render-slot-label">{mp.slotLabels[slotItem.slot]}</span>
                      {slotItem.available ? (
                        <>
                          <a
                            href={adminRenderMediaHref(job.id, { kind: "slot", slot: slotItem.slot })}
                            target="_blank"
                            rel="noreferrer"
                            className="admin-render-slot-thumb"
                          >
                            <img
                              src={adminRenderMediaHref(job.id, { kind: "slot", slot: slotItem.slot })}
                              alt={mp.slotLabels[slotItem.slot]}
                            />
                          </a>
                          <div className="admin-action-row">
                            <a
                              href={adminRenderMediaHref(job.id, { kind: "slot", slot: slotItem.slot })}
                              target="_blank"
                              rel="noreferrer"
                              className="admin-btn"
                            >
                              {mp.openOriginal}
                            </a>
                            <a
                              href={adminRenderMediaHref(job.id, { kind: "slot", slot: slotItem.slot, download: true })}
                              className="admin-btn"
                            >
                              {mp.downloadFile}
                            </a>
                          </div>
                        </>
                      ) : (
                        <span className="admin-cell-sub">
                          {slotItem.deletedAt
                            ? interpolate(mp.slotDeletedAt, { date: formatAdminTime(slotItem.deletedAt, locale) })
                            : mp.slotDeleted}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="admin-render-slot-grid" data-admin-render-references>
              <h4>{mp.referencesHeading}</h4>
              {media && media.references.length > 0 ? (
                <div className="admin-render-slot-items">
                  {media.references.map((refItem) => (
                    <div
                      key={refItem.key}
                      className="admin-render-slot-item"
                      data-render-reference={refItem.source}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                        <span className="font-mono font-semibold text-[var(--admin-ink)]">
                          {refItem.handle}
                        </span>
                        <span className="text-[var(--admin-muted)]">
                          {mp.referenceSources[refItem.source]}
                        </span>
                      </div>
                      <span className="admin-render-slot-label" title={refItem.label}>
                        {refItem.label}
                      </span>
                      {refItem.kind === "image" ? (
                        <a
                          href={refItem.viewUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="admin-render-slot-thumb"
                        >
                          <img src={refItem.viewUrl} alt={refItem.label} />
                        </a>
                      ) : refItem.kind === "video" ? (
                        <video
                          controls
                          muted
                          playsInline
                          preload="metadata"
                          src={refItem.viewUrl}
                          className="h-28 w-full rounded-[6px] bg-black object-contain"
                        />
                      ) : (
                        <audio
                          controls
                          preload="metadata"
                          src={refItem.viewUrl}
                          className="w-full"
                        />
                      )}
                      <div className="admin-action-row">
                        <a
                          href={refItem.viewUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="admin-btn"
                        >
                          {mp.openOriginal}
                        </a>
                        <a href={refItem.downloadUrl} className="admin-btn">
                          {mp.downloadFile}
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="admin-cell-sub">{mp.referenceEmpty}</p>
              )}
            </div>
          </div>

          {hasTemplatePreview ? (
            <div className="admin-render-media-card" data-admin-render-template>
              <div className="admin-render-media-head">
                <h3>{mp.templateTitle}</h3>
                <span className="admin-cell-sub">{job.templateSlug}</span>
              </div>
              <div className="admin-render-preview-frame">
                {media?.templateVideoUrl ? (
                  <video
                    controls
                    muted
                    playsInline
                    preload="metadata"
                    poster={media.templatePosterUrl ?? undefined}
                    src={media.templateVideoUrl}
                    className="admin-render-preview-video"
                  />
                ) : media?.templatePosterUrl ? (
                  <img
                    src={media.templatePosterUrl}
                    alt={mp.templateTitle}
                    className="admin-render-preview-img"
                  />
                ) : null}
              </div>
              <div className="admin-action-row">
                <a href={`/admin/prompts/${job.templateId}`} className="admin-btn">
                  {r.openTemplate}
                </a>
              </div>
            </div>
          ) : null}

          <div className="admin-render-media-card" data-admin-render-output>
            <div className="admin-render-media-head">
              <h3>{mp.outputTitle}</h3>
              {media?.resultMime ? <span className="admin-cell-sub">{media.resultMime}</span> : null}
            </div>
            {media?.hasResult ? (
              media.resultMime?.startsWith("video/") ? (
                <>
                  <div className="admin-render-preview-frame">
                    <video
                      controls
                      playsInline
                      preload="metadata"
                      poster={
                        media.hasPoster
                          ? adminRenderMediaHref(job.id, { kind: "result", poster: true })
                          : undefined
                      }
                      src={adminRenderMediaHref(job.id, { kind: "result" })}
                      className="admin-render-preview-video"
                    />
                  </div>
                  <div className="admin-action-row">
                    <a
                      href={adminRenderMediaHref(job.id, { kind: "result", download: true })}
                      className="admin-btn admin-btn-primary"
                    >
                      {mp.downloadResult}
                    </a>
                    <a
                      href={adminRenderMediaHref(job.id, { kind: "result" })}
                      target="_blank"
                      rel="noreferrer"
                      className="admin-btn"
                    >
                      {mp.openResult}
                    </a>
                  </div>
                </>
              ) : (
                <RenderDetailGallery
                  templateTitle={title}
                  inputUrl={media.hasInput ? adminRenderMediaHref(job.id, { kind: "input" }) : null}
                  templatePosterUrl={media.templatePosterUrl}
                  frames={Array.from({ length: Math.max(1, media.outputCount) }, (_, index) => {
                    const frame = index + 1;
                    return {
                      frame,
                      label:
                        media.outputCount > 1
                          ? interpolate(mp.frameLabel, {
                              i: String(frame),
                              n: String(media.outputCount),
                            })
                          : mp.outputTitle,
                      viewUrl:
                        media.outputCount > 1
                          ? adminRenderMediaHref(job.id, { kind: "result", frame })
                          : adminRenderMediaHref(job.id, { kind: "result" }),
                      downloadUrl:
                        media.outputCount > 1
                          ? adminRenderMediaHref(job.id, { kind: "result", frame, download: true })
                          : adminRenderMediaHref(job.id, { kind: "result", download: true }),
                    };
                  })}
                  labels={{
                    inputTitle: mp.inputTitle,
                    templateOriginalTitle: mp.templateTitle,
                    outputTitle: mp.outputTitle,
                    openOriginal: mp.openOriginal,
                    openResult: mp.openResult,
                    downloadResult: mp.downloadResult,
                    noTemplatePreview: c.promptsQc.noTemplatePreview,
                    noInput: mp.noInput,
                    openFullscreenSlides: c.promptsQc.openFullscreenSlides,
                    openFullscreenCompare: c.promptsQc.openFullscreenCompare,
                    previousSlide: c.promptsQc.previousSlide,
                    nextSlide: c.promptsQc.nextSlide,
                    closeLightbox: c.promptsQc.closeLightbox,
                    lightboxModeCompare: c.promptsQc.lightboxModeCompare,
                    lightboxModeSingle: c.promptsQc.lightboxModeSingle,
                    lightboxDownload: c.promptsQc.lightboxDownload,
                    lightboxShotLabel: c.promptsQc.lightboxShotLabel,
                    lightboxKeyboardHint: c.promptsQc.lightboxKeyboardHint,
                  }}
                />
              )
            ) : (
              <p className="admin-empty">{mp.noResult}</p>
            )}
          </div>
        </div>
      </section>

      {media ? (
        <RenderPromptPanel
          source={media.promptInspection.source}
          mode={media.promptInspection.mode}
          templateVersion={media.promptInspection.templateVersion}
          promptText={media.promptInspection.promptText}
          steps={media.promptInspection.steps}
          customTextInputs={media.promptInspection.customTextInputs}
          directorLines={directorLines}
          selectedFrames={media.promptInspection.selectedFrames}
          labels={r.promptPanel}
        />
      ) : null}

      {canRetry ? (
        <section className="admin-section" data-admin-render-retry aria-labelledby="render-retry-heading">
          <h2 id="render-retry-heading">{r.operations.retryHeading}</h2>
          <p className="admin-lede">{r.operations.retryHint}</p>
          <OpForm op="render.retry" back={`/admin/renders/${job.id}`} className="mt-3 space-y-3">
            <input type="hidden" name="id" value={job.id} />
            <Field label={r.operations.retryReasonLabel}>
              <input
                type="text"
                name="reason"
                required
                minLength={3}
                maxLength={500}
                placeholder={r.operations.retryReasonPlaceholder}
                className={INPUT}
              />
            </Field>
            <ConfirmCheck label={r.operations.retryConfirm} />
            <button type="submit" className={BUTTON_PRIMARY}>
              {r.operations.retrySubmit}
            </button>
          </OpForm>
        </section>
      ) : null}

      {canResend ? (
        <section className="admin-section" data-admin-render-resend aria-labelledby="render-resend-heading">
          <h2 id="render-resend-heading">{r.operations.resendHeading}</h2>
          <p className="admin-lede">{r.operations.resendHint}</p>
          <OpForm op="render.resendNotice" back={`/admin/renders/${job.id}`} className="mt-3 space-y-3">
            <input type="hidden" name="id" value={job.id} />
            <Field label={r.operations.resendReasonLabel}>
              <input
                type="text"
                name="reason"
                defaultValue="operator resend notice"
                minLength={3}
                maxLength={500}
                className={INPUT}
              />
            </Field>
            <ConfirmCheck label={r.operations.resendConfirm} />
            <button type="submit" className={BUTTON}>
              {r.operations.resendSubmit}
            </button>
          </OpForm>
        </section>
      ) : null}

      {!canRetry && !canResend ? (
        <p className="admin-notice" data-admin-read-only>
          {r.readOnly}
        </p>
      ) : null}

      <div className="admin-detail-grid" data-admin-render-detail={job.id}>
        <section className="admin-section" aria-labelledby="render-facts">
          <h2 id="render-facts">{r.factsHeading}</h2>
          <FactList
            items={[
              { label: r.facts.id, value: <CopyIdButton value={job.id} display={job.id} copyLabel={c.home.copyId} copiedLabel={c.home.copiedId} />, wide: true },
              {
                label: r.facts.account,
                value: job.userId ? (
                  <a
                    href={`/admin/users?q=${shortId(job.userId)}`}
                    className="admin-row-link"
                    title={job.userId}
                  >
                    {media?.userDisplayName ? (
                      <>
                        <span data-admin-render-user-name>{media.userDisplayName}</span>
                        <span className="admin-cell-sub">{shortId(job.userId)}</span>
                      </>
                    ) : (
                      <span>{shortId(job.userId)}</span>
                    )}
                  </a>
                ) : (
                  <span title={job.userId ?? undefined}>{shortId(job.userId)}</span>
                ),
              },
              { label: r.facts.template, value: job.templateSlug },
              {
                label: r.facts.spec,
                value: [r.media[job.medium as "video" | "image"] ?? job.medium, job.engine, job.aspect, job.resolution].filter(Boolean).join(" · "),
                wide: true,
              },
              { label: r.facts.provider, value: job.provider ?? "—" },
              { label: r.facts.task, value: job.providerTaskId ? mono(job.providerTaskId) : "—" },
              { label: r.facts.attempts, value: String(job.attempts) },
              {
                label: r.facts.cost,
                value: job.costSource
                  ? `${formatUsd(job.costUsd)} · ${r.costSource[job.costSource as keyof typeof r.costSource] ?? job.costSource}`
                  : formatUsd(job.costUsd),
              },
              {
                label: r.facts.size,
                value: job.resultBytes === null ? "—" : interpolate(r.megabytes, { size: (job.resultBytes / 1_048_576).toFixed(1) }),
              },
              {
                label: r.facts.notify,
                value: [
                  r.notify[job.notifyStatus as keyof typeof r.notify] ?? job.notifyStatus,
                  job.notifyChannel,
                  interpolate(r.notifyAttempts, { count: String(job.notifyAttempts) }),
                ].join(" · "),
              },
              { label: r.facts.errorCode, value: job.errorCode ? mono(job.errorCode) : "—" },
              { label: r.facts.errorMessage, value: job.errorMessage ?? "—", wide: true },
            ]}
          />
        </section>

        <section className="admin-section" aria-labelledby="render-timeline">
          <h2 id="render-timeline">{r.timelineHeading}</h2>
          <Timeline
            label={r.timelineHeading}
            pending={c.list.pending}
            items={[
              { key: "created", label: r.timeline.created, at: when(job.createdAt) },
              { key: "claimed", label: r.timeline.claimed, at: when(job.claimedAt) },
              { key: "started", label: r.timeline.started, at: when(job.startedAt) },
              { key: "finishing", label: r.timeline.finishing, at: when(job.finishingAt) },
              {
                key: "finished",
                label: r.timeline.finished,
                at: when(job.finishedAt),
                ...(job.finishedAt ? { detail: a.renderStatuses[job.status] } : {}),
              },
              {
                key: "notified",
                label: r.timeline.notified,
                at: when(job.notifiedAt),
                detail: r.notify[job.notifyStatus as keyof typeof r.notify] ?? job.notifyStatus,
              },
            ]}
          />
        </section>
      </div>

      <section className="admin-section" data-admin-render-payment aria-labelledby="render-payment">
        <h2 id="render-payment">{r.paymentHeading}</h2>
        {job.payment ? (
          <FactList
            items={[
              {
                label: r.paymentFacts.id,
                value: (
                  <a href={`/admin/payments?q=${shortId(job.payment.id)}`} className="admin-row-link" title={job.payment.id}>
                    <span>{shortId(job.payment.id)}</span>
                  </a>
                ),
              },
              {
                label: r.paymentFacts.status,
                value: (
                  <StatusPill tone={paymentTone(job.payment.status, job.payment.failureCode)}>
                    {c.payments.statuses[job.payment.status as keyof typeof c.payments.statuses] ?? job.payment.status}
                  </StatusPill>
                ),
              },
              {
                label: r.paymentFacts.environment,
                value: c.payments.environments[job.payment.environment],
              },
              { label: r.paymentFacts.amount, value: formatKrw(job.payment.amountKrw, locale) },
              { label: r.paymentFacts.approved, value: when(job.payment.approvedAt) ?? "—" },
              { label: r.paymentFacts.refunded, value: when(job.payment.refundedAt) ?? "—" },
              {
                label: r.paymentFacts.failure,
                value: job.payment.failureCode
                  ? c.payments.reasons[job.payment.failureCode as keyof typeof c.payments.reasons]?.label ?? job.payment.failureCode
                  : "—",
              },
              {
                label: r.paymentFacts.attempts,
                value: interpolate(c.payments.attempts, {
                  refund: String(job.payment.refundAttempts ?? "—"),
                  fulfil: String(job.payment.fulfilAttempts ?? "—"),
                }),
              },
            ]}
          />
        ) : (
          <p className="admin-empty">{r.noPayment}</p>
        )}
        {job.payment && gatewayKind !== null && job.payment.environment === gatewayKind ? (
          <OpForm op="billing.payment.recheck" back={`/admin/renders/${job.id}`} className="mt-4">
            <input type="hidden" name="paymentId" value={job.payment.id} />
            <button type="submit" className={BUTTON} data-payment-recheck={job.payment.id}>
              {c.payments.recheckButton}
            </button>
          </OpForm>
        ) : null}
      </section>

      {job.feedbackStatus ? (
        <section className="admin-section" data-admin-render-feedback aria-labelledby="render-feedback">
          <h2 id="render-feedback">{r.feedbackHeading}</h2>
          <p className="admin-lede">
            {a.feedbackStatuses[job.feedbackStatus as keyof typeof a.feedbackStatuses] ?? job.feedbackStatus}
            {job.feedbackReason ? ` · ${feedbackReasons[job.feedbackReason] ?? job.feedbackReason}` : ""}
            {job.feedbackAt ? ` · ${formatAdminTime(job.feedbackAt, locale)}` : ""}
          </p>
          {media?.feedbackMessage ? (
            <p className="mt-2 text-sm leading-relaxed whitespace-pre-line" data-admin-render-feedback-message>
              {media.feedbackMessage}
            </p>
          ) : null}
          {media?.feedbackId && job.feedbackStatus !== "closed" ? (
            <div className="admin-action-row mt-4" data-admin-render-feedback-actions>
              {job.feedbackStatus === "new" ? (
                <OpForm op="renderFeedback.status" back={`/admin/renders/${job.id}#render-feedback`}>
                  <input type="hidden" name="id" value={media.feedbackId} />
                  <input type="hidden" name="status" value="replied" />
                  <button type="submit" className={BUTTON_PRIMARY}>
                    {a.feedbackMarkReplied}
                  </button>
                </OpForm>
              ) : null}
              <OpForm op="renderFeedback.status" back={`/admin/renders/${job.id}#render-feedback`}>
                <input type="hidden" name="id" value={media.feedbackId} />
                <input type="hidden" name="status" value="closed" />
                <button type="submit" className={BUTTON}>
                  {a.feedbackMarkClosed}
                </button>
              </OpForm>
            </div>
          ) : null}
        </section>
      ) : null}
    </AdminShell>
  );
}
