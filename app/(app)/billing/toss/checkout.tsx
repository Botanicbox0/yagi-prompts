'use client';
import Script from 'next/script';
import { useRef, useState } from 'react';
import type { getDictionary } from '@/lib/i18n/dictionaries';
import { formatKrw } from '@/lib/i18n/format';

type Copy = ReturnType<typeof getDictionary>['billing']['toss'];
interface Widgets {
  setAmount(input: { currency: string; value: number }): Promise<void>;
  renderPaymentMethods(input: { selector: string }): Promise<unknown>;
  renderAgreement(input: {
    selector: string;
  }): Promise<{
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

export function TossCheckout(props: {
  id: string;
  amount: number;
  name: string;
  customerKey: string;
  clientKey: string | null;
  kind: string;
  locale: string;
  copy: Copy;
}) {
  const { copy: c } = props;
  const widgets = useRef<Widgets | null>(null);
  const initialized = useRef(false);
  const [widgetState, setWidgetState] = useState<'loading' | 'ready' | 'unavailable'>(
    props.kind === 'fake' ? 'ready' : 'loading',
  );
  // The SDK may render preselected terms before the change listener is attached.
  // Until a change arrives, requestPayment itself validates its current agreement state.
  const [terms, setTerms] = useState<boolean | null>(
    props.kind === 'fake' ? true : null,
  );
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState(false);
  const amount = formatKrw(props.amount, props.locale);
  async function initialize() {
    if (initialized.current) return;
    initialized.current = true;
    try {
      const init = (window as TossWindow).TossPayments;
      if (!init || !props.clientKey) throw new Error();
      const w = init(props.clientKey).widgets({
        customerKey: props.customerKey,
      });
      widgets.current = w;
      await w.setAmount({ currency: 'KRW', value: props.amount });
      await w.renderPaymentMethods({ selector: '#toss-methods' });
      const a = await w.renderAgreement({ selector: '#toss-agreement' });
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
    const methodsEl = document.getElementById('toss-methods');
    const agreementEl = document.getElementById('toss-agreement');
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
      const accepted = await fetch(`/api/billing/toss/orders/${props.id}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ consent: true }),
      });
      if (!accepted.ok) throw new Error();
      if (props.kind === 'fake') {
        const response = await fetch('/api/billing/toss/confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: props.id, amount: props.amount }),
        });
        const result = await response.json();
        if (!response.ok || !result.ok) throw new Error();
        window.location.assign(result.href);
      } else {
        await widgets.current!.requestPayment({
          orderId: props.id,
          orderName: props.name,
          successUrl: `${window.location.origin}/billing/toss/return?locale=${props.locale}`,
          failUrl: `${window.location.origin}/billing/toss/${props.id}?failed=1`,
        });
      }
    } catch {
      setSubmitError(true);
      setBusy(false);
    }
  }
  return (
    <div data-toss-checkout className="mt-8">
      {props.kind !== 'fake' && (
        <Script
          src="https://js.tosspayments.com/v2/standard"
          onReady={() => void initialize()}
          onError={() => setWidgetState('unavailable')}
        />
      )}
      {props.kind !== 'live' && (
        <p className="mb-5 border border-accent p-3 text-sm text-accent">
          {props.kind === 'fake' ? c.fake : c.test}
        </p>
      )}
      <div id="toss-methods" />
      <div id="toss-agreement" />
      {widgetState === 'loading' && (
        <p role="status" className="py-6">
          {c.preparing}
        </p>
      )}
      {widgetState === 'unavailable' && (
        <div
          data-toss-widget-error
          className="my-4 rounded-xl border border-[#E4E4E7] bg-[#F4F4F5] p-4 text-sm text-[#52525B]"
        >
          <p>{c.widgetLoadError}</p>
          <button
            type="button"
            data-toss-widget-reload
            onClick={retryInitialize}
            className="mt-3 inline-flex min-h-10 items-center rounded-full border border-[#09090B]/20 bg-white px-4 text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#FAFAFA]"
          >
            {c.reloadWidget}
          </button>
        </div>
      )}
      <div className="mt-6 border-t border-hairline pt-6">
        <p
          data-withdrawal-notice
          className="text-sm leading-relaxed opacity-70"
        >
          {c.notice}
        </p>
        <a
          className="mt-3 inline-block text-sm underline"
          href={`/${props.locale}/legal/refund`}
          target="_blank"
          rel="noreferrer"
        >
          {c.refundPolicy}
        </a>
        <label className="my-6 flex cursor-pointer items-start gap-3 text-sm leading-relaxed">
          <input
            data-toss-consent
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            className="mt-1 h-5 w-5 shrink-0 accent-black"
          />
          <span>{c.consent}</span>
        </label>
        {submitError && (
          <p role="alert" className="mb-4 text-sm text-red-700">
            {c.error}
          </p>
        )}
        <button
          data-toss-pay
          type="button"
          onClick={() => void pay()}
          disabled={widgetState !== 'ready' || terms === false || !consent || busy}
          className="w-full rounded-full bg-black px-6 py-4 font-semibold text-white disabled:opacity-35"
        >
          {busy ? c.confirming : c.pay.replace('{amount}', amount)}
        </button>
      </div>
    </div>
  );
}
