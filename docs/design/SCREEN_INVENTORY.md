# TWINGS Web Screen Inventory (Single Source Snapshot)

> Auto-generated from `lib/design/screen-atlas.ts` via `npm run atlas:export`. Do not edit by hand.
> Live Governance UI: `admin.twings.app/screen-atlas` (`/admin/screen-atlas`) | Team Share Bundle: `docs/design/atlas-share/twings-screen-atlas.html`

## Summary

- **Total screens**: 146
- **By surface**: `consumer-public` 23 · `consumer-app` 37 · `brand` 34 · `shared` 1 · `admin` 51
- **By status**: `live` 91 · `flag_off` 47 · `legacy` 8
- **Captured WebP shots**: 244 (captured 2026-12-15 06:58)

## 1. 진입 · 포맷 탐색 (`consumer-public`, 6)

방문자가 처음 만나 영상·이미지·특수 포맷을 고르는 공개 쇼케이스 흐름

| # | ID | 경로 | 화면명 | 상태 | 기획 의도 | 핵심 행동 (CTA) | 소스 파일 | 연결 도메인 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `consumer-home` | `/[locale]` | 개인 홈 랜딩 | `live` | 내 얼굴로 트렌드 영상·사진을 만드는 서비스 가치를 3초 안에 보여주고 포맷으로 보낸다. | 인기 포맷 선택 / 내 얼굴로 만들기 | `app/(marketing)/[locale]/page.tsx` | `prompts`, `campaigns`, `creator-subscriptions`, `content` |
| 2 | `consumer-video-catalog` | `/[locale]/video` | 영상 템플릿 카탈로그 | `live` | 추천순·용도 필터·9:16 릴스 프리뷰로 원하는 영상 포맷을 빠르게 고르게 한다. | 영상 템플릿 상세 진입 | `app/(marketing)/[locale]/video/page.tsx` | `prompts`, `seo`, `flags` |
| 3 | `consumer-image-catalog` | `/[locale]/image` | 이미지 템플릿 카탈로그 | `live` | 4:5 화보·룩북·프로필 이미지 포맷을 한 피드로 탐색하고 선택하게 한다. | 이미지 템플릿 상세 진입 | `app/(marketing)/[locale]/image/page.tsx` | `prompts`, `seo` |
| 4 | `consumer-couple-catalog` | `/[locale]/couple` | 커플 템플릿 | `flag_off` (`TWINGS_COUPLE_TEMPLATES`) | 두 사람 동의 기반으로 함께 나오는 커플 포맷만 모아 보여준다(약관 개정 전 닫힘). | 커플 포맷 선택 | `app/(marketing)/[locale]/couple/page.tsx` | `flags`, `seo` |
| 5 | `consumer-pet-catalog` | `/[locale]/pet` | 반려동물 템플릿 | `flag_off` (`TWINGS_PET_TEMPLATES`) | 내 얼굴+반려동물 또는 반려동물 단독 포맷을 모아 탐색한다. | 반려동물 포맷 선택 | `app/(marketing)/[locale]/pet/page.tsx` | `flags`, `seo` |
| 6 | `consumer-direct-studio` | `/[locale]/direct` | 자유 제작 / 디렉트 스튜디오 | `live` (`FREESTYLE_STUDIO`) | 정해진 템플릿 외에 내 사진으로 직접 장면을 요청·실험하는 진입 화면. | 장면 생성 시작 / 크리에이터 연결 | `app/(marketing)/[locale]/direct/page.tsx` | `freestyle`, `prompts`, `creator-platform`, `content` |

## 2. 템플릿 결정 · 크리에이티브 허브 (`consumer-public`, 7)

포맷 상세에서 내 얼굴 생성으로 전환하거나 AI 크리에이티브 프로필·제작 노트를 보는 흐름

| # | ID | 경로 | 화면명 | 상태 | 기획 의도 | 핵심 행동 (CTA) | 소스 파일 | 연결 도메인 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `consumer-template-detail` | `/[locale]/t/[slug]` | 템플릿 상세 (만들기 결정) | `live` | 예시 영상·비포/애프터를 보고 셀카 선택 → 구독/결제로 바로 생성을 시작하는 핵심 전환 화면. | 내 얼굴로 만들기 (MakeSheet 열기) | `app/(marketing)/[locale]/t/[slug]/page.tsx` | `prompts`, `twings`, `renders`, `identity`, `billing`, `recipes` |
| 2 | `consumer-creators-program` | `/[locale]/creators` | AI 크리에이티브 모집 안내 | `flag_off` (`TWINGS_CREATOR_APPLICATIONS`) | 템플릿을 올리고 80% 수익을 나누는 AI 크리에이티브 프로그램 혜택과 지원 진입. | 크리에이티브 지원하기 | `app/(marketing)/[locale]/creators/page.tsx` | `creator-platform`, `seo` |
| 3 | `consumer-makers-directory` | `/[locale]/makers` | AI 크리에이티브 디렉토리 | `flag_off` (`TWINGS_MAKER_BLOG`) | 검증된 공개 AI 크리에이티브 목록과 대표 템플릿·포스트 수를 탐색한다. | 크리에이티브 프로필 열기 | `app/(marketing)/[locale]/makers/page.tsx` | `makers`, `posts`, `prompts` |
| 4 | `consumer-maker-profile` | `/[locale]/makers/[handle]` | AI 크리에이티브 공개 프로필 | `live` | 크리에이티브의 소개·작업 도구·공개 템플릿·대표 포트폴리오를 모아 보여준다. | 메이커 템플릿 선택 | `app/(marketing)/[locale]/makers/[handle]/page.tsx` | `makers`, `prompts`, `posts`, `creator-platform` |
| 5 | `consumer-maker-blog-feed` | `/[locale]/blog` | 메이커 제작 노트 피드 | `flag_off` (`TWINGS_MAKER_BLOG`) | SNS 댓글/DM으로 흩어진 제작법과 프롬프트 노하우를 TWINGS 내 글 피드로 흡수한다. | 제작 노트 읽기 | `app/(marketing)/[locale]/blog/page.tsx` | `posts`, `makers`, `prompts` |
| 6 | `consumer-maker-blog-list` | `/[locale]/makers/[handle]/blog` | 크리에이티브별 제작 노트 목록 | `flag_off` (`TWINGS_MAKER_BLOG`) | 특정 AI 크리에이티브가 작성한 제작 노트 전체를 모아 본다. | 상세 노트 열기 | `app/(marketing)/[locale]/makers/[handle]/blog/page.tsx` | `posts`, `makers`, `prompts` |
| 7 | `consumer-maker-blog-post` | `/[locale]/makers/[handle]/blog/[slug]` | 메이커 제작 노트 + 바로 만들기 | `flag_off` (`TWINGS_MAKER_BLOG`) | 제작 노트 본문과 연결된 템플릿의 내 얼굴로 만들기 시트를 한 화면에 결합한다. | 글 읽고 바로 내 얼굴로 만들기 | `app/(marketing)/[locale]/makers/[handle]/blog/[slug]/page.tsx` | `posts`, `makers`, `prompts`, `renders`, `template-director` |

## 3. 브랜드 소개 · 공개 캠페인 (`consumer-public`, 5)

B2B 고객이 브랜드 스튜디오를 이해하고 문의·사례·공개 캠페인 상세로 들어오는 입구

| # | ID | 경로 | 화면명 | 상태 | 기획 의도 | 핵심 행동 (CTA) | 소스 파일 | 연결 도메인 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `consumer-brands-landing` | `/[locale]/brands` | 브랜드 스튜디오 소개 랜딩 | `live` | 브랜드를 이해하는 올인원 마케팅 에셋 스튜디오 가치를 증명하고 데모·문의로 전환한다. | 브랜드 제작·데모 문의 제출 | `app/(marketing)/[locale]/brands/page.tsx` | `content`, `campaigns`, `legal`, `seo` |
| 2 | `consumer-brand-stories` | `/[locale]/brands/stories` | 브랜드 고객 사례 목록 | `live` | 글로벌 AI 플랫폼 등 실제 집행 사례와 성과 수치를 요약 카드로 보여준다. | 사례 상세 보기 | `app/(marketing)/[locale]/brands/stories/page.tsx` | `campaigns`, `seo` |
| 3 | `consumer-brand-story-detail` | `/[locale]/brands/stories/[slug]` | 브랜드 고객 사례 상세 | `live` | 캠페인 목표, 제작 포맷, 릴스 결과물과 트래픽 수치를 상세히 전달해 신뢰를 확보한다. | 우리 브랜드 캠페인 의뢰하기 | `app/(marketing)/[locale]/brands/stories/[slug]/page.tsx` | `campaigns`, `seo` |
| 4 | `consumer-campaigns-public` | `/[locale]/campaigns` | 공개 크리에이터 캠페인 목록 | `live` | 모집 중인 브랜드 캠페인을 공개하고 크리에이터·브랜드 양측의 참여 흐름을 안내한다. | 캠페인 상세 보기 | `app/(marketing)/[locale]/campaigns/page.tsx` | `campaigns`, `prompts`, `influencers`, `seo` |
| 5 | `consumer-campaign-detail` | `/[locale]/campaigns/[slug]` | 공개 캠페인 상세 | `live` | 캠페인 보상·조건·예시 포맷을 확인하고 지원하기 화면으로 넘긴다. | 캠페인 지원하기 | `app/(marketing)/[locale]/campaigns/[slug]/page.tsx` | `campaigns`, `prompts`, `flags`, `seo` |

