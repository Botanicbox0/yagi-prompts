import {
  IntakeBriefSchema,
  budgetKrwFromIntakeBand,
  extractIntakeSuggestions,
  objectiveFromIntakeBrief,
  type IntakeAspectRatio,
  type IntakeBudgetBand,
  type IntakeFormatStyle,
} from '@/lib/brands/workspace/intake-brief';
import { TWINGS_CAMPAIGN_CATALOG_ID, type A2uiMessage } from '../protocol';
import {
  CampaignBriefDataSchema,
  type A2uiCampaignChannel,
  type A2uiCuratedFormatId,
  type A2uiGoalIntent,
  type A2uiSelectionMode,
  type A2uiTemplateRoute,
  type CampaignBriefData,
  type ChatQuickReply,
  type DirectorPatchFields,
} from '../catalog';

export const CAMPAIGN_DIRECTOR_SURFACE_ID = 'twings-campaign-intake-v1' as const;

export const CAMPAIGN_CURATED_FORMATS: readonly {
  id: A2uiCuratedFormatId;
  ko: { title: string; summary: string };
  en: { title: string; summary: string };
  videoUrl: string;
  posterUrl: string;
  refUrl?: string;
  aspect: '9/16' | '4/3' | '16/9';
  intakeStyle: IntakeFormatStyle;
  defaultRatio: IntakeAspectRatio;
}[] = [
  {
    id: 'someones_x',
    ko: { title: '누군가의 X', summary: '실제 인물이 참여해 자발적 복제와 댓글 반응이 빠르게 붙는 숏폼 포맷' },
    en: { title: "Someone's X Format", summary: 'High-reply character format creators join with a single portrait' },
    videoUrl: '/reel/viral/someones-x-master.mp4',
    posterUrl: '/reel/viral/someones-x-master.jpg',
    refUrl: '/reel/viral/someones-x-01-ref.jpg',
    aspect: '16/9',
    intakeStyle: 'trend_challenge',
    defaultRatio: '9:16',
  },
  {
    id: 'interview_90s',
    ko: { title: '90년대 거리 인터뷰', summary: '레트로 질감의 거리 인터뷰 구도로 제품과 스타일을 자연스럽게 녹이는 포맷' },
    en: { title: '90s Street Interview', summary: 'Retro street-interview framing built for organic shares and saves' },
    videoUrl: '/reel/viral/interview-90s-master.mp4',
    posterUrl: '/reel/viral/interview-90s-master.jpg',
    refUrl: '/reel/viral/interview-90s-01-ref.jpg',
    aspect: '4/3',
    intakeStyle: 'story_interview',
    defaultRatio: '4:5',
  },
  {
    id: 'sakuranbo',
    ko: { title: '사쿠란보 비트 챌린지', summary: '리듬감 있는 군무·카메라 워킹으로 브랜드 인지도를 빠르게 각인시키는 포맷' },
    en: { title: 'Sakuranbo Challenge', summary: 'Tempo-locked choreography format engineered for rapid feed recall' },
    videoUrl: '/reel/viral/sakuranbo-01.mp4',
    posterUrl: '/reel/viral/sakuranbo-01.jpg',
    refUrl: '/reel/viral/sakuranbo-01-ref.jpg',
    aspect: '16/9',
    intakeStyle: 'trend_challenge',
    defaultRatio: '9:16',
  },
  {
    id: 'wearable_look',
    ko: { title: '하이패션 런웨이 룩북', summary: '착장 실루엣과 원단 질감을 유지한 채 여러 인물에게 확장하는 9:16 룩북' },
    en: { title: 'Couture Runway Lookbook', summary: 'Garment-accurate 9:16 fashion rollout across matched creators' },
    videoUrl: '/reel/brands/house-runway-1080p.mp4',
    posterUrl: '/reel/brands/house-runway-1080p.jpg',
    refUrl: '/reel/studio-demo/reference-selfie.jpeg',
    aspect: '9/16',
    intakeStyle: 'wearable_look',
    defaultRatio: '9:16',
  },
  {
    id: 'product_closeup',
    ko: { title: '뷰티 · 제품 클로즈업', summary: '피부 톤과 패키지 디테일을 강조해 전환을 만드는 스튜디오 컷' },
    en: { title: 'Beauty & Product Close-up', summary: 'Skin-accurate close-up format tailored for beauty and consumer launches' },
    videoUrl: '/reel/brands/house-french-blue-hero-1080p.mp4',
    posterUrl: '/reel/brands/house-french-blue-hero-1080p.jpg',
    aspect: '9/16',
    intakeStyle: 'product_closeup',
    defaultRatio: '9:16',
  },
];

