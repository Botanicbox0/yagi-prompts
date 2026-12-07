import type { BrandInquiry } from '@/lib/brands/repo';
import type { EmailBody } from '@/lib/brands/email';
import { BUSINESS } from '@/lib/legal/documents';
import { companyName } from '@/lib/notify/company-line';
import { sheet, sheetText } from '@/lib/notify/sheet';

function splitBodyParagraphs(body: string): string[] {
  return body
    .replace(/\r\n/g, '\n')
    .trim()
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}

function replyInstructionNote(locale: 'ko' | 'en', inboundEnabled: boolean): { text: string } {
  if (inboundEnabled) {
    return {
      text:
        locale === 'ko'
          ? '추가로 전달하실 내용이 있다면 이 메일에 바로 답장해 주세요. 담당자에게 곧바로 연결됩니다.'
          : 'Simply reply directly to this email if you need anything else — your reply goes straight to our team.',
    };
  }
  return {
    text:
      locale === 'ko'
        ? `추가 문의는 이 메일에 답장하시거나 ${BUSINESS.email} 로 보내주세요.`
        : `For follow-up questions, reply to this email or write to ${BUSINESS.email}.`,
  };
}

export function brandInquiryReplyEmail(args: {
  inquiry: BrandInquiry;
  subject?: string;
  body: string;
  siteName: string;
  siteUrl: string;
  inboundEnabled: boolean;
}): EmailBody {
  const locale = args.inquiry.locale === 'ko' ? 'ko' : 'en';
  const subject =
    args.subject?.trim() ||
    (locale === 'ko'
      ? `[${args.siteName}] ${args.inquiry.company} 문의 회신`
      : `[${args.siteName}] Re: Your ${args.inquiry.company} enquiry`);

  const greeting =
    locale === 'ko'
      ? `${args.inquiry.contactName}님, 안녕하세요. TWINGS입니다.`
      : `Hi ${args.inquiry.contactName}, thank you for contacting TWINGS.`;

  const sheetArgs = {
    title: locale === 'ko' ? `${args.inquiry.company} 문의 답변` : `Reply to ${args.inquiry.company}`,
    paragraphs: [greeting, ...splitBodyParagraphs(args.body)],
    button: {
      label: locale === 'ko' ? 'TWINGS 캠페인 안내 보기' : 'View TWINGS campaigns',
      url: `${args.siteUrl}/${locale}/campaigns`,
    },
    note: replyInstructionNote(locale, args.inboundEnabled),
    footer: `${args.siteName} · ${companyName(locale)} · ${BUSINESS.email}`,
  };

  return {
    subject,
    html: sheet(sheetArgs),
    text: sheetText(sheetArgs),
  };
}

export function renderFeedbackReplyEmail(args: {
  locale: 'ko' | 'en';
  recipientName?: string | null;
  templateTitle: string;
  renderUrl: string;
  subject?: string;
  body: string;
  siteName: string;
  inboundEnabled: boolean;
}): EmailBody {
  const locale = args.locale;
  const name = args.recipientName?.trim();
  const titleText = args.templateTitle.trim() || (locale === 'ko' ? '결과물' : 'your result');
  const subject =
    args.subject?.trim() ||
    (locale === 'ko'
      ? `[${args.siteName}] "${titleText}" 결과물 문의 안내`
      : `[${args.siteName}] Update on your "${titleText}" result`);

  const greeting =
    locale === 'ko'
      ? `${name ? `${name}님, ` : ''}안녕하세요. TWINGS입니다. 남겨주신 "${titleText}" 결과물 의견에 대해 안내드립니다.`
      : `Hi${name ? ` ${name}` : ''}, thank you for sharing feedback on "${titleText}".`;

  const sheetArgs = {
    title: locale === 'ko' ? '결과물 문의에 대한 답변' : 'Update on your result feedback',
    paragraphs: [greeting, ...splitBodyParagraphs(args.body)],
    button: {
      label: locale === 'ko' ? '결과물 페이지 보기' : 'Open result page',
      url: args.renderUrl,
    },
    note: replyInstructionNote(locale, args.inboundEnabled),
    footer: `${args.siteName} · ${companyName(locale)} · ${BUSINESS.email}`,
  };

  return {
    subject,
    html: sheet(sheetArgs),
    text: sheetText(sheetArgs),
  };
}

