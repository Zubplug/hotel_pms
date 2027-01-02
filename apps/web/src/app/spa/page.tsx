'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Building2,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  Clock,
  CreditCard,
  DoorOpen,
  Gift,
  MessageCircle,
  Monitor,
  Package,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import {
  computeSessionElapsedSeconds,
  formatDurationClock,
  formatNaira,
  formatTimeShort,
  SpaRoomLite,
  statusBadgeClass,
} from '@/lib/spa/phase2-types';
import type { CommandCenterState } from '@/lib/spa/scheduler-engine';
import {
  SpaDashboardSkeleton,
  SpaEmptyState,
  SpaKpiCard,
  SpaPageHeader,
  SpaSectionCard,
} from '@/components/spa/admin/SpaAdminPrimitives';
import {
  SpaAppointmentPipeline,
  SpaDepartmentBars,
  SpaPaymentMixChart,
  SpaRevenueTrendChart,
  type DailyRevenuePoint,
  type DepartmentRevenueRow,
  type PaymentMethodSlice,
} from '@/components/spa/admin/SpaRevenueCharts';
import { SpaGatewayBalancesCard } from '@/components/spa/admin/SpaGatewayBalancesCard';

type RankedItem = { name: string; quantity: number; revenue: number };
type TherapistLeader = {
  therapistId: string;
  displayName: string;
  sessionsCompleted: number;
  serviceValue: number;
  commissionEarned: number;
};
type RecentTransaction = {
  id: string;
  orderNumber: string;
  customerName: string;
  itemSummary: string;
  status: string;
  paymentStatus: string;
  total: number;
  createdAt: string;
};
type RecentBooking = {
  id: string;
  appointmentNumber: string;
  customerName: string;
  source: string;
  status: string;
  serviceSummary: string;
  estimatedTotal: number;
  scheduledStart: string;
  createdAt: string;
};

type CommandCenterPayload = {
  operatingMode: 'STANDALONE' | 'HOTEL_INTEGRATED';
  isMobileOnly?: boolean;
  propertyId: string;
  defaultLocationId: string;
  offlineSnapshot?: boolean;
  locations: Array<{
    id: string;
    name: string;
    code: string;
    timezone: string;
    defaultTurnaroundMinutes: number;
    allowOnlineBooking: boolean;
    posOutlet: { id: string; name: string; type: string; posType: string; desktopTerminalEnabled: boolean } | null;
    warehouse: { id: string; name: string; isActive: boolean } | null;
  }>;
  rooms: SpaRoomLite[];
  setupCounts: {
    services: number;
    therapists: number;
    rooms: number;
    equipment: number;
  };
  kpis: {
    todayServiceRevenue: number;
    todayRetailRevenue: number;
    periodTotalRevenue?: number;
    periodServiceRevenue?: number;
    periodRetailRevenue?: number;
    productsSoldToday?: number;
    productsSoldPeriod?: number;
    todayOrdersCount?: number;
    membershipRedemptionsToday: number;
    outstandingCommissionLiability: number;
    outstandingPaymentsTotal?: number;
    discountTotal?: number;
    refundTotal?: number;
    lowStockCount: number;
    expiringBatchesCount: number;
    posConversionPct: number;
    completionRatePct?: number;
    periodAppointments?: number;
    periodCompletedAppointments?: number;
    pendingConsultationsCount?: number;
    activeCustomersCount?: number;
    walkInsToday?: number;
  };
  todayStatusCounts?: {
    pending: number;
    confirmed: number;
    checkedIn: number;
    inProgress: number;
    completed: number;
    cancelled: number;
    walkIns: number;
  };
  analytics?: {
    windowDays: number;
    dailyRevenueSeries: DailyRevenuePoint[];
    revenueByDepartment: DepartmentRevenueRow[];
    paymentMethodBreakdown: PaymentMethodSlice[];
    topServices: RankedItem[];
    topProducts: RankedItem[];
    therapistLeaderboard: TherapistLeader[];
  };
  activity?: {
    recentTransactions: RecentTransaction[];
    recentBookings: RecentBooking[];
  };
  opsBoard: CommandCenterState;
};

type AnalyticsOverride = {
  windowDays: number;
  periodTotalRevenue: number;
  periodServiceRevenue: number;
  periodRetailRevenue: number;
  posConversionPct: number;
  completionRatePct: number;
  productsSoldPeriod: number;
  outstandingPaymentsTotal: number;
  dailyRevenueSeries: DailyRevenuePoint[];
  revenueByDepartment: DepartmentRevenueRow[];
  paymentMethodBreakdown: PaymentMethodSlice[];
  topServices: RankedItem[];
  topProducts: RankedItem[];
  therapistLeaderboard: TherapistLeader[];
  recentTransactions: RecentTransaction[];
};

const MANAGER_ROLES = ['CEO', 'SUPER_ADMIN', 'GENERAL_MANAGER', 'MANAGER', 'ADMIN', 'DIRECTOR', 'SPA_MANAGER'];

