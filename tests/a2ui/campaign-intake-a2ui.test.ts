import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { A2UI_PROTOCOL_VERSION, A2uiMessageSchema, getByPointer } from '@/lib/a2ui/protocol';
import { applyA2uiMessages, createInitialA2uiState } from '@/lib/a2ui/reducer';
import {
  CAMPAIGN_CURATED_FORMATS,
  CAMPAIGN_DIRECTOR_SURFACE_ID,
  buildCampaignIntakeSurface,
  compileProjectCreatePayloadFromA2ui,
  extractCampaignPatchFromText,
} from '@/lib/a2ui/surfaces/campaign-intake';
import { enrichCampaignWithDirector } from '@/lib/a2ui/director/provider';
import { APPROVED_VIRAL_RESET_MEDIA_FILES } from '@/lib/brands/workspace/ops-home-model';

const ORG = 'a0000000-0000-4000-8000-0000000000b1';
const REQ = 'b0000000-0000-4000-8000-0000000000b2';

describe('Native A2UI v0.9 Campaign Intake Protocol & Director', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('produces schema-valid A2UI v0.9 createSurface, updateComponents, and updateDataModel messages', () => {
    const messages = buildCampaignIntakeSurface({
      locale: 'ko',
      intent: 'viral_launch',
      organizationName: '테스트 브랜드',
      defaultContactValue: 'brand@example.com',
    });

    expect(messages.length).toBe(3);
    for (const m of messages) {
      expect(A2uiMessageSchema.parse(m).version).toBe('0.9');
    }

    const state = applyA2uiMessages(createInitialA2uiState(), messages, 'server');
    const surface = state.surfaces[CAMPAIGN_DIRECTOR_SURFACE_ID];
    expect(surface).toBeDefined();
    expect(surface?.rejectedComponents).toEqual([]);
    expect(surface?.componentOrder).toEqual([
      'starter_bar',
      'step_goal_template',
      'step_channel_volume',
      'step_budget_schedule',
      'step_approval_mode',
      'summary_card',
    ]);
    expect(getByPointer(surface!.dataModel, '/brief/channels')).toEqual(['instagram_reels', 'tiktok']);
    expect(getByPointer(surface!.dataModel, '/brief/selectionMode')).toBe('brand_picks');
    expect(getByPointer(surface!.dataModel, '/brief/budgetBand')).toBe('undecided');
    expect(getByPointer(surface!.dataModel, '/brief/dueOn')).toBeNull();
    expect(getByPointer(surface!.dataModel, '/brief/title')).not.toBe(
      getByPointer(surface!.dataModel, '/brief/summary'),
    );
  });

  it('keeps promptText blank when idle and separates extracted title from summary and promptText', () => {
    const idleMsgs = buildCampaignIntakeSurface({ locale: 'ko', organizationName: '아뜰리에' });
    const idleState = applyA2uiMessages(createInitialA2uiState(), idleMsgs, 'server');
    const idleModel = idleState.surfaces[CAMPAIGN_DIRECTOR_SURFACE_ID]!;
    expect(getByPointer(idleModel.dataModel, '/brief/promptText')).toBe('');

    const rawPrompt = '신제품 립 세럼 론칭에 맞춰 90년대 인터뷰 느낌으로 인스타그램 릴스 25편 진행하고 싶습니다.';
    const promptMsgs = buildCampaignIntakeSurface({ locale: 'ko', promptText: rawPrompt });
    const promptState = applyA2uiMessages(createInitialA2uiState(), promptMsgs, 'server');
    const s2 = promptState.surfaces[CAMPAIGN_DIRECTOR_SURFACE_ID]!;
    const title = getByPointer(s2.dataModel, '/brief/title');
    const summary = getByPointer(s2.dataModel, '/brief/summary');
    expect(title).not.toBe(rawPrompt);
    expect(title).not.toBe(summary);
  });

  it('rejects unknown/unwhitelisted components safely without crashing the surface', () => {
    const base = buildCampaignIntakeSurface({ locale: 'ko' });
    let state = applyA2uiMessages(createInitialA2uiState(), base, 'server');

    state = applyA2uiMessages(
      state,
      [
        {
          version: '0.9',
          type: 'updateComponents',
          surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
          components: [{ id: 'evil_widget', component: 'ArbitraryHtmlWidget', html: '<script>alert(1)</script>' }],
        },
      ],
      'director',
    );

    const surface = state.surfaces[CAMPAIGN_DIRECTOR_SURFACE_ID]!;
    expect(surface.components.evil_widget).toBeUndefined();
    expect(surface.rejectedComponents).toContain('ArbitraryHtmlWidget');
  });

  it('preserves user-touched paths against delayed director patches', () => {
    const base = buildCampaignIntakeSurface({ locale: 'ko', intent: 'viral_launch' });
    let state = applyA2uiMessages(createInitialA2uiState(), base, 'server');

    state = applyA2uiMessages(
      state,
      [
        {
          version: '0.9',
          type: 'updateDataModel',
          surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
          path: '/brief/quantity',
          value: 80,
        },
        {
          version: '0.9',
          type: 'updateDataModel',
          surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
          path: '/brief/selectionMode',
          value: 'studio_picks',
        },
      ],
      'user',
    );

    state = applyA2uiMessages(
      state,
      [
        {
          version: '0.9',
          type: 'updateDataModel',
          surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
          path: '/brief/quantity',
          value: 20,
        },
        {
          version: '0.9',
          type: 'updateDataModel',
          surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
          path: '/brief/budgetBand',
          value: '1000_3000',
        },
      ],
      'director',
    );

    const surface = state.surfaces[CAMPAIGN_DIRECTOR_SURFACE_ID]!;
    expect(getByPointer(surface.dataModel, '/brief/quantity')).toBe(80);
    expect(getByPointer(surface.dataModel, '/brief/selectionMode')).toBe('studio_picks');
    expect(getByPointer(surface.dataModel, '/brief/budgetBand')).toBe('1000_3000');
  });

  it('restricts extracted channels strictly to IG Reels & TikTok and handles brand_owned & studio_picks', () => {
    const patch = extractCampaignPatchFromText(
      '직접 만든 템플릿으로 틱톡 50편 캠페인을 열고, 유튜브랑 엑스는 빼고 TWINGS 팀이 알아서 승인해 주세요. 예산 1500만원.',
    );
    expect(patch.templateRoute).toBe('brand_owned');
    expect(patch.channels).toEqual(['tiktok']);
    expect(patch.quantity).toBe(50);
    expect(patch.selectionMode).toBe('studio_picks');
    expect(patch.budgetBand).toBe('1000_3000');

    const msgs = buildCampaignIntakeSurface({
      locale: 'ko',
      promptText: '90년대 인터뷰 느낌으로 인스타 릴스 25편, 브랜드 직접 승인, 500만원',
      defaultContactValue: 'ops@brand.example',
    });
    const state = applyA2uiMessages(createInitialA2uiState(), msgs, 'server');
    const compiled = compileProjectCreatePayloadFromA2ui({
      organizationId: ORG,
      requestId: REQ,
      dataModel: state.surfaces[CAMPAIGN_DIRECTOR_SURFACE_ID]!.dataModel,
      locale: 'ko',
    });
    expect(compiled.ok).toBe(true);
    if (compiled.ok) {
      expect(compiled.payload.productionMode).toBe('creator');
      expect((compiled.payload.intakeBrief as { deliverables: { channels: string[]; quantity: number } }).deliverables.channels).toEqual([
        'instagram_reels',
      ]);
      expect((compiled.payload.intakeBrief as { deliverables: { quantity: number } }).deliverables.quantity).toBe(25);
      expect((compiled.payload.intakeBrief as { campaign: { selectionMode: string } }).campaign.selectionMode).toBe('brand_picks');
    }
  });

  it('falls back cleanly to deterministic A2UI patches on Gemini timeout or error and strips Morphic assets', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    vi.stubEnv('A2UI_DIRECTOR_MODE', '');
    const failingFetch: typeof fetch = async () => {
      throw new Error('network_timeout');
    };

    const result = await enrichCampaignWithDirector({
      promptText: '사쿠란보 스타일로 틱톡 40편, TWINGS 팀 일임 승인으로 진행하고 싶어요',
      locale: 'ko',
      fetchImpl: failingFetch,
      timeoutMs: 250,
    });

    expect(A2UI_PROTOCOL_VERSION).toBe('a2ui/v0.9');
    expect(result.source).toBe('deterministic');
    expect(result.patch.formatId).toBe('sakuranbo');
    expect(result.patch.channels).toEqual(['tiktok']);
    expect(result.patch.quantity).toBe(40);
    expect(result.patch.selectionMode).toBe('studio_picks');
    expect(result.messages.every((m) => m.type === 'updateDataModel')).toBe(true);

    // Ensure zero Morphic branding in curated format URLs/titles
    for (const fmt of CAMPAIGN_CURATED_FORMATS) {
      expect(fmt.videoUrl).not.toMatch(/morphic/i);
      expect(fmt.posterUrl).not.toMatch(/morphic/i);
      expect(fmt.ko.title + fmt.ko.summary).not.toMatch(/A2UI|Gemini|Slack|Morphic|브랜더진/i);
    }

    // Ensure every viral reset media asset exists cleanly on disk under public/
    for (const relPath of APPROVED_VIRAL_RESET_MEDIA_FILES) {
      const fullPath = path.join(process.cwd(), 'public', relPath.replace(/^\//, ''));
      expect(fs.existsSync(fullPath), `Missing public media file: ${relPath}`).toBe(true);
    }
  });
});
