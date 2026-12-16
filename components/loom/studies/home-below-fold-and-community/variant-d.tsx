'use client';

import { STUDY_FIXTURE } from './fixture';

export default function VariantD({ state }: { state: string }) {
  const lead = STUDY_FIXTURE.posts[0]!;
  const rest = STUDY_FIXTURE.posts.slice(1);
  const isHomeClosing = state === 'home-closing';

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      {/* Dark Editorial Featured Dispatch */}
      <section className="bg-[#08080A] text-[#EFEFF1]">
        <div className="mx-auto max-w-[1320px] px-5 py-12 sm:px-8">
          <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
            <div className="space-y-4">
              <p className="text-xs font-semibold text-[#A1A1AA]">
                {isHomeClosing ? 'TWINGS STUDIO & CREATOR ECOSYSTEM' : 'FEATURED MAKER DISPATCH'}
              </p>
              <h1 className="text-[clamp(1.85rem,3.4vw,2.85rem)] leading-[1.1] font-bold tracking-[-0.035em] text-white break-keep">
                {isHomeClosing ? STUDY_FIXTURE.homeClosing.studioCard.title : lead.title}
              </h1>
              <p className="max-w-xl text-sm leading-relaxed text-[#D4D4D8] break-keep">
                {isHomeClosing ? STUDY_FIXTURE.homeClosing.studioCard.body : lead.excerpt}
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center rounded-full bg-[#FF58AE] px-6 text-xs font-bold text-[#09090B] hover:bg-[#FF389F]"
                >
                  {isHomeClosing ? 'Twing Studio 열기 →' : '이 글의 포맷 내 얼굴로 만들기 →'}
                </button>
                <span className="text-xs text-[#A1A1AA]">
                  @{lead.authorHandle} · {lead.linkedTemplateMeta}
                </span>
              </div>
            </div>

            <div className="overflow-hidden rounded-3xl border border-white/[0.1] bg-[#101013]">
              <video
                src={lead.videoSrc}
                poster={lead.coverSrc}
                autoPlay
                muted
                loop
                playsInline
                className="aspect-[16/10] w-full object-cover object-[50%_20%]"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Monochrome Chronicle List */}
      <section className="mx-auto max-w-[1320px] px-5 py-12 sm:px-8">
        <div className="grid gap-6 md:grid-cols-2">
          {rest.map((post) => (
            <article
              key={post.id}
              className="flex flex-col justify-between rounded-3xl border border-[#09090B]/[0.08] bg-[#F6F6F7] p-6"
            >
              <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_160px] sm:items-start">
                <div>
                  <p className="text-[11px] font-semibold text-[#63636B]">
                    {post.category} · @{post.authorHandle}
                  </p>
                  <h2 className="mt-2 text-lg font-bold leading-snug text-[#09090B] break-keep">{post.title}</h2>
                  <p className="mt-2 text-xs leading-relaxed text-[#52525B] break-keep">{post.excerpt}</p>
                </div>
                {/* eslint-disable-next-line @next/next/no-img-element -- chronicle poster */}
                <img
                  src={post.coverSrc}
                  alt={post.title}
                  className="aspect-[4/3] w-full rounded-2xl object-cover object-[50%_20%]"
                />
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-[#09090B]/[0.08] pt-4 text-xs">
                <span className="font-semibold text-[#09090B]">{post.linkedTemplateTitle}</span>
                <span className="font-bold text-[#09090B] underline underline-offset-4">바로 만들기 →</span>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
