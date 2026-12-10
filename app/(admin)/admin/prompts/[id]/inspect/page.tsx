import { notFound } from 'next/navigation';
import { requireAdmin } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { getLocaleFromHeaders } from '@/lib/i18n/server';
import { resolveAdminTemplateGallery, resolveAdminTemplatePreview } from '@/lib/admin/render-media';
import { formatDate, interpolate } from '@/lib/i18n/format';
import { formatKrw } from '@/lib/twings/products';
import { adminMediaPath, promptAdminRef } from '@/lib/media/admin-authorize';
import { templatePromptCharLimit } from '@/lib/engines/prompt-limits';
import { templateClipLengths } from '@/lib/prompts/prompt-length';
import {
  ADMIN_PROMPTS_PATH,
  ADMIN_PROMPTS_QC_PATH,
  adminPromptInspectPath,
  adminPromptPath,
  promptGalleryRef,
} from '@/lib/prompts/links';
import { loadPromptById, loadPromptLook } from '@/lib/prompts/repo';
import {
  loadTemplateQcRunsForPrompt,
  loadTemplateVersions,
  toFixedReferenceSnapshots,
} from '@/lib/prompts/qc-versions';
import { parsePromptMedia } from '@/lib/prompts/schemas';
import { loadTemplateRecipe } from '@/lib/recipes/repo';
import { parseRecipe } from '@/lib/recipes/schema';
import { listPromptReferences, studioReferencesSchemaReady } from '@/lib/renders/studio-references';
import { AdminShell, Panel } from '@/components/admin/chrome';
import { AdminPageHeader, FactList, StatusPill, type AdminTone } from '@/components/admin/patterns';
import { CopyTextButton } from '@/components/admin/copy-text-button';
import { PublicLink } from '@/components/admin/public-link';
import { QcRunCard } from '@/components/admin/qc-run-card';
import { visibilityLabel } from '@/components/admin/labels';

/**
 * `/admin/prompts/[id]/inspect` — Read-only full specification inspector ("상세보기").
 *
 * Shows the entire prompt (untruncated + 1-click copy), character limit analysis, recipe steps,
 * ALL attached files (fixed references, post-process logo/audio, poster, example video, gallery
 * frames, and legacy display-only audio), version snapshots (`?v=N`), and staff QC test runs in
 * one screen separate from editing.
 */
export const dynamic = 'force-dynamic';

type SearchParams = Record<string, string | string[] | undefined>;

function one(params: SearchParams, key: string): string | undefined {
  const value = params[key];
  return typeof value === 'string' ? value : Array.isArray(value) ? value[0] : undefined;
}

function statusTone(status: string): AdminTone {
  if (status === 'published') return 'done';
  if (status === 'pending') return 'action';
  if (status === 'rejected') return 'fail';
  return 'hold';
}

