'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

type PublicPromotion = {
  code: string;
  name: string;
  description?: string | null;
  discountBps: number;
  minimumNights: number;
};

export function PromotionOfferPopup() {
  const [offer, setOffer] = useState<PublicPromotion | null>(null);
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (sessionStorage.getItem('stanzel-public-promotion-seen') === '1') return;
    const timer = window.setTimeout(() => {
      fetch('/api/promotion', { cache: 'no-store' })
        .then(response => response.ok ? response.json() : null)
        .then(payload => {
          const promotion = payload?.data?.promotion ?? payload?.promotion;
          if (promotion?.code) {
            setOffer(promotion);
            setVisible(true);
          }
        })
        .catch(() => null);
    }, 900);
    return () => window.clearTimeout(timer);
  }, []);

  function dismiss() {
    sessionStorage.setItem('stanzel-public-promotion-seen', '1');
    setVisible(false);
  }

  async function copyCode() {
    if (!offer) return;
    try {
      await navigator.clipboard.writeText(offer.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  if (!visible || !offer) return null;

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="site-promotion-title" style={{ position: 'fixed', inset: 0, zIndex: 200, display: 'grid', placeItems: 'center', padding: 'var(--space-5)', background: 'rgba(10, 31, 24, 0.66)' }}>
      <div style={{ width: 'min(100%, 520px)', overflow: 'hidden', background: 'var(--color-ivory)', borderRadius: 'var(--radius-xl)', boxShadow: 'var(--shadow-xl)' }}>
        <div style={{ padding: 'var(--space-8)', background: 'linear-gradient(135deg, var(--color-green) 0%, var(--color-green-dark) 100%)', color: 'var(--color-ivory)', position: 'relative' }}>
          <button type="button" aria-label="Close promotion" onClick={dismiss} style={{ position: 'absolute', top: 14, right: 18, border: 0, background: 'transparent', color: 'var(--color-ivory)', fontSize: 26, cursor: 'pointer', opacity: 0.85 }}>×</button>
          <p className="eyebrow" style={{ color: 'var(--color-gold)', marginBottom: 'var(--space-3)' }}>A private offer for our guests</p>
          <h2 id="site-promotion-title" style={{ color: 'var(--color-ivory)', fontSize: 'var(--text-3xl)', marginBottom: 'var(--space-3)', maxWidth: 410 }}>{offer.name}</h2>
          <p style={{ margin: 0, color: 'rgba(250,248,244,0.78)', lineHeight: 1.6 }}>{offer.description || `Enjoy ${offer.discountBps / 100}% off an eligible direct booking.`}</p>
        </div>
        <div style={{ padding: 'var(--space-8)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: 'var(--space-4)', marginBottom: 'var(--space-6)', border: '1px dashed var(--color-gold-dark)', borderRadius: 'var(--radius-lg)', background: 'rgba(201,169,110,0.1)' }}>
            <div>
              <span style={{ display: 'block', color: 'var(--text-muted)', fontSize: 'var(--text-xs)', marginBottom: 5 }}>Your promotion code</span>
              <strong style={{ color: 'var(--color-green)', letterSpacing: '0.14em', fontSize: 'var(--text-lg)' }}>{offer.code}</strong>
            </div>
            <button type="button" onClick={copyCode} className="btn btn-outline-dark btn-sm">{copied ? 'Copied' : 'Copy code'}</button>
          </div>
          <Link href={`/booking?promo=${encodeURIComponent(offer.code)}`} onClick={dismiss} className="btn btn-primary btn-lg" style={{ width: '100%', textAlign: 'center' }}>
            Book with this offer
          </Link>
          <p style={{ color: 'var(--text-muted)', fontSize: 'var(--text-xs)', textAlign: 'center', margin: 'var(--space-4) 0 0' }}>
            Valid on eligible stays of {offer.minimumNights} night{offer.minimumNights === 1 ? '' : 's'} or more. Terms apply.
          </p>
        </div>
      </div>
    </div>
  );
}
