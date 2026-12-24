'use client';

import React from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, CreditCard } from 'lucide-react';
import { formatNaira } from '@/lib/spa/phase2-types';
import { SpaEmptyState } from './SpaAdminPrimitives';

export type DailyRevenuePoint = {
  date: string;
  label: string;
  serviceRevenue: number;
  retailRevenue: number;
  totalRevenue: number;
  orders: number;
};

export type PaymentMethodSlice = {
  method: string;
  amount: number;
};

export type DepartmentRevenueRow = {
  department: string;
  revenue: number;
};

const PAYMENT_COLORS = ['#2dd4bf', '#d894a3', '#d4a853', '#38bdf8', '#a78bfa', '#94a3b8'];

function formatCompactNaira(val: number): string {
  if (val >= 1_000_000) return `₦${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `₦${(val / 1_000).toFixed(0)}k`;
  return `₦${Math.round(val)}`;
}

function humanizeLabel(raw: string): string {
  return raw
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function SpaRevenueTrendChart({
  data,
  windowDays,
}: {
  data: DailyRevenuePoint[];
  windowDays: number;
}) {
  const hasAnyRevenue = data.some((d) => d.totalRevenue > 0);

  if (!data.length || !hasAnyRevenue) {
    return (
      <SpaEmptyState
        icon={BarChart3}
        title="No revenue recorded in this period"
        description={`Completed Spa service and retail transactions over the last ${windowDays} days will appear here automatically.`}
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-teal-400" />
          Services
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#d894a3]" />
          Retail Products
        </span>
      </div>
      <div className="h-[240px] w-full min-w-0 sm:h-[260px]">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
            <defs>
              <linearGradient id="spaSvcFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#2dd4bf" stopOpacity={0.32} />
                <stop offset="95%" stopColor="#2dd4bf" stopOpacity={0.01} />
              </linearGradient>
              <linearGradient id="spaRetailFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#d894a3" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#d894a3" stopOpacity={0.01} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fill: '#94a3b8', fontSize: 10 }}
              axisLine={false}
              tickLine={false}
              minTickGap={22}
            />
            <YAxis
              tickFormatter={formatCompactNaira}
              tick={{ fill: '#94a3b8', fontSize: 10 }}
              axisLine={false}
              tickLine={false}
              width={58}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#0b1525',
                border: '1px solid rgba(255,255,255,0.12)',
                borderRadius: 12,
                fontSize: 12,
                color: '#f8fafc',
              }}
              formatter={(value: unknown, name: unknown) => [
                formatNaira(Number(value || 0)),
                name === 'serviceRevenue' ? 'Services' : 'Retail Products',
              ]}
            />
            <Area
              type="monotone"
              dataKey="serviceRevenue"
              stackId="1"
              stroke="#2dd4bf"
              strokeWidth={2}
              fill="url(#spaSvcFill)"
              activeDot={{ r: 4 }}
            />
            <Area
              type="monotone"
              dataKey="retailRevenue"
              stackId="1"
              stroke="#d894a3"
              strokeWidth={2}
              fill="url(#spaRetailFill)"
              activeDot={{ r: 4 }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function SpaPaymentMixChart({
  data,
}: {
  data: PaymentMethodSlice[];
}) {
  const total = data.reduce((sum, item) => sum + item.amount, 0);

  if (!data.length || total <= 0) {
    return (
      <SpaEmptyState
        icon={CreditCard}
        title="No payments collected yet"
        description="Payment method mix (Cash, POS Terminal, Transfer, Folio) populates from confirmed sales."
        compact
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="relative h-[168px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="amount"
              nameKey="method"
              cx="50%"
              cy="50%"
              innerRadius={52}
              outerRadius={76}
              paddingAngle={2}
              stroke="none"
            >
              {data.map((entry, idx) => (
                <Cell key={entry.method} fill={PAYMENT_COLORS[idx % PAYMENT_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={{
                backgroundColor: '#0b1525',
                border: '1px solid rgba(255,255,255,0.12)',
                borderRadius: 12,
                fontSize: 12,
                color: '#f8fafc',
              }}
              formatter={(value: unknown, name: unknown) => [
                formatNaira(Number(value || 0)),
                humanizeLabel(String(name || '')),
              ]}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-[10px] uppercase tracking-wider text-slate-500">Total</span>
          <span className="text-sm font-semibold text-white tabular-nums">
            {formatCompactNaira(total)}
          </span>
        </div>
      </div>

      <div className="space-y-2">
        {data.slice(0, 5).map((item, idx) => {
          const pct = Math.round((item.amount / total) * 100);
          return (
            <div key={item.method} className="flex items-center justify-between gap-2 text-xs">
              <span className="flex min-w-0 items-center gap-2 text-slate-300">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-sm"
                  style={{ backgroundColor: PAYMENT_COLORS[idx % PAYMENT_COLORS.length] }}
                />
                <span className="truncate">{humanizeLabel(item.method)}</span>
              </span>
              <span className="shrink-0 font-medium text-white tabular-nums">
                {formatNaira(item.amount)} <span className="text-[10px] text-slate-500">({pct}%)</span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function SpaDepartmentBars({
  rows,
}: {
  rows: DepartmentRevenueRow[];
}) {
  if (!rows.length) {
    return (
      <SpaEmptyState
        icon={BarChart3}
        title="No department sales yet"
        description="Revenue breakdown across Spa, Salon, Barber, Nails and Beauty will appear after checkout."
        compact
      />
    );
  }

  const max = Math.max(...rows.map((r) => r.revenue), 1);
  return (
    <div className="space-y-3">
      {rows.slice(0, 6).map((row, idx) => {
        const pct = Math.max(4, Math.round((row.revenue / max) * 100));
        const barColor = PAYMENT_COLORS[idx % PAYMENT_COLORS.length];
        return (
          <div key={row.department} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-200">{humanizeLabel(row.department)}</span>
              <span className="font-semibold text-white tabular-nums">{formatNaira(row.revenue)}</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{ width: `${pct}%`, backgroundColor: barColor }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function SpaAppointmentPipeline({
  counts,
}: {
  counts: {
    pending: number;
    confirmed: number;
    checkedIn: number;
    inProgress: number;
    completed: number;
    cancelled: number;
  };
}) {
  const segments = [
    { key: 'pending', label: 'Pending', value: counts.pending, color: '#94a3b8', text: 'text-slate-300' },
    { key: 'confirmed', label: 'Confirmed', value: counts.confirmed, color: '#38bdf8', text: 'text-sky-300' },
    { key: 'checkedIn', label: 'Checked In', value: counts.checkedIn, color: '#f59e0b', text: 'text-amber-300' },
    { key: 'inProgress', label: 'In Progress', value: counts.inProgress, color: '#10b981', text: 'text-emerald-300' },
    { key: 'completed', label: 'Completed', value: counts.completed, color: '#2dd4bf', text: 'text-teal-300' },
    { key: 'cancelled', label: 'Cancelled', value: counts.cancelled, color: '#f43f5e', text: 'text-rose-300' },
  ];
  const total = segments.reduce((sum, s) => sum + s.value, 0);

  return (
    <div className="space-y-4">
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-white/[0.06]">
        {total > 0 ? (
          segments
            .filter((s) => s.value > 0)
            .map((s) => (
              <div
                key={s.key}
                title={`${s.label}: ${s.value}`}
                style={{
                  width: `${(s.value / total) * 100}%`,
                  backgroundColor: s.color,
                }}
              />
            ))
        ) : (
          <div className="h-full w-full bg-white/[0.04]" />
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {segments.map((s) => (
          <div
            key={s.key}
            className="flex items-center justify-between rounded-xl border border-white/[0.05] bg-[#08111e] px-3 py-2"
          >
            <span className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
              {s.label}
            </span>
            <span className={`text-sm font-semibold tabular-nums ${s.text}`}>{s.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
