import { notFound, redirect } from 'next/navigation';
import { AppHeader } from '@/components/app/app-header';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { CreditPackCheckout } from '@/components/freestyle/credit-pack-checkout';
import { getViewer } from '@/lib/auth/viewer';
import { getTossGateway, tossConfigFromEnv } from '@/lib/billing/toss-gateway';
import { getSqlRunner } from '@/lib/db/connect';
import { freestyleBillingEnvironment } from '@/lib/freestyle/credits';
import { freestyleCreditPacksOpen } from '@/lib/freestyle/flags';
import { loadOwnCreditPackOrder, settleCreditPackClaim } from '@/lib/freestyle/pack-payments';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { formatKrw } from '@/lib/i18n/format';
import { getFreestyleCopy } from '@/messages/freestyle-studio';

export const dynamic = 'force-dynamic';

export default async function CreditPackOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ failed?: string }>;
}) {
  if (!freestyleCreditPacksOpen()) notFound();

  const [{ id }, query, viewer, sql] = await Promise.all([
    params,
    searchParams,
    getViewer(),
    getSqlRunner(),
  ]);
  if (!viewer.userId) redirect(`/auth/signin?next=${encodeURIComponent(`/billing/credit-packs/${id}`)}`);
  if (!sql) notFound();

  const order = await loadOwnCreditPackOrder(sql, viewer, id);
  if (!order) notFound();

  const backHref = `/${order.locale}/direct${
    order.return_session_id ? `?session=${encodeURIComponent(order.return_session_id)}` : ''
  }`;
  const successHref = `${backHref}${backHref.includes('?') ? '&' : '?'}topup=success`;
  if (order.status === 'paid') {
    redirect(successHref);
  }

  const gateway = getTossGateway();
  if (!gateway) notFound();

  const sameEnvironment = order.environment === freestyleBillingEnvironment(gateway.kind);

  // The approval was sent and never recorded (its answer was lost, or the grant failed after it). The buyer is
  // sent here when that happens, so the provider's record settles the order on the way in: someone who was
  // charged lands on their credits instead of a payment form. A failure here is the tick's to finish.
  let settled = false;
  if (order.status === 'pending' && order.payment_key && sameEnvironment) {
    try {
      settled = (await settleCreditPackClaim({ sql, gateway }, order)) === 'paid';
    } catch {
      settled = false;
    }
  }
  if (settled) redirect(successHref);

  const dict = getDictionary(order.locale);
  const copy = getFreestyleCopy(order.locale);
  const isExpired = new Date(order.expires_at) <= new Date();
  const canPay = order.status === 'pending' && !isExpired && sameEnvironment;
  const config = canPay && gateway.kind !== 'fake' ? tossConfigFromEnv() : null;
  const orderName =
    order.locale === 'ko'
      ? `Twing Studio ${order.credits.toLocaleString('ko-KR')} 크레딧`
      : `Twing Studio ${order.credits.toLocaleString('en-US')} Credits`;

  return (
    <PersonalIdentity>
      <div data-section data-theme="light" className="section min-h-screen">
        <AppHeader locale={order.locale} dict={dict} rest={`/billing/credit-packs/${order.id}`} />
        <main id="main" className="mx-auto max-w-2xl px-5 py-16 sm:px-8 lg:py-24">
          <p className="text-xs font-medium text-[#71717A]">
            TWINGS · Twing Studio
          </p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-[#09090B]">
            {copy.topupCheckoutTitle}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#52525B]">{copy.topupCheckoutSubtitle}</p>

          <div className="mt-8 flex items-start justify-between gap-4 border-y border-[#E4E4E7] py-5">
            <div>
              <p className="text-base font-semibold text-[#09090B]">{orderName}</p>
              <p className="mt-1 text-xs text-[#52525B]">{copy.topupModalDeductionNote}</p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-2xl font-bold tabular-nums text-[#09090B]">
                {formatKrw(order.amount_krw, order.locale)}
              </p>
            </div>
          </div>

          {query.failed === '1' && (
            <p role="alert" className="mt-5 rounded-[12px] bg-[#FEF2F2] p-3 text-sm font-medium text-[#B91C1C]">
              {copy.topupCancelledBanner}
            </p>
          )}

          {canPay ? (
            <CreditPackCheckout
              orderId={order.id}
              amountKrw={order.amount_krw}
              credits={order.credits}
              orderName={orderName}
              customerKey={order.customer_key}
              clientKey={config?.clientKey ?? null}
              kind={gateway.kind}
              locale={order.locale}
              backHref={backHref}
            />
          ) : (
            <div className="mt-8 rounded-[16px] bg-[#F4F4F5] p-6">
              <p className="text-sm font-medium text-[#09090B]">
                {order.locale === 'ko'
                  ? '결제 유효시간이 지났거나 처리할 수 없는 주문입니다.'
                  : 'This checkout order has expired or is no longer payable.'}
              </p>
              <a
                href={backHref}
                className="mt-4 inline-flex min-h-11 items-center rounded-full bg-[#09090B] px-5 text-sm font-semibold text-white"
              >
                ← {copy.topupCheckoutBack}
              </a>
            </div>
          )}
        </main>
      </div>
    </PersonalIdentity>
  );
}
