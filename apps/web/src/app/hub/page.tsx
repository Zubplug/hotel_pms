import React from 'react';
import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import prisma from '@hotel-pms/db';
import { HubStatusBanner } from '@/components/hub/HubStatusBanner';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  Clock3,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { NavigationLoadingLink } from '@/components/navigation/NavigationLoadingLink';
import { getNavigationModules } from '@/lib/auth/navigation-entitlements';
import { filterWorkspaceTiles } from '@/lib/auth/workspace-tiles';

export const dynamic = 'force-dynamic';

/**
 * Role-based landing page resolver.
 * Returns the direct dashboard URL for roles that should open a focused
 * workspace immediately. Finance and audit roles intentionally remain on
 * the Hub so they can choose between their permitted workspaces without
 * bypassing the workspace switcher.
 */
function getDirectLandingUrl(
  role: string,
  capabilities: string[],
  isLodgeCoreAdmin: boolean
): string | null {
  if (isLodgeCoreAdmin) {
    return '/hq';
  }

  // Super admins and management roles → Management Dashboard
  if (
    ['CEO', 'SUPER_ADMIN', 'GENERAL_MANAGER', 'MANAGER', 'DIRECTOR'].includes(role)
  ) {
    return '/management';
  }

  // Front desk roles → Front Desk workspace
  if (['RECEPTIONIST', 'FRONT_DESK'].includes(role)) {
    return '/frontdesk';
  }

  // Accountants, general cashiers and night auditors use the Hub as their
  // landing page. Their role-scoped tiles still expose only the workspaces
  // they are authorized to use.
  if (['ACCOUNTANT', 'GENERAL_CASHIER', 'NIGHT_AUDITOR'].includes(role)) {
    return null;
  }

  // HR roles → HR & Payroll workspace
  if (['HR_MANAGER', 'PAYROLL_OFFICER', 'PAYROLL_APPROVER', 'HR_OFFICER'].includes(role)) {
    return '/hr';
  }

  // Stock / Procurement roles → Inventory dashboard
  if (['STOCK_MANAGER', 'STOCK_KEEPER', 'PROCUREMENT_MANAGER', 'OUTLET_HEAD'].includes(role)) {
    return '/inventory';
  }

  // Pool operators → Swimming Pool operations
  if (role === 'POOL_OPERATOR') {
    return '/pos/swimming-pool';
  }

  // Combined housekeeping and maintenance managers get a dedicated operating shell.
  if (role === 'HOUSEKEEPING_MAINTENANCE_MANAGER' ||
      (capabilities.includes('ACCESS_HOUSEKEEPING') && capabilities.includes('ACCESS_MAINTENANCE'))) {
    return '/housekeeping-manager';
  }

  // F&B Roles → F&B Dashboard
  if (['FNB_MANAGER', 'RESTAURANT_MANAGER', 'BANQUET_MANAGER', 'EVENT_MANAGER'].includes(role)) {
    return '/fnb/dashboard';
  }

  // Kitchen staff → Kitchen workspace
  if (['KITCHEN_STAFF', 'CHEF', 'HEAD_CHEF', 'KITCHEN_MANAGER'].includes(role) ||
      capabilities.includes('ACCESS_KITCHEN')) {
    return '/fnb/kitchen';
  }

  // Single-capability staff (e.g. housekeeping-only, POS-only)
  if (capabilities.length === 1) {
    const singleCapMap: Record<string, string> = {
      ACCESS_FRONT_DESK: '/frontdesk',
      ACCESS_HOUSEKEEPING: '/housekeeping',
      ACCESS_POS: '/pos',
      ACCESS_CASH_MANAGEMENT: '/cash-management',
      ACCESS_INVENTORY: '/inventory',
      ACCESS_MAINTENANCE: '/maintenance',
      ACCESS_NIGHT_AUDIT: '/night-audit',
    };
    return singleCapMap[capabilities[0]] ?? null;
  }

  // Multi-capability staff → show hub tile picker
  return null;
}

