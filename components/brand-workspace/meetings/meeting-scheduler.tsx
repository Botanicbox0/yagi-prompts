'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  MEETING_FORMATS,
  MEETING_REGIONS,
  normalizeMeetingFormatForRegion,
  type MeetingFormat,
  type MeetingRegion,
} from '@/lib/brands/meetings/schemas';
import type { BrandMeetingBookingView, MeetingSlot } from '@/lib/brands/meetings/service';
import type { CampaignOpsV2Copy } from '@/messages/campaign-ops-v2';
import s from './meeting-scheduler.module.css';

export interface PendingMeetingSelection {
  region: MeetingRegion;
  format: MeetingFormat;
  startsAt: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  topic: string;
  budgetHint: string;
}

const KO_DAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;
const EN_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function formatDatePillLabel(kstDate: string, locale: 'ko' | 'en' = 'ko'): string {
  const parsed = new Date(`${kstDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return kstDate.slice(5);
  const month = parsed.getUTCMonth() + 1;
  const day = parsed.getUTCDate();
  const dow = parsed.getUTCDay();
  if (locale === 'en') {
    return `${EN_MONTHS[month - 1]} ${day} (${EN_DAYS[dow]})`;
  }
  return `${month}/${day} (${KO_DAYS[dow]})`;
}

export function MeetingScheduler({
  organizationId,
  copy,
  locale = 'ko',
  initialSlots,
  mode = 'standalone',
  prefillContact,
  onSelectionChange,
  onBooked,
}: {
  organizationId: string;
  copy: CampaignOpsV2Copy['meetings'];
  locale?: 'ko' | 'en';
  initialSlots?: MeetingSlot[];
  /** `standalone`: submits booking immediately via `/api/brand-meetings`; `embedded`: exposes selection for Intake Wizard. */
  mode?: 'standalone' | 'embedded';
  prefillContact?: { name?: string; email?: string; phone?: string; topic?: string; budgetHint?: string };
  onSelectionChange?: (selection: PendingMeetingSelection | null) => void;
  onBooked?: (booking: BrandMeetingBookingView) => void;
}) {
  const [region, setRegion] = useState<MeetingRegion>('seoul');
  const [format, setFormat] = useState<MeetingFormat>('online');
  const [slots, setSlots] = useState<MeetingSlot[]>(initialSlots ?? []);
  const [loadingSlots, setLoadingSlots] = useState(initialSlots === undefined);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [selectedStart, setSelectedStart] = useState<string>('');
  const [contactName, setContactName] = useState(prefillContact?.name ?? '');
  const [contactEmail, setContactEmail] = useState(prefillContact?.email ?? '');
  const [contactPhone, setContactPhone] = useState(prefillContact?.phone ?? '');
  const [topic, setTopic] = useState(prefillContact?.topic ?? '');
  const [budgetHint, setBudgetHint] = useState(prefillContact?.budgetHint ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadSlots = useCallback(async () => {
    if (!organizationId) return;
    setLoadingSlots(true);
    try {
      const res = await fetch(
        `/api/brand-meetings/slots?organizationId=${encodeURIComponent(organizationId)}&days=14`,
        { headers: { Accept: 'application/json' } },
      );
      const data = (await res.json().catch(() => null)) as { ok?: boolean; slots?: MeetingSlot[] } | null;
      if (res.ok && data?.ok && Array.isArray(data.slots)) {
        setSlots(data.slots);
        if (data.slots.length > 0 && !selectedDate) {
          setSelectedDate(data.slots[0]!.kstDate);
        }
      }
    } finally {
      setLoadingSlots(false);
    }
  }, [organizationId, selectedDate]);

  useEffect(() => {
    if (initialSlots !== undefined) {
      if (initialSlots.length > 0 && !selectedDate) setSelectedDate(initialSlots[0]!.kstDate);
      return;
    }
    void loadSlots();
  }, [initialSlots, loadSlots, selectedDate]);

  const effectiveFormat = normalizeMeetingFormatForRegion(region, format);

  const handleRegionChange = (next: MeetingRegion) => {
    setRegion(next);
    if (next !== 'seoul') {
      setFormat('online');
    }
  };

  const dates = useMemo(() => [...new Set(slots.map((slot) => slot.kstDate))], [slots]);
  const daySlots = useMemo(
    () => slots.filter((slot) => slot.kstDate === (selectedDate || dates[0])),
    [slots, selectedDate, dates],
  );

  useEffect(() => {
    if (mode !== 'embedded' || !onSelectionChange) return;
    if (!selectedStart || !contactName.trim() || !contactEmail.trim()) {
      onSelectionChange(null);
      return;
    }
    onSelectionChange({
      region,
      format: effectiveFormat,
      startsAt: selectedStart,
      contactName: contactName.trim(),
      contactEmail: contactEmail.trim(),
      contactPhone: contactPhone.trim(),
      topic: topic.trim(),
      budgetHint: budgetHint.trim(),
    });
  }, [
    mode,
    onSelectionChange,
    region,
    effectiveFormat,
    selectedStart,
    contactName,
    contactEmail,
    contactPhone,
    topic,
    budgetHint,
  ]);

  const submitStandalone = async () => {
    setError(null);
    setSuccess(null);
    if (!selectedStart || !contactName.trim() || !contactEmail.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/brand-meetings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          input: {
            organizationId,
            contactName: contactName.trim(),
            contactEmail: contactEmail.trim(),
            contactPhone: contactPhone.trim(),
            region,
            format: effectiveFormat,
            startsAt: selectedStart,
            topic: topic.trim(),
            budgetHint: budgetHint.trim(),
          },
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        code?: string;
        booking?: BrandMeetingBookingView;
      } | null;
      if (!res.ok || !data?.ok || !data.booking) {
        if (data?.code === 'slot_taken') {
          setError(copy.slotTakenError);
          setSelectedStart('');
          await loadSlots();
        } else if (data?.code === 'date_in_past') {
          setError(copy.datePastError);
        } else {
          setError(copy.genericError);
        }
        setSubmitting(false);
        return;
      }
      setSuccess(copy.bookSuccess);
      setSelectedStart('');
      onBooked?.(data.booking);
      await loadSlots();
    } catch {
      setError(copy.genericError);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={s.scheduler} data-meeting-scheduler={mode}>
      <fieldset className="bw-fieldset">
        <legend>{copy.regionLabel}</legend>
        <div className={s.rowThree} role="radiogroup" aria-label={copy.regionLabel}>
          {MEETING_REGIONS.map((r) => {
            const active = region === r;
            return (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={active}
                data-meeting-region={r}
                className={`${s.choiceBtn}${active ? ` ${s.choiceBtnActive}` : ''}`}
                onClick={() => handleRegionChange(r)}
              >
                <span>{copy.regions[r]}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="bw-fieldset">
        <legend>{copy.formatLabel}</legend>
        <div className={s.rowTwo} role="radiogroup" aria-label={copy.formatLabel}>
          {MEETING_FORMATS.map((f) => {
            const disabled = region !== 'seoul' && f === 'in_person';
            const active = effectiveFormat === f;
            return (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={disabled}
                data-meeting-format={f}
                className={`${s.choiceBtn}${active ? ` ${s.choiceBtnActive}` : ''}`}
                onClick={() => {
                  if (!disabled) setFormat(f);
                }}
              >
                <span>{copy.formats[f]}</span>
              </button>
            );
          })}
        </div>
        {region !== 'seoul' ? (
          <p className={s.notice} data-meeting-online-enforced="true">
            {copy.onlineEnforcedNotice}
          </p>
        ) : effectiveFormat === 'in_person' ? (
          <p className={s.notice}>{copy.studioAddressLabel}</p>
        ) : null}
      </fieldset>

      <fieldset className="bw-fieldset">
        <legend>{copy.dateLabel}</legend>
        {loadingSlots ? (
          <p className={s.notice}>{copy.loadingSlots}</p>
        ) : dates.length === 0 ? (
          <p className={s.notice}>{copy.noSlots}</p>
        ) : (
          <div className={s.dateStrip}>
            {dates.map((d) => {
              const active = (selectedDate || dates[0]) === d;
              return (
                <button
                  key={d}
                  type="button"
                  data-meeting-date={d}
                  className={`${s.slotBtn}${active ? ` ${s.slotBtnActive}` : ''}`}
                  onClick={() => {
                    setSelectedDate(d);
                    setSelectedStart('');
                  }}
                >
                  {formatDatePillLabel(d, locale)}
                </button>
              );
            })}
          </div>
        )}
      </fieldset>

      {dates.length > 0 ? (
        <fieldset className="bw-fieldset">
          <legend>{copy.slotLabel}</legend>
          {daySlots.length === 0 ? (
            <p className={s.notice}>{copy.noSlots}</p>
          ) : (
            <div className={s.slotGrid}>
              {daySlots.map((slot) => {
                const active = selectedStart === slot.startsAt;
                return (
                  <button
                    key={slot.startsAt}
                    type="button"
                    data-meeting-slot={slot.startsAt}
                    className={`${s.slotBtn}${active ? ` ${s.slotBtnActive}` : ''}`}
                    onClick={() => setSelectedStart(slot.startsAt)}
                  >
                    {slot.kstTime}
                  </button>
                );
              })}
            </div>
          )}
        </fieldset>
      ) : null}

      <div className="bw-grid">
        <label>
          {copy.contactNameLabel}
          <input
            value={contactName}
            maxLength={80}
            onChange={(e) => setContactName(e.target.value)}
            data-meeting-contact-name
          />
        </label>
        <label>
          {copy.contactEmailLabel}
          <input
            type="email"
            value={contactEmail}
            maxLength={254}
            onChange={(e) => setContactEmail(e.target.value)}
            data-meeting-contact-email
          />
        </label>
        <label>
          {copy.contactPhoneLabel}
          <input
            value={contactPhone}
            maxLength={40}
            onChange={(e) => setContactPhone(e.target.value)}
          />
        </label>
        {mode === 'standalone' ? (
          <label>
            {copy.budgetHintLabel}
            <input
              value={budgetHint}
              maxLength={120}
              onChange={(e) => setBudgetHint(e.target.value)}
            />
          </label>
        ) : null}
      </div>

      {mode === 'standalone' ? (
        <>
          <label>
            {copy.topicLabel}
            <textarea
              rows={2}
              maxLength={500}
              placeholder={copy.topicPlaceholder}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
            />
          </label>
          <div>
            <button
              type="button"
              className={s.submitBtn}
              disabled={submitting || !selectedStart || !contactName.trim() || !contactEmail.trim()}
              onClick={() => void submitStandalone()}
              data-meeting-submit
            >
              {submitting ? copy.submitting : copy.submitCta}
            </button>
          </div>
        </>
      ) : null}

      {error ? (
        <p role="alert" className="bw-error" data-meeting-error>
          {error}
        </p>
      ) : null}
      {success ? (
        <p role="status" className="bw-note" data-meeting-success>
          {success}
        </p>
      ) : null}
    </div>
  );
}