export interface StarterPresetMeta {
  id: A2uiGoalIntent;
  templateRoute: A2uiTemplateRoute;
  formatId: A2uiCuratedFormatId;
  channels: A2uiCampaignChannel[];
  quantity: number;
  budgetBand: IntakeBudgetBand;
  selectionMode: A2uiSelectionMode;
  ko: { label: string; hint: string; promptSeed: string; title: string; summary: string };
  en: { label: string; hint: string; promptSeed: string; title: string; summary: string };
}

export const CAMPAIGN_STARTER_PRESETS: readonly StarterPresetMeta[] = [
  {
    id: 'viral_launch',
    templateRoute: 'twings_curated',
    formatId: 'someones_x',
    channels: ['instagram_reels', 'tiktok'],
    quantity: 30,
    budgetBand: '500_1000',
    selectionMode: 'brand_picks',
    ko: {
      label: '신제품 바이럴 론칭',
      hint: '인스타그램 릴스·틱톡 동시 30편',
      promptSeed: '신제품 론칭에 맞춰 인스타그램 릴스와 틱톡으로 30편 바이럴 캠페인을 열고 싶어요.',
      title: '신제품 바이럴 숏폼 캠페인',
      summary: '확산형 숏폼 포맷으로 인스타그램 릴스와 틱톡 피드에 동시 발행',
    },
    en: {
      label: 'Viral product launch',
      hint: '30 reels on IG + TikTok',
      promptSeed: 'Launch a 30-reel viral campaign across Instagram Reels and TikTok for our new release.',
      title: 'New Launch Viral Campaign',
      summary: 'High-share short-form format distributed simultaneously across Instagram Reels and TikTok',
    },
  },
  {
    id: 'lookbook_seeding',
    templateRoute: 'twings_curated',
    formatId: 'wearable_look',
    channels: ['instagram_reels'],
    quantity: 20,
    budgetBand: '500_1000',
    selectionMode: 'brand_picks',
    ko: {
      label: '패션 · 뷰티 룩북 시딩',
      hint: '브랜드 무드 유지 20인 릴스',
      promptSeed: '시즌 착장과 뷰티 무드를 유지한 채 인스타그램 릴스 중심 20명 인플루언서 시딩을 진행하고 싶어요.',
      title: '시즌 룩북 인플루언서 시딩',
      summary: '브랜드 착장·컬러 톤을 고정해 다수 크리에이터 릴스로 확장하는 시딩 캠페인',
    },
    en: {
      label: 'Fashion & beauty seeding',
      hint: '20 creator lookbook reels',
      promptSeed: 'Run a 20-creator Instagram Reels seeding wave preserving our seasonal garments and mood.',
      title: 'Seasonal Lookbook Seeding',
      summary: 'Brand-locked lookbook format extended seamlessly across curated creators',
    },
  },
  {
    id: 'own_template',
    templateRoute: 'brand_owned',
    formatId: 'interview_90s',
    channels: ['instagram_reels', 'tiktok'],
    quantity: 50,
    budgetBand: '1000_3000',
    selectionMode: 'studio_picks',
    ko: {
      label: '브랜드 직접 제작 템플릿',
      hint: '보유 템플릿 기반 확장',
      promptSeed: '브랜드가 직접 제작한 템플릿을 확인받고 인스타그램 릴스·틱톡 50편 규모 캠페인으로 운영하고 싶어요.',
      title: '브랜드 직접 제작 템플릿 캠페인',
      summary: '브랜드가 제작한 템플릿으로 인원 모집부터 인스타그램 릴스·틱톡 확산까지 일괄 운영',
    },
    en: {
      label: 'Launch with your own template',
      hint: 'Bring brand-built template',
      promptSeed: 'Launch a 50-creator Instagram & TikTok campaign built around our own brand template.',
      title: 'Brand-Owned Template Campaign',
      summary: 'Validate our brand template and run full creator casting and simultaneous publishing',
    },
  },
];

export function kstTodayIso(now: Date = new Date()): string {
  const kst = new Date(now.getTime() + 9 * 3_600_000);
  return kst.toISOString().slice(0, 10);
}

export function kstDaysAheadIso(days: number, now: Date = new Date()): string {
  const kst = new Date(now.getTime() + (9 * 3_600 + days * 86_400) * 1000);
  return kst.toISOString().slice(0, 10);
}

