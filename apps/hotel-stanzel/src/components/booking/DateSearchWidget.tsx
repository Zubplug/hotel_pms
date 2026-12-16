'use client';

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

export function DateSearchWidget() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const [promotionCode, setPromotionCode] = useState(() => searchParams.get('promo')?.toUpperCase() ?? '');
  const [searching, setSearching] = useState(false);

  // Today in YYYY-MM-DD local time
  const today = new Date();
  const todayStr = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, '0'),
    String(today.getDate()).padStart(2, '0'),
  ].join('-');

  function nextDate(dateString: string) {
    const [year, month, day] = dateString.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    date.setDate(date.getDate() + 1);
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('-');
  }

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (searching || !checkIn || !checkOut) return;
    setSearching(true);
    const params = new URLSearchParams({
      checkIn, checkOut,
      adults: String(adults),
      children: String(children),
    });
    const referralToken = searchParams.get('reach');
    if (referralToken) params.set('reach', referralToken);
    if (promotionCode.trim()) params.set('promo', promotionCode.trim().toUpperCase());
    router.push(`/booking/rooms?${params.toString()}`);
  }

  return (
    <form
      id="date-search-form"
      className="date-search-widget"
      onSubmit={handleSearch}
      aria-label="Search room availability"
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
        gap: 'var(--space-3)',
        padding: 'var(--space-5)',
        background: 'rgba(250,248,244,0.97)',
        backdropFilter: 'blur(16px)',
        borderRadius: 'var(--radius-xl)',
        boxShadow: 'var(--shadow-xl)',
        border: '1px solid rgba(201,169,110,0.25)',
      }}
    >
      {/* Check-in */}
      <div className="field date-search-widget__field date-search-widget__date">
        <label htmlFor="check-in-date" className="field-label" style={{ color: 'var(--color-green)' }}>
          Check-in
        </label>
        <input
          id="check-in-date"
          type="date"
          required
          min={todayStr}
          value={checkIn}
          onChange={e => {
            const selectedCheckIn = e.target.value;
            setCheckIn(selectedCheckIn);
            // Keep checkout strictly after check-in and open its calendar on
            // the first valid night when no later date has been selected.
            if (!checkOut || checkOut <= selectedCheckIn) setCheckOut(nextDate(selectedCheckIn));
          }}
          className="field-input"
          style={{ fontFamily: 'var(--font-sans)' }}
        />
      </div>

      {/* Check-out */}
      <div className="field date-search-widget__field date-search-widget__date">
        <label htmlFor="check-out-date" className="field-label" style={{ color: 'var(--color-green)' }}>
          Check-out
        </label>
        <input
          id="check-out-date"
          type="date"
          required
          min={checkIn ? nextDate(checkIn) : todayStr}
          value={checkOut}
          onChange={e => setCheckOut(e.target.value)}
          className="field-input"
          style={{ fontFamily: 'var(--font-sans)' }}
        />
      </div>

      {/* Adults */}
      <div className="field date-search-widget__field date-search-widget__guest">
        <label htmlFor="adults-count" className="field-label" style={{ color: 'var(--color-green)' }}>
          Adults
        </label>
        <select
          id="adults-count"
          value={adults}
          onChange={e => setAdults(Number(e.target.value))}
          className="field-input"
          style={{ fontFamily: 'var(--font-sans)' }}
        >
          {[1, 2, 3, 4, 5, 6].map(n => (
            <option key={n} value={n}>{n} Adult{n > 1 ? 's' : ''}</option>
          ))}
        </select>
      </div>

      {/* Children */}
      <div className="field date-search-widget__field date-search-widget__guest">
        <label htmlFor="children-count" className="field-label" style={{ color: 'var(--color-green)' }}>
          Children
        </label>
        <select
          id="children-count"
          value={children}
          onChange={e => setChildren(Number(e.target.value))}
          className="field-input"
          style={{ fontFamily: 'var(--font-sans)' }}
        >
          {[0, 1, 2, 3, 4].map(n => (
            <option key={n} value={n}>{n === 0 ? 'None' : `${n} Child${n > 1 ? 'ren' : ''}`}</option>
          ))}
        </select>
      </div>

      {/* Promotion codes are applied in the final booking summary. Campaign
          links may still provide ?promo=CODE for automatic application. */}
      {/* Submit */}
      <div className="field date-search-widget__submit" style={{ justifyContent: 'flex-end' }}>
        <label className="field-label" style={{ visibility: 'hidden' }}>Search</label>
        <button
          id="search-availability-btn"
          type="submit"
          className="btn btn-primary"
          disabled={searching || !checkIn || !checkOut}
          aria-busy={searching}
          style={{ width: '100%', height: '48px' }}
        >
          {searching ? 'Searching…' : 'Check Availability'}
        </button>
      </div>
    </form>
  );
}
