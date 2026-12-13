# TWINGS 3-Surface Experience Gap Audit (2026-12-13)

> **Single Source of Truth**: [`docs/design/atlas-share/twings-atlas.fig`](atlas-share/twings-atlas.fig) (51.29 MB · 1:1 무손실 PNG · 4개 페이지 · 142개 화면 · 284장 데스크톱 `1440px` + 모바일 `780px` 2x Retina · **총 51건 코멘트 고정: Claude Fable 5.2 30건 + Antigravity 21건**)
> **정적 팀 공유 뷰**: [`docs/design/atlas-share/twings-screen-atlas.html`](atlas-share/twings-screen-atlas.html) (22.61 MB)
> **캡처 커버리지**: 142 / 142개 화면 · 284 / 284장 무손실 WebP (누락 0건; 단 `brand-identity` `/brand/identity`는 `BRAND_IDENTITY_PAGE_OPEN = false` 의도적 차단 상태 유지)

---

## 각 개발 대화창에서 바로 불러오는 명령어

### 1) 개인 TWINGS 개발 대화창
```powershell
npm run --silent atlas:comments -- --surface consumer
```

### 2) 브랜드 TWINGS 개발 대화창
```powershell
npm run --silent atlas:comments -- --surface brand
```

### 3) 어드민 TWINGS 개발 대화창
```powershell
npm run --silent atlas:comments -- --surface admin
```

> 코멘트 필터를 통해 `.fig` 파일에 핀으로 고정된 모든 피드백과 소스 파일(`app/**/page.tsx`)을 해당 대화창 범위로만 즉시 마크다운 브리프로 추출할 수 있습니다. 작업 완료 후에는 `npm run atlas:comments -- --resolve <commentId>`로 완료 표시합니다.

---

## 1. 개인 TWINGS 개발 (`--surface consumer`, 총 18건)

범위: `consumer-public` (23개) + `consumer-app` (37개)

### 1-A. Claude Fable 5.2 감사 소견 (10건)

