'use client';

import { useState } from 'react';
import { STUDY_FIXTURE } from './fixture';

export default function VariantA({ state }: { state: string }) {
  const [tab, setTab] = useState<'all' | 'posts' | 'works'>('all');
  const isHomeClosing = state === 'home-closing';
  const isDay1 = state === 'day1-seed';

  if (isHomeClosing) {
    const h = STUDY_FIXTURE.homeClosing;
    return (
      <div className="min-h-screen bg-white text-[#09090B]">
        <div className="mx-auto max-w-[1360px] px-5 py-14 sm:px-8">
          {/* Compact 3-Step Visual Hairline Bar */}
          <section className="border-t border-[#09090B]/[0.08] pt-10">
            <p className="text-xs font-semibold text-[#63636B]">이용 방법</p>
            <div className="mt-5 grid gap-6 md:grid-cols-3">
              {h.steps.map((st) => (
                <div key={st.num} className="space-y-1.5">
                  <span className="text-xs font-bold text-[#63636B] tabular-nums">{st.num}</span>
                  <h2 className="text-base font-bold text-[#09090B]">{st.title}</h2>
                  <p className="text-sm leading-relaxed text-[#52525B] break-keep">{st.body}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Visual Bento Duo (Replaces 4 Consecutive Text-Only Boxes!) */}
          <section className="mt-12 grid gap-5 lg:grid-cols-2">
            {/* Dark Video Card: Twing Studio & Maker */}
            <article className="relative flex min-h-[340px] flex-col justify-between overflow-hidden rounded-3xl bg-[#08080A] p-7 text-[#EFEFF1]">
              <video
                src={h.studioCard.video}
                poster={h.studioCard.poster}
                autoPlay
                muted
                loop
                playsInline
                className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[50%_20%] opacity-42"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08080A] via-[#08080A]/60 to-[#08080A]/50"
              />
              <div className="relative z-10">
                <span className="rounded-full border border-white/[0.18] bg-white/[0.08] px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-sm">
                  {h.studioCard.eyebrow}
                </span>
              </div>
              <div className="relative z-10 space-y-3">
                <h2 className="max-w-lg text-2xl font-bold leading-snug tracking-[-0.025em] text-white break-keep">
                  {h.studioCard.title}
                </h2>
                <p className="max-w-md text-xs leading-relaxed text-[#D4D4D8] break-keep">{h.studioCard.body}</p>
                <div className="flex flex-wrap gap-2.5 pt-2">
                  <button
                    type="button"
                    className="inline-flex min-h-11 items-center rounded-full bg-[#FF58AE] px-5 text-xs font-bold text-[#09090B] hover:bg-[#FF389F]"
                  >
                    Twing Studio 열기 →
                  </button>
                  <button
                    type="button"
                    className="inline-flex min-h-11 items-center rounded-full border border-white/[0.22] px-4 text-xs font-semibold text-white hover:border-white/50"
                  >
                    내 템플릿 올리기
                  </button>
                </div>
              </div>
            </article>

            {/* Light Visual Card: Brand Campaigns */}
            <article className="flex flex-col justify-between overflow-hidden rounded-3xl border border-[#09090B]/[0.09] bg-[#F6F6F7] p-7">
              <div className="grid items-center gap-5 sm:grid-cols-[minmax(0,1fr)_180px]">
                <div className="space-y-2.5">
                  <span className="inline-flex rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-[#52525B]">
                    {h.campaignCard.eyebrow}
                  </span>
                  <h2 className="text-2xl font-bold leading-snug tracking-[-0.025em] text-[#09090B] break-keep">
                    {h.campaignCard.title}
                  </h2>
                  <p className="text-xs leading-relaxed text-[#52525B] break-keep">{h.campaignCard.body}</p>
                </div>
                <div className="overflow-hidden rounded-2xl bg-[#101013]">
                  <video
                    src={h.campaignCard.video}
                    poster={h.campaignCard.poster}
                    autoPlay
                    muted
                    loop
                    playsInline
                    className="aspect-[4/5] w-full object-cover object-[50%_20%]"
                  />
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#09090B]/[0.08] pt-4">
                <span className="text-xs font-medium text-[#63636B]">
                  글로벌 AI 플랫폼 협업 검증 · 영상 9편 · 200만 뷰+
                </span>
                <button
                  type="button"
                  className="inline-flex min-h-10 items-center rounded-full bg-[#09090B] px-5 text-xs font-bold text-white"
                >
                  새 캠페인 오픈 알림 받기 →
                </button>
              </div>
            </article>
          </section>
        </div>
      </div>
    );
  }

  const visiblePosts = isDay1 ? STUDY_FIXTURE.posts.slice(0, 1) : STUDY_FIXTURE.posts;

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      <div className="mx-auto max-w-[1260px] px-5 pt-10 pb-20 sm:px-8">
        <header className="flex flex-col gap-4 border-b border-[#09090B]/[0.08] pb-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <h1 className="text-[clamp(1.9rem,3.4vw,2.75rem)] leading-[1.1] font-bold tracking-[-0.035em] text-[#09090B]">
              {STUDY_FIXTURE.communityHeading}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#52525B] break-keep">{STUDY_FIXTURE.communityLede}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="inline-flex min-h-10 items-center rounded-full bg-[#FF58AE] px-5 text-xs font-bold text-[#09090B] hover:bg-[#FF389F]"
            >
              + 제작 노트 쓰기
            </button>
            <button
              type="button"
              className="inline-flex min-h-10 items-center rounded-full border border-[#09090B]/15 bg-white px-4 text-xs font-semibold text-[#09090B]"
            >
              + 템플릿 등록
            </button>
          </div>
        </header>

        <div className="mt-7 grid gap-10 lg:grid-cols-[minmax(0,1fr)_310px] lg:items-start">
          {/* Left: Substack Editorial Stream with Inline Linked Template Action */}
          <div className="space-y-6">
            <div className="flex items-center gap-5 border-b border-[#09090B]/[0.08] text-sm">
              {(
                [
                  ['all', '전체'],
                  ['posts', '제작 노트'],
                  ['works', '커뮤니티 포맷'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`pb-3 font-semibold transition-colors ${
                    tab === key
                      ? 'border-b-2 border-[#09090B] text-[#09090B]'
                      : 'text-[#63636B] hover:text-[#09090B]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="divide-y divide-[#09090B]/[0.08]">
              {visiblePosts.map((post) => (
                <article key={post.id} className="py-7 first:pt-1">
                  <div className="flex items-center gap-2.5 text-xs text-[#63636B]">
                    {/* eslint-disable-next-line @next/next/no-img-element -- maker avatar */}
                    <img
                      src={post.authorAvatar}
                      alt={post.authorName}
                      className="size-7 rounded-full object-cover object-top"
                    />
                    <span className="font-semibold text-[#09090B]">{post.authorName}</span>
                    <span>@{post.authorHandle}</span>
                    <span>·</span>
                    <span>{post.publishedAt}</span>
                    <span>· {post.readMinutes}분 읽기</span>
                  </div>

                  <div className="mt-3.5 grid gap-5 sm:grid-cols-[minmax(0,1fr)_210px] sm:items-start">
                    <div className="space-y-2">
                      <span className="inline-block rounded-full bg-[#F6F6F7] px-2.5 py-0.5 text-[11px] font-semibold text-[#52525B]">
                        {post.category}
                      </span>
                      <h2 className="text-xl font-bold leading-snug tracking-[-0.02em] text-[#09090B] break-keep">
                        {post.title}
                      </h2>
                      <p className="text-sm leading-relaxed text-[#52525B] break-keep">{post.excerpt}</p>
                    </div>
                    <div className="overflow-hidden rounded-2xl bg-[#101013]">
                      <video
                        src={post.videoSrc}
                        poster={post.coverSrc}
                        autoPlay
                        muted
                        loop
                        playsInline
                        className="aspect-[16/10] w-full object-cover object-[50%_20%]"
                      />
                    </div>
                  </div>

                  {/* Embedded Linked Template Instant Try-Out Bar */}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#F6F6F7] px-4 py-3 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="size-1.5 rounded-full bg-accent-pink" />
                      <span className="font-bold text-[#09090B]">{post.linkedTemplateTitle}</span>
                      <span className="text-[#63636B]">· {post.linkedTemplateMeta}</span>
                    </div>
                    <button
                      type="button"
                      className="font-bold text-[#09090B] underline underline-offset-4 hover:opacity-70"
                    >
                      이 포맷 내 얼굴로 바로 만들기 →
                    </button>
                  </div>
                </article>
              ))}
            </div>

            {isDay1 ? (
              <section className="rounded-3xl border border-[#09090B]/[0.08] bg-[#F6F6F7] p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-[#63636B]">바로 만들어 볼 수 있는 인기 포맷</p>
                    <h3 className="mt-1 text-base font-bold text-[#09090B]">
                      출시 첫날부터 공개 템플릿을 내 얼굴로 체험하고 첫 제작 노트를 남겨 보세요
                    </h3>
                  </div>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  {STUDY_FIXTURE.posts.map((item) => (
                    <div key={item.id} className="overflow-hidden rounded-2xl border border-[#09090B]/[0.08] bg-white">
                      {/* eslint-disable-next-line @next/next/no-img-element -- day1 template */}
                      <img
                        src={item.coverSrc}
                        alt={item.linkedTemplateTitle}
                        className="aspect-[16/10] w-full object-cover object-[50%_20%]"
                      />
                      <div className="p-3">
                        <p className="truncate text-xs font-bold text-[#09090B]">{item.linkedTemplateTitle}</p>
                        <p className="mt-0.5 text-[11px] text-[#63636B]">{item.linkedTemplateMeta}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </div>

          {/* Right Sticky AI Creatives Rail */}
          <aside className="space-y-6 lg:sticky lg:top-8 lg:border-l lg:border-[#09090B]/[0.08] lg:pl-8">
            <section>
              <h2 className="text-sm font-bold text-[#09090B]">활동 중인 AI 크리에이티브</h2>
              <ul className="mt-4 space-y-4">
                {STUDY_FIXTURE.makers.map((m) => (
                  <li key={m.handle} className="flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element -- maker rail avatar */}
                    <img
                      src={m.avatar}
                      alt={m.name}
                      className="size-10 rounded-full object-cover object-top"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[#09090B]">{m.name}</p>
                      <p className="truncate text-xs text-[#63636B]">@{m.handle} · {m.worksLabel}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            <div className="rounded-2xl border border-[#09090B]/[0.08] bg-[#F6F6F7] p-5 text-xs">
              <p className="font-bold text-[#09090B]">내 제작 과정도 글과 템플릿으로 연결하세요</p>
              <p className="mt-1.5 leading-relaxed text-[#52525B]">
                AI 공저 챗으로 빠르게 제작 노트를 쓰고, 글 하단에 내 템플릿을 바로 연결할 수 있습니다.
              </p>
              <button
                type="button"
                className="mt-3.5 inline-flex min-h-9 items-center rounded-full bg-[#09090B] px-4 text-xs font-semibold text-white"
              >
                Twing Studio에서 시작 →
              </button>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
