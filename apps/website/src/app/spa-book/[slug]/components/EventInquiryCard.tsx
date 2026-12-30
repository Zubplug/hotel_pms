'use client';

import React, { useState } from 'react';
import { useSpaLocale } from './SpaLocaleProvider';

const EVENT_TYPES = [
  { value: 'WEDDING', label: 'Wedding Morning Glam' },
  { value: 'BRIDAL_PARTY', label: 'Bridal Shower / Party' },
  { value: 'CORPORATE_WELLNESS', label: 'Corporate / Office Wellness' },
  { value: 'VILLA_SPA_DAY', label: 'Private Villa / Airbnb Spa Day' },
  { value: 'BIRTHDAY_PARTY', label: 'Birthday / Group Event' },
  { value: 'OTHER', label: 'Other Group Event' },
] as const;

export function EventInquiryCard({ slug }: { slug: string }) {
  const { t } = useSpaLocale();
  const [open, setOpen] = useState(false);
  const [eventType, setEventType] = useState<(typeof EVENT_TYPES)[number]['value']>('CORPORATE_WELLNESS');
  const [guestCount, setGuestCount] = useState('12');
  const [preferredDate, setPreferredDate] = useState('');
  const [location, setLocation] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refCode, setRefCode] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/event-inquiry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventType,
          guestCount: Number(guestCount) || 10,
          preferredDate,
          location,
          customerName,
          customerPhone,
          customerEmail,
          notes: notes || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Unable to submit inquiry');
      setRefCode(json.reference || 'RECEIVED');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to submit inquiry');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-dashed border-[color:var(--line-strong)] bg-[color:var(--surface)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold text-[color:var(--ink)]">{t('eventInquiryTitle')}</p>
          <p className="text-[10px] text-[color:var(--muted)]">{t('eventInquiryDesc')}</p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="min-h-[36px] rounded-full px-2.5 text-[11px] font-semibold text-[color:var(--brand-text)] underline underline-offset-2 sm:min-h-0 sm:px-0"
        >
          {open ? t('hideForm') : t('eventInquiryCta')}
        </button>
      </div>

      {open && (
        <div className="mt-3 space-y-2.5 border-t border-[color:var(--line)] pt-3">
          {refCode ? (
            <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 p-3 text-xs text-[color:var(--ink)]">
              <strong>{t('inquiryReceived')}</strong> {t('referenceLabel')}: <code>{refCode}</code>. {t('inquiryFollowUp')}
            </div>
          ) : (
            <>
              <div className="grid gap-2 sm:grid-cols-2">
                <select
                  value={eventType}
                  onChange={(e) => setEventType(e.target.value as (typeof EVENT_TYPES)[number]['value'])}
                  className="spa-field text-xs"
                >
                  {EVENT_TYPES.map((et) => (
                    <option key={et.value} value={et.value}>
                      {et.label}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={7}
                  max={500}
                  value={guestCount}
                  onChange={(e) => setGuestCount(e.target.value)}
                  placeholder={t('guestCountMin7')}
                  className="spa-field text-xs"
                />
                <input
                  type="date"
                  value={preferredDate}
                  onChange={(e) => setPreferredDate(e.target.value)}
                  className="spa-field text-xs"
                />
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder={t('venuePlaceholder')}
                  className="spa-field text-xs"
                />
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder={t('fullName')}
                  className="spa-field text-xs"
                />
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder={t('phone')}
                  className="spa-field text-xs"
                />
              </div>
              <input
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder={t('email')}
                className="spa-field text-xs"
              />
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('eventNotesPlaceholder')}
                className="spa-field text-xs"
              />
              {error && <p className="text-[11px] font-medium text-rose-500">{error}</p>}
              <button
                type="button"
                disabled={busy}
                onClick={() => void submit()}
                className="spa-button spa-button-ink w-full text-xs"
              >
                {busy ? t('sendingQuote') : t('requestEventQuote')}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
