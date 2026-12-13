# SPEC-2026-12-13 · 개인 TWINGS 개편 (상단 6탭 · Twing Studio · 커뮤니티/AI 블로그 · 즉시 발행+비동기 QC · A2UI/비디오/파트 시각 증거)

> **대상 대화창:** `개인 twings 개발` (`7d8eb2cd-0ab0-4935-ba64-0e475cfbea45`)
> **기준 브랜치:** 반드시 최신 `origin/main` (`56410021` 이상 — PR #486, #488, #490, #491 반영본)에서 새 `gemini/<topic>` 브랜치 생성 후 작업
> **연동 캔버스 감사 브리프:** `npm run --silent atlas:comments -- --surface consumer` (`docs/design/EXPERIENCE_GAP_AUDIT_2026-12-13.md` §1, 총 18건)
> **디자인 정본:** `docs/design/DESIGN_SYSTEM.md` (TWINGS v2.1 Light UI, `#FF58AE` Magic Action 전용) · `docs/design/IDENTITY.md`
> **영상·피부 물리 정본:** `D:\dev\Video-Creator\AGENTS.md` · `D:\dev\Video-Creator\.agents\skills\seedance-film-director\SKILL.md` · `D:\dev\Video-Creator\docs\TWINGS-SOTA-BRIDGE.md`

---

## 0. 전제 · 소유권 경계 · 대표 승인 게이트

### 0-1. 대화창 간 소유권 경계 (`개인 twings` vs `어드민 twings`)
| 공유 계약/모듈 | `개인 twings` 소유 범위 | `어드민 twings` 소유 범위 | 충돌 방지 원칙 |
| --- | --- | --- | --- |
| **`HappyWan` 모델 정의** | `lib/sunra/happywan.ts` (스펙·요청 빌더·단가 상수 선행 소형 PR), `lib/freestyle/models.ts` (Freestyle 전용 영상 모델 목록 — 브랜드 레지스트리 오염 금지) | `lib/video/models.ts`·`lib/twings/model-pricing-matrix.ts`에서 단가 조회 연동 | 단가 상수(`$0.05/$0.10/$0.20 per sec` 등)는 `lib/sunra/happywan.ts` 한 곳에만 선언하고, 개인이 선행 PR로 먼저 병합 |
| **즉시 발행 + 비동기 720p QC 자동 닫기** | 커밋 후 틱/재시도 가능한 `enqueueAutoQcForPrompt` 호출만 추가 (기존 `test_required`, `example_film_required`, `royalty_krw`, `TWINGS_MAKER_SELF_PUBLISH=off` 유지) | **어드민이 먼저 PR 병합**: `prompt_items.qc_status` (`pending\|passed\|needs_human\|closed`) 마이그레이션 + `lib/prompts/qc-gate.ts` 전이/닫기/원복 + `auto-qc.ts` 자동 닫기 | 어드민 PR이 스키마와 전이 함수를 먼저 병합하고, 개인 PR은 함수 호출만 연동 (이중 마이그레이션 금지) |
| **공개 2영상 + 동의 인물 썸네일 + 파트 캡처** | `/[locale]/t/[slug]` (`TemplateGallery`, `TransformStrip`, `TemplatePublicExamples`, `TemplateFixedStrip`) 표현 계층 | `/admin/prompts/[id]/inspect`·`/admin/prompts/qc` 검수 및 승격 (동의된 `template_qc_subjects`만 승격 허용) | 공개 조회는 `lib/prompts/public-examples.ts`·`lib/prompts/template-assets.ts`·`lib/template-director/parts-view.ts` 단일 계약 사용 |

### 0-2. `AGENTS.md §5` 대표 결정·안전선 게이트 (임의 변경 금지)
- **결제 가격·크레딧 단가·환율(`1,380원`) 실반영 금지**: 단건 가격·크레딧 팩(`11,500원`)·월간 구독 금액(`lib/twings/subscription-plan.ts`)은 대표 승인 전까지 임의 변경하지 않는다.
- **내부/테스트 문자열 고객 노출 절대 금지**: `Slack`, `RECIPE V2`, `STAGE 01`, `{{selfie}}`, `TEST ONLY`, `[Local fixture]`, `80% 수익` 등 미오픈 프로그램 과장 문구와 장식용 번호(`01 · HOT FILM`) 금지.
- **얼굴 안전장치 우회 금지**: 본인 얼굴 동의·제공사 검수·셀카 각도 권고 정책 유지.

---

## 1. 상단 6탭 내비게이션 & 모바일 앱 헤더 겹침 해소

### 1-1. 목표 탭 구성 (`비디오 · 이미지 · 캠페인 · Twing Studio · 커뮤니티 · 요금제`)
현재 `lib/navigation/audience.ts` (`personalNavLinks`)는 `makerBlogOpen()`이 꺼져 있으면 `블로그`가 숨고 라벨이 `"나만의 영상 제작하기"`(`dict.nav.direct`)로 되어 있다.
1. `lib/navigation/audience.ts`, `components/nav/site-nav.tsx`, `components/app/app-header.tsx`, `messages/ko.ts`, `messages/en.ts`를 정렬해 개인 모드 상단 바를 다음 6개 탭으로 통일한다:
   - **비디오** (`/[locale]/video`)
   - **이미지** (`/[locale]/image`)
   - **캠페인** (`/[locale]/campaigns`)
   - **Twing Studio** (`/[locale]/direct` — 영/한 모두 `Twing Studio`)
   - **커뮤니티** (`/[locale]/blog` 또는 커뮤니티 허브 라우트 `/[locale]/community` → `/blog` 통합)
   - **요금제** (`/[locale]/pricing`)
2. **모바일 앱 헤더 겹침 수정** (`app-account · mobile` P0 감사):
   - `components/app/app-header.tsx` 390px 뷰포트에서 `[개인 | 브랜드]` 전환 알약과 `EN | KO` 토글이 겹치는 문제를 수정한다. 모바일에서는 `LocaleToggle`을 계정 메뉴 안으로 내리고 전환 알약 단독 폭을 확보하며, 보조 내비게이션 우측 클리핑(`내 계...`)을 제거한다.
3. **고객 노출 용어 정화**: `크리에이터를 위한 TWINGS` 역할 호칭, `"80% 수익"`, `"블로그(Blog)"` 대신 사용자 관점의 `커뮤니티`, `Twing Studio` 어휘 사용.

---

## 2. 커뮤니티 허브 · AI MCP 블로그 에디터 · 즉시 발행 + 비동기 QC

### 2-1. 커뮤니티 허브 + 개인 블로그 & 프로필 연동
- `커뮤니티` 탭 진입 시 다른 사람들이 올린 **메이커 템플릿**과 **제작 노트 / 블로그 글**을 함께 탐색할 수 있는 피드를 제공한다.
- 사용자/메이커 각자의 개인 프로필 페이지(`/[locale]/makers/[handle]`) 안에 **내 블로그 글 목록**, **내가 만든 템플릿**, **대표 작업물(`maker_works`)** 을 한 흐름으로 연결한다.

### 2-2. 네이버 블로그 참조 리치 에디터 + 이미지 1 `Add cover` + 하단 기본 AI MCP 채팅
- **참조 UX**: 네이버 블로그 에디터 수준의 글/미디어 조합 완성도를 유지하되 불필요한 무거운 서식 도구는 배제하고 블록 기반(`heading`, `text`, `list`, `media`, `template`, `prompt`, `instagram`)으로 간결하게 작성한다 (`components/posts/post-editor.tsx`).
- **커버 업로드 UI (이미지 1 반영)**: 제목 입력(`Title`) 바로 아래에 대형 다크/라이트 톤 점선 드롭존 **`Add cover`** 버튼을 배치한다. 클릭 업로드와 파일 **Drag & Drop** 모두 지원하며, 업로드 즉시 커버 이미지/영상으로 바인딩된다 (`Press '/' for commands` 슬래시 명령 힌트 포함).
- **하단 AI MCP 채팅 도크 (Default Open, Hideable)**:
  - 글 쓰는 에디터 하단에 **기본 열린(Open) 상태의 AI 채팅 도크**를 고정 배치하고, 접기/숨기기 토글을 제공한다.
  - 사용자는 로컬 Claude Code / OpenAI Codex 등을 **TWINGS MCP (`lib/mcp/server.ts`)** 와 연결하거나(`list_posts`, `save_post`, `publish_post`, `list_templates`, `get_post_guide`), 내장 어시스턴트 채팅으로 "방금 만든 작업물로 제작 노트 초안 구성해줘"를 대화형으로 조립할 수 있다.
- **블로그 글 ↔ 템플릿 바로 만들기 연결**:
  - 본문 안팎과 **글 맨 아래 영역**에 본인이 올린 템플릿을 연결(`PostTemplateBlock` / 연결된 `templateSlug`)하여, 글을 읽은 방문자가 곧바로 **`내 얼굴로 만들기`** 로 진입해 생성할 수 있게 한다.

### 2-3. 템플릿 즉시 등록 + 비동기 720p QC 자동 비공개 전환
- **기존 동기 발행 게이트 전부 유지 (`selfPublishFormat` 계약 보존)**:
  - 메이커가 등록(`app/api/makers/formats/route.ts` + `lib/recipes/self-publish.ts`)할 때 기존의 `parseRecipe` + 소유 에셋 확인 + 권리 동의 + 예시 파일 존재(`example_film_required`) + **`test_required` (본인 테스트 렌더 성공 1건 이상)** + `royalty_krw` 검증 + `TWINGS_MAKER_SELF_PUBLISH=off` 스위치 경로를 **모두 그대로 유지**한다.
- **커밋 후 비동기 자동 QC 적재 (`qc_status = 'pending'`)**:
  - 어드민 PR이 추가한 `prompt_items.qc_status` (`pending | passed | needs_human | closed`)를 사용한다.
  - `selfPublishFormat` 트랜잭션 **커밋 이후(`after()` 및 틱/재시도 가능한 스캔: `qc_status = 'pending'`이면서 활성 job이 없는 행 재적재)** 에서 `enqueueAutoQcForPrompt`를 호출한다.
  - pet 등 `unsupported_cast`, `missing_subject`, `missing_staff_admin`, `render_refused`, `TEMPLATE_AUTO_QC_ENABLED != 'on'`으로 적재가 거절되면 **`qc_status = 'needs_human'`** 으로 즉시 전이해 `pending` 고착을 막는다.
  - **비동기 자동 닫기 상태머신**: `auto-qc.ts`에서 높은 신뢰도의 AI `fail` 또는 반복된 템플릿 귀책 오류가 확정되면 어드민 단일 전이 함수가 `status = 'archived'`, `qc_status = 'closed'`, `qc_closed_reason`, `qc_closed_version`으로 닫고 `revalidatePrompts()` + 메이커 알림(사유 코드를 `messages/*.ts` 사전 문구로 변환해 전달; `ai_summary` 원문/모델명 비노출)을 보낸다.
  - **비용·남용 방지**: 메이커별 일일 발행/QC 상한, 동일 레시피 해시 재실행 스킵, 일일 총 QC 비용 차단기를 둔다.

### 2-4. 커뮤니티 신고·숨김 및 닫힌 템플릿 처리
- 타인 글·템플릿 피드에 신고 및 24시간 내 숨김 운영 경로(`hidden` 상태 잠금)를 보장한다.
- 블로그 글의 `PostTemplateBlock`이 가리키는 템플릿이 `closed`/`archived` 상태가 되면 제작 CTA를 제거하고 안내 문구만 표시한다.
- `/community` 등 신규 공개 라우트·6탭 노출 여부는 `makerBlogOpen()`, `CREATOR_SUBSCRIPTION_PUBLIC` 플래그 상태별로 명확히 분기하며, 신규 라우트 추가 시 `lib/i18n/config.ts` 엣지 게이트·사이트맵·`scripts/sweep-anon.ts`·`lib/design/screen-atlas.ts`를 함께 갱신한다.

---

## 3. `Twing Studio` 개편 (`/[locale]/direct` — 이미지 4 기반 AI 미디어 작업실)

### 3-1. UI·UX 전환 (이미지 4 구조 + 수익 정보 하단 이동)
- 현재 `direct` 페이지에 상단 수익/크레딧 배너가 과도하게 전면을 차지해 범용 제작 도구로 보이지 않는 문제를 해소한다.
- **이미지 4 레퍼런스 레이아웃**:
  - **좌측 레일 (`Twing Studio` 사이드바)**: `새 대화 (+ New project)`, `프로젝트 목록 (Projects)`, `대화 히스토리 (Chats)`, `Skills / Tools / MCP 연결 (Try MCP)`.
  - **중앙 크리에이티브 컴포저**: 깔끔한 인사 헤더 + 대형 입력창 + **`[이미지 | 비디오]`** 모드 스위치 + 파일 첨부(`+`) + 모델/비율 선택 + **`Ask before generating`** 토글.
  - **수익·메이커 정산 안내는 페이지 맨 아래(Footer Strip)** 로 내려 본 작업 공간이 100% 창작/프로덕션에 집중되게 한다.
  - 닫힌 크레딧 팩(`11,500~115,000원`)·미오픈 수익 수치(`80%`)·날것의 내부 모델 에러 대신 TWINGS 언어(`자동 추천`, `HappyWan (기본)`, `Seedance 2.5`)로 정제한다.

### 3-2. 영상 기본 모델 `HappyWan` 도입 + `Seedance 2.5` 선택 지원 + `Video-Creator` SOTA 엔진 패리티
1. **`lib/sunra/happywan.ts` 신규 생성 및 `lib/freestyle/models.ts` 연결**:
   - Twing Studio **영상 기본 모델(`DEFAULT_FREESTYLE_VIDEO_MODEL`)을 `happywan` (`HappyWan`)으로 설정**하고, 모델 선택 드롭다운에서 **`Seedance 2.5`** 전환을 지원한다 (`happywan-prime` 옵션은 어드민 원가 확인 후 결정).
   - **Sunra `get_model_schema` 실측 스펙 준수**:
     - `model_id`: `"happywan"`
     - Capabilities: `reference-images`, `audio-generation`, `image-to-video`, `end-frame`, `extend-video`
     - `supported_aspect_ratios`: `["adaptive", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"]`
     - `supported_resolutions`: `["480p", "720p", "1080p"]` (default `720p`; Twing Studio 기본 Draft 테스트 옵션으로 `480p` 제공)
     - `supported_durations`: `2..45`초
     - Reference caps: `max_ref_images: 50`, `max_ref_videos: 10`, `max_prompt_length: 20000`
     - Mode 규칙: `start_image`/`end_image` 모드와 `reference_images`/`reference_videos`/`reference_audios` 모드를 혼합하지 않으며, 편집은 `source_video`, 연장은 `source_video` + `duration` + `operation: "extend"` 사용.
     - Sunra 실측 단가: `480p` 5 cr/s (`$0.05/s`), `720p` 10 cr/s (`$0.10/s`), `1080p` 20 cr/s (`$0.20/s`) (Top-up ×1.05 전).
2. **`D:\dev\Video-Creator` SOTA 파이프라인 엔진 이식 (`lib/freestyle/director.ts`)**:
   - **Optical Identity Lock v2**: 내 사진(`Stage 1 optical_master` 3:4 바스트업) 직투입, 메이크업/헤어(앞머리 유무)/피부톤/실루엣 보존.
   - **조명 적응형 35mm 매트-새틴 피부 물리**: 로우키 vs 스튜디오/주간 키 분기 + 안개/실내 조명 중립 3톤 유지 + 단독 컷 시안/네온 스필 차단.
   - **패션 레퍼런스 얼굴 가림·크롭 (Mode B 자동 격리)**: 사용자가 패션/의상 참고 이미지를 올릴 때 이미지 안 다른 모델의 얼굴이 포함되어 있으면 자동 감지/안내 후 얼굴 영역을 크롭 또는 모자이크/마스킹하여 본인 얼굴(Mode A) 정체성과 충돌하지 않도록 처리한 뒤 엔진에 전달한다 (`lib/identity/` + `sharp` 서버 전처리 또는 A2UI 크롭 미리보기).
3. **TWINGS MCP 연동 (`lib/mcp/server.ts` 확장)**:
   - Twing Studio 전용 MCP 도구(`create_studio_project`, `list_studio_projects`, `run_studio_turn`, `fork_studio_version`)를 추가해 사용자가 자신의 **로컬 Claude / Codex**에서 대화를 이어가더라도 **프롬프트 컴파일 · 얼굴 잠금 · 패션 마스킹 · 생성은 TWINGS의 엔진 로직**이 실행되도록 통합한다.

### 3-3. Google A2UI 인터랙티브 대화 흐름 (레퍼런스 영상 → 캐릭터 + 패션 + 추가 수정)
현재 `lib/a2ui/catalog.ts`의 A2UI 화이트리스트를 **Twing Studio 대화형 UI 카탈로그**로 확장한다 (`components/freestyle/` + `lib/a2ui/`):
- **시나리오 예시**: 사용자가 레퍼런스 영상을 첨부하고 *"모든 걸 유지하고 캐릭터만 나로 바꿔줘"* 라고 입력하면, 텍스트 질문으로만 흩뿌리지 않고 채팅 스트림 안에 **A2UI 인터랙티브 카드**를 순서대로 제시한다:
  1. **`FacePickerStep` card**: 저장된 내 셀카 목록 선택 또는 새 정면 사진 업로드 (각도 권고 + 확인).
  2. **`FashionChangeStep` card**: *"패션도 바꾸시겠어요?"* `[그대로 유지 | 패션 바꾸기]` 선택 → `예` 선택 시 의상 이미지 업로드 슬롯 표시 + **타인 얼굴 자동 크롭/가림 프리뷰** 배지 적용.
  3. **`ExtraEditsStep` card**: *"추가로 바꾸고 싶은 디테일(헤어 · 배경 · 분위기 · 길이/화질)이 있나요?"* 빠른 칩 + 자유 입력 → **사전 비용/설정 확인(`Ask before generating`) → v1 생성**.

### 3-4. 프로젝트 단위 `v1 → v2` 결과물 왕복 수정 루프
- Twing Studio의 모든 생성 실행은 단일 일회성 잡이 아니라 **`freestyle_sessions` (프로젝트)** 에 귀속된다.
- 결과물 조회 페이지(`app/(app)/renders/[id]/page.tsx`) 및 Twing Studio 결과 카드에 **`"수정이 필요하신가요? · 다시 다듬기"`** 버튼을 추가한다.
- 클릭 시 `/[locale]/direct?project=<sessionId>&fromRender=<runId>` (Twing Studio 프로젝트 화면)으로 복귀하며, 기존 레퍼런스 영상/얼굴/패션/프롬프트 히스토리와 **`v1` 결과물 컨텍스트가 그대로 로드**되어 *"머리가 너무 어둡네, 조금만 밝게 v2 만들어줘"* 같은 대화 기반 연속 수정을 통해 `v2`, `v3` 버전을 생성·비교할 수 있다.

---

## 4. 개인 템플릿 상세 페이지 (`/t/[slug]`) — 이미지 2 & 이미지 3 개선

### 4-1. 이미지 2 개선 — 빈 `'내 셀카'` → 공개 영상의 실제 적용 얼굴 + 2영상 비교
- **현재 문제 (`components/prompts/template-gallery.tsx` `SelfieTile` & `TransformStrip`)**:
  - 로그인 전·셀카 미등록 방문자에게 `TransformStrip` 왼쪽 칸이 점선 사람 윤곽 + `"내 셀카"` 빈 박스로만 떠서(이미지 2), 공개 예시 영상이 실제 어떤 인물 사진으로부터 생성되었는지 알 수 없다.
- **개선 사양**:
  1. 공개 예시 스트립의 첫 번째 소스로 **"예시 영상에 실제 투입된 원본 얼굴 이미지"**(`showcaseSourceFaceUrl`, `PromptCard` / `template_assets` / `template_public_examples` 연동)를 보여준다. 라벨은 `"적용된 얼굴"` 등으로 표기한다(사용자 개인 셀카 슬롯은 `#make` 스튜디오 시트 안에서 내 셀카 선택 시 노출).
  2. **2개 영상 비교 쇼케이스**: 메인 예시 영상 + **다른 얼굴을 넣어 720p QC로 생성한 검증 영상(`template_public_examples`)** 을 나란히/전환형으로 비교 볼 수 있게 노출하여 *"내 얼굴을 넣었을 때도 이 포맷 느낌이 그대로 유지된다"* 를 즉시 납득시킨다 (`TemplatePublicExamples`와 `PromptDetailMedia` 연계).

### 4-2. 이미지 3 개선 — 파트별(`헤어 · 메이크업 · 의상`) 정지 프레임/크롭 캡처 표시
- **현재 문제 (`components/prompts/template-fixed-strip.tsx` & `lib/template-director/parts-view.ts`)**:
  - `aquarium-goldfish` 등 타임스탬프가 비어 있거나 파트 썸네일이 미등록된 템플릿에서 `part.thumbSrc ?? posterSrc`가 전부 동일한 커버 이미지(`goldfish` 텍스트 오버레이 포함) 3장으로 반복 노출된다 (이미지 3).
- **개선 사양**:
  1. `TemplatePartView`가 `part.thumbSrc`가 비어 있을 때도 커버 1장을 복제하지 않고, 레시피/마크/영상 타임스탬프 기반으로 **파트별 실제 프레임을 캡처하거나 파트 주목 영역(상반신/얼굴/의상)을 크롭해 서로 다른 썸네일**을 보여준다.
  2. 어드민 편집기 및 자동 프레임 추출기가 `hair`, `makeup`, `outfit` 파트의 대표 타임스탬프(`from`/`to`)와 1줄 설명(`desc`, 예: `"젖은 웨이브 중단발 유지"`, `"내추럴 글로우 스킨 + 맑은 립"`)을 함께 저장하도록 연계한다.
  3. OpenPencil 감사에서 확인된 `3초 만에 훑는 핵심 프레임` 공백 박스(4칸) 및 영상 길이 불일치(`15초` vs `10초`)도 동일 데이터 소스로 동기화한다.

---

## 5. OpenPencil 감사 코멘트 연동 체크리스트 (`--surface consumer`, 18건)
구현 단계에서 반드시 `npm run --silent atlas:comments -- --surface consumer`를 조회해 18건 중 아래 P0/P1 항목을 함께 해소하고 `--resolve` 처리한다:
- `consumer-template-detail` (`desktop`/`mobile`): `TEST ONLY` / `[Local fixture]` 노출 차단, 모바일 하단 고정 CTA 겹침 해소, `레시피 공개`보다 제작 CTA 우선순위 정렬.
- `app-billing-toss-checkout` / `app-billing-credit-pack`: 진입 즉시 선제 빨간 오류 배너 억제.
- `consumer-home` / `consumer-video-catalog`: 공백 썸네일/반복 이미지 해소 및 닫힌 카테고리 빈 섹션 숨김.
- `app-account` / `app-identity-selfie` / `app-campaigns-mine` / `app-render-detail`: 모바일 헤더 겹침 해소, 셀카 저장 버튼 상단 끌어올림, 결과 페이지 `v1 -> v2` Twing Studio 수정 버튼 통합.

---

## 6. Claude Fable 5.2 사전 감사 보완 사항 (필수 준수 가드레일)

Claude Fable 5.2의 정적·계약 감사를 통해 도출된 아래 P0/P1 보완 사항을 **구현 시 반드시 반영**한다:

1. **[P0] `brand-studio/models.ts` 레지스트리 오염 금지 & `contracts.ts` 정합성**:
   - `lib/freestyle/models.ts`가 `lib/brand-studio/models.ts`의 `DEFAULT_VIDEO_MODEL`을 공유·변경하지 않도록 **Freestyle/Twing Studio 전용 영상 모델 레지스트리를 분리**한다 (`npm run check:boundaries` 준수, 브랜드 스튜디오 기본 모델 불변).
   - `lib/freestyle/contracts.ts`: 프롬프트 상한은 `AGENTS.md` 및 Seedance 기준 **15,000자 상한 유지**(HappyWan 20,000자로 올리지 않음). HappyWan 허용 길이(`2..45s` 중 정책 상한 명시 — 무단 45s 3배 과금 방지), 비율(`adaptive`·`21:9` 포함 여부), 모델별 견적 스키마(`quotes`), `canFinalize1080` 실측 가능 여부를 명시하고, **HappyWan 얼굴 참조 모드와 크레딧/드롭다운 노출은 기존 `baseCredits`(×1.05 포함)·Starter(`allowsVideo: false`) 차단·대표 승인 전 플래그 off** 뒤에 둔다.
2. **[P0] HappyWan 얼굴 안전 경로 & 타인 얼굴 실패 처리**:
   - Sunra 경유 HappyWan에 본인 얼굴을 투입할 때 `lib/identity`·`lib/ark`와 동일한 **본인 얼굴 동의·각도 권고·제공사 검수 경로**를 거치도록 명시하고, 검증 완료 전까지 HappyWan 인물 참조는 서버 플래그로 잠근다.
   - 패션 이미지 내 타인 얼굴 감지 실패·불확실 시 자동 전송하지 않고 **차단 후 사용자 확인**을 받으며, 제공사에는 **가림/크롭 파생본만 전달**(원본 비전송).
   - 레퍼런스 영상의 캐릭터 교체 시 영상 내 타인 인물 포함 가능성에 대비해 `rightsConfirmed` 동의 강제 및 미승인/인물 충돌 시 **블루프린트(참조 영상 비직투입) 모드 전환**을 강제한다.
3. **[P0] `Ask before generating`, A2UI 분리, MCP 과금 안전장치**:
   - **"Ask before generating" 토글을 꺼도 영상 유료 생성은 항상 서버 계산 비용 확인 카드**를 거친다(금액·모델·길이는 서버 계산값만 신뢰, LLM 출력 금지).
   - `lib/a2ui/catalog.ts`(브랜드 캠페인 접수 전용)와 분리된 **`lib/a2ui/studio-catalog.ts`** 를 신설한다. 카드 입력은 자유 URL을 받지 않고 **서버가 소유권을 검증한 자산 UUID**만 허용하며, 셀카 카드는 기존 `selfie` 동의·각도 권고 흐름을 재사용한다.
   - **MCP (`run_studio_turn` / `fork_studio_version`)**: 외부 MCP 에이전트는 초안·컴파일·프롬프트 대화까지만 실행하고 실제 크레딧 차감 생성은 웹 확인 카드에서 승인하게 하거나(또는 건별 멱등 키 + 세션 지출 상한), 셀카 동의는 MCP로 받지 않으며 `fork_studio_version`은 세션 소유자(`user_id`)를 검증한다.
4. **[P0] `v1 → v2` 루프 테이블 분리 & 비공개 레시피 유출 원천 차단**:
   - `app/(app)/renders/[id]/page.tsx`의 템플릿 구매 결과(`render_jobs`)와 Twing Studio 자유 실행(`freestyle_runs`)을 혼동하지 않는다. **`textVisibility: 'hidden'` 템플릿 구매 결과에서 메이커 프롬프트를 Twing Studio 세션으로 복사해 오면 레시피 유출 + 가격/로열티 우회가 발생**하므로, `"수정이 필요하신가요?"` 복귀 버튼은 **`freestyle_runs` 결과에만 제공**(또는 템플릿 결과에서는 프롬프트 없이 결과 미디어만 참조 첨부)한다.
   - `project`·`fromRender` 쿼리는 서버에서 `user_id` 일치 검증 후 로드하며, 7일 초안 만료 이후 재진입 시 안내/복제 동작을 정의한다.
5. **[P0/P1] 이미지 2·3 시각 증거 동의 및 폴백 금지 규약**:
   - **이미지 2 (`적용된 얼굴` & 2영상 비교)**: 로그인 전 비공개/테스트 셀카나 동의 없는 파일(`job.inputKey`)을 절대 공개 노출하지 않고, 오직 **`template_qc_subjects.allow_public_example = true`인 기준 인물 썸네일(`input_published_key`)** 과 **현재 `version_number`와 일치하는 공개 비교 영상**만 노출한다.
   - **이미지 3 (`aquarium-goldfish` 파트별 스타일)**: `TemplateFixedStrip`에서 `from === null && !thumbSrc`일 때 `posterSrc`로 폴백하지 않도록 제거한다. 커버 이미지 1장을 임의로 3등분 크롭해 다른 증거처럼 보이게 하지 말고, 타임스탬프가 없으면 텍스트만 표기하거나 서버가 실제 extracted frame을 `thumbSrc`에 저장한다(클라이언트 비디오 캡처 경로는 CORS `?cors=1` 사용).
6. **[P1] 문구(Gemma 2패스) & 형식 검증**:
   - 신규 UI/알림 문자열은 전부 `messages/ko.ts`·`messages/en.ts` + Gemma 4 2패스 윤문을 거친다. QC 닫기 전이와 Studio 크레딧 차감 로직은 `AGENTS.md §11` 형식 검증 대상으로 다루고 도구 부재 시 PR에 명시한다.

---

## 7. 검증 및 완료 기준
1. `npm run check:boundaries`, `npx tsc --noEmit`, `npx vitest run`, `npm run build:local`, `npm run security:client`, `npm run security:built`, `npm run sweep:anon` (`SWEEP PASSED`) 전부 통과.
2. PR 생성 전 `claude -p --model fable` 또는 동등 최고 사양 모델/highest effort로 구현 감사 수행.
3. PR 병합 후 `npm run atlas:sync:changed` (또는 `atlas:watch-main`)로 OpenPencil `twings-atlas.fig`의 `🔒 01 ·` · `🔒 02 ·` 미러가 자동 갱신되는지 확인.
