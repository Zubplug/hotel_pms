'use client';

import Link from 'next/link';
import { FormEvent, use, useEffect, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, Flower2, Hotel, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { useIsSpaDomain } from '@/lib/use-is-spa-domain';

type TokenMeta = {
  valid: boolean;
  supportsPosPin: boolean;
  hasPosPin: boolean;
  isSpa: boolean;
  roleLabel: string | null;
  organizationName: string | null;
};

export default function ResetPasswordPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [meta, setMeta] = useState<TokenMeta | null>(null);
  const [checking, setChecking] = useState(true);
  const [invalidMsg, setInvalidMsg] = useState<string | null>(null);
  const [isSetupMode, setIsSetupMode] = useState(false);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [posPin, setPosPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPin, setShowPin] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pinUpdated, setPinUpdated] = useState(false);
  const [loading, setLoading] = useState(false);

  const isSpaDomain = useIsSpaDomain('Set up your credentials · LodgeCore Spa & Wellness');
  const spaBranding = isSpaDomain || Boolean(meta?.isSpa);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setIsSetupMode(new URLSearchParams(window.location.search).get('setup') === '1');
    }
    let cancelled = false;
    fetch(`/api/auth/reset-password?token=${encodeURIComponent(token)}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok || !data?.valid) {
          setInvalidMsg(data?.error || 'This link is invalid or has expired.');
          setMeta(null);
        } else {
          setMeta(data as TokenMeta);
        }
      })
      .catch(() => {
        if (!cancelled) setMeta(null);
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (password.length < 12) {
      setError('Use an online password with at least 12 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('The online passwords do not match.');
      return;
    }

    const trimmedPin = posPin.trim();
    const trimmedConfirmPin = confirmPin.trim();
    if (meta?.supportsPosPin && (trimmedPin || trimmedConfirmPin)) {
      if (!/^\d{4}$/.test(trimmedPin)) {
        setError('Your offline terminal PIN must be exactly 4 digits.');
        return;
      }
      if (trimmedPin !== trimmedConfirmPin) {
        setError('The 4-digit PINs do not match.');
        return;
      }
    }

    setLoading(true);
    try {
      const response = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          token,
          password,
          ...(meta?.supportsPosPin && trimmedPin ? { posPin: trimmedPin } : {}),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.error || 'Unable to save your credentials.');
        return;
      }
      setPinUpdated(Boolean(data.pinUpdated));
      setDone(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-gradient-to-br from-[#050b12] via-[#0a1422] to-[#050b12] p-4">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0c1624]/95 p-6 shadow-2xl backdrop-blur-xl sm:p-8">
        <div className="mb-6 text-center">
          <div
            className={`mb-4 inline-flex h-14 w-14 items-center justify-center rounded-2xl ${
              spaBranding
                ? 'bg-gradient-to-br from-[#d894a3] to-[#c47a8b] text-[#15080d]'
                : 'bg-gradient-to-br from-blue-500 to-blue-600 text-white'
            }`}
          >
            {spaBranding ? <Flower2 className="h-7 w-7" /> : <Hotel className="h-7 w-7" />}
          </div>
          <h1 className="text-xl font-bold text-white sm:text-2xl">
            {done
              ? 'You are all set!'
              : isSetupMode || (meta?.supportsPosPin && !meta?.hasPosPin)
                ? 'Set your password & PIN'
                : 'Choose a new password'}
          </h1>
          <p className="mt-1.5 text-xs text-slate-400">
            {meta?.organizationName
              ? `${meta.organizationName}${meta.roleLabel ? ` · ${meta.roleLabel}` : ''}`
              : spaBranding
                ? 'LodgeCore Spa & Wellness'
                : 'LodgeCore PMS'}
          </p>
        </div>

        {checking ? (
          <p className="py-8 text-center text-sm text-slate-400">Verifying your secure link…</p>
        ) : invalidMsg ? (
          <div className="space-y-4 text-center">
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
              {invalidMsg}
            </div>
            <p className="text-xs text-slate-400">
              Ask your manager to click <strong className="text-white">Send Invite</strong> or{' '}
              <strong className="text-white">Reset Link</strong> to email you a fresh 48-hour link.
            </p>
            <Link
              href="/login"
              className="inline-flex w-full justify-center rounded-xl border border-white/15 bg-white/[0.04] px-4 py-3 text-sm font-semibold text-white hover:bg-white/[0.09]"
            >
              Back to sign in
            </Link>
          </div>
        ) : done ? (
          <div className="space-y-4 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-300">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <p className="text-sm leading-6 text-slate-300">
              Your private online password{pinUpdated ? ' and 4-digit offline terminal PIN have' : ' has'} been saved securely.
            </p>
            {pinUpdated && (
              <p className="rounded-xl border border-teal-400/25 bg-teal-500/10 p-3 text-xs text-teal-200">
                On Offline Desktop terminals, ask the terminal to tap <strong>Sync</strong> once while online so your new PIN works offline immediately.
              </p>
            )}
            <Link
              href="/login"
              className={`mt-2 flex w-full justify-center rounded-xl px-4 py-3 text-sm font-bold transition ${
                spaBranding
                  ? 'bg-gradient-to-r from-[#d894a3] to-[#c47a8b] text-[#15080d] hover:brightness-105'
                  : 'bg-blue-600 text-white hover:bg-blue-500'
              }`}
            >
              Continue to sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div className="flex items-start gap-2 rounded-xl border border-teal-400/25 bg-teal-500/[0.08] p-3 text-[11px] leading-relaxed text-teal-100">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-300" />
              <span>
                Zero-knowledge setup: your administrator never sees or stores your password
                {meta?.supportsPosPin ? ' or your 4-digit terminal PIN' : ''}.
              </span>
            </div>

            {/* Online Password */}
            <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#08111e] p-4">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                  <Lock className="h-3.5 w-3.5 text-[#d894a3]" />
                  Online Web Password
                </span>
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-white"
                >
                  {showPw ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                  {showPw ? 'Hide' : 'Show'}
                </button>
              </div>
              <div className="space-y-1">
                <label htmlFor="new-password" className="text-[11px] text-slate-400">
                  New password (12+ characters)
                </label>
                <input
                  id="new-password"
                  required
                  minLength={12}
                  type={showPw ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  className="h-10 w-full rounded-xl border border-white/10 bg-[#0c1624] px-3 text-sm text-white focus:border-[#d894a3]/60 focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="confirm-password" className="text-[11px] text-slate-400">
                  Confirm password
                </label>
                <input
                  id="confirm-password"
                  required
                  minLength={12}
                  type={showPw ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  className="h-10 w-full rounded-xl border border-white/10 bg-[#0c1624] px-3 text-sm text-white focus:border-[#d894a3]/60 focus:outline-none"
                />
              </div>
            </div>

            {/* Offline 4-Digit POS PIN */}
            {meta?.supportsPosPin && (
              <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#08111e] p-4">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                    <KeyRound className="h-3.5 w-3.5 text-emerald-300" />
                    Offline Desktop PIN (4 digits)
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowPin((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-white"
                  >
                    {showPin ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                    {showPin ? 'Hide' : 'Show'}
                  </button>
                </div>
                <p className="text-[11px] text-slate-400">
                  {meta.hasPosPin
                    ? 'Leave blank to keep your existing 4-digit terminal PIN, or enter a new one.'
                    : 'Choose your private 4-digit PIN for offline Reception & POS terminal sign-in (leave blank if web-only).'}
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label htmlFor="pos-pin" className="text-[11px] text-slate-400">
                      4-Digit PIN
                    </label>
                    <input
                      id="pos-pin"
                      type={showPin ? 'text' : 'password'}
                      inputMode="numeric"
                      maxLength={4}
                      value={posPin}
                      onChange={(e) => setPosPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="••••"
                      className="h-10 w-full rounded-xl border border-white/10 bg-[#0c1624] px-3 text-center font-mono text-sm tracking-[0.4em] text-white focus:border-emerald-400/60 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="confirm-pin" className="text-[11px] text-slate-400">
                      Confirm PIN
                    </label>
                    <input
                      id="confirm-pin"
                      type={showPin ? 'text' : 'password'}
                      inputMode="numeric"
                      maxLength={4}
                      value={confirmPin}
                      onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="••••"
                      className="h-10 w-full rounded-xl border border-white/10 bg-[#0c1624] px-3 text-center font-mono text-sm tracking-[0.4em] text-white focus:border-emerald-400/60 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className={`w-full rounded-xl py-3 text-sm font-bold transition disabled:opacity-60 ${
                spaBranding
                  ? 'bg-gradient-to-r from-[#d894a3] to-[#c47a8b] text-[#15080d] hover:brightness-105'
                  : 'bg-blue-600 text-white hover:bg-blue-500'
              }`}
            >
              {loading
                ? 'Saving credentials…'
                : meta?.supportsPosPin && posPin.trim()
                  ? 'Save Password & POS PIN'
                  : 'Save Password'}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
