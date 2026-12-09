import { requireAdmin } from '@/lib/auth/viewer';
import { PublicLink } from '@/components/admin/public-link';
import { notFound } from 'next/navigation';
import { getSqlRunner } from '@/lib/db/connect';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { getLocaleFromHeaders } from '@/lib/i18n/server';
import { formatAdminTime, formatUsd, shortId } from '@/lib/admin/format';
import { adminRenderMediaHref } from '@/lib/admin/render-media';
import { renderTone } from '@/lib/admin/render-board';
import { formatDate, interpolate } from '@/lib/i18n/format';
import { loadPromptById, loadPromptLook, promptPostProcessSchemaReady, type PromptRow } from '@/lib/prompts/repo';
import {
  QC_VERDICTS,
  loadTemplateQcRunsForPrompt,
  loadTemplateVersions,
  type PromptVersionRow,
  type QcVerdict,
  type TemplateQcRun,
} from '@/lib/prompts/qc-versions';
import { daysUntilPurge } from '@/lib/prompts/trash';
import {
  ADMIN_PROMPTS_PATH,
  ADMIN_PROMPTS_QC_PATH,
  adminPromptInspectPath,
  adminPromptPath,
  promptHref,
} from '@/lib/prompts/links';
import { slugify } from '@/lib/prompts/schemas';
import {
  AdminShell,
  BUTTON,
  BUTTON_PRIMARY,
  Field,
  INPUT,
  LABEL,
  ConfirmCheck,
  OpForm,
  OutcomeBanner,
  Panel,
} from '@/components/admin/chrome';
import { AdminPageHeader, StatusPill, type AdminTone } from '@/components/admin/patterns';
import {
  LockBlockRefusalNote,
  PromptFields,
  stylingPartLabels,
  StagedMedia,
  TemplateSpecSummaryCard,
  UseCaseChecks,
} from '@/components/admin/prompt-fields';
import { visibilityLabel } from '@/components/admin/labels';
import { TemplateMarksEditor } from '@/components/admin/template-marks-editor';
import { adminMediaPath, promptAdminRef } from '@/lib/media/admin-authorize';
import { KEYFRAMES_MAX, loadPromptKeyframesBySlug, splitKeyframes } from '@/lib/prompts/keyframes';
import { parsePromptMedia } from '@/lib/prompts/schemas';
import { declaredPartKeysOfPrompt, partLabel } from '@/lib/template-director/parts-view';
import { templateCardStyling, templateCompileSource } from '@/lib/template-director/compile-prompts';
import { loadTemplateRecipe, recipeSchemaReady } from '@/lib/recipes/repo';
import { TemplateStylingPanel } from '@/components/admin/template-styling-panel';
import { FormatRevisionPanel } from '@/components/admin/format-revision-panel';
import { TemplateCopilotSidebar } from '@/components/admin/template-copilot-sidebar';
import { AdminTemplateStudio } from '@/components/admin/admin-template-studio';
import { buildAdminStudioCopy } from '@/lib/admin/template-studio-copy';
import { loadFormatRevisionView } from '@/lib/creator-platform/format-revision';
import { OriginalPostPanel } from '@/components/admin/original-post-panel';
import { loadOriginalPostView } from '@/lib/creator-platform/original-post';
import { PromptLengthRefusalNote, PromptLengthStatus } from '@/components/admin/prompt-length-status';
import { templateClipLengths, templateEditHeadroom } from '@/lib/prompts/prompt-length';
import { personalMagi2Open } from '@/lib/flags';
import { hasLinkedPlatformFormat, listCompanyMakers } from '@/lib/makers/company';
import { totalReferenceVideoSeconds } from '@/lib/renders/studio-reference-contract';
import { listPromptReferences, listReusableStudioReferences, studioReferencesSchemaReady } from '@/lib/renders/studio-references';

/**
 * `/admin/prompts/{id}` — one prompt, everything you can do to it (2026-08-15).
 *
 * The board's cards link here, which is what let the board stop rendering an editor per row. What
 * lives on this page is decided by the row's STATUS, because a prompt's admin surface genuinely
 * differs by state and pretending otherwise is what made the old single screen unreadable:
 *
 *   · pending  → the submitted text, its staged media, and approve / reject side by side;
 *   · rejected → the reason, and a one-press re-approval (a rejection nobody can revisit is a hole);
 *   · anything else → the full editor plus the quick actions (visibility, feature, archive).
 *
 * `back` is THIS page for edits and quick actions — the founder is mid-edit and expects to still be
 * looking at the thing they edited — and the BOARD for the two acts that take the row out of this
 * screen's purpose (approve, reject).
 */
