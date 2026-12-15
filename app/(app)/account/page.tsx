import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { getLocaleFromHeaders } from '@/lib/i18n/server';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { templateLookOpen } from '@/lib/flags';
import type { TemplateLook } from '@/lib/template-look/look';
import { loadViewerLook, templateLookSchemaReady } from '@/lib/template-look/repo';
import { LookSetting } from '@/components/template-look/look-setting';
import { AppHeader } from '@/components/app/app-header';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { selfieLibrary, selfieLimit, type SelfieLibrary } from '@/lib/identity/selfie-service';
import { petLibrary, petLimit, petSchemaReady, type PetLibrary } from '@/lib/identity/pet-service';
import { IDENTITY_SELFIE_PATH } from '@/lib/identity/links';
import { SelfieLibraryPanel } from '@/components/identity/selfie-grid';
import { PetLibraryPanel } from '@/components/identity/pet-library-panel';
import { TextSwap } from '@/components/ui/text-swap';
import { DeletionRequestStatus } from '@/components/account/deletion';
import {
  ObsidianAccountShell,
  type AccountOwnerPostItem,
  type AccountStudioCreationItem,
} from '@/components/account/obsidian-account-shell';
import { ObsidianCoverBanner } from '@/components/makers/obsidian-cover-banner';
import { deletionGraceDays, deletionReady, openDeletionRequest, type DeletionRequest } from '@/lib/account/deletion';
import { interpolate } from '@/lib/i18n/format';
import { ACCOUNT_DELETE_PATH } from '@/lib/account/links';
import {
  loadPreferences,
  PREFERENCES_OFF,
  type NotificationPreferences,
} from '@/lib/notify/preferences';
import { campaignsHref, MY_CAMPAIGNS_PATH } from '@/lib/campaigns/links';
import { promptLabels } from '@/components/prompts/labels';
import { cachedPromptCardsBySlugs } from '@/lib/prompts/cached-by-slugs';
import { getPromptCatalog } from '@/lib/prompts/public-catalog';
import type { PromptCard } from '@/lib/prompts/catalog';
import { templatesHref } from '@/lib/prompts/links';
import { listMyRenders, type RenderView } from '@/lib/renders/service';
import { RENDERS_PATH } from '@/lib/renders/share';
import { RenderList } from '@/components/renders/render-list';
import { CreatorProfileCard } from '@/components/app/creator-profile';
import { loadCreatorProfile, type CreatorProfile } from '@/lib/creators/profile';
import { loadMakerSettings, type MakerSettings } from '@/lib/makers/profile';
import { makerHref, makerStudioMediaSrc } from '@/lib/makers/links';
import { listMakerWorks, type MakerWork } from '@/lib/makers/works';
import { makerBlogOpen } from '@/lib/posts/flag';
import { listMakerPostsForWorkspace, loadMakerPost } from '@/lib/posts/service';
import type { PublicPostBlock, PublicPostMedia } from '@/lib/posts/public';
import { estimateReadingMinutes, type PostBlock } from '@/lib/posts/schema';
import { createFreestyleMediaStore } from '@/lib/freestyle/media';
import { freestyleModelLabel } from '@/lib/freestyle/models';
import { freestyleTablesReady } from '@/lib/freestyle/runner';
import { saveNotificationPreferences } from './actions';
import { cancelDeletion } from './delete/actions';
import { CREATOR_WORKSPACE_PATH, creatorProgramOpen } from '@/lib/creator-platform/links';
import { SubscriptionStatus } from '@/components/billing/subscription-status';
import { subscriptionQaAllowed } from '@/lib/creator-subscriptions/access';
import { billingConfigFromEnv } from '@/lib/creator-subscriptions/gateway';
import { resolveLedgerEnvironment } from '@/lib/mobile/iap/apple-subscriptions';
import { requestStorePlatform } from '@/lib/mobile/store-platform-server';
import { getSubscriptionSummary } from '@/lib/creator-subscriptions/service';
import type { SubscriptionSummary } from '@/lib/creator-subscriptions/types';
import { NotifyChoice } from '@/components/notify/notify-choice';
import { influencersOpen, isInfluencer } from '@/lib/influencers/rules';
import { listSocialAccounts, type SocialAccountView } from '@/lib/influencers/service';
import { SocialAccountCard } from '@/components/identity/social-teaser';

