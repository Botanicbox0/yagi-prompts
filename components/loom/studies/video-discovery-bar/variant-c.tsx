'use client';

import { useEffect, useState } from 'react';
import { STUDY_FIXTURE } from './fixture';

export default function VariantC({ state }: { state: string }) {
  const [selected, setSelected] = useState<string>('all');

  useEffect(() => {
    if (state === 'filtered') setSelected('editorial-beauty');
    else if (state === 'empty') setSelected('pet');
    else setSelected('all');
  }, [state]);

  const countFor = (id: string) => {
    if (id === 'all') return STUDY_FIXTURE.cards.length;
    if (id === 'new') return STUDY_FIXTURE.cards.filter((c) => c.isNew).length;
    return STUDY_FIXTURE.cards.filter((c) => c.category === id).length;
  };

  const visible = STUDY_FIXTURE.cards.filter((card) =>
    selected === 'all' ? true : selected === 'new' ? Boolean(card.isNew) : card.category === selected,
  );

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      <div className="mx-auto grid max-w-[1360px] gap-8 px-5 pt-10 pb-20 sm:px-8 lg:grid-cols-[13.5rem_minmax(0,1fr)]">
        <aside className="lg:sticky lg:top-8 lg:self-start">
          <h1 className="text-2xl font-bold tracking-[-0.03em]">{STUDY_FIXTURE.heading}</h1>
          <div className="mt-5 flex gap-2 overflow-x-auto pb-2 lg:flex-col lg:gap-1 lg:overflow-visible">
            {[
              { id: 'all', label: STUDY_FIXTURE.allLabel },
              { id: 'new', label: STUDY_FIXTURE.newLabel },
              ...STUDY_FIXTURE.categories,
            ].map((item) => {
              const active = selected === item.id;
              const n = countFor(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelected(item.id)}
                  className={`flex min-h-10 shrink-0 items-center justify-between gap-3 rounded-xl px-3.5 text-[13px] transition-colors ${
                    active
                      ? 'bg-[#09090B] font-semibold text-white'
                      : 'text-[#52525B] hover:bg-[#F6F6F7] hover:text-[#09090B]'
                  }`}
                >
                  <span className="whitespace-nowrap">{item.label}</span>
                  <span className={`text-xs tabular-nums ${active ? 'text-white/70' : 'text-[#9CA3AF]'}`}>
                    {n}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        <main className="min-w-0">
          {visible.length === 0 ? (
            <div className="rounded-2xl border border-[#09090B]/[0.08] bg-[#F6F6F7] px-6 py-12 text-sm text-[#52525B]">
              {STUDY_FIXTURE.emptyText}
            </div>
          ) : (
            <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              {visible.map((card) => (
                <li key={card.slug} className="group">
                  <div className="relative aspect-[4/5] overflow-hidden rounded-[18px] bg-[#F4F4F5]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={card.poster}
                      alt={card.title}
                      className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent p-3.5 pt-10 text-white">
                      <p className="line-clamp-1 text-sm font-semibold">{card.title}</p>
                      <p className="mt-0.5 text-[11px] text-white/75 tabular-nums">
                        {card.duration} · {card.aspect}
                      </p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </main>
      </div>
    </div>
  );
}
