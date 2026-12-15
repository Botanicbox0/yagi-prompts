# AGENTS.md — TWINGS (twings.app) 에이전트 운영 규칙

> Codex와 Claude Code가 함께 읽는 파일. 이 저장소에서 일하기 전에 끝까지 읽는다.
> 제품명과 기본 작업 폴더는 **TWINGS / `D:\dev\twings`**다. 기존 `PLAYBOOK_*` 환경변수·DB 식별자는 호환성을 위해 유지한다.
> 프로젝트 규칙의 단일 원본은 이 파일이다. `CLAUDE.md`에는 `@AGENTS.md` 한 줄만 둔다.

## 0. 위치와 배포

| 항목 | 값 |
| --- | --- |
| 작업 경로 | `D:\dev\twings` (Windows). **`D:\dev\twiin`은 이전 제품이며 현재 TWINGS 저장소가 아니다.** |
| 분리 작업 | `D:\dev\.worktrees\twings\<작업명>`. 보관 작업은 그 아래 `archive/`. [작업 공간 안내](docs/WORKSPACE.md)를 먼저 확인한다. |
| GitHub | `Botanicbox0/yagi-prompts`, 기본 브랜치 `main` |
| 배포 | Vercel 프로젝트 `yagi-prompts`(Pro, 서울 `icn1`). `main`에 push되면 곧바로 twings.app에 반영된다. 브랜치 push는 프리뷰 URL이 생긴다. |
| DB·스토리지 | Supabase 프로젝트 `nhokkikjkzjalxqsbzuk`. 로컬은 PGlite 스냅샷(`npm run db:local`)과 `.storage/`. |
| 비밀값 | Vercel 환경변수와 `.env.local`에만 있다. 채팅·코드·로그·커밋에 값을 옮기지 않는다. 스크립트는 존재 여부(boolean)만 출력한다. 서버 키에 `NEXT_PUBLIC_` 접두사를 붙이지 않는다. |

## 1. 먼저 읽을 문서

0. `ARCHITECTURE.md` — 저장소 지도(표면→route group→lib→테이블, 요청 흐름, 어디를 고치면 되나). 그다음 `docs/INDEX.md` — 문서 색인(무엇을 언제 읽는지), `docs/PLATFORM-2.0.md` — 2026-10-22 이후 설계·단계·대표 결정 대기(§13)의 단일 원본, 브랜드 제품화는 `docs/BRAND-PRODUCT.md`, 영역별 진행 상태는 `docs/STATUS.md`.
1. `docs/TEMPLATES-IA.md` — 제품 정보구조와 **§12 대표 결정 사항**(포지션, 로드맵, 과금, 자산 경로). 결정을 뒤집는 작업은 하지 않는다.
2. `docs/CAMPAIGNS.md` — 캠페인 도메인(§1~§10), 브랜드 의뢰 폼(§11), 알림 메일(§12), 브랜드 랜딩(§13).
3. `README.md` "Where things are" 표, `docs/SETUP.md`(환경), `docs/CONTENT-SLOTS.md`(미디어 슬롯).
4. `lib/legal/documents.ts` — 약관·환불·개인정보. **서비스 절차를 설명하는 모든 문구는 이 문서와 일치해야 한다.**

## 2. 역할

