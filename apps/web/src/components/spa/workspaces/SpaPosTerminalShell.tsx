'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  Bell,
  CalendarDays,
  Clock,
  CreditCard,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MessageCircle,
  Receipt,
  RefreshCw,
  ScanBarcode,
  Settings,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useLogout } from '@/hooks/useLogout';
import { SpaRouteLoadingGate } from '@/components/spa/SpaRouteLoadingGate';
import { useOfflineLicenseGuard } from '@/lib/auth/useOfflineLicenseGuard';
import { usePropertySuspensionGuard } from '@/lib/auth/usePropertySuspensionGuard';
import { WorkspaceAccessBlockedScreen } from '@/components/shared/WorkspaceAccessBlockedScreen';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { WorkspaceSyncPill } from '@/components/desktop/WorkspaceSyncPill';
import { SpaOnlineAlertBell } from './SpaOnlineAlertBell';
import { SpaWorkspaceSwitcher } from '@/components/spa/workspaces/SpaWorkspaceSwitcher';
import {
  formatSpaRoleLabel,
  resolveSpaWorkspaceAccess,
} from '@/lib/spa/workspace-access';
import { cn } from '@/lib/utils';

type PosNavItem = {
  id: string;
  label: string;
  shortLabel: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  matchExact?: boolean;
  group?: 'overview' | 'reception' | 'cashier';
};

const CASHIER_NAV_ITEMS: PosNavItem[] = [
  {
    id: 'dashboard',
    label: 'Cashier Home',
    shortLabel: 'Home',
    href: '/spa-pos',
    icon: LayoutDashboard,
    matchExact: true,
    group: 'overview',
  },
  {
    id: 'register',
    label: 'POS Register',
    shortLabel: 'Register',
    href: '/spa-pos/register',
    icon: ScanBarcode,
    group: 'cashier',
  },
  {
    id: 'orders',
    label: 'Orders & Bills',
    shortLabel: 'Orders',
    href: '/spa-pos/orders',
    icon: Receipt,
    group: 'cashier',
  },
  {
    id: 'shift',
    label: 'Shift & Drawer',
    shortLabel: 'Shift',
    href: '/spa-pos/shift',
    icon: Wallet,
    group: 'cashier',
  },
  {
    id: 'expenses',
    label: 'Expenses',
    shortLabel: 'Expenses',
    href: '/spa-pos/expenses',
    icon: Receipt,
    group: 'cashier',
  },
  {
    id: 'customers',
    label: 'Customers',
    shortLabel: 'Clients',
    href: '/spa-pos/customers',
    icon: Users,
    group: 'cashier',
  },
  {
    id: 'settings',
    label: 'Hardware & Printer',
    shortLabel: 'Hardware',
    href: '/spa-pos/settings',
    icon: Settings,
    group: 'cashier',
  },
  {
    id: 'sync',
    label: 'Sync Center',
    shortLabel: 'Sync',
    href: '/spa-pos/sync',
    icon: RefreshCw,
    group: 'cashier',
  },
];

const COMBINED_NAV_ITEMS: PosNavItem[] = [
  {
    id: 'dashboard',
    label: 'Overview',
    shortLabel: 'Home',
    href: '/spa-pos',
    icon: LayoutDashboard,
    matchExact: true,
    group: 'overview',
  },
  {
    id: 'appointments',
    label: 'Appointments',
    shortLabel: 'Bookings',
    href: '/spa-pos/appointments',
    icon: CalendarDays,
    group: 'reception',
  },
  {
    id: 'live',
    label: 'Live Treatments',
    shortLabel: 'Live',
    href: '/spa-pos/live',
    icon: Activity,
    group: 'reception',
  },
  {
    id: 'consultations',
    label: 'Consultations',
    shortLabel: 'Consults',
    href: '/spa-pos/consultations',
    icon: MessageCircle,
    group: 'reception',
  },
  {
    id: 'customers',
    label: 'Customers',
    shortLabel: 'Clients',
    href: '/spa-pos/customers',
    icon: Users,
    group: 'reception',
  },
  {
    id: 'register',
    label: 'POS Register',
    shortLabel: 'Register',
    href: '/spa-pos/register',
    icon: ScanBarcode,
    group: 'cashier',
  },
  {
    id: 'orders',
    label: 'Orders & Bills',
    shortLabel: 'Orders',
    href: '/spa-pos/orders',
    icon: Receipt,
    group: 'cashier',
  },
  {
    id: 'shift',
    label: 'Shift & Drawer',
    shortLabel: 'Shift',
    href: '/spa-pos/shift',
    icon: Wallet,
    group: 'cashier',
  },
  {
    id: 'expenses',
    label: 'Expenses',
    shortLabel: 'Expenses',
    href: '/spa-pos/expenses',
    icon: Receipt,
    group: 'cashier',
  },
  {
    id: 'settings',
    label: 'Hardware & Printer',
    shortLabel: 'Hardware',
    href: '/spa-pos/settings',
    icon: Settings,
    group: 'cashier',
  },
  {
    id: 'sync',
    label: 'Sync Center',
    shortLabel: 'Sync',
    href: '/spa-pos/sync',
    icon: RefreshCw,
    group: 'cashier',
  },
];

