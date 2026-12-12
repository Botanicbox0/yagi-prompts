# 관리자 (admin.twings.app) — 단일 원본

> 2026-11-03 대표 지시 "ADMIN 지금 너무 개판"에 대한 설계. 근거는 [감사](reviews/ADMIN-AUDIT-2026-11-03.md)다.
> 관리자 화면·메뉴·오퍼레이션 이름을 바꾸는 PR은 이 문서를 같은 PR에서 고친다. PLATFORM-2.0 §10은 요구, 이 문서는 그 요구를 화면으로 옮긴 결과다.

## 0. 한 줄

**관리자는 운영자가 아침에 열어 "지금 누가 나를 기다리나"를 보고, 그 건을 한 번에 처리하는 도구다.** 홈은 대기열이고, 모든 숫자는 그 숫자를 만든 목록으로 간다.

## 1. 쓰는 사람과 하루

- 쓰는 사람: 대표와 스튜디오 직원 2–3명(회사 도메인 자동 관리자, `docs/reviews/STAFF-ADMIN-RELEASE-20260924.md`).
- 하루: ① 홈에서 결제·렌더 문제부터 본다 ② 브랜드·크리에이터가 기다리는 답장과 검수를 처리한다 ③ 템플릿을 올리거나 고친다 ④ 가끔 설정을 바꾼다.
- 그래서 화면 순서도 ① 돈과 결과물 ② 사람이 기다리는 일 ③ 만들기 ④ 설정이다.

## 2. 정보 구조

### 2.1 메뉴

기본 레일은 지금 매일 쓰는 **3개 그룹 · 10~11개 핵심 탭**만 바로 노출하고, 미개방·드문 유지보수 탭 9개는 같은 레일 하단 `준비·보관 기능` 접힘 서랍(`<details>`)에 1클릭으로 유지한다.

| 위치 | 그룹 | 항목 | 경로 | 상태 |
| --- | --- | --- | --- | --- |
| 기본 | 운영 | 대기열(홈) | `/admin` | 운영 |
| | | 문의함 | `/admin/inquiries` | 운영(브랜드 의뢰·결과 피드백·톡 알림) |
| | | 결제 내역 | `/admin/payments` | 운영(전체 결제 원장·매출·재조회) |
| | | 렌더 보드 | `/admin/renders` | 운영 |
| | 서비스 관리 | 템플릿 | `/admin/prompts` | 운영 |
| | | 사용자 | `/admin/users` | 운영 |
| | | 랜딩 이미지 | `/admin/landing-media` | 운영 |
| | | 디자인 시스템 | `/admin/design-system` | 운영(v2.1 토큰·컴포넌트·미디어 검수 보드) |
| | | 화면 지도 | `/admin/screen-atlas` | 운영(전 웹 화면 흐름·기획 의도·실제 캡처·OpenPencil 브리지) |
| | 브랜드 | 브랜드 작업공간 | `/admin/brand-workspace` | 운영 |
| | | 프로젝트 룸 | `/admin/brand-rooms` | `BRAND_ROOMS=on` 시 노출 |
| | | 스튜디오 운영 | `/admin/brand-studio` | 운영 |
| | | B2B 과금·정산 | `/admin/brand-billing` | 운영 |
| 접힘 서랍 | 캠페인·크리에이티브 | 캠페인 · AI 크리에이티브 · 콘테스트 · 견적·입금 · 정산 내보내기 | `/admin/campaigns` 등 | 0건/미개방(유지) |
| | 시스템·안전 | 브랜드 홈 소식 · 계정 삭제 · 위험 신호 · 구독 준비 | `/admin/brand-news` 등 | 관리/점검(유지) |

- 메뉴 항목에는 설명을 붙이지 않는다. 설명은 각 화면의 머리말 한 줄에 둔다(감사 §3.1: 설명 때문에 메뉴가 900px를 넘었다).
- **옛 플레이북 관리자 화면**(`/admin/playbooks`, `/admin/p/[id]`, `/admin/p/[id]/preview`, `/admin/policy`)은 대표 결정(2026-11-04, §10-1)으로 완전 삭제했다.
- 화면 이름은 그 화면이 하는 일로 짓는다. "브랜드 의뢰"는 문의함 안의 브랜드 의뢰만 가리키고, 브랜드 작업공간은 "브랜드 작업공간"이다.

### 2.2 홈 = 대기열 + 최근 7일 현황

