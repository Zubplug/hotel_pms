'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  Banknote,
  Building2,
  CalendarDays,
  Check,
  FileText,
  Flower2,
  Landmark,
  Layers,
  Loader2,
  LogOut,
  Moon,
  Package,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
  UtensilsCrossed,
  WifiOff,
  Wrench,
  BarChart3,
  type LucideIcon,
} from 'lucide-react';
import { HubHeader } from '@/components/hub/HubHeader';
import { useLogout } from '@/hooks/useLogout';
import {
  getFirstName,
  getWorkspacePreferenceKey,
  sortHubWorkspaces,
  type HubAccentTone,
  type HubIconKey,
  type HubWorkspaceItem,
} from '@/lib/hub/hub-workspaces';

const ICON_MAP: Record<HubIconKey, LucideIcon> = {
  building: Building2,
  utensils: UtensilsCrossed,
  sparkles: Sparkles,
  banknote: Banknote,
  landmark: Landmark,
  package: Package,
  wrench: Wrench,
  chart: BarChart3,
  'file-text': FileText,
  users: Users,
  moon: Moon,
  flower: Flower2,
  refresh: RefreshCw,
  shield: ShieldCheck,
  layers: Layers,
};

const ICON_TONE_CLASSES: Record<HubAccentTone, string> = {
  slate: 'bg-slate-100 text-slate-700 border-slate-200/80',
  indigo: 'bg-indigo-50 text-indigo-700 border-indigo-100',
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-100',
  teal: 'bg-teal-50 text-teal-700 border-teal-100',
  amber: 'bg-amber-50 text-amber-700 border-amber-100',
  rose: 'bg-rose-50 text-rose-700 border-rose-100',
  sky: 'bg-sky-50 text-sky-700 border-sky-100',
  violet: 'bg-violet-50 text-violet-700 border-violet-100',
};

export interface HubWorkspaceClientProps {
  userId: string;
  userName: string;
  userEmail?: string | null;
  roleLabel: string;
  staffId?: string | null;
  propertyId?: string | null;
  propertyName?: string | null;
  businessDate: string;
  profileHref?: string | null;
  settingsHref?: string | null;
  settingsLabel?: string;
  workspaces: HubWorkspaceItem[];
}

