'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';
import { IconCheck, IconShield } from '@/components/portal-icons';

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
    if (
      modeParam === 'mobile' ||
      modeParam === 'mobile_only' ||
      trackParam === 'mobile_spa' ||
      trackParam === 'mobile-spa'
    ) {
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
    <div className="lc-auth lp-auth-shell">
      {/* Left Obsidian Brand Pane */}
      <aside className="lp-auth-brand-pane">
        <div style={{ position: 'relative', zIndex: 1 }}>
          <Link
            href="/"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              color: '#ffffff',
              textDecoration: 'none',
            }}
          >
            <span
              style={{
                width: 32,
                height: 32,
                borderRadius: 8,
                background: '#0f766e',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: 13,
              }}
            >
              LC
            </span>
            <span style={{ fontSize: 16, fontWeight: 700, letterSpacing: '-0.02em' }}>
              LodgeCore
            </span>
          </Link>

          <div style={{ marginTop: 72, maxWidth: 420 }}>
            <div
              style={{
                fontSize: 11,
                fontWeight: 600,
                textTransform: 'uppercase',
                letterSpacing: '0.1em',
                color: '#5eead4',
                marginBottom: 14,
              }}
            >
              7-day free trial
            </div>
            <h1
              style={{
                margin: 0,
                fontSize: 'clamp(1.75rem, 2.6vw, 2.35rem)',
                fontWeight: 700,
                letterSpacing: '-0.03em',
                lineHeight: 1.18,
                color: '#f8fafc',
              }}
            >
              Launch your hospitality workspace in minutes.
            </h1>
            <p style={{ marginTop: 16, fontSize: 14.5, lineHeight: 1.65, color: '#94a3b8' }}>
              Manage subscriptions, desktop terminal licenses, properties, and billing from one
              executive control plane.
            </p>

            <div style={{ marginTop: 32, display: 'grid', gap: 14 }}>
              {[
                'Full Hotel PMS, POS, or Standalone Spa Suite',
                'Offline-first desktop terminals with encrypted sync',
                'Instant Paystack & Flutterwave billing integration',
                'Role-based access across every property',
              ].map((item) => (
                <div
                  key={item}
                  style={{ display: 'flex', alignItems: 'center', gap: 10, color: '#cbd5e1', fontSize: 13.5 }}
                >
                  <span
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: '50%',
                      background: 'rgba(94,234,212,0.14)',
                      color: '#5eead4',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <IconCheck />
                  </span>
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div
          style={{
            position: 'relative',
            zIndex: 1,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 12,
            color: '#64748b',
          }}
        >
          <IconShield />
          <span>TLS 1.3 · AES-256 encrypted onboarding</span>
        </div>
      </aside>

      {/* Right Registration Form Pane */}
      <main className="lp-auth-form-pane" style={{ alignItems: 'flex-start', overflowY: 'auto' }}>
        <div className="lp-auth-card" style={{ maxWidth: 520, margin: '16px 0' }}>
          <div style={{ marginBottom: 22 }}>
            <div className="lp-kicker">Start your trial</div>
            <h2
              style={{
                margin: '4px 0 6px',
                fontSize: 22,
                fontWeight: 700,
                letterSpacing: '-0.025em',
                color: 'var(--lp-ink)',
              }}
            >
              Create your portal account
            </h2>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--lp-ink-muted)', lineHeight: 1.55 }}>
              Verify your email after signup, then select a plan to start your 7-day trial.
            </p>
          </div>

          {state === 'done' ? (
            <div className="lp-alert lp-alert-success" style={{ marginBottom: 0 }}>
              <IconCheck />
              <div>
                <strong>Account created.</strong> Check your email to verify your address before
                signing in.
                {isMobileSpa && (
                  <p style={{ margin: '8px 0 0', fontSize: 12.5, opacity: 0.9 }}>
                    After signing in, select the <strong>Mobile Spa</strong> plan (₦25,000/month)
                    to start dispatching therapists with no physical office required.
                  </p>
                )}
              </div>
            </div>
          ) : (
            <form onSubmit={submit} style={{ display: 'grid', gap: 14 }}>
              {/* Product Track Switch */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 4,
                  padding: 4,
                  borderRadius: 9,
                  background: 'var(--lp-surface-hover)',
                  border: '1px solid var(--lp-border)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setProductTrack('HOTEL')}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 6,
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 12.5,
                    fontWeight: 600,
                    background: productTrack === 'HOTEL' ? 'var(--lp-surface)' : 'transparent',
                    color: productTrack === 'HOTEL' ? 'var(--lp-ink)' : 'var(--lp-ink-muted)',
                    boxShadow: productTrack === 'HOTEL' ? 'var(--lp-shadow-xs)' : 'none',
                  }}
                >
                  Hotel PMS (+ Spa)
                </button>
                <button
                  type="button"
                  onClick={() => setProductTrack('SPA')}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 6,
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 12.5,
                    fontWeight: 600,
                    background: productTrack === 'SPA' ? 'var(--lp-surface)' : 'transparent',
                    color: productTrack === 'SPA' ? 'var(--lp-ink)' : 'var(--lp-ink-muted)',
                    boxShadow: productTrack === 'SPA' ? 'var(--lp-shadow-xs)' : 'none',
                  }}
                >
                  Standalone Spa
                </button>
              </div>

              {productTrack === 'SPA' && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: 4,
                    padding: 4,
                    borderRadius: 9,
                    background: 'var(--lp-surface-subtle)',
                    border: '1px solid var(--lp-border)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setSpaOperatingMode('HYBRID')}
                    style={{
                      padding: '8px 8px',
                      borderRadius: 6,
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: 12,
                      fontWeight: 600,
                      background: spaOperatingMode === 'HYBRID' ? 'var(--lp-teal-bg)' : 'transparent',
                      color: spaOperatingMode === 'HYBRID' ? 'var(--lp-teal)' : 'var(--lp-ink-muted)',
                    }}
                  >
                    In-Spa / Hybrid
                    <span style={{ display: 'block', fontSize: 10.5, fontWeight: 400, opacity: 0.85 }}>
                      Has treatment rooms
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSpaOperatingMode('MOBILE_ONLY')}
                    style={{
                      padding: '8px 8px',
                      borderRadius: 6,
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: 12,
                      fontWeight: 600,
                      background:
                        spaOperatingMode === 'MOBILE_ONLY' ? 'var(--lp-teal-bg)' : 'transparent',
                      color:
                        spaOperatingMode === 'MOBILE_ONLY' ? 'var(--lp-teal)' : 'var(--lp-ink-muted)',
                    }}
                  >
                    Mobile-Only Spa
                    <span style={{ display: 'block', fontSize: 10.5, fontWeight: 400, opacity: 0.85 }}>
                      No physical office
                    </span>
                  </button>
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
                <div>
                  <label className="lp-label" htmlFor="reg-first">First name</label>
                  <input id="reg-first" className="lp-input" name="firstName" required placeholder="Jane" autoComplete="given-name" />
                </div>
                <div>
                  <label className="lp-label" htmlFor="reg-middle">
                    Middle name <span style={{ fontWeight: 400, color: 'var(--lp-ink-muted)' }}>(optional)</span>
                  </label>
                  <input id="reg-middle" className="lp-input" name="middleName" placeholder="Marie" autoComplete="additional-name" />
                </div>
              </div>

              <div>
                <label className="lp-label" htmlFor="reg-last">Last name</label>
                <input id="reg-last" className="lp-input" name="lastName" required placeholder="Doe" autoComplete="family-name" />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
                <div>
                  <label className="lp-label" htmlFor="reg-org">Organization name</label>
                  <input id="reg-org" className="lp-input" name="organizationName" required placeholder="Acme Hospitality" autoComplete="organization" />
                </div>
                <div>
                  <label className="lp-label" htmlFor="reg-prop">
                    {isMobileSpa ? 'Mobile spa name' : productTrack === 'SPA' ? 'Spa center name' : 'Property name'}
                  </label>
                  <input
                    id="reg-prop"
                    className="lp-input"
                    name="propertyName"
                    required
                    placeholder={
                      isMobileSpa
                        ? 'Glow Mobile Spa'
                        : productTrack === 'SPA'
                          ? 'Serenity Wellness Spa'
                          : 'Grand Marina Hotel'
                    }
                  />
                </div>
              </div>

              {isMobileSpa && (
                <div>
                  <span className="lp-label">Where do you serve clients?</span>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                      gap: 4,
                      padding: 4,
                      borderRadius: 9,
                      border: '1px solid var(--lp-border)',
                      background: 'var(--lp-surface-subtle)',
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
                          padding: '7px 6px',
                          borderRadius: 6,
                          border: 'none',
                          cursor: 'pointer',
                          fontSize: 11.5,
                          fontWeight: 600,
                          background:
                            mobileCoverageMode === opt.value ? 'var(--lp-teal-bg)' : 'transparent',
                          color:
                            mobileCoverageMode === opt.value ? 'var(--lp-teal)' : 'var(--lp-ink-muted)',
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <p style={{ margin: '5px 0 0', fontSize: 11.5, color: 'var(--lp-ink-muted)' }}>
                    Travel fees default to <strong>All-Inclusive</strong> and can be changed in Settings.
                  </p>
                </div>
              )}

              {!isMobileSpa && (
                <div>
                  <label className="lp-label" htmlFor="reg-address">Street address</label>
                  <input id="reg-address" className="lp-input" name="address" required placeholder="12 Marina Road" autoComplete="street-address" />
                </div>
              )}

              {showCityState && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
                  <div>
                    <label className="lp-label" htmlFor="reg-city">City</label>
                    <input id="reg-city" className="lp-input" name="city" required placeholder="Lagos" autoComplete="address-level2" />
                  </div>
                  <div>
                    <label className="lp-label" htmlFor="reg-state">State</label>
                    <input id="reg-state" className="lp-input" name="state" required placeholder="Lagos" autoComplete="address-level1" />
                  </div>
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
                <div>
                  <label className="lp-label" htmlFor="reg-country">Country</label>
                  <input id="reg-country" className="lp-input" name="country" required defaultValue="Nigeria" autoComplete="country-name" />
                </div>
                <div>
                  <label className="lp-label" htmlFor="reg-phone">
                    {isMobileSpa ? 'Dispatch phone' : productTrack === 'SPA' ? 'Spa phone' : 'Property phone'}
                  </label>
                  <input id="reg-phone" className="lp-input" name="phone" required type="tel" placeholder="0800 000 0000" autoComplete="tel" />
                </div>
              </div>

              <div>
                <label className="lp-label" htmlFor="reg-website">
                  Website <span style={{ fontWeight: 400, color: 'var(--lp-ink-muted)' }}>(optional)</span>
                </label>
                <input id="reg-website" className="lp-input" name="website" type="url" placeholder="https://yourbusiness.com" autoComplete="url" />
              </div>

              <div>
                <label className="lp-label" htmlFor="reg-email">Work email</label>
                <input id="reg-email" className="lp-input" name="email" required type="email" placeholder="jane@yourbusiness.com" autoComplete="email" />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
                <div>
                  <label className="lp-label" htmlFor="reg-pw">Password</label>
                  <input id="reg-pw" className="lp-input" name="password" required minLength={12} type="password" placeholder="Min. 12 characters" autoComplete="new-password" />
                </div>
                <div>
                  <label className="lp-label" htmlFor="reg-pw2">Confirm password</label>
                  <input id="reg-pw2" className="lp-input" name="confirmPassword" required minLength={12} type="password" placeholder="Repeat password" autoComplete="new-password" />
                </div>
              </div>

              <label
                style={{
                  display: 'flex',
                  gap: 9,
                  alignItems: 'flex-start',
                  color: 'var(--lp-ink-muted)',
                  fontSize: 12,
                  lineHeight: 1.5,
                  cursor: 'pointer',
                }}
              >
                <input name="consent" required type="checkbox" style={{ marginTop: 3, accentColor: '#0f172a' }} />
                <span>
                  I agree to the{' '}
                  <Link href="/privacy" style={{ color: 'var(--lp-ink)', fontWeight: 600 }}>
                    privacy policy
                  </Link>{' '}
                  and receiving account verification emails.
                </span>
              </label>

              {state === 'error' && (
                <div className="lp-alert lp-alert-danger" role="alert" style={{ marginBottom: 0 }}>
                  {message}
                </div>
              )}

              <button
                type="submit"
                disabled={state === 'saving'}
                className="lp-btn lp-btn-primary"
                style={{ width: '100%', height: 42, justifyContent: 'center' }}
              >
                {state === 'saving' ? 'Creating account…' : 'Create account'}
              </button>
            </form>
          )}

          <div
            style={{
              marginTop: 22,
              paddingTop: 18,
              borderTop: '1px solid var(--lp-border)',
              fontSize: 13,
              color: 'var(--lp-ink-muted)',
              textAlign: 'center',
            }}
          >
            Already have an account?{' '}
            <Link href="/portal/login" style={{ color: 'var(--lp-ink)', fontWeight: 600 }}>
              Sign in
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
