import type { Locale } from '@/lib/i18n/config';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import { brandsHref, campaignsHref } from '@/lib/campaigns/links';
import { personalNavLinks, type PersonalNavKey } from '@/lib/navigation/audience';
import { makerBlogOpen } from '@/lib/posts/flag';
import { templatesHref } from '@/lib/prompts/links';
import { TwingsLogo } from '@/components/brand/twings-mark';
import { LocaleToggle } from '@/components/locale-toggle';
import { AppAccountMenu, AppAudienceSwitch } from './app-account-menu';

function isTabActive(key: PersonalNavKey, rest: string): boolean {
  switch (key) {
    case 'video':
      return rest.startsWith('/video');
    case 'image':
      return rest.startsWith('/image');
    case 'campaigns':
      return rest.startsWith('/campaigns');
    case 'direct':
      return rest.startsWith('/direct');
    case 'blog':
      return rest.startsWith('/blog') || rest.startsWith('/community');
    case 'pricing':
      return rest.startsWith('/pricing');
  }
}

/**
 * Unified top navigation for authenticated personal app routes (`/renders`, `/account`,
 * `/creators/workspace`, `/creators/workspace/formats/*`, `/identity/selfie`), matching `SiteNav`
 * (`비디오 · 이미지 · 캠페인 · Twing Studio · 커뮤니티 · 요금제` + `내 결과물`) so jumping
 * between marketing pages and app routes never changes top-level tabs.
 *
 * `signedIn` is passed by pages that are only reached with a session. It hides the personal | brand
 * switch in the server HTML, and tells the account island to start from the server's own answer
 * about the viewer (provided by the `(app)` layout, `components/app/viewer-session.tsx`) so its
 * first paint is the account, not the sign-in button.
 */
export function AppHeader({
  locale,
  dict,
  rest,
  theme = 'light',
  signedIn,
}: {
  locale: Locale;
  dict: Dictionary;
  rest: string;
  theme?: 'light' | 'dark';
  signedIn?: boolean;
}) {
  const dark = theme === 'dark';
  const signInTarget = rest.startsWith('/') ? rest : '/account';
  const signInHref = `/auth/signin?next=${encodeURIComponent(signInTarget)}&locale=${locale}`;

  const links = personalNavLinks(locale, dict).map((item) => ({
    ...item,
    active: isTabActive(item.key, rest),
  }));

  const mobileLinks: Array<{ href: string; label: string; active: boolean; account?: boolean }> = [
    ...links.map(({ href, label, active }) => ({ href, label, active })),
    { href: '/renders', label: dict.audience.myWork, active: rest.startsWith('/renders') },
    { href: '/account', label: dict.nav.account, active: rest.startsWith('/account'), account: true },
  ];

  const accountLabels = {
    signIn: dict.auth.signIn,
    profile: dict.creatorProfile.publicProfileLink,
    accountSettings: dict.creatorProfile.accountSettingsLink,
    selfie: dict.creatorProfile.facePhotoLink,
    renders: dict.renders.title,
    campaigns: dict.creatorProfile.myCampaignsLink,
    signOut: dict.account.signOut,
    menu: dict.creatorProfile.accountMenu,
    fallbackName: dict.creatorProfile.fallbackName,
    makerStudio: dict.creatorProfile.studioManageLink,
    ...(makerBlogOpen() ? { writePost: dict.creatorProfile.writePostLink } : {}),
  };

  return (
    <header
      data-app-header
      data-theme={theme}
      className={`sticky top-0 z-40 border-b backdrop-blur-[16px] backdrop-saturate-[1.4] ${
        dark
          ? 'border-white/[0.08] bg-[#08080A]/90 text-[#EFEFF1]'
          : 'border-[#09090B]/[0.08] bg-white/88 text-[#09090B]'
      }`}
    >
      <div className="mx-auto flex h-16 max-w-shell items-center justify-between gap-2 px-gutter">
        <div className="flex min-w-0 items-center gap-6 xl:gap-9">
          <a
            href={`/${locale}`}
            className={`flex min-h-10 shrink-0 items-center ${dark ? 'text-[#EFEFF1]' : ''}`}
            title={dict.meta.siteName}
          >
            <TwingsLogo
              size={20}
              className="[&_[data-twings-mark]]:hidden min-[360px]:[&_[data-twings-mark]]:inline-block"
            />
          </a>
          <nav aria-label={dict.nav.primary} className="hidden items-center gap-6 lg:flex xl:gap-7">
            {links.map((link) => (
              <a
                key={link.href}
                href={link.href}
                aria-current={link.active ? 'page' : undefined}
                className={`inline-flex min-h-10 items-center text-[13.5px] tracking-[-0.01em] whitespace-nowrap transition-colors ${
                  link.active
                    ? dark
                      ? 'font-semibold text-[#EFEFF1] underline decoration-2 underline-offset-8'
                      : 'font-semibold text-[#09090B] underline decoration-2 underline-offset-8'
                    : dark
                      ? 'font-medium text-[#EFEFF1]/70 hover:text-[#EFEFF1]'
                      : 'font-medium text-[#52525B] hover:text-[#09090B]'
                }`}
              >
                {link.label}
                {link.key === 'direct' && (
                  <span
                    aria-hidden="true"
                    data-nav-studio-dot
                    className="ml-1.5 inline-block size-1.5 shrink-0 rounded-full bg-accent-pink"
                  />
                )}
              </a>
            ))}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5 lg:gap-3">
          <AppAudienceSwitch
            ariaLabel={dict.audience.label}
            personalHref={`/${locale}`}
            brandHref={brandsHref(locale)}
            personalLabel={dict.audience.personal}
            brandLabel={dict.audience.brand}
            theme={theme}
            {...(signedIn === undefined ? {} : { signedIn })}
          />
          <div className="hidden md:flex">
            <LocaleToggle current={locale} rest={rest} prefixed={false} />
          </div>
          <AppAccountMenu
            labels={accountLabels}
            signInHref={signInHref}
            rendersCurrent={rest.startsWith('/renders')}
            mobileLocaleToggle={<LocaleToggle current={locale} rest={rest} prefixed={false} />}
            theme={theme}
            locale={locale}
            {...(signedIn ? { signedIn: true } : {})}
          />
        </div>
      </div>

      <nav
        aria-label={dict.nav.primary}
        data-app-mobile-nav
        className={`flex scroll-px-3 items-center gap-0.5 overflow-x-auto border-t px-2 pr-4 [scrollbar-width:none] lg:hidden [&::-webkit-scrollbar]:hidden ${
          dark
            ? 'border-white/[0.08] bg-[#08080A]'
            : 'border-[#09090B]/[0.08] bg-white'
        }`}
      >
        {mobileLinks.map((link) => (
          <a
            key={link.href}
            href={link.href}
            aria-current={link.active ? 'page' : undefined}
            data-app-account={link.account ? '' : undefined}
            className={`flex min-h-12 shrink-0 items-center justify-center px-2 text-center text-[11px] whitespace-nowrap aria-[current=page]:border-b-2 aria-[current=page]:font-semibold sm:px-2.5 sm:text-xs ${
              dark
                ? 'text-[#EFEFF1]/65 aria-[current=page]:border-[#EFEFF1] aria-[current=page]:text-[#EFEFF1]'
                : 'text-[#52525B] aria-[current=page]:border-[#09090B] aria-[current=page]:text-[#09090B]'
            }`}
          >
            {link.label}
          </a>
        ))}
      </nav>
    </header>
  );
}
