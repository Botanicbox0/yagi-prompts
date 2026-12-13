# TWINGS Web Screen Atlas & OpenPencil Cross-Agent Workflow

> **단일 원본 명세:** [`lib/design/screen-atlas.ts`](../../lib/design/screen-atlas.ts) · **전수 목록:** [`SCREEN_INVENTORY.md`](./SCREEN_INVENTORY.md)
> **로컬 마스터 캔버스 (OpenPencil Desktop):** `docs/design/atlas-share/twings-atlas.fig` (`npm run atlas:fig` 생성, Git 제외)
> **라이브 검수 보드:** `admin.twings.app/screen-atlas` (`/admin/screen-atlas`)
> **팀 공유 오프라인 파일:** `docs/design/atlas-share/twings-screen-atlas.html` (`npm run atlas:export` 생성, Git 제외)

---

## 1. 아키텍처 개요 (2층 구조)

| 층 | 역할 | 단일 원본 | 특징 |
| --- | --- | --- | --- |
| **1층 · OpenPencil 마스터 조감도 (`twings-atlas.fig`) & HTML 보드** | 142개 전체 웹 화면(4개 표면 페이지 · 18개 플로우 레인 · 실제 캡처 240장)을 한 캔버스에 띄워 줌인/아웃 및 핀 코멘트 지시 | `lib/design/screen-atlas.ts` | 코드 변경 후 `npm run atlas:sync` 실행 시 기존 코멘트 핀(`C`)과 메모를 유지한 채 스크린샷만 제자리(`in-place`) 갱신 |
| **2층 · 선별 벡터 캔버스 (`docs/design/canvas/`)** | 박스·배치를 마우스로 직접 옮겨 고쳐야 할 화면만 살아있는 벡터 레이어(`.fig` / `.op.json`)로 추출 | `docs/design/canvas/` | `npm run canvas -- pull <id> --open`으로 열고 OpenPencil 선택 상태(`selection`)를 AI가 직접 읽어 반영 |
| **경계 가드 · Surface Boundary Check** | `consumer` ↔ `brand` ↔ `admin` 표면 간 잘못된 UI import를 빌드 전 차단 | `scripts/check-surface-boundaries.ts` | `npm run check:boundaries` + Vitest 자동 검증 |

---

## 2. 1인 고속 수정 · OpenPencil Desktop + AI 에이전트 루프

### A. 전체 화면 보기 & 핀 코멘트로 수정 지시하기
1. OpenPencil Desktop으로 마스터 보드 생성·열기:
   ```powershell
   npm run atlas:fig -- --open
   ```
2. `01 · 개인 공개` / `02 · 개인 앱` / `03 · 브랜드 스튜디오` / `04 · 어드민` 탭에서 화면을 줌인/아웃하며 살피고, 고칠 위치에 **코멘트 핀(`C`)**을 찍는다.
3. Claude Code · Codex · Antigravity 중 아무 에이전트에게 **"OpenPencil 코멘트 읽고 반영해"** 라고 지시한다.
   - 에이전트 조회 명령(전체 또는 개발 대화창별 표면 필터):
     ```powershell
     npm run atlas:comments                        # 전체 코멘트
     npm run atlas:comments -- --surface consumer  # 개인 TWINGS 개발 대화창 전용
     npm run atlas:comments -- --surface brand     # 브랜드 TWINGS 개발 대화창 전용
     npm run atlas:comments -- --surface admin     # 어드민 TWINGS 개발 대화창 전용
     ```
   - 코멘트 해결 기록: `npm run atlas:comments -- --resolve <comment-id> --reply "반영 완료"`
4. 코드 수정이 끝나면 한 줄로 전체(또는 특정 화면) 캔버스 이미지를 제자리 갱신한다:
   ```powershell
   npm run atlas:sync -- --screen consumer-home   # 1개 화면 빠르게 갱신 (코멘트 핀·메모 보존)
   npm run atlas:sync                            # 전체 142개 화면 일괄 재캡처 + .fig/.html 동기화
   ```

### B. 브라우저·어드민 / 팀원 공유용 (보조)
1. **서버 없이 HTML 파일만 전달**: `docs/design/atlas-share/twings-screen-atlas.html` (브라우저 더블클릭)
2. **어드민 페이지 보기**: `npm run dev:admin` → `http://localhost:3000/admin/screen-atlas`
3. **추후 팀원 온보딩**: 팀원 PC에 OpenPencil 설치 후 `twings-atlas.fig` 전달 또는 OpenPencil 내장 P2P 실시간 공유 사용.

---

## 3. Claude Code · OpenAI Codex · Antigravity 공용 작업 연결

### Windows PowerShell / WSL Ubuntu 공통 흐름
1. OpenPencil 마스터 캔버스에 코멘트 핀을 남긴 뒤 에이전트에게 `npm run atlas:comments` 실행을 요청한다.
2. HTML/어드민 보드에서 검수할 때는 상단 **AI 작업 지시서 복사 (Claude · Codex)** 버튼을 사용한다.
3. 레이아웃을 마우스로 직접 뜯어고칠 때는 해당 화면만 벡터로 뽑아 OpenPencil에 띄운다:
   ```powershell
   npm run canvas -- pull <screen-id> --open
   npm run canvas -- selection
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
