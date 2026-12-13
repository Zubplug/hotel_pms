'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useLogout } from '@/hooks/useLogout';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { cn } from '@/lib/utils';
import {
  Hotel,
  LogOut,
  ChevronDown,
  HandCoins,
  Menu,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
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
  href: string;
  roles?: string[];
  module?: string;
};

type CashNavSection = {
  name: string;
  icon: React.ComponentType<{ className?: string }>;
  children: CashNavItem[];
};

const CASH_MANAGEMENT_NAV: CashNavSection[] = [
  {
    name: 'Cash Management',
    icon: HandCoins,
    children: [
      { name: 'Overview', href: '/cash-management' },
      { name: 'Shifts', href: '/cash-management/shifts' },
      { name: 'Cash Handovers', href: '/handovers' },
      { name: 'Bank Deposits', href: '/deposits', roles: ['ADMIN', 'GENERAL_MANAGER', 'HOTEL_MANAGER', 'GENERAL_CASHIER', 'NIGHT_AUDITOR', 'ACCOUNTANT', 'FINANCE_MANAGER', 'MANAGER', 'DIRECTOR', 'CEO', 'SUPER_ADMIN'] },
      { name: 'Cash Expenses', href: '/expenses', roles: ['ADMIN', 'GENERAL_MANAGER', 'HOTEL_MANAGER', 'GENERAL_CASHIER', 'NIGHT_AUDITOR', 'ACCOUNTANT', 'FINANCE_MANAGER', 'MANAGER', 'DIRECTOR', 'CEO', 'SUPER_ADMIN'] },
      { name: 'Receivables', href: '/cash-management/receivables', roles: ['ADMIN', 'GENERAL_MANAGER', 'HOTEL_MANAGER', 'GENERAL_CASHIER', 'NIGHT_AUDITOR', 'ACCOUNTANT', 'FINANCE_MANAGER', 'MANAGER', 'DIRECTOR', 'CEO', 'SUPER_ADMIN'] },
      { name: 'Room Analysis', href: '/cash-management/room-analysis' },
      { name: 'Transaction Exceptions', href: '/cash-management/transaction-exceptions', roles: ['ADMIN', 'GENERAL_MANAGER', 'HOTEL_MANAGER', 'GENERAL_CASHIER', 'NIGHT_AUDITOR', 'ACCOUNTANT', 'FINANCE_MANAGER', 'MANAGER', 'DIRECTOR', 'CEO', 'SUPER_ADMIN'] },
      { name: 'Approval Control Center', href: '/cashier/approval-center', roles: ['GENERAL_MANAGER', 'HOTEL_MANAGER', 'GENERAL_CASHIER', 'ACCOUNTANT', 'FINANCE_MANAGER', 'NIGHT_AUDITOR', 'MANAGER', 'DIRECTOR', 'CEO', 'SUPER_ADMIN', 'ADMIN'] },
    ],
  },
];