- **Gemini Carbon (Antigravity — Director & Primary Developer, 2026-11-11 대표 지시, 당분간)**: 제품·도메인 설계, 스펙, **기능 개발·구현 주도**, 워딩, 디자인, 코드 리뷰, 성능·운영 검증, PR 병합과 배포, 클라우드 마이그레이션 적용까지 전부 맡는다. 병합 전 §3 검증 루프를 통과시키고, 커밋 해시와 실제 테스트 결과를 직접 확인한다. 진행 중인 작업 지시는 `docs/HANDOFF-2026-11-11-GEMINI.md`.
- **Claude (Claude Code)**: 대표가 따로 요청할 때 설계 검토, 코드 리뷰, 구현을 맡는다. 같은 영역을 동시에 고치지 않도록 핸드오프(`docs/HANDOFF-*.md` 및 ICM)로 상태를 주고받는다.
- **Gemma 4 (`yagi-crm-gemma4:31b-q8_0` — 워딩·문구 자연스러움 설계)**: 로컬 `http://127.0.0.1:11434`(gpu-arbiter 경유)의 Gemma 4 모델이 한국어·영어 사용자 노출 워딩의 자연스러움 설계와 문장 다듬기를 맡는다(`docs/wording/naming-review-2026-10-24-gemma.md` 참조). 코드 리뷰·설계·성능 검증·법적 판단에는 쓰지 않으며, 문구 설계에서 가격·환불 조건·기간·권한을 바꾸지 않는다.
  - **2패스 윤문 (2026-11-16 대표 확정)**: 문구는 두 번에 나눠 만든다. ① 규칙 없이 맥락 전체를 주고 문구를 쓰게 한다. ② 그 결과를 `docs/wording/ai-tell-quick-rules.md`(im-not-ai 규칙, 약 8천 자)를 system prompt로 넣고 같은 구조·수치·사실로 윤문하게 한다. 규칙을 ①에 미리 넣지 않는다. 블라인드 비교에서 처음부터 넣은 쪽은 불릿이 짧고 추상 명사 위주가 되어 정보가 빠졌고, 쓴 뒤 윤문한 쪽이 Claude 판정 1·2위였다(단문·장문 모두).
  - **규칙이 막지 못하는 것**: "완벽한·획기적·압도적" 같은 과장과, 학습 중·도입 중인 것을 완성된 것처럼 쓴 표현은 윤문 후에도 남는다. 윤문 결과는 원문 대조로 이 두 가지와 없던 내용의 추가, 인과 관계 변경을 직접 확인한 뒤 쓴다. 규칙 파일은 원본(MIT) 사본이므로 수정하지 않는다.
- **Codex (보조 Executor & 미디어·검증)**: 미디어/사운드 엔지니어링, 로컬 환경 검증, 테스트·스윕 실행 등 보조 역할만 수행하며 Director의 개발 작업과 충돌하지 않도록 핸드오프(`docs/HANDOFF-*.md` 및 ICM)로 상태를 공유한다.
- 대표(윤병삼)가 최종 결정권자. 아래 §5의 "대표 결정 필요" 항목은 임의로 정하지 않고 질문으로 남긴다.

## 3. 브랜치·커밋·검증

- 기능 작업은 `gemini/<topic>`(Codex는 `codex/<topic>`, Claude는 `claude/<topic>`) 브랜치에서 한다. **Executor는 `main`에 직접 push하지 않는다.** PR을 열고 프리뷰 URL과 검증 결과를 PR 본문에 적는다. 병합은 대표 또는 Director.
- 커밋 메시지: `feat(scope): 한 줄 요약` + 본문에 무엇을 왜. 기존 로그의 톤을 따른다.
- **완료 선언 전 필수 검증 루프**(순서대로, 전부 통과해야 한다):

```powershell
npx tsc --noEmit
npx vitest run                 # 하나라도 빨간색이면 끝난 게 아니다
npm run build:local            # 프로덕션 빌드(로컬 모드)
npm run start:local            # 별도 터미널, 3000 포트(다른 포트면 빌드·실행 모두 NEXT_PUBLIC_APP_URL=http://localhost:<port>, 스윕은 SWEEP_BASE_URL)
npm run sweep:anon             # 익명 방문자 스윕 1,000+ 체크, "SWEEP PASSED"가 나와야 한다
```

- 마이그레이션: `supabase/migrations/NNNN_core_*.sql`(스키마) + `NNNN_glue_*.sql`(RLS·권한). PGlite 스냅샷은 `npm run db:local`로 재생성. **클라우드 적용은 대표 또는 Director가 한다.** Executor는 SQL 파일과 "클라우드 적용 필요" 표시만 남긴다.
- 이 PC에는 `gh`가 없다. PR 생성·체크 확인·병합은 `node scripts/gh-pr.mjs`(git 자격 증명 사용, 값 출력 없음)로 한다. worktree에서는 먼저 `npm ci`.
- 보고 형식: `git rev-parse HEAD`, `git diff --stat`, 실행한 명령과 출력 요약, 건너뛴 검사, 남은 위험, 다음 행동. 프리뷰 URL이 있으면 함께.

## 4. 코드 규약

