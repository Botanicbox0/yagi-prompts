import { Resend } from 'resend';
import {
  resendApiKeyFromEnv,
  type EmailMessage,
  type InboundEmailClient,
  type InboundReceivedEmail,
  type Mailer,
  type MailerConfig,
  type SendOutcome,
} from './mailer';

/**
 * The live half of the §3.5 boundary — the ONLY file that imports the `resend` SDK.
 *
 * Everything the pipeline needs is expressed in `Mailer`, so the SDK version stays a detail of this
 * module (§7 pins it) and nothing downstream knows a Resend type.
 *
 * Two things this file is careful about:
 *   · **the idempotency key is passed to the provider**, not just recorded by us. `job_id:user_id`
 *     (§3.5) means a re-claimed delivery collapses to one message at Resend even if our own row
 *     moves twice — which is precisely the window a lease expiry opens;
 *   · **failures are classified**, because `retryable` decides whether the worker burns an attempt
 *     or leaves the delivery for the next pass. A rejected recipient is not worth three tries.
 */

/** Provider errors that will never succeed on a retry — burn the delivery instead of the budget. */
const TERMINAL_ERROR_NAMES = new Set([
  'validation_error',
  'invalid_parameter',
  'invalid_from_address',
  'invalid_to_address',
  'missing_required_field',
  'not_found',
  'restricted_api_key',
  'invalid_access',
  'invalid_api_key',
  'security_error',
]);

interface ResendErrorLike {
  name?: string;
  message?: string;
  statusCode?: number;
}

function classify(error: ResendErrorLike): SendOutcome {
  const name = typeof error.name === 'string' ? error.name : 'unknown_error';
  const message = typeof error.message === 'string' ? error.message : name;
  const status = typeof error.statusCode === 'number' ? error.statusCode : null;

  // 429 is explicitly retryable (rate limit); every other 4xx is the caller's fault and stays so.
  const retryable =
    status === 429 ||
    (status !== null && status >= 500) ||
    (status === null && !TERMINAL_ERROR_NAMES.has(name));

  return { ok: false, retryable, error: `${name}: ${message}` };
}

export class InboundEmailFetchError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'InboundEmailFetchError';
  }
}

export function createLiveMailer(config: MailerConfig): Mailer {
  const client = new Resend(config.apiKey);

  return {
    kind: 'live',
    from: config.from,

    async send(message: EmailMessage): Promise<SendOutcome> {
      try {
        const mergedHeaders: Record<string, string> = {
          ...(message.headers ?? {}),
          ...(message.unsubscribeUrl
            ? {
                'List-Unsubscribe': `<${message.unsubscribeUrl}>`,
                'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
              }
            : {}),
        };
        const { data, error } = await client.emails.send(
          {
            from: config.from,
            to: message.to,
            subject: message.subject,
            html: message.html,
            text: message.text,
            ...(message.replyTo ? { replyTo: message.replyTo } : {}),
            ...(Object.keys(mergedHeaders).length > 0 ? { headers: mergedHeaders } : {}),
          },
          // resend@6 spreads request options into its `fetch` call, so the signal really aborts the
          // HTTP request even though its `PostOptions` type does not list it.
          { idempotencyKey: message.idempotencyKey, ...(message.signal ? { signal: message.signal } : {}) } as { idempotencyKey: string },
        );

        if (error) return classify(error as ResendErrorLike);
        return { ok: true, id: data?.id ?? null };
      } catch (err) {
        // A thrown error is transport-level (DNS, socket, timeout) — always worth another attempt.
        return { ok: false, retryable: true, error: `transport: ${String(err)}` };
      }
    },
  };
}

export function createLiveInboundEmailClient(apiKey: string): InboundEmailClient {
  const client = new Resend(apiKey);
  return {
    async get(emailId: string): Promise<InboundReceivedEmail | null> {
      let res;
      try {
        res = await client.emails.receiving.get(emailId);
      } catch (err) {
        throw new InboundEmailFetchError(`transport: ${String(err)}`, true);
      }
      if (res.error) {
        const err = res.error as ResendErrorLike;
        if (err.statusCode === 404 || err.name === 'not_found') return null;
        const classified = classify(err);
        throw new InboundEmailFetchError(
          classified.ok ? 'unknown_error' : classified.error,
          classified.ok ? false : classified.retryable,
        );
      }
      const d = res.data;
      if (!d) return null;
      return {
        id: d.id,
        from: d.from,
        to: d.to ?? [],
        replyTo: d.reply_to ?? [],
        receivedFor: d.received_for ?? [],
        subject: d.subject ?? '',
        text: d.text ?? null,
        html: d.html ?? null,
        headers: d.headers ?? null,
        messageId: d.message_id ?? '',
        createdAt: d.created_at ?? '',
      };
    },
  };
}

export function inboundEmailClientFromEnv(env: NodeJS.ProcessEnv = process.env): InboundEmailClient | null {
  const apiKey = resendApiKeyFromEnv(env);
  return apiKey === null ? null : createLiveInboundEmailClient(apiKey);
}
