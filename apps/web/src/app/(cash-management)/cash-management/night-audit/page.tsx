'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { useProperty } from '@/components/PropertyProvider';
import { NightAuditData } from '@/types/night-audit';
import {
  executeAndPollNightAudit,
  type NightAuditExecutionPhase,
} from '@/lib/night-audit-execution';
import { StatusBanner } from '@/components/night-audit/dashboard/status-banner';
import { MetricCards } from '@/components/night-audit/dashboard/metric-cards';
import { AuditReadiness } from '@/components/night-audit/dashboard/audit-readiness';
import { ActivityFeed } from '@/components/night-audit/dashboard/activity-feed';
import { AuditWizard } from '@/components/night-audit/audit-wizard';
import { AuditSuccessModal } from '@/components/night-audit/audit-success-modal';
import { AuditFailureModal } from '@/components/night-audit/audit-failure-modal';
import { money } from '@/components/night-audit/dashboard/ui';
import {
  CashHeroHeader,
  CashMetricTile,
  CashPanel,
  CashStatusBadge,
} from '@/components/cash-management/cash-treasury-ui';
import { cn } from '@/lib/utils';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BedDouble,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  FileBarChart2,
  Loader2,
  LockKeyhole,
  LogIn,
  LogOut,
  MoonStar,
  Play,
  RefreshCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
  WalletCards,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

type AuditTab = 'OVERVIEW' | 'READINESS' | 'ACTIVITY';

function shortMoney(value: number, currency: string) {
  return money(value, currency, true);
}