## 4. 요금 · FAQ · 약관 (`consumer-public`, 5)

월간 구독 요금표, 질문답변, 법적 약관 및 계정 삭제 안내 흐름

| # | ID | 경로 | 화면명 | 상태 | 기획 의도 | 핵심 행동 (CTA) | 소스 파일 | 연결 도메인 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `consumer-pricing` | `/[locale]/pricing` | 요금제 안내 | `live` | 통합 크레딧 월 구독 4티어와 크레딧 환산을 투명하게 비교하고 구독 가입을 유도한다. | 월간 구독 시작 / 포맷 둘러보기 | `app/(marketing)/[locale]/pricing/page.tsx` | `creator-subscriptions`, `twings`, `prompts`, `flags` |
| 2 | `consumer-faq` | `/[locale]/faq` | 자주 묻는 질문 (FAQ) | `live` | 이용 방법, 초상권·얼굴 보호, 결제/환불, 브랜드 문의를 카테고리별로 명확히 답한다. | 원하는 포맷 보러 가기 | `app/(marketing)/[locale]/faq/page.tsx` | `faq`, `creator-subscriptions`, `seo` |
| 3 | `consumer-legal-doc` | `/[locale]/legal/[doc]` | 약관 · 개인정보 · 환불정책 | `live` | 서비스 절차·얼굴 처리·환불 규정의 법적 단일 원본 문서를 제공한다. | 약관 조항 확인 | `app/(marketing)/[locale]/legal/[doc]/page.tsx` | `legal`, `creator-subscriptions` |
| 4 | `consumer-delete-account-guide` | `/[locale]/delete-account` | 계정·얼굴 데이터 삭제 안내 | `live` | 앱스토어/플레이스토어 심사 및 개인정보 규정 준수를 위해 공개 URL에서 계정 삭제 절차를 안내한다. | 로그인 후 내 계정 삭제 열기 | `app/(marketing)/[locale]/delete-account/page.tsx` | `account`, `legal`, `seo` |
| 5 | `consumer-legacy-playbook-detail` | `/[locale]/p/[slug]` | [레거시] 플레이북 상세 | `legacy` (`PLAYBOOKS_IN_NAV`) | 초기 프롬프트/블록 CMS 시절 상세 화면. 네비에서 숨겨졌으나 기존 URL 호환을 위해 남아 있음. | 로그인 열람 / 업그레이드(레거시) | `app/(marketing)/[locale]/p/[slug]/page.tsx` | `content`, `billing`, `events` |

## 5. 로그인 · 내 얼굴 · 계정 (`consumer-app`, 8)

OAuth/인앱 탈출 로그인, 정면 셀카 등록·보관, 성인·SNS 인증 및 계정 관리 흐름

| # | ID | 경로 | 화면명 | 상태 | 기획 의도 | 핵심 행동 (CTA) | 소스 파일 | 연결 도메인 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `app-auth-choose` | `/auth/choose` | 로그인 수단 선택 | `live` | 카카오·구글·애플 로그인을 제공하고 원래 작업 경로(`next`)로 안전하게 복귀시킨다. | 소셜 계정으로 계속하기 | `app/(app)/auth/choose/page.tsx` | `auth`, `mobile`, `routing`, `legal` |
| 2 | `app-auth-open-in-browser` | `/auth/open-in-browser` | 인앱 브라우저 탈출 안내 | `live` | 인스타그램 등 인앱 브라우저에서 구글 OAuth 차단을 피하기 위해 기본 브라우저로 열게 유도한다. | 외부 브라우저로 열기 / 링크 복사 | `app/(app)/auth/open-in-browser/page.tsx` | `auth`, `routing`, `seo` |
| 3 | `app-auth-review` | `/auth/review` | PG · 앱 심사용 계정 로그인 (닫힘) | `legacy` (`TWINGS_REVIEW_LOGIN`) | 토스·스토어 심사 승인 완료 후 기본 비활성(404) 처리된 구 심사용 로그인 화면. | 심사 계정 로그인 (비활성) | `app/(app)/auth/review/page.tsx` | `auth`, `i18n` |
| 4 | `app-identity-selfie` | `/identity/selfie` | 내 얼굴 셀카 등록 · 관리 | `live` | 정면 셀카를 촬영·업로드하고 초상권 동의 후 기본 얼굴로 지정·관리한다. | 정면 셀카 등록 / 기본 설정 | `app/(app)/identity/selfie/page.tsx` | `identity`, `prompts`, `auth` |
| 5 | `app-identity-verify` | `/identity/verify` | 인물 본인 확인 (성인·라이브니스) | `live` | 필요 시 본인 확인 및 성인 여부 인증을 완료해 생성 안전장치를 통과시킨다. | 본인 확인 완료하기 | `app/(app)/identity/verify/page.tsx` | `identity`, `renders`, `billing` |
| 6 | `app-identity-social` | `/identity/social` | SNS 계정 연동 (인플루언서 인증) | `flag_off` (`TWINGS_INFLUENCERS`) | 인스타그램/틱톡 팔로워 3,000+ 연동을 인증해 캠페인 참여 자격을 연다. | SNS 프로필 연결 · 인증 요청 | `app/(app)/identity/social/page.tsx` | `influencers`, `campaigns`, `auth` |
| 7 | `app-account` | `/account` | 내 계정 · 셀카 · 알림 · 구독 현황 | `live` | 내 셀카 라이브러리, 구독 크레딧 잔액, 이메일·웹푸시 알림 설정, 로그아웃을 한 곳에서 관리한다. | 셀카/알림/구독 관리 | `app/(app)/account/page.tsx` | `account`, `identity`, `notify`, `creator-subscriptions`, `template-look` |
| 8 | `app-account-delete` | `/account/delete` | 회원 탈퇴 · 데이터 영구 삭제 | `live` | 사용자가 직접 계정과 얼굴 사진·생성 이력을 영구 삭제 신청할 수 있는 셀프 탈퇴 화면. | 계정 영구 삭제 확인 | `app/(app)/account/delete/page.tsx` | `account`, `legal`, `auth` |

## 6. 구독 · 크레딧 · 결제 관리 (`consumer-app`, 12)

월 구독 가입·업그레이드, 크레딧 팩 주문 및 은퇴한 구형 단건·Stripe 복귀 화면