export function supportReplyNotificationEmail(args: {
  locale: 'ko' | 'en';
  targetType: 'brand' | 'consumer';
  recipientName?: string | null;
  organizationName?: string | null;
  subject?: string;
  body: string;
  openUrl: string;
  siteName: string;
  inboundEnabled: boolean;
}): EmailBody {
  const locale = args.locale;
  const org = args.organizationName?.trim();
  const name = args.recipientName?.trim();

  const subject =
    args.subject?.trim() ||
    (args.targetType === 'brand'
      ? locale === 'ko'
        ? `[${args.siteName}] ${org ?? '워크스페이스'} 문의 답변`
        : `[${args.siteName}] Reply for ${org ?? 'your workspace'}`
      : locale === 'ko'
        ? `[${args.siteName}] 문의하신 내용에 답변이 도착했습니다`
        : `[${args.siteName}] You have a new reply from TWINGS`);

  const greeting =
    args.targetType === 'brand'
      ? locale === 'ko'
        ? `${org ? `${org} 담당자님, ` : ''}안녕하세요. TWINGS 팀입니다.`
        : `Hi${org ? ` (${org})` : ''}, here is an update from the TWINGS team.`
      : locale === 'ko'
        ? `${name ? `${name}님, ` : ''}안녕하세요. TWINGS입니다.`
        : `Hi${name ? ` ${name}` : ''}, thank you for reaching out to TWINGS.`;

  const sheetArgs = {
    title: locale === 'ko' ? '문의 답변 안내' : 'New reply from TWINGS',
    paragraphs: [greeting, ...splitBodyParagraphs(args.body)],
    button: {
      label:
        locale === 'ko'
          ? args.targetType === 'brand'
            ? '워크스페이스에서 확인하기'
            : 'TWINGS에서 확인하기'
          : args.targetType === 'brand'
            ? 'Open workspace'
            : 'Open TWINGS',
      url: args.openUrl,
    },
    note: replyInstructionNote(locale, args.inboundEnabled),
    footer: `${args.siteName} · ${companyName(locale)} · ${BUSINESS.email}`,
  };

  return {
    subject,
    html: sheet(sheetArgs),
    text: sheetText(sheetArgs),
  };
}

export function userDirectMessageEmail(args: {
  locale: 'ko' | 'en';
  recipientName?: string | null;
  subject?: string;
  body: string;
  openUrl: string;
  siteName: string;
  inboundEnabled: boolean;
}): EmailBody {
  const locale = args.locale;
  const name = args.recipientName?.trim();
  const customSubject = args.subject?.trim();
  const subject =
    customSubject ||
    (locale === 'ko'
      ? `[${args.siteName}] 안내 메시지가 도착했습니다`
      : `[${args.siteName}] A message from TWINGS`);

  const greeting =
    locale === 'ko'
      ? `${name ? `${name}님, ` : ''}안녕하세요. TWINGS입니다.`
      : `Hi${name ? ` ${name}` : ''}, this is a message from the TWINGS team.`;

  const sheetArgs = {
    title: customSubject || (locale === 'ko' ? 'TWINGS 안내 메시지' : 'Message from TWINGS'),
    paragraphs: [greeting, ...splitBodyParagraphs(args.body)],
    button: {
      label: locale === 'ko' ? 'TWINGS에서 확인하기' : 'Open TWINGS',
      url: args.openUrl,
    },
    note: replyInstructionNote(locale, args.inboundEnabled),
    footer: `${args.siteName} · ${companyName(locale)} · ${BUSINESS.email}`,
  };

  return {
    subject,
    html: sheet(sheetArgs),
    text: sheetText(sheetArgs),
  };
}