/**
 * `/account` — Obsidian v2.4 private creator profile, blog manager, Twing Studio creations & settings.
 * Force-dynamic + private (`app/(app)/`). Preserves all existing markers & forms cleanly.
 */
export const dynamic = 'force-dynamic';

function Row({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[20px] border border-[#27272A] bg-[#101013] p-5 sm:p-6">
      <dt className="text-xs font-medium text-[#A1A1AA]">{term}</dt>
      <dd className="mt-2 text-body text-[#EFEFF1]">{children}</dd>
    </div>
  );
}

function Toggle({
  name,
  checked,
  label,
  hint,
}: {
  name: string;
  checked: boolean;
  label: string;
  hint: string;
}) {
  return (
    <label htmlFor={name} className="mt-4 flex items-start gap-3">
      <input
        id={name}
        type="checkbox"
        name={name}
        defaultChecked={checked}
        className="mt-1 h-4 w-4 shrink-0"
        style={{ accentColor: '#FF58AE' }}
      />
      <span>
        <span className="block text-body text-[#EFEFF1]">{label}</span>
        <span className="block text-[0.875rem] text-[#A1A1AA]">{hint}</span>
      </span>
    </label>
  );
}

function ownerBlockToInlinePublicBlock(block: PostBlock): PublicPostBlock {
  if (block.type === 'prompt') {
    return {
      type: 'prompt',
      title: block.title,
      kind: block.kind,
      public: true,
      ...(block.meta ? { meta: block.meta } : {}),
      prompt: block.prompt,
      ...(block.note ? { note: block.note } : {}),
    };
  }
  return block;
}

export default async function AccountPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const locale = await getLocaleFromHeaders();
  const dict = getDictionary(locale);
  const copy = dict.account;
  const labels = promptLabels(dict);
  const params = (await searchParams) ?? {};

  let viewer = null as Awaited<ReturnType<typeof getViewer>> | null;
  const storePlatform = await requestStorePlatform();
  let preferences: NotificationPreferences = PREFERENCES_OFF;
  let renders: RenderView[] = [];
  let profile: CreatorProfile | null = null;
  let subscription: SubscriptionSummary | null = null;
  let subscriptionLoaded = false;
  let selfies: SelfieLibrary | null = null;
  let pets: PetLibrary | null = null;
  let deletionRequest: DeletionRequest | null = null;
  const socialOpen = influencersOpen();
  let social: { influencer: boolean; items: SocialAccountView[] } | null = null;
  const lookOpen = templateLookOpen();
  let lookSetting: { value: TemplateLook | null } | null = null;
  let makerSettings: MakerSettings | null = null;
  let ownerPosts: AccountOwnerPostItem[] = [];
  let ownerTemplates: PromptCard[] = [];
  let studioCreations: AccountStudioCreationItem[] = [];
  let totalRendersCount = 0;
  let totalStudioCount = 0;
  const blogEnabled = makerBlogOpen();

  try {
    viewer = await getViewer();
    if (viewer.userId !== null) {
      const sql = await getSqlRunner();
      if (sql !== null) {
        const userId = viewer.userId;
        const subEnv = await resolveLedgerEnvironment(
          viewer,
          sql,
          billingConfigFromEnv()?.kind === 'test' && subscriptionQaAllowed(viewer) ? 'test' : 'live',
        );
        const [prefs, works, creator, monthly, face, petVault, deletion, maker] = await Promise.allSettled([
          loadPreferences(sql, userId),
          listMyRenders(sql, userId, 3),
          loadCreatorProfile(sql, userId),
          getSubscriptionSummary(sql, userId, { environment: subEnv }),
          selfieLibrary(sql, userId, selfieLimit()),
          petSchemaReady(sql).then((ready) => (ready ? petLibrary(sql, userId, petLimit()) : null)),
          deletionReady(sql).then((ready) => (ready ? openDeletionRequest(sql, userId) : null)),
          loadMakerSettings(sql, userId),
        ]);
        if (prefs.status === 'fulfilled') preferences = prefs.value ?? PREFERENCES_OFF;
        if (works.status === 'fulfilled') renders = works.value;
        if (creator.status === 'fulfilled') profile = creator.value;
        if (monthly.status === 'fulfilled') {
          subscription = monthly.value;
          subscriptionLoaded = true;
        }
        if (face.status === 'fulfilled') selfies = face.value;
        if (petVault.status === 'fulfilled') pets = petVault.value;
        if (deletion.status === 'fulfilled') deletionRequest = deletion.value;
        if (maker.status === 'fulfilled') makerSettings = maker.value;
        if (lookOpen && (await templateLookSchemaReady(sql))) {
          lookSetting = { value: await loadViewerLook(sql, userId) };
        }
        if (socialOpen) {
          social = await Promise.all([listSocialAccounts(sql, userId), isInfluencer(sql, userId)])
            .then(([items, influencer]) => ({ influencer, items }))
            .catch(() => ({ influencer: false, items: [] }));
        }

        // Load catalog once for owner templates (even when publicProfile is off) & inline blog embeds
        const [catalog, ownedPublishedRes, renderCountRes] = await Promise.all([
          getPromptCatalog().catch(() => null),
          sql
            .query<{ slug: string }>(
              "select slug from prompt_items where author_id = $1 and status = 'published'",
              [userId],
            )
            .catch(() => ({ rows: [] as Array<{ slug: string }> })),
          sql
            .query<{ total: number }>(
              'select count(*)::int as total from render_jobs where user_id = $1',
              [userId],
            )
            .catch(() => ({ rows: [] as Array<{ total: number }> })),
        ]);
        totalRendersCount = renderCountRes.rows[0]?.total ?? renders.length;
        const cardsBySlug = new Map<string, PromptCard>();
        if (catalog) {
          for (const card of [...catalog.video, ...catalog.image]) {
            cardsBySlug.set(card.slug, card);
          }
          const ownedSlugs = new Set(ownedPublishedRes.rows.map((r) => r.slug));
          ownerTemplates = [...cardsBySlug.values()].filter(
            (c) =>
              ownedSlugs.has(c.slug) ||
              (makerSettings?.handle && c.makerProfile && c.authorHandle === makerSettings.handle),
          );
        }

        // Load owner blog posts + preloaded top-12 bodies so drafts & published posts expand inline
        if (blogEnabled) {
          const [postSummaries, makerWorksList] = await Promise.all([
            listMakerPostsForWorkspace(sql, userId).catch(() => []),
            listMakerWorks(sql, userId).catch((): MakerWork[] => []),
          ]);
          const mediaById: Record<string, PublicPostMedia> = {};
          for (const w of makerWorksList) {
            mediaById[w.id] = {
              id: w.id,
              kind: w.kind,
              src: makerStudioMediaSrc(w.id),
              width: w.width,
              height: w.height,
            };
          }
          const loadedFull = await Promise.all(
            postSummaries.slice(0, 12).map((p) => loadMakerPost(sql, userId, p.id).catch(() => null)),
          );
          const fullById = new Map(
            loadedFull
              .filter((p): p is NonNullable<typeof p> => Boolean(p))
              .map((p) => [p.id, p]),
          );
          const missingSlugs = new Set<string>();
          for (const full of fullById.values()) {
            for (const block of full.blocks) {
              if (block.type === 'template' && !cardsBySlug.has(block.slug)) {
                missingSlugs.add(block.slug);
              }
            }
          }
          if (missingSlugs.size > 0) {
            const extraCards = await cachedPromptCardsBySlugs([...missingSlugs]).catch(() => []);
            for (const extraCard of extraCards) {
              if (!cardsBySlug.has(extraCard.slug)) {
                cardsBySlug.set(extraCard.slug, extraCard);
              }
            }
          }
          ownerPosts = postSummaries.map((p) => {
            const full = fullById.get(p.id) ?? null;
            const inlineBlocks = full ? full.blocks.map(ownerBlockToInlinePublicBlock) : [];
            const templatesBySlug: Record<string, PromptCard> = {};
            const worksSubset: Record<string, PublicPostMedia> = {};
            if (p.coverWorkId && mediaById[p.coverWorkId]) {
              worksSubset[p.coverWorkId] = mediaById[p.coverWorkId]!;
            }
            for (const b of inlineBlocks) {
              if (b.type === 'template') {
                const c = cardsBySlug.get(b.slug);
                if (c) templatesBySlug[b.slug] = c;
              } else if (b.type === 'media' && mediaById[b.workId]) {
                worksSubset[b.workId] = mediaById[b.workId]!;
              }
            }
            return {
              id: p.id,
              status: p.status,
              summaryCard: {
                slug: p.slug,
                title: p.title,
                summary: p.summary,
                publishedAt: p.publishedAt,
                updatedAt: p.updatedAt,
                readingMinutes: estimateReadingMinutes(p.title, p.summary, inlineBlocks),
                cover: p.coverWorkId ? (mediaById[p.coverWorkId] ?? null) : null,
              },
              fullPost: full
                ? { blocks: inlineBlocks, works: worksSubset, templatesBySlug }
                : null,
            };
          });
        }

        // Load recent user-owned Twing Studio creations & total count cleanly
        if (await freestyleTablesReady(sql)) {
          const mediaStore = createFreestyleMediaStore();
          const [{ rows }, studioCountRes] = await Promise.all([
            sql.query<{
              id: string;
              session_id: string;
              medium: 'image' | 'video';
              model_id: string;
              user_prompt: string;
              output_storage_key: string | null;
              created_at: unknown;
            }>(
              `select id, session_id, medium, model_id, user_prompt, output_storage_key, created_at
                 from freestyle_runs
                where user_id = $1 and status = 'succeeded'
                order by created_at desc
                limit 8`,
              [userId],
            ),
            sql.query<{ total: number }>(
              "select count(*)::int as total from freestyle_runs where user_id = $1 and status = 'succeeded'",
              [userId],
            ),
          ]);
          totalStudioCount = studioCountRes.rows[0]?.total ?? rows.length;
          studioCreations = rows.map((row) => ({
            id: row.id,
            sessionId: row.session_id,
            medium: row.medium,
            modelLabel: freestyleModelLabel(row.model_id),
            prompt: row.user_prompt,
            outputUrl: row.output_storage_key ? mediaStore.url(row.output_storage_key) : null,
            createdAt:
              row.created_at instanceof Date
                ? row.created_at.toISOString()
                : String(row.created_at ?? ''),
          }));
        }
      }
    }
  } catch {
    // Placeholder env (§11) — render the shell honestly rather than a 500.
  }

  const displayName = makerSettings?.displayName ?? profile?.displayName ?? dict.creatorProfile.fallbackName;
  const coverSrc = makerSettings?.coverVersion
    ? `/api/makers/media/cover-me?v=${encodeURIComponent(makerSettings.coverVersion)}`
    : null;
  const avatarSrc = makerSettings?.avatarVersion
    ? `/api/makers/media/avatar-me?v=${encodeURIComponent(makerSettings.avatarVersion)}`
    : null;

  const selfieSection = viewer?.userId ? (
    <div className="space-y-4">
      <section
        data-selfie-account
        data-selfie-present={selfies?.items.length ? 'true' : 'false'}
        aria-labelledby="account-selfie-title"
        className="rounded-[20px] border border-[#27272A] bg-[#101013] p-5 sm:p-6"
      >
        <h2 id="account-selfie-title" className="text-base font-semibold text-[#EFEFF1]">
          {dict.selfie.panelTitle}
        </h2>
        <div className="mt-4">
          <SelfieLibraryPanel
            copy={dict.selfie}
            locale={locale}
            variant="account"
            initial={selfies ?? { limit: selfieLimit(), defaultId: null, items: [] }}
            manageHref={IDENTITY_SELFIE_PATH}
            signinHref={`/auth/signin?next=${encodeURIComponent('/account')}&locale=${locale}`}
            theme="dark"
          />
        </div>
      </section>
      <section
        data-pet-account
        data-pet-present={pets?.items.length ? 'true' : 'false'}
        aria-labelledby="account-pet-title"
        className="rounded-[20px] border border-[#27272A] bg-[#101013] p-5 sm:p-6"
      >
        <h2 id="account-pet-title" className="text-base font-semibold text-[#EFEFF1]">
          {dict.cast.photo.petVaultTitle}
        </h2>
        <div className="mt-4">
          <PetLibraryPanel
            locale={locale}
            initial={pets ?? { limit: petLimit(), defaultId: null, items: [] }}
            theme="dark"
          />
        </div>
      </section>
    </div>
  ) : null;

  const campaignHub = viewer?.userId ? (
    <section
      data-creator-campaign-hub
      aria-labelledby="account-campaign-hub-title"
      className="rounded-[20px] border border-[#27272A] bg-[#101013] p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="account-campaign-hub-title" className="text-base font-semibold text-[#EFEFF1]">
          {dict.campaigns.myCampaigns}
        </h2>
        <span className="text-xs font-medium text-[#A1A1AA]">{dict.nav.campaigns}</span>
      </div>
      <p className="mt-2 text-sm leading-relaxed text-[#A1A1AA]">
        {dict.creatorJourney.campaignBody}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <a
          href={MY_CAMPAIGNS_PATH}
          data-my-campaigns
          className="inline-flex min-h-11 items-center rounded-full bg-[#EFEFF1] px-5 py-2.5 text-sm font-semibold text-[#08080A] transition-colors hover:bg-[#D4D4D8]"
        >
          {dict.campaigns.myCampaigns} →
        </a>
        <a
          href="/campaigns/open"
          className="inline-flex min-h-11 items-center rounded-full border border-[#27272A] bg-[#18181C] px-5 py-2.5 text-sm font-medium text-[#EFEFF1] transition-colors hover:border-[#3F3F46]"
        >
          {dict.campaigns.railRecruiting}
        </a>
        <a
          href={campaignsHref(locale)}
          className="inline-flex min-h-11 items-center px-2 text-sm text-[#A1A1AA] underline underline-offset-4 hover:text-[#EFEFF1]"
        >
          {dict.creatorJourney.campaignCta} ↗
        </a>
        {creatorProgramOpen() && (
          <a
            href={CREATOR_WORKSPACE_PATH}
            data-creator-workspace-link
            className="inline-flex min-h-11 items-center rounded-full border border-[#27272A] bg-[#18181C] px-5 py-2.5 text-sm font-medium text-[#EFEFF1] transition-colors hover:border-[#3F3F46]"
          >
            {dict.creatorProgram.workspaceTitle} →
          </a>
        )}
      </div>
    </section>
  ) : null;

  const notificationsPanel = (
    <div className="rounded-[20px] border border-[#27272A] bg-[#101013] p-5 sm:p-6">
      <p className="text-xs font-medium text-[#A1A1AA]">{copy.notifHeading}</p>
      <p className="mt-2 text-[0.9375rem] text-[#D4D4D8]">{copy.notifLede}</p>

      {viewer?.userId ? (
        <form action={saveNotificationPreferences} className="mt-6">
          <Toggle
            name="notifNewPlaybook"
            checked={preferences.newPlaybook}
            label={copy.notifNewLabel}
            hint={copy.notifNewHint}
          />
          <Toggle
            name="notifUpdates"
            checked={preferences.updates}
            label={copy.notifUpdatesLabel}
            hint={copy.notifUpdatesHint}
          />
          <button
            type="submit"
            className="mt-6 inline-flex min-h-11 items-center justify-center rounded-full border border-[#27272A] bg-[#18181C] px-5 text-sm font-medium text-[#EFEFF1] transition-colors duration-[160ms] hover:border-[#3F3F46] hover:bg-[#27272A]"
          >
            <TextSwap>{copy.notifSave}</TextSwap>
          </button>
          {params.notif === 'saved' && (
            <p className="mt-4 text-sm font-medium text-[#FF58AE]">{copy.notifSaved}</p>
          )}
          {params.notif === 'err' && (
            <p role="alert" className="mt-4 text-sm text-[#FF58AE]">
              {dict.creatorProfile.notificationError}
            </p>
          )}
        </form>
      ) : (
        <p className="mt-4 text-[0.9375rem] text-[#A1A1AA]">{copy.notifProOnly}</p>
      )}
      {viewer?.userId && <NotifyChoice dict={dict} context="account" theme="dark" />}
    </div>
  );

  const rendersActivity = (
    <div className="rounded-[20px] border border-[#27272A] bg-[#101013] p-5 sm:p-6">
      <p className="text-xs font-medium text-[#A1A1AA]">{copy.activityHeading}</p>
      <p className="mt-2 text-[0.9375rem] text-[#D4D4D8]">{copy.activityBody}</p>
      {renders.length > 0 && (
        <div className="mt-6">
          <RenderList items={renders} locale={locale} dict={dict} theme="dark" />
        </div>
      )}
      <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3">
        <a
          href={RENDERS_PATH}
          data-my-renders
          className="inline-flex min-h-11 items-center text-sm font-semibold text-[#FF58AE] underline-offset-4 hover:underline"
        >
          <TextSwap>{dict.renders.title} →</TextSwap>
        </a>
        <a
          href={templatesHref(locale, 'video')}
          className="inline-flex min-h-11 items-center text-sm font-semibold text-[#EFEFF1] underline-offset-4 hover:text-[#FF58AE] hover:underline"
        >
          <TextSwap>{dict.templates.ctaVideo} →</TextSwap>
        </a>
      </div>
    </div>
  );

  const accountActions = (
    <div className="flex flex-col gap-8 rounded-[20px] border border-[#27272A] bg-[#101013] p-5 sm:p-6">
      <form method="post" action="/auth/signout">
        <button
          type="submit"
          className="inline-flex min-h-11 items-center rounded-full border border-[#27272A] bg-[#18181C] px-5 text-sm font-medium text-[#EFEFF1] transition-colors duration-[160ms] hover:border-[#3F3F46] hover:bg-[#27272A]"
        >
          <TextSwap>{copy.signOut}</TextSwap>
        </button>
      </form>

      <div id="account-deletion" data-account-deletion className="scroll-mt-24 border-t border-[#27272A] pt-6">
        <p className="text-xs font-medium text-[#A1A1AA]">{copy.deletionHeading}</p>
        {deletionRequest ? (
          <div className="mt-3">
            <DeletionRequestStatus
              copy={dict.accountDeletion}
              locale={locale}
              request={deletionRequest}
              cancel={cancelDeletion}
            />
          </div>
        ) : (
          <>
            <p className="mt-2 text-[0.9375rem] text-[#D4D4D8]">
              {interpolate(copy.deletionBody, { days: String(deletionGraceDays()) })}
            </p>
            <a
              href={ACCOUNT_DELETE_PATH}
              data-account-deletion-link
              className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-[#FF58AE] underline-offset-4 hover:underline"
            >
              <TextSwap>{copy.deletionCta} →</TextSwap>
            </a>
          </>
        )}
      </div>
    </div>
  );

  const communityLink =
    process.env.TWINGS_COMMUNITY === 'on' ||
    process.env.TWINGS_FORMAT_CREATORS === 'on' ||
    process.env.TWINGS_IMAGE_REWARDS === 'on' ? (
      <a
        href="/community"
        className="inline-flex min-h-12 items-center rounded-full border border-[#27272A] bg-[#101013] px-6 py-3 text-sm font-medium text-[#EFEFF1] transition-colors duration-[160ms] hover:border-[#3F3F46] hover:bg-[#18181C]"
      >
        {dict.community.title}
      </a>
    ) : null;

  return (
    <PersonalIdentity>
      <div
        data-section
        data-theme="dark"
        className="section min-h-screen"
        style={{ backgroundColor: '#08080A', color: '#EFEFF1' }}
      >
        <AppHeader locale={locale} dict={dict} rest="/account" theme="dark" signedIn />

        <main
          id="main"
          className="mx-auto w-full max-w-[calc(var(--container-audience)+2*var(--spacing-gutter))] px-[var(--spacing-gutter)] pt-8 pb-20 sm:pt-10"
          style={{ backgroundColor: '#08080A', color: '#EFEFF1' }}
        >
          <ObsidianCoverBanner
            initialSrc={coverSrc}
            canEditDirectly={Boolean(viewer?.userId && makerSettings?.handle)}
            workspaceProfileHref={`${CREATOR_WORKSPACE_PATH}#profile`}
            labels={{
              uploadCta: dict.makers.coverUploadCta,
              dropHint: dict.makers.coverDropHint,
              uploading: dict.makers.coverUploading,
              updated: dict.makers.coverUpdated,
              notMakerError: dict.makers.coverNotMakerError,
              workspaceLink: dict.makers.coverWorkspaceLink,
              uploadError: dict.makers.coverUploadError,
            }}
          />

          <ObsidianAccountShell
            locale={locale}
            accountCopy={copy}
            blogCopy={dict.makerBlog}
            recipeCopy={dict.makerRecipe}
            makersCopy={{
              eyebrow: dict.makers.eyebrow,
              ownerEditProfile: dict.makers.ownerEditProfile,
            }}
            workspaceTitle={dict.creatorProgram.workspaceTitle}
            promptLabels={labels}
            signedIn={Boolean(viewer?.userId)}
            displayName={displayName}
            handle={makerSettings?.handle ?? null}
            headline={makerSettings?.headline ?? null}
            email={viewer?.email ?? null}
            avatarSrc={avatarSrc}
            isMakerActive={Boolean(makerSettings)}
            makerBlogEnabled={blogEnabled}
            selfieCount={selfies?.items.length ?? 0}
            renderCount={renders.length}
            studioTotalCount={totalStudioCount}
            renderTotalCount={totalRendersCount}
            ownerPosts={ownerPosts}
            ownerTemplates={ownerTemplates}
            studioCreations={studioCreations}
            studioHref={`/${locale}/direct`}
            publicProfileHref={
              makerSettings?.handle && makerSettings.publicProfile
                ? makerHref(locale, makerSettings.handle)
                : null
            }
            workspaceHref={`${CREATOR_WORKSPACE_PATH}#profile`}
            profileCard={
              viewer?.userId ? (
                <CreatorProfileCard
                  profile={profile}
                  email={viewer.email}
                  dict={dict}
                  locale={locale}
                  feedback={params.profile}
                  theme="dark"
                />
              ) : null
            }
            selfieSection={selfieSection}
            socialCard={
              viewer?.userId && socialOpen ? (
                <SocialAccountCard
                  copy={dict.social}
                  influencer={social?.influencer ?? false}
                  items={social?.items ?? []}
                  theme="dark"
                />
              ) : null
            }
            campaignHub={campaignHub}
            subscriptionCard={
              viewer?.userId ? (
                <SubscriptionStatus
                  initial={subscription}
                  copy={dict.creatorSubscription}
                  locale={locale}
                  unavailable={!subscriptionLoaded}
                  storePlatform={storePlatform}
                  theme="dark"
                />
              ) : null
            }
            lookSetting={
              viewer?.userId && lookSetting ? (
                <dl>
                  <Row term={dict.templateLook.settingsLabel}>
                    <LookSetting initial={lookSetting.value} copy={dict.templateLook} theme="dark" />
                  </Row>
                </dl>
              ) : null
            }
            notificationsPanel={notificationsPanel}
            rendersActivity={rendersActivity}
            accountActions={accountActions}
            communityLink={communityLink}
          />
        </main>
      </div>
    </PersonalIdentity>
  );
}
