'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import {
  MoonStar, Clock, FileText, LogOut, Activity,
  ShieldCheck, BedDouble, Scale, Wallet,
  X, ChevronRight, Utensils, PanelLeftClose, PanelLeftOpen,
  CalendarDays, AlertTriangle, CheckCircle2,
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

/* ─────────────────────────────────────────────────────────────────
 * Nav configuration
 * ───────────────────────────────────────────────────────────────── */
const NIGHT_AUDIT_NAV = [
  { name: 'Audit Overview',         href: '/night-audit',                icon: MoonStar,   group: 'Workspace', description: 'Main night audit dashboard' },
  { name: 'Attention Queue',        href: '/night-audit/attention',      icon: ShieldCheck, group: 'Workspace', description: 'Resolve blockers and warnings' },
  { name: 'Audit History',          href: '/night-audit/history',        icon: Clock,       group: 'Workspace', description: 'View past audit records' },
  { name: 'Activity Intelligence',  href: '/night-audit/activity',       icon: Activity,    group: 'Workspace', description: 'Review operational activity' },
  { name: 'Revenue Reconciliation', href: '/night-audit/reconciliation', icon: Scale,       group: 'Controls',  description: 'Balance revenue across departments' },
  { name: 'Room & Guest Control',   href: '/night-audit/rooms',          icon: BedDouble,   group: 'Controls',  description: 'Room status and guest activity' },
  { name: 'F&B Activity',           href: '/night-audit/fnb',            icon: Utensils,    group: 'Controls',  description: 'Food and beverage reconciliation', module: 'MODULE_OPERATIONS' },
  { name: 'AR Ledger',              href: '/night-audit/ar-ledger',      icon: Wallet,      group: 'Controls',  description: 'Accounts receivable ledger' },
  // Night Audit needs operational city-ledger visibility on every PMS tier.
  // Corporate account administration remains gated separately.
  { name: 'City Ledger',            href: '/night-audit/city-ledger',    icon: Wallet,      group: 'Controls',  description: 'Operational city-ledger balances and settlements' },
  { name: 'Guest Credits',          href: '/night-audit/guest-credits',  icon: Wallet,      group: 'Controls',  description: 'Guest credit balances and limits' },
  { name: 'Audit Reports',          href: '/night-audit/reports',        icon: FileText,    group: 'Insights',  description: 'Generate and view audit reports' },
];

const GROUPS = ['Workspace', 'Controls', 'Insights'] as const;

const GROUP_CFG: Record<string, { accentHex: string; label: string }> = {
  Workspace: { accentHex: '#E5C17B', label: 'Command Centre' },
  Controls:  { accentHex: '#38BDF8', label: 'Control Surfaces' },
  Insights:  { accentHex: '#F3DDA8', label: 'Evidence & Insight' },
};

const SIDEBAR_EXPANDED_KEY = 'na_sidebar_expanded';

/* ─────────────────────────────────────────────────────────────────
 * Elapsed time formatter
 * ───────────────────────────────────────────────────────────────── */