export const dynamic = 'force-dynamic';

type SearchParams = Record<string, string | string[] | undefined>;

const one = (params: SearchParams, key: string): string | undefined => {
  const value = params[key];
  return typeof value === 'string' ? value : undefined;
};

type Dict = ReturnType<typeof getDictionary>;

const STATUS_TONE: Record<PromptRow['status'], AdminTone> = {
  pending: 'action',
  published: 'done',
  archived: 'hold',
  rejected: 'fail',
};

function verdictTone(verdict: QcVerdict | null): AdminTone {
  if (verdict === 'pass') return 'done';
  if (verdict === 'fail') return 'fail';
  if (verdict === 'hold') return 'hold';
  return 'progress';
}

function TemplateQcHistorySection({
  row,
  versions,
  qcRuns,
  dict,
  locale,
  back,
  fromQc,
}: {
  row: PromptRow;
  versions: PromptVersionRow[];
  qcRuns: TemplateQcRun[];
  dict: Dict;
  locale: string;
  back: string;
  fromQc: boolean;
}) {
  const a = dict.admin;
  const qc = dict.adminConsole.promptsQc;
  const p = dict.adminConsole.prompts;
  const currentVersion = row.versionNumber ?? 1;

  return (
    <Panel
      id="template-qc-history"
      title={qc.historyPanelTitle}
      action={
        <div className="flex flex-wrap items-center gap-2">
          <span className="admin-pill" data-tone="progress">
            {interpolate(qc.currentVersionChip, { version: currentVersion })}
          </span>
          <a href={`${ADMIN_PROMPTS_QC_PATH}?q=${encodeURIComponent(row.slug)}`} className="admin-btn">
            {dict.adminConsole.nav.promptsQc}
          </a>
        </div>
      }
    >
      {fromQc && (
        <p
          data-from-qc-banner
          className="mb-4 rounded-[10px] border border-hairline bg-[var(--admin-wash)] px-3.5 py-2.5 text-[13px]"
        >
          {interpolate(qc.failGuidanceBanner, { next: currentVersion + 1 })}
        </p>
      )}

      {versions.length > 0 && (
        <div className="mb-5">
          <h3 className="text-[13px] font-semibold">{qc.historyVersionHeading}</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {versions.map((ver) => (
              <a
                key={ver.id}
                href={`${adminPromptInspectPath(row.id)}?v=${ver.versionNumber}`}
                className="admin-btn"
              >
                v{ver.versionNumber} · {p.cardInspect}
                {ver.createdAt ? ` (${formatDate(ver.createdAt, locale)})` : ''}
              </a>
            ))}
          </div>
        </div>
      )}

      <div>
        <h3 className="text-[13px] font-semibold">{qc.historyRunsHeading}</h3>
        {qcRuns.length === 0 ? (
          <div className="mt-2 flex flex-wrap items-center gap-3 text-[13px]">
            <p className="opacity-70">{qc.historyEmpty}</p>
            {row.audience !== 'brand' && (row.status === 'pending' || row.status === 'published') && (
              <PublicLink
                href={`/renders/preview/${row.slug}`}
                className={BUTTON}
                target="_blank"
                rel="noopener noreferrer"
              >
                {qc.runStaffTest}
              </PublicLink>
            )}
          </div>
        ) : (
          <div className="mt-3 flex flex-col gap-3">
            {qcRuns.map((run) => (
              <div
                key={run.renderId}
                data-prompt-qc-run={run.renderId}
                className="rounded-[10px] border border-hairline bg-[var(--admin-wash)] p-3.5 text-[12.5px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="admin-pill" data-tone="progress">
                      v{run.templateVersion}
                    </span>
                    <span className="font-mono font-medium">
                      {run.medium === 'image' ? qc.resolutions.image : (run.resolution ?? '720p')}
                    </span>
                    <StatusPill tone={renderTone(run.status)}>{a.renderStatuses[run.status]}</StatusPill>
                    <StatusPill tone={verdictTone(run.verdict)}>
                      {run.verdict ? qc.verdicts[run.verdict] : qc.verdicts.unreviewed}
                    </StatusPill>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 font-mono text-[11.5px] opacity-70">
                    <span>{run.testerEmail ?? shortId(run.testerId)}</span>
                    <span>{formatUsd(run.costUsd)}</span>
                    <span>{formatAdminTime(run.createdAt, locale)}</span>
                    {run.hasResult && (
                      <a
                        href={adminRenderMediaHref(run.renderId, { kind: 'result' })}
                        target="_blank"
                        rel="noreferrer"
                        className="underline underline-offset-2"
                      >
                        {qc.outputTitle} ↗
                      </a>
                    )}
                    <a href={`/admin/renders/${run.renderId}`} className="underline underline-offset-2">
                      {qc.openRender}
                    </a>
                  </div>
                </div>

                <OpForm
                  op="prompt.qcReview"
                  back={back}
                  className="mt-3 flex flex-wrap items-center gap-2"
                >
                  <input type="hidden" name="renderId" value={run.renderId} />
                  <select
                    name="verdict"
                    defaultValue={run.verdict ?? 'pass'}
                    aria-label={qc.verdictLabel}
                    className="rounded-[8px] border border-hairline bg-white px-2.5 py-1.5 text-[12.5px]"
                  >
                    {QC_VERDICTS.map((v) => (
                      <option key={v} value={v}>
                        {qc.verdicts[v]}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    name="note"
                    defaultValue={run.note}
                    placeholder={qc.notePlaceholder}
                    maxLength={1000}
                    className="min-w-[220px] flex-1 rounded-[8px] border border-hairline bg-white px-2.5 py-1.5 text-[12.5px]"
                  />
                  <button type="submit" className={BUTTON_PRIMARY}>
                    {qc.saveVerdict}
                  </button>
                </OpForm>
              </div>
            ))}
          </div>
        )}
      </div>
    </Panel>
  );
}

function Header({ row, dict, locale }: { row: PromptRow; dict: Dict; locale: string }) {
  const a = dict.admin;
  const p = dict.adminConsole.prompts;
  const versionNum = row.versionNumber ?? 1;
  return (
    <AdminPageHeader
      back={{ href: row.deletedAt ? `${ADMIN_PROMPTS_PATH}?tab=trash` : ADMIN_PROMPTS_PATH, label: a.backToPrompts }}
      title={row.titleKo || row.title}
      status={
        row.deletedAt ? (
          <StatusPill tone="hold">{a.promptTrash.trashedHeading}</StatusPill>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusPill tone={STATUS_TONE[row.status]}>{a.statusLabels[row.status]}</StatusPill>
            <span data-prompt-version={String(versionNum)} className="admin-pill" data-tone="progress">
              v{versionNum}
            </span>
          </div>
        )
      }
      lede={`${visibilityLabel(a, row.textVisibility)} · ${
        row.source === 'yagi' ? a.sourceYagi : a.sourceCommunity
      } · ${formatDate(row.publishedAt ?? row.createdAt, locale) ?? '—'}`}
      actions={
        !row.deletedAt && row.audience !== 'brand' ? (
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={adminPromptInspectPath(row.id)}
              data-prompt-inspect-link={row.slug}
              className={BUTTON}
            >
              {p.cardInspect}
            </a>
            <a href={ADMIN_PROMPTS_QC_PATH} className={BUTTON}>
              {dict.adminConsole.nav.promptsQc}
            </a>
            {row.status === 'pending' || row.status === 'published' ? (
              <PublicLink href={`/renders/preview/${row.slug}`} className={BUTTON} target="_blank" rel="noopener noreferrer">
                {a.testPreview}
              </PublicLink>
            ) : null}
            {row.status === 'published' ? (
              <PublicLink href={promptHref(locale, row.slug)} className={BUTTON} target="_blank" rel="noopener noreferrer">
                {a.viewLive}
              </PublicLink>
            ) : null}
          </div>
        ) : undefined
      }
    />
  );
}

function DeleteTemplatePanel({ row, dict, back }: { row: PromptRow; dict: Dict; back: string }) {
  if (row.audience === 'brand') return null;
  const a = dict.admin;
  return (
    <Panel title={a.promptTrash.deletePanelTitle}>
      <div data-prompt-delete-panel className="flex flex-col items-start gap-3">
        <p className="max-w-detail font-mono text-[0.75rem] opacity-75">
          {a.promptTrash.deletePanelBody}
        </p>
        <OpForm op="prompt.delete" back={back} className="flex flex-col items-start gap-3">
          <input type="hidden" name="id" value={row.id} />
          <ConfirmCheck label={a.promptTrash.confirmDelete} />
          <button type="submit" className={BUTTON} data-prompt-delete={row.slug}>
            {a.promptTrash.deleteButton}
          </button>
        </OpForm>
      </div>
    </Panel>
  );
}

export default async function AdminPromptItemPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  // The layout's check is not enough on its own: a client navigation request can ask for this page
  // segment alone, and then the layout does not run. Every admin page verifies the admin itself.
  await requireAdmin();
  const [locale, { id }, query, sql] = await Promise.all([
    getLocaleFromHeaders(),
    params,
    searchParams,
    getSqlRunner(),
  ]);
  const dict = getDictionary(locale);
  const a = dict.admin;

  const row = sql === null ? null : await loadPromptById(sql, id);
  if (row === null || row.purgedAt) notFound();

  const back = adminPromptPath(row.id);
  const banner = (
    <OutcomeBanner
      dict={a}
      {...(one(query, 'ok') ? { ok: one(query, 'ok')! } : {})}
      {...(one(query, 'err') ? { err: one(query, 'err')! } : {})}
      {...(one(query, 'detail') ? { detail: one(query, 'detail')! } : {})}
    />
  );

  if (row.deletedAt) {
    const daysLeft = daysUntilPurge(row.purgeAfter);
    const expired = !row.purgeAfter || new Date(row.purgeAfter).getTime() <= Date.now();
    const priorStatus = row.deletedFromStatus ? a.statusLabels[row.deletedFromStatus] : a.statusLabels.archived;
    return (
      <AdminShell dict={a} locale={locale} active="prompts">
        <Header row={row} dict={dict} locale={locale} />
        {banner}
        <Panel title={a.promptTrash.trashedHeading}>
          <div data-prompt-trashed={row.slug} className="flex flex-col items-start gap-3">
            <p className="max-w-detail font-mono text-[0.78rem] opacity-80">
              {a.promptTrash.trashedBody}
            </p>
            <div className="flex flex-wrap gap-2 font-mono text-[0.75rem]">
              <span data-trash-days={daysLeft} className="rounded-full border border-accent px-2.5 py-0.5 text-accent">
                {interpolate(a.promptTrash.daysRemaining, { days: daysLeft })}
              </span>
              <span className="rounded-full border border-hairline px-2.5 py-0.5 opacity-80">
                {interpolate(a.promptTrash.previousStatus, { status: priorStatus })}
              </span>
              <span className="rounded-full border border-hairline px-2.5 py-0.5 opacity-80">
                {interpolate(a.promptTrash.deletedAt, { date: formatDate(row.deletedAt, locale) ?? '—' })}
              </span>
              <span className="rounded-full border border-hairline px-2.5 py-0.5 opacity-80">
                {interpolate(a.promptTrash.purgeAfter, { date: formatDate(row.purgeAfter, locale) ?? '—' })}
              </span>
            </div>
            {expired ? (
              <p className="font-mono text-[0.75rem] text-accent">
                {a.promptTrash.trashedExpiredNotice}
              </p>
            ) : (
              <OpForm op="prompt.restore" back={back} className="mt-2">
                <input type="hidden" name="id" value={row.id} />
                <button type="submit" className={BUTTON_PRIMARY} data-prompt-restore={row.slug}>
                  {a.promptTrash.restoreButton}
                </button>
              </OpForm>
            )}
          </div>
        </Panel>
      </AdminShell>
    );
  }
  // docs/PERSONAL-STUDIO.md §3.4.10 — the style select, once 0190 is applied (null without it: no select).
  const [look, referencesSchemaReady, postProcessSchemaReady, companyMakers, companyMakerLocked, initialRecipe, versions, qcRuns] = await Promise.all([
    sql === null ? null : loadPromptLook(sql, row.id),
    sql !== null ? studioReferencesSchemaReady(sql).catch(() => false) : false,
    sql !== null ? promptPostProcessSchemaReady(sql).catch(() => false) : false,
    sql !== null && row.source === 'yagi' ? listCompanyMakers(sql).catch(() => []) : [],
    sql !== null && row.source === 'yagi' ? hasLinkedPlatformFormat(sql, row.id).catch(() => false) : false,
    sql !== null ? loadTemplateRecipe(sql, row.id).catch(() => null) : null,
    sql !== null ? loadTemplateVersions(sql, row.id).catch(() => []) : [],
    sql !== null ? loadTemplateQcRunsForPrompt(sql, row.id).catch(() => []) : [],
  ]);
  const fromQc = one(query, 'fromQc') === '1';
  const [fixedReferences, reusableReferences] =
    sql !== null && referencesSchemaReady
      ? await Promise.all([
          listPromptReferences(sql, row.id).catch(() => []),
          listReusableStudioReferences(sql).catch(() => []),
        ])
      : [[], []];
  const refVideoSeconds = totalReferenceVideoSeconds(fixedReferences);
  const initialStage = one(query, 'step') === 'media' ? ('media' as const) : ('workflow' as const);
  const parsedMedia = parsePromptMedia(row.media);
  const existingMedia = {
    ...(parsedMedia.video ? { videoSrc: adminMediaPath(promptAdminRef(row.id, 'video')) } : {}),
    ...(parsedMedia.poster ? { posterSrc: adminMediaPath(promptAdminRef(row.id, 'poster')) } : {}),
    ...(parsedMedia.audio ? { audioSrc: adminMediaPath(promptAdminRef(row.id, 'audio')) } : {}),
    ...(parsedMedia.posterFocus ? { posterFocus: parsedMedia.posterFocus } : {}),
  };
  const studioCopy = buildAdminStudioCopy(dict);

  if (row.status === 'pending') {
    if (row.source === 'yagi') {
      return (
        <AdminShell dict={a} locale={locale} active="prompts">
          <Header row={row} dict={dict} locale={locale} />
          {banner}
          {one(query, 'err') === 'invalid' && <LockBlockRefusalNote detail={one(query, 'detail')} dict={dict} />}
          {one(query, 'err') === 'invalid' && <PromptLengthRefusalNote detail={one(query, 'detail')} dict={dict} />}

          <div data-prompt-workspace className="mt-4 flex flex-col gap-6">
            <TemplateQcHistorySection
              row={row}
              versions={versions}
              qcRuns={qcRuns}
              dict={dict}
              locale={locale}
              back={back}
              fromQc={fromQc}
            />
            <OpForm op="prompt.update" back={back} className="flex flex-col gap-4">
              <input type="hidden" name="id" value={row.id} />
              <AdminTemplateStudio
                mode="edit"
                initialStage={initialStage}
                row={row}
                initialRecipe={initialRecipe}
                recipeTemplate={initialRecipe !== null}
                {...(look !== null ? { look } : {})}
                magi2Open={personalMagi2Open()}
                fixedReferences={fixedReferences}
                reusableReferences={reusableReferences}
                referencesSchemaReady={referencesSchemaReady}
                initialPostProcessSpec={row.postProcessSpec ?? null}
                postProcessSchemaReady={postProcessSchemaReady}
                companyMakers={companyMakers}
                companyMakerLocked={companyMakerLocked}
                existingMedia={existingMedia}
                copy={studioCopy}
              />
            </OpForm>
          </div>
          <DeleteTemplatePanel row={row} dict={dict} back={back} />
        </AdminShell>
      );
    }
    return (
      <AdminShell dict={a} locale={locale} active="prompts">
        <Header row={row} dict={dict} locale={locale} />
        {banner}

        <Panel title={a.queueHeading}>
          <pre className="max-h-96 overflow-auto border border-hairline bg-transparent p-3 font-mono text-[0.75rem] whitespace-pre-wrap">
            {row.promptText}
          </pre>
          {row.sourceUrl && (
            <a
              href={row.sourceUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="text-accent mt-3 inline-block font-mono text-[0.72rem] break-all"
            >
              {row.sourceUrl} ↗
            </a>
          )}
          <div className="mt-4">
            <StagedMedia row={row} dict={dict} />
          </div>

          <div className="mt-6 grid gap-5 lg:grid-cols-2">
            <OpForm op="prompt.approve" back={ADMIN_PROMPTS_PATH} className="flex flex-col gap-3">
              <input type="hidden" name="id" value={row.id} />
              <Field label={a.fieldPromptSlug}>
                <input
                  type="text"
                  name="slug"
                  defaultValue={row.slug || slugify(row.title, `prompt-${row.id.slice(0, 8)}`)}
                  className={INPUT}
                />
              </Field>
              <Field label={a.fieldPromptHandle}>
                <input
                  type="text"
                  name="handle"
                  defaultValue={row.authorHandle ?? ''}
                  className={INPUT}
                />
              </Field>
              <div>
                <span className={LABEL}>{a.colUseCase}</span>
                <div className="mt-1.5">
                  <UseCaseChecks dict={dict} selected={row.useCase} />
                </div>
              </div>
              <label className="flex items-center gap-2 font-label text-eyebrow uppercase">
                <input
                  type="checkbox"
                  name="featured"
                  className="h-3.5 w-3.5"
                  style={{ accentColor: 'var(--accent)' }}
                />
                {a.fieldPromptFeatured}
              </label>
              <div>
                <button type="submit" className={BUTTON_PRIMARY}>
                  {a.approve}
                </button>
              </div>
            </OpForm>

            <OpForm op="prompt.reject" back={ADMIN_PROMPTS_PATH} className="flex flex-col gap-3">
              <input type="hidden" name="id" value={row.id} />
              <Field label={a.rejectReason} hint={a.rejectReasonHint}>
                <textarea name="reason" rows={4} required minLength={3} className={INPUT} />
              </Field>
              <div>
                <button type="submit" className={BUTTON}>
                  {a.rejectLabel}
                </button>
              </div>
            </OpForm>
          </div>
        </Panel>
        <DeleteTemplatePanel row={row} dict={dict} back={back} />
      </AdminShell>
    );
  }

  if (row.status === 'rejected') {
    return (
      <AdminShell dict={a} locale={locale} active="prompts">
        <Header row={row} dict={dict} locale={locale} />
        {banner}

        <Panel title={a.rejectedHeading}>
          <p data-prompt-rejected={row.slug} className="font-mono text-[0.75rem] opacity-60">
            {row.rejectReason}
          </p>
          <pre className="mt-4 max-h-64 overflow-auto border border-hairline bg-transparent p-3 font-mono text-[0.75rem] whitespace-pre-wrap">
            {row.promptText}
          </pre>
          <OpForm op="prompt.approve" back={ADMIN_PROMPTS_PATH} className="mt-4">
            <input type="hidden" name="id" value={row.id} />
            <input type="hidden" name="slug" value={row.slug} />
            <input type="hidden" name="handle" value={row.authorHandle ?? ''} />
            {row.useCase.map((value) => (
              <input key={value} type="hidden" name="useCase" value={value} />
            ))}
            <button type="submit" className={BUTTON}>
              {a.approve}
            </button>
          </OpForm>
        </Panel>
        <DeleteTemplatePanel row={row} dict={dict} back={back} />
      </AdminShell>
    );
  }

  // docs/PERSONAL-STUDIO.md §3.4.9 (S2): the prompts an order compiles (a recipe's result steps, else the main text)
  // and the styling they declare alike — what the catalogue card shows.
  const stylingSource = sql === null
    ? { recipe: null, recipeReady: false }
    : {
        recipe: (await sql.query<{ recipe: unknown }>("select to_jsonb(p.*)->'recipe' as recipe from prompt_items p where id = $1", [row.id])).rows[0]?.recipe ?? null,
        recipeReady: await recipeSchemaReady(sql),
      };
  const cardStyling = templateCardStyling({ promptText: row.promptText, ...stylingSource, cast: row.cast });
  // docs/CREATOR-PLATFORM.md (2026-11-25): the audited recipe text revision — only for an accepted format the studio's
  // own company-payout account owns (null for every other template, a creative's format included).
  const revisionView = sql === null || row.audience === 'brand' ? null : await loadFormatRevisionView(sql, row.id);
  const originalPostView = sql === null || row.audience === 'brand' ? null : await loadOriginalPostView(sql, row.id);
  // Founder 2026-11-25: the same prompts, each against its clip's limit (Seedance 2.5: 15,000 characters per clip).
  const lengthSource = { promptText: row.promptText, ...stylingSource, medium: row.medium, engine: row.engine, runtimeSeconds: row.runtimeSeconds };
  const clips = templateClipLengths(lengthSource);
  const headroom = templateEditHeadroom({ ...lengthSource, cast: row.cast });

  // docs/PERSONAL-STUDIO.md §3.4.4 (T1a): a film whose saved prompt declares parts gets the marks editor (a short
  // description and an example-video range per part, `prompt.marks`) under the editor, with the same lock line.
  const declared = row.medium === 'video' ? declaredPartKeysOfPrompt(row.promptText, cardStyling) : [];
  const markParts = declared.flatMap((key) => {
    const label = partLabel(key, dict.editSheet);
    return label === null ? [] : [{ key, label }];
  });
  // The lock line names the locked parts only; the styled and photo parts have their own line (§3.4.9).
  const lockedKeys = declaredPartKeysOfPrompt(row.promptText, null);
  const lockedMarkParts = markParts.filter((part) => lockedKeys.includes(part.key));
  const stored = markParts.length > 0 && sql !== null ? splitKeyframes((await loadPromptKeyframesBySlug(sql, row.slug)) ?? []) : null;
  const marksEditor =
    stored === null ? null : (
      <section id="template-marks-panel" data-template-marks-panel className="mt-4 flex flex-col gap-3">
        {lockedMarkParts.length > 0 && (
          <p data-template-marks-locks className="font-mono text-[0.72rem] opacity-70">
            {interpolate(a.templateLocksLine, { parts: lockedMarkParts.map((part) => part.label).join(' · ') })}
          </p>
        )}
        {cardStyling && (
          <p data-template-marks-styling className="font-mono text-[0.72rem] opacity-70">
            {interpolate(a.templateStylingLine, { parts: stylingPartLabels(cardStyling, dict).join(' · ') })}
          </p>
        )}
        <TemplateMarksEditor
          op="prompt.marks"
          promptId={row.id}
          back={back}
          durationSeconds={row.runtimeSeconds ?? 10}
          videoSrc={parsePromptMedia(row.media).video ? adminMediaPath(promptAdminRef(row.id, 'video')) : null}
          parts={markParts}
          initialMarks={stored.marks.filter((mark) => declared.includes(mark.part))}
          maxMarks={KEYFRAMES_MAX - stored.beats.length}
          copy={a.templateMarks}
          locale={locale}
        />
      </section>
    );

  return (
    <AdminShell dict={a} locale={locale} active="prompts">
      <Header row={row} dict={dict} locale={locale} />
      {banner}
      {/* docs/PERSONAL-STUDIO.md §3.3 (C3): a save refused for its lock block, in sentences. */}
      {one(query, 'err') === 'invalid' && <LockBlockRefusalNote detail={one(query, 'detail')} dict={dict} />}
      {one(query, 'err') === 'invalid' && <PromptLengthRefusalNote detail={one(query, 'detail')} dict={dict} />}

      <TemplateSpecSummaryCard row={row} dict={dict} referenceVideoSeconds={refVideoSeconds} />
      <TemplateQcHistorySection
        row={row}
        versions={versions}
        qcRuns={qcRuns}
        dict={dict}
        locale={locale}
        back={back}
        fromQc={fromQc}
      />
      <PromptLengthStatus clips={clips} headroom={headroom} dict={dict} engine={row.engine} />

    {/* Quick actions FIRST (2026-09-03): they were the last thing on the page, under a
        12-row textarea and two 10-row ones. Feature / open / archive are one press each. */}
    <div data-quick-actions className="mt-4 flex flex-wrap items-center gap-2">
      <span className="mr-2 font-label text-[0.62rem] tracking-[0.1em] uppercase opacity-50">{a.quickActions}</span>
        {/* Founder direction (2026-08-13): free presets are ONE press. YAGI rows only — a
            community row is always public, so a toggle there would be a control that lies. */}
        {row.source === 'yagi' && row.textVisibility !== 'hidden' && (
          <OpForm op="prompt.visibility" back={back}>
            <input type="hidden" name="id" value={row.id} />
            <input
              type="hidden"
              name="textVisibility"
              value={row.textVisibility === 'pro' ? 'public' : 'pro'}
            />
            <button type="submit" className={BUTTON} data-visibility-toggle={row.slug}>
              {row.textVisibility === 'pro' ? a.makePublic : a.makePro}
            </button>
          </OpForm>
        )}
        <OpForm op="prompt.feature" back={back}>
          <input type="hidden" name="id" value={row.id} />
          <input type="hidden" name="featured" value={row.featured ? 'false' : 'true'} />
          <button type="submit" className={BUTTON}>
            {row.featured ? a.unfeature : a.feature}
          </button>
        </OpForm>
        <OpForm op="prompt.archive" back={ADMIN_PROMPTS_PATH}>
          <input type="hidden" name="id" value={row.id} />
          <input
            type="hidden"
            name="archived"
            value={row.status === 'archived' ? 'false' : 'true'}
          />
          <button type="submit" className={BUTTON}>
            {row.status === 'archived' ? a.unarchive : a.archive}
          </button>
        </OpForm>
      </div>

      {/* The weekly drop's mail (2026-09-13): one press, one time, everyone with the switch on. */}
      {row.status === 'published' && (
        <Panel title={a.announceTemplate}>
          <p className="font-mono text-[0.75rem] opacity-55">{a.announceHint}</p>
          {row.announcedAt ? (
            <p data-announced className="mt-3 font-mono text-code">
              {interpolate(a.announcedAt, { date: formatDate(row.announcedAt, locale) ?? '' })}
            </p>
          ) : (
            <OpForm op="prompt.announce" back={back} className="mt-3 flex flex-col items-start gap-2">
              <input type="hidden" name="id" value={row.id} />
              <ConfirmCheck label={a.confirmAnnounce} />
              <button type="submit" className={BUTTON_PRIMARY} data-announce={row.slug}>
                {a.announceTemplate}
              </button>
            </OpForm>
          )}
        </Panel>
      )}

      {row.source === 'yagi' && !companyMakerLocked ? (
        <div data-prompt-workspace className="flex flex-col gap-6">
          <Panel title={row.status === 'archived' ? a.statusLabels.archived : a.publishedHeading}>
            <OpForm
              op="prompt.update"
              back={back}
              className="flex flex-col gap-4"
              data-prompt-published={row.slug}
            >
              <input type="hidden" name="id" value={row.id} />
              <AdminTemplateStudio
                mode="edit"
                initialStage={initialStage}
                row={row}
                initialRecipe={initialRecipe}
                recipeTemplate={templateCompileSource({ promptText: row.promptText, ...stylingSource }).kind === 'recipe'}
                {...(look !== null ? { look } : {})}
                magi2Open={personalMagi2Open()}
                fixedReferences={fixedReferences}
                reusableReferences={reusableReferences}
                referencesSchemaReady={referencesSchemaReady}
                initialPostProcessSpec={row.postProcessSpec ?? null}
                postProcessSchemaReady={postProcessSchemaReady}
                companyMakers={companyMakers}
                companyMakerLocked={companyMakerLocked}
                hasMarksEditor={marksEditor !== null}
                existingMedia={existingMedia}
                copy={studioCopy}
              />
            </OpForm>
            {marksEditor}
          </Panel>
        </div>
      ) : (
        <div data-prompt-workspace className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_390px]">
          <Panel title={row.status === 'archived' ? a.statusLabels.archived : a.publishedHeading}>
            <OpForm
              op="prompt.update"
              back={back}
              className="flex flex-col gap-4"
              data-prompt-published={row.slug}
            >
              <input type="hidden" name="id" value={row.id} />
              {/* §3.4.9, rule 3: a recipe template's styling is declared in its steps (the panel below), not in this text. */}
              <PromptFields
                row={row}
                dict={dict}
                {...(look !== null ? { look } : {})}
                recipeTemplate={templateCompileSource({ promptText: row.promptText, ...stylingSource }).kind === 'recipe'}
                magi2Open={personalMagi2Open()}
                fixedReferences={fixedReferences}
                reusableReferences={reusableReferences}
                referencesSchemaReady={referencesSchemaReady}
                initialPostProcessSpec={row.postProcessSpec ?? null}
                postProcessSchemaReady={postProcessSchemaReady}
                companyMakers={companyMakers}
                companyMakerLocked={companyMakerLocked}
              />

              <div>
                <button type="submit" className={BUTTON_PRIMARY}>
                  {a.saveEdits}
                </button>
              </div>
            </OpForm>
            {marksEditor}
          </Panel>
          <TemplateCopilotSidebar labels={a.templateCopilot} reusableReferences={reusableReferences} />
        </div>
      )}

      {row.audience !== 'brand' && <TemplateStylingPanel op="prompt.declareStyling" row={row} source={stylingSource} dict={dict} back={back} />}
      {revisionView && (
        <FormatRevisionPanel
          op="format.reviseRecipe"
          templateId={row.id}
          view={revisionView}
          dict={dict}
          locale={locale}
          back={back}
          detail={one(query, 'err') ? one(query, 'detail') : null}
        />
      )}
      {originalPostView && (
        <OriginalPostPanel
          op="format.setOriginalPost"
          templateId={row.id}
          view={originalPostView}
          dict={dict}
          back={back}
          detail={one(query, 'err') ? one(query, 'detail') : null}
        />
      )}
      <DeleteTemplatePanel row={row} dict={dict} back={back} />
    </AdminShell>
  );
}
