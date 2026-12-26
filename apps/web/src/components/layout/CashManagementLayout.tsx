'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Building2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock,
  FileCheck2,
  HandCoins,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  ShieldCheck,
  Wallet,
  Wifi,
  WifiOff,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useLogout } from '@/hooks/useLogout';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { cn } from '@/lib/utils';
import { LodgeCoreMark } from '@/components/auth/LodgeCoreMark';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PropertySelector } from '@/components/properties/PropertySelector';
import { AppSwitcher } from '@/components/layout/AppSwitcher';

type CashNavItem = {
  name: string;
  shortName?: string;
  href: string;
  icon: LucideIcon;
  roles?: readonly string[];
  module?: string;
  exact?: boolean;
};

type CashNavGroup = {
  section: string;
  items: CashNavItem[];
};

const FINANCE_ROLES = [
  'ADMIN',
  'GENERAL_MANAGER',
  'HOTEL_MANAGER',
  'GENERAL_CASHIER',
  'NIGHT_AUDITOR',
  'ACCOUNTANT',
  'FINANCE_MANAGER',
  'MANAGER',
  'DIRECTOR',
  'CEO',
  'SUPER_ADMIN',
] as const;

const CASH_NAV_GROUPS: CashNavGroup[] = [
  {
    section: 'Overview',
    items: [
      {
        name: 'Dashboard',
        shortName: 'Overview',
        href: '/cash-management',
        icon: LayoutDashboard,
        exact: true,
      },
    ],
  },
  {
    section: 'Cash Custody',
    items: [
      {
        name: 'Shifts & Reviews',
        shortName: 'Shifts',
        href: '/cash-management/shifts',
        icon: Clock,
      },
      {
        name: 'Front Desk Settlement',
        href: '/cash-management/frontdesk-settlement',
        icon: Building2,
      },
      {
        name: 'Cash Handovers',
        shortName: 'Handovers',
        href: '/handovers',
        icon: ArrowLeftRight,
      },
      {
        name: 'Bank Deposits',
        shortName: 'Deposits',
        href: '/deposits',
        icon: Landmark,
        roles: FINANCE_ROLES,
      },
    ],
  },
  {
    section: 'Cash Operations',
    items: [
      {
        name: 'Cash Expenses',
        shortName: 'Expenses',
        href: '/expenses',
        icon: Receipt,
        roles: FINANCE_ROLES,
      },
      {
        name: 'Receivables',
        href: '/cash-management/receivables',
        icon: Wallet,
        roles: FINANCE_ROLES,
      },
      {
        name: 'Room Analysis',
        href: '/cash-management/room-analysis',
        icon: BarChart3,
      },
    ],
  },
  {
    section: 'Controls & Approvals',
    items: [
      {
        name: 'Transaction Exceptions',
        href: '/cash-management/transaction-exceptions',
        icon: AlertTriangle,
        roles: FINANCE_ROLES,
      },
      {
        name: 'Approval Control',
        href: '/cashier/approval-center',
        icon: ClipboardCheck,
        roles: FINANCE_ROLES,
      },
      {
        name: 'Price Approvals',
        href: '/cashier/price-approvals',
        icon: ShieldCheck,
        roles: FINANCE_ROLES,
      },
      {
        name: 'Corporate Accounts',
        href: '/cashier/corporate',
        icon: FileCheck2,
        roles: FINANCE_ROLES,
      },
    ],
  },
];

const MOBILE_BOTTOM_NAV: Array<{ label: string; href: string; icon: LucideIcon; exact?: boolean }> = [
  { label: 'Overview', href: '/cash-management', icon: LayoutDashboard, exact: true },
  { label: 'Shifts', href: '/cash-management/shifts', icon: Clock },
  { label: 'Handovers', href: '/handovers', icon: ArrowLeftRight },
  { label: 'Deposits', href: '/deposits', icon: Landmark },
  { label: 'Expenses', href: '/expenses', icon: Receipt },
];

const SIDEBAR_COLLAPSE_KEY = 'lodgecore.cash.sidebarCollapsed';

