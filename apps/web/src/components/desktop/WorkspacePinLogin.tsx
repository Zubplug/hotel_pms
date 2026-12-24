'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  CreditCard,
  Delete,
  Flower2,
  Hotel,
  LayoutGrid,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  Shirt,
  Sparkles,
  Waves,
  WifiOff,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useGlobalTerminalAuth, type StaffProfile } from '@/lib/pos/useGlobalTerminalAuth';
import {
  getWorkspaceById,
  rememberActiveWorkspace,
  type DesktopWorkspaceId,
} from '@/lib/desktop/workspaces';
import { WorkspaceSyncPill } from './WorkspaceSyncPill';

function WorkspaceIcon({ id, className }: { id: DesktopWorkspaceId; className?: string }) {
  switch (id) {
    case 'front-desk':
      return <Hotel className={className} />;
    case 'pms-pos':
      return <CreditCard className={className} />;
    case 'spa-pos':
      return <Flower2 className={className} />;
    case 'pool-pos':
      return <Waves className={className} />;
    case 'spa-reception':
      return <Sparkles className={className} />;
    case 'laundry':
      return <Shirt className={className} />;
    default:
      return <LayoutGrid className={className} />;
  }
}

function getInitials(staff: StaffProfile | null): string {
  if (!staff) return '';
  return `${staff.firstName?.[0] || ''}${staff.lastName?.[0] || ''}`.toUpperCase();
}

