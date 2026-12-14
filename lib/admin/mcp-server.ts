import { randomUUID } from 'node:crypto';
import type { SqlRunner } from '@/lib/db/sql-runner';
import {
  DEFAULT_PROMPT_MODEL,
  USE_CASES,
  slugify,
  type PromptStatus,
  type TemplateCast,
  type TemplateMedium,
} from '@/lib/prompts/schemas';
import {
  insertPrompt,
  loadAllPrompts,
  loadPromptById,
  loadPromptBySlug,
  promptLookSchemaReady,
  savePromptPostProcessSpec,
  setPromptLook,
  slugExists,
  updatePrompt,
} from '@/lib/prompts/repo';
import { promptLengthRefusal } from '@/lib/prompts/prompt-length';
import {
  buildGenerationSnapshot,
  promptVersionSnapshotInput,
  recordPromptVersionOnEdit,
} from '@/lib/prompts/qc-versions';
import { checkLockBlock, lockBlockRefusalDetail } from '@/lib/template-director/locks';
import { checkStylingBlock, stylingBlockRefusalDetail } from '@/lib/template-director/styling';
import { TEMPLATE_STYLING_DEFAULT_BLOCK } from '@/lib/template-director/styling';
import { toTemplateAudience } from '@/lib/template-look/look';
import { enginesForMedium, aspectsForMedium } from '@/lib/images/engines';
import { personalMagi2Open } from '@/lib/flags';
import type { RenderStore } from '@/lib/renders/store';
import { loadTemplateRecipe } from '@/lib/recipes/repo';
import { centsForKrw } from '@/lib/recipes/pricing';
import {
  checkTemplatePriceFloor,
  computeAutoTemplatePrices,
  resolveTemplatePricesOrRefuse,
} from '@/lib/twings/auto-price';
import {
  STUDIO_REF_ASSET_ID_RE,
  STUDIO_REF_KINDS,
  STUDIO_REF_ROLES,
  computeTemplateReferenceSlots,
  totalReferenceVideoSeconds,
  validatePromptFixedReferences,
  type FixedReferenceBindingInput,
  type StudioRefKind,
  type StudioRefRole,
} from '@/lib/renders/studio-reference-contract';
import {
  completePresignedStudioReference,
  listPromptReferences,
  listReusableStudioReferences,
  loadStudioReferenceById,
  loadStudioReferencesByIds,
  presignStudioReferenceUpload,
  replacePromptReferences,
  storeStudioReferenceBytes,
  studioReferencesSchemaReady,
} from '@/lib/renders/studio-references';
import {
  PostProcessSpecSchema,
  validatePostProcessSpec,
  type PostProcessSpec,
} from '@/lib/renders/post-process-contract';
import {
  TemplateCopilotDraftSchema,
  validateCopilotDraft,
} from '@/lib/admin/template-copilot-contract';
import { resolveAutoTemplateEngine } from '@/lib/recipes/auto-engine';
import { hasThreePanelFaceBypass } from '@/lib/recipes/sota-compile-guard';
import { compileMakerTemplateViaServer, translateFormatTitle } from '@/lib/makers/format-ai';
import { studioGeminiConfig } from '@/lib/brand-studio/enhancer/gemini';
import { revalidateMakerProfile } from '@/lib/cache';
import { hasLinkedPlatformFormat, listCompanyMakers, resolveCompanyMaker } from '@/lib/makers/company';
import { createCompanyMaker, updateCompanyMaker } from '@/lib/makers/company-admin';
import { enqueueAutoQcForPrompt, templateAutoQcEnabled } from '@/lib/prompts/auto-qc';
import { runLiveRenderPass } from '@/lib/renders/runtime';
import type { JsonRpcRequest, JsonRpcResponse } from '@/lib/brand-studio/mcp/server';
import { MCP_PROTOCOL_VERSION } from '@/lib/brand-studio/mcp/server';

/**
 * Admin Dedicated Streamable HTTP MCP Server (`https://admin.twings.app/api/mcp`, `twadm_` Bearer tokens).
 *
 * Allows operators running local Claude Code / Codex / Antigravity sessions (zero API cost) to inspect
 * TWINGS catalog templates & shared assets, upload fixed references (image/video/audio/logo), validate
 * prompts against SOTA rules, and save template DRAFTS (`status = 'pending'`) for operator review.
 *
 * Hard Safety Rails:
 *  - Every draft created via MCP lands with `status = 'pending'` (NEVER `'published'`).
 *  - Every mutation inserts an immutable row into `platform_audit`.
 *  - Published template prices cannot be mutated over MCP (`price_locked` refusal).
 */

export interface AdminMcpContext {
  sql: SqlRunner;
  store: RenderStore;
  adminUserId: string;
  origin: string;
}

export const ADMIN_SOTA_GUIDELINES_TEXT = `# TWINGS Admin Template Authoring SOTA Rules

1. **Prompt Length & Engine Parity**:
   - Seedance 2.5 limit: **20,000 characters** per clip.
   - Do NOT insert flat digital vector logos or baked subtitles inside live-action R2V prompts (transfers flat CGI shaders). Put logos & subtitles in \`postProcessSpec\` instead.
   - Light-Adaptive Anti-Plastic Skin: match ambient light temperature and shadow floor with unretouched matte-satin skin micro-relief and natural flyaway hairs. Avoid porcelain/glass-skin buzzwords.

2. **Deterministic Reference Token Numbering**:
   - Customer photo slots take \`@Image1\` (or \`@Image1\`, \`@Image2\` for \`couple\` cast).
   - Fixed template image references automatically become \`@Image{customerCount + 1}..\`.
   - Fixed video references become \`@Video1\` (2-30s MP4/MOV, <= 25MB; max 1 video ref on Seedance/Kling).
   - Fixed audio references become \`@Audio1..@Audio3\` (<= 25MB; NOT supported on \`kling-omni\`).
   - Real-person portraits CANNOT be uploaded as fixed references (\`containsPerson\` must be false).

3. **Required Prompt Header Blocks (Person Templates)**:
   - Include a valid \`Template styling:\` block (default example below) and optional \`Template locks:\` block without conflicting locked parts:
\`\`\`text
${TEMPLATE_STYLING_DEFAULT_BLOCK}
\`\`\`

4. **Post-Processing Overlays (\`postProcessSpec\`)**:
   - Logo overlays require an image asset with \`role = 'logo'\` (transparent PNG/WEBP <= 4MB).
   - Subtitles automatically snap inside the 9:16 Reels/Shorts safe zone (\`x ∈ [130, 950]\`, \`y ∈ [250, 1440]\` on 1080x1920) on pure OLED \`#000000\` backgrounds.

5. **Draft Safety Rail**:
   - MCP tools create or edit \`pending\` drafts only. Final publishing & pricing confirmation happens on https://admin.twings.app/admin/prompts.

6. **Direct-Selfie & Engine Auto Policy**:
   - Use \`admin_compile_template\` (or \`engine: "auto"\`): Video Auto defaults to \`happywan\` (<= 15 s, \`seedance-2.5\` > 15 s); Image Auto defaults to \`seedream-5.5\` (\`gpt-image-2.5-flare\` for posters/typography).
   - Real-person templates feed raw buyer \`{{selfie}}\` (\`@Image1\`) directly. NEVER generate 3-panel character turnaround sheets of \`{{selfie}}\`.
   - For fashion/wardrobe templates, use ONLY: (A) \`garmentMode: "two_panel_sheet"\` (image step on \`seedream-5.5\` or \`nano-banana-pro\` stripping the model/background into a person-free 16:9 front/back 2-panel garment sheet -> final video reads \`["selfie", "garment_sheet"]\`), OR (B) \`garmentMode: "grey_masked_direct"\` passing the outfit photo directly only when its model face+hair are solid \`#808080\` grey masked.
`;

