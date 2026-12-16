'use client';

import { useState } from 'react';
import type { Locale } from '@/lib/i18n/config';
import { postEditorHref } from '@/lib/posts/links';

const QUICK_CHIPS_KO = [
  '의상을 블랙 수트로 변경',
  '배경 조명을 더 영화처럼',
  '카메라 무빙을 조금 더 천천히',
  '표정을 더 자연스럽게',
] as const;

const QUICK_CHIPS_EN = [
  'Switch outfit to a tailored black suit',
  'Make lighting warmer and more cinematic',
  'Slow down the camera movement',
  'Keep the facial expression more natural',
] as const;

export function RenderIterateAndMonetize({
  renderId,
  locale,
  showWritePost,
  writePostLabel,
}: {
  renderId: string;
  locale: Locale;
  showWritePost: boolean;
  writePostLabel?: string;
}) {
  const isKo = locale === 'ko';
  const [editPrompt, setEditPrompt] = useState('');
  const [infoOpen, setInfoOpen] = useState(false);

  const chips = isKo ? QUICK_CHIPS_KO : QUICK_CHIPS_EN;
  const trimmed = editPrompt.trim();
  const studioV2Href = `/${locale}/direct?fromRender=${encodeURIComponent(renderId)}${
    trimmed ? `&prompt=${encodeURIComponent(trimmed)}` : ''
  }`;
  const templateHref = `/creators/workspace/formats/new?fromRender=${encodeURIComponent(renderId)}`;

  return (
    <div className="mt-6 space-y-4">
      {/* Conversational v1 -> v2 Refinement Box (Promoted LOOM Variant A) */}
      <section
        data-render-v2-refine
        className="rounded-3xl border border-[#09090B]/[0.1] bg-[#F6F6F7] p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold tracking-[-0.02em] text-[#09090B]">
            {isKo ? '수정이 필요하신가요? 대화로 v2 다듬기' : 'Need a tweak? Refine v2 in conversation'}
          </h2>
          <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#52525B]">
            {isKo ? 'Twing Studio 프로젝트 연동' : 'Twing Studio Linked'}
          </span>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed break-keep text-[#52525B]">
          {isKo
            ? '이 결과물과 이전 얼굴·의상 레퍼런스를 그대로 불러와, 아쉬운 부분만 말로 고쳐 v2를 만들 수 있습니다.'
            : 'Reload this result with its original references in Twing Studio and describe just what you want changed for v2.'}
        </p>

        <div className="mt-3.5 flex flex-wrap gap-1.5">
          {chips.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => setEditPrompt(chip)}
              className="rounded-full border border-[#09090B]/[0.09] bg-white px-3 py-1.5 text-[11px] font-medium text-[#52525B] transition-colors hover:border-[#09090B] hover:text-[#09090B]"
            >
              {chip}
            </button>
          ))}
        </div>

        <form
          className="mt-3.5 flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            window.location.assign(studioV2Href);
          }}
        >
          <input
            type="text"
            value={editPrompt}
            onChange={(e) => setEditPrompt(e.target.value)}
            aria-label={isKo ? 'v2 수정 요청 입력' : 'Describe your v2 edit'}
            placeholder={
              isKo
                ? '예: 의상을 블랙 수트로 바꾸고 카메라 무빙을 천천히'
                : 'e.g. Switch outfit to a black suit and slow the camera pan'
            }
            className="min-h-11 flex-1 rounded-full border border-[#09090B]/15 bg-white px-4 text-xs text-[#09090B] outline-none focus:border-[#09090B]"
          />
          <a
            href={studioV2Href}
            data-render-v2-cta
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full bg-[#09090B] px-5 text-xs font-bold text-white transition-colors hover:bg-[#27272A]"
          >
            {isKo ? 'Twing Studio에서 v2 만들기 →' : 'Open v2 in Twing Studio →'}
          </a>
        </form>
      </section>

      {/* Maker Monetization & Blog Bridge with Interactive Hover/Focus Explanation Popover */}
      <section
        data-render-maker-bridge
        className="flex flex-col justify-between gap-4 rounded-3xl border border-[#09090B]/[0.08] bg-white p-5 sm:flex-row sm:items-center"
      >
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-bold text-[#09090B]">
            {isKo ? '이 결과물이 마음에 드시나요?' : 'Love how this turned out?'}
          </p>
          <p className="text-xs leading-relaxed break-keep text-[#52525B]">
            {isKo
              ? '내 얼굴은 자동으로 빠지고 연출·포맷만 템플릿으로 공개해 수익을 만들거나, 제작 노트를 남길 수 있습니다.'
              : 'Your face photo is automatically stripped — publish only the scene format to earn from creations or write a production note.'}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div
            className="group/template relative"
            onMouseEnter={() => setInfoOpen(true)}
            onMouseLeave={() => setInfoOpen(false)}
          >
            <div className="inline-flex items-center gap-1">
              <a
                href={templateHref}
                data-render-template-publish
                onFocus={() => setInfoOpen(true)}
                onBlur={() => setInfoOpen(false)}
                className="inline-flex min-h-10 items-center rounded-full border border-[#09090B]/15 bg-white px-4 text-xs font-semibold text-[#09090B] transition-colors hover:border-[#09090B]"
              >
                {isKo ? '템플릿으로 등록' : 'Publish as template'}
              </a>
              <button
                type="button"
                aria-label={isKo ? '템플릿화 동작 방식 보기' : 'How template publishing works'}
                aria-expanded={infoOpen}
                onClick={() => setInfoOpen((prev) => !prev)}
                className="inline-flex size-7 items-center justify-center rounded-full border border-[#09090B]/15 bg-[#F6F6F7] text-[11px] font-bold text-[#52525B] hover:border-[#09090B] hover:text-[#09090B]"
              >
                ?
              </button>
            </div>

            <div
              role="tooltip"
              data-template-monetize-popover
              className={`absolute right-0 bottom-full z-30 mb-2.5 w-72 rounded-2xl border border-[#09090B]/12 bg-[#101013] p-4 text-xs text-[#EFEFF1] shadow-xl transition-opacity duration-150 sm:w-80 ${
                infoOpen
                  ? 'pointer-events-auto opacity-100'
                  : 'pointer-events-none opacity-0 group-hover/template:pointer-events-auto group-hover/template:opacity-100 group-focus-within/template:pointer-events-auto group-focus-within/template:opacity-100'
              }`}
            >
              <p className="font-bold text-white">
                {isKo ? '템플릿으로 등록하면 이렇게 동작해요' : 'How template publishing works'}
              </p>
              <ol className="mt-2.5 space-y-2 text-[11px] leading-relaxed text-[#D4D4D8]">
                <li>
                  <span className="font-semibold text-white">
                    {isKo ? '1. 내 얼굴 사진 자동 제외: ' : '1. Your face is stripped: '}
                  </span>
                  {isKo
                    ? '업로드한 본인 얼굴·전신 사진은 비공개로 보호되고 빈 얼굴 슬롯으로 바뀝니다.'
                    : 'Your personal photo stays private and is replaced by an empty buyer face slot.'}
                </li>
                <li>
                  <span className="font-semibold text-white">
                    {isKo ? '2. 연출·프롬프트만 포맷화: ' : '2. Only the format publishes: '}
                  </span>
                  {isKo
                    ? '카메라 무빙·조명·프롬프트와 의상/배경 레퍼런스만 재사용 가능한 템플릿으로 묶입니다.'
                    : 'Camera framing, lighting, prompt, and non-person references become a reusable format.'}
                </li>
                <li>
                  <span className="font-semibold text-white">
                    {isKo ? '3. 사용할 때마다 수익 적립: ' : '3. Earn on every creation: '}
                  </span>
                  {isKo
                    ? '다른 유저가 자기 얼굴로 만들 때마다 설정한 크리에이터 수익이 정산 내역에 쌓입니다.'
                    : 'Whenever others create with your format, creator royalties accrue to your balance.'}
                </li>
              </ol>
            </div>
          </div>

          {showWritePost ? (
            <a
              href={postEditorHref('new')}
              data-result-write-post
              className="inline-flex min-h-10 items-center rounded-full bg-[#F6F6F7] px-4 text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#ECECEF]"
            >
              {writePostLabel ?? (isKo ? '글 쓰기' : 'Write a post')} →
            </a>
          ) : null}
        </div>
      </section>
    </div>
  );
}
