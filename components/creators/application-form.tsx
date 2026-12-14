'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Dictionary } from '@/messages/en';
import { submitApplicationAction, submitApplicationForm } from '@/app/(app)/creators/apply/actions';
import { CREATOR_WORKSPACE_PATH } from '@/lib/creator-platform/links';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { FIELD, HINT } from './styles';

export type ApplicationFormCopy = Pick<
  Dictionary['creatorProgram'],
  | 'optionalHeading'
  | 'fieldName'
  | 'fieldNameHint'
  | 'fieldPortfolio'
  | 'fieldPortfolioHint'
  | 'fieldSamples'
  | 'fieldSamplesHint'
  | 'fieldMediums'
  | 'fieldTools'
  | 'fieldMessage'
  | 'fieldMessageHint'
  | 'rights'
  | 'program'
  | 'programLink'
  | 'submit'
  | 'busy'
  | 'errors'
  | 'fields'
>;
type Copy = ApplicationFormCopy;
type Field = keyof Copy['fields'];
type Failure = { code: string; field?: Field };

/** The first control of a field, including grouped checkboxes (a RadioNodeList). */
function firstControl(form: HTMLFormElement, field: Field): HTMLElement | null {
  const item = form.elements.namedItem(field === 'samples' ? 'sample1' : field);
  const first = item instanceof RadioNodeList ? item[0] : item;
  return first instanceof HTMLElement ? first : null;
}

/**
 * The application form. `action` is a server action, so a submission before hydration or
 * without JavaScript is a real POST (never a GET carrying answers in the URL). Once hydrated,
 * `onSubmit` takes over: uncontrolled inputs plus `preventDefault`, so a refusal or a network
 * failure leaves every answer in place. The server-issued request id makes a resend the same
 * application. The server action re-validates everything.
 */
