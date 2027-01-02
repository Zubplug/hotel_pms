'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import {
  MoonStar, Clock, FileText, LogOut, Activity,
  ShieldCheck, BedDouble, Scale, Wallet,
  X, ChevronRight, ChevronDown, Utensils, PanelLeftClose, PanelLeftOpen,
  CalendarDays, AlertTriangle, CheckCircle2, Menu, Wifi, WifiOff,
  ReceiptText, Building2, CreditCard,
} from 'lucide-react';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useSession } from 'next-auth/react';
import { useLogout } from '@/hooks/useLogout';
import { PropertySelector } from '@/components/properties/PropertySelector';
import { AppSwitcher } from '@/components/layout/AppSwitcher';
import { useProperty } from '@/components/PropertyProvider';
import { LodgeCoreMark } from '@/components/auth/LodgeCoreMark';
import { WorkspaceAccessGate } from '@/components/shared/WorkspaceAccessGate';

/* ─────────────────────────────────────────────────────────────────
 * Nav configuration — strictly mapped to existing routes
 * ───────────────────────────────────────────────────────────────── */
type NightAuditNavItem = {
  name: string;
  href: string;
  icon: React.ElementType;
  group: 'Workspace' | 'Controls' | 'Insights';
  description: string;
  module?: string;
};

const NIGHT_AUDIT_NAV: NightAuditNavItem[] = [
  { name: 'Audit Overview',         href: '/night-audit',                icon: MoonStar,    group: 'Workspace', description: 'Main night audit control center' },
  { name: 'Attention Queue',        href: '/night-audit/attention',      icon: ShieldCheck, group: 'Workspace', description: 'Resolve blockers and warnings' },
  { name: 'Audit History',          href: '/night-audit/history',        icon: Clock,       group: 'Workspace', description: 'Closed business dates and packages' },
  { name: 'Activity Intelligence',  href: '/night-audit/activity',       icon: Activity,    group: 'Workspace', description: 'Operational and audit event stream' },
  { name: 'Revenue Reconciliation', href: '/night-audit/reconciliation', icon: Scale,       group: 'Controls',  description: 'Balance revenue across departments' },
  { name: 'Room & Guest Control',   href: '/night-audit/rooms',          icon: BedDouble,   group: 'Controls',  description: 'Room status and guest activity' },
  { name: 'F&B Activity',           href: '/night-audit/fnb',            icon: Utensils,    group: 'Controls',  description: 'Food and beverage reconciliation', module: 'MODULE_OPERATIONS' },
  { name: 'AR Ledger',              href: '/night-audit/ar-ledger',      icon: Wallet,      group: 'Controls',  description: 'Accounts receivable balances' },
  { name: 'AP Ledger',              href: '/night-audit/ap-ledger',      icon: ReceiptText, group: 'Controls',  description: 'Payables, refunds, and credit liabilities' },
  { name: 'City Ledger',            href: '/night-audit/city-ledger',    icon: Building2,   group: 'Controls',  description: 'Operational city-ledger settlements' },
  { name: 'Guest Credits',          href: '/night-audit/guest-credits',  icon: CreditCard,  group: 'Controls',  description: 'Guest credit balances and limits' },
  { name: 'Audit Reports',          href: '/night-audit/reports',        icon: FileText,    group: 'Insights',  description: 'Generate and print audit reports' },
];

const GROUPS = ['Workspace', 'Controls', 'Insights'] as const;

const GROUP_LABELS: Record<(typeof GROUPS)[number], string> = {
  Workspace: 'Command Center',
  Controls: 'Control Surfaces',
  Insights: 'Reports & Evidence',
};

const SIDEBAR_EXPANDED_KEY = 'na_sidebar_expanded';

