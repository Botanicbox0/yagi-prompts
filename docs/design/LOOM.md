# TWINGS LOOM — Desktop App · Standalone HTML · OpenPencil Live Studio

> 오늘의집 LOOM 원칙("잘 만든 화면 말고 우리 화면, 정적 시안 말고 동작하는 코드 프로토타입")을 TWINGS 저장소 안에서 **터미널 없이 클릭만으로** 쓰도록 구성한 프론트 고속 검증 워크플로.
> 프로덕션(`VERCEL_ENV=production`)에서는 `/loom`과 `/api/loom` 모두 미들웨어와 서버 레이어에서 즉시 **404 차단**된다.

## 3가지 열람 · 작업 방식 (전부 100% 동기화)

### 1. 바탕화면 원클릭 앱 (`TWINGS LOOM.lnk`) — 터미널 없이 소프트웨어처럼 실행
- `npm run loom -- install-app`으로 바탕화면에 **`TWINGS LOOM`** 앱 아이콘을 설치한다.
- 더블클릭하면 검은 콘솔 창 없이 전용 포트(`3300`) 로컬 서버가 백그라운드로 자동 기동되고, 주소창 없는 독립 앱 창(`--app=http://127.0.0.1:3300/loom`)으로 즉시 열린다.
- 창 안에서 터미널 명령 없이 모두 클릭으로 끝난다:
  - **`+ 새 4시안 스케치`**: 146개 화면 검색 또는 OpenPencil 미해결 코멘트 원클릭 불러오기 → `A·B·C + D(GPT Astra 6.3 Ultra)` 생성
  - **`다시 뽑기`**: D안(GPT Astra 6.3) 1클릭 재생성
  - **`이 시안 확정 (TASTE 기록 + 복사)`**: `docs/design/TASTE.md`에 선택·기각 근거 자동 기록 + 채팅용 확정 지시 복사
  - **`OpenPencil에 띄우기`** / **`단독 HTML 열기`**

### 2. 서버 없이 더블클릭으로 열리는 단독 HTML (`docs/design/loom-share/twings-loom.html`)
- `npm run loom -- export --open` (또는 앱 상단 **`단독 HTML 열기`** 버튼)으로 생성.
- 서버가 꺼져 있어도 탐색기에서 더블클릭만으로 `0(현재)` + `A/B/C/D(Astra 6.3)` 2x Retina Desktop(1440px)·Mobile(390px)·상태별 화면을 오프라인 비교하고 확정 지시를 복사할 수 있으며, 팀원에게 파일 하나만 전달해 공유할 수 있다.

### 3. OpenPencil 실시간 보드 (`🧪 07 · LOOM 4시안 비교`, `docs/design/atlas-share/twings-atlas.fig`)
- `npm run loom -- fig --open` (또는 앱 상단 **`OpenPencil에 띄우기`** 버튼)으로 동기화.
- 기존 `twings-atlas.fig` 안에 잠금 해제된 **`🧪 07 · LOOM 4시안 비교`** 페이지를 생성·실시간 갱신한다(`0 · 현재` + `A/B/C/D` 5장 가로 나란히 1:1 Desktop+Mobile).
- OpenPencil에서 `C` 키로 남긴 대표 코멘트는 LOOM 앱의 **`+ 새 4시안 스케치`** 모달에서 원클릭으로 다시 불러온다.

## CLI 요약 (AI 에이전트 · 자동화용)
```powershell
npm run loom -- install-app                                             # 바탕화면 앱 아이콘 설치
npm run loom -- open                                                    # 독립 앱 창 실행
npm run loom -- new <slug> --screen <id> --brief "수정 의도" --astra     # 4시안 + Astra 6.3 생성
npm run loom -- export --open                                           # 오프라인 단독 HTML 생성·열기
npm run loom -- fig --open                                              # OpenPencil 🧪 07 보드 동기화·열기
npm run loom -- pick <slug> D --why "선택 이유와 나머지 3안 기각 근거"   # TASTE.md 자동 기록
```
