import type { ComponentType } from 'react';
import type { LoomStudyMeta, LoomVariantId } from '@/lib/loom/types';
// @loom-registry-imports
import { STUDY_META as pricingSubscriptionConversionMeta } from './studies/pricing-subscription-conversion/meta';
import PricingSubscriptionConversionA from './studies/pricing-subscription-conversion/variant-a';
import PricingSubscriptionConversionB from './studies/pricing-subscription-conversion/variant-b';
import PricingSubscriptionConversionC from './studies/pricing-subscription-conversion/variant-c';
import PricingSubscriptionConversionD from './studies/pricing-subscription-conversion/variant-d';
import { STUDY_META as authAndFirstSelfieOnboardingMeta } from './studies/auth-and-first-selfie-onboarding/meta';
import AuthAndFirstSelfieOnboardingA from './studies/auth-and-first-selfie-onboarding/variant-a';
import AuthAndFirstSelfieOnboardingB from './studies/auth-and-first-selfie-onboarding/variant-b';
import AuthAndFirstSelfieOnboardingC from './studies/auth-and-first-selfie-onboarding/variant-c';
import AuthAndFirstSelfieOnboardingD from './studies/auth-and-first-selfie-onboarding/variant-d';
import { STUDY_META as renderResultAndIterateLoopMeta } from './studies/render-result-and-iterate-loop/meta';
import RenderResultAndIterateLoopA from './studies/render-result-and-iterate-loop/variant-a';
import RenderResultAndIterateLoopB from './studies/render-result-and-iterate-loop/variant-b';
import RenderResultAndIterateLoopC from './studies/render-result-and-iterate-loop/variant-c';
import RenderResultAndIterateLoopD from './studies/render-result-and-iterate-loop/variant-d';
import { STUDY_META as homeBelowFoldAndCommunityMeta } from './studies/home-below-fold-and-community/meta';
import HomeBelowFoldAndCommunityA from './studies/home-below-fold-and-community/variant-a';
import HomeBelowFoldAndCommunityB from './studies/home-below-fold-and-community/variant-b';
import HomeBelowFoldAndCommunityC from './studies/home-below-fold-and-community/variant-c';
import HomeBelowFoldAndCommunityD from './studies/home-below-fold-and-community/variant-d';
import { STUDY_META as twingsHeaderHeroMeta } from './studies/twings-header-hero/meta';
import TwingsHeaderHeroA from './studies/twings-header-hero/variant-a';
import TwingsHeaderHeroB from './studies/twings-header-hero/variant-b';
import TwingsHeaderHeroC from './studies/twings-header-hero/variant-c';
import TwingsHeaderHeroD from './studies/twings-header-hero/variant-d';
import { STUDY_META as creatorCampaignsShowcaseMeta } from './studies/creator-campaigns-showcase/meta';
import CreatorCampaignsShowcaseA from './studies/creator-campaigns-showcase/variant-a';
import CreatorCampaignsShowcaseB from './studies/creator-campaigns-showcase/variant-b';
import CreatorCampaignsShowcaseC from './studies/creator-campaigns-showcase/variant-c';
import CreatorCampaignsShowcaseD from './studies/creator-campaigns-showcase/variant-d';
import { STUDY_META as templateCustomizerMakeMeta } from './studies/template-customizer-make/meta';
import TemplateCustomizerMakeA from './studies/template-customizer-make/variant-a';
import TemplateCustomizerMakeB from './studies/template-customizer-make/variant-b';
import TemplateCustomizerMakeC from './studies/template-customizer-make/variant-c';
import TemplateCustomizerMakeD from './studies/template-customizer-make/variant-d';
import { STUDY_META as blogSotaEditorMeta } from './studies/blog-sota-editor/meta';
import BlogSotaEditorA from './studies/blog-sota-editor/variant-a';
import BlogSotaEditorB from './studies/blog-sota-editor/variant-b';
import BlogSotaEditorC from './studies/blog-sota-editor/variant-c';
import BlogSotaEditorD from './studies/blog-sota-editor/variant-d';
import { STUDY_META as twingStudioComposerMeta } from './studies/twing-studio-composer/meta';
import TwingStudioComposerA from './studies/twing-studio-composer/variant-a';
import TwingStudioComposerB from './studies/twing-studio-composer/variant-b';
import TwingStudioComposerC from './studies/twing-studio-composer/variant-c';
import TwingStudioComposerD from './studies/twing-studio-composer/variant-d';
import { STUDY_META as makerFastPublishMeta } from './studies/maker-fast-publish/meta';
import MakerFastPublishA from './studies/maker-fast-publish/variant-a';
import MakerFastPublishB from './studies/maker-fast-publish/variant-b';
import MakerFastPublishC from './studies/maker-fast-publish/variant-c';
import MakerFastPublishD from './studies/maker-fast-publish/variant-d';
import { STUDY_META as videoDiscoveryBarMeta } from './studies/video-discovery-bar/meta';
import VideoDiscoveryBarA from './studies/video-discovery-bar/variant-a';
import VideoDiscoveryBarB from './studies/video-discovery-bar/variant-b';
import VideoDiscoveryBarC from './studies/video-discovery-bar/variant-c';
import VideoDiscoveryBarD from './studies/video-discovery-bar/variant-d';

