'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  BarChart3,
  CalendarDays,
  CreditCard,
  DoorOpen,
  Flower2,
  Gift,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Menu,
  Package,
  Settings,
  Shield,
  ShoppingBag,
  Sparkles,
  UserCheck,
  MessageCircle,
  Users,
  Wallet,
  X,
  Building2,
  QrCode,
} from 'lucide-react';
import { useLogout } from '@/hooks/useLogout';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { AppSwitcher } from '@/components/layout/AppSwitcher';
import { WorkspaceSyncPill } from '@/components/desktop/WorkspaceSyncPill';
import { cn } from '@/lib/utils';

type NavItem = {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  caps?: readonly string[];
  roles?: readonly string[];
  requiresModule?: string;
  phaseReady?: boolean;
};

type NavSection = {
  section: string;
  items: NavItem[];
};

const MANAGER_ROLES = ['CEO', 'SUPER_ADMIN', 'GENERAL_MANAGER', 'MANAGER', 'ADMIN', 'DIRECTOR', 'SPA_MANAGER'];

const SPA_NAV: NavSection[] = [
  {
    section: 'Overview',
    items: [
      {
        name: 'Command Center',
        href: '/spa',
        icon: LayoutDashboard,
        caps: ['ACCESS_SPA', 'spa.dashboard.view'],
        roles: [...MANAGER_ROLES, 'SPA_FRONT_DESK', 'SPA_RECEPTIONIST'],
        phaseReady: true,
      },
      {
        name: 'Appointment Calendar',
        href: '/spa/calendar',
        icon: CalendarDays,
        caps: ['spa.appointments.view', 'spa.appointments.manage'],
        roles: [...MANAGER_ROLES, 'SPA_RECEPTIONIST', 'SPA_FRONT_DESK'],
        phaseReady: true,
      },
      {
        name: 'Live Operations',
        href: '/spa/live',
        icon: Activity,
        caps: ['spa.dashboard.view', 'spa.appointments.view'],
        roles: [...MANAGER_ROLES, 'SPA_RECEPTIONIST', 'SPA_FRONT_DESK'],
        phaseReady: true,
      },
      {
        name: 'My Schedule',
        href: '/spa/my-schedule',
        icon: UserCheck,
        caps: ['spa.sessions.execute'],
        roles: ['SPA_THERAPIST'],
        phaseReady: true,
      },
    ],
  },
  {
    section: 'Spa Management',
    items: [
      {
        name: 'Treatments & Services',
        href: '/spa/services',
        icon: Sparkles,
        caps: ['spa.services.manage', 'spa.appointments.view'],
        roles: [...MANAGER_ROLES, 'SPA_RECEPTIONIST', 'SPA_FRONT_DESK'],
        phaseReady: true,
      },
      {
        name: 'Therapists & Staff',
        href: '/spa/therapists',
        icon: UserCheck,
        caps: ['spa.therapists.manage', 'spa.appointments.view'],
        roles: [...MANAGER_ROLES, 'SPA_RECEPTIONIST', 'SPA_FRONT_DESK'],
        phaseReady: true,
      },
      {
        name: 'Consultations',
        href: '/spa/consultations',
        icon: MessageCircle,
        caps: ['spa.appointments.view'],
        roles: [...MANAGER_ROLES, 'SPA_RECEPTIONIST', 'SPA_FRONT_DESK', 'SPA_THERAPIST'],
        phaseReady: true,
      },
      {
        name: 'Staff & Access',
        href: '/spa/team',
        icon: Shield,
        caps: ['spa.settings.manage'],
        roles: [...MANAGER_ROLES],
        phaseReady: true,
      },
      {
        name: 'Rooms & Equipment',
        href: '/spa/rooms',
        icon: DoorOpen,
        caps: ['spa.rooms.manage', 'spa.appointments.view'],
        roles: [...MANAGER_ROLES, 'SPA_RECEPTIONIST', 'SPA_FRONT_DESK'],
        phaseReady: true,
      },
      {
        name: 'Customers',
        href: '/spa/customers',
        icon: Users,
        caps: ['spa.appointments.view', 'spa.pos.operate'],
        roles: [...MANAGER_ROLES, 'SPA_RECEPTIONIST', 'SPA_FRONT_DESK', 'SPA_CASHIER'],
        phaseReady: true,
      },
    ],
  },
  {
    section: 'Sales & Inventory',
    items: [
      {
        name: 'Spa POS',
        href: '/spa/pos',
        icon: CreditCard,
        caps: ['spa.pos.operate', 'ACCESS_POS'],
        roles: [...MANAGER_ROLES, 'SPA_CASHIER', 'SPA_FRONT_DESK'],
        phaseReady: true,
      },
      {
        name: 'Inventory & Retail',
        href: '/spa/inventory',
        icon: Package,
        caps: ['spa.inventory.manage'],
        roles: [...MANAGER_ROLES, 'SPA_STOCK_KEEPER'],
        phaseReady: true,
      },
      {
        name: 'Memberships & Packages',
        href: '/spa/memberships',
        icon: ShoppingBag,
        caps: ['spa.pos.operate', 'spa.appointments.manage'],
        roles: [...MANAGER_ROLES, 'SPA_FRONT_DESK', 'SPA_RECEPTIONIST', 'SPA_CASHIER'],
        requiresModule: 'MODULE_SPA_PACKAGES',
        phaseReady: true,
      },
      {
        name: 'Rewards & Loyalty',
        href: '/spa/loyalty',
        icon: Gift,
        caps: ['spa.settings.manage', 'spa.reports.view'],
        roles: [...MANAGER_ROLES],
        phaseReady: true,
      },
    ],
  },
  {
    section: 'Finance & Admin',
    items: [
      {
        name: 'Commissions',
        href: '/spa/commissions',
        icon: Wallet,
        caps: ['spa.commissions.view', 'spa.commissions.approve'],
        roles: [...MANAGER_ROLES, 'SPA_THERAPIST'],
        requiresModule: 'MODULE_SPA_COMMISSIONS',
        phaseReady: true,
      },
      {
        name: 'Reports & Accounting',
        href: '/spa/reports',
        icon: BarChart3,
        caps: ['spa.reports.view', 'ACCESS_ACCOUNTING'],
        roles: [...MANAGER_ROLES, 'ACCOUNTANT'],
        phaseReady: true,
      },
      {
        name: 'In-Spa QR Menus',
        href: '/spa/qr',
        icon: QrCode,
        caps: ['spa.settings.manage'],
        roles: [...MANAGER_ROLES],
        requiresModule: 'MODULE_SPA_ONLINE_BOOKING',
        phaseReady: true,
      },
      {
        name: 'Locations & Settings',
        href: '/spa/settings',
        icon: Settings,
        caps: ['spa.settings.manage'],
        roles: [...MANAGER_ROLES],
        phaseReady: true,
      },
    ],
  },
];