대기열 하나는 `lib/admin/queues.ts`의 항목 하나다: 키, 그룹, 개수를 세는 함수, 그 개수의 목록 주소. 홈은 이 레지스트리만 읽는다.

- 상단에 **최근 7일 운영 현황(`MetricStrip`)** — 7일 매출·누적 매출, 7일 렌더(완료/실패), 미처리 문의(결과·브랜드·톡), 가입 사용자(7일 신규·결제 고객)를 보여 준다.
- "모든 대기열"은 활성 그룹(`customers`, `brands`)을 바로 펼치고, 캠페인·크리에이티브·안전 그룹(`campaigns`, `creatives`, `safety`)은 1개라도 대기 건이 있거나 확인 불가일 때만 자동으로 열린다(`data-admin-dormant-queues`).
- "지금 처리할 일(`data-admin-next-actions`)"은 20개 대기열 전체에서 0보다 큰 항목을 빠짐없이 우선순위로 보여 준다.

| 순서 | 키 | 무엇 | 목록 |
| --- | --- | --- | --- |
| 1 | `paymentsManual` | 결제 확인 필요(토스 환불·이행 재시도 상한 도달) | `/admin/payments` (b) |
| 2 | `renderFailures` | 최근 7일 렌더 실패 | `/admin/renders?status=failed` (b) |
| 3 | `risk` | 대화 위험 신호 | `/admin/risk` |
| 4 | `feedback` | 결과물 문의 | `/admin/inquiries?kind=feedback&status=new` |
| 5 | `studio` | 브랜드가 답장을 기다리는 대화 | `/admin/brand-workspace#studio-inbox` |
| 6 | `inquiries` | 새 브랜드 의뢰 | `/admin/inquiries?kind=brand&status=new` |
| 7 | `posts` | 캠페인 게시물 검수 | `/admin/campaigns` |
| 8 | `payouts` | 캠페인 지급 대기(홀드 끝남) | `/admin/campaigns#payout-queue` |
| 9 | `applicants` | 캠페인 지원자 선정 | `/admin/campaigns` |
| 10 | `socialAccounts` | SNS 팔로워 확인 | `/admin/community#social` |
| 11 | `creatorApplications` | AI 크리에이티브 지원서 | `/admin/community#applications` |
| 12 | `formats` | 크리에이티브 포맷 검수 | `/admin/community#formats` |
| 13 | `templates` | 검수 대기 템플릿 | `/admin/prompts?tab=pending` |

- 0건이 아닌 대기열만 위의 "처리할 일"에 순서대로 나온다. 첫 줄의 버튼만 블루로 채운다.
- 아래 "모든 대기열"은 그룹별 카드로 전부 보여 준다. 0건은 흐리게, **셀 수 없을 때는 0이 아니라 "확인 불가"**로 쓴다(테이블이 아직 없거나 쿼리가 실패한 경우).
- 숫자만 보여 주고 승인·지급은 하지 않는다. 처리는 목록에서 한다.
- PLATFORM-2.0 §10의 "브랜드 캠페인 승인 N"은 승인할 대상(브랜드 캠페인 마법사)이 생기면 이 표에 한 줄로 더한다. "정산 대기 N"의 크리에이티브 쪽은 §7.4가 정해지면 더한다.

## 3. 공통 패턴 — 네 개만

화면은 아래 네 개로 조립한다. 새 화면에서 다섯 번째 패턴이 필요하면 이 절부터 고친다.

| 패턴 | 컴포넌트 | 쓰는 곳 |
| --- | --- | --- |
| 목록 | `AdminList`: 머리(제목·개수 칩·주요 행동) → 필터 pill 한 줄 + 검색(GET) → 표 → 이전/다음 | 렌더 보드, 결제 확인, 사용자, 이후 캠페인·템플릿 |
| 상세 | `AdminDetail`: 머리(제목·상태 pill) → 행동 바(그 상태에서 할 수 있는 일만) → 사실 표 → 타임라인 | 렌더 상세, 이후 캠페인·2차 활용 |
| 대기열 카드 | `QueueCard`: 그룹 제목·합계 → 대기열 줄(이름·개수·열기) | 홈, 이후 각 그룹 화면 머리 |
| 확인 | `ConfirmCheck`: 폼 안의 필수 체크박스. 되돌릴 수 없거나 밖으로 나가는 동작에만 | 지급, 공지 메일, 공개 등 기존 |
| 섹션 이동 | `SectionJumpBar` (`data-admin-jump-bar`): 긴 관리 화면 상단 고정 앵커 탭 + 개수 칩 | 브랜드 조직 상세, 브랜드 캠페인 상세, 캠페인 운영 상세 |
| 요약 지표 | `MetricStrip` (`data-admin-metric-strip`): 화면 상단 핵심 숫자 3~6칸(`tabular-nums`) | 렌더 보드, 브랜드 조직 상세 등 |