export function CashManagementLayout({ children, enabledModules = [] }: { children: React.ReactNode; enabledModules?: readonly string[] }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [hasMultipleProperties, setHasMultipleProperties] = useState(false);
  const pathname = usePathname();
  const { data: session, status } = useLodgeCoreSession();
  const router = useRouter();
  const logout = useLogout();

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.replace('/login');
    }
  }, [status, router]);

  const sessionUser = session?.user as any;
  const userFullName = sessionUser?.firstName && sessionUser?.lastName
    ? `${sessionUser.firstName} ${sessionUser.lastName}`.trim()
    : sessionUser?.name && sessionUser.name !== sessionUser.email
      ? sessionUser.name
      : 'Staff';
  const userInitials = userFullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part: string) => part[0])
    .join('')
    .toUpperCase() || 'ST';

  if (status === 'loading') {
    return (
      <div className="flex items-center justify-center min-h-screen bg-[#09090B]">
        <div className="flex flex-col items-center gap-4">
          <div className="h-10 w-10 rounded-full border-[3px] border-[#E5C17B] border-t-transparent animate-spin" />
          <p className="text-sm text-zinc-400 tracking-wide">Loading workspace…</p>
        </div>
      </div>
    );
  }

  if (status === 'unauthenticated' || !session?.user) return null;

  const Sidebar = ({ onNavigate }: { onNavigate?: () => void }) => (
    <div className="flex h-full flex-col border-r border-white/[0.07] bg-gradient-to-b from-[#0D0E12] via-[#0B0C0F] to-[#09090B]">
      {/* Logo */}
      <div className="flex h-[76px] shrink-0 items-center gap-3 border-b border-white/[0.07] px-5">
        <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-br from-[#E5C17B] via-[#D4AF37] to-[#9A742B] text-[#09090B] shadow-[0_0_20px_-4px_rgba(229,193,123,0.45)] ring-1 ring-white/15">
          <Hotel className="h-4 w-4 text-[#09090B]" />
        </div>
        <div className="flex flex-col leading-tight">
          <span className="text-[13px] font-bold tracking-tight text-[#F8F6F0]">LodgeCore PMS</span>
          <span className="text-[9px] font-semibold uppercase tracking-[0.22em] text-[#E5C17B]">Cash operations</span>
        </div>
      </div>

      {/* Nav */}
      <div className="flex flex-1 flex-col gap-7 overflow-y-auto px-3 py-5">
        {CASH_MANAGEMENT_NAV.map((section) => {
          const visibleItems = section.children.filter((item) => {
            const role = String((session.user as any).role || '').toUpperCase();
            return (!item.roles || item.roles.includes(role)) &&
              (!item.module || enabledModules.includes(item.module));
          });
          if (visibleItems.length === 0) return null;
          return (
          <div key={section.name} className="flex flex-col gap-1">
            <div className="mb-2 flex items-center gap-2 px-3">
              <span className="flex h-5 w-5 items-center justify-center rounded-md border border-[#E5C17B]/25 bg-[#E5C17B]/10"><section.icon className="h-3 w-3 text-[#E5C17B]" /></span>
              <h3 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
                {section.name}
              </h3>
            </div>
            {visibleItems.map((item) => {
              const isActive =
                pathname === item.href || pathname?.startsWith(`${item.href}/`);
              if ((item as any).roles && !(item as any).roles.includes(String((session.user as any).role || '').toUpperCase())) return null;
              if ((item as any).module && !enabledModules.includes((item as any).module)) return null;
              return (
                <Link
                  key={item.name}
                  href={item.href}
                  onClick={onNavigate}
                  className={cn(
                    'group relative flex items-center rounded-xl px-3 py-2.5 text-[13px] font-medium transition-all duration-200',
                    isActive
                      ? 'border border-[#E5C17B]/35 bg-[#E5C17B]/12 text-[#F6DFB0] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_0_20px_-8px_rgba(229,193,123,0.45)]'
                      : 'border border-transparent text-zinc-400 hover:bg-white/[0.05] hover:text-[#F8F6F0]'
                  )}
                >
                  <span className={cn('mr-3 h-1.5 w-1.5 rounded-full transition-colors', isActive ? 'bg-[#E5C17B]' : 'bg-zinc-700 group-hover:bg-[#E5C17B]/70')} />
                  {item.name}
                  {isActive && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[#E5C17B] shadow-[0_0_8px_rgba(229,193,123,0.9)]" />}
                </Link>
              );
            })}
          </div>
          );
        })}
      </div>

      {/* User footer */}
      <div className="shrink-0 border-t border-white/[0.07] p-3">
        <DropdownMenu>
          <DropdownMenuTrigger className="group flex w-full items-center gap-3 rounded-xl px-2 py-2.5 outline-none transition-colors hover:bg-white/[0.07]">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#E5C17B]/30 via-[#D4AF37]/20 to-[#9A742B]/30 border border-[#E5C17B]/35 text-xs font-semibold text-[#F8F6F0]">
                {userInitials}
              </div>
              <div className="flex flex-1 flex-col items-start overflow-hidden">
                <span className="truncate text-sm font-medium text-[#F8F6F0] w-full text-left">
                  {userFullName}
                </span>
                <span className="truncate text-xs text-zinc-500 w-full text-left">
                  {(session.user as any)?.role?.replace(/_/g, ' ') || 'Staff'}
                </span>
              </div>
              <ChevronDown className="h-3.5 w-3.5 text-zinc-500 shrink-0 group-hover:text-zinc-300 transition-colors" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56" sideOffset={8}>
            <DropdownMenuItem
              className="text-red-600 focus:text-red-600 focus:bg-red-50 cursor-pointer"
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
    <div className="flex h-screen bg-[#09090B] cashier-dark-surface font-sans overflow-hidden">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/65 backdrop-blur-sm z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <div
        className={cn(
          'fixed inset-y-0 left-0 w-64 z-50 flex flex-col transition-transform duration-300 ease-in-out lg:translate-x-0 lg:static lg:inset-auto',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        {/* Mobile close */}
        <button
          className="absolute top-4 right-4 text-zinc-400 hover:text-white lg:hidden z-10"
          onClick={() => setSidebarOpen(false)}
        >
          <X className="h-5 w-5" />
        </button>
        <Sidebar onNavigate={() => setSidebarOpen(false)} />
      </div>

      {/* Main */}
      <main className="relative flex-1 flex flex-col h-screen overflow-hidden min-w-0 bg-[#09090B]">
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#09090B]/95 px-3 shadow-[0_6px_24px_rgba(0,0,0,0.45)] backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="icon"
              className="h-9 w-9 border-white/[0.1] bg-[#14161D] text-[#F8F6F0] hover:bg-white/[0.08] lg:hidden"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open cash management navigation"
            >
              <Menu className="h-4 w-4" />
            </Button>
            <div className="hidden lg:flex items-center gap-2.5">
              <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_0_4px_rgba(52,211,153,0.14)]" />
              <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-zinc-300">
                General Cashier Treasury
              </span>
              <span className="rounded-full border border-[#E5C17B]/25 bg-[#E5C17B]/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E5C17B]">
                Custody & Control
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2.5 lg:hidden">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#E5C17B]">Cash operations</span>
            {hasMultipleProperties && <PropertySelector onMultiplePropertiesChange={setHasMultipleProperties} />}
            <AppSwitcher enabledModules={enabledModules} />
          </div>
          <div className="hidden lg:flex items-center gap-3">
            {hasMultipleProperties && (
              <PropertySelector onMultiplePropertiesChange={setHasMultipleProperties} />
            )}
            <AppSwitcher enabledModules={enabledModules} />
          </div>
        </header>

        {/* Page content */}
        <div className="flex-1 overflow-y-auto bg-transparent">
          {/* Mount the selector even when the header is hidden so property access is resolved. */}
          {!hasMultipleProperties && (
            <div className="hidden">
              <PropertySelector onMultiplePropertiesChange={setHasMultipleProperties} />
            </div>
          )}
          {children}
        </div>
      </main>
    </div>
  );
}
