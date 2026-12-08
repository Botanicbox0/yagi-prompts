import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { PromptDetailMedia } from '@/components/prompts/detail-media';
import { isVideoStyle, ResolutionPicker, TwingsStudio, type StudioLabels, type StudioLive, type StudioStyle } from '@/components/twings/studio';

/**
 * The studio as MARKUP — the first render, before any interaction. What it says to someone who
 * has not uploaded anything yet is the whole first impression, and it is static HTML.
 *
 * Founder, 2026-09-11: there is no demo any more. The static page every visitor gets is a neutral
 * skeleton (docs/PLATFORM-2.0.md §3.2-2); the access call then settles it — closed (payment opens
 * soon, leave your email), signed out (sign in to make it), or the make loop for a viewer it admits.
 */

const dict = getDictionary('en');
const labels: StudioLabels = {
  stepPhoto: dict.studio.stepPhoto,
  stepStyle: dict.studio.stepStyle,
  stepPay: dict.studio.stepPay,
  stepResult: dict.studio.stepResult,
  dropZone: dict.studio.dropZone,
  dropHint: dict.studio.dropHint,
  changePhoto: dict.studio.changePhoto,
  chooseStyle: dict.studio.chooseStyle,
  payCta: dict.studio.payCta,
  payNote: dict.studio.payNote,
  closedTitle: dict.studio.closedTitle,
  closedBody: dict.studio.closedBody,
  closedCta: dict.studio.closedCta,
  closedDone: dict.studio.closedDone,
  runtimeLabel: dict.studio.runtimeLabel,
  needPhoto: dict.studio.needPhoto,
  noStyles: dict.studio.noStyles,
  moreTemplates: dict.studio.moreTemplates,
  aspectLabel: dict.studio.aspectLabel,
  pending: dict.studio.pending,
};

const live: StudioLive = {
  endpoint: '/api/renders',
  accessEndpoint: '/api/renders/access',
  interestEndpoint: '/api/notify/interest',
  template: 'seoul-90s',
  locale: 'en',
  signinHref: '/auth/signin?next=%2Fen%2Ft%2Fseoul-90s',
  identityHref: '/identity/verify',
  labels: {
    badge: dict.renders.studio.badge,
    operatorBadge: dict.renders.studio.operatorBadge,
    freeCta: dict.renders.studio.freeCta,
    submitting: dict.renders.studio.submitting,
    identityNotice: dict.renders.studio.identityNotice,
    identityPending: dict.renders.studio.identityPending,
    identityCta: dict.renders.studio.identityCta,
    errors: dict.renders.studio.errors,
  },
};

const styles: StudioStyle[] = [
  {
    id: 'seoul-90s',
    title: '90s Seoul Interview',
    price: '$4',
    runtime: '15',
    blurb: '1994 Seoul, shot on Betacam',
    posterSrc: '/p.jpg',
    videoSrc: '/v.mp4',
    moreHref: '/en/video',
    aspects: [
      { id: '9:16', label: '9:16 · Reels & stories' },
      { id: '16:9', label: '16:9 · Landscape' },
    ],
    defaultAspect: '9:16',
  },
];

describe('the studio as every visitor first sees it — a neutral skeleton, never a guess', () => {
  const html = renderToStaticMarkup(<TwingsStudio styles={styles} labels={labels} initialStyleId="seoul-90s" live={live} />);

  // docs/PLATFORM-2.0.md §3.1: the static page used to paint "closed" and then flip once the access
  // call answered. Until it answers, the studio draws only where the photo and the button will be.
  it('draws photo and button placeholders, busy, with a spoken status', () => {
    expect(html).toContain('data-phase="pending"');
    expect(html).toContain('data-studio-pending');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain(dict.studio.pending);
  });

  it('commits to nothing before the answer: not closed, not signed out, no pay button', () => {
    expect(html).not.toContain('data-studio-closed');
    expect(html).not.toContain('data-studio-signed-out');
    expect(html).not.toContain('data-pay-cta');
    expect(html).not.toContain('data-demo-badge');
    expect(html).not.toContain('progressbar');
  });

  it('still names the shape the page chose, so the sweep can find the one-style studio', () => {
    expect(html).toContain('data-single="true"');
  });
});

