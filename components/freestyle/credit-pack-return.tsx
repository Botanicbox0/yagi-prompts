'use client';

import { useEffect, useRef, useState } from 'react';
import type { Locale } from '@/lib/i18n/config';
import { getFreestyleCopy } from '@/messages/freestyle-studio';

const ORDER_ID_RE = /^[0-9a-f-]{36}$/i;

export function CreditPackReturn({ locale }: { locale: Locale }) {
  const copy = getFreestyleCopy(locale);
  const started = useRef(false);
  const [status, setStatus] = useState<'confirming' | 'error'>('confirming');
  const [orderId, setOrderId] = useState('');

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const p = new URLSearchParams(window.location.search);
    const id = p.get('orderId') ?? '';
    const paymentKey = p.get('paymentKey') ?? '';
    const amount = Number(p.get('amount'));
    if (!ORDER_ID_RE.test(id)) {
      setStatus('error');
      return;
    }
    setOrderId(id);
    window.history.replaceState(null, '', window.location.pathname);

    void fetch('/api/billing/toss/credit-packs/confirm', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId: id, paymentKey, amount }),
    })
      .then(async (res) => {
        if (res.status === 401) {
          window.location.replace(`/auth/signin?next=${encodeURIComponent(`/${locale}/direct`)}`);
          return;
        }
        const data = (await res.json()) as { ok?: boolean; returnUrl?: string };
        if (res.ok && data.ok && typeof data.returnUrl === 'string') {
          window.location.replace(data.returnUrl);
        } else {
          window.location.replace(`/billing/credit-packs/${id}?failed=1`);
        }
      })
      .catch(() => {
        setStatus('error');
      });
  }, [locale]);

  return (
    <div data-credit-pack-return className="rounded-[16px] border border-[#E4E4E7] bg-[#F4F4F5] p-8">
      <h1 className="text-2xl font-bold text-[#09090B]">
        {status === 'confirming'
          ? locale === 'ko'
            ? '크레딧 충전을 확인하고 있습니다…'
            : 'Confirming your credit top-up…'
          : locale === 'ko'
            ? '결제 확인에 실패했습니다.'
            : 'Could not confirm payment.'}
      </h1>
      <p className="mt-3 text-sm text-[#52525B]">{copy.topupCheckoutSubtitle}</p>
      <div className="mt-6 flex flex-wrap gap-4">
        {orderId && (
          <a
            href={`/billing/credit-packs/${orderId}`}
            className="text-sm font-medium text-[#09090B] underline"
          >
            {locale === 'ko' ? '결제 상태로 돌아가기' : 'Back to order status'}
          </a>
        )}
        <a href={`/${locale}/direct`} className="text-sm font-medium text-[#09090B] underline">
          {copy.topupCheckoutBack}
        </a>
      </div>
    </div>
  );
}
