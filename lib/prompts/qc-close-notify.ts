import type { SqlRunner } from '@/lib/db/sql-runner';
import type { Locale } from '@/lib/i18n/config';
import { getDictionary } from '@/lib/i18n/dictionaries';
import type { Mailer } from '@/lib/notify/mailer';
import { getMailer } from '@/lib/notify/service';
import { sheet, sheetText, type SheetArgs } from '@/lib/notify/sheet';
import { siteUrl } from '@/lib/seo/site-url';

interface MakerCloseRow {
  title: string | null;
  title_ko: string | null;
  slug: string;
  author_id: string | null;
  author_email: string | null;
  author_locale: string | null;
  format_id: string | null;
}

/**
 * Sends a sanitized transactional notification email when async 720p auto-QC pauses a
 * published maker template. Uses fixed dictionary copy only — never internal AI verdicts,
 * summaries, error payloads, or model names.
 */
export async function notifyMakerOfQcAutoClose(
  deps: {
    sql: SqlRunner;
    mailer?: Mailer | null;
    env?: Record<string, string | undefined>;
    origin?: string;
  },
  args: {
    promptId: string;
    slug: string;
    reasonCode: string;
    autoJobId: string | null;
  },
): Promise<{ sent: boolean; reason?: 'no_mailer' | 'no_recipient' | 'send_failed' }> {
  const mailer = deps.mailer !== undefined ? deps.mailer : getMailer();
  if (!mailer) {
    return { sent: false, reason: 'no_mailer' };
  }

  let row: MakerCloseRow | undefined;
  try {
    const { rows } = await deps.sql.query<MakerCloseRow>(
      `select p.title,
              p.title_ko,
              p.slug,
              p.author_id,
              pr.email as author_email,
              coalesce(nullif(btrim(pr.locale), ''), 'ko') as author_locale,
              (
                select f.id
                  from platform_formats f
                 where f.template_id = p.id
                   and f.user_id = p.author_id
                 order by f.updated_at desc
                 limit 1
              ) as format_id
         from prompt_items p
         left join profiles pr on pr.id = p.author_id
        where p.id = $1
        limit 1`,
      [args.promptId],
    );
    row = rows[0];
  } catch {
    const { rows } = await deps.sql.query<Omit<MakerCloseRow, 'format_id'>>(
      `select p.title,
              p.title_ko,
              p.slug,
              p.author_id,
              pr.email as author_email,
              coalesce(nullif(btrim(pr.locale), ''), 'ko') as author_locale
         from prompt_items p
         left join profiles pr on pr.id = p.author_id
        where p.id = $1
        limit 1`,
      [args.promptId],
    );
    if (rows[0]) {
      row = { ...rows[0], format_id: null };
    }
  }

  const recipientEmail = row?.author_email?.trim() ?? '';
  if (!row?.author_id || !recipientEmail) {
    return { sent: false, reason: 'no_recipient' };
  }

  const locale: Locale = row.author_locale === 'en' ? 'en' : 'ko';
  const copy = getDictionary(locale).templates.qcCloseMail;
  const origin = (deps.origin ?? siteUrl((deps.env ?? process.env) as NodeJS.ProcessEnv)).replace(/\/+$/, '');
  const workspaceUrl = row.format_id
    ? `${origin}/creators/workspace/formats/${row.format_id}`
    : `${origin}/creators/workspace`;
  const templateLabel =
    locale === 'ko'
      ? (row.title_ko?.trim() || row.title?.trim() || row.slug || args.slug)
      : (row.title?.trim() || row.slug || args.slug);
  const bodyParagraph =
    args.reasonCode === 'repeated_template_error' ? copy.bodyRepeatedError : copy.bodyAiFail;

  const sheetArgs: SheetArgs = {
    title: copy.heading,
    paragraphs: [bodyParagraph],
    rows: [[locale === 'ko' ? '대상 템플릿' : 'Template', templateLabel]],
    button: { label: copy.actionLabel, url: workspaceUrl },
    footer: copy.footerNote,
    siteName: 'TWINGS',
  };

  try {
    const outcome = await mailer.send({
      to: recipientEmail,
      subject: copy.subject,
      html: sheet(sheetArgs),
      text: sheetText(sheetArgs),
      idempotencyKey: `qc-close:${args.autoJobId ?? args.promptId}:${row.author_id}`,
      unsubscribeUrl: '',
    });
    return outcome.ok ? { sent: true } : { sent: false, reason: 'send_failed' };
  } catch {
    return { sent: false, reason: 'send_failed' };
  }
}
