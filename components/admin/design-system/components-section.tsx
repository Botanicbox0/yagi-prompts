'use client';

import { useState, type ReactNode } from 'react';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import type { PromptCard } from '@/lib/prompts/catalog';
import { COMPONENT_USAGE_CONTRACTS, type DesignTheme, type UsageContractSpec } from '@/lib/design/tokens';
import {
  Badge,
  Button,
  Card,
  Drawer,
  DurationSlider,
  FaceAnchorSlot,
  GenerativeLoader,
  Input,
  Modal,
  Tabs,
  Textarea,
  TextSwap,
} from '@/components/ui';
import { TwingsLogo, TwingsMark, TwingsStudioLockup } from '@/components/brand/twings-mark';
import { TwingsWordmark } from '@/components/brand/twings-wordmark';
import { PromptCardView } from '@/components/prompts/prompt-card';
import type { PromptLabels } from '@/components/prompts/labels';
import { TypographicPoster } from '@/components/prompts/poster';
import { MediumTabs } from '@/components/templates/listing';
import { MakeSheet } from '@/components/templates/make-sheet';
import s from './board.module.css';

interface ComponentsSectionProps {
  theme: DesignTheme;
  locale: 'ko' | 'en';
  isPrimaryPane: boolean;
  promptLabels: PromptLabels;
  mediumTabsDict: Dictionary;
}

function ContractSidebar({ spec, locale }: { spec: UsageContractSpec; locale: 'ko' | 'en' }) {
  const ko = locale === 'ko';
  return (
    <aside className={s.contractBox} aria-label={`${spec.name} Usage Contract`}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 13.5, color: 'var(--ds-text-primary)' }}>Usage Contract · {spec.name}</strong>
        <Badge variant="neutral" size="sm">{spec.source}</Badge>
      </div>
      <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ds-text-secondary)' }}>
        {ko ? spec.summaryKo : spec.summary}
      </p>
      <div>
        <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--ds-status-success)', marginBottom: 4 }}>
          {ko ? '언제 쓰나 (DO)' : 'DO'}
        </div>
        <ul className={s.contractList}>
          {(ko ? spec.doRulesKo : spec.doRules).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
      <div>
        <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--ds-status-danger)', marginBottom: 4 }}>
          {ko ? '쓰지 말아야 할 때 (DON’T)' : "DON'T"}
        </div>
        <ul className={s.contractList}>
          {(ko ? spec.dontRulesKo : spec.dontRules).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
      <div style={{ fontSize: 11.5, color: 'var(--ds-text-muted)', paddingTop: 6, borderTop: '1px solid var(--ds-border-subtle)' }}>
        A11y: {spec.a11y}
      </div>
    </aside>
  );
}

function ComponentShowcaseRow({
  spec,
  locale,
  children,
}: {
  spec: UsageContractSpec;
  locale: 'ko' | 'en';
  children: ReactNode;
}) {
  return (
    <div className={s.contractSplit}>
      <div className={s.specimenStage}>{children}</div>
      <ContractSidebar spec={spec} locale={locale} />
    </div>
  );
}