export function SpaLayout({
  children,
  enabledModules = [],
  operatingMode = 'STANDALONE',
  isSpaDomain = false,
}: {
  children: React.ReactNode;
  enabledModules?: readonly string[];
  operatingMode?: 'STANDALONE' | 'HOTEL_INTEGRATED';
  isSpaDomain?: boolean;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [resolvedMode, setResolvedMode] = useState<'STANDALONE' | 'HOTEL_INTEGRATED'>(operatingMode);
  const pathname = usePathname();
  const router = useRouter();
  const logout = useLogout();
  const { data: session, status: sessionStatus } = useLodgeCoreSession();
  const { provider, isDesktopMode } = useLodgeCoreProvider();

  useEffect(() => {
    setResolvedMode(operatingMode);
  }, [operatingMode]);

  useEffect(() => {
    if (isSpaDomain && typeof document !== 'undefined') {
      document.title = 'LodgeCore Spa & Wellness';
    }
  }, [isSpaDomain]);

  useEffect(() => {
    if (isDesktopMode && sessionStatus === 'unauthenticated') {
      const next = pathname && pathname.startsWith('/spa') ? `?next=${encodeURIComponent(pathname)}` : '';
      router.push(`/desktop/workspaces/spa-pos${next}`);
    }
  }, [isDesktopMode, sessionStatus, pathname, router]);

  useEffect(() => {
    if (!isDesktopMode) return;
    let mounted = true;
    provider.spa
      .getSnapshot()
      .then((res) => {
        if (mounted && res.data?.operatingMode) {
          setResolvedMode(res.data.operatingMode);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [isDesktopMode, provider]);

  const user = session?.user as
    | { name?: string | null; role?: string | null; capabilities?: string[]; isSuperAdmin?: boolean; isLodgeCoreAdmin?: boolean }
    | undefined;

  const role = String(user?.role || '').toUpperCase();
  const capabilities = user?.capabilities ?? [];
  const isPrivileged = Boolean(user?.isSuperAdmin || user?.isLodgeCoreAdmin || MANAGER_ROLES.includes(role));

  const visibleSections = useMemo(() => {
    return SPA_NAV.map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (!isDesktopMode && item.requiresModule && enabledModules.length > 0 && !enabledModules.includes(item.requiresModule)) {
          return false;
        }
        if (isPrivileged || !role) return true;
        const matchesRole = Boolean(item.roles?.includes(role));
        const matchesCap = Boolean(item.caps?.some((cap) => capabilities.includes(cap)));
        return matchesRole || matchesCap;
      }),
    })).filter((group) => group.items.length > 0);
  }, [isDesktopMode, enabledModules, isPrivileged, role, capabilities]);

  function isActive(href: string) {
    if (href === '/spa') return pathname === '/spa';
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  return (
    <div className="flex h-screen bg-[#08101c] text-slate-100 overflow-hidden font-sans">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-68 flex-col border-r border-white/[0.08] bg-[#0b1525] transition-transform duration-200 lg:static lg:translate-x-0',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <Link href="/spa" className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/15 border border-rose-400/30 text-rose-300">
              <Flower2 className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold tracking-tight text-white">LodgeCore Spa</p>
              <p className="text-[11px] text-slate-400 truncate max-w-[140px]">
                {user?.name ?? 'Wellness Workspace'}
              </p>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-white lg:hidden"
            aria-label="Close Spa navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="px-4 pt-3">
          <div
            className={cn(
              'flex items-center gap-2 rounded-xl border px-3 py-2 text-[11px] font-medium',
              resolvedMode === 'HOTEL_INTEGRATED'
                ? 'border-indigo-400/25 bg-indigo-500/10 text-indigo-200'
                : 'border-rose-400/25 bg-rose-500/10 text-rose-200',
            )}
          >
            <Building2 className="h-3.5 w-3.5 shrink-0" />
            <span>
              {resolvedMode === 'HOTEL_INTEGRATED' ? 'Hotel PMS + Spa Integrated' : 'Standalone Spa Edition'}
            </span>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {visibleSections.map((group) => (
            <div key={group.section}>
              <p className="px-3 mb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">
                {group.section}
              </p>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = isActive(item.href);
                  const ready = item.phaseReady === true;
                  return (
                    <Link
                      key={item.href}
                      href={ready ? item.href : '#'}
                      onClick={(e) => {
                        if (!ready) e.preventDefault();
                        else setSidebarOpen(false);
                      }}
                      className={cn(
                        'flex items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-sm transition-colors',
                        active
                          ? 'bg-rose-500/15 text-rose-200 border border-rose-400/30 font-semibold'
                          : ready
                            ? 'text-slate-300 hover:bg-white/[0.05] hover:text-white'
                            : 'text-slate-500 cursor-not-allowed opacity-65',
                      )}
                      title={ready ? item.name : `${item.name} (Scheduled in upcoming phase)`}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{item.name}</span>
                      </span>
                      {!ready && (
                        <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[9px] uppercase tracking-wider text-slate-400">
                          Soon
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-white/[0.08] p-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {!isSpaDomain && enabledModules.length > 1 && <AppSwitcher enabledModules={enabledModules} />}
          </div>
          <button
            type="button"
            onClick={() => logout()}
            className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.06] hover:text-white transition"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <header className="flex h-15 shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#0b1525]/90 px-4 sm:px-6 backdrop-blur-xl">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-xl border border-white/10 p-2 text-slate-300 hover:bg-white/[0.06] lg:hidden"
              aria-label="Open Spa navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-rose-300">
                Spa &amp; Wellness Management
              </p>
              <p className="truncate text-sm font-semibold text-white">
                {pathname === '/spa'
                  ? 'Command Center & Setup'
                  : pathname.replace('/spa/', '').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isDesktopMode && <WorkspaceSyncPill workspaceId="spa-pos" />}
            {isDesktopMode && (
              <Link
                href="/desktop/workspaces"
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/25 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/20"
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                Workspaces
              </Link>
            )}
            {!isSpaDomain && enabledModules.length > 1 && (
              <Link
                href="/hub?pick=1"
                className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/[0.08]"
              >
                Workspace Hub
              </Link>
            )}
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">{children}</div>
      </main>
    </div>
  );
}