export const ADMIN_MCP_TOOL_DEFINITIONS = [
  {
    name: 'admin_list_templates',
    description: 'List existing templates on admin.twings.app with optional status or keyword filter.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['pending', 'published', 'rejected', 'archived'] },
        query: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 50, default: 25 },
      },
    },
  },
  {
    name: 'admin_get_template',
    description: 'Inspect one template by id or slug, including its attached fixed references, slot tokens, and postProcessSpec.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Template UUID.' },
        slug: { type: 'string', description: 'Template slug.' },
      },
    },
  },
  {
    name: 'admin_list_company_makers',
    description: 'List active internal company-payout maker profiles (payout="company") available for template attribution.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'admin_create_company_maker',
    description: 'Create a new active internal company-payout AI creative account (payout="company") for studio template attribution.',
    inputSchema: {
      type: 'object',
      required: ['displayName'],
      properties: {
        displayName: { type: 'string', description: 'Display name (1-40 chars, e.g. "ai.creative bakery").' },
        handle: { type: 'string', description: 'Optional handle ([a-z0-9_]{3,20}). Derived from displayName if omitted.' },
        headline: { type: 'string', description: 'Optional one-line headline (1-80 chars).' },
        bio: { type: 'string', description: 'Optional bio (up to 200 chars).' },
        publicProfile: { type: 'boolean', default: true },
      },
    },
  },
  {
    name: 'admin_update_company_maker',
    description: 'Rename or update an existing active internal company-payout AI creative account and sync template attributions.',
    inputSchema: {
      type: 'object',
      properties: {
        userId: { type: 'string', description: 'UUID of the company maker account (or supply currentHandle).' },
        currentHandle: { type: 'string', description: 'Existing handle if userId is omitted.' },
        displayName: { type: 'string', description: 'New display name (1-40 chars).' },
        handle: { type: 'string', description: 'New handle ([a-z0-9_]{3,20}). Automatically updates attributed templates.' },
        headline: { type: ['string', 'null'], description: 'New headline or null to clear.' },
        bio: { type: ['string', 'null'], description: 'New bio or null to clear.' },
        publicProfile: { type: 'boolean' },
      },
    },
  },
  {
    name: 'admin_list_reference_assets',
    description: 'List reusable (or all) studio reference assets including logos, products, scenes, looks, motion clips, and audio.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: [...STUDIO_REF_KINDS] },
        role: { type: 'string', enum: [...STUDIO_REF_ROLES] },
        includePrivate: { type: 'boolean', default: false },
      },
    },
  },
  {
    name: 'admin_upload_reference_asset',
    description:
      'Upload a fixed reference asset (product/scene/look/logo image <= 4MB via base64, or video/audio <= 25MB via presign/complete). Never real-person portraits.',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['base64', 'presign', 'complete'], default: 'base64' },
        label: { type: 'string' },
        role: { type: 'string', enum: [...STUDIO_REF_ROLES] },
        reusable: { type: 'boolean', default: true },
        containsPerson: { type: 'boolean', default: false },
        mime: { type: 'string' },
        bytes: { type: 'integer' },
        dataBase64: { type: 'string', description: 'Base64 file bytes (images/logos <= 4MB).' },
        assetId: { type: 'string', description: 'Required for mode="complete".' },
        storageKey: { type: 'string', description: 'Required for mode="complete".' },
        durationSeconds: { type: 'number' },
      },
    },
  },
  {
    name: 'admin_compile_template',
    description:
      'Compile a natural-language creative brief or prompt into a SOTA direct-selfie template draft (Video Auto -> HappyWan 2–45s, Image Auto -> Seedream 5.5) with bilingual EN/KO titles and zero 3-panel bypasses.',
    inputSchema: {
      type: 'object',
      required: ['prompt'],
      properties: {
        medium: { type: 'string', enum: ['video', 'image'], default: 'video' },
        look: { type: 'string', enum: ['any', 'female', 'male'], default: 'any' },
        model: { type: 'string', default: 'auto', description: '"auto" or an explicit engine id.' },
        prompt: { type: 'string' },
        title: { type: 'string' },
        titleKo: { type: 'string' },
        durationSeconds: { type: 'integer', minimum: 2, maximum: 45, default: 5 },
        aspect: { type: 'string' },
        fixedReferenceIds: { type: 'array', items: { type: 'string' }, maxItems: 8 },
        garmentMode: {
          type: 'string',
          enum: ['two_panel_sheet', 'grey_masked_direct'],
          description:
            'Wardrobe strategy when fixedReferenceIds contain worn garments: "two_panel_sheet" (default for video) creates a person-free front/back 2-panel garment sheet via seedream-5.5/nano-banana-pro before HappyWan/Seedance; "grey_masked_direct" attaches #808080 face+hair masked garment photos directly.',
        },
      },
    },
  },
  {
    name: 'admin_validate_template_draft',
    description: 'Validate a template draft against TWINGS 20,000-char limit (Seedance 2.5), styling/lock blocks, fixed reference caps, and postProcessSpec.',
    inputSchema: {
      type: 'object',
      required: ['promptText'],
      properties: {
        medium: { type: 'string', enum: ['video', 'image'], default: 'video' },
        cast: { type: 'string', enum: ['solo', 'couple', 'pet'], default: 'solo' },
        engine: { type: 'string' },
        runtimeSeconds: { type: 'integer', minimum: 4, maximum: 30 },
        promptText: { type: 'string' },
        fixedReferenceIds: { type: 'array', items: { type: 'string' }, maxItems: 8 },
        postProcessSpec: { type: 'object' },
      },
    },
  },
  {
    name: 'admin_create_template_draft',
    description:
      'Create a new pending template draft (status="pending") with validated prompt, fixed reference attachments, and optional logo/subtitle postProcessSpec.',
    inputSchema: {
      type: 'object',
      required: ['title', 'titleKo', 'promptText'],
      properties: {
        title: { type: 'string' },
        titleKo: { type: 'string' },
        slug: { type: 'string' },
        medium: { type: 'string', enum: ['video', 'image'], default: 'video' },
        cast: { type: 'string', enum: ['solo', 'couple', 'pet'], default: 'solo' },
        engine: { type: 'string' },
        aspectDefault: { type: 'string' },
        runtimeSeconds: { type: 'integer', minimum: 4, maximum: 30 },
        useCase: { type: 'array', items: { type: 'string', enum: [...USE_CASES] }, maxItems: 4 },
        look: { type: 'string', enum: ['any', 'female', 'male'] },
        promptText: { type: 'string' },
        processMd: { type: 'string' },
        processMdKo: { type: 'string' },
        suggestedPriceKrw: { type: 'integer', minimum: 0 },
        suggestedPriceCents: { type: 'integer', minimum: 0 },
        fixedReferenceIds: { type: 'array', items: { type: 'string' }, maxItems: 8 },
        postProcessSpec: { type: 'object' },
        companyMakerId: { type: 'string', description: 'UUID of an active company-payout maker profile.' },
        companyMakerHandle: { type: 'string', description: 'Handle (e.g. "yunseolfromseoul") of an active company-payout maker.' },
        textVisibility: { type: 'string', enum: ['hidden', 'pro', 'public'], default: 'pro' },
      },
    },
  },
  {
    name: 'admin_update_template_draft',
    description:
      'Update a template draft or attach/replace fixed references & postProcessSpec. Published prices cannot be changed over MCP.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        titleKo: { type: 'string' },
        medium: { type: 'string', enum: ['video', 'image'] },
        cast: { type: 'string', enum: ['solo', 'couple', 'pet'] },
        engine: { type: 'string' },
        aspectDefault: { type: 'string' },
        runtimeSeconds: { type: 'integer', minimum: 4, maximum: 30 },
        useCase: { type: 'array', items: { type: 'string', enum: [...USE_CASES] }, maxItems: 4 },
        look: { type: 'string', enum: ['any', 'female', 'male'] },
        promptText: { type: 'string' },
        processMd: { type: 'string' },
        processMdKo: { type: 'string' },
        fixedReferenceIds: { type: 'array', items: { type: 'string' }, maxItems: 8 },
        postProcessSpec: { type: 'object' },
        companyMakerId: { type: ['string', 'null'], description: 'Assign or clear an active company-payout maker UUID.' },
        companyMakerHandle: { type: ['string', 'null'], description: 'Assign or clear an active company-payout maker handle.' },
        textVisibility: { type: 'string', enum: ['hidden', 'pro', 'public'] },
      },
    },
  },
] as const;