export interface LoomStudyEntry {
  meta: LoomStudyMeta;
  components: Record<LoomVariantId, ComponentType<{ state: string }>>;
}

export const LOOM_STUDIES: Record<string, LoomStudyEntry> = {
  // @loom-registry-entries
  'pricing-subscription-conversion': {
    meta: pricingSubscriptionConversionMeta,
    components: {
      A: PricingSubscriptionConversionA,
      B: PricingSubscriptionConversionB,
      C: PricingSubscriptionConversionC,
      D: PricingSubscriptionConversionD,
    },
  },
  'auth-and-first-selfie-onboarding': {
    meta: authAndFirstSelfieOnboardingMeta,
    components: {
      A: AuthAndFirstSelfieOnboardingA,
      B: AuthAndFirstSelfieOnboardingB,
      C: AuthAndFirstSelfieOnboardingC,
      D: AuthAndFirstSelfieOnboardingD,
    },
  },
  'render-result-and-iterate-loop': {
    meta: renderResultAndIterateLoopMeta,
    components: {
      A: RenderResultAndIterateLoopA,
      B: RenderResultAndIterateLoopB,
      C: RenderResultAndIterateLoopC,
      D: RenderResultAndIterateLoopD,
    },
  },
  'home-below-fold-and-community': {
    meta: homeBelowFoldAndCommunityMeta,
    components: {
      A: HomeBelowFoldAndCommunityA,
      B: HomeBelowFoldAndCommunityB,
      C: HomeBelowFoldAndCommunityC,
      D: HomeBelowFoldAndCommunityD,
    },
  },
  'twings-header-hero': {
    meta: twingsHeaderHeroMeta,
    components: {
      A: TwingsHeaderHeroA,
      B: TwingsHeaderHeroB,
      C: TwingsHeaderHeroC,
      D: TwingsHeaderHeroD,
    },
  },
  'creator-campaigns-showcase': {
    meta: creatorCampaignsShowcaseMeta,
    components: {
      A: CreatorCampaignsShowcaseA,
      B: CreatorCampaignsShowcaseB,
      C: CreatorCampaignsShowcaseC,
      D: CreatorCampaignsShowcaseD,
    },
  },
  'template-customizer-make': {
    meta: templateCustomizerMakeMeta,
    components: {
      A: TemplateCustomizerMakeA,
      B: TemplateCustomizerMakeB,
      C: TemplateCustomizerMakeC,
      D: TemplateCustomizerMakeD,
    },
  },
  'blog-sota-editor': {
    meta: blogSotaEditorMeta,
    components: {
      A: BlogSotaEditorA,
      B: BlogSotaEditorB,
      C: BlogSotaEditorC,
      D: BlogSotaEditorD,
    },
  },
  'twing-studio-composer': {
    meta: twingStudioComposerMeta,
    components: {
      A: TwingStudioComposerA,
      B: TwingStudioComposerB,
      C: TwingStudioComposerC,
      D: TwingStudioComposerD,
    },
  },
  'maker-fast-publish': {
    meta: makerFastPublishMeta,
    components: {
      A: MakerFastPublishA,
      B: MakerFastPublishB,
      C: MakerFastPublishC,
      D: MakerFastPublishD,
    },
  },
  'video-discovery-bar': {
    meta: videoDiscoveryBarMeta,
    components: {
      A: VideoDiscoveryBarA,
      B: VideoDiscoveryBarB,
      C: VideoDiscoveryBarC,
      D: VideoDiscoveryBarD,
    },
  },
};

export function listLoomStudies(): LoomStudyMeta[] {
  return Object.values(LOOM_STUDIES)
    .map((entry) => entry.meta)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getLoomStudy(slug: string): LoomStudyEntry | null {
  return LOOM_STUDIES[slug] ?? null;
}