function AuditChartTooltip({
  active,
  payload,
  label,
  currency,
}: {
  active?: boolean;
  payload?: Array<{ dataKey: string; name: string; value: number; color: string }>;
  label?: string;
  currency: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-white/[0.12] bg-[#0D0E12] px-3 py-2 shadow-2xl">
      <p className="mb-1 text-[10px] font-semibold text-slate-400">{label}</p>
      {payload.map((entry) => (
        <p key={entry.dataKey} className="text-xs font-semibold tabular-nums" style={{ color: entry.color }}>
          {entry.name}:{' '}
          {entry.dataKey === 'revenue'
            ? money(Number(entry.value), currency)
            : `${Number(entry.value).toFixed(0)}%`}
        </p>
      ))}
    </div>
  );
}

async function readJsonSafe(response: Response, context: string): Promise<Record<string, unknown>> {
  const raw = await response.text();
  try {
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    throw new Error(`${context} returned an invalid response (HTTP ${response.status}).`);
  }
}

export default function CashierNightAuditPage() {
  const { propertyId, isLoading: propertyLoading } = useProperty();
  const [data, setData] = useState<NightAuditData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [backgroundRunning, setBackgroundRunning] = useState(false);
  const [activeTab, setActiveTab] = useState<AuditTab>('OVERVIEW');
  const [wizardOpen, setWizardOpen] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [executionPhase, setExecutionPhase] = useState<NightAuditExecutionPhase | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [auditResult, setAuditResult] = useState<{
    errors?: number;
    completedWithExceptions?: boolean;
    roomChargesPosted?: number;
    tasksCreated?: number;
  } | null>(null);
  const [successBusinessDate, setSuccessBusinessDate] = useState<string | null>(null);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [showFailureModal, setShowFailureModal] = useState(false);
  const executionAbortRef = useRef<AbortController | null>(null);

  const load = useCallback(
    async (quiet = false) => {
      if (!propertyId) return;
      if (quiet) setRefreshing(true);
      else setLoading(true);
      try {
        const response = await fetch(
          `/api/v1/night-audit/status?propertyId=${encodeURIComponent(propertyId)}`,
          { cache: 'no-store' }
        );
        const body = await readJsonSafe(response, 'Night Audit status');
        const errPayload = body.error as { message?: string } | string | undefined;
        if (!response.ok) {
          const errText =
            typeof errPayload === 'string'
              ? errPayload
              : errPayload?.message || 'Unable to load Night Audit status';
          throw new Error(errText);
        }
        const nextData = body.data as NightAuditData;
        setData(nextData);
        const stillRunning =
          nextData.auditState === 'IN_PROGRESS' || nextData.auditState === 'POSTING';
        if (backgroundRunning && !stillRunning) {
          setBackgroundRunning(false);
        }
        setError('');
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'Unable to load Night Audit status');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [propertyId, backgroundRunning]
  );

  useEffect(() => {
    if (!propertyId) return;
    let cancelled = false;
    fetch(`/api/v1/night-audit/status?propertyId=${encodeURIComponent(propertyId)}`, {
      cache: 'no-store',
    })
      .then(async (response) => {
        const body = await readJsonSafe(response, 'Night Audit status');
        const errPayload = body.error as { message?: string } | string | undefined;
        if (!response.ok) {
          const errText =
            typeof errPayload === 'string'
              ? errPayload
              : errPayload?.message || 'Unable to load Night Audit status';
          throw new Error(errText);
        }
        return body.data as NightAuditData;
      })
      .then((payload) => {
        if (!cancelled) {
          setData(payload);
          setError('');
        }
      })
      .catch((reason: unknown) => {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : 'Unable to load Night Audit status');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [propertyId]);

  useEffect(() => {
    if (executing) return;
    const active =
      backgroundRunning ||
      data?.auditState === 'IN_PROGRESS' ||
      data?.auditState === 'POSTING';
    if (!active) return;
    const timer = window.setInterval(() => {
      void load(true);
    }, 30000);
    return () => window.clearInterval(timer);
  }, [executing, backgroundRunning, data?.auditState, load]);

  useEffect(() => () => {
    executionAbortRef.current?.abort();
  }, []);

  const execute = async () => {
    if (!propertyId) return;
    executionAbortRef.current?.abort();
    const controller = new AbortController();
    executionAbortRef.current = controller;

    const closedDate = data?.businessDate;
    setExecuting(true);
    setExecutionPhase('STARTING');
    setError('');
    setMessage('');
    try {
      const result = await executeAndPollNightAudit({
        propertyId,
        expectedBusinessDate: closedDate,
        signal: controller.signal,
        onPhaseChange: setExecutionPhase,
      });
      setBackgroundRunning(false);
      await load(true);
      setWizardOpen(false);
      setAuditResult(result);
      setSuccessBusinessDate(result.businessDate || closedDate || null);
      setShowSuccessModal(true);
      setMessage('Night Audit completed successfully.');
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === 'AbortError') return;
      setBackgroundRunning(false);
      const errMsg = reason instanceof Error ? reason.message : 'Night Audit execution failed';
      await load(true);
      setWizardOpen(false);
      setError(errMsg);
      setShowFailureModal(true);
    } finally {
      if (executionAbortRef.current === controller) {
        executionAbortRef.current = null;
      }
      setExecuting(false);
      setExecutionPhase(null);
    }
  };

  if (propertyLoading || loading) {
    return (
      <div className="flex min-h-[75vh] items-center justify-center bg-[#09090B]">
        <div className="flex flex-col items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#E5C17B]/30 bg-[#E5C17B]/12 shadow-[0_0_32px_rgba(229,193,123,0.22)]">
            <MoonStar className="h-6 w-6 text-[#E5C17B]" />
          </div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-[#E5C17B]" />
            Loading Night Audit Control Room…
          </div>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex min-h-[75vh] items-center justify-center bg-[#09090B] p-6">
        <div className="max-w-md rounded-2xl border border-rose-400/25 bg-rose-500/10 p-6 text-center text-sm text-rose-200">
          {error || 'Select a property to view the Night Audit control room.'}
        </div>
      </div>
    );
  }

  const currency = data.property.baseCurrency || 'NGN';
  const inProgress = data.auditState === 'IN_PROGRESS' || data.auditState === 'POSTING';
  const completed =
    data.auditState === 'COMPLETED' || data.auditState === 'COMPLETED_WITH_EXCEPTIONS';
  const canStart = data.canStartAudit || data.canResumeAudit;
  const blockers = data.summary.blockers || 0;
  const warnings = data.summary.warnings || 0;
  const rooms = data.analytics.rooms;
  const occupancy = rooms.total ? Math.round((rooms.occupied / rooms.total) * 100) : 0;

  const trend = (data.analytics.trend || []).slice(-14).map((point) => ({
    date: format(new Date(point.businessDate), 'dd MMM'),
    revenue: Number(point.totalRevenue || 0),
    occupancy: Number(point.occupancy || 0),
  }));
  const latest = trend[trend.length - 1];
  const previous = trend[trend.length - 2];
  const revenue = Number(latest?.revenue || data.analytics.revenue || 0);
  const revenueDelta = previous?.revenue
    ? ((revenue - previous.revenue) / previous.revenue) * 100
    : null;

  const snapshot = data.financialSnapshot || data.currentAudit?.financialSnapshot || {};
  const revenueMix = [
    { name: 'Rooms', value: Number(snapshot.roomRevenue || 0), color: '#818cf8' },
    { name: 'F&B / POS', value: Number(snapshot.fnbRevenue || 0), color: '#fbbf24' },
    { name: 'Other', value: Number(snapshot.otherRevenue || 0), color: '#38bdf8' },
  ].filter((item) => item.value > 0);

  const pulseTone =
    data.auditState === 'FAILED' || data.auditState === 'OVERDUE'
      ? 'rose'
      : inProgress
      ? 'cyan'
      : completed
      ? 'emerald'
      : blockers > 0
      ? 'amber'
      : 'indigo';

  const statusBadgeValue =
    data.auditState === 'COMPLETED'
      ? 'COMPLETED'
      : data.auditState === 'COMPLETED_WITH_EXCEPTIONS'
      ? 'APPROVED_WITH_VARIANCE'
      : data.auditState === 'FAILED' || data.auditState === 'OVERDUE'
      ? 'EXCEPTION'
      : inProgress
      ? 'IN_TRANSIT'
      : 'PENDING';

  const statusBadgeLabel =
    data.auditState === 'COMPLETED'
      ? 'Business Day Closed'
      : data.auditState === 'COMPLETED_WITH_EXCEPTIONS'
      ? 'Closed w/ Exceptions'
      : data.auditState === 'FAILED'
      ? 'Recovery Needed'
      : data.auditState === 'OVERDUE'
      ? 'Audit Overdue'
      : inProgress
      ? 'Audit Posting Live'
      : canStart
      ? 'Wizard Ready'
      : 'Controls Active';

  return (
    <div className="min-h-full bg-[#09090B] text-[#F8F6F0]">
      <CashHeroHeader
        eyebrow="Cash Management · Night Audit Oversight"
        title="Night Audit Control Room"
        description="Monitor close readiness, cashier pre-flight checks, revenue snapshots, and daily business-date rollovers."
        pulseTone={pulseTone}
        statusBadge={<CashStatusBadge status={statusBadgeValue} label={statusBadgeLabel} />}
        metaStrip={
          <>
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-slate-300">
              <CalendarDays className="h-3.5 w-3.5 text-[#E5C17B]" />
              {data.property.name} ·{' '}
              <strong className="text-white">
                {format(new Date(data.businessDate), 'EEEE, dd MMM yyyy')}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-slate-400">
              <LockKeyhole className="h-3.5 w-3.5 text-emerald-300" />
              Audit-logged oversight
            </span>
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/cash-management/night-audit/reports"
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.05] px-4 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.1] hover:text-white"
            >
              <FileBarChart2 className="h-4 w-4 text-emerald-300" />
              Audit Reports
            </Link>
            <button
              type="button"
              onClick={() => void load(true)}
              disabled={refreshing}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.05] px-4 text-xs font-semibold text-white transition hover:bg-white/[0.1] disabled:opacity-50"
            >
              <RefreshCcw className={cn('h-4 w-4', refreshing && 'animate-spin')} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => {
                if (canStart) setWizardOpen(true);
              }}
              disabled={!canStart || refreshing || inProgress}
              title={data.auditStartBlockedReason || undefined}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#E5C17B] bg-[#E5C17B] px-4 text-xs font-bold text-[#09090B] shadow-[0_10px_24px_rgba(229,193,123,0.28)] transition hover:bg-[#F3DDA8] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {inProgress ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5 fill-current" />
              )}
              {inProgress
                ? 'Audit Running…'
                : data.auditState === 'OVERDUE'
                ? 'Run Overdue Audit'
                : 'Open Audit Wizard'}
            </button>
          </div>
        }
      />

      <div className="mx-auto max-w-[1520px] space-y-6 px-4 py-6 sm:px-8 sm:py-8">
        {error && (
          <div className="flex items-center gap-3 rounded-xl border border-rose-400/25 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-300" />
            <span>{error}</span>
          </div>
        )}

        {message && (
          <div className="flex items-center gap-3 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
            <span>{message}</span>
          </div>
        )}

        <StatusBanner
          data={data}
          isAuditInProgress={inProgress}
          onOpenWizard={() => {
            if (canStart) setWizardOpen(true);
          }}
          refreshing={refreshing}
          managerMode
        />

        {/* Treasury Telemetry KPIs */}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <CashMetricTile
            label="Audit Period Revenue"
            value={shortMoney(revenue, currency)}
            helper={
              revenueDelta === null
                ? 'Current business-date total'
                : `${revenueDelta >= 0 ? '+' : ''}${revenueDelta.toFixed(1)}% vs prior business date`
            }
            icon={<CircleDollarSign className="h-5 w-5" />}
            tone="indigo"
          />
          <CashMetricTile
            label="Room Occupancy"
            value={`${occupancy}%`}
            helper={`${rooms.occupied} occupied · ${rooms.available} available`}
            icon={<BedDouble className="h-5 w-5" />}
            tone="cyan"
            href="/cash-management/room-analysis"
          />
          <CashMetricTile
            label="Captured Payments"
            value={shortMoney(data.analytics.payments || 0, currency)}
            helper="Posted in active business date"
            icon={<WalletCards className="h-5 w-5" />}
            tone="emerald"
            href="/reports/shift"
          />
          <CashMetricTile
            label="Close Controls"
            value={blockers + warnings}
            helper={`${blockers} blocker${blockers === 1 ? '' : 's'} · ${warnings} warning${warnings === 1 ? '' : 's'}`}
            icon={blockers > 0 ? <ShieldAlert className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
            tone={blockers > 0 ? 'rose' : warnings > 0 ? 'amber' : 'emerald'}
          />
        </div>

        {/* Mode / Tabs Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#111216] px-4 py-3">
          <div className="inline-flex flex-wrap rounded-xl border border-white/[0.08] bg-[#070d1b] p-1">
            {(
              [
                { id: 'OVERVIEW', label: 'Treasury & Analytics Overview', icon: BarChart3 },
                {
                  id: 'READINESS',
                  label: `Pre-Flight Readiness (${blockers + warnings})`,
                  icon: ShieldCheck,
                },
                { id: 'ACTIVITY', label: 'Metrics & Audit Feed', icon: Activity },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition',
                    activeTab === tab.id
                      ? 'bg-[#E5C17B] text-[#09090B] font-bold shadow-sm'
                      : 'text-slate-400 hover:text-white'
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
            <Link
              href="/cash-management/transaction-exceptions"
              className="inline-flex items-center gap-1 font-semibold text-rose-300 transition hover:text-rose-200"
            >
              Transaction Exceptions <ChevronRight className="h-3.5 w-3.5" />
            </Link>
            <span className="text-slate-600">•</span>
            <Link
              href="/handovers"
              className="inline-flex items-center gap-1 font-semibold text-amber-300 transition hover:text-amber-200"
            >
              Handovers Queue <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {activeTab === 'OVERVIEW' && (
          <>
            <div className="grid gap-5 xl:grid-cols-[1.5fr_0.85fr]">
              <CashPanel
                eyebrow="Performance Curve"
                title="Revenue & Occupancy Velocity"
                subtitle={`Trailing ${trend.length || 0} completed business dates`}
                icon={<BarChart3 className="h-4 w-4" />}
                tone="indigo"
                bodyClassName="p-5 sm:p-6"
              >
                <div className="h-[280px] w-full">
                  {trend.length ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart
                        data={trend}
                        margin={{ top: 10, right: 4, left: -20, bottom: 0 }}
                      >
                        <defs>
                          <linearGradient id="cashAuditRevenueFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#818cf8" stopOpacity={0.34} />
                            <stop offset="100%" stopColor="#818cf8" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                        <XAxis
                          dataKey="date"
                          tick={{ fill: '#64748b', fontSize: 10 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis yAxisId="revenue" hide />
                        <YAxis
                          yAxisId="occupancy"
                          orientation="right"
                          domain={[0, 100]}
                          tick={{ fill: '#64748b', fontSize: 10 }}
                          axisLine={false}
                          tickLine={false}
                          tickFormatter={(value) => `${value}%`}
                        />
                        <Tooltip content={<AuditChartTooltip currency={currency} />} />
                        <Area
                          yAxisId="revenue"
                          type="monotone"
                          dataKey="revenue"
                          name="Revenue"
                          stroke="#818cf8"
                          strokeWidth={2.5}
                          fill="url(#cashAuditRevenueFill)"
                          activeDot={{ r: 4, fill: '#E5C17B', stroke: '#0D0E12', strokeWidth: 2 }}
                        />
                        <Area
                          yAxisId="occupancy"
                          type="monotone"
                          dataKey="occupancy"
                          name="Occupancy"
                          stroke="#38bdf8"
                          strokeWidth={2}
                          fill="none"
                          strokeDasharray="5 5"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-slate-500">
                      Performance history appears after the first completed business-date close.
                    </div>
                  )}
                </div>
                <div className="mt-4 flex items-center gap-5 border-t border-white/[0.07] pt-3 text-[11px] text-slate-400">
                  <span className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-[#E5C17B]" /> Revenue
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-sky-400" /> Occupancy %
                  </span>
                </div>
              </CashPanel>

              <CashPanel
                eyebrow="Department Split"
                title="Current Period Revenue Mix"
                subtitle="Room vs POS & auxiliary ledger postings."
                icon={<CircleDollarSign className="h-4 w-4" />}
                tone="emerald"
                action={
                  <Link
                    href="/cash-management/night-audit/reports"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300 hover:text-emerald-200"
                  >
                    Audit Reports <ChevronRight className="h-3.5 w-3.5" />
                  </Link>
                }
                bodyClassName="p-5 sm:p-6"
              >
                <div className="flex items-center gap-4">
                  <div className="h-[146px] w-[146px] shrink-0">
                    {revenueMix.length ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={revenueMix}
                            dataKey="value"
                            innerRadius={44}
                            outerRadius={64}
                            paddingAngle={3}
                            strokeWidth={0}
                          >
                            {revenueMix.map((entry) => (
                              <Cell key={entry.name} fill={entry.color} />
                            ))}
                          </Pie>
                          <Tooltip
                            formatter={(value) => {
                              const scalar = Array.isArray(value) ? value[0] : value;
                              return money(Number(scalar ?? 0), currency);
                            }}
                            contentStyle={{
                              background: '#0D0E12',
                              borderColor: 'rgba(255,255,255,0.12)',
                              borderRadius: 10,
                              fontSize: 11,
                              color: '#f8fafc',
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="flex h-full items-center justify-center rounded-full border border-dashed border-white/10 text-center text-[10px] text-slate-500">
                        No revenue
                        <br />
                        posted
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-3">
                    {revenueMix.map((entry) => (
                      <div key={entry.name}>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="flex items-center gap-2 text-slate-300">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ background: entry.color }}
                            />
                            {entry.name}
                          </span>
                          <span className="font-bold text-white tabular-nums">
                            {shortMoney(entry.value, currency)}
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${revenue ? Math.min(100, (entry.value / revenue) * 100) : 0}%`,
                              background: entry.color,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="mt-5 grid grid-cols-2 border-t border-white/[0.07] pt-4">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      ADR
                    </p>
                    <p className="mt-1 text-sm font-black text-white tabular-nums">
                      {shortMoney(
                        Number(latest?.revenue && rooms.occupied ? latest.revenue / rooms.occupied : 0),
                        currency
                      )}
                    </p>
                  </div>
                  <div className="border-l border-white/[0.07] pl-4">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      RevPAR
                    </p>
                    <p className="mt-1 text-sm font-black text-white tabular-nums">
                      {shortMoney(
                        Number(latest?.revenue && rooms.total ? latest.revenue / rooms.total : 0),
                        currency
                      )}
                    </p>
                  </div>
                </div>
              </CashPanel>
            </div>

            <div className="grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
              <CashPanel
                eyebrow="Guest Flow & Rooms"
                title="Movement & Room Inventory"
                subtitle="Front-desk workload and live room status impacting audit close."
                icon={<BedDouble className="h-4 w-4" />}
                tone="cyan"
                action={
                  <Link
                    href="/cash-management/room-analysis"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-300 hover:text-cyan-200"
                  >
                    Room Analysis <ChevronRight className="h-3.5 w-3.5" />
                  </Link>
                }
                bodyClassName="p-5 sm:p-6"
              >
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="h-[195px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={[
                          { label: 'Arrivals', value: data.operational.arrivals.length },
                          { label: 'Departures', value: data.operational.departures.length },
                          { label: 'In-house', value: data.analytics.inHouseGuests },
                        ]}
                        margin={{ top: 8, right: 0, left: -24, bottom: 0 }}
                      >
                        <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                        <XAxis
                          dataKey="label"
                          tick={{ fill: '#94a3b8', fontSize: 10 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          allowDecimals={false}
                          tick={{ fill: '#64748b', fontSize: 10 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                          contentStyle={{
                            background: '#070b14',
                            borderColor: 'rgba(255,255,255,0.12)',
                            borderRadius: 10,
                            fontSize: 11,
                            color: '#f8fafc',
                          }}
                        />
                        <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                          {['#818cf8', '#fbbf24', '#34d399'].map((color) => (
                            <Cell key={color} fill={color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {[
                      {
                        label: 'Arrivals',
                        value: data.operational.arrivals.length,
                        icon: LogIn,
                        color: 'text-[#E5C17B]',
                      },
                      {
                        label: 'Departures',
                        value: data.operational.departures.length,
                        icon: LogOut,
                        color: 'text-amber-300',
                      },
                      {
                        label: 'Occupied Rooms',
                        value: rooms.occupied,
                        icon: BedDouble,
                        color: 'text-cyan-300',
                      },
                      {
                        label: 'In-House Guests',
                        value: data.analytics.inHouseGuests,
                        icon: Users,
                        color: 'text-emerald-300',
                      },
                    ].map((item) => {
                      const ItemIcon = item.icon;
                      return (
                        <div
                          key={item.label}
                          className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3.5"
                        >
                          <ItemIcon className={cn('h-4 w-4', item.color)} />
                          <p className="mt-2.5 text-xl font-black text-white tabular-nums">
                            {item.value}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-400">{item.label}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </CashPanel>

              <CashPanel
                eyebrow="Exception Posture"
                title="Pre-Close Verification Summary"
                subtitle="Blocking sessions and financial discrepancies before rollover."
                icon={<ShieldAlert className="h-4 w-4" />}
                tone={blockers > 0 ? 'rose' : 'emerald'}
                action={
                  <button
                    type="button"
                    onClick={() => setActiveTab('READINESS')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#E5C17B] hover:text-[#F6DFB0]"
                  >
                    Inspect Checklist <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                }
                bodyClassName="p-5 sm:p-6 space-y-4"
              >
                <div
                  className={cn(
                    'flex items-center gap-3.5 rounded-xl border p-4',
                    blockers > 0
                      ? 'border-rose-400/25 bg-rose-500/[0.08]'
                      : 'border-emerald-400/20 bg-emerald-500/[0.07]'
                  )}
                >
                  <div
                    className={cn(
                      'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                      blockers > 0
                        ? 'bg-rose-500/15 text-rose-300'
                        : 'bg-emerald-500/15 text-emerald-300'
                    )}
                  >
                    {blockers > 0 ? (
                      <ShieldAlert className="h-5 w-5" />
                    ) : (
                      <CheckCircle2 className="h-5 w-5" />
                    )}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-white">
                      {blockers > 0
                        ? `${blockers} blocker${blockers === 1 ? '' : 's'} require resolution`
                        : 'Zero blocking exceptions'}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {warnings > 0
                        ? `${warnings} warning${warnings === 1 ? '' : 's'} remain for cashier review.`
                        : 'All cashier control gates are clear for close.'}
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  {[
                    {
                      label: 'Open POS / Front Desk & Sync Conflicts',
                      value:
                        data.system.openPosSessions.length +
                        data.system.openFrontdeskSessions.length +
                        data.system.financialSyncConflicts.length,
                      dot: 'bg-rose-400',
                    },
                    {
                      label: 'Financial Controls & Unverified Credits',
                      value:
                        data.financial.highBalances.length +
                        data.financial.pendingDiscounts.length +
                        data.financial.pendingCheckInBypasses.length,
                      dot: 'bg-amber-400',
                    },
                    {
                      label: 'Pending Arrivals & Departures',
                      value:
                        data.operational.arrivals.length + data.operational.departures.length,
                      dot: 'bg-sky-400',
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="flex items-center justify-between border-b border-white/[0.06] py-2.5 text-xs last:border-0"
                    >
                      <span className="flex items-center gap-2 text-slate-300">
                        <span className={cn('h-1.5 w-1.5 rounded-full', item.dot)} />
                        {item.label}
                      </span>
                      <span className="font-bold text-white tabular-nums">{item.value}</span>
                    </div>
                  ))}
                </div>
              </CashPanel>
            </div>
          </>
        )}

        {activeTab === 'READINESS' && (
          <div className="space-y-6">
            <AuditReadiness data={data} />
          </div>
        )}

        {activeTab === 'ACTIVITY' && (
          <div className="space-y-6">
            <MetricCards data={data} />
            <ActivityFeed data={data} />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.02] px-5 py-3 text-xs text-zinc-400">
          <div className="flex items-center gap-2">
            <Sparkles className="h-3.5 w-3.5 text-[#E5C17B]" />
            <span>
              {completed
                ? 'Business date is closed. Detailed reports remain accessible under Audit Reports.'
                : 'General Cashier oversight stays synchronized automatically during Night Audit execution.'}
            </span>
          </div>
          <Link
            href="/cash-management/night-audit/reports"
            className="font-semibold text-[#E5C17B] hover:text-[#F6DFB0]"
          >
            Open Night Audit Reports →
          </Link>
        </div>
      </div>

      <AuditWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        data={data}
        onExecute={execute}
        executing={executing}
        executionPhase={executionPhase}
        onRefresh={() => load(true)}
      />

      <AuditSuccessModal
        open={showSuccessModal}
        onOpenChange={(open) => {
          setShowSuccessModal(open);
          if (!open) {
            setSuccessBusinessDate(null);
          }
        }}
        result={auditResult}
        businessDate={successBusinessDate || data.businessDate}
      />

      <AuditFailureModal
        open={showFailureModal}
        onOpenChange={setShowFailureModal}
        message={error}
        onRetry={() => {
          setShowFailureModal(false);
          setWizardOpen(true);
        }}
      />
    </div>
  );
}