function fmtElapsed(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m.toString().padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${s.toString().padStart(2, '0')}s`;
  return `${s}s`;
}

function formatRoleLabel(role?: string | null): string {
  const clean = String(role || 'Night Auditor').trim().replace(/_/g, ' ');
  return clean.toLowerCase().replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function NightAuditLayout({
  children,
  enabledModules = [],
}: {
  children: React.ReactNode;
  enabledModules?: readonly string[];
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [hasMultipleProperties, setHasMultipleProperties] = useState<boolean | null>(null);
  const [clock, setClock] = useState('');
  const [shiftSeconds, setShiftSeconds] = useState(0);
  const [shiftStart] = useState(() => Date.now());
  const [propertyLabel, setPropertyLabel] = useState('');
  const [isOnline, setIsOnline] = useState(true);
  const [navBadges, setNavBadges] = useState<Record<string, number>>({});
  const [auditMeta, setAuditMeta] = useState<{ businessDate?: string; auditState?: string; blockers: number } | null>(null);
  const pathname = usePathname();
  const { data: session } = useSession();
  const logout = useLogout();
  const { propertyId } = useProperty();

  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        const v = localStorage.getItem(SIDEBAR_EXPANDED_KEY);
        if (v !== null) setCollapsed(v === 'collapsed');
      } catch {
        /* ignore */
      }
    }, 0);
    setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((c) => {
      const next = !c;
      try {
        localStorage.setItem(SIDEBAR_EXPANDED_KEY, next ? 'collapsed' : 'expanded');
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const tick = () => {
      setClock(new Date().toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }));
      setShiftSeconds(Math.floor((Date.now() - shiftStart) / 1000));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [shiftStart]);

  useEffect(() => {
    if (!propertyId) return;
    fetch(`/api/v1/properties/${encodeURIComponent(propertyId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.data?.name) setPropertyLabel(d.data.name);
      })
      .catch(() => {
        /* ignore */
      });
  }, [propertyId]);

  useEffect(() => {
    if (!propertyId) return;
    fetch(`/api/v1/night-audit/status?propertyId=${encodeURIComponent(propertyId)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((payload) => {
        if (!payload?.data) return;
        const d = payload.data;
        const attn = [
          ...(d.system?.openPosSessions || []),
          ...(d.system?.openFrontdeskSessions || []),
          ...(d.system?.shiftReviews || []),
          ...(d.system?.financialSyncConflicts || []),
          ...(d.financial?.unverifiedComplimentary || []),
          ...(d.financial?.pendingCityLedgerApprovals || []),
          ...(d.cash?.unverifiedTransactions || []),
          ...(d.cash?.cashHandovers || []),
        ].length;
        setNavBadges({ '/night-audit/attention': attn });
        setAuditMeta({
          businessDate: d.businessDate,
          auditState: d.auditState,
          blockers: d.summary?.blockers ?? 0,
        });
      })
      .catch(() => {
        /* ignore */
      });
  }, [propertyId]);

  const userDisplay = session?.user?.name || session?.user?.email || 'Night Auditor';
  const userInitials = (() => {
    const name = session?.user?.name || '';
    const parts = name.trim().split(/\s+/).filter(Boolean);
    return parts.length >= 2
      ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
      : name.slice(0, 2).toUpperCase() || 'NA';
  })();

  const activeNav = NIGHT_AUDIT_NAV.find(
    (n) => pathname === n.href || (n.href !== '/night-audit' && pathname.startsWith(`${n.href}/`)),
  );
  const currentPageName = activeNav?.name ?? (pathname.split('/').pop() || 'Overview').replace(/-/g, ' ');
  const sidebarWidth = collapsed ? 72 : 260;

  const formattedBusinessDate = auditMeta?.businessDate
    ? new Date(auditMeta.businessDate).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : null;

  const renderSidebarContent = ({ onNavigate, mobile = false }: { onNavigate?: () => void; mobile?: boolean }) => {
    const isCompact = collapsed && !mobile;
    return (
      <div className="flex h-full flex-col border-r border-slate-200/85 bg-white">
        {/* Brand Header */}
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
              <p className="truncate text-sm font-semibold tracking-tight text-slate-900">LodgeCore</p>
              <p className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-indigo-700">
                <MoonStar className="h-3 w-3" aria-hidden="true" />
                Night Audit
              </p>
            </div>
          )}
        </div>

        {/* Business Date & Session Strip */}
        {!isCompact && (
          <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                  Property Clock
                </p>
                <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900">
                  {clock || '--:--:--'}
                </p>
              </div>
              <div className="text-right">
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  Live
                </span>
                <p className="mt-1 text-[10px] font-medium tabular-nums text-slate-500">
                  Session {fmtElapsed(shiftSeconds)}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Navigation */}
        <nav aria-label="Night Audit navigation" className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {GROUPS.map((group) => {
            const items = NIGHT_AUDIT_NAV.filter(
              (n) => n.group === group && (!n.module || enabledModules.includes(n.module)),
            );
            if (!items.length) return null;
            return (
              <div key={group} className="space-y-1">
                {!isCompact ? (
                  <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                    {GROUP_LABELS[group]}
                  </p>
                ) : (
                  <div className="mx-auto my-1.5 h-px w-8 bg-slate-200" />
                )}

                {items.map((item) => {
                  const isActive =
                    pathname === item.href ||
                    (item.href !== '/night-audit' && pathname.startsWith(`${item.href}/`));
                  const badge = navBadges[item.href] || 0;
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={onNavigate}
                      title={isCompact ? item.name : undefined}
                      aria-current={isActive ? 'page' : undefined}
                      className={cn(
                        'group relative flex items-center rounded-xl text-[13px] font-medium transition-colors',
                        isCompact ? 'h-10 w-full justify-center' : 'gap-2.5 px-2.5 py-2',
                        isActive
                          ? 'bg-slate-900 text-white shadow-xs'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                      )}
                    >
                      <Icon
                        className={cn(
                          'h-4 w-4 shrink-0',
                          isActive ? 'text-white' : 'text-slate-400 group-hover:text-slate-700',
                        )}
                        strokeWidth={isActive ? 2 : 1.75}
                        aria-hidden="true"
                      />
                      {!isCompact && <span className="flex-1 truncate">{item.name}</span>}
                      {badge > 0 && !isCompact && (
                        <span
                          className={cn(
                            'shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
                            isActive
                              ? 'bg-rose-500 text-white'
                              : 'border border-rose-200 bg-rose-50 text-rose-700',
                          )}
                        >
                          {badge}
                        </span>
                      )}
                      {badge > 0 && isCompact && (
                        <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white" />
                      )}
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>

        {/* User Profile Footer */}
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
                    <p className="truncate text-xs font-semibold text-slate-900">{userDisplay}</p>
                    <p className="truncate text-[11px] text-slate-500">
                      {formatRoleLabel((session?.user as any)?.role)}
                    </p>
                  </div>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                </>
              )}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={8} className="w-56 border-slate-200 bg-white text-slate-900">
              <div className="border-b border-slate-100 px-3 py-2">
                <p className="truncate text-xs font-semibold text-slate-900">{userDisplay}</p>
                <p className="truncate text-[11px] text-slate-500">
                  {session?.user?.email || formatRoleLabel((session?.user as any)?.role)}
                </p>
              </div>
              <DropdownMenuSeparator className="bg-slate-100" />
              <DropdownMenuItem
                onClick={() => logout()}
                className="cursor-pointer gap-2 text-xs text-rose-600 focus:bg-rose-50 focus:text-rose-700"
              >
                <LogOut className="h-3.5 w-3.5" /> Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    );
  };

  return (
    <WorkspaceAccessGate workspaceLabel="Night Audit">
    <div className="flex h-dvh overflow-hidden bg-[#f6f7f9] font-sans text-slate-900 print:block print:h-auto print:overflow-visible print:bg-white">
      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden print:hidden">
          <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-[2px]" onClick={() => setSidebarOpen(false)} />
          <div className="absolute inset-y-0 left-0 z-50 flex w-[264px] max-w-[85vw] flex-col bg-white shadow-xl">
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label="Close navigation menu"
              className="absolute right-3 top-4 z-10 flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="h-4 w-4" />
            </button>
            {renderSidebarContent({ onNavigate: () => setSidebarOpen(false), mobile: true })}
          </div>
        </div>
      )}

      {/* Desktop Sidebar */}
      <aside
        className="fixed inset-y-0 left-0 z-40 hidden transition-all duration-200 ease-in-out lg:flex lg:flex-col print:hidden"
        style={{ width: sidebarWidth }}
      >
        {renderSidebarContent({})}
      </aside>

      {/* Main Content Area */}
      <div
        className="flex min-w-0 flex-1 flex-col transition-all duration-200 ease-in-out max-lg:!pl-0 print:block print:h-auto print:w-full print:pl-0"
        style={{ paddingLeft: sidebarWidth }}
      >
        {/* Top Sticky Header */}
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200/80 bg-white/95 px-3 backdrop-blur-md sm:h-16 sm:gap-3 sm:px-6 print:hidden">
          {/* Left: Menu + Collapse + Breadcrumb */}
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 lg:hidden"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>

            <button
              type="button"
              className="hidden h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 lg:flex"
              onClick={toggleCollapsed}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>

            <span className="truncate text-xs font-semibold capitalize text-slate-900 sm:hidden">
              {pathname === '/night-audit' ? 'Night Audit' : currentPageName}
            </span>

            <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 sm:flex">
              <span className="shrink-0 text-xs font-medium text-slate-400">Night Audit</span>
              {pathname !== '/night-audit' && (
                <>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                  <span className="truncate text-xs font-semibold capitalize text-slate-900">{currentPageName}</span>
                </>
              )}
            </nav>
          </div>

          {/* Center: Property + Prominent Business Date + Real Status Pill */}
          <div className="hidden min-w-0 flex-1 items-center justify-center gap-2.5 md:flex">
            {propertyLabel && (
              <span className="max-w-[260px] truncate text-xs font-semibold text-slate-700" title={propertyLabel}>
                {propertyLabel}
              </span>
            )}
            {formattedBusinessDate && (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold tabular-nums text-slate-800">
                <CalendarDays className="h-3.5 w-3.5 text-indigo-600" />
                <span className="text-slate-500 font-medium">Business Date:</span>
                <span>{formattedBusinessDate}</span>
              </span>
            )}
            {auditMeta && (
              <Link
                href={auditMeta.blockers > 0 ? '/night-audit/attention' : '/night-audit'}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition hover:opacity-90',
                  auditMeta.auditState === 'COMPLETED'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : auditMeta.blockers > 0
                    ? 'border-rose-200 bg-rose-50 text-rose-700'
                    : 'border-amber-200 bg-amber-50 text-amber-800',
                )}
              >
                {auditMeta.auditState === 'COMPLETED' ? (
                  <><CheckCircle2 className="h-3.5 w-3.5" /> Business Date Closed</>
                ) : auditMeta.blockers > 0 ? (
                  <><AlertTriangle className="h-3.5 w-3.5" /> {auditMeta.blockers} blocker{auditMeta.blockers === 1 ? '' : 's'}</>
                ) : (
                  <><CheckCircle2 className="h-3.5 w-3.5" /> Controls clear</>
                )}
              </Link>
            )}
          </div>

          {/* Right: Connectivity + Property Selector + App Switcher + Avatar */}
          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            <span
              className={cn(
                'hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium xl:inline-flex',
                isOnline
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-amber-200 bg-amber-50 text-amber-800',
              )}
              title={isOnline ? 'Connected to LodgeCore cloud' : 'Offline — live audit controls unavailable'}
            >
              {isOnline ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              {isOnline ? 'Online' : 'Offline'}
            </span>

            {hasMultipleProperties !== false && (
              <PropertySelector
                className="max-w-[120px] sm:max-w-[210px]"
                onMultiplePropertiesChange={setHasMultipleProperties}
              />
            )}
            <AppSwitcher enabledModules={enabledModules} variant="light" />
            <div
              className="hidden h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-xs font-semibold text-white sm:flex"
              title={userDisplay}
            >
              {userInitials}
            </div>
          </div>
        </header>

        {/* Compact Mobile Business Date Strip */}
        {(formattedBusinessDate || auditMeta) && (
          <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 bg-white px-3 py-2 sm:px-4 md:hidden print:hidden">
            {formattedBusinessDate ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tabular-nums text-slate-700">
                <CalendarDays className="h-3.5 w-3.5 text-indigo-600" />
                {formattedBusinessDate}
              </span>
            ) : <span />}
            {auditMeta && (
              <Link
                href={auditMeta.blockers > 0 ? '/night-audit/attention' : '/night-audit'}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                  auditMeta.auditState === 'COMPLETED'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : auditMeta.blockers > 0
                    ? 'border-rose-200 bg-rose-50 text-rose-700'
                    : 'border-amber-200 bg-amber-50 text-amber-800',
                )}
              >
                {auditMeta.auditState === 'COMPLETED'
                  ? 'Closed'
                  : auditMeta.blockers > 0
                  ? `${auditMeta.blockers} blocker${auditMeta.blockers === 1 ? '' : 's'}`
                  : 'Controls clear'}
              </Link>
            )}
          </div>
        )}

        {/* Main Workspace Canvas */}
        <main className="flex-1 overflow-y-auto overflow-x-hidden bg-[#f6f7f9] pb-[env(safe-area-inset-bottom)] print:flex-none print:h-auto print:overflow-visible print:bg-white">
          <div className="mx-auto max-w-screen-2xl print:mx-0 print:w-full print:max-w-none">
            {children}
          </div>
        </main>
      </div>
    </div>
    </WorkspaceAccessGate>
  );
}
