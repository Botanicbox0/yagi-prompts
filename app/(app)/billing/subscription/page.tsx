import { redirect } from 'next/navigation';
import { getViewer } from '@/lib/auth/viewer';
import { getRequestLocale } from '@/lib/i18n/server';
import { isLocale } from '@/lib/i18n/config';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { formatKrw } from '@/lib/i18n/format';
import { getSubscriptionContext, liveSubscriptionAvailability, subscriptionLiveQaReady } from '@/lib/creator-subscriptions/runtime';
import { mayEnrollSubscription } from '@/lib/creator-subscriptions/access';
import { isEditEligiblePlan, isSubscriptionPlan, SUBSCRIPTION_PLANS } from '@/lib/creator-subscriptions/plans';
import { SUBSCRIPTION_TERMS_VERSION } from '@/lib/creator-subscriptions/legal';
import { SubscriptionCheckout } from '@/components/billing/subscription-checkout';
import { NativeStoreSubscription } from '@/components/billing/native-store-subscription';
import { TwingsLogo } from '@/components/brand/twings-mark';
import { isNativeStoreApp } from '@/lib/mobile/store-bridge';
import { requestStorePlatform } from '@/lib/mobile/store-platform-server';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { quoteSubscriptionVideo } from '@/lib/twings/subscription-plan';

