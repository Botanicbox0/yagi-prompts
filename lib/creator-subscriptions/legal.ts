/** Founder-approved v4 creator subscription terms (Cycle Reset upgrades & next-billing-date downgrades). */
export const SUBSCRIPTION_TERMS_VERSION = 'creator-subscription-2026-12-08-v4';

/** Publication is informational; live contract/evidence approval is checked separately. */
export const SUBSCRIPTION_PREPARING_NOTICE = {
  ko: '월 구독은 현재 준비 중입니다. 아래는 구독 출시 후 적용할 결제·해지·환불 기준입니다.',
  en: 'Monthly subscriptions are being prepared. The billing, cancellation and refund terms below apply when subscriptions launch.',
} as const;

export const SUBSCRIPTION_TERMS_DRAFT = {
  ko: `## 월 구독과 결제

스타터는 월 4,900원(월 430 크레딧 · 이미지 전용), 크리에이터는 월 24,900원(월 2,180 크레딧), 프로는 월 49,000원(월 4,300 크레딧), 울트라는 월 99,000원(월 8,700 크레딧)이며 모두 부가세가 포함됩니다. 카드를 등록하고 첫 결제가 승인되면 한 달 동안 사용할 월 크레딧이 제공됩니다. 다음 결제일에는 같은 플랜의 요금이 자동으로 청구됩니다. 첫 결제일이 해당 월에 없는 경우 그 달의 마지막 날에 갱신하고, 다음 달에는 원래 결제일을 기준으로 합니다.

## 크레딧과 제작 범위

스타터 플랜은 이미지 템플릿 전용이며 영상 생성에는 사용할 수 없습니다. 크리에이터·프로·울트라 플랜은 이미지 템플릿과 프리뷰(480p)·표준(720p)·고화질(1080p) 영상 템플릿에 모두 크레딧을 사용할 수 있습니다. 제작에 필요한 크레딧은 생성을 요청하기 전에 화면에 표시되며, 결제 기간이 끝나면 사용하지 않은 크레딧은 이월되지 않습니다. 생성 실패로 결과물이 완성되지 않으면 해당 작업에 예약된 크레딧을 돌려드립니다.

## 프로·울트라 맞춤 수정

프로·울트라 플랜에서 맞춤 수정 기능이 열린 경우 텍스트와 참고 이미지 최대 3장으로 의상 색, 소품 색, 배경 색감, 조명을 조정할 수 있습니다. 원본의 인물, 장면 구성, 카메라 움직임과 길이는 유지됩니다. 요청이 원본에서 벗어날수록 결과가 달라질 수 있으며, 생성 결과를 보장하지 않습니다. 맞춤 수정 영상을 새로 만드는 경우에도 해당 영상의 크레딧을 사용합니다. 원본과 수정된 제작 프롬프트는 공개하지 않습니다.

수정 요청은 가입 화면에 표시된 월 횟수 안에서 사용할 수 있으며, 결제 기간마다 새로 제공됩니다. 요청을 검토하기 시작한 경우에는 제작이 진행되지 않아도 수정 요청 횟수가 사용됩니다. 검토에 들어가기 전에 거절된 요청은 횟수를 사용하지 않습니다. 원래 템플릿으로 만드는 결과물에는 수정 요청 횟수가 필요하지 않습니다.

## 사진과 참고 이미지

얼굴 사진은 본인 사진만 사용할 수 있습니다. 기존 이용약관의 초상권 검증 절차는 구독에도 동일하게 적용됩니다. 참고 이미지는 사용 권한이 있는 것만 첨부해 주세요. 참고 이미지로 다른 사람의 얼굴을 적용할 수 없습니다. 요청과 참고 이미지는 맞춤 수정을 위해 OpenAI에 전달되고, 결과물 생성에 필요한 정보는 기존 약관의 제공사로 전달됩니다. 원본 제작 프롬프트와 얼굴 기준 사진은 맞춤 수정 요청에 포함하지 않습니다. 사진이나 참고 이미지를 별도 동의 없이 홍보에 사용하지 않습니다.

## 플랜 변경 (업그레이드와 다운그레이드)

이용 중인 카드 구독을 상위 플랜으로 업그레이드하면 결제와 동시에 새 플랜이 즉시 적용되며, 결제 주기(이용기간)가 업그레이드 당일로 초기화되어 한 달 뒤로 다음 결제일이 새로 설정됩니다(결제일 리셋). 업그레이드 시 결제 금액은 새 플랜의 월 요금 100%에서 기존 플랜의 남은 기간에 해당하는 금액을 일(day) 단위로 뺀 금액입니다(단, 이미 사용한 크레딧 비율을 초과하는 잔여 가치는 공제되지 않습니다). 결제와 함께 새 플랜의 월 크레딧 100%가 새 결제 기간 동안 새로 제공됩니다.

하위 플랜으로 다운그레이드를 예약하면 현재 이용기간이 끝날 때까지 기존 플랜의 가격과 남은 크레딧을 그대로 이용할 수 있고, 다음 결제일부터 새 플랜의 요금과 크레딧으로 자동 적용됩니다. 다음 결제일 전까지는 계정에서 변경 예약을 취소할 수 있습니다. 스타터 플랜으로 변경을 예약할 때는 이미지 전용 조건을 확인하고 동의해야 합니다.

## 해지

계정에서 구독을 해지하면 다음 자동결제가 중단되며, 예약된 플랜 변경도 함께 취소됩니다. 이미 결제한 기간이 끝날 때까지 남은 크레딧은 사용할 수 있습니다. 해지는 결제 취소나 환불과는 별개이므로, 환불을 원하시면 따로 요청해 주세요. 이미 진행 중인 결제가 있으면 그 결과를 확인한 뒤에 다음 결제를 중단합니다.

## 환불

현재 결제 기간의 크레딧을 사용하지 않았고 제작 대기 중인 작업도 없다면, 기간이 끝나기 전에 계정에서 이번 결제 금액(해당 기간 시작 시 결제한 업그레이드 결제 금액 포함)의 전액 환불을 요청할 수 있습니다. 다른 결제가 진행 중이면 먼저 그 처리 결과를 확인합니다. 환불 처리 중에는 결과물 생성과 다음 자동결제가 중단됩니다. 결제사에서 취소가 확인되면 환불이 완료되고 해당 기간의 이용도 종료됩니다.

크레딧을 이미 사용했거나 지난 결제 기간의 환불을 원하시면 hello@yagiworkshop.xyz로 문의해 주세요. 이용 내역과 요청 사유를 확인한 뒤 환불 가능 여부와 금액을 안내합니다. 이미 이용했다는 이유만으로 아직 제공받지 않은 부분의 청약철회나 서비스 문제에 따른 환불 권리가 사라지는 것은 아닙니다. 관련 법령에 따른 권리는 계정의 자동 환불 조건과 별도로 적용됩니다.

생성 실패로 결과물이 완성되지 않으면 해당 작업에 사용된 크레딧을 돌려드립니다. 월 구독료 전체가 자동으로 환불되는 것은 아닙니다. 실패한 작업만 있어 이번 기간의 크레딧이 미사용 상태라면 위 전액 환불 조건에 따라 요청할 수 있습니다. 결과물이 재생되지 않는 등 서비스 문제로 이용하지 못한 경우나 서비스 종료 시 미제공 부분의 환불도 hello@yagiworkshop.xyz로 문의해 주세요.

법령상 청약철회가 가능한 경우에는 청약철회 의사를 전달한 날부터 3영업일 이내에 원래 결제 수단으로 환불합니다. 카드사에 취소 내역이 반영되기까지는 추가 시간이 걸릴 수 있습니다. 문의 시 계정 이메일, 결제 일시와 요청 사유를 알려주세요.

## 변경과 문의

플랜의 금액이나 제공 크레딧이 달라지면 적용 전에 안내합니다. 이용 내역과 다음 결제일은 계정에서 확인할 수 있습니다. 문의는 hello@yagiworkshop.xyz로 보내주세요.`,
  en: `## Monthly subscription and billing

Starter costs KRW 4,900/month (430 credits · images only), Creator costs KRW 24,900/month (2,180 credits), Pro costs KRW 49,000/month (4,300 credits), and Ultra costs KRW 99,000/month (8,700 credits), all including VAT. After you register a card and the first payment is approved, monthly credits are provided for one month. The same plan is billed automatically on the next billing date. When a month has no matching day, renewal falls on its last day; later months retain the original billing day.

## Credits and included templates

Starter is limited to image templates and cannot be used for video generation. Creator, Pro, and Ultra credits apply across image templates and 480p preview, 720p standard, and 1080p master video templates. Required credits are displayed before creation. Unused credits do not roll over after a billing period ends. If generation fails without a completed result, credits reserved for that job are restored.

## Pro & Ultra custom adjustments

When custom adjustments are enabled on Pro or Ultra, a text request and up to three reference images can adjust clothing color, prop color, background palette and lighting. The original person, scene structure, camera movement and duration stay the same. Requests that move further from the original may produce less accurate results, and results are not guaranteed. Creating an adjusted video uses that video's credits. Original and adjusted production prompts remain private.

Adjustment requests are limited to the monthly number shown at enrollment and renew each billing period. A request counts once review begins, even if creation does not proceed. Requests rejected before review do not count. Creating an original template does not use an adjustment request.

## Photos and reference images

Use only your own face photo. The identity and likeness checks in the existing terms also apply to subscriptions. Attach reference images only when you have the right to use them. References cannot substitute another person's face. Requests and reference images are sent to OpenAI for adjustments, and information needed for result generation is sent to the providers identified in the existing terms. The original production prompt and identity photo are excluded from adjustment requests. Photos and references are not used for promotion without separate consent.

## Plan changes (upgrades and downgrades)

When you upgrade an active card subscription to a higher plan, the new plan takes effect immediately and your billing cycle resets to start one month from the upgrade date (Cycle Reset). Today's charge is 100% of the new plan's monthly price minus the remaining value of your current plan calculated by remaining days (capped at the unused portion of your current period's credits). Once paid, 100% of the new plan's monthly credits are issued for the new billing cycle, and your next billing date resets to one month from the upgrade date at the full new monthly price.

When you schedule a downgrade to a lower plan, your current plan, rate, and remaining credits continue until the end of the current period, and the lower plan's monthly fee and credits apply from your next billing date. You can cancel a scheduled downgrade in your account any time before the next billing date. Scheduling a change to the Starter plan requires confirming that Starter is limited to image templates.

## Cancellation

You can cancel your subscription from your account to stop the next automatic payment, which also clears any scheduled plan change. Unused credits remain available until the end of the period already paid for. Cancellation does not itself refund a payment; request a refund separately if needed. A payment already in progress is resolved before future payments are stopped.

## Refunds

Before the current period ends, you may request a full refund of its payment from your account (including a Cycle-Reset upgrade payment that started the current period) if none of its credits have been used and no creation jobs are pending. Any other payment in progress must first be resolved. Creation and future automatic payments stop while the refund is being processed. Once the provider confirms cancellation, the refund is complete and access for that period ends.

If you have already used credits or need a refund for an earlier period, contact hello@yagiworkshop.xyz. We check your activity and reason for the request and explain eligibility and the refund amount. Prior use does not by itself remove withdrawal rights for unprovided parts or refund rights for service defects. Rights under applicable law apply separately from account-based automatic refund eligibility.

If generation fails without a completed result, credits reserved for that job are restored. This does not automatically refund the whole monthly fee. If only failed jobs were attempted and the period's credits remain unused, you can request the full refund described above. Contact support about unusable results, service failures or unprovided services when the Service closes.

Where statutory withdrawal applies, we refund the original payment method within 3 business days of receiving your withdrawal. Your card issuer may take additional time to display the cancellation. Include your account email, payment date and reason when contacting us.

## Changes and support

Changes to plan prices or monthly credits are communicated before they take effect. Your activity and next billing date are shown in your account. Contact hello@yagiworkshop.xyz for help.`,
} as const;
