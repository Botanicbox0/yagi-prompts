# AGENTS.md — TWINGS (twings.app) 에이전트 운영 규칙

> 제품명과 기본 작업 폴더는 **TWINGS / `D:\dev\twings`**다(`PLAYBOOK_*` 환경변수·DB 식별자는 호환성 유지).
> 프로젝트 규칙의 단일 원본은 이 파일이다. `CLAUDE.md`에는 `@AGENTS.md` 한 줄만 둔다.

## 0. 위치와 배포

| 항목 | 값 |
| --- | --- |
| 작업 경로 | `D:\dev\twings` (Windows). **`D:\dev\twiin`은 이전 제품이며 현재 TWINGS 저장소가 아니다.** |
| 분리 작업 | `D:\dev\.worktrees\twings\<작업명>`. 보관 작업은 그 아래 `archive/`. [작업 공간 안내](docs/WORKSPACE.md) 참조. |
| GitHub · 배포 | `Botanicbox0/yagi-prompts` (기본 `main`) · Vercel `yagi-prompts`(Pro, 서울 `icn1`). `main` push 즉시 twings.app 반영. |
| DB · 스토리지 | Supabase `nhokkikjkzjalxqsbzuk`. 로컬은 PGlite 스냅샷(`npm run db:local`)과 `.storage/`. |
| 비밀값 | Vercel 환경변수와 `.env.local`에만 존재. 채팅·코드·로그·커밋에 값 복사 금지, 서버 키에 `NEXT_PUBLIC_` 금지. |

## 1. 먼저 읽을 문서

0. `ARCHITECTURE.md` — 저장소 지도, `docs/INDEX.md` — 문서 색인, `docs/PLATFORM-2.0.md` — 설계·단계·대표 결정 대기(§13) 원본, `docs/BRAND-PRODUCT.md` — 브랜드 제품화, `docs/STATUS.md` — 영역별 진행 상태.
1. `docs/TEMPLATES-IA.md` — 제품 정보구조 및 **§12 대표 결정 사항**(포지션·로드맵·과금·자산 경로). 결정을 뒤집지 않는다.
2. `docs/CAMPAIGNS.md` — 캠페인 도메인(§1~§10), 브랜드 의뢰 폼(§11), 알림 메일(§12), 브랜드 랜딩(§13).
3. `README.md`("Where things are"), `docs/SETUP.md`, `docs/CONTENT-SLOTS.md`.
4. `lib/legal/documents.ts` — 약관·환불·개인정보. **서비스 절차를 설명하는 모든 문구는 이 문서와 일치해야 한다.**

## 2. 역할

- **Gemini Carbon (Antigravity — Director & Primary Developer)**: 제품·도메인 설계, 스펙, 기능 구현 주도, 디자인, 코드 리뷰, 성능·운영 검증, PR 병합·배포, 클라우드 마이그레이션 적용까지 총괄한다. 병합 전 §3 검증 루프를 통과시키고 커밋 해시와 실제 테스트 결과를 직접 확인한다.
- **Claude (Claude Code)**: 대표 요청 시 설계 검토, 코드 리뷰, 구현을 맡는다.
- **Gemma 4 (`yagi-crm-gemma4:31b-q8_0` — 워딩·문구 자연스러움 설계)**: 로컬 `http://127.0.0.1:11434`(gpu-arbiter 경유)에서 한국어·영어 사용자 노출 문구를 다듬는다(코드·설계·법적 판단 금지, 가격·환불·기간·권한 변경 금지).
  - **2패스 윤문**: ① 규칙 없이 맥락 전체로 초안 작성 → ② `docs/wording/ai-tell-quick-rules.md`(원본 수정 금지)를 system prompt로 같은 구조·수치·사실로 윤문. 윤문 후 과장 형용사·미완성 기능의 완성형 서술·사실 왜곡을 원문 대조로 직접 검수한다.
- **Codex (보조 Executor & 미디어·검증)**: 미디어/사운드 엔지니어링, 로컬 환경·테스트·스윕 검증 등 보조 역할을 맡는다.
- **대표(윤병삼)**가 최종 결정권자. §5의 "대표 결정 필요" 항목은 임의로 정하지 않고 질문으로 남긴다.

## 3. 브랜치·커밋·검증

- 기능 작업은 `gemini/<topic>`(`codex/<topic>`, `claude/<topic>`) 브랜치에서 한다. **Executor는 `main`에 직접 push하지 않는다.** PR을 열고 프리뷰 URL과 검증 결과를 PR 본문에 적는다. 병합은 대표 또는 Director.
- 커밋 메시지: `feat(scope): 한 줄 요약` + 본문에 무엇을 왜.
- **완료 선언 전 필수 검증 루프**(순서대로, 전부 통과):