export default async function HubPage({
  searchParams,
}: {
  searchParams?: Promise<{ pick?: string }>;
}) {
  const session = await auth();
  if (!session?.user) {
    redirect('/login');
  }

  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const isPickerRequested = resolvedSearchParams?.pick === '1';

  const { id: userId, email, role, capabilities = [], propertyId, isLodgeCoreAdmin, isSuperAdmin } = session.user as any;
  const userName = session.user.name || email?.split('@')[0] || 'User';
  // Smart role-based redirect on initial sign-in unless the operator explicitly opened the Hub picker.
  const directUrl = !isPickerRequested
    ? getDirectLandingUrl(role, capabilities, isLodgeCoreAdmin)
    : null;
  if (directUrl) {
    redirect(directUrl);
  }

  const enabledModules = await getNavigationModules(userId, propertyId);

  const property = propertyId
    ? await prisma.property.findUnique({ where: { id: propertyId }, select: { businessDate: true } })
    : null;
  const effectiveBusinessDate = property?.businessDate ?? new Date();
  const businessDate = effectiveBusinessDate.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });

  // 1. Fetch My Shift details (e.g. active POS Session)
  let activePosSession = null;
  if (capabilities.includes('ACCESS_POS') && propertyId) {
    activePosSession = await prisma.posSession.findFirst({
      where: { 
        outlet: { propertyId: propertyId },
        status: 'OPEN',
        openedBy: userId
      },
      include: { outlet: true }
    });
  }

  // 2. Fetch Tasks/Alerts (Conflicts, Low Stock)
  let syncConflictsCount = 0;
  if (capabilities.includes('ACCESS_SYNC_CENTER') && propertyId) {
    syncConflictsCount = await prisma.syncConflict.count({
      where: { propertyId, status: 'PENDING' }
    });
  }

  let inventoryAlertsCount = 0;
  if (capabilities.includes('ACCESS_INVENTORY') && propertyId) {
    inventoryAlertsCount = await prisma.inventoryAlert.count({
      where: { propertyId, status: 'OPEN' }
    });
  }

  let roomsClean = 0;
  if (capabilities.includes('ACCESS_HOUSEKEEPING') && propertyId) {
    roomsClean = await prisma.room.count({
      where: { propertyId, status: 'CLEAN' }
    });
  }

  const visibleTiles = filterWorkspaceTiles({
    surface: 'hub',
    role,
    capabilities,
    isSuperAdmin: Boolean(isSuperAdmin || isLodgeCoreAdmin),
    enabledModules,
  });

  const tileDescriptions: Record<string, string> = {
    frontdesk: 'Reservations, guests, arrivals and departures',
    pos: 'Sales, payments and outlet operations',
    housekeeping: 'Room status, tasks and service coordination',
    'cash-management': 'Cashier sessions, floats and handovers',
    accountant: 'Financial controls, ledgers and accounting',
    inventory: 'Stock, purchasing and operational supply',
    maintenance: 'Work orders and property maintenance',
    management: 'Property performance and operating controls',
    reports: 'Operational reports and business insight',
    hr: 'People, payroll and employee operations',
    'night-audit': 'Business-date close and audit controls',
    'sync-center': 'Offline activity and synchronization health',
  };

  const roleLabel = String(role || 'TEAM MEMBER')
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());

  return (
    <div className="relative flex-1 overflow-hidden pb-12">
      <div className="pointer-events-none absolute -left-32 top-24 h-96 w-96 rounded-full bg-cyan-500/10 blur-3xl" />
      <div className="pointer-events-none absolute -right-40 top-0 h-[32rem] w-[32rem] rounded-full bg-indigo-500/10 blur-3xl" />
      <HubStatusBanner 
        user={{ name: userName, role: role, propertyId }} 
        businessDate={businessDate} 
      />

      <div className="relative mx-auto w-full max-w-[1500px] px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
        <section className="relative overflow-hidden rounded-[2rem] border border-white/10 bg-gradient-to-br from-[#10243d] via-[#0d1b31] to-[#11152b] p-6 shadow-[0_24px_80px_rgba(0,0,0,.24)] sm:p-8 lg:p-10">
          <div className="absolute right-0 top-0 h-full w-1/2 bg-[radial-gradient(circle_at_top_right,rgba(45,212,191,.18),transparent_58%)]" />
          <div className="relative flex flex-col justify-between gap-8 lg:flex-row lg:items-end">
            <div>
              <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-cyan-300/20 bg-cyan-300/10 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[.18em] text-cyan-200">
                <Sparkles className="h-3.5 w-3.5" /> LodgeCore workspace hub
              </div>
              <p className="mb-2 text-sm font-medium text-slate-400">Good morning, {userName}</p>
              <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-white sm:text-5xl">
                Your property, <span className="text-cyan-300">in one view.</span>
              </h2>
              <p className="mt-4 max-w-xl text-sm leading-6 text-slate-300 sm:text-base">
                Select an authorised workspace to continue today&apos;s operations. Your access is tailored to your role and property.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:flex sm:items-stretch">
              <div className="rounded-2xl border border-white/10 bg-black/15 px-4 py-3 backdrop-blur-sm">
                <p className="text-[10px] font-bold uppercase tracking-[.16em] text-slate-500">Role</p>
                <p className="mt-1 text-sm font-semibold text-white">{roleLabel}</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-black/15 px-4 py-3 backdrop-blur-sm">
                <p className="text-[10px] font-bold uppercase tracking-[.16em] text-slate-500">Access</p>
                <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-emerald-300"><ShieldCheck className="h-4 w-4" /> Verified</p>
              </div>
            </div>
          </div>
        </section>

        <div className="mt-8 grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_340px]">
          <section>
            <div className="mb-4 flex items-end justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[.2em] text-cyan-300">Available workspaces</p>
                <h3 className="mt-1 text-xl font-semibold text-white">Choose where to work</h3>
              </div>
              <span className="hidden text-xs text-slate-500 sm:block">{visibleTiles.length} authorised workspace{visibleTiles.length === 1 ? '' : 's'}</span>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {visibleTiles.map(tile => (
                <NavigationLoadingLink key={tile.id} href={tile.href} className={`
                  ${tile.color} group relative min-h-[190px] overflow-hidden rounded-3xl border border-white/10 p-5 text-white shadow-[0_14px_35px_rgba(0,0,0,.16)] transition-all duration-200 hover:-translate-y-1 hover:border-white/25 hover:shadow-[0_20px_45px_rgba(0,0,0,.25)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900
                `}>
                  <div className="absolute -right-7 -top-7 h-28 w-28 rounded-full bg-white/10 transition-transform duration-300 group-hover:scale-125" />
                  <div className="relative flex h-full flex-col justify-between">
                    <div className="flex items-start justify-between">
                      <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/15 bg-black/10 shadow-inner">
                        <tile.icon className="h-5 w-5" strokeWidth={1.8} />
                      </div>
                      <ArrowUpRight className="h-5 w-5 text-white/60 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-white" />
                    </div>
                    <div className="mt-8">
                      <span className="text-sm font-bold tracking-[.12em]">{tile.hubLabel}</span>
                      <p className="mt-2 max-w-[18rem] text-xs leading-5 text-white/70">{tileDescriptions[tile.id] || tile.label}</p>
                    </div>
                  </div>
                </NavigationLoadingLink>
              ))}
              
              {visibleTiles.length === 0 && (
                <div className="col-span-full rounded-3xl border border-dashed border-slate-700 bg-slate-800/60 p-10 text-center">
                  <p className="text-slate-400 mb-2">No workspace capabilities assigned.</p>
                  <p className="text-slate-500 text-sm">Please contact your administrator to configure your role.</p>
                </div>
              )}
            </div>
          </section>

          <aside className="space-y-4">
            
            {/* My Shift */}
            <div className="rounded-3xl border border-white/10 bg-white/[.045] p-5 shadow-[0_14px_35px_rgba(0,0,0,.12)] backdrop-blur-sm">
              <div className="mb-5 flex items-center justify-between border-b border-white/10 pb-4">
                <div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-cyan-300">Live context</p><h3 className="mt-1 text-lg font-semibold text-white">My shift</h3></div>
                <Clock3 className="h-5 w-5 text-slate-500" />
              </div>
              
              {activePosSession ? (
                <div className="space-y-3">
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-slate-400">Outlet</span>
                    <span className="font-semibold text-white">{activePosSession.outlet?.name || 'POS Terminal'}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-slate-400">Status</span>
                    <span className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-[10px] font-bold tracking-wider text-emerald-300">OPEN</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-slate-400">Opening float</span>
                    <span className="font-semibold text-white">₦{Number(activePosSession.openingCash).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-slate-400">Expected cash</span>
                    <span className="font-semibold text-white">₦{Number(activePosSession.expectedCash).toFixed(2)}</span>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-slate-400">Department</span>
                    <span className="font-semibold text-white">{role === 'FRONT_DESK' ? 'Front Desk' : role}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-slate-400">Shift</span>
                    <span className="rounded-full border border-blue-400/25 bg-blue-400/10 px-2.5 py-1 text-[10px] font-bold tracking-wider text-blue-300">DAY</span>
                  </div>
                </div>
              )}
            </div>

            {/* Today's Attention */}
            <div className="rounded-3xl border border-white/10 bg-white/[.045] p-5 shadow-[0_14px_35px_rgba(0,0,0,.12)] backdrop-blur-sm">
              <div className="mb-5 flex items-center justify-between border-b border-white/10 pb-4">
                <div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-amber-300">Stay informed</p><h3 className="mt-1 text-lg font-semibold text-white">Today&apos;s attention</h3></div>
                <ChevronRight className="h-5 w-5 text-slate-500" />
              </div>
              
              <ul className="space-y-3">
                {capabilities.includes('ACCESS_SYNC_CENTER') && (
                  <li className="flex items-center gap-3">
                    {syncConflictsCount > 0 ? (
                      <><AlertTriangle className="h-5 w-5 text-rose-400" /> <span className="text-sm text-slate-200"><span className="font-bold text-white">{syncConflictsCount}</span> sync conflicts</span></>
                    ) : (
                      <><CheckCircle2 className="h-5 w-5 text-emerald-400" /> <span className="text-sm text-slate-400">No sync conflicts</span></>
                    )}
                  </li>
                )}
                
                {capabilities.includes('ACCESS_INVENTORY') && (
                  <li className="flex items-center gap-3">
                    {inventoryAlertsCount > 0 ? (
                      <><AlertTriangle className="h-5 w-5 text-amber-400" /> <span className="text-sm text-slate-200"><span className="font-bold text-white">{inventoryAlertsCount}</span> low-stock items</span></>
                    ) : (
                      <><CheckCircle2 className="h-5 w-5 text-emerald-400" /> <span className="text-sm text-slate-400">Inventory healthy</span></>
                    )}
                  </li>
                )}
                
                {capabilities.includes('ACCESS_HOUSEKEEPING') && (
                  <li className="flex items-center gap-3">
                    <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                    <span className="text-sm text-slate-200"><span className="font-bold text-white">{roomsClean}</span> rooms clean</span>
                  </li>
                )}

                {/* Generic fallback if no specific alerts */}
                {!capabilities.includes('ACCESS_SYNC_CENTER') && !capabilities.includes('ACCESS_INVENTORY') && !capabilities.includes('ACCESS_HOUSEKEEPING') && (
                  <li className="rounded-2xl border border-emerald-400/15 bg-emerald-400/5 px-3 py-3 text-sm text-slate-400">You have no pending alerts.</li>
                )}
              </ul>
            </div>

          </aside>
        </div>
      </div>
    </div>
  );
}