describe('the studio once the access call says the shop is closed', () => {
  const html = renderToStaticMarkup(<TwingsStudio styles={styles} labels={labels} initialStyleId="seoul-90s" live={live} initialAccess={{ open: false, live: false, signedIn: false }} />);

  it('says generation opens soon and offers the one thing it can: an email that day', () => {
    expect(html).toContain('data-phase="closed"');
    expect(html).toContain('data-studio-closed');
    expect(html).toContain(dict.studio.closedTitle);
    expect(html).toContain(dict.studio.closedBody);
    expect(html).toMatch(/data-studio-interest="open"/);
    expect(html).toContain(dict.studio.closedCta);
  });

  it('carries no demo, no fake progress and no sleeping pay button', () => {
    expect(html).not.toContain('data-demo-badge');
    expect(html).not.toContain('data-pay-cta');
    expect(html).not.toContain('progressbar');
    expect(html).not.toContain('Demo');
  });
});

describe('the studio for a signed-out reader while the shop is open', () => {
  const html = renderToStaticMarkup(<TwingsStudio styles={styles} labels={{ ...labels, signedOutBody: dict.studio.signedOutBody, signedOutCta: dict.studio.signedOutCta, photoExamples: dict.studio.photoExamples }} initialStyleId="seoul-90s" live={live} initialAccess={{ open: true, live: false, signedIn: false }} />);

  it('shows three photo examples, one line and one sign-in button — no black drop zone, no second title', () => {
    expect(html).toContain('data-phase="signed-out"');
    expect(html.match(/data-studio-photo-example=/g)).toHaveLength(3);
    for (const example of Object.values(dict.studio.photoExamples)) expect(html).toContain(example);
    expect(html).toContain('/images/portrait-guide/');
    expect(html).toContain(dict.studio.signedOutBody);
    expect(html.match(/data-studio-signin/g)).toHaveLength(1);
    expect(html).toContain(`href="${live.signinHref}"`);
    expect(html).not.toContain('data-selfie-uploader');
    expect(html).not.toContain('Put your face in this scene.');
  });
});

describe('the studio without a live loop at all (the catalogue shape)', () => {
  it('is closed too — there is no third mode', () => {
    const html = renderToStaticMarkup(<TwingsStudio styles={styles} labels={labels} />);
    expect(html).toContain('data-phase="closed"');
    // No endpoint to post to: the button exists for the copy, but cannot promise anything.
    expect(html).toMatch(/data-studio-interest="open"[^>]*disabled=""/);
  });
});

/** Founder 2026-11-24: genre words ("cinematic · MV") say nothing about a video template. */
describe('the style picker card', () => {
  const image: StudioStyle = { ...styles[0]!, id: 'window-portrait', title: 'Window portrait', runtime: '0', blurb: 'Portrait · Editorial', videoSrc: null };
  const html = renderToStaticMarkup(
    <TwingsStudio styles={[styles[0]!, image]} labels={labels} live={live} initialAccess={{ open: true, live: true, signedIn: true }} />,
  );

  it('leaves the genre words off a video template and keeps the rest of the line', () => {
    expect(html).toContain('90s Seoul Interview');
    expect(html).not.toContain(styles[0]!.blurb);
    expect(html).toContain(labels.runtimeLabel.replace('{seconds}', '15'));
  });

  it('still names an image template with its words', () => {
    expect(html).toContain('Portrait · Editorial');
  });

  it('says no length for a style without one, never "0 s"', () => {
    const option = (markup: string, id: string) => {
      const start = markup.indexOf(`data-style-option="${id}"`);
      return markup.slice(start, markup.indexOf('</button>', start));
    };
    expect(option(html, 'window-portrait')).not.toContain('opacity-45');
    expect(option(html, styles[0]!.id)).toContain(labels.runtimeLabel.replace('{seconds}', '15'));
    const unknown = renderToStaticMarkup(
      <TwingsStudio styles={[{ ...styles[0]!, runtime: '' }, image]} labels={labels} live={live} initialAccess={{ open: true, live: true, signedIn: true }} />,
    );
    expect(option(unknown, styles[0]!.id)).not.toContain('opacity-45');
  });

  it('tells the two apart by the example film or the length', () => {
    expect(isVideoStyle({ videoSrc: '/v.mp4', runtime: '0' })).toBe(true);
    expect(isVideoStyle({ videoSrc: null, runtime: '10' })).toBe(true);
    expect(isVideoStyle({ videoSrc: null, runtime: '0' })).toBe(false);
  });
});