- 관리자는 자바스크립트 없이 동작한다(`components/admin/chrome.tsx` 머리말). 필터·정렬·페이지는 링크와 GET 폼이고, 확인 대화상자는 체크박스다.
- 목록의 숫자·금액·날짜·ID 열은 `tabular-nums`. ID는 앞 8자만 보이고 전체 값은 `title`에 둔다.
- 상태 pill은 다섯 가지 톤만 쓴다: **할 일**(블루 옅은 바탕 + 글자용 블루), **진행 중**(테두리만), **완료**(흐린 잉크), **실패**(잉크 채움 + 흰 글자), **보류**(옅은 회색). 빨강·초록·노랑을 쓰지 않는다.
- 되돌릴 수 없는 버튼은 잉크 테두리 버튼 + `ConfirmCheck`다. 빨간 버튼은 없다.

## 4. 시각 규칙 (Operate 모드)

- 원칙: `docs/design/IDENTITY.md`, `TASTE.md`, `TOOLBOX.md` §1-2(워크스페이스 관리 화면). 관리자는 밀도가 우선이라 미디어 프레이밍보다 표와 숫자를 다듬는다.
- **고른 기법 네 개**
  1. **Concentric Radius + 큰 라운드 바깥 프레임:** 캔버스(`#F6F7F9`) 위에 흰 작업 면 하나(반경 20px). 안의 카드는 14px, 버튼·칩은 pill. 사이드바는 캔버스 위에 그대로 둔다(Playbook 기준 구성).
  2. **Architectural Hairlines:** 표와 카드 구분은 1px 선(`#E4E6EA`). 무거운 박스와 그림자 대신 선으로 나눈다.
  3. **Double-Ring Specular Border:** 작업 면과 대기열 카드에만 바깥 6% 선 + 안쪽 위 흰 하이라이트.
  4. **Tabular Numerals:** 개수·금액·시간·ID 전부. 숫자가 바뀌어도 줄이 흔들리지 않는다.
  - 쓰지 않는 것: 유리(오버레이가 없다), 커서 스포트라이트, 그레인, 스프링 리빌. 움직임은 hover 색 전환뿐이고 `prefers-reduced-motion`이면 끈다.
- **색:** 잉크(`#0E1013`)·본문(`#41444D`)·보조(`#676B75`)·선과 블루 하나. 블루는 `--color-blue`(=`COLOUR.accent`)에서만 섞는다: 글자 85% + 검정, hover 82%, 옅은 바탕 9% + 흰색. 관리자 CSS에 블루 hex를 새로 쓰지 않는다.
- **빨강 금지:** 관리자에서 열리는 브랜드 작업공간 화면도 포함한다. `app/(brand)/workspace.css`의 관리자 블록이 `--ys-red: #dc2626`을 켜므로, 관리자 CSS가 `html[data-admin-console][lang]`에서 `--ys-red`·`--ys-danger`를 잉크로 덮는다(브랜드 파일은 건드리지 않는다).
- **글자:** 관리자만 영문 Helvetica Neue + 한글 Pretendard Variable(`app/(admin)/layout.tsx`가 파일을 로드한다). 제목 600, 자간 −0.02em. 대문자 라벨과 블랙 대형 제목은 쓰지 않는다.
- **모바일(390px):** 메뉴는 머리의 "메뉴" 버튼(`<details>`) 안으로 접힌다. 본문이 첫 화면에서 시작한다. 표는 줄마다 두 줄짜리 카드로 바뀐다. 터치 영역은 44px.

## 5. 셸

`AdminShell`(`components/admin/chrome.tsx`)이 모든 관리자 화면을 감싼다. 서버 컴포넌트이고 데이터를 읽지 않는다.