- Next.js 15.5 App Router, TypeScript strict, Tailwind v4(토큰은 `app/globals.css` 한 곳). 서버 컴포넌트 기본, 클라이언트 섬은 필요한 최소 범위.
- 라우트: `app/(marketing)/[locale]/…`은 정적 + 캐시 태그 + 1h TTL. `app/(app)/`, `app/(admin)/`은 `force-dynamic` + `private, no-store`. 새 무접두 (app) 경로는 `lib/i18n/config.ts`의 엣지 게이트에 등록해야 한다.
- 문안은 전부 `messages/ko.ts`·`messages/en.ts` 사전에 둔다. 하드코딩 금지. `tests/i18n/dictionary.test.ts`가 키 누락과 "영어를 한국어 칸에 복사"를 잡는다.
- 화면 검증용 마커는 `data-*` 속성(`data-campaign-hero`, `data-brands` 등). 스윕(`scripts/sweep-anon.ts`)이 이 마커로 페이지를 확인한다. 섹션을 바꾸면 스윕도 같이 고친다.
- 관리자 동작은 `lib/admin/operations.ts` 레지스트리에 등록된 오퍼레이션으로만 한다(`/admin/do`).
- 테스트는 vitest. 새 기능은 실패하는 테스트 → 구현 → 통과 순서로. 기존 통과 테스트를 깨뜨리지 않는다.
- 렌더 파이프라인(`lib/renders/*`)과 인물 자산(`lib/identity/*`, `lib/ark/*`)은 안전 장치다. **얼굴 검증·제공사 검수를 우회하는 코드는 어떤 이유로도 쓰지 않는다.**
- **UI·디자인·코드 가드레일 4층 체계 (우선순위 순):**
  1. **UI 토큰·컴포넌트 단일 원본 (`v2.1`–`v2.4`):** `docs/design/DESIGN_SYSTEM.md` + `docs/design/tokens.json` + `components/ui/*` (`/admin/design-system`). `twings.app`, `brand.twings.app`, `admin.twings.app`의 모든 신규·개편 UI는 이를 최우선 기준으로 따른다.
  2. **사진·영상 색 세계(`WORLD`) 및 `.identity` 호환 원본:** `docs/design/IDENTITY.md` (`lib/design/identity.ts`, `tests/design/identity.test.ts`) + `docs/design/TASTE.md` + `docs/design/TOOLBOX.md`. UI 크롬 토큰 충돌 시 `DESIGN_SYSTEM.md`가 우선한다. 대표가 화면에 대해 좋다·싫다고 한 것은 같은 PR에서 `TASTE.md`에 추가하며, TWINGS 화면은 전역 YAGI v1.2 레드를 쓰지 않는다.
  3. **전체 웹 화면 지도 · 결정 이유 · 경계 가드:** 새 `page.tsx`를 추가하거나 화면 의도를 수정할 때는 `lib/design/screen-atlas.ts`(`requiredStates`, `designDecisions`)와 `docs/design/SCREEN_ATLAS.md`를 함께 갱신하고, `npm run check:boundaries`로 `consumer`/`brand`/`admin` 간 교차 UI import를 막는다.
  4. **코드 구조 리뷰 기준 (Toss Frontend Fundamentals):** `.agents/skills/frontend-fundamentals-review/SKILL.md` — 신규 UI/훅 작성 및 500줄 이상 파일 수정 PR 리뷰 시 온디맨드로 적용한다(무관한 레거시 대형 파일 일괄 리팩토링 금지).
  5. **고속 4시안 프론트 시제품 실험실 (`TWINGS LOOM`, `/loom`):** `docs/design/LOOM.md` — 대표가 프론트 화면 개편을 요청할 때는 본체 코드·i18n·스윕을 바로 고치지 않고 먼저 `npm run loom -- new <slug> --screen <id> --brief "..." --astra`로 4개 시안(`A/B/C` + `D · GPT Astra 6.3`)을 만들어 `/loom/<slug>`에서 비교·선택한 뒤, 선택된 1개 시안만 본체 승격 및 `npm run loom -- pick`으로 `TASTE.md`에 기록한다(`/loom`은 운영 `VERCEL_ENV=production`에서 항상 404).
