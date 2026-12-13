'use client';

import { useEffect, useState, type ReactNode } from 'react';
import type { Dictionary } from '@/messages/en';
import type { Locale } from '@/lib/i18n/config';
import { formatDate } from '@/lib/i18n/format';
import type { PromptCard } from '@/lib/prompts/catalog';
import { PromptCardView } from '@/components/prompts/prompt-card';
import type { PromptLabels } from '@/components/prompts/labels';
import { CreativeAvatar } from '@/components/makers/identity';
import { makerBlogPostHref, postEditorHref } from '@/lib/posts/links';
import type { PostStatus } from '@/lib/posts/schema';
import type { PublicPostSummary } from '@/lib/posts/public';
import {
  InlineExpandablePostCard,
  type InlineFullPostPayload,
} from '@/components/posts/inline-expandable-post-card';

export type AccountTabKey =
  | 'all'
  | 'blog'
  | 'templates'
  | 'creations'
  | 'selfies'
  | 'settings';

export interface AccountOwnerPostItem {
  id: string;
  status: PostStatus;
  summaryCard: PublicPostSummary;
  fullPost: InlineFullPostPayload | null;
}

export interface AccountStudioCreationItem {
  id: string;
  sessionId: string;
  medium: 'image' | 'video';
  modelLabel: string;
  prompt: string;
  outputUrl: string | null;
  createdAt: string;
}

/**
 * Obsidian Image-4 owner studio shell for `/account`:
 * Left identity rail (avatar, display name, real counts, primary `+ 새로 만들기` CTA)
 * + Right stage with segmented tabs (`전체 · 블로그 · 내 템플릿 · 생성물 · 셀카 · 계정 설정`).
 *
 * Defaults to `tab === 'all'` on initial SSR so all legacy `/account` sections, markers, and
 * forms (`data-selfie-account`, `data-creator-campaign-hub`, `data-my-renders`,
 * `data-account-deletion`, notification preferences, sign-out) remain rendered cleanly.
 */
