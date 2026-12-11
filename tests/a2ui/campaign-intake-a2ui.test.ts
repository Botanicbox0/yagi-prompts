import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { A2UI_PROTOCOL_VERSION, A2uiMessageSchema, getByPointer } from '@/lib/a2ui/protocol';
import { applyA2uiMessages, createInitialA2uiState } from '@/lib/a2ui/reducer';
import {
  CAMPAIGN_CURATED_FORMATS,
  CAMPAIGN_DIRECTOR_SURFACE_ID,
  buildCampaignIntakeSurface,
  buildNextQuickReplies,
  compileProjectCreatePayloadFromA2ui,
  extractCampaignPatchFromText,
} from '@/lib/a2ui/surfaces/campaign-intake';
import {
  clearIntakeDraft,
  readIntakeDraft,
  writeIntakeDraft,
} from '@/lib/a2ui/intake-draft';
import { allowDirectorRequest, resetDirectorRateLimitForTest } from '@/lib/a2ui/director/rate-limit';
import {
  buildDirectorTurnPayload,
  formatFileExtBadge,
  sanitizePolicyMessages,
} from '@/components/a2ui/campaign-intake-flow';
import { IntakeBriefSummary } from '@/components/brand-workspace/intake-brief-summary';
import { enrichCampaignWithDirector } from '@/lib/a2ui/director/provider';
import {
  IntakeBriefSchema,
  extractIntakeSuggestions,
  extractTextFromBriefFile,
} from '@/lib/brands/workspace/intake-brief';
import { APPROVED_VIRAL_RESET_MEDIA_FILES } from '@/lib/brands/workspace/ops-home-model';
import { campaignIntakeV2En, campaignIntakeV2Ko } from '@/messages/campaign-intake-v2';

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
    expect(result.messages.some((m) => m.type === 'updateDataModel')).toBe(true);
    expect(result.messages.some((m) => m.type === 'updateComponents')).toBe(true);
    expect(typeof result.reply).toBe('string');
    expect(result.reply.length).toBeGreaterThan(0);
    expect(Array.isArray(result.quickReplies)).toBe(true);
    expect(result.quickReplies.length).toBeGreaterThan(0);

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

  it('handles multi-turn chat history, currentBrief, multimodal attachments, and emits ChatQuickReplies component', async () => {
    const particlePatch = extractCampaignPatchFromText('수량을 50편으로 늘려주세요');
    expect(particlePatch.quantity).toBe(50);

    vi.stubEnv('A2UI_DIRECTOR_MODE', 'deterministic');

    const result = await enrichCampaignWithDirector({
      promptText: '릴스 위주로 예산은 500만~1,000만 원 사이로 맞추고 싶어요.',
      locale: 'ko',
      history: [{ role: 'assistant', text: '포맷을 선택해 주세요.' }],
      currentBrief: {
        intent: 'viral_launch',
        templateRoute: 'twings_curated',
        formatId: 'interview_90s',
        channels: ['instagram_reels', 'tiktok'],
        quantity: 20,
      },
      attachments: [
        {
          name: 'brand-guide.pdf',
          mime: 'application/pdf',
          sizeBytes: 18400,
          extractedText: '가을 수분 세럼 론칭 브리프',
        },
        {
          name: 'bgm-sample.mp3',
          mime: 'audio/mpeg',
          sizeBytes: 420000,
        },
      ],
    });

    expect(result.source).toBe('deterministic');
    expect(result.reply).toContain('brand-guide.pdf');
    expect(result.reply).toContain('bgm-sample.mp3');
    expect(result.patch.formatId).toBeUndefined();
    expect(result.patch.budgetBand).toBe('500_1000');

    const baseMessages = buildCampaignIntakeSurface({
      locale: 'ko',
      intent: 'viral_launch',
      initialFormat: 'interview_90s',
      organizationName: '테스트 브랜드',
    });
    const state = applyA2uiMessages(
      applyA2uiMessages(createInitialA2uiState(), baseMessages, 'server'),
      result.messages,
      'director',
    );
    const surface = state.surfaces[CAMPAIGN_DIRECTOR_SURFACE_ID];
    expect(surface?.rejectedComponents).toEqual([]);
    expect(getByPointer(surface!.dataModel, '/brief/formatId')).toBe('interview_90s');
    expect(getByPointer(surface!.dataModel, '/brief/budgetBand')).toBe('500_1000');
    const quickRepliesComp = Object.values(surface?.components ?? {}).find((c) => c.component === 'ChatQuickReplies');
    expect(quickRepliesComp).toBeDefined();
  });

  it('strips internal/forbidden terms and view guarantees from model reply and quickReplies', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    vi.stubEnv('A2UI_DIRECTOR_MODE', '');
    const mockedFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      intent: 'viral_launch',
                      templateRoute: 'twings_curated',
                      formatId: 'someones_x',
                      channels: ['instagram_reels'],
                      quantity: 20,
                      budgetBand: '300_500',
                      assistantNote: '인스타그램 릴스 20편 기준으로 정리했습니다.',
                      reply: 'Gemini와 A2UI를 연결해 조회수 보장으로 맞춰드리겠습니다.',
                      quickReplies: [
                        { id: 'bad', label: 'Morphic 로고 유지' },
                        { id: 'good', label: '브랜드 직접 승인' },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );

    const result = await enrichCampaignWithDirector({
      promptText: '인스타그램 릴스 20편 원합니다.',
      locale: 'ko',
      fetchImpl: mockedFetch,
    });

    expect(result.source).toBe('gemini');
    expect(result.reply).not.toMatch(/Gemini|A2UI|조회수\s*보장|Morphic/i);
    expect(result.quickReplies.some((q) => /Morphic/i.test(q.label))).toBe(false);
    expect(result.quickReplies.some((q) => q.label === '브랜드 직접 승인')).toBe(true);
  });

  it('keeps campaign-intake-v2 dictionary aligned with zero hardcoded Hangul in campaign-intake-flow.tsx', () => {
    const collectLeaves = (obj: Record<string, unknown>, prefix = ''): Array<[string, string]> => {
      const entries: Array<[string, string]> = [];
      for (const [k, v] of Object.entries(obj)) {
        const keyPath = prefix ? `${prefix}.${k}` : k;
        if (typeof v === 'string') {
          entries.push([keyPath, v]);
        } else if (v && typeof v === 'object') {
          entries.push(...collectLeaves(v as Record<string, unknown>, keyPath));
        }
      }
      return entries;
    };

    const koLeaves = collectLeaves(campaignIntakeV2Ko as unknown as Record<string, unknown>);
    const enLeaves = collectLeaves(campaignIntakeV2En as unknown as Record<string, unknown>);
    expect(koLeaves.map(([k]) => k)).toEqual(enLeaves.map(([k]) => k));

    const placeholders = (text: string) =>
      [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

    for (let i = 0; i < koLeaves.length; i++) {
      const [keyPath, koVal] = koLeaves[i]!;
      const [, enVal] = enLeaves[i]!;
      expect(koVal.trim().length, `${keyPath} ko non-empty`).toBeGreaterThan(0);
      expect(enVal.trim().length, `${keyPath} en non-empty`).toBeGreaterThan(0);
      expect(placeholders(koVal), `${keyPath} placeholders`).toEqual(placeholders(enVal));
      expect(koVal, `${keyPath} ko forbidden`).not.toMatch(/gemini|a2ui|slack|morphic|브랜더진|조회수\s*보장/i);
      expect(enVal, `${keyPath} en forbidden`).not.toMatch(/gemini|a2ui|slack|morphic|bottleneck/i);
      expect(koVal, `${keyPath} ko 어요체`).not.toMatch(/(?:합니다|습니다|입니다)[.!?…]?$/);
    }

    const flowSrc = fs.readFileSync(path.join(process.cwd(), 'components/a2ui/campaign-intake-flow.tsx'), 'utf8');
    expect(flowSrc).not.toMatch(/[\uac00-\ud7a3]/);
  });

  it('marks only up to 3 inline <=1.4MB attachments as model-inspected and labels overflow as metadata only', async () => {
    vi.stubEnv('A2UI_DIRECTOR_MODE', '');
    vi.stubEnv('GEMINI_API_KEY', 'test-gemini-key');
    let capturedBodyText = '';
    let capturedPartsCount = 0;
    const mockedFetch: typeof fetch = async (_input, init) => {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as {
        contents?: Array<{ parts?: Array<{ text?: string; inlineData?: unknown }> }>;
      };
      const parts = parsed.contents?.[0]?.parts ?? [];
      capturedPartsCount = parts.filter((p) => Boolean(p.inlineData)).length;
      capturedBodyText = parts.find((p) => typeof p.text === 'string')?.text ?? '';
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      intent: 'viral_launch',
                      reply: '',
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const smallPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=';
    const result = await enrichCampaignWithDirector({
      promptText: '이미지 4장 전달해요',
      locale: 'ko',
      attachments: [
        { name: 'img-1.png', mime: 'image/png', sizeBytes: 1024, inlineDataBase64: smallPng },
        { name: 'img-2.png', mime: 'image/png', sizeBytes: 1024, inlineDataBase64: smallPng },
        { name: 'img-3.png', mime: 'image/png', sizeBytes: 1024, inlineDataBase64: smallPng },
        { name: 'img-4.png', mime: 'image/png', sizeBytes: 1024, inlineDataBase64: smallPng },
      ],
      fetchImpl: mockedFetch,
    });

    expect(capturedPartsCount).toBe(3);
    expect(capturedBodyText).toContain('img-3.png (image/png, 1 KB, media provided inline)');
    expect(capturedBodyText).toContain('img-4.png (image/png, 1 KB, filename metadata only — content not readable in chat)');
    expect(result.reply).toContain('4건 중 읽을 수 있는 3건');
  });

  it('clamps >4,000-char extracted docs, >1,200-char history items, >1,600-char prompts, and oversized inline buffers before hitting /api/brand-workspace/campaign-director', async () => {
    const longHangulText = '가나다라마바사아자차카타파하 '.repeat(600); // > 8,400 chars, ~25KB UTF-8
    const bytes = new TextEncoder().encode(longHangulText);
    expect(bytes.byteLength).toBeGreaterThan(24_000);
    const extracted = await extractTextFromBriefFile('long-brief.txt', 'text/plain', bytes);
    expect(extracted.length).toBeGreaterThan(4000);

    const payload = buildDirectorTurnPayload({
      organizationId: '11111111-1111-4111-8111-111111111111',
      locale: 'ko',
      promptText: '가'.repeat(1700),
      surfaceId: 'twings_campaign_director',
      history: [{ role: 'user', text: '나'.repeat(1500) }],
      currentBrief: { intent: 'viral_launch' },
      unsentFiles: [
        {
          name: 'long-brief.txt',
          mime: 'text/plain',
          sizeBytes: bytes.byteLength,
          extractedText: extracted,
        },
        {
          name: 'huge.pdf',
          mime: 'application/pdf',
          sizeBytes: 1_200_000,
          inlineDataBase64: 'A'.repeat(1_450_000),
        },
      ],
    });

    expect(payload.promptText.length).toBe(1600);
    expect(payload.history[0]?.text.length).toBe(1200);
    expect(payload.attachments[0]?.extractedText?.length).toBe(4000);
    expect(payload.attachments[1]?.inlineDataBase64).toBeUndefined();
    expect(formatFileExtBadge('brand-deck.pdf', 'document')).toBe('PDF');
    expect(formatFileExtBadge('shot.mov', 'video')).toBe('MOV');
    expect(formatFileExtBadge('bgm.mp3', 'audio')).toBe('MP3');
    expect(formatFileExtBadge('guide.docx', 'document')).toBe('DOCX');
  });

  it('preserves Latest client message verbatim even when 4 large 4,000-char documents are attached', async () => {
    vi.stubEnv('A2UI_DIRECTOR_MODE', '');
    vi.stubEnv('GEMINI_API_KEY', 'test-gemini-key');
    let capturedBodyText = '';
    const mockedFetch: typeof fetch = async (_input, init) => {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as {
        contents?: Array<{ parts?: Array<{ text?: string }> }>;
      };
      capturedBodyText = parsed.contents?.[0]?.parts?.[0]?.text ?? '';
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify({ intent: 'viral_launch', reply: '확인했어요.' }) }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const marker = '브랜드 핵심 포인트 꼭 반영해 주세요';
    await enrichCampaignWithDirector({
      promptText: marker,
      locale: 'ko',
      attachments: [1, 2, 3, 4].map((n) => ({
        name: `brief-${n}.txt`,
        mime: 'text/plain',
        sizeBytes: 8000,
        extractedText: `doc-${n}: ` + '본문 '.repeat(1300),
      })),
      fetchImpl: mockedFetch,
    });

    expect(capturedBodyText).toContain(`Latest client message: ${marker}`);
  });

  it('handles 601+ char hero prompts safely without throwing ZodError', () => {
    const hugePrompt = '가'.repeat(750);
    const msgs = buildCampaignIntakeSurface({
      locale: 'ko',
      promptText: hugePrompt,
      organizationName: '테스트 브랜드',
      defaultContactValue: 'lead@brand.co.kr',
    });
    const state = applyA2uiMessages(createInitialA2uiState(), msgs, 'server');
    const surf = state.surfaces[CAMPAIGN_DIRECTOR_SURFACE_ID]!;
    expect(String(getByPointer(surf.dataModel, '/brief/promptText')).length).toBe(600);
    expect(String(getByPointer(surf.dataModel, '/brief/briefText')).length).toBeLessThanOrEqual(4000);
  });

  it('allows chat_director to update touched Step 1-3 campaign terms while locking contact and touched title', () => {
    const base = buildCampaignIntakeSurface({
      locale: 'ko',
      intent: 'viral_launch',
      organizationName: '브랜드A',
      defaultContactValue: 'ops@brand.co.kr',
    });
    let state = applyA2uiMessages(createInitialA2uiState(), base, 'server');
    state = applyA2uiMessages(
      state,
      [
        { version: '0.9', type: 'updateDataModel', surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID, path: '/brief/quantity', value: 30 },
        { version: '0.9', type: 'updateDataModel', surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID, path: '/brief/title', value: '사용자가 직접 정한 제목' },
        { version: '0.9', type: 'updateDataModel', surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID, path: '/brief/contactValue', value: 'user@brand.co.kr' },
      ],
      'user',
    );

    // Ambient 'director' still respects user-touched paths
    state = applyA2uiMessages(
      state,
      [{ version: '0.9', type: 'updateDataModel', surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID, path: '/brief/quantity', value: 20 }],
      'director',
    );
    expect(getByPointer(state.surfaces[CAMPAIGN_DIRECTOR_SURFACE_ID]!.dataModel, '/brief/quantity')).toBe(30);

    // Explicit 'chat_director' updates quantity while keeping touched title & contact locked
    state = applyA2uiMessages(
      state,
      [
        { version: '0.9', type: 'updateDataModel', surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID, path: '/brief/quantity', value: 50 },
        { version: '0.9', type: 'updateDataModel', surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID, path: '/brief/budgetBand', value: '1000_3000' },
        { version: '0.9', type: 'updateDataModel', surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID, path: '/brief/title', value: '덮어쓰기 금지 제목' },
        { version: '0.9', type: 'updateDataModel', surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID, path: '/brief/contactValue', value: 'evil@other.example' },
      ],
      'chat_director',
    );
    const model = state.surfaces[CAMPAIGN_DIRECTOR_SURFACE_ID]!.dataModel;
    expect(getByPointer(model, '/brief/quantity')).toBe(50);
    expect(getByPointer(model, '/brief/budgetBand')).toBe('1000_3000');
    expect(getByPointer(model, '/brief/title')).toBe('사용자가 직접 정한 제목');
    expect(getByPointer(model, '/brief/contactValue')).toBe('user@brand.co.kr');
  });

  it('prevents follow-up deterministic turns from corrupting title and fixes regex false positives', async () => {
    const fixedNow = new Date('2026-12-01T00:00:00Z');
    const edgePatch = extractCampaignPatchFromText(
      '숏폼 클립 100편, 3,000만 원 이상, 12월 24일까지 마감, 컷 구성은 추천에 맡길게요',
      fixedNow,
    );
    expect(edgePatch.quantity).toBe(100);
    expect(edgePatch.budgetBand).toBe('over_3000');
    expect(edgePatch.dueOn).toBe('2026-12-24');
    expect(edgePatch.formatId).not.toBe('product_closeup');
    expect(edgePatch.selectionMode).not.toBe('studio_picks');
    expect(edgePatch.templateRoute).not.toBe('twings_curated');

    const particlePatch = extractCampaignPatchFromText('수량을 50편으로 늘려주세요');
    expect(particlePatch.quantity).toBe(50);

    vi.stubEnv('A2UI_DIRECTOR_MODE', 'deterministic');
    const followUp = await enrichCampaignWithDirector({
      promptText: '첨부 파일 2건을 전달해요.',
      locale: 'ko',
      history: [{ role: 'assistant', text: '안녕하세요.' }],
      currentBrief: { title: '원래 캠페인 제목', intent: 'viral_launch' },
    });
    expect(followUp.patch.title).toBeUndefined();
    expect(followUp.patch.summary).toBeUndefined();

    const quickReplies = buildNextQuickReplies(
      { dueOn: '2026-12-24', budgetBand: '500_1000', selectionMode: 'brand_picks', briefText: '' },
      'ko',
      fixedNow,
    );
    expect(quickReplies.some((q) => q.id === 'due_2w')).toBe(false);
    expect(quickReplies.some((q) => q.id === 'budget_500_1000')).toBe(false);
    expect(quickReplies.some((q) => q.id === 'selection_studio_picks')).toBe(true);
  });

  it('preserves valid fields via per-field safeParse when Gemini assistantNote or dueOn slightly misses bounds', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    vi.stubEnv('A2UI_DIRECTOR_MODE', '');
    const mockedFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      quantity: 50,
                      budgetBand: '1000_3000',
                      dueOn: '',
                      assistantNote: '길'.repeat(300),
                      reply: '50편과 예산 구간을 반영했어요.',
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );

    const result = await enrichCampaignWithDirector({
      promptText: '50편으로 늘리고 예산 1000만원대로 맞춰주세요.',
      locale: 'ko',
      history: [{ role: 'assistant', text: '초기 안내' }],
      currentBrief: { title: '겨울 캠페인', quantity: 30 },
      fetchImpl: mockedFetch,
    });
    expect(result.source).toBe('gemini');
    expect(result.patch.quantity).toBe(50);
    expect(result.patch.budgetBand).toBe('1000_3000');
  });

  it('compiles brand_owned route as creator_campaign preserving selectionMode, localized labels, null targetValue, and no unchosen settlement defaults', () => {
    const base = buildCampaignIntakeSurface({
      locale: 'en',
      intent: 'own_template',
      organizationName: 'Studio Brand',
      defaultContactValue: 'lead@studiobrand.com',
    });
    const state = applyA2uiMessages(
      applyA2uiMessages(createInitialA2uiState(), base, 'server'),
      [
        { version: '0.9', type: 'updateDataModel', surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID, path: '/brief/templateRoute', value: 'brand_owned' },
        { version: '0.9', type: 'updateDataModel', surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID, path: '/brief/selectionMode', value: 'studio_picks' },
      ],
      'user',
    );
    const compiled = compileProjectCreatePayloadFromA2ui({
      organizationId: ORG,
      requestId: REQ,
      dataModel: state.surfaces[CAMPAIGN_DIRECTOR_SURFACE_ID]!.dataModel,
      locale: 'en',
      attachedFileNames: ['deck.pdf'],
      pendingChatInput: 'Please prioritize 20s lifestyle feeds.',
    });
    expect(compiled.ok).toBe(true);
    if (compiled.ok) {
      expect(compiled.payload.productionMode).toBe('creator');
      expect((compiled.payload.criteria as { targetValue: unknown }).targetValue).toBeNull();
      const brief = IntakeBriefSchema.parse(compiled.payload.intakeBrief);
      expect(brief.track).toBe('creator_campaign');
      expect(brief.deliverables.kind).toBe('Brand-owned template creator campaign');
      expect(brief.deliverables.duration).toBe('15s');
      expect(brief.deliverables.aspectRatios).toEqual(['9:16']);
      expect(brief.briefFileNames).toEqual(['deck.pdf']);
      expect(brief.briefText).toContain('20s lifestyle feeds');
      expect(brief.campaign?.selectionMode).toBe('studio_picks');
      expect(brief.campaign?.payoutModel).toBeUndefined();
      expect(brief.campaign?.settlementWindowDays).toBeUndefined();
      expect(brief.campaign?.reviewTiming).toBeUndefined();

      const html = renderToStaticMarkup(React.createElement(IntakeBriefSummary, { brief, locale: 'ko' }));
      expect(html).not.toContain('locked_format');
      expect(html).not.toContain('pre_publish');
      expect(html).not.toContain('D+7');
      expect(html).toContain('고정 포맷 확산');
    }

    const badContact = compileProjectCreatePayloadFromA2ui({
      organizationId: ORG,
      requestId: REQ,
      dataModel: {
        brief: {
          ...(state.surfaces[CAMPAIGN_DIRECTOR_SURFACE_ID]!.dataModel.brief as Record<string, unknown>),
          contactValue: 'ab',
        },
      },
      locale: 'ko',
    });
    expect(badContact.ok).toBe(false);
    if (!badContact.ok) expect(badContact.field).toBe('contactValue');
  });

  it('decodes EUC-KR CSV files cleanly, persists/expires intake drafts, and enforces director rate limit', async () => {
    const eucKrBytes = Uint8Array.from([
      196, 183, 198, 228, 192, 206, 44, 188, 246, 183, 174, 10, 186, 228, 198, 188, 44, 53, 48, 198, 237,
    ]);
    const extracted = await extractTextFromBriefFile('plan.csv', 'text/csv', eucKrBytes);
    expect(extracted).toContain('캠페인,수량');
    expect(extracted).toContain('뷰티,50편');
    expect(extracted).not.toContain('\uFFFD');

    const map = new Map<string, string>();
    const storage: Storage = {
      length: 0,
      clear: () => map.clear(),
      getItem: (k) => map.get(k) ?? null,
      key: () => null,
      removeItem: (k) => void map.delete(k),
      setItem: (k, v) => void map.set(k, v),
    };
    const now = 1_700_000_000_000;
    writeIntakeDraft(
      storage,
      ORG,
      {
        v: 1,
        step: 'chat',
        brief: {
          intent: 'viral_launch',
          promptText: '',
          title: '드래프트 테스트',
          summary: '테스트 목표입니다.',
          briefText: '',
          attachedFileNames: ['lost-file.pdf'],
          templateRoute: 'twings_curated',
          formatId: 'someones_x',
          channels: ['instagram_reels'],
          quantity: 50,
          budgetBand: '500_1000',
          dueOn: null,
          selectionMode: 'brand_picks',
          contactName: '담당자',
          contactValue: 'a@b.co',
          assistantNote: '',
        },
        touchedPaths: ['/brief/quantity'],
        chatMessages: [{ id: 'intro', role: 'assistant', text: '안내' }],
        pendingAttachmentNames: ['lost-file.pdf'],
        savedAt: now,
      },
    );
    const restored = readIntakeDraft(storage, ORG, now + 1000);
    expect(restored?.brief.quantity).toBe(50);
    expect(restored?.brief.attachedFileNames).toEqual([]);
    expect(restored?.pendingAttachmentNames).toEqual(['lost-file.pdf']);
    expect(readIntakeDraft(storage, ORG, now + 25 * 3600 * 1000)).toBeNull();
    clearIntakeDraft(storage, ORG);

    resetDirectorRateLimitForTest();
    for (let i = 0; i < 20; i++) {
      expect(allowDirectorRequest('user-1', now + i)).toBe(true);
    }
    expect(allowDirectorRequest('user-1', now + 500)).toBe(false);
    expect(allowDirectorRequest('user-1', now + 61_000)).toBe(true);
  });

  it('prevents follow-up keyword hijacking, numeric range false dates, and self_studio-denied brand_owned bypass', async () => {
    const fixedNow = new Date('2026-12-01T00:00:00Z');
    const baseMsgs = buildCampaignIntakeSurface({
      locale: 'ko',
      intent: 'viral_launch',
      initialFormat: 'someones_x',
      organizationName: '테스트 패션 브랜드',
      defaultContactValue: 'ops@fashion.example',
    });
    const baseState = applyA2uiMessages(createInitialA2uiState(), baseMsgs, 'server');

    vi.stubEnv('A2UI_DIRECTOR_MODE', 'deterministic');

    // 1. Follow-up industry context mentioning fashion must not replace selected formatId/intent
    const fashionTurn = await enrichCampaignWithDirector({
      promptText: '패션 브랜드라 톤앤매너가 중요해요',
      locale: 'ko',
      history: [{ role: 'assistant', text: '원하시는 조건을 알려주세요.' }],
      currentBrief: {
        title: '테스트 패션 브랜드 캠페인',
        intent: 'viral_launch',
        formatId: 'someones_x',
      },
    });
    expect(fashionTurn.patch.formatId).toBeUndefined();
    expect(fashionTurn.patch.intent).toBeUndefined();
    const afterFashion = applyA2uiMessages(baseState, fashionTurn.messages, 'chat_director');
    expect(getByPointer(afterFashion.surfaces[CAMPAIGN_DIRECTOR_SURFACE_ID]!.dataModel, '/brief/formatId')).toBe(
      'someones_x',
    );

    // 2. Follow-up industry context mentioning beauty must not replace selected formatId/intent
    const beautyTurn = await enrichCampaignWithDirector({
      promptText: '뷰티 브랜드예요. 영상 톤은 밝게 부탁드려요',
      locale: 'ko',
      history: [{ role: 'assistant', text: '원하시는 조건을 알려주세요.' }],
      currentBrief: {
        title: '테스트 뷰티 브랜드 캠페인',
        intent: 'viral_launch',
        formatId: 'someones_x',
      },
    });
    expect(beautyTurn.patch.formatId).toBeUndefined();
    expect(beautyTurn.patch.intent).toBeUndefined();

    // 3 & 4. Numeric ranges/decimals like "2-3주" or "1.5배속 ... 연말까지" must never parse as dueOn dates
    expect(extractIntakeSuggestions('2-3주 안에 완료해 주세요', fixedNow).dueOn).toBeUndefined();
    expect(extractIntakeSuggestions('영상은 1.5배속 느낌으로, 연말까지 배포 원해요', fixedNow).dueOn).toBeUndefined();
    const rangeTurn = await enrichCampaignWithDirector({
      promptText: '2-3주 안에 완료해 주세요',
      locale: 'ko',
      history: [{ role: 'assistant', text: '일정을 알려주세요.' }],
      currentBrief: { title: '일정 테스트 캠페인' },
    });
    expect(rangeTurn.patch.dueOn).toBeUndefined();
    const speedTurn = await enrichCampaignWithDirector({
      promptText: '영상은 1.5배속 느낌으로, 연말까지 배포 원해요',
      locale: 'ko',
      history: [{ role: 'assistant', text: '톤앤매너를 알려주세요.' }],
      currentBrief: { title: '배속 테스트 캠페인' },
    });
    expect(speedTurn.patch.dueOn).toBeUndefined();

    // Valid short dates with explicit deadline wording still parse cleanly
    expect(extractIntakeSuggestions('12월 24일까지 마감', fixedNow).dueOn).toBe('2026-12-24');
    expect(extractIntakeSuggestions('12/24까지 제작 부탁드려요', fixedNow).dueOn).toBe('2026-12-24');

    // 5a. allowBrandOwned: false blocks brand_owned in deterministic mode
    const detBlocked = await enrichCampaignWithDirector({
      promptText: '우리 템플릿으로 진행하고 싶어요',
      locale: 'ko',
      history: [{ role: 'assistant', text: '조건을 말씀해 주세요.' }],
      currentBrief: { title: '템플릿 제한 테스트', templateRoute: 'twings_curated' },
      allowBrandOwned: false,
    });
    expect(detBlocked.patch.templateRoute).not.toBe('brand_owned');
    expect(detBlocked.patch.intent).not.toBe('own_template');

    // 5b. allowBrandOwned: false blocks brand_owned even when mocked Gemini returns brand_owned
    vi.stubEnv('A2UI_DIRECTOR_MODE', '');
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    const mockedGemini: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      intent: 'own_template',
                      templateRoute: 'brand_owned',
                      reply: '보유하신 템플릿 기준으로 확인했어요.',
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    const geminiBlocked = await enrichCampaignWithDirector({
      promptText: '우리 템플릿으로 진행하고 싶어요',
      locale: 'ko',
      history: [{ role: 'assistant', text: '조건을 말씀해 주세요.' }],
      currentBrief: { title: '제미나이 제한 테스트', templateRoute: 'twings_curated' },
      allowBrandOwned: false,
      fetchImpl: mockedGemini,
    });
    expect(geminiBlocked.source).toBe('gemini');
    expect(geminiBlocked.patch.templateRoute).toBe('twings_curated');
    expect(geminiBlocked.patch.intent).toBeUndefined();

    // 5c. Client policy sanitizer & compile safeguard also prevent brand_owned when selfStudioClosed is true
    const sanitized = sanitizePolicyMessages(
      [
        {
          version: '0.9',
          type: 'updateDataModel',
          surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
          path: '/brief/templateRoute',
          value: 'brand_owned',
        },
        {
          version: '0.9',
          type: 'updateDataModel',
          surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
          path: '/brief/intent',
          value: 'own_template',
        },
      ],
      true,
    );
    expect((sanitized[0] as { value: unknown }).value).toBe('twings_curated');
    expect((sanitized[1] as { value: unknown }).value).toBe('viral_launch');

    const ownedState = applyA2uiMessages(
      baseState,
      [
        {
          version: '0.9',
          type: 'updateDataModel',
          surfaceId: CAMPAIGN_DIRECTOR_SURFACE_ID,
          path: '/brief/templateRoute',
          value: 'brand_owned',
        },
      ],
      'user',
    );
    const compiledClosed = compileProjectCreatePayloadFromA2ui({
      organizationId: ORG,
      requestId: REQ,
      dataModel: ownedState.surfaces[CAMPAIGN_DIRECTOR_SURFACE_ID]!.dataModel,
      locale: 'ko',
      selfStudioClosed: true,
    });
    expect(compiledClosed.ok).toBe(true);
    if (compiledClosed.ok) {
      const brief = IntakeBriefSchema.parse(compiledClosed.payload.intakeBrief);
      expect(brief.campaign?.formatStyle).not.toBe('custom');
      expect(brief.templatePass).toBeUndefined();
    }
  });
});
