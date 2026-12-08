# TWINGS Design System v2.1 — Cross-Conversation Handoff (2026-12-09)

> **목적:** 야간 디자인 시스템 정립·배포 작업 완료 후 `개인 TWINGS`와 `어드민 TWINGS` 개발 대화가 동일한 v2.1 정본 규칙 위에서 충돌 없이 작업을 이어갈 수 있도록 상태를 동기화한다.

## 1. 반영된 PR 및 정본 아티팩트

| 구분 | 브랜치 / PR / 커밋 | 핵심 내용 |
| --- | --- | --- |
| **Stage 1** | `gemini/design-system-v21` · **PR `#468`** (`43ab63e1902b318c5bbbcb71ef288f5a4524c367`) | W3C `docs/design/tokens.json` v2.1, `docs/design/DESIGN_SYSTEM.md`, `components/ui/*` 프리미티브 11종 + `GenerativeLoader`·`FaceAnchorSlot`·`MediaCompareSlider`, `/admin/design-system` QA 보드, `admin.twings.app/design-system` 307 리다이렉트, `AGENTS.md` §4·`docs/ADMIN.md` 정본 등록 |
| **Stage 2** | `gemini/design-system-v21-rollout` (`gemini/design-system-v21-rollout` PR) | **Consumer(`twings.app`)**: `app/globals.css` Expo-out + 120ms tactile `scale(0.985)` + 다크 포커스 `#FF58AE` + `.audience-button-primary` 모노크롬 추가, `PromptCardView`·`MakeLauncher`·`MakeSheet` 20px/28px 동심원 라운드 · **Brand(`brand.twings.app`)**: `app/(brand)/workspace.css` Obsidian 3단(`#08080a → #101013 → #17171c`) + `#efeff1` + 20px/14px/10px 라운드 · **Admin(`admin.twings.app`)**: `app/(admin)/workspace.css` `#f6f6f7` 캔버스 + `#63636b` (5.51:1 AA) + 구형 코발트 hover(`#0026cc`) 제거 + 모노크롬 `.admin-btn-primary`(`19.86:1 AAA`) 교정 |

## 2. 모든 에이전트·개발 대화 공통 필수 규칙 (`AGENTS.md` §4)

1. 앞으로 `twings.app`, `brand.twings.app`, `admin.twings.app`의 신규 UI·모달·드로어·미디어 카드·폼을 구현할 때는 반드시 [`docs/design/DESIGN_SYSTEM.md`](design/DESIGN_SYSTEM.md) · [`docs/design/tokens.json`](design/tokens.json) · [`components/ui/*`](../components/ui/index.ts)를 사용한다.
2. `#FF58AE`(Magnific Pink)는 매직 생성·결제 CTA(`Button variant="magic"` / `.audience-button`)·활성 얼굴 슬롯 링·포커스 링에만 독점 배치한다. 일반 확인·적용·저장 및 관리자 기본 버튼은 모노크롬 블랙(`#09090B`/`#EFEFF1`)으로 유지한다(화이트-온-핑크 2.89:1 금지).
3. UI 작업 시작 전 최신 `origin/main`을 `git fetch origin main` 후 새 워크트리를 분기해 기존 `D:\dev\twings` 더티 워킹 트리를 건드리지 않는다. 검수 보드는 `https://admin.twings.app/design-system`(`/admin/design-system`)에서 확인한다.

---

## 3. 개인 TWINGS (`7d8eb2cd`) 이어서 할 작업 목록

- **이미 완료·운영 반영됨:** PR `#462`(개인 TWINGS v2 통합), PR `#463`(자동 단가), PR `#466`(`57cd33e6`, 쓰기 시점 5% 원가 하한 & 누락 길이 차단), 과거 `0원` 템플릿 14행 DB 백필, PR `#467`(`aa047640`, 결제 시점 손익분기 가드).
- **이어서 확인할 대표 결정·검증 4건 (Claude §6 감사 후속):**
  1. **신규 유료 판매 전환 13편(특히 `runtime_seconds` 신규 부여 8편)**: 필요 시 대표 승인 후 실사 테스트 렌더·QA 진행.
  2. **예시 영상 vs 판매 길이 불일치 2편 정리**: `the-three-princes`(예시 20초 vs 판매 15초), `japanese-teen-star-in-the-1980s`(예시 12.7초 vs 판매 15초).
  3. **예시 화면비 vs DB/프롬프트 불일치 1편 정리**: `chinese-wuxia-heroine`(예시 16:9 가로 vs DB/프롬프트 9:16 세로).
  4. **타사 IP·상표 연상 제목 3편 판매 유지 결정**: `dobby-is-free`, `my-tiffany-s-moment`, `alice-in-wonderland`.
  5. **개인 TWINGS 후속 UI 고도화 시**: 최신 `origin/main` 기반으로 워크트리를 열고 `components/ui/*` (`FaceAnchorSlot`, `GenerativeLoader`, `Button variant="magic"` / `"primary"`, `MediaCompareSlider`)를 직접 가져다 쓴다.

---

## 4. 어드민 TWINGS (`d6ca5c61`) 이어서 할 작업 목록

- **이미 완료·운영 반영됨:** PR `#464`(`83703906`, 사내 AI 크리에이티브 계정 추가·수정), PR `#465`(`05bc65f2`, 전 상태 삭제 → 30일 휴지통 & 예약 영구 파기 + 마이그레이션 `0232`·`0233` 클라우드 적용).
- **이어서 진행·정리할 항목:**
  1. **병합 완료 워크트리 정리 확인**: `D:\dev\.worktrees\twings\company-maker-manage`와 `D:\dev\.worktrees\twings\admin-template-delete-30d`에 미커밋 변경이 없다면 안전하게 `git worktree remove` 정리.
  2. **어드민 UI 후속 작업 시 v2.1 규칙 준수**: 최신 `origin/main` 기준으로 작업하며, `.admin-btn-primary`는 모노크롬(`#09090B` + `#FFFFFF`)으로 통일되었으므로 핑크 버튼이나 코발트 블루(`#0026cc`)를 재도입하지 않는다.
  3. **디자인 검수 보드 운영 점검**: `https://admin.twings.app/design-system`에서 Light / Dark / Split 비교, Density `Admin Compact`, Media Lab 에셋 로딩을 실서비스 계정으로 1회 육안 점검한다.