describe('the studio with no scene to sell', () => {
  it('closes politely instead of rendering an empty grid and a dead button', () => {
    const html = renderToStaticMarkup(<TwingsStudio styles={[]} labels={labels} />);
    expect(html).toContain('data-phase="empty"');
    expect(html).toContain(dict.studio.noStyles);
    expect(html).not.toContain('data-pay-cta');
    expect(html).not.toContain('data-style-option');
  });
});

describe('the resolution choice (docs/CREATOR-RESOLUTION.md)', () => {
  const options = [
    { id: '720p', price: '5,900원' },
    { id: '1080p', price: '11,900원' },
  ];
  for (const locale of ['ko', 'en'] as const) {
    it(`offers 720p as the pressed default and 1080p with its own price (${locale})`, () => {
      const d = getDictionary(locale).studio;
      const html = renderToStaticMarkup(
        <ResolutionPicker options={options} selected={null} onSelect={() => {}} labels={{ resolutionLabel: d.resolutionLabel, resolutionDefault: d.resolutionDefault, resolutionNote: d.resolutionNote }} />,
      );
      expect(html).toContain('data-resolution-picker');
      expect(html).toMatch(/data-resolution-option="720p" aria-pressed="true"/);
      expect(html).toMatch(/data-resolution-option="1080p" aria-pressed="false"/);
      expect(html).toContain(`720p · ${d.resolutionDefault}`);
      expect(html).toContain('11,900원');
      expect(html).toContain(d.resolutionLabel);
      expect(html).toContain(d.resolutionNote);
    });
  }

  it('marks an explicit 1080p choice as pressed', () => {
    const html = renderToStaticMarkup(<ResolutionPicker options={options} selected="1080p" onSelect={() => {}} labels={{}} />);
    expect(html).toMatch(/data-resolution-option="1080p" aria-pressed="true"/);
  });

  it('shows no choice for a template that sells only 720p, and none on the closed page', () => {
    expect(renderToStaticMarkup(<ResolutionPicker options={[options[0]!]} selected={null} onSelect={() => {}} labels={{}} />)).toBe('');
    const closed = renderToStaticMarkup(<TwingsStudio styles={[{ ...styles[0]!, resolutions: options }]} labels={labels} initialStyleId="seoul-90s" live={live} initialAccess={{ open: false, live: false, signedIn: false }} />);
    expect(closed).not.toContain('data-resolution-picker');
  });
});

