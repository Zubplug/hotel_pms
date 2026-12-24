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
  Delete,
  Eye,
  EyeOff,
  Flower2,
  Hotel,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Monitor,
  Search,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useIsSpaDomain } from '@/lib/use-is-spa-domain';
import { PMS_DEFAULT_HOST, SPA_DEFAULT_HOST } from '@/lib/domain-brand';
import { LodgeCoreMark } from '@/components/auth/LodgeCoreMark';
import styles from './login.module.css';

// Compile-time constant — keeps desktop static export safe from runtime mismatch
const IS_DESKTOP = process.env.NEXT_PUBLIC_IS_DESKTOP === 'true';
const CURRENT_YEAR = new Date().getFullYear();

const STORAGE_REMEMBER_KEY = 'lodgecore.login.remember';
const STORAGE_EMAIL_KEY = 'lodgecore.login.email';
const STORAGE_EMPLOYER_ID_KEY = 'lodgecore.login.employerId';

interface DesktopStaff {
  Id: string;
  FirstName: string;
  LastName: string;
  Role: string;
}

interface FieldErrors {
  identifier?: string;
  password?: string;
}

function getSafeCallbackUrl(raw: string | null, fallback: string): string {
  if (!raw) return fallback;
  if (raw.startsWith('/') && !raw.startsWith('//') && !raw.startsWith('/login')) {
    return raw;
  }
  return fallback;
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

const PMS_ECOSYSTEM = ['Front Desk', 'Night Audit', 'F&B & POS', 'Inventory'] as const;
const SPA_ECOSYSTEM = ['Scheduling', 'Therapists', 'Spa POS', 'Memberships'] as const;

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isSpaDomain = useIsSpaDomain('Sign in · LodgeCore Spa');

  // Web credentials state
  const [email, setEmail] = useState('');
  const [employerId, setEmployerId] = useState('');
  const [loginMode, setLoginMode] = useState<'account' | 'employee'>('account');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  // Desktop offline workstation state
  const [activeStaff, setActiveStaff] = useState<DesktopStaff[]>([]);
  const [staffLoading, setStaffLoading] = useState(IS_DESKTOP);
  const [staffQuery, setStaffQuery] = useState('');
  const [selectedStaff, setSelectedStaff] = useState<DesktopStaff | null>(null);
  const [pin, setPin] = useState('');

  // Shared UI state
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const isEmployee = !isSpaDomain && !IS_DESKTOP && loginMode === 'employee';
  const callbackParam = searchParams.get('callbackUrl');
  const redirectNotice = Boolean(
    callbackParam && !['/', '/hub', '/spa'].includes(callbackParam) && !IS_DESKTOP,
  );

  // Sync document title for PMS web as well (useIsSpaDomain handles Spa)
  useEffect(() => {
    if (!isSpaDomain && typeof document !== 'undefined') {
      document.title = IS_DESKTOP
        ? 'Sign in · LodgeCore Workstation'
        : 'Sign in · LodgeCore PMS';
    }
  }, [isSpaDomain]);

  // Restore remembered username/email safely on client mount (never passwords)
  useEffect(() => {
    if (IS_DESKTOP || typeof window === 'undefined') return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const remembered = window.localStorage.getItem(STORAGE_REMEMBER_KEY) === 'true';
        if (remembered) {
          setRememberMe(true);
          const savedEmail = window.localStorage.getItem(STORAGE_EMAIL_KEY);
          const savedEmpId = window.localStorage.getItem(STORAGE_EMPLOYER_ID_KEY);
          if (savedEmail) setEmail(savedEmail);
          if (savedEmpId) setEmployerId(savedEmpId);
        }
      } catch {
        // Ignore storage access errors in restricted private browsing modes
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch active staff when running inside the offline desktop app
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

  const brand = useMemo(() => {
    if (isSpaDomain) {
      return {
        shortLabel: 'Spa',
        fullName: 'LodgeCore Spa',
        domain: SPA_DEFAULT_HOST,
        heroWebp: '/images/login-spa.webp',
        heroJpg: '/images/login-spa.jpg',
        heroAlt: 'Serene sunlit travertine thermal spa sanctuary with calm mineral pool',
        supportCopy:
          'Orchestrating treatment schedules, therapist rosters, rooms, memberships, and wellness retail from one calm workspace.',
        ecosystem: SPA_ECOSYSTEM,
        emailPlaceholder: 'name@yourspa.com',
        formSubtitle: 'Sign in with your staff account to manage your spa & wellness workspace.',
        ctaLabel: 'Sign in to Spa',
        WorkspaceIcon: Flower2,
      };
    }

    return {
      shortLabel: IS_DESKTOP ? 'Workstation' : 'PMS',
      fullName: 'LodgeCore PMS',
      domain: PMS_DEFAULT_HOST,
      heroWebp: '/images/login-pms.webp',
      heroJpg: '/images/login-pms.jpg',
      heroAlt: 'Modern luxury hotel lobby lounge with warm travertine walls and walnut paneling',
      supportCopy:
        'Unifying reservations, guest folios, night audit, housekeeping, and outlet POS across every property.',
      ecosystem: PMS_ECOSYSTEM,
      emailPlaceholder: 'name@yourproperty.com',
      formSubtitle: IS_DESKTOP
        ? 'Select your operator profile to sign in on this terminal.'
        : 'Sign in with your staff account to access your property workspace.',
      ctaLabel: 'Sign in to PMS',
      WorkspaceIcon: IS_DESKTOP ? Monitor : Hotel,
    };
  }, [isSpaDomain]);

  const WorkspaceIcon = brand.WorkspaceIcon;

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
   * Persists or clears remembered identifier (never stores password).
   */
  function syncRememberedIdentifier(mode: 'account' | 'employee', value: string) {
    try {
      if (rememberMe) {
        window.localStorage.setItem(STORAGE_REMEMBER_KEY, 'true');
        if (mode === 'employee') {
          window.localStorage.setItem(STORAGE_EMPLOYER_ID_KEY, value);
        } else {
          window.localStorage.setItem(STORAGE_EMAIL_KEY, value);
        }
      } else {
        window.localStorage.removeItem(STORAGE_REMEMBER_KEY);
        window.localStorage.removeItem(STORAGE_EMAIL_KEY);
        window.localStorage.removeItem(STORAGE_EMPLOYER_ID_KEY);
      }
    } catch {
      // Ignore storage access errors
    }
  }

  /**
   * Web login: uses NextAuth credentials provider.
   */
  async function handleWebLogin(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    const nextErrors: FieldErrors = {};
    const trimmedEmail = email.trim();
    const trimmedEmployerId = employerId.trim();

    if (loginMode === 'employee' && !isSpaDomain) {
      if (!trimmedEmployerId) {
        nextErrors.identifier = 'Enter your Employer ID.';
      }
    } else {
      if (!trimmedEmail) {
        nextErrors.identifier = 'Enter your work email address.';
      } else if (!isValidEmail(trimmedEmail)) {
        nextErrors.identifier = 'Enter a valid email address.';
      }
    }

    if (!password) {
      nextErrors.password = 'Enter your password.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setIsLoading(true);

    try {
      const result = await signIn('credentials', {
        ...(loginMode === 'employee' && !isSpaDomain
          ? { employerId: trimmedEmployerId, loginType: 'employee' }
          : { email: trimmedEmail }),
        password,
        redirect: false,
      });

      if (result?.error) {
        setError(
          loginMode === 'employee' && !isSpaDomain
            ? 'Invalid Employer ID or password. Verify your credentials and try again.'
            : 'Invalid email or password. Verify your credentials and try again.',
        );
        setIsLoading(false);
        return;
      }

      syncRememberedIdentifier(
        loginMode === 'employee' && !isSpaDomain ? 'employee' : 'account',
        loginMode === 'employee' && !isSpaDomain ? trimmedEmployerId : trimmedEmail,
      );

      const defaultDest =
        loginMode === 'employee' && !isSpaDomain
          ? isSpaDomain
            ? '/spa'
            : '/hr/self-service'
          : '/hub';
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
              <h1 className="text-[1.65rem] font-semibold tracking-[-0.025em] text-[#121722]">
                Select operator
              </h1>
              <p className="mt-1.5 text-sm leading-relaxed text-[#5c6472]">
                Choose your profile to authenticate on this workstation.
              </p>
            </div>
            <span className="mt-1 shrink-0 rounded-full border border-[#e5e2dc] bg-[#f6f5f1] px-2.5 py-1 text-xs font-medium text-[#4e5664] tabular-nums">
              {activeStaff.length} staff
            </span>
          </div>

          {activeStaff.length > 4 && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8a919e]" />
              <input
                id="operator-search"
                type="search"
                value={staffQuery}
                onChange={(e) => setStaffQuery(e.target.value)}
                placeholder="Search name or role…"
                aria-label="Filter operators"
                className={`${styles.input} h-11 w-full rounded-[10px] pl-10 pr-4 text-sm`}
              />
            </div>
          )}

          {staffLoading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-12 text-[#5c6472]">
              <Loader2 className="h-5 w-5 animate-spin text-[var(--lc-brand)]" />
              <span className="text-sm">Loading provisioned operators…</span>
            </div>
          ) : filteredStaff.length === 0 ? (
            <div className="rounded-[12px] border border-dashed border-[#d9d5cc] bg-[#faf9f6] px-5 py-10 text-center">
              <User className="mx-auto mb-2.5 h-6 w-6 text-[#8a919e]" />
              <p className="text-sm font-semibold text-[#121722]">
                {activeStaff.length === 0 ? 'No active staff synced' : 'No matching operators'}
              </p>
              <p className="mt-1 text-xs text-[#697180]">
                {activeStaff.length === 0
                  ? 'Ensure this terminal is provisioned and synced with cloud PMS.'
                  : 'Try another name or role keyword.'}
              </p>
            </div>
          ) : (
            <div className="grid max-h-[46vh] grid-cols-2 gap-2.5 overflow-y-auto pr-1">
              {filteredStaff.map((staff) => {
                const initials =
                  `${staff.FirstName?.[0] || ''}${staff.LastName?.[0] || ''}`.toUpperCase();
                return (
                  <button
                    key={staff.Id}
                    type="button"
                    onClick={() => {
                      setSelectedStaff(staff);
                      setError('');
                      setPin('');
                    }}
                    className="group flex flex-col items-center rounded-[12px] border border-[#e5e2dc] bg-[#fcfcfa] p-4 text-center transition-all hover:border-[#1c2e54]/40 hover:bg-white hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lc-brand)]"
                  >
                    <div className="mb-2.5 flex h-11 w-11 items-center justify-center rounded-full bg-[#eef1f7] text-xs font-semibold text-[#1c2e54] transition group-hover:bg-[#1c2e54] group-hover:text-white">
                      {initials || <User className="h-4 w-4" />}
                    </div>
                    <span className="line-clamp-1 text-sm font-semibold text-[#121722]">
                      {staff.FirstName} {staff.LastName}
                    </span>
                    <span className="mt-0.5 text-[11px] font-medium uppercase tracking-[0.08em] text-[#6e7684]">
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

    const initials =
      `${selectedStaff.FirstName?.[0] || ''}${selectedStaff.LastName?.[0] || ''}`.toUpperCase();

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
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-[#e5e2dc] bg-white text-[#4e5664] transition hover:border-[#cfc9be] hover:text-[#121722] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lc-brand)]"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#1c2e54] text-xs font-semibold text-white">
              {initials || <User className="h-4 w-4" />}
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-semibold tracking-[-0.02em] text-[#121722]">
                {selectedStaff.FirstName} {selectedStaff.LastName}
              </h1>
              <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-[#6e7684]">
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
              className={`${styles.alertReveal} flex items-start gap-2.5 rounded-[10px] border border-[#f0c7c3] bg-[#fef3f2] px-3.5 py-2.5 text-[13px] text-[#912018]`}
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#d92d20]" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="pin" className="font-medium text-[#2c3340]">
                Operator PIN
              </label>
              <span className="font-mono text-[11px] text-[#767e8c] tabular-nums">
                {pin.length} / 8 digits
              </span>
            </div>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8a919e]" />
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
                className={`${styles.input} h-[46px] w-full rounded-[10px] pl-10 pr-11 text-center font-mono text-xl tracking-[0.55em]`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide PIN' : 'Show PIN'}
                aria-pressed={showPassword}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-[8px] p-1.5 text-[#767e8c] transition hover:bg-[#f1efe9] hover:text-[#121722]"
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
                className="h-12 rounded-[10px] border border-[#e5e2dc] bg-[#fcfcfa] font-mono text-[15px] font-semibold text-[#121722] transition hover:border-[#cfc9be] hover:bg-white active:scale-[0.98] disabled:opacity-50"
              >
                {digit}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setPin('')}
              disabled={isLoading || pin.length === 0}
              className="h-12 rounded-[10px] border border-[#e5e2dc] bg-[#f6f5f1] text-xs font-medium text-[#5c6472] transition hover:bg-[#eceae4] hover:text-[#121722] disabled:opacity-40"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => appendPinDigit('0')}
              disabled={isLoading}
              className="h-12 rounded-[10px] border border-[#e5e2dc] bg-[#fcfcfa] font-mono text-[15px] font-semibold text-[#121722] transition hover:border-[#cfc9be] hover:bg-white active:scale-[0.98] disabled:opacity-50"
            >
              0
            </button>
            <button
              type="button"
              onClick={backspacePin}
              disabled={isLoading || pin.length === 0}
              aria-label="Backspace PIN digit"
              className="flex h-12 items-center justify-center rounded-[10px] border border-[#e5e2dc] bg-[#f6f5f1] text-[#4e5664] transition hover:bg-[#eceae4] hover:text-[#121722] disabled:opacity-40"
            >
              <Delete className="h-4 w-4" />
            </button>
          </div>

          <button
            type="submit"
            disabled={isLoading || pin.length < 4}
            className={`${styles.submitBtn} group flex h-[48px] w-full items-center justify-center gap-2 rounded-[10px] text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Signing in…</span>
              </>
            ) : (
              <>
                <span>Sign in to Workstation</span>
                <ArrowRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5" />
              </>
            )}
          </button>
        </form>
      </div>
    );
  };

  const renderWebUI = () => (
    <div className="space-y-6">
      {/* Heading & instruction */}
      <div>
        <h1 className="text-[1.75rem] font-semibold leading-[1.18] tracking-[-0.03em] text-[#121722] sm:text-[1.875rem]">
          {isEmployee ? 'Employee sign in' : 'Welcome back'}
        </h1>
        <p className="mt-2 text-[14px] leading-relaxed text-[#5c6472]">
          {isEmployee
            ? 'Enter your Employer ID and password to open HR self-service.'
            : brand.formSubtitle}
        </p>
      </div>

      {/* Mode switcher (PMS web only — Spa signs in via account credentials) */}
      {!isSpaDomain && (
          <div
            role="tablist"
            aria-label="Sign-in method"
            className="grid grid-cols-2 gap-1 rounded-[11px] border border-[#e5e2dc] bg-[#f3f1ec] p-1"
          >
            <button
              type="button"
              role="tab"
              id="tab-account"
              aria-selected={!isEmployee}
              onClick={() => {
                setLoginMode('account');
                setError('');
                setFieldErrors({});
              }}
              className={`flex h-9 items-center justify-center gap-1.5 rounded-[8px] text-[13px] font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lc-brand)] ${
                !isEmployee
                  ? 'bg-white text-[#121722] shadow-[0_1px_2px_rgba(18,23,34,0.08)]'
                  : 'text-[#5c6472] hover:text-[#121722]'
              }`}
            >
              <Mail className="h-3.5 w-3.5" />
              Account
            </button>
            <button
              type="button"
              role="tab"
              id="tab-employee"
              aria-selected={isEmployee}
              onClick={() => {
                setLoginMode('employee');
                setError('');
                setFieldErrors({});
              }}
              className={`flex h-9 items-center justify-center gap-1.5 rounded-[8px] text-[13px] font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lc-brand)] ${
                isEmployee
                  ? 'bg-white text-[#121722] shadow-[0_1px_2px_rgba(18,23,34,0.08)]'
                  : 'text-[#5c6472] hover:text-[#121722]'
              }`}
            >
              <BadgeCheck className="h-3.5 w-3.5" />
              Employee ID
            </button>
          </div>
      )}

      {redirectNotice && (
        <div className="rounded-[10px] border border-[#d6dce8] bg-[#f4f6fa] px-3.5 py-2.5 text-[13px] leading-snug text-[#273654]">
          Sign in required — you’ll return to your requested page once verified.
        </div>
      )}

      <form onSubmit={handleWebLogin} noValidate className="space-y-4">
        {error && (
          <div
            role="alert"
            aria-live="polite"
            className={`${styles.alertReveal} flex items-start gap-2.5 rounded-[10px] border border-[#f0c7c3] bg-[#fef3f2] px-3.5 py-3 text-[13px] leading-snug text-[#912018]`}
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#d92d20]" />
            <span>{error}</span>
          </div>
        )}

        {/* Identifier field (Work Email or Employer ID) */}
        {isEmployee ? (
          <div className="space-y-1.5">
            <label
              htmlFor="employerId"
              className="block text-[13px] font-medium text-[#2c3340]"
            >
              Employer ID
            </label>
            <div className="relative">
              <BadgeCheck className="pointer-events-none absolute left-3.5 top-1/2 h-[17px] w-[17px] -translate-y-1/2 text-[#8a919e]" />
              <input
                id="employerId"
                name="employerId"
                type="text"
                autoComplete="username"
                aria-invalid={Boolean(fieldErrors.identifier)}
                aria-describedby={fieldErrors.identifier ? 'identifier-error' : undefined}
                value={employerId}
                onChange={(e) => {
                  setEmployerId(e.target.value);
                  if (fieldErrors.identifier) {
                    setFieldErrors((prev) => ({ ...prev, identifier: undefined }));
                  }
                  if (error) setError('');
                }}
                placeholder="EMP-0001"
                className={`${styles.input} h-[46px] w-full rounded-[10px] pl-10 pr-4 font-mono text-base placeholder:font-sans sm:text-sm`}
              />
            </div>
            {fieldErrors.identifier && (
              <p id="identifier-error" className="text-xs font-medium text-[#b42318]">
                {fieldErrors.identifier}
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-1.5">
            <label
              htmlFor="email"
              className="block text-[13px] font-medium text-[#2c3340]"
            >
              Work email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-[17px] w-[17px] -translate-y-1/2 text-[#8a919e]" />
              <input
                id="email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={Boolean(fieldErrors.identifier)}
                aria-describedby={fieldErrors.identifier ? 'identifier-error' : undefined}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (fieldErrors.identifier) {
                    setFieldErrors((prev) => ({ ...prev, identifier: undefined }));
                  }
                  if (error) setError('');
                }}
                placeholder={brand.emailPlaceholder}
                className={`${styles.input} h-[46px] w-full rounded-[10px] pl-10 pr-4 text-base sm:text-sm`}
              />
            </div>
            {fieldErrors.identifier && (
              <p id="identifier-error" className="text-xs font-medium text-[#b42318]">
                {fieldErrors.identifier}
              </p>
            )}
          </div>
        )}

        {/* Password field */}
        <div className="space-y-1.5">
          <label
            htmlFor="password"
            className="block text-[13px] font-medium text-[#2c3340]"
          >
            Password
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-[17px] w-[17px] -translate-y-1/2 text-[#8a919e]" />
            <input
              id="password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={fieldErrors.password ? 'password-error' : undefined}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (fieldErrors.password) {
                  setFieldErrors((prev) => ({ ...prev, password: undefined }));
                }
                if (error) setError('');
              }}
              onKeyUp={handleKeyModifiers}
              onKeyDown={handleKeyModifiers}
              placeholder="Enter your password"
              className={`${styles.input} h-[46px] w-full rounded-[10px] pl-10 pr-12 text-base sm:text-sm`}
            />
            <button
              type="button"
              id="toggle-password"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-[8px] text-[#767e8c] transition hover:bg-[#f1efe9] hover:text-[#121722] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lc-brand)]"
            >
              {showPassword ? (
                <EyeOff className="h-[17px] w-[17px]" />
              ) : (
                <Eye className="h-[17px] w-[17px]" />
              )}
            </button>
          </div>
          {fieldErrors.password && (
            <p id="password-error" className="text-xs font-medium text-[#b42318]">
              {fieldErrors.password}
            </p>
          )}
          {capsLockOn && (
            <p className="flex items-center gap-1.5 pt-0.5 text-xs font-medium text-[#9a5b13]">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              Caps Lock is on
            </p>
          )}
        </div>

        {/* Remember me & Forgot password */}
        <div className="flex items-center justify-between gap-3 pt-0.5">
          <label
            htmlFor="remember-me"
            className="inline-flex cursor-pointer select-none items-center gap-2 text-[13px] text-[#4e5664]"
          >
            <input
              id="remember-me"
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              className={styles.checkbox}
            />
            <span>Remember me</span>
          </label>

          {!isEmployee && (
            <Link
              href="/forgot-password"
              className={`${styles.brandLink} text-[13px] font-medium focus-visible:outline-none focus-visible:underline`}
            >
              Forgot password?
            </Link>
          )}
        </div>

        {/* Primary submit button */}
        <div className="pt-2">
          <button
            type="submit"
            id="login-submit"
            disabled={isLoading}
            className={`${styles.submitBtn} group flex h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] text-[14px] font-semibold tracking-[-0.01em] disabled:cursor-not-allowed disabled:opacity-65`}
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Signing in…</span>
              </>
            ) : (
              <>
                <span>{isEmployee ? 'Sign in to HR Self-Service' : brand.ctaLabel}</span>
                <ArrowRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5" />
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );

  const ActiveBadgeIcon = isEmployee ? BadgeCheck : WorkspaceIcon;

  return (
    <div
      className={`${styles.shell} ${isSpaDomain ? styles.spaTheme : ''} ${isEmployee ? styles.employeeMode : ''} flex flex-col lg:grid lg:grid-cols-[1.16fr_0.84fr] xl:grid-cols-[1.22fr_0.78fr]`}
    >
      {/* =================================================================
          DESKTOP LEFT SECTION — Architectural Branding & Hospitality Visual
         ================================================================= */}
      <aside className="relative hidden min-h-[100dvh] flex-col justify-between overflow-hidden bg-[#101622] lg:flex">
        <picture className="pointer-events-none absolute inset-0 h-full w-full">
          <source srcSet={brand.heroWebp} type="image/webp" />
          <img
            src={brand.heroJpg}
            alt={brand.heroAlt}
            fetchPriority="high"
            className={`${styles.heroImage} h-full w-full object-cover object-center`}
          />
        </picture>

        <div aria-hidden="true" className={`${styles.heroScrim} pointer-events-none absolute inset-0`} />

        {/* Top Brand Lockup */}
        <header className="relative z-10 flex items-center justify-between px-10 pt-10 xl:px-14 xl:pt-12">
          <div className="flex items-center gap-3.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-white/25 bg-white/12 text-white backdrop-blur-md">
              <LodgeCoreMark className="h-[22px] w-[22px]" />
            </span>
            <div className="flex items-baseline gap-3">
              <span className="text-[1.2rem] font-semibold tracking-[-0.025em] text-white">
                LodgeCore
              </span>
              <span className="h-3.5 w-px bg-white/30" aria-hidden="true" />
              <span className="text-[11px] font-medium uppercase tracking-[0.2em] text-white/85">
                {brand.shortLabel}
              </span>
            </div>
          </div>
        </header>

        {/* Bottom Editorial Welcome Statement */}
        <div className="relative z-10 px-10 pb-10 xl:px-14 xl:pb-12">
          <div className="max-w-xl">
            <div
              className="mb-6 h-[2px] w-10 rounded-full"
              style={{ backgroundColor: 'var(--lc-accent)' }}
              aria-hidden="true"
            />
            <p className="text-[clamp(2.2rem,3vw,3.1rem)] font-semibold leading-[1.06] tracking-[-0.032em] text-white">
              Welcome to LodgeCore
            </p>
            <p className="mt-4 text-[1.0625rem] font-normal leading-[1.45] tracking-[-0.01em] text-white/95">
              One intelligent workspace for hospitality operations.
            </p>
            <p className="mt-2.5 max-w-md text-[14px] leading-relaxed text-white/78">
              {brand.supportCopy}
            </p>
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-white/20 pt-5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] font-medium tracking-[0.02em] text-white/85">
              {brand.ecosystem.map((item, idx) => (
                <React.Fragment key={item}>
                  {idx > 0 && (
                    <span className="text-white/35" aria-hidden="true">
                      ·
                    </span>
                  )}
                  <span>{item}</span>
                </React.Fragment>
              ))}
            </div>
            {!IS_DESKTOP && (
              <span className="font-mono text-[11px] tracking-[0.02em] text-white/65">
                {brand.domain}
              </span>
            )}
          </div>
        </div>
      </aside>

      {/* =================================================================
          MOBILE & TABLET COMPACT HEADER (< 1024px)
         ================================================================= */}
      <header className="relative flex h-[134px] shrink-0 items-center overflow-hidden bg-[#101622] px-5 pb-6 pt-[max(1.25rem,env(safe-area-inset-top))] sm:h-[188px] sm:justify-center sm:px-8 sm:pb-14 lg:hidden">
        <picture className="pointer-events-none absolute inset-0 h-full w-full">
          <source srcSet={brand.heroWebp} type="image/webp" />
          <img
            src={brand.heroJpg}
            alt=""
            aria-hidden="true"
            className="h-full w-full object-cover object-center"
          />
        </picture>
        <div aria-hidden="true" className={`${styles.mobileScrim} pointer-events-none absolute inset-0`} />

        <div className="relative z-10 flex w-full max-w-[440px] items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-white/25 bg-white/14 text-white backdrop-blur-md">
            <LodgeCoreMark className="h-5 w-5" />
          </span>
          <div className="flex min-w-0 items-baseline gap-2.5">
            <p className="text-[1.125rem] font-semibold leading-tight tracking-[-0.025em] text-white">
              LodgeCore
            </p>
            <span className="h-3 w-px bg-white/35" aria-hidden="true" />
            <p className="truncate text-[11px] font-medium uppercase tracking-[0.18em] text-white/85">
              {brand.shortLabel}
            </p>
          </div>
        </div>
      </header>

      {/* =================================================================
          RIGHT SECTION — Clean Authentication Surface
         ================================================================= */}
      <main className="relative z-10 -mt-5 flex flex-1 flex-col rounded-t-[24px] bg-white px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6 shadow-[0_-12px_32px_rgba(10,15,24,0.12)] sm:mx-auto sm:-mt-11 sm:mb-10 sm:w-[calc(100%-3rem)] sm:max-w-[468px] sm:flex-none sm:rounded-[18px] sm:border sm:border-[#e5e2dc] sm:px-9 sm:py-9 sm:shadow-[0_20px_50px_-24px_rgba(18,23,34,0.16)] lg:m-0 lg:min-h-[100dvh] lg:w-full lg:max-w-none lg:justify-between lg:rounded-none lg:border-0 lg:border-l lg:border-[#e5e2dc] lg:px-12 lg:py-10 lg:shadow-none xl:px-16">
        {/* Top subtle workspace identity bar (desktop) */}
        <div className="hidden items-center justify-between lg:flex">
          <span
            className={`${styles.brandBadge} inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold tracking-[-0.005em]`}
          >
            <ActiveBadgeIcon className="h-3.5 w-3.5" />
            <span>{isEmployee ? 'HR Self-Service' : brand.fullName}</span>
          </span>
          {!IS_DESKTOP && (
            <span className="font-mono text-[11px] text-[#8a919e]">{brand.domain}</span>
          )}
        </div>

        {/* Form wrapper */}
        <div
          className={`${styles.panelReveal} mx-auto w-full max-w-[392px] lg:my-auto lg:py-10`}
        >
          {/* Compact workspace identity bar inside sheet on mobile/tablet */}
          <div className="mb-5 flex items-center justify-between gap-2 lg:hidden">
            <span
              className={`${styles.brandBadge} inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold`}
            >
              <ActiveBadgeIcon className="h-3 w-3" />
              <span>{isEmployee ? 'HR Self-Service' : brand.fullName}</span>
            </span>
            {!IS_DESKTOP && (
              <span className="font-mono text-[11px] text-[#8a919e]">{brand.domain}</span>
            )}
          </div>

          {IS_DESKTOP ? renderDesktopUI() : renderWebUI()}
        </div>

        {/* Subtle trust & copyright footer */}
        <footer className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[#f0eee9] pt-5 text-[12px] text-[#767e8c] sm:mt-8 lg:mt-0 lg:border-0 lg:pt-0">
          <span>© {CURRENT_YEAR} LodgeCore</span>
          <span className="inline-flex items-center gap-1.5 text-[#5c6472]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#17705c]" />
            <span>Encrypted staff access</span>
          </span>
        </footer>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[100dvh] items-center justify-center bg-[#f6f5f1]">
          <Loader2 className="h-6 w-6 animate-spin text-[#1c2e54]" />
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
