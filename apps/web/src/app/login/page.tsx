'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { signIn } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  BedDouble,
  CalendarDays,
  Delete,
  Eye,
  EyeOff,
  Flower2,
  Hotel,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  MoonStar,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  User,
} from 'lucide-react';
import { useIsSpaDomain } from '@/lib/use-is-spa-domain';

// Compile-time constant — no runtime mismatch
const IS_DESKTOP = process.env.NEXT_PUBLIC_IS_DESKTOP === 'true';
const CURRENT_YEAR = new Date().getFullYear();

interface DesktopStaff {
  Id: string;
  FirstName: string;
  LastName: string;
  Role: string;
}

function getSafeCallbackUrl(raw: string | null, fallback: string): string {
  if (!raw) return fallback;
  if (raw.startsWith('/') && !raw.startsWith('//') && !raw.startsWith('/login')) {
    return raw;
  }
  return fallback;
}

const CAPABILITY_PILLARS = [
  {
    icon: BedDouble,
    title: 'Front Desk & Guest Folios',
    detail: 'Live room rack, instant check-in/out, deposits, and corporate billing.',
    accent: 'text-indigo-300 border-indigo-400/25 bg-indigo-400/10',
  },
  {
    icon: MoonStar,
    title: 'Automated Night Audit',
    detail: 'Balanced revenue snapshots, rate decomposition, and subledger proof.',
    accent: 'text-emerald-300 border-emerald-400/25 bg-emerald-400/10',
  },
  {
    icon: Store,
    title: 'F&B POS & Inventory',
    detail: 'Real-time outlet synchronization, kitchen routing, and shift handovers.',
    accent: 'text-cyan-300 border-cyan-400/25 bg-cyan-400/10',
  },
];