| # | ID | 경로 | 화면명 | 상태 | 기획 의도 | 핵심 행동 (CTA) | 소스 파일 | 연결 도메인 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `app-billing-subscription` | `/billing/subscription` | 월 구독 가입 · 결제 | `flag_off` (`CREATOR_SUBSCRIPTION_PUBLIC`) | 웹/스토어 환경에 맞춰 월간 통합 크레딧 구독 약관 동의 및 정기결제 등록을 진행한다. | 약관 동의 후 구독 시작 | `app/(app)/billing/subscription/page.tsx` | `creator-subscriptions`, `mobile`, `auth` |
| 2 | `app-billing-subscription-upgrade` | `/billing/subscription/upgrade` | 구독 플랜 업그레이드 | `flag_off` (`CREATOR_SUBSCRIPTION_PUBLIC`) | 기존 구독자가 상위 크레딧 플랜으로 즉시 일할/전환 업그레이드하는 화면. | 상위 플랜 변경 확정 | `app/(app)/billing/subscription/upgrade/page.tsx` | `creator-subscriptions`, `mobile` |
| 3 | `app-billing-subscription-terms` | `/billing/subscription/terms` | 정기결제 · 크레딧 이월 약관 | `flag_off` (`CREATOR_SUBSCRIPTION_PUBLIC`) | 월간 크레딧 이월·7일 미사용 환불·해지 조건을 명확히 고지한다. | 구독 약관 확인 후 돌아가기 | `app/(app)/billing/subscription/terms/page.tsx` | `creator-subscriptions`, `db` |
| 4 | `app-billing-subscription-return` | `/billing/subscription/return` | 구독 빌링키 등록 복귀 | `flag_off` (`CREATOR_SUBSCRIPTION_PUBLIC`) | PG 빌링키 인증 후 돌아와 최종 승인 처리 및 결과 화면으로 이어준다. | 구독 활성화 확인 | `app/(app)/billing/subscription/return/page.tsx` | `creator-subscriptions`, `mobile` |
| 5 | `app-billing-subscription-status` | `/billing/subscription/[id]` | 구독 결제 상세 상태 | `flag_off` (`CREATOR_SUBSCRIPTION_PUBLIC`) | 특정 구독 등록 건의 처리 상태와 크레딧 지급 완료 여부를 표시한다. | 포맷 만들러 가기 / 계정 이동 | `app/(app)/billing/subscription/[id]/page.tsx` | `creator-subscriptions`, `mobile` |
| 6 | `app-billing-credit-pack` | `/billing/credit-packs/[id]` | 프리스타일 크레딧 팩 결제 | `flag_off` (`FREESTYLE_CREDIT_PACKS`) | 자유 스튜디오용 추가 크레딧 팩 주문을 토스 결제위젯으로 승인받는다. | 크레딧 팩 결제하기 | `app/(app)/billing/credit-packs/[id]/page.tsx` | `freestyle`, `billing` |
| 7 | `app-billing-credit-pack-return` | `/billing/credit-packs/return` | 크레딧 팩 결제 승인 복귀 | `flag_off` (`FREESTYLE_CREDIT_PACKS`) | 토스 인증 리다이렉트 이후 크레딧 팩 결제를 최종 확정하고 스튜디오로 돌린다. | 스튜디오로 돌아가기 | `app/(app)/billing/credit-packs/return/page.tsx` | `i18n`, `billing` |
| 8 | `app-billing-toss-checkout` | `/billing/toss/[id]` | [레거시] 토스 단건 템플릿 결제창 | `legacy` (`TWINGS_SINGLE_PURCHASE`) | 월간 구독 전환에 따라 은퇴한 과거 단건 결제 주문의 상태 조회·환불 확인용 레거시 경로. | 월간 구독으로 이동 / 주문 확인 | `app/(app)/billing/toss/[id]/page.tsx` | `billing`, `prompts` |
| 9 | `app-billing-toss-return` | `/billing/toss/return` | [레거시] 토스 단건 결제 승인 복귀 | `legacy` (`TWINGS_SINGLE_PURCHASE`) | 구형 단건 결제 인증 완료 콜백을 처리하고 구독/작품 보관함으로 안내하는 레거시 경로. | 렌더 상태 페이지 이동(레거시) | `app/(app)/billing/toss/return/page.tsx` | `i18n`, `billing` |
| 10 | `app-billing-legacy-success` | `/billing/success` | [레거시] 구형 Stripe 결제 성공 리다이렉트 | `legacy` | 은퇴한 월 $9 Stripe 구독 성공 경로를 현행 안내 페이지로 안전하게 리다이렉트한다. | 현행 계정/요금으로 이동 | `app/(app)/billing/success/page.tsx` | `billing` |
| 11 | `app-billing-legacy-cancelled` | `/billing/cancelled` | [레거시] 구형 Stripe 결제 취소 리다이렉트 | `legacy` | 은퇴한 Stripe 결제 취소 복귀 URL 리다이렉트 처리. | 요금제로 복귀 | `app/(app)/billing/cancelled/page.tsx` | `billing` |
| 12 | `app-billing-legacy-upgrade` | `/billing/upgrade` | [레거시] 구형 Stripe 업그레이드 리다이렉트 | `legacy` | 은퇴한 Stripe 업그레이드 URL을 현행 요금/구독 경로로 리다이렉트한다. | 현행 업그레이드로 이동 | `app/(app)/billing/upgrade/page.tsx` | `billing` |

## 7. 내 작품 · 대기 · 결과 · 공유 (`consumer-app`, 4)

생성 대기열 추적, 완성 결과 다운로드·피드백, 외부 공유 카드 및 스태프 테스트 프리뷰

| # | ID | 경로 | 화면명 | 상태 | 기획 의도 | 핵심 행동 (CTA) | 소스 파일 | 연결 도메인 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `app-renders-gallery` | `/renders` | 내 작품 보관함 | `live` | 내가 생성 중이거나 완성한 영상·화보 목록을 모아 보고 다시 열어본다. | 작품 상세 열기 / 다운로드 | `app/(app)/renders/page.tsx` | `renders`, `prompts`, `billing` |
| 2 | `app-render-detail` | `/renders/[id]` | 렌더 대기 · 완성 결과 | `live` | 3단계 생성 대기(ETA·푸시 알림 선택) 후 완성 영상 다운로드·공유 카드·별점 피드백을 수행한다. | 결과물 저장 · 공유 링크 복사 | `app/(app)/renders/[id]/page.tsx` | `renders`, `prompts`, `identity`, `notify` |
| 3 | `app-render-share` | `/r/[id]/[token]` | 완성작 공개 공유 카드 | `live` | 친구가 공유 링크를 열었을 때 결과 영상과 함께 "나도 이 포맷으로 만들기" 바이럴 유입을 만든다. | 나도 이 포맷으로 만들기 | `app/(app)/r/[id]/[token]/page.tsx` | `renders`, `prompts`, `seo` |
| 4 | `app-render-staff-preview` | `/renders/preview/[slug]` | [스태프 전용] 템플릿 내부 테스트 렌더 | `live` | 공개 전/후 템플릿을 소비자 화면과 똑같은 UI로 스태프 Sunra 테스트 레인에서 검증한다. | 테스트 렌더 실행 | `app/(app)/renders/preview/[slug]/page.tsx` | `renders`, `prompts`, `template-director`, `twings` |

## 8. 캠페인 참여 · 초대 패스 (`consumer-app`, 7)

인플루언서가 캠페인에 지원·선정 후 지정 템플릿으로 제작·링크 제출하는 흐름

| # | ID | 경로 | 화면명 | 상태 | 기획 의도 | 핵심 행동 (CTA) | 소스 파일 | 연결 도메인 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `app-campaigns-open` | `/campaigns/open` | 참여 가능 캠페인 보드 (앱) | `flag_off` (`TWINGS_INFLUENCERS`) | SNS 인증을 마친 크리에이터가 지원·초대받은 브랜드 캠페인 목록을 확인한다. | 캠페인 지원 / 제작하기 | `app/(app)/campaigns/open/page.tsx` | `campaigns`, `influencers`, `prompts` |
| 2 | `app-campaign-apply` | `/campaigns/[slug]/apply` | 캠페인 지원서 제출 | `live` | 크리에이터가 SNS 계정, 참여 메시지, 조건 확인을 입력해 캠페인 지원을 신청한다. | 지원서 제출하기 | `app/(app)/campaigns/[slug]/apply/page.tsx` | `campaigns`, `influencers`, `auth` |
| 3 | `app-campaign-join` | `/campaigns/[slug]/join` | 초대 캠페인 수락 | `live` | 브랜드가 직접 초대한 크리에이터가 조건을 확인하고 즉시 참여를 확정한다. | 초대 수락하고 참여하기 | `app/(app)/campaigns/[slug]/join/page.tsx` | `campaigns`, `billing`, `auth` |
| 4 | `app-campaign-make` | `/campaigns/[slug]/make` | 캠페인 지정 포맷 제작 (무결제) | `live` | 선정된 크리에이터가 브랜드가 지정한 템플릿과 레퍼런스로 결제 없이 결과물을 생성한다. | 캠페인 영상 생성하기 | `app/(app)/campaigns/[slug]/make/page.tsx` | `campaigns`, `renders`, `auth` |
| 5 | `app-campaigns-mine` | `/campaigns/mine` | 내 참여 캠페인 목록 | `live` | 지원·선정·제작·게시 링크 제출·정산 대기 상태를 크리에이터 관점에서 추적한다. | 참여 상세 / 게시 링크 등록 | `app/(app)/campaigns/mine/page.tsx` | `campaigns`, `influencers`, `renders` |
| 6 | `app-campaign-participation-detail` | `/campaigns/participations/[id]` | 캠페인 참여 상세 · 게시 URL 제출 | `live` | 선정된 캠페인의 제작물 확인, SNS 업로드 URL 제출, 검수 메모 및 정산 내역을 확인한다. | SNS 게시 링크 제출 | `app/(app)/campaigns/participations/[id]/page.tsx` | `campaigns`, `billing`, `auth` |
| 7 | `app-template-pass` | `/t/[code]` | 브랜드 템플릿 패스 수령 · 서명 | `live` | 브랜드가 발급한 초대 코드로 크리에이터가 계약 동의 후 전용 템플릿 제작권을 받는다. | 동의 후 템플릿 패스 받기 | `app/(app)/t/[code]/page.tsx` | `brands`, `billing`, `auth` |

