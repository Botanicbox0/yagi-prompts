import { redirect } from 'next/navigation';
import { getViewer } from '@/lib/auth/viewer';
import { getSqlRunner } from '@/lib/db/connect';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { getLocaleFromHeaders } from '@/lib/i18n/server';
import { IDENTITY_SELFIE_PATH, safeNextPath } from '@/lib/identity/links';
import { selfieLibrary, selfieLimit, type SelfieLibrary } from '@/lib/identity/selfie-service';
import { templatesHref } from '@/lib/prompts/links';
import { AppHeader } from '@/components/app/app-header';
import { PersonalIdentity } from '@/components/audience/personal-identity';
import { SelfieLibraryPanel } from '@/components/identity/selfie-grid';

/**
 * `/identity/selfie?next=…` — the standalone place for the saved photos (founder, 2026-10-22): see
 * them, add one (up to IDENTITY_SELFIE_LIMIT), change, make default, note, delete. The studio asks
 * "이 얼굴로 만들까요?" over the same photos; this page is the entry from the account, the header
 * menu, the brand studio and the community, and the way to manage them without buying anything.
 * `?add=1` / `?change=1` open straight on the uploader (add while there is room, change when full).
 */
export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false } };

export default async function SelfiePage({ searchParams }: { searchParams: Promise<{ next?: string; change?: string; add?: string }> }) {
  const query = await searchParams;
  const next = safeNextPath(query.next);
  const change = query.change === '1';
  const add = query.add === '1';
  // The way back to THIS page, with its own way back kept: used by the chooser redirect and by a mid-save sign-in.
  const here = new URLSearchParams({ ...(next ? { next } : {}), ...(change ? { change: '1' } : {}), ...(add ? { add: '1' } : {}) }).toString();
  const herePath = `${IDENTITY_SELFIE_PATH}${here ? `?${here}` : ''}`;
  const viewer = await getViewer();
  if (!viewer.userId) redirect(`/auth/choose?next=${encodeURIComponent(herePath)}`);
  const locale = await getLocaleFromHeaders();
  const dict = getDictionary(locale);
  const copy = dict.selfie;
  let library: SelfieLibrary | null = null;
  try {
    const sql = await getSqlRunner();
    if (sql) library = await selfieLibrary(sql, viewer.userId, selfieLimit());
  } catch { /* Missing cloud migration: the page says so instead of a 500. */ }
  return (
    <PersonalIdentity>
      {/* Promoted Desktop A (Light Dual-Slot Portrait Studio + 3-Tip Rail) · Mobile D (Obsidian AI Casting Profile) */}
      <div
        data-section
        data-theme="light"
        className="section min-h-screen bg-[#08080A] text-[#EFEFF1] lg:bg-white lg:text-[#09090B]"
      >
        <AppHeader locale={locale} dict={dict} rest={IDENTITY_SELFIE_PATH} signedIn />
        <main id="main" data-identity-selfie className="mx-auto w-full max-w-[1160px] px-4 py-8 sm:px-8 sm:py-12">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
              <p className="text-[11px] font-semibold tracking-[0.06em] text-[#A1A1AA] uppercase lg:text-[#63636B]">
                {locale === 'ko' ? 'AI 캐스팅 프로필 · 비공개 암호화 보관' : 'AI CASTING PROFILE · ENCRYPTED PRIVATE STORAGE'}
              </p>
              <h1 className="audience-title mt-2 max-w-[22ch] break-keep text-white lg:text-[#09090B]">
                {copy.title}
              </h1>
              <p className="mt-3 max-w-[56ch] text-sm leading-relaxed break-keep text-[#D4D4D8] sm:text-base lg:text-[#52525B]">
                {copy.intro}
              </p>
            </div>
            <span className="rounded-full border border-white/[0.12] bg-[#101013] px-3 py-1 text-xs font-medium text-[#D4D4D8] lg:border-[#09090B]/10 lg:bg-[#F6F6F7] lg:text-[#52525B]">
              {locale === 'ko' ? '본인 외 비공개 · 언제든 즉시 삭제 가능' : 'Private to you · delete anytime'}
            </span>
          </div>

          {/* Dual-Slot Visual Guide Strip: Front Anchor (Required) + Full-Body Reference (Optional) */}
          <div
            data-selfie-dual-slot-guide
            className="mt-7 grid gap-4 sm:grid-cols-2 lg:max-w-[780px]"
          >
            <div className="flex items-center gap-3.5 rounded-2xl border border-white/[0.1] bg-[#101013] p-3.5 lg:border-[#09090B]/[0.09] lg:bg-white">
              {/* eslint-disable-next-line @next/next/no-img-element -- official front anchor reference */}
              <img
                src="/reel/onboarding/front-anchor-ref.jpg"
                alt={locale === 'ko' ? '정면 얼굴 사진 예시' : 'Front portrait example'}
                className="h-20 w-16 shrink-0 rounded-xl object-cover object-top"
              />
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-white lg:text-[#09090B]">
                    {locale === 'ko' ? '1. 정면 얼굴 사진' : '1. Front Portrait'}
                  </span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-[#09090B] lg:bg-[#09090B] lg:text-white">
                    {locale === 'ko' ? '필수' : 'Required'}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed break-keep text-[#A1A1AA] lg:text-[#63636B]">
                  {locale === 'ko'
                    ? '모든 영상·이미지 템플릿과 Twing Studio의 기본 얼굴로 사용됩니다.'
                    : 'Used as your primary likeness across all templates and Twing Studio.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3.5 rounded-2xl border border-white/[0.08] bg-[#101013] p-3.5 lg:border-[#09090B]/[0.08] lg:bg-[#F6F6F7]/80">
              {/* eslint-disable-next-line @next/next/no-img-element -- official full-body anchor reference */}
              <img
                src="/reel/onboarding/fullbody-anchor-ref.jpg"
                alt={locale === 'ko' ? '전신 컷 참고 예시' : 'Full-body cut example'}
                className="h-20 w-16 shrink-0 rounded-xl object-cover object-top"
              />
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-white lg:text-[#09090B]">
                    {locale === 'ko' ? '2. 전신 컷' : '2. Full-Body Cut'}
                  </span>
                  <span className="rounded-full border border-white/[0.16] px-2 py-0.5 text-[10px] font-semibold text-[#D4D4D8] lg:border-[#09090B]/12 lg:bg-white lg:text-[#52525B]">
                    {locale === 'ko' ? '선택' : 'Optional'}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed break-keep text-[#A1A1AA] lg:text-[#63636B]">
                  {locale === 'ko'
                    ? '패션 런웨이·댄스 포맷의 비율과 분위기를 반영합니다. 없어도 바로 시작할 수 있어요.'
                    : 'Optional reference for runway and dance proportions. Start anytime without it.'}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-7 grid gap-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,0.6fr)] lg:items-start">
            <div className="rounded-3xl border border-white/[0.1] bg-[#101013] p-5 text-[#EFEFF1] sm:p-6 lg:border-[#09090B]/[0.09] lg:bg-white lg:text-[#09090B]">
              {library
                ? <SelfieLibraryPanel copy={copy} locale={locale} variant="page" initial={library} startEditing={change || add} signinHref={`/auth/signin?next=${encodeURIComponent(herePath)}&locale=${locale}`} continueHref={next ?? templatesHref(locale, 'video')} continueLabel={next ? copy.continue : copy.browse} />
                : <p role="status" className="text-sm leading-relaxed text-[#A1A1AA] lg:text-[#63636B]">{copy.unavailable}</p>}
            </div>

            <aside className="space-y-4 rounded-3xl border border-white/[0.1] bg-[#101013] p-5 text-sm leading-relaxed text-[#D4D4D8] lg:border-[#09090B]/[0.08] lg:bg-white lg:text-[#52525B]">
              <h2 className="text-sm font-bold text-white lg:text-[#09090B]">
                {locale === 'ko' ? '가장 자연스럽게 나오는 사진 3가지 기준' : '3 quick tips for the sharpest likeness'}
              </h2>
              <ul className="space-y-3 text-xs">
                <li className="border-t border-white/[0.08] pt-3 first:border-t-0 first:pt-0 lg:border-[#09090B]/[0.06]">
                  <p className="font-bold text-white lg:text-[#09090B]">{copy.photoGuide.rules.lightingTitle}</p>
                  <p className="mt-1 leading-relaxed">{copy.photoGuide.rules.lightingBody}</p>
                </li>
                <li className="border-t border-white/[0.08] pt-3 lg:border-[#09090B]/[0.06]">
                  <p className="font-bold text-white lg:text-[#09090B]">{copy.photoGuide.rules.angleTitle}</p>
                  <p className="mt-1 leading-relaxed">{copy.photoGuide.rules.angleBody}</p>
                </li>
                <li className="border-t border-white/[0.08] pt-3 lg:border-[#09090B]/[0.06]">
                  <p className="font-bold text-white lg:text-[#09090B]">{copy.photoGuide.rules.framingTitle}</p>
                  <p className="mt-1 leading-relaxed">{copy.photoGuide.rules.framingBody}</p>
                </li>
              </ul>
              <p className="rounded-2xl bg-[#17171C] p-3.5 text-xs leading-relaxed text-[#A1A1AA] lg:bg-[#F6F6F7] lg:text-[#63636B]">
                {copy.identityNote}
              </p>
              <p>
                <a href="/account" className="inline-flex min-h-11 items-center font-medium text-white underline underline-offset-4 hover:opacity-70 lg:text-[#09090B]">
                  ← {copy.back}
                </a>
              </p>
            </aside>
          </div>
        </main>
      </div>
    </PersonalIdentity>
  );
}