describe('PromptDetailMedia hero video', () => {
  const controls = { play: '재생', pause: '일시정지', unmute: '소리 켜기', mute: '소리 끄기' };

  it('renders poster-first muted loop with preload=none, no native controls, and its own two controls', () => {
    const html = renderToStaticMarkup(
      <PromptDetailMedia
        poster={{ src: '/poster.jpg', mime: 'image/jpeg', w: 1280, h: 720 }}
        video={{ src: '/clip.mp4', mime: 'video/mp4', w: 1280, h: 720 }}
        alt="Result"
        aspect="16:9"
        controls={controls}
        fallback={null}
      />,
    );
    expect(html).toContain('preload="none"');
    expect(html).toContain('muted=""');
    expect(html).toContain('loop=""');
    expect(html).toContain('playsInline=""');
    expect(html).not.toContain('controls=');
    expect(html).toContain('data-detail-sound="muted"');
    expect(html).toContain('소리 켜기');
  });

  it('can always be paused or played (WCAG 2.2.2), labelled from the dictionary', () => {
    const html = renderToStaticMarkup(
      <PromptDetailMedia
        poster={{ src: '/poster.jpg', mime: 'image/jpeg' }}
        video={{ src: '/clip.mp4', mime: 'video/mp4' }}
        alt="Result"
        aspect="9:16"
        controls={{ play: 'Play', pause: 'Pause', unmute: 'Sound on', mute: 'Sound off' }}
        fallback={null}
      />,
    );
    // Nothing plays before the client arms it, so the server offers the play control.
    expect(html).toContain('data-detail-playback="paused"');
    expect(html).toContain('aria-label="Play"');
    expect(html).toContain('Sound on');
    expect(html).not.toMatch(/[가-힣]/);
  });

  it('shows the poster alone when there is no clip, with no controls', () => {
    const html = renderToStaticMarkup(
      <PromptDetailMedia poster={{ src: '/poster.jpg', mime: 'image/jpeg' }} video={null} alt="Result" aspect="16:9" controls={controls} fallback={null} />,
    );
    expect(html).toContain('/poster.jpg');
    expect(html).not.toContain('data-detail-playback');
    expect(html).not.toContain('data-detail-sound');
  });
});

// docs/CAST-CATEGORIES.md §3 — the make card asks for the photos this template takes, and only those.
describe('the studio for pet and couple templates (live, signed in)', () => {
  const castLive: StudioLive = { ...live, cast: dict.cast.photo };
  const render = (castInputs: StudioStyle['castInputs']) => renderToStaticMarkup(
    <TwingsStudio styles={[{ ...styles[0]!, castInputs }]} labels={labels} initialStyleId="seoul-90s" live={castLive} initialAccess={{ open: true, live: true, signedIn: true }} />,
  );

  it('a pet-only template asks for the pet photo and never for a selfie', () => {
    const html = render({ selfie: false, pet: true, partner: false });
    expect(html).toContain('data-cast-photo="pet"');
    expect(html).toContain('data-cast-photo-tips');
    expect(html).not.toContain('data-selfie-panel');
    expect(html).toMatch(/<button[^>]*data-pay-cta[^>]*disabled=""/);
    expect(html).toContain(dict.cast.photo.needPet);
  });

  it('a person + pet template asks for the selfie and the pet', () => {
    const html = render({ selfie: true, pet: true, partner: false });
    expect(html).toContain('data-selfie-panel');
    expect(html).toContain('data-cast-photo="pet"');
    expect(html).not.toContain('data-cast-photo="partner"');
  });

  it('a couple template asks for the partner photo with one plain confirmation', () => {
    const html = render({ selfie: true, pet: false, partner: true });
    expect(html).toContain('data-cast-photo="partner"');
    expect(html).toContain('data-partner-consent');
    expect(html).toContain(dict.cast.photo.partnerConsent);
  });

  it('a solo template is exactly as before: no cast fields', () => {
    const html = render(undefined);
    expect(html).not.toContain('data-cast-photo');
    expect(html).toContain('data-selfie-panel');
  });
});

