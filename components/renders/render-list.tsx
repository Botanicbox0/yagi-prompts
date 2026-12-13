import type { Locale } from '@/lib/i18n/config';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import { formatDate } from '@/lib/i18n/format';
import type { RenderView } from '@/lib/renders/service';
import { renderHref } from '@/lib/renders/share';
import { TextSwap } from '@/components/ui/text-swap';

/**
 * One row per render — the owner's list on `/renders` and the last few on `/account`. A row is
 * its status, the template, the date, and the way in; nothing about how it was made.
 */
export function RenderList({
  items,
  locale,
  dict,
  theme = 'light',
}: {
  items: RenderView[];
  locale: Locale;
  dict: Dictionary;
  theme?: 'light' | 'dark';
}) {
  const r = dict.renders;
  const dark = theme === 'dark';
  return (
    <ul data-render-list className={`flex flex-col divide-y border-y ${dark ? 'divide-[#27272A] border-[#27272A]' : 'divide-hairline border-hairline'}`}>
      {items.map(({ job, templateTitle, templateTitleKo }) => {
        const title = locale === 'ko' && templateTitleKo ? templateTitleKo : templateTitle;
        return (
          <li key={job.id} data-render-row={job.id} data-status={job.status} className="flex flex-wrap items-center justify-between gap-4 py-4">
            <div className="min-w-0">
              <a href={renderHref(job.id)} className={`text-base font-semibold tracking-[-0.015em] hover:underline ${dark ? 'text-[#EFEFF1]' : 'text-[#09090B]'}`}>
                {title}
              </a>
              <p className={`mt-1 text-xs tabular-nums ${dark ? 'text-[#A1A1AA]' : 'text-[#71717A]'}`}>
                {dict.nav[job.medium]} · {job.aspect} · {formatDate(job.createdAt, locale) ?? ''}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span
                data-render-status={job.status}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  job.status === 'succeeded'
                    ? dark
                      ? 'bg-[#EFEFF1] text-[#08080A]'
                      : 'bg-[#09090B] text-white'
                    : job.status === 'failed'
                      ? dark
                        ? 'border border-[#3F3F46] text-[#A1A1AA]'
                        : 'border border-[#09090B]/20 text-[#52525B]'
                      : 'bg-[#FFE0F1] text-[#09090B]'
                }`}
              >
                {r.status[job.status]}
              </span>
              <a href={renderHref(job.id)} className={`text-xs font-semibold hover:underline ${dark ? 'text-[#EFEFF1]' : 'text-[#09090B]'}`}>
                <TextSwap>{r.open} →</TextSwap>
              </a>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
