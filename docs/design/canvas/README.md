# Git-Tracked OpenPencil Canvas (`docs/design/canvas/`)

Figma 대신 오픈소스 **OpenPencil(`.fig` / `.op.json`)** 포맷으로 화면 레이아웃을 관리하는 디렉터리입니다.

## 원칙
- **110+개 전체 화면을 여기에 다 넣지 않는다.**
  - 전체 웹 화면 조감·의도 검수는 `npm run atlas:capture` + `/admin/screen-atlas` + `twings-screen-atlas.html`에서 100% 자동 동기화한다.
  - 여기는 **"수정 필요"로 판정된 화면** 또는 **아직 코드가 없는 신규 기획 화면**만 선별해서 `.fig`(GUI 편집용) 및 `.op.json`(Git diff·Claude/Codex/Antigravity CLI 검수용)으로 저장한다.

## 빠른 명령
```powershell
# 1) 수정할 화면 하나를 로컬 서버에서 OpenPencil 캔버스로 추출 (.fig + .op.json 동시 생성)
npm run canvas -- pull consumer-template-detail

# 2) Claude Code / Codex / Antigravity가 터미널에서 구조·토큰·접근성 검사
npm run canvas -- tree consumer-template-detail
npm run canvas -- lint consumer-template-detail

# 3) 현재 캔버스 목록 확인
npm run canvas -- list
```
