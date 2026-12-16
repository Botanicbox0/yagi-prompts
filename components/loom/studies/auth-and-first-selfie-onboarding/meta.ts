import type { LoomStudyMeta } from '@/lib/loom/types';
import { STUDY_FIXTURE } from './fixture';

export const STUDY_META: LoomStudyMeta = {
  slug: 'auth-and-first-selfie-onboarding',
  title: '로그인 진입 & 첫 얼굴(정면 + 전신 선택) 온보딩 4시안 (/auth/choose → /identity/selfie)',
  screenId: 'app-identity-selfie',
  targetFile: 'app/(app)/identity/selfie/page.tsx',
  samplePath: '/identity/selfie',
  surface: 'consumer',
  theme: 'light',
  brief:
    '/auth/choose의 핫핑크 로고를 모노크롬으로 바로잡고 "사진 1장 → 완성 장면" 가치를 즉시 납득시키는 로그인 화면과, 로그인 직후 /identity/selfie에서 [1. 정면 얼굴(필수)] + [2. 전신 컷(선택 · 패션/댄스용)]을 직관적으로 등록·동의하는 4가지 온보딩 흐름.',
  createdAt: '2026-12-16',
  status: 'selected',
  selectedVariant: 'A',
  selectedDesktopVariant: 'A',
  selectedMobileVariant: 'D',
  selectionNote: "소셜 로그인 진입 괜찮은데 워딩 수정하자. 불필요한 워딩이나 제품의 moat를 잘 설명하는 워딩이 들어갔는지 점검하고 gemma4에게 여러 시안을 추천받은 다음 가장 설득력높고 자연스러운걸로. 그리고 정면 얼굴 앵커 지금 이상한 yunseol사진으로 되어있는데 \"C:\\Users\\User\\Downloads\\model 1.png\" 이 얼굴로 넣어줘. 전신 레퍼런스는 필요하면 \"C:\\Users\\User\\Downloads\\hf_20260713_025754_3bdd771c-e0f8-4e2c-aecc-d9426b54347a.png\" 이거 쓰고.",
  states: STUDY_FIXTURE.states,
  variants: [
    {
      id: 'A',
      label: 'Obsidian Proof Auth + Dual-Slot Portrait Studio',
      engine: 'gemini',
      thesis: '좌측 옵시디언 변환 증명 + 우측 모노크롬 로고 로그인 카드, 이어서 [1. 정면 얼굴(필수)] + [2. 전신 컷(선택)] 나란히 2슬롯 등록',
      highlights: ['핫핑크 로고 제거(모노크롬)', '정면·전신 2슬롯 직관 배치', '촬영 가이드 3원칙 상시 노출'],
    },
    {
      id: 'B',
      label: '15-Second Mobile-First Fast Pass',
      engine: 'gemini',
      thesis: '인스타그램·카카오 모바일 유입 이탈을 막기 위해 스크롤 없이 1카드로 로그인과 사진 등록을 15초 안에 끝내는 초경량 흐름',
      highlights: ['모바일 엄지 영역 즉시 탭', '단일 드롭존 + 전신 컷 토글', '보던 템플릿 즉시 복귀 CTA'],
    },
    {
      id: 'C',
      label: '2-Step Guided Framing Studio',
      engine: 'claude',
      thesis: '01 계정 연결 → 02 내 배우 프로필 등록 단계 표시와 50% 15% 헤드룸 크롭 가이드 오버레이로 초보자도 실패 없는 첫 사진 등록',
      highlights: ['연결형 2단계 온보딩 바', '실시간 50% 15% 구도 프레임', '비차단 권고 판정 칩'],
    },
    {
      id: 'D',
      label: 'Obsidian AI Casting Profile',
      engine: 'astra-6.3',
      thesis: 'Twing Studio·내 프로필과 통일된 옵시디언 다크 톤으로, 내 정면·전신 사진을 비공개 암호화 "AI 캐스팅 프로필"로 관리하는 백스테이지 경험',
      highlights: ['옵시디언 스튜디오 일체감', '암호화·영구 삭제 신뢰 강조', '멀티 포맷 재사용 프리뷰'],
    },
  ],
};