export function ObsidianAccountShell({
  locale,
  accountCopy,
  blogCopy,
  recipeCopy,
  makersCopy,
  workspaceTitle,
  promptLabels,
  signedIn,
  displayName,
  handle,
  headline,
  email,
  avatarSrc,
  isMakerActive,
  makerBlogEnabled,
  selfieCount,
  renderCount,
  studioTotalCount,
  renderTotalCount,
  ownerPosts,
  ownerTemplates,
  studioCreations,
  studioHref,
  publicProfileHref,
  workspaceHref,
  profileCard,
  selfieSection,
  socialCard,
  campaignHub,
  subscriptionCard,
  lookSetting,
  notificationsPanel,
  rendersActivity,
  accountActions,
  communityLink,
}: {
  locale: Locale;
  accountCopy: Dictionary['account'];
  blogCopy: Dictionary['makerBlog'];
  recipeCopy: Dictionary['makerRecipe'];
  makersCopy: { eyebrow: string; ownerEditProfile: string };
  workspaceTitle: string;
  promptLabels: PromptLabels;
  signedIn: boolean;
  displayName: string;
  handle: string | null;
  headline: string | null;
  email: string | null;
  avatarSrc: string | null;
  isMakerActive: boolean;
  makerBlogEnabled: boolean;
  selfieCount: number;
  renderCount: number;
  studioTotalCount?: number;
  renderTotalCount?: number;
  ownerPosts: AccountOwnerPostItem[];
  ownerTemplates: PromptCard[];
  studioCreations: AccountStudioCreationItem[];
  studioHref: string;
  publicProfileHref: string | null;
  workspaceHref: string;
  profileCard: ReactNode;
  selfieSection: ReactNode;
  socialCard: ReactNode;
  campaignHub: ReactNode;
  subscriptionCard: ReactNode;
  lookSetting: ReactNode;
  notificationsPanel: ReactNode;
  rendersActivity: ReactNode;
  accountActions: ReactNode;
  communityLink: ReactNode;
}) {
  const [tab, setTab] = useState<AccountTabKey>('all');
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const paramTab = new URLSearchParams(window.location.search).get('tab');
    const validTabs: readonly AccountTabKey[] = ['all', 'blog', 'templates', 'creations', 'selfies', 'settings'];
    if (paramTab && (validTabs as readonly string[]).includes(paramTab)) {
      setTab(paramTab as AccountTabKey);
    }
    const rawHash = window.location.hash.replace(/^#/, '');
    if (rawHash) {
      requestAnimationFrame(() => {
        document.getElementById(rawHash)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    }
  }, []);
  const copy = accountCopy;
  const showBlogSection = makerBlogEnabled && (isMakerActive || ownerPosts.length > 0);
  const showTemplatesSection = isMakerActive || ownerTemplates.length > 0;
  const effectiveStudioCount = studioTotalCount ?? studioCreations.length;
  const effectiveRenderCount = renderTotalCount ?? renderCount;
  const totalCreationsCount = effectiveStudioCount + effectiveRenderCount;

  const tabs: Array<{ id: AccountTabKey; label: string; count?: number }> = [
    { id: 'all', label: copy.tabAll },
    ...(showBlogSection ? [{ id: 'blog' as const, label: copy.tabBlog, count: ownerPosts.length }] : []),
    ...(showTemplatesSection
      ? [{ id: 'templates' as const, label: copy.tabTemplates, count: ownerTemplates.length }]
      : []),
    { id: 'creations', label: copy.tabCreations, count: totalCreationsCount },
    { id: 'selfies', label: copy.tabSelfies, count: selfieCount },
    { id: 'settings', label: copy.tabSettings },
  ];

  const isVisible = (section: Exclude<AccountTabKey, 'all'>) => tab === 'all' || tab === section;

  const statusLabelFor = (status: PostStatus) => {
    if (status === 'published') return blogCopy.statusPublished;
    if (status === 'hidden') return blogCopy.statusHidden;
    return blogCopy.statusDraft;
  };

  return (
    <div className="mt-4 grid gap-10 lg:grid-cols-[20rem_minmax(0,1fr)] lg:items-start">
      {/* Left Identity Rail (single primary Magnific Pink CTA `#FF58AE`) */}
      <aside className="min-w-0 rounded-[24px] border border-[#27272A] bg-[#101013] p-5 sm:p-6 lg:sticky lg:top-24">
        <div className="min-w-0">
          <div className="relative -mt-14 w-fit rounded-full bg-[#08080A] p-1.5 shadow-[0_14px_40px_-16px_rgba(0,0,0,0.65)]">
            <CreativeAvatar handle={handle ?? displayName} name={displayName} src={avatarSrc} size={96} eager />
          </div>

          <p className="mt-4 text-xs font-medium text-[#A1A1AA]">{copy.eyebrow}</p>
          <h1 className="audience-title mt-1.5 break-words text-[#EFEFF1]">
            {displayName}
          </h1>

          {handle ? (
            <p className="mt-1.5 font-mono text-sm text-[#A1A1AA] break-all">@{handle}</p>
          ) : email ? (
            <p className="mt-1.5 text-xs text-[#A1A1AA] break-all">{email}</p>
          ) : null}

          {headline && (
            <p className="mt-3 text-sm leading-snug text-[#EFEFF1]/85">{headline}</p>
          )}

          {signedIn && (
            <dl className="mt-5 grid grid-cols-2 gap-3 border-y border-[#27272A] py-4 text-xs">
              <div>
                <dt className="text-[#A1A1AA]">{copy.statSelfies}</dt>
                <dd className="mt-1 text-base font-bold tabular-nums text-[#EFEFF1]">{selfieCount}</dd>
              </div>
              <div>
                <dt className="text-[#A1A1AA]">{copy.statCreations}</dt>
                <dd className="mt-1 text-base font-bold tabular-nums text-[#EFEFF1]">{totalCreationsCount}</dd>
              </div>
              <div>
                <dt className="text-[#A1A1AA]">{copy.statTemplates}</dt>
                <dd className="mt-1 text-base font-bold tabular-nums text-[#EFEFF1]">{ownerTemplates.length}</dd>
              </div>
              <div>
                <dt className="text-[#A1A1AA]">{copy.statBlog}</dt>
                <dd className="mt-1 text-base font-bold tabular-nums text-[#EFEFF1]">{ownerPosts.length}</dd>
              </div>
            </dl>
          )}

          <div className="mt-5 flex flex-col gap-2.5">
            <a
              href={studioHref}
              data-account-studio-cta
              className="inline-flex min-h-11 items-center justify-center rounded-full bg-[#FF58AE] px-5 text-sm font-bold text-[#09090B] transition-colors hover:bg-[#FF389F]"
            >
              {copy.studioCreateCta}
            </a>
            {showBlogSection && (
              <a
                href={postEditorHref('new')}
                data-account-write-post
                className="inline-flex min-h-11 items-center justify-center rounded-full border border-[#27272A] bg-[#18181C] px-4 text-sm font-medium text-[#EFEFF1] transition-colors hover:border-[#3F3F46] hover:bg-[#27272A]"
              >
                {copy.writePostCta}
              </a>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
              {publicProfileHref && (
                <a
                  href={publicProfileHref}
                  className="inline-flex min-h-9 items-center rounded-full border border-[#27272A] bg-[#18181C] px-3 text-[#EFEFF1] transition-colors hover:border-[#3F3F46]"
                >
                  {makersCopy.eyebrow} →
                </a>
              )}
              {isMakerActive && (
                <a
                  href={workspaceHref}
                  className="inline-flex min-h-9 items-center rounded-full border border-[#27272A] bg-[#18181C] px-3 text-[#A1A1AA] transition-colors hover:text-[#EFEFF1]"
                >
                  {makersCopy.ownerEditProfile}
                </a>
              )}
            </div>
          </div>
        </div>
      </aside>

      {/* Right Stage with Segmented Tabs */}
      <div className="min-w-0 space-y-8">
        <nav
          data-account-tabs
          aria-label={copy.eyebrow}
          className="flex flex-wrap items-center gap-2 border-b border-[#27272A] pb-4"
        >
          {tabs.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-account-tab={item.id}
                aria-pressed={active}
                onClick={() => setTab(item.id)}
                className={[
                  'inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-xs font-semibold transition-colors sm:text-sm',
                  active
                    ? 'bg-[#EFEFF1] text-[#08080A]'
                    : 'border border-[#27272A] bg-[#101013] text-[#A1A1AA] hover:border-[#3F3F46] hover:text-[#EFEFF1]',
                ].join(' ')}
              >
                <span>{item.label}</span>
                {typeof item.count === 'number' && (
                  <span className={active ? 'text-[#08080A]/75 tabular-nums' : 'text-[#A1A1AA] tabular-nums'}>
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Blog Section (owner drafts + published with instant inline expand) */}
        {showBlogSection && (
          <section
            data-account-blog-section
            className={isVisible('blog') ? 'space-y-4' : 'hidden'}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="font-display text-xl font-bold text-[#EFEFF1]">{copy.tabBlog}</h2>
              <a
                href={postEditorHref('new')}
                className="text-xs font-semibold text-[#FF58AE] hover:underline"
              >
                {copy.writePostCta}
              </a>
            </div>
            {ownerPosts.length > 0 ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {ownerPosts.map((item) => (
                  <InlineExpandablePostCard
                    key={item.id}
                    post={item.summaryCard}
                    handle={handle ?? 'me'}
                    locale={locale}
                    readTimeTemplate={blogCopy.readTime}
                    promptLabels={promptLabels}
                    blogCopy={blogCopy}
                    recipeCopy={recipeCopy}
                    signinHref={`/auth/signin?next=${encodeURIComponent('/account')}&locale=${locale}`}
                    hrefOverride={
                      item.status === 'published' && handle
                        ? makerBlogPostHref(locale, handle, item.summaryCard.slug)
                        : postEditorHref(item.id)
                    }
                    hideFullLink={item.status !== 'published' || !handle}
                    badgeLabel={statusLabelFor(item.status)}
                    editHref={postEditorHref(item.id)}
                    editLabel={blogCopy.workspaceEdit}
                    initialFullPost={item.fullPost}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-[20px] border border-[#27272A] bg-[#101013] p-6 text-sm text-[#A1A1AA]">
                <p>{copy.emptyBlog}</p>
                <a
                  href={postEditorHref('new')}
                  className="mt-4 inline-flex min-h-10 items-center rounded-full border border-[#27272A] bg-[#18181C] px-4 text-xs font-semibold text-[#EFEFF1] hover:border-[#3F3F46]"
                >
                  {copy.writePostCta}
                </a>
              </div>
            )}
          </section>
        )}

        {/* My Templates Section */}
        {showTemplatesSection && (
          <section
            data-account-templates-section
            className={isVisible('templates') ? 'space-y-4' : 'hidden'}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="font-display text-xl font-bold text-[#EFEFF1]">{copy.tabTemplates}</h2>
              <a href={workspaceHref} className="text-xs font-semibold text-[#A1A1AA] hover:text-[#EFEFF1]">
                {workspaceTitle} →
              </a>
            </div>
            {ownerTemplates.length > 0 ? (
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {ownerTemplates.map((card) => (
                  <PromptCardView
                    key={card.slug}
                    card={card}
                    locale={locale}
                    labels={promptLabels}
                    linkAuthor={false}
                    theme="dark"
                  />
                ))}
              </div>
            ) : (
              <p className="rounded-[20px] border border-[#27272A] bg-[#101013] p-6 text-sm text-[#A1A1AA]">
                {copy.emptyTemplates}
              </p>
            )}
          </section>
        )}

        {/* Creations Section (Twing Studio v1->v2 runs + template renders) */}
        <section
          data-account-creations-section
          className={isVisible('creations') ? 'space-y-6' : 'hidden'}
        >
          {studioCreations.length > 0 ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h2 className="font-display text-xl font-bold text-[#EFEFF1]">{copy.tabCreations}</h2>
                <a href={studioHref} className="text-xs font-semibold text-[#FF58AE] hover:underline">
                  {copy.studioCreateCta}
                </a>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {studioCreations.map((run) => (
                  <article
                    key={run.id}
                    data-account-creation-run={run.id}
                    className="flex flex-col overflow-hidden rounded-[18px] border border-[#27272A] bg-[#101013] p-3.5"
                  >
                    <div className="aspect-[4/5] w-full overflow-hidden rounded-[12px] bg-[#18181C]">
                      {run.outputUrl ? (
                        run.medium === 'video' ? (
                          <video
                            src={`${run.outputUrl}#t=0.1`}
                            muted
                            playsInline
                            preload="metadata"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element -- freestyle studio run media URL
                          <img
                            src={run.outputUrl}
                            alt={run.prompt}
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-cover"
                          />
                        )
                      ) : null}
                    </div>
                    <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-[#EFEFF1]/90">
                      {run.prompt}
                    </p>
                    <div className="mt-auto flex items-center justify-between gap-2 pt-3 text-[11px] text-[#A1A1AA]">
                      <span className="truncate">
                        {run.modelLabel} · {formatDate(run.createdAt, locale) ?? ''}
                      </span>
                      <a
                        href={`${studioHref}?project=${encodeURIComponent(run.sessionId)}`}
                        className="shrink-0 font-semibold text-[#FF58AE] hover:underline"
                      >
                        {copy.refineInStudio} →
                      </a>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          ) : tab === 'creations' && renderCount === 0 ? (
            <div className="rounded-[20px] border border-[#27272A] bg-[#101013] p-6 text-sm text-[#A1A1AA]">
              <p>{copy.emptyCreations}</p>
            </div>
          ) : null}
          {rendersActivity}
        </section>

        {/* Selfies Section */}
        {selfieSection ? (
          <div className={isVisible('selfies') ? '' : 'hidden'}>{selfieSection}</div>
        ) : null}

        {/* Settings & Account Actions */}
        <div className={isVisible('settings') ? 'space-y-6' : 'hidden'}>
          {profileCard}
          {socialCard}
          {campaignHub}
          {subscriptionCard}
          {lookSetting}
          <div id="campaign-notifications" className="scroll-mt-24">
            {notificationsPanel}
          </div>
          {accountActions}
          {communityLink}
        </div>
      </div>
    </div>
  );
}