/** docs/PERSONAL-STUDIO.md §3.4.9 (S2): the parts card sits on the make card, outside the folding panel, above the button. */
describe('the make card on a template that declares its parts', () => {
  const e = dict.editSheet;
  const parts: NonNullable<StudioLive['parts']> = {
    rows: [
      { key: 'prop', state: 'locked', label: e.slots.prop, desc: null, choice: false },
      { key: 'hair', state: 'styled', label: e.slots.hair, desc: null, choice: true },
    ],
    all: false,
    copy: {
      heading: dict.templates.fixed.heading, lockedAll: e.lockedAll, locked: dict.templates.fixed.locked, styled: dict.templates.fixed.styled,
      photo: dict.templates.fixed.photo, choiceLabel: e.styleChoiceLabel, template: e.styleTemplate, mine: e.styleMine,
      templateNote: e.styleTemplateNote, mineHair: e.styleMineHair, mineMakeup: e.styleMineMakeup, overridden: e.styleOverridden,
      outfitPhoto: e.styleOutfitPhoto, outfitPhotoCta: e.styleOutfitPhotoCta, outfitAttached: e.styleOutfitAttached,
    },
  };

  it('shows the parts with the choice between the edit panel and the pay button', () => {
    const html = renderToStaticMarkup(
      <TwingsStudio styles={[styles[0]!]} initialStyleId={styles[0]!.id} labels={labels} live={{ ...live, styling: { styled: ['hair'], photo: [] }, lockCopy: e, parts }} initialAccess={{ open: true, live: true, signedIn: true }} />,
    );
    const card = html.indexOf('data-template-parts');
    expect(card).toBeGreaterThan(-1);
    const panel = html.indexOf('data-template-director-panel');
    expect(panel).toBeGreaterThan(-1);
    // Outside the folding panel: after its whole island, not inside it.
    expect(html.lastIndexOf('data-director-island')).toBeLessThan(card);
    expect(panel).toBeLessThan(card);
    expect(card).toBeLessThan(html.indexOf('data-pay-cta'));
    expect(html).toContain('data-style-option="hair:mine"');
  });

  it('a template without them: no parts card', () => {
    const html = renderToStaticMarkup(<TwingsStudio styles={[styles[0]!]} initialStyleId={styles[0]!.id} labels={labels} live={live} initialAccess={{ open: true, live: true, signedIn: true }} />);
    expect(html).not.toContain('data-template-parts');
    expect(html).not.toContain('data-style-option="hair');
  });
});

/**
 * A member on the image-only plan opens a film template. The studio says so and offers the one way up that
 * exists where they are: the web upgrade for a card subscriber, the in-app paywall for a store subscriber on
 * iOS, and nothing at all in the Android app, where no plan is sold.
 */