function toolSuccess(data: Record<string, unknown>) {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
    isError: false,
  };
}

function toolFailure(code: string, message: string) {
  return {
    content: [{ type: 'text', text: JSON.stringify({ ok: false, code, message }) }],
    structuredContent: { ok: false, code, message },
    isError: true,
  };
}

async function writeAdminMcpAudit(
  sql: SqlRunner,
  args: { actorId: string; entityId: string; action: string; details: Record<string, unknown> },
): Promise<void> {
  try {
    const reg = (await sql.query<{ t: string | null }>("select to_regclass('public.platform_audit')::text as t")).rows[0];
    if (!reg?.t) return;
    await sql.query(
      `insert into platform_audit (actor_id, entity_id, action, reason, details)
       values ($1, $2, $3, 'admin_mcp_draft_operation', $4::jsonb)`,
      [args.actorId, args.entityId, args.action, JSON.stringify(args.details)],
    );
  } catch {
    // Non-blocking in unit harnesses lacking platform_audit, best-effort audit trail in cloud.
  }
}

async function freeSlugForDraft(sql: SqlRunner, desired: string): Promise<string> {
  if (!(await slugExists(sql, desired))) return desired;
  for (let i = 2; i < 100; i += 1) {
    const candidate = `${desired}-${i}`;
    if (!(await slugExists(sql, candidate))) return candidate;
  }
  return `${desired}-${randomUUID().slice(0, 6)}`;
}

async function loadValidatedAssetsForIds(
  sql: SqlRunner,
  ids: readonly string[],
): Promise<
  | { ok: true; bindings: FixedReferenceBindingInput[]; items: Array<{ assetId: string; kind: StudioRefKind; role: StudioRefRole; label: string; containsPerson: boolean; durationSeconds: number | null }> }
  | { ok: false; message: string }
> {
  if (ids.length === 0) return { ok: true, bindings: [], items: [] };
  if (!(await studioReferencesSchemaReady(sql))) {
    return { ok: false, message: 'studio_reference_assets schema (0214) is not applied yet.' };
  }
  const cleanIds: string[] = [];
  const seen = new Set<string>();
  for (const raw of ids) {
    const id = typeof raw === 'string' ? raw.trim() : '';
    if (!STUDIO_REF_ASSET_ID_RE.test(id)) {
      return { ok: false, message: `Invalid fixed reference assetId: ${id}` };
    }
    if (!seen.has(id)) {
      seen.add(id);
      cleanIds.push(id);
    }
  }
  const loaded = await loadStudioReferencesByIds(sql, cleanIds);
  const bindings: FixedReferenceBindingInput[] = [];
  const items: Array<{ assetId: string; kind: StudioRefKind; role: StudioRefRole; label: string; containsPerson: boolean; durationSeconds: number | null }> = [];
  for (const id of cleanIds) {
    const asset = loaded.get(id);
    if (!asset) return { ok: false, message: `Unknown or archived reference asset: ${id}` };
    bindings.push({ assetId: asset.id, role: asset.role });
    items.push({
      assetId: asset.id,
      kind: asset.kind,
      role: asset.role,
      label: asset.label,
      containsPerson: asset.containsPerson,
      durationSeconds: asset.durationSeconds,
    });
  }
  return { ok: true, bindings, items };
}

async function validatePostProcessInput(
  sql: SqlRunner,
  rawSpec: unknown,
): Promise<{ ok: true; spec: PostProcessSpec | null } | { ok: false; message: string }> {
  if (rawSpec === undefined || rawSpec === null) return { ok: true, spec: null };
  const parsed = PostProcessSpecSchema.safeParse(rawSpec);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return { ok: false, message: `postProcessSpec.${first?.path.join('.') || 'root'}: ${first?.message ?? 'invalid'}` };
  }
  const spec = parsed.data;
  let logoAsset: { id: string; kind: StudioRefKind; containsPerson?: boolean } | null = null;
  if (spec.logo) {
    logoAsset = await loadStudioReferenceById(sql, spec.logo.assetId);
  }
  let audioAsset: { id: string; kind: StudioRefKind } | null = null;
  if (spec.audio) {
    audioAsset = await loadStudioReferenceById(sql, spec.audio.assetId);
  }
  const checked = validatePostProcessSpec(spec, logoAsset, audioAsset);
  if (!checked.ok) return { ok: false, message: checked.detail };
  return { ok: true, spec };
}