## 9. AI 크리에이티브 스튜디오 · 커뮤니티 (`consumer-app`, 6)

템플릿 공급자 지원·레시피 작업실·블로그 편집 및 커뮤니티 흐름

| # | ID | 경로 | 화면명 | 상태 | 기획 의도 | 핵심 행동 (CTA) | 소스 파일 | 연결 도메인 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `app-creators-apply` | `/creators/apply` | AI 크리에이티브 지원 신청 | `flag_off` (`TWINGS_CREATOR_APPLICATIONS`) | 포트폴리오·주요 AI 툴·활동명을 등록해 템플릿 공급자 승인을 신청한다. | 지원서 제출하기 | `app/(app)/creators/apply/page.tsx` | `creator-platform`, `creators`, `auth` |
| 2 | `app-creators-workspace` | `/creators/workspace` | 크리에이티브 스튜디오 (메이커 홈) | `flag_off` (`TWINGS_FORMAT_CREATORS`) | 메이커 프로필, 대표 포트폴리오, MCP 토큰 발급, 등록 포맷 및 정산 현황을 관리한다. | 새 템플릿 등록 / 프로필 수정 | `app/(app)/creators/workspace/page.tsx` | `creator-platform`, `makers`, `recipes`, `posts` |
| 3 | `app-creators-format-editor` | `/creators/workspace/formats/[id]` | 메이커 레시피 포맷 편집기 | `flag_off` (`TWINGS_FORMAT_CREATORS`) | 엔진·단계 프롬프트·슬롯 치환·테스트 렌더·가격 인상을 설정하고 공개/검수를 요청한다. | 테스트 렌더 / 템플릿 공개 | `app/(app)/creators/workspace/formats/[id]/page.tsx` | `creator-platform`, `recipes`, `identity`, `images`, `video` |
| 4 | `app-creators-post-editor` | `/creators/workspace/posts/[id]` | 메이커 제작 노트 에디터 | `flag_off` (`TWINGS_MAKER_BLOG`) | 크리에이티브가 템플릿 제작 과정과 프롬프트 가이드를 글로 작성·발행한다. | 제작 노트 발행 | `app/(app)/creators/workspace/posts/[id]/page.tsx` | `posts`, `makers`, `prompts`, `recipes` |
| 5 | `app-community-hub` | `/community` | 커뮤니티 · 보상 이미지 · 1:1 요청 | `flag_off` (`TWINGS_COMMUNITY`) | SNS 게시 보상 클레임, 1:1 스튜디오 요청 스레드, 이미지 전용 크레딧 현황을 확인한다. | SNS 보상 클레임 / 요청 보내기 | `app/(app)/community/page.tsx` | `creator-platform`, `identity`, `auth` |
| 6 | `app-legacy-library` | `/library` | [레거시] 플레이북 전체 라이브러리 | `legacy` (`PLAYBOOKS_IN_NAV`) | 구버전 텍스트 플레이북 목록 페이지. 현재 네비게이션에서 제외되었으나 라우트가 남아 있음. | 플레이북 필터링 / 열기(레거시) | `app/(app)/library/page.tsx` | `content`, `db` |

## 10. 브랜드 홈 · DNA · 조직 관리 (`brand`, 9)

brand.twings.app 진입 후 브랜드 DNA, 에셋 보관함, 알림함, 멤버, 과금 상태를 관리하는 흐름

| # | ID | 경로 | 화면명 | 상태 | 기획 의도 | 핵심 행동 (CTA) | 소스 파일 | 연결 도메인 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `brand-home` | `/brand/home` | 브랜드 워크스페이스 홈 | `live` | 조직이 쓸 수 있는 스튜디오·프로젝트 룸·최근 생성물·진행 체크리스트를 한눈에 보여주는 대시보드. | 스튜디오 열기 / 새 프로젝트 시작 | `app/(brand)/brand/home/page.tsx` | `brands`, `brand-studio`, `brand-rooms`, `brand-news` |
| 2 | `brand-projects-index` | `/brand` | 브랜드 프로젝트 목록 | `live` | 진행 중이거나 과거 완료된 브랜드 캠페인·제작 프로젝트를 조직 기준으로 모아 본다. | 프로젝트 열기 / 새 캠페인 의뢰 | `app/(brand)/brand/page.tsx` | `brands`, `brand-studio`, `brand-rooms`, `influencers` |
| 3 | `brand-identity` | `/brand/identity` | 브랜드 고정 DNA · 메모리 | `live` (`BRAND_IDENTITY_PAGE_OPEN`) | 컬러 월드, 금지 규칙(하드라인), 그레이딩 룩, 3계층 브랜드 메모리를 조회·관리한다. | 브랜드 DNA·메모리 확인 | `app/(brand)/brand/identity/page.tsx` | `brands`, `design` |
| 4 | `brand-library` | `/brand/library` | 브랜드 에셋 보관함 | `live` | 업로드한 제품 컷·생성된 이미지/영상·폴더·좋아요 에셋과 저장 한도(GB)를 관리한다. | 에셋 업로드 / 스튜디오에 참조 전달 | `app/(brand)/brand/library/page.tsx` | `brands`, `brand-studio`, `brand-rooms` |
| 5 | `brand-inbox` | `/brand/inbox` | 브랜드 팀 알림함 (보내기) | `flag_off` (`BRAND_SEND`) | 조직 멤버가 `@멘션`으로 공유한 스튜디오 에셋과 스레드 답글을 확인한다. | 공유 스레드 확인 · 답글 | `app/(brand)/brand/inbox/page.tsx` | `brand-rooms`, `brand-studio` |
| 6 | `brand-members` | `/brand/members` | 브랜드 팀 멤버 · 초대 | `live` | 조직 멤버 권한(Owner/Editor/Viewer) 관리 및 팀원 초대 링크·이메일 발송을 처리한다. | 팀원 초대 링크 발급 | `app/(brand)/brand/members/page.tsx` | `brands`, `brand-studio`, `db` |
| 7 | `brand-settings` | `/brand/settings` | 브랜드 조직 설정 | `live` | 조직 기본 이름, 로고, 저장 용량 및 워크스페이스 환경 설정을 변경한다. | 조직 정보 저장 | `app/(brand)/brand/settings/page.tsx` | `brands`, `brand-studio` |
| 8 | `brand-billing` | `/brand/billing` | B2B 플랜 · 크레딧 · 청구 내역 | `live` | 조직의 월간 구독 플랜, 크레딧 잔액·소진 내역, 할인 코드 적용 및 청구서를 확인한다. | 크레딧/청구 상태 확인 | `app/(brand)/brand/billing/page.tsx` | `brands`, `brand-studio` |
| 9 | `brand-invite-accept` | `/brand/invite` | 브랜드 조직 초대 수락 | `live` | 초대 링크 토큰을 검증해 로그인 사용자가 해당 브랜드 조직에 합류하게 한다. | 초대 수락하고 워크스페이스 입장 | `app/(brand)/brand/invite/page.tsx` | `auth`, `i18n`, `flags` |

## 11. 이미지 · 영상 · 사운드 스튜디오 (`brand`, 8)

이미지 생성/부분 수정, 컷 합성·V2 타임라인 편집, 사운드, 워크플로우, 시안 리뷰