| 우선순위 | Screen ID · 뷰포트 | 카테고리 | 관찰된 경험 공백 & 개선 방향 | 소스 파일 |
| --- | --- | --- | --- | --- |
| **P0** | `consumer-pricing` · `desktop` | 가격 체계 혼선 | 상단은 "한 편씩 결제, 정기결제가 아닙니다"인데 아래에 가입할 수 없는 월 구독 4종이 대부분을 차지하고 `인기` CTA(`예시 결과물 보기`)는 템플릿으로 이동. 또한 크리에이터 24,900원(15초 최대 4편 ≈ 편당 6,225원)이 단건 5,900원보다 비싸게 읽힘 → 구독 개시 전에는 접힌 '출시 예정' 요약으로 축소하고 단건 대비 단가 재정렬 **`[대표 결정 필요]`** | `app/(marketing)/[locale]/pricing/page.tsx` |
| **P0** | `consumer-template-detail` · `desktop` | 내부 문자열 노출 | `만드는 법` 요약 및 1단계 프롬프트 미리보기에 `TEST ONLY` 문자열이 그대로 노출되고, 캠페인 블록에 `[Local fixture] Sample brand`가 노출됨 → 공개 전환 검수 및 스윕에서 `TEST`/`fixture` 금지 문자열 검사 추가 필요 | `app/(marketing)/[locale]/t/[slug]/page.tsx` |
| **P0** | `consumer-template-detail` · `mobile` | 모바일 고정 CTA 충돌 | 모바일 하단 고정 바(`5,900원 + 내 사진으로 만들기`)가 스크롤 시 화면 중간에 떠서 `레시피 공개` 카드의 `무료 가입하고 프롬프트 복사` 버튼을 가리고 가격 박스 CTA와 이중 노출 → safe-area 하단 고정 + 가격 박스가 보일 때 숨김 + 본문 하단 여백 확보 필요 | `app/(marketing)/[locale]/t/[slug]/page.tsx` |
| **P0** | `consumer-direct-studio` · `desktop` | 모델명 노출 · 닫힌 결제 | `Seedream 5.5`, `GPT Image 2.6`, `Nano Banana`, `Seedance 2.5` 같은 제공사 모델명·`cr` 단가와 닫힌 크레딧 팩(11,500~115,000원), 미오픈 프로그램 '80% 수익' 약속이 노출 → 기본 화면은 `TWINGS 자동 추천`만 두고 충전·수익 문구는 오픈 시에만 노출 **`[대표 결정 필요]`** | `app/(marketing)/[locale]/direct/page.tsx` |
| **P1** | `consumer-template-detail` · `desktop` | 전환 CTA 분산 | 결제 결정 화면에서 가격 박스 위에 `레시피 공개` 카드가 먼저 나와 `무료 가입하고 프롬프트 복사`와 유료 생성을 동시에 권하고 하단에서도 가입 유도를 반복 → 가격·만들기 박스를 최상단 주 CTA로 배치하고 레시피 공개는 접힌 보조 영역으로 하향 **`[대표 결정 필요]`** | `app/(marketing)/[locale]/t/[slug]/page.tsx` |
| **P1** | `app-billing-credit-pack` · `desktop` | 결제 화면 오류 · 환불 문구 | 페이지 진입 직후 사용자 시도 전에 빨간 오류(`결제 진행 중 문제가 발생했습니다`)가 뜨고 버튼이 비활성 상태. `테스트 결제 환경입니다` 내부 문구와 영문 `Freestyle Studio` 혼용 + '1년간 사용·미사용 전액 환불' 문구 환불정책 대조 필요 **`[대표 결정 필요]`** | `app/(app)/billing/credit-packs/[id]/page.tsx` |
| **P1** | `consumer-home` · `header` | 내비게이션 구조 | 상단 메뉴 `블로그`는 닫힌 기능으로 이어지고 `나만의 영상 만들기`는 이미지가 기본인 자유 제작으로 이동. `비디오` vs `영상 템플릿` 용어 불일치 및 `크리에이터를 위한 TWINGS` 역할 호칭 노출 → 영상·이미지·캠페인·요금 4개 핵심 메뉴로 정리 및 닫힌 메뉴 숨김 | `app/(marketing)/[locale]/page.tsx` |
| **P1** | `consumer-video-catalog` · `desktop` | 닫힌 기능 노출 · 빈 섹션 | `반려동물과 함께`·`둘이서` 섹션이 플래그 off 상태에서 제목과 `모두 보기` 링크만 남긴 채 400px 빈 공간으로 남고 16:9와 9:16 카드 비율이 혼재 → 닫힌 카테고리 섹션 미렌더 처리 및 비율별 섹션 정렬 | `app/(marketing)/[locale]/video/page.tsx` |
| **P1** | `app-account` · `desktop` | 계정 화면 파편화 | 캠페인 링크 5회, `크리에이티브 스튜디오` 2회 중복 + 닫힌 기능(SNS 연결/크리에이티브 스튜디오) 진입점 노출 + 헤더와 본문 언어 전환 중복 + 원인 안내 없는 `이 환경에서는 푸시를 쓸 수 없어요` → `내 사진 · 결제/크레딧 · 알림 · 계정` 4그룹 재편 | `app/(app)/account/page.tsx` |
| **P1** | `app-campaigns-mine` · `desktop` | 선정 후 막다른 길 | `선정` 상태인데 `지금은 이 캠페인의 영상 제작이 열려 있지 않아요`만 뜨고 다음 행동·개시일·게시 마감이 부재. 미오픈 구독 전제 문구(`내 구독 이용량은 차감되지 않아요`) 노출 → 일정·할 일 1줄 표기 및 `제작비는 브랜드가 부담합니다`로 정리 | `app/(app)/campaigns/mine/page.tsx` |

### 1-B. Antigravity 시각 검수 보완 소견 (8건)

