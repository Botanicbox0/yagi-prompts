import type { Metadata } from "next";
import type { ReactElement, ReactNode } from "react";
import { brandContext } from "@/components/brand-workspace/context";
import { ActionForm } from "@/components/brand-workspace/action-form";
import { brandScope, membershipOf } from "@/components/brand-workspace/scope";
import { BrandUnavailable } from "@/components/brand-workspace/brand-unavailable";
import { scopedHref } from "@/lib/brands/workspace/selection";
import { CampaignWizard, type WizardFormat } from "@/components/brand-workspace/campaign-wizard";
import { ProjectIntakeWizard } from "@/components/brand-workspace/project-intake-wizard";
import { CampaignA2uiIntakeFlow } from "@/components/a2ui/campaign-intake-flow";
import type { A2uiCuratedFormatId } from "@/lib/a2ui/catalog";
import {
  parseAllowedIntakeTrack,
  parseIntakeCampaignMode,
  parseIntakeFormatPreset,
  parseIntakeParticipantMix,
} from "@/lib/brands/workspace/intake-brief";
import { campaignOpsOpenForViewer } from "@/lib/brands/workspace/campaign-ops";
import { CampaignOpsTrackMarker } from "@/components/brand-workspace/campaign-ops/track-context";
import { roomsOpenFor } from "@/components/brand-rooms/room/visibility";
import { brandRoomsOpen } from "@/lib/flags";
import { featureDenied, isSandboxedClientOrganization } from "@/lib/brands/features";
import { loadPromptCatalog } from "@/lib/prompts/catalog";
import { StudioPrep } from "@/components/brand-workspace/studio-prep";
import { intakeBriefEn, intakeBriefKo } from "@/messages/intake-brief";

export async function generateMetadata(): Promise<Metadata> {
  const { b, dict } = await brandContext();
  return { title: dict.campaignOpsV2?.home?.primaryCta ?? b.wizard.title };
}

