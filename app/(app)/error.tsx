'use client';

import { startTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useAppErrorCopy } from '@/components/app/error-copy';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { STATIC_ERROR_COPY } from '@/components/app/static-error-copy';

/**
 * The `(app)` group's error boundary (audit P1-3): a failure on a result page, a payment page or
 * the account page used to collapse to `global-error`. The copy comes from the dictionary through
 * the layout's provider (see components/app/error-copy.tsx), never from a client-side dictionary.
 */
export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const provided = useAppErrorCopy();
  const copy = provided ?? { ...STATIC_ERROR_COPY.ko, locale: 'ko', home: null, homeHref: null };

  return (
    <PersonalIdentity>
    <main id="main" data-app-error lang={copy.locale} data-section data-theme="light" className="section min-h-screen">
      <div role="alert" className="audience-shell pt-28 pb-24 lg:pt-36 lg:pb-32">
        <h1 className="audience-title max-w-detail text-[#09090B]">
          {copy.title}
        </h1>
        <p className="mt-6 max-w-detail text-[0.9375rem] leading-relaxed text-[#52525B]">{copy.body}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <button
            type="button"
            data-app-error-retry
            className="inline-flex min-h-12 items-center justify-center rounded-full bg-[#FF58AE] px-6 text-sm font-semibold text-[#09090B] transition-colors duration-[160ms] hover:bg-[#FF389F]"
            onClick={() =>
              // In Next 15 `reset` only re-renders the payload the boundary already has; a failure
              // thrown while rendering on the server needs a fresh server render first.
              startTransition(() => {
                router.refresh();
                reset();
              })
            }
          >
            {copy.retry}
          </button>
          {copy.home && copy.homeHref && (
            <a href={copy.homeHref} className="inline-flex min-h-12 items-center justify-center rounded-full border border-[#E4E4E7] bg-white px-6 text-sm font-medium text-[#09090B] transition-colors duration-[160ms] hover:border-[#D4D4D8] hover:bg-[#F4F4F5]">
              {copy.home} →
            </a>
          )}
        </div>
      </div>
    </main>
    </PersonalIdentity>
  );
}