function validatePromptCore(args: {
  promptText: string;
  medium: TemplateMedium;
  cast: TemplateCast;
  engine: string | null;
  aspectDefault: string | null;
  runtimeSeconds: number | null;
}): string | null {
  const allowedEngines = enginesForMedium(args.medium, { includeMagi2: personalMagi2Open() }) as readonly string[];
  if (args.engine !== null && !allowedEngines.includes(args.engine)) {
    return `Engine ${args.engine} is not enabled for ${args.medium} templates.`;
  }
  if (args.aspectDefault !== null && !(aspectsForMedium(args.medium) as readonly string[]).includes(args.aspectDefault)) {
    return `Aspect ${args.aspectDefault} is not supported for ${args.medium} templates.`;
  }
  const lockCheck = checkLockBlock(args.promptText);
  if (lockCheck.state === 'malformed' || lockCheck.state === 'header_typo') {
    return lockBlockRefusalDetail('promptText', lockCheck.problems);
  }

  const stylingCheck = checkStylingBlock(args.promptText);
  if (stylingCheck.state === 'malformed') {
    return stylingBlockRefusalDetail('promptText', stylingCheck.problems);
  }
  if (stylingCheck.state === 'none' && args.cast !== 'pet') {
    return 'promptText: person templates require a valid "Template styling:" block (see twings://admin/guidelines/sota).';
  }
  const bypass = args.cast !== 'pet' ? hasThreePanelFaceBypass(args.promptText) : { detected: false, reason: null };
  if (bypass.detected) {
    return 'promptText: direct buyer selfie templates cannot use 3-panel character sheets or turnaround portrait sheets; feed {{selfie}} directly.';
  }
  const lenRefusal = promptLengthRefusal('promptText', {
    promptText: args.promptText,
    medium: args.medium,
    engine: args.engine,
    runtimeSeconds: args.runtimeSeconds,
  });
  if (lenRefusal !== null) return lenRefusal;
  return null;
}