const RECEPTION_ONLY_SUBROUTES = ['/spa-pos/appointments', '/spa-pos/live', '/spa-pos/consultations'];

export function SpaPosTerminalShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname() || '/spa-pos';
  const router = useRouter();
  const logout = useLogout();
  const { data: session, status: sessionStatus } = useLodgeCoreSession();
  const { provider, isDesktopMode } = useLodgeCoreProvider();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [branchName, setBranchName] = useState('Spa Terminal');
  const [shiftOpen, setShiftOpen] = useState<boolean | null>(null);
  const [awaitingCount, setAwaitingCount] = useState(0);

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
  const isCombined = access.isCombinedDeskAndPos;
  const navItems = isCombined ? COMBINED_NAV_ITEMS : CASHIER_NAV_ITEMS;
  const isRegisterRoute =
    pathname === '/spa-pos/register' || pathname.startsWith('/spa-pos/register/');

  useEffect(() => {
    if (isDesktopMode && sessionStatus === 'unauthenticated') {
      router.replace(`/desktop/workspaces/spa-pos?next=${encodeURIComponent(pathname)}`);
    }
  }, [isDesktopMode, sessionStatus, pathname, router]);

  useEffect(() => {
    if (sessionStatus === 'authenticated') {
      const roleUpper = String(user?.role || '').toUpperCase();
      const desktopPosRoleAllowed =
        isDesktopMode &&
        !Array.isArray(user?.capabilities) &&
        ['SPA_CASHIER', 'SPA_FRONT_DESK', 'SPA_MANAGER', 'SPA_SUPERVISOR', 'CASHIER', 'POS_CASHIER'].includes(roleUpper);
      if (!access.canAccessPos && !desktopPosRoleAllowed) {
        if (isDesktopMode) {
          router.replace(access.canAccessDesk ? '/spa-desk' : '/desktop/workspaces/spa-pos');
        } else {
          router.replace(access.defaultWorkspaceHref || '/hub');
        }
        return;
      }
      if (!isCombined && RECEPTION_ONLY_SUBROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`))) {
        router.replace('/spa-pos');
      }
    }
  }, [sessionStatus, access, isCombined, isDesktopMode, user?.capabilities, user?.role, pathname, router]);

  const loadPulse = useCallback(async () => {
    const [wsRes, shiftRes] = await Promise.all([
      provider.spa.getPosWorkspace({}).catch(() => ({ data: null, error: null })),
      provider.spa.getShiftOverview({}).catch(() => ({ data: null, error: null })),
    ]);
    if (wsRes?.data?.location?.name) {
      setBranchName(wsRes.data.location.name);
    }
    const appts = Array.isArray(wsRes?.data?.appointments) ? wsRes.data.appointments : [];
    const orders = Array.isArray(wsRes?.data?.recentOrders) ? wsRes.data.recentOrders : [];
    const unpaidOrders = orders.filter((o: any) => {
      const ps = String(o?.paymentStatus || '').toUpperCase();
      return String(o?.status || '').toUpperCase() !== 'VOIDED' && (ps === 'UNPAID' || ps === 'PARTIALLY_PAID');
    }).length;
    setAwaitingCount(appts.length + unpaidOrders);
    const active = shiftRes?.data?.activeShift;
    setShiftOpen(Boolean(active && String(active.status || '').toUpperCase() === 'OPEN'));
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
      // fall through to login screen
    }
    router.push('/login');
  };

  const isNavActive = (item: PosNavItem) => {
    if (item.matchExact) return pathname === item.href;
    return pathname === item.href || pathname.startsWith(`${item.href}/`);
  };

  const cashierName = user?.name || user?.email || 'Cashier';
  const roleLabel = formatSpaRoleLabel(user?.role);
  const posPropertyId = (user as any)?.propertyId ?? (user as any)?.propertyIds?.[0] ?? null;
  const licenseGuard = useOfflineLicenseGuard(posPropertyId);
  const suspensionGuard = usePropertySuspensionGuard(posPropertyId);

  if (suspensionGuard.suspended) {
    return (
      <WorkspaceAccessBlockedScreen
        kind="property_suspended"
        workspaceLabel="Spa POS Terminal"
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
        workspaceLabel="Spa POS Terminal"
        expiresAt={licenseGuard.expiresAt}
        isOffline={isDesktopMode}
        onSignOut={() => void logout()}
      />
    );
  }

  return (
    <div className="flex min-h-[100dvh] w-full min-w-0 max-w-full flex-col overflow-x-hidden bg-[#050b12] text-slate-100">
      {/* Slim Terminal Top Bar */}
      <header className="sticky top-0 z-30 flex h-14 w-full min-w-0 shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] bg-[#08101a]/95 px-3 backdrop-blur-md sm:h-15 sm:px-4">
        {/* Left: mobile menu + brand + branch */}
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open POS menu"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] text-slate-200 hover:bg-white/[0.09] md:hidden"
          >
            <Menu className="h-4 w-4" />
          </button>

          <Link
            href="/spa-pos"
            className="flex min-w-0 items-center gap-2.5 focus:outline-none"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600 text-[#03130f] shadow-lg shadow-emerald-500/20">
              <CreditCard className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-sm font-bold tracking-tight text-white">
                  {isCombined ? 'Spa Terminal' : 'Spa POS'}
                </span>
                <span
                  className={cn(
                    'hidden rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider sm:inline',
                    isCombined
                      ? 'border-[#d894a3]/35 bg-[#d894a3]/15 text-[#f2c8d1]'
                      : 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300',
                  )}
                >
                  {isCombined ? 'Desk + POS' : 'Cashier'}
                </span>
              </div>
              <p className="max-w-[140px] truncate text-[10px] text-slate-400 sm:max-w-[240px]">
                {branchName}
              </p>
            </div>
          </Link>
        </div>

        {/* Center/Right: Status pills + controls */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <Link
            href="/spa-pos/shift"
            className={cn(
              'hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider transition sm:inline-flex',
              shiftOpen
                ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                : 'border-amber-400/35 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20',
            )}
          >
            <Clock className="h-3 w-3 shrink-0" />
            <span>{shiftOpen === null ? 'Shift' : shiftOpen ? 'Shift Open' : 'Shift Closed'}</span>
          </Link>

          <div className="hidden sm:block">
            <WorkspaceSyncPill workspaceId="spa-pos" compact />
          </div>

          <SpaOnlineAlertBell
            enabled={sessionStatus === 'authenticated' || isDesktopMode}
            fallbackCount={awaitingCount}
          />

          <SpaWorkspaceSwitcher
            current="pos"
            workspaces={switcherWorkspaces}
            compact
          />

          <div className="hidden items-center gap-2 border-l border-white/[0.08] pl-2.5 lg:flex">
            <div className="text-right leading-tight">
              <p className="max-w-[130px] truncate text-xs font-semibold text-white">
                {cashierName}
              </p>
              <p className="text-[10px] text-emerald-300/90">{roleLabel}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleLock()}
            title="Lock Terminal"
            aria-label="Lock Terminal"
            className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.04] text-slate-300 transition hover:border-amber-400/40 hover:bg-amber-500/15 hover:text-amber-200 sm:flex"
          >
            <Lock className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => void logout()}
            title="Sign out"
            aria-label="Sign out"
            className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.04] text-slate-300 transition hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-rose-200 md:flex"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main Layout: Compact Icon Rail (Desktop POS) + Content */}
      <div className="flex min-h-0 flex-1 min-w-0">
        {/* Desktop Touch Rail */}
        <aside className="hidden w-[88px] shrink-0 flex-col items-center justify-between border-r border-white/[0.07] bg-[#070f18] py-3 md:flex">
          <nav className="flex w-full flex-col gap-1.5 px-2" aria-label="Spa POS navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = isNavActive(item);
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  className={cn(
                    'flex min-h-[60px] w-full flex-col items-center justify-center gap-1 rounded-2xl border px-1 py-2 text-center transition',
                    active
                      ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200 shadow-inner shadow-emerald-500/10'
                      : 'border-transparent text-slate-400 hover:border-white/[0.08] hover:bg-white/[0.04] hover:text-white',
                  )}
                >
                  <Icon className={cn('h-5 w-5 shrink-0', active && 'text-emerald-300')} />
                  <span className="text-[10px] font-semibold leading-tight">
                    {item.shortLabel}
                  </span>
                </Link>
              );
            })}
          </nav>

          <div className="flex w-full flex-col items-center gap-2 border-t border-white/[0.07] px-2 pt-3">
            <span
              className={cn(
                'h-2.5 w-2.5 rounded-full',
                shiftOpen ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]' : 'bg-amber-400',
              )}
              title={shiftOpen ? 'Shift open' : 'Shift closed'}
            />
            <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-500">
              {shiftOpen ? 'LIVE' : 'IDLE'}
            </span>
          </div>
        </aside>

        {/* Workspace Content */}
        <main
          className={cn(
            'min-w-0 flex-1 overflow-x-hidden',
            isRegisterRoute
              ? 'p-2.5 pb-24 sm:p-4 lg:pb-6'
              : 'p-3.5 pb-24 sm:p-5 md:pb-6 lg:p-6',
          )}
        >
          <SpaRouteLoadingGate>{children}</SpaRouteLoadingGate>
        </main>
      </div>

      {/* Mobile Bottom Navigation (hidden on register so sticky Cart Bar stays unobstructed) */}
      {!isRegisterRoute && (
        <nav
          aria-label="Mobile POS navigation"
          className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-white/[0.09] bg-[#08101a]/95 px-1 pb-[max(0.35rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-md md:hidden"
        >
          {(isCombined
            ? navItems.filter((i) => ['dashboard', 'appointments', 'live', 'register', 'orders'].includes(i.id))
            : navItems
          ).map((item) => {
            const Icon = item.icon;
            const active = isNavActive(item);
            return (
              <Link
                key={item.id}
                href={item.href}
                className={cn(
                  'flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl px-1 py-1.5 text-[10px] font-medium transition',
                  active ? 'text-emerald-300' : 'text-slate-400 hover:text-slate-200',
                )}
              >
                <Icon className={cn('h-4 w-4 shrink-0', active && 'text-emerald-300')} />
                <span className="truncate">{item.shortLabel}</span>
              </Link>
            );
          })}
        </nav>
      )}

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            className="absolute inset-0 bg-black/75 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative flex h-full w-72 max-w-[85vw] flex-col border-r border-white/[0.1] bg-[#08101a] p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3.5">
              <div className="min-w-0">
                <p className="text-sm font-bold text-white">LodgeCore Spa POS</p>
                <p className="truncate text-[11px] text-slate-400">{branchName}</p>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.09] text-slate-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2 text-xs">
              <span className="text-slate-300">Drawer status</span>
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-[10px] font-bold uppercase',
                  shiftOpen
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-amber-500/15 text-amber-200',
                )}
              >
                {shiftOpen ? 'Open' : 'Closed'}
              </span>
            </div>

            <nav className="mt-4 flex-1 space-y-1">
              {navItems.map((item) => {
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
                        ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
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
                <p className="truncate font-semibold text-white">{cashierName}</p>
                <p className="text-[11px] text-emerald-300">{roleLabel}</p>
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
