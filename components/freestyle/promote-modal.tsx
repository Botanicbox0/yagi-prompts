'use client';

import { useState } from 'react';
import type { FreestyleAssetView, FreestyleRunView } from '@/lib/freestyle/contracts';
import type { Locale } from '@/lib/i18n/config';
import { getFreestyleCopy } from '@/messages/freestyle-studio';

const ROYALTY_OPTIONS = [0, 500, 1000, 2000, 3000, 5000] as const;

export interface PublishedTemplateChoice {
  slug: string;
  title: string;
  titleKo: string | null;
}

export interface PromoteModalProps {
  mode: 'template' | 'blog' | null;
  locale: Locale;
  sessionId: string;
  sessionTitle: string;
  run: FreestyleRunView | null;
  assets: FreestyleAssetView[];
  publishedTemplates: PublishedTemplateChoice[];
  onClose: () => void;
}

export function PromoteModal({
  mode,
  locale,
  sessionId,
  sessionTitle,
  run,
  assets,
  publishedTemplates,
  onClose,
}: PromoteModalProps) {
  const copy = getFreestyleCopy(locale);
  const [titleEn, setTitleEn] = useState(() =>
    sessionTitle.trim().length >= 3 ? sessionTitle.trim() : 'Twing Studio Look',
  );
  const [titleKo, setTitleKo] = useState(() =>
    sessionTitle.trim().length >= 3 ? sessionTitle.trim() : '',
  );
  const [royaltyKrw, setRoyaltyKrw] = useState<number>(1000);
  const [catalogListed, setCatalogListed] = useState(true);
  const [lockOutfit, setLockOutfit] = useState(() => assets.some((a) => a.role === 'outfit'));
  const [lockBackdrop, setLockBackdrop] = useState(() => assets.some((a) => a.role === 'backdrop'));
  const [includeRefVideo, setIncludeRefVideo] = useState(
    () => run?.videoMode === 'direct_reference',
  );
  const [rightsAgreed, setRightsAgreed] = useState(false);

  const [blogTitle, setBlogTitle] = useState(() =>
    sessionTitle.trim().length >= 3
      ? sessionTitle.trim()
      : locale === 'ko'
        ? 'Twing Studio 제작기'
        : 'Twing Studio Making-Of',
  );
  const [blogSummary, setBlogSummary] = useState('');
  const [templateSlug, setTemplateSlug] = useState<string>(publishedTemplates[0]?.slug ?? '');
  const [includePromptBlock, setIncludePromptBlock] = useState(true);

  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  if (!mode || !run) return null;

  const hasRefVideo = run.medium === 'video' && run.videoMode === 'direct_reference';

  async function submitTemplate() {
    if (busy || !rightsAgreed || !run) return;
    setBusy(true);
    setErrorCode(null);
    try {
      const res = await fetch(`/api/freestyle/sessions/${sessionId}/promote`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          runId: run.id,
          title: titleEn.trim(),
          titleKo: titleKo.trim() || undefined,
          royaltyKrw,
          catalogListed,
          lockOutfit,
          lockBackdrop,
          includeReferenceVideo: hasRefVideo ? includeRefVideo : false,
          rightsAgreed: true,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        code?: string;
        editorUrl?: string;
      };
      if (!res.ok || !data.ok || !data.editorUrl) {
        setErrorCode(data.code ?? 'unavailable');
        setBusy(false);
        return;
      }
      window.location.assign(data.editorUrl);
    } catch {
      setErrorCode('unavailable');
      setBusy(false);
    }
  }

  async function submitBlogDraft() {
    if (busy || !rightsAgreed || !run) return;
    setBusy(true);
    setErrorCode(null);
    try {
      const res = await fetch(`/api/freestyle/sessions/${sessionId}/blog-draft`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          runId: run.id,
          title: blogTitle.trim(),
          summary: blogSummary.trim() || undefined,
          templateSlug: templateSlug || null,
          includePromptBlock,
          rightsAgreed: true,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        code?: string;
        editorUrl?: string;
      };
      if (!res.ok || !data.ok || !data.editorUrl) {
        setErrorCode(data.code ?? 'unavailable');
        setBusy(false);
        return;
      }
      window.location.assign(data.editorUrl);
    } catch {
      setErrorCode('unavailable');
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="freestyle-promote-title"
      data-freestyle-promote-modal={mode}
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#08080A]/75 p-0 backdrop-blur-[8px] sm:items-center sm:p-4"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-[20px] border border-white/[0.12] bg-[#101013] p-6 text-[#EFEFF1] sm:rounded-[20px]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="freestyle-promote-title" className="text-xl font-bold text-[#EFEFF1]">
              {mode === 'template' ? copy.promoteModalTitle : copy.blogModalTitle}
            </h2>
            <p className="mt-1 text-sm text-[#EFEFF1]/65">
              {mode === 'template' ? copy.promoteModalSubtitle : copy.blogModalSubtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={copy.closeLabel}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#17171C] text-sm font-medium text-[#EFEFF1] hover:bg-white/[0.12]"
          >
            ✕
          </button>
        </div>

        {mode === 'template' ? (
          <div className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#EFEFF1]">
                {copy.promoteTitleKoLabel}
              </label>
              <input
                type="text"
                value={titleKo}
                onChange={(e) => setTitleKo(e.target.value)}
                maxLength={120}
                placeholder={locale === 'ko' ? '예: 비 오는 을지로 야간 화보' : 'Korean title'}
                className="mt-1.5 w-full rounded-[12px] border border-white/[0.12] bg-[#17171C] px-3.5 py-2.5 text-sm text-[#EFEFF1] placeholder:text-[#EFEFF1]/45 focus:border-[#EFEFF1]/40 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#EFEFF1]">
                {copy.promoteTitleEnLabel}
              </label>
              <input
                type="text"
                value={titleEn}
                onChange={(e) => setTitleEn(e.target.value)}
                minLength={3}
                maxLength={120}
                className="mt-1.5 w-full rounded-[12px] border border-white/[0.12] bg-[#17171C] px-3.5 py-2.5 text-sm text-[#EFEFF1] placeholder:text-[#EFEFF1]/45 focus:border-[#EFEFF1]/40 focus:outline-none"
              />
            </div>

            <div>
              <p className="text-xs font-semibold text-[#EFEFF1]">{copy.promoteRoyaltyLabel}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {ROYALTY_OPTIONS.map((amount) => (
                  <button
                    key={amount}
                    type="button"
                    aria-pressed={royaltyKrw === amount}
                    onClick={() => setRoyaltyKrw(amount)}
                    className={[
                      'inline-flex min-h-9 items-center rounded-full border px-3.5 text-xs font-semibold tabular-nums transition-colors duration-[160ms]',
                      royaltyKrw === amount
                        ? 'border-[#EFEFF1] bg-[#EFEFF1] text-[#09090B]'
                        : 'border-white/[0.12] bg-[#17171C] text-[#EFEFF1] hover:border-white/[0.28]',
                    ].join(' ')}
                  >
                    +{amount.toLocaleString(locale === 'en' ? 'en-US' : 'ko-KR')}원
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs font-medium text-[#EFEFF1]/65">
                {copy.promotePerMakePattern.replace(
                  '{amount}',
                  royaltyKrw.toLocaleString(locale === 'en' ? 'en-US' : 'ko-KR'),
                )}
              </p>
            </div>

            <div>
              <p className="text-xs font-semibold text-[#EFEFF1]">{copy.promoteVisibilityLabel}</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={catalogListed}
                  onClick={() => setCatalogListed(true)}
                  className={[
                    'rounded-[12px] border px-3 py-2 text-xs font-medium transition-colors duration-[160ms]',
                    catalogListed
                      ? 'border-[#EFEFF1] bg-[#EFEFF1] text-[#09090B]'
                      : 'border-white/[0.12] bg-[#17171C] text-[#EFEFF1]',
                  ].join(' ')}
                >
                  {copy.promoteVisibilityPublic}
                </button>
                <button
                  type="button"
                  aria-pressed={!catalogListed}
                  onClick={() => setCatalogListed(false)}
                  className={[
                    'rounded-[12px] border px-3 py-2 text-xs font-medium transition-colors duration-[160ms]',
                    !catalogListed
                      ? 'border-[#EFEFF1] bg-[#EFEFF1] text-[#09090B]'
                      : 'border-white/[0.12] bg-[#17171C] text-[#EFEFF1]',
                  ].join(' ')}
                >
                  {copy.promoteVisibilityBlogOnly}
                </button>
              </div>
            </div>

            <div className="space-y-2 rounded-[12px] border border-white/[0.08] bg-[#17171C] p-3.5 text-xs text-[#EFEFF1]">
              <label className="flex cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={lockOutfit}
                  onChange={(e) => setLockOutfit(e.target.checked)}
                  className="h-4 w-4 accent-[#EFEFF1]"
                />
                <span>{copy.promoteLockOutfit}</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={lockBackdrop}
                  onChange={(e) => setLockBackdrop(e.target.checked)}
                  className="h-4 w-4 accent-[#EFEFF1]"
                />
                <span>{copy.promoteLockBackdrop}</span>
              </label>
              {hasRefVideo && (
                <label className="flex cursor-pointer items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={includeRefVideo}
                    onChange={(e) => setIncludeRefVideo(e.target.checked)}
                    className="h-4 w-4 accent-[#EFEFF1]"
                  />
                  <span>
                    {locale === 'ko'
                      ? '직접 참조한 레퍼런스 영상의 모션·구도도 템플릿에 함께 포함'
                      : 'Include direct reference clip motion in template'}
                  </span>
                </label>
              )}
              <p className="pt-1 text-[11px] leading-relaxed text-[#EFEFF1]/60">
                {copy.promotePrivacyNotice}
              </p>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#EFEFF1]">
                {copy.blogTitleLabel}
              </label>
              <input
                type="text"
                value={blogTitle}
                onChange={(e) => setBlogTitle(e.target.value)}
                minLength={3}
                maxLength={120}
                className="mt-1.5 w-full rounded-[12px] border border-white/[0.12] bg-[#17171C] px-3.5 py-2.5 text-sm text-[#EFEFF1] focus:border-[#EFEFF1]/40 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#EFEFF1]">
                {copy.blogSummaryLabel}
              </label>
              <input
                type="text"
                value={blogSummary}
                onChange={(e) => setBlogSummary(e.target.value)}
                maxLength={200}
                className="mt-1.5 w-full rounded-[12px] border border-white/[0.12] bg-[#17171C] px-3.5 py-2.5 text-sm text-[#EFEFF1] focus:border-[#EFEFF1]/40 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#EFEFF1]">
                {copy.blogTemplateLabel}
              </label>
              <select
                value={templateSlug}
                onChange={(e) => setTemplateSlug(e.target.value)}
                className="mt-1.5 w-full rounded-[12px] border border-white/[0.12] bg-[#17171C] px-3.5 py-2.5 text-sm text-[#EFEFF1] focus:border-[#EFEFF1]/40 focus:outline-none"
              >
                <option value="">{copy.blogTemplateNone}</option>
                {publishedTemplates.map((tpl) => (
                  <option key={tpl.slug} value={tpl.slug}>
                    {locale === 'ko' && tpl.titleKo ? tpl.titleKo : tpl.title}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-[12px] border border-white/[0.08] bg-[#17171C] p-3 text-xs text-[#EFEFF1]">
              <input
                type="checkbox"
                checked={includePromptBlock}
                onChange={(e) => setIncludePromptBlock(e.target.checked)}
                className="h-4 w-4 accent-[#EFEFF1]"
              />
              <span>
                {locale === 'ko'
                  ? '블로그 글에 사용한 프롬프트·모델 블록 포함하기'
                  : 'Include direction prompt & model block in blog draft'}
              </span>
            </label>
          </div>
        )}

        <label className="mt-5 flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-[#EFEFF1]/85">
          <input
            type="checkbox"
            checked={rightsAgreed}
            onChange={(e) => setRightsAgreed(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 accent-[#EFEFF1]"
          />
          <span>{mode === 'template' ? copy.promoteRightsCheck : copy.blogRightsCheck}</span>
        </label>

        {errorCode && (
          <p role="alert" className="mt-3 text-xs font-medium text-[#FF8CC6]">
            {copy.errors[errorCode] ?? copy.errors.unavailable}
          </p>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 items-center rounded-full border border-white/[0.12] bg-[#17171C] px-5 text-sm font-medium text-[#EFEFF1] hover:border-white/[0.24]"
          >
            {copy.cancelLabel}
          </button>
          <button
            type="button"
            disabled={
              busy ||
              !rightsAgreed ||
              (mode === 'template' ? titleEn.trim().length < 3 : blogTitle.trim().length < 3)
            }
            onClick={() => void (mode === 'template' ? submitTemplate() : submitBlogDraft())}
            className="inline-flex min-h-11 items-center rounded-full bg-[#FF58AE] px-6 text-sm font-semibold text-[#09090B] transition-colors duration-[160ms] hover:bg-[#FF389F] disabled:opacity-45"
          >
            {mode === 'template' ? copy.promoteSubmitCta : copy.blogSubmitCta}
          </button>
        </div>
      </div>
    </div>
  );
}