async function callAdminMcpTool(
  ctx: AdminMcpContext,
  toolName: string,
  args: Record<string, unknown>,
) {
  switch (toolName) {
    case 'admin_list_templates': {
      const statusFilter =
        typeof args.status === 'string' && ['pending', 'published', 'rejected', 'archived'].includes(args.status)
          ? (args.status as PromptStatus)
          : null;
      const q = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
      const limit = Math.min(50, Math.max(1, typeof args.limit === 'number' ? Math.floor(args.limit) : 25));
      const all = await loadAllPrompts(ctx.sql);
      const filtered = all
        .filter((row) => (!statusFilter || row.status === statusFilter))
        .filter((row) =>
          !q ||
          row.slug.toLowerCase().includes(q) ||
          row.title.toLowerCase().includes(q) ||
          (row.titleKo ?? '').toLowerCase().includes(q),
        )
        .slice(0, limit)
        .map((row) => ({
          id: row.id,
          slug: row.slug,
          status: row.status,
          title: row.title,
          titleKo: row.titleKo,
          medium: row.medium,
          cast: row.cast,
          engine: row.engine,
          aspectDefault: row.aspectDefault,
          runtimeSeconds: row.runtimeSeconds,
          authorId: row.authorId,
          authorHandle: row.authorHandle,
          textVisibility: row.textVisibility,
          hasPostProcess: Boolean(row.postProcessSpec?.enabled),
          adminEditUrl: `${ctx.origin}/admin/prompts/${row.id}`,
        }));
      return toolSuccess({ ok: true, count: filtered.length, templates: filtered });
    }

    case 'admin_list_company_makers': {
      const makers = await listCompanyMakers(ctx.sql);
      return toolSuccess({ ok: true, count: makers.length, makers });
    }

    case 'admin_create_company_maker': {
      const res = await createCompanyMaker(ctx.sql, ctx.adminUserId, {
        displayName: args.displayName,
        ...(args.handle !== undefined ? { handle: args.handle } : {}),
        ...(args.headline !== undefined ? { headline: args.headline } : {}),
        ...(args.bio !== undefined ? { bio: args.bio } : {}),
        ...(args.publicProfile !== undefined ? { publicProfile: args.publicProfile } : {}),
      });
      if (!res.ok) {
        return toolFailure(res.error, `Failed to create company maker: ${res.error}`);
      }
      try {
        revalidateMakerProfile(res.affectedHandles);
      } catch {
        // Absent static store in standalone unit tests.
      }
      return toolSuccess({ ok: true, maker: res.maker });
    }

    case 'admin_update_company_maker': {
      let targetUserId = typeof args.userId === 'string' ? args.userId.trim() : '';
      if (!targetUserId && typeof args.currentHandle === 'string' && args.currentHandle.trim() !== '') {
        const resolved = await resolveCompanyMaker(ctx.sql, { handle: args.currentHandle });
        if (!resolved) {
          return toolFailure('not_found', 'Active company-payout maker not found.');
        }
        targetUserId = resolved.userId;
      }
      if (!targetUserId) {
        return toolFailure('invalid', 'Provide either userId or currentHandle.');
      }
      const res = await updateCompanyMaker(ctx.sql, ctx.adminUserId, {
        userId: targetUserId,
        ...('displayName' in args ? { displayName: args.displayName } : {}),
        ...('handle' in args ? { handle: args.handle } : {}),
        ...('headline' in args ? { headline: args.headline } : {}),
        ...('bio' in args ? { bio: args.bio } : {}),
        ...('publicProfile' in args ? { publicProfile: args.publicProfile } : {}),
      });
      if (!res.ok) {
        return toolFailure(res.error, `Failed to update company maker: ${res.error}`);
      }
      try {
        revalidateMakerProfile(res.affectedHandles);
      } catch {
        // Absent static store in standalone unit tests.
      }
      return toolSuccess({
        ok: true,
        maker: res.maker,
        previousHandle: res.previousHandle,
        syncedTemplateCount: res.syncedTemplateCount,
      });
    }

    case 'admin_get_template': {
      const id = typeof args.id === 'string' ? args.id.trim() : '';
      const slug = typeof args.slug === 'string' ? args.slug.trim() : '';
      if (!id && !slug) return toolFailure('invalid', 'Provide either id or slug.');
      const row = id ? await loadPromptById(ctx.sql, id) : await loadPromptBySlug(ctx.sql, slug);
      if (!row || row.deletedAt || row.purgedAt) return toolFailure('not_found', 'Template not found.');
      const refs = await listPromptReferences(ctx.sql, row.id);
      const slotPlan = computeTemplateReferenceSlots({ cast: row.cast, items: refs });
      return toolSuccess({
        ok: true,
        template: {
          ...row,
          adminEditUrl: `${ctx.origin}/admin/prompts/${row.id}`,
        },
        fixedReferences: refs,
        slotPlan,
      });
    }

    case 'admin_list_reference_assets': {
      if (!(await studioReferencesSchemaReady(ctx.sql))) {
        return toolSuccess({ ok: true, schemaReady: false, assets: [] });
      }
      const kind =
        typeof args.kind === 'string' && (STUDIO_REF_KINDS as readonly string[]).includes(args.kind)
          ? (args.kind as StudioRefKind)
          : undefined;
      const roleFilter =
        typeof args.role === 'string' && (STUDIO_REF_ROLES as readonly string[]).includes(args.role)
          ? (args.role as StudioRefRole)
          : undefined;
      const includePrivate = args.includePrivate === true;
      const assets = await listReusableStudioReferences(ctx.sql, { kind, includePrivate });
      const filtered = roleFilter ? assets.filter((a) => a.role === roleFilter) : assets;
      return toolSuccess({ ok: true, count: filtered.length, assets: filtered });
    }

    case 'admin_upload_reference_asset': {
      if (!(await studioReferencesSchemaReady(ctx.sql))) {
        return toolFailure('schema_not_ready', 'studio_reference_assets table (0214) is required.');
      }
      const mode = typeof args.mode === 'string' ? args.mode : 'base64';
      if (mode === 'presign') {
        const res = await presignStudioReferenceUpload(ctx.store, {
          mime: args.mime,
          bytes: args.bytes,
        });
        if (!res.ok) return toolFailure(res.code, `Presign failed: ${res.code}`);
        return toolSuccess(res);
      }
      if (mode === 'complete') {
        const completed = await completePresignedStudioReference(ctx.sql, ctx.store, {
          assetId: typeof args.assetId === 'string' ? args.assetId.trim() : '',
          storageKey: typeof args.storageKey === 'string' ? args.storageKey.trim() : '',
          label: typeof args.label === 'string' ? args.label : undefined,
          role: typeof args.role === 'string' ? args.role : undefined,
          reusable: args.reusable !== false,
          containsPerson: args.containsPerson === true,
          createdBy: ctx.adminUserId,
          clientDurationSeconds: typeof args.durationSeconds === 'number' ? args.durationSeconds : null,
        });
        if (!completed.ok) return toolFailure(completed.code, completed.detail ?? completed.code);
        await writeAdminMcpAudit(ctx.sql, {
          actorId: ctx.adminUserId,
          entityId: ctx.adminUserId,
          action: 'mcp.referenceAsset.upload',
          details: { assetId: completed.asset.id, kind: completed.asset.kind, role: completed.asset.role },
        });
        return toolSuccess({ ok: true, asset: completed.asset, deduplicated: completed.deduplicated });
      }

      const rawB64 = typeof args.dataBase64 === 'string' ? args.dataBase64.trim() : '';
      if (!rawB64) return toolFailure('invalid', 'dataBase64 is required for mode="base64".');
      const cleanedB64 = rawB64.replace(/^data:[^;]+;base64,/i, '');
      const bytes = new Uint8Array(Buffer.from(cleanedB64, 'base64'));
      const stored = await storeStudioReferenceBytes(ctx.sql, ctx.store, {
        label: typeof args.label === 'string' ? args.label : 'MCP Reference Asset',
        role: typeof args.role === 'string' ? args.role : undefined,
        reusable: args.reusable !== false,
        containsPerson: args.containsPerson === true,
        createdBy: ctx.adminUserId,
        bytes,
        clientDurationSeconds: typeof args.durationSeconds === 'number' ? args.durationSeconds : null,
      });
      if (!stored.ok) return toolFailure(stored.code, stored.detail ?? stored.code);
      await writeAdminMcpAudit(ctx.sql, {
        actorId: ctx.adminUserId,
        entityId: ctx.adminUserId,
        action: 'mcp.referenceAsset.upload',
        details: { assetId: stored.asset.id, kind: stored.asset.kind, role: stored.asset.role },
      });
      return toolSuccess({ ok: true, asset: stored.asset, deduplicated: stored.deduplicated });
    }

    case 'admin_compile_template': {
      const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
      if (!prompt) return toolFailure('invalid', 'prompt is required.');
      const medium: TemplateMedium = args.medium === 'image' ? 'image' : 'video';
      const look = args.look === 'female' || args.look === 'male' ? args.look : 'any';
      const fixedIds = Array.isArray(args.fixedReferenceIds)
        ? args.fixedReferenceIds.filter((x): x is string => typeof x === 'string')
        : [];
      const assetsLoaded = await loadValidatedAssetsForIds(ctx.sql, fixedIds);
      if (!assetsLoaded.ok) return toolFailure('invalid', assetsLoaded.message);

      const garmentSlots = assetsLoaded.items.map((item, idx) => ({
        name: `ref_${idx + 1}`,
        asset: item.assetId,
        role: (item.role === 'product' || item.role === 'scene' ? item.role : 'look') as 'look' | 'product',
      }));
      const garmentMode =
        args.garmentMode === 'grey_masked_direct' || args.garmentMode === 'two_panel_sheet'
          ? args.garmentMode
          : undefined;
      const compiled = await compileMakerTemplateViaServer({
        medium,
        look,
        prompt,
        modelPreference: typeof args.model === 'string' ? args.model : 'auto',
        ...(typeof args.title === 'string' ? { title: args.title } : {}),
        ...(typeof args.titleKo === 'string' ? { titleKo: args.titleKo } : {}),
        ...(typeof args.durationSeconds === 'number' ? { durationSeconds: args.durationSeconds } : {}),
        ...(typeof args.aspect === 'string' ? { aspect: args.aspect } : {}),
        garmentSlots,
        ...(garmentMode ? { garmentMode } : {}),
      });
      if (!compiled.ok) {
        return toolFailure(compiled.code, compiled.message);
      }
      return toolSuccess({
        ok: true,
        model: compiled.model,
        draft: {
          title: compiled.draft.title,
          titleKo: compiled.draft.titleKo,
          medium: compiled.draft.medium,
          look: compiled.draft.look,
          engine: compiled.draft.engine,
          engineMode: compiled.draft.engineMode,
          promptText: compiled.draft.promptText,
          recipe: compiled.draft.recipe,
          fixedReferenceIds: fixedIds,
        },
      });
    }

    case 'admin_validate_template_draft': {
      const parsedDraft = TemplateCopilotDraftSchema.safeParse(args);
      if (!parsedDraft.success) {
        return toolFailure('invalid', parsedDraft.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
      }
      const draft = parsedDraft.data;
      if (draft.engine === 'auto') {
        const draftMedium = draft.medium ?? 'video';
        draft.engine = resolveAutoTemplateEngine({
          medium: draftMedium,
          selection: 'auto',
          durationSeconds: draft.runtimeSeconds ?? undefined,
          promptHint: draft.promptText,
        }).engine;
      }
      const assetsLoaded = await loadValidatedAssetsForIds(ctx.sql, draft.fixedReferenceIds ?? []);
      if (!assetsLoaded.ok) return toolFailure('invalid', assetsLoaded.message);

      const postCheck = await validatePostProcessInput(ctx.sql, draft.postProcessSpec);
      if (!postCheck.ok) return toolFailure('invalid', postCheck.message);

      const validation = validateCopilotDraft({
        draft,
        attachedReferences: assetsLoaded.items,
      });
      const slotPlan = computeTemplateReferenceSlots({
        cast: draft.cast ?? 'solo',
        items: assetsLoaded.items,
      });
      return toolSuccess({ ok: validation.ok, validation, slotPlan });
    }

    case 'admin_create_template_draft': {
      const parsedDraft = TemplateCopilotDraftSchema.safeParse(args);
      if (!parsedDraft.success) {
        return toolFailure('invalid', parsedDraft.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
      }
      const draft = parsedDraft.data;
      let title = draft.title?.trim() ?? '';
      let titleKo = draft.titleKo?.trim() ?? '';
      const promptText = draft.promptText?.trim() ?? '';
      if ((title.length >= 3 || titleKo.length >= 1) && (!title || !titleKo) && studioGeminiConfig(process.env)) {
        const tr = await translateFormatTitle(title || titleKo).catch(() => null);
        if (tr?.ok) {
          if (!title && tr.titleEn.trim()) title = tr.titleEn.trim();
          if (!titleKo && tr.titleKo.trim()) titleKo = tr.titleKo.trim();
        }
      }
      if (title.length < 3 || !titleKo || promptText.length < 10) {
        return toolFailure('invalid', 'title (>= 3 chars), titleKo, and promptText (>= 10 chars) are required.');
      }

      const medium: TemplateMedium = draft.medium ?? 'video';
      const cast: TemplateCast = draft.cast ?? 'solo';
      const rawEngine = draft.engine ?? 'auto';
      const aspectDefault = draft.aspectDefault ?? (medium === 'video' ? '9:16' : '3:4');
      const runtimeSeconds = medium === 'video' ? (draft.runtimeSeconds ?? 5) : null;
      const engine =
        rawEngine === 'auto'
          ? resolveAutoTemplateEngine({
              medium,
              selection: 'auto',
              durationSeconds: runtimeSeconds ?? undefined,
              promptHint: promptText,
            }).engine
          : rawEngine;

      const coreErr = validatePromptCore({
        promptText,
        medium,
        cast,
        engine,
        aspectDefault,
        runtimeSeconds,
      });
      if (coreErr) return toolFailure('invalid', coreErr);

      const assetsLoaded = await loadValidatedAssetsForIds(ctx.sql, draft.fixedReferenceIds ?? []);
      if (!assetsLoaded.ok) return toolFailure('invalid', assetsLoaded.message);

      if (assetsLoaded.items.length > 0) {
        const refCheck = validatePromptFixedReferences({
          medium,
          cast,
          engine,
          promptText,
          items: assetsLoaded.items,
        });
        if (!refCheck.ok) return toolFailure('invalid', refCheck.errors.join('; '));
      }

      const postCheck = await validatePostProcessInput(ctx.sql, draft.postProcessSpec);
      if (!postCheck.ok) return toolFailure('invalid', postCheck.message);

      const wantsMaker = Boolean(draft.companyMakerId || draft.companyMakerHandle);
      const companyMaker = wantsMaker
        ? await resolveCompanyMaker(ctx.sql, { userId: draft.companyMakerId, handle: draft.companyMakerHandle })
        : null;
      if (wantsMaker && !companyMaker) {
        return toolFailure('invalid', 'Active company-payout maker not found.');
      }

      const id = randomUUID();
      const baseSlug = slugify(draft.slug ?? title, `draft-${id.slice(0, 8)}`);
      const slug = await freeSlugForDraft(ctx.sql, baseSlug);
      const useCase = draft.useCase && draft.useCase.length > 0 ? draft.useCase : ['brand-ad'];
      const textVisibility = draft.textVisibility ?? 'pro';

      const resolvedPrices = resolveTemplatePricesOrRefuse(
        {
          priceKrw: draft.suggestedPriceKrw ?? 0,
          priceCents: draft.suggestedPriceCents ?? 0,
          price1080Krw: draft.suggestedPrice1080Krw ?? 0,
          price1080Cents: draft.suggestedPrice1080Cents ?? 0,
        },
        {
          medium,
          engine,
          runtimeSeconds,
          aspectDefault,
          referenceVideoSeconds: totalReferenceVideoSeconds(assetsLoaded.items),
        },
      );
      if (!resolvedPrices.ok) return toolFailure('invalid', resolvedPrices.detail);

      await insertPrompt(ctx.sql, {
        id,
        slug,
        source: 'yagi',
        authorId: companyMaker?.userId ?? null,
        authorHandle: companyMaker?.publicProfile ? companyMaker.handle : null,
        status: 'pending',
        models: [engine],
        title,
        titleKo,
        promptText,
        processMd: draft.processMd ?? null,
        processMdKo: draft.processMdKo ?? null,
        textVisibility,
        media: null,
        useCase,
        featured: false,
        medium,
        cast,
        priceCents: resolvedPrices.prices.priceCents,
        priceKrw: resolvedPrices.prices.priceKrw,
        price1080Cents: resolvedPrices.prices.price1080Cents,
        price1080Krw: resolvedPrices.prices.price1080Krw,
        runtimeSeconds,
        engine,
        aspectDefault,
        publishedAt: null,
      });

      if (draft.look && draft.look !== 'any' && (await promptLookSchemaReady(ctx.sql))) {
        await setPromptLook(ctx.sql, id, toTemplateAudience(draft.look));
      }
      if (assetsLoaded.bindings.length > 0) {
        await replacePromptReferences(ctx.sql, id, assetsLoaded.bindings);
      }
      if (postCheck.spec) {
        await savePromptPostProcessSpec(ctx.sql, id, postCheck.spec);
      }

      await writeAdminMcpAudit(ctx.sql, {
        actorId: ctx.adminUserId,
        entityId: id,
        action: 'mcp.prompt.createDraft',
        details: {
          slug,
          medium,
          cast,
          engine,
          authorId: companyMaker?.userId ?? null,
          authorHandle: companyMaker?.handle ?? null,
          textVisibility,
          refCount: assetsLoaded.bindings.length,
          postProcess: Boolean(postCheck.spec?.enabled),
        },
      });

      let autoQcInfo: { autoJobId: string; renderId: string } | null = null;
      if (templateAutoQcEnabled()) {
        try {
          const enq = await enqueueAutoQcForPrompt(
            { sql: ctx.sql, store: ctx.store },
            { promptId: id, triggerSource: 'prompt_create' },
          );
          if (enq.ok) {
            autoQcInfo = { autoJobId: enq.autoJobId, renderId: enq.renderId };
            if (!enq.deduplicated) {
              void runLiveRenderPass(ctx.sql, { jobId: enq.renderId, limit: 1 }).catch(() => {});
            }
          }
        } catch {
          // Best-effort only.
        }
      }

      return toolSuccess({
        ok: true,
        id,
        slug,
        status: 'pending',
        authorId: companyMaker?.userId ?? null,
        authorHandle: companyMaker?.publicProfile ? companyMaker.handle : null,
        textVisibility,
        adminEditUrl: `${ctx.origin}/admin/prompts/${id}`,
        ...(autoQcInfo ? { autoQcJobId: autoQcInfo.autoJobId, autoQcRenderId: autoQcInfo.renderId } : {}),
      });
    }

    case 'admin_update_template_draft': {
      const id = typeof args.id === 'string' ? args.id.trim() : '';
      const existing = id ? await loadPromptById(ctx.sql, id) : null;
      if (!existing || existing.deletedAt || existing.purgedAt) return toolFailure('not_found', 'Template not found.');

      const { id: _ignoreId, ...rest } = args;
      const parsedDraft = TemplateCopilotDraftSchema.safeParse(rest);
      if (!parsedDraft.success) {
        return toolFailure('invalid', parsedDraft.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
      }
      const patch = parsedDraft.data;
      if (
        existing.status === 'published' &&
        (patch.suggestedPriceCents !== undefined || patch.suggestedPriceKrw !== undefined)
      ) {
        return toolFailure('price_locked', 'Prices on published templates cannot be modified over MCP.');
      }

      const medium = patch.medium ?? existing.medium;
      const cast = patch.cast ?? existing.cast;
      const aspectDefault = patch.aspectDefault ?? existing.aspectDefault;
      const runtimeSeconds = medium === 'video' ? (patch.runtimeSeconds ?? existing.runtimeSeconds) : null;
      const promptText = patch.promptText ?? existing.promptText;
      const engine =
        patch.engine === 'auto'
          ? resolveAutoTemplateEngine({
              medium,
              selection: 'auto',
              durationSeconds: runtimeSeconds ?? undefined,
              promptHint: promptText,
            }).engine
          : (patch.engine ?? existing.engine);

      const coreErr = validatePromptCore({
        promptText,
        medium,
        cast,
        engine,
        aspectDefault,
        runtimeSeconds,
      });
      if (coreErr) return toolFailure('invalid', coreErr);

      let assetsToBind: FixedReferenceBindingInput[] | null = null;
      let loadedRefItems: Array<{ kind: StudioRefKind; durationSeconds: number | null }> | null = null;
      if (patch.fixedReferenceIds !== undefined) {
        const loaded = await loadValidatedAssetsForIds(ctx.sql, patch.fixedReferenceIds);
        if (!loaded.ok) return toolFailure('invalid', loaded.message);
        if (loaded.items.length > 0) {
          const refCheck = validatePromptFixedReferences({
            medium,
            cast,
            engine,
            promptText,
            items: loaded.items,
          });
          if (!refCheck.ok) return toolFailure('invalid', refCheck.errors.join('; '));
        }
        assetsToBind = loaded.bindings;
        loadedRefItems = loaded.items;
      }

      let postSpecToSave: PostProcessSpec | null | undefined;
      if ('postProcessSpec' in rest) {
        const postCheck = await validatePostProcessInput(ctx.sql, patch.postProcessSpec);
        if (!postCheck.ok) return toolFailure('invalid', postCheck.message);
        postSpecToSave = postCheck.spec;
      }

      const wantsMakerChange = 'companyMakerId' in rest || 'companyMakerHandle' in rest;
      const linkedFormat = (wantsMakerChange || patch.textVisibility !== undefined)
        ? await hasLinkedPlatformFormat(ctx.sql, existing.id)
        : false;
      if (patch.textVisibility !== undefined && linkedFormat && patch.textVisibility !== 'hidden') {
        return toolFailure('format_locked', 'Templates linked to a maker format must keep textVisibility="hidden".');
      }

      let nextAuthorId: string | null | undefined;
      let nextAuthorHandle: string | null = existing.authorHandle;
      if (wantsMakerChange) {
        if (linkedFormat) {
          return toolFailure('format_locked', 'Cannot reassign author on a template linked to a maker format.');
        }
        const clearing =
          (patch.companyMakerId === null || patch.companyMakerHandle === null) &&
          !(typeof patch.companyMakerId === 'string' && patch.companyMakerId.length > 0) &&
          !(typeof patch.companyMakerHandle === 'string' && patch.companyMakerHandle.length > 0);
        if (clearing) {
          nextAuthorId = null;
          nextAuthorHandle = null;
        } else {
          const maker = await resolveCompanyMaker(ctx.sql, {
            userId: patch.companyMakerId,
            handle: patch.companyMakerHandle,
          });
          if (!maker) {
            return toolFailure('invalid', 'Active company-payout maker not found.');
          }
          nextAuthorId = maker.userId;
          nextAuthorHandle = maker.publicProfile ? maker.handle : null;
        }
      }
      const nextTextVisibility = patch.textVisibility ?? existing.textVisibility;

      const existingRecipe = await loadTemplateRecipe(ctx.sql, existing.id);
      const refsReady = await studioReferencesSchemaReady(ctx.sql);
      const existingFixedRefs = refsReady ? await listPromptReferences(ctx.sql, existing.id) : [];
      const beforeSnapshot = promptVersionSnapshotInput({
        row: existing,
        recipe: existingRecipe,
        fixedReferences: existingFixedRefs,
      });
      const refVideoSeconds = existingRecipe
        ? 0
        : loadedRefItems !== null
          ? totalReferenceVideoSeconds(loadedRefItems)
          : totalReferenceVideoSeconds(existingFixedRefs);

      let pricePatch: {
        priceKrw?: number;
        priceCents?: number;
        price1080Krw?: number;
        price1080Cents?: number;
      } = {};
      if (existing.status !== 'published') {
        const wantsZeroClear =
          (patch.suggestedPriceKrw !== undefined || patch.suggestedPriceCents !== undefined) &&
          (patch.suggestedPriceKrw ?? 0) <= 0 &&
          (patch.suggestedPriceCents ?? 0) <= 0;
        if ((patch.suggestedPriceKrw !== undefined || patch.suggestedPriceCents !== undefined) && !wantsZeroClear) {
          pricePatch = {
            ...(patch.suggestedPriceKrw !== undefined ? { priceKrw: patch.suggestedPriceKrw } : {}),
            ...(patch.suggestedPriceCents !== undefined
              ? { priceCents: patch.suggestedPriceCents }
              : patch.suggestedPriceKrw !== undefined && patch.suggestedPriceKrw > 0
                ? { priceCents: centsForKrw(patch.suggestedPriceKrw) }
                : {}),
          };
        } else if (wantsZeroClear || (existing.priceKrw === 0 && existing.priceCents === 0)) {
          const auto = computeAutoTemplatePrices({
            medium,
            engine,
            runtimeSeconds,
            aspectDefault,
            referenceVideoSeconds: refVideoSeconds,
            recipe: existingRecipe,
          });
          if (auto) {
            pricePatch = {
              priceKrw: auto.priceKrw,
              priceCents: auto.priceCents,
              price1080Krw: auto.price1080Krw,
              price1080Cents: auto.price1080Cents,
            };
          }
        }
      }

      const resultingFloorCheck = checkTemplatePriceFloor(
        {
          priceKrw: pricePatch.priceKrw ?? existing.priceKrw,
          price1080Krw: pricePatch.price1080Krw ?? existing.price1080Krw,
        },
        {
          medium,
          engine,
          runtimeSeconds,
          aspectDefault,
          referenceVideoSeconds: refVideoSeconds,
          recipe: existingRecipe,
        },
      );
      if (!resultingFloorCheck.ok) {
        return toolFailure('invalid', resultingFloorCheck.detail);
      }

      await updatePrompt(ctx.sql, {
        id: existing.id,
        slug: existing.slug,
        title: patch.title ?? existing.title,
        titleKo: patch.titleKo ?? existing.titleKo,
        promptText,
        processMd: patch.processMd !== undefined ? patch.processMd : existing.processMd,
        processMdKo: patch.processMdKo !== undefined ? patch.processMdKo : existing.processMdKo,
        sourceUrl: existing.sourceUrl,
        useCase: patch.useCase ?? existing.useCase,
        ...(nextAuthorId !== undefined ? { authorId: nextAuthorId } : {}),
        authorHandle: nextAuthorHandle,
        textVisibility: nextTextVisibility,
        featured: existing.featured,
        models: existing.models,
        medium,
        cast,
        runtimeSeconds,
        engine,
        aspectDefault,
        ...pricePatch,
      });

      if (patch.look && (await promptLookSchemaReady(ctx.sql))) {
        await setPromptLook(ctx.sql, existing.id, toTemplateAudience(patch.look));
      }
      if (assetsToBind !== null) {
        await replacePromptReferences(ctx.sql, existing.id, assetsToBind);
      }
      if (postSpecToSave !== undefined) {
        await savePromptPostProcessSpec(ctx.sql, existing.id, postSpecToSave);
      }

      const nextTitle = patch.title ?? existing.title;
      const nextTitleKo = patch.titleKo ?? existing.titleKo;
      const afterFixedRefs = assetsToBind !== null && refsReady ? await listPromptReferences(ctx.sql, existing.id) : existingFixedRefs;
      const afterSnapshot = buildGenerationSnapshot({
        versionNumber: beforeSnapshot.versionNumber,
        title: nextTitle,
        titleKo: nextTitleKo,
        promptText,
        medium,
        engine,
        runtimeSeconds,
        aspectDefault,
        recipe: existingRecipe,
        fixedReferences: afterFixedRefs,
        postProcessSpec: postSpecToSave !== undefined ? postSpecToSave : (existing.postProcessSpec ?? null),
      });
      const versionResult = await recordPromptVersionOnEdit(ctx.sql, {
        promptId: existing.id,
        before: beforeSnapshot,
        after: afterSnapshot,
        actorId: ctx.adminUserId,
      });

      await writeAdminMcpAudit(ctx.sql, {
        actorId: ctx.adminUserId,
        entityId: existing.id,
        action: 'mcp.prompt.updateDraft',
        details: {
          slug: existing.slug,
          status: existing.status,
          versionNumber: versionResult.versionNumber,
          ...(nextAuthorId !== undefined ? { authorId: nextAuthorId, authorHandle: nextAuthorHandle } : {}),
          textVisibility: nextTextVisibility,
        },
      });

      return toolSuccess({
        ok: true,
        id: existing.id,
        slug: existing.slug,
        status: existing.status,
        versionNumber: versionResult.versionNumber,
        authorId: nextAuthorId !== undefined ? nextAuthorId : existing.authorId,
        authorHandle: nextAuthorHandle,
        textVisibility: nextTextVisibility,
        adminEditUrl: `${ctx.origin}/admin/prompts/${existing.id}`,
      });
    }

    default:
      return toolFailure('unknown_tool', `Unknown admin tool: ${toolName}`);
  }
}

async function handleSingleAdminRpc(
  ctx: AdminMcpContext,
  msg: unknown,
): Promise<JsonRpcResponse | null> {
  if (!msg || typeof msg !== 'object') {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
  }
  const req = msg as Partial<JsonRpcRequest>;
  if (req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
    return {
      jsonrpc: '2.0',
      id: (req.id as string | number | null | undefined) ?? null,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 envelope' },
    };
  }

  const isNotification = req.id === undefined;
  const id = (req.id as string | number | null) ?? null;
  const params = req.params && typeof req.params === 'object' ? (req.params as Record<string, unknown>) : {};

  if (isNotification || req.method.startsWith('notifications/')) {
    return null;
  }

  switch (req.method) {
    case 'initialize': {
      const clientProto = typeof params.protocolVersion === 'string' ? params.protocolVersion : MCP_PROTOCOL_VERSION;
      const negotiated = clientProto === '2024-11-05' ? '2024-11-05' : MCP_PROTOCOL_VERSION;
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: negotiated,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
          },
          serverInfo: {
            name: 'twings-admin',
            version: '1.0.0',
          },
        },
      };
    }

    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };

    case 'tools/list':
      return { jsonrpc: '2.0', id, result: { tools: ADMIN_MCP_TOOL_DEFINITIONS } };

    case 'tools/call': {
      const toolName = typeof params.name === 'string' ? params.name : '';
      const toolArgs =
        params.arguments && typeof params.arguments === 'object'
          ? (params.arguments as Record<string, unknown>)
          : {};
      if (!toolName) {
        return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Missing tool name' } };
      }
      const result = await callAdminMcpTool(ctx, toolName, toolArgs);
      return { jsonrpc: '2.0', id, result };
    }

    case 'resources/list':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          resources: [
            {
              uri: 'twings://admin/guidelines/sota',
              name: 'TWINGS Admin Template Authoring SOTA Guidelines',
              description: 'Prompt limits, @Image/@Video/@Audio slot rules, styling/lock headers, and logo/subtitle post-process schema.',
              mimeType: 'text/markdown',
            },
          ],
        },
      };

    case 'resources/read': {
      const uri = typeof params.uri === 'string' ? params.uri.trim() : '';
      if (uri === 'twings://admin/guidelines/sota') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            contents: [{ uri, mimeType: 'text/markdown', text: ADMIN_SOTA_GUIDELINES_TEXT }],
          },
        };
      }
      return { jsonrpc: '2.0', id, error: { code: -32002, message: 'Resource not found' } };
    }

    default:
      return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${req.method}` } };
  }
}

export async function dispatchAdminMcpJsonRpc(
  ctx: AdminMcpContext,
  body: unknown,
): Promise<{ kind: 'accepted' } | { kind: 'json'; payload: JsonRpcResponse | JsonRpcResponse[] }> {
  if (Array.isArray(body)) {
    if (body.length === 0 || body.length > 20) {
      return {
        kind: 'json',
        payload: { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid batch size' } },
      };
    }
    const answers: JsonRpcResponse[] = [];
    for (const item of body) {
      const res = await handleSingleAdminRpc(ctx, item);
      if (res) answers.push(res);
    }
    if (answers.length === 0) return { kind: 'accepted' };
    return { kind: 'json', payload: answers };
  }

  const res = await handleSingleAdminRpc(ctx, body);
  if (!res) return { kind: 'accepted' };
  return { kind: 'json', payload: res };
}