| 우선순위 | Screen ID · 뷰포트 | 카테고리 | 관찰된 경험 공백 & 개선 방향 | 소스 파일 |
| --- | --- | --- | --- | --- |
| **P0** | `app-account` · `mobile` | 모바일 헤더 겹침 | `390px` 모바일 로그인 헤더에서 `[개인 | 브랜드]` 전환 알약과 `EN | KO` 토글이 동일 위치에 직접 겹쳐 텍스트가 깨지고, 보조 내비게이션 우측 끝(`내 계...`)이 잘림 → 모바일 앱 헤더에서 언어 토글을 메뉴 안으로 이동하고 전환 pill 단독 폭 확보 | `app/(app)/account/page.tsx` |
| **P0** | `consumer-home` · `desktop` | 썸네일 공백 · 동일 이미지 반복 | 히어로 예시 영상과 `지금 가장 많이 주인공이 되는 장면` 카드(`네온 골목 달리`, `핸드헬드 시장 러닝`, 5장 화보)가 회색 그리드/빈 박스로 렌더링되고 `블루 룸`/`화이트 룸`이 동일 썸네일 공유, `영상 템플릿` 아래 280px+ 빈 여백 → 고유 포스터 미디어 연결 | `app/(marketing)/[locale]/page.tsx` |
| **P0** | `app-billing-toss-checkout` · `desktop` | 결제 시도 전 선제 오류 | `/billing/toss/[id]` 진입 직후 약관 동의 전부터 빨간 오류(`진행할 수 없습니다...`)와 비활성 버튼이 먼저 노출됨 → 위젯 초기화 대기 상태와 실제 만료/거절 오류 상태 분리 | `app/(app)/billing/toss/[id]/page.tsx` |
| **P1** | `consumer-template-detail` · `desktop` | 핵심 프레임 공백 · 길이 불일치 | `3초 만에 훑는 핵심 프레임` 4칸(`1.5s·5.3s·9.3s·13.2s`)이 빈 흰 박스로 뜨고, 가격 박스(`15초`)와 `만드는 법`(`10초 필름`) 영상 길이가 불일치 → 레시피 메타와 4프레임 스틸 동기화 | `app/(marketing)/[locale]/t/[slug]/page.tsx` |
| **P1** | `consumer-home` · `desktop` | 과금 안내 혼선 · 플로팅 위젯 | 히어로 아래 1회 결제 안내와 요금제 구독 흐름이 어긋나며, 우측 하단 강아지 AI 버튼이 스크롤 중 문장·카드 위를 가림 → 단일 과금 정책 정렬 **`[대표 결정 필요]`** 및 위젯 간섭 방지 여백 조정 | `app/(marketing)/[locale]/page.tsx` |
| **P1** | `app-billing-subscription-status` · `desktop` | 중복 CTA 링크 | 카드 등록 박스 안쪽 하단 `내 계정으로` 링크와 바깥 하단 `내 계정으로` 링크가 2회 중복 노출 → 외부 중복 링크 제거 및 스타터 이미지 전용 제약 가독성 강화 | `app/(app)/billing/subscription/[id]/page.tsx` |
| **P1** | `app-identity-selfie` · `desktop` | 저장 버튼 하단 매몰 | 사진 드롭존 아래 1,000px+ 가이드 이미지 8장 맨 밑에 동의 체크와 `내 사진 저장` 버튼이 놓여 파일 업로드 후 긴 스크롤 필요 → 동의·저장 버튼을 드롭존 바로 아래로 이동 | `app/(app)/identity/selfie/page.tsx` |
| **P1** | `app-render-detail` · `desktop` | 완료 후 여백 · 보조 행동 약화 | `[다운로드 · 공유 · 같은 얼굴로 하나 더]` 아래 `글 쓰기 ->` 링크가 작게 묻혀 있고 피드백·신고 폼 사이 여백이 큼 → 완료 후 공유/후기 및 신고 폼 컴팩트 정렬 | `app/(app)/renders/[id]/page.tsx` |

---

## 2. 브랜드 TWINGS 개발 (`--surface brand`, 총 17건)

범위: `brand` (34개) + `shared` (1개)

### 2-A. Claude Fable 5.2 감사 소견 (10건)

