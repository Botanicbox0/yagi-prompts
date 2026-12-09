'use client';

import { useState } from 'react';
import type { BrandMeetingBookingView, MeetingSlot } from '@/lib/brands/meetings/service';
import type { CampaignOpsV2Copy } from '@/messages/campaign-ops-v2';
import { MeetingScheduler } from './meeting-scheduler';
import s from './meeting-scheduler.module.css';

function isUpcomingMeetingStatus(status: string): boolean {
  return status === 'requested' || status === 'confirmed' || status === 'rescheduled';
}

function sortMeetingsChronologically(
  list: readonly BrandMeetingBookingView[],
): BrandMeetingBookingView[] {
  return [...list].sort((a, b) => {
    const aActive = isUpcomingMeetingStatus(a.status);
    const bActive = isUpcomingMeetingStatus(b.status);
    if (aActive !== bActive) return aActive ? -1 : 1;
    const aMs = Date.parse(a.startsAt);
    const bMs = Date.parse(b.startsAt);
    if (Number.isNaN(aMs) || Number.isNaN(bMs)) return 0;
    return aActive ? aMs - bMs : bMs - aMs;
  });
}

function formatKst(iso: string, locale: 'ko' | 'en'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'ko-KR', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Seoul',
  }).format(date);
}

export function BrandMeetingsClient({
  organizationId,
  locale,
  canWrite,
  initialSlots,
  initialMeetings,
  copy,
}: {
  organizationId: string;
  locale: 'ko' | 'en';
  canWrite: boolean;
  initialSlots: MeetingSlot[];
  initialMeetings: BrandMeetingBookingView[];
  copy: CampaignOpsV2Copy['meetings'];
}) {
  const [meetings, setMeetings] = useState<BrandMeetingBookingView[]>(initialMeetings);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  const sortedMeetings = sortMeetingsChronologically(meetings);

  const handleCancel = async (bookingId: string) => {
    setCancellingId(bookingId);
    try {
      const res = await fetch('/api/brand-meetings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel', organizationId, bookingId }),
      });
      if (res.ok) {
        setMeetings((prev) =>
          prev.map((m) => (m.id === bookingId ? { ...m, status: 'cancelled' } : m)),
        );
        setConfirmCancelId(null);
      }
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <div className="bw-stack" style={{ display: 'grid', gap: '20px' }}>
      {canWrite ? (
        <section className="bw-panel bw-form">
          <MeetingScheduler
            organizationId={organizationId}
            copy={copy}
            locale={locale}
            initialSlots={initialSlots}
            mode="standalone"
            onBooked={(booking) => setMeetings((prev) => [booking, ...prev])}
          />
        </section>
      ) : null}

      <section className="bw-panel">
        <h2>{copy.listTitle}</h2>
        {sortedMeetings.length === 0 ? (
          <p className="bw-muted">{copy.listEmpty}</p>
        ) : (
          <ul className={s.meetingList}>
            {sortedMeetings.map((m) => (
              <li key={m.id} className={s.meetingItem}>
                <div className={s.meetingMain}>
                  <div className={s.meetingHead}>
                    <strong>{formatKst(m.startsAt, locale)}</strong>
                    <span className={s.statusPill}>{copy.statuses[m.status]}</span>
                  </div>
                  <p className="bw-muted">
                    {copy.regions[m.region]} · {copy.formats[m.format]}
                  </p>
                  <p className="bw-muted">
                    {m.contactName} ({m.contactEmail})
                    {m.topic ? ` · ${m.topic}` : ''}
                  </p>
                  {m.officeLocation && m.format === 'in_person' ? (
                    <p className="bw-muted">{m.officeLocation}</p>
                  ) : null}
                  {m.meetUrl ? (
                    <a
                      href={m.meetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="bw-link"
                    >
                      {copy.joinOnlineCta} ↗
                    </a>
                  ) : null}
                </div>
                {canWrite && isUpcomingMeetingStatus(m.status) ? (
                  confirmCancelId === m.id ? (
                    <div className={s.confirmGroup}>
                      <button
                        type="button"
                        className="bw-button"
                        disabled={cancellingId === m.id}
                        onClick={() => void handleCancel(m.id)}
                      >
                        {copy.cancelConfirmCta}
                      </button>
                      <button
                        type="button"
                        className="bw-button"
                        disabled={cancellingId === m.id}
                        onClick={() => setConfirmCancelId(null)}
                      >
                        {copy.cancelKeepCta}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="bw-button"
                      disabled={cancellingId === m.id}
                      onClick={() => setConfirmCancelId(m.id)}
                    >
                      {copy.cancelCta}
                    </button>
                  )
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