export function CreatorApplicationForm({
  copy,
  media,
  displayName,
  programHref,
  requestId,
  initialError,
}: {
  copy: Copy;
  media: { image: string; video: string };
  displayName: string;
  programHref: string;
  requestId: string;
  initialError: Failure | null;
}) {
  const form = useRef<HTMLFormElement>(null),
    alert = useRef<HTMLParagraphElement>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<Failure | null>(initialError);
  const invalid = (name: Field) =>
    error?.field === name ? { 'aria-invalid': true as const, 'aria-describedby': 'creator-apply-error' } : {};
  // Move focus to the first invalid control (its aria-describedby reads the alert), or to the alert itself.
  useEffect(() => {
    if (!error || !form.current) return;
    const control = error.field ? firstControl(form.current, error.field) : null;
    const extra = control?.closest('details');
    if (extra) extra.open = true;
    if (control) control.focus();
    else alert.current?.focus();
  }, [error]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const payload = {
      requestId,
      displayName: String(data.get('displayName') ?? ''),
      portfolioUrl: String(data.get('portfolioUrl') ?? ''),
      samples: ['sample1', 'sample2', 'sample3'].map((name) => String(data.get(name) ?? '').trim()),
      mediums: data.getAll('mediums').map(String),
      tools: String(data.get('tools') ?? ''),
      message: String(data.get('message') ?? ''),
      rights: data.get('rights') === 'on',
      program: data.get('program') === 'on',
    };
    setBusy(true);
    setError(null);
    try {
      const result = await submitApplicationAction(payload);
      if (result.ok) {
        window.location.assign(`${CREATOR_WORKSPACE_PATH}?ok=applied`);
        return;
      }
      setError({ code: result.code, field: result.field as Field | undefined });
    } catch {
      setError({ code: 'unavailable' });
    } finally {
      setBusy(false);
    }
  }
  const message = error ? (copy.errors[error.code as keyof Copy['errors']] ?? copy.errors.unavailable) : '';
  return (
    <form
      ref={form}
      data-creator-apply-form
      action={submitApplicationForm}
      onSubmit={(event) => void submit(event)}
      className="mt-7 space-y-5"
    >
      <input type="hidden" name="requestId" value={requestId} />
      {error ? (
        <p
          ref={alert}
          id="creator-apply-error"
          role="alert"
          tabIndex={-1}
          data-apply-error={error.code}
          className="text-sm font-medium text-[var(--ds-status-danger)]"
        >
          {message}
          {error.field ? ` (${copy.fields[error.field]})` : ''}
        </p>
      ) : null}
      <Input
        label={copy.fieldName}
        name="displayName"
        required
        maxLength={80}
        defaultValue={displayName}
        autoComplete="nickname"
        {...invalid('displayName')}
      />
      <Input
        label={copy.fieldPortfolio}
        name="portfolioUrl"
        type="url"
        required
        maxLength={2048}
        inputMode="url"
        autoComplete="url"
        placeholder="https://"
        helperText={copy.fieldPortfolioHint}
        {...invalid('portfolioUrl')}
      />
      <fieldset
        className="text-sm font-medium"
        {...(error?.field === 'mediums' ? { 'aria-describedby': 'creator-apply-error' } : {})}
      >
        <legend>{copy.fieldMediums}</legend>
        <div className="mt-2 grid grid-cols-2 gap-3">
          {(['video', 'image'] as const).map((value) => (
            <label
              key={value}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-[10px] border border-black/15 px-4 transition-colors hover:border-black/30 has-checked:border-zinc-950 [&_input]:size-4 [&_input]:accent-zinc-950"
            >
              <input
                type="checkbox"
                name="mediums"
                value={value}
                defaultChecked={value === 'video'}
                {...invalid('mediums')}
              />
              {media[value]}
            </label>
          ))}
        </div>
      </fieldset>
      <details
        className="group border-y border-hairline text-sm"
        open={initialError?.field === 'message' || initialError?.field === 'samples' || initialError?.field === 'tools'}
        onInvalidCapture={(event) => {
          event.currentTarget.open = true;
        }}
      >
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between font-medium [&::-webkit-details-marker]:hidden">
          {copy.optionalHeading}
          <span aria-hidden="true" className="text-lg group-open:rotate-45">
            +
          </span>
        </summary>
        <div className="space-y-4 pt-1 pb-5">
          <fieldset>
            <legend>{copy.fieldSamples}</legend>
            {[1, 2, 3].map((n) => (
              <input
                key={n}
                name={`sample${n}`}
                type="url"
                maxLength={2048}
                inputMode="url"
                placeholder="https://"
                aria-label={`${copy.fieldSamples} ${n}`}
                className={FIELD}
                {...invalid('samples')}
              />
            ))}
            <span className={HINT}>{copy.fieldSamplesHint}</span>
          </fieldset>
          <Input label={copy.fieldTools} name="tools" maxLength={300} {...invalid('tools')} />
          <Textarea
            label={copy.fieldMessage}
            name="message"
            maxLength={2000}
            rows={3}
            helperText={copy.fieldMessageHint}
            {...invalid('message')}
          />
        </div>
      </details>
      <div className="space-y-3 text-[var(--ds-text-body)] [&_input]:size-4 [&_input]:shrink-0 [&_input]:accent-zinc-950">
        <label className="flex items-start gap-3 text-sm leading-relaxed">
          <input type="checkbox" name="rights" required className="mt-1" {...invalid('rights')} />
          {copy.rights}
        </label>
        <label className="flex items-start gap-3 text-sm leading-relaxed">
          <input type="checkbox" name="program" required className="mt-1" {...invalid('program')} />
          <span>
            {copy.program}{' '}
            <a href={programHref} target="_blank" rel="noopener" className="underline underline-offset-4">
              {copy.programLink} ↗
            </a>
          </span>
        </label>
      </div>
      <Button type="submit" variant="primary" loading={busy} className="w-[calc(100%-3.5rem)] sm:w-full">
        {busy ? copy.busy : copy.submit}
      </Button>
    </form>
  );
}
