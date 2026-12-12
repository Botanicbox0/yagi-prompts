# TWINGS Web Screen Atlas & OpenPencil Cross-Agent Workflow

> **단일 원본 명세:** [`lib/design/screen-atlas.ts`](../../lib/design/screen-atlas.ts) · **전수 목록:** [`SCREEN_INVENTORY.md`](./SCREEN_INVENTORY.md)
> **라이브 검수 보드:** `admin.twings.app/screen-atlas` (`/admin/screen-atlas`)
> **팀 공유 오프라인 파일:** `docs/design/atlas-share/twings-screen-atlas.html` (`npm run atlas:export` 생성, Git 제외)

---

## 1. 아키텍처 개요 (2층 구조)

| 층 | 역할 | 단일 원본 | 특징 |
| --- | --- | --- | --- |
| **1층 · Screen Atlas (조감·검수)** | 142개 전체 웹 화면의 실제 캡처 + 기획 의도 + CTA + 운영 상태 + 코드 경로를 플로우 레인별로 한 판에 표시 | `lib/design/screen-atlas.ts` | 1:1 파일시스템 테스트(`tests/design/screen-atlas.test.ts`)로 새 페이지 추가/삭제 누락 원천 차단 |
| **2층 · OpenPencil Canvas (리디자인·신규)** | 수정이 필요한 화면만 `.fig` / `.op.json`으로 뽑아 GUI 편집 및 Git diff·AI CLI 검수 | `docs/design/canvas/` | Figma 계정·Penpot Docker 서버 불필요, `.fig` 원파일 호환 |
| **경계 가드 · Surface Boundary Check** | `consumer` ↔ `brand` ↔ `admin` 표면 간 잘못된 UI import를 빌드 전 차단 | `scripts/check-surface-boundaries.ts` | `npm run check:boundaries` + Vitest 자동 검증 |

---

## 2. 대표님 & 팀원 검수 · 공유 워크플로우

### A. 로컬/어드민에서 직접 보며 검수하기
1. 최신 캡처 찍기 (어드민 포함 전체 표면):
   ```powershell
   npm run db:local
   npm run atlas:capture
   npm run atlas:export
   ```
2. `npm run dev:admin` 실행 후 `http://localhost:3000/admin/screen-atlas` 접속 (운영 환경은 `https://admin.twings.app/screen-atlas`).
3. 플로우 레인 단위로 화면을 줌인/줌아웃(60% · 80% · 100%)하며 **기획 의도 / 핵심 행동 / 실제 스크린샷** 대조.
4. 각 카드에서 **의도 일치 / 수정 필요 / 통합·폐기** 판정과 메모 작성.

### B. 서버 없는 팀원·디자이너·기획자에게 공유하기
1. `npm run atlas:export` 실행 후 생성된 단일 파일 전달:
   ```text
   docs/design/atlas-share/twings-screen-atlas.html
   ```
2. 받는 사람은 **Node, DB, 어드민 로그인 없이 브라우저에서 더블클릭**만으로 142개 화면 + 임베드된 WebP 스크린샷을 모두 볼 수 있다.
3. 팀원이 화면별로 판정/메모를 남긴 뒤 **리뷰 JSON 저장** 버튼을 눌러 파일을 돌려주면, 대표님 화면에서 **리뷰 JSON 불러오기**로 병합한다.

---

## 3. Claude Code · OpenAI Codex · Antigravity 공용 작업 연결

### Windows PowerShell / WSL Ubuntu 공통 흐름
1. 보드(또는 공유 HTML) 상단의 **AI 작업 지시서 복사 (Claude · Codex)** 버튼 클릭 → `수정 필요` / `통합·폐기` 화면의 `page.tsx` 경로, 연결 도메인 `lib/*`, 메모, `npm run canvas -- pull <id>` 명령이 마크다운으로 복사된다.
2. Claude Code, Codex, Antigravity 어느 에이전트에든 그대로 붙여넣고 작업 지시.
3. 레이아웃을 크게 손봐야 하면 OpenPencil로 해당 화면만 뽑아 확인:
   ```powershell
   npm run canvas -- pull <screen-id>
   npm run canvas -- tree <screen-id>
   npm run canvas -- lint <screen-id>
   ```
   *(전역 MCP 설치 없이 CLI로 실행되므로 `AGENTS.md` 전역 MCP 금지 규칙과 충돌하지 않는다.)*
4. 수정 후 필수 검증:
   ```powershell
   npm run check:boundaries
   npx tsc --noEmit
   npx vitest run
   ```

---

## 4. 신규 개발자 온보딩 가이드 (15분 코스)

1. `ARCHITECTURE.md`를 읽고 3개 표면(`consumer`, `brand`, `admin`) 구조를 파악한다.
2. `docs/design/SCREEN_INVENTORY.md` 또는 `/admin/screen-atlas`를 열어 현재 `LIVE` / `FLAG OFF` / `LEGACY` 화면 142개와 각 화면의 `app/**/page.tsx` ↔ `lib/*` 매핑을 확인한다.
3. 새 `page.tsx`를 추가하면 `lib/design/screen-atlas.ts`에 메타데이터(기획 의도·핵심 행동·도메인·플로우)를 반드시 등록해야 `tests/design/screen-atlas.test.ts`가 통과한다.
4. 표면 간 잘못된 UI import를 넣으면 `npm run check:boundaries` (`tests/design/surface-boundaries.test.ts`)가 즉시 차단한다.