- **영상 · 9:16 릴스 · 자막 오버레이 · 사운드 정본 참조 (`D:\dev\Video-Creator`)**: `lib/renders/*`, `lib/template-director/*`, `lib/brand-studio/{compose,director,editor-v2,enhancer,film-sheet}/*`, `lib/brands/{briefs,sound,finish,production-pipeline}/*` 및 캠페인/랜딩 영상을 설계·수정할 때는 `D:\dev\Video-Creator\AGENTS.md`, `D:\dev\Video-Creator\.agents\skills\seedance-film-director\SKILL.md`, `D:\dev\Video-Creator\.agents\skills\reels-craft\SKILL.md`, `D:\dev\Video-Creator\docs\TWINGS-SOTA-BRIDGE.md`를 온디맨드로 읽어 조명 적응형 피부 광학, 비인물 레퍼런스 셰이더 위생, 맥락형 인과 연기, Act 단위 클립 분할, 세이프존(`x ∈ [130, 950]`, `y ≤ 1440`), 순수 `#000000` 레터박스, 2-Tier 라우드니스(`-9 LUFS` 뮤직 릴스 / `-14 LUFS` 내레이션) 규격을 일치시킨다. 스킬 파일을 이 저장소에 복제하지 않는다.

## 5. 문안·브랜드 규칙 (어기면 리뷰에서 반려)

- 사용자에게 보이는 한국어는 사람이 쓴 창업자 톤. 번역투·기계적 병렬·과장 형용사 금지. 숫자와 사실로 설득한다.
- 클라이언트 실명을 쓰지 않는다. 대표가 허용한 표현은 **"글로벌 AI 플랫폼"**. 실적 숫자는 대표가 정한 것만: **영상 9편 · 200만 뷰+ · 파생 오가닉 콘텐츠 300건+**. 새 숫자는 만들지 않는다.
- 기본 결제 문안은 "템플릿 한 편당 1회"를 유지한다. 대표의 2026-10-15 후속 결정으로 SNS 게시 보상에는 **이미지 전용 크레딧**을 허용한다(현금 환급·충전·양도·영상 사용 불가). 단위·상한·유효기간·국가·약관이 확정되기 전 실제 지급은 비활성화한다. 상세는 `docs/CREATOR-PLATFORM.md`.
- 얼굴 각도 자동 판정은 권고만 한다. 경고·미검출·분석 실패·분석 중에도 사용자가 원하면 제출할 수 있어야 한다. 본인 얼굴 사용 동의·본인 확인·제공사 검수는 계속 적용한다(2026-10-15 대표 결정).
- "AI 생성 표시" 배지는 넣지 않는다(대표 결정). 대신 "AI 영상은 완벽하지 않을 수 있다" 안내는 유지한다.
- 한국어 페이지는 원화 고정가만, 카드에는 가격을 노출하지 않는다(가격은 템플릿 페이지·요금표에서만).
- 얼굴·초상권 절차 설명은 약관 §5.3과 같은 말로: 본인 얼굴만, 계정당 인물 자산 그룹 1개, 제공사 자동 검수, 필요 시 카메라 본인 인증, 신고 24시간 검토.
- 크리에이터 개인정보(핸들, 연락처, 계약 조건)는 공개 문안·예시 데이터에 넣지 않는다.
- 포지션은 쪽마다 고정이다.
  - **개인(twings.app)**: **"내 얼굴로 트렌드 포맷의 주인공이 되는 곳"**. 범용 생성 도구·애그리게이터 방향의 기능은 제안하지 않는다.
  - **브랜드(brand.twings.app, `/[locale]/brands`)**: **"올인원 마케팅 에셋 스튜디오"**(2026-10-28 대표 결정, PLATFORM-2.0 §21). 에셋 정리·검색·생성은 브랜드 에셋과 브랜드 메모리를 근거로 하고, 인물 확장 광고·프로덕션까지 이어진다. 아직 없는 기능은 공개 문안에 "얼리 액세스"로 표시한다.

**대표 결정 필요(임의 결정 금지)**: 가격·패키지 금액, 신규 템플릿 선정, 고객 사례에 공개할 브랜드명과 수치, 결제 수단·PG 변경, 약관 문구 변경, 외부 발송(메일·SNS) 문안 확정.

## 6. 현재 상태와 대표 결정 대기

영역별 진행 상태는 `docs/STATUS.md`에 둔다. 이 파일에는 날짜가 붙는 상태(진행 단계, PR 번호, 테스트 개수, 계약 현황)를 쓰지 않는다. 설계·결정·단계의 원본은 `docs/PLATFORM-2.0.md`, 브랜드 쪽은 `docs/BRAND-PRODUCT.md`이고, 상태는 언제나 PR과 현재 코드로 다시 확인한다.

