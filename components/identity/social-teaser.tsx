import type { Dictionary } from '@/messages/en';
import { SOCIAL_PATH } from '@/lib/influencers/rules';
import type { SocialAccountView } from '@/lib/influencers/service';

type Copy = Dictionary['social'];

/** The one-line door to `/identity/social` above a campaign list (§17.2): quiet, never a modal. */
export function SocialTeaser({ copy }: { copy: Copy }) {
  return (
    <p data-social-teaser className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-hairline bg-white px-4 py-3 text-sm">
      <span className="min-w-0 flex-1 leading-relaxed">{copy.teaser}</span>
      <a href={SOCIAL_PATH} className="inline-flex min-h-11 items-center font-semibold text-accent underline-offset-4 hover:underline">{copy.teaserCta} →</a>
    </p>
  );
}

/** `/account`'s "SNS 연결" card: where the member stands, and the way to the page. */
export function SocialAccountCard({
  copy,
  influencer,
  items,
  theme = 'light',
}: {
  copy: Copy;
  influencer: boolean;
  items: SocialAccountView[];
  theme?: 'light' | 'dark';
}) {
  const checking = items.some(item => item.state === 'checking');
  const line = influencer ? copy.accountInfluencer : checking ? copy.accountChecking : copy.accountBody;
  const dark = theme === 'dark';
  return (
    <section
      data-social-account
      data-influencer={influencer ? 'true' : 'false'}
      aria-labelledby="account-social-title"
      className={dark ? 'rounded-[20px] border border-[#27272A] bg-[#101013] p-5 sm:p-6' : 'mt-6 max-w-detail rounded-3xl border border-hairline bg-white p-5 sm:p-6'}
    >
      <h2 id="account-social-title" className="text-base font-semibold">{copy.accountTitle}</h2>
      <p className={['mt-2 text-sm leading-relaxed', influencer ? 'font-medium text-accent' : dark ? 'text-[#A1A1AA]' : 'opacity-70'].join(' ')}>{line}</p>
      {items.length ? (
        <ul role="list" className="mt-3 flex flex-wrap gap-2">
          {items.map(item => (
            <li key={item.id} className={`rounded-full border px-3 py-1 text-xs ${dark ? 'border-[#27272A] bg-[#18181C] text-[#EFEFF1]' : 'border-hairline'}`}>
              {copy.platforms[item.platform]} @{item.handle} · {copy.state[item.state]}
            </li>
          ))}
        </ul>
      ) : null}
      <a
        href={SOCIAL_PATH}
        data-social-account-link
        className={`mt-4 inline-flex min-h-11 items-center rounded-full px-5 text-sm font-semibold transition-colors duration-[160ms] ${
          dark ? 'bg-[#EFEFF1] text-[#08080A] hover:bg-[#D4D4D8]' : 'bg-[#09090B] text-white hover:bg-[#27272A]'
        }`}
      >
        {items.length ? copy.accountManage : copy.accountCta} →
      </a>
    </section>
  );
}