const SAMPLE_PROMPT_CARDS: ReadonlyArray<PromptCard> = [
  {
    id: 'ds-sample-portrait',
    slug: 'seoul-retro-call',
    title: 'Retro Phone Film',
    titleKo: '레트로 콜 · 4:5 숏폼',
    authorHandle: null,
    origin: 'studio',
    makerProfile: false,
    source: 'yagi',
    models: ['seedance-2.5'],
    modelLabels: ['SEEDANCE 2.5'],
    useCase: ['short-film'],
    medium: 'video',
    priceCents: 190,
    priceKrw: 1900,
    price1080Cents: 290,
    price1080Krw: 2900,
    runtimeSeconds: 6,
    engine: 'seedance-2.5',
    aspectDefault: '4:5',
    poster: {
      source: 'public',
      src: '/reel/campaigns/retro-phone-01.jpg',
      mime: 'image/jpeg',
      w: 720,
      h: 900,
    },
    video: {
      source: 'public',
      src: '/reel/campaigns/retro-phone-01.mp4',
      mime: 'video/mp4',
      w: 720,
      h: 900,
    },
    lock: null,
    featured: true,
    publishedAt: '2026-12-06T00:00:00.000Z',
    recipeOpen: true,
  },
  {
    id: 'ds-sample-wide',
    slug: 'brand-studio-lookbook',
    title: 'Studio Lookbook 16:9',
    titleKo: '스튜디오 룩북 · 16:9',
    authorHandle: 'yagi_director',
    origin: 'maker',
    makerProfile: false,
    source: 'yagi',
    models: ['seedance-2.5'],
    modelLabels: ['SEEDANCE 2.5'],
    useCase: ['brand-ad'],
    medium: 'video',
    priceCents: 290,
    priceKrw: 2900,
    price1080Cents: 390,
    price1080Krw: 3900,
    runtimeSeconds: 5,
    engine: 'seedance-2.5',
    aspectDefault: '16:9',
    poster: {
      source: 'public',
      src: '/reel/preview-brands/master-rose-ad.jpg',
      mime: 'image/jpeg',
      w: 1280,
      h: 720,
    },
    video: {
      source: 'public',
      src: '/reel/preview-brands/master-rose-ad.mp4',
      mime: 'video/mp4',
      w: 1280,
      h: 720,
    },
    lock: null,
    featured: false,
    publishedAt: '2026-10-01T00:00:00.000Z',
    recipeOpen: false,
  },
];

