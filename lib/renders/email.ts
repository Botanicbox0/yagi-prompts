import type { Locale } from '@/lib/i18n/config';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { formatDate, interpolate } from '@/lib/i18n/format';
import { BUSINESS } from '@/lib/legal/documents';
import { companyLine, companyName } from '@/lib/notify/company-line';
import { emailHeaderHtml, emailLogoUrl, emailOriginUrl } from '@/lib/notify/sheet';
import { escapeHtml, type RenderedEmail } from '@/lib/notify/templates';
import type { TemplateMedium } from '@/lib/prompts/schemas';

/**
 * The completion message (docs/TEMPLATES-IA.md §8) — "완성됐어요" with the 3-day link, or
 * "완성하지 못했어요" with the reason and a way back to the template.
 *
 * Styled under TWINGS Design System v2.1: pure white sheet (`#FFFFFF`) on daylight neutral
 * (`#F6F6F7`), full `#FF58AE` TWINGS logo header (`twings-logo-pink.png`), crisp `#ECECEF`
 * hairlines, one solid Magnific Pink CTA (`#FF58AE` fill + `#09090B` bold text, WCAG AA `6.88:1`),
 * and clear state-specific links (only showing 3-day expiry / kept-in-account guidance on ready
 * results; showing history + feedback + refund/credit restoration clearly on failures).
 */

export interface RenderEmailLinks {
  /** The 3-day capability (ready) or the owner's list (failed). */
  primaryUrl: string;
  /** Absolute preview, image renders only; films have no frame to show. */
  previewUrl: string | null;
  /** A set's other pictures (2…N), absolute, in order — shown small under the preview. */
  morePreviewUrls?: readonly string[];
  templateUrl: string;
  rendersUrl: string;
  /** The owner's result page, at the feedback form (2026-09-11): where feedback goes. */
  feedbackUrl: string;
  /** Optional explicit TWINGS pink logo PNG URL (defaults from the link origin + `/brand/twings-logo-pink.png`). */
  logoUrl?: string | null;
}

export interface RenderEmailInput {
  kind: 'ready' | 'failed';
  locale: Locale;
  templateTitle: string;
  medium: TemplateMedium;
  aspect: string;
  /** When the link closes — ready only. */
  expiresAt: Date | null;
  /** The localized explanation — failed only. */
  reason: string | null;
  /** How many pictures a set made (2+); absent or 1 for one result. */
  frames?: number;
  links: RenderEmailLinks;
  siteName: string;
}

const PAGE = '#F6F6F7';
const SHEET = '#FFFFFF';
const INK = '#09090B';
const BODY = '#52525B';
const FOOTNOTE = '#63636B';
const HAIRLINE = '#ECECEF';
const PINK = '#FF58AE';
const PINK_TEXT = '#CC1573';

const FONT =
  "'Pretendard', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Apple SD Gothic Neo', 'Malgun Gothic', Roboto, Helvetica, Arial, sans-serif";

export function renderResultEmail(input: RenderEmailInput): RenderedEmail {
  const dict = getDictionary(input.locale);
  const copy = dict.renders.email;
  const ready = input.kind === 'ready';
  const expires = input.expiresAt ? (formatDate(input.expiresAt.toISOString(), input.locale) ?? '') : '';
  const template = input.templateTitle.trim();

  const subject = interpolate(ready ? copy.readySubject : copy.failedSubject, { template });
  const preheader = ready ? copy.readyPreheader : copy.failedPreheader;
  const title = ready ? copy.readyTitle : copy.failedTitle;
  const body = ready
    ? interpolate(copy.readyBody, { template, date: expires })
    : interpolate(copy.failedBody, { template, reason: input.reason ?? '' }).replace(/\s{2,}/g, ' ');
  const cta = ready ? copy.readyCta : copy.failedCta;
  const ctaUrl = ready ? input.links.primaryUrl : input.links.templateUrl;
  const kind = input.frames && input.frames > 1 ? interpolate(dict.renders.frames.count, { n: input.frames }) : dict.nav[input.medium];
  const meta = [template, kind, input.aspect].filter(Boolean).join(' · ');

  return {
    subject,
    html: html({ preheader, title, body, cta, ctaUrl, meta, ready, copy, links: input.links, siteName: input.siteName, locale: input.locale }),
    text: text({ title, body, cta, ctaUrl, meta, ready, copy, links: input.links, siteName: input.siteName, locale: input.locale }),
  };
}

interface Parts {
  title: string;
  body: string;
  cta: string;
  ctaUrl: string;
  meta: string;
  copy: ReturnType<typeof getDictionary>['renders']['email'];
  links: RenderEmailLinks;
  siteName: string;
  locale: Locale;
}

