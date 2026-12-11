import { z } from 'zod';
import {
  INTAKE_BUDGET_BANDS,
  type IntakeBudgetBand,
} from '@/lib/brands/workspace/intake-brief';

/**
 * TWINGS Campaign Ops A2UI Component Catalog (`v1`).
 * Strict discriminated union whitelist so untrusted/LLM output can never inject arbitrary components.
 */

export const A2UI_CAMPAIGN_CHANNELS = ['instagram_reels', 'tiktok'] as const;
export type A2uiCampaignChannel = (typeof A2UI_CAMPAIGN_CHANNELS)[number];

export const A2UI_TEMPLATE_ROUTES = ['twings_curated', 'brand_owned'] as const;
export type A2uiTemplateRoute = (typeof A2UI_TEMPLATE_ROUTES)[number];

export const A2UI_SELECTION_MODES = ['brand_picks', 'studio_picks'] as const;
export type A2uiSelectionMode = (typeof A2UI_SELECTION_MODES)[number];

export const A2UI_CURATED_FORMAT_IDS = [
  'someones_x',
  'interview_90s',
  'sakuranbo',
  'wearable_look',
  'product_closeup',
] as const;
export type A2uiCuratedFormatId = (typeof A2UI_CURATED_FORMAT_IDS)[number];

export const A2UI_GOAL_INTENTS = ['viral_launch', 'lookbook_seeding', 'own_template'] as const;
export type A2uiGoalIntent = (typeof A2UI_GOAL_INTENTS)[number];

export const A2UI_INTAKE_STEPS = ['goal', 'format', 'terms', 'chat'] as const;
export type A2uiIntakeStep = (typeof A2UI_INTAKE_STEPS)[number];

const FormatOptionSchema = z.object({
  id: z.enum(A2UI_CURATED_FORMAT_IDS),
  title: z.string().min(1).max(80),
  summary: z.string().min(1).max(160),
  videoUrl: z.string().min(1).max(200),
  posterUrl: z.string().min(1).max(200),
  aspect: z.enum(['9/16', '4/3', '16/9']),
});

const ChipOptionSchema = z.object({
  id: z.enum(A2UI_GOAL_INTENTS),
  label: z.string().min(1).max(60),
  hint: z.string().min(1).max(100),
  promptSeed: z.string().min(1).max(200),
});

export const StarterPromptBarComponentSchema = z.object({
  id: z.string().min(1),
  component: z.literal('StarterPromptBar'),
  headline: z.string().min(1).max(140),
  subtitle: z.string().min(1).max(240),
  placeholder: z.string().min(1).max(160),
  submitLabel: z.string().min(1).max(40),
  chips: z.array(ChipOptionSchema).min(1).max(4),
  promptPath: z.string().default('/brief/promptText'),
});

export const GoalTemplateStepComponentSchema = z.object({
  id: z.string().min(1),
  component: z.literal('GoalTemplateStep'),
  stepNumber: z.number().int().min(1).max(4),
  title: z.string().min(1).max(80),
  subtitle: z.string().min(1).max(180),
  routeLabel: z.string().min(1).max(80),
  routes: z.array(
    z.object({
      id: z.enum(A2UI_TEMPLATE_ROUTES),
      title: z.string().min(1).max(80),
      desc: z.string().min(1).max(180),
    }),
  ).length(2),
  formatLabel: z.string().min(1).max(80),
  formats: z.array(FormatOptionSchema).min(1).max(6),
  routePath: z.string().default('/brief/templateRoute'),
  formatPath: z.string().default('/brief/formatId'),
  titlePath: z.string().default('/brief/title'),
  goalPath: z.string().default('/brief/summary'),
});

export const ChannelVolumeStepComponentSchema = z.object({
  id: z.string().min(1),
  component: z.literal('ChannelVolumeStep'),
  stepNumber: z.number().int().min(1).max(4),
  title: z.string().min(1).max(80),
  subtitle: z.string().min(1).max(180),
  channels: z.array(
    z.object({
      id: z.enum(A2UI_CAMPAIGN_CHANNELS),
      label: z.string().min(1).max(60),
      hint: z.string().min(1).max(120),
    }),
  ).length(2),
  quantityLabel: z.string().min(1).max(80),
  quantityPresets: z.array(z.number().int().min(1).max(500)).min(2).max(6),
  channelsPath: z.string().default('/brief/channels'),
  quantityPath: z.string().default('/brief/quantity'),
});

export const BudgetScheduleStepComponentSchema = z.object({
  id: z.string().min(1),
  component: z.literal('BudgetScheduleStep'),
  stepNumber: z.number().int().min(1).max(4),
  title: z.string().min(1).max(80),
  subtitle: z.string().min(1).max(180),
  budgetOptions: z.array(
    z.object({
      id: z.enum(INTAKE_BUDGET_BANDS),
      label: z.string().min(1).max(60),
      hint: z.string().min(1).max(100),
    }),
  ).min(3).max(6),
  dueLabel: z.string().min(1).max(80),
  budgetPath: z.string().default('/brief/budgetBand'),
  duePath: z.string().default('/brief/dueOn'),
  notesPath: z.string().default('/brief/briefText'),
});

