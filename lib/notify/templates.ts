import type { Localized } from '@/lib/content/schemas';
import { getDictionary } from '@/lib/i18n/dictionaries';
import { interpolate, localize } from '@/lib/i18n/format';
import type { Locale } from '@/lib/i18n/config';
import type { NotifyKind } from './kinds';

/**
 * PLAN §3.5 — the two notification emails, bilingual by `profiles.locale`.
 *
 * Hand-rolled HTML strings rather than a runtime renderer: `react-email` is not a dependency and
 * §7 pins the dependency list, so adding one to produce two static layouts would be the expensive
 * way to get a worse result. What matters about an email is what it CONTAINS, and that is asserted
 * directly here (`tests/notify/templates.test.ts`).
 *
 * The content rule is the one that carries security weight: **an email carries card metadata only**
 * — title, summary, and for a rewrite the change note. Never a block, never a prompt, never a
 * parameter table, never a media URL. Gated bytes leaving the gate inside an email would defeat
 * every §3.4 server-side check at once, and an inbox is forwardable in a way a session is not. The
 * template's *inputs* are the enforcement: there is no parameter through which a block could arrive.
 *
 * Design: §5.1's two inks and one accent, in the subset of CSS that survives a mail client —
 * inline styles, a table for the button, system font stacks (self-hosted WOFF2 cannot travel).
 */

export interface NotificationContent {
  kind: NotifyKind;
  locale: Locale;
  title: Localized;
  summary: Localized;
  /** Present on a rewrite (the RPC requires it to republish); absent on a first publication. */
  changeNote: Localized | null;
}