function html(parts: Parts & { preheader: string; ready: boolean }): string {
  const { preheader, title, body, cta, ctaUrl, meta, ready, copy, links, siteName, locale } = parts;
  const ko = locale === 'ko';
  const homeUrl = emailOriginUrl(links.templateUrl || links.primaryUrl);
  const logoUrl = links.logoUrl !== undefined ? links.logoUrl : emailLogoUrl(homeUrl);
  const header = emailHeaderHtml({ siteName, logoUrl, homeUrl, kicker: copy.kicker, font: FONT });
  const preview =
    ready && links.previewUrl
      ? `
      <tr><td style="padding:24px 32px 0 32px;">
        <a href="${escapeHtml(links.primaryUrl)}" style="display:block;text-decoration:none;">
          <img src="${escapeHtml(links.previewUrl)}" alt="" width="456" style="display:block;width:100%;max-width:456px;height:auto;border-radius:14px;border:1px solid ${HAIRLINE};" />
        </a>
      </td></tr>${thumbnails(links)}`
      : '';
  const leadSupportLine = ready ? copy.keepLine : copy.failedKeepLine;
  const addressLine = `${companyName(locale)} · ${ko ? BUSINESS.address : BUSINESS.addressEn}`;

  return `<!-- ${escapeHtml(preheader)} -->
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${PAGE};margin:0;padding:0;">
  <tr><td align="center" style="padding:40px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;background:${SHEET};border:1px solid ${HAIRLINE};border-radius:20px;">
      <tr><td style="padding:26px 32px 20px 32px;border-bottom:1px solid ${HAIRLINE};">
        ${header}
      </td></tr>
${preview}
      <tr><td style="padding:28px 32px 0 32px;">
        <h1 style="margin:0;font-family:${FONT};font-size:26px;line-height:1.25;font-weight:800;letter-spacing:-0.02em;color:${INK};">${escapeHtml(title)}</h1>
      </td></tr>
      <tr><td style="padding:12px 32px 0 32px;">
        <p style="margin:0;font-family:${FONT};font-size:15px;line-height:1.65;color:${BODY};">${escapeHtml(body)}</p>
      </td></tr>
      <tr><td style="padding:14px 32px 0 32px;">
        <p style="margin:0;font-family:${FONT};font-size:13px;line-height:1.6;color:${FOOTNOTE};">${escapeHtml(meta)}</p>
      </td></tr>
      <tr><td style="padding:28px 32px 0 32px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0">
          <tr><td style="background:${PINK};border-radius:999px;">
            <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:15px;font-weight:700;color:${INK};text-decoration:none;border-radius:999px;">${escapeHtml(cta)}</a>
          </td></tr>
        </table>
      </td></tr>
      <tr><td style="padding:24px 32px 32px 32px;">
        <p style="margin:0;font-family:${FONT};font-size:13px;line-height:1.65;color:${FOOTNOTE};">
          ${escapeHtml(leadSupportLine)}
          <a href="${escapeHtml(links.rendersUrl)}" style="color:${INK};font-weight:600;text-decoration:underline;">${escapeHtml(copy.myRenders)}</a>
        </p>
        <p style="margin:10px 0 0;font-family:${FONT};font-size:13px;line-height:1.65;color:${FOOTNOTE};">
          ${escapeHtml(copy.feedbackLine)}
          <a href="${escapeHtml(links.feedbackUrl)}" style="color:${PINK_TEXT};font-weight:600;text-decoration:underline;">${escapeHtml(copy.feedbackCta)}</a>
        </p>
      </td></tr>
    </table>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
      <tr><td style="padding:22px 12px 0 12px;font-family:${FONT};font-size:12px;line-height:1.75;color:${FOOTNOTE};">
        ${escapeHtml(copy.footer)}<br />
        ${escapeHtml(addressLine)}<br />
        <a href="mailto:${escapeHtml(BUSINESS.email)}" style="color:${FOOTNOTE};text-decoration:underline;">${escapeHtml(BUSINESS.email)}</a>
      </td></tr>
    </table>
  </td></tr>
</table>`;
}

/** A set's other pictures as one row of equal cells under the preview, each opening the same link. */
function thumbnails(links: RenderEmailLinks): string {
  const urls = links.morePreviewUrls ?? [];
  if (urls.length === 0) return '';
  const GAP = 8;
  const cell = Math.floor((456 - GAP * (urls.length - 1)) / urls.length);
  const cells = urls
    .map(
      (url, index) => `<td width="${cell}" style="padding:0 ${index === urls.length - 1 ? 0 : GAP}px 0 0;vertical-align:top;">
            <a href="${escapeHtml(links.primaryUrl)}" style="display:block;text-decoration:none;"><img src="${escapeHtml(url)}" alt="" width="${cell}" style="display:block;width:100%;max-width:${cell}px;height:auto;border-radius:8px;border:1px solid ${HAIRLINE};" /></a>
          </td>`,
    )
    .join('');
  return `
      <tr><td style="padding:${GAP}px 32px 0 32px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${cells}</tr></table>
      </td></tr>`;
}

function text(parts: Parts & { ready: boolean }): string {
  const { title, body, cta, ctaUrl, meta, ready, copy, links, siteName, locale } = parts;
  const leadSupportLine = ready ? copy.keepLine : copy.failedKeepLine;
  return [
    `${siteName} — ${copy.kicker}`,
    '',
    title,
    '',
    body,
    '',
    meta,
    '',
    `${cta}: ${ctaUrl}`,
    '',
    `${leadSupportLine} ${copy.myRenders}: ${links.rendersUrl}`,
    `${copy.feedbackLine} ${copy.feedbackCta}: ${links.feedbackUrl}`,
    '',
    '—',
    copy.footer,
    companyLine(locale, { address: true }),
  ].join('\n');
}
