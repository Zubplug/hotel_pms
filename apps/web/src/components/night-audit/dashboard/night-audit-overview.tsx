'use client';

import Link from 'next/link';
import { format } from 'date-fns';
import {
  BedDouble,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  Loader2,
  LogIn,
  LogOut,
  MoonStar,
  Play,
  ShieldAlert,
  Sparkles,
  Users,
  WalletCards,
  XCircle,
  Scale,
  CalendarCheck2,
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
import { NightAuditData } from '@/types/night-audit';
import { money } from './ui';
import { cn } from '@/lib/utils';

function shortMoney(value: number, currency: string) {
  return money(value, currency, true);
}

function statusFor(data: NightAuditData) {
  if (data.auditState === 'COMPLETED') {
    return {
      label: 'Business date closed',
      pill: 'border-emerald-200 bg-emerald-50 text-emerald-700',
      iconBox: 'border-emerald-200 bg-emerald-50 text-emerald-600',
      btn: 'bg-emerald-600 hover:bg-emerald-700 text-white',
      color: '#059669',
      icon: CheckCircle2,
    };
  }
  if (data.auditState === 'COMPLETED_WITH_EXCEPTIONS') {
    return {
      label: 'Closed with exceptions',
      pill: 'border-amber-200 bg-amber-50 text-amber-800',
      iconBox: 'border-amber-200 bg-amber-50 text-amber-600',
      btn: 'bg-amber-600 hover:bg-amber-700 text-white',
      color: '#d97706',
      icon: ShieldAlert,
    };
  }
  if (data.auditState === 'FAILED') {
    return {
      label: 'Recovery required',
      pill: 'border-rose-200 bg-rose-50 text-rose-700',
      iconBox: 'border-rose-200 bg-rose-50 text-rose-600',
      btn: 'bg-rose-600 hover:bg-rose-700 text-white',
      color: '#e11d48',
      icon: XCircle,
    };
  }
  if (data.auditState === 'IN_PROGRESS' || data.auditState === 'POSTING') {
    return {
      label: 'Audit in progress',
      pill: 'border-sky-200 bg-sky-50 text-sky-700',
      iconBox: 'border-sky-200 bg-sky-50 text-sky-600',
      btn: 'bg-sky-600 hover:bg-sky-700 text-white',
      color: '#0284c7',
      icon: Loader2,
    };
  }
  if (data.auditState === 'OVERDUE') {
    return {
      label: 'Audit overdue',
      pill: 'border-rose-200 bg-rose-50 text-rose-700',
      iconBox: 'border-rose-200 bg-rose-50 text-rose-600',
      btn: 'bg-rose-600 hover:bg-rose-700 text-white',
      color: '#e11d48',
      icon: Clock3,
    };
  }
  return {
    label: data.canStartAudit ? 'Ready to begin' : 'Awaiting controls',
    pill: data.canStartAudit
      ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
      : 'border-slate-200 bg-slate-100 text-slate-700',
    iconBox: 'border-indigo-200 bg-indigo-50 text-indigo-600',
    btn: 'bg-slate-900 hover:bg-slate-800 text-white',
    color: '#4f46e5',
    icon: data.canStartAudit ? Play : Clock3,
  };
}

function Panel({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-xs', className)}>
      {children}
    </section>
  );
}

function PanelTitle({ eyebrow, title, action }: { eyebrow: string; title: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 bg-slate-50/50 px-5 py-3.5">
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">{eyebrow}</p>
        <h2 className="mt-0.5 text-sm font-semibold tracking-tight text-slate-900">{title}</h2>
      </div>
      {action}
    </div>
  );
}

function Metric({
  label, value, detail, icon: Icon, iconClass,
}: {
  label: string; value: string; detail: string; icon: React.ElementType; iconClass: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200/85 bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500">{label}</p>
        <span className={cn('flex h-8 w-8 items-center justify-center rounded-lg border', iconClass)}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <p className="mt-3 font-mono text-2xl font-bold tracking-tight tabular-nums text-slate-900">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{detail}</p>
    </div>
  );
}

function ChartTooltip({ active, payload, label, currency }: {
  active?: boolean;
  payload?: Array<{ dataKey: string; name: string; value: number; color: string }>;
  label?: string;
  currency: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-lg">
      <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      {payload.map((entry) => (
        <p key={entry.dataKey} className="text-xs font-semibold tabular-nums text-slate-800">
          <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: entry.color }} />
          {entry.name}: {entry.dataKey === 'revenue' ? money(Number(entry.value), currency) : `${Number(entry.value).toFixed(0)}%`}
        </p>
      ))}
    </div>
  );
}