describe('the image-only plan on a film template', () => {
  const blocked = (provider: 'toss' | 'apple', storePlatform?: 'ios-store' | 'android-store', locale: 'en' | 'ko' = 'en') => {
    const copy = getDictionary(locale).creatorSubscription;
    return renderToStaticMarkup(
      <TwingsStudio
        styles={styles}
        labels={labels}
        initialStyleId="seoul-90s"
        live={{ ...live, locale, subscription: { copy, editorCopy: getDictionary(locale).premiumEditor } }}
        initialAccess={{ open: true, live: false, signedIn: true, subscriptionVideoBlocked: true,
          subscription: { hasAccess: true, planId: 'starter', allowsVideo: false, remainingPercent: 100, status: 'active', provider } }}
        {...(storePlatform ? { storePlatform } : {})}
      />,
    );
  };

  it('sends a card subscriber on the web straight to the upgrade to Creator', () => {
    for (const locale of ['en', 'ko'] as const) {
      const copy = getDictionary(locale).creatorSubscription;
      const html = blocked('toss', undefined, locale);
      expect(html).toContain('data-subscription-video-blocked');
      expect(html).toContain('data-phase="video-plan-required"');
      expect(html).toContain(copy.videoPlanRequiredTitle);
      expect(html).toContain(copy.videoPlanRequiredBody);
      expect(html).toContain('href="/billing/subscription/upgrade?to=creator"');
      expect(html).toContain('data-video-plan-upgrade="creator"');
      expect(html).toContain(copy.videoPlanUpgradeCta);
      // Not the plan comparison any more: they already have a plan, and the next step is one tap away.
      expect(html).not.toContain('/pricing#monthly');
      expect(html).not.toContain('data-pay-cta');
    }
  });

  it('on the web, a member whose plan the store sells is shown the plans, not a card upgrade they cannot use', () => {
    const html = blocked('apple');
    expect(html).toContain('data-subscription-video-blocked');
    expect(html).toContain('href="/en/pricing#monthly"');
    expect(html).toContain(dict.creatorSubscription.browsePlans);
    expect(html).not.toContain('/billing/subscription/upgrade');
    expect(html).not.toContain('data-video-plan-upgrade');
  });

  it('in the iOS app, a store subscriber goes to the in-app paywall and a card subscriber gets no button', () => {
    const copy = dict.creatorSubscription;
    const store = blocked('apple', 'ios-store');
    expect(store).toContain(copy.videoPlanRequiredTitle);
    expect(store).toContain(copy.videoPlanRequiredNative);
    // The same address serves the in-app paywall to a store binary; no card checkout is behind it there.
    expect(store).toContain('href="/billing/subscription/upgrade?to=creator"');
    expect(store).toContain(copy.videoPlanUpgradeCta);
    // The web's sentence about switching plans is not shown in the app.
    expect(store).not.toContain(copy.videoPlanRequiredBody);
    const card = blocked('toss', 'ios-store');
    expect(card).toContain(copy.videoPlanRequiredTitle);
    expect(card).not.toContain('data-make-cta="card"');
    expect(card).not.toContain('/billing/subscription');
    for (const html of [store, card]) expect(html).not.toContain('/pricing');
  });

  it('in the Android app: one plain sentence, and no way to a purchase anywhere', () => {
    for (const provider of ['toss', 'apple'] as const) {
      const html = blocked(provider, 'android-store');
      expect(html).toContain('data-subscription-video-blocked');
      expect(html).toContain(dict.creatorSubscription.videoPlanRequiredNative);
      expect(html).not.toContain(dict.creatorSubscription.videoPlanRequiredTitle);
      expect(html).not.toContain(dict.creatorSubscription.videoPlanRequiredBody);
      for (const needle of ['data-make-cta="card"', '/billing/', '/pricing', 'href="http']) expect(html, needle).not.toContain(needle);
    }
  });
});

