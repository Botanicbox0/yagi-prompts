import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PromptDetailMedia } from '@/components/prompts/detail-media';
import {
  TemplateDirectorPanel,
  estimateDirectorDurationAndCredits,
} from '@/components/twings/template-director-panel';
import { FreestyleStudio } from '@/components/freestyle/freestyle-studio';
import { pickAutoVideoModel } from '@/lib/freestyle/models';
import { RecipeEditor } from '@/components/recipes/recipe-editor';
import { PostEditor } from '@/components/posts/post-editor';
import { PersonalEntryStage } from '@/components/auth/personal-entry-stage';
import { promptLabels } from '@/components/prompts/labels';
import { getDictionary } from '@/lib/i18n/dictionaries';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/creators/workspace/posts/new',
}));

describe('LOOM promoted UI pillars (template detail, Twing Studio, maker publish, blog editor, auth choose)', () => {
  it('Pillar 1: renders interactive scrubber + timestamp on PromptDetailMedia and updated custom request UI on TemplateDirectorPanel', () => {
    const mediaHtml = renderToStaticMarkup(
      <PromptDetailMedia
        video={{ src: '/reel/sample.mp4', mime: 'video/mp4', w: 720, h: 1280 }}
        poster={{ src: '/reel/sample.jpg', mime: 'image/jpeg', w: 720, h: 1280 }}
        alt="Sample video"
        fallback={<span>Fallback</span>}
        controls={{
          play: '재생',
          pause: '일시정지',
          mute: '소리 끄기',
          unmute: '소리 켜기',
        }}
      />,
    );
    expect(mediaHtml).toContain('data-detail-scrubber');
    expect(mediaHtml).toContain('data-detail-timestamp');

    const directorHtml = renderToStaticMarkup(
      <TemplateDirectorPanel
        locale="ko"
        medium="video"
        baseRuntimeSeconds={11}
        baseCredits={173}
        initialExpanded={true}
        initialChips={[{ slot: 'outfit', labelKo: '의상', summaryKo: '블랙 드레스' }]}
      />,
    );
    expect(directorHtml).toContain('추가 수정 요청 (선택)');
    expect(directorHtml).toContain('data-custom-request-tooltip-trigger');
    expect(directorHtml).toContain('너무 많은 추가 수정 요청은 의도하지 않은 결과물을 만들 수 있습니다.');
    expect(directorHtml).toContain('data-director-chat-attach');
    expect(directorHtml).toContain('data-custom-credit-estimate');

    const est = estimateDirectorDurationAndCredits({
      baseSeconds: 10,
      baseCredits: 170,
      userMessage: '12초로 늘리고 카메라를 천천히 당겨줘',
      chipCount: 0,
      hasCustomAudio: false,
    });
    expect(est).toEqual({
      estimatedSeconds: 12,
      estimatedCredits: 204,
      durationChanged: true,
    });
  });

  it('Pillar 3: renders 2-line hero heading, + Ref tile, and HappyWan AUTO default on FreestyleStudio', () => {
    const html = renderToStaticMarkup(
      <FreestyleStudio
        locale="ko"
        creatorWorkspaceHref="/creators/workspace"
        videoCatalogHref="/ko/video"
      />,
    );
    expect(html).toContain('data-freestyle-hero-heading');
    expect(html).toContain('Create Exceptional Quality,');
    expect(html).toContain('with Minimum Effort');
    expect(html).toContain('data-freestyle-ref-tile');
    expect(html).toContain('data-freestyle-model-trigger');
    expect(html).toContain('data-freestyle-settings-trigger');
    expect(html).toContain('Nano Banana 3');

    expect(pickAutoVideoModel({ intent: '자연스러운 야간 스트릿 걷기', hasReferenceVideo: false, durationSeconds: 10 }).modelId).toBe('happywan');
    expect(pickAutoVideoModel({ intent: 'seedance 1080p 승격 안무', hasReferenceVideo: true, durationSeconds: 10 }).modelId).toBe('seedance-2.5');
  });

  it('Pillar 4: renders target gender picker above title and cloud sample render button on RecipeEditor', () => {
    const dict = getDictionary('ko');
    const html = renderToStaticMarkup(
      <RecipeEditor
        locale="ko"
        formatId="00000000-0000-4000-8000-000000000099"
        draft={null}
        engines={[
          { id: 'happywan', label: 'HappyWan', kind: 'video', minDuration: 2, maxDuration: 15, resolutions: ['480p', '720p', '1080p'] },
          { id: 'seedream-5.5', label: 'Seedream 5.5', kind: 'image' },
        ]}
        aspects={{ image: ['3:4', '1:1'], video: ['9:16', '16:9'] }}
        hasSelfie={true}
        selfieHref="/identity/selfie"
        testLimit={5}
        selfPublish={true}
        copy={dict.makerRecipe}
        workspaceHref="/creators/workspace"
      />,
    );
    expect(html).toContain('data-deliverable-look-picker');
    expect(html).toContain('해당 콘텐츠의 타겟 성별이 있나요?');
    expect(html).toContain('data-deliverable-look="female"');
    expect(html).toContain('data-deliverable-look="male"');
    expect(html).toContain('data-deliverable-look="any"');
    expect(html).toContain('data-deliverable-cloud-render');
    expect(html).toContain('data-deliverable-publish-cta');
    expect(html).toContain('data-copilot-quick-prompts');
    // Gender picker must appear BEFORE title input in markup
    expect(html.indexOf('data-deliverable-look-picker')).toBeLessThan(html.indexOf('data-deliverable-title-ko'));
  });

  it('Pillar 2: renders sticky media/block top toolbar and default-open bottom AI/MCP dock on PostEditor', () => {
    const dict = getDictionary('ko');
    const html = renderToStaticMarkup(
      <PostEditor
        locale="ko"
        handle="atlasmaker"
        initialPost={null}
        works={[]}
        importableTemplates={[]}
        publishedTemplates={[]}
        promptLabels={promptLabels(dict)}
        blogCopy={dict.makerBlog}
        recipeCopy={dict.makerRecipe}
        backHref="/creators/workspace"
      />,
    );
    expect(html).toContain('data-post-top-toolbar');
    expect(html).toContain('data-post-toolbar-photo');
    expect(html).toContain('data-post-toolbar-video');
    expect(html).toContain('data-post-toolbar-template');
    expect(html).toContain('data-post-ai-dock');
    expect(html).toContain('data-dock-open="true"');
    expect(html).toContain('data-post-ai-input');
  });

  it('/auth/choose PersonalEntryStage renders single-line title, subtitle, and multi-template showcase wall', () => {
    const ko = getDictionary('ko');
    const html = renderToStaticMarkup(
      <PersonalEntryStage
        title={ko.auth.personalEntry.title}
        subtitle={ko.auth.personalEntry.subtitle}
        playLabel={ko.creatorJourney.playPreview}
        pauseLabel={ko.creatorJourney.pausePreview}
        items={[
          { id: 't1', title: '나이트 패션쇼', posterSrc: '/p1.jpg', videoSrc: '/v1.mp4', badge: '영상' },
          { id: 't2', title: '체리 큐브', posterSrc: '/p2.jpg', videoSrc: '/v2.mp4', badge: '영상' },
          { id: 't3', title: '에디토리얼 화보', posterSrc: '/p3.jpg', badge: '이미지' },
          { id: 't4', title: '서울 야간 스냅', posterSrc: '/p4.jpg', badge: '이미지' },
        ]}
      />,
    );
    expect(html).toContain('사진 한 장으로 만드는');
    expect(html).toContain('트렌드 릴스와 AI 화보');
    expect(html).toContain('data-personal-auth-subtitle');
    expect(html).toContain('data-personal-auth-proof');
    expect(html).toContain('/reel/onboarding/front-anchor-ref.jpg');
    expect(html).toContain('data-personal-auth-wall="6"');
    expect(html).toContain('data-personal-auth-pause');
  });
});
