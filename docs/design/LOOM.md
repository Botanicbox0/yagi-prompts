# TWINGS LOOM — In-App 4-Variant Live Prototyping Lab

> 오늘의집 LOOM 원칙("잘 만든 화면 말고 우리 화면, 정적 시안 말고 동작하는 코드 프로토타입")을 TWINGS 저장소 안에 경량 내장한 프론트 고속 검증 워크플로.
> **별도 소프트웨어가 아니라** TWINGS Next.js 앱 내부의 로컬/프리뷰 전용 라우트(`/loom`)다. 프로덕션(`VERCEL_ENV=production`)에서는 미들웨어와 레이아웃 모두에서 즉시 **404 차단**된다.

## 역할 분담 (OpenPencil vs TWINGS LOOM)
- **OpenPencil (`docs/design/atlas-share/twings-atlas.fig`)**: 151개 전체 화면 지도 조망 + 고칠 화면에 핀 코멘트 찍는 **레이더**.
- **TWINGS LOOM (`http://localhost:3000/loom`)**: 지목된 화면의 프론트 4시안(**A·B·C + D GPT Astra 6.3**)을 본선 테스트·다국어·CI 없이 **2~3분 안에 실제 컴포넌트·토큰으로 비교·선택하는 작업대**.

## 3단계 워크플로

### 1) 새 4시안 스터디 생성 (2~3분, 본선 코드·테스트 미접촉)
```powershell
npm run loom -- new <study-slug> --screen <screenId> --brief "수정 의도" --astra
```
- `lib/design/screen-atlas.ts`의 화면 의도·설계 결정과 `docs/design/TASTE.md`의 최근 대표님 취향 기록을 자동으로 묶어 `components/loom/studies/<study-slug>/`를 스캐폴딩한다.
- 모든 시안은 `fixture.ts`(`STUDY_FIXTURE`)의 한국어 문구를 공유하므로, **D안(`gpt-6.3-astra`, `model_reasoning_effort="ultra"`)**이 레이아웃·감도·인터랙션을 파격적으로 재설계해도 어색한 한국어 번역투가 섞이지 않는다.

### 2) 브라우저에서 1분 비교 · 선택
```text
http://localhost:3000/loom/<study-slug>
```
- **보기 모드**: `4시안 한눈에 (G)` · `2시안 비교 (S, 현재 화면 vs D안 등)` · `단독 1:1 (0 현재 화면, 1~4 A~D)`
- **뷰포트**: `Desktop (1440px)` ↔ `Mobile (390px)` (`M` 키)
- **상태 전환**: `기본` · `선택/필터` · `빈 상태`를 4개 iframe에 동시 적용
- 하단 바에서 원하는 안과 믹스 메모를 적고 **`확정 지시 복사`**를 눌러 채팅에 붙여넣는다.

### 3) 확정된 1개만 본선 승격 & SSOT 환류
```powershell
npm run loom -- pick <study-slug> D --why "선택 이유와 나머지 3안을 버린 근거"
```
- 선택·기각 근거가 `docs/design/TASTE.md`에 자동 누적되고, 확정된 단 1개 시안만 본 라우트(`app/**`)로 승격해 Gemma 4 2패스 윤문 → `messages/{ko,en}.ts` → 테스트·스윕 → PR 병합 → OpenPencil `.fig` 동기화를 1회만 수행한다.