- 왼쪽 레일: 로고 → 그룹별 메뉴(아이콘 + 이름) → 아래에 사이트 보기 · 캐시 새로고침 · 로그아웃.
- 오른쪽 작업 면: 위치 줄(그룹 › 화면) + 언어 전환 → 본문.
- `active` 키가 메뉴에 없는 화면(옛 제품)은 어떤 메뉴도 선택 표시하지 않는다.
- `html[data-admin-console]`은 관리자 레이아웃만 붙인다. `app/(app)/layout.tsx`도 `data-workspace-admin`을 쓰므로, 새 관리자 스타일은 전부 `data-admin-console` 아래에 둔다.

## 6. 오퍼레이션

- 쓰기는 전부 `lib/admin/operations.ts` 레지스트리 + `POST /admin/do`. 예외는 업로드 운송 세 경로뿐이다(감사 §4).
- 도메인마다 파일 하나: `lib/admin/<domain>-operations.ts`가 `export const <DOMAIN>_OPERATIONS = { '<domain>.<verb>': op }`를 내보내고, `operations.ts`에는 **import 한 줄 + 스프레드 한 줄**만 더한다. 메인 세션의 `lib/admin/brand-engine-operations.ts`(조직별 기능 정책·플랜)도 이 방식으로 들어온다.
- 이름은 `도메인.동사`. 새 이름은 PLATFORM-2.0 §10을 따른다: `payout.export`, `campaign.audience`, `social.revoke`, `render.retry`, `render.resendNotice`.
- 정리할 것((e)): 플레이북 21개를 `playbook-operations.ts`로 옮겨 `operations.ts`를 펼치기만 하는 파일로 만든다. `platform.manage`의 동작 11개를 `creative.*`·`community.*` 이름으로 나눈다. 참조 없는 `brandWorkspace.settings`·`campaignCollaboration.revoke`를 지운다(지우기 전에 브랜드 쪽 사용 여부를 메인 세션에 확인).

## 7. 새 화면

### 7.1 렌더 보드 `/admin/renders` (b)
- 목록: 상태 필터(전체·실패·보류·대기·진행 중·완료) + 매체(영상·이미지) + 템플릿 검색, 최신순 50개씩.
- 열: 생성 시각 · 템플릿 · 엔진·해상도 · 상태 · 소요 시간 · 비용(USD) · 종류(단건 결제·브랜드 제작·캠페인 제작·보상 이미지·기타) · 결제 상태 · 알림 상태 · 실패 사유. 종류는 렌더를 가진 테이블에서 읽고, 그 테이블이 없는 스키마에서는 묻지 않는다.
- 머리 숫자: 최근 7일 건수·실패·비용 합, 지금 보류·대기·진행 중.
- 상세 `/admin/renders/[id]`: 상태 pill, **원본 입력·템플릿 원본·생성 결과물 검수 패널**(`/api/admin/renders/[id]/media` 경유 — 원본 입력 사진·저장 사진 품질 점검·슬롯 사진 상태, 템플릿 원본 영상/포스터, 생성된 영상/이미지/세트 갤러리 및 다운로드), 사실 표(작업 ID, 사용자 이름·계정 ID 앞 8자, 템플릿, 엔진, 화면비, 해상도, 시도 횟수, 제공사 작업 ID, 비용, 결과 크기), 결제(상태·금액·실패 코드), 타임라인(생성 → 시작 → 마무리 → 끝 → 알림), 결과 문의(상태·사유·본문).
- 문의함 `/admin/inquiries`의 결과물 피드백 행에서도 사용자 이름, 결제 금액·상태, **원본 사진 · 템플릿 원본 · 생성 결과물** 가로 인라인 미리보기 및 다운로드 바로가기를 함께 보여 준다.
- 읽기 전용이다. 재시도·메일 재발송은 §8.
- 목록(`/admin/renders`)과 상세에서는 사용자 이름(`profiles.display_name`, 이메일 포함 시 제외)과 계정 ID 앞 8자를 표시한다. 이메일·스토리지 키·공유 토큰은 읽기 모델과 화면에 쓰지 않으며, 미디어는 관리자 전용 게이트웨이(`/api/admin/renders/[id]/media`, 비관리자 404·`private, no-store`, `admin.twings.app` 미들웨어 허용)로만 제공한다.