| # | ID | 경로 | 화면명 | 상태 | 기획 의도 | 핵심 행동 (CTA) | 소스 파일 | 연결 도메인 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `brand-studio-home` | `/brand/studio` | 브랜드 이미지 스튜디오 | `live` | 제품 레퍼런스 업로드, 갤러리 월, 부분 수정/레이어 꾸미기, 크레딧 과금 생성을 수행한다. | 프롬프트·참조로 이미지 생성 | `app/(brand)/brand/studio/page.tsx` | `brand-studio`, `brands`, `identity` |
| 2 | `brand-studio-video` | `/brand/studio/video` | 브랜드 AI 영상 스튜디오 | `live` | 이미지·영상 참조로 광고 클립을 생성하고 영상 리버스·모션 모드·시안 수정을 실행한다. | AI 영상 클립 생성하기 | `app/(brand)/brand/studio/video/page.tsx` | `brand-studio`, `brands`, `brand-rooms` |
| 3 | `brand-studio-compose` | `/brand/studio/compose` | 영상 합치기 · WebCodecs 편집 | `live` | 여러 생성 클립을 컷 편집·오디오 트랙·자막과 결합해 1080p MP4로 바로 내보낸다. | 클립 합치기 & MP4 내보내기 | `app/(brand)/brand/studio/compose/page.tsx` | `brand-studio`, `brands` |
| 4 | `brand-studio-editor-v2` | `/brand/studio/editor` | 편집 스튜디오 v2 (컷·컬러·사운드·자막) | `flag_off` (`BRAND_STUDIO_EDITOR_V2`) | 4개 작업실(컷·색보정·사운드·자막)과 말로 편집 기능을 갖춘 차세대 NLE 에디터. | 타임라인 편집 및 내보내기 | `app/(brand)/brand/studio/editor/page.tsx` | `brand-studio`, `brands`, `security` |
| 5 | `brand-studio-sound` | `/brand/studio/sound` | 브랜드 사운드 스튜디오 | `flag_off` (`BRAND_SOUND_STUDIO`) | 영상 릴스에 맞춘 BGM·사운드 생성/믹싱 및 프로젝트 전달을 수행한다. | 사운드 생성 · 프로젝트로 보내기 | `app/(brand)/brand/studio/sound/page.tsx` | `brand-studio`, `brands` |
| 6 | `brand-studio-workflows` | `/brand/studio/workflows` | 조직 워크플로우 · 캐릭터 시트 · MCP | `flag_off` (`BRAND_STUDIO_V2`) | 반복 제작 파이프라인, 캐릭터 시트 생성기, 조직 MCP 토큰 연동을 한 곳에 모은다. | 워크플로우 실행 / MCP 연결 | `app/(brand)/brand/studio/workflows/page.tsx` | `brand-studio`, `brands` |
| 7 | `brand-studio-review` | `/brand/studio/review` | 스튜디오 시안 리뷰 공간 | `flag_off` (`BRAND_SEND`) | 스튜디오 결과물을 팀 내부 또는 야기 담당자에게 보내고 버전별 피드백을 받는다. | 피드백 남기기 / 버전 비교 | `app/(brand)/brand/studio/review/page.tsx` | `brand-studio`, `brand-rooms` |
| 8 | `brand-studio-production-result` | `/brand/studio/[id]` | 브랜드 스튜디오 제작 결과 상세 | `live` | 단일 브랜드 프로덕션 잡의 진행 상태와 완성 결과물 다운로드를 확인한다. | 제작물 다운로드 | `app/(brand)/brand/studio/[id]/page.tsx` | `brands` |

## 12. 프로젝트 룸 · 캠페인 운영 · 미팅 (`brand`, 6)

야기 팀과 소통·스토리보드 검수하는 프로젝트 룸과 C1 캠페인·미팅·템플릿 패스 운영

| # | ID | 경로 | 화면명 | 상태 | 기획 의도 | 핵심 행동 (CTA) | 소스 파일 | 연결 도메인 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `brand-rooms-list` | `/brand/rooms` | 야기 팀과 협업 프로젝트 룸 목록 | `flag_off` (`BRAND_ROOMS`) | 야기 스튜디오 팀과 함께 진행 중인 의뢰 프로젝트 룸 및 알림 설정을 확인한다. | 프로젝트 룸 열기 | `app/(brand)/brand/rooms/page.tsx` | `brand-rooms`, `notify` |
| 2 | `brand-room-detail` | `/brand/rooms/[projectId]` | 프로젝트 룸 (대화 · 스토리보드 · 리뷰) | `flag_off` (`BRAND_ROOMS`) | 의뢰 1건 단위로 대화 스레드, 컷별 스토리보드 승인, 영상 프레임 리뷰·드로잉, 공유 링크를 처리한다. | 시안 승인 / 타임코드 피드백 작성 | `app/(brand)/brand/rooms/[projectId]/page.tsx` | `brand-rooms`, `brand-studio`, `brands`, `campaigns` |
| 3 | `brand-ops-campaigns` | `/brand/campaigns` | 캠페인 운영 뷰 (C1) | `flag_off` (`BRAND_CAMPAIGN_OPS`) | 브랜드가 집행 중인 모든 크리에이터 캠페인 진행 현황을 한 보드에서 점검한다. | 캠페인 운영 상세 이동 | `app/(brand)/brand/campaigns/page.tsx` | `brands`, `campaigns` |
| 4 | `brand-ops-production` | `/brand/production` | 프로덕션 진행 뷰 (C1) | `flag_off` (`BRAND_CAMPAIGN_OPS`) | 야기 프로덕션 납품 건의 제작 단계·시안 일정을 모아 확인한다. | 프로덕션 룸 이동 | `app/(brand)/brand/production/page.tsx` | `brands`, `brand-rooms` |
| 5 | `brand-meetings` | `/brand/meetings` | 브랜드 미팅 · 일정 예약 | `flag_off` (`BRAND_CAMPAIGN_OPS`) | 서울 대면 또는 화상 미팅 가용 슬롯을 선택해 야기 팀과 킥오프/리뷰 미팅을 잡는다. | 가능한 미팅 시간 예약 | `app/(brand)/brand/meetings/page.tsx` | `brands` |
| 6 | `brand-template-passes` | `/brand/templates` | 브랜드 전용 템플릿 패스 관리 | `flag_off` (`BRAND_CAMPAIGN_OPS`) | 브랜드가 크리에이터에게 배포한 전용 템플릿 패스 링크와 사용 횟수·계약을 확인한다. | 초대 링크 복사 / 현황 확인 | `app/(brand)/brand/templates/page.tsx` | `brands` |

## 13. 브랜드 프로젝트 · 크리에이터 · 펀딩 (`brand`, 11)

캠페인 브리프 개설부터 크리에이터 풀·지원자 검수·성과 리포트·예산·2차 활용 결제까지

| # | ID | 경로 | 화면명 | 상태 | 기획 의도 | 핵심 행동 (CTA) | 소스 파일 | 연결 도메인 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `brand-project-new` | `/brand/projects/new` | 새 브랜드 캠페인 · 의뢰 마법사 | `live` | 캠페인 목표, 예산, 기간, 템플릿 방향, 레퍼런스를 입력해 새 브랜드 프로젝트를 생성한다. | 새 프로젝트 생성 제출 | `app/(brand)/brand/projects/new/page.tsx` | `brands`, `a2ui`, `prompts` |
| 2 | `brand-project-detail` | `/brand/projects/[id]` | 브랜드 프로젝트 상세 · 승인 허브 | `live` | 브리프 요약, 시안 콘텐츠 승인/반려, 게시물 목록, 리포트 링크, 메시지, 2차 활용을 한 곳에서 본다. | 시안 승인 · 리포트 확인 | `app/(brand)/brand/projects/[id]/page.tsx` | `brands`, `campaigns`, `prompts`, `influencers`, `brand-rooms` |
| 3 | `brand-project-participants` | `/brand/projects/[id]/participants` | 프로젝트 지원자 · 크리에이터 목록 | `live` | 캠페인 지원자 및 후보 리스트를 확인하는 진입(프로젝트 상세 탭으로 통합 연결). | 지원자 상세 검수 | `app/(brand)/brand/projects/[id]/participants/page.tsx` | `brands` |
| 4 | `brand-project-participant-detail` | `/brand/projects/[id]/participants/[applicationId]` | 프로젝트 크리에이터 개별 상세 | `live` | 개별 크리에이터의 채널 지표, 제작 시안, 게시물 상태를 자세히 검토한다. | 선호 표시 · 의견 전달 | `app/(brand)/brand/projects/[id]/participants/[applicationId]/page.tsx` | `campaigns` |
| 5 | `brand-project-report` | `/brand/projects/[id]/reports/[reportId]` | 캠페인 성과 리포트 | `live` | 기간별 조회수·좋아요·댓글·집계 출처가 박제된 공식 캠페인 성과 리포트를 열람한다. | 리포트 지표 검토 · 공유 | `app/(brand)/brand/projects/[id]/reports/[reportId]/page.tsx` | `brands`, `brand-rooms` |
| 6 | `brand-project-funding` | `/brand/projects/[id]/funding` | 캠페인 예산 펀딩 진입 | `live` | 프로젝트 확정 견적 결제 탭으로 이동시키는 브리지 라우트. | 예산 결제 진행 | `app/(brand)/brand/projects/[id]/funding/page.tsx` | `brands` |
| 7 | `brand-project-funding-order` | `/brand/projects/[id]/funding/[orderId]` | 캠페인 견적 토스 결제창 | `live` | 서버에서 확정된 캠페인 펀딩 견적을 브랜드가 토스 결제위젯으로 입금·결제한다. | 캠페인 펀딩 결제하기 | `app/(brand)/brand/projects/[id]/funding/[orderId]/page.tsx` | `campaigns`, `i18n` |
| 8 | `brand-project-funding-return` | `/brand/projects/[id]/funding/return` | 캠페인 펀딩 결제 복귀 | `live` | 캠페인 펀딩 결제 인증 완료 후 영수증 확정 및 프로젝트 화면으로 복귀한다. | 결제 완료 후 프로젝트 복귀 | `app/(brand)/brand/projects/[id]/funding/return/page.tsx` | `campaigns`, `billing` |
| 9 | `brand-project-usage-pay` | `/brand/projects/[id]/usage/[caseId]/pay` | 2차 활용 권리 결제 | `flag_off` (`BRAND_USAGE_PAYMENTS`) | 크리에이터 결과물의 광고·상업 2차 활용 라이선스 견적을 결제한다. | 2차 활용 권리 결제하기 | `app/(brand)/brand/projects/[id]/usage/[caseId]/pay/page.tsx` | `brands`, `billing` |
| 10 | `brand-usage-return` | `/brand/usage/return` | 2차 활용 결제 복귀 | `flag_off` (`BRAND_USAGE_PAYMENTS`) | 2차 활용 토스 인증 복귀 후 승인 확정 및 프로젝트 화면으로 돌려보낸다. | 권리 확정 후 복귀 | `app/(brand)/brand/usage/return/page.tsx` | `brands`, `billing` |
| 11 | `brand-creators-pool` | `/brand/creators` | 브랜드용 크리에이터 풀 탐색 | `flag_off` (`TWINGS_INFLUENCERS`) | 연락처/실명 없이 동의된 인플루언서의 팔로워 구간과 대표작을 보고 캠페인에 초대한다. | 크리에이터 캠페인 초대 | `app/(brand)/brand/creators/page.tsx` | `brands`, `influencers` |

