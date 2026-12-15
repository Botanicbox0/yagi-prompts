'use client';

import { useEffect, useState } from 'react';
import { STUDY_FIXTURE, type StudyVideoCard } from './fixture';

export default function VariantD({ state }: { state: string }) {
  const [selected, setSelected] = useState<string>('all');
  const [preview, setPreview] = useState<StudyVideoCard | null>(null);

  useEffect(() => {
    if (state === 'filtered') setSelected('editorial-beauty');
    else if (state === 'empty') setSelected('pet');
    else setSelected('all');
    setPreview(null);
  }, [state]);

  const visible = STUDY_FIXTURE.cards.filter((card) =>
    selected === 'all' ? true : selected === 'new' ? Boolean(card.isNew) : card.category === selected,
  );

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      <div className="mx-auto max-w-[1360px] px-5 pt-9 pb-24 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h1 className="text-[clamp(1.85rem,3.2vw,2.5rem)] font-bold tracking-[-0.035em]">
            {STUDY_FIXTURE.heading}
          </h1>
          <div className="inline-flex items-center gap-1 rounded-full bg-[#F6F6F7] p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setSelected('all')}
              className={`min-h-8 rounded-full px-3.5 transition-colors ${
                selected === 'all' ? 'bg-[#09090B] text-white' : 'text-[#52525B]'
              }`}
            >
              {STUDY_FIXTURE.allLabel}
            </button>
            <button
              type="button"
              onClick={() => setSelected('new')}
              className={`min-h-8 rounded-full px-3.5 transition-colors ${
                selected === 'new' ? 'bg-[#09090B] text-white' : 'text-[#52525B]'
              }`}
            >
              {STUDY_FIXTURE.newLabel}
            </button>
          </div>
        </div>

        {/* Visual Mood Strip: pick by visual feel before reading text chips */}
        <div className="mt-6 grid grid-cols-3 gap-2.5 sm:grid-cols-6">
          {STUDY_FIXTURE.categories.map((cat) => {
            const active = selected === cat.id;
            const count = STUDY_FIXTURE.cards.filter((c) => c.category === cat.id).length;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelected((cur) => (cur === cat.id ? 'all' : cat.id))}
                className={`group relative flex h-20 items-end overflow-hidden rounded-2xl border p-3 text-left transition-all ${
                  active
                    ? 'border-[#09090B] ring-2 ring-[#09090B]'
                    : 'border-[#09090B]/[0.08] hover:border-[#09090B]/30'
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={cat.thumb}
                  alt=""
                  className="absolute inset-0 size-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
                <span className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
                <span className="relative z-10 flex w-full items-baseline justify-between gap-1 text-white">
                  <span className="text-[13px] font-semibold tracking-tight">{cat.label}</span>
                  <span className="text-[11px] text-white/75 tabular-nums">{count}</span>
                </span>
              </button>
            );
          })}
        </div>

        {visible.length === 0 ? (
          <div className="mt-10 rounded-2xl border border-[#09090B]/[0.08] bg-[#F6F6F7] px-6 py-12 text-center text-sm text-[#52525B]">
            {STUDY_FIXTURE.emptyText}
          </div>
        ) : (
          <ul className="mt-7 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {visible.map((card) => (
              <li key={card.slug}>
                <button
                  type="button"
                  onClick={() => setPreview(card)}
                  className="group block w-full text-left"
                >
                  <div className="relative aspect-[4/5] overflow-hidden rounded-[20px] bg-[#F4F4F5]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={card.poster}
                      alt={card.title}
                      className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                    <span className="absolute right-2.5 bottom-2.5 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-md tabular-nums">
                      {card.duration}
                    </span>
                  </div>
                  <p className="mt-2.5 line-clamp-1 text-[15px] font-semibold text-[#09090B]">
                    {card.title}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {preview ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-4 backdrop-blur-xs sm:items-center"
          onClick={() => setPreview(null)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-[24px] bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="aspect-[4/5] max-h-80 w-full overflow-hidden rounded-2xl bg-[#F4F4F5]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={preview.poster} alt={preview.title} className="size-full object-cover" />
            </div>
            <div className="mt-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#CC1573]">{preview.categoryLabel}</p>
                <h2 className="text-lg font-bold tracking-tight text-[#09090B]">{preview.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="rounded-full bg-[#FF58AE] px-5 py-2.5 text-xs font-semibold text-[#09090B] hover:bg-[#FF389F]"
              >
                {STUDY_FIXTURE.tryCta}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
