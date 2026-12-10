import { notFound } from 'next/navigation';
import { isStaffViewer } from '@/lib/auth/identity';
import { getViewer } from '@/lib/auth/viewer';
import { signInHref } from '@/lib/billing/links';
import { getSqlRunner } from '@/lib/db/connect';
import { coupleTemplatesOpen, personalEditSheetOpen, petTemplatesOpen, templateLookOpen } from '@/lib/flags';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { getLocaleFromHeaders } from '@/lib/i18n/server';
import { identityVerifyHref } from '@/lib/identity/links';
import { aspectsForMedium, defaultAspect, estimateImageUsd, isImageEngine, isVideoEngine, resolveEngine } from '@/lib/images/engines';
import { videoModelForEngine, videoResolutions } from '@/lib/video/models';
import { defaultTimelineKeyframes, loadPromptKeyframesBySlug, splitKeyframes } from '@/lib/prompts/keyframes';
import { toPromptCard } from '@/lib/prompts/catalog';
import { adminPromptPath, templatesHref } from '@/lib/prompts/links';
import { loadPromptBySlug } from '@/lib/prompts/repo';
import { USE_CASES } from '@/lib/prompts/schemas';
import { loadTemplateRecipe } from '@/lib/recipes/repo';
import { recipeSubscriptionResolutions } from '@/lib/recipes/resolution';
import { makeInputsFrom } from '@/lib/renders/cast-inputs';
import { requestSurface } from '@/lib/routing/request-surface';
import { partRows, templatePartsView } from '@/lib/template-director/parts-view';
import { formatTemplatePrice } from '@/lib/twings/products';
import { formatResolutionPrice, offeredResolutions, supportedCreatorResolutions } from '@/lib/twings/resolution';
import { templateImageSetInfo } from '@/lib/twings/selective-frames';
import { AppHeader } from '@/components/app/app-header';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { LookMismatch } from '@/components/template-look/look-mismatch';
import { PromptDetailMedia } from '@/components/prompts/detail-media';
import { promptLabels, useCaseLabel } from '@/components/prompts/labels';
import { TypographicPoster, posterRatio } from '@/components/prompts/poster';
import { TemplateGallery } from '@/components/prompts/template-gallery';
import { TwingsStudio, type StudioStyle } from '@/components/twings/studio';

/**
 * `/renders/preview/[slug]` — Staff-only preview for testing `pending` and `published` personal
 * templates on the internal Sunra test lane using consumer-identical studio controls and resolution options.
 */
export const dynamic = 'force-dynamic';