| 우선순위 | Screen ID · 뷰포트 | 카테고리 | 관찰된 경험 공백 & 개선 방향 | 소스 파일 |
| --- | --- | --- | --- | --- |
| **P0** | `brand-studio-home` · `desktop` | 플랜 미활성 잠금 | 이용 한도가 없는 조직은 입력창 자리에 잠금 카드(`아직 이용 한도가 활성화되지 않았어요`)만 뜨고 언제 열리는지도 `채팅으로 안내`뿐이라 첫 방문자가 이탈 → 참조 업로드·문장 작성(또는 체험 샘플)까지는 열어두고 생성 실행 시점에만 신청 안내 또는 예상 처리 시간·크레딧 명시 | `app/(brand)/brand/studio/page.tsx` |
| **P0** | `brand-studio-home` · `mobile` | 모바일 하단 탭 충돌 | 모바일에서 `아직 이용 한도가 활성화되지 않았어요` 고정 카드가 안내 카드 1~3번 위로 떠서 2번 `문장 쓰기`를 가리고, 분홍 `이용 신청` 버튼이 하단 탭 바에 의해 잘림 → 잠금 카드를 본문 흐름 안으로 내리거나 탭 바 높이 + safe-area 위로 분리 | `app/(brand)/brand/studio/page.tsx` |
| **P0** | `brand-studio-video` · `mobile` | 모바일 레이아웃 붕괴 | 모바일에서 잠금 카드가 1번 카드 설명을 덮고 CTA가 하단 탭 바에 잘리며, 상단 NLE 도구(`컷 편집`, `Premiere · DaVinci (.xml)`, `MP4 내보내기`)가 3줄로 접힘 → 모바일은 검수·공유 중심 경량화, 잠금 카드는 본문 흐름 내 배치 | `app/(brand)/brand/studio/video/page.tsx` |
| **P0** | `brand-project-participant-detail` · `desktop` | B2B 화면의 개인용 문구 | 브랜드 담당자 화면에 `얼굴 등록용 사진은 이곳에 올리지 마세요`라는 개인 사용자용 안내가 그대로 노출되고, 프로젝트로 돌아가는 뒤로가기 링크·채널 지표·시안 요약이 빠져 있음 → 상단 breadcrumb, 팔로워/시안 요약, B2B 협업 문구로 전면 교체 | `app/(brand)/brand/projects/[id]/participants/[applicationId]/page.tsx` |
| **P1** | `brand-studio-video` · `desktop` | 내부 용어 노출 | 잠금 카드가 시퀀스 레일 밑으로 끼어 제목 상단이 잘리고 `시퀀스 레일`, `72px / 200px`, `0컷 · 총 0초`, `Premiere · DaVinci (.xml)` 등 편집 용어가 0컷 미활성 상태에서도 먼저 보임 → 미활성 시 레일/내보내기 숨김 및 `작게 / 크게` 등 결과 중심 어휘 사용 | `app/(brand)/brand/studio/video/page.tsx` |
| **P1** | `brand-home` · `desktop` | 빈 썸네일과 막힌 CTA | `이렇게 시작해 보세요` 예시 3장이 전부 빈 검은 박스이며, 스튜디오 이용이 `신청 전`인데 상단 `스튜디오로 이동` 및 예시 링크 모두 잠금 화면으로 직행 → 실제 예시 이미지·영상 포스터 채우기 및 미활성 시 주 CTA `이용 신청` 전환 | `app/(brand)/brand/home/page.tsx` |
| **P1** | `brand-library` · `desktop` | 빈 미리보기 | 납품본 5개가 썸네일·파일명·종류 배지 없는 빈 검은 카드로만 보여 열어 보기 전까지 내용 판별 불가 → 영상 첫 프레임 포스터·길이 및 이미지 썸네일·하단 메타데이터(파일명/종류/날짜) 추가 | `app/(brand)/brand/library/page.tsx` |
| **P1** | `brand-room-detail` · `desktop` | 이중 경로와 경로 표시 부재 | `/brand/rooms`, `/brand/projects`, `/brand/campaigns` 3곳에 한 프로젝트가 분산돼 있고 뒤로가기(`캠페인`) vs 내부 링크(`캠페인·성과 상세`)가 엇갈림. `마스터 포맷 시사` 같은 내부 용어 노출 → 공통 breadcrumb 및 `기준 영상 확인` 등 평이한 용어로 정리 | `app/(brand)/brand/rooms/[projectId]/page.tsx` |
| **P1** | `shared-room-link` · `desktop` | 게스트 빈 화면 | 비로그인 외부 공유 게스트 화면에 `사진을 추가해 시작하세요. 사진 한 장이 컷 하나예요`라는 편집자용 문구가 노출됨 → 컷 0개인 보드 공유 차단 또는 게스트용 대기 안내 문구/브랜드 컨텍스트 표시 | `app/(share)/s/[token]/page.tsx` |
| **P2** | `brand-identity` · `header` | 브랜드 DNA 진입 부재 | `BRAND_IDENTITY_PAGE_OPEN = false`로 브랜드 DNA·메모리 입구가 닫혀 있어 로고/제품 업로드 시 컬러·금지 규칙 반영 확인 경로 부재, 스튜디오 `Prompt Architect`도 영문명만 노출 → 스튜디오 우측 패널 내 읽기 전용 '적용 중인 브랜드 기준' 요약 및 한글 부연 추가 | `app/(brand)/brand/identity/page.tsx` |

