import type { Dictionary } from '@/messages/en';

export const SELFIE_GUIDE_RECOMMENDED = '/images/portrait-guide/recommended.webp';

export const SELFIE_GUIDE_AVOID_ITEMS = [
  { id: 'high-angle', file: 'avoid-high-angle.webp', key: 'highAngle' },
  { id: 'slight-turn', file: 'avoid-slight-turn.webp', key: 'slightTurn' },
  { id: 'side-angle', file: 'avoid-side-angle.webp', key: 'sideAngle' },
  { id: 'profile', file: 'avoid-profile.webp', key: 'profile' },
  { id: 'cropped', file: 'avoid-cropped.webp', key: 'cropped' },
  { id: 'backlit', file: 'avoid-backlit.webp', key: 'backlit' },
  { id: 'phone-covered', file: 'avoid-phone-covered.webp', key: 'phoneCovered' },
  { id: 'full-body', file: 'avoid-full-body.webp', key: 'fullBody' },
] as const;

export function SelfiePhotoGuide({
  copy,
  variant = 'full',
}: {
  copy: Dictionary['selfie'];
  variant?: 'full' | 'compact';
}) {
  const g = copy.photoGuide;
  const rules = [
    { id: 'lighting', title: g.rules.lightingTitle, body: g.rules.lightingBody },
    { id: 'angle', title: g.rules.angleTitle, body: g.rules.angleBody },
    { id: 'framing', title: g.rules.framingTitle, body: g.rules.framingBody },
  ] as const;

  if (variant === 'compact') {
    return (
      <div
        data-selfie-photo-guide
        data-selfie-photo-guide-variant="compact"
        data-studio-photo-examples
        className="space-y-3.5 break-keep text-[#09090B]"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xs font-semibold text-[#09090B]">{g.title}</h2>
            <p className="mt-0.5 text-xs text-[#52525B]">{g.subtitle}</p>
          </div>
          <span className="shrink-0 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#09090B]">
            {g.recommendedHeading}
          </span>
        </div>

        <div className="grid grid-cols-[96px_minmax(0,1fr)] items-start gap-3.5 sm:grid-cols-[116px_minmax(0,1fr)]">
          <div className="aspect-[3/4] overflow-hidden rounded-[12px] bg-[#ECECEF]" data-studio-photo-example="recommended">
            {/* eslint-disable-next-line @next/next/no-img-element -- static virtual-model selfie guide */}
            <img
              src={SELFIE_GUIDE_RECOMMENDED}
              alt={g.recommendedAlt}
              width={424}
              height={569}
              loading="lazy"
              className="block h-full w-full object-cover"
            />
          </div>
          <div className="min-w-0 space-y-2">
            <ul className="space-y-1.5 text-xs leading-relaxed">
              {rules.map((rule) => (
                <li key={rule.id}>
                  <span className="font-semibold text-[#09090B]">{rule.title}</span>
                  <span className="mx-1.5 text-[#63636B]" aria-hidden="true">·</span>
                  <span className="text-[#52525B]">{rule.body}</span>
                </li>
              ))}
            </ul>
            <div className="rounded-[10px] bg-white px-3 py-2 text-[11px] leading-relaxed text-[#52525B]">
              <span className="font-semibold text-[#09090B]">{g.filterTitle}</span>
              {' — '}
              <span>{g.filterOk} {g.filterAvoid}</span>
            </div>
          </div>
        </div>

        <details data-selfie-avoid-details className="group border-t border-[#09090B]/[0.08] pt-3">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-xs font-semibold text-[#09090B] [&::-webkit-details-marker]:hidden">
            <span>{g.avoidToggle}</span>
            <span
              aria-hidden="true"
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white text-xs text-[#09090B] transition-transform duration-150 group-open:rotate-45"
            >
              +
            </span>
          </summary>
          <ul className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {SELFIE_GUIDE_AVOID_ITEMS.map((item) => {
              const label = g.avoid[item.key];
              return (
                <li key={item.id} data-studio-photo-example={item.id}>
                  <figure>
                    <div className="aspect-square overflow-hidden rounded-[10px] bg-[#ECECEF]">
                      {/* eslint-disable-next-line @next/next/no-img-element -- static virtual-model avoid guide */}
                      <img
                        src={`/images/portrait-guide/${item.file}`}
                        alt={label}
                        width={225}
                        height={225}
                        loading="lazy"
                        className="block h-full w-full object-cover"
                      />
                    </div>
                    <figcaption className="mt-1.5 text-[11px] leading-snug text-[#52525B]">
                      {label}
                    </figcaption>
                  </figure>
                </li>
              );
            })}
          </ul>
        </details>
      </div>
    );
  }

  return (
    <div
      data-selfie-photo-guide
      data-selfie-photo-guide-variant="full"
      className="mt-5 space-y-6 break-keep text-[#09090B]"
    >
      <div>
        <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#09090B] sm:text-xl">
          {g.title}
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-[#52525B]">{g.subtitle}</p>
      </div>

      <div className="grid gap-5 border-t border-[#09090B]/[0.08] pt-5 sm:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] sm:items-start">
        <div className="aspect-[3/4] overflow-hidden rounded-[14px] bg-[#F6F6F7]">
          {/* eslint-disable-next-line @next/next/no-img-element -- static virtual-model selfie guide */}
          <img
            src={SELFIE_GUIDE_RECOMMENDED}
            alt={g.recommendedAlt}
            width={424}
            height={569}
            loading="lazy"
            className="block h-full w-full object-cover"
          />
        </div>

        <div className="space-y-4">
          <h3 className="text-base font-semibold tracking-[-0.015em] text-[#09090B]">
            {g.recommendedHeading}
          </h3>
          <dl className="space-y-3.5">
            {rules.map((rule) => (
              <div key={rule.id}>
                <dt className="text-sm font-semibold text-[#09090B]">{rule.title}</dt>
                <dd className="mt-0.5 text-sm leading-relaxed text-[#52525B]">{rule.body}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      <div className="flex flex-col gap-2 rounded-[14px] bg-[#F6F6F7] p-4 sm:flex-row sm:items-baseline sm:gap-6">
        <p className="shrink-0 text-sm font-semibold text-[#09090B]">{g.filterTitle}</p>
        <div className="text-sm leading-relaxed">
          <p className="font-medium text-[#09090B]">{g.filterOk}</p>
          <p className="mt-0.5 text-xs text-[#52525B]">{g.filterAvoid}</p>
        </div>
      </div>

      <section aria-labelledby="selfie-avoid-heading" className="space-y-3.5 pt-1">
        <h3 id="selfie-avoid-heading" className="text-base font-semibold tracking-[-0.015em] text-[#09090B]">
          {g.avoidHeading}
        </h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-3.5">
          {SELFIE_GUIDE_AVOID_ITEMS.map((item) => {
            const label = g.avoid[item.key];
            return (
              <figure key={item.id}>
                <div className="aspect-square overflow-hidden rounded-[12px] bg-[#F6F6F7]">
                  {/* eslint-disable-next-line @next/next/no-img-element -- static virtual-model avoid guide */}
                  <img
                    src={`/images/portrait-guide/${item.file}`}
                    alt={label}
                    width={225}
                    height={225}
                    loading="lazy"
                    className="block h-full w-full object-cover"
                  />
                </div>
                <figcaption className="mt-2 text-xs leading-snug font-medium text-[#52525B]">
                  {label}
                </figcaption>
              </figure>
            );
          })}
        </div>
      </section>
    </div>
  );
}