export default async function InspectPromptPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  await requireAdmin();
  const [locale, { id }, query, sql] = await Promise.all([
    getLocaleFromHeaders(),
    params,
    searchParams,
    getSqlRunner(),
  ]);
  const dict = getDictionary(locale);
  const a = dict.admin;
  const c = dict.adminConsole;
  const ins = c.promptInspect;
  const qc = c.promptsQc;

  const row = sql === null ? null : await loadPromptById(sql, id);
  if (row === null || row.purgedAt) notFound();

  const currentVersion = row.versionNumber ?? 1;
  const [look, liveRecipe, refsReady, versions, qcRuns] = await Promise.all([
    sql ? loadPromptLook(sql, row.id).catch(() => null) : null,
    sql ? loadTemplateRecipe(sql, row.id).catch(() => null) : null,
    sql ? studioReferencesSchemaReady(sql).catch(() => false) : false,
    sql ? loadTemplateVersions(sql, row.id).catch(() => []) : [],
    sql ? loadTemplateQcRunsForPrompt(sql, row.id).catch(() => []) : [],
  ]);
  const liveFixedReferences =
    sql && refsReady ? await listPromptReferences(sql, row.id).catch(() => []) : [];

  const requestedVersionRaw = Number.parseInt(one(query, 'v') ?? '', 10);
  const requestedVersion =
    Number.isInteger(requestedVersionRaw) && requestedVersionRaw >= 1
      ? requestedVersionRaw
      : currentVersion;
  const matchedSnapshot = versions.find((v) => v.versionNumber === requestedVersion) ?? null;
  const isCurrentView = requestedVersion === currentVersion || matchedSnapshot === null;

  const viewedVersion = isCurrentView ? currentVersion : matchedSnapshot.versionNumber;
  const viewedTitle = isCurrentView
    ? (row.titleKo || row.title)
    : (matchedSnapshot.titleKo || matchedSnapshot.title);
  const viewedPromptText = isCurrentView ? row.promptText : matchedSnapshot.promptText;
  const viewedMedium = isCurrentView ? row.medium : matchedSnapshot.medium;
  const viewedEngine = isCurrentView ? row.engine : matchedSnapshot.engine;
  const viewedRuntime = isCurrentView ? row.runtimeSeconds : matchedSnapshot.runtimeSeconds;
  const viewedAspect = isCurrentView ? row.aspectDefault : matchedSnapshot.aspectDefault;
  const viewedRawRecipe = isCurrentView ? liveRecipe : matchedSnapshot.recipe;
  const viewedRecipeChecked = viewedRawRecipe ? parseRecipe(viewedRawRecipe, { studio: true }) : null;
  const viewedRecipe = viewedRecipeChecked && viewedRecipeChecked.ok ? viewedRecipeChecked.recipe : null;
  const viewedRefs = isCurrentView
    ? toFixedReferenceSnapshots(liveFixedReferences)
    : matchedSnapshot.fixedReferences;
  const viewedPostProcess = isCurrentView ? (row.postProcessSpec ?? null) : matchedSnapshot.postProcessSpec;

  const media = parsePromptMedia(row.media);
  const charMax = templatePromptCharLimit({
    medium: viewedMedium,
    engine: viewedEngine,
    runtimeSeconds: viewedRuntime,
  });
  const clipLengths = templateClipLengths({
    promptText: viewedPromptText,
    recipe: viewedRawRecipe,
    recipeReady: viewedRawRecipe !== null,
    medium: viewedMedium,
    engine: viewedEngine,
    runtimeSeconds: viewedRuntime,
  });
  const overLimitClip = clipLengths.find((clip) => clip.chars > clip.limit) ?? null;

  const allVersionNums = [
    ...new Set([currentVersion, ...versions.map((v) => v.versionNumber)]),
  ].sort((aNum, bNum) => bNum - aNum);

  const versionRuns = qcRuns.filter((run) => run.templateVersion === viewedVersion);
  const shownRuns = versionRuns.length > 0 ? versionRuns : qcRuns;
  const preview = resolveAdminTemplatePreview(row.id, row.media);
  const galleryUrls = resolveAdminTemplateGallery(row.id, row.media);
  const testable =
    row.audience !== 'brand' &&
    (row.status === 'pending' || row.status === 'published' || row.status === 'archived');
  const qcTestHref = `${ADMIN_PROMPTS_QC_PATH}?test=${encodeURIComponent(row.slug)}#qc-test-runner`;

  return (
    <AdminShell dict={a} locale={locale} active="prompts">
      <div data-prompt-inspect={row.slug} data-inspect-version={String(viewedVersion)}>
        <AdminPageHeader
          back={{ href: ADMIN_PROMPTS_PATH, label: ins.backToList }}
          eyebrow={ins.eyebrow}
          title={viewedTitle}
          status={
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusPill tone={statusTone(row.status)}>{a.statusLabels[row.status]}</StatusPill>
              <span className="admin-pill" data-tone={isCurrentView ? 'action' : 'hold'}>
                v{viewedVersion} · {isCurrentView ? ins.currentBadge : ins.snapshotBadge}
              </span>
            </div>
          }
          lede={`${row.slug} · ${ins.titleSuffix}`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <a href={ADMIN_PROMPTS_QC_PATH} className="admin-btn">
                {ins.backToQc}
              </a>
              {testable ? (
                <>
                  <a href={qcTestHref} className="admin-btn">
                    {qc.testOnQcBoard}
                  </a>
                  <PublicLink
                    href={`/renders/preview/${encodeURIComponent(row.slug)}`}
                    className="admin-btn"
                  >
                    {ins.runStaffTest}
                  </PublicLink>
                </>
              ) : null}
              <a
                href={adminPromptPath(row.id)}
                data-inspect-edit={row.slug}
                className="admin-btn admin-btn-primary"
              >
                {ins.backToEditor}
              </a>
            </div>
          }
        />

        {allVersionNums.length > 1 && (
          <nav className="admin-filters mt-4" aria-label={ins.versionSelectLabel}>
            <ul>
              {allVersionNums.map((vNum) => (
                <li key={vNum}>
                  <a
                    href={vNum === currentVersion ? adminPromptInspectPath(row.id) : `${adminPromptInspectPath(row.id)}?v=${vNum}`}
                    data-inspect-ver-link={String(vNum)}
                    aria-current={vNum === viewedVersion ? 'true' : undefined}
                  >
                    v{vNum}
                    {vNum === currentVersion ? ` · ${ins.currentBadge}` : ''}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}

        <Panel
          title={ins.promptHeading}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <span
                data-inspect-chars={String(viewedPromptText.length)}
                className="font-mono text-[12px] opacity-75"
              >
                {interpolate(ins.charsCount, { chars: viewedPromptText.length.toLocaleString(locale) })}
              </span>
              {charMax !== null && (
                <StatusPill tone={overLimitClip ? 'fail' : 'done'}>
                  {overLimitClip
                    ? interpolate(ins.charLimitOver, {
                        max: charMax.toLocaleString(locale),
                        chars: overLimitClip.chars.toLocaleString(locale),
                      })
                    : ins.charLimitOk}
                </StatusPill>
              )}
              <CopyTextButton
                text={viewedPromptText}
                label={ins.copyPrompt}
                copiedLabel={ins.copiedPrompt}
              />
            </div>
          }
        >
          <pre
            data-inspect-prompt-text
            className="max-h-[34rem] overflow-auto rounded-[10px] border border-hairline bg-[var(--admin-wash)] p-4 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap break-words"
          >
            {viewedPromptText || '—'}
          </pre>
        </Panel>

        {viewedRecipe && (
          <Panel title={ins.recipeHeading}>
            <div className="flex flex-col gap-4" data-inspect-recipe>
              <div className="flex flex-wrap gap-2">
                {Object.entries(viewedRecipe.slots).map(([slotId, slot]) => (
                  <span key={slotId} className="admin-pill" data-tone="progress">
                    @{slotId} ({slot.source} · {slot.kind}
                    {slot.role ? ` · ${slot.role}` : ''}
                    {slot.source === 'creator' ? ` · ${slot.asset}` : ''})
                  </span>
                ))}
              </div>
              <div className="flex flex-col gap-3">
                {viewedRecipe.steps.map((step, idx) => (
                  <div
                    key={step.id}
                    className="rounded-[12px] border border-hairline bg-[var(--admin-wash)] p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-mono text-[12px] font-semibold">
                        #{idx + 1} · {step.id} ({step.kind} · {step.engine} · {step.params.aspect}
                        {step.kind === 'video' ? ` · ${step.params.duration}s · ${step.params.resolution}` : ''})
                      </p>
                      <CopyTextButton
                        text={step.prompt}
                        label={ins.copyPrompt}
                        copiedLabel={ins.copiedPrompt}
                      />
                    </div>
                    {step.inputs.length > 0 && (
                      <p className="mt-1 font-mono text-[11.5px] opacity-65">
                        inputs: {step.inputs.join(', ')}
                      </p>
                    )}
                    <pre className="mt-2 max-h-72 overflow-auto rounded-[8px] border border-hairline bg-white p-3 font-mono text-[12px] whitespace-pre-wrap break-words">
                      {step.prompt}
                    </pre>
                  </div>
                ))}
              </div>
            </div>
          </Panel>
        )}

        <Panel title={ins.fixedRefsHeading}>
          {viewedRefs.length === 0 ? (
            <p className="text-[13px] opacity-65">{ins.fixedRefsEmpty}</p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-inspect-fixed-refs>
              {viewedRefs.map((ref) => {
                const mediaUrl = `/api/admin/reference-assets/${encodeURIComponent(ref.assetId)}/media`;
                return (
                  <div
                    key={`${ref.position}-${ref.assetId}`}
                    data-inspect-ref={ref.assetId}
                    className="flex flex-col gap-2.5 rounded-[12px] border border-hairline bg-[var(--admin-wash)] p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="admin-pill" data-tone="action">
                        #{ref.position} · {ref.kind} · {ref.role}
                      </span>
                      <span className="font-mono text-[11px] opacity-70">{ref.mode}</span>
                    </div>
                    <p className="text-[13px] font-semibold break-words">{ref.label}</p>
                    <p className="font-mono text-[11px] opacity-65 break-all">
                      {ref.assetId} · {ref.mime}
                      {ref.durationSeconds !== null ? ` · ${ref.durationSeconds}s` : ''}
                    </p>
                    {ref.usageNote ? (
                      <p className="text-[12px] opacity-80">{ref.usageNote}</p>
                    ) : null}
                    <div className="mt-auto overflow-hidden rounded-[8px] border border-hairline bg-black p-1">
                      {ref.kind === 'image' ? (
                        <a href={mediaUrl} target="_blank" rel="noreferrer">
                          <img src={mediaUrl} alt={ref.label} className="max-h-52 w-full object-contain" />
                        </a>
                      ) : ref.kind === 'video' ? (
                        <video src={mediaUrl} controls playsInline preload="metadata" className="max-h-52 w-full" />
                      ) : (
                        <div className="bg-white p-2">
                          <audio src={mediaUrl} controls preload="metadata" className="w-full" />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>

        <Panel title={ins.mediaHeading}>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-inspect-media>
            {media.poster ? (
              <div className="rounded-[12px] border border-hairline bg-[var(--admin-wash)] p-3">
                <p className="mb-2 text-[12px] font-medium opacity-75">Poster</p>
                <a
                  href={adminMediaPath(promptAdminRef(row.id, 'poster'))}
                  target="_blank"
                  rel="noreferrer"
                  className="block overflow-hidden rounded-[8px] bg-black"
                >
                  <img
                    src={adminMediaPath(promptAdminRef(row.id, 'poster'))}
                    alt={viewedTitle}
                    className="max-h-60 w-full object-contain"
                  />
                </a>
              </div>
            ) : null}

            {media.video ? (
              <div className="rounded-[12px] border border-hairline bg-[var(--admin-wash)] p-3">
                <p className="mb-2 text-[12px] font-medium opacity-75">Example Video</p>
                <video
                  src={adminMediaPath(promptAdminRef(row.id, 'video'))}
                  poster={media.poster ? adminMediaPath(promptAdminRef(row.id, 'poster')) : undefined}
                  controls
                  playsInline
                  preload="metadata"
                  className="max-h-60 w-full rounded-[8px] bg-black"
                />
              </div>
            ) : null}

            {media.audio ? (
              <div className="rounded-[12px] border border-hairline bg-[var(--admin-wash)] p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[12px] font-medium opacity-75">Legacy Audio</p>
                  <StatusPill tone="warn">{ins.legacyAudioWarning}</StatusPill>
                </div>
                <audio
                  src={adminMediaPath(promptAdminRef(row.id, 'audio'))}
                  controls
                  preload="metadata"
                  className="w-full"
                />
              </div>
            ) : null}

            {(media.gallery ?? []).map((frame, index) => (
              <div key={`${index}-${frame.published_key ?? frame.staging_key ?? index}`} className="rounded-[12px] border border-hairline bg-[var(--admin-wash)] p-3">
                <p className="mb-2 text-[12px] font-medium opacity-75">
                  Gallery #{index + 1} ({frame.w}×{frame.h})
                </p>
                {row.status === 'published' && frame.published_key ? (
                  <a
                    href={`/api/prompts/media/${promptGalleryRef(row.id, index + 1)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="block overflow-hidden rounded-[8px] bg-black"
                  >
                    <img
                      src={`/api/prompts/media/${promptGalleryRef(row.id, index + 1)}`}
                      alt={`${viewedTitle} #${index + 1}`}
                      className="max-h-52 w-full object-contain"
                    />
                  </a>
                ) : (
                  <p className="font-mono text-[11px] opacity-65 break-all">
                    {frame.published_key ?? frame.staging_key ?? 'staged'}
                  </p>
                )}
              </div>
            ))}
          </div>

          <div className="mt-5 border-t border-hairline pt-4">
            <h3 className="text-[13px] font-semibold">{ins.postProcessHeading}</h3>
            {!viewedPostProcess?.enabled ? (
              <p className="mt-1.5 text-[13px] opacity-65">{ins.postProcessEmpty}</p>
            ) : (
              <div className="mt-2 grid gap-4 sm:grid-cols-2">
                <pre className="overflow-auto rounded-[8px] border border-hairline bg-[var(--admin-wash)] p-3 font-mono text-[11.5px]">
                  {JSON.stringify(viewedPostProcess, null, 2)}
                </pre>
                <div className="flex flex-col gap-3">
                  {viewedPostProcess.logo?.assetId ? (
                    <div className="rounded-[8px] border border-hairline bg-black p-2">
                      <img
                        src={`/api/admin/reference-assets/${encodeURIComponent(viewedPostProcess.logo.assetId)}/media`}
                        alt="Logo overlay"
                        className="max-h-28 w-full object-contain"
                      />
                    </div>
                  ) : null}
                  {viewedPostProcess.audio?.assetId ? (
                    <audio
                      src={`/api/admin/reference-assets/${encodeURIComponent(viewedPostProcess.audio.assetId)}/media`}
                      controls
                      preload="metadata"
                      className="w-full"
                    />
                  ) : null}
                </div>
              </div>
            )}
          </div>

          <div data-inspect-text-inputs className="mt-5 border-t border-hairline pt-4">
            <h3 className="text-[13px] font-semibold">{ins.textInputsHeading}</h3>
            {!row.textInputs || row.textInputs.length === 0 ? (
              <p className="mt-1.5 text-[13px] opacity-65">{ins.textInputsEmpty}</p>
            ) : (
              <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                {row.textInputs.map((slot) => (
                  <li
                    key={slot.key}
                    data-inspect-text-input={slot.key}
                    className="rounded-[8px] border border-hairline bg-[var(--admin-wash)] p-3 text-[12px]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[var(--admin-ink)]">
                        {slot.key}
                      </span>
                      <span className="admin-pill" data-tone={slot.required ? 'action' : 'hold'}>
                        {slot.pattern} · max {slot.maxLength}
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-[var(--admin-muted)]">
                      token: {slot.token}
                    </p>
                    <p className="mt-1 text-[12.5px] text-[var(--admin-ink)]">
                      {slot.labelKo} / {slot.labelEn}
                    </p>
                    {slot.defaultValue ? (
                      <p className="mt-0.5 text-[11px] text-[var(--admin-muted)]">
                        default: {slot.defaultValue}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Panel>

        <Panel title={ins.metadataHeading}>
          <FactList
            items={[
              { label: 'Slug', value: row.slug },
              { label: c.prompts.mediumFilter, value: a.templateMedia[viewedMedium] },
              { label: 'Cast', value: row.cast },
              { label: a.fieldTemplateEngine, value: viewedEngine ?? 'default' },
              { label: a.fieldTemplateRuntime, value: viewedRuntime ? `${viewedRuntime}s` : '—' },
              { label: a.fieldTemplateAspect, value: viewedAspect ?? 'auto' },
              { label: a.fieldPromptVisibility, value: visibilityLabel(a, row.textVisibility) },
              { label: 'Look', value: look ?? 'any' },
              { label: '720p', value: row.priceKrw > 0 ? formatKrw(row.priceKrw) : '—' },
              { label: '1080p', value: row.price1080Krw > 0 ? formatKrw(row.price1080Krw) : '—' },
              { label: c.renders.columns.created, value: formatDate(row.createdAt, locale) ?? '—' },
              { label: 'Published', value: formatDate(row.publishedAt, locale) ?? '—' },
            ]}
          />
          {(row.processMdKo || row.processMd) && (
            <div className="mt-4 border-t border-hairline pt-4">
              <h3 className="text-[13px] font-semibold">{ins.processHeading}</h3>
              <p className="mt-1.5 whitespace-pre-wrap text-[13px] opacity-80">
                {locale === 'ko' ? (row.processMdKo || row.processMd) : (row.processMd || row.processMdKo)}
              </p>
            </div>
          )}
        </Panel>

        <Panel
          title={ins.qcRunsHeading}
          action={
            <div className="flex flex-wrap items-center gap-2">
              {testable ? (
                <a href={qcTestHref} className="admin-btn">
                  {qc.testOnQcBoard}
                </a>
              ) : null}
              <a href={`${ADMIN_PROMPTS_QC_PATH}?q=${encodeURIComponent(row.slug)}`} className="admin-btn">
                {ins.backToQc}
              </a>
            </div>
          }
        >
          {shownRuns.length === 0 ? (
            <p className="text-[13px] opacity-65">{ins.qcRunsEmpty}</p>
          ) : (
            <div className="divide-y divide-hairline overflow-hidden rounded-[12px] border border-hairline bg-white">
              {shownRuns.map((run) => (
                <QcRunCard
                  key={run.renderId}
                  run={run}
                  templateTitle={viewedTitle}
                  templateStatus={row.status}
                  currentVersion={currentVersion}
                  templateVideoUrl={preview.videoUrl}
                  templatePosterUrl={preview.posterUrl}
                  templateGalleryUrls={galleryUrls}
                  locale={locale}
                  dict={dict}
                />
              ))}
            </div>
          )}
        </Panel>
      </div>
    </AdminShell>
  );
}