### 2-B. Antigravity 시각 검수 보완 소견 (7건)

| 우선순위 | Screen ID · 뷰포트 | 카테고리 | 관찰된 경험 공백 & 개선 방향 | 소스 파일 |
| --- | --- | --- | --- | --- |
| **P1** | `brand-studio-editor-v2` · `desktop` | 타임라인 눈금 겹침 · 빈 캔버스 | 타임라인 좌측 헤더에서 세로 재생선(`0:00:00`)과 눈금·`내레이션` 라벨이 겹치고, 빈 중앙 프리뷰에 클립 가져오기 버튼 없이 `말로 편집` 추천칩만 노출 → 타임라인 눈금 안전 여백 확보 및 프리뷰 내 `+ 에셋에서 클립 넣기` 직행 버튼 추가 | `app/(brand)/brand/studio/editor/page.tsx` |
| **P1** | `brand-billing` · `desktop` | 플랜 카드 비교 스펙 누락 | `29/49/69 플랜`(29/49/69만 원) 카드 본문에 월 포함 크레딧(할당량)과 기본 저장 한도(`200/400/800 GB`) 스펙이 적혀 있지 않음 → `이용 신청` 전 B2B 담당자가 즉시 비교할 수 있도록 카드 안에 3줄 핵심 한도 표기 | `app/(brand)/brand/billing/page.tsx` |
| **P1** | `brand-project-participants` · `desktop` | 경로-탭 불일치 · 초과 게이지 | `/participants` URL 진입 시에도 `캠페인 결과` 탭이 먼저 열려 기대와 다르고, `목표 대비 현황 · 조회수 27,000 / 10,000` 프로그레스 바가 100% 초과(`270% 달성`) 상태를 구분 표시 못함 → URL-활성 탭 동기화 및 초과 달성 배지 추가 | `app/(brand)/brand/projects/[id]/participants/page.tsx` |
| **P1** | `brand-project-detail` · `mobile` | 모바일 탭 우측 클리핑 | `390px` 모바일 프로젝트 상세 상단 탭(`캠페인 결과 · 브리프 · 콘텐츠 확인 · 지원자 · 결...`) 우측 끝(`결제·리포트·파일`)이 잘리며 스크롤 힌트 없음 → 모바일 우측 페이드/화살표 힌트 또는 섹션 셀렉터 적용 | `app/(brand)/brand/projects/[id]/page.tsx` |
| **P1** | `brand-inbox` · `desktop` | 빈 알림함 행동 유도 부재 | `/brand/inbox` 빈 상태에서 거대한 좌우 영역에 `받은 메시지가 없어요` / `왼쪽에서 대화를 골라 주세요`만 노출돼 `@멘션` 공유 시작점이 없음 → `스튜디오 시안 @멘션 공유하기` 및 `팀원 초대` 바로가기 CTA 배치 | `app/(brand)/brand/inbox/page.tsx` |
| **P1** | `brand-studio-home` · `desktop` | 우측 기본 탭 · 버튼 위계 | 초기 진입 시 우측 사이드바 기본 탭이 `업로드`로 열려 기존 `브랜드 에셋`/`폴더`가 가려지고, 결과 0건인데도 상단 검은 `디테일 편집 시작하기` 버튼이 가장 강하게 강조됨 → 기본 탭을 `브랜드 에셋`으로 조정하고 빈 상태 버튼 위계 정리 | `app/(brand)/brand/studio/page.tsx` |
| **P1** | `brand-library` · `desktop` | '에셋과 프롬프트 검색' 내부 용어 | 보관함 검색 입력창 플레이스홀더에 브랜드 고객에게 불필요한 내부 용어(`프롬프트`)가 노출되고 5개 카드에 메타데이터가 전무 → `에셋 이름·태그 검색`으로 순화 및 카드 하단 파일명·용량·유형 아이콘 표시 | `app/(brand)/brand/library/page.tsx` |