```powershell
npm run lint:fast              # 1초 내 AST 가드레일(security:client + check:boundaries + check:guardrails)
npx tsc --noEmit
npx vitest run                 # 하나라도 빨간색이면 끝난 게 아니다
npm run build:local            # 프로덕션 빌드(로컬 모드)
npm run start:local            # 별도 터미널, 3000 포트(다른 포트면 빌드·실행 모두 NEXT_PUBLIC_APP_URL=http://localhost:<port>, 스윕은 SWEEP_BASE_URL)
npm run sweep:anon             # 익명 방문자 스윕 1,000+ 체크, "SWEEP PASSED" 필수
```

- 마이그레이션: `supabase/migrations/NNNN_core_*.sql`(스키마) + `NNNN_glue_*.sql`(RLS·권한). PGlite 스냅샷은 `npm run db:local`로 재생성. **클라우드 적용은 대표 또는 Director가 한다.**
- PR 생성·체크·병합은 `node scripts/gh-pr.mjs`(git 자격 증명 사용, 값 출력 없음). worktree에서는 먼저 `npm ci`.
- 보고 형식: `git rev-parse HEAD`, `git diff --stat`, 실행한 명령과 출력 요약, 건너뛴 검사, 남은 위험, 다음 행동.

## 4. 코드 규약

- Next.js 15.5 App Router, TypeScript strict, Tailwind v4(토큰은 `app/globals.css`). 서버 컴포넌트 기본, 클라이언트 섬 최소화.
- 라우트: `app/(marketing)/[locale]/…`은 정적 + 캐시 태그 + 1h TTL. `app/(app)/`, `app/(admin)/`은 `force-dynamic` + `private, no-store`. 새 무접두 (app) 경로는 `lib/i18n/config.ts`의 엣지 게이트에 등록한다.
- 문안은 전부 `messages/ko.ts`·`messages/en.ts` 사전에 둔다(`tests/i18n/dictionary.test.ts`가 누락·영어 복사 차단). 화면 검증 마커는 `data-*` 속성(`scripts/sweep-anon.ts` 연동).
- 관리자 동작은 `lib/admin/operations.ts` 레지스트리에 등록된 오퍼레이션으로만 한다(`/admin/do`).
- 테스트는 vitest(실패하는 테스트 → 구현 → 통과). 렌더 파이프라인(`lib/renders/*`)과 인물 자산(`lib/identity/*`, `lib/ark/*`)의 **얼굴 검증·제공사 검수를 우회하는 코드는 어떤 이유로도 쓰지 않는다.**
- **UI·디자인·코드 가드레일 체계 (우선순위 순):**
  1. **UI 토큰·컴포넌트 단일 원본 (`v2.1`–`v2.4`):** `docs/design/DESIGN_SYSTEM.md` + `docs/design/tokens.json` + `components/ui/*` (`/admin/design-system`). `twings.app`, `brand.twings.app`, `admin.twings.app`의 모든 신규·개편 UI는 이를 최우선으로 따른다.
  2. **사진·영상 색 세계(`WORLD`) 및 `.identity` 원본:** `docs/design/IDENTITY.md` (`lib/design/identity.ts`, `tests/design/identity.test.ts`) + `docs/design/TASTE.md` + `docs/design/TOOLBOX.md`. UI 크롬 토큰 충돌 시 `DESIGN_SYSTEM.md` 우선. 대표의 화면 피드백은 같은 PR에서 `TASTE.md`에 추가하며 TWINGS 화면은 전역 YAGI v1.2 레드를 쓰지 않는다.
  3. **전체 웹 화면 지도 · 결정 이유 · 경계·정적 가드:** 새 `page.tsx` 추가·의도 변경 시 `lib/design/screen-atlas.ts`와 `docs/design/SCREEN_ATLAS.md`를 갱신하고, `npm run check:boundaries`·`npm run check:guardrails`로 표면 경계·보안·금지 토큰을 강제한다.
  4. **코드 구조 리뷰 기준 (Toss Frontend Fundamentals):** `.agents/skills/frontend-fundamentals-review/SKILL.md` — 신규 UI/훅 작성 및 500줄 이상 파일 수정 PR 리뷰 시 온디맨드 적용.
  5. **고속 4시안 프론트 시제품 실험실 (`TWINGS LOOM`, `/loom`):** `docs/design/LOOM.md` — 프론트 화면 개편은 `npm run loom -- new <slug> --screen <id> --brief "..." --astra`로 4개 시안 비교·선택 후 선택안만 본체 승격 및 `npm run loom -- pick`으로 `TASTE.md`에 기록한다(`/loom`은 `VERCEL_ENV=production`에서 항상 404).