function isRouteActive(pathname: string | null, href: string, exact?: boolean): boolean {
  if (!pathname) return false;
  if (exact) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

function formatRoleLabel(role?: string | null): string {
  const clean = String(role || 'Staff').trim().replace(/_/g, ' ');
  return clean
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function CashManagementLayout({
  children,
  enabledModules = [],
}: {
  children: React.ReactNode;
  enabledModules?: readonly string[];
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [hasMultipleProperties, setHasMultipleProperties] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const pathname = usePathname();
  const { data: session, status } = useLodgeCoreSession();
  const router = useRouter();
  const logout = useLogout();

  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === 'true');
    } catch {
      // ignore storage errors
    }
    setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.replace('/login');
    }
  }, [status, router]);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const sessionUser = session?.user as any;
  const userRoleUpper = String(sessionUser?.role || '').toUpperCase();
  const isSuperAdmin = Boolean(sessionUser?.isSuperAdmin || sessionUser?.isLodgeCoreAdmin);

  const visibleGroups = useMemo(() => {
    return CASH_NAV_GROUPS.map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        const roleOk =
          isSuperAdmin ||
          !item.roles ||
          item.roles.includes(userRoleUpper);
        const moduleOk = !item.module || enabledModules.includes(item.module);
        return roleOk && moduleOk;
      }),
    })).filter((group) => group.items.length > 0);
  }, [isSuperAdmin, userRoleUpper, enabledModules]);

  const activeBreadcrumb = useMemo(() => {
    for (const group of visibleGroups) {
      for (const item of group.items) {
        if (isRouteActive(pathname, item.href, item.exact)) {
          return { section: group.section, name: item.name };
        }
      }
    }
    return { section: 'Cash Management', name: 'Workspace' };
  }, [visibleGroups, pathname]);

  const userFullName =
    sessionUser?.firstName && sessionUser?.lastName
      ? `${sessionUser.firstName} ${sessionUser.lastName}`.trim()
      : sessionUser?.name && sessionUser.name !== sessionUser.email
        ? sessionUser.name
        : 'Staff';

  const userInitials =
    userFullName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part: string) => part[0])
      .join('')
      .toUpperCase() || 'LC';

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f7f9] text-slate-900">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-slate-900" />
          <p className="text-sm font-medium text-slate-500">Loading Cash Management…</p>
        </div>
      </div>
    );
  }

  if (status === 'unauthenticated' || !session?.user) return null;

  const SidebarContent = ({
    isCompact = false,
    onNavigate,
  }: {
    isCompact?: boolean;
    onNavigate?: () => void;
  }) => (
    <div className="flex h-full flex-col border-r border-slate-200/85 bg-white">
      {/* Brand header */}
      <div
        className={cn(
          'flex h-16 shrink-0 items-center border-b border-slate-200/80',
          isCompact ? 'justify-center px-2' : 'gap-3 px-5',
        )}
      >
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white shadow-xs">
          <LodgeCoreMark className="h-5 w-5" />
        </div>
        {!isCompact && (
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-semibold tracking-tight text-slate-900">
              LodgeCore
            </p>
            <p className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-700">
              <HandCoins className="h-3 w-3" aria-hidden="true" />
              Cash Management
            </p>
          </div>
        )}
      </div>

      {/* Navigation */}
      <nav
        aria-label="Cash Management navigation"
        className="flex-1 space-y-5 overflow-y-auto px-3 py-4"
      >
        {visibleGroups.map((group) => (
          <div key={group.section} className="space-y-1">
            {!isCompact && (
              <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                {group.section}
              </p>
            )}
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = isRouteActive(pathname, item.href, item.exact);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  title={isCompact ? item.name : undefined}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'group flex items-center rounded-xl text-[13px] font-medium transition-colors',
                    isCompact ? 'h-10 w-full justify-center' : 'gap-2.5 px-2.5 py-2',
                    active
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                  )}
                >
                  <Icon
                    className={cn(
                      'h-4 w-4 shrink-0',
                      active ? 'text-white' : 'text-slate-400 group-hover:text-slate-700',
                    )}
                    strokeWidth={active ? 2 : 1.75}
                    aria-hidden="true"
                  />
                  {!isCompact && <span className="truncate">{item.name}</span>}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      {/* User profile footer */}
      <div className="shrink-0 border-t border-slate-200/80 p-3">
        <DropdownMenu>
          <DropdownMenuTrigger
            className={cn(
              'flex w-full items-center rounded-xl p-1.5 text-left outline-none transition-colors hover:bg-slate-100',
              isCompact ? 'justify-center' : 'gap-2.5',
            )}
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-xs font-semibold text-white">
              {userInitials}
            </div>
            {!isCompact && (
              <>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-slate-900">{userFullName}</p>
                  <p className="truncate text-[11px] text-slate-500">
                    {formatRoleLabel(sessionUser?.role)}
                  </p>
                </div>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              </>
            )}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={8} className="w-56">
            <div className="border-b border-slate-100 px-3 py-2">
              <p className="truncate text-xs font-semibold text-slate-900">{userFullName}</p>
              <p className="truncate text-[11px] text-slate-500">{sessionUser?.email || formatRoleLabel(sessionUser?.role)}</p>
            </div>
            <DropdownMenuItem
              className="cursor-pointer text-rose-600 focus:bg-rose-50 focus:text-rose-700"
              onClick={() => logout()}
            >
              <LogOut className="mr-2 h-4 w-4" />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#f6f7f9] font-sans text-slate-900 antialiased">
      {/* Mobile drawer backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/35 backdrop-blur-[1px] lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Mobile slide-over drawer */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] transition-transform duration-200 ease-out lg:hidden',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          aria-label="Close navigation menu"
          className="absolute right-3 top-4 z-10 flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-slate-900"
        >
          <X className="h-4 w-4" />
        </button>
        <SidebarContent onNavigate={() => setSidebarOpen(false)} />
      </aside>

      {/* Desktop collapsible sidebar */}
      <aside
        className={cn(
          'hidden shrink-0 transition-[width] duration-200 ease-out lg:flex lg:flex-col',
          collapsed ? 'w-[72px]' : 'w-64',
        )}
      >
        <SidebarContent isCompact={collapsed} />
      </aside>

      {/* Main content area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Sticky top header */}
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200/80 bg-white/95 px-3 backdrop-blur-sm sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open Cash Management navigation"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200/80 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-900 lg:flex"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>

            {/* Breadcrumbs */}
            <div className="flex min-w-0 items-center gap-1.5 text-xs sm:text-[13px]">
              <Link
                href="/cash-management"
                className="hidden truncate font-medium text-slate-500 hover:text-slate-900 sm:inline"
              >
                Cash Management
              </Link>
              <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-slate-300 sm:block" />
              <span className="truncate font-semibold text-slate-900">
                {activeBreadcrumb.name}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            <span
              role="status"
              aria-live="polite"
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium',
                isOnline
                  ? 'border-emerald-200/80 bg-emerald-50 text-emerald-700'
                  : 'border-amber-200 bg-amber-50 text-amber-800',
              )}
            >
              {isOnline ? (
                <>
                  <Wifi className="h-3 w-3" aria-hidden="true" />
                  <span className="hidden sm:inline">Online</span>
                </>
              ) : (
                <>
                  <WifiOff className="h-3 w-3" aria-hidden="true" />
                  <span>Offline</span>
                </>
              )}
            </span>

            {hasMultipleProperties && (
              <PropertySelector onMultiplePropertiesChange={setHasMultipleProperties} />
            )}

            <AppSwitcher enabledModules={enabledModules} />
          </div>
        </header>

        {/* Scrollable page body */}
        <main className="flex-1 overflow-y-auto overflow-x-hidden bg-[#f6f7f9] pb-20 lg:pb-0">
          {!hasMultipleProperties && (
            <div className="hidden">
              <PropertySelector onMultiplePropertiesChange={setHasMultipleProperties} />
            </div>
          )}
          {children}
        </main>

        {/* Purpose-built mobile bottom navigation */}
        <nav
          aria-label="Mobile Cash Management quick navigation"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm lg:hidden"
        >
          <div className="grid grid-cols-5">
            {MOBILE_BOTTOM_NAV.map((item) => {
              const Icon = item.icon;
              const active = isRouteActive(pathname, item.href, item.exact);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-medium transition-colors',
                    active ? 'text-slate-900' : 'text-slate-400 hover:text-slate-700',
                  )}
                >
                  <span
                    className={cn(
                      'flex h-7 w-10 items-center justify-center rounded-full transition-colors',
                      active ? 'bg-slate-900 text-white' : '',
                    )}
                  >
                    <Icon className="h-4 w-4" strokeWidth={active ? 2 : 1.75} />
                  </span>
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}
