'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  Award,
  Bell,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Clock,
  ClipboardList,
  Flower2,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sparkles,
  UserCircle2,
  Users,
  Video,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useLogout } from '@/hooks/useLogout';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { WorkspaceSyncPill } from '@/components/desktop/WorkspaceSyncPill';
import { SpaRouteLoadingGate } from '@/components/spa/SpaRouteLoadingGate';
import { WorkspaceAccessGate } from '@/components/shared/WorkspaceAccessGate';
import { resolveSpaDesktopPostLoginRoute } from '@/lib/spa/workspace-access';
import { cn } from '@/lib/utils';

type TherapistNavItem = {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  consultantOnly?: boolean;
  ready?: boolean;
};

type TherapistNavGroup = {
  section: string;
  items: TherapistNavItem[];
};

const SIDEBAR_KEY = 'lodgecore_spa_therapist_sidebar_collapsed';

const THERAPIST_NAV: TherapistNavGroup[] = [
  {
    section: 'Workspace',
    items: [
      { name: 'Dashboard', href: '/spa/therapist', icon: LayoutDashboard, ready: true },
      { name: 'My Schedule', href: '/spa/therapist/schedule', icon: CalendarDays, ready: true },
      { name: 'My Appointments', href: '/spa/therapist/appointments', icon: ClipboardList, ready: true },
      { name: "Today's Treatments", href: '/spa/therapist/treatments', icon: Sparkles, ready: true },
      { name: 'Active Sessions', href: '/spa/therapist/sessions', icon: Activity, ready: true },
    ],
  },
  {
    section: 'Client Care',
    items: [
      { name: 'My Clients', href: '/spa/therapist/clients', icon: Users, ready: true },
      { name: 'Treatment History', href: '/spa/therapist/history', icon: History, ready: true },
      { name: 'Consultations', href: '/spa/therapist/consultations', icon: Video, consultantOnly: true, ready: true },
    ],
  },
  {
    section: 'Personal',
    items: [
      { name: 'My Availability', href: '/spa/therapist/availability', icon: Clock, ready: true },
      { name: 'My Performance', href: '/spa/therapist/performance', icon: Award, ready: true },
      { name: 'Notifications', href: '/spa/therapist/notifications', icon: Bell, ready: true },
      { name: 'My Profile', href: '/spa/therapist/profile', icon: UserCircle2, ready: true },
      { name: 'Settings', href: '/spa/therapist/settings', icon: Settings, ready: true },
    ],
  },
];

export type SpaTherapistShellProps = {
  children: React.ReactNode;
  practitionerName?: string | null;
  locationName?: string | null;
  operatingMode?: 'STANDALONE' | 'HOTEL_INTEGRATED';
  canAccessConsultations?: boolean;
  isConsultant?: boolean;
  acceptingWalkIns?: boolean;
};