export function HubWorkspaceClient({
  userId,
  userName,
  userEmail,
  roleLabel,
  staffId,
  propertyId,
  propertyName,
  businessDate,
  profileHref,
  settingsHref,
  settingsLabel,
  workspaces,
}: HubWorkspaceClientProps) {
  const router = useRouter();
  const logout = useLogout();
  const [isOnline, setIsOnline] = useState(true);
  const [lastUsedHref, setLastUsedHref] = useState<string | null>(null);
  const [rememberPreference, setRememberPreference] = useState(true);
  const [openingWorkspace, setOpeningWorkspace] = useState<HubWorkspaceItem | null>(null);
  const [navError, setNavError] = useState<{ workspace: HubWorkspaceItem; message: string } | null>(null);
  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefKey = useMemo(
    () => getWorkspacePreferenceKey(userId, propertyId),
    [userId, propertyId],
  );

  // Track browser connectivity for clean online/offline awareness.
  useEffect(() => {
    setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Load saved workspace preference (display/ordering only; never alters roles or permissions).
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(prefKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { lastUsedHref?: string; remember?: boolean };
      if (typeof parsed.remember === 'boolean') {
        setRememberPreference(parsed.remember);
      }
      if (
        parsed.remember !== false &&
        typeof parsed.lastUsedHref === 'string' &&
        workspaces.some((item) => item.href === parsed.lastUsedHref)
      ) {
        setLastUsedHref(parsed.lastUsedHref);
      }
    } catch {
      // Ignore storage access errors
    }
  }, [prefKey, workspaces]);

  useEffect(() => {
    return () => {
      if (navTimerRef.current) clearTimeout(navTimerRef.current);
    };
  }, []);

  const orderedWorkspaces = useMemo(
    () => (rememberPreference ? sortHubWorkspaces(workspaces, lastUsedHref) : workspaces),
    [workspaces, lastUsedHref, rememberPreference],
  );

  const firstName = useMemo(
    () => getFirstName(userName, userEmail),
    [userName, userEmail],
  );

  const lastUsedWorkspace = useMemo(
    () =>
      rememberPreference && lastUsedHref
        ? workspaces.find((item) => item.href === lastUsedHref && !item.isDefault) ?? null
        : null,
    [workspaces, lastUsedHref, rememberPreference],
  );

  const toggleRememberPreference = () => {
    const nextValue = !rememberPreference;
    setRememberPreference(nextValue);
    try {
      if (nextValue) {
        window.localStorage.setItem(
          prefKey,
          JSON.stringify({ lastUsedHref, remember: true }),
        );
      } else {
        setLastUsedHref(null);
        window.localStorage.setItem(
          prefKey,
          JSON.stringify({ lastUsedHref: null, remember: false }),
        );
      }
    } catch {
      // Ignore storage errors
    }
  };

  const handleOpenWorkspace = (workspace: HubWorkspaceItem) => {
    if (openingWorkspace) return;

    // Verify client-side membership against the server-resolved authorized list.
    const isAuthorized = workspaces.some((item) => item.href === workspace.href);
    if (!isAuthorized) {
      setNavError({
        workspace,
        message: 'You do not have permission to open this workspace.',
      });
      return;
    }

    if (!isOnline) {
      setNavError({
        workspace,
        message: 'You appear to be offline. Reconnect to the internet to open this workspace.',
      });
      return;
    }

    setNavError(null);
    setOpeningWorkspace(workspace);

    if (rememberPreference) {
      setLastUsedHref(workspace.href);
      try {
        window.localStorage.setItem(
          prefKey,
          JSON.stringify({ lastUsedHref: workspace.href, remember: true }),
        );
      } catch {
        // Ignore storage errors
      }
    }

    try {
      router.push(workspace.href);
      if (navTimerRef.current) clearTimeout(navTimerRef.current);
      // Recover gracefully if navigation stalls or fails silently.
      navTimerRef.current = setTimeout(() => {
        setOpeningWorkspace(null);
        setNavError({
          workspace,
          message: `Taking longer than expected to open ${workspace.label}. Check your connection and try again.`,
        });
      }, 12000);
    } catch {
      setOpeningWorkspace(null);
      setNavError({
        workspace,
        message: `Could not navigate to ${workspace.label}. Please try again.`,
      });
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#f6f7f9] text-slate-900">
      <HubHeader
        userName={userName}
        userEmail={userEmail}
        roleLabel={roleLabel}
        staffId={staffId}
        propertyName={propertyName}
        profileHref={profileHref}
        settingsHref={settingsHref}
        settingsLabel={settingsLabel}
        workspaceCount={workspaces.length}
        isOnline={isOnline}
      />

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        {/* Offline status notice */}
        {!isOnline && (
          <div
            role="alert"
            className="mb-6 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-sm text-amber-900"
          >
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
            <div>
              <p className="font-medium">No internet connection</p>
              <p className="mt-0.5 text-xs text-amber-800/90">
                Reconnect to open online LodgeCore workspaces. Your session remains safe.
              </p>
            </div>
          </div>
        )}

        {/* Navigation error recovery banner */}
        {navError && (
          <div
            role="alert"
            className="mb-6 flex flex-col gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3.5 text-sm text-rose-900 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
              <div>
                <p className="font-medium">Unable to open {navError.workspace.label}</p>
                <p className="mt-0.5 text-xs text-rose-800/90">{navError.message}</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2 pl-7 sm:pl-0">
              <button
                type="button"
                onClick={() => handleOpenWorkspace(navError.workspace)}
                className="min-h-[36px] rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-rose-700"
              >
                Try Again
              </button>
              <button
                type="button"
                onClick={() => setNavError(null)}
                className="min-h-[36px] rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-100/60"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Welcome section */}
        <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              Welcome back, {firstName}
            </h1>
            <p className="mt-1.5 text-sm text-slate-600 sm:text-[15px]">
              {workspaces.length > 1
                ? 'You have access to multiple workspaces. Select one to continue.'
                : 'Choose the workspace you want to continue with.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span>{businessDate}</span>
            </span>
            <span className="hidden h-3.5 w-px bg-slate-200 sm:block" aria-hidden="true" />
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              <span>{roleLabel}</span>
            </span>
          </div>
        </section>

        {/* Subtle preference & quick resume bar */}
        {workspaces.length > 1 && (
          <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              onClick={toggleRememberPreference}
              aria-pressed={rememberPreference}
              className="flex min-h-[36px] items-center gap-2.5 text-left text-xs font-medium text-slate-600 transition-colors hover:text-slate-900"
            >
              <span
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                  rememberPreference
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-300 bg-white'
                }`}
                aria-hidden="true"
              >
                {rememberPreference && <Check className="h-3 w-3 stroke-[2.5]" />}
              </span>
              <span>Remember my last accessed workspace</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-400">
                {workspaces.length} authorized workspaces
              </span>
              {lastUsedWorkspace && (
                <button
                  type="button"
                  disabled={Boolean(openingWorkspace)}
                  onClick={() => handleOpenWorkspace(lastUsedWorkspace)}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100 disabled:opacity-60"
                >
                  <span>Resume {lastUsedWorkspace.label}</span>
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Workspace selection grid */}
        {orderedWorkspaces.length > 0 ? (
          <section aria-label="Authorized workspaces" className="mt-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {orderedWorkspaces.map((workspace) => {
                const Icon = ICON_MAP[workspace.iconKey] ?? Layers;
                const iconClasses = ICON_TONE_CLASSES[workspace.accentTone] ?? ICON_TONE_CLASSES.slate;
                const isOpening = openingWorkspace?.href === workspace.href;
                const isLastUsed = rememberPreference && lastUsedHref === workspace.href && !workspace.isDefault;
                const isDisabled = Boolean(openingWorkspace && !isOpening);

                return (
                  <button
                    key={workspace.id}
                    type="button"
                    disabled={isDisabled}
                    aria-busy={isOpening}
                    onClick={() => handleOpenWorkspace(workspace)}
                    className={`group flex h-full min-h-[192px] flex-col rounded-2xl border bg-white p-5 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 sm:p-6 ${
                      workspace.isDefault
                        ? 'border-slate-300/90 shadow-[0_2px_8px_rgba(15,23,42,0.05)] hover:border-slate-400 hover:shadow-[0_10px_28px_rgba(15,23,42,0.08)]'
                        : 'border-slate-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-slate-300 hover:shadow-[0_8px_24px_rgba(15,23,42,0.06)]'
                    } ${isOpening ? 'border-slate-900/30 bg-slate-50/70' : ''} ${
                      isDisabled ? 'cursor-not-allowed opacity-55' : 'cursor-pointer hover:-translate-y-0.5'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${iconClasses}`}
                      >
                        <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        {workspace.isDefault && (
                          <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-900 px-2.5 py-0.5 text-[11px] font-medium text-white">
                            Default Workspace
                          </span>
                        )}
                        {isLastUsed && (
                          <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                            Last used
                          </span>
                        )}
                        {!workspace.isDefault && !isLastUsed && (
                          <span className="inline-flex items-center rounded-full border border-slate-100 bg-slate-50/80 px-2.5 py-0.5 text-[11px] font-medium text-slate-500">
                            {workspace.category}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-5 flex-1">
                      <h2 className="text-base font-semibold tracking-tight text-slate-900">
                        {workspace.label}
                      </h2>
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
                        {workspace.description}
                      </p>
                    </div>

                    <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4">
                      <span className="truncate pr-2 text-xs text-slate-400">
                        {workspace.roleLabel}
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-slate-900 transition-colors group-hover:text-indigo-700">
                        {isOpening ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            <span>Opening…</span>
                          </>
                        ) : (
                          <>
                            <span>Open Workspace</span>
                            <ArrowRight
                              className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                              aria-hidden="true"
                            />
                          </>
                        )}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        ) : (
          /* Empty state: no authorized workspaces */
          <section
            aria-label="No available workspaces"
            className="mt-8 rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:px-10"
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-500">
              <ShieldAlert className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
            </div>
            <h2 className="mt-5 text-lg font-semibold text-slate-900">
              No workspaces assigned to your account
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-500">
              Your account ({userEmail || userName}) is signed in with the role{' '}
              <span className="font-medium text-slate-700">{roleLabel}</span>, but no operational
              workspaces are currently enabled. Contact your administrator to request access.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => router.refresh()}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Refresh Access</span>
              </button>
              <button
                type="button"
                onClick={() => logout()}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            </div>
          </section>
        )}
      </main>

      <footer className="border-t border-slate-200/70 bg-white/60">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-2 px-4 py-4 text-xs text-slate-400 sm:flex-row sm:px-6 lg:px-8">
          <span>LodgeCore Workspace Hub</span>
          {propertyName ? <span className="truncate">{propertyName}</span> : <span>Enterprise Hospitality Suite</span>}
        </div>
      </footer>

      {/* Subtle full-screen navigation indicator when transitioning */}
      {openingWorkspace && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/20 px-4 backdrop-blur-[2px]"
        >
          <div className="flex w-full max-w-xs flex-col items-center rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-[0_24px_60px_rgba(15,23,42,0.16)]">
            <Loader2 className="h-6 w-6 animate-spin text-slate-900" aria-hidden="true" />
            <p className="mt-3 text-sm font-semibold text-slate-900">
              Opening {openingWorkspace.label}
            </p>
            <p className="mt-1 text-xs text-slate-500">Verifying access and loading workspace…</p>
          </div>
        </div>
      )}
    </div>
  );
}
