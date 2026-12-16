# NHN Cloud 카카오 알림톡 + SMS 자동 대체 발송 세팅 가이드

TWINGS 국내 크리에이터(`KR`, `+82`) 본인 확인 OTP는 **NHN Cloud KakaoTalk Bizmessage (알림톡 v2.3) 단일 API 호출**로 처리하며, 카카오톡 미사용자·채널 차단 유저에게는 NHN Cloud가 자동으로 **SMS 대체 발송**을 수행합니다.
해외 크리에이터(`non-KR`)는 국제 문자 폭탄(SMS Pumping Fraud) 및 봇 과금을 원천 차단하기 위해 SMS를 비활성화하고 **Google/Apple/인증 이메일 + 캠페인당 고유 SNS 핸들**로 인증합니다.

---

## 1. 코드 연동 완료 상태 (`lib/identity/phone-verify.ts`)

단일 API 호출 엔드포인트:
`POST https://api-alimtalk.cloud.toast.com/alimtalk/v2.3/appkeys/{NHN_ALIMTALK_APP_KEY}/messages`

필요 환경변수 (Vercel Production 등록):

| 환경변수 | 설명 | 비고 |
| --- | --- | --- |
| `NHN_ALIMTALK_APP_KEY` | NHN Cloud KakaoTalk Bizmessage 앱키 | 프로젝트 → Notification → KakaoTalk Bizmessage → URL & Appkey |
| `NHN_ALIMTALK_SECRET_KEY` | NHN Cloud KakaoTalk Bizmessage Secret Key | `X-Secret-Key` 헤더 전송 |
| `NHN_ALIMTALK_SENDER_KEY` | 카카오 채널 발신프로필 키 (`@twings`) | 카카오 비즈니스 채널 연동 후 발급 |
| `NHN_ALIMTALK_TEMPLATE_CODE` | 승인된 알림톡 템플릿 코드 | 기본값 `TWINGS_OTP_V1` |
| `NHN_SMS_SEND_NO` | NHN Cloud SMS 사전 등록 발신번호 | 알림톡 미수신 시 자동 SMS 대체 발송용 (예: `01065994020`) |

---

## 2. 서류 인증 대기 중 지금 당장 미리 해둘 수 있는 작업

NHN Cloud에서 `서류 인증`이 승인되기 전에는 결제 수단 등록 및 유료 Notification 프로젝트 생성이 잠겨 있습니다. 대기 기간 동안 아래 2가지를 병행해 두면 서류 승인 당일 바로 개통됩니다:

1. **카카오톡 비즈니스 채널(`@twings`) 개설 및 비즈니스 채널 인증 신청** (`https://business.kakao.com` → 카카오톡 채널 관리자센터)
   - 준비 서류: 야기워크숍 주식회사 사업자등록증 (`519-81-04213`), 대표자 신분증/재직 확인(카카오 검수 1~2영업일 소요).
2. **SMS 대체 발송용 발신번호 서류 준비**
   - `010-6599-4020` 또는 법인 대표번호의 **통신서비스 이용증명원** 발급(통신사 앱/홈페이지에서 PDF 즉시 발급).

---

## 3. 카카오 알림톡 검수 1회 통과용 템플릿 원안 (`TWINGS_OTP_V1`)

NHN Cloud 서류 승인 + 결제 수단 등록 + `@twings` 발신프로필 등록이 끝나면, **Aside 브라우저**로 아래 템플릿을 그대로 등록·검수 신청할 수 있습니다.

- **템플릿 코드**: `TWINGS_OTP_V1`
- **템플릿명**: `TWINGS 크리에이터 본인 확인 인증번호`
- **메시지 유형**: `기본형`
- **강조 유형**: `강조 표기형` (타이틀: `TWINGS 본인 확인`, 보조 문구: `인증번호 안내`)
- **보안 템플릿 여부**: `예 (보안 템플릿)` — OTP 메시지는 보안 템플릿 지정 필수
- **카테고리**: `인증` (회원가입/본인인증)
- **본문 (그대로 복사)**:

```text
[TWINGS] 본인 확인 인증번호 안내

요청하신 인증번호는 [#{code}]입니다.
5분 안에 TWINGS 화면에 입력해 주세요.

본인이 요청하지 않으셨다면 이 메시지를 무시해 주세요.
```

- **SMS 자동 대체 발송 문구** (코드 자동 주입):
  `[TWINGS] 본인 확인 인증번호는 [123456]입니다. 5분 안에 입력해주세요.`
