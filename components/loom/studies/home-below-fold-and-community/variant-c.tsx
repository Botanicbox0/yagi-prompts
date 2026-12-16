'use client';

import { useState } from 'react';
import { STUDY_FIXTURE } from './fixture';

export default function VariantC({ state }: { state: string }) {
  const [expandedId, setExpandedId] = useState<string>(STUDY_FIXTURE.posts[0]!.id);
  const isHomeClosing = state === 'home-closing';

  if (isHomeClosing) {
    return (
      <div className="min-h-screen bg-white text-[#09090B]">
        <div className="mx-auto max-w-[1260px] px-5 py-14 sm:px-8">
          <div className="rounded-3xl border border-[#09090B]/[0.08] bg-[#F6F6F7] p-7 sm:p-10">
            <p className="text-xs font-semibold text-[#63636B]">CREATOR ECOSYSTEM FLYWHEEL</p>
            <h2 className="mt-2 text-2xl font-bold tracking-[-0.03em] text-[#09090B] sm:text-3xl break-keep">
              만들고, 변형하고, 내 템플릿으로 수익까지 연결되는 하나의 스튜디오
            </h2>

            <div className="mt-7 grid gap-4 md:grid-cols-3">
              {[
                {
                  step: '01 · 템플릿으로 즉시 완성',
                  desc: '검증된 9:16 릴스와 2K 화보에 내 정면 사진 1장을 넣어 5분 안에 완성합니다.',
                  img: '/reel/brands/house-runway-1080p.jpg',
                },
                {
                  step: '02 · Twing Studio에서 변형',
                  desc: '의상 사진이나 오디오를 첨부해 대화로 나만의 v2 버전을 만듭니다.',
                  img: '/reel/campaigns/sakuranbo-yunseol.jpg',
                },
                {
                  step: '03 · 포맷 공개 & 브랜드 협업',
                  desc: '내 얼굴은 제외하고 포맷만 공개해 수익을 나누거나, 브랜드 캠페인 알림을 받습니다.',
                  img: '/reel/campaigns/beauty-rose.jpg',
                },
              ].map((card) => (
                <div key={card.step} className="overflow-hidden rounded-2xl border border-[#09090B]/[0.08] bg-white">
                  {/* eslint-disable-next-line @next/next/no-img-element -- flywheel visual */}
                  <img src={card.img} alt={card.step} className="aspect-[16/10] w-full object-cover object-[50%_20%]" />
                  <div className="p-4">
                    <p className="text-sm font-bold text-[#09090B]">{card.step}</p>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#52525B]">{card.desc}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                className="inline-flex min-h-11 items-center rounded-full bg-[#FF58AE] px-6 text-xs font-bold text-[#09090B]"
              >
                Twing Studio 시작하기 →
              </button>
              <button
                type="button"
                className="inline-flex min-h-11 items-center rounded-full border border-[#09090B]/15 bg-white px-5 text-xs font-semibold text-[#09090B]"
              >
                커뮤니티 제작 노트 보기
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      <div className="mx-auto max-w-[960px] px-5 pt-10 pb-20 sm:px-8">
        <header className="space-y-2 border-b border-[#09090B]/[0.08] pb-6">
          <h1 className="text-3xl font-bold tracking-[-0.035em] text-[#09090B]">커뮤니티 · 제작 노트</h1>
          <p className="text-sm text-[#52525B]">
            글을 클릭하면 피드 안에서 바로 핵심 연출 노하우와 연결 템플릿 미리보기가 펼쳐집니다.
          </p>
        </header>

        <div className="mt-6 space-y-4">
          {STUDY_FIXTURE.posts.map((post) => {
            const open = expandedId === post.id;
            return (
              <article
                key={post.id}
                className={`rounded-3xl border transition-colors ${
                  open ? 'border-[#09090B] bg-white' : 'border-[#09090B]/[0.08] bg-[#F6F6F7]/60'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(post.id)}
                  className="flex w-full items-center justify-between gap-4 p-5 text-left sm:p-6"
                >
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-[#63636B]">
                      @{post.authorHandle} · {post.category} · {post.publishedAt}
                    </p>
                    <h2 className="text-lg font-bold text-[#09090B] break-keep">{post.title}</h2>
                  </div>
                  <span className="shrink-0 rounded-full bg-[#F6F6F7] px-3 py-1 text-xs font-semibold text-[#09090B]">
                    {open ? '접기' : '펼쳐 읽기'}
                  </span>
                </button>

                {open ? (
                  <div className="border-t border-[#09090B]/[0.08] p-5 sm:p-6">
                    <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_240px]">
                      <div className="space-y-3">
                        <p className="text-sm leading-relaxed text-[#52525B]">{post.excerpt}</p>
                        <blockquote className="rounded-2xl bg-[#F6F6F7] p-4 text-xs leading-relaxed text-[#09090B]">
                          {post.bodyHighlight}
                        </blockquote>
                        <div className="flex flex-wrap items-center gap-2.5 pt-2">
                          <button
                            type="button"
                            className="inline-flex min-h-10 items-center rounded-full bg-[#FF58AE] px-5 text-xs font-bold text-[#09090B]"
                          >
                            {post.linkedTemplateTitle} 내 얼굴로 만들기 →
                          </button>
                          <button
                            type="button"
                            className="inline-flex min-h-10 items-center rounded-full border border-[#09090B]/15 px-4 text-xs font-semibold text-[#09090B]"
                          >
                            전문 페이지 열기
                          </button>
                        </div>
                      </div>
                      <div className="overflow-hidden rounded-2xl bg-[#101013]">
                        <video
                          src={post.videoSrc}
                          poster={post.coverSrc}
                          autoPlay
                          muted
                          loop
                          playsInline
                          className="aspect-[4/5] w-full object-cover object-[50%_20%]"
                        />
                      </div>
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}
