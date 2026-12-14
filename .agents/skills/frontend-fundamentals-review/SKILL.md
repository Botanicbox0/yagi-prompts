---
name: frontend-fundamentals-review
description: React/TypeScript UI 컴포넌트나 훅을 새로 작성·수정하거나, 특히 500줄 이상 프론트엔드 파일을 포함한 PR을 리뷰할 때 사용한다. Toss Frontend Fundamentals 4대 원칙(가독성·예측 가능성·응집도·결합도)과 TWINGS 가드레일을 함께 점검한다.
---

# TWINGS Frontend Fundamentals Review

"좋은 프론트엔드 코드는 변경하기 쉬운 코드다." — 변경 범위(diff)와 명시적으로 지정된 화면·컴포넌트를 기준으로 구조 품질을 리뷰하고 개선한다.

## 1. 적용 범위와 가드레일 연동

- **Diff-only 원칙:** 작업과 무관한 기존 레거시 대형 파일(예: `brand-brief-studio.tsx` 등)을 통째로 리팩토링하지 않는다. 이번 PR에서 새로 작성하거나 수정한 파일(특히 500줄 이상 컴포넌트·훅)만 대상으로 한다.
- **함께 대조할 정본:**
  1. 시각 토큰·컴포넌트 계약: `docs/design/DESIGN_SYSTEM.md` (`v2.1`–`v2.4`) + `docs/design/tokens.json` + `components/ui/*`
  2. 화면 의도·필수 상태·결정 이유: `lib/design/screen-atlas.ts` (`requiredStates`, `designDecisions`)
  3. 표면 격리 가드: `npm run check:boundaries` (`consumer` ↔ `brand` ↔ `admin` 교차 UI import 금지)

---

## 2. Code Quality 4대 원칙 점검 기준

### 1) Readability (가독성 — Critical)
읽는 사람이 한 번에 추적해야 할 맥락(Context)을 줄이고 위에서 아래로 자연스럽게 읽히게 한다.
- **동시에 실행되지 않는 코드 분리:** 역할(예: `viewer`/`admin`, `anon`/`member`)이나 모드가 다른 분기는 한 컴포넌트 안에서 `if`/`useEffect` 분기로 섞지 말고 별도 컴포넌트로 나눈다.
- **복잡한 조건에 이름 붙이기:** `a && !b || c` 같은 인라인 조건식은 `const canLaunchMakeSheet = ...`처럼 의도를 드러내는 변수로 추출한다.
- **중첩 삼항 연산자 제거:** 2단 이상 중첩 삼항 연산자는 early return, `if`문, 또는 매핑 객체로 바꾼다.
- **과잉 추상화 금지:** 5줄 미만의 단순 UI/로직을 억지로 컴포넌트나 훅으로 쪼개 읽기 흐름을 끊지 않는다.

### 2) Predictability (예측 가능성 — High)
함수·훅·컴포넌트의 이름, 인자, 반환 타입만 보고 동작을 그대로 예측할 수 있어야 한다.
- **숨은 부수 효과 드러내기:** `get*`, `fetch*`, `compute*`, `build*` 함수 내부에 로깅, 상태 변경, 토스트, 네비게이션 같은 부수 효과를 숨기지 말고 호출부로 꺼낸다.
- **반환 타입 통일:** 같은 계열의 검증·조회·파싱 함수는 반환 형태를 통일한다(예: `boolean`과 `{ ok: false; reason: string }` 혼용 금지 → Discriminated Union `{ ok: true; data: T } | { ok: false; reason: string }`).
- **이름 일치:** 상태를 저장·갱신하는 함수는 `calculateAndSave*`처럼 부수 효과가 이름에 드러나게 짓는다.

### 3) Cohesion (응집도 — High)
함께 수정되어야 하는 코드는 물리적·논리적으로 가까운 곳에 둔다.
- **도메인별 코로케이션:** 한 기능 수정 시 `components/`·`hooks/`·`types/`·`lib/` 여러 폴더를 매번 같이 고치고 `../../..` 상대 경로가 길어진다면 같은 기능 디렉토리에 모은다(단, `check:boundaries` 표면 규칙 준수).
- **매직 넘버 제거:** 3곳 이상 반복되는 상수(페이지 크기, 임계치, 타임아웃)는 공유 상수로 추출한다. 색·반경·모션·서체 수치는 반드시 `tokens.json` / `--ds-*` 토큰을 쓴다.
- **예외:** 두 기능이 앞으로 다르게 진화할 가능성이 높거나 5줄 미만 단순 코드라면 성급한 통합보다 중복이 낫다.

### 4) Coupling (결합도 — Medium)
한 부분을 수정했을 때 무관한 화면·기능이 깨지는 변경 파급을 줄인다.
- **Props Drilling 제거 (조합 패턴):** 3개 이상 계층을 통과만 하는 props는 `children` 또는 슬롯 prop으로 역전(Composition)시킨다.
- **God Hook / God Component 분리:** 5개 이상 무관한 상태·핸들러를 한꺼번에 반환하는 커스텀 훅이나 500줄 이상 비대 컴포넌트는 단일 책임 단위로 분리한다.
- **Context 남용 금지:** 테마, 로케일, 인증 상태처럼 진정한 전역 관심사에만 Context를 쓰고, 로컬 조합 문제를 피하려고 Context를 만들지 않는다.

---

## 3. 리뷰 출력 형식

문제 없는 항목은 생략하고, 실제 코드 라인 근거만 간결히 보고한다.

```markdown
# Frontend Fundamentals Review: [branch or target]

## Summary
[1-2문장 핵심 요약]

## Critical (must fix)
- **[Principle]** `path/to/file.tsx:L42` - Issue: [구체적 문제] - Fix: [수정 방향]

## Warnings (should fix)
- **[Principle]** `path/to/file.tsx:L15` - Issue: [구체적 문제] - Fix: [수정 방향]

## Suggestions
- **[Principle]** `path/to/file.tsx:L8` - Issue: [개선 제안] - Fix: [수정 방향]
```