export const ApprovalModeStepComponentSchema = z.object({
  id: z.string().min(1),
  component: z.literal('ApprovalModeStep'),
  stepNumber: z.number().int().min(1).max(4),
  title: z.string().min(1).max(80),
  subtitle: z.string().min(1).max(180),
  modes: z.array(
    z.object({
      id: z.enum(A2UI_SELECTION_MODES),
      title: z.string().min(1).max(80),
      desc: z.string().min(1).max(200),
    }),
  ).length(2),
  selectionPath: z.string().default('/brief/selectionMode'),
  contactNamePath: z.string().default('/brief/contactName'),
  contactValuePath: z.string().default('/brief/contactValue'),
});

export const BriefSummaryCardComponentSchema = z.object({
  id: z.string().min(1),
  component: z.literal('BriefSummaryCard'),
  title: z.string().min(1).max(80),
  expectationNote: z.string().min(1).max(200),
  submitLabel: z.string().min(1).max(40),
  submittingLabel: z.string().min(1).max(40),
});

export const DirectorPatchFieldsSchema = z.object({
  intent: z.enum(A2UI_GOAL_INTENTS).optional(),
  title: z.string().trim().min(2).max(120).optional(),
  summary: z.string().trim().min(3).max(400).optional(),
  briefText: z.string().trim().max(4000).optional(),
  templateRoute: z.enum(A2UI_TEMPLATE_ROUTES).optional(),
  formatId: z.enum(A2UI_CURATED_FORMAT_IDS).optional(),
  channels: z.array(z.enum(A2UI_CAMPAIGN_CHANNELS)).min(1).max(2).optional(),
  quantity: z.number().int().min(1).max(500).optional(),
  budgetBand: z.enum(INTAKE_BUDGET_BANDS).optional(),
  dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  selectionMode: z.enum(A2UI_SELECTION_MODES).optional(),
  assistantNote: z.string().trim().min(2).max(240).optional(),
});

export type DirectorPatchFields = z.infer<typeof DirectorPatchFieldsSchema>;

export const ChatQuickReplySchema = z.object({
  id: z.string().min(1).max(48),
  label: z.string().min(1).max(60),
  hint: z.string().min(1).max(90).optional(),
  patch: DirectorPatchFieldsSchema.default({}),
});

export type ChatQuickReply = z.infer<typeof ChatQuickReplySchema>;

export const ChatQuickRepliesComponentSchema = z.object({
  id: z.string().min(1),
  component: z.literal('ChatQuickReplies'),
  prompt: z.string().min(1).max(260),
  options: z.array(ChatQuickReplySchema).min(1).max(5),
});

export const BriefChecklistCardComponentSchema = z.object({
  id: z.string().min(1),
  component: z.literal('BriefChecklistCard'),
  title: z.string().min(1).max(80),
  items: z
    .array(
      z.object({
        label: z.string().min(1).max(48),
        value: z.string().min(1).max(140),
        ready: z.boolean(),
      }),
    )
    .min(1)
    .max(8),
});

export const TwingsA2uiComponentSchema = z.discriminatedUnion('component', [
  StarterPromptBarComponentSchema,
  GoalTemplateStepComponentSchema,
  ChannelVolumeStepComponentSchema,
  BudgetScheduleStepComponentSchema,
  ApprovalModeStepComponentSchema,
  BriefSummaryCardComponentSchema,
  ChatQuickRepliesComponentSchema,
  BriefChecklistCardComponentSchema,
]);

export type TwingsA2uiComponent = z.infer<typeof TwingsA2uiComponentSchema>;

export const CampaignBriefDataSchema = z.object({
  intent: z.enum(A2UI_GOAL_INTENTS).default('viral_launch'),
  promptText: z.string().max(600).default(''),
  title: z.string().max(120).default(''),
  summary: z.string().max(500).default(''),
  briefText: z.string().max(4000).default(''),
  attachedFileNames: z.array(z.string().max(160)).max(10).default([]),
  templateRoute: z.enum(A2UI_TEMPLATE_ROUTES).default('twings_curated'),
  formatId: z.enum(A2UI_CURATED_FORMAT_IDS).default('someones_x'),
  channels: z
    .array(z.enum(A2UI_CAMPAIGN_CHANNELS))
    .min(1)
    .max(2)
    .transform((v) => [...new Set(v)])
    .default(['instagram_reels', 'tiktok']),
  quantity: z.number().int().min(1).max(500).default(30),
  budgetBand: z.enum(INTAKE_BUDGET_BANDS).default('undecided'),
  dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  selectionMode: z.enum(A2UI_SELECTION_MODES).default('brand_picks'),
  contactName: z.string().max(80).default(''),
  contactValue: z.string().max(160).default(''),
  assistantNote: z.string().max(240).default(''),
});

export type CampaignBriefData = z.infer<typeof CampaignBriefDataSchema>;

export const APPROVED_BUDGET_BANDS: readonly IntakeBudgetBand[] = INTAKE_BUDGET_BANDS;
