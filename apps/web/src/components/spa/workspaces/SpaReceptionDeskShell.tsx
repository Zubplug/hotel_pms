'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  ArrowUpRight,
  CalendarDays,
  CalendarHeart,
  CreditCard,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MessageCircle,
  Receipt,
  Search,
  Users,
  X,
} from 'lucide-react';
import { useLogout } from '@/hooks/useLogout';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { WorkspaceSyncPill } from '@/components/desktop/WorkspaceSyncPill';
import { SpaWorkspaceSwitcher } from '@/components/spa/workspaces/SpaWorkspaceSwitcher';
import { SpaRouteLoadingGate } from '@/components/spa/SpaRouteLoadingGate';
import { useOfflineLicenseGuard } from '@/lib/auth/useOfflineLicenseGuard';
import { usePropertySuspensionGuard } from '@/lib/auth/usePropertySuspensionGuard';
import { WorkspaceAccessBlockedScreen } from '@/components/shared/WorkspaceAccessBlockedScreen';
import {
  formatSpaRoleLabel,
  resolveSpaWorkspaceAccess,
} from '@/lib/spa/workspace-access';
import { cn } from '@/lib/utils';

type DeskNavItem = {
  id: string;
  label: string;
  shortLabel: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  matchExact?: boolean;
};

const DESK_NAV_ITEMS: DeskNavItem[] = [
  {
    id: 'dashboard',
    label: 'Reception Home',
    shortLabel: 'Desk',
    href: '/spa-desk',
    icon: LayoutDashboard,
    matchExact: true,
  },
  {
    id: 'calendar',
    label: 'Appointments',
    shortLabel: 'Calendar',
    href: '/spa-desk/calendar',
    icon: CalendarDays,
  },
  {
    id: 'live',
    label: 'Live Floor Board',
    shortLabel: 'Live',
    href: '/spa-desk/live',
    icon: Activity,
  },
  {
    id: 'consultations',
    label: 'Consultations',
    shortLabel: 'Consults',
    href: '/spa-desk/consultations',
    icon: MessageCircle,
  },
  {
    id: 'customers',
    label: 'Customers',
    shortLabel: 'Clients',
    href: '/spa-desk/customers',
    icon: Users,
  },
  {
    id: 'expenses',
    label: 'Expenses',
    shortLabel: 'Expenses',
    href: '/spa-desk/expenses',
    icon: Receipt,
  },
];