const SPA_CAPABILITY_PILLARS = [
  {
    icon: CalendarDays,
    title: 'Smart Spa Scheduling',
    detail: 'Intelligent slot matching across qualified therapists, rooms, and equipment.',
    accent: 'text-rose-300 border-rose-400/25 bg-rose-400/10',
  },
  {
    icon: ShoppingBag,
    title: 'Unified Spa POS & Packages',
    detail: 'Check out treatments, retail skincare, memberships, and loyalty redemptions.',
    accent: 'text-teal-300 border-teal-400/25 bg-teal-400/10',
  },
  {
    icon: Sparkles,
    title: 'Therapists & Consumables',
    detail: 'Commission rules, treatment consumption tracking, and live command metrics.',
    accent: 'text-amber-300 border-amber-400/25 bg-amber-400/10',
  },
];

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isSpaDomain = useIsSpaDomain('Sign in · LodgeCore Spa & Wellness');

  // Web state
  const [email, setEmail] = useState('');
  const [employerId, setEmployerId] = useState('');
  const [loginMode, setLoginMode] = useState<'account' | 'employee'>('account');
  const [password, setPassword] = useState('');
  const [capsLockOn, setCapsLockOn] = useState(false);

  // Desktop state
  const [activeStaff, setActiveStaff] = useState<DesktopStaff[]>([]);
  const [staffLoading, setStaffLoading] = useState(IS_DESKTOP);
  const [staffQuery, setStaffQuery] = useState('');
  const [selectedStaff, setSelectedStaff] = useState<DesktopStaff | null>(null);
  const [pin, setPin] = useState('');

  // Shared state
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const callbackParam = searchParams.get('callbackUrl');
  const redirectNotice = Boolean(
    callbackParam &&
      !['/', '/hub', '/spa'].includes(callbackParam) &&
      !IS_DESKTOP,
  );

  // Fetch active staff if on desktop
  useEffect(() => {
    if (!IS_DESKTOP) return;
    let cancelled = false;

    const fetchStaff = async () => {
      try {
        const { DesktopDataProvider } = await import('@/lib/desktop/DesktopDataProvider');
        const result = await DesktopDataProvider.auth.getActiveStaff();
        if (!cancelled) {
          if (result && result.success) {
            setActiveStaff((result.data || []) as DesktopStaff[]);
          } else {
            console.warn('Failed to load active staff', result?.error);
          }
        }
      } catch (err) {
        console.error('Error fetching staff:', err);
      } finally {
        if (!cancelled) setStaffLoading(false);
      }
    };

    void fetchStaff();
    return () => {
      cancelled = true;
    };
  }, []);

  const filteredStaff = useMemo(() => {
    const q = staffQuery.trim().toLowerCase();
    if (!q) return activeStaff;
    return activeStaff.filter((s) =>
      `${s.FirstName} ${s.LastName} ${s.Role}`.toLowerCase().includes(q),
    );
  }, [activeStaff, staffQuery]);

  /**
   * Desktop login: authenticates via SQLite LocalStaff DB (OfflinePMSInterop).
   * Verified entirely locally using the Staff PIN.
   */
  async function handleDesktopLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedStaff || pin.length < 4) return;

    setIsLoading(true);
    setError('');

    try {
      const { DesktopDataProvider } = await import('@/lib/desktop/DesktopDataProvider');
      const result = await DesktopDataProvider.auth.login(selectedStaff.Id, pin);

      if (!result || result.error) {
        setError(result?.error || 'Invalid PIN. Please check your digits and try again.');
        setIsLoading(false);
        setPin('');
        return;
      }

      // Session stored in C# SecureStorage — navigate to hub
      router.replace('/hub');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'An unexpected error occurred.');
      setIsLoading(false);
      setPin('');
    }
  }

  /**
   * Web login: uses NextAuth credentials provider.
   */
  async function handleWebLogin(e: React.FormEvent) {
    e.preventDefault();
    setIsLoading(true);
    setError('');

    try {
      const result = await signIn('credentials', {
        ...(loginMode === 'employee'
          ? { employerId: employerId.trim(), loginType: 'employee' }
          : { email: email.trim() }),
        password,
        redirect: false,
      });

      if (result?.error) {
        setError(
          loginMode === 'employee'
            ? 'Invalid Employer ID or password. Verify your credentials and try again.'
            : 'Invalid email or password. Verify your credentials and try again.',
        );
        setIsLoading(false);
        return;
      }

      const defaultDest = loginMode === 'employee'
        ? (isSpaDomain ? '/spa' : '/hr/self-service')
        : (isSpaDomain ? '/hub' : '/hub');
      const destination = getSafeCallbackUrl(callbackParam, defaultDest);
      router.push(destination);
      router.refresh();
    } catch {
      setError('Unable to reach authentication service. Please try again.');
      setIsLoading(false);
    }
  }

  const handleKeyModifiers = (e: React.KeyboardEvent<HTMLInputElement>) => {
    setCapsLockOn(e.getModifierState('CapsLock'));
  };

  const appendPinDigit = (digit: string) => {
    if (isLoading || pin.length >= 8) return;
    setError('');
    setPin((prev) => prev + digit);
  };

  const backspacePin = () => {
    if (isLoading || pin.length === 0) return;
    setPin((prev) => prev.slice(0, -1));
  };

  const renderDesktopUI = () => {
    if (!selectedStaff) {
      return (
        <div className="space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-indigo-300/80">
                Terminal Access
              </p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight text-white">
                Select Operator
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Tap your profile below to authenticate on this workstation.
              </p>
            </div>
            <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 font-mono text-[10px] font-semibold text-slate-300">
              {activeStaff.length} staff
            </span>
          </div>

          {activeStaff.length > 4 && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={staffQuery}
                onChange={(e) => setStaffQuery(e.target.value)}
                placeholder="Filter by operator name or role..."
                aria-label="Filter operators"
                className="w-full rounded-xl border border-white/[0.1] bg-[#04070f] py-2.5 pl-10 pr-4 text-xs text-white outline-none transition placeholder:text-slate-500 focus:border-indigo-400/50 focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          )}

          {staffLoading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-12 text-slate-400">
              <Loader2 className="h-6 w-6 animate-spin text-indigo-400" />
              <span className="text-xs">Loading provisioned operators…</span>
            </div>
          ) : filteredStaff.length === 0 ? (
            <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] px-5 py-10 text-center text-slate-400">
              <User className="mx-auto mb-2.5 h-6 w-6 text-slate-500" />
              <p className="text-sm font-medium text-white">
                {activeStaff.length === 0 ? 'No active staff synced' : 'No matching operators'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {activeStaff.length === 0
                  ? 'Ensure this terminal is provisioned and synced with cloud PMS.'
                  : 'Try another name or role keyword.'}
              </p>
            </div>
          ) : (
            <div className="grid max-h-[50vh] grid-cols-2 gap-2.5 overflow-y-auto pr-1">
              {filteredStaff.map((staff) => {
                const initials = `${staff.FirstName?.[0] || ''}${staff.LastName?.[0] || ''}`.toUpperCase();
                return (
                  <button
                    key={staff.Id}
                    type="button"
                    onClick={() => {
                      setSelectedStaff(staff);
                      setError('');
                      setPin('');
                    }}
                    className="group flex flex-col items-center rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 text-center transition-all hover:-translate-y-0.5 hover:border-indigo-400/35 hover:bg-indigo-500/[0.09] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                  >
                    <div className="mb-2.5 flex h-11 w-11 items-center justify-center rounded-2xl border border-indigo-400/25 bg-indigo-500/15 text-xs font-bold text-indigo-200 transition group-hover:bg-indigo-500 group-hover:text-white">
                      {initials || <User className="h-5 w-5" />}
                    </div>
                    <span className="line-clamp-1 text-sm font-semibold text-white">
                      {staff.FirstName} {staff.LastName}
                    </span>
                    <span className="mt-1 rounded-md border border-white/[0.07] bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
                      {staff.Role.replaceAll('_', ' ')}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    const initials = `${selectedStaff.FirstName?.[0] || ''}${selectedStaff.LastName?.[0] || ''}`.toUpperCase();

    return (
      <div className="space-y-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setSelectedStaff(null);
              setPin('');
              setError('');
            }}
            aria-label="Back to operator selection"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-slate-300 transition hover:bg-white/[0.09] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-indigo-400/30 bg-indigo-500/15 text-xs font-bold text-indigo-200">
              {initials || <User className="h-4 w-4" />}
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-lg font-bold text-white">
                {selectedStaff.FirstName} {selectedStaff.LastName}
              </h2>
              <p className="text-[11px] font-medium uppercase tracking-wider text-indigo-300/80">
                {selectedStaff.Role.replaceAll('_', ' ')}
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleDesktopLogin} className="space-y-4">
          {error && (
            <div
              role="alert"
              aria-live="polite"
              className="flex items-start gap-2.5 rounded-xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="pin" className="font-semibold text-slate-300">
                Enter Operator PIN
              </label>
              <span className="font-mono text-[11px] text-slate-500">{pin.length} digits</span>
            </div>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                id="pin"
                type={showPassword ? 'text' : 'password'}
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                autoFocus
                required
                value={pin}
                onChange={(e) => {
                  setError('');
                  setPin(e.target.value.replace(/\D/g, '').slice(0, 8));
                }}
                placeholder="••••"
                className="w-full rounded-xl border border-white/[0.1] bg-[#04070f] py-3.5 pl-10 pr-11 text-center font-mono text-xl tracking-[0.7em] text-white outline-none transition placeholder:text-slate-600 focus:border-indigo-400/60 focus:ring-2 focus:ring-indigo-500/20"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide PIN' : 'Show PIN'}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-500 transition hover:bg-white/[0.06] hover:text-slate-200"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
              <button
                key={digit}
                type="button"
                onClick={() => appendPinDigit(digit)}
                disabled={isLoading}
                className="h-11 rounded-xl border border-white/[0.08] bg-white/[0.03] font-mono text-sm font-semibold text-white transition hover:border-indigo-400/35 hover:bg-white/[0.08] active:scale-[0.98]"
              >
                {digit}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setPin('')}
              disabled={isLoading || pin.length === 0}
              className="h-11 rounded-xl border border-white/[0.08] bg-white/[0.02] text-xs font-semibold text-slate-400 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-40"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => appendPinDigit('0')}
              disabled={isLoading}
              className="h-11 rounded-xl border border-white/[0.08] bg-white/[0.03] font-mono text-sm font-semibold text-white transition hover:border-indigo-400/35 hover:bg-white/[0.08] active:scale-[0.98]"
            >
              0
            </button>
            <button
              type="button"
              onClick={backspacePin}
              disabled={isLoading || pin.length === 0}
              aria-label="Backspace PIN digit"
              className="flex h-11 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.02] text-slate-300 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-40"
            >
              <Delete className="h-4 w-4" />
            </button>
          </div>

          <button
            type="submit"
            disabled={isLoading || pin.length < 4}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 via-indigo-500 to-blue-500 py-3.5 text-sm font-semibold text-white shadow-[0_12px_32px_-8px_rgba(99,102,241,0.6)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Authenticating…
              </>
            ) : (
              <>
                Sign in to Workstation
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>
      </div>
    );
  };

  const renderWebUI = () => {
    const isEmployee = !isSpaDomain && loginMode === 'employee';

    return (
      <div className="space-y-6">
        <div>
          <div
            className={`inline-flex items-center gap-2 rounded-full border border-white/[0.09] bg-white/[0.04] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] ${
              isSpaDomain ? 'text-rose-300' : 'text-indigo-300'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isEmployee ? 'bg-emerald-400' : isSpaDomain ? 'bg-rose-400' : 'bg-indigo-400'
              }`}
            />
            {isEmployee
              ? 'HR Self-Service Portal'
              : (isSpaDomain ? 'Spa & Wellness Console' : 'Operations Console')}
          </div>
          <h2 className="mt-3 text-2xl font-bold tracking-tight text-white">
            {isEmployee
              ? 'Employee Sign In'
              : (isSpaDomain ? 'Sign in to LodgeCore Spa' : 'Sign in to LodgeCore')}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            {isEmployee
              ? 'Access payslips, schedules, leave requests, and staff self-service.'
              : (isSpaDomain
                  ? 'Enter your spa credentials to manage appointments, therapists, and Spa POS.'
                  : 'Enter your hotel credentials to launch your property command workspace.')}
          </p>
        </div>

        {/* Segmented Auth Mode Switcher (PMS HR Self-Service login uses Employee ID; Standalone Spa signs in via account credentials) */}
        {!isSpaDomain && (
          <div
            role="tablist"
            aria-label="Login type"
            className="grid grid-cols-2 gap-1.5 rounded-2xl border border-white/[0.07] bg-[#050914] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!isEmployee}
              onClick={() => {
                setLoginMode('account');
                setError('');
              }}
              className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition-all ${
                !isEmployee
                  ? 'bg-gradient-to-r from-indigo-600 to-blue-600 text-white shadow-[0_6px_20px_-6px_rgba(99,102,241,0.7)]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Mail className="h-3.5 w-3.5" />
              Account Login
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isEmployee}
              onClick={() => {
                setLoginMode('employee');
                setError('');
              }}
              className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition-all ${
                isEmployee
                  ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-[0_6px_20px_-6px_rgba(16,185,129,0.65)]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <BadgeCheck className="h-3.5 w-3.5" />
              Employee ID
            </button>
          </div>
        )}

        {redirectNotice && (
          <div className="rounded-xl border border-indigo-400/20 bg-indigo-500/[0.08] px-3.5 py-2.5 text-xs text-indigo-200">
            Authentication required — you will return to your requested page after sign-in.
          </div>
        )}

        <form onSubmit={handleWebLogin} className="space-y-4">
          {error && (
            <div
              role="alert"
              aria-live="polite"
              className="flex items-start gap-2.5 rounded-xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-3 text-xs leading-relaxed text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {isEmployee ? (
            <div className="space-y-1.5">
              <label htmlFor="employerId" className="block text-xs font-semibold text-slate-300">
                Employer ID
              </label>
              <div className="relative">
                <BadgeCheck className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="employerId"
                  name="employerId"
                  type="text"
                  autoComplete="username"
                  required
                  value={employerId}
                  onChange={(e) => {
                    setEmployerId(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="EMP-0001"
                  className="w-full rounded-xl border border-white/[0.1] bg-[#04070f] py-3 pl-10 pr-4 font-mono text-sm text-white outline-none transition placeholder:font-sans placeholder:text-slate-500 focus:border-emerald-400/60 focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <label htmlFor="email" className="block text-xs font-semibold text-slate-300">
                Work Email Address
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder={isSpaDomain ? 'manager@serenityspa.com' : 'manager@hotel-property.com'}
                  className="w-full rounded-xl border border-white/[0.1] bg-[#04070f] py-3 pl-10 pr-4 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-indigo-400/60 focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="password" className="block text-xs font-semibold text-slate-300">
                Password
              </label>
              {!isEmployee && (
                <Link
                  href="/forgot-password"
                  className="text-xs font-medium text-indigo-300 transition hover:text-indigo-200 focus-visible:underline focus-visible:outline-none"
                >
                  Forgot password?
                </Link>
              )}
            </div>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError('');
                }}
                onKeyUp={handleKeyModifiers}
                onKeyDown={handleKeyModifiers}
                placeholder="••••••••••••"
                className={`w-full rounded-xl border border-white/[0.1] bg-[#04070f] py-3 pl-10 pr-11 text-sm text-white outline-none transition placeholder:text-slate-600 focus:ring-2 ${
                  isEmployee
                    ? 'focus:border-emerald-400/60 focus:ring-emerald-500/20'
                    : 'focus:border-indigo-400/60 focus:ring-indigo-500/20'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-500 transition hover:bg-white/[0.06] hover:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {capsLockOn && (
              <p className="flex items-center gap-1.5 pt-0.5 text-[11px] font-medium text-amber-300">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                Caps Lock is active
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className={`group flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-sm font-semibold text-white transition-all hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a1122] disabled:cursor-not-allowed disabled:opacity-55 ${
              isEmployee
                ? 'bg-gradient-to-r from-emerald-600 to-teal-500 shadow-[0_12px_32px_-8px_rgba(16,185,129,0.55)] focus-visible:ring-emerald-400'
                : isSpaDomain
                  ? 'bg-gradient-to-r from-rose-600 via-rose-500 to-teal-500 shadow-[0_12px_32px_-8px_rgba(244,63,94,0.55)] focus-visible:ring-rose-400'
                  : 'bg-gradient-to-r from-indigo-600 via-indigo-500 to-blue-500 shadow-[0_12px_32px_-8px_rgba(99,102,241,0.65)] focus-visible:ring-indigo-400'
            }`}
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Verifying credentials…
              </>
            ) : (
              <>
                <span>{isEmployee ? 'Open HR Self-Service' : isSpaDomain ? 'Sign in to Spa Console' : 'Sign in to Console'}</span>
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </>
            )}
          </button>
        </form>
      </div>
    );
  };

  return (
    <div
      className="relative min-h-screen overflow-hidden bg-[#040814] text-slate-100"
      style={{
        backgroundImage:
          'radial-gradient(circle at 12% 18%, rgba(79,70,229,0.22), transparent 40%), radial-gradient(circle at 86% 80%, rgba(16,185,129,0.12), transparent 42%), radial-gradient(circle at 75% 15%, rgba(56,189,248,0.14), transparent 34%)',
      }}
    >
      {/* Subtle architectural hairline grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-[0.14]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(148,163,184,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.12) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
          maskImage: 'radial-gradient(ellipse at center, black 40%, transparent 85%)',
        }}
      />

      <div className="relative z-10 mx-auto grid min-h-screen w-full max-w-[1360px] grid-cols-1 items-center gap-10 px-4 py-8 sm:px-8 lg:grid-cols-[1.1fr_0.9fr] lg:gap-14 lg:px-12">
        {/* Left Editorial Hospitality Column */}
        <section className="hidden flex-col justify-between space-y-10 lg:flex">
          <div className="space-y-6">
            <div className="inline-flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-2 pr-4 backdrop-blur-md">
              <span
                className={`flex h-10 w-10 items-center justify-center rounded-xl border ${
                  isSpaDomain ? 'border-rose-400/30' : 'border-indigo-400/30'
                }`}
                style={{
                  background: isSpaDomain
                    ? 'linear-gradient(135deg, rgba(244,63,94,0.35), rgba(20,184,166,0.22))'
                    : 'linear-gradient(135deg, rgba(99,102,241,0.35), rgba(59,130,246,0.22))',
                  boxShadow: isSpaDomain
                    ? '0 0 24px rgba(244,63,94,0.3)'
                    : '0 0 24px rgba(99,102,241,0.3)',
                }}
              >
                {isSpaDomain ? (
                  <Flower2 className="h-5 w-5 text-rose-200" />
                ) : (
                  <Hotel className="h-5 w-5 text-indigo-200" />
                )}
              </span>
              <div>
                <p className="text-sm font-bold tracking-tight text-white">
                  {isSpaDomain ? 'LodgeCore Spa & Wellness' : 'LodgeCore PMS'}
                </p>
                <p
                  className={`text-[10px] font-bold uppercase tracking-[0.18em] ${
                    isSpaDomain ? 'text-rose-300/80' : 'text-indigo-300/80'
                  }`}
                >
                  {IS_DESKTOP
                    ? 'Offline Workstation'
                    : isSpaDomain
                      ? 'Standalone Spa Platform'
                      : 'Hospitality Cloud Platform'}
                </p>
              </div>
            </div>

            {isSpaDomain ? (
              <>
                <h1 className="max-w-xl text-4xl font-bold leading-[1.1] tracking-tight text-white xl:text-[2.85rem]">
                  Every treatment, therapist, and retail checkout in{' '}
                  <span className="bg-gradient-to-r from-rose-300 via-teal-200 to-amber-200 bg-clip-text text-transparent">
                    one calm workspace.
                  </span>
                </h1>
                <p className="max-w-lg text-sm leading-relaxed text-slate-400">
                  Built for independent spas and wellness centers—unifying appointment
                  calendars, treatment room readiness, packages, loyalty, commissions, and
                  retail POS.
                </p>
              </>
            ) : (
              <>
                <h1 className="max-w-xl text-4xl font-bold leading-[1.1] tracking-tight text-white xl:text-[2.85rem]">
                  Every room, guest folio, and night audit in{' '}
                  <span className="bg-gradient-to-r from-indigo-300 via-sky-200 to-emerald-300 bg-clip-text text-transparent">
                    one command surface.
                  </span>
                </h1>
                <p className="max-w-lg text-sm leading-relaxed text-slate-400">
                  Built for high-velocity hotel operations—unifying reservations, point-of-sale
                  outlets, housekeeping readiness, and audited financial controls across every
                  department.
                </p>
              </>
            )}
          </div>

          {/* Domain Capability Cards */}
          <div className="grid gap-3">
            {(isSpaDomain ? SPA_CAPABILITY_PILLARS : CAPABILITY_PILLARS).map((pillar) => {
              const Icon = pillar.icon;
              return (
                <div
                  key={pillar.title}
                  className="flex items-start gap-4 rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4 backdrop-blur-md transition hover:border-white/[0.14] hover:bg-white/[0.04]"
                >
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${pillar.accent}`}
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold text-white">{pillar.title}</h2>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
                      {pillar.detail}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-4 border-t border-white/[0.07] pt-5 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              Role-scoped access control
            </span>
            <span className="h-1 w-1 rounded-full bg-slate-600" />
            <span>{isSpaDomain ? 'Treatment & retail revenue separation' : 'Property-isolated ledger integrity'}</span>
            <span className="h-1 w-1 rounded-full bg-slate-600" />
            <span>Audit-logged sessions</span>
          </div>
        </section>

        {/* Right Authentication Column */}
        <section className="mx-auto w-full max-w-[460px]">
          {/* Mobile Brand Header */}
          <div className="mb-7 flex flex-col items-center text-center lg:hidden">
            <div
              className={`mb-3 flex h-13 w-13 items-center justify-center rounded-2xl border ${
                isSpaDomain ? 'border-rose-400/30' : 'border-indigo-400/30'
              }`}
              style={{
                background: isSpaDomain
                  ? 'linear-gradient(135deg, rgba(244,63,94,0.35), rgba(20,184,166,0.2))'
                  : 'linear-gradient(135deg, rgba(99,102,241,0.35), rgba(59,130,246,0.2))',
                boxShadow: isSpaDomain
                  ? '0 0 28px rgba(244,63,94,0.3)'
                  : '0 0 28px rgba(99,102,241,0.3)',
              }}
            >
              {isSpaDomain ? (
                <Flower2 className="h-6 w-6 text-rose-200" />
              ) : (
                <Hotel className="h-6 w-6 text-indigo-200" />
              )}
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-white">
              {isSpaDomain ? 'LodgeCore Spa & Wellness' : 'LodgeCore PMS'}
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              {isSpaDomain ? 'Spa Operations & Retail Console' : 'Hospitality Property Management Console'}
            </p>
          </div>

          {/* Auth Card */}
          <div className="relative overflow-hidden rounded-[28px] border border-white/[0.1] bg-[#0a1122]/85 p-7 shadow-[0_32px_100px_rgba(0,0,0,0.65)] backdrop-blur-2xl sm:p-8">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-indigo-400/50 to-transparent"
            />
            {IS_DESKTOP ? renderDesktopUI() : renderWebUI()}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-slate-500">
            <span>© {CURRENT_YEAR} {isSpaDomain ? 'LodgeCore Spa & Wellness' : 'LodgeCore PMS'}</span>
            <span className="inline-flex items-center gap-1.5 text-slate-400">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400/80" />
              Encrypted session
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#040814]">
          <Loader2 className="h-7 w-7 animate-spin text-indigo-400" />
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