### 7.2 결제 내역 `/admin/payments`
- 토스 단건 결제 **전체 원장**을 환경별(`live` / `test`) · 상태별(`전체 · 확인 필요 · 결제됨 · 환불 대기 · 환불됨 · 실패 · 결제 전`)로 조회하고, 주문명·템플릿·사용자 이름·주문/렌더/계정 ID로 검색한다.
- 상단 `MetricStrip`에서 최근 7일 매출·누적 결제 매출·환불 합계·수동 확인 필요 건수를 바로 본다.
- 수동 확인 필요(`refund_manual`·`partial_balance`·`fulfil_manual`) 건과 현재 배포 환경 일치 주문은 `billing.payment.recheck`로 토스 상태를 즉시 재조회한다.

### 7.3 사용자 보기 `/admin/users` (c)
- 목적: 문의·검수 때 "이 계정이 누구인가"를 UUID 복사 없이 본다.
- 기본안(PII 최소): 사용자 이름(`display_name`) · 계정 ID 앞 8자 · 마스킹된 이메일 · 가입일 · 역할(`결제 고객`·관리자·AI 크리에이티브·SNS 확인됨·브랜드 멤버) · SNS 연동(플랫폼·상태·인정 팔로워 수) · 셀카 수 · 결제 완료 수(누적 결제액 + `/admin/payments?q=...` 링크) · 렌더 수(`/admin/renders?q=...` 링크) · 최근 활동일.
- 찾기: 사용자 이름, 계정 ID 앞부분, `@핸들`, 또는 **이메일을 정확히 입력했을 때만** 그 계정을 찾는다. 이메일 평문은 목록에 표시하지 않는다.
- 범위는 대표 결정(§10-2).

### 7.4 정산 내보내기 `/admin/payouts` (`payout.export`)
- 크리에이티브별·월별 CSV. 기준은 PLATFORM-2.0 §19.3: 결과물 전달 후 7일이 지난 `paid` 판매, 이익의 80%, 회사 크리에이티브는 몫 0원.
- 열 제안: 월, 크리에이티브 ID 앞 8자, 핸들, 정산 방식(회사·외부), 판매 건수, 판매액, 부가세, 결제 수수료, 제작 원가, 이익, 크리에이티브 몫, 회사 몫, 원가 미확정 건수.
- 계좌·실명·주민번호는 넣지 않는다. 열과 세금 표기는 대표 결정(§10-3).

## 8. 렌더 재시도·메일 재발송 — 지금은 읽기 전용

- 실패한 렌더의 결제는 토스 정리 패스(`lib/billing/toss-service.ts`, 렌더 상태 `failed`를 보고 환불)가 따로 환불한다. 관리자가 실패 렌더를 `queued`로 되돌리면 이미 시작된 환불과 새 렌더가 겹칠 수 있다. 렌더 수명과 결제 상태 전이는 AGENTS.md §11의 형식 검증 대상이고, `lib/renders/*`는 이 작업의 범위 밖이다.
- 이전 브랜치 `codex/admin-brand-design`의 `render.retry`는 결제 상태를 보지 않고 시도 횟수를 0으로 되돌렸다. 가져오지 않았다.
- 제안(Director 검토 후 구현):
  - `render.retry`: 실패 + 제공사 일시 오류 코드(시간 초과·5xx·`stalled`)만. 얼굴 검증·제공사 검수 거절은 재시도하지 않는다. 결제가 있으면 `paid`이고 환불이 시작되지 않았을 때만, 그리고 결제 정리가 그 렌더를 환불 대상으로 잡지 않도록 같은 트랜잭션에서 막는다. 사유 필수, 감사 기록.
  - `render.resendNotice`: 끝난 작업만. 알림 멱등 키가 작업 ID로 고정돼 있어(`renderIdempotencyKey`) 같은 키로는 메일 제공사가 중복으로 버린다. 재발송 회차를 키에 넣는 변경이 `lib/renders/notify.ts`에 필요하다.

## 9. 슬라이스

| 슬라이스 | 내용 | 상태 |
| --- | --- | --- |
| (a) | 셸·메뉴·홈 대기열, 공통 토큰(빨강 제거), 패턴 컴포넌트, 이 문서와 감사 | PR |
| (b) | 렌더 보드 + 상세, 결제 확인, 홈에 결제·렌더 대기열, 목록·상세 패턴(`FilterPills`·`AdminTable`·`Pager`·`FactList`·`Timeline`) | PR((a) 위에 쌓음) |
| (c) | 사용자 보기(`/admin/users`, PII 최소 기본안) | PR |
| (d) | 기존 화면을 패턴으로: 브랜드 작업공간 → 캠페인 → 템플릿 순. AI 크리에이티브 화면 분리(SNS 확인·지원서·포맷·보상), 화면 안 SQL을 `lib/`로 | 완료(Operate v2, 5-Pass 고도화 반영) |
| (e) | 잔재 정리: 플레이북 오퍼레이션 파일 분리, `platform.manage` 분해, 참조 없는 오퍼레이션 삭제, 옛 화면(§10-1 결정대로) | PR |

