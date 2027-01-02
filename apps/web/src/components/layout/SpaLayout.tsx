'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  Camera,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Coins,
  CreditCard,
  DoorOpen,
  Flower2,
  Gift,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Menu,
  MessageCircle,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Package,
  QrCode,
  Receipt,
  Search,
  Settings,
  Shield,
  ShoppingBag,
  Sparkles,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useLogout } from '@/hooks/useLogout';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { AppSwitcher } from '@/components/layout/AppSwitcher';
import { WorkspaceSyncPill } from '@/components/desktop/WorkspaceSyncPill';
import {
  SpaCommandSearchModal,
  type SpaCommandNavItem,
} from '@/components/spa/admin/SpaCommandSearchModal';
import {
  SpaNotificationDrawer,
  type SpaOperationalAlert,
} from '@/components/spa/admin/SpaNotificationDrawer';
import { SpaWorkspaceSwitcher } from '@/components/spa/workspaces/SpaWorkspaceSwitcher';
import { SpaRouteLoadingGate } from '@/components/spa/SpaRouteLoadingGate';
import { useOfflineLicenseGuard } from '@/lib/auth/useOfflineLicenseGuard';
import { usePropertySuspensionGuard } from '@/lib/auth/usePropertySuspensionGuard';
import { WorkspaceAccessBlockedScreen } from '@/components/shared/WorkspaceAccessBlockedScreen';
import {
  resolveSpaDesktopPostLoginRoute,
  resolveSpaWorkspaceAccess,
} from '@/lib/spa/workspace-access';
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
const SIDEBAR_COLLAPSED_KEY = 'lodgecore_spa_sidebar_collapsed';
const ALERTS_READ_KEY = 'lodgecore_spa_alerts_read_v1';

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
        name: 'Therapist Requests',
        href: '/spa/therapist-requests',
        icon: ClipboardCheck,
        caps: ['spa.therapists.manage'],
        roles: [...MANAGER_ROLES],
        phaseReady: true,
      },
    ],
  },
  {
    section: 'Operations & Clients',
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
        name: 'Therapists & Specialists',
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
        roles: [...MANAGER_ROLES, 'SPA_RECEPTIONIST', 'SPA_FRONT_DESK'],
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
        name: 'Customers (CRM)',
        href: '/spa/customers',
        icon: Users,
        caps: ['spa.appointments.view', 'spa.pos.operate'],
        roles: [...MANAGER_ROLES, 'SPA_RECEPTIONIST', 'SPA_FRONT_DESK', 'SPA_CASHIER'],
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
    ],
  },
  {
    section: 'Sales & Inventory',
    items: [
      {
        name: 'Inventory & Retail',
        href: '/spa/inventory',
        icon: Package,
        caps: ['spa.inventory.manage'],
        roles: [...MANAGER_ROLES, 'SPA_STOCK_KEEPER'],
        phaseReady: true,
      },
      {
        name: 'Packages & Memberships',
        href: '/spa/memberships',
        icon: ShoppingBag,
        caps: ['spa.pos.operate', 'spa.appointments.manage'],
        roles: [...MANAGER_ROLES, 'SPA_FRONT_DESK', 'SPA_RECEPTIONIST', 'SPA_CASHIER'],
        requiresModule: 'MODULE_SPA_PACKAGES',
        phaseReady: true,
      },
      {
        name: 'E-Gift Cards',
        href: '/spa/gift-cards',
        icon: CreditCard,
        caps: ['spa.pos.operate', 'spa.appointments.manage', 'spa.settings.manage'],
        roles: [...MANAGER_ROLES, 'SPA_FRONT_DESK', 'SPA_RECEPTIONIST', 'SPA_CASHIER'],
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
    section: 'Mobile Spa Ops',
    items: [
      {
        name: 'Ops Hub',
        href: '/spa/mobile-dispatch',
        icon: LayoutDashboard,
        caps: ['spa.commissions.view', 'spa.commissions.approve', 'spa.therapists.manage'],
        roles: [...MANAGER_ROLES],
        requiresModule: 'MODULE_SPA_MOBILE_DISPATCH',
        phaseReady: true,
      },
      {
        name: 'Applications',
        href: '/spa/mobile-dispatch/applications',
        icon: UserCheck,
        caps: ['spa.therapists.manage', 'spa.commissions.approve'],
        roles: [...MANAGER_ROLES],
        requiresModule: 'MODULE_SPA_MOBILE_DISPATCH',
        phaseReady: true,
      },
      {
        name: 'Commissions & Payouts',
        href: '/spa/mobile-dispatch/commissions',
        icon: Coins,
        caps: ['spa.commissions.view', 'spa.commissions.approve'],
        roles: [...MANAGER_ROLES],
        requiresModule: 'MODULE_SPA_MOBILE_DISPATCH',
        phaseReady: true,
      },
      {
        name: 'Safety & Inquiries',
        href: '/spa/mobile-dispatch/alerts',
        icon: AlertTriangle,
        caps: ['spa.commissions.view', 'spa.therapists.manage', 'spa.settings.manage'],
        roles: [...MANAGER_ROLES],
        requiresModule: 'MODULE_SPA_MOBILE_DISPATCH',
        phaseReady: true,
      },
    ],
  },
  {
    section: 'Finance & Admin',
    items: [
      {
        name: 'Commissions & Payroll',
        href: '/spa/commissions',
        icon: Wallet,
        caps: ['spa.commissions.view', 'spa.commissions.approve'],
        roles: [...MANAGER_ROLES],
        requiresModule: 'MODULE_SPA_COMMISSIONS',
        phaseReady: true,
      },
      {
        name: 'Shift Reviews',
        href: '/spa/shifts',
        icon: ClipboardCheck,
        caps: ['spa.reports.view', 'spa.settings.manage', 'spa.pos.refund', 'ACCESS_ACCOUNTING'],
        roles: [...MANAGER_ROLES, 'SPA_SUPERVISOR', 'ACCOUNTANT', 'FINANCE_MANAGER'],
        phaseReady: true,
      },
      {
        name: 'Operating Expenses',
        href: '/spa/expenses',
        icon: Receipt,
        caps: ['spa.reports.view', 'spa.settings.manage', 'ACCESS_ACCOUNTING'],
        roles: [...MANAGER_ROLES, 'ACCOUNTANT', 'FINANCE_MANAGER'],
        phaseReady: true,
      },
      {
        name: 'Reports & Analytics',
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

function formatPageLabel(pathname: string): string {
  if (pathname === '/spa') return 'Dashboard';
  if (pathname.includes('/consultations/') && pathname.endsWith('/room')) return 'Consultation Room';
  return pathname
    .replace(/^\/spa\/?/, '')
    .split('/')[0]
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatRoleBadge(role: string): string {
  if (!role) return 'Staff';
  return role
    .replace(/^SPA_/, '')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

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
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [alerts, setAlerts] = useState<SpaOperationalAlert[]>([]);
  const [readAlertIds, setReadAlertIds] = useState<string[]>([]);
  const [resolvedMode, setResolvedMode] = useState<'STANDALONE' | 'HOTEL_INTEGRATED'>(operatingMode);
  const [isMobileOnly, setIsMobileOnly] = useState(false);
  const [locationLabel, setLocationLabel] = useState<string>('');
  const [pendingExpensesCount, setPendingExpensesCount] = useState(0);

  const pathname = usePathname() || '/spa';
  const router = useRouter();
  const logout = useLogout();
  const { data: session, status: sessionStatus } = useLodgeCoreSession();
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const spaPropertyId = (session?.user as any)?.propertyId ?? (session?.user as any)?.propertyIds?.[0] ?? null;
  const licenseGuard = useOfflineLicenseGuard(spaPropertyId);
  const suspensionGuard = usePropertySuspensionGuard(spaPropertyId);
  const [modeResolved, setModeResolved] = useState<boolean>(!isDesktopMode);
  const isPosRoute = false;

  useEffect(() => {
    setResolvedMode(operatingMode);
    if (!isDesktopMode) setModeResolved(true);
  }, [operatingMode, isDesktopMode]);

  useEffect(() => {
    if (isDesktopMode) return;
    let active = true;
    const loadCount = async () => {
      try {
        const res = await provider.spa.getExpenses({ status: 'PENDING_APPROVAL' });
        if (!active || res.error || !res.data) return;
        if (res.data.canApprove) {
          setPendingExpensesCount(Number(res.data.summary?.pendingCount ?? 0));
        }
      } catch {
        // Ignore badge fetch errors
      }
    };
    void loadCount();
    const timer = setInterval(() => void loadCount(), 60_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [provider, isDesktopMode, pathname]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(SIDEBAR_COLLAPSED_KEY);
      if (saved === '1') setSidebarCollapsed(true);
      const readRaw = localStorage.getItem(ALERTS_READ_KEY);
      if (readRaw) {
        const parsed = JSON.parse(readRaw);
        if (Array.isArray(parsed)) setReadAlertIds(parsed);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (isSpaDomain && typeof document !== 'undefined') {
      document.title = 'LodgeCore Spa & Wellness';
    }
  }, [isSpaDomain]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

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

    const access = resolveSpaWorkspaceAccess(sessionUser);
    const isFrontlineOnlyRole = [
      'RECEPTIONIST',
      'CASHIER',
      'POS_CASHIER',
      'SPA_RECEPTIONIST',
      'SPA_CASHIER',
    ].includes(roleUpper);

    if (!isFrontlineOnlyRole && access.canAccessAdmin) return null;

    const base = resolveSpaDesktopPostLoginRoute({
      role: sessionUser?.role,
      capabilities: sessionUser?.capabilities,
      terminalWorkspace: 'spa-pos',
    });

    if (pathname.startsWith('/spa/calendar')) {
      return base.workspaceId === 'spa-reception' ? '/spa-desk/calendar' : '/spa-pos/appointments';
    }
    if (pathname.startsWith('/spa/live')) {
      return base.workspaceId === 'spa-reception' ? '/spa-desk/live' : '/spa-pos/live';
    }
    if (pathname.startsWith('/spa/consultations')) {
      return base.workspaceId === 'spa-reception' ? '/spa-desk/consultations' : '/spa-pos/consultations';
    }
    if (pathname.startsWith('/spa/customers')) {
      return base.workspaceId === 'spa-reception' ? '/spa-desk/customers' : '/spa-pos/customers';
    }
    return base.href;
  }, [isDesktopMode, sessionStatus, session?.user, pathname]);

  useEffect(() => {
    if (isDesktopMode && sessionStatus === 'unauthenticated') {
      const next = pathname.startsWith('/spa') ? `?next=${encodeURIComponent(pathname)}` : '';
      router.push(`/desktop/workspaces/spa-pos${next}`);
      return;
    }
    if (desktopFrontlineRedirect) {
      router.replace(desktopFrontlineRedirect);
    }
  }, [isDesktopMode, sessionStatus, pathname, router, desktopFrontlineRedirect]);

  // Fetch live alerts & branch name gently for notification centre & header
  const loadHeaderPulse = useCallback(async () => {
    const res = await provider.spa.getCommandCenter().catch(() => ({ data: null, error: null }));
    if (!res.data) return;
    if (res.data.operatingMode || (res.data as { isMobileOnly?: boolean }).isMobileOnly !== undefined) {
      if (res.data.operatingMode) setResolvedMode(res.data.operatingMode);
      setIsMobileOnly(
        Boolean((res.data as { isMobileOnly?: boolean }).isMobileOnly) ||
          res.data.operatingMode === 'MOBILE_ONLY',
      );
      setModeResolved(true);
    }
    if (res.data.locations?.[0]?.name) setLocationLabel(res.data.locations[0].name);

    const nextAlerts: SpaOperationalAlert[] = [];
    const delayed = res.data.opsBoard?.delayedQueue?.length ?? 0;
    const awaitingCheckout = res.data.opsBoard?.awaitingCheckout?.length ?? 0;
    const waitingGuests = res.data.opsBoard?.counts?.waitingGuests ?? 0;
    const lowStock = res.data.kpis?.lowStockCount ?? 0;
    const expiring = res.data.kpis?.expiringBatchesCount ?? 0;
    const pendingConsults = res.data.kpis?.pendingConsultationsCount ?? 0;
    const outstanding = Number(res.data.kpis?.outstandingPaymentsTotal ?? 0);

    if (delayed > 0) {
      nextAlerts.push({
        id: `delayed-${delayed}`,
        category: 'APPOINTMENTS',
        severity: 'urgent',
        title: `${delayed} delayed arrival${delayed === 1 ? '' : 's'}`,
        description: 'Scheduled guests are overdue for check-in. Open Command Center or Calendar to follow up.',
        href: '/spa',
      });
    }
    if (awaitingCheckout > 0) {
      nextAlerts.push({
        id: `checkout-${awaitingCheckout}`,
        category: 'PAYMENTS',
        severity: 'warn',
        title: `${awaitingCheckout} completed treatment${awaitingCheckout === 1 ? '' : 's'} pending settlement`,
        description: 'View settlement status in read-only Spa Reports. Collection is handled in the cashier POS workspace.',
        href: '/spa/reports',
      });
    }
    if (waitingGuests > 0) {
      nextAlerts.push({
        id: `waiting-${waitingGuests}`,
        category: 'APPOINTMENTS',
        severity: 'info',
        title: `${waitingGuests} guest${waitingGuests === 1 ? '' : 's'} waiting in reception`,
        description: 'Check Live Operations to assign available therapists and start sessions.',
        href: '/spa/live',
      });
    }
    if (pendingConsults > 0) {
      nextAlerts.push({
        id: `consults-${pendingConsults}`,
        category: 'CONSULTATIONS',
        severity: 'info',
        title: `${pendingConsults} active or upcoming consultation${pendingConsults === 1 ? '' : 's'}`,
        description: 'Review specialist assignments and launch waiting rooms from Consultations.',
        href: '/spa/consultations',
      });
    }
    if (lowStock > 0 || expiring > 0) {
      nextAlerts.push({
        id: `stock-${lowStock}-${expiring}`,
        category: 'INVENTORY',
        severity: lowStock > 0 ? 'warn' : 'info',
        title: `Inventory attention: ${lowStock} low stock · ${expiring} expiring lots`,
        description: 'Replenish retail and treatment consumables before stockouts disrupt bookings.',
        href: '/spa/inventory',
      });
    }
    if (outstanding > 0) {
      nextAlerts.push({
        id: `outstanding-${Math.round(outstanding)}`,
        category: 'PAYMENTS',
        severity: 'warn',
        title: `Outstanding balances: ₦${Math.round(outstanding).toLocaleString()}`,
        description: 'Unpaid or partially settled Spa POS orders require collection or reconciliation.',
        href: '/spa/reports',
      });
    }
    setAlerts(nextAlerts);
  }, [provider]);

  useEffect(() => {
    void loadHeaderPulse();
    const timer = setInterval(() => void loadHeaderPulse(), 60_000);
    return () => clearInterval(timer);
  }, [loadHeaderPulse]);

  function toggleSidebarCollapse() {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }

  function handleMarkAllAlertsRead() {
    const ids = alerts.map((a) => a.id);
    setReadAlertIds(ids);
    try {
      localStorage.setItem(ALERTS_READ_KEY, JSON.stringify(ids));
    } catch {
      // ignore
    }
  }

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
        if (!isDesktopMode && item.requiresModule && enabledModules.length > 0) {
          const hasRequiredModule =
            enabledModules.includes(item.requiresModule) ||
            (item.requiresModule === 'MODULE_SPA_MOBILE_DISPATCH' &&
              (isMobileOnly ||
                enabledModules.includes('MODULE_SPA_MOBILE_ONLY') ||
                enabledModules.includes('ADDON_SPA_MOBILE_DISPATCH')));
          if (!hasRequiredModule) return false;
        }
        if (isPrivileged || !role) return true;
        const matchesRole = Boolean(item.roles?.includes(role));
        const matchesCap = Boolean(item.caps?.some((cap) => capabilities.includes(cap)));
        return matchesRole || matchesCap;
      }),
    })).filter((group) => group.items.length > 0);
  }, [isDesktopMode, enabledModules, isMobileOnly, isPrivileged, role, capabilities]);

  const flatSearchItems: SpaCommandNavItem[] = useMemo(
    () =>
      visibleSections.flatMap((g) =>
        g.items
          .filter((i) => i.phaseReady !== false)
          .map((i) => ({ name: i.name, href: i.href, section: g.section, icon: i.icon })),
      ),
    [visibleSections],
  );

  const unreadAlerts = useMemo(() => {
    const readSet = new Set(readAlertIds);
    return alerts.filter((a) => !readSet.has(a.id)).length;
  }, [alerts, readAlertIds]);

  const activeHrefSet = useMemo(() => new Set(flatSearchItems.map((i) => i.href)), [flatSearchItems]);
  const canBook = activeHrefSet.has('/spa/calendar');
  const todayLabel = useMemo(
    () => new Date().toLocaleDateString('en-NG', { weekday: 'short', month: 'short', day: 'numeric' }),
    [],
  );

  function isActive(href: string) {
    if (href === '/spa' || href === '/spa/mobile-dispatch') return pathname === href;
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  const userInitials = useMemo(() => {
    const name = (user?.name || '').trim();
    if (!name) return 'SP';
    return name
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0])
      .join('')
      .toUpperCase();
  }, [user?.name]);

  const mobileQuickTabs = useMemo(() => {
    const tabs: Array<{ key: string; label: string; href: string; icon: React.ComponentType<{ className?: string }>; active: boolean }> = [];
    if (activeHrefSet.has('/spa')) {
      tabs.push({ key: 'HOME', label: 'Home', href: '/spa', icon: LayoutDashboard, active: pathname === '/spa' });
    }
    if (activeHrefSet.has('/spa/calendar')) {
      tabs.push({ key: 'CAL', label: 'Calendar', href: '/spa/calendar', icon: CalendarDays, active: isActive('/spa/calendar') });
    }
    if (activeHrefSet.has('/spa/live')) {
      tabs.push({ key: 'LIVE', label: 'Live', href: '/spa/live', icon: Activity, active: isActive('/spa/live') });
    }
    if (activeHrefSet.has('/spa/consultations')) {
      tabs.push({ key: 'CON', label: 'Consults', href: '/spa/consultations', icon: MessageCircle, active: isActive('/spa/consultations') });
    }
    return tabs.slice(0, 4);
  }, [activeHrefSet, pathname]);

  if (pathname === '/spa/therapist' || pathname.startsWith('/spa/therapist/')) {
    return <>{children}</>;
  }

  if (suspensionGuard.suspended) {
    return (
      <WorkspaceAccessBlockedScreen
        kind="property_suspended"
        workspaceLabel="LodgeCore Spa"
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
        workspaceLabel="LodgeCore Spa"
        expiresAt={licenseGuard.expiresAt}
        isOffline={isDesktopMode}
        onSignOut={() => void logout()}
      />
    );
  }

  if (desktopFrontlineRedirect) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#060d17] text-xs text-slate-400">
        Opening your Spa terminal workspace…
      </div>
    );
  }

  return (
    <div className="flex h-dvh bg-[#070e18] text-slate-100 overflow-hidden font-sans">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/65 backdrop-blur-sm lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Enterprise Sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex flex-col border-r border-white/[0.07] bg-[#0a1322] transition-all duration-200 lg:static lg:translate-x-0',
          sidebarCollapsed ? 'lg:w-[74px]' : 'w-[264px]',
          sidebarOpen ? 'translate-x-0 w-[272px]' : '-translate-x-full',
        )}
      >
        {/* Brand Header */}
        <div className={cn('flex h-16 shrink-0 items-center border-b border-white/[0.07]', sidebarCollapsed ? 'lg:justify-center lg:px-2 px-4 justify-between' : 'justify-between px-4')}>
          <Link href="/spa" className="flex min-w-0 items-center gap-3" onClick={() => setSidebarOpen(false)}>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#d894a3]/30 bg-gradient-to-br from-[#d894a3]/20 to-[#d4a853]/10 text-[#e8b4bf]">
              <Flower2 className="h-4.5 w-4.5" />
            </div>
            <div className={cn('min-w-0', sidebarCollapsed && 'lg:hidden')}>
              <p className="truncate text-sm font-semibold tracking-tight text-white">LodgeCore Spa</p>
              <p className="whitespace-normal break-words text-[10px] font-medium leading-tight text-slate-400">
                {locationLabel || 'Admin Console'}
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

        {/* Workspace Edition Badge */}
        <div className={cn('px-3 pt-3', sidebarCollapsed && 'lg:hidden')}>
          <div
            className={cn(
              'flex items-center gap-2 rounded-xl border px-3 py-2 text-[11px] font-medium',
              !modeResolved
                ? 'border-white/10 bg-white/[0.04] text-slate-300'
                : resolvedMode === 'HOTEL_INTEGRATED'
                  ? 'border-sky-400/20 bg-sky-500/[0.08] text-sky-200'
                  : 'border-[#d894a3]/25 bg-[#d894a3]/[0.08] text-[#ecc0ca]',
            )}
          >
            <Building2 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {!modeResolved
                ? 'Spa & Wellness'
                : resolvedMode === 'HOTEL_INTEGRATED'
                  ? 'Hotel PMS + Spa'
                  : 'Standalone Spa Edition'}
            </span>
          </div>
        </div>

        {/* Collapsible Navigation Groups */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-4">
          {visibleSections.map((group) => {
            const isExpanded = openGroups[group.section] !== false;
            return (
              <div key={group.section}>
                {!sidebarCollapsed ? (
                  <button
                    type="button"
                    onClick={() =>
                      setOpenGroups((prev) => ({
                        ...prev,
                        [group.section]: !isExpanded,
                      }))
                    }
                    className="mb-1.5 flex w-full items-center justify-between px-2.5 text-[10px] font-semibold uppercase tracking-[0.15em] text-slate-500 hover:text-slate-300 transition"
                  >
                    <span className="truncate">{group.section}</span>
                    {isExpanded ? (
                      <ChevronDown className="h-3 w-3 shrink-0" />
                    ) : (
                      <ChevronRight className="h-3 w-3 shrink-0" />
                    )}
                  </button>
                ) : (
                  <div className="mb-1.5 hidden h-px bg-white/[0.06] lg:block" />
                )}

                {(isExpanded || sidebarCollapsed) && (
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = isActive(item.href);
                      const ready = item.phaseReady !== false;
                      return (
                        <Link
                          key={item.href}
                          href={ready ? item.href : '#'}
                          onClick={(e) => {
                            if (!ready) e.preventDefault();
                            else setSidebarOpen(false);
                          }}
                          title={item.name}
                          className={cn(
                            'group relative flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] transition-colors',
                            sidebarCollapsed && 'lg:justify-center lg:px-0',
                            active
                              ? 'bg-[#d894a3]/14 text-white font-semibold ring-1 ring-[#d894a3]/30'
                              : ready
                                ? 'text-slate-300 hover:bg-white/[0.05] hover:text-white'
                                : 'text-slate-500 cursor-not-allowed opacity-60',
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
                          <span className={cn('truncate', sidebarCollapsed && 'lg:hidden')}>
                            {item.name}
                          </span>
                          {item.href === '/spa/expenses' && pendingExpensesCount > 0 && (
                            <span
                              className={cn(
                                'ml-auto shrink-0 rounded-full border border-amber-400/35 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold leading-none text-amber-200 tabular-nums',
                                sidebarCollapsed && 'lg:hidden',
                              )}
                            >
                              {pendingExpensesCount > 99 ? '99+' : pendingExpensesCount}
                            </span>
                          )}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* Bottom User / Switcher / Collapse Footer */}
        <div className="border-t border-white/[0.07] p-2.5 space-y-2">
          <div className={cn('flex items-center gap-2.5 rounded-xl bg-white/[0.03] px-2.5 py-2', sidebarCollapsed && 'lg:justify-center lg:px-0')}>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#d894a3]/30 to-[#d4a853]/25 text-[11px] font-bold text-white">
              {userInitials}
            </span>
            <div className={cn('min-w-0 flex-1', sidebarCollapsed && 'lg:hidden')}>
              <p className="truncate text-xs font-semibold text-white">{user?.name || 'Spa Staff'}</p>
              <p className="truncate text-[10px] text-slate-400">{formatRoleBadge(role)}</p>
            </div>
          </div>

          <div className={cn('flex items-center gap-1.5', sidebarCollapsed ? 'lg:flex-col' : 'justify-between')}>
            <div className={cn('flex items-center gap-1', sidebarCollapsed && 'lg:hidden')}>
              {!isSpaDomain && enabledModules.length > 1 && <AppSwitcher enabledModules={enabledModules} />}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={toggleSidebarCollapse}
                title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                className="hidden h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] text-slate-400 hover:bg-white/[0.06] hover:text-white lg:inline-flex"
              >
                {sidebarCollapsed ? <PanelLeftOpen className="h-3.5 w-3.5" /> : <PanelLeftClose className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => logout()}
                title="Sign out"
                aria-label="Sign out"
                className={cn(
                  'inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-slate-300 hover:bg-white/[0.06] hover:text-white transition',
                  sidebarCollapsed && 'lg:w-8 lg:px-0',
                )}
              >
                <LogOut className="h-3.5 w-3.5 shrink-0" />
                <span className={cn(sidebarCollapsed && 'lg:hidden')}>Sign out</span>
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
        {/* Top Enterprise Header */}
        <header className="flex min-h-16 shrink-0 items-center justify-between gap-2 border-b border-white/[0.07] bg-[#0a1322]/90 px-3 py-2.5 sm:px-5 lg:px-6 backdrop-blur-xl">
          <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="shrink-0 rounded-xl border border-white/[0.1] p-2 text-slate-300 hover:bg-white/[0.06] lg:hidden"
              aria-label="Open Spa navigation"
            >
              <Menu className="h-4.5 w-4.5" />
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[10px] font-medium text-slate-400">
                <span className="hidden sm:inline">Spa Management</span>
                <span className="hidden sm:inline text-slate-600">/</span>
                <span className="truncate font-semibold uppercase tracking-[0.12em] text-[#e2aeb9]">
                  {formatPageLabel(pathname)}
                </span>
              </div>
              <p className="whitespace-normal break-words text-xs font-semibold leading-snug text-white sm:text-sm">
                {locationLabel || 'LodgeCore Spa Admin'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {/* Global Search Trigger */}
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Open global search"
              className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.09] bg-white/[0.03] px-2.5 text-xs text-slate-400 transition hover:border-white/[0.18] hover:text-white sm:px-3"
            >
              <Search className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden md:inline">Search spa...</span>
              <kbd className="hidden rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[9px] font-mono text-slate-400 xl:inline">
                ⌘K
              </kbd>
            </button>

            {/* Business Date Pill */}
            <span className="hidden items-center gap-1.5 rounded-xl border border-white/[0.07] bg-white/[0.02] px-2.5 py-1.5 text-[11px] font-medium text-slate-300 md:inline-flex">
              <CalendarDays className="h-3.5 w-3.5 text-[#d4a853]" />
              {todayLabel}
            </span>

            {/* Notification Centre Trigger */}
            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label="Open operational notifications"
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.03] text-slate-300 transition hover:border-white/[0.18] hover:text-white"
            >
              <Bell className="h-4 w-4" />
              {unreadAlerts > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white ring-2 ring-[#0a1322]">
                  {unreadAlerts}
                </span>
              )}
            </button>

            {/* Quick Booking CTA */}
            {canBook && !isPosRoute && (
              <Link
                href="/spa/calendar"
                className="hidden items-center gap-1.5 rounded-xl bg-teal-500 px-3 py-2 text-xs font-semibold text-slate-950 transition hover:bg-teal-400 sm:inline-flex"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Booking</span>
              </Link>
            )}

            <SpaWorkspaceSwitcher
              current="admin"
              workspaces={resolveSpaWorkspaceAccess(session?.user as any).workspaces}
              isMobileOnly={isMobileOnly}
              compact
            />

            {isDesktopMode && <WorkspaceSyncPill workspaceId="spa-pos" />}
            {isDesktopMode && (
              <Link
                href="/desktop/workspaces"
                className="hidden items-center gap-1.5 rounded-xl border border-[#d894a3]/25 bg-[#d894a3]/10 px-2.5 py-2 text-xs font-semibold text-[#ecc0ca] hover:bg-[#d894a3]/20 sm:inline-flex"
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">Workspaces</span>
              </Link>
            )}
            {!isSpaDomain && enabledModules.length > 1 && (
              <Link
                href="/hub?pick=1"
                className="hidden rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.08] xl:inline-flex"
              >
                Hub
              </Link>
            )}
          </div>
        </header>

        {/* Scrollable Content Region */}
        <main
          className={cn(
            'w-full min-w-0 max-w-full flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-6 lg:p-7',
            !isPosRoute && 'pb-20 lg:pb-8',
          )}
        >
          <SpaRouteLoadingGate>{children}</SpaRouteLoadingGate>
        </main>

        {/* Mobile Bottom Quick Navigation (hidden on full-screen POS route) */}
        {!isPosRoute && mobileQuickTabs.length > 0 && (
          <nav
            aria-label="Spa quick mobile navigation"
            className="fixed inset-x-0 bottom-0 z-30 flex h-15 items-center justify-around border-t border-white/[0.08] bg-[#0a1322]/95 px-2 backdrop-blur-xl lg:hidden"
          >
            {mobileQuickTabs.map((t) => {
              const Icon = t.icon;
              return (
                <Link
                  key={t.key}
                  href={t.href}
                  className={cn(
                    'flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[10px] font-medium transition',
                    t.active ? 'text-[#e8b4bf]' : 'text-slate-400 hover:text-white',
                  )}
                >
                  <Icon className="h-4.5 w-4.5" />
                  <span className="truncate">{t.label}</span>
                </Link>
              );
            })}
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[10px] font-medium text-slate-400 hover:text-white"
            >
              <Menu className="h-4.5 w-4.5" />
              <span>Menu</span>
            </button>
          </nav>
        )}
      </div>

      {/* Global Search Modal */}
      <SpaCommandSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        navItems={flatSearchItems}
      />

      {/* Operational Notifications Drawer */}
      <SpaNotificationDrawer
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        alerts={alerts}
        readIds={readAlertIds}
        onMarkAllRead={handleMarkAllAlertsRead}
      />
    </div>
  );
}
