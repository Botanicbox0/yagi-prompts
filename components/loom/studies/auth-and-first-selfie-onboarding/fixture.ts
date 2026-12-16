export const STUDY_FIXTURE = {
  authTitle: 'TWINGS 시작하기',
  authLede: '한 번 연결해 두면 모든 트렌드 릴스, 2K 화보, Twing Studio 작업을 바로 이어갈 수 있습니다.',
  selfieTitle: '내 얼굴과 전신 컷을 등록해 두세요',
  selfieLede:
    '정면 얼굴 1장만 등록해도 모든 템플릿을 만들 수 있고, 전신 컷을 함께 등록하면 런웨이·댄스 포맷의 체형과 비율이 훨씬 자연스러워집니다.',
  frontPhotoSrc: '/reel/campaigns/yunseol-face-ref.jpg',
  fullBodyPhotoSrc: '/reel/campaigns/fashion-garment-ref.jpg',
  outputVideoSrc: '/reel/brands/house-runway-1080p.mp4',
  outputPosterSrc: '/reel/brands/house-runway-1080p.jpg',
  photoTips: [
    { label: '정면 시선', detail: '얼굴 전체가 정면으로 보이고 눈·코·입이 가려지지 않은 사진' },
    { label: '자연광 우선', detail: '강한 역광·과도한 필터보다 밝고 고른 조명에서 촬영한 실사' },
    { label: '권리 확인', detail: '본인 사진 또는 적법한 사용 권리가 있는 인물 사진만 등록' },
  ],
  advisoryNote: '각도·조명 자동 확인은 더 좋은 결과를 위한 권고 안내입니다. 경고나 미검출 상태에서도 원하시면 그대로 저장하고 진행할 수 있습니다.',
  privacyLine: '등록한 사진은 계정당 인물 자산 그룹 1개로 암호화 보관되며, 본인이 원할 때 언제든 즉시 영구 삭제할 수 있습니다.',
  consentCopy:
    '본인 또는 적법한 사용 권리가 있는 사진임을 확인하며, 약관 제5조의3(인물 자산 처리·제공사 자동 검수)에 동의합니다.',
  states: [
    { id: 'selfie-empty', label: '1. 첫 사진 등록 · 정면 + 전신(선택) (/identity/selfie)' },
    { id: 'auth-door', label: '2. 소셜 로그인 진입 (/auth/choose)' },
    { id: 'selfie-ready', label: '3. 등록 완료 · 권고 판정 & 바로 만들기' },
  ],
} as const;