export function WorkspacePinLogin({
  workspaceId,
  onAuthenticated,
  showHubLink = true,
  isOpen = true,
}: {
  workspaceId: DesktopWorkspaceId;
  onAuthenticated: (staff: StaffProfile | null, desktopMode: string) => void;
  showHubLink?: boolean;
  isOpen?: boolean;
}) {
  const workspace = getWorkspaceById(workspaceId);
  const { provider, isDesktopMode, isOnline } = useLodgeCoreProvider();

  const auth = useGlobalTerminalAuth({
    isOpen,
    allowedRoles: [...workspace.allowedRoles],
    onAuthenticated: (mode) => {
      rememberActiveWorkspace(workspaceId);
      onAuthenticated(auth.selectedStaff, mode);
    },
  });

  const handleClear = () => {
    for (let i = 0; i < auth.pin.length; i++) {
      auth.pressBackspace();
    }
  };

  // Physical keyboard support (digits, Backspace, Escape)
  useEffect(() => {
    if (!isOpen || !auth.selectedStaff) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (auth.isLoading) return;
      if (/^[0-9]$/.test(e.key)) {
        auth.pressKey(e.key);
      } else if (e.key === 'Backspace') {
        auth.pressBackspace();
      } else if (e.key === 'Escape') {
        handleClear();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, auth.selectedStaff, auth.isLoading, auth.pin]);

  if (!isOpen) return null;

  const hasLockoutFeedback = Boolean(auth.error && /locked|inactive|unauthor/i.test(auth.error));

  return (
    <div className={`relative flex min-h-screen w-full flex-col overflow-hidden bg-gradient-to-br ${workspace.theme.surfaceGradient} text-slate-100`}>
      {/* Ambient radial glow */}
      <div
        className={`pointer-events-none absolute -top-32 left-1/2 h-[420px] w-[720px] -translate-x-1/2 rounded-full bg-gradient-to-b ${workspace.theme.glowClass} blur-3xl`}
        aria-hidden="true"
      />

      {/* Top bar */}
      <header className="relative z-10 flex items-center justify-between border-b border-white/[0.07] bg-black/20 px-6 py-4 backdrop-blur-xl">
        <div className="flex items-center gap-3">
          {showHubLink && (
            <Link
              href="/desktop/workspaces"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.09] hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Workspaces
            </Link>
          )}
          <div className={`flex h-9 w-9 items-center justify-center rounded-xl border ${workspace.theme.iconBgClass}`}>
            <WorkspaceIcon id={workspaceId} className="h-4.5 w-4.5" />
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
              {workspace.subtitle}
            </p>
            <h1 className="text-sm font-black tracking-tight text-white">{workspace.name}</h1>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {!isOnline && (
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-500/12 px-2.5 py-1 text-[11px] font-semibold text-amber-200">
              <WifiOff className="h-3 w-3" />
              Offline PIN Ready
            </span>
          )}
          <WorkspaceSyncPill workspaceId={workspaceId} />
        </div>
      </header>

      {/* Main split panel */}
      <main className="relative z-10 flex flex-1 items-center justify-center p-4 sm:p-8">
        <div className="grid w-full max-w-5xl grid-cols-1 overflow-hidden rounded-3xl border border-white/[0.1] bg-[#0b111d]/85 shadow-[0_32px_90px_rgba(0,0,0,0.65)] backdrop-blur-2xl lg:grid-cols-12">
          {/* Left: Workspace identity & authorized staff selection */}
          <section className="flex flex-col border-b border-white/[0.08] p-6 sm:p-8 lg:col-span-7 lg:border-b-0 lg:border-r">
            <div className="flex items-start justify-between gap-4">
              <div>
                <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] ${workspace.theme.badgeClass}`}>
                  <Lock className="h-3 w-3" />
                  Authorized Staff Only
                </span>
                <h2 className="mt-3 text-2xl font-black tracking-tight text-white">
                  {auth.selectedStaff ? `Welcome, ${auth.selectedStaff.firstName}` : 'Select Your Profile'}
                </h2>
                <p className="mt-1 text-xs leading-5 text-slate-400">
                  {workspace.description} Sign in using your normal offline staff PIN — no internet required.
                </p>
              </div>
              {isDesktopMode && provider.system?.forceSync && (
                <button
                  type="button"
                  onClick={() => {
                    toast.promise(
                      provider.system!.forceSync!().then(() => auth.reloadStaff()),
                      {
                        loading: 'Refreshing staff directory…',
                        success: 'Staff directory refreshed',
                        error: 'Offline — using local staff directory',
                      },
                    );
                  }}
                  disabled={!isOnline}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-[11px] font-semibold text-slate-300 transition hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-40"
                  title={isOnline ? 'Sync staff directory' : 'Offline — using cached staff'}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Sync
                </button>
              )}
            </div>

            <div className="mt-6 flex-1 overflow-y-auto pr-1" style={{ maxHeight: 390 }}>
              {auth.staffLoading ? (
                <div className="flex flex-col items-center justify-center gap-3 py-16 text-slate-400">
                  <Loader2 className="h-6 w-6 animate-spin" />
                  <p className="text-xs font-medium">Loading local staff profiles…</p>
                </div>
              ) : auth.staff.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/12 bg-white/[0.02] px-6 py-14 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-400/25 bg-amber-500/10 text-amber-300">
                    <ShieldAlert className="h-6 w-6" />
                  </div>
                  <h3 className="mt-3 text-sm font-bold text-white">No Authorized Profiles Found</h3>
                  <p className="mt-1 max-w-xs text-xs leading-5 text-slate-400">
                    No active staff with access to <strong className="text-slate-200">{workspace.shortName}</strong> are cached on this terminal yet. Connect once to sync staff credentials.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {auth.staff.map((member) => {
                    const selected = auth.selectedStaff?.id === member.id;
                    const roleLabel = String(member.role || member.position || 'STAFF').replace(/_/g, ' ');
                    return (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() => auth.selectStaff(member)}
                        className={`group flex flex-col items-center gap-2.5 rounded-2xl border p-4 text-center transition-all touch-manipulation active:scale-[0.98] ${
                          selected
                            ? `${workspace.theme.borderClass} bg-white/[0.09] shadow-lg`
                            : 'border-white/[0.07] bg-white/[0.025] hover:border-white/20 hover:bg-white/[0.05]'
                        }`}
                      >
                        <div
                          className={`flex h-12 w-12 items-center justify-center rounded-2xl border text-sm font-black transition ${
                            selected ? workspace.theme.iconBgClass : 'border-white/10 bg-white/[0.06] text-slate-200 group-hover:text-white'
                          }`}
                        >
                          {getInitials(member) || '?'}
                        </div>
                        <div className="w-full min-w-0">
                          <p className="truncate text-xs font-bold text-white">
                            {member.firstName} {member.lastName}
                          </p>
                          <p className="mt-0.5 truncate text-[10px] font-medium uppercase tracking-wider text-slate-400">
                            {roleLabel}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-white/[0.07] pt-4 text-[11px] text-slate-500">
              <span>Verified locally via BCrypt PIN hash</span>
              <span>PINs are never stored or shown in plain text</span>
            </div>
          </section>

          {/* Right: Dedicated Numeric PIN Keypad */}
          <section className="flex flex-col justify-center bg-black/25 p-6 sm:p-8 lg:col-span-5">
            <div className="mx-auto w-full max-w-xs">
              {/* Selected operator badge */}
              <div className="mb-5 flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-3">
                <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-xs font-black ${auth.selectedStaff ? workspace.theme.iconBgClass : 'border-white/10 bg-white/[0.04] text-slate-500'}`}>
                  {auth.selectedStaff ? getInitials(auth.selectedStaff) : <Lock className="h-4 w-4" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-white">
                    {auth.selectedStaff
                      ? `${auth.selectedStaff.firstName} ${auth.selectedStaff.lastName}`
                      : 'Select operator'}
                  </p>
                  <p className="truncate text-[10px] uppercase tracking-wider text-slate-400">
                    {auth.selectedStaff
                      ? String(auth.selectedStaff.role || auth.selectedStaff.position || 'Staff').replace(/_/g, ' ')
                      : 'Enter 4-digit PIN'}
                  </p>
                </div>
                {auth.selectedStaff && (
                  <button
                    type="button"
                    onClick={auth.goBack}
                    className="rounded-lg border border-white/10 px-2 py-1 text-[10px] font-semibold text-slate-300 hover:bg-white/[0.08]"
                  >
                    Change
                  </button>
                )}
              </div>

              {/* PIN indicator dots */}
              <div className="mb-4 flex flex-col items-center gap-2.5">
                <div className="flex items-center gap-3.5" role="status" aria-label={`${auth.pin.length} of 4 digits entered`}>
                  {[0, 1, 2, 3].map((idx) => (
                    <div
                      key={idx}
                      className={`h-3.5 w-3.5 rounded-full transition-all duration-150 ${
                        idx < auth.pin.length
                          ? `${workspace.theme.dotActiveClass} scale-125`
                          : 'bg-white/15'
                      }`}
                    />
                  ))}
                </div>
                <p className="text-[11px] font-medium text-slate-400">
                  {auth.isLoading
                    ? 'Verifying PIN locally…'
                    : auth.selectedStaff
                      ? 'Auto-verifies on 4th digit'
                      : 'Choose a profile on the left to start'}
                </p>
              </div>

              {/* Error / Lockout / Unauthorized feedback */}
              {auth.error && (
                <div
                  role="alert"
                  className={`mb-4 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold ${
                    hasLockoutFeedback
                      ? 'border-amber-400/35 bg-amber-500/12 text-amber-200'
                      : 'border-rose-400/35 bg-rose-500/12 text-rose-200'
                  }`}
                >
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{auth.error}</span>
                </div>
              )}

              {/* Numeric Keypad */}
              <div className="grid grid-cols-3 gap-2.5">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    disabled={!auth.selectedStaff || auth.isLoading}
                    onClick={() => auth.pressKey(digit)}
                    className={`h-14 rounded-2xl border border-white/[0.08] bg-white/[0.04] text-xl font-bold text-white transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-30 touch-manipulation ${workspace.theme.keyHoverClass}`}
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={!auth.selectedStaff || auth.isLoading || auth.pin.length === 0}
                  onClick={handleClear}
                  className="h-14 rounded-2xl border border-white/[0.08] bg-white/[0.03] text-xs font-bold uppercase tracking-wider text-slate-300 transition hover:bg-white/[0.08] hover:text-white active:scale-95 disabled:cursor-not-allowed disabled:opacity-30 touch-manipulation"
                >
                  Clear
                </button>
                <button
                  type="button"
                  disabled={!auth.selectedStaff || auth.isLoading}
                  onClick={() => auth.pressKey('0')}
                  className={`h-14 rounded-2xl border border-white/[0.08] bg-white/[0.04] text-xl font-bold text-white transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-30 touch-manipulation ${workspace.theme.keyHoverClass}`}
                >
                  0
                </button>
                <button
                  type="button"
                  disabled={!auth.selectedStaff || auth.isLoading || auth.pin.length === 0}
                  onClick={auth.pressBackspace}
                  aria-label="Backspace"
                  className="flex h-14 items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.03] text-slate-300 transition hover:border-rose-400/35 hover:bg-rose-500/15 hover:text-rose-200 active:scale-95 disabled:cursor-not-allowed disabled:opacity-30 touch-manipulation"
                >
                  {auth.isLoading ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <Delete className="h-5 w-5" />
                  )}
                </button>
              </div>

              <div
                className={`mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-xs font-black uppercase tracking-[0.14em] transition ${
                  auth.isLoading
                    ? `${workspace.theme.buttonClass} opacity-90`
                    : auth.selectedStaff
                      ? `${workspace.theme.badgeClass} border`
                      : 'border border-white/10 bg-white/[0.03] text-slate-500'
                }`}
              >
                {auth.isLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Verifying PIN…
                  </>
                ) : (
                  <>
                    <Lock className="h-3.5 w-3.5" />
                    {auth.selectedStaff
                      ? `Enter ${4 - auth.pin.length} More Digit${4 - auth.pin.length === 1 ? '' : 's'}`
                      : `Select Staff for ${workspace.shortName}`}
                  </>
                )}
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