공개 판매(`RENDER_PIPELINE_PUBLIC`)와 개인 구독 공개(`CREATOR_SUBSCRIPTION_PUBLIC`)의 값과 시점은 대표 결정이다.

**대표 결정 대기**: PLATFORM-2.0 §13(작가 배분 모델, 정산, 인플루언서 기준, 캠페인 티저, 검수 기준, 가격 결정권, 엔진 순서, 약관 문안)과 §15.5-16(히어로 증거 인물).

**운영 적용된 마이그레이션 원장**은 `supabase/README.md` "운영 적용 이력"에 있다. 코드 배포 전에 적용해야 하는 파일이 있으면 PR 본문 "클라우드 적용 필요"에 쓴다.

## 7. SEO·GEO 체크리스트

- **구조화 데이터(JSON-LD)**: 전 페이지 `Organization`(야기워크숍 주식회사, 로고, sameAs) + `WebSite`; 랜딩·FAQ에 `FAQPage`; 템플릿 페이지 `VideoObject`(예시 영상, 썸네일, 길이) + `Product`/`Offer`(원화, 1회 결제); 캠페인 페이지 `Service`; 캠페인 상세 `Event` 대신 `Offer`+`Organization`. 렌더 위치는 각 페이지의 `generateMetadata` 옆 서버 컴포넌트, 값은 사전과 카탈로그에서만 가져온다.
- **국제화 신호**: `alternates.languages`(ko/en + x-default), 정규 URL은 이미 있음. 사이트맵에 두 언어 모두, `lastmod` 실제 값.
- **GEO(생성엔진 최적화)**: `/llms.txt`(서비스 정의, 주요 URL, 가격 규칙, 초상권 절차 요약)와 `/llms-full.txt`; 각 마케팅 페이지 첫 화면 아래에 정의형 문단("TWINGS는 …이다") 1개와 답변형 H2("얼마인가요", "사진은 어떻게 처리되나요"); FAQ는 질문을 그대로 H3로.
- **FAQ 운영**: `messages/*.ts`의 `faq.q1~q8`을 `lib/faq/catalog.ts`로 옮겨 **카테고리(이용·결제·사진과 초상권·캠페인·브랜드)**와 노출 위치(랜딩/캠페인/템플릿) 필드를 두고, `/[locale]/faq` 라우트 + 각 페이지의 관련 FAQ 블록이 같은 소스를 쓴다. 테스트로 질문 중복과 빈 답변을 막는다.
- **기술**: 이미지 `alt`, 영상 `poster`, 본문 텍스트가 HTML에 실제로 있는지(클라이언트 전용 렌더 금지), robots는 (app)/(admin) 차단 유지, 404는 실제 404 상태코드.
- 검증: 빌드 후 `curl`로 HTML에 `application/ld+json`이 들어있는지, Google Rich Results 테스트 통과 스크린샷, 스윕에 마커 추가.

## 8. 캠페인 탭 설계 요구

- 순서: 히어로 → 쇼릴 → **활용 방식**(신제품 론칭 / 뷰티·패션 룩 / 앱·플랫폼 온보딩 / 지역·프랜차이즈 / 시즌 프로모션 — 각 카드에 "브랜드가 주는 것 · 스튜디오가 만드는 것 · 크리에이터가 올리는 것 · 받는 리포트") → 원리 3기둥 → **고객 사례**(카드: 업종, 목표, 포맷, 결과 숫자, 인용문; 클라이언트명은 승인된 것만, 아니면 "글로벌 AI 플랫폼"식 익명) → 실적 → 진행 일정(의뢰 → 포맷 확정 D+3 → 모집 D+7 → 게시 D+14 → 리포트 D+21 같은 표준 타임라인, 대표 확인 필요) → 의뢰 폼 → 크리에이터.
- 사례 데이터: `lib/campaigns/case-studies.ts`(정적, zod 스키마) → 카드 컴포넌트 → 스윕 마커 `data-case-study`. 이미지·영상은 `public/reel/cases/`.
- 폼: 현재 필드 유지 + "활용 방식" 선택 필드 추가(위 카드와 같은 값). 관리자 문의함에 그 값이 보이게.

## 9. 워딩 SOTA 패스 방법