## 14. 외부 공유 링크 (비로그인 게스트) (`shared`, 1)

토큰으로 브랜드 프로젝트 룸 시안·스토리보드를 로그인 없이 열람하는 공유 페이지

| # | ID | 경로 | 화면명 | 상태 | 기획 의도 | 핵심 행동 (CTA) | 소스 파일 | 연결 도메인 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `shared-room-link` | `/s/[token]` | 프로젝트 룸 외부 공유 뷰 | `flag_off` (`BRAND_ROOMS`) | 로그인 없는 외부 이해관계자가 안전한 토큰 링크로 스토리보드와 시안을 검토한다. | 시안 확인 · 코멘트(허용 시) | `app/(share)/s/[token]/page.tsx` | `brand-rooms`, `brand-studio` |

## 15. 어드민 일일 운영 · 대기열 · 렌더 (`admin`, 5)

매일 처리할 운영 대기열, 브랜드 문의, 토스 결제 확인, 전체 렌더 작업 보드

| # | ID | 경로 | 화면명 | 상태 | 기획 의도 | 핵심 행동 (CTA) | 소스 파일 | 연결 도메인 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `admin-queue-home` | `/admin` | 운영 대기열 홈 | `live` | 결제 확인, 렌더 실패, 브랜드 문의, 검수 대기 건수를 급한 순으로 보여주는 관제 허브. | 가장 급한 대기열 열기 | `app/(admin)/admin/page.tsx` | `admin`, `prompts`, `db` |
| 2 | `admin-inquiries` | `/admin/inquiries` | 브랜드 문의함 | `live` | 공개 브랜드 랜딩 등에서 접수된 상담·제작 의뢰를 검토하고 워크스페이스/프로젝트로 전환한다. | 문의 상태 업데이트 / 워크스페이스 연결 | `app/(admin)/admin/inquiries/page.tsx` | `inquiries`, `brands`, `campaigns`, `admin` |
| 3 | `admin-payments` | `/admin/payments` | 수동 결제 확인 · 대조 | `live` | 자동 환불·이행 재시도가 멈춘 토스 결제 건을 찾고 토스 콘솔 대조·처리를 안내한다. | 토스 상태 재조회 / 수동 처리 확인 | `app/(admin)/admin/payments/page.tsx` | `billing`, `admin` |
| 4 | `admin-renders` | `/admin/renders` | 렌더 작업 보드 | `live` | 최근 7일 렌더량, 실패율, 제공사 원가, 대기·실패 작업을 검색하고 상세를 점검한다. | 렌더 상세 열기 / 필터 검색 | `app/(admin)/admin/renders/page.tsx` | `admin`, `renders` |
| 5 | `admin-render-detail` | `/admin/renders/[id]` | 렌더 작업 상세 · 재시도 | `live` | 단일 렌더 타임라인, 원가 실측, 결제 연동, 실패 사유를 확인하고 일시 오류 재시도·알림 재발송을 실행한다. | 일시 오류 재시도 / 알림 재발송 | `app/(admin)/admin/renders/[id]/page.tsx` | `admin`, `billing`, `template-director`, `renders` |

## 16. 템플릿 · QC · 디자인/화면 지도 (`admin`, 13)

템플릿 카탈로그 등록·상세 검수·자동 QC·랜딩 미디어 교체 및 디자인·화면 거버넌스

| # | ID | 경로 | 화면명 | 상태 | 기획 의도 | 핵심 행동 (CTA) | 소스 파일 | 연결 도메인 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `admin-prompts` | `/admin/prompts` | 템플릿 카탈로그 관리 | `live` | 전체 템플릿(초안·공개·메이커 제출)을 검색·정렬하고 편집/상세검수/테스트로 들어간다. | 새 템플릿 등록 / 편집 열기 | `app/(admin)/admin/prompts/page.tsx` | `prompts`, `recipes`, `makers`, `admin` |
| 2 | `admin-prompt-new` | `/admin/prompts/new` | 새 템플릿 등록 | `live` | 신규 영상/이미지 템플릿의 메타, 엔진, 프롬프트 금고, 가격을 작성해 초안으로 등록한다. | 템플릿 초안 저장 | `app/(admin)/admin/prompts/new/page.tsx` | `prompts`, `template-director`, `admin` |
| 3 | `admin-prompt-new-set` | `/admin/prompts/new/set` | 새 이미지 세트(멀티컷) 등록 | `live` | 2~6컷 멀티샷 이미지 세트를 일괄 업로드·JSON 프롬프트 매핑해 등록한다. | 이미지 세트 일괄 생성 | `app/(admin)/admin/prompts/new/set/page.tsx` | `prompts`, `recipes`, `images`, `makers` |
| 4 | `admin-prompt-edit` | `/admin/prompts/[id]` | 템플릿 편집 · 발행 · 가격 설정 | `live` | 템플릿 번역, 미디어 업로드, 레시피/프롬프트 수정, 원가 마진 점검, 공개 전환을 수행한다. | 수정 저장 / 카탈로그 발행 | `app/(admin)/admin/prompts/[id]/page.tsx` | `prompts`, `recipes`, `template-director`, `admin` |
| 5 | `admin-prompt-inspect` | `/admin/prompts/[id]/inspect` | 템플릿 사양 · 손익 상세보기 | `live` | 편집 없이 프롬프트 전문, 글자수 한도, 고정 참조 파일, 버전 스냅샷, QC 이력을 한눈에 점검한다. | 프롬프트 복사 / QC 보드 이동 | `app/(admin)/admin/prompts/[id]/inspect/page.tsx` | `prompts`, `recipes`, `twings`, `engines`, `admin` |
| 6 | `admin-prompts-qc` | `/admin/prompts/qc` | 템플릿 자동 · 스태프 QC 보드 | `live` | 표준 테스트 셀카로 각 템플릿을 실행해 480p/720p·멀티컷 얼굴 보존 품질을 검수·판정한다. | 테스트 QC 실행 / 합격·보류 판정 | `app/(admin)/admin/prompts/qc/page.tsx` | `prompts`, `identity`, `admin` |
| 7 | `admin-landing-media` | `/admin/landing-media` | 마케팅 랜딩 미디어 슬롯 | `live` | 코드 배포 없이 소비자/브랜드 랜딩의 히어로 릴과 증거 이미지를 교체·관리한다. | 랜딩 슬롯 미디어 저장 | `app/(admin)/admin/landing-media/page.tsx` | `content`, `routing`, `admin` |
| 8 | `admin-design-system` | `/admin/design-system` | 디자인 시스템 QA 보드 | `live` | TWINGS v2.1/v2.2 토큰(tokens.json)과 10종 UI 프리미티브·미디어 비율을 Light/Dark/Split으로 검수한다. | 테마·뷰포트 전환 및 토큰 복사 | `app/(admin)/admin/design-system/page.tsx` | `design`, `admin` |
| 9 | `admin-screen-atlas` | `/admin/screen-atlas` | 전체 웹 화면 지도 (Screen Atlas) | `live` | 개인·브랜드·어드민 전 웹 화면의 실제 캡처, 기획 의도, 운영 상태, 코드 경로를 한눈에 검수하고 리뷰한다. | 화면 검수 판정 · AI 작업 지시서 복사 | `app/(admin)/admin/screen-atlas/page.tsx` | `design`, `admin` |
| 10 | `admin-pricing` | `/admin/pricing` | 모델 단가 · FX 1,380원 시뮬레이션 | `live` | 제공사별 영상·이미지 원가 단일 소스와 실시간 환율을 대조하고, FX 1,400→1,380원 적정가 시뮬레이션 리포트를 읽기 전용으로 검토한다. | 환율·수수료 조건 전환 및 CSV/MD 내보내기 | `app/(admin)/admin/pricing/page.tsx` | `twings`, `prompts`, `admin` |
| 11 | `admin-loom-index` | `/loom` | TWINGS LOOM · 프론트 시제품 실험실 목록 | `flag_off` (`TWINGS_LOOM`) | 진행 중인 4시안(A/B/C + D GPT Astra 6.3) 프론트 실험 목록과 CLI 생성 명령을 한눈에 관리한다(운영 404). | 시안 비교 스터디 열기 | `app/loom/page.tsx` | `loom`, `design` |
| 12 | `admin-loom-study` | `/loom/[slug]` | TWINGS LOOM · 4시안 라이브 비교 워크벤치 | `flag_off` (`TWINGS_LOOM`) | 현재 라이브 화면(0)과 4개 시안(A/B/C/D)을 2×2 한눈에·2시안 비교·1:1 단독·Desktop/Mobile·상태 전환으로 클릭하며 고른다. | 선택 시안 확정 지시 복사 | `app/loom/[slug]/page.tsx` | `loom`, `design` |
| 13 | `admin-loom-frame` | `/loom/[slug]/frame/[variant]` | TWINGS LOOM · 개별 시안 격리 프레임 | `flag_off` (`TWINGS_LOOM`) | 각 시안(A/B/C/D)을 실제 1440px/390px 뷰포트 크기의 격리 iframe으로 렌더링해 반응형 브레이크포인트와 인터랙션을 검증한다. | 시안 인터랙션·상태 직접 체험 | `app/loom/[slug]/frame/[variant]/page.tsx` | `loom`, `design` |