export function ComponentsSection({
  theme,
  locale,
  isPrimaryPane,
  promptLabels,
  mediumTabsDict,
}: ComponentsSectionProps) {
  const ko = locale === 'ko';
  const [modalOpen, setModalOpen] = useState(false);
  const [drawerRightOpen, setDrawerRightOpen] = useState(false);
  const [drawerBottomOpen, setDrawerBottomOpen] = useState(false);
  const [tabSeg, setTabSeg] = useState('overview');
  const [tabLine, setTabLine] = useState('motion');
  const [inputVal, setInputVal] = useState('');
  const [genStage, setGenStage] = useState<number>(1);
  const [liveFaceRegistered, setLiveFaceRegistered] = useState(true);
  const [sliderDuration, setSliderDuration] = useState(22);

  const byId = (id: UsageContractSpec['id']) =>
    COMPONENT_USAGE_CONTRACTS.find((c) => c.id === id)!;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ds-section-gap, 44px)' }}>
      {/* PART A: CANONICAL V2.1 PRIMITIVES (Box-in-Box Diet — zero nested bordered wrappers) */}
      <section className={s.secBlock} aria-labelledby={`ds-comp-v2-${theme}`}>
        <header className={s.secHeader}>
          <div>
            <h2 id={`ds-comp-v2-${theme}`} className={s.secTitle}>
              {ko ? '정본 UI 프리미티브 · 생성형 패턴' : 'Canonical Primitives & Generative UX'}
            </h2>
            <p className={s.secSub}>
              {ko
                ? 'components/ui/* 9종 — Box-in-Box 중첩을 걷어낸 여백 구획, 매직 핑크(#FF58AE)와 일반 모노크롬 확인 버튼 분리.'
                : '9 primitives from components/ui/* — chromeless boundaries isolating Magnific Pink strictly to Magic CTAs.'}
            </p>
          </div>
          <Badge variant="neutral">v2.1 · 9 Primitives</Badge>
        </header>

        {/* 1. Button — Magic vs Monochrome Primary */}
        <ComponentShowcaseRow spec={byId('button')} locale={locale}>
          <span className={s.stateTag}>
            {ko ? '매직 액션 (#FF58AE 독점) vs 일반 확인·보조 액션 (모노크롬)' : 'Magic Action (#FF58AE Exclusive) vs Monochrome UI Actions'}
          </span>
          <div className={s.stateRow}>
            <Button variant="magic">{ko ? '내 얼굴로 만들기' : 'Generate with Face'}</Button>
            <Button variant="primary">{ko ? '선택 적용' : 'Apply'}</Button>
            <Button variant="secondary">{ko ? '둘러보기' : 'Browse'}</Button>
            <Button variant="ghost">{ko ? '취소' : 'Cancel'}</Button>
            <Button variant="destructive">{ko ? '삭제' : 'Delete'}</Button>
          </div>

          <span className={s.stateTag} style={{ marginTop: 6 }}>
            {ko ? '매직 CTA 5상태 (Default / Hover / Active scale(0.985) / Disabled / Loading)' : 'Magic CTA 5-State Matrix'}
          </span>
          <div className={s.stateRow}>
            <Button variant="magic" size="sm">{ko ? 'AI 생성하기' : 'Generate'}</Button>
            <Button variant="magic" size="sm" forceState="hover">Hover</Button>
            <Button variant="magic" size="sm" forceState="active">Active</Button>
            <Button variant="magic" size="sm" disabled>Disabled</Button>
            <Button variant="magic" size="sm" loading>{ko ? '생성 준비' : 'Preparing'}</Button>
          </div>

          <span className={s.stateTag} style={{ marginTop: 2 }}>
            {ko ? '일반 UI 확인 버튼 5상태 (모노크롬 #09090B / #EFEFF1)' : 'Monochrome Primary 5-State Matrix'}
          </span>
          <div className={s.stateRow}>
            <Button variant="primary" size="sm">{ko ? '확인' : 'Confirm'}</Button>
            <Button variant="primary" size="sm" forceState="hover">Hover</Button>
            <Button variant="primary" size="sm" forceState="active">Active</Button>
            <Button variant="primary" size="sm" disabled>Disabled</Button>
            <Button variant="primary" size="sm" loading>{ko ? '저장 중' : 'Saving'}</Button>
          </div>
        </ComponentShowcaseRow>

        {/* 2. Input & Textarea */}
        <ComponentShowcaseRow spec={byId('input')} locale={locale}>
          <span className={s.stateTag}>Input & Textarea · Default · Hover · Active · Error · Disabled · Loading</span>
          <div className={s.grid2}>
            <Input
              label={ko ? '브랜드명 (Default / Live)' : 'Brand Name (Default / Live)'}
              placeholder={ko ? '예: 야기워크숍' : 'e.g. YAGI Workshop'}
              value={inputVal}
              onChange={(e) => setInputVal(e.target.value)}
              helperText={ko ? '실제 입력 가능한 라이브 인풋' : 'Interactive controlled field'}
            />
            <Input
              label="Hover"
              defaultValue={ko ? '마우스 오버 상태' : 'Hovered state'}
              forceState="hover"
              readOnly
            />
            <Input
              label={ko ? 'Active / Focus (포커스 링)' : 'Active / Focus'}
              defaultValue={ko ? '활성 포커스 상태' : 'Focused state'}
              forceState="active"
              readOnly
            />
            <Input
              label={ko ? 'Error (오류 상태)' : 'Error State'}
              defaultValue="invalid@"
              error={ko ? '올바른 이메일 주소를 입력하세요.' : 'Enter a valid email address.'}
              readOnly
            />
            <Input
              label="Disabled"
              defaultValue={ko ? '수정할 수 없음' : 'Read-only disabled'}
              disabled
            />
            <Input label="Loading (Skeleton)" loading />
          </div>
          <Textarea
            label={ko ? '연출 지시 메모 (Textarea)' : 'Director Brief (Textarea)'}
            placeholder={ko ? '유지할 인물과 바꿀 의상을 한 줄씩 적어 주세요.' : 'Describe what stays vs changes.'}
            rows={2}
          />
        </ComponentShowcaseRow>

        {/* 3. Card */}
        <ComponentShowcaseRow spec={byId('card')} locale={locale}>
          <span className={s.stateTag}>Card · Tactile scale(0.985) & Loading Skeleton</span>
          <div className={s.gridAuto}>
            <Card variant="surface" interactive>
              <span className={s.stateTag}>Default</span>
              <strong style={{ fontSize: 14 }}>{ko ? '스튜디오 카드' : 'Studio Card'}</strong>
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ds-text-secondary)' }}>
                {ko ? '정면 사진 한 장으로 시작합니다.' : 'Start with one front portrait.'}
              </p>
            </Card>
            <Card variant="surface" interactive forceState="hover">
              <span className={s.stateTag}>Hover</span>
              <strong style={{ fontSize: 14 }}>{ko ? '호버 상태' : 'Hover Card'}</strong>
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ds-text-secondary)' }}>
                {ko ? '표면 명도·보더가 반응합니다.' : 'Surface wash shifts.'}
              </p>
            </Card>
            <Card variant="surface" interactive forceState="active">
              <span className={s.stateTag}>Active</span>
              <strong style={{ fontSize: 14 }}>{ko ? '눌림 상태' : 'Active Card'}</strong>
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ds-text-secondary)' }}>
                {ko ? '120ms scale(0.985) 물리 피드백.' : '120ms scale(0.985) detent.'}
              </p>
            </Card>
            <Card variant="surface" disabled>
              <span className={s.stateTag}>Disabled</span>
              <strong style={{ fontSize: 14 }}>{ko ? '비활성 카드' : 'Disabled'}</strong>
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ds-text-secondary)' }}>
                {ko ? '접근 권한 없음.' : 'Unavailable.'}
              </p>
            </Card>
          </div>
          <Card variant="surface" loading />
        </ComponentShowcaseRow>

        {/* 4. Badge */}
        <ComponentShowcaseRow spec={byId('badge')} locale={locale}>
          <span className={s.stateTag}>Badge · Semantic Status · Media Dark Glass · Accent Soft</span>
          <div className={s.stateRow}>
            <Badge variant="neutral">4:5 · 5초</Badge>
            <Badge variant="media">1080p · 60fps</Badge>
            <Badge variant="accent-soft">{ko ? '얼리 액세스' : 'Early Access'}</Badge>
            <Badge variant="success" dot>{ko ? '최종 승인' : 'Approved'}</Badge>
            <Badge variant="warning" dot>{ko ? '검수 대기' : 'Pending'}</Badge>
            <Badge variant="danger" dot>{ko ? '수정 필요' : 'Failed'}</Badge>
          </div>
        </ComponentShowcaseRow>

        {/* 5. Tabs */}
        <ComponentShowcaseRow spec={byId('tabs')} locale={locale}>
          <span className={s.stateTag}>Tabs · Segmented & Underline (Monochrome Active Inversion)</span>
          <Tabs
            variant="segmented"
            value={tabSeg}
            onValueChange={setTabSeg}
            items={[
              { id: 'overview', label: ko ? '전체 포맷' : 'All formats', badge: '24' },
              { id: 'video', label: ko ? '영상 템플릿' : 'Video', badge: '18' },
              { id: 'hover', label: 'Hover', forceState: 'hover' },
              { id: 'disabled', label: 'Disabled', disabled: true },
            ]}
          />
          <Tabs
            variant="underline"
            value={tabLine}
            onValueChange={setTabLine}
            items={[
              { id: 'motion', label: ko ? '카메라 디렉팅' : 'Camera Directing' },
              { id: 'lighting', label: ko ? '조명 리라이팅' : 'Relighting', forceState: 'hover' },
              { id: 'disabled', label: ko ? '비활성' : 'Disabled', disabled: true },
            ]}
          />
          <Tabs items={[]} loading />
        </ComponentShowcaseRow>

        {/* 6. Modal */}
        <ComponentShowcaseRow spec={byId('modal')} locale={locale}>
          <div className={s.stateRow}>
            <Button variant="secondary" data-open-modal-btn onClick={() => setModalOpen(true)}>
              {ko ? '라이브 Modal (<dialog>) 열기' : 'Open Live Modal (<dialog>)'}
            </Button>
          </div>
          <Modal
            inlinePreview
            open
            title={ko ? '이 정면 사진으로 영상을 만들까요?' : 'Create this film with your portrait?'}
            description={ko ? '본인 사진만 사용할 수 있으며, 생성 후 내 보관함에 저장됩니다.' : 'Only your own portrait is permitted.'}
            footer={
              <>
                <Button variant="ghost" size="sm">{ko ? '사진 변경' : 'Change photo'}</Button>
                <Button variant="magic" size="sm">{ko ? '1,900원 결제 후 제작' : 'Pay & Generate'}</Button>
              </>
            }
          >
            <p style={{ margin: 0 }}>
              {ko
                ? '결제·생성 전환 Modal의 최종 CTA만 매직 핑크(variant="magic")를 쓰고, 닫기 버튼은 SEED 40×40px 터치 규격을 따릅니다.'
                : 'Checkout CTA uses variant="magic"; close target adheres to 40×40px touch area.'}
            </p>
          </Modal>
          <Modal
            open={modalOpen}
            onClose={() => setModalOpen(false)}
            title={ko ? '실제 인터랙티브 Modal 테스트' : 'Interactive Modal Test'}
            description={ko ? 'Esc 키를 누르거나 닫기 버튼을 눌러 종료하세요.' : 'Press Esc or close button to dismiss.'}
            footer={
              <>
                <Button variant="ghost" onClick={() => setModalOpen(false)}>{ko ? '닫기' : 'Close'}</Button>
                <Button variant="primary" data-modal-confirm-btn onClick={() => setModalOpen(false)}>{ko ? '확인' : 'Confirm'}</Button>
              </>
            }
          >
            <p style={{ margin: 0 }}>
              {ko
                ? `현재 테마(${theme})의 --ds-* 토큰을 상속하며, 일반 확인 버튼("확인")은 모노크롬 primary입니다.`
                : `Inherits (${theme}) tokens; standard confirmation button uses monochrome primary.`}
            </p>
          </Modal>
        </ComponentShowcaseRow>

        {/* 7. Drawer */}
        <ComponentShowcaseRow spec={byId('drawer')} locale={locale}>
          <div className={s.stateRow}>
            <Button variant="secondary" size="sm" data-open-right-drawer-btn onClick={() => setDrawerRightOpen(true)}>
              {ko ? '우측 Drawer 열기' : 'Open Right Drawer'}
            </Button>
            <Button variant="secondary" size="sm" data-open-bottom-drawer-btn onClick={() => setDrawerBottomOpen(true)}>
              {ko ? '하단 Sheet Drawer 열기' : 'Open Bottom Sheet'}
            </Button>
          </div>
          <div className={s.grid2}>
            <Drawer
              inlinePreview
              open
              side="right"
              title={ko ? '에셋 서랍 (Right)' : 'Asset Drawer'}
              description={ko ? '스튜디오 우측 패널 · 40×40 닫기' : 'Desktop right slide-over'}
              footer={<Button variant="primary" size="sm">{ko ? '선택 적용' : 'Apply'}</Button>}
            >
              <p style={{ margin: 0 }}>{ko ? '선택한 브랜드 레퍼런스 3장 — 적용 버튼은 모노크롬입니다.' : '3 brand references selected'}</p>
            </Drawer>
            <Drawer
              inlinePreview
              open
              side="bottom"
              title={ko ? '모바일 시트 (Bottom)' : 'Mobile Sheet'}
              description={ko ? '390px 모바일 바텀 시트' : 'Mobile bottom sheet'}
              footer={<Button variant="primary" size="sm">{ko ? '확인' : 'Confirm'}</Button>}
            >
              <p style={{ margin: 0 }}>{ko ? '상단 드래그 핸들 + SEED 40×40 터치 닫기' : 'Includes drag handle & 40px close frame'}</p>
            </Drawer>
          </div>

          <Drawer
            open={drawerRightOpen}
            onClose={() => setDrawerRightOpen(false)}
            side="right"
            title={ko ? '우측 컨텍스트 드로어' : 'Right Contextual Drawer'}
            description={ko ? '280ms --ease-symmetric 모션으로 슬라이드됩니다.' : 'Slides with 280ms --ease-symmetric.'}
            footer={<Button variant="primary" data-drawer-confirm-btn onClick={() => setDrawerRightOpen(false)}>{ko ? '선택 적용' : 'Apply'}</Button>}
          >
            <p style={{ margin: 0 }}>{ko ? '브랜드 에셋 라이브러리를 여기서 선택합니다.' : 'Pick brand assets here.'}</p>
          </Drawer>
          <Drawer
            open={drawerBottomOpen}
            onClose={() => setDrawerBottomOpen(false)}
            side="bottom"
            title={ko ? '모바일 바텀 시트' : 'Bottom Sheet Drawer'}
            description={ko ? '모바일 터치 조작에 최적화되어 있습니다.' : 'Optimized for mobile thumb reach.'}
            footer={<Button variant="primary" data-bottom-drawer-close onClick={() => setDrawerBottomOpen(false)}>{ko ? '확인' : 'Confirm'}</Button>}
          >
            <p style={{ margin: 0 }}>{ko ? '안전 영역(safe-area)과 40×40 닫기 버튼을 보장합니다.' : 'Safe-area padded sheet content.'}</p>
          </Drawer>
        </ComponentShowcaseRow>

        {/* 8. GenerativeLoader (Generative UX Pattern #1) */}
        <ComponentShowcaseRow spec={byId('generative-loader')} locale={locale}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span className={s.stateTag}>
              {ko ? 'GenerativeLoader · Latent Blur + 미세 스캔 Shimmer + 단계 텔레메트리' : 'GenerativeLoader · Latent Blur + Shimmer + Stages'}
            </span>
            <Tabs
              ariaLabel="Generative stage preview"
              variant="segmented"
              value={String(genStage)}
              onValueChange={(v) => setGenStage(Number(v))}
              items={[
                { id: '0', label: ko ? '1. 얼굴 매핑' : '1. Face Map' },
                { id: '1', label: ko ? '2. 장면 합성' : '2. Scene Blend' },
                { id: '2', label: ko ? '3. 영상 렌더링' : '3. Video Render' },
              ]}
            />
          </div>
          <div className={s.grid2}>
            <div style={{ maxWidth: 260 }}>
              <GenerativeLoader
                thumbnailSrc="/reel/brands/slot-1-subject-editorial.jpg"
                aspectRatio="4 / 5"
                activeStage={genStage}
                etaLabel={genStage === 0 ? '약 24초' : genStage === 1 ? '약 14초' : '약 4초'}
              />
            </div>
            <div style={{ maxWidth: 260 }}>
              <GenerativeLoader
                thumbnailSrc="/reel/preview-brands/mosaic-studio.jpg"
                aspectRatio="4 / 5"
                stages={['저모션 (Static Fallback)', '프레임 준비', '완료 직전']}
                activeStage={2}
                etaLabel="0ms"
                reducedMotion
              />
            </div>
          </div>
        </ComponentShowcaseRow>

        {/* 9. FaceAnchorSlot (Generative UX Pattern #2) */}
        <ComponentShowcaseRow spec={byId('face-anchor')} locale={locale}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span className={s.stateTag}>
              {ko ? 'FaceAnchorSlot · 3상태 (미등록 / 등록 완료 #FF58AE 링 / 교체·삭제 호버)' : 'FaceAnchorSlot · Empty / Registered Ring / Hover Actions'}
            </span>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setLiveFaceRegistered((v) => !v)}
            >
              {liveFaceRegistered ? (ko ? '미등록으로 전환 테스트' : 'Simulate Empty') : (ko ? '얼굴 등록 테스트' : 'Simulate Upload')}
            </Button>
          </div>
          <div style={{ display: 'grid', gap: 16 }}>
            <FaceAnchorSlot
              state="empty"
              label={ko ? '1) 미등록 가이드 (Empty Slot)' : '1) Empty Slot'}
              helperText={ko ? '정면이 또렷한 셀카 1장을 올리면 모든 포맷에 자동 연결됩니다.' : 'Upload one clear front portrait.'}
              statusLabel={ko ? '미등록' : 'Empty'}
              onUpload={() => setLiveFaceRegistered(true)}
            />
            <FaceAnchorSlot
              state={liveFaceRegistered ? 'registered' : 'empty'}
              avatarSrc="/reel/brands/slot-1-subject-editorial.jpg"
              label={ko ? '2) 등록 완료 + 활성 #FF58AE 링 (Live Toggle)' : '2) Registered Active Ring (Interactive)'}
              helperText={ko ? '클릭하거나 마우스를 올려 교체/삭제 동작을 테스트하세요.' : 'Hover or focus to reveal Replace / Remove.'}
              statusLabel={liveFaceRegistered ? (ko ? '연결됨' : 'Active') : (ko ? '미등록' : 'Empty')}
              onUpload={() => setLiveFaceRegistered(true)}
              onReplace={() => setLiveFaceRegistered(true)}
              onRemove={() => setLiveFaceRegistered(false)}
            />
              <FaceAnchorSlot
              state="registered"
              forceHover
              avatarSrc="/reel/preview-brands/mosaic-studio.jpg"
              label={ko ? '3) 교체 · 삭제 호버 상태 (Force Hover Preview)' : '3) Replace & Remove Hover State'}
              helperText={ko ? '호버 및 키보드 포커스 시 즉시 교체·삭제 버튼이 드러납니다.' : 'Exposes Replace and Remove controls.'}
              statusLabel="Hover / Focus"
            />
          </div>
        </ComponentShowcaseRow>

        {/* 10. DurationSlider (v2.4 Scrubbable Duration Primitive) */}
        <ComponentShowcaseRow spec={byId('duration-slider')} locale={locale}>
          <span className={s.stateTag}>
            {ko ? 'DurationSlider · 인라인 스크러버 (2–45s) & 팝오버 칩' : 'DurationSlider · Inline Scrubber (2–45s) & Popover Chip'}
          </span>
          <div style={{ display: 'grid', gap: 18, maxWidth: 340 }}>
            <DurationSlider
              variant="inline"
              tone={theme === 'dark' ? 'dark' : 'light'}
              min={2}
              max={45}
              value={sliderDuration}
              label={ko ? '총 영상 길이' : 'Total duration'}
              onChange={setSliderDuration}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ fontSize: 12, color: 'var(--ds-text-muted)' }}>
                {ko ? '컴포저 팝오버 칩:' : 'Composer popover chip:'}
              </span>
              <DurationSlider
                variant="popover"
                tone={theme === 'dark' ? 'dark' : 'light'}
                min={2}
                max={45}
                value={sliderDuration}
                label={ko ? '총 영상 길이' : 'Total duration'}
                onChange={setSliderDuration}
              />
            </div>
          </div>
        </ComponentShowcaseRow>
      </section>

      {/* PART B: LIVE IMPORTED PRODUCTION COMPONENTS */}
      <section className={s.secBlock} aria-labelledby={`ds-comp-live-${theme}`}>
        <header className={s.secHeader}>
          <div>
            <h2 id={`ds-comp-live-${theme}`} className={s.secTitle}>
              {ko ? '실제 프로덕션 컴포넌트 직접 연결' : 'Live TWINGS Production Components'}
            </h2>
            <p className={s.secSub}>
              {ko
                ? '가짜 목업 HTML이 아니라 실제 서비스 소스(components/brand, prompts, templates, ui)를 그대로 import해 렌더링합니다.'
                : 'Directly imported from live TWINGS components — zero mock HTML.'}
            </p>
          </div>
          <Badge variant="neutral">Live Imports</Badge>
        </header>

        {/* Brand Marks + TextSwap + MediumTabs */}
        <div className={s.grid2}>
          <Card variant="surface">
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: 13.5 }}>TwingsLogo · TwingsMark · TwingsStudioLockup</strong>
              <Badge variant="neutral" size="sm">@/components/brand/*</Badge>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 18, padding: '8px 0' }}>
              <TwingsLogo size={18} />
              <TwingsMark className="h-[24px]" />
              <TwingsWordmark className="h-[16px] w-auto" />
              <TwingsStudioLockup size={18} />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, paddingTop: 8, borderTop: '1px solid var(--ds-border-subtle)' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/twings-mark-pink.png" alt="TWINGS Pink Mark" width={28} height={20} style={{ objectFit: 'contain' }} />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/twings-logo-pink.svg" alt="TWINGS Pink Logo" height={18} style={{ height: 18, width: 'auto' }} />
              <span style={{ fontSize: 11.5, color: 'var(--ds-text-muted)' }}>v2 Pink Assets</span>
            </div>
          </Card>

          <Card variant="surface">
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: 13.5 }}>TextSwap · MediumTabs · MakeSheet</strong>
              <Badge variant="neutral" size="sm">@/components/templates/*</Badge>
            </div>
            <div
              style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
              onClickCapture={(event) => {
                const anchor = (event.target as HTMLElement | null)?.closest('a[href]');
                if (anchor && anchor.getAttribute('href') !== '#make') {
                  event.preventDefault();
                }
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  style={{
                    padding: '8px 16px',
                    borderRadius: 9999,
                    border: '1px solid var(--ds-border-hover)',
                    background: 'var(--ds-bg-elevated)',
                    color: 'var(--ds-text-primary)',
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <TextSwap>{ko ? 'TextSwap 호버 테스트' : 'TextSwap Hover'}</TextSwap>
                </button>
                <a
                  href="#make"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    minHeight: 36,
                    padding: '0 16px',
                    borderRadius: 9999,
                    background: 'var(--ds-action-solid)',
                    color: 'var(--ds-action-solid-text)',
                    fontSize: 13,
                    fontWeight: 650,
                    textDecoration: 'none',
                  }}
                >
                  {ko ? '실제 MakeSheet 열기 (#make)' : 'Open MakeSheet (#make)'}
                </a>
              </div>
              <div style={{ padding: 10, borderRadius: 12, background: '#FFFFFF', color: '#09090B' }}>
                <div style={{ fontSize: 11, color: '#63636B', marginBottom: 6 }}>
                  MediumTabs (twings.app White Consumer Bar)
                </div>
                <MediumTabs locale={locale} dict={mediumTabsDict} active="video" />
              </div>
            </div>
          </Card>
        </div>

        {/* Live PromptCardView + TypographicPoster */}
        <div
          className={s.grid3}
          onClickCapture={(event) => {
            const anchor = (event.target as HTMLElement | null)?.closest('a[href]');
            if (anchor) event.preventDefault();
          }}
        >
          {SAMPLE_PROMPT_CARDS.map((card) => (
            <PromptCardView
              key={card.id}
              card={card}
              locale={locale}
              labels={promptLabels}
              now={new Date('2026-12-08T00:00:00.000Z')}
            />
          ))}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ overflow: 'hidden', borderRadius: 20 }}>
              <TypographicPoster
                title="Editorial Silk Noir"
                slug="editorial-silk-noir"
                kicker="SEEDANCE 2.5"
                ratio="4 / 5"
              />
            </div>
            <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--ds-text-primary)' }}>
              TypographicPoster (Fallback Specimen)
            </div>
          </div>
        </div>
      </section>

      {isPrimaryPane && (
        <MakeSheet
          title={ko ? '실제 프로덕션 MakeSheet (<dialog>)' : 'Production MakeSheet (<dialog>)'}
          closeLabel={ko ? '닫기' : 'Close'}
        >
          <div style={{ display: 'grid', gap: 12, color: '#09090B' }}>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55 }}>
              {ko
                ? '이 다이얼로그는 components/templates/make-sheet.tsx에서 직접 import된 실제 소비자 템플릿 결제·셀카 시트입니다.'
                : 'Directly imported from components/templates/make-sheet.tsx.'}
            </p>
            <div style={{ padding: 14, borderRadius: 12, background: '#F6F6F7', fontSize: 13 }}>
              {ko ? 'Esc 키, 닫기 버튼, 배경 클릭 모두 실제 서비스와 동일하게 동작합니다.' : 'Esc, close button, and backdrop dismissal active.'}
            </div>
          </div>
        </MakeSheet>
      )}
    </div>
  );
}