export const dynamic = 'force-dynamic';
export default async function SubscriptionPage({ searchParams }: { searchParams: Promise<{ plan?: string; locale?: string }> }) {
  const params = await searchParams;
  const planId = isSubscriptionPlan(params.plan) ? params.plan : 'creator';
  const viewer = await getViewer();
  const locale = isLocale(params.locale) ? params.locale : viewer.locale ?? await getRequestLocale();
  if (!viewer.userId) redirect(`/auth/choose?next=${encodeURIComponent(`/billing/subscription?plan=${planId}&locale=${locale}`)}`);
  // A store binary never gets the card checkout: the in-app paywall (iOS) or a neutral notice (Android) instead.
  const platform = await requestStorePlatform();
  if (isNativeStoreApp(platform)) return <PersonalIdentity><NativeStoreSubscription platform={platform} viewer={viewer} locale={locale} planId={planId} /></PersonalIdentity>;
  const dict = getDictionary(locale);
  const copy = dict.creatorSubscription;
  const isKo = locale === 'ko';
  const [deps, availability] = await Promise.all([getSubscriptionContext(), liveSubscriptionAvailability()]);
  const liveQa = Boolean(deps && viewer.isAdmin && deps.environment === 'live' && process.env.CREATOR_SUBSCRIPTION_LIVE_QA === 'on' && await subscriptionLiveQaReady(deps.sql));
  const available = Boolean(deps && mayEnrollSubscription(viewer, planId, availability, deps.environment, process.env, liveQa));
  const selectedPlan = SUBSCRIPTION_PLANS[planId];
  const priceText = formatKrw(selectedPlan.amountKrw, locale);
  const films720 = selectedPlan.allowsVideo ? quoteSubscriptionVideo({ seconds: 10, resolution: '720p', aspect: '9:16' }, planId)?.maxPerMonth ?? 0 : 0;
  const draft480 = selectedPlan.allowsVideo ? quoteSubscriptionVideo({ seconds: 10, resolution: '480p', aspect: '9:16' }, planId)?.maxPerMonth ?? 0 : 0;
  const approxImages = Math.floor(selectedPlan.monthlyUnits / 7);
  const switcherPlans = (['creator', 'pro', 'ultra'] as const);

  return (
    <PersonalIdentity>
      <div className="min-h-screen bg-[#F6F6F7] text-[#09090B]">
        <header className="border-b border-[#09090B]/[0.08] bg-white">
          <div className="mx-auto flex h-16 max-w-[1120px] items-center justify-between px-5 sm:px-8">
            <div className="flex items-center gap-4">
              <a href={`/${locale}`} className="text-[#09090B] hover:opacity-80">
                <TwingsLogo size={20} />
              </a>
              <span className="h-4 w-px bg-[#09090B]/15" aria-hidden="true" />
              <span className="text-xs font-semibold text-[#52525B]">
                {isKo ? '월간 구독 결제' : 'Monthly Membership Checkout'}
              </span>
            </div>
            <span className="hidden text-xs font-medium text-[#63636B] sm:inline">
              {isKo ? '토스페이먼츠 정기결제 보안 연결' : 'Secured by Toss Payments'}
            </span>
          </div>
        </header>

        <main id="main" data-subscription-enrollment className="mx-auto max-w-[1120px] px-5 py-10 sm:px-8 lg:py-14">
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)] lg:items-start">
            <div className="rounded-3xl border border-[#09090B]/[0.08] bg-white p-6 sm:p-8">
              <h1 className="text-2xl font-bold tracking-[-0.03em] break-keep text-[#09090B] sm:text-3xl">{copy.enrollTitle}</h1>
              <p className="mt-2.5 text-sm leading-relaxed break-keep text-[#52525B]">{copy.enrollBody}</p>
              {availability.status === 'paused' && <p role="status" className="mt-4 rounded-2xl bg-[#F6F6F7] px-4 py-3 text-sm text-[#09090B]">{copy.paused}</p>}

              <div className="mt-5 flex flex-wrap gap-2" aria-label={isKo ? '플랜 변경' : 'Switch plan'}>
                {switcherPlans.map((id) => {
                  const active = id === planId;
                  return (
                    <a
                      key={id}
                      href={`/billing/subscription?plan=${id}&locale=${locale}`}
                      className={`inline-flex min-h-10 items-center rounded-full border px-4 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-[#09090B] bg-[#09090B] text-white'
                          : 'border-[#09090B]/12 bg-[#F6F6F7] text-[#52525B] hover:text-[#09090B]'
                      }`}
                    >
                      {copy.planNames[id]} · {formatKrw(SUBSCRIPTION_PLANS[id].amountKrw, locale)}
                    </a>
                  );
                })}
              </div>

              <SubscriptionCheckout
                planId={planId}
                locale={locale}
                copy={copy}
                price={priceText}
                monthlyCredits={selectedPlan.monthlyUnits}
                allowsVideo={selectedPlan.allowsVideo}
                consentVersion={SUBSCRIPTION_TERMS_VERSION}
                available={available}
                testMode={deps?.environment === 'test' && available}
                liveQa={liveQa && availability.status !== 'open'}
                premiumEditLimit={isEditEligiblePlan(planId) ? deps?.premiumEditLimit : null}
              />

              <a href={`/${locale}/pricing#monthly`} className="mt-6 inline-flex min-h-11 items-center text-sm font-medium text-[#52525B] underline underline-offset-4 hover:text-[#09090B]">
                ← {copy.browsePlans}
              </a>
            </div>

            <aside className="rounded-3xl border border-[#09090B]/[0.08] bg-white p-6">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#63636B]">
                  {isKo ? '선택한 멤버십 요약' : 'Selected Plan Summary'}
                </span>
                {planId === 'creator' ? (
                  <span className="rounded-full bg-[#09090B] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                    {isKo ? '가장 많이 선택' : 'Most popular'}
                  </span>
                ) : null}
              </div>

              <div className="mt-3 flex items-baseline justify-between border-b border-[#09090B]/[0.08] pb-4">
                <div>
                  <h2 className="text-lg font-bold text-[#09090B]">{copy.planNames[planId]}</h2>
                  <p className="mt-0.5 text-xs text-[#63636B]">
                    {isKo ? '부가세 포함 · 매월 자동결제' : 'VAT included · billed monthly'}
                  </p>
                </div>
                <p className="text-2xl font-bold tracking-tight text-[#09090B] tabular-nums">{priceText}</p>
              </div>

              <dl className="mt-4 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <dt className="text-[#63636B]">{isKo ? '매월 지급 크레딧' : 'Monthly credits'}</dt>
                  <dd className="font-bold text-[#09090B] tabular-nums">
                    {selectedPlan.monthlyUnits.toLocaleString('en-US')} {isKo ? '크레딧' : 'credits'}
                  </dd>
                </div>
                {selectedPlan.allowsVideo ? (
                  <>
                    <div className="flex items-center justify-between">
                      <dt className="text-[#63636B]">{isKo ? '720p 10초 영상 기준' : '10s 720p video est.'}</dt>
                      <dd className="font-semibold text-[#09090B] tabular-nums">
                        {isKo ? `최대 ${films720}편 / 월` : `Up to ${films720} / mo`}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between">
                      <dt className="text-[#63636B]">{isKo ? '480p 빠른 시안 기준' : '10s 480p draft est.'}</dt>
                      <dd className="font-semibold text-[#09090B] tabular-nums">
                        {isKo ? `최대 ${draft480}편 / 월` : `Up to ${draft480} / mo`}
                      </dd>
                    </div>
                  </>
                ) : null}
                <div className="flex items-center justify-between">
                  <dt className="text-[#63636B]">{isKo ? '2K 이미지 환산' : '2K image sheets'}</dt>
                  <dd className="font-semibold text-[#09090B] tabular-nums">
                    {isKo ? `최대 약 ${approxImages}장` : `Up to ~${approxImages} images`}
                  </dd>
                </div>
              </dl>

              <div className="mt-5 overflow-hidden rounded-2xl bg-[#101013]">
                {/* eslint-disable-next-line @next/next/no-img-element -- official verified sample */}
                <img
                  src="/reel/brands/house-runway-1080p.jpg"
                  alt={isKo ? 'TWINGS 멤버십 제작 예시' : 'TWINGS membership preview'}
                  className="aspect-[16/9] w-full object-cover object-[50%_20%]"
                />
              </div>
              <p className="mt-3 text-[11px] leading-relaxed text-[#63636B]">
                {isKo
                  ? '결제 즉시 모든 공개 템플릿과 Twing Studio에서 크레딧을 바로 사용할 수 있습니다. 미사용 크레딧은 7일 이내 전액 환불, 언제든 1클릭 해지 가능합니다.'
                  : 'Credits are ready immediately across public templates and Twing Studio. Unused plans can be refunded within 7 days and cancelled anytime.'}
              </p>
            </aside>
          </div>
        </main>
      </div>
    </PersonalIdentity>
  );
}
