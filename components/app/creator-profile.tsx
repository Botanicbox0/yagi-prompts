import type { Dictionary } from '@/lib/i18n/dictionaries';
import type { Locale } from '@/lib/i18n/config';
import { campaignsHref } from '@/lib/campaigns/links';
import { DISPLAY_NAME_MAX, socialLinkHref, type CreatorProfile } from '@/lib/creators/profile';
import { saveCreatorProfile } from '@/app/(app)/account/actions';

export function CreatorProfileCard({
  profile,
  email,
  dict,
  locale,
  feedback,
  theme = 'light',
}: {
  profile: CreatorProfile | null;
  email: string | null;
  dict: Dictionary;
  locale: Locale;
  feedback: unknown;
  theme?: 'light' | 'dark';
}) {
  const t = dict.creatorProfile;
  const name = profile?.displayName ?? t.fallbackName;
  const snsHref = socialLinkHref(profile?.snsUrl ?? null);
  const dark = theme === 'dark';
  return (
    <section
      data-creator-profile
      className={`rounded-[20px] border p-6 sm:p-8 ${
        dark
          ? 'border-[#27272A] bg-[#101013] text-[#EFEFF1]'
          : 'mt-8 max-w-detail border-[#09090B]/[0.08] bg-white'
      }`}
    >
      <div className="flex min-w-0 items-center gap-4">
        <span
          aria-hidden="true"
          className={`relative flex size-14 shrink-0 items-center justify-center rounded-full text-xl font-semibold ${
            dark ? 'bg-[#18181C] text-[#EFEFF1] ring-1 ring-white/10' : 'bg-[#09090B] text-white'
          }`}
        >
          {Array.from(name)[0]?.toUpperCase()}
          <span
            className={`absolute right-0 bottom-0 size-3.5 rounded-full border-2 ${
              dark ? 'border-[#101013] bg-emerald-400' : 'border-white bg-[#FF58AE]'
            }`}
          />
        </span>
        <div className="min-w-0">
          <p data-profile-name className={`break-words text-xl font-semibold ${dark ? 'text-[#EFEFF1]' : 'text-[#09090B]'}`}>
            {name}
          </p>
          <p className={`mt-1 flex items-center gap-1.5 text-xs font-medium ${dark ? 'text-[#A1A1AA]' : 'text-[#52525B]'}`}>
            <span aria-hidden="true" className={`size-1.5 rounded-full ${dark ? 'bg-emerald-400' : 'bg-[#FF58AE]'}`} />
            {t.signedIn}
          </p>
        </div>
      </div>
      <form action={saveCreatorProfile} className={`mt-7 border-t pt-6 ${dark ? 'border-[#27272A]' : 'border-[#09090B]/[0.08]'}`}>
        <label htmlFor="creator-display-name" className={`block text-sm font-medium ${dark ? 'text-[#EFEFF1]' : ''}`}>
          {t.nameLabel}
        </label>
        <div className="mt-2 flex flex-col gap-3 sm:flex-row">
          <input
            id="creator-display-name"
            name="displayName"
            autoComplete="nickname"
            required
            maxLength={DISPLAY_NAME_MAX}
            defaultValue={profile?.displayName ?? ''}
            className={`min-h-12 min-w-0 flex-1 rounded-xl border px-4 outline-none transition-colors duration-[160ms] focus:border-[#FF58AE] ${
              dark ? 'border-[#27272A] bg-[#18181C] text-[#EFEFF1]' : 'border-[#E4E4E7] bg-white'
            }`}
          />
          <button
            type="submit"
            className={`min-h-12 shrink-0 rounded-full px-6 text-sm font-semibold transition-colors duration-[160ms] ${
              dark
                ? 'bg-[#EFEFF1] text-[#08080A] hover:bg-[#D4D4D8]'
                : 'bg-[#09090B] text-white hover:bg-[#27272A]'
            }`}
          >
            {t.saveName}
          </button>
        </div>
        {feedback === 'saved' && <p role="status" className={`mt-3 text-sm ${dark ? 'text-[#FF58AE]' : 'text-accent'}`}>{t.saved}</p>}
        {feedback === 'err' && <p role="alert" className={`mt-3 text-sm ${dark ? 'text-[#FF58AE]' : 'text-accent'}`}>{t.error}</p>}
      </form>
      <div className={`mt-6 border-t pt-6 ${dark ? 'border-[#27272A]' : 'border-hairline'}`}>
        <h2 className="text-sm font-medium">{t.emailLabel}</h2>
        <p className={`mt-2 break-all text-sm ${dark ? 'text-[#EFEFF1]' : ''}`}>{email}</p>
        <p className={`mt-2 text-sm ${dark ? 'text-[#A1A1AA]' : 'opacity-60'}`}>{t.emailHint}</p>
      </div>
      <div data-creator-sns className={`mt-6 border-t pt-6 ${dark ? 'border-[#27272A]' : 'border-hairline'}`}>
        <h2 className="text-sm font-medium">{t.snsTitle}</h2>
        {snsHref ? (
          <>
            <a href={snsHref} target="_blank" rel="noopener noreferrer" className={`mt-2 block break-all text-sm underline underline-offset-4 ${dark ? 'text-[#FF58AE]' : 'text-accent'}`}>
              {snsHref} ↗
            </a>
            <p className={`mt-2 text-sm ${dark ? 'text-[#A1A1AA]' : 'opacity-60'}`}>{t.snsHint}</p>
          </>
        ) : (
          <p data-profile-no-sns className={`mt-2 text-sm leading-relaxed ${dark ? 'text-[#A1A1AA]' : 'opacity-60'}`}>
            {t.snsEmpty}
          </p>
        )}
        <a href={campaignsHref(locale)} className={`mt-4 inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4 ${dark ? 'text-[#EFEFF1]' : ''}`}>
          {t.campaignCta} ↗
        </a>
      </div>
    </section>
  );
}