export default async function NewBrandProject({
  searchParams,
}: {
  searchParams: Promise<{
    organizationId?: string | string[];
    track?: string | string[];
    start?: string | string[];
    preset?: string | string[];
    mix?: string | string[];
    mode?: string | string[];
    format?: string | string[];
    prompt?: string | string[];
    classic?: string | string[];
  }>;
}) {
  const [{ organizationId, track, start, preset, mix, mode, format, prompt, classic }, { sql, viewer, verifiedEmail, b, dict, locale }] = await Promise.all([searchParams, brandContext()]);
  if (!sql) return <p role="alert">{b.unavailable}</p>;
  const { selection, choice, choices } = await brandScope({ sql, verifiedEmail }, viewer, organizationId);
  if (selection.state === "unavailable") return <BrandUnavailable b={b} />;
  // A brief goes to the SELECTED brand, and only when that brand's role may send one.
  const workspace = { organizations: membershipOf(choice) };
  const organizations = workspace.organizations.filter(
    (o) => o.role !== "viewer",
  );
  const back = scopedHref("/brand", choice);
  // A DB admin looking at a brand they are not a member of prepares the campaign as the studio
  // (hidden from the client), through the brand host's studio door. Team-domain readers stay read-only.
  const studioPrep = viewer.isAdmin && (choice?.role === "studio" || choices.length === 0);
  // Step 1 shows the public video formats as the catalogue does (docs/PLATFORM-2.0.md §16.3): media and title only.
  // A catalogue that cannot be read, or a brand whose policy closes generative media, leaves the custom request only.
  const generativeClosed = Boolean(
    choice && (isSandboxedClientOrganization(choice) || featureDenied(choice.denied, "generative_media")),
  );
  const useIntakeBrief = Boolean(choice && roomsOpenFor(choice, brandRoomsOpen()));
  const opsOpen = campaignOpsOpenForViewer(choice);
  const opsStart = opsOpen && start === "ops";
  const selfStudioClosed = Boolean(choice && featureDenied(choice.denied, "self_studio"));
  const validatedTrack = opsOpen ? parseAllowedIntakeTrack(track, !selfStudioClosed) : null;
  const parsedPreset = opsOpen ? parseIntakeFormatPreset(preset) : null;
  const parsedMix = opsOpen ? parseIntakeParticipantMix(mix) : null;
  const parsedMode = opsOpen ? parseIntakeCampaignMode(mode) : null;
  const rawFormat = typeof format === "string" ? format : undefined;
  const rawPrompt = typeof prompt === "string" ? prompt.trim().slice(0, 600) : undefined;
  const rawClassic = typeof classic === "string" ? classic : undefined;
  const validA2uiFormats = new Set<A2uiCuratedFormatId>([
    "someones_x",
    "interview_90s",
    "sakuranbo",
    "wearable_look",
    "product_closeup",
  ]);
  const presetToA2uiFormat: Record<string, A2uiCuratedFormatId> = {
    wearable_look: "wearable_look",
    beauty_closeup: "product_closeup",
    trend_challenge: "sakuranbo",
  };
  const parsedA2uiFormat: A2uiCuratedFormatId | undefined =
    rawFormat && validA2uiFormats.has(rawFormat as A2uiCuratedFormatId)
      ? (rawFormat as A2uiCuratedFormatId)
      : parsedPreset
        ? presetToA2uiFormat[parsedPreset]
        : undefined;
  const selectedOrg = organizations.find((o) => o.id === choice?.id) ?? organizations[0];
  const useUnifiedCampaignFlow = Boolean(
    useIntakeBrief &&
      opsOpen &&
      (validatedTrack === "creator_campaign" || (!track && rawClassic !== "1")) &&
      rawClassic !== "1" &&
      selectedOrg &&
      !studioPrep &&
      organizations.length > 0 &&
      choices.some((c) => c.role !== "guest"),
  );
  const intakeCopy = dict?.intakeBrief ?? (locale === "en" ? intakeBriefEn : intakeBriefKo);
  const opsHeaderCopy =
    opsStart && validatedTrack
      ? dict.campaignOps.intakeHeader[validatedTrack === "creator_campaign" ? "campaigns" : "production"]
      : useUnifiedCampaignFlow
        ? dict.campaignOps.intakeHeader.campaigns
        : null;
  const effectiveBack =
    opsStart && validatedTrack
      ? scopedHref(validatedTrack === "creator_campaign" ? "/brand/campaigns" : "/brand/production", choice)
      : useUnifiedCampaignFlow
        ? scopedHref("/brand/campaigns", choice)
        : back;
  // In the project space (rooms open) the way back is to 프로젝트, not the campaign list.
  const backLabel =
    opsStart && validatedTrack
      ? validatedTrack === "creator_campaign"
        ? dict.campaignOps.roomBridge.backCampaigns
        : dict.campaignOps.roomBridge.backProduction
      : useUnifiedCampaignFlow
        ? dict.campaignOps.roomBridge.backCampaigns
        : useIntakeBrief
          ? (dict?.roomsShell?.room.back ?? b.back)
          : b.back;
  const formats: WizardFormat[] = organizations.length === 0 || generativeClosed || useIntakeBrief ? [] : (await loadPromptCatalog(sql).catch(() => ({ video: [] as Awaited<ReturnType<typeof loadPromptCatalog>>["video"] }))).video.map((card) => ({
    slug: card.slug, title: locale === "ko" && card.titleKo ? card.titleKo : card.title, source: card.source,
    authorHandle: card.source === "community" ? card.authorHandle : null, poster: card.poster, video: card.video,
  }));
  const tree = (
    <div data-brand-new-project>
      <div className="bw-heading">
        <div>
          <a href={effectiveBack}>← {backLabel}</a>
          <h1>
            {studioPrep
              ? b.studioPrep.title
              : organizations.length
                ? (opsHeaderCopy?.title ?? (useIntakeBrief ? intakeCopy.title : b.wizard.title))
                : b.newProject}
          </h1>
          {useUnifiedCampaignFlow ? null : (
            <p>
              {studioPrep
                ? b.studioPrep.intro
                : organizations.length
                  ? (opsHeaderCopy?.intro ?? (useIntakeBrief ? intakeCopy.intro : b.wizard.intro))
                  : b.emptyBody}
            </p>
          )}
        </div>
      </div>
      {studioPrep ? (
        <StudioPrep b={b} organizations={choices.filter((c) => c.role !== "guest").map(({ id, name }) => ({ id, name }))} selectedId={choice?.id ?? null} />
      ) : !choices.some((c) => c.role !== "guest") ? (
        // No workspace yet: create it here and come straight back, instead of bouncing via /brand
        // (which, for campaign-only invitees, shows their campaigns and no creation form).
        <section className="bw-panel" data-brand-new-project-setup>
          <h2>{b.needOrganization}</h2>
          <p className="bw-note">{b.organizationHint}</p>
          <ActionForm
            operation="organization.create"
            b={b}
            submit={b.createOrganization}
            redirectTo="/brand/projects/new"
          >
            <label>
              {b.organization}
              <input name="name" minLength={2} maxLength={100} required autoComplete="organization" />
            </label>
          </ActionForm>
        </section>
      ) : organizations.length === 0 ? (
        <section className="bw-empty" data-brand-new-project-read-only>
          <p>{choice?.role === "guest" ? b.access.sharedOnly : choice?.role === "studio" ? b.access.staffReadOnly : b.access.viewerCannotRequest}</p>
          <a href={back} className="bw-button">
            {backLabel}
          </a>
        </section>
      ) : useUnifiedCampaignFlow && selectedOrg ? (
        <CampaignA2uiIntakeFlow
          organizationId={selectedOrg.id}
          organizationName={selectedOrg.name}
          locale={locale === "en" ? "en" : "ko"}
          canRequest
          roomsOpen={useIntakeBrief}
          selfStudioClosed={selfStudioClosed}
          defaultContactValue={verifiedEmail ?? ""}
          initialStep={rawPrompt?.trim() ? "chat" : parsedA2uiFormat ? "terms" : "goal"}
          initialGoal="viral_launch"
          initialFormatId={parsedA2uiFormat}
          initialTemplateRoute="twings_curated"
          initialPrompt={rawPrompt?.trim() || undefined}
          mode="page"
        />
      ) : useIntakeBrief ? (
        <ProjectIntakeWizard
          copy={intakeCopy}
          organizations={organizations.map(({ id, name }) => ({ id, name }))}
          initialTrack={opsOpen ? (validatedTrack ?? undefined) : (typeof track === "string" ? track : undefined)}
          selfStudioClosed={selfStudioClosed}
          {...(opsStart ? { opsStart: true, locale: locale === "en" ? "en" : "ko", opsV2Copy: { intake: dict.campaignOpsV2.intake, meetings: dict.campaignOpsV2.meetings } } : {})}
          {...(opsOpen && parsedPreset ? { initialPreset: parsedPreset } : {})}
          {...(opsOpen && parsedMix ? { initialMix: parsedMix } : {})}
          {...(opsOpen && parsedMode ? { initialMode: parsedMode } : {})}
        />
      ) : (
        <CampaignWizard
          b={b}
          locale={locale}
          organizations={organizations.map(({ id, name }) => ({ id, name }))}
          formats={formats}
          generativeClosed={generativeClosed}
          initialTrack={typeof track === "string" ? track : undefined}
        />
      )}
    </div>
  );
  if (!opsOpen || organizations.length === 0 || studioPrep) return tree;
  return (
    <div data-brand-new-project>
      <CampaignOpsTrackMarker track={validatedTrack ?? "creator_campaign"} />
      {(tree as ReactElement<{ children?: ReactNode }>).props.children}
    </div>
  );
}
