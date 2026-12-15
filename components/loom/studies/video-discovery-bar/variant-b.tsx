'use client';

import { useEffect, useState } from 'react';
import { STUDY_FIXTURE } from './fixture';

export default function VariantB({ state }: { state: string }) {
  const [selected, setSelected] = useState<string>('all');

  useEffect(() => {
    if (state === 'filtered') setSelected('editorial-beauty');
    else if (state === 'empty') setSelected('pet');
    else setSelected('all');
  }, [state]);

  const visible = STUDY_FIXTURE.cards.filter((card) =>
    selected === 'all' ? true : selected === 'new' ? Boolean(card.isNew) : card.category === selected,
  );
  const lead = visible[0] ?? null;
  const rest = visible.slice(1);

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      <div className="mx-auto max-w-[1360px] px-5 pt-10 pb-20 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#09090B]/[0.08] pb-5">
          <div>
            <h1 className="text-[clamp(1.9rem,3.4vw,2.6rem)] font-bold tracking-[-0.035em] break-keep">
              {STUDY_FIXTURE.heading}
            </h1>
          </div>
          <nav className="flex items-center gap-5 overflow-x-auto text-sm">
            {[
              { id: 'all', label: STUDY_FIXTURE.allLabel },
              { id: 'new', label: STUDY_FIXTURE.newLabel },
              ...STUDY_FIXTURE.categories,
            ].map((item) => {
              const active = selected === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelected(item.id)}
                  className={`relative pb-1.5 whitespace-nowrap transition-colors ${
                    active
                      ? 'font-semibold text-[#09090B] after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-[#09090B]'
                      : 'font-medium text-[#71717A] hover:text-[#09090B]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        {!lead ? (
          <div className="mt-10 rounded-2xl border border-[#09090B]/[0.08] bg-[#F6F6F7] px-6 py-14 text-center text-sm text-[#52525B]">
            <p>{STUDY_FIXTURE.emptyText}</p>
            <button
              type="button"
              onClick={() => setSelected('all')}
              className="mt-4 inline-flex min-h-10 items-center rounded-full bg-[#09090B] px-5 text-xs font-semibold text-white"
            >
              {STUDY_FIXTURE.resetLabel}
            </button>
          </div>
        ) : (
          <>
            <section className="mt-8 grid gap-6 overflow-hidden rounded-[24px] border border-[#09090B]/[0.08] bg-[#F6F6F7] p-4 sm:p-6 lg:grid-cols-12 lg:items-center">
              <div className="aspect-[16/10] overflow-hidden rounded-[18px] bg-[#E4E4E7] lg:col-span-7">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={lead.poster} alt={lead.title} className="size-full object-cover" />
              </div>
              <div className="space-y-4 lg:col-span-5 lg:px-4">
                <p className="text-xs font-semibold text-[#CC1573]">
                  {lead.categoryLabel} · {lead.duration} · {lead.aspect}
                </p>
                <h2 className="text-2xl font-bold tracking-[-0.03em] break-keep sm:text-3xl">
                  {lead.title}
                </h2>
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center rounded-full bg-[#FF58AE] px-6 text-sm font-semibold text-[#09090B] transition-colors hover:bg-[#FF389F]"
                >
                  {STUDY_FIXTURE.tryCta} →
                </button>
              </div>
            </section>

            <ul className="mt-8 grid grid-cols-2 gap-5 sm:grid-cols-3">
              {rest.map((card) => (
                <li key={card.slug} className="group">
                  <div className="relative aspect-[4/5] overflow-hidden rounded-[20px] bg-[#F4F4F5]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={card.poster}
                      alt={card.title}
                      className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  </div>
                  <div className="mt-3 flex items-baseline justify-between gap-2">
                    <h3 className="truncate text-[15px] font-semibold text-[#09090B]">{card.title}</h3>
                    <span className="shrink-0 text-xs text-[#71717A] tabular-nums">{card.duration}</span>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
