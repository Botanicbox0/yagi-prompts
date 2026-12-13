# SPEC-2026-12-13 · 어드민 TWINGS 개편 (모델 출처/초당·10초 단가표 · 환율 1,380원 리프라이싱 · Inspect 전체 에셋 · QC 2영상 비교)

> **대상 대화창:** `어드민 twings 개발` (`d6ca5c61-f8d5-4e4b-a0b4-7cf47c94e899`)
> **기준 브랜치:** 반드시 최신 `origin/main` (`56410021` 이상 — PR #486, #488, #490, #491 반영본)에서 새 `gemini/<topic>` 브랜치 생성 후 작업
> **연동 캔버스 감사 브리프:** `npm run --silent atlas:comments -- --surface admin` (`docs/design/EXPERIENCE_GAP_AUDIT_2026-12-13.md` §3, 총 16건)
> **디자인 정본:** `docs/design/DESIGN_SYSTEM.md` (`Admin` = Light UI + **Compact Density** 36px/38px) · `docs/ADMIN.md` · `AGENTS.md §3, §5`

---

## 0. 전제 · 소유권 경계 · 대표 승인 게이트 (`AGENTS.md §5`)

### 0-1. 환율 `1,400원 → 1,380원` 변경의 대표 승인 게이트 (CRITICAL)
- `AGENTS.md §5`에 따라 **실고객 판매 가격(단건 원화 `prompt_items.price_krw`, 크레딧 팩, 구독 플랜 가격·제공량)의 라이브 적용은 반드시 대표 결정/승인 후 실행**한다.
- **`COST_ASSUMPTIONS.krwPerUsd` 등 코드 상수 6곳 수정 금지 (이번 PR 범위)**:
  - `COST_ASSUMPTIONS.krwPerUsd`는 `subscription-plan.ts`(`VIDEO_WORST_API_KRW_PER_CREDIT`, `appStoreEconomics`, `CREATOR_PLANS`), `auto-qc.ts`(`checkTemplatePriceFloor`), `quoteRecipeBase` 등이 직접 참조하므로 **이번 PR에서 절대 값을 바꾸지 않는다**.
  - `lib/twings/reprice-fx1380.ts`는 오직 `costFloor(input, assumptions)` / `checkTemplatePriceFloor` / `quoteRecipeBase`에 `{ ...COST_ASSUMPTIONS, krwPerUsd: 1380 }`를 두 번째 인자로 전달해 **읽기 전용 시뮬레이션 리포트 + CSV/Markdown 내보내기**까지만 구현한다.
  - **`applyProposedPrices` 일괄 덮어쓰기 금지**: 메이커 로열티/주문 단가 충돌 위험 때문에 이번 PR에서 제외하며, 대표 승인 후 `lib/admin/operations.ts`에 템플릿 단위 감사 오퍼레이션으로 별도 구현한다.
  - **구독 계약 보호**: `lib/twings/subscription-plan.ts`의 현행 4티어(`FOUNDER_CREDIT_PLANS` 430 / 2,180 / 4,300 / 8,700 크레딧)와 `subscriptionEconomics` 스냅샷을 테스트로 고정 보호한다 *(참고: `cost-model.ts` 주석의 옛 604유닛 표기와 무관하게 현행 4티어 계약을 보전)*.

### 0-2. 대화창 간 소유권 경계 (`어드민 twings` vs `개인 twings`)
| 공유 계약/모듈 | `어드민 twings` 소유 범위 | `개인 twings` 소유 범위 | 합의 사항 |
| --- | --- | --- | --- |
| **`HappyWan` 단가 & 원가표** | `/admin/pricing` 화면, `lib/twings/model-pricing-matrix.ts`, `lib/twings/reprice-fx1380.ts` | `lib/sunra/happywan.ts` 내 모델 스펙 + Sunra 기준 단가(**소형 선행 PR 먼저 병합**) | 스펙 문서의 리터럴을 코드에 복붙하지 않고 `lib/sunra/*`, `lib/ark/pricing.ts`, `lib/video/models.ts`, `lib/images/engines.ts`를 단일 소스로 import |
| **즉시 발행 + 비동기 QC 자동 닫기** | **어드민이 먼저 PR 병합**: `prompt_items.qc_status` (`pending\|passed\|needs_human\|closed`) 마이그레이션 + `lib/prompts/qc-gate.ts` 전이/닫기/원복 + `auto-qc.ts` | 개인 쪽은 커밋 후 틱/재시도 가능 큐 적재 및 전이 함수 호출만 추가 | 이중 마이그레이션 금지; PR 전 `origin/main` 최신 마이그레이션 번호 확인 |
| **`inspect` & `qc` 원본 에셋/파트 썸네일** | `app/(admin)/admin/prompts/[id]/inspect/page.tsx`, `app/(admin)/admin/prompts/qc/page.tsx`, `lib/prompts/auto-qc.ts` | `/[locale]/t/[slug]` 공개 쇼케이스·파트 카드 렌더링 | `template_qc_subjects.allow_public_example = true` 기준 인물만 공개 승격 (`job.inputKey` 폴백 금지); 파트 메타는 동결된 `recipe_v2` 외부(`keyframes` / 버전 스냅샷 연계)에 저장 |

---

## 1. 모델 출처(Source) · 화질별 초당/10초 단가표 · 실시간 환율 (`/admin/pricing`)

### 1-1. 라우트·내비게이션 등록
- 신규 어드민 화면 **`/admin/pricing`** (`app/(admin)/admin/pricing/page.tsx`)을 추가하고:
  - `lib/admin/workflow.ts` (`ADMIN_NAV_PATHS`, `ADMIN_NAV_PRIMARY_GROUPS` `service` 또는 `operations` 그룹, 단축키) 및 `components/admin/chrome.tsx`에 등록한다.
  - `lib/design/screen-atlas.ts`에 `admin-pricing` 엔트리를 등록해 `tests/design/screen-atlas.test.ts` 및 Screen Atlas가 누락 없이 추적하도록 한다.
  - `ADMIN` 표면 정본(`DESIGN_SYSTEM.md`)인 Light UI + Compact Table(`38px` 행 높이, `8px 12px` 셀) 규격을 준수한다.

### 1-2. 모델 카탈로그 & Source 표시 규격
모든 현행 영상/이미지 모델의 **실제 공급 출처(Source Badge)** 를 한눈에 구분해 표기한다:
- **영상 모델**:
  - `HappyWan` (`happywan`) → **Source: `Sunra`** (`$0.05/s @480p`, `$0.10/s @720p`, `$0.20/s @1080p` — 2026-12-13 Sunra `estimate_cost` 실측 50/100/200 cr per 10s; Top-up ×1.05 토글 지원)
  - `HappyWan Prime` (`happywan-prime`) → **Source: `Sunra`** (`$0.14/s @720p`)
  - `Seedance 2.5` (`seedance-2.5`) → **Source: `ModelArk`** (및 `Sunra` 경유 비교행: Sunra 실측 `480p $0.104/s`, `720p $0.233/s`, `1080p $0.571/s` vs BytePlus ModelArk `lib/ark/pricing.ts` 토큰 원가)
  - `Seedance 2.0` (`seedance-2.0`) → **Source: `ModelArk`** (`lib/ark/pricing.ts`)
  - `MAGI-2` (`magi-2`) → **Source: `Sunra`** (`$0.08/s @1080p`, `lib/sunra/magi2.ts`)
  - `Kling 3.0 Omni` (`kling-omni`) → **Source: `Kling`** (`lib/video/models.ts`)
- **이미지 모델**:
  - `Seedream 5.5` (`Sunra`), `Seedream 5.0 Lite` (`ModelArk`), `Nano Banana 2.1` / `Nano Banana Pro` (`Google`), `GPT Image 2` (`OpenAI`) — 코드 내 실존 모델 ID 표기 일치(`lib/images/engines.ts`: `gpt-image-2.5-flare`/`-sunburst`, `lib/freestyle/models.ts`·`lib/brand-studio/models.ts`: `gpt-image-2.6-flare`/`-sunburst`) 및 회당 단가(`$/render`, `₩/render`) 표기. Note: Source 배지는 모델명이 아니라 실제 API 호출 경로(예: Seedance 2.5는 `ModelArk` 직접 호출 vs `Sunra` 경유 분기, ModelArk 토큰 단가는 기준 비율 `9:16` 고정 비교) 기준으로 표기한다.

### 1-3. 핵심 인터랙션: 초당 가격 · Hover 10초 가격 · `$` ↔ `₩` 스위치 · 실시간 환율
1. **화질별 초당 가격 매트릭스**:
   - 컬럼: `모델명` | `출처 (Source)` | `480p (초당)` | `720p (초당)` | `1080p (초당)` | `Reference Video 할인 적용 여부` | `Sunra 5% 수수료 포함 토글`.
   - 각 화질 셀에는 **`초당 가격`**(`$/sec` 또는 `₩/sec`)을 고정 표시한다.
2. **Hover 시 10초 가격 즉시 팝오버/툴팁**:
   - 각 화질 셀에 마우스를 올리면(`hover` / 키보드 `focus-visible`) **10초 생성 원가 (`10 × 초당 단가`, VAT/PG 수수료 포함 추정 손익분기 하한선 포함)** 를 툴팁으로 즉시 표시한다.
3. **`$` (USD) ↔ `₩` (KRW) 통화 전환 스위치**:
   - 화면 상단 툴바에서 `USD ($)` ↔ `KRW (₩)` 를 원클릭 전환하며, 적용 환율 모드도 선택할 수 있다:
     - `기준 가정: 1,380원` (신규 제안)
     - `기존 가정: 1,400원` (비교용)
     - `실시간 시장 환율` (서버 캐시 fetch + 마지막 조회 시각 표기 + fetch 실패 시 안전 fallback + 경고 배지)
4. **템플릿별 가격 정합성 진단 (이 화면의 핵심 목적)**:
   - DB의 전체 템플릿(`prompt_items`)을 불러와 `[템플릿명 | 모델/길이/화질 | 현재 판매가(₩) | 1,400원 원가하한 | 1,380원 원가하한 | 1,380원 실질 마진(%) | 적정/경고 상태]`를 함께 보여줘 **각 템플릿 가격이 잘 책정되어 있는지 즉시 판단**할 수 있게 한다.

---

## 2. 환율 `1,400원 → 1,380원` 전수 감사 & 리프라이싱 제안 리포트

코드베이스 내 `1,400원` 하드코딩/기준값 전수 위치(감사 완료 6곳):
1. `lib/twings/cost-model.ts:33` — `COST_ASSUMPTIONS.krwPerUsd = 1400`
2. `lib/twings/fx-rate-alert.ts:23` — `FX_ALERT_THRESHOLD_KRW_PER_USD = COST_ASSUMPTIONS.krwPerUsd` (주의: 1,400 경보 임계 유지 필요 여부 구분!)
3. `lib/twings/products.ts:27` — `KRW_PER_USD = 1400` (`suggestedKrw` 제안가)
4. `lib/brand-studio/usage-rate.ts:34` — `STUDIO_USAGE_FACTORS.krwPerUsd = 1400` *(주의: `tests/brand-studio/server/estimate.test.ts`와 브랜드 정산 정책 연계됨 — 브랜드 대화창과 조율 필요)*
5. `lib/freestyle/credit-packs.ts:11` — `FREESTYLE_KRW_PER_USD = 1400`
6. `components/twings/studio.tsx:908` *(라인 번호 참고용: 실제 스튜디오 내 환율 무의존 확인, 주 계산은 `cost-model.ts`/`products.ts`)*

**구현 요구사항**:
- 순수 계산 모듈 `lib/twings/reprice-fx1380.ts`를 추가하여:
  - 모든 라이브 템플릿의 **720p / 1080p 현재가 vs 1,400원 제안가 vs 1,380원 제안가(VAT 10% + PG 3.3% + 목표 마진 5% 기준, 100원/900원 올림 규칙)** 를 산출하고 절감액/마진 변화 Diff를 생성한다.
  - `/admin/pricing`에 **"1,380원 환율 기준 전체 템플릿 적정가 리포트 (CSV/Markdown 내보내기)"** 패널을 제공한다.
  - `lib/twings/subscription-plan.ts` (604유닛 계약)와 라이브 DB 가격은 대표의 명시적 승인 없이는 건드리지 않는다.

---

## 3. 어드민 Inspect 원본 에셋 전수 시각화 (`/admin/prompts/[id]/inspect`)

### 3-1. 현재 문제 (`4f2ebcdc-48fe-46db-84a7-db2b92cb2511` 남다나 템플릿 사례)
- 현재 `app/(admin)/admin/prompts/[id]/inspect/page.tsx`는 `prompt_fixed_references`(`viewedRefs`)만 렌더링하고 있어, **메이커가 레시피 v2 `slots` (`slot.source === 'creator'`)에 내장해 업로드한 원본 파일(`platform_format_assets` / `studio_reference_assets`)이나 예시 영상에 사용된 원본 얼굴 사진**이 전혀 보이지 않는다.
- 그 결과 운영자가 *"남다나가 어떤 파일들을 내장시켜 이 결과를 냈는지"* Inspect 화면에서 바로 검수할 수 없다.

### 3-2. 개선 사양 (`lib/prompts/inspect-assets.ts` + `inspect/page.tsx`)
1. **내장 에셋 통합 로더 `loadAllPromptInspectAssets(sql, promptRow)` 구축**:
   - **(A) Recipe v2 `slots` (`source === 'creator'`)**: `platform_format_assets` 및 `studio_reference_assets`에서 핸들(`ast_...`) 전수 조회 → `slotKey`, `role`, `kind(image/video/audio)`, `containsPerson` 배지, 파일 크기/해상도/길이, **실제 이미지/영상/오디오 미리보기 + 확대 라이트박스** 렌더링.
   - **(B) Prompt 고정 참조 (`prompt_item_references`)**: 기존 `viewedRefs`를 동일 섹션에 함께 통합.
   - **(C) 공개 예시 결과물의 원본 투입 얼굴 (`showcaseSourceFace`)**: 해당 템플릿의 대표 예시 영상에 실제 사용된 인물 원본 사진 별도 표시 (없으면 `"원본 인물 사진 미연결"` 경고 배지 표시).
   - **(D) 파트별 스타일 적용 프레임 (`헤어 · 메이크업 · 의상`)**: 현재 대표 프레임이 커버 이미지와 중복되는지 점검 배지 및 타임스탬프/파트 썸네일 직접 지정 폼 링크 제공.
   - **(E) 후처리·오디오·LUT 자산**: `postProcessSpec`의 BGM/LUT/자막 파일까지 누락 없이 1곳에 집결.

---

## 4. 어드민 QC 보드 고도화 (`/admin/prompts/qc`)

1. **원본 예시 영상 vs 720p 다른 얼굴 QC 영상 "2영상 나란히 비교" 뷰**:
   - 각 템플릿 QC 카드에 두 영상을 나란히/동기 재생으로 배치한다:
     - **좌측 (원본 Showcase)**: 템플릿 대표 영상 + **실제 투입된 원본 얼굴 썸네일**
     - **우측 (720p QC 테스트)**: 다른 기준 인물(`subject`)을 넣어 **720p**로 생성한 최신 QC 영상 + **투입한 QC 기준 얼굴 썸네일**
   - 운영자가 얼굴 정체성 유지·조명·의상/분위기 보존 여부를 2초 안에 판정하고, 합격 시 **`공개 2영상 비교 슬롯에 등록`**(`template_public_examples` 승격) 버튼으로 즉시 개인 `/t/[slug]` 페이지(이미지 2 요구사항)에 반영할 수 있게 한다.
2. **메이커 즉시 등록 템플릿의 비동기 720p QC 자동 닫기 파이프라인 연동 (`lib/prompts/auto-qc.ts`)**:
   - `qc_status = 'pending'` 상태로 막 공개된 메이커 템플릿이 자동 QC(`targetResolution: '720p'`)에서 `fail`을 받으면 **자동 비공개(`status = 'archived'` / `qc_closed`)** 처리하고 reason 및 2영상 증거를 QC 보드 상단에 노출한다. 운영자는 검토 후 원복(`pass`) 또는 반려 사유 확정을 수행한다.
3. **일괄 작업 & 운영 대기열 효율화**:
   - 체크박스 다중 선택 + **`실행 전 예상 총 원가($ / ₩) 미리보기`** 후 일괄 QC 실행.
   - 검수 대기/실패 템플릿(`pending` / `qc_closed` / `fail`) 상단 우선 고정 정렬.

---

## 5. OpenPencil 감사 코멘트 연동 체크리스트 (`--surface admin`, 16건)
구현 시 `npm run --silent atlas:comments -- --surface admin`을 실행해 16건을 함께 처리한다:
- `admin-queue-home`: 대기열 숫자 엇갈림(`브랜드 없음` vs `처리할 캠페인 2` vs `새 의뢰 3`) 단일 기준으로 통합, 모바일 우선 대기열 상단 배치.
- `admin-prompts`: 검수 대기 카드 `검토하기/QC` 주 버튼 전면 배치, `추천으로` 토글 확인/Undo 도입, 회색 빈 썸네일 -> 정지 프레임 포스터 자동 매핑.
- `admin-prompts-qc`: 2영상 나란히 비교 + 다중 선택 + 예상 원가 미리보기 + 최상단 기준 인물 미등록 경고.
- `admin-payments` / `admin-renders`: `테스트` vs `라이브` 배포 환경 경고 배지 대비 강화, 수동 UUID 입력 외 최근 미확인 주문 원클릭 `상태 다시 확인`, 원가(USD) ↔ 매출(KRW) 나란히 대조.
- `admin-brand-workspace` / `admin-brand-rooms` / `admin-brand-studio-review-detail`: `팀만 보기` 기본 ON 전환(내부 메모 오발신 차단), 메뉴명·H1·브레드크럼 불일치 통일.

---

## 6. Claude Fable 5.2 사전 감사 보완 사항 (필수 준수 가드레일)

Claude Fable 5.2의 정적·계약 감사를 통해 도출된 아래 P0/P1 보완 사항을 **반드시 반영**한다:

1. **[P0] `reprice-fx1380.ts` 산식·경보·실시간 환율 안전장치**:
   - 실제 발행 가격 산식(`checkTemplatePriceFloor`, `quoteRecipeBase`, `template-price.ts`의 영상 6%/이미지 7%/1크레딧 10원)과 리포트 산식이 어긋나지 않도록 **기존 함수에 환율 파라미터만 주입해 계산**하고, 1,380원 적용 시 크레딧 수 변화는 별도 열로 분리 표시한다.
   - `lib/brand-studio/usage-rate.ts`는 브랜드 정산과 직결되므로 **이번 PR에서 절대 수정하지 않는다**.
   - 환율 가정을 `1,380원`으로 낮출 경우 실시간 환율(`> 1,380원`)에서 마진이 깎이므로 **정합성 표에 `"실시간 환율 기준 실질 마진(%)"` 열과 음수 적자 경고**를 반드시 넣고, 커뮤니티 템플릿은 **메이커 로열티/몫을 차감한 뒤 실질 마진**(크레딧 결제 vs 원화 결제 구분)을 산출한다.
   - `fx-rate-alert.ts` 임계는 임의로 낮추지 않고 손익분기 환율로 별도 정의하며, 실시간 환율 조회는 **표시 전용·서버 고정 URL + 타임아웃 + 캐시(fallback 포함)** 로만 구현한다.
2. **[P0] 비동기 QC 자동 닫기 범위 축소 & 회로 차단기 (`lib/prompts/qc-gate.ts` & `auto-qc.ts`)**:
   - `failed` 상태 전체를 닫으면 제공사 일시 장애나 QC 기준 인물 검수 거절 때문에 정상 템플릿까지 닫히므로, **자동 닫기 조건을 `(AI fail && confidence >= 임계)` 또는 `재시도 후 반복된 템플릿 귀책 오류 코드`로만 한정**하고 나머지는 `needs_human`으로 보낸다.
   - **시간당 자동 닫기 건수 회로 차단기(Circuit Breaker)** 를 두어 장애 시 대량 비공개를 막는다.
   - 상태 갱신은 `WHERE status = 'published' AND version_number = <jobVersion>` **조건부 UPDATE**로 수행하고(새 버전 수정 중 이전 버전 실패로 닫히는 레이스 방지), 닫기 직후 **`revalidatePrompts()` 호출** + **주문 생성 시점 DB `status` 재확인** + **이미 결제·진행 중인 유료 렌더 완료 보장**을 지킨다.
   - 어드민 원복(`closed -> published`, `publishedAt` 유지, 감사 로그 기록)과 기존 `TEMPLATE_AUTO_QC_AUTO_PUBLISH` 플래그 공존 시 우선순위를 명시한다.
3. **[P0] Inspect 원본 에셋 보안 · 프라이버시 & QC 공개 승격 유출 차단**:
   - `platform_format_assets`는 메이커 비공개 저장소이므로 Inspect 미리보기는 **반드시 `requireAdmin` 뒤의 프록시 라우트(`/api/admin/.../media`, `Cache-Control: private, no-store`)로만 제공**하고 서명 URL을 HTML에 직삽입하지 않는다.
   - (C) `showcaseSourceFace`: 현재 저장된 연결 컬럼과 공개 동의가 없으므로 컬럼/동의 신설 전까지는 **"원본 인물 사진 미연결"** 배지만 표시하고 임의의 테스트 입력 사진을 꺼내지 않는다. Inspect/QC의 Screen Atlas 캡처도 **가상 인물 픽스처만 사용**한다.
   - **`promoteQcRunToPublicExample` 보안 패치**: `subjectId`가 없을 때 `job.inputKey`(수동 테스트 실제 사용자 사진)를 public 버킷에 올리는 기존 폴백을 차단한다. **`allow_public_example = true`인 기준 인물(`template_qc_subjects`)이 연결된 렌더만 승격** 허용한다.
4. **[P1] 일괄 QC 상한 · 파트 메타 저장 위치 · 브랜치 분리**:
   - 일괄 QC는 실제 유료 생성이므로 1회 체크 선택 상한·동시 실행 상한을 두고, 이미 완료된 `(promptId, version, subjectId)` 조합 재실행 시 확인을 요구하며, 예상 원가는 `quoteVideo().providerUsd` 합으로 계산한다.
   - `0059` 발행 후 레시피 JSON은 동결되므로 파트 썸네일/타임스탬프(`헤어·메이크업·의상`)는 **`prompt_items.keyframes` 계열 또는 버전 스냅샷(`?v=N`)과 결합된 별도 저장소**에 기록한다.
   - `§5`의 `admin-brand-workspace` / `admin-brand-rooms` / `admin-brand-studio-review-detail` 수정은 **현재 실행 중인 브랜드 개발 브랜치와의 충돌을 피하기 위해 본 PR에서 분리(후속 PR)** 하고, `/admin/pricing` 내 모든 쓰기 액션은 `lib/admin/operations.ts` 레지스트리에 등록한다.

---

## 7. 검증 및 완료 기준
1. `npm run check:boundaries`, `npx tsc --noEmit`, `npx vitest run`, `npm run build:local`, `npm run security:client`, `npm run security:built`, `npm run sweep:anon` (`SWEEP PASSED`) 전부 통과.
2. 신규 테스트: `reprice-fx1380.test.ts` (1,400 vs 1,380 diff 검증 + `FOUNDER_CREDIT_PLANS`/`subscriptionEconomics` 무변경 보호), `model-pricing-matrix.test.ts`, `inspect-assets.test.ts`, `auto-qc` 자동 닫기(신뢰도·조건부 UPDATE·차단기) 및 `promoteQcRunToPublicExample` 폴백 차단 테스트 포함.
3. PR 생성 전 Claude Fable 5.2 (또는 동등 최고 사양) 구현 감사 수행, `AGENTS.md §3/§5` 준수, 병합 후 `npm run atlas:sync:changed` 실행.
