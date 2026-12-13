import type { Locale } from '@/lib/i18n/config';
import type { Dictionary } from '@/lib/i18n/dictionaries';
import { brandsHref, campaignsHref } from '@/lib/campaigns/links';
import { personalNavLinks, type PersonalNavKey } from '@/lib/navigation/audience';
import { makerBlogOpen } from '@/lib/posts/flag';
import { templatesHref } from '@/lib/prompts/links';
import { TwingsLogo } from '@/components/brand/twings-mark';
import { LocaleToggle } from '@/components/locale-toggle';
import { AppAccountMenu } from './app-account-menu';

function isTabActive(key: PersonalNavKey, rest: string): boolean {
  switch (key) {
    case 'video':
      return rest.startsWith('/video');
    case 'image':
      return rest.startsWith('/image');
    case 'campaigns':
      return rest.startsWith('/campaigns');
    case 'direct':
      return rest.startsWith('/direct') || rest.startsWith('/creators');
    case 'blog':
      return rest.startsWith('/blog');
    case 'pricing':
      return rest.startsWith('/pricing');
  }
}

/**
 * Unified top navigation for authenticated personal app routes (`/renders`, `/account`,
 * `/creators/workspace`, `/creators/workspace/formats/*`, `/identity/selfie`), matching `SiteNav`
 * (`비디오 · 이미지 · 캠페인 · Twing Studio · 커뮤니티 · 요금제` + `내 결과물`) so jumping
 * between marketing pages and app routes never changes top-level tabs.
 */
export function AppHeader({ locale, dict, rest }: { locale: Locale; dict: Dictionary; rest: string }) {
  const signInTarget = rest.startsWith('/') ? rest : '/account';
  const signInHref = `/auth/signin?next=${encodeURIComponent(signInTarget)}&locale=${locale}`;

  const links = personalNavLinks(locale, dict).map((item) => ({
    ...item,
    active: isTabActive(item.key, rest),
  }));

  const mobileLinks = [
    { href: templatesHref(locale, 'video'), label: dict.nav.video, active: rest.startsWith('/video') },
    { href: templatesHref(locale, 'image'), label: dict.nav.image, active: rest.startsWith('/image') },
    { href: campaignsHref(locale), label: dict.nav.campaigns, active: rest.startsWith('/campaigns') },
    { href: `/${locale}/direct`, label: dict.nav.direct, active: rest.startsWith('/direct') || rest.startsWith('/creators') },
    { href: '/renders', label: dict.audience.myWork, active: rest.startsWith('/renders') },
    { href: '/account', label: dict.nav.account, active: rest.startsWith('/account'), account: true },
  ];

  const accountLabels = {
    signIn: dict.auth.signIn,
    profile: dict.creatorProfile.profileLink,
    selfie: dict.nav.mySelfie,
    renders: dict.renders.title,
    campaigns: dict.campaigns.myCampaigns,
    signOut: dict.account.signOut,
    menu: dict.creatorProfile.accountMenu,
    fallbackName: dict.creatorProfile.fallbackName,
    makerStudio: dict.creatorProgram.workspaceTitle,
    ...(makerBlogOpen() ? { writePost: dict.makerBlog.navWrite } : {}),
  };

  return (
    <header
      data-app-header
      data-theme="light"
      className="sticky top-0 z-40 border-b border-[#09090B]/[0.08] bg-white/88 text-[#09090B] backdrop-blur-[16px] backdrop-saturate-[1.4]"
    >
      <div className="mx-auto flex h-16 max-w-shell items-center justify-between px-gutter">
        <div className="flex min-w-0 items-center gap-2 min-[360px]:gap-3 sm:gap-5">
          <a href={`/${locale}`} className="flex min-h-10 shrink-0 items-center" title={dict.meta.siteName}>
            <TwingsLogo
              size={16}
              className="[&_[data-twings-mark]]:hidden min-[360px]:[&_[data-twings-mark]]:inline-block"
            />
          </a>
          <div
            role="group"
            aria-label={dict.audience.label}
            data-audience-switch
            className="flex shrink-0 items-center gap-0.5 rounded-full bg-[#F4F4F5] p-1 text-[0.6875rem] font-semibold sm:text-xs"
          >
            <a
              href={`/${locale}`}
              aria-current="page"
              data-audience="creator"
              className="inline-flex h-8 min-h-8 items-center justify-center rounded-full bg-[#09090B] px-3 text-white transition-colors sm:px-3.5"
            >
              {dict.audience.personal}
            </a>
            <a
              href={brandsHref(locale)}
              data-audience="brand"
              className="inline-flex h-8 min-h-8 items-center justify-center rounded-full px-3 text-[#71717A] transition-colors hover:text-[#09090B] sm:px-3.5"
            >
              {dict.audience.brand}
            </a>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3 lg:gap-4">
          <nav aria-label={dict.nav.primary} className="hidden items-center gap-5 lg:flex">
            {links.map((link) => (
              <a
                key={link.href}
                href={link.href}
                aria-current={link.active ? 'page' : undefined}
                className={`inline-flex min-h-10 items-center text-xs transition-colors ${
                  link.active
                    ? 'font-semibold text-[#09090B] underline decoration-2 underline-offset-8'
                    : 'font-medium text-[#52525B] hover:text-[#09090B]'
                }`}
              >
                {link.label}
              </a>
            ))}
          </nav>
          <div className="hidden md:flex">
            <LocaleToggle current={locale} rest={rest} prefixed={false} />
          </div>
          <AppAccountMenu
            labels={accountLabels}
            signInHref={signInHref}
            rendersCurrent={rest.startsWith('/renders')}
            mobileLocaleToggle={<LocaleToggle current={locale} rest={rest} prefixed={false} />}
          />
        </div>
      </div>

      <nav
        aria-label={dict.nav.primary}
        data-app-mobile-nav
        className="flex scroll-px-3 items-center gap-0.5 overflow-x-auto border-t border-[#09090B]/[0.08] bg-white px-2 pr-4 [scrollbar-width:none] lg:hidden [&::-webkit-scrollbar]:hidden"
      >
        {mobileLinks.map((link) => (
          <a
            key={link.href}
            href={link.href}
            aria-current={link.active ? 'page' : undefined}
            data-app-account={link.account ? '' : undefined}
            className="flex min-h-12 shrink-0 items-center justify-center px-2 text-center text-[11px] whitespace-nowrap text-[#52525B] aria-[current=page]:border-b-2 aria-[current=page]:border-[#09090B] aria-[current=page]:font-semibold aria-[current=page]:text-[#09090B] sm:px-2.5 sm:text-xs"
          >
            {link.label}
          </a>
        ))}
      </nav>
    </header>
  );
}