export default async function StaffTemplatePreviewPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [locale, viewer, sql, { origin }] = await Promise.all([
    getLocaleFromHeaders(),
    getViewer(),
    getSqlRunner(),
    requestSurface(),
  ]);
  if (!isStaffViewer(viewer) || sql === null) notFound();

  const row = await loadPromptBySlug(sql, slug);
  if (
    row === null ||
    row.audience === 'brand' ||
    (row.status !== 'pending' &&
      row.status !== 'published' &&
      !(viewer.isAdmin && row.status === 'archived'))
  ) {
    notFound();
  }

  const recipe = await loadTemplateRecipe(sql, row.id);
  const makeInputs = makeInputsFrom(row, recipe);
  if (makeInputs === null) notFound();

  const card = toPromptCard(
    row,
    { coupleOpen: coupleTemplatesOpen(), petOpen: petTemplatesOpen() },
    new Map(),
    new Set(),
    new Map(recipe ? [[row.id, recipe]] : []),
  );

  const dict = getDictionary(locale);
  const t = dict.templates;
  const labels = promptLabels(dict);
  const title = locale === 'ko' && card.titleKo ? card.titleKo : card.title;
  const useCaseLabels = Object.fromEntries(USE_CASES.map((value) => [value, useCaseLabel(dict, value)]));

  const offered = offeredResolutions(card);
  const availableResolutions = offered.length > 0 ? offered : supportedCreatorResolutions(card);
  const resolvedEngine = resolveEngine(card.engine, card.medium);
  const supportsDraft480p =
    card.medium === 'video' &&
    (recipe
      ? recipeSubscriptionResolutions(recipe).includes('480p')
      : videoResolutions(
          videoModelForEngine(isVideoEngine(resolvedEngine) ? resolvedEngine : null, card.runtimeSeconds ?? 5).model,
        ).includes('480p'));
  const resolutionOptions = [
    ...(supportsDraft480p
      ? [{ id: '480p', price: locale === 'ko' ? 'Draft 테스트' : 'Draft test' }]
      : []),
    ...availableResolutions.map((id) => ({
      id,
      price: offered.includes(id) ? formatResolutionPrice(card, id, locale) : '',
    })),
  ];

  const gallery = card.gallery ?? [];
  const setSize = gallery.length > 1 ? gallery.length : null;
  const mediaAspect = card.aspectDefault ?? defaultAspect(card.medium);
  const ratio = card.poster?.w && card.poster.h ? `${card.poster.w} / ${card.poster.h}` : posterRatio(card.slug);

  const storedKeyframes = card.medium === 'video' ? await loadPromptKeyframesBySlug(sql, card.slug) : null;
  const { beats: storedBeats, marks } = splitKeyframes(storedKeyframes ?? []);
  const videoKeyframes =
    card.medium === 'video'
      ? storedBeats.length
        ? storedBeats
        : defaultTimelineKeyframes(card.runtimeSeconds)
      : null;

  const declaredLocks = card.locks ?? null;
  const declaredStyling = card.styling ?? null;
  const declares = declaredLocks !== null || declaredStyling !== null;
  const partsView = declares
    ? templatePartsView({
        locks: declaredLocks,
        styling: declaredStyling,
        marks: card.medium === 'video' ? marks : [],
        copy: dict.editSheet,
        locale,
      })
    : [];
  const fixedAll = declaredLocks?.all === true;
  const fixed =
    card.medium === 'video' && declares && (partsView.length > 0 || fixedAll)
      ? { parts: partsView, all: fixedAll, copy: { ...t.fixed, lockedAll: dict.editSheet.lockedAll } }
      : null;

  const e = dict.editSheet;
  const makeParts =
    declares && (partsView.length > 0 || fixedAll)
      ? {
          rows: partRows(partsView),
          all: fixedAll,
          copy: {
            heading: t.fixed.heading,
            lockedAll: e.lockedAll,
            locked: t.fixed.locked,
            styled: t.fixed.styled,
            photo: t.fixed.photo,
            choiceLabel: e.styleChoiceLabel,
            template: e.styleTemplate,
            mine: e.styleMine,
            templateNote: card.medium === 'image' ? e.styleTemplateNoteImage : e.styleTemplateNote,
            mineHair: e.styleMineHair,
            mineMakeup: e.styleMineMakeup,
            overridden: e.styleOverridden,
            outfitPhoto: e.styleOutfitPhoto,
            outfitPhotoCta: e.styleOutfitPhotoCta,
            outfitAttached: e.styleOutfitAttached,
            tooLong: e.tooLong,
          },
        }
      : null;

  const templateLook = templateLookOpen() ? card.look ?? null : null;
  const petOnly = makeInputs.pet && !makeInputs.selfie;

  const style: StudioStyle = {
    castInputs: { selfie: makeInputs.selfie, pet: makeInputs.pet, partner: makeInputs.partner },
    id: card.slug,
    title,
    price: offered.length > 0 || card.priceCents > 0 ? formatTemplatePrice(card, locale) : '',
    runtime: card.runtimeSeconds ? String(card.runtimeSeconds) : '',
    blurb: card.useCase.map((value) => useCaseLabels[value] ?? value).join(' · '),
    posterSrc: card.poster?.src ?? null,
    videoSrc: card.video?.src ?? null,
    moreHref: templatesHref(locale, card.medium),
    aspects: aspectsForMedium(card.medium).map((id) => ({
      id,
      label: t.aspects[id as keyof typeof t.aspects] ?? id,
    })),
    defaultAspect: card.aspectDefault ?? defaultAspect(card.medium),
    resolutions: resolutionOptions,
    ...(card.textInputs?.length ? { textInputs: card.textInputs } : {}),
    imageSetSpec:
      card.medium === 'image' && setSize
        ? {
            totalFrames: setSize,
            perFrameProviderUsd: isImageEngine(resolvedEngine) ? estimateImageUsd(resolvedEngine, 1) : 0.09,
            royaltyKrw: templateImageSetInfo(card, null).royaltyKrw,
            frameThumbnails: gallery.map((f) => f.src),
          }
        : null,
  };

  const previewPath = `/renders/preview/${slug}`;
  const stageFrames = card.medium === 'image' ? (setSize ? gallery : card.poster ? [card.poster] : null) : null;
  const stageStart =
    setSize && card.poster ? Math.max(0, gallery.findIndex((frame) => frame.src === card.poster!.src)) : 0;
  const backToAdminHref =
    origin && /^https:\/\/(?:www\.)?twings\.app$/i.test(origin)
      ? `https://admin.twings.app${adminPromptPath(row.id)}`
      : adminPromptPath(row.id);

  return (
    <PersonalIdentity>
      <div data-staff-preview={card.slug} data-status={row.status} data-section data-theme="light" className="section min-h-screen">
        <AppHeader locale={locale} dict={dict} rest={previewPath} />
        <main id="main" className="mx-auto w-full max-w-[calc(var(--container-audience)+2*var(--spacing-gutter))] px-[var(--spacing-gutter)] pt-8 pb-24">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
            <div className="flex flex-wrap items-center gap-2.5 text-sm">
              <span className="inline-flex items-center rounded-full bg-[#F4F4F5] px-3 py-1 font-medium text-[#09090B]">
                {dict.renders.studio.previewHeading}
              </span>
              {row.status === 'pending' && (
                <span className="text-xs text-[#52525B]">{dict.renders.studio.previewPendingNotice}</span>
              )}
            </div>
            {viewer.isAdmin && (
              <a href={backToAdminHref} className="inline-flex min-h-10 items-center text-sm text-[#52525B] underline-offset-4 hover:text-[#09090B] hover:underline">
                ← {dict.renders.studio.previewBackToAdmin}
              </a>
            )}
          </div>

          <div className="grid gap-7 lg:grid-cols-[minmax(0,1fr)_minmax(22rem,25rem)] lg:items-start lg:gap-12 xl:grid-cols-[minmax(0,1fr)_26rem] xl:gap-16">
            <div className="min-w-0">
              {stageFrames ? (
                <TemplateGallery
                  frames={stageFrames}
                  initialIndex={stageStart}
                  setSize={setSize}
                  title={title}
                  aspect={mediaAspect}
                  makeHref="#make"
                  selfieTile={!petOnly}
                  labels={{
                    ...t.gallery,
                    lead: petOnly ? dict.cast.pet.transform : setSize ? t.gallery.transformSet : t.gallery.transformImage,
                    position: dict.renders.frames.position,
                    selfie: dict.creatorJourney.evidenceSelfie,
                  }}
                />
              ) : (
                <PromptDetailMedia
                  poster={card.poster}
                  video={card.video}
                  alt={labels.resultLabel}
                  ratio={ratio}
                  aspect={mediaAspect}
                  keyframes={videoKeyframes}
                  {...(fixed ? { fixed } : {})}
                  locale={locale}
                  controls={{
                    play: dict.campaigns.landing.reelPlay,
                    pause: dict.campaigns.landing.reelPause,
                    unmute: dict.campaigns.landing.reelUnmute,
                    mute: dict.campaigns.landing.reelMute,
                  }}
                  fallback={<TypographicPoster title={card.title} slug={card.slug} kicker={dict.nav[card.medium]} ratio={ratio} />}
                />
              )}
            </div>

            <section id="make" className="min-w-0">
              <p className="text-[13px] font-medium text-[#71717A]">{dict.nav[card.medium]}</p>
              <h1 className="mt-2 font-display text-[clamp(1.6rem,2.6vw,2.2rem)] leading-[1.16] font-bold tracking-[-0.028em] text-balance break-keep">
                {title}
              </h1>
              <TwingsStudio
                styles={[style]}
                initialStyleId={style.id}
                shopOpenHint={true}
                stickyBar={false}
                live={{
                  endpoint: '/api/renders',
                  accessEndpoint: '/api/renders/access',
                  interestEndpoint: '/api/notify/interest',
                  template: card.slug,
                  locale,
                  signinHref: signInHref(previewPath, locale),
                  identityHref: identityVerifyHref(previewPath),
                  selfie: dict.selfie,
                  cast: dict.cast.photo,
                  subscription: { copy: dict.creatorSubscription, editorCopy: dict.premiumEditor },
                  ...(personalEditSheetOpen() ? { editSheet: dict.editSheet } : {}),
                  ...(card.locks ? { locks: card.locks, lockCopy: dict.editSheet } : {}),
                  ...(card.styling ? { styling: card.styling, lockCopy: dict.editSheet } : {}),
                  ...(card.editsClosed ? { editsClosed: t.editsClosed } : {}),
                  ...(card.editRoom ? { editRoom: card.editRoom } : {}),
                  ...(makeParts ? { parts: makeParts } : {}),
                  ...(templateLook ? { templateLook: { look: templateLook, note: dict.templateLook.mismatch } } : {}),
                  labels: {
                    badge: dict.renders.studio.badge,
                    operatorBadge: dict.renders.studio.operatorBadge,
                    freeCta: dict.renders.studio.freeCta,
                    submitting: dict.renders.studio.submitting,
                    identityNotice: dict.renders.studio.identityNotice,
                    identityPending: dict.renders.studio.identityPending,
                    identityCta: dict.renders.studio.identityCta,
                    errors: dict.renders.studio.errors,
                  },
                }}
                labels={{
                  stepPhoto: dict.studio.stepPhoto,
                  stepStyle: dict.studio.stepStyle,
                  stepPay: dict.studio.stepPay,
                  stepResult: dict.studio.stepResult,
                  dropZone: dict.studio.dropZone,
                  dropHint: dict.studio.dropHint,
                  changePhoto: dict.studio.changePhoto,
                  chooseStyle: dict.studio.chooseStyle,
                  payCta: dict.studio.payCta,
                  payNote: dict.studio.payNote,
                  closedTitle: dict.studio.closedTitle,
                  closedBody: dict.studio.closedBody,
                  closedCta: dict.studio.closedCta,
                  closedDone: dict.studio.closedDone,
                  signedOutCta: t.makeCta,
                  pending: dict.studio.pending,
                  makeCta: t.makeCta,
                  makeCtaClosed: t.makeCtaClosed,
                  otherAspect: dict.studio.otherAspect,
                  runtimeLabel: dict.studio.runtimeLabel,
                  needPhoto: dict.studio.needPhoto,
                  noStyles: dict.studio.noStyles,
                  moreTemplates: dict.studio.moreTemplates,
                  aspectLabel: dict.studio.aspectLabel,
                  resolutionLabel: dict.studio.resolutionLabel,
                  resolutionDefault: dict.studio.resolutionDefault,
                  resolutionNote: dict.studio.resolutionNote,
                  textInputs: {
                    latinHint: dict.studio.textInputLatinHint,
                    shortHint: dict.studio.textInputShortHint,
                    needRequired: dict.studio.textInputNeedRequired,
                    invalidLatin: dict.studio.textInputInvalidLatin,
                    tooLong: dict.studio.textInputTooLong,
                    unsafe: dict.studio.textInputUnsafe,
                  },
                }}
              />
              {templateLook && <LookMismatch template={templateLook} note={dict.templateLook.mismatch} className="mt-3" />}
            </section>
          </div>
        </main>
      </div>
    </PersonalIdentity>
  );
}