## 17. 브랜드 · 스튜디오 · 프로젝트 룸 · 과금 (`admin`, 20)

조직별 플랜/DNA 관리, 2차 활용 검수, 미팅 슬롯, 스튜디오 큐, 프로젝트 룸, B2B 청구서

| # | ID | 경로 | 화면명 | 상태 | 기획 의도 | 핵심 행동 (CTA) | 소스 파일 | 연결 도메인 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `admin-brand-workspace` | `/admin/brand-workspace` | 브랜드 조직 · 프로젝트 매트릭스 | `live` | 모든 브랜드 조직의 B2B 플랜, 기능 차단 정책, 브랜드 DNA 상태, 프로젝트 현황을 총괄한다. | 조직 DNA·정책 관리 열기 | `app/(admin)/admin/brand-workspace/page.tsx` | `brands`, `brand-studio`, `admin` |
| 2 | `admin-brand-org-detail` | `/admin/brand-workspace/organizations/[id]` | 브랜드 조직 DNA · 기능 정책 관리 | `live` | 조직별 구독 플랜, 기능 허용/차단 목록, 고정 브랜드 DNA(컬러/금지어/모델 라우팅)를 설정한다. | 기능 정책 · 고정 DNA 저장 | `app/(admin)/admin/brand-workspace/organizations/[id]/page.tsx` | `brands`, `brand-studio`, `admin` |
| 3 | `admin-brand-project-detail` | `/admin/brand-workspace/[id]` | 어드민 브랜드 프로젝트 관리 | `live` | 브랜드 프로젝트 활성화, 시안 업로드, 게시물 기록, 2단계 디렉션 오버라이드, 리포트 발행을 처리한다. | 시안 등록 / 리포트 발행 | `app/(admin)/admin/brand-workspace/[id]/page.tsx` | `brands`, `admin` |
| 4 | `admin-brand-report-detail` | `/admin/brand-workspace/[id]/reports/[reportId]` | 어드민 브랜드 리포트 검수 뷰 | `live` | 브랜드에게 발행된 성과 리포트 스냅샷을 관리자 측에서 동일하게 확인한다. | 리포트 수치 확인 | `app/(admin)/admin/brand-workspace/[id]/reports/[reportId]/page.tsx` | `brands` |
| 5 | `admin-brand-usage-list` | `/admin/brand-workspace/usage` | 브랜드 2차 활용 요청 목록 | `live` | 브랜드가 신청한 크리에이터 결과물 2차 활용(광고 라이선스) 케이스를 모아 처리한다. | 2차 활용 건 열기 | `app/(admin)/admin/brand-workspace/usage/page.tsx` | `brands` |
| 6 | `admin-brand-usage-detail` | `/admin/brand-workspace/usage/[caseId]` | 브랜드 2차 활용 견적 · 동의 관리 | `live` | 2차 활용 범위, 크리에이터 동의 여부, 견적 금액을 확정해 브랜드 결제 링크를 연다. | 견적 확정 · 동의 기록 | `app/(admin)/admin/brand-workspace/usage/[caseId]/page.tsx` | `brands`, `admin` |
| 7 | `admin-brand-template-passes` | `/admin/brand-workspace/templates` | 브랜드 템플릿 패스 발급 관리 | `live` | 브랜드 조직별로 크리에이터 배포용 템플릿 패스와 좌석 수를 생성·관리한다. | 템플릿 패스 생성 | `app/(admin)/admin/brand-workspace/templates/page.tsx` | `campaigns`, `prompts` |
| 8 | `admin-meetings` | `/admin/meetings` | 브랜드 미팅 · 운영 시간 관리 | `live` | 주간 미팅 가용 시간 규칙을 설정하고 브랜드 미팅 예약 일정·Meet 링크를 조정한다. | 운영 시간 저장 / 일정 조정 | `app/(admin)/admin/meetings/page.tsx` | `brands`, `campaigns` |
| 9 | `admin-brand-studio` | `/admin/brand-studio` | 브랜드 스튜디오 운영 펄스 | `live` | 스튜디오 레인별 상태(지연/서킷브레이커), 모델별 실행량, 조직별 사용 통계를 모니터링한다. | 레인 상태 · 오류 점검 | `app/(admin)/admin/brand-studio/page.tsx` | `brand-studio`, `admin` |
| 10 | `admin-brand-studio-reviews` | `/admin/brand-studio/reviews` | 스튜디오 제작 의뢰 · 리뷰 큐 | `live` | 브랜드가 스튜디오에서 야기 팀에 넘긴 리뷰·제작 의뢰 건을 확인한다. | 리뷰 상세 열기 | `app/(admin)/admin/brand-studio/reviews/page.tsx` | `brand-studio`, `brands`, `admin` |
| 11 | `admin-brand-studio-review-detail` | `/admin/brand-studio/reviews/[id]` | 스튜디오 제작 리뷰 상세 · 납품 | `live` | 브랜드 리뷰 스레드에 야기 팀 코멘트를 남기고 완성 시안을 업로드한다. | 코멘트 · 수정본 전달 | `app/(admin)/admin/brand-studio/reviews/[id]/page.tsx` | `brand-studio`, `brand-rooms` |
| 12 | `admin-brand-rooms` | `/admin/brand-rooms` | 어드민 프로젝트 룸 총괄 | `flag_off` (`BRAND_ROOMS`) | 활성 프로젝트 룸 목록과 미확인 브랜드 메시지를 한눈에 확인한다. | 조직·프로젝트 룸 열기 | `app/(admin)/admin/brand-rooms/page.tsx` | `brand-rooms`, `admin` |
| 13 | `admin-brand-rooms-org` | `/admin/brand-rooms/[organizationId]` | 조직별 프로젝트 룸 목록 | `flag_off` (`BRAND_ROOMS`) | 특정 브랜드 조직에 속한 프로젝트 룸들과 시안 납품 상태를 관리한다. | 프로젝트 룸 상세 진입 | `app/(admin)/admin/brand-rooms/[organizationId]/page.tsx` | `brand-rooms`, `admin` |
| 14 | `admin-brand-rooms-project` | `/admin/brand-rooms/[organizationId]/[projectId]` | 어드민 프로젝트 룸 콘솔 | `flag_off` (`BRAND_ROOMS`) | 야기 팀이 해당 프로젝트 룸에 대화 답변, 스토리보드 등록, 영상 시안 업로드를 실행한다. | 시안 업로드 / 메시지 전송 | `app/(admin)/admin/brand-rooms/[organizationId]/[projectId]/page.tsx` | `brand-rooms`, `brand-studio`, `admin` |
| 15 | `admin-brand-rooms-reviews` | `/admin/brand-rooms/reviews` | 프로젝트 룸 시안 리뷰 목록 | `flag_off` (`BRAND_ROOMS`) | 전체 프로젝트 룸에 올라간 시안 버전과 고객 타임코드 코멘트 현황을 모아 본다. | 해당 룸 리뷰 열기 | `app/(admin)/admin/brand-rooms/reviews/page.tsx` | `brand-studio`, `admin` |
| 16 | `admin-brand-rooms-storyboards` | `/admin/brand-rooms/storyboards` | 스토리보드 목록 관리 | `flag_off` (`BRAND_ROOMS`) | 프로젝트 룸별 스토리보드 버전과 고객 승인 상태를 일괄 조회한다. | 스토리보드 편집 열기 | `app/(admin)/admin/brand-rooms/storyboards/page.tsx` | `brand-rooms`, `brand-studio`, `admin` |
| 17 | `admin-brand-rooms-storyboard-detail` | `/admin/brand-rooms/storyboards/[id]` | 스토리보드 컷 편집 · 공유 | `flag_off` (`BRAND_ROOMS`) | 스토리보드의 각 컷 이미지·설명·초 단위 러닝타임을 편집하고 브랜드 승인 요청을 올린다. | 컷 저장 / 새 버전 게시 | `app/(admin)/admin/brand-rooms/storyboards/[id]/page.tsx` | `brand-rooms`, `brand-studio` |
| 18 | `admin-brand-billing` | `/admin/brand-billing` | B2B 브랜드 청구 · 입금 확인 | `live` | 조직별 월간 구독 청구서 발행, 계좌이체 입금 확인, 세금계산서·구독 연체를 관리한다. | 청구서 발행 · 입금 확인 | `app/(admin)/admin/brand-billing/page.tsx` | `brands`, `brand-studio`, `admin` |
| 19 | `admin-brand-billing-codes` | `/admin/brand-billing/codes` | B2B 프로모션 · 할인 코드 | `live` | B2B 브랜드 구독 온보딩용 할인·크레딧 프로모션 코드를 생성하고 사용 이력을 확인한다. | 할인 코드 발급 | `app/(admin)/admin/brand-billing/codes/page.tsx` | `admin` |
| 20 | `admin-brand-news` | `/admin/brand-news` | 브랜드 홈 공지 · 배너 편집 | `flag_off` (`BRAND_NEWS`) | brand.twings.app 홈 상단 공지 배너의 문구·대상 조직·노출 기간을 예약/종료한다. | 공지 저장 · 노출 시작 | `app/(admin)/admin/brand-news/page.tsx` | `brand-news`, `flags` |

