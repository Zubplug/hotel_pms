import type { Metadata } from 'next';
import Link from 'next/link';
import { STANZEL_PHONE_DISPLAY, STANZEL_PHONE_HREF, STANZEL_WHATSAPP_HREF } from '@/lib/site-contact';

const CORPORATE_EMAIL = 'info@stanzelgrandresort.org';

export const metadata: Metadata = {
  title: 'Corporate API Access Expired',
  description: 'Corporate API access for Stanzel Grand Resort is temporarily paused pending renewal.',
};

const cardStyle = {
  background: 'var(--color-white)',
  border: '1px solid var(--border)',
  borderRadius: 18,
  padding: 'clamp(22px, 4vw, 32px)',
};

export default function CorporateApiExpiredPage() {
  return (
    <div style={{ maxWidth: 920, margin: '0 auto' }}>
      <section
        style={{
          background: 'linear-gradient(140deg, var(--color-green-dark), var(--color-green))',
          borderRadius: 24,
          padding: 'clamp(32px, 6vw, 60px)',
          color: 'var(--color-ivory)',
          position: 'relative',
          overflow: 'hidden',
          boxShadow: 'var(--shadow-lg)',
        }}
      >
        <div style={{ position: 'relative', zIndex: 1, maxWidth: 660 }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              borderRadius: 999,
              padding: '6px 14px',
              background: 'rgba(201,169,110,0.16)',
              border: '1px solid rgba(201,169,110,0.4)',
              color: 'var(--color-gold-light)',
              fontSize: 12,
              fontWeight: 600,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
            }}
          >
            <span
              aria-hidden="true"
              style={{ width: 8, height: 8, borderRadius: '50%', background: '#f5b942' }}
            />
            Service paused · Renewal required
          </span>

          <h1
            style={{
              color: 'var(--color-ivory)',
              fontSize: 'clamp(2rem, 4.5vw, 3.2rem)',
              lineHeight: 1.08,
              marginTop: 18,
            }}
          >
            Corporate API access has expired.
          </h1>

          <p
            style={{
              color: 'rgba(250,248,244,0.8)',
              fontSize: 'clamp(0.98rem, 1.8vw, 1.1rem)',
              lineHeight: 1.75,
              marginTop: 16,
            }}
          >
            The Corporate API add-on powering online corporate bookings, quotes, invoices, and City
            Ledger wallet access for Stanzel Grand Resort is currently inactive or expired. All of
            your existing corporate accounts, reservations, and records remain safe.
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 28 }}>
            <Link href="/corporate/dashboard" className="btn btn-primary">
              Check access again
            </Link>
            <a href={`mailto:${CORPORATE_EMAIL}`} className="btn btn-outline-light">
              Contact corporate support
            </a>
            <Link href="/" className="btn btn-outline-light">
              Return home
            </Link>
          </div>
        </div>

        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            width: 280,
            height: 280,
            borderRadius: '50%',
            border: '1px solid rgba(201,169,110,0.22)',
            right: -70,
            bottom: -120,
          }}
        />
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            width: 180,
            height: 180,
            borderRadius: '50%',
            border: '1px solid rgba(201,169,110,0.16)',
            right: 45,
            bottom: -75,
          }}
        />
      </section>

      <section
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: 16,
          marginTop: 22,
        }}
      >
        {[
          [
            '01',
            'Renew subscription',
            'Ask the property administrator to renew the Corporate API add-on from the LodgeCore Billing Portal.',
          ],
          [
            '02',
            'Automatic restore',
            'Once renewed, this portal and all partner API credentials resume automatically with zero data loss.',
          ],
          [
            '03',
            'Urgent booking help',
            'Need to arrange a stay while access is paused? Reach our reservations desk directly for assistance.',
          ],
        ].map(([step, title, description]) => (
          <article key={step} style={cardStyle}>
            <span
              style={{
                color: 'var(--color-gold-dark)',
                fontFamily: 'var(--font-serif)',
                fontSize: 26,
              }}
            >
              {step}
            </span>
            <h2 style={{ fontSize: 19, marginTop: 6 }}>{title}</h2>
            <p style={{ color: 'var(--text-muted)', lineHeight: 1.7, marginTop: 8, fontSize: 14 }}>
              {description}
            </p>
          </article>
        ))}
      </section>

      <section
        style={{
          ...cardStyle,
          background: 'var(--color-ivory-dark)',
          marginTop: 18,
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 16,
        }}
      >
        <div>
          <p className="eyebrow" style={{ marginBottom: 6 }}>
            Need immediate assistance?
          </p>
          <p style={{ color: 'var(--text-muted)', fontSize: 14, margin: 0, lineHeight: 1.6 }}>
            Email{' '}
            <a
              href={`mailto:${CORPORATE_EMAIL}`}
              style={{ color: 'var(--color-green)', fontWeight: 600 }}
            >
              {CORPORATE_EMAIL}
            </a>
            , call{' '}
            <a
              href={STANZEL_PHONE_HREF}
              style={{ color: 'var(--color-green)', fontWeight: 600 }}
            >
              {STANZEL_PHONE_DISPLAY}
            </a>
            , or{' '}
            <a
              href={STANZEL_WHATSAPP_HREF}
              target="_blank"
              rel="noreferrer"
              style={{ color: 'var(--color-green)', fontWeight: 600 }}
            >
              chat on WhatsApp
            </a>
            .
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <Link href="/contact" className="btn btn-outline-dark">
            Contact page
          </Link>
          <Link href="/corporate/login" className="btn btn-outline-dark">
            Corporate sign in
          </Link>
        </div>
      </section>
    </div>
  );
}
