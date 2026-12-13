'use client';

import Script from 'next/script';
import { useRef, useState } from 'react';
import { formatKrw } from '@/lib/i18n/format';
import type { Locale } from '@/lib/i18n/config';
import { getFreestyleCopy } from '@/messages/freestyle-studio';

interface Widgets {
  setAmount(input: { currency: string; value: number }): Promise<void>;
  renderPaymentMethods(input: { selector: string }): Promise<unknown>;
  renderAgreement(input: { selector: string }): Promise<{
    on(
      event: 'agreementStatusChange',
      cb: (status: { agreedRequiredTerms: boolean }) => void,
    ): void;
  }>;
  requestPayment(input: {
    orderId: string;
    orderName: string;
    successUrl: string;
    failUrl: string;
  }): Promise<unknown>;
}

type TossWindow = Window & {
  TossPayments?: (key: string) => {
    widgets(input: { customerKey: string }): Widgets;
  };
};

export interface CreditPackCheckoutProps {
  orderId: string;
  amountKrw: number;
  credits: number;
  orderName: string;
  customerKey: string;
  clientKey: string | null;
  kind: 'fake' | 'test' | 'live';
  locale: Locale;
  backHref: string;
}

export function CreditPackCheckout(props: CreditPackCheckoutProps) {
  const copy = getFreestyleCopy(props.locale);
  const widgets = useRef<Widgets | null>(null);
  const initialized = useRef(false);
  const [widgetState, setWidgetState] = useState<'loading' | 'ready' | 'unavailable'>(
    props.kind === 'fake' ? 'ready' : 'loading',
  );
  const [terms, setTerms] = useState<boolean | null>(props.kind === 'fake' ? true : null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState(false);
  const formattedAmount = formatKrw(props.amountKrw, props.locale);

  async function initialize() {
    if (initialized.current) return;
    initialized.current = true;
    try {
      const init = (window as TossWindow).TossPayments;
      if (!init || !props.clientKey) throw new Error('missing_toss_key');
      const w = init(props.clientKey).widgets({ customerKey: props.customerKey });
      widgets.current = w;
      await w.setAmount({ currency: 'KRW', value: props.amountKrw });
      await w.renderPaymentMethods({ selector: '#freestyle-toss-methods' });
      const a = await w.renderAgreement({ selector: '#freestyle-toss-agreement' });
      a.on('agreementStatusChange', (s) => setTerms(s.agreedRequiredTerms));
      setWidgetState('ready');
    } catch {
      setWidgetState('unavailable');
    }
  }

  function retryInitialize() {
    if (!(window as TossWindow).TossPayments) {
      window.location.reload();
      return;
    }
    initialized.current = false;
    widgets.current = null;
    const methodsEl = document.getElementById('freestyle-toss-methods');
    const agreementEl = document.getElementById('freestyle-toss-agreement');
    if (methodsEl) methodsEl.innerHTML = '';
    if (agreementEl) agreementEl.innerHTML = '';
    setWidgetState('loading');
    void initialize();
  }

  async function pay() {
    if (!consent || terms === false || busy || widgetState !== 'ready') return;
    setBusy(true);
    setSubmitError(false);
    try {
      const accepted = await fetch(
        `/api/billing/toss/credit-packs/orders/${props.orderId}/consent`,
        {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ consent: true }),
        },
      );
      if (!accepted.ok) throw new Error('consent_failed');

      if (props.kind === 'fake') {
        const res = await fetch('/api/billing/toss/credit-packs/confirm', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: props.orderId, amount: props.amountKrw }),
        });
        const result = (await res.json()) as { ok?: boolean; returnUrl?: string };
        if (!res.ok || !result.ok || !result.returnUrl) throw new Error('confirm_failed');
        window.location.assign(result.returnUrl);
      } else {
        await widgets.current!.requestPayment({
          orderId: props.orderId,
          orderName: props.orderName,
          successUrl: `${window.location.origin}/billing/credit-packs/return?locale=${props.locale}`,
          failUrl: `${window.location.origin}/billing/credit-packs/${props.orderId}?failed=1`,
        });
      }
    } catch {
      setSubmitError(true);
      setBusy(false);
    }
  }

  return (
    <div data-credit-pack-checkout className="mt-8">
      {props.kind !== 'fake' && (
        <Script
          src="https://js.tosspayments.com/v2/standard"
          onReady={() => void initialize()}
          onError={() => setWidgetState('unavailable')}
        />
      )}
      {props.kind !== 'live' && (
        <p className="mb-5 rounded-[12px] border border-[#E4E4E7] bg-[#F4F4F5] p-3 text-xs font-medium text-[#52525B]">
          {props.kind === 'fake'
            ? props.locale === 'ko'
              ? '로컬 결제 테스트 모드입니다. 실제 카드 결제는 발생하지 않습니다.'
              : 'Local test payment mode. No real charge occurs.'
            : props.locale === 'ko'
              ? '테스트 결제 환경입니다.'
              : 'Test payment environment.'}
        </p>
      )}
      <div id="freestyle-toss-methods" />
      <div id="freestyle-toss-agreement" />
      {widgetState === 'loading' && (
        <p role="status" className="py-6 text-sm text-[#71717A]">
          {props.locale === 'ko' ? '결제 수단을 준비하고 있습니다…' : 'Preparing payment methods…'}
        </p>
      )}
      {widgetState === 'unavailable' && (
        <div
          data-credit-pack-widget-error
          className="my-4 rounded-[12px] border border-[#E4E4E7] bg-[#F4F4F5] p-4 text-sm text-[#52525B]"
        >
          <p>
            {props.locale === 'ko'
              ? '결제 수단을 불러오지 못했습니다. 네트워크를 확인한 뒤 다시 불러와 주세요.'
              : 'Could not load payment methods. Check your connection and try reloading.'}
          </p>
          <button
            type="button"
            data-credit-pack-widget-reload
            onClick={retryInitialize}
            className="mt-3 inline-flex min-h-10 items-center rounded-full border border-[#09090B]/20 bg-white px-4 text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#FAFAFA]"
          >
            {props.locale === 'ko' ? '결제 수단 다시 불러오기' : 'Reload payment widget'}
          </button>
        </div>
      )}
      <div className="mt-6 border-t border-[#E4E4E7] pt-6">
        <p className="text-xs leading-relaxed text-[#52525B]">{copy.topupModalValidity}</p>
        <a
          className="mt-2 inline-block text-xs font-medium text-[#09090B] underline"
          href={`/${props.locale}/legal/refund`}
          target="_blank"
          rel="noreferrer"
        >
          {props.locale === 'ko' ? '환불 정책 보기' : 'View refund policy'}
        </a>
        <label className="my-5 flex cursor-pointer items-start gap-3 text-sm leading-relaxed text-[#09090B]">
          <input
            data-credit-pack-consent
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            className="mt-1 h-4 w-4 shrink-0 accent-[#09090B]"
          />
          <span>{copy.topupCheckoutConsent}</span>
        </label>
        {submitError && (
          <p role="alert" className="mb-4 text-sm font-medium text-[#B91C1C]">
            {props.locale === 'ko'
              ? '결제 진행 중 문제가 발생했습니다. 다시 시도해 주세요.'
              : 'Could not complete payment. Please try again.'}
          </p>
        )}
        <button
          data-credit-pack-pay
          type="button"
          onClick={() => void pay()}
          disabled={widgetState !== 'ready' || terms === false || !consent || busy}
          className="w-full rounded-full bg-[#FF58AE] px-6 py-4 text-sm font-semibold text-[#09090B] transition-colors duration-[160ms] hover:bg-[#FF389F] disabled:opacity-40"
        >
          {busy
            ? props.locale === 'ko'
              ? '결제 확인 중…'
              : 'Confirming…'
            : `${formattedAmount} ${props.locale === 'ko' ? '결제하고 충전하기' : 'Pay & Top Up'}`}
        </button>
        <div className="mt-4">
          <a
            href={props.backHref}
            className="text-xs font-medium text-[#52525B] underline underline-offset-4 hover:text-[#09090B]"
          >
            ← {copy.topupCheckoutBack}
          </a>
        </div>
      </div>
    </div>
  );
}
