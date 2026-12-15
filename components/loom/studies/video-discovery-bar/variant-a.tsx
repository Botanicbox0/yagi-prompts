'use client';

import { useEffect, useState } from 'react';
import { STUDY_FIXTURE } from './fixture';

export default function VariantA({ state }: { state: string }) {
  const [selected, setSelected] = useState<string>('all');
  const [onlyNew, setOnlyNew] = useState(false);

  useEffect(() => {
    if (state === 'filtered') {
      setSelected('editorial-beauty');
      setOnlyNew(false);
    } else if (state === 'empty') {
      setSelected('pet');
      setOnlyNew(false);
    } else {
      setSelected('all');
      setOnlyNew(false);
    }
  }, [state]);

  const visible = STUDY_FIXTURE.cards.filter((card) => {
    if (onlyNew && !card.isNew) return false;
    if (selected !== 'all' && card.category !== selected) return false;
    return true;
  });

  return (
    <div className="min-h-screen bg-white text-[#09090B]">
      <div className="mx-auto max-w-[1360px] px-5 pt-10 pb-20 sm:px-8">
        <h1 className="text-[clamp(1.9rem,3.4vw,2.6rem)] font-bold tracking-[-0.035em] break-keep">
          {STUDY_FIXTURE.heading}
        </h1>

        <div className="mt-6 flex items-center gap-7 border-b border-[#09090B]/[0.08]">
          <span className="border-b-2 border-[#09090B] pb-3 text-sm font-semibold text-[#09090B]">
            {STUDY_FIXTURE.tabs.video}
          </span>
          <span className="pb-3 text-sm font-medium text-[#71717A]">{STUDY_FIXTURE.tabs.image}</span>
        </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
            <div className="inline-flex shrink-0 items-center rounded-xl bg-[#F6F6F7] p-1">
              <button
                type="button"
                onClick={() => {
                  setSelected('all');
                  setOnlyNew(false);
                }}
                className={`min-h-9 rounded-lg px-3.5 text-[13px] font-medium transition-colors ${
                  selected === 'all' && !onlyNew
                    ? 'bg-[#09090B] text-white'
                    : 'text-[#52525B] hover:text-[#09090B]'
                }`}
              >
                {STUDY_FIXTURE.allLabel}
              </button>
              <button
                type="button"
                onClick={() => setOnlyNew((v) => !v)}
                className={`min-h-9 rounded-lg px-3.5 text-[13px] font-medium transition-colors ${
                  onlyNew ? 'bg-[#09090B] text-white' : 'text-[#52525B] hover:text-[#09090B]'
                }`}
              >
                {STUDY_FIXTURE.newLabel}
              </button>
            </div>

            <span aria-hidden="true" className="h-4 w-px shrink-0 bg-[#09090B]/10" />

            <div className="inline-flex shrink-0 items-center rounded-xl bg-[#F6F6F7] p-1">
              {STUDY_FIXTURE.categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelected((cur) => (cur === cat.id ? 'all' : cat.id))}
                  className={`min-h-9 rounded-lg px-3.5 text-[13px] font-medium whitespace-nowrap transition-colors ${
                    selected === cat.id
                      ? 'bg-[#09090B] text-white'
                      : 'text-[#52525B] hover:text-[#09090B]'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3 text-[13px] text-[#63636B] tabular-nums">
            <span>{STUDY_FIXTURE.countPattern.replace('{count}', String(visible.length))}</span>
            {(selected !== 'all' || onlyNew) && (
              <button
                type="button"
                onClick={() => {
                  setSelected('all');
                  setOnlyNew(false);
                }}
                className="font-medium text-[#09090B] underline underline-offset-4"
              >
                {STUDY_FIXTURE.resetLabel}
              </button>
            )}
          </div>
        </div>

        {visible.length === 0 ? (
          <div className="mt-10 rounded-2xl border border-[#09090B]/[0.08] bg-[#F6F6F7] px-6 py-12 text-sm text-[#52525B]">
            {STUDY_FIXTURE.emptyText}
          </div>
        ) : (
          <ul className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {visible.map((card) => (
              <li key={card.slug} className="group">
                <div className="relative aspect-[4/5] overflow-hidden rounded-[20px] bg-[#F4F4F5]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={card.poster}
                    alt={card.title}
                    className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                  {card.isNew ? (
                    <span className="absolute top-2.5 left-2.5 rounded-full bg-black/50 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-md">
                      신규
                    </span>
                  ) : null}
                </div>
                <h2 className="mt-3 line-clamp-1 text-[15px] font-semibold tracking-[-0.015em] text-[#09090B]">
                  {card.title}
                </h2>
                <p className="mt-1 text-xs text-[#71717A] tabular-nums">
                  {card.duration} · {card.aspect}
                  {card.authorHandle ? ` · by @${card.authorHandle}` : ''}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