---

## 3. 어드민 TWINGS 개발 (`--surface admin`, 총 16건)

범위: `admin` (47개)

### 3-A. Claude Fable 5.2 감사 소견 (10건)

| 우선순위 | Screen ID · 뷰포트 | 카테고리 | 관찰된 경험 공백 & 개선 방향 | 소스 파일 |
| --- | --- | --- | --- | --- |
| **P0** | `admin-queue-home` · `desktop` | 대기열 분산 | 홈 대기열은 `브랜드 없음`으로 뜨지만 같은 시점에 브랜드 작업공간에는 `처리할 캠페인 2`, 프로젝트 룸에는 `새 의뢰 3행`이 대기 중 → 브랜드 의뢰·룸 답장 대기·스튜디오 리뷰·미발행 청구서를 홈 `지금 처리할 일`에 동일 기준으로 통합하고 즉시 이동 링크 제공 | `app/(admin)/admin/page.tsx` |
| **P0** | `admin-prompts-qc` · `desktop` | 발행 전 안전장치 | 라이브 템플릿 18개의 QC 테스트 기록이 전부 0건이고 자동 QC 기준 인물도 미등록 상태 → 공개 전환 게이트에 `QC 통과 1건 이상` 필수화 및 최상단 기준 인물 등록 배너 배치 | `app/(admin)/admin/prompts/qc/page.tsx` |
| **P1** | `admin-prompts-qc` · `desktop` | 일괄 처리 병목 | 기록 없는 템플릿 18개를 `여기서 테스트`로 1건씩 눌러야 하며 실행 전 예상 원가 미표시. 검수 대기 템플릿(`Underwater drift`)이 맨 아래에 묻혀 있음 → 체크박스 다중 선택·예상 원가 미리보기·검수 대기 상단 고정 | `app/(admin)/admin/prompts/qc/page.tsx` |
| **P1** | `admin-prompts` · `desktop` | 검수 진입 · 오조작 | 검수 대기 카드에 바로 `검토하기`/QC 진입 버튼이 없고, 반대로 라이브 카드의 `추천으로/추천 해제`는 확인 팝업 없이 원클릭 즉시 반영. 가격 누락 공개 카드 경고 부재 → 검토 주 버튼 추가 및 추천 토글 확인/Undo 도입 | `app/(admin)/admin/prompts/page.tsx` |
| **P1** | `admin-brand-workspace` · `desktop` | 메뉴명 불일치 | 사이드바·브레드크럼은 `브랜드 작업공간`인데 화면 H1은 `캠페인 운영`이고 크리에이터 캠페인 메뉴(`캠페인`)와 용어가 충돌하며 조직/캠페인이 한 페이지에 혼재 → 제목·메뉴 통일 및 `조직` / `브랜드 의뢰` 탭 분리 | `app/(admin)/admin/brand-workspace/page.tsx` |
| **P1** | `admin-brand-rooms` · `desktop` | 대기열 분산 | 프로젝트 룸과 브랜드 작업공간이 같은 프로젝트 3건을 중복 나열하고 `답 기다림` 열이 전부 `—`라 긴급도 정렬 불가. 1건 처리 시 룸·리뷰·캠페인·청구 메뉴 4곳 이동 필요 → 통합 프로젝트 행 링크 + 답 대기 경과 시간 정렬 | `app/(admin)/admin/brand-rooms/page.tsx` |
| **P1** | `admin-brand-studio-review-detail` · `desktop` | 경로 표시 · 오발신 | 스튜디오 리뷰 상세인데 사이드바/브레드크럼 강조가 `브랜드 작업공간`으로 잡혀 뒤로가기(`← 스튜디오 리뷰`)와 어긋나고 `팀만 보기` 토글이 기본 꺼짐이라 내부 메모가 브랜드에 오발신될 위험. `승인하기` 주체 모호 + 빈 영상 상태 업로드 안내 부재 | `app/(admin)/admin/brand-studio/reviews/[id]/page.tsx` |
| **P1** | `admin-payments` · `desktop` | 레코드 연결 | 결제 상태 재확인이 주문 UUID 수동 입력에 의존하고 결제 ↔ 렌더 ↔ 환불 대상 간 양방향 링크가 없으며 원가(USD)와 매출(KRW)을 대조할 수 없음 → 행별 `상태 다시 확인` 버튼 및 렌더 실패-환불 연결 컬럼 추가 | `app/(admin)/admin/payments/page.tsx` |
| **P1** | `admin-brand-billing` · `desktop` | 위험 설정 분리 | 월간 청구·입금 확인 실무 화면 하단에 플랜별 기본 한도 일괄 변경/해제 같은 고위험 설정이 함께 배치되어 있고, 상단은 0건 섹션 5개가 길게 늘어짐 → 한도 전역 설정 별도 분리 및 빈 섹션 접기 | `app/(admin)/admin/brand-billing/page.tsx` |
| **P2** | `admin-queue-home` · `desktop` | 중복 요약 | `지금 처리할 일` 3행과 아래 `캠페인·크리에이티브·안전 대기열 4건` 표가 동일 수치를 중복 노출하고 빈 대기열 카드가 공간을 차지 → 건수 있는 대기열만 단일 목록으로 통합하고 0건은 1줄 축약 | `app/(admin)/admin/page.tsx` |