export function NightAuditOverview({
  data,
  managerMode,
  onOpenWizard,
}: {
  data: NightAuditData;
  managerMode: boolean;
  onOpenWizard: () => void;
}) {
  const currency = data.property.baseCurrency;
  const status = statusFor(data);
  const StatusIcon = status.icon;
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
  const revenueDelta = previous?.revenue ? ((revenue - previous.revenue) / previous.revenue) * 100 : null;
  const snapshot = data.financialSnapshot || data.currentAudit?.financialSnapshot || {};
  const revenueMix = [
    { name: 'Rooms', value: Number(snapshot.roomRevenue || 0), color: '#4f46e5' },
    { name: 'F&B / POS', value: Number(snapshot.fnbRevenue || 0), color: '#d97706' },
    { name: 'Other', value: Number(snapshot.otherRevenue || 0), color: '#0284c7' },
  ].filter((item) => item.value > 0);
  const blockers = data.summary.blockers || 0;
  const warnings = data.summary.warnings || 0;
  const isRunning = data.auditState === 'IN_PROGRESS' || data.auditState === 'POSTING';
  const isClosed = data.auditState === 'COMPLETED' || data.auditState === 'COMPLETED_WITH_EXCEPTIONS';
  const journalBalanced = data.accounting?.journal?.status === 'BALANCED';
  const operationallyComplete =
    data.system.openPosSessions.length === 0 &&
    data.system.openFrontdeskSessions.length === 0 &&
    data.operational.arrivals.length === 0 &&
    data.operational.departures.length === 0;
  const financiallyReconciled =
    journalBalanced &&
    Boolean(data.closeControl?.hasOpeningClosingBalance) &&
    (data.accounting?.transactionExceptions ?? 0) === 0;

  const steps = [
    { label: 'Controls', done: data.summary.blockers === 0, active: !isClosed && !isRunning },
    { label: 'Post charges', done: isClosed, active: isRunning },
    { label: 'Reconcile', done: isClosed && financiallyReconciled, active: false },
    { label: 'Roll date', done: isClosed, active: false },
  ];

  return (
    <div className="space-y-5">
      {/* Command Header Panel */}
      <Panel>
        <div className="flex flex-col gap-5 px-5 py-5 lg:flex-row lg:items-center lg:justify-between lg:px-6">
          <div className="flex items-start gap-4">
            <div className={cn('flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border', status.iconBox)}>
              <MoonStar className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                  Night Audit Control Center
                </span>
                <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold', status.pill)}>
                  <StatusIcon className={cn('h-3 w-3', isRunning && 'animate-spin')} />
                  {status.label}
                </span>
              </div>
              <h1 className="mt-1.5 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
                {data.property.name || 'Property Night Audit'}
              </h1>
              <p className="mt-1 text-sm text-slate-500">
                Business date{' '}
                <span className="font-semibold text-slate-900">
                  {format(new Date(data.businessDate), 'EEEE, dd MMM yyyy')}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/night-audit/attention"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs transition-colors hover:bg-slate-50"
            >
              Attention queue ({blockers + warnings})
            </Link>
            {!managerMode && !isClosed && (
              <button
                type="button"
                onClick={onOpenWizard}
                disabled={isRunning || !(data.canStartAudit || data.canResumeAudit)}
                className={cn(
                  'inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold shadow-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                  status.btn,
                )}
              >
                {isRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                {isRunning ? 'Audit running' : data.auditState === 'OVERDUE' ? 'Run audit now' : 'Open audit wizard'}
              </button>
            )}
          </div>
        </div>

        {/* Distinct Status States (Spec requirement: Operational vs Reconciled vs Closed) */}
        <div className="grid grid-cols-1 divide-y divide-slate-200/80 border-t border-slate-200/80 bg-slate-50/50 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {[
            {
              label: 'Operationally Complete',
              ok: operationallyComplete,
              detail: operationallyComplete ? 'Shifts, arrivals & departures clear' : 'Open shifts or pending movements remain',
              icon: CheckCircle2,
            },
            {
              label: 'Financially Reconciled',
              ok: financiallyReconciled,
              detail: financiallyReconciled
                ? 'GL balanced & balance proof verified'
                : data.accounting?.journal?.status
                ? `GL: ${data.accounting.journal.status}`
                : 'Awaiting journal balance proof',
              icon: Scale,
            },
            {
              label: 'Business Date Closed',
              ok: data.auditState === 'COMPLETED',
              detail:
                data.auditState === 'COMPLETED'
                  ? 'Closed & date rolled cleanly'
                  : data.auditState === 'COMPLETED_WITH_EXCEPTIONS'
                  ? 'Closed with exceptions'
                  : 'Business date remains open',
              icon: CalendarCheck2,
            },
          ].map((state) => (
            <div key={state.label} className="flex items-start gap-3 px-5 py-3">
              <state.icon
                className={cn(
                  'mt-0.5 h-4 w-4 shrink-0',
                  state.ok ? 'text-emerald-600' : 'text-amber-600',
                )}
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900">{state.label}</p>
                <p className="truncate text-[11px] text-slate-500">{state.detail}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Lifecycle Stepper */}
        <div className="grid grid-cols-2 border-t border-slate-200/80 sm:grid-cols-4">
          {steps.map((step, index) => (
            <div
              key={step.label}
              className="flex items-center gap-2.5 border-r border-b border-slate-100 px-5 py-3 last:border-r-0 sm:border-b-0"
            >
              <span
                className={cn(
                  'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold',
                  step.done
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : step.active
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                    : 'border-slate-200 bg-slate-50 text-slate-400',
                )}
              >
                {step.done ? <Check className="h-3.5 w-3.5" strokeWidth={2.5} /> : `0${index + 1}`}
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-slate-800">{step.label}</p>
                <p className={cn('text-[10px] font-medium uppercase tracking-wide', step.done ? 'text-emerald-700' : step.active ? 'text-indigo-700' : 'text-slate-400')}>
                  {step.done ? 'Complete' : step.active ? 'Current' : 'Pending'}
                </p>
              </div>
            </div>
          ))}
        </div>
      </Panel>

      {/* Primary KPI Strip */}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <Metric
          label="Revenue today"
          value={shortMoney(revenue, currency)}
          detail={revenueDelta === null ? 'Current audit period' : `${revenueDelta >= 0 ? '+' : ''}${revenueDelta.toFixed(1)}% vs prior day`}
          icon={CircleDollarSign}
          iconClass="border-indigo-200 bg-indigo-50 text-indigo-600"
        />
        <Metric
          label="Occupancy"
          value={`${occupancy}%`}
          detail={`${rooms.occupied} occupied · ${rooms.available} available`}
          icon={BedDouble}
          iconClass="border-sky-200 bg-sky-50 text-sky-600"
        />
        <Metric
          label="Payments captured"
          value={shortMoney(data.analytics.payments || 0, currency)}
          detail="Posted in this business date"
          icon={WalletCards}
          iconClass="border-emerald-200 bg-emerald-50 text-emerald-600"
        />
        <Metric
          label="Attention items"
          value={`${blockers + warnings}`}
          detail={`${blockers} blocker${blockers === 1 ? '' : 's'} · ${warnings} warning${warnings === 1 ? '' : 's'}`}
          icon={blockers ? ShieldAlert : CheckCircle2}
          iconClass={blockers ? 'border-rose-200 bg-rose-50 text-rose-600' : 'border-emerald-200 bg-emerald-50 text-emerald-600'}
        />
      </div>

      {/* Charts Row */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(320px,0.85fr)]">
        <Panel>
          <PanelTitle
            eyebrow="Performance curve"
            title="Revenue and occupancy"
            action={<span className="text-[11px] text-slate-500">Last {trend.length || 0} business dates</span>}
          />
          <div className="h-[270px] p-4 sm:p-5">
            {trend.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trend} margin={{ top: 10, right: 4, left: -22, bottom: 0 }}>
                  <defs>
                    <linearGradient id="auditRevenueFillLight" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#4f46e5" stopOpacity={0.18} />
                      <stop offset="100%" stopColor="#4f46e5" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="date" tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis yAxisId="revenue" hide />
                  <YAxis
                    yAxisId="occupancy"
                    orientation="right"
                    domain={[0, 100]}
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(value) => `${value}%`}
                  />
                  <Tooltip content={<ChartTooltip currency={currency} />} />
                  <Area
                    yAxisId="revenue"
                    type="monotone"
                    dataKey="revenue"
                    name="Revenue"
                    stroke="#4f46e5"
                    strokeWidth={2.25}
                    fill="url(#auditRevenueFillLight)"
                    activeDot={{ r: 4, fill: '#4f46e5', stroke: '#ffffff', strokeWidth: 2 }}
                  />
                  <Area
                    yAxisId="occupancy"
                    type="monotone"
                    dataKey="occupancy"
                    name="Occupancy"
                    stroke="#0284c7"
                    strokeWidth={2}
                    fill="none"
                    strokeDasharray="5 5"
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-slate-500">
                Performance history will appear after the first completed audit.
              </div>
            )}
          </div>
          <div className="flex items-center gap-5 border-t border-slate-100 px-5 py-3 text-[11px] font-medium text-slate-600">
            <span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full bg-indigo-600" />Revenue</span>
            <span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full bg-sky-600" />Occupancy</span>
          </div>
        </Panel>

        <Panel>
          <PanelTitle
            eyebrow="Current period"
            title="Revenue mix"
            action={
              <Link href="/night-audit/reconciliation" className="text-[11px] font-semibold text-indigo-700 hover:text-indigo-800">
                Reconcile <ChevronRight className="inline h-3.5 w-3.5" />
              </Link>
            }
          />
          <div className="flex items-center gap-4 p-5">
            <div className="h-[140px] w-[140px] shrink-0">
              {revenueMix.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={revenueMix} dataKey="value" innerRadius={42} outerRadius={62} paddingAngle={3} strokeWidth={0}>
                      {revenueMix.map((entry) => <Cell key={entry.name} fill={entry.color} />)}
                    </Pie>
                    <Tooltip
                      formatter={(value: number | string | readonly (number | string)[] | undefined) => {
                        const scalar = Array.isArray(value) ? value[0] : value;
                        return money(Number(scalar ?? 0), currency);
                      }}
                      contentStyle={{
                        background: '#ffffff',
                        borderColor: '#e2e8f0',
                        borderRadius: 10,
                        fontSize: 12,
                        color: '#0f172a',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center rounded-full border border-dashed border-slate-200 text-center text-[11px] text-slate-400">
                  No revenue<br />posted
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-3">
              {revenueMix.map((entry) => (
                <div key={entry.name}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2 text-xs text-slate-600">
                      <i className="h-2 w-2 shrink-0 rounded-full" style={{ background: entry.color }} />
                      {entry.name}
                    </span>
                    <span className="font-mono text-xs font-semibold tabular-nums text-slate-900">
                      {shortMoney(entry.value, currency)}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${revenue ? Math.min(100, (entry.value / revenue) * 100) : 0}%`, background: entry.color }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 border-t border-slate-100 bg-slate-50/40">
            <div className="px-5 py-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">ADR</p>
              <p className="mt-1 font-mono text-sm font-bold tabular-nums text-slate-900">
                {shortMoney(Number(latest?.revenue && rooms.occupied ? latest.revenue / rooms.occupied : 0), currency)}
              </p>
            </div>
            <div className="border-l border-slate-200/80 px-5 py-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">RevPAR</p>
              <p className="mt-1 font-mono text-sm font-bold tabular-nums text-slate-900">
                {shortMoney(Number(latest?.revenue && rooms.total ? latest.revenue / rooms.total : 0), currency)}
              </p>
            </div>
          </div>
        </Panel>
      </div>

      {/* Operations & Attention Row */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <Panel>
          <PanelTitle
            eyebrow="Operations pulse"
            title="Movement and room inventory"
            action={
              <Link href="/night-audit/rooms" className="text-[11px] font-semibold text-indigo-700 hover:text-indigo-800">
                Open room control <ChevronRight className="inline h-3.5 w-3.5" />
              </Link>
            }
          />
          <div className="grid gap-4 p-5 md:grid-cols-[1fr_1fr]">
            <div className="h-[190px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={[
                    { label: 'Arrivals', value: data.operational.arrivals.length, color: '#4f46e5' },
                    { label: 'Departures', value: data.operational.departures.length, color: '#d97706' },
                    { label: 'In-house', value: data.analytics.inHouseGuests, color: '#059669' },
                  ]}
                  margin={{ top: 8, right: 0, left: -25, bottom: 0 }}
                >
                  <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: '#475569', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip
                    cursor={{ fill: '#f1f5f9' }}
                    contentStyle={{ background: '#ffffff', borderColor: '#e2e8f0', borderRadius: 10, fontSize: 12 }}
                  />
                  <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                    {['#4f46e5', '#d97706', '#059669'].map((color) => <Cell key={color} fill={color} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { label: 'Arrivals', value: data.operational.arrivals.length, icon: LogIn, color: '#4f46e5' },
                { label: 'Departures', value: data.operational.departures.length, icon: LogOut, color: '#d97706' },
                { label: 'Occupied', value: rooms.occupied, icon: BedDouble, color: '#0284c7' },
                { label: 'In-house guests', value: data.analytics.inHouseGuests, icon: Users, color: '#059669' },
              ].map((item) => (
                <div key={item.label} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <item.icon className="h-4 w-4" style={{ color: item.color }} />
                  <p className="mt-2.5 font-mono text-xl font-bold tabular-nums text-slate-900">{item.value}</p>
                  <p className="mt-0.5 text-[11px] font-medium text-slate-500">{item.label}</p>
                </div>
              ))}
            </div>
          </div>
        </Panel>

        <Panel>
          <PanelTitle
            eyebrow="Exception control"
            title="Attention queue"
            action={
              <Link href="/night-audit/attention" className="text-[11px] font-semibold text-indigo-700 hover:text-indigo-800">
                Review all <ChevronRight className="inline h-3.5 w-3.5" />
              </Link>
            }
          />
          <div className="p-5">
            <div
              className={cn(
                'flex items-center gap-3.5 rounded-xl border p-4',
                blockers ? 'border-rose-200 bg-rose-50' : 'border-emerald-200 bg-emerald-50',
              )}
            >
              <div
                className={cn(
                  'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border',
                  blockers ? 'border-rose-200 bg-white text-rose-600' : 'border-emerald-200 bg-white text-emerald-600',
                )}
              >
                {blockers ? <ShieldAlert className="h-5 w-5" /> : <CheckCircle2 className="h-5 w-5" />}
              </div>
              <div>
                <p className={cn('text-sm font-semibold', blockers ? 'text-rose-900' : 'text-emerald-900')}>
                  {blockers ? `${blockers} blocker${blockers === 1 ? '' : 's'} require action` : 'No blocking exceptions'}
                </p>
                <p className={cn('mt-0.5 text-xs', blockers ? 'text-rose-700' : 'text-emerald-700')}>
                  {warnings ? `${warnings} warning${warnings === 1 ? '' : 's'} remain for review.` : 'The audit control surface is clear.'}
                </p>
              </div>
            </div>
            <div className="mt-4 divide-y divide-slate-100">
              {[
                {
                  label: 'System & sync',
                  value: data.system.openPosSessions.length + data.system.openFrontdeskSessions.length + data.system.financialSyncConflicts.length,
                  color: '#e11d48',
                },
                {
                  label: 'Financial controls',
                  value: data.financial.highBalances.length + data.financial.pendingDiscounts.length + data.financial.pendingCheckInBypasses.length,
                  color: '#d97706',
                },
                {
                  label: 'Operations',
                  value: data.operational.arrivals.length + data.operational.departures.length,
                  color: '#0284c7',
                },
              ].map((item) => (
                <div key={item.label} className="flex items-center justify-between py-2.5">
                  <span className="flex items-center gap-2 text-xs font-medium text-slate-600">
                    <i className="h-2 w-2 rounded-full" style={{ background: item.color }} />
                    {item.label}
                  </span>
                  <span className="font-mono text-xs font-bold tabular-nums text-slate-900">{item.value}</span>
                </div>
              ))}
            </div>
          </div>
        </Panel>
      </div>

      {/* Footer Info Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-5 py-3 shadow-xs">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
          The control center refreshes automatically while an audit is running.
        </div>
        <div className="flex items-center gap-4 text-xs font-medium text-slate-600">
          <Link href="/night-audit/activity" className="hover:text-indigo-700">Activity intelligence</Link>
          <Link href="/night-audit/history" className="hover:text-indigo-700">Audit history</Link>
          <Link href="/night-audit/reports" className="hover:text-indigo-700">Audit reports</Link>
        </div>
      </div>
    </div>
  );
}
