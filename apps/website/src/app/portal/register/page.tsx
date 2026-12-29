'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';

export default function PortalRegisterPage() {
  const [state, setState] = useState<'idle' | 'saving' | 'done' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const [productTrack, setProductTrack] = useState<'HOTEL' | 'SPA'>('HOTEL');
  const [spaOperatingMode, setSpaOperatingMode] = useState<'HYBRID' | 'MOBILE_ONLY'>('HYBRID');
  const [mobileCoverageMode, setMobileCoverageMode] = useState<'ZONES' | 'NATIONWIDE' | 'INTERNATIONAL'>('ZONES');

  const isMobileSpa = productTrack === 'SPA' && spaOperatingMode === 'MOBILE_ONLY';
  const showCityState = !isMobileSpa || mobileCoverageMode === 'ZONES';

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const trackParam = (params.get('product') || params.get('track') || '').toLowerCase();
    const modeParam = (params.get('mode') || '').toLowerCase();
    if (trackParam === 'spa' || trackParam === 'mobile_spa' || trackParam === 'mobile-spa') {
      setProductTrack('SPA');
    }
    if (modeParam === 'mobile' || modeParam === 'mobile_only' || trackParam === 'mobile_spa' || trackParam === 'mobile-spa') {
      setProductTrack('SPA');
      setSpaOperatingMode('MOBILE_ONLY');
    }
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState('saving');
    setMessage('');
    const values = new FormData(event.currentTarget);
    if (values.get('password') !== values.get('confirmPassword')) {
      setState('error');
      setMessage('Passwords do not match.');
      return;
    }
    const response = await fetch('/api/portal/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        firstName: values.get('firstName'),
        middleName: values.get('middleName'),
        lastName: values.get('lastName'),
        email: values.get('email'),
        organizationName: values.get('organizationName'),
        propertyName: values.get('propertyName'),
        productTrack,
        spaOperatingMode: productTrack === 'SPA' ? spaOperatingMode : 'HYBRID',
        mobileCoverageMode: isMobileSpa ? mobileCoverageMode : 'ZONES',
        address: values.get('address') || '',
        city: values.get('city') || '',
        state: values.get('state') || '',
        country: values.get('country'),
        phone: values.get('phone'),
        website: values.get('website'),
        password: values.get('password'),
        consent: values.get('consent') === 'on',
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      setState('error');
      setMessage(data.error || 'Unable to create your account.');
      return;
    }
    setState('done');
  }

  return (
    <main
      className="site-shell"
      style={{
        minHeight: '100svh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '32px 14px',
        overflowX: 'hidden',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 480,
          padding: '32px 22px',
          border: '1px solid var(--border-card)',
          borderRadius: 'var(--radius-xl)',
          background: 'var(--bg-card)',
          boxShadow: 'var(--shadow-lg)',
          boxSizing: 'border-box',
        }}
      >
        <Link href="/" className="brand" style={{ display: 'inline-block', marginBottom: 28 }}>
          Lodge<span className="brand-core">Core</span>
        </Link>
        <div className="section-kicker">Start your trial</div>
        <h1
          style={{
            fontFamily: 'var(--font-display)',
            fontSize: 'clamp(1.75rem, 3vw, 2.3rem)',
            fontWeight: 800,
            letterSpacing: '-.05em',
            color: 'var(--text-primary)',
            margin: '10px 0 8px',
          }}
        >
          Create your portal account.
        </h1>
        <p style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: 20 }}>
          Create your workspace, verify your email, then choose a plan for your 7-day trial.
        </p>

        {state === 'done' ? (
          <div
            style={{
              border: '1px solid rgba(62,245,160,.25)',
              background: 'rgba(62,245,160,.08)',
              color: 'var(--mint)',
              borderRadius: 10,
              padding: 16,
              fontSize: 13,
              lineHeight: 1.6,
            }}
          >
            Account created. Check your email to verify your address before signing in.
            {isMobileSpa && (
              <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-secondary)' }}>
                After signing in, select the <strong>Mobile Spa</strong> plan (₦25,000/month) to start dispatching therapists with no physical office required.
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 6,
                padding: 4,
                borderRadius: 10,
                border: '1px solid var(--border)',
                background: 'rgba(255,255,255,.02)',
              }}
            >
              <button
                type="button"
                onClick={() => setProductTrack('HOTEL')}
                style={{
                  padding: '9px 8px',
                  borderRadius: 8,
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: 12,
                  fontWeight: 700,
                  background: productTrack === 'HOTEL' ? 'var(--accent)' : 'transparent',
                  color: productTrack === 'HOTEL' ? '#04121a' : 'var(--text-muted)',
                }}
              >
                Hotel PMS (+ optional Spa)
              </button>
              <button
                type="button"
                onClick={() => setProductTrack('SPA')}
                style={{
                  padding: '9px 8px',
                  borderRadius: 8,
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: 12,
                  fontWeight: 700,
                  background: productTrack === 'SPA' ? 'var(--accent)' : 'transparent',
                  color: productTrack === 'SPA' ? '#04121a' : 'var(--text-muted)',
                }}
              >
                Standalone Spa &amp; Wellness
              </button>
            </div>

            {productTrack === 'SPA' && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 6,
                  padding: 4,
                  borderRadius: 10,
                  border: '1px solid var(--border)',
                  background: 'rgba(255,255,255,.015)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setSpaOperatingMode('HYBRID')}
                  style={{
                    padding: '8px 8px',
                    borderRadius: 8,
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 11.5,
                    fontWeight: 600,
                    background: spaOperatingMode === 'HYBRID' ? 'rgba(0,212,232,.16)' : 'transparent',
                    color: spaOperatingMode === 'HYBRID' ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                >
                  In-Spa / Hybrid
                  <span style={{ display: 'block', fontSize: 10, fontWeight: 400, opacity: 0.8 }}>
                    Has treatment rooms
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setSpaOperatingMode('MOBILE_ONLY')}
                  style={{
                    padding: '8px 8px',
                    borderRadius: 8,
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 11.5,
                    fontWeight: 600,
                    background: spaOperatingMode === 'MOBILE_ONLY' ? 'rgba(0,212,232,.16)' : 'transparent',
                    color: spaOperatingMode === 'MOBILE_ONLY' ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                >
                  Mobile-Only Spa
                  <span style={{ display: 'block', fontSize: 10, fontWeight: 400, opacity: 0.8 }}>
                    No physical office
                  </span>
                </button>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
              <label className="form-group" style={{ minWidth: 0 }}>
                <span className="form-label">First name</span>
                <input className="form-input" style={{ width: '100%', boxSizing: 'border-box' }} name="firstName" required placeholder="Jane" autoComplete="given-name" />
              </label>
              <label className="form-group" style={{ minWidth: 0 }}>
                <span className="form-label">
                  Middle name <small style={{ color: 'var(--text-muted)' }}>(optional)</small>
                </span>
                <input className="form-input" style={{ width: '100%', boxSizing: 'border-box' }} name="middleName" placeholder="Marie" autoComplete="additional-name" />
              </label>
            </div>

            <label className="form-group" style={{ minWidth: 0 }}>
              <span className="form-label">Last name</span>
              <input className="form-input" style={{ width: '100%', boxSizing: 'border-box' }} name="lastName" required placeholder="Doe" autoComplete="family-name" />
            </label>

            <label className="form-group" style={{ minWidth: 0 }}>
              <span className="form-label">Organization name</span>
              <input className="form-input" style={{ width: '100%', boxSizing: 'border-box' }} name="organizationName" required placeholder="Your company or organization" autoComplete="organization" />
            </label>

            <label className="form-group" style={{ minWidth: 0 }}>
              <span className="form-label">
                {isMobileSpa ? 'Mobile spa / brand name' : productTrack === 'SPA' ? 'Spa / wellness center name' : 'Property name'}
              </span>
              <input
                className="form-input"
                style={{ width: '100%', boxSizing: 'border-box' }}
                name="propertyName"
                required
                placeholder={isMobileSpa ? 'Glow On-Demand Mobile Spa' : productTrack === 'SPA' ? 'Serenity Wellness Spa' : 'Your hotel or property'}
              />
            </label>

            {isMobileSpa && (
              <div>
                <span className="form-label" style={{ display: 'block', marginBottom: 6 }}>
                  Where do you serve clients?
                </span>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                    gap: 6,
                    padding: 4,
                    borderRadius: 10,
                    border: '1px solid var(--border)',
                    background: 'rgba(255,255,255,.015)',
                  }}
                >
                  {[
                    { value: 'ZONES' as const, label: 'One city' },
                    { value: 'NATIONWIDE' as const, label: 'Nationwide' },
                    { value: 'INTERNATIONAL' as const, label: 'All countries' },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setMobileCoverageMode(opt.value)}
                      style={{
                        padding: '8px 6px',
                        borderRadius: 8,
                        border: 'none',
                        cursor: 'pointer',
                        fontSize: 11.5,
                        fontWeight: 600,
                        background: mobileCoverageMode === opt.value ? 'rgba(0,212,232,.16)' : 'transparent',
                        color: mobileCoverageMode === opt.value ? 'var(--accent)' : 'var(--text-muted)',
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <span style={{ display: 'block', marginTop: 5, fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>
                  No physical office address needed. Travel fees default to <strong>All-Inclusive</strong> and can be switched anytime in Settings.
                </span>
              </div>
            )}

            {!isMobileSpa && (
              <label className="form-group" style={{ minWidth: 0 }}>
                <span className="form-label">Street address</span>
                <input
                  className="form-input"
                  style={{ width: '100%', boxSizing: 'border-box' }}
                  name="address"
                  required
                  placeholder="12 Marina Road"
                  autoComplete="street-address"
                />
              </label>
            )}

            {showCityState && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
                <label className="form-group" style={{ minWidth: 0 }}>
                  <span className="form-label">City</span>
                  <input className="form-input" style={{ width: '100%', boxSizing: 'border-box' }} name="city" required placeholder="Lagos" autoComplete="address-level2" />
                </label>
                <label className="form-group" style={{ minWidth: 0 }}>
                  <span className="form-label">State</span>
                  <input className="form-input" style={{ width: '100%', boxSizing: 'border-box' }} name="state" required placeholder="Lagos" autoComplete="address-level1" />
                </label>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
              <label className="form-group" style={{ minWidth: 0 }}>
                <span className="form-label">Country</span>
                <input className="form-input" style={{ width: '100%', boxSizing: 'border-box' }} name="country" required defaultValue="Nigeria" autoComplete="country-name" />
              </label>
              <label className="form-group" style={{ minWidth: 0 }}>
                <span className="form-label">{isMobileSpa ? 'Dispatch phone' : productTrack === 'SPA' ? 'Spa phone' : 'Property phone'}</span>
                <input className="form-input" style={{ width: '100%', boxSizing: 'border-box' }} name="phone" required type="tel" placeholder="0800 000 0000" autoComplete="tel" />
              </label>
            </div>

            <label className="form-group" style={{ minWidth: 0 }}>
              <span className="form-label">
                Website <small style={{ color: 'var(--text-muted)' }}>(optional)</small>
              </span>
              <input className="form-input" style={{ width: '100%', boxSizing: 'border-box' }} name="website" type="url" placeholder="https://yourbusiness.com" autoComplete="url" />
            </label>

            <label className="form-group" style={{ minWidth: 0 }}>
              <span className="form-label">Work email</span>
              <input className="form-input" style={{ width: '100%', boxSizing: 'border-box' }} name="email" required type="email" placeholder="jane@yourbusiness.com" autoComplete="email" />
            </label>

            <label className="form-group" style={{ minWidth: 0 }}>
              <span className="form-label">Password</span>
              <input className="form-input" style={{ width: '100%', boxSizing: 'border-box' }} name="password" required minLength={12} type="password" autoComplete="new-password" />
            </label>

            <label className="form-group" style={{ minWidth: 0 }}>
              <span className="form-label">Confirm password</span>
              <input className="form-input" style={{ width: '100%', boxSizing: 'border-box' }} name="confirmPassword" required minLength={12} type="password" autoComplete="new-password" />
            </label>

            <label style={{ display: 'flex', gap: 9, alignItems: 'flex-start', color: 'var(--text-muted)', fontSize: 11, lineHeight: 1.5 }}>
              <input name="consent" required type="checkbox" style={{ marginTop: 3, accentColor: 'var(--accent)' }} />
              <span>
                I agree to the <Link href="/privacy" style={{ color: 'var(--accent)' }}>privacy policy</Link> and receiving account verification emails.
              </span>
            </label>

            {state === 'error' && <p className="form-error">{message}</p>}

            <button disabled={state === 'saving'} className="btn btn-primary" style={{ width: '100%', border: 'none' }}>
              {state === 'saving' ? 'Creating account…' : 'Create account →'}
            </button>
          </form>
        )}

        <div style={{ marginTop: 24, paddingTop: 18, borderTop: '1px solid var(--border)', fontSize: 11, color: 'var(--text-muted)' }}>
          Already have an account? <Link href="/portal/login" style={{ color: 'var(--accent)' }}>Sign in →</Link>
        </div>
      </div>
    </main>
  );
}