### 3-B. Antigravity 시각 검수 보완 소견 (6건)

| 우선순위 | Screen ID · 뷰포트 | 카테고리 | 관찰된 경험 공백 & 개선 방향 | 소스 파일 |
| --- | --- | --- | --- | --- |
| **P1** | `admin-queue-home` · `mobile` | 모바일 우선 작업 매몰 | 모바일(`390px`)에서 상단 4개 액션 버튼·4개 통계 카드·5개 검색 탭이 600px+ 차지해 정작 급한 `지금 처리할 일`이 첫 뷰포트 아래로 밀림 → 모바일에서 `지금 처리할 일`을 상단 요약 칩 바로 아래로 끌어올림 | `app/(admin)/admin/page.tsx` |
| **P1** | `admin-renders` · `desktop` | 실패 원인별 필터 · 원가 대조 | `제공사 원가 $0.00`만 표시되고 결제 매출(KRW) 대조나 `얼굴 미검출 / 제공사 오류 / 타임아웃` 같은 실패 원인 필터 칩이 없음 → 실패 원인별 필터 칩과 결제 상태 배지 추가 | `app/(admin)/admin/renders/page.tsx` |
| **P1** | `admin-payments` · `desktop` | 환경 대비 약화 · 수동 UUID 의존 | 상단 `현재 배포 환경: 테스트` 배지 시인성이 약해 라이브 환경 오인 위험이 있고, 상태 재조회가 주문 UUID 붙여넣기에만 의존 → 라이브 경고 대비 강화 및 최근 미확인·실패 주문 1클릭 재조회 표 제공 | `app/(admin)/admin/payments/page.tsx` |
| **P1** | `admin-prompts` · `desktop` | 썸네일 공백 · 하단 링크 과밀 | 25개 카드 중 21개가 회색 그리드 박스로 렌더링되어 포맷 식별이 안 되고 하단 4개 텍스트 링크(`상세보기·편집·사이트에서 보기·추천으로`)가 밀집해 오클릭 위험 → 정지 프레임 포스터 자동 매핑 및 액션 메뉴 정리 | `app/(admin)/admin/prompts/page.tsx` |
| **P1** | `admin-campaigns` · `desktop` | 메뉴명-안내 충돌 · 슬러그 강조 | 상단 안내에 `브랜드 의뢰는 별도 탭(브랜드 의뢰)에 있습니다`라 적혀 있으나 사이드바에 해당 메뉴명 부재, 목록 행이 한글 제목 대신 영문 슬러그를 굵게 강조 → 안내-메뉴명 일치 및 한글 제목 우선 표기 | `app/(admin)/admin/campaigns/page.tsx` |
| **P1** | `admin-brand-workspace` · `desktop` | 상하 목록 중복 · 버튼명 불일치 | `처리할 캠페인 2`와 바로 아래 `전체 캠페인 3` 표에 같은 캠페인 2건이 중복 노출되고, 우상단 `B2B 과금 현황 ->` vs 좌측 메뉴 `B2B 과금·정산` 명칭이 다름 → 필터 통합 단일 테이블화 및 메뉴명 통일 | `app/(admin)/admin/brand-workspace/page.tsx` |