function formatPageTitle(pathname: string): string {
  if (pathname === '/spa/therapist') return 'Dashboard';
  const slug = pathname.replace(/^\/spa\/therapist\/?/, '').split('/')[0] || 'Dashboard';
  return slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function SpaTherapistShell({
  children,
  practitionerName,
  locationName,
  operatingMode = 'STANDALONE',
  canAccessConsultations = false,
  isConsultant = false,
  acceptingWalkIns = true,
}: SpaTherapistShellProps) {
  const pathname = usePathname() || '/spa/therapist';
  const router = useRouter();
  const logout = useLogout();
  const { data: session, status: sessionStatus } = useLodgeCoreSession();
  const { isOnline, isDesktopMode } = useLodgeCoreProvider();

  const desktopFrontlineRedirect = useMemo(() => {
    if (!isDesktopMode || sessionStatus !== 'authenticated') return null;
    const sessionUser = session?.user as
      | {
          role?: string | null;
          capabilities?: string[] | null;
          isSuperAdmin?: boolean;
          isLodgeCoreAdmin?: boolean;
        }
      | undefined;
    const roleUpper = String(sessionUser?.role || '').toUpperCase();
    const isAdminFlag = Boolean(sessionUser?.isSuperAdmin || sessionUser?.isLodgeCoreAdmin);
    if (isAdminFlag) return null;

    const isFrontlineOnlyRole = [
      'RECEPTIONIST',
      'CASHIER',
      'POS_CASHIER',
      'SPA_RECEPTIONIST',
      'SPA_CASHIER',
    ].includes(roleUpper);

    if (!isFrontlineOnlyRole) return null;

    return resolveSpaDesktopPostLoginRoute({
      role: sessionUser?.role,
      capabilities: sessionUser?.capabilities,
      terminalWorkspace: 'spa-pos',
    }).href;
  }, [isDesktopMode, sessionStatus, session?.user]);

  useEffect(() => {
    if (desktopFrontlineRedirect) {
      router.replace(desktopFrontlineRedirect);
    }
  }, [desktopFrontlineRedirect, router]);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem(SIDEBAR_KEY) === '1') setCollapsed(true);
    } catch {
      // ignore storage access errors
    }
  }, []);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_KEY, next ? '1' : '0');
      } catch {
        // ignore storage access errors
      }
      return next;
    });
  }

  const displayName = practitionerName || (session?.user?.name as string | undefined) || 'Practitioner';
  const initials = useMemo(() => {
    return displayName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toUpperCase() || 'PR';
  }, [displayName]);

  const visibleGroups = useMemo(() => {
    return THERAPIST_NAV.map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (item.consultantOnly && !canAccessConsultations) return false;
        return true;
      }),
    })).filter((g) => g.items.length > 0);
  }, [canAccessConsultations]);

  function isActive(href: string) {
    if (href === '/spa/therapist') return pathname === '/spa/therapist';
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  const todayLabel = useMemo(
    () => new Date().toLocaleDateString('en-NG', { weekday: 'short', month: 'short', day: 'numeric' }),
    [],
  );

  if (desktopFrontlineRedirect) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#060d17] text-xs text-slate-400">
        Opening your Spa terminal workspace…
      </div>
    );
  }

  return (
    <WorkspaceAccessGate workspaceLabel="Spa Therapist Portal">
    <div className="flex h-dvh overflow-hidden bg-[#070e18] font-sans text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/65 backdrop-blur-sm lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Dedicated Therapist Sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex flex-col border-r border-white/[0.07] bg-[#0a1322] transition-all duration-200 lg:static lg:translate-x-0',
          collapsed ? 'lg:w-[74px]' : 'w-[264px]',
          sidebarOpen ? 'w-[272px] translate-x-0' : '-translate-x-full',
        )}
      >
        {/* Brand */}
        <div
          className={cn(
            'flex h-16 shrink-0 items-center border-b border-white/[0.07]',
            collapsed ? 'justify-between px-4 lg:justify-center lg:px-2' : 'justify-between px-4',
          )}
        >
          <Link
            href="/spa/therapist"
            onClick={() => setSidebarOpen(false)}
            className="flex min-w-0 items-center gap-3"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#d894a3]/30 bg-gradient-to-br from-[#d894a3]/20 to-[#d4a853]/10 text-[#e8b4bf]">
              <Flower2 className="h-4.5 w-4.5" />
            </div>
            <div className={cn('min-w-0', collapsed && 'lg:hidden')}>
              <p className="truncate text-sm font-semibold tracking-tight text-white">LodgeCore Spa</p>
              <p className="truncate text-[10px] font-medium text-[#e2aeb9]">Practitioner Workspace</p>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-white lg:hidden"
            aria-label="Close practitioner navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Workspace Status Badge */}
        <div className={cn('px-3 pt-3', collapsed && 'lg:hidden')}>
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[11px] font-medium text-slate-200">
                {locationName || (operatingMode === 'HOTEL_INTEGRATED' ? 'Hotel PMS + Spa' : 'Spa Studio')}
              </span>
              <span
                className={cn(
                  'inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-semibold',
                  acceptingWalkIns
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-amber-500/15 text-amber-300',
                )}
              >
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    acceptingWalkIns ? 'bg-emerald-400' : 'bg-amber-400',
                  )}
                />
                {acceptingWalkIns ? 'Active' : 'Busy'}
              </span>
            </div>
            {isConsultant && canAccessConsultations && (
              <p className="mt-1 text-[10px] font-medium text-teal-300">
                Authorized Consultant
              </p>
            )}
          </div>
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 py-4" aria-label="Therapist navigation">
          {visibleGroups.map((group) => {
            const expanded = openGroups[group.section] !== false;
            return (
              <div key={group.section}>
                {!collapsed ? (
                  <button
                    type="button"
                    onClick={() =>
                      setOpenGroups((prev) => ({
                        ...prev,
                        [group.section]: !expanded,
                      }))
                    }
                    className="mb-1.5 flex w-full items-center justify-between px-2.5 text-[10px] font-semibold uppercase tracking-[0.15em] text-slate-500 transition hover:text-slate-300"
                  >
                    <span className="truncate">{group.section}</span>
                    {expanded ? (
                      <ChevronDown className="h-3 w-3 shrink-0" />
                    ) : (
                      <ChevronRight className="h-3 w-3 shrink-0" />
                    )}
                  </button>
                ) : (
                  <div className="mb-1.5 hidden h-px bg-white/[0.06] lg:block" />
                )}

                {(expanded || collapsed) && (
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = isActive(item.href);
                      const ready = item.ready !== false;
                      return ready ? (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => setSidebarOpen(false)}
                          title={item.name}
                          className={cn(
                            'group relative flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] transition-colors',
                            collapsed && 'lg:justify-center lg:px-0',
                            active
                              ? 'bg-[#d894a3]/14 font-semibold text-white ring-1 ring-[#d894a3]/30'
                              : 'text-slate-300 hover:bg-white/[0.05] hover:text-white',
                          )}
                        >
                          {active && (
                            <span
                              aria-hidden="true"
                              className="absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-[#d894a3]"
                            />
                          )}
                          <Icon
                            className={cn(
                              'h-4 w-4 shrink-0',
                              active ? 'text-[#e8b4bf]' : 'text-slate-400 group-hover:text-slate-200',
                            )}
                          />
                          <span className={cn('truncate', collapsed && 'lg:hidden')}>{item.name}</span>
                        </Link>
                      ) : (
                        <div
                          key={item.href}
                          title={`${item.name} (scheduled in next phase)`}
                          aria-disabled="true"
                          className={cn(
                            'flex cursor-not-allowed items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-[13px] text-slate-500 opacity-75',
                            collapsed && 'lg:justify-center lg:px-0',
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <Icon className="h-4 w-4 shrink-0 text-slate-500" />
                            <span className={cn('truncate', collapsed && 'lg:hidden')}>{item.name}</span>
                          </div>
                          <span
                            className={cn(
                              'shrink-0 rounded-full border border-white/[0.08] px-1.5 py-0.5 text-[9px] font-medium text-slate-500',
                              collapsed && 'lg:hidden',
                            )}
                          >
                            Next
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* Bottom Profile & Collapse */}
        <div className="space-y-2 border-t border-white/[0.07] p-2.5">
          <div
            className={cn(
              'flex items-center gap-2.5 rounded-xl bg-white/[0.03] px-2.5 py-2',
              collapsed && 'lg:justify-center lg:px-0',
            )}
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#d894a3]/30 to-[#d4a853]/25 text-[11px] font-bold text-white">
              {initials}
            </span>
            <div className={cn('min-w-0 flex-1', collapsed && 'lg:hidden')}>
              <p className="truncate text-xs font-semibold text-white">{displayName}</p>
              <p className="truncate text-[10px] text-slate-400">
                {isConsultant && canAccessConsultations ? 'Therapist · Consultant' : 'Therapist / Practitioner'}
              </p>
            </div>
          </div>

          <div className={cn('flex items-center gap-1.5', collapsed ? 'lg:flex-col' : 'justify-between')}>
            <button
              type="button"
              onClick={toggleCollapsed}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] text-slate-400 hover:bg-white/[0.06] hover:text-white lg:inline-flex"
            >
              {collapsed ? <PanelLeftOpen className="h-3.5 w-3.5" /> : <PanelLeftClose className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => logout()}
              title="Sign out"
              aria-label="Sign out"
              className={cn(
                'inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-slate-300 transition hover:bg-white/[0.06] hover:text-white',
                collapsed && 'lg:w-8 lg:flex-none lg:px-0',
              )}
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" />
              <span className={cn(collapsed && 'lg:hidden')}>Sign out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex min-h-16 shrink-0 items-center justify-between gap-2 border-b border-white/[0.07] bg-[#0a1322]/90 px-3 py-2.5 backdrop-blur-xl sm:px-5 lg:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="shrink-0 rounded-xl border border-white/[0.1] p-2 text-slate-300 hover:bg-white/[0.06] lg:hidden"
              aria-label="Open practitioner navigation"
            >
              <Menu className="h-4.5 w-4.5" />
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[10px] font-medium text-slate-400">
                <span className="hidden sm:inline">Practitioner Workspace</span>
                <span className="hidden text-slate-600 sm:inline">/</span>
                <span className="truncate font-semibold uppercase tracking-[0.12em] text-[#e2aeb9]">
                  {formatPageTitle(pathname)}
                </span>
              </div>
              <p className="truncate text-xs font-semibold text-white sm:text-sm">
                {displayName}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {/* Business Date */}
            <span className="hidden items-center gap-1.5 rounded-xl border border-white/[0.07] bg-white/[0.02] px-2.5 py-1.5 text-[11px] font-medium text-slate-300 md:inline-flex">
              <CalendarDays className="h-3.5 w-3.5 text-[#d4a853]" />
              {todayLabel}
            </span>

            {/* Connectivity Indicator */}
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium',
                isOnline
                  ? 'border-emerald-400/20 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-400/25 bg-amber-500/10 text-amber-300',
              )}
            >
              {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{isOnline ? 'Online' : 'Offline'}</span>
            </span>

            {isDesktopMode && <WorkspaceSyncPill workspaceId="spa-reception" />}

            {/* Account Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setProfileMenuOpen((v) => !v)}
                className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.09] bg-white/[0.03] px-2 text-xs text-slate-200 transition hover:border-white/[0.18]"
                aria-label="Open account menu"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#d894a3]/25 text-[10px] font-bold text-[#ecc0ca]">
                  {initials}
                </span>
                <ChevronDown className="hidden h-3.5 w-3.5 text-slate-400 sm:block" />
              </button>
              {profileMenuOpen && (
                <>
                  <button
                    type="button"
                    className="fixed inset-0 z-40 cursor-default"
                    aria-label="Close account menu"
                    onClick={() => setProfileMenuOpen(false)}
                  />
                  <div className="absolute right-0 z-50 mt-2 w-52 rounded-2xl border border-white/[0.09] bg-[#0c1624] p-1.5 shadow-2xl">
                    <div className="border-b border-white/[0.07] px-3 py-2">
                      <p className="truncate text-xs font-semibold text-white">{displayName}</p>
                      <p className="truncate text-[10px] text-slate-400">
                        {locationName || 'Spa Practitioner'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        logout();
                      }}
                      className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-rose-300 transition hover:bg-rose-500/10"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Sign out
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="w-full min-w-0 max-w-full flex-1 overflow-y-auto overflow-x-hidden p-4 pb-20 sm:p-6 lg:p-7 lg:pb-8">
          <SpaRouteLoadingGate>{children}</SpaRouteLoadingGate>
        </main>

        {/* Mobile Bottom Navigation */}
        <nav
          aria-label="Practitioner quick mobile navigation"
          className="fixed inset-x-0 bottom-0 z-30 flex h-15 items-center justify-around border-t border-white/[0.08] bg-[#0a1322]/95 px-2 backdrop-blur-xl lg:hidden"
        >
          <Link
            href="/spa/therapist"
            className={cn(
              'flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[10px] font-medium transition',
              pathname === '/spa/therapist' ? 'text-[#e8b4bf]' : 'text-slate-400 hover:text-white',
            )}
          >
            <LayoutDashboard className="h-4.5 w-4.5" />
            <span>Home</span>
          </Link>
          <Link
            href="/spa/therapist/schedule"
            className={cn(
              'flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[10px] font-medium transition',
              isActive('/spa/therapist/schedule') ? 'text-[#e8b4bf]' : 'text-slate-400 hover:text-white',
            )}
          >
            <CalendarDays className="h-4.5 w-4.5" />
            <span>Schedule</span>
          </Link>
          <Link
            href="/spa/therapist/appointments"
            className={cn(
              'flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[10px] font-medium transition',
              isActive('/spa/therapist/appointments') ? 'text-[#e8b4bf]' : 'text-slate-400 hover:text-white',
            )}
          >
            <ClipboardList className="h-4.5 w-4.5" />
            <span>Bookings</span>
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[10px] font-medium text-slate-400 hover:text-white"
          >
            <Menu className="h-4.5 w-4.5" />
            <span>Menu</span>
          </button>
        </nav>
      </div>
    </div>
    </WorkspaceAccessGate>
  );
}