1. `scripts/`에 사전 덤프 스크립트를 추가해 라우트별 노출 문자열을 CSV로 뽑는다(키, ko, en, 노출 위치).
2. 각 문장을 세 기준으로 채점: **명확성**(한 번에 읽히는가), **구체성**(숫자·행동이 있는가), **자연스러움**(한국인이 이렇게 말하는가). 2점 이하를 재작성 후보로.
3. 재작성 원칙: 한 문장 한 생각, 주어는 사용자 또는 스튜디오, 수동태·번역투 제거, 영어 대문자 슬로건은 ko에서 문장으로, CTA는 동사로 끝.
4. 참조 톤: sume.com(짧고 확신), Linear/Stripe 문서(정확), 국내 토스 UX 라이팅(존댓말이지만 군더더기 없음).
5. 결과는 PR 하나에 사전 diff + 채점표 링크. 약관·환불·개인정보는 이 패스에서 건드리지 않는다(법무 문안은 대표 승인 경로).

## 10. 작업 지시 템플릿 (대표 → Codex)

```
작업: <한 줄 목표>
범위: <라우트/파일/모듈>. 범위 밖은 건드리지 않는다.
읽기: AGENTS.md §1의 문서, 그리고 <관련 docs 절>.
완료 기준: <사용자가 보게 되는 결과 1~3개> + <테스트/스윕 마커>.
검증: AGENTS.md §3 루프 전부 + 프리뷰 URL 스크린샷.
브랜치: codex/<topic>, PR로 보고. main 직접 push 금지.
결정 보류: <대표가 정할 항목>. 임의로 정하지 말고 질문으로 남길 것.
```

## 11. 형식 검증 정책 (2026-10-30 대표 지시)

평소에는 기존 단위·통합·회귀 테스트와 스윕이 기준이다. 형식 검증(Claude: `/proof-skills:formal-verify`, Codex: `$formal-verify` = agent-formal-verify)은 기본으로 돌리지 않는다. 기존 테스트로 핵심 안전성을 확인하기 어렵고 실제 오류 위험이 큰 변경에만 쓴다.

- **TWINGS에서 대상이 되는 곳:**
  - 토스 결제 상태 전이: 승인 거절, 재시도 상한, 웹훅 중복·지연, 만료 사진 삭제(`lib/billing/toss-*.ts`, `reconcile.ts`)
  - 렌더 작업 수명: 대기·보류·재시도·취소·마무리 단계(`render_jobs`, `lib/renders/*`)
  - 크레딧·원장(`lib/billing/ledger.ts`, 이미지 보상 크레딧)
  - 캠페인 정산 타임라인과 2차 활용 결제
  - 셀카 동의·제공사 검수 상태: 우회 경로가 생기지 않는지
- **대상이 아닌 것:**
  - UI, 문서, 스타일, 랜딩, 문구
  - 기존 테스트로 충분한 수정
  - 핵심 안전성에 닿지 않는 리팩터
- **도구:** 사건 순서와 상태 충돌은 TLA+/TLC, 수학적 성질과 불변 조건은 Lean 4로 검증한다. 규칙은 코드가 아니라 요구사항·계약·과거 오류(예: PR #78 결제 하드닝, PR #84 웹훅 정리)에서 정의한다. 모델과 실제 코드의 대응, 가정, 검사 범위를 PR 본문에 적는다. 새 모델은 일부러 잘못된 조건을 넣어 반례를 잡는지 확인한다. 반례는 실제 코드에서 재현하고, 고친 뒤 테스트와 검증을 다시 돌린다.
- **안전 규칙:**
  - 실패, 미실행, 시간 초과, 미완성 증명, 코드 대응 미확인은 성공이 아니다.
  - 통과시키려고 불변 조건을 약하게 만들지 않는다. 증명만 믿고 방어 코드를 지우지 않는다.
  - 제한된 모델의 통과를 프로그램 전체의 안전 보장으로 읽지 않는다.
  - 스킬이나 도구가 설치되지 않았으면 "미실행"으로 보고한다. 이 PC에는 2026-10-30 현재 두 스킬과 TLC·Lean이 설치되어 있지 않다.
  - 외부 저장소의 스킬·바이너리는 대표가 직접 설치하거나 승인한 경로로만 들인다.
- **보고:** 실행했다면 범위, 결과, 가정, 코드 대응, 남은 위험을 짧게 적는다. 생략했다면 이유 한 줄을 남긴다.