export function SpaReceptionDeskShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname() || '/spa-desk';
  const router = useRouter();
  const logout = useLogout();
  const { data: session, status: sessionStatus } = useLodgeCoreSession();
  const { provider, isDesktopMode } = useLodgeCoreProvider();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [branchName, setBranchName] = useState('Spa Reception');
  const [pulse, setPulse] = useState({ waiting: 0, inProgress: 0, checkout: 0 });

  const user = session?.user as
    | {
        name?: string | null;
        email?: string | null;
        role?: string | null;
        capabilities?: string[] | null;
        isLodgeCoreAdmin?: boolean;
        isSuperAdmin?: boolean;
      }
    | undefined;

  const access = useMemo(() => resolveSpaWorkspaceAccess(user), [user]);
  const switcherWorkspaces = useMemo(
    () => (isDesktopMode ? access.workspaces.filter((ws) => ws.id !== 'admin') : access.workspaces),
    [isDesktopMode, access.workspaces],
  );

  useEffect(() => {
    if (isDesktopMode && sessionStatus === 'unauthenticated') {
      router.replace(`/desktop/workspaces/spa-pos?next=${encodeURIComponent(pathname)}`);
    }
  }, [isDesktopMode, sessionStatus, pathname, router]);

  useEffect(() => {
    if (sessionStatus === 'authenticated' && !access.canAccessDesk) {
      if (isDesktopMode) {
        router.replace(access.canAccessPos ? '/spa-pos' : '/desktop/workspaces/spa-pos');
      } else {
        router.replace(access.defaultWorkspaceHref || '/hub');
      }
    }
  }, [sessionStatus, access, isDesktopMode, router]);

  const loadPulse = useCallback(async () => {
    const res = await provider.spa.getSnapshot({}).catch(() => ({ data: null, error: null }));
    if (!res?.data) return;
    if (res.data.locations?.[0]?.name) {
      setBranchName(res.data.locations[0].name);
    }
    const appts = Array.isArray(res.data.appointments) ? res.data.appointments : [];
    let waiting = 0;
    let inProgress = 0;
    let checkout = 0;
    for (const a of appts) {
      const st = String(a?.status || '').toUpperCase();
      if (st === 'CHECKED_IN' || st === 'WAITING') waiting++;
      else if (st === 'IN_PROGRESS') inProgress++;
      else if (st === 'COMPLETED' && !a?.posOrderId) checkout++;
    }
    setPulse({ waiting, inProgress, checkout });
  }, [provider.spa]);

  useEffect(() => {
    if (sessionStatus === 'authenticated' || isDesktopMode) {
      void loadPulse();
    }
  }, [loadPulse, sessionStatus, isDesktopMode]);

  const handleLock = async () => {
    try {
      if (isDesktopMode && provider.auth.lock) {
        await provider.auth.lock();
        router.replace(`/desktop/workspaces/spa-pos?next=${encodeURIComponent(pathname)}`);
        return;
      }
    } catch {
      // fall through
    }
    router.push('/login');
  };

  const isNavActive = (item: DeskNavItem) => {
    if (item.matchExact) return pathname === item.href;
    return pathname === item.href || pathname.startsWith(`${item.href}/`);
  };

  const staffName = user?.name || user?.email || 'Receptionist';
  const roleLabel = formatSpaRoleLabel(user?.role);
  const deskPropertyId = (user as any)?.propertyId ?? (user as any)?.propertyIds?.[0] ?? null;
  const licenseGuard = useOfflineLicenseGuard(deskPropertyId);
  const suspensionGuard = usePropertySuspensionGuard(deskPropertyId);

  if (suspensionGuard.suspended) {
    return (
      <WorkspaceAccessBlockedScreen
        kind="property_suspended"
        workspaceLabel="Spa Reception Desk"
        propertyName={suspensionGuard.propertyName}
        reason={suspensionGuard.suspensionReason}
        suspendedAt={suspensionGuard.suspendedAt}
        isOffline={isDesktopMode}
        onRetry={() => void suspensionGuard.checkNow()}
        onSignOut={() => void logout()}
      />
    );
  }

  if (licenseGuard.restrictedMode) {
    return (
      <WorkspaceAccessBlockedScreen
        kind={licenseGuard.isRevoked ? 'license_revoked' : 'license_expired'}
        workspaceLabel="Spa Reception Desk"
        expiresAt={licenseGuard.expiresAt}
        isOffline={isDesktopMode}
        onSignOut={() => void logout()}
      />
    );
  }

  return (
    <div className="flex min-h-[100dvh] w-full min-w-0 max-w-full flex-col overflow-x-hidden bg-[#060d18] text-slate-100 lg:flex-row">
      {/* Desktop Reception Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col justify-between border-r border-white/[0.07] bg-[#08111e] lg:flex">
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Brand */}
          <div className="flex h-16 shrink-0 items-center gap-2.5 border-b border-white/[0.07] px-4">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#d894a3] to-[#b86f80] text-[#1a0a0f] shadow-lg shadow-[#d894a3]/20">
              <CalendarHeart className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold tracking-tight text-white">
                Spa Reception
              </p>
              <p className="truncate text-[10px] text-[#e5aeb9]">{branchName}</p>
            </div>
          </div>

          {/* Live Desk Pulse */}
          <div className="mx-3 mt-4 grid grid-cols-3 gap-1.5 rounded-2xl border border-white/[0.07] bg-[#0c1624] p-2.5 text-center">
            <div>
              <p className="text-sm font-bold tabular-nums text-amber-300">{pulse.waiting}</p>
              <p className="text-[9px] uppercase tracking-wider text-slate-400">Waiting</p>
            </div>
            <div className="border-x border-white/[0.07]">
              <p className="text-sm font-bold tabular-nums text-teal-300">{pulse.inProgress}</p>
              <p className="text-[9px] uppercase tracking-wider text-slate-400">Active</p>
            </div>
            <div>
              <p className="text-sm font-bold tabular-nums text-[#e5aeb9]">{pulse.checkout}</p>
              <p className="text-[9px] uppercase tracking-wider text-slate-400">Checkout</p>
            </div>
          </div>

          {/* Nav Links */}
          <nav className="mt-4 flex-1 space-y-1 px-3" aria-label="Reception Desk navigation">
            {DESK_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = isNavActive(item);
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  className={cn(
                    'flex items-center gap-3 rounded-xl border px-3 py-2.5 text-[13px] font-medium transition',
                    active
                      ? 'border-[#d894a3]/35 bg-[#d894a3]/[0.13] text-white'
                      : 'border-transparent text-slate-400 hover:border-white/[0.07] hover:bg-white/[0.04] hover:text-slate-100',
                  )}
                >
                  <Icon
                    className={cn(
                      'h-4 w-4 shrink-0',
                      active ? 'text-[#e5aeb9]' : 'text-slate-400',
                    )}
                  />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Staff Footer */}
        <div className="border-t border-white/[0.07] p-3">
          <div className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.03] px-3 py-2">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-white">{staffName}</p>
              <p className="truncate text-[10px] text-[#e5aeb9]">{roleLabel}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => void handleLock()}
                title="Lock screen"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.08] hover:text-amber-200"
              >
                <Lock className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void logout()}
                title="Sign out"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-500/15 hover:text-rose-200"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-30 flex h-14 w-full min-w-0 shrink-0 items-center justify-between gap-2 border-b border-white/[0.07] bg-[#08111e]/95 px-3 backdrop-blur-md sm:h-16 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open reception menu"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.04] text-slate-200 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0 lg:hidden">
              <p className="truncate text-sm font-bold text-white">Spa Reception</p>
              <p className="max-w-[160px] truncate text-[10px] text-[#e5aeb9]">{branchName}</p>
            </div>
            <div className="hidden items-center gap-2 lg:flex">
              <span className="inline-flex h-2 w-2 rounded-full bg-emerald-400" />
              <span className="text-xs font-medium text-slate-300">
                Front Desk Live Operations
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <Link
              href="/spa-desk/customers"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.09] bg-white/[0.04] px-2.5 text-xs font-medium text-slate-300 transition hover:bg-white/[0.09] hover:text-white sm:px-3"
            >
              <Search className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Find Client</span>
            </Link>

            <div className="hidden xl:block">
              <WorkspaceSyncPill workspaceId="spa-reception" compact />
            </div>

            <SpaWorkspaceSwitcher
              current="desk"
              workspaces={switcherWorkspaces}
              compact
            />

            <button
              type="button"
              onClick={() => void handleLock()}
              aria-label="Lock screen"
              className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.04] text-slate-300 hover:bg-amber-500/15 hover:text-amber-200 sm:flex lg:hidden"
            >
              <Lock className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Page Content */}
        <main className="min-w-0 flex-1 overflow-x-hidden p-3.5 pb-24 sm:p-5 lg:p-6 lg:pb-8">
          <SpaRouteLoadingGate>{children}</SpaRouteLoadingGate>
        </main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav
        aria-label="Mobile reception navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-white/[0.09] bg-[#08111e]/95 px-1 pb-[max(0.35rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-md lg:hidden"
      >
        {DESK_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = isNavActive(item);
          return (
            <Link
              key={item.id}
              href={item.href}
              className={cn(
                'flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl px-1 py-1.5 text-[10px] font-medium transition',
                active ? 'text-[#e5aeb9]' : 'text-slate-400 hover:text-slate-200',
              )}
            >
              <Icon className={cn('h-4 w-4 shrink-0', active && 'text-[#e5aeb9]')} />
              <span className="truncate">{item.shortLabel}</span>
            </Link>
          );
        })}
      </nav>

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-black/75 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative flex h-full w-72 max-w-[85vw] flex-col border-r border-white/[0.1] bg-[#08111e] p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3.5">
              <div className="min-w-0">
                <p className="text-sm font-bold text-white">Spa Reception Desk</p>
                <p className="truncate text-[11px] text-[#e5aeb9]">{branchName}</p>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.09] text-slate-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <nav className="mt-4 flex-1 space-y-1">
              {DESK_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = isNavActive(item);
                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={cn(
                      'flex items-center gap-3 rounded-xl border px-3 py-2.5 text-sm font-medium transition',
                      active
                        ? 'border-[#d894a3]/35 bg-[#d894a3]/[0.13] text-white'
                        : 'border-transparent text-slate-300 hover:bg-white/[0.05] hover:text-white',
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="space-y-2 border-t border-white/[0.08] pt-3">
              <div className="px-1 text-xs">
                <p className="truncate font-semibold text-white">{staffName}</p>
                <p className="text-[11px] text-[#e5aeb9]">{roleLabel}</p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleLock()}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-500/10 text-xs font-semibold text-amber-200"
                >
                  <Lock className="h-3.5 w-3.5" />
                  Lock
                </button>
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-500/10 text-xs font-semibold text-rose-200"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Logout
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