- **영상 · 9:16 릴스 · 자막 오버레이 · 사운드 정본 참조 (`D:\dev\Video-Creator`)**: `lib/renders/*`, `lib/template-director/*`, `lib/brand-studio/{compose,director,editor-v2,enhancer,film-sheet}/*`, `lib/brands/{briefs,sound,finish,production-pipeline}/*` 수정 시 `D:\dev\Video-Creator\AGENTS.md`, `D:\dev\Video-Creator\.agents\skills\seedance-film-director\SKILL.md`, `D:\dev\Video-Creator\.agents\skills\reels-craft\SKILL.md`, `D:\dev\Video-Creator\docs\TWINGS-SOTA-BRIDGE.md`를 온디맨드로 읽어 피부 광학, 세이프존(`x ∈ [130, 950]`, `y ≤ 1440`), 순수 `#000000` 레터박스, 2-Tier 라우드니스(`-9 LUFS` 뮤직 릴스 / `-14 LUFS` 내레이션) 규격을 일치시킨다. 스킬 파일을 이 저장소에 복제하지 않는다.

## 5. 문안·브랜드 규칙 (어기면 리뷰에서 반려)

- 한국어는 사람이 쓴 창업자 톤. 번역투·기계적 병렬·과장 형용사 금지. 숫자와 사실로 설득한다.
- 클라이언트 실명 금지. 허용 표현은 **"글로벌 AI 플랫폼"**. 허용 실적 숫자는 **영상 9편 · 200만 뷰+ · 파생 오가닉 콘텐츠 300건+**만 사용.
- 기본 결제 문안은 "템플릿 한 편당 1회" 유지. SNS 게시 보상의 **이미지 전용 크레딧**(현금 환급·충전·양도·영상 사용 불가)은 약관·조건 확정 전 실제 지급 비활성화(`docs/CREATOR-PLATFORM.md`).
- 얼굴 각도 자동 판정은 권고만(경고·미검출·실패 시에도 제출 가능, 본인 동의·본인 확인·제공사 검수는 유지). "AI 생성 표시" 배지 금지, "AI 영상은 완벽하지 않을 수 있다" 안내 유지.
- 한국어 페이지는 원화 고정가만, 카드에는 가격 미노출(템플릿 페이지·요금표에만). 초상권 설명은 약관 §5.3과 동일: 본인 얼굴만, 계정당 인물 자산 그룹 1개, 제공사 자동 검수, 필요 시 카메라 본인 인증, 신고 24시간 검토. 크리에이터 개인정보는 공개 문안·예시 데이터 금지.
- 포지션: **개인(`twings.app`)** = **"내 얼굴로 트렌드 포맷의 주인공이 되는 곳"**(범용 생성 도구 지양) · **브랜드(`brand.twings.app`, `/[locale]/brands`)** = **"올인원 마케팅 에셋 스튜디오"**(미구현 기능은 "얼리 액세스" 표기).
- **대표 결정 필요(임의 결정 금지)**: 가격·패키지 금액, 신규 템플릿 선정, 고객 사례 공개 브랜드명·수치, 결제 수단·PG 변경, 약관 문구 변경, 외부 발송(메일·SNS) 문안 확정.

## 6. 현재 상태와 대표 결정 대기

영역별 진행 상태는 `docs/STATUS.md`에 둔다. 이 파일에는 날짜가 붙는 상태(진행 단계, PR 번호, 테스트 개수, 계약 현황)를 쓰지 않는다. 설계·결정의 원본은 `docs/PLATFORM-2.0.md`, 브랜드 쪽은 `docs/BRAND-PRODUCT.md`, 운영 적용 마이그레이션 원장은 `supabase/README.md`다. 공개 판매(`RENDER_PIPELINE_PUBLIC`)·개인 구독 공개(`CREATOR_SUBSCRIPTION_PUBLIC`) 시점과 PLATFORM-2.0 §13·§15.5-16 항목은 대표 결정 대기다.

## 7. Frontier Inner Loop & Bold Execution

- **1초 정적 게이트 우선**: 편집 직후 `npm run lint:fast`로 표면 경계·보안·금지 토큰을 즉시 확인한다.
- **글 대신 코드로 고정**: 리뷰에서 반복되는 실수는 `AGENTS.md` 줄 수를 늘리지 않고 `scripts/check-*.ts` AST 규칙이나 vitest 회귀 테스트로 승격한다.
- **티켓 쪼개기 폐지**: 기능 하나를 `1a/1b/1c` 조각 워크트리로 나누지 말고, 단일 워크트리에서 **의도·Taste + 정량 목표(Baseline → Target) + §3 전체 검증**으로 수직 완주한다.
- **막힌 접근은 과감히 폐기**: 구조가 꼬인 대량 변경은 덧대지 않고 브랜치를 폐기한 뒤 검증 기준을 다듬어 다시 짠다.
- **워크트리 즉시 회수**: PR 병합 직후 `git worktree remove`와 `git branch -d`로 워크트리·`node_modules`·로컬 브랜치를 정리한다.