function fmtElapsed(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m.toString().padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${s.toString().padStart(2, '0')}s`;
  return `${s}s`;
}

/* ─────────────────────────────────────────────────────────────────
 * Layout
 * ───────────────────────────────────────────────────────────────── */
export function NightAuditLayout({
  children,
  enabledModules = [],
}: {
  children: React.ReactNode;
  enabledModules?: readonly string[];
}) {
  const [sidebarOpen,          setSidebarOpen]          = useState(false);
  const [collapsed,            setCollapsed]            = useState(false);
  const [hasMultipleProperties, setHasMultipleProperties] = useState<boolean | null>(null);
  const [clock,                setClock]                = useState('');
  const [shiftSeconds,         setShiftSeconds]         = useState(0);
  const [shiftStart]           = useState(() => Date.now());
  const [propertyLabel,        setPropertyLabel]        = useState('');
  const [navBadges,            setNavBadges]            = useState<Record<string, number>>({});
  const [auditMeta,            setAuditMeta]            = useState<{ businessDate?: string; auditState?: string; blockers: number } | null>(null);
  const pathname  = usePathname();
  const { data: session } = useSession();
  const logout    = useLogout();
  const { propertyId } = useProperty();

  /* Restore collapsed state */
  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        const v = localStorage.getItem(SIDEBAR_EXPANDED_KEY);
        if (v !== null) setCollapsed(v === 'collapsed');
      } catch {
        /* ignore */
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed(c => {
      const next = !c;
      try { localStorage.setItem(SIDEBAR_EXPANDED_KEY, next ? 'collapsed' : 'expanded'); } catch { /* ignore */ }
      return next;
    });
  }, []);

  /* Clock + shift timer */
  useEffect(() => {
    const tick = () => {
      setClock(new Date().toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }));
      setShiftSeconds(Math.floor((Date.now() - shiftStart) / 1000));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [shiftStart]);

  /* Property label */
  useEffect(() => {
    if (!propertyId) return;
    fetch(`/api/v1/properties/${encodeURIComponent(propertyId)}`)
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d?.data?.name) setPropertyLabel(d.data.name); })
      .catch(() => { /* ignore */ });
  }, [propertyId]);

  /* Nav badge counts */
  useEffect(() => {
    if (!propertyId) return;
    fetch(`/api/v1/night-audit/status?propertyId=${encodeURIComponent(propertyId)}`, { cache: 'no-store' })
      .then(r => r.ok ? r.json() : null)
      .then(payload => {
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
      .catch(() => { /* ignore */ });
  }, [propertyId]);

  const userInitials = (() => {
    const name = session?.user?.name || '';
    const parts = name.trim().split(' ');
    return parts.length >= 2 ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase() : (name.slice(0, 2).toUpperCase() || 'NA');
  })();

  const userDisplay = session?.user?.name || session?.user?.email || 'Night Auditor';

  const currentPageName = NIGHT_AUDIT_NAV.find(n => n.href === pathname)?.name ?? pathname.split('/').pop() ?? '';

  const sidebarWidth = collapsed ? 72 : 264;

  /* ── Sidebar inner ── */
  const renderSidebarContent = ({ onNavigate, mobile = false }: { onNavigate?: () => void; mobile?: boolean }) => (
    <div
      className="flex h-full flex-col"
      style={{ background: 'linear-gradient(180deg, #0D0E12 0%, #09090B 100%)', borderRight: '1px solid rgba(255,255,255,0.07)' }}
    >
      {/* Logo area */}
      <div className="flex h-[60px] shrink-0 items-center justify-between border-b border-white/[0.06] px-4">
        {!collapsed || mobile ? (
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#E5C17B] via-[#D4AF37] to-[#9A742B] text-[#09090B] shadow-[0_0_18px_-4px_rgba(229,193,123,0.45)]"
            >
              <MoonStar className="h-4 w-4 text-[#09090B]" />
            </div>
            <div>
              <p className="text-[9.5px] font-semibold uppercase tracking-[0.22em] text-[#E5C17B]">Hotel PMS</p>
              <p className="text-[12px] font-bold tracking-tight text-[#F8F6F0]">Night Audit</p>
            </div>
          </div>
        ) : (
          <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#E5C17B] via-[#D4AF37] to-[#9A742B] text-[#09090B] shadow-[0_0_18px_-4px_rgba(229,193,123,0.45)]">
            <MoonStar className="h-4 w-4 text-[#09090B]" />
          </div>
        )}
      </div>

      {/* Clock strip */}
      {(!collapsed || mobile) && (
        <div className="border-b border-white/[0.04] px-4 py-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-mono text-lg font-bold tabular-nums text-white">{clock}</p>
              <p className="text-[9.5px] font-semibold text-slate-600">Shift {fmtElapsed(shiftSeconds)}</p>
            </div>
            <div className="flex items-center gap-1">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
              </span>
              <span className="text-[9px] font-semibold uppercase tracking-[0.14em] text-emerald-500/80">Live</span>
            </div>
          </div>
        </div>
      )}

      {/* Nav groups */}
      <nav className="flex-1 overflow-y-auto py-4 scrollbar-thin scrollbar-track-transparent scrollbar-thumb-white/[0.08]">
        {GROUPS.map(group => {
          const items = NIGHT_AUDIT_NAV.filter(n => n.group === group && (!('module' in n) || !n.module || enabledModules.includes(n.module)));
          if (!items.length) return null;
          const cfg = GROUP_CFG[group];
          return (
            <div key={group} className={collapsed && !mobile ? 'mb-4' : 'mb-5'}>
              {/* Group label */}
              {(!collapsed || mobile) && (
                <div className="mb-1.5 flex items-center gap-2 px-4">
                  <span className="text-[8.5px] font-bold uppercase tracking-[0.22em]" style={{ color: `${cfg.accentHex}80` }}>{cfg.label}</span>
                  <div className="h-px flex-1 rounded" style={{ background: `linear-gradient(90deg, ${cfg.accentHex}20, transparent)` }} />
                </div>
              )}
              {collapsed && !mobile && (
                <div className="mx-auto mb-1.5 h-px w-8 rounded" style={{ background: 'rgba(255,255,255,0.08)' }} />
              )}

              {items.map(item => {
                const isActive = pathname === item.href || (item.href !== '/night-audit' && pathname.startsWith(item.href));
                const badge    = navBadges[item.href] || 0;
                const Icon     = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onNavigate}
                    title={collapsed && !mobile ? item.name : undefined}
                    className={cn(
                      'group relative flex items-center gap-3 transition-all',
                      collapsed && !mobile ? 'mx-2 justify-center rounded-xl px-0 py-2.5' : 'mx-2 rounded-xl px-3 py-2.5',
                    )}
                    style={
                      isActive
                        ? {
                            background:  'linear-gradient(135deg, rgba(229,193,123,0.14), rgba(212,175,55,0.06))',
                            border:      '1px solid rgba(229,193,123,0.32)',
                            boxShadow:   '0 0 24px -8px rgba(229,193,123,0.28)',
                            color:       '#F6DFB0',
                          }
                        : {
                            border:  '1px solid transparent',
                            color:   '#71717A',
                          }
                    }
                  >
                    {/* Active left accent */}
                    {isActive && (
                      <div className="pointer-events-none absolute inset-y-0 left-0 w-[3px] rounded-l-xl bg-[#E5C17B]" style={{ boxShadow: '0 0 8px rgba(229,193,123,0.65)' }} />
                    )}

                    {/* Icon */}
                    <span
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-all"
                      style={
                        isActive
                          ? { background: 'rgba(229,193,123,0.18)', color: '#E5C17B' }
                          : { color: '#71717A' }
                      }
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>

                    {/* Label */}
                    {(!collapsed || mobile) && (
                      <span className={cn('flex-1 truncate text-xs font-semibold', isActive ? 'text-[#F6DFB0]' : 'text-zinc-400 group-hover:text-zinc-200')}>
                        {item.name}
                      </span>
                    )}

                    {/* Badge */}
                    {badge > 0 && (!collapsed || mobile) && (
                      <span className="shrink-0 rounded-full px-1.5 py-px text-[9px] font-bold" style={{ background: 'rgba(244,63,94,0.2)', color: '#fda4af', border: '1px solid rgba(244,63,94,0.25)' }}>
                        {badge}
                      </span>
                    )}
                    {badge > 0 && collapsed && !mobile && (
                      <span className="absolute right-1.5 top-1.5 flex h-1.5 w-1.5 rounded-full bg-rose-400" style={{ boxShadow: '0 0 6px rgba(244,63,94,0.6)' }} />
                    )}
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>

      {/* Bottom: user + logout */}
      <div className="shrink-0 border-t border-white/[0.05] p-3">
        <DropdownMenu>
          <DropdownMenuTrigger
            className={cn(
              'flex w-full items-center gap-2.5 rounded-xl border border-white/[0.05] p-2.5 text-left transition-all hover:bg-white/[0.04]',
              collapsed && 'justify-center',
            )}
          >
            <div
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold text-[#09090B]"
              style={{ background: 'linear-gradient(135deg, #E5C17B, #9A742B)' }}
            >
              {userInitials}
            </div>
            {(!collapsed || mobile) && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-zinc-200">{userDisplay}</p>
                <p className="text-[9px] capitalize text-zinc-500">{(session?.user as any)?.role?.replace(/_/g, ' ').toLowerCase() || 'Night Auditor'}</p>
              </div>
            )}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={8}
            className="w-48 border-white/[0.1] shadow-2xl"
            style={{ background: 'rgba(17,18,22,0.98)', backdropFilter: 'blur(20px)' }}>
            <div className="px-3 py-2">
              <p className="text-xs font-semibold text-white">{userDisplay}</p>
              <p className="text-[10px] text-slate-500">{session?.user?.email || ''}</p>
            </div>
            <DropdownMenuSeparator className="border-white/[0.07]" />
            <DropdownMenuItem onClick={() => logout()} className="cursor-pointer gap-2 text-xs text-rose-400 hover:text-rose-300 focus:text-rose-300">
              <LogOut className="h-3.5 w-3.5" /> Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );

  return (
    <div
      className="flex h-screen overflow-hidden font-sans print:block print:h-auto print:overflow-visible print:bg-white"
      style={{ background: '#09090B' }}
    >
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden print:hidden">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setSidebarOpen(false)} />
          <div className="absolute inset-y-0 left-0 z-50 flex w-[264px] flex-col shadow-2xl">
            <button
              onClick={() => setSidebarOpen(false)}
              className="absolute right-3 top-3.5 z-10 flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
              style={{ background: '#111216' }}
            >
              <X className="h-4 w-4" />
            </button>
            {renderSidebarContent({ onNavigate: () => setSidebarOpen(false), mobile: true })}
          </div>
        </div>
      )}

      {/* Desktop sidebar */}
      <aside
        className="fixed inset-y-0 left-0 z-40 hidden lg:flex lg:flex-col print:hidden transition-all duration-300 ease-in-out"
        style={{ width: sidebarWidth }}
      >
        {renderSidebarContent({})}
      </aside>

      {/* Main content area */}
      <div
        className="flex min-w-0 flex-1 flex-col max-lg:!pl-0 print:pl-0 print:block print:w-full print:h-auto transition-all duration-300 ease-in-out"
        style={{ paddingLeft: sidebarWidth }}
      >
        {/* Top bar */}
        <header
          className="sticky top-0 z-30 flex h-[60px] shrink-0 items-center justify-between gap-4 border-b border-white/[0.07] px-4 sm:px-6 print:hidden"
          style={{ background: 'rgba(9,9,11,0.95)', backdropFilter: 'blur(20px)' }}
        >
          {/* Left */}
          <div className="flex items-center gap-3">
            {/* Mobile menu */}
            <button
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.07] text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-slate-200 lg:hidden"
              onClick={() => setSidebarOpen(true)}
            >
              <span className="sr-only">Open menu</span>
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" /></svg>
            </button>

            {/* Desktop collapse toggle */}
            <button
              className="hidden h-8 w-8 items-center justify-center rounded-lg border border-white/[0.07] text-slate-500 transition-colors hover:bg-white/[0.05] hover:text-slate-300 lg:flex"
              onClick={toggleCollapsed}
            >
              {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>

            {/* Breadcrumb */}
            <nav className="hidden items-center gap-1.5 sm:flex">
              <span className="text-[11px] font-semibold text-slate-600">Night Audit</span>
              {pathname !== '/night-audit' && (
                <>
                  <ChevronRight className="h-3 w-3 text-slate-700" />
                  <span className="text-[11px] font-semibold capitalize text-slate-300">{currentPageName}</span>
                </>
              )}
            </nav>
          </div>

          {/* Center: property + live business date & readiness pill */}
          <div className="hidden min-w-0 flex-1 items-center justify-center gap-2.5 md:flex">
            {propertyLabel && (
              <span className="max-w-[260px] truncate text-xs font-semibold text-slate-300">{propertyLabel}</span>
            )}
            {auditMeta?.businessDate && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#14161D] px-2.5 py-1 text-[11px] font-medium text-zinc-200">
                <CalendarDays className="h-3 w-3 text-[#E5C17B]" />
                {new Date(auditMeta.businessDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
              </span>
            )}
            {auditMeta && (
              <Link
                href={auditMeta.blockers > 0 ? '/night-audit/attention' : '/night-audit'}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-bold transition hover:brightness-110',
                  auditMeta.auditState === 'COMPLETED'
                    ? 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300'
                    : auditMeta.blockers > 0
                    ? 'border-rose-400/25 bg-rose-400/10 text-rose-300'
                    : 'border-[#E5C17B]/30 bg-[#E5C17B]/12 text-[#F3DDA8]',
                )}
              >
                {auditMeta.auditState === 'COMPLETED' ? (
                  <><CheckCircle2 className="h-3 w-3" /> Closed</>
                ) : auditMeta.blockers > 0 ? (
                  <><AlertTriangle className="h-3 w-3" /> {auditMeta.blockers} blocker{auditMeta.blockers === 1 ? '' : 's'}</>
                ) : (
                  <><CheckCircle2 className="h-3 w-3" /> Controls clear</>
                )}
              </Link>
            )}
          </div>

          {/* Right */}
          <div className="flex items-center gap-2 sm:gap-3">
            {hasMultipleProperties !== false && (
              <PropertySelector
                className="max-w-[140px] sm:max-w-[220px]"
                onMultiplePropertiesChange={setHasMultipleProperties}
              />
            )}
            <AppSwitcher enabledModules={enabledModules} />
            <div
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[11px] font-bold text-[#09090B] ring-1 ring-[#E5C17B]/30"
              style={{ background: 'linear-gradient(135deg, #E5C17B, #9A742B)' }}
              title={userDisplay}
            >
              {userInitials}
            </div>
          </div>
        </header>

        {/* Page content */}
        <main
          className="flex-1 overflow-y-auto print:overflow-visible print:h-auto print:flex-none"
          style={{ background: '#09090B' }}
        >
          <div className="mx-auto max-w-screen-2xl print:max-w-none print:mx-0 print:w-full">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