## 18. 캠페인 · 크리에이티브 · 정산 · 안전 (`admin`, 13)

캠페인 관리, 크리에이티브 블로그/콘테스트, 크리에이터 정산 CSV, 사용자/위험/삭제/구독 점검

| # | ID | 경로 | 화면명 | 상태 | 기획 의도 | 핵심 행동 (CTA) | 소스 파일 | 연결 도메인 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `admin-campaigns` | `/admin/campaigns` | 어드민 캠페인 목록 | `live` | 공개·비공개 크리에이터 캠페인 전체 상태와 지원자·게시물 대기 건수를 조회한다. | 캠페인 생성 / 상세 관리 | `app/(admin)/admin/campaigns/page.tsx` | `campaigns`, `admin` |
| 2 | `admin-campaign-new` | `/admin/campaigns/new` | 새 크리에이터 캠페인 개설 | `live` | 보상 규칙, 모집 슬롯, 기간, 연동 템플릿을 지정해 새 크리에이터 캠페인을 만든다. | 캠페인 초안 생성 | `app/(admin)/admin/campaigns/new/page.tsx` | `campaigns`, `prompts` |
| 3 | `admin-campaign-detail` | `/admin/campaigns/[id]` | 어드민 캠페인 운영 · 선정 · 지급 | `live` | 지원자 선정, 지정 템플릿 연결, 게시물 URL 검수, 지급 승인까지 5단계 캠페인 워크플로우를 처리한다. | 지원자 선정 · 게시물 검수 승인 | `app/(admin)/admin/campaigns/[id]/page.tsx` | `campaigns`, `prompts`, `admin` |
| 4 | `admin-campaign-participant` | `/admin/campaigns/participants/[id]` | 캠페인 참여자 개별 검수 | `live` | 특정 참여 크리에이터의 제출 게시물, 조회수 증빙, 정산 지급액을 확정한다. | 검수 완료 · 지급 확정 | `app/(admin)/admin/campaigns/participants/[id]/page.tsx` | `campaigns` |
| 5 | `admin-community` | `/admin/community` | AI 크리에이티브 · 커뮤니티 검수 | `live` | 크리에이티브 지원서, 제출 레시피 포맷, SNS 팔로워 인증, 보상 클레임, 1:1 문의를 처리한다. | 지원서·포맷·SNS 승인 | `app/(admin)/admin/community/page.tsx` | `posts`, `admin` |
| 6 | `admin-contests` | `/admin/contests` | 어드민 콘테스트 관리 | `flag_off` (`CONTESTS_ADMIN`) | 런칭 필름 콘테스트 출품작 검토 및 공개/마감 단계를 관리한다. | 콘테스트 미리보기 / 단계 변경 | `app/(admin)/admin/contests/page.tsx` | `contests`, `media`, `admin` |
| 7 | `admin-contest-preview` | `/admin/contests/[slug]/preview` | 콘테스트 관리자 미리보기 | `live` | 일반 공개 전 콘테스트 페이지 레이아웃과 출품작 카드를 운영자가 미리 검증한다. | 콘테스트 구성 검증 | `app/(admin)/admin/contests/[slug]/preview/page.tsx` | `contests`, `routing` |
| 8 | `admin-funding` | `/admin/funding` | 캠페인 견적 · 펀딩 입금 현황 | `live` | 브랜드 캠페인별 발행된 견적과 토스 펀딩 입금/취소 상태를 일괄 확인한다. | 견적·영수증 상태 점검 | `app/(admin)/admin/funding/page.tsx` | `campaigns` |
| 9 | `admin-payouts` | `/admin/payouts` | AI 크리에이티브 정산 · 세무 CSV | `live` | 7일 하자 기간이 지난 판매의 80/20 순이익 배분과 3.3%/부가세 실지급액 CSV를 내려받는다. | 정산 CSV 내려받기 | `app/(admin)/admin/payouts/page.tsx` | `admin` |
| 10 | `admin-users` | `/admin/users` | 사용자 · 자격 조회 | `live` | PII 노출을 최소화하면서 계정 역할, 셀카·주문 수, SNS 인증 상태를 검색·확인한다. | 사용자 검색 · 역할 확인 | `app/(admin)/admin/users/page.tsx` | `inquiries`, `admin` |
| 11 | `admin-risk` | `/admin/risk` | 위험 · 어뷰징 신호 모니터링 | `live` | 중복 계정, 초상권 신고, 캠페인 어뷰징 및 실패 이상 징후를 점검하고 조치한다. | 위험 신호 확인 · 해결 기록 | `app/(admin)/admin/risk/page.tsx` | `campaigns`, `auth` |
| 12 | `admin-account-deletions` | `/admin/account-deletions` | 계정 삭제 미완료 · 정리 큐 | `live` | 일일 자동 삭제 워커가 완료하지 못한 외부 스토리지/자산 정리를 추적하고 마무리한다. | 미완료 삭제 건 재처리 | `app/(admin)/admin/account-deletions/page.tsx` | `account`, `admin` |
| 13 | `admin-subscriptions` | `/admin/subscriptions` | 개인 구독 준비 상태 점검 | `live` | 개인 월 구독 개시에 필요한 토스 자동결제 키, 약관 버전, DB 테이블 준비 여부를 점검한다. | 구독 개시 체크리스트 확인 | `app/(admin)/admin/subscriptions/page.tsx` | `creator-subscriptions`, `auth` |
