'use client';

import { STUDY_FIXTURE } from './fixture';

export default function VariantB({ state }: { state: string }) {
  const isHomeClosing = state === 'home-closing';

  if (isHomeClosing) {
    const h = STUDY_FIXTURE.homeClosing;
    return (
      <div className="min-h-screen bg-white text-[#09090B]">
        <div className="mx-auto max-w-[1320px] px-5 py-16 sm:px-8">
          {/* Ultra-Clean Visual 3-Film Strip (Zero Heavy Text Boxes) */}
          <div className="flex flex-wrap items-end justify-between gap-4 border-t border-[#09090B]/[0.08] pt-10">
            <div>
              <h2 className="text-2xl font-bold tracking-[-0.03em] text-[#09090B] sm:text-3xl">
                템플릿에서 스튜디오, 브랜드 협업까지 한 흐름으로
              </h2>
              <p className="mt-2 text-sm text-[#52525B]">
                복잡한 설명 대신 실제 장면으로 확인하고 바로 시작하세요.
              </p>
            </div>
            <button
              type="button"
              className="inline-flex min-h-11 items-center rounded-full bg-[#FF58AE] px-6 text-xs font-bold text-[#09090B]"
            >
              Twing Studio 열어보기 →
            </button>
          </div>

          <div className="mt-7 grid gap-5 md:grid-cols-3">
            {STUDY_FIXTURE.posts.map((item, idx) => (
              <article key={item.id} className="space-y-3">
                <div className="aspect-[4/5] overflow-hidden rounded-3xl bg-[#101013]">
                  <video
                    src={item.videoSrc}
                    poster={item.coverSrc}
                    autoPlay
                    muted
                    loop
                    playsInline
                    className="h-full w-full object-cover object-[50%_18%]"
                  />
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-[#63636B] tabular-nums">
                    0{idx + 1} · {h.steps[idx]!.title}
                  </p>
                  <h3 className="text-base font-bold text-[#09090B]">{item.linkedTemplateTitle}</h3>
                  <p className="text-xs leading-relaxed text-[#52525B]">{h.steps[idx]!.body}</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      <div className="mx-auto max-w-[1340px] px-5 pt-10 pb-20 sm:px-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#63636B]">TWINGS COMMUNITY MAGAZINE</p>
            <h1 className="mt-1.5 text-3xl font-bold tracking-[-0.035em] text-[#09090B]">
              제작 노트 &amp; 바로 만들어 보는 포맷
            </h1>
          </div>
          <button
            type="button"
            className="inline-flex min-h-11 items-center rounded-full bg-[#FF58AE] px-5 text-xs font-bold text-[#09090B]"
          >
            + 새 글 · 템플릿 발행
          </button>
        </header>

        {/* Visual 2-Column Magazine Grid */}
        <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {STUDY_FIXTURE.posts.map((post) => (
            <article
              key={post.id}
              className="flex flex-col overflow-hidden rounded-3xl border border-[#09090B]/[0.08] bg-white"
            >
              <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#101013]">
                <video
                  src={post.videoSrc}
                  poster={post.coverSrc}
                  autoPlay
                  muted
                  loop
                  playsInline
                  className="h-full w-full object-cover object-[50%_20%]"
                />
                <span className="absolute top-3 left-3 rounded-full bg-[#09090B]/80 px-2.5 py-1 text-[10px] font-semibold text-white backdrop-blur-sm">
                  {post.category}
                </span>
              </div>

              <div className="flex flex-1 flex-col p-5">
                <p className="text-[11px] font-medium text-[#63636B]">
                  @{post.authorHandle} · {post.publishedAt}
                </p>
                <h2 className="mt-2 text-lg font-bold leading-snug text-[#09090B] break-keep">{post.title}</h2>
                <p className="mt-2 text-xs leading-relaxed text-[#52525B] break-keep">{post.excerpt}</p>

                <div className="mt-auto flex items-center justify-between border-t border-[#09090B]/[0.08] pt-4 text-xs">
                  <span className="font-semibold text-[#09090B]">{post.linkedTemplateTitle}</span>
                  <span className="font-bold text-[#09090B] underline underline-offset-4">만들기 →</span>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