describe('subscribe-required and exhausted credits stay store-compliant across shells', () => {
  const imageStyle: StudioStyle = { ...styles[0]!, id: 'window-portrait', title: 'Window portrait', runtime: '0', blurb: 'Portrait', videoSrc: null };

  it('routes signed-in iOS non-subscribers on image templates directly to in-app billing, never /pricing, and renders no purchase CTA on Android', () => {
    for (const locale of ['en', 'ko'] as const) {
      const copy = getDictionary(locale).creatorSubscription;
      const liveCopy = { ...live, locale, subscription: { copy, editorCopy: getDictionary(locale).premiumEditor } };
      const ios = renderToStaticMarkup(
        <TwingsStudio
          styles={[imageStyle]}
          labels={labels}
          initialStyleId="window-portrait"
          live={liveCopy}
          initialAccess={{ open: true, live: false, signedIn: true, subscriptionOpen: true }}
          storePlatform="ios-store"
        />,
      );
      expect(ios).toContain('data-phase="subscribe-required"');
      expect(ios).toContain(`href="/billing/subscription?locale=${locale}"`);
      expect(ios).not.toContain('/pricing');

      const android = renderToStaticMarkup(
        <TwingsStudio
          styles={[imageStyle]}
          labels={labels}
          initialStyleId="window-portrait"
          live={liveCopy}
          initialAccess={{ open: true, live: false, signedIn: true, subscriptionOpen: true }}
          storePlatform="android-store"
        />,
      );
      expect(android).toContain('data-phase="subscribe-required"');
      expect(android).toContain(copy.studioSubscribeNative);
      for (const needle of ['data-make-cta="card"', '/billing/', '/pricing']) expect(android, needle).not.toContain(needle);
    }
  });

  it('routes exhausted credits safely per shell and provider without leaking /pricing into store binaries', () => {
    const copy = getDictionary('ko').creatorSubscription;
    const liveCopy = { ...live, locale: 'ko', subscription: { copy, editorCopy: getDictionary('ko').premiumEditor } };
    const sub = (planId: 'starter' | 'creator' | 'ultra', provider: 'toss' | 'apple') => ({
      hasAccess: true,
      planId,
      allowsVideo: planId !== 'starter',
      monthlyCredits: planId === 'starter' ? 430 : planId === 'creator' ? 2180 : 8700,
      remainingCredits: 10,
      remainingPercent: 1,
      status: 'active',
      provider,
    });

    const webStarter = renderToStaticMarkup(
      <TwingsStudio
        styles={[imageStyle]}
        labels={labels}
        initialStyleId="window-portrait"
        live={liveCopy}
        initialAccess={{ open: true, live: true, signedIn: true, subscriptionEligible: true, subscriptionCreditsRequired: 40, subscription: sub('starter', 'toss') }}
      />,
    );
    expect(webStarter).toContain('data-subscription-credits-exhausted');
    expect(webStarter).toContain('href="/billing/subscription/upgrade?to=creator"');
    expect(webStarter).toContain(copy.upgradeLink);
    expect(webStarter).not.toContain('/pricing');

    const webUltra = renderToStaticMarkup(
      <TwingsStudio
        styles={[imageStyle]}
        labels={labels}
        initialStyleId="window-portrait"
        live={liveCopy}
        initialAccess={{ open: true, live: true, signedIn: true, subscriptionEligible: true, subscriptionCreditsRequired: 40, subscription: sub('ultra', 'toss') }}
      />,
    );
    expect(webUltra).toContain('href="/ko/pricing#monthly"');
    expect(webUltra).toContain(copy.browsePlans);

    const iosApple = renderToStaticMarkup(
      <TwingsStudio
        styles={[imageStyle]}
        labels={labels}
        initialStyleId="window-portrait"
        live={liveCopy}
        initialAccess={{ open: true, live: true, signedIn: true, subscriptionEligible: true, subscriptionCreditsRequired: 40, subscription: sub('creator', 'apple') }}
        storePlatform="ios-store"
      />,
    );
    expect(iosApple).toContain('data-subscription-credits-exhausted');
    expect(iosApple).toContain('href="/billing/subscription"');
    expect(iosApple).not.toContain('/pricing');

    const iosToss = renderToStaticMarkup(
      <TwingsStudio
        styles={[imageStyle]}
        labels={labels}
        initialStyleId="window-portrait"
        live={liveCopy}
        initialAccess={{ open: true, live: true, signedIn: true, subscriptionEligible: true, subscriptionCreditsRequired: 40, subscription: sub('creator', 'toss') }}
        storePlatform="ios-store"
      />,
    );
    expect(iosToss).toContain(copy.studioCreditsExhausted);
    expect(iosToss).not.toContain('href="/billing/');
    expect(iosToss).not.toContain('/pricing');

    const android = renderToStaticMarkup(
      <TwingsStudio
        styles={[imageStyle]}
        labels={labels}
        initialStyleId="window-portrait"
        live={liveCopy}
        initialAccess={{ open: true, live: true, signedIn: true, subscriptionEligible: true, subscriptionCreditsRequired: 40, subscription: sub('creator', 'apple') }}
        storePlatform="android-store"
      />,
    );
    expect(android).toContain(copy.studioSubscribeNative);
    expect(android).not.toContain('<a ');
    expect(android).not.toContain('/pricing');
    expect(android).not.toContain('/billing/');
  });
});