### 9.2 Operate v2 (5-Pass 경험·설계 고도화, 2026-11-04)
- **Pass 1 (Design System & Chrome 통합):** 전 화면(21개 라우트) 머리말을 `AdminPageHeader`로 통일하고 옛 브루탈리스트 대형 검은 제목·대문자 추적 라벨을 제거. `Panel`, `Field`, `LocalePair`, `OutcomeBanner`를 Operate v2 표면(`#FFFFFF` + `#E4E6EA` + 블루 `#3875C5`/`#3063A7`, 빨강 0건)으로 교체.
- **Pass 2 (Brand Engine S1–S5 컨트롤 센터 정렬):**
  - `/admin/brand-workspace`: **브랜드 조직 매트릭스(`data-brand-org-matrix`)** 신설 — 조직별 B2B 플랜(Starter/Growth/Studio), 차단된 기능 정책, Brand DNA 상태·리비전, 캠페인 수를 한 표에서 확인하고 바로 열기.
  - `/admin/brand-workspace/organizations/[id]`: **Brand Engine & Identity DNA 인스펙터(`data-brand-identity-inspector`)** 신설 — 색상 월드 스와치(`data-dna-colour-world`), 브랜드 불변 규칙(`data-dna-hardlines`), 모델 라우팅 역할(`data-dna-model-roles`), S3~S5 파이프라인 준비도(Micro-ROI 6모드·Saved Looks·메모리 이벤트, `data-dna-pipeline-readiness`)를 한눈에 점검. 상단에 `SectionJumpBar` + `MetricStrip` 배치.
  - `/admin/brand-workspace/[id]`: **2-Tier 캠페인 디렉션 캐스케이드 인스펙터(`data-project-direction-summary`)** 신설 — 브랜드 기본 DNA와 캠페인 오버라이드(`resolveEffectiveBrandDirection`)의 병합 결과를 상단에서 즉시 확인하고 6개 섹션 앵커(`#sharing-status` ~ `#metrics-report`)로 바로 이동.
- **Pass 3 (Personal Template Director & Unit Economics 정렬):**
  - `/admin/prompts`: 상태 탭 옆에 **매체 필터(`data-medium-filter`: 전체·영상·이미지)**와 **공급원 필터(`data-source-filter`: 전체·TWINGS 오리지널·AI 크리에이티브·추천)** pill 추가. 카드에 엔진·매체·원화 가격 배지 및 포스터 링크 `aria-label` 부여.
  - `/admin/prompts/[id]`: **템플릿 규격·단가·Zero-Leak 디렉터 요약 카드(`data-template-spec-summary`)** 신설 — 매체·엔진·지속시간·해상도와 함께 720p/1080p 판매가 대비 제공사 원가(`baseKrw`)·순이익(`makeEarning`), 그리고 Gemini 3.8 Flash Zero-Leak 프롬프트 금고 보호 상태를 상단에 표시.
- **Pass 4 (전 화면 1-Click 교차 탐색 & 접근성 완결):**
  - `/admin` 홈 상단에 **빠른 조회 바(`data-admin-quick-search`)**를 두어 렌더 보드·사용자·템플릿·문의함을 즉시 검색.
  - 렌더 상세(`/admin/renders/[id]`)·결제 확인(`/admin/payments`)·문의함(`/admin/inquiries`)·사용자(`/admin/users`) 사이를 UUID 복사 없이 1-Click으로 오가는 교차 링크 연결.
  - 감사(§3.4)에서 지적된 `/admin/prompts` 포스터 링크, `/admin/landing-media` 파일 입력, `/admin/policy` 셀렉트 컨트롤의 접근성 라벨(`aria-label`) 전수 보강.

