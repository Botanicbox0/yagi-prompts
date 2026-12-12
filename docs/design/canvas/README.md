# Git-Tracked OpenPencil Canvas (`docs/design/canvas/`)

Figma 대신 오픈소스 **OpenPencil(`.fig` / `.op.json`)** 포맷으로 화면 레이아웃을 관리하는 디렉터리입니다.

## 원칙
- **110+개 전체 화면을 여기에 다 넣지 않는다.**
  - 전체 웹 화면 조감·핀 코멘트 지시는 `npm run atlas:fig -- --open` (`docs/design/atlas-share/twings-atlas.fig`)에서 보고, 코드 수정 뒤 `npm run atlas:sync -- --screen <id>`로 제자리 갱신한다.
  - 여기는 **"수정 필요"로 판정되어 레이아웃 자체를 직접 고칠 화면** 또는 **신규 기획 화면**만 선별해서 `.fig`(GUI 편집용) 및 `.op.json`(Git diff·Claude/Codex/Antigravity CLI 검수용)으로 저장한다.

## 빠른 명령
```powershell
# 1) 수정할 화면 하나를 OpenPencil 벡터 캔버스로 추출 후 바로 열기
npm run canvas -- pull consumer-template-detail --open

# 2) OpenPencil에서 레이어를 선택해 두고 AI가 현재 선택 읽기 / 구조·토큰·접근성 검사
npm run canvas -- selection
npm run canvas -- tree consumer-template-detail
npm run canvas -- lint consumer-template-detail

# 3) 현재 캔버스 목록 / 다시 열기
npm run canvas -- list
npm run canvas -- open consumer-template-detail
```