function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '';
  const diffMin = Math.floor((Date.now() - ts) / 60_000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const hrs = Math.floor(diffMin / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(iso).toLocaleDateString('en-NG', { month: 'short', day: 'numeric' });
}

export default function SpaManagerDashboardPage() {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const { data: session } = useLodgeCoreSession();
  const [data, setData] = useState<CommandCenterPayload | null>(null);
  const [analyticsDays, setAnalyticsDays] = useState<7 | 30 | 90>(30);
  const [analyticsOverride, setAnalyticsOverride] = useState<AnalyticsOverride | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [activityTab, setActivityTab] = useState<'BOOKINGS' | 'TRANSACTIONS'>('BOOKINGS');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [showSetup, setShowSetup] = useState(false);

  const user = session?.user as
    | { role?: string | null; isSuperAdmin?: boolean; isLodgeCoreAdmin?: boolean }
    | undefined;
  const role = String(user?.role || '').toUpperCase();
  const isManagerOrAdmin = Boolean(
    user?.isSuperAdmin || user?.isLodgeCoreAdmin || !role || MANAGER_ROLES.includes(role),
  );

  const loadCommandCenter = useCallback(
    async (silent = false) => {
      const cached = !silent ? getSpaViewCache<CommandCenterPayload>('spa_command_center') : null;
      if (cached) {
        setData(cached);
        setLoading(false);
      } else if (!silent) {
        setLoading(true);
      }
      const res = await provider.spa.getCommandCenter();
      if (res.error) {
        if (!cached) setError(res.error);
      } else if (res.data) {
        const next = res.data as CommandCenterPayload;
        setError('');
        setData(next);
        setSpaViewCache('spa_command_center', next);
      }
      if (!silent) setLoading(false);
    },
    [provider],
  );

  useSpaPageLoading(loading && !data);

  useEffect(() => {
    void loadCommandCenter();
    const poll = setInterval(() => void loadCommandCenter(true), 25_000);
    return () => clearInterval(poll);
  }, [loadCommandCenter]);

  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  async function handleSelectWindow(days: 7 | 30 | 90) {
    setAnalyticsDays(days);
    if (days === 30 && data?.analytics?.windowDays === 30) {
      setAnalyticsOverride(null);
      return;
    }
    setLoadingAnalytics(true);
    const res = await provider.spa.getReports({ days });
    setLoadingAnalytics(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    const r = res.data;
    if (r) {
      setAnalyticsOverride({
        windowDays: r.windowDays ?? days,
        periodTotalRevenue: Number(r.revenue?.totalRevenue ?? 0),
        periodServiceRevenue: Number(r.revenue?.serviceRevenue ?? 0),
        periodRetailRevenue: Number(r.revenue?.retailRevenue ?? 0),
        posConversionPct: Number(r.operations?.posConversionPct ?? 0),
        completionRatePct: Number(r.operations?.completionRatePct ?? 0),
        productsSoldPeriod: Number(r.inventory?.productsSoldPeriod ?? 0),
        outstandingPaymentsTotal: Number(r.financialControls?.outstandingTotal ?? 0),
        dailyRevenueSeries: r.dailyRevenueSeries ?? [],
        revenueByDepartment: r.revenueByDepartment ?? [],
        paymentMethodBreakdown: r.paymentMethodBreakdown ?? [],
        topServices: (r.salesByService ?? []).slice(0, 5),
        topProducts: (r.salesByProduct ?? []).slice(0, 5),
        therapistLeaderboard: (r.therapistLeaderboard ?? []).slice(0, 5),
        recentTransactions: r.recentTransactions ?? [],
      });
    }
  }

  async function handleMarkRoomReady(roomId: string) {
    setBusyId(roomId);
    const res = await provider.spa.updateRoomStatus(roomId, 'AVAILABLE');
    setBusyId(null);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Treatment room marked Available');
    await loadCommandCenter(true);
  }

  const quickActions = useMemo(() => {
    const actions: Array<{ label: string; href: string; icon: React.ComponentType<{ className?: string }>; primary?: boolean; show: boolean }> = [
      { label: 'Add Treatment', href: '/spa/services?action=new', icon: Sparkles, primary: true, show: isManagerOrAdmin },
      { label: 'Add Therapist', href: '/spa/therapists?action=new', icon: Users, show: isManagerOrAdmin },
      { label: 'Inventory', href: '/spa/inventory', icon: Package, show: isManagerOrAdmin || role.includes('STOCK') },
      { label: 'Packages', href: '/spa/memberships', icon: Gift, show: isManagerOrAdmin },
      { label: 'View Reports', href: '/spa/reports', icon: BarChart3, show: isManagerOrAdmin || role === 'ACCOUNTANT' },
    ];
    return actions.filter((a) => a.show);
  }, [isManagerOrAdmin, role]);

  if (loading && !data) {
    return <SpaDashboardSkeleton />;
  }

  if (error && !data) {
    return (
      <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-sm text-rose-200">
        <p className="font-semibold">Unable to load Spa Dashboard</p>
        <p className="mt-1 text-xs opacity-80">{error}</p>
        <button
          type="button"
          onClick={() => void loadCommandCenter()}
          className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500/25"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  const primaryLocation = data.locations[0];
  const { opsBoard, kpis, setupCounts } = data;
  const { counts } = opsBoard;

  const todayTotalRevenue = Number(kpis.todayServiceRevenue || 0) + Number(kpis.todayRetailRevenue || 0);
  const effectiveWindow = analyticsOverride?.windowDays ?? data.analytics?.windowDays ?? 30;
  const periodTotalRevenue =
    analyticsOverride?.periodTotalRevenue ?? kpis.periodTotalRevenue ?? todayTotalRevenue;
  const periodServiceRevenue =
    analyticsOverride?.periodServiceRevenue ?? kpis.periodServiceRevenue ?? kpis.todayServiceRevenue;
  const periodRetailRevenue =
    analyticsOverride?.periodRetailRevenue ?? kpis.periodRetailRevenue ?? kpis.todayRetailRevenue;
  const posConversionPct = analyticsOverride?.posConversionPct ?? kpis.posConversionPct ?? 0;
  const completionRatePct = analyticsOverride?.completionRatePct ?? kpis.completionRatePct ?? 0;
  const productsSoldPeriod = analyticsOverride?.productsSoldPeriod ?? kpis.productsSoldPeriod ?? 0;
  const outstandingPaymentsTotal =
    analyticsOverride?.outstandingPaymentsTotal ?? kpis.outstandingPaymentsTotal ?? 0;

  const dailySeries = analyticsOverride?.dailyRevenueSeries ?? data.analytics?.dailyRevenueSeries ?? [];
  const departmentRows = analyticsOverride?.revenueByDepartment ?? data.analytics?.revenueByDepartment ?? [];
  const paymentMix = analyticsOverride?.paymentMethodBreakdown ?? data.analytics?.paymentMethodBreakdown ?? [];
  const topServices = analyticsOverride?.topServices ?? data.analytics?.topServices ?? [];
  const topProducts = analyticsOverride?.topProducts ?? data.analytics?.topProducts ?? [];
  const therapistLeaderboard =
    analyticsOverride?.therapistLeaderboard ?? data.analytics?.therapistLeaderboard ?? [];
  const recentTransactions =
    analyticsOverride?.recentTransactions ?? data.activity?.recentTransactions ?? [];
  const recentBookings = data.activity?.recentBookings ?? [];

  const statusBreakdown = data.todayStatusCounts ?? {
    pending: opsBoard.upcomingQueue.filter((a) => String(a.status).toUpperCase() === 'PENDING' || String(a.status).toUpperCase() === 'BOOKED').length,
    confirmed: opsBoard.upcomingQueue.filter((a) => String(a.status).toUpperCase() === 'CONFIRMED').length,
    checkedIn: opsBoard.waitingQueue.length,
    inProgress: opsBoard.activeSessions.length,
    completed: opsBoard.awaitingCheckout.length,
    cancelled: 0,
    walkIns: kpis.walkInsToday ?? 0,
  };

  const setupChecklist = [
    {
      label: 'Spa Location, Outlet & Store provisioned',
      done: Boolean(primaryLocation?.posOutlet && primaryLocation?.warehouse),
      href: '/spa/settings',
    },
    {
      label: `Treatments & Services configured (${setupCounts.services} active)`,
      done: setupCounts.services > 0,
      href: '/spa/services',
    },
    {
      label: `Therapists & Specialists added (${setupCounts.therapists} active)`,
      done: setupCounts.therapists > 0,
      href: '/spa/therapists',
    },
    {
      label: `Treatment Rooms configured (${setupCounts.rooms} active)`,
      done: setupCounts.rooms > 0,
      href: '/spa/rooms',
    },
  ];
  const completedSteps = setupChecklist.filter((step) => step.done).length;
  const setupIncomplete = completedSteps < setupChecklist.length;

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-6">
      {/* ── Page Header & Timeframe Controls ─────────────────────── */}
      <SpaPageHeader
        eyebrow="Spa Manager Command Center"
        title={primaryLocation?.name || 'Spa Operations Dashboard'}
        description={
          data.operatingMode === 'HOTEL_INTEGRATED'
            ? 'Live overview across Hotel PMS + Spa appointments, revenue performance, specialists, rooms, and inventory.'
            : 'Real-time operational overview — revenue, appointments, specialists, retail sales, and floor activity.'
        }
        badges={
          <>
            <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.04] px-2.5 py-0.5 text-[10px] font-semibold text-slate-300">
              <Building2 className="h-3 w-3 text-[#d894a3]" />
              {data.operatingMode === 'HOTEL_INTEGRATED' ? 'Hotel + Spa' : 'Standalone Spa'}
            </span>
            {isDesktopMode && (
              <span className="rounded-full border border-teal-500/30 bg-teal-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-teal-300">
                Offline-Ready
              </span>
            )}
            {(isManagerOrAdmin || role === 'ACCOUNTANT') && (data as any).subscription?.expiresAt && (
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                  (data as any).subscription.status === 'PAST_DUE' || (data as any).subscription.daysRemaining <= 7
                    ? 'border-amber-400/35 bg-amber-500/15 text-amber-200'
                    : 'border-white/[0.1] bg-white/[0.04] text-slate-300'
                }`}
              >
                <Clock className="h-3 w-3" />
                {(data as any).subscription.planName}
                {(data as any).subscription.status === 'TRIALING' ? ' (Trial)' : ''}
                {' · '}
                {(data as any).subscription.status === 'TRIALING' ? 'Ends ' : 'Renews '}
                {new Date((data as any).subscription.expiresAt).toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}
              </span>
            )}
          </>
        }
        actions={
          <>
            {!data.offlineSnapshot && (
              <div className="inline-flex items-center rounded-xl border border-white/[0.08] bg-[#0c1624] p-0.5">
                {([7, 30, 90] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => void handleSelectWindow(d)}
                    disabled={loadingAnalytics}
                    className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
                      analyticsDays === d
                        ? 'bg-white/[0.12] text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {d}D
                  </button>
                ))}
              </div>
            )}
          </>
        }
      />

      {/* ── Role-Aware Quick Actions Strip ───────────────────────── */}
      <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
        {quickActions.map((action) => {
          const Icon = action.icon;
          return (
            <Link
              key={action.label}
              href={action.href}
              className={
                action.primary
                  ? 'inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-teal-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-teal-400'
                  : 'inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#0c1624] px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-[#d894a3]/35 hover:bg-white/[0.05] hover:text-white'
              }
            >
              <Icon className="h-3.5 w-3.5" />
              {action.label}
            </Link>
          );
        })}
      </div>

      {/* ── Proactive Subscription / Trial Expiry Banner (Admin only) ── */}
      {(isManagerOrAdmin || role === 'ACCOUNTANT') &&
        (data as any).subscription?.expiresAt &&
        ((data as any).subscription.status === 'PAST_DUE' ||
          (data as any).subscription.status === 'TRIALING' ||
          (data as any).subscription.daysRemaining <= 7) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/30 bg-amber-500/[0.08] px-4 py-3 text-xs text-amber-100">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <div>
                <span className="font-semibold text-amber-200">
                  {(data as any).subscription.status === 'PAST_DUE'
                    ? 'Subscription past due'
                    : (data as any).subscription.status === 'TRIALING'
                      ? `${(data as any).subscription.planName} trial ends in ${(data as any).subscription.daysRemaining} day${(data as any).subscription.daysRemaining === 1 ? '' : 's'}`
                      : `${(data as any).subscription.planName} expires in ${(data as any).subscription.daysRemaining} day${(data as any).subscription.daysRemaining === 1 ? '' : 's'}`}
                </span>
                {' · '}
                {new Date((data as any).subscription.expiresAt).toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
                . Renew early to keep PMS, Spa, and offline desktop access uninterrupted.
              </div>
            </div>
            <Link
              href="/spa/settings#subscription"
              className="shrink-0 font-semibold text-amber-200 underline hover:text-white"
            >
              View Plan &amp; Renew →
            </Link>
          </div>
        )}

      {/* ── Connected Gateway Balances & Pending Settlements (Online Admin/Finance only) ── */}
      {(isManagerOrAdmin || role === 'ACCOUNTANT') && !isDesktopMode && (
        <SpaGatewayBalancesCard variant="card" propertyId={data.propertyId} />
      )}

      {/* ── Delayed Arrivals & Live Alert Banner ─────────────────── */}
      {opsBoard.delayedQueue.length > 0 && (
        <div className="rounded-2xl border border-amber-500/35 bg-amber-500/[0.08] p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-300">
              <AlertTriangle className="h-4 w-4" />
              Delayed Arrivals ({opsBoard.delayedQueue.length})
            </div>
            <Link href="/spa/calendar" className="text-xs font-medium text-amber-200 hover:underline">
              Open Calendar →
            </Link>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {opsBoard.delayedQueue.map(({ appointment, item, delayMinutes }) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-[#08111e] px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-white">{appointment.customerName}</div>
                  <div className="truncate text-[11px] text-amber-300">
                    {delayMinutes}m overdue · {item.service?.name || 'Treatment'} ({formatTimeShort(appointment.scheduledStart)})
                  </div>
                </div>
                <span className="shrink-0 rounded-lg border border-amber-400/35 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200">
                  Overdue
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Primary KPI Grid (8 Real Operational Metrics) ────────── */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <SpaKpiCard
          label="Today's Revenue"
          value={data.offlineSnapshot ? 'Offline' : formatNaira(todayTotalRevenue)}
          sublabel={
            data.offlineSnapshot
              ? 'Local offline session'
              : `${formatNaira(kpis.todayServiceRevenue)} svc · ${formatNaira(kpis.todayRetailRevenue)} retail`
          }
          icon={Sparkles}
          tone="teal"
          href="/spa/reports"
        />
        <SpaKpiCard
          label={`${effectiveWindow}-Day Revenue`}
          value={data.offlineSnapshot ? 'Offline' : formatNaira(periodTotalRevenue)}
          sublabel={
            data.offlineSnapshot
              ? `${kpis.posConversionPct}% POS conversion`
              : `${posConversionPct}% POS conversion`
          }
          icon={TrendingUp}
          tone="rose"
          href="/spa/reports"
        />
        <SpaKpiCard
          label="Appointments Today"
          value={counts.appointmentsToday}
          sublabel={
            data.isMobileOnly
              ? `${counts.waitingGuests} awaiting dispatch · ${counts.activeTreatments} active`
              : `${statusBreakdown.walkIns} walk-in · ${counts.waitingGuests} waiting`
          }
          icon={CalendarClock}
          tone="sky"
          href="/spa/calendar"
        />
        <SpaKpiCard
          label="Completed Treatments"
          value={kpis.periodCompletedAppointments ?? statusBreakdown.completed}
          sublabel={
            data.offlineSnapshot
              ? `${counts.activeTreatments} active now`
              : `${completionRatePct}% completion rate (${effectiveWindow}d)`
          }
          icon={CheckCircle2}
          tone="teal"
          href="/spa/live"
        />
        <SpaKpiCard
          label="Outstanding Payments"
          value={data.offlineSnapshot ? 'Offline' : formatNaira(outstandingPaymentsTotal)}
          sublabel={`${opsBoard.awaitingCheckout.length} pending settlement`}
          icon={Wallet}
          tone="amber"
          href="/spa/reports"
        />
        <SpaKpiCard
          label="Available Therapists"
          value={`${counts.availableTherapists}/${counts.availableTherapists + counts.workingTherapists}`}
          sublabel={
            data.isMobileOnly
              ? `${counts.workingTherapists} on mobile dispatch`
              : `${counts.roomUtilizationPct}% room utilization`
          }
          icon={UserCheck}
          tone="sky"
          href="/spa/therapists"
        />
        <SpaKpiCard
          label="Products Sold"
          value={data.offlineSnapshot ? '—' : productsSoldPeriod}
          sublabel={`${kpis.productsSoldToday ?? 0} today · ${kpis.lowStockCount} low stock`}
          icon={ShoppingBag}
          tone="gold"
          href="/spa/inventory"
        />
        <SpaKpiCard
          label="Active Customers"
          value={data.offlineSnapshot ? '—' : (kpis.activeCustomersCount ?? 0)}
          sublabel={`${kpis.membershipRedemptionsToday} credit redemptions · ${kpis.pendingConsultationsCount ?? 0} consults`}
          icon={Users}
          tone="rose"
          href="/spa/customers"
        />
      </div>

      {/* ── Revenue Analytics Row (Recharts) ─────────────────────── */}
      {!data.offlineSnapshot && (
        <div className="grid gap-5 lg:grid-cols-3">
          <SpaSectionCard
            className="lg:col-span-2"
            title={`Revenue Trend (Last ${effectiveWindow} Days)`}
            subtitle={`Service ${formatNaira(periodServiceRevenue)} · Retail ${formatNaira(periodRetailRevenue)}`}
            icon={TrendingUp}
            action={
              <Link href="/spa/reports" className="text-xs font-medium text-teal-300 hover:underline">
                Full Report →
              </Link>
            }
          >
            <SpaRevenueTrendChart data={dailySeries} windowDays={effectiveWindow} />
          </SpaSectionCard>

          <SpaSectionCard
            title="Payment Method Mix"
            subtitle={`Confirmed collections (${effectiveWindow}d)`}
            icon={CreditCard}
          >
            <SpaPaymentMixChart data={paymentMix} />
          </SpaSectionCard>
        </div>
      )}

      {/* ── Appointment Pipeline & Revenue by Department ─────────── */}
      <div className="grid gap-5 lg:grid-cols-2">
        <SpaSectionCard
          title="Today's Appointment Overview"
          subtitle={
            data.isMobileOnly
              ? `${counts.appointmentsToday} scheduled today · ${counts.waitingGuests} awaiting dispatch`
              : `${counts.appointmentsToday} scheduled today · ${statusBreakdown.walkIns} walk-in`
          }
          icon={CalendarClock}
          action={
            <Link href="/spa/calendar" className="text-xs font-medium text-teal-300 hover:underline">
              Open Calendar →
            </Link>
          }
        >
          <SpaAppointmentPipeline counts={statusBreakdown} />
        </SpaSectionCard>

        <SpaSectionCard
          title="Revenue by Department"
          subtitle={`Breakdown over the last ${effectiveWindow} days`}
          icon={BarChart3}
          action={
            <Link href="/spa/services" className="text-xs font-medium text-teal-300 hover:underline">
              Manage Menu →
            </Link>
          }
        >
          <SpaDepartmentBars rows={departmentRows} />
        </SpaSectionCard>
      </div>

      {/* ── Service, Specialist & Product Performance ────────────── */}
      {!data.offlineSnapshot && (
        <div className="grid gap-5 lg:grid-cols-3">
          <SpaSectionCard
            title="Most Booked Treatments"
            subtitle={`Top services (${effectiveWindow}d)`}
            icon={Sparkles}
            action={
              <Link href="/spa/services" className="text-[11px] font-medium text-slate-400 hover:text-white">
                All
              </Link>
            }
          >
            {topServices.length === 0 ? (
              <SpaEmptyState
                icon={Sparkles}
                title="No service sales yet"
                description="Top treatments rank automatically as orders are completed."
                compact
              />
            ) : (
              <div className="space-y-2.5">
                {topServices.map((svc, idx) => (
                  <div
                    key={svc.name}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-[#08111e] px-3 py-2.5 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#d894a3]/10 text-[10px] font-bold text-[#e8b4bf]">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-medium text-white">{svc.name}</p>
                        <p className="text-[10px] text-slate-500">{svc.quantity} sold</p>
                      </div>
                    </div>
                    <span className="shrink-0 font-semibold text-white tabular-nums">
                      {formatNaira(svc.revenue)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </SpaSectionCard>

          <SpaSectionCard
            title="Top Specialists"
            subtitle={`Completed sessions (${effectiveWindow}d)`}
            icon={UserCheck}
            action={
              <Link href="/spa/therapists" className="text-[11px] font-medium text-slate-400 hover:text-white">
                Team
              </Link>
            }
          >
            {therapistLeaderboard.length === 0 ? (
              <SpaEmptyState
                icon={UserCheck}
                title="No completed sessions yet"
                description="Specialist activity updates as treatments are finished."
                compact
              />
            ) : (
              <div className="space-y-2.5">
                {therapistLeaderboard.map((th, idx) => (
                  <div
                    key={th.therapistId}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-[#08111e] px-3 py-2.5 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-teal-500/10 text-[10px] font-bold text-teal-300">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-medium text-white">{th.displayName}</p>
                        <p className="text-[10px] text-slate-500">{th.sessionsCompleted} sessions</p>
                      </div>
                    </div>
                    <span className="shrink-0 font-semibold text-white tabular-nums">
                      {formatNaira(th.serviceValue)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </SpaSectionCard>

          <SpaSectionCard
            title="Best-Selling Products"
            subtitle={`Retail performance (${effectiveWindow}d)`}
            icon={ShoppingBag}
            action={
              <Link href="/spa/inventory" className="text-[11px] font-medium text-slate-400 hover:text-white">
                Stock
              </Link>
            }
          >
            {topProducts.length === 0 ? (
              <SpaEmptyState
                icon={ShoppingBag}
                title="No retail sales yet"
                description="Physical product sales appear here after checkout."
                compact
              />
            ) : (
              <div className="space-y-2.5">
                {topProducts.map((prod, idx) => (
                  <div
                    key={prod.name}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-[#08111e] px-3 py-2.5 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#d4a853]/10 text-[10px] font-bold text-[#e5c177]">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-medium text-white">{prod.name}</p>
                        <p className="text-[10px] text-slate-500">{prod.quantity} units</p>
                      </div>
                    </div>
                    <span className="shrink-0 font-semibold text-white tabular-nums">
                      {formatNaira(prod.revenue)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </SpaSectionCard>
        </div>
      )}

      {/* ── Live Floor Board (3 Columns) ─────────────────────────── */}
      <div className="grid gap-5 lg:grid-cols-3">
        <SpaSectionCard
          title={`Active Treatments (${opsBoard.activeSessions.length})`}
          subtitle="Running floor timers"
          icon={Clock}
          action={
            <Link href="/spa/live" className="text-xs font-medium text-teal-300 hover:underline">
              Live Floor →
            </Link>
          }
        >
          {opsBoard.activeSessions.length === 0 ? (
            <SpaEmptyState
              icon={Clock}
              title="No active sessions right now"
              description="Checked-in treatments appear with live timers once started."
              compact
            />
          ) : (
            <div className="space-y-2.5">
              {opsBoard.activeSessions.map(({ appointment, item }) => {
                const elapsed = computeSessionElapsedSeconds(item.session, nowMs);
                const targetMins = item.service?.durationMinutes ?? 60;
                return (
                  <div key={item.id} className="rounded-xl border border-emerald-500/25 bg-[#08111e] p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-white">{appointment.customerName}</span>
                      <span className="shrink-0 font-mono font-bold text-emerald-300">
                        {formatDurationClock(elapsed)} / {targetMins}m
                      </span>
                    </div>
                    <div className="truncate text-slate-300">{item.service?.name || 'Treatment'}</div>
                    <div className="flex justify-between text-[11px] text-slate-500">
                      <span>{item.therapist?.displayName || 'Therapist'}</span>
                      <span>{item.room?.name || 'Room'}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SpaSectionCard>

        <SpaSectionCard
          title={`Waiting & Upcoming (${opsBoard.waitingQueue.length + opsBoard.upcomingQueue.length})`}
          subtitle="Next guests in queue"
          icon={CalendarClock}
          action={
            <Link href="/spa/calendar" className="text-xs font-medium text-teal-300 hover:underline">
              Calendar →
            </Link>
          }
        >
          {opsBoard.waitingQueue.length === 0 && opsBoard.upcomingQueue.length === 0 ? (
            <SpaEmptyState
              icon={CalendarClock}
              title="Queue is clear"
              description="No waiting or upcoming appointments left today."
              compact
            />
          ) : (
            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {opsBoard.waitingQueue.map(({ appointment, item }) => (
                <div key={item.id} className="rounded-xl border border-amber-500/25 bg-[#08111e] p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-white">{appointment.customerName}</span>
                    <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                      WAITING
                    </span>
                  </div>
                  <div className="truncate text-slate-300">{item.service?.name || 'Treatment'}</div>
                  <div className="text-[11px] text-slate-500">
                    {item.therapist?.displayName || 'Unassigned'} · {item.room?.name || 'No room'}
                  </div>
                </div>
              ))}
              {opsBoard.upcomingQueue.slice(0, 6).map((app) => (
                <div key={app.id} className="rounded-xl border border-white/[0.06] bg-[#08111e] p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-white">{app.customerName}</span>
                    <span className="shrink-0 font-mono text-sky-300">{formatTimeShort(app.scheduledStart)}</span>
                  </div>
                  <div className="truncate text-slate-400">
                    {app.items.map((i) => i.service?.name || 'Treatment').join(', ')}
                  </div>
                </div>
              ))}
            </div>
          )}
        </SpaSectionCard>

        <SpaSectionCard
          title={`Pending Settlement (${opsBoard.awaitingCheckout.length})`}
          subtitle="Completed visits awaiting payment collection by an authorized cashier"
          icon={CreditCard}
          action={
            <Link href="/spa/reports" className="text-xs font-medium text-teal-300 hover:underline">
              Financial Reports →
            </Link>
          }
        >
          {opsBoard.awaitingCheckout.length === 0 ? (
            <SpaEmptyState
              icon={CreditCard}
              title="All visits settled"
              description="No completed appointments have pending settlement balances."
              compact
            />
          ) : (
            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {opsBoard.awaitingCheckout.map((app) => (
                <div
                  key={app.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/20 bg-[#08111e] p-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-white">{app.customerName}</div>
                    <div className="truncate text-[11px] text-slate-400">
                      {app.items.map((i) => i.service?.name || 'Treatment').join(', ')}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 text-[10px] font-semibold uppercase text-amber-200">
                    Unsettled
                  </span>
                </div>
              ))}
            </div>
          )}
        </SpaSectionCard>
      </div>

      {/* ── Operational Activity + Rooms & Therapist Status ──────── */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Recent Operational Activity */}
        <SpaSectionCard
          title="Recent Activity"
          subtitle="Latest bookings and Spa POS transactions"
          icon={Activity}
          action={
            <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#08111e] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setActivityTab('BOOKINGS')}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  activityTab === 'BOOKINGS' ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Bookings
              </button>
              <button
                type="button"
                onClick={() => setActivityTab('TRANSACTIONS')}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  activityTab === 'TRANSACTIONS' ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                POS Sales
              </button>
            </div>
          }
        >
          {activityTab === 'BOOKINGS' ? (
            recentBookings.length === 0 ? (
              <SpaEmptyState
                icon={CalendarClock}
                title="No recent bookings"
                description="Online and walk-in bookings will appear here in real time."
                compact
              />
            ) : (
              <div className="divide-y divide-white/[0.05]">
                {recentBookings.map((b) => (
                  <Link
                    key={b.id}
                    href="/spa/calendar"
                    className="flex items-center justify-between gap-3 py-2.5 text-xs transition hover:bg-white/[0.02] rounded-lg px-1"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-semibold text-white">{b.customerName}</span>
                        <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[9px] font-medium uppercase text-slate-400">
                          {b.source}
                        </span>
                      </div>
                      <p className="truncate text-[11px] text-slate-400">
                        {b.serviceSummary} · {formatRelativeTime(b.createdAt)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-semibold text-white tabular-nums">{formatNaira(b.estimatedTotal)}</p>
                      <p className="text-[10px] text-slate-500">{b.status}</p>
                    </div>
                  </Link>
                ))}
              </div>
            )
          ) : recentTransactions.length === 0 ? (
            <SpaEmptyState
              icon={CreditCard}
              title="No recent POS sales"
              description="Processed service and retail orders appear here immediately."
              compact
            />
          ) : (
            <div className="divide-y divide-white/[0.05]">
              {recentTransactions.map((tx) => (
                <Link
                  key={tx.id}
                  href="/spa/reports"
                  className="flex items-center justify-between gap-3 py-2.5 text-xs transition hover:bg-white/[0.02] rounded-lg px-1"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-semibold text-white">{tx.customerName}</span>
                      <span className="font-mono text-[10px] text-slate-500">{tx.orderNumber}</span>
                    </div>
                    <p className="truncate text-[11px] text-slate-400">
                      {tx.itemSummary} · {formatRelativeTime(tx.createdAt)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-semibold text-white tabular-nums">{formatNaira(tx.total)}</p>
                    <p
                      className={`text-[10px] font-medium ${
                        tx.paymentStatus === 'PAID' ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                    >
                      {tx.paymentStatus}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </SpaSectionCard>

        {/* Treatment Rooms & Therapist Availability */}
        <div className="space-y-5">
          <SpaSectionCard
            title={`Rooms (${counts.availableRooms} Ready · ${counts.occupiedRooms} Busy · ${counts.cleaningRooms} Cleaning)`}
            icon={DoorOpen}
            action={
              <Link href="/spa/rooms" className="text-xs font-medium text-teal-300 hover:underline">
                Manage →
              </Link>
            }
          >
            {data.rooms.length === 0 ? (
              <SpaEmptyState
                icon={DoorOpen}
                title="No treatment rooms configured"
                description="Add rooms and stations to enable live floor status tracking."
                compact
              />
            ) : (
              <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 sm:grid-cols-3">
                {data.rooms.slice(0, 6).map((rm) => (
                  <div key={rm.id} className="min-w-0 space-y-2 rounded-xl border border-white/[0.06] bg-[#08111e] p-2.5 text-xs">
                    <div className="flex min-w-0 items-center justify-between gap-1.5">
                      <span className="min-w-0 truncate font-semibold text-white">{rm.name}</span>
                      <span className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${statusBadgeClass(rm.status)}`}>
                        {rm.status}
                      </span>
                    </div>
                    {rm.status === 'CLEANING' && (
                      <button
                        type="button"
                        disabled={busyId === rm.id}
                        onClick={() => void handleMarkRoomReady(rm.id)}
                        className="w-full rounded-lg bg-emerald-500/20 px-2 py-1 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-50"
                      >
                        Mark Ready
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </SpaSectionCard>

          <SpaSectionCard
            title="Therapist Availability"
            icon={UserCheck}
            action={
              <Link href="/spa/therapists" className="text-xs font-medium text-teal-300 hover:underline">
                All Staff →
              </Link>
            }
          >
            {opsBoard.therapistStatuses.length === 0 ? (
              <SpaEmptyState
                icon={UserCheck}
                title="No therapists added yet"
                description="Add therapists and specialists to assign appointments."
                compact
              />
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {opsBoard.therapistStatuses.slice(0, 6).map((th) => (
                  <div
                    key={th.id}
                    className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-white/[0.05] bg-[#08111e] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-white">{th.displayName}</div>
                      <div className="truncate text-[10px] text-slate-400">
                        {th.currentService ? `In: ${th.currentService}` : `${th.bookingsToday} booking(s) today`}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        th.status === 'IN_SESSION'
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-emerald-500/15 text-emerald-300'
                      }`}
                    >
                      {th.status === 'IN_SESSION' ? 'Busy' : 'Free'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </SpaSectionCard>
        </div>
      </div>

      {/* ── Setup Checklist & Branch Infrastructure ──────────────── */}
      <div className="grid grid-cols-1 min-w-0 gap-5 lg:grid-cols-[1.35fr_0.95fr]">
        <SpaSectionCard
          title="Spa Setup Checklist"
          subtitle={`${completedSteps}/${setupChecklist.length} core foundation items configured`}
          icon={CheckCircle2}
          action={
            <button
              type="button"
              onClick={() => setShowSetup((v) => !v)}
              className="rounded-lg border border-white/10 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:bg-white/[0.06]"
            >
              {showSetup || setupIncomplete ? 'Hide Steps' : 'Show Steps'}
            </button>
          }
        >
          {showSetup || setupIncomplete ? (
            <div className="space-y-2">
              {setupChecklist.map((item) => (
                <Link
                  key={item.label}
                  href={item.href}
                  className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#08111e] px-3.5 py-2.5 transition hover:border-[#d894a3]/35"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <CheckCircle2
                      className={`h-4 w-4 shrink-0 ${item.done ? 'text-emerald-400' : 'text-slate-600'}`}
                    />
                    <span className={`min-w-0 break-words text-xs ${item.done ? 'text-slate-300' : 'font-medium text-white'}`}>
                      {item.label}
                    </span>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                </Link>
              ))}
            </div>
          ) : (
            <p className="text-xs text-emerald-300/90">
              All core Spa foundation items are configured and ready for daily operations.
            </p>
          )}
        </SpaSectionCard>

        <SpaSectionCard
          title="Branch Infrastructure & Alerts"
          subtitle="POS outlet, store warehouse & attention counts"
          icon={Monitor}
        >
          <div className="space-y-2.5 rounded-xl border border-white/[0.05] bg-[#08111e] p-3.5 text-xs">
            <div className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
              <span className="shrink-0 text-slate-400">POS Outlet</span>
              <span className="min-w-0 break-words font-medium text-slate-200 sm:text-right">
                {primaryLocation?.posOutlet?.name || '—'}
              </span>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
              <span className="shrink-0 text-slate-400">Store Warehouse</span>
              <span className="min-w-0 break-words text-slate-200 sm:text-right">
                {primaryLocation?.warehouse?.name || '—'}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
              <span className="text-slate-400">Stock Alerts</span>
              <span className="font-medium text-amber-300 tabular-nums">
                {kpis.lowStockCount} low · {kpis.expiringBatchesCount} expiring
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
              <span className="text-slate-400">Commission Liability ({effectiveWindow}d)</span>
              <span className="font-medium text-slate-200 tabular-nums">
                {data.offlineSnapshot ? 'Offline' : formatNaira(kpis.outstandingCommissionLiability)}
              </span>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link
              href="/spa/settings"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.09] bg-white/[0.04] px-3 py-2 text-xs font-medium text-white hover:bg-white/[0.08]"
            >
              <Package className="h-3.5 w-3.5 shrink-0" />
              Locations &amp; Settings
            </Link>
            <Link
              href="/spa/consultations"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.09] bg-white/[0.04] px-3 py-2 text-xs font-medium text-white hover:bg-white/[0.08]"
            >
              <MessageCircle className="h-3.5 w-3.5 shrink-0" />
              Consultations ({kpis.pendingConsultationsCount ?? 0})
            </Link>
          </div>
        </SpaSectionCard>
      </div>
    </div>
  );
}