/** Deterministic intent + parameter detector from free-form Korean/English campaign prompts. */
export function extractCampaignPatchFromText(
  raw: string,
  baseNow: Date = new Date(),
  options: {
    includeTitleAndSummary?: boolean;
    includeFormatAndIntent?: boolean;
    allowBrandOwned?: boolean;
  } = {},
): DirectorPatchFields {
  const text = raw.trim();
  if (!text) return {};

  const includeTitleAndSummary = options.includeTitleAndSummary ?? true;
  const includeFormatAndIntent = options.includeFormatAndIntent ?? true;
  const allowBrandOwned = options.allowBrandOwned ?? true;
  const isUtilityUtterance =
    /^(?:첨부\s*파일\s*\d+|Uploaded\s+\d+|\d[\d,~]*\s*만\s*원|2주\s*뒤\s*종료|<?\s*\d+M\s*KRW|Target\s+finish)/i.test(
      text,
    );

  const patch: DirectorPatchFields = {};
  const suggestions = extractIntakeSuggestions(text, baseNow);

  if (includeTitleAndSummary && !isUtilityUtterance) {
    if (suggestions.title) {
      const firstClause = text.split(/[—–\n·,]/)[0]?.trim() ?? '';
      const candidateTitle =
        firstClause.length >= 2 && firstClause.length <= 34
          ? firstClause
          : suggestions.title.slice(0, 32).trim();
      patch.title = candidateTitle;
    }
    if (suggestions.summary) {
      const cleanSummary = suggestions.summary.trim();
      if (!patch.title || cleanSummary !== patch.title) {
        patch.summary = cleanSummary;
      }
    }
  }
  if (suggestions.quantity) patch.quantity = suggestions.quantity;
  if (suggestions.budgetBand) patch.budgetBand = suggestions.budgetBand;
  if (suggestions.dueOn && suggestions.dueOn >= kstTodayIso(baseNow)) {
    patch.dueOn = suggestions.dueOn;
  }

  // Format cues (applied only on first-turn seed interpretation so follow-up context never overrides user picks)
  if (includeFormatAndIntent) {
    if (/누군가의\s*x|연애|소개팅|dating/i.test(text)) {
      patch.formatId = 'someones_x';
    } else if (/90년|인터뷰|interview|레트로/i.test(text)) {
      patch.formatId = 'interview_90s';
    } else if (/사쿠란보|sakuranbo|댄스|챌린지/i.test(text)) {
      patch.formatId = 'sakuranbo';
    } else if (/룩북|패션|착장|의류|컬렉션|런웨이|lookbook|fashion/i.test(text)) {
      patch.formatId = 'wearable_look';
      patch.intent = 'lookbook_seeding';
    } else if (
      /(?:뷰티|화장품|스킨케어|코스메틱|향수|세럼|크림|메이크업|beauty|cosmetic)|(?:^|[\s,(·-])립(?![가-힣])|립스틱|립글로스|립틴트|립밤/i.test(
        text,
      )
    ) {
      patch.formatId = 'product_closeup';
      patch.intent = 'lookbook_seeding';
    }
  }

  // Template route cues
  if (
    allowBrandOwned &&
    /직접\s*만든|자체\s*템플릿|우리\s*템플릿|스튜디오에서\s*만든|own\s*template|custom\s*template/i.test(text)
  ) {
    patch.templateRoute = 'brand_owned';
    if (includeFormatAndIntent) {
      patch.intent = 'own_template';
    }
  } else if (/(?:포맷|템플릿)\s*(?:추천|기획|제작)|twings\s*(?:포맷|추천)|검증\s*포맷/i.test(text)) {
    patch.templateRoute = 'twings_curated';
  }

  // Channels strictly Instagram Reels + TikTok
  const channels: A2uiCampaignChannel[] = [];
  const wantsIg = /인스타|릴스|instagram|reels|\big\b/i.test(text);
  const wantsTt = /틱톡|tiktok/i.test(text);
  if (wantsIg) channels.push('instagram_reels');
  if (wantsTt) channels.push('tiktok');
  if (channels.length > 0) {
    patch.channels = channels;
  }

  // Selection / approval mode cues
  if (
    /알아서\s*(?:승인|선정)|팀\s*일임|일임\s*(?:승인|할)|(?:승인|선정|모집|크리에이터).{0,12}(?:맡길|맡겨|일임)|자동\s*선정|트윙스\s*추천\s*선정|studio\s*picks/i.test(
      text,
    )
  ) {
    patch.selectionMode = 'studio_picks';
  } else if (/직접\s*승인|직접\s*선정|검수\s*후|고르겠|brand\s*picks/i.test(text)) {
    patch.selectionMode = 'brand_picks';
  }

  // Quantity fallback for "N명" when extractIntakeSuggestions looked for "N편"
  if (!patch.quantity) {
    const peopleMatch = text.match(/(\d{1,3})\s*명/);
    if (peopleMatch?.[1]) {
      const n = Number(peopleMatch[1]);
      if (n >= 1 && n <= 500) patch.quantity = n;
    }
  }

  return patch;
}

export function buildCampaignIntakeSurface(options: {
  surfaceId?: string;
  locale: 'ko' | 'en';
  intent?: A2uiGoalIntent;
  promptText?: string;
  initialFormat?: A2uiCuratedFormatId;
  organizationName?: string;
  defaultContactValue?: string;
  defaultDueOn?: string;
}): A2uiMessage[] {
  const {
    surfaceId = CAMPAIGN_DIRECTOR_SURFACE_ID,
    locale,
    intent = 'viral_launch',
    promptText = '',
    initialFormat,
    organizationName = '',
    defaultContactValue = '',
    defaultDueOn = kstDaysAheadIso(21),
  } = options;

  const isEn = locale === 'en';
  const preset = CAMPAIGN_STARTER_PRESETS.find((p) => p.id === intent) ?? CAMPAIGN_STARTER_PRESETS[0]!;
  const trimmedPrompt = promptText.trim().slice(0, 600);
  const isPresetSeed = CAMPAIGN_STARTER_PRESETS.some((p) => p[locale].promptSeed === trimmedPrompt);
  const extracted = trimmedPrompt && !isPresetSeed ? extractCampaignPatchFromText(trimmedPrompt) : {};
  const finalIntent = extracted.intent ?? preset.id;
  const resolvedPreset = CAMPAIGN_STARTER_PRESETS.find((p) => p.id === finalIntent) ?? preset;

  const baseTitle = (
    extracted.title && extracted.title !== resolvedPreset[locale].summary
      ? extracted.title
      : organizationName
        ? `${organizationName} · ${resolvedPreset[locale].title}`
        : resolvedPreset[locale].title
  ).slice(0, 120);

  const baseSummary = (
    extracted.summary && extracted.summary !== baseTitle && extracted.summary !== trimmedPrompt
      ? extracted.summary
      : trimmedPrompt && !isPresetSeed && trimmedPrompt !== baseTitle
        ? trimmedPrompt.slice(0, 260)
        : resolvedPreset[locale].summary
  ).slice(0, 500);

  const fallbackBrief: CampaignBriefData = {
    intent: finalIntent,
    promptText: trimmedPrompt.slice(0, 600),
    title: baseTitle,
    summary: baseSummary,
    briefText: (trimmedPrompt && !isPresetSeed ? trimmedPrompt : '').slice(0, 4000),
    attachedFileNames: [],
    templateRoute: extracted.templateRoute ?? resolvedPreset.templateRoute,
    formatId: initialFormat ?? extracted.formatId ?? resolvedPreset.formatId,
    channels:
      extracted.channels && extracted.channels.length > 0 ? extracted.channels : [...resolvedPreset.channels],
    quantity: extracted.quantity ?? resolvedPreset.quantity,
    budgetBand: extracted.budgetBand ?? 'undecided',
    dueOn: extracted.dueOn ?? null,
    selectionMode: extracted.selectionMode ?? resolvedPreset.selectionMode,
    contactName: organizationName
      ? isEn
        ? `${organizationName} Lead`.slice(0, 80)
        : `${organizationName} 담당자`.slice(0, 80)
      : isEn
        ? 'Brand Lead'
        : '브랜드 담당자',
    contactValue: defaultContactValue.trim().slice(0, 160),
    assistantNote: '',
  };

  const parsedInitial = CampaignBriefDataSchema.safeParse(fallbackBrief);
  const initialData: CampaignBriefData = parsedInitial.success
    ? parsedInitial.data
    : CampaignBriefDataSchema.parse({
        ...fallbackBrief,
        channels: ['instagram_reels', 'tiktok'],
        quantity: 30,
        budgetBand: 'undecided',
        dueOn: null,
      });

  const components = [
    {
      id: 'starter_bar',
      component: 'StarterPromptBar',
      headline: isEn
        ? 'Scale one high-taste format into hundreds of creator feeds'
        : '브랜드의 감도 높은 포맷 하나로, 수백 명 인플루언서 피드까지.',
      subtitle: isEn
        ? 'From bespoke format direction or your own template to Instagram Reels & TikTok creator rollout.'
        : '브랜드 무드에 맞는 포맷을 고르거나 직접 만든 템플릿을 연결해 인스타그램 릴스와 틱톡으로 확장해요.',
      placeholder: isEn
        ? 'Describe your campaign goal, product, volume, or timeline...'
        : '예: 신제품 세럼 론칭 — 인스타그램 릴스·틱톡 30편, 500만~1,000만 원, 직접 승인 희망',
      submitLabel: isEn ? 'Configure' : '구성하기',
      chips: CAMPAIGN_STARTER_PRESETS.map((p) => ({
        id: p.id,
        label: p[locale].label,
        hint: p[locale].hint,
        promptSeed: p[locale].promptSeed,
      })),
      promptPath: '/brief/promptText',
    },
    {
      id: 'step_goal_template',
      component: 'GoalTemplateStep',
      stepNumber: 1,
      title: isEn ? 'Goal & Format Direction' : '목적과 템플릿 방향',
      subtitle: isEn
        ? 'Commission a tailored format from our team, or build around your own brand template.'
        : '캠페인 목적에 맞는 TWINGS 추천 포맷으로 시작하거나, 브랜드가 직접 제작한 템플릿으로 캠페인을 열 수 있어요.',
      routeLabel: isEn ? 'Template source' : '템플릿 준비 방식',
      routes: [
        {
          id: 'twings_curated',
          title: isEn ? 'Recommended / Custom Format' : 'TWINGS 포맷 추천 · 맞춤 제작',
          desc: isEn
            ? 'Share your objective and product; our directors craft the hero format for creator scaling.'
            : '제품과 목적에 맞는 대표 포맷을 제안하고 제작까지 진행해요.',
        },
        {
          id: 'brand_owned',
          title: isEn ? 'Use Brand-Built Template' : '브랜드 직접 제작 템플릿 활용',
          desc: isEn
            ? 'Already designed a template in Studio? We review rights and open creator rollout directly.'
            : '브랜드가 직접 만든 템플릿이 있다면 확인을 거쳐 바로 캠페인으로 연결해요.',
        },
      ],
      formatLabel: isEn ? 'Reference viral formats' : '참고 바이럴 포맷',
      formats: CAMPAIGN_CURATED_FORMATS.map((f) => ({
        id: f.id,
        title: f[locale].title,
        summary: f[locale].summary,
        videoUrl: f.videoUrl,
        posterUrl: f.posterUrl,
        aspect: f.aspect,
      })),
    },
    {
      id: 'step_channel_volume',
      component: 'ChannelVolumeStep',
      stepNumber: 2,
      title: isEn ? 'Channels & Volume' : '배포 채널과 희망 수량',
      subtitle: isEn
        ? 'TWINGS focuses creator rollout on Instagram Reels and TikTok.'
        : '숏폼 반응이 모이는 인스타그램 릴스와 틱톡 채널을 지원해요.',
      channels: [
        {
          id: 'instagram_reels',
          label: isEn ? 'Instagram Reels' : '인스타그램 릴스',
          hint: isEn ? '9:16 vertical feed & explore reach' : '세로형 릴스 피드·탐색 탭 확산',
        },
        {
          id: 'tiktok',
          label: isEn ? 'TikTok' : '틱톡',
          hint: isEn ? 'Challenge sounds & high-share remix' : '챌린지·트렌드 사운드 기반 빠른 확산',
        },
      ],
      quantityLabel: isEn ? 'Target creator videos' : '희망 콘텐츠 수량 (편)',
      quantityPresets: [10, 20, 30, 50, 100],
    },
    {
      id: 'step_budget_schedule',
      component: 'BudgetScheduleStep',
      stepNumber: 3,
      title: isEn ? 'Budget & Target Launch' : '예산 범위와 희망 일정',
      subtitle: isEn
        ? 'Select an approximate budget band and preferred finish date; exact terms are confirmed together in your room.'
        : '예산대와 희망 종료일을 알려주시면 프로젝트 룸에서 최종 조건과 일정을 함께 확정해요.',
      budgetOptions: isEn
        ? [
            { id: 'under_300', label: 'Under 3M KRW', hint: 'Pilot / 10–15 creators' },
            { id: '300_500', label: '3M – 5M KRW', hint: 'Focused launch wave' },
            { id: '500_1000', label: '5M – 10M KRW', hint: 'Standard brand seeding' },
            { id: '1000_3000', label: '10M – 30M KRW', hint: 'Multi-channel scale' },
            { id: 'over_3000', label: '30M+ KRW', hint: 'Full campaign + custom hero' },
            { id: 'undecided', label: 'Discuss together', hint: 'Propose after scoping' },
          ]
        : [
            { id: 'under_300', label: '300만 원 미만', hint: '파일럿 · 소규모 테스트' },
            { id: '300_500', label: '300만 ~ 500만 원', hint: '단일 포맷 집중 시딩' },
            { id: '500_1000', label: '500만 ~ 1,000만 원', hint: '표준 인플루언서 확산' },
            { id: '1000_3000', label: '1,000만 ~ 3,000만 원', hint: '인스타·틱톡 대량 확산' },
            { id: 'over_3000', label: '3,000만 원 이상', hint: '전용 필름 + 대규모 캠페인' },
            { id: 'undecided', label: '상담 후 결정', hint: '포맷 확정 뒤 견적 제안' },
          ],
      dueLabel: isEn ? 'Preferred finish' : '희망 종료일',
    },
    {
      id: 'step_approval_mode',
      component: 'ApprovalModeStep',
      stepNumber: 4,
      title: isEn ? 'Creator Approval & Contact' : '크리에이터 선정 방식',
      subtitle: isEn
        ? 'Once recruiting opens, decide whether your brand approves each participant directly or delegates curation to TWINGS.'
        : '모집이 시작되면 브랜드가 후보를 한 명씩 승인할지, TWINGS 팀이 기준에 맞춰 바로 확정할지 정할 수 있어요.',
      modes: [
        {
          id: 'brand_picks',
          title: isEn ? 'Brand Approves Participants' : '브랜드 직접 승인',
          desc: isEn
            ? 'Review matched applicants and follower/fit cards inside your room before anyone enters production.'
            : '모집된 인원을 룸에서 직접 확인하고 승인한 크리에이터만 캠페인에 참여해요.',
        },
        {
          id: 'studio_picks',
          title: isEn ? 'TWINGS Team Curated' : 'TWINGS 팀 일임 승인',
          desc: isEn
            ? 'Our directors shortlist and confirm matching creators for your brief.'
            : 'TWINGS가 초상권·톤앤매너 적합도를 기준으로 선별·승인해 빠르게 제작에 들어가요.',
        },
      ],
    },
    {
      id: 'summary_card',
      component: 'BriefSummaryCard',
      title: isEn ? 'Campaign Brief Summary' : '캠페인 브리프 요약',
      expectationNote: isEn
        ? 'Sending opens a private project room where our team aligns format, exact quote, and creator schedule with you.'
        : '브리프를 보내면 전용 프로젝트 룸이 바로 열리며, TWINGS 팀이 예산·일정에 맞춰 포맷과 모집 안을 제안해요.',
      submitLabel: isEn ? 'Send brief' : '브리프 보내기',
      submittingLabel: isEn ? 'Opening room…' : '접수 중…',
    },
  ];

  return [
    {
      version: '0.9',
      type: 'createSurface',
      surfaceId,
      catalogId: TWINGS_CAMPAIGN_CATALOG_ID,
      title: isEn ? 'Campaign Builder' : '캠페인 브리프 구성',
    },
    {
      version: '0.9',
      type: 'updateComponents',
      surfaceId,
      components,
    },
    {
      version: '0.9',
      type: 'updateDataModel',
      surfaceId,
      path: '/brief',
      value: initialData,
    },
  ];
}

export function buildNextQuickReplies(
  brief: Partial<CampaignBriefData>,
  locale: 'ko' | 'en',
  baseNow: Date = new Date(),
): ChatQuickReply[] {
  const isEn = locale === 'en';
  const replies: ChatQuickReply[] = [];

  if (!brief.dueOn) {
    replies.push({
      id: 'due_2w',
      label: isEn ? 'Target finish in 2 weeks' : '2주 뒤 종료 희망',
      hint: kstDaysAheadIso(14, baseNow),
      patch: { dueOn: kstDaysAheadIso(14, baseNow) },
    });
  }

  if (!brief.budgetBand || brief.budgetBand === 'undecided') {
    replies.push({
      id: 'budget_500_1000',
      label: isEn ? '5M–10M KRW band' : '500만~1,000만 원대로 맞추고 싶어요',
      patch: { budgetBand: '500_1000' },
    });
  }

  if (!brief.briefText || brief.briefText.trim().length < 20) {
    replies.push({
      id: 'tone_product_focus',
      label: isEn ? 'Highlight hero product in first 3s' : '첫 3초에 브랜드 제품을 강조해 주세요',
      patch: {
        briefText: isEn
          ? 'Show the hero product clearly within the first 3 seconds while keeping native creator framing.'
          : '초반 3초 안에 브랜드 제품 컷을 자연스럽게 녹이고 크리에이터 몰입 구도를 유지해 주세요.',
      },
    });
  }

  if (brief.selectionMode !== 'studio_picks') {
    replies.push({
      id: 'selection_studio_picks',
      label: isEn ? 'Let TWINGS team approve creators' : '크리에이터 승인은 TWINGS 팀에 일임할게요',
      patch: {
        selectionMode: 'studio_picks',
        assistantNote: isEn
          ? 'Updated approval mode to TWINGS team curation.'
          : '크리에이터 승인 방식을 TWINGS 팀 일임 승인으로 바꿨어요.',
      },
    });
  }

  if (replies.length < 3) {
    replies.push({
      id: 'audience_target',
      label: isEn ? 'Focus on 20s–30s lifestyle creators' : '2030 라이프스타일 크리에이터 위주로 원해요',
      patch: {
        briefText: isEn
          ? 'Prioritize 20s–30s lifestyle creators whose feeds match the brand mood.'
          : '2030 라이프스타일 무드가 잘 맞는 크리에이터 위주로 선별을 원해요.',
      },
    });
  }

  return replies.slice(0, 4);
}

export function buildDirectorUpdateMessages(
  surfaceId: string,
  patch: DirectorPatchFields,
): A2uiMessage[] {
  const entries: Array<[string, unknown]> = [
    ['/brief/intent', patch.intent],
    ['/brief/title', patch.title],
    ['/brief/summary', patch.summary],
    ['/brief/briefText', patch.briefText],
    ['/brief/templateRoute', patch.templateRoute],
    ['/brief/formatId', patch.formatId],
    ['/brief/channels', patch.channels],
    ['/brief/quantity', patch.quantity],
    ['/brief/budgetBand', patch.budgetBand],
    ['/brief/dueOn', patch.dueOn],
    ['/brief/selectionMode', patch.selectionMode],
    ['/brief/assistantNote', patch.assistantNote],
  ];

  const messages: A2uiMessage[] = [];
  for (const [path, value] of entries) {
    if (value !== undefined) {
      messages.push({
        version: '0.9',
        type: 'updateDataModel',
        surfaceId,
        path,
        value,
      });
    }
  }
  return messages;
}

export function buildCampaignChatTurnMessages(input: {
  surfaceId: string;
  locale: 'ko' | 'en';
  turnId: string;
  patch: DirectorPatchFields;
  reply: string;
  quickReplies: ChatQuickReply[];
  briefSnapshot: Partial<CampaignBriefData>;
}): A2uiMessage[] {
  const isEn = input.locale === 'en';
  const patchMessages = buildDirectorUpdateMessages(input.surfaceId, {
    ...input.patch,
    assistantNote: input.reply.slice(0, 240),
  });
  const formatMeta =
    CAMPAIGN_CURATED_FORMATS.find((f) => f.id === (input.patch.formatId ?? input.briefSnapshot.formatId)) ??
    CAMPAIGN_CURATED_FORMATS[0]!;
  const safeTurnId = input.turnId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'turn';
  const checklistItems = [
    {
      label: isEn ? 'Format' : '포맷',
      value:
        (input.patch.templateRoute ?? input.briefSnapshot.templateRoute) === 'brand_owned'
          ? isEn
            ? 'Brand template'
            : '브랜드 자체 템플릿'
          : formatMeta[input.locale].title,
      ready: true,
    },
    {
      label: isEn ? 'Channels & count' : '채널·수량',
      value: `${(input.patch.quantity ?? input.briefSnapshot.quantity ?? 30).toString()}${isEn ? ' reels' : '편'}`,
      ready: true,
    },
    {
      label: isEn ? 'Preferred finish' : '희망 종료일',
      value:
        (input.patch.dueOn ?? input.briefSnapshot.dueOn) ?? (isEn ? 'Open / flexible' : '미정 · 상담 후 확정'),
      ready: Boolean(input.patch.dueOn ?? input.briefSnapshot.dueOn),
    },
  ];

  const components = [
    ...(input.quickReplies.length > 0
      ? [
          {
            id: `chat_quick_replies_${safeTurnId}`,
            component: 'ChatQuickReplies' as const,
            prompt: input.reply.slice(0, 260) || (isEn ? 'Next options' : '다음 선택지'),
            options: input.quickReplies.slice(0, 5),
          },
        ]
      : []),
    {
      id: `brief_checklist_${safeTurnId}`,
      component: 'BriefChecklistCard' as const,
      title: isEn ? 'Live brief state' : '현재 브리프 상태',
      items: checklistItems,
    },
  ];

  return [
    ...patchMessages,
    {
      version: '0.9',
      type: 'updateComponents',
      surfaceId: input.surfaceId,
      components,
    },
  ];
}

function isValidIntakeContact(value: string): boolean {
  const v = value.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return true;
  if (v.replace(/\D/g, '').length >= 8) return true;
  return v.length >= 3 && /[@:/]|카카오|kakao|telegram|line|insta/i.test(v);
}

export function compileProjectCreatePayloadFromA2ui(input: {
  organizationId: string;
  requestId: string;
  dataModel: Record<string, unknown>;
  locale: 'ko' | 'en';
  selfStudioClosed?: boolean;
  attachedFileNames?: string[];
  pendingChatInput?: string;
}):
  | { ok: true; payload: Record<string, unknown> }
  | { ok: false; field: 'title' | 'summary' | 'contactValue' | 'channels'; message: string } {
  const rawBrief = (input.dataModel.brief ?? {}) as Record<string, unknown>;
  const parsed = CampaignBriefDataSchema.safeParse(rawBrief);
  const isEn = input.locale === 'en';
  if (!parsed.success) {
    return {
      ok: false,
      field: 'summary',
      message: isEn ? 'Check campaign details and try again.' : '캠페인 항목을 다시 확인해 주세요.',
    };
  }

  const d = parsed.data;
  const title = d.title.trim();
  if (title.length < 3) {
    return {
      ok: false,
      field: 'title',
      message: isEn ? 'Enter a campaign title (3+ chars).' : '캠페인 제목을 3자 이상 입력해 주세요.',
    };
  }

  const summary = d.summary.trim();
  if (summary.length < 3) {
    return {
      ok: false,
      field: 'summary',
      message: isEn ? 'Describe the campaign goal briefly.' : '캠페인 목표를 간단히 적어 주세요.',
    };
  }

  const contactValue = d.contactValue.trim();
  if (!isValidIntakeContact(contactValue)) {
    return {
      ok: false,
      field: 'contactValue',
      message: isEn
        ? 'Enter a valid email, phone number, or messenger handle.'
        : '올바른 이메일, 연락처, 또는 메신저 ID를 입력해 주세요.',
    };
  }

  const formatMeta = CAMPAIGN_CURATED_FORMATS.find((f) => f.id === d.formatId) ?? CAMPAIGN_CURATED_FORMATS[0]!;
  const isBrandOwned = !input.selfStudioClosed && d.templateRoute === 'brand_owned';
  const track = 'creator_campaign' as const;
  const contactChannel = contactValue.includes('@')
    ? contactValue.includes('.')
      ? 'email'
      : 'messenger'
    : contactValue.replace(/\D/g, '').length >= 8
      ? 'phone'
      : 'messenger';
  const today = kstTodayIso();
  const validDueOn = d.dueOn && d.dueOn >= today ? d.dueOn : null;
  const pendingNote = input.pendingChatInput?.trim() ?? '';
  const combinedBriefText = pendingNote
    ? (d.briefText.trim() ? `${d.briefText.trim()}\n${pendingNote}` : pendingNote).slice(-4000)
    : d.briefText.trim();
  const finalFileNames = (input.attachedFileNames ?? d.attachedFileNames)
    .map((n) => n.trim().slice(0, 160))
    .filter(Boolean)
    .slice(0, 10);

  const intakeBriefResult = IntakeBriefSchema.safeParse({
    version: 1,
    track,
    summary,
    briefText: combinedBriefText,
    briefFileNames: finalFileNames,
    briefAttachmentIds: [],
    studioAssetIds: [],
    deliverables: {
      kind: isBrandOwned
        ? isEn
          ? 'Brand-owned template creator campaign'
          : '브랜드 자체 템플릿 확산 캠페인'
        : formatMeta[input.locale].title,
      duration: isEn ? '15s' : '15초',
      aspectRatios: isBrandOwned ? ['9:16'] : [formatMeta.defaultRatio],
      quantity: d.quantity,
      channels: d.channels,
    },
    schedule: {
      startsOn: null,
      dueOn: validDueOn,
    },
    budgetBand: d.budgetBand,
    contact: {
      name: d.contactName.trim() || (isEn ? 'Brand Lead' : '브랜드 담당자'),
      channel: contactChannel,
      value: contactValue,
      approver: '',
    },
    campaign: {
      campaignMode: 'locked_format',
      participantMix: 'mixed',
      selectionMode: d.selectionMode,
      participantCap: d.quantity,
      formatStyle: isBrandOwned ? 'custom' : formatMeta.intakeStyle,
      participantScale: d.quantity <= 15 ? 'small' : d.quantity <= 40 ? 'medium' : 'large',
    },
    templatePass: isBrandOwned
      ? {
          expectedCreators: d.quantity,
          usageScope: isEn
            ? 'Brand-owned template rollout on Instagram Reels & TikTok'
            : '브랜드 자체 템플릿 기반 인스타그램 릴스·틱톡 확산',
        }
      : undefined,
  });

  if (!intakeBriefResult.success) {
    return {
      ok: false,
      field: 'summary',
      message: isEn ? 'Please verify all brief fields.' : '입력 항목 형식을 확인해 주세요.',
    };
  }

  const intakeBrief = intakeBriefResult.data;
  const criteriaPlatforms = d.channels.map((ch) => (ch === 'tiktok' ? 'tiktok' : 'instagram'));

  return {
    ok: true,
    payload: {
      organizationId: input.organizationId,
      requestId: input.requestId,
      title: title.slice(0, 120),
      objective: objectiveFromIntakeBrief(intakeBrief),
      audience: '',
      budgetKrw: budgetKrwFromIntakeBand(intakeBrief.budgetBand),
      budgetTaxBasis: 'unspecified',
      startsOn: intakeBrief.schedule.startsOn,
      endsOn: intakeBrief.schedule.dueOn,
      productionMode: 'creator',
      referenceLinks: [],
      criteria: {
        platforms: [...new Set(criteriaPlatforms)],
        minFollowers: null,
        maxFollowers: null,
        primaryMetric: 'views',
        targetValue: null,
      },
      intakeBrief,
    },
  };
}
