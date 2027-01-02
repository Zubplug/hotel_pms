'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useLogout } from '@/hooks/useLogout';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { cn } from '@/lib/utils';
import {
  LayoutDashboard,
  FileText,
  ShieldCheck,
  Menu,
  LogOut,
  ChevronDown,
  type LucideIcon,
  Search,
  LockKeyhole,
  ClipboardCheck,
  Activity,
  GitCompareArrows,
  Archive,
  BadgePercent,
  BarChart3,
  ListChecks,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { WorkspaceAccessGate } from '@/components/shared/WorkspaceAccessGate';

type NavItem = {
  section: string;
  name: string;
  href: string;
  icon: LucideIcon;
};

const AUDITOR_NAV: NavItem[] = [
  { section: 'Engagement', name: 'Command center', href: '/external-auditor', icon: LayoutDashboard },
  { section: 'Engagement', name: 'Engagement scope', href: '/external-auditor/engagement', icon: FileText },
  { section: 'Engagement', name: 'Evidence explorer', href: '/external-auditor/evidence', icon: Search },
  { section: 'Engagement', name: 'Revenue controls', href: '/external-auditor/controls', icon: BadgePercent },
  { section: 'Engagement', name: 'Audit operations', href: '/external-auditor/operations', icon: ClipboardCheck },
  { section: 'Engagement', name: 'Evidence requests', href: '/external-auditor/requests', icon: ListChecks },
  { section: 'Engagement', name: 'Workpapers', href: '/external-auditor/workpapers', icon: FileText },
  { section: 'Engagement', name: 'Findings', href: '/external-auditor/findings', icon: ShieldCheck },
  { section: 'Engagement', name: 'Action plans', href: '/external-auditor/action-plans', icon: ClipboardCheck },
  { section: 'Engagement', name: 'Readiness & activity', href: '/external-auditor/readiness', icon: Activity },
  { section: 'Engagement', name: 'Revenue analytics', href: '/external-auditor/analytics/revenue', icon: BarChart3 },
  { section: 'Deliverables', name: 'Reconciliation center', href: '/external-auditor/assurance', icon: GitCompareArrows },
  { section: 'Deliverables', name: 'Final audit pack', href: '/external-auditor/final-pack', icon: Archive },
  { section: 'Deliverables', name: 'Reports & exports', href: '/external-auditor/reports', icon: FileText },
];

export function ExternalAuditorLayout({ children }: { children: React.ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const pathname = usePathname();
  const { data: session, status } = useLodgeCoreSession();
  const router = useRouter();
  const logout = useLogout();
  const isInvitationRoute = Boolean(pathname?.startsWith('/external-auditor/invite/'));
  const [scope, setScope] = useState<{ propertyName: string; auditPeriodStart: string; auditPeriodEnd: string; accessExpiresAt: string } | null>(null);

  useEffect(() => {
    if (!isInvitationRoute && status === 'unauthenticated') {
      router.replace('/login');
    }
  }, [isInvitationRoute, status, router]);

  useEffect(() => {
    if (isInvitationRoute || status !== 'authenticated') return;
    void fetch('/api/v1/external-auditor/context').then((response) => response.json()).then((value) => {
      if (value.scopes?.[0]) setScope(value.scopes[0]);
    }).catch(() => undefined);
  }, [isInvitationRoute, status]);

  const userDisplayName = session?.user?.name?.trim() || session?.user?.email || 'External Auditor';
  const userInitials = userDisplayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part: string) => part[0])
    .join('')
    .toUpperCase() || 'EA';
  const activePage = AUDITOR_NAV.find((item) => pathname === item.href || (item.href !== '/external-auditor' && pathname?.startsWith(item.href)))?.name || 'Command center';

  if (isInvitationRoute) return <>{children}</>;

  if (status === 'loading') {
    return (
      <div className="flex items-center justify-center min-h-screen bg-slate-950">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 rounded-full border-4 border-slate-600 border-t-transparent animate-spin" />
          <p className="text-sm text-slate-400">Loading Secure Portal&hellip;</p>
        </div>
      </div>
    );
  }

  if (status === 'unauthenticated' || !session?.user) return null;

  const sidebarProps = { pathname, userDisplayName, userInitials, logout, scopeExpiresAt: scope?.accessExpiresAt };

  return (
    <WorkspaceAccessGate workspaceLabel="External Auditor">
    <div className="flex h-screen overflow-hidden bg-slate-950 text-slate-200">
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-black/80 backdrop-blur-sm"
            onClick={() => setSidebarOpen(false)}
          />
          <div className="fixed inset-y-0 left-0 w-[296px] bg-[#0a1220] border-r border-white/[.08] shadow-2xl shadow-black/50 flex flex-col">
            <AuditorSidebar {...sidebarProps} onNavigate={() => setSidebarOpen(false)} />
          </div>
        </div>
      )}

      <div className="relative z-40 hidden lg:flex lg:w-72 lg:flex-col lg:fixed lg:inset-y-0 lg:border-r lg:border-white/[.08] lg:bg-[#0a1220] pointer-events-auto">
        <AuditorSidebar {...sidebarProps} />
      </div>

      <div className="relative flex min-w-0 flex-1 flex-col lg:pl-72">
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between border-b border-slate-800 bg-slate-950/95 px-3 backdrop-blur-xl sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3"><Button aria-label="Open auditor navigation" variant="ghost" size="icon" className="h-10 w-10 shrink-0 rounded-xl border border-white/10 text-slate-300 hover:bg-white/10 hover:text-white lg:hidden" onClick={() => setSidebarOpen(true)}><Menu className="h-5 w-5" /></Button><div className="min-w-0"><p className="truncate text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-300 sm:tracking-[0.2em]">External audit</p><p className="truncate text-sm font-semibold capitalize text-white">{activePage}</p></div></div>
          <div className="flex shrink-0 items-center gap-2"><span className="hidden items-center gap-2 rounded-full border border-emerald-300/15 bg-emerald-300/[.06] px-3 py-1.5 text-xs font-semibold text-emerald-300 sm:flex"><LockKeyhole className="h-3.5 w-3.5" />Read-only scope</span></div>
        </header>
        <main className="relative flex-1 overflow-y-auto pb-10 custom-scrollbar">
          <div className="mx-auto max-w-7xl px-3 py-5 sm:px-6 sm:py-8 lg:px-8">
            {children}
          </div>
        </main>
      </div>
    </div>
    </WorkspaceAccessGate>
  );
}