export interface NotificationLinks {
  /** Absolute — an inbox has no origin to resolve a relative path against. */
  playbookUrl: string;
  unsubscribeUrl: string;
  accountUrl: string;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const PAGE = '#F6F6F7';
const SHEET = '#FFFFFF';
const INK = '#09090B';
const BODY = '#52525B';
const MUTED = '#63636B';
const HAIRLINE = '#ECECEF';
const PINK = '#FF58AE';
const PINK_TEXT = '#CC1573';

const BODY_FONT =
  "'Pretendard', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Apple SD Gothic Neo', 'Malgun Gothic', Roboto, Helvetica, Arial, sans-serif";
const MONO_FONT = "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace";

/** Titles and summaries are author-supplied text going into markup. Escape, always. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function localizedOrEmpty(value: Localized | null, locale: Locale): string {
  return value === null ? '' : localize(value, locale).trim();
}

export function renderNotificationEmail(
  content: NotificationContent,
  links: NotificationLinks,
): RenderedEmail {
  const dict = getDictionary(content.locale);
  const copy = dict.email;
  const isUpdate = content.kind === 'playbook_update';

  const title = localize(content.title, content.locale).trim();
  const summary = localize(content.summary, content.locale).trim();
  // A change note only appears on an update, whatever the caller passed — the kind is the truth.
  const changeNote = isUpdate ? localizedOrEmpty(content.changeNote, content.locale) : '';

  const subject = interpolate(isUpdate ? copy.updateSubject : copy.newSubject, { title });
  const eyebrow = isUpdate ? copy.updateEyebrow : copy.newEyebrow;
  const preheader = isUpdate ? copy.updatePreheader : copy.newPreheader;

  // The wordmark is the dictionary's, not a literal: one brand token, shared with the nav.
  const siteName = dict.meta.siteName;

  return {
    subject,
    html: html({ eyebrow, preheader, title, summary, changeNote, copy, links, siteName }),
    text: text({ eyebrow, title, summary, changeNote, copy, links, siteName }),
  };
}

interface Parts {
  siteName: string;
  eyebrow: string;
  title: string;
  summary: string;
  changeNote: string;
  copy: ReturnType<typeof getDictionary>['email'];
  links: NotificationLinks;
}

function logoUrlFrom(link: string): string | null {
  try {
    const parsed = new URL(link);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
      ? `${parsed.origin}/brand/twings-logo-pink.png`
      : null;
  } catch {
    return null;
  }
}

function html(parts: Parts & { preheader: string }): string {
  const { eyebrow, preheader, title, summary, changeNote, copy, links, siteName } = parts;
  const logoUrl = logoUrlFrom(links.playbookUrl);
  const logoHtml = logoUrl
    ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(siteName)}" width="120" height="25" style="display:block;border:0;outline:none;text-decoration:none;height:25px;width:auto;" />`
    : `<span style="margin:0;font-family:${MONO_FONT};font-size:13px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:${PINK};">${escapeHtml(siteName)}</span>`;

  const changeNoteBlock =
    changeNote === ''
      ? ''
      : `
      <tr><td style="padding:0 0 28px 0;">
        <div style="border-left:2px solid ${PINK};padding:2px 0 2px 16px;">
          <p style="margin:0 0 6px 0;font-family:${MONO_FONT};font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:${MUTED};">${escapeHtml(
            copy.changeNoteHeading,
          )}</p>
          <p style="margin:0;font-family:${BODY_FONT};font-size:15px;line-height:1.6;color:${INK};">${escapeHtml(
            changeNote,
          )}</p>
        </div>
      </td></tr>`;

  return `<!-- ${escapeHtml(preheader)} -->
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${PAGE};margin:0;padding:0;">
  <tr><td align="center" style="padding:40px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:${SHEET};border:1px solid ${HAIRLINE};border-radius:20px;">
      <tr><td style="padding:28px 32px 20px 32px;border-bottom:1px solid ${HAIRLINE};">
        <a href="${escapeHtml(links.playbookUrl)}" style="display:inline-block;text-decoration:none;">${logoHtml}</a>
      </td></tr>

      <tr><td style="padding:28px 32px 8px 32px;">
        <p style="margin:0;font-family:${MONO_FONT};font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:${PINK_TEXT};">${escapeHtml(
          eyebrow,
        )}</p>
      </td></tr>

      <tr><td style="padding:0 32px 16px 32px;">
        <h1 style="margin:0;font-family:${BODY_FONT};font-size:28px;line-height:1.15;font-weight:800;letter-spacing:-0.02em;color:${INK};">${escapeHtml(
          title,
        )}</h1>
      </td></tr>

      <tr><td style="padding:0 32px 28px 32px;">
        <p style="margin:0;font-family:${BODY_FONT};font-size:15px;line-height:1.65;color:${BODY};">${escapeHtml(
          summary,
        )}</p>
      </td></tr>
${changeNoteBlock}
      <tr><td style="padding:0 32px 32px 32px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0">
          <tr><td style="background:${PINK};border-radius:999px;">
            <a href="${escapeHtml(
              links.playbookUrl,
            )}" style="display:inline-block;padding:13px 26px;font-family:${BODY_FONT};font-size:14px;font-weight:700;color:${INK};text-decoration:none;border-radius:999px;">${escapeHtml(
              copy.cta,
            )}</a>
          </td></tr>
        </table>
      </td></tr>

      <tr><td style="padding:20px 32px 28px 32px;border-top:1px solid ${HAIRLINE};">
        <p style="margin:0 0 10px 0;font-family:${BODY_FONT};font-size:13px;line-height:1.6;color:${MUTED};">${escapeHtml(
          copy.signOff,
        )}</p>
        <p style="margin:0;font-family:${BODY_FONT};font-size:12px;line-height:1.8;">
          <a href="${escapeHtml(
            links.unsubscribeUrl,
          )}" style="color:${PINK_TEXT};font-weight:600;text-decoration:underline;">${escapeHtml(copy.unsubscribe)}</a>
          <span style="color:${MUTED};"> &middot; </span>
          <a href="${escapeHtml(
            links.accountUrl,
          )}" style="color:${MUTED};text-decoration:underline;">${escapeHtml(
            copy.manage,
          )}</a>
        </p>
      </td></tr>
    </table>
  </td></tr>
</table>`;
}

function text(parts: Parts): string {
  const { eyebrow, title, summary, changeNote, copy, links, siteName } = parts;
  const lines = [
    `${siteName} — ${eyebrow}`,
    '',
    title,
    '',
    summary,
  ];
  if (changeNote !== '') lines.push('', `${copy.changeNoteHeading}: ${changeNote}`);
  lines.push(
    '',
    `${copy.cta}: ${links.playbookUrl}`,
    '',
    '—',
    copy.signOff,
    `${copy.unsubscribe}: ${links.unsubscribeUrl}`,
    `${copy.manage}: ${links.accountUrl}`,
  );
  return lines.join('\n');
}
