export interface RenderArchiveItem {
  id: string;
  title: string;
  medium: 'video' | 'image';
  aspect: '9:16' | '16:9' | '4:5';
  ratioCss: string;
  date: string;
  creditsUsed: number;
  versionLabel: string;
  video?: string;
  poster: string;
}

export const STUDY_FIXTURE = {
  currentRender: {
    id: 'render-demo-1',
    title: '나이트 패션쇼 셀럽 등장',
    medium: 'video' as const,
    aspect: '9:16' as const,
    duration: '11초 · 720p',
    createdAt: '2026. 12. 16. 18:10',
    creditsUsed: 173,
    versionLabel: 'v1 완성본',
    shareExpiresLabel: '공유 링크 3일 유지 (2026. 12. 19. 만료)',
    videoSrc: '/reel/brands/house-runway-1080p.mp4',
    posterSrc: '/reel/brands/house-runway-1080p.jpg',
    inputFaceSrc: '/reel/campaigns/yunseol-face-ref.jpg',
    inputOutfitSrc: '/reel/campaigns/fashion-garment-ref.jpg',
  },
  quickEditChips: [
    '의상을 올블랙 테일러드 코트로 교체',
    '카메라 플래시 강도를 조금 더 부드럽게',
    '1080p 고화질 마스터로 업그레이드',
    '입장 속도만 살짝 느리게 다듬기',
  ],
  waitSteps: [
    { key: 'check', label: '얼굴 · 레퍼런스 확인', done: true, current: false },
    { key: 'render', label: 'HappyWan 장면 생성 중', done: false, current: true },
    { key: 'finish', label: '사운드 · 화질 마감', done: false, current: false },
  ],
  aiNotice: 'AI 영상은 완벽하지 않을 수 있습니다. 생성 오류나 깨짐이 발생한 경우 신고해 주시면 확인 후 크레딧을 복구해 드립니다.',
  archiveItems: [
    {
      id: 'arc-1',
      title: '나이트 패션쇼 셀럽 등장',
      medium: 'video',
      aspect: '9:16',
      ratioCss: '9 / 16',
      date: '오늘 · 18:10',
      creditsUsed: 173,
      versionLabel: 'v1',
      video: '/reel/brands/house-runway-1080p.mp4',
      poster: '/reel/brands/house-runway-1080p.jpg',
    },
    {
      id: 'arc-2',
      title: '사쿠란보 음악 홍보 캠페인',
      medium: 'video',
      aspect: '16:9',
      ratioCss: '16 / 9',
      date: '어제 · 21:40',
      creditsUsed: 245,
      versionLabel: 'v2 수정본',
      video: '/reel/campaigns/sakuranbo-yunseol.mp4',
      poster: '/reel/campaigns/sakuranbo-yunseol.jpg',
    },
    {
      id: 'arc-3',
      title: '프렌치 블루 5컷 화보 세트',
      medium: 'image',
      aspect: '4:5',
      ratioCss: '4 / 5',
      date: '12월 14일',
      creditsUsed: 35,
      versionLabel: '5장 세트',
      poster: '/reel/landing/look-feather.webp',
    },
    {
      id: 'arc-4',
      title: '레드 런웨이 퍼 룩북',
      medium: 'video',
      aspect: '9:16',
      ratioCss: '9 / 16',
      date: '12월 13일',
      creditsUsed: 164,
      versionLabel: 'v1',
      video: '/reel/landing/v7/film-runway.mp4',
      poster: '/reel/landing/v7/film-runway.jpg',
    },
  ] satisfies RenderArchiveItem[],
  states: [
    { id: 'finished', label: '1. 완성 결과 · v2 대화 수정 & 템플릿화 (/renders/[id])' },
    { id: 'waiting', label: '2. 3단계 생성 대기 & 푸시 알림' },
    { id: 'gallery', label: '3. 내 결과물 보관함 · 원본 비율 월 (/renders)' },
  ],
} as const;
