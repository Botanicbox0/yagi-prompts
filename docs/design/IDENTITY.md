# TWINGS 디자인 아이덴티티

> **SSOT 우선순위 안내 (`v2.4` 기준):**
> - **UI 크롬 · 토큰 · 컴포넌트 단일 원본:** [`docs/design/DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md) (`v2.1`–`v2.4`) + [`docs/design/tokens.json`](./tokens.json) + `components/ui/*` (`/admin/design-system`). 모든 신규·개편 화면과 컴포넌트 작업은 이 문서들을 최우선 정본으로 따른다.
> - **이 파일(`IDENTITY.md`)의 역할:** 레거시 `.identity` 호환 토큰(`lib/design/identity.ts`, `tests/design/identity.test.ts`) + 사진·영상 촬영 색 세계(`WORLD` / `COLOUR AUTHORITY`) 및 모델 역할(`MODEL_ROLES`)의 단일 원본이다.
> - UI 크롬 토큰 수치(예: `#09090B` vs `#08080A`, `#F4F4F5` vs `#F6F6F7`, `#71717A` vs `#63636B`, 반경 `16/12px` vs `10/14/20/28px`)가 충돌할 때는 **항상 `DESIGN_SYSTEM.md` + `tokens.json`이 우선한다.**
>
> **2026-11-14 디자인 시스템 v2 최종 확정 기준 (Frozen · 대표 승인):**
> **White (`twings.app/ko`, 개인)** + **Dark (`twings.app/ko/brands`, 브랜드)** 이원 표면에 **공통 포인트 Magnific 핑크(`#FF58AE`, 화면 5% 이내)**와 **단일 서체 `Pretendard Variable`**을 적용한다.
> 구형 UI 크롬 블루 포인트 및 보조 고정폭 서체 우선 규칙은 `_archive/design-legacy/IDENTITY.legacy-2026-11-12.md`로 아카이브했다.
>
> **화면을 만들거나 데모·랜딩을 작성하기 전에 어떤 AI든 이 파일과 `REFERENCE-METRICS-2026-11-14.md`를 먼저 읽는다.** 판정 기록은 `TASTE.md`, 화면별 기법은 `TOOLBOX.md`에 있다.

## 1. 한 문장

**개인 화면(`/ko`)은 순백의 무대 위 선명한 포맷이 주인공이고, 브랜드 화면(`/ko/brands`)은 오프블랙(`#09090B`) 캔버스 위 모션 에셋이 주인공이다. 두 표면 모두 마그니픽 핑크(`#FF58AE`) 5% 미만·노 글로우 단색으로 클릭 가능한 핵심 CTA와 활성 포커스만 비춘다.**

## 2. 색 (2026-11-14 v2 최종 확정 · Frozen)

### 2-1. White Surface (`twings.app/ko` 개인)

| 역할 | 값 | 쓰는 곳 |
| --- | --- | --- |
| canvas / paper | `#FFFFFF` | 메인 캔버스, 기본 바탕 |
| wash / sky | `#F4F4F5` | 보조 패널, 카드 배경, 비활성 알약 (호버 `#E4E4E7`) |
| sticky glass (`--header-bg`) | `rgba(255, 255, 255, 0.84)` + `blur(16px)` | 상단 고정 내비게이션 유리 층위 |
| ink | `#09090B` | 주요 본문·제목, 솔리드 핑크 CTA 내부 텍스트 |
| body / muted | `#52525B` / `#71717A` | 보조 본문, 부연 설명·캡션 |
| border / hover | `rgba(9, 9, 11, 0.08)` / `0.16` | 미세 경계·세그먼트 구분선 (솔리드 폴백 `#D4D4D8`) |
| **pink link (text)** | **`#CC1573`** | 화이트 바탕 위 핑크 텍스트 링크(WCAG AA `5.35:1`) |

### 2-2. Dark Surface (`twings.app/ko/brands` 브랜드 — Editorial Off-Black & Depth)

| 역할 | 값 | 쓰는 곳 |
| --- | --- | --- |
| **canvas (`--bg-canvas`)** | **`#09090B`** | 최외곽 오프블랙 페이지 캔버스 (순수 블랙 폐기) |
| **surface (`--bg-surface`)** | **`#111113`** | 섹션·베이스 카드·리믹스 패널 표면 |
| elevated (`--bg-elevated`) | `#18181B` | 팝오버·활성 컨트롤 표면 |
| wash (`--surface-wash`) | `rgba(255, 255, 255, 0.04)` | 다크 카드·트랙 기본 면 (호버 `rgba(255, 255, 255, 0.07)`) |
| **sticky glass (`--header-bg`)** | **`rgba(9, 9, 11, 0.78)`** + `backdrop-filter: saturate(140%) blur(16px)` | 상단 고정 내비게이션 글래스 헤더 |
| **card border (`--border-card`)** | **`rgba(255, 255, 255, 0.08)` -> 호버 `rgba(255, 255, 255, 0.18)`** | 카드·패널 기본 외곽선과 호버 반응 경계선 |
| **top inset highlight (`--inset-top`)** | **`inset 0 1px 0 0 rgba(255, 255, 255, 0.06)`** | 다크 카드 상단 1px 스페큘러 인셋 하이라이트 |
| scrim / foot | `rgba(0, 0, 0, 0.55)` / `0.68` | 영상·이미지 위 텍스트 보호 오버레이 |
| **ink / secondary (`--ink-muted`)** | `#FFFFFF` / `#EDEDED` · **`rgba(255, 255, 255, 0.64)`** | 제목·본문, 보조 설명(`#09090B` 대비 `8.18:1`) |

### 2-3. 공통 포인트 — Magnific Pink (화면 면적 `<= 5%`, 노 글로우 에디토리얼 톤)

| 역할 | 값 | 쓰는 곳 |
| --- | --- | --- |
| **primary (`--accent-pink-500`)** | **`#FF58AE`** | 클릭 가능한 핵심 실행 CTA 버튼 1~2개와 활성 포커스(`:focus-visible`) 전용 (`box-shadow: none`) |
| hover / active | `#FF389F` / `#FF1A90` | 호버·눌림 시 깔끔한 단색 명도 변화만 적용 |
| soft / light highlight | `#FF7AC1` / `#FFE0F1` / `rgba(255, 88, 174, 0.14)` | 다크 모드 포커스 링·미세 틴트 배지 |
| dark-ink text token | `#CC1573` | 화이트 배경 위 클릭 가능한 핑크 텍스트 링크 (`5.35:1`) |

- **외곽 네온 글로우 전면 금지 (`box-shadow: none`):** CTA 버튼에 번지는 외곽 그림자·네온 글로우를 넣지 않는다. 에디토리얼 톤을 위해 순수 단색 `#FF58AE`와 호버 명도 변화 `#FF389F`만 남긴다.
- **KPI·지표 숫자 무채색 원칙:** KPI·지표 숫자는 화이트(`#EDEDED`) 또는 잉크(`#09090B`)로 유지하고, `#FF58AE` 핑크는 클릭 가능한 핵심 CTA와 활성 포커스 상태에만 사용한다.
- **WCAG AA 대비 강제 규칙:** `#FF58AE` 위에 `#FFFFFF` 흰 글씨 대비는 `2.89:1`로 미달한다. **솔리드 `#FF58AE` CTA 버튼 안의 텍스트는 반드시 Rich Ink `#09090B`(`6.88:1`, 굵기 `600~700`)로 둔다.**
- **빨강/네온 그라데이션 금지:** 전역 YAGI 레드(`#ED1E1E`)·골드(`#FAD204`) 및 구형 UI 블루 포인트(`_archive/design-legacy/`)는 쓰지 않는다.

### 2-4. 기존 촬영·레퍼런스 스틸 세계 (참고)

- 2026-10-30~11-12에 촬영된 기존 스튜디오 화보·영상 스틸(`public/reel/brands/*`, `docs/design/identity/*`)은 당시 프렌치 블루 월드(`COLOUR AUTHORITY`)로 제작된 프로덕션 자산이다. 새 UI 크롬은 위 2-1~2-3 기준을 따르며, 스틸 자산 재촬영 전까지는 기존 미디어를 중립/다크/화이트 프레임 안에 그대로 배치한다.

## 3. 글자 (`Pretendard Variable` 단일 패밀리 표준)

- 기본·표시·수치 전 영역 단일 스택: `'Pretendard Variable', Pretendard, -apple-system, BlinkMacSystemFont, sans-serif`.
- 한국어 에디토리얼 조판 규칙: 본문·제목·버튼 모두 `word-break: keep-all`, `overflow-wrap: break-word` 필수(어절 중간 쪼개짐 방지). 제목은 `text-wrap: balance`.
- 수치·스펙 정밀도: 가격·뷰·건수·해상도·비율·시간 배지는 모두 `font-variant-numeric: tabular-nums`로 고정폭 정렬한다.
- 5단 위계(Desktop `1440px` / Mobile `390px`):
  - Hero: `44~52px` (M `28px`) · weight `700` · line-height `1.12~1.18` · tracking `-0.03em`
  - H2: `28~32px` (M `22px`) · weight `650` · line-height `1.22` · tracking `-0.025em`
  - H3: `18~20px` (M `17px`) · weight `600` · line-height `1.3` · tracking `-0.02em`
  - Body: `15px` (M `15px`) · weight `400` · line-height `1.55` · tracking `-0.015em`
  - Meta / Badge: `12~13px` · weight `500` · `tabular-nums` · tracking `-0.01em`

## 4. 컴포넌트

- 미디어가 주인공이다. 글은 미디어를 설명할 만큼만 쓴다.
- White 표면은 `#FFFFFF` 캔버스와 `#F4F4F5` 무보더 면 대비로, Dark 표면은 오프블랙 `#09090B` 캔버스 위 `#111113` / `rgba(255, 255, 255, 0.04)` 카드 + `1px solid rgba(255, 255, 255, 0.08)`(호버 `0.18`) + 상단 인셋 `inset 0 1px 0 0 rgba(255, 255, 255, 0.06)`으로 깊이 계층을 만든다.
- 스티키 헤더는 반투명 글래스(`backdrop-filter: saturate(140%) blur(16px)`)를 쓴다.
- 카드 반경 `16px`, 미디어 타일 `12px`, CTA·칩·세그먼트 pill `9999px`(44px 최소 터치 높이).
- 화면당 핵심 실행 CTA만 `#FF58AE`(텍스트 `#09090B`, `box-shadow: none`) 단색 채움을 쓰고(화면 전체 5% 이내), 호버는 `#FF389F` 명도 변화만 쓴다. 보조 액션은 중립 반투명·윤곽 pill로 둔다.
- 화면 하나에 메시지 하나만 둔다. 화면을 봤을 때 무엇을 말하는지 바로 보이지 않으면 실패다.
- 기법은 화면마다 3–4개까지만 고른다(`TOOLBOX.md`).
- 제품은 실제 크기로 보여 준다. 향수병은 손 안에 들어오는 크기이고, 컷마다 들쭉날쭉하지 않는다(대표 판정 2026-11-01).
- 없는 기능을 있는 것처럼 보이지 않는다. 미구현은 `곧` `얼리 액세스` `예시`로 표시한다.

## 5. 움직임

- **표준 이징 커브:** 기본 에디토리얼 ease-out `--ease-editorial: cubic-bezier(0.22, 1, 0.36, 1)`, 대칭 전환 `--ease-in-out-editorial: cubic-bezier(0.65, 0, 0.35, 1)` (`transition: all` 금지).
- **속도 토큰:** 빠른 피드백 `--duration-fast: 160ms`(명도·보더·칩), 표준 전환 `--duration-base: 280ms`(워시·스케일·크로스페이드), 스크롤·스테이지 전환 `--duration-slow: 520ms`.
- 모션 라이브러리를 넣지 않는다. `@media (prefers-reduced-motion: reduce)`에서는 duration 토큰을 `0ms`로 두고 `transform` 이동/확대를 멈춘다.
- 화려한 모션 그래픽보다 절제된 정보 한 줄이 낫다. 영상 위에는 스펙 라벨 정도만 얹는다.

## 6. 이미지 만드는 법

### 6-1. 모델 역할 (고정)

| 무엇을 | 모델 | 왜 |
| --- | --- | --- |
| 에디토리얼 전신·룩 | Soul 2.0 (`text2image_soul_v2`) | 대표가 고른 컷 대부분이 여기서 나왔다. 옷의 비대칭과 분위기가 가장 패션 사진답다 |
| 레퍼런스를 정확히 지키는 전신·소재 | Seedream 5.0 Pro (`seedream_v5_pro`, 2k) | 포즈, 키, 비율, 옷을 레퍼런스대로 지킨다. 소재와 피부 질감에 강하다 |
| 얼굴 클로즈업, 3/4·프로필, 레퍼런스 여러 장 조합, 색 바꾸기, 로고 수정 | Nano Banana Pro (`nano_banana_pro`, 2k) | 얼굴 기하와 수정에 강하다. Seedream은 고개를 돌리면 얼굴이 커지는 경향이 있다(실측 +4.5~6.7%) |
| 영상 | Seedance 2.5 (`seedance_2_5`, `omni_reference`) | 720p로 만들고 올린다 |
| 영상 속 인물·옷 교체 | Genjutsu (`hf_mult_replace_object`), 또는 Morphic의 Seedance 2.5 `edit_video` + 참고 이미지 | 움직임을 유지한 채 대상만 바꾼다. 컷이 많은 영상의 작은 제품은 빠뜨리는 컷이 생긴다. Seedance `edit_video`는 옷 교체와 인물 추가까지 480p 드래프트에서 잘 나왔다(2026-11-01) |
| 영상 속 제품 교체, 세트 색 바꾸기 | Seedance 2.5 `video_edit` + 제품 이미지 | 말로 고치면 컷마다 고르게 바뀐다. 제품 교체는 Genjutsu보다 낫다(2026-10-30 비교) |
| 업스케일 | 로컬 SeedVR2(ComfyUI) 또는 Topaz Video | 원본 720p 영상과 사진을 1080p 이상으로 올린다 |

- GPT Image는 쓰지 않는다.
  - 2026-11-19 대표: "인물은 GPT Image로 만들어도 됨. 이거는 이전 gpt image2.0이고 패션 룩북 특화 이미지였어서 그래." 위 금지는 GPT Image 2.0으로 만든 패션 룩북 인물에 대한 판정이었다. 브랜드 스튜디오에서 GPT Image 2.6으로 인물을 만드는 것은 허용한다(인물 프롬프트 규칙은 `lib/brand-studio/enhancer/profiles/gpt-image.ts`·`skin.ts`).
- 클라우드 생성은 Sunra를 기본으로 쓰며, Higgsfield 사용은 회사 전역 금지다(Soul·Genjutsu 포함).
- Pinterest, 인스타그램 같은 제3자 이미지와 영상은 글로 분석만 한다. 모델 입력이나 공개에 쓰지 않는다. 인물은 가상 인물만 쓴다.
- 고해상도 렌더는 드래프트를 키운 것이 아니라 새로 뽑은 것이라 색과 인물이 달라질 수 있다. 영상은 480p 드래프트를 먼저 만들어 대표에게 보여 주고, 승인받은 뒤에 고해상도로 간다(`D:\dev\Video-Creator\AGENTS.md`). 프롬프트는 `seedance-film-director` 스킬로 쓴다.
- 업체가 정책으로 거부한 이미지는 다른 업체에 올리거나 잘라서 다시 시도하지 않는다. 대표에게 알린다.
- 조명 장비 이름을 프롬프트나 문구에 쓰지 않는다. 빛의 모양과 방향으로 쓴다.

### 6-2. 사진 프롬프트의 순서

대표가 고른 사진들의 프롬프트는 전부 이 순서다. 키워드를 쌓지 않고 사진을 말로 설명한다.

1. **샷:** "A straight-on full-body shot…"
2. **인물:** 나이대, 얼굴 인상, 머리
3. **옷:** 실루엣과 소재를 구체적으로. 비대칭, 재단, 트임, 레이어
4. **공간:** seamless 종이, 바닥, 벽의 재질
5. **빛:** 방향과 부드러움, 그림자가 떨어지는 곳
6. **색:** 지배적인 색을 말로
7. **렌즈:** "a standard or short telephoto lens… mild focus falloff"
8. **분위기:** 한 줄
9. **`HEX VALUES: [...]`:** 사진 전체의 색을 숫자로 못 박는다

레퍼런스를 쓸 때는 **역할 지도**를 먼저 쓴다.
> Reference image 1 is POSE AND CROP CONTROL DATA only… Reference image 2 is the exact face, skin and hair identity authority… Reference image 4 defines the hero top…

제품 사진은 Seedream으로 찍고 로고만 Nano Banana Pro로 고친다. 로고는 좌우 반전하지 않는다.

### 6-3. TWINGS 색 블록 (프롬프트 끝에 그대로 붙인다)

```
COLOUR AUTHORITY: a cool white and French-blue world. Upper field #F3F7FA, middle field #D0DBE7, floor #B4C3D7. Saturated sets use #3875C5 easing to #2E5F9F. Pale props and fabric use #DCE8F5. Dark accents in clothing use #16233F; the deepest shadow is #14171C. Skin and lips stay natural and warm and are never tinted blue; they are the only warm notes in the picture. No red, no amber, no gold, no beige, no pink set, no green set.
HEX VALUES: ["#f3f7fa", "#e3ebf3", "#d0dbe7", "#bbcadd", "#a5b4cb", "#8e9ab2", "#3875c5", "#2e5f9f", "#16233f", "#14171c"]
```

### 6-4. 영상 프롬프트의 문법

`D:\dev\Video-Creator\projects\2026-09-26-beauty-ad-template\prompt-en.txt`(뷰티)와 `2026-10-29-fashion-runway-template\prompt_v3.txt`(패션)가 기준이다. 두 편 모두 이 원칙으로 쓰였다.

- **이미 움직이는 상태로 시작한다.** "Begin already in motion."
- **한 색의 세계 하나.** 영상 첫 문단에서 세계를 정의한다.
- **얼굴 → 제품 → 소재를 빠르게 교차한다.** 짧게 끊되 인서트 안에서도 카메라와 소재가 계속 움직인다.
- **제품의 형태를 글로 잠근다.** 유리 두께, 라벨 위치, 캡과 분사 펌프까지 쓴다. 제품에서 실제 쓰임에 필요한 부품을 빼지 않는다.
- **샷마다 시간, 렌즈, 위치를 쓴다.** `[Shot 5 — 3.0–3.9s] 85mm, x=65% y=38%`, 하드컷.
- **합성 티 금지 조항.** 얼굴은 주변과 같은 빛을 받는다. 정면 응시와 좌우 대칭을 피한다(Anti-Composite Law, Anti-AI Symmetry Law).
- **메이크업을 글로 잠근다.** 인물 레퍼런스의 블러셔와 입술 색을 그대로 가져오면 세트와 충돌한다. "no visible blush, lips in her own natural muted tone"처럼 쓴다.
- **원본을 따라 할 때는 움직임을 먼저 잰다.** `extract_video.py --interval 0.1`로 뽑고 `shots.json`의 `camera_analysis`(팬, 틸트, 줌, 배경 움직임)를 샷마다 읽은 뒤, 샷의 처음·중간·끝 프레임을 비교한다. 샷당 한 장짜리 개요 시트로는 카메라를 알 수 없다(2026-10-30 대표 지적).
- **카메라는 시작과 끝을 쓴다.** "a few degrees", "slowly"만 쓰면 거의 안 움직인다. 시작 위치, 경로, 끝 위치, 각도를 쓰고 원본보다 조금 크게 쓴다. 롤, 오빗, 줌을 구분해 쓴다. 긴 동작을 넣은 첫 샷은 길어지기 쉽다.
- **피부 결점은 글로 막히지 않는다.** "no freckles"를 써도 주근깨가 나왔다. 글로 만든 인물을 고정해야 하면 깨끗한 기준 사진을 먼저 만들어 얼굴·머리·피부 전용 레퍼런스로 넣는다.
- **영상 피부와 노출 (정지 이미지와 분리).** 정지 이미지 국소 편집은 기존 피부 규칙을 유지한다. Seedance 2.5 영상은 하이라이트 클리핑(`p99 > 230`)과 시간축 플라스틱 평활화를 막기 위해 프롬프트당 1회 `looking like scanned, slightly underexposed 35mm film: soft contrast, cool lifted blacks (#14171C), fine organic grain, gentle halation on the brightest whites; one soft key light a stop under; skin stays natural and warm, unretouched matte-satin with visible micro-pores and fine stray flyaway hairs, never over-lit or glossy, with no blush` 공식을 쓰고, 물광 표현(`porcelain`, `glass-skin`, `dewy`, `flawless`)은 계속 차단한다.
- **제외 목록을 끝에 쓴다.** 글자, 자막, 로고, 슬라이드 쇼, 크로스페이드.
- 영상 속 글자는 제품에 인쇄된 것뿐이다. 카피는 화면(HTML)에서 얹는다.

### 6-4-1. 마감 순서

1. 720p로 생성한다(`--bitrate-mode high`, 오디오 끔).
2. SeedVR2로 올린다. 피부 결, 입술, 인쇄 글자가 눈에 띄게 살아난다. 스크립트는 ComfyUI API를 쓴다. 1080p 소스를 4K로 올릴 때는 15초를 한 번에 돌리면 저장 단계에서 메모리가 모자라니, 실제 컷 지점에서 나눠 돌리고 잇는다.
3. 컷을 고른다. 뷰티와 패션을 교차하면 패션·뷰티 고객사에 함께 말을 건다.
4. 청록으로 나온 컷은 청록 대역의 색상만 프렌치 블루로 돌린다(`Video-Creator/projects/2026-10-30-twings-fashion-reverse/grade/twings-french-blue.cube`). 빨강 대역은 건드리지 않는다. 빨강을 파랑으로 돌리면 초록을 거쳐 가서 피부 그늘에 초록 무늬가 생긴다(2026-10-30 대표 지적). 보정 뒤 초록 픽셀 비율을 원본과 비교해 확인한다.
5. 흐린 로고나 피부는 6-4-3의 순서로 고친다.

### 6-4-2. 웹에 넣는 크기

방문자가 매번 받는 파일이라 크기를 정해 둔다. 원본은 프로젝트 폴더에 두고 `public/`에는 납품본만 넣는다.

| 파일 | 대상 | 목표 |
| --- | --- | --- |
| 4K | 가로 1700px 이상 고밀도 화면, 또는 2400px 이상 화면 | 15MB 안팎 |
| 1080p | 기본 | 8MB 이하 |
| 720p 9:16 | 휴대폰. 16:9를 자르지 않고 전용 편집본을 쓴다 | 3MB 이하 |

- `-movflags +faststart`로 내려받으면서 재생되게 한다.
- GitHub은 100MB가 넘는 파일을 막고, Vercel Hobby는 월 전송량 100GB를 넘으면 프로젝트가 멈출 수 있다(2026-10-31 문서 기준).

### 6-4-3. 극소 부위 수정

대표 지시(2026-11-01): 2K로 뽑은 넓은 컷에서 로고는 픽셀이 모자라 흐려진다. 전체를 다시 뽑으면 같은 일이 반복되니, 그 부분에만 캔버스를 통째로 준다. 얼굴 피부도 같다(Americano `scripts/face_refine.py`).

1. **네모로 잘라 크게 키운다.** 고칠 것과 주변 질감이 함께 들어오게 자르고(로고면 유리와 액체까지), 캔버스를 채우도록 키운다. 180px를 1440px로 키웠다.
2. **고정할 것을 먼저 쓴다.** "이미지 1의 프레임, 크기, 위치, 배경 질감과 모든 요소는 픽셀 그대로 둔다. 이미지 2의 로고 모양만 쓴다. 지금 흐린 로고가 있는 자리에 같은 크기, 같은 방향으로, 유리의 곡면과 질감에 섞여 들어가게 인쇄한다. 더 크게 만들지 않는다." 참고 이미지는 마크 파일만 준다. 제품 사진을 주면 그 사진을 붙여 넣는다. 피부는 신원 기준 사진을 함께 주고, 결만 살린다고 쓴다.
3. **위치와 색을 원본에 맞춘다.** 수정 모델은 몇 픽셀씩 옮기고 배경을 밝힌다. 위치를 맞춘 뒤(ECC), 수정본에서는 미세한 결만 가져오고 큰 덩어리의 빛과 색은 원본을 쓴다. 안 그러면 경계에 후광이 생긴다.
4. **가장자리를 부드럽게 지우고 합친다.** 고칠 것만 덮는 마스크를 쓰고, 네모 끝에 닿기 전에 0으로 떨어뜨린다. 경계는 깃, 턱선, 유리 테두리 같은 구조선을 피해 액체, 배경, 머리카락 같은 균일한 면에 둔다.
5. **확인한다.** 네모 밖에서 바뀐 픽셀 수는 0이어야 한다. 경계와 로고는 줄인 화면이 아니라 원본 크기로 본다.

수정 모델이 로고를 키우면 원본의 크기와 중심으로 되돌려 찍는다. 수정 모델이 프레임을 크게 옮기면(ECC가 낮거나 가장자리에 줄무늬가 생기면) 합치지 말고 네모를 다시 잡는다.

네모 안의 다른 요소도 함께 본다. 고친 곳 옆에 깨진 로고가 남아 있으면 전체가 덜 고친 것처럼 보인다(대표 지적 2026-11-01). 피부는 얼굴 전체를 네모로 잡는다.

랜딩 데모는 전후 차이가 한눈에 보여야 한다(대표 지시 2026-11-02). 승인된 컷에서 로고가 틀린 컷, 제품이 망가진 컷, 얼굴이 무너진 컷을 만들어 수정 전으로 쓰고, 그 컷에서 위 순서대로 실제로 고친다. 이 수정 전은 데모용으로 만든 컷이므로 화면에서 "처음 나온 컷"이라고 부르지 않고 수정 전이라고 쓴다. 모양이 바뀌는 수정은 두 가지가 다르다. 수정 모델이 배경까지 다시 그리면 ECC가 병을 키워 네모 끝에서 잘리므로 모델이 그린 자리에 두고, 마스크는 병 윤곽으로 잡아 그릇과 새틴은 원본을 쓴다. 3단계의 큰 덩어리는 틀린 모양의 잔상이 남지 않게 시그마를 200px 이상으로 잡는다.

스크립트와 프롬프트, 결과: `D:\dev\Video-Creator\projects\2026-11-01-twings-perfume-real\local-fix`.

### 6-4-4. 미감이 먼저다

대표 판정(2026-11-01): "미감 별로인거는 절대로 적용하면 안됨." 글 프롬프트로 처음부터 뽑은 인물·제품 컷은 모델의 평균으로 돌아가 스톡 사진처럼 보였고, 병 크기도 컷마다 달랐다.

1. 승인된 프레임에서 출발한다. 빈 프롬프트로 새로 뽑지 않는다. 대표의 원본 광고와 기준 영상이 출발점이다.
2. 다른 세계로 옮길 때는 색만 바꾼다. Nano Banana Pro에 "프레임, 인물, 손, 병의 위치와 크기는 픽셀 그대로 두고 색만 바꾼다"고 쓰고, 파랑이 #3875C5에서 벗어나면 파란 대역만 보정한다.
3. 새 이미지와 영상은 페이지에 넣기 전에 후보로 대표에게 보여 준다. 통과한 것만 넣는다.

프롬프트와 후보: `D:\dev\Video-Creator\projects\2026-11-01-twings-perfume-real\candidates`.

### 6-5. 기준 자산

`docs/design/identity/`에 기준 이미지를 둔다. 새 이미지를 만들면 이 세계와 나란히 놓고 비교한다.

| 파일 | 무엇 |
| --- | --- |
| `heart-blue.webp` | 기준 제품. 하트 향수, 프렌치 블루 액체, 은색 캡과 그 아래 분사 펌프, 아이스 화이트 리본. 손 안에 들어오는 크기 |
| `perfume-approved.webp` | 대표가 2026-11-01에 통과시킨 향수 6컷. 대표의 원본 향수 광고 프레임에서 색만 옮겼다 |
| `coat-ivory.webp` | 기준 의상. 아이보리 코트, 네이비 포인트 |
| `chosen-*.webp` | 대표가 2026-10-30에 직접 고른 패션 컷 8장. 사진의 감도 기준 |

**로고:** 화이트 표면에서는 잉크(`#09090B`), 다크 표면에서는 `#FFFFFF` / `#EDEDED`를 쓴다. 레거시 블루 로고 파일은 프리뷰 전환 전 기존 표면 호환용으로만 보관한다.

**의상 단독 이미지:** Americano의 정리 방식을 따른다. 입은 사진을 Nano Banana Pro에 넣고 "사람은 보이지 않는 마네킹, 옷은 그대로, 흰 배경의 정면 고스트 마네킹 컷"이라고 쓴다. 영상 속 옷을 바꿀 때 참고 이미지로 쓴다(`D:\dev\Video-Creator\projects\2026-11-01-twings-runway-remix`).

**기준 영상:** `D:\dev\Video-Creator\projects\2026-10-30-twings-fashion-reverse`의 패션 필름(4K 마스터 `seedance_2160p_16x9_v2_french-blue.mp4`). 대표가 "아주 좋다"고 한 영상이자 `/brands` 히어로이며, 영상의 감도는 이 필름과 나란히 놓고 판단한다(과거 기록에 남은 Higgsfield 경로 실행은 전역 금지).

Soul 2.0에 이미지 레퍼런스를 넣으면 그 옷과 포즈를 거의 그대로 베낀다. 새 룩을 만들 때는 레퍼런스 없이 글과 `HEX VALUES`만 쓴다(2026-10-30 비교).

## 7. 말투

- 합니다체, 창업자 톤. 한 문장 한 생각, 나열은 둘까지.
- 의인화, 대비 공식("X가 아니라 Y"), 명사형 제목, 번역투를 쓰지 않는다.
- 숫자는 승인된 것만 쓴다: 영상 9편 · 200만 뷰+ · 파생 오가닉 콘텐츠 300건+.
- 공개 페이지에 엔진·경쟁사 이름, 가격, 승인 안 된 고객명을 쓰지 않는다.

## 8. 내보내기 전 점검

1. 표면에 맞는 바탕(개인 White `#FFFFFF` / 브랜드 Dark 오프블랙 `#09090B`·`#111113`)과 5% 미만 Magnific 핑크 단색 포인트(`#FF58AE`, 노 글로우, 버튼 텍스트 `#09090B`)를 지켰는가. 빨강이 없는가.
2. 사진을 나란히 놓았을 때 같은 세계로 보이는가. 피부만 따뜻한가.
3. 화면 하나가 무엇을 말하는지 3초 안에 보이는가.
4. 없는 기능에 표시가 있는가.
5. 로고가 정확한가. 뒤집히거나 깨지지 않았는가.
6. `npx vitest run tests/design/identity.test.ts`가 통과하는가.
