import { siteUrl } from '@/lib/seo/site-url';
import { escapeHtml } from './templates';

/**
 * The one transactional email sheet (TWINGS Design System v2.1): crisp `#FFFFFF` card on `#F6F6F7`
 * neutral canvas, full `#FF58AE` TWINGS logo header, solid `#FF58AE` pill CTA (`#09090B` ink,
 * WCAG AA `6.88:1`), `#ECECEF` hairlines, and muted `#63636B` footnotes.
 */
export interface SheetArgs {
  title: string;
  paragraphs: string[];
  rows?: Array<[string, string]>;
  button?: { label: string; url: string } | null;
  /** A short grey line under the button — the unsubscribe sentence, or a "why you got this". */
  note?: { text: string; link?: { label: string; url: string } } | null;
  footer: string;
  logoUrl?: string | null;
  siteName?: string;
}

const PAGE = '#F6F6F7';
const SHEET = '#FFFFFF';
const INK = '#09090B';
const BODY = '#52525B';
const MUTED = '#63636B';
const HAIRLINE = '#ECECEF';
const PINK = '#FF58AE';
const PINK_TEXT = '#CC1573';

const FONT =
  "'Pretendard', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif";

export function emailOriginUrl(originOrUrl?: string | null): string {
  const candidates = [originOrUrl, siteUrl()];
  for (const raw of candidates) {
    if (!raw) continue;
    try {
      const url = new URL(raw);
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        return url.origin;
      }
    } catch {
      // Try the next candidate.
    }
  }
  return siteUrl();
}

export function emailLogoUrl(originOrUrl?: string | null): string | null {
  const origin = emailOriginUrl(originOrUrl);
  return /^https?:\/\//i.test(origin) ? `${origin}/brand/twings-logo-pink.png` : null;
}

export function emailHeaderHtml(args: {
  siteName: string;
  logoUrl?: string | null;
  homeUrl?: string | null;
  kicker?: string | null;
  font?: string;
}): string {
  const font = args.font ?? FONT;
  const resolvedLogo = args.logoUrl !== undefined ? args.logoUrl : emailLogoUrl(args.homeUrl);
  const home = args.homeUrl ?? emailOriginUrl(args.logoUrl);
  const logoHtml = resolvedLogo
    ? `<img src="${escapeHtml(resolvedLogo)}" alt="${escapeHtml(args.siteName)}" width="120" height="25" style="display:block;border:0;outline:none;text-decoration:none;height:25px;width:auto;" />`
    : `<span style="font-family:${font};font-size:15px;font-weight:800;letter-spacing:0.06em;color:${PINK};">${escapeHtml(args.siteName)}</span>`;
  const brandHtml = /^https?:\/\//i.test(home)
    ? `<a href="${escapeHtml(home)}" style="display:inline-block;text-decoration:none;">${logoHtml}</a>`
    : logoHtml;
  const rightHtml = args.kicker
    ? `<td align="right" valign="middle" style="font-family:${font};font-size:12px;font-weight:500;color:${MUTED};">${escapeHtml(args.kicker)}</td>`
    : '';

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td align="left" valign="middle">${brandHtml}</td>
            ${rightHtml}
          </tr>
        </table>`;
}

export function sheet(args: SheetArgs): string {
  const siteName = args.siteName?.trim() || 'TWINGS';
  const homeUrl = emailOriginUrl(args.button?.url ?? args.note?.link?.url ?? args.logoUrl);
  const logoUrl = args.logoUrl !== undefined ? args.logoUrl : emailLogoUrl(homeUrl);
  const logoImg = logoUrl
    ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(siteName)}" width="120" height="25" style="display:block;border:0;outline:none;text-decoration:none;height:25px;width:auto" />`
    : `<span style="font-size:15px;font-weight:800;letter-spacing:0.06em;color:${PINK}">${escapeHtml(siteName)}</span>`;
  const headerBrand = /^https?:\/\//i.test(homeUrl)
    ? `<a href="${escapeHtml(homeUrl)}" style="display:inline-block;text-decoration:none">${logoImg}</a>`
    : logoImg;
  const rows = (args.rows ?? [])
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 12px 6px 0;color:${MUTED};font-size:13px;vertical-align:top;white-space:nowrap">${escapeHtml(k)}</td><td style="padding:6px 0;font-size:14px;color:${INK};white-space:pre-wrap">${escapeHtml(v)}</td></tr>`,
    )
    .join('');
  const button = args.button
    ? `<p style="margin:28px 0 0"><a href="${escapeHtml(args.button.url)}" style="display:inline-block;background:${PINK};color:${INK};text-decoration:none;border-radius:999px;padding:13px 26px;font-size:14px;font-weight:700">${escapeHtml(args.button.label)}</a></p>`
    : '';
  const note = args.note
    ? `<p style="margin:24px 0 0;font-size:13px;line-height:1.65;color:${MUTED}">${escapeHtml(args.note.text)}${
        args.note.link ? ` <a href="${escapeHtml(args.note.link.url)}" style="color:${PINK_TEXT};font-weight:600;text-decoration:underline">${escapeHtml(args.note.link.label)}</a>` : ''
      }</p>`
    : '';
  return [
    `<!doctype html><html><body style="margin:0;padding:32px 16px;background:${PAGE};font-family:${FONT};color:${INK}">`,
    `<div style="max-width:560px;margin:0 auto;background:${SHEET};border:1px solid ${HAIRLINE};border-radius:20px;padding:32px">`,
    `<div style="padding:0 0 20px;margin:0 0 24px;border-bottom:1px solid ${HAIRLINE}">${headerBrand}</div>`,
    `<h1 style="margin:0 0 14px;font-size:21px;font-weight:800;line-height:1.3;letter-spacing:-0.015em;color:${INK}">${escapeHtml(args.title)}</h1>`,
    ...args.paragraphs.map((p) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.65;color:${BODY}">${escapeHtml(p)}</p>`),
    rows ? `<table style="border-collapse:collapse;margin-top:16px">${rows}</table>` : '',
    button,
    note,
    `<p style="margin:28px 0 0;padding:20px 0 0;border-top:1px solid ${HAIRLINE};font-size:12px;color:${MUTED};line-height:1.6">${escapeHtml(args.footer)}</p>`,
    '</div></body></html>',
  ].join('');
}

/** The text/plain twin of `sheet()`, in the same order. */
export function sheetText(args: SheetArgs): string {
  return [
    args.title,
    '',
    ...args.paragraphs,
    ...(args.rows && args.rows.length > 0 ? ['', ...args.rows.map(([k, v]) => `${k}: ${v}`)] : []),
    ...(args.button ? ['', `${args.button.label}: ${args.button.url}`] : []),
    ...(args.note ? ['', `${args.note.text}${args.note.link ? ` ${args.note.link.label}: ${args.note.link.url}` : ''}`] : []),
    '',
    '—',
    args.footer,
  ].join('\n');
}
