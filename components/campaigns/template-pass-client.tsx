'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { interpolate } from '@/lib/i18n/format';
import type { CampaignOpsV2Copy } from '@/messages/campaign-ops-v2';

export function TemplatePassClient({
  code,
  styleSlug,
  locale,
  copy,
  signed,
  signedMeta,
}: {
  code: string;
  styleSlug: string;
  locale: 'ko' | 'en';
  copy: CampaignOpsV2Copy['templates']['consumer'];
  signed: { signerName: string; signedAt: string } | null;
  signedMeta: string | null;
}) {
  const router = useRouter();
  const [signerName, setSignerName] = useState(signed?.signerName ?? '');
  const [snsHandle, setSnsHandle] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signerName.trim() || !consent) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/template-passes/${encodeURIComponent(code)}/sign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signerName: signerName.trim(),
          ...(snsHandle.trim() ? { snsHandle: snsHandle.trim() } : {}),
          portraitConsentAccepted: true,
        }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; code?: string } | null;
      if (!res.ok || !data?.ok) {
        setError(data?.code ?? 'error');
        setBusy(false);
        return;
      }
      router.refresh();
    } catch {
      setError('error');
    } finally {
      setBusy(false);
    }
  };

  if (signed) {
    return (
      <section className="mt-8 rounded-2xl border border-[#09090B]/[0.08] p-6" data-template-pass-signed="true">
        <p className="text-xs font-semibold text-[#CC1573]">{copy.receiptBadge}</p>
        {signedMeta ? <p className="mt-2 text-sm text-[#52525B]">{signedMeta}</p> : null}
        <p className="mt-2 text-xs text-[#71717A]">{copy.perSeatNote}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <a
            href={`/${locale}/p/${encodeURIComponent(styleSlug)}?templatePass=${encodeURIComponent(code)}`}
            className="inline-flex min-h-12 items-center justify-center rounded-full bg-[#FF58AE] px-6 text-sm font-semibold text-[#09090B] transition-colors duration-[160ms] hover:bg-[#FF389F]"
            data-template-pass-launch
          >
            {copy.launchGeneratorCta} →
          </a>
        </div>
      </section>
    );
  }

  return (
    <form onSubmit={handleSign} className="mt-8 space-y-5 rounded-xl border border-hairline p-6" data-template-pass-form>
      <label className="block">
        <span className="block text-xs font-medium text-[#52525B]">{copy.signerNameLabel}</span>
        <input
          required
          maxLength={80}
          value={signerName}
          onChange={(e) => setSignerName(e.target.value)}
          className="mt-2 w-full rounded-xl border border-[#E4E4E7] bg-white px-3 py-2 text-sm outline-none transition-colors duration-[160ms] focus:border-[#FF58AE]"
          data-template-pass-signer-name
        />
      </label>

      <label className="block">
        <span className="block text-xs font-medium text-[#52525B]">{copy.snsHandleLabel}</span>
        <input
          maxLength={80}
          value={snsHandle}
          onChange={(e) => setSnsHandle(e.target.value)}
          placeholder="@username"
          className="mt-2 w-full rounded-xl border border-[#E4E4E7] bg-white px-3 py-2 text-sm outline-none transition-colors duration-[160ms] focus:border-[#FF58AE]"
          data-template-pass-handle
        />
      </label>

      <label className="flex items-start gap-3 text-sm leading-relaxed">
        <input
          type="checkbox"
          required
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          className="mt-1"
          data-template-pass-consent
        />
        <span>{copy.portraitConsentLabel}</span>
      </label>

      {error ? (
        <p role="alert" className="text-sm text-accent" data-template-pass-error>
          {interpolate(copy.contractVersion, { version: error })}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={busy || !signerName.trim() || !consent}
        className="inline-flex min-h-12 items-center justify-center rounded-full bg-[#FF58AE] px-6 text-sm font-semibold text-[#09090B] transition-colors duration-[160ms] hover:bg-[#FF389F] disabled:opacity-50"
        data-template-pass-sign-cta
      >
        {busy ? copy.signing : copy.signAndContinueCta} →
      </button>
    </form>
  );
}