function AuditorSidebar({ pathname, userDisplayName, userInitials, logout, scopeExpiresAt, onNavigate }: { pathname: string | null; userDisplayName: string; userInitials: string; logout: () => void; scopeExpiresAt?: string; onNavigate?: () => void }) {
  return (
    <>
      <div className="relative flex h-[78px] shrink-0 items-center gap-3 border-b border-white/[.08] px-5">
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-emerald-300/70 to-transparent" />
        <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-300 text-slate-950 shadow-lg shadow-emerald-300/20">
          <ShieldCheck className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-[13px] font-bold tracking-[.16em] text-white">LODGECORE</p>
          <p className="mt-1 whitespace-nowrap text-[10px] font-semibold uppercase tracking-[.16em] text-emerald-300">External audit</p>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 [scrollbar-color:rgba(148,163,184,.25)_transparent]">
        <div className="relative mb-4 overflow-hidden rounded-2xl border border-emerald-300/15 bg-gradient-to-br from-emerald-300/[.12] to-cyan-300/[.04] p-3.5">
          <div className="absolute -right-6 -top-8 h-24 w-24 rounded-full bg-emerald-300/10 blur-2xl" />
          <div className="relative mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.16em] text-emerald-200"><LockKeyhole className="h-3.5 w-3.5" /> Secure scope</div>
            <span className="h-2 w-2 rounded-full bg-emerald-300 shadow-[0_0_12px_rgba(110,231,183,.8)]" />
          </div>
          <p className="relative text-xs leading-5 text-slate-300">Read-only access to the authorized property, period, and audit evidence.</p>
          {scopeExpiresAt && <p className="relative mt-3 border-t border-white/10 pt-3 text-[11px] text-slate-500">Access expires <span className="font-medium text-slate-200">{new Date(scopeExpiresAt).toLocaleDateString()}</span></p>}
        </div>
        {AUDITOR_NAV.map((item, index) => {
          const isActive = pathname === item.href || (item.href !== '/external-auditor' && pathname?.startsWith(item.href));

          return (
            <div key={item.name}>
              {item.section !== AUDITOR_NAV[index - 1]?.section && (
                <div className="mb-1.5 mt-4 flex items-center gap-2 px-3 first:mt-0">
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">{item.section}</p>
                  <span className="h-px flex-1 bg-white/[.06]" />
                </div>
              )}
              <Link
                href={item.href}
                onClick={onNavigate}
                className={cn(
                  'group relative flex min-h-10 items-center rounded-xl px-3 py-2 text-[13px] font-medium transition-all',
                  isActive
                    ? 'bg-emerald-300/[.10] text-white shadow-sm ring-1 ring-emerald-300/15'
                    : 'text-slate-400 hover:bg-white/[.05] hover:text-slate-100'
                )}
              >
                {isActive && <span className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-emerald-300" />}
                <item.icon
                  className={cn(
                    'mr-3 h-[17px] w-[17px] shrink-0 transition-colors',
                    isActive ? 'text-emerald-300' : 'text-slate-500 group-hover:text-emerald-300'
                  )}
                />
                <span className="truncate">{item.name}</span>
                {isActive && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-emerald-300" />}
              </Link>
            </div>
          );
        })}
      </div>

      <div className="border-t border-white/[.08] bg-slate-950/20 px-3 py-2.5">
        <DropdownMenu>
          <DropdownMenuTrigger className="w-full cursor-pointer rounded-2xl border border-transparent outline-none transition-colors hover:border-white/[.08] hover:bg-white/[.04]">
            <div className="flex w-full items-center gap-3 px-3 py-3 text-sm text-slate-300">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-300/20 bg-emerald-300/10 text-xs font-bold text-emerald-200">
                {userInitials}
              </div>
              <div className="flex-1 text-left min-w-0">
                <p className="truncate text-[13px] font-semibold text-slate-200">
                  {userDisplayName}
                </p>
                <p className="mt-1 flex items-center gap-1.5 truncate text-[10px] uppercase tracking-[.12em] text-slate-500">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" /> Independent auditor
                </p>
              </div>
              <ChevronDown className="h-4 w-4 text-slate-500 shrink-0" />
            </div>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="top" className="w-56 bg-slate-900 border-slate-800 text-slate-200">
            <DropdownMenuSeparator className="bg-slate-800" />
            <DropdownMenuItem onClick={() => logout()} className="text-red-400 focus:text-red-300 focus:bg-slate-800 cursor-pointer">
              <LogOut className="mr-2 h-4 w-4" /> Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </>
  );
}