### 9.1 메인 세션과의 경계
- 브랜드 조직 화면(`/admin/brand-workspace/organizations/[id]`)에는 메인 세션이 **"기능 정책"·"플랜" 섹션 두 개**를 더한다(`lib/brands/entitlements.ts`, `lib/brands/plans.ts`, 오퍼레이션은 `lib/admin/brand-engine-operations.ts`). 관리자 쪽은 이 화면을 (d)에서 패턴으로 옮길 때 섹션 단위로만 손대서 두 섹션이 그대로 들어오게 한다.
- `app/(brand)/**`, `lib/brands/**`, `components/brand-workspace/**`는 관리자 작업에서 고치지 않는다. 관리자에서 보이는 브랜드 화면의 색 문제는 관리자 CSS에서 토큰으로 덮는다.
- 관리자에 마이그레이션이 필요하면 core 0076·glue 0152부터 쓴다(메인 세션이 core 0074·0075, glue 0150·0151 사용).

## 10. 대표 결정 사항 (2026-11-04 반영 완료)

1. **옛 플레이북 화면 삭제 (결정 완료, 2026-11-04):** 대표 지시로 관리자 쪽 옛 플레이북 화면 4개(`/admin/playbooks`, `/admin/p/[id]`, `/admin/p/[id]/preview`, `/admin/policy`)를 완전 삭제했습니다.
2. **사용자 마스킹 이메일 표시 (결정 완료, 2026-11-04):** `/admin/users` 계정 열에 마스킹된 이메일(`da***@gmail.com`, `data-user-masked-email`)을 함께 표시하고, 원본 이메일 평문은 목록에 노출하지 않습니다.
3. **정산 내보내기 `/admin/payouts` 및 세무 구분 열 (결정 완료, 2026-11-04):** 세무법인 이움 전달용으로 `individual_3_3`(개인 3.3% 원천징수), `business_vat`(사업자 세금계산서 10% 부가세), `company`(회사 귀속 0원) 구분과 세후 실지급액(`netPayoutKrw`) 열을 포함한 `/admin/payouts` 화면 및 UTF-8 BOM CSV 내보내기(`/admin/payouts/csv`, `payout.export`)를 개방했습니다.
4. **렌더 재시도(`render.retry`) · 알림 재발송(`render.resendNotice`) 개방 (결정 완료, 2026-11-04):** `/admin/renders/[id]`에서 제공사 일시 오류 건(환불 전 `paid` 또는 결제 미연결, 얼굴·안전 거절 코드 제외)에 한해 결제 행 잠금(`FOR UPDATE`) + 사유 입력 + 확인 체크박스를 거치는 `render.retry`를 개방하고, 완료(`succeeded`) 건에 한해 `render.resendNotice`를 개방했습니다.
5. **결제 확인 건 표시:** 지금은 토스 콘솔에서 처리하고 화면(`/admin/payments`)은 대상 건을 안내합니다.
6. **사용자 이름 표시 및 원본·결과물 비교 검수 (결정 완료, 2026-11-29):** 대표 지시로 `/admin/inquiries`, `/admin/renders`, `/admin/renders/[id]`, `/admin/users`에서 `profiles.display_name`을 함께 표시·검색할 수 있게 하고(이메일 평문은 계속 비노출/마스킹 유지), 문의함·렌더 상세에서 **원본 사진 · 템플릿 원본 · 생성 결과물**을 가로 나란히 확인하도록 개선했습니다.
7. **어드민 메뉴 슬림화 · 전체 결제 원장 · 교차 연동 고도화 (결정 완료, 2026-11-29):**
   - 사이드바 기본 노출을 운영 핵심 3그룹 10~11개 탭(`대기열 · 문의함 · 결제 내역 · 렌더 보드 / 템플릿 · 사용자 · 랜딩 이미지 / 브랜드 작업공간 · 프로젝트 룸 · 스튜디오 운영 · B2B 과금·정산`)으로 줄이고, 미개방·유지보수 9개 탭(`캠페인 · AI 크리에이티브 · 콘테스트 · 견적·입금 · 정산 내보내기 / 브랜드 홈 소식 · 계정 삭제 · 위험 신호 · 구독 준비`)은 레일 하단 접힘 서랍(`data-admin-nav-more`)으로 정리했습니다.
   - `/admin/payments`를 전체 단건 결제 원장 + 최근 7일/누적 매출 요약 + 상태 필터/검색 화면으로 승격하고, `/admin` 홈 상단에 최근 7일 운영 현황(`MetricStrip`)을 추가했습니다.
   - `사용자 ↔ 결제 내역 ↔ 렌더 보드 ↔ 문의함` 1클릭 교차 필터 링크, `/admin/renders/[id]` 피드백 즉시 상태 처리, `/admin/brand-studio` 빨강 배지 제거를 반영했습니다.
