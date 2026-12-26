'use client';
import React, { useState } from 'react';
import {
  ResponsiveContainer, AreaChart, Area, Line, XAxis, YAxis,
  CartesianGrid, Tooltip,
} from 'recharts';
import { TrendData } from '@/types/night-audit';
import { format } from 'date-fns';
import { TrendingUp, ArrowUpRight, ArrowDownRight } from 'lucide-react';
import { Panel, PanelHeader, Tabs, money, TONE_HEX } from './ui';

type Metric = 'all' | 'revenue' | 'adr' | 'revpar';
const FILTERS: { key: Metric; label: string; color: string }[] = [
  { key: 'all', label: 'All', color: TONE_HEX.amber },
  { key: 'revenue', label: 'Revenue', color: TONE_HEX.indigo },
  { key: 'adr', label: 'ADR', color: TONE_HEX.emerald },
  { key: 'revpar', label: 'RevPAR', color: TONE_HEX.sky },
];

const ChartTooltip = ({ active, payload, label, cur }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-[11px] shadow-lg">
      <p className="mb-1.5 font-semibold uppercase tracking-[0.1em] text-slate-500">{label}</p>
      {payload.filter((e: any) => e.value > 0).map((e: any, i: number) => (
        <div key={i} className="flex items-center justify-between gap-6">
          <span className="flex items-center gap-1.5 text-slate-600">
            <span className="h-2 w-2 rounded-full" style={{ background: e.color || e.stroke }} />
            {e.name}
          </span>
          <span className="font-mono font-bold tabular-nums text-slate-900">{money(Number(e.value), cur)}</span>
        </div>
      ))}
    </div>
  );
};

export function RevenueTrendChart({ trend, baseCurrency }: { trend: TrendData[] | undefined; baseCurrency: string }) {
  const [metric, setMetric] = useState<Metric>('all');

  if (!trend || trend.length === 0) {
    return (
      <Panel>
        <PanelHeader icon={TrendingUp} title="7-Day Performance" subtitle="Revenue, ADR & RevPAR trend" tone="indigo" />
        <div className="flex min-h-[200px] flex-1 items-center justify-center p-6">
          <p className="text-xs text-slate-500">No historical data available yet</p>
        </div>
      </Panel>
    );
  }

  const data = trend.map((d) => ({
    date: format(new Date(d.businessDate), 'dd MMM'),
    revenue: Number(d.totalRevenue) || 0,
    adr: Number(d.adr) || 0,
    revpar: Number(d.revpar) || 0,
  }));

  const last = data[data.length - 1];
  const prev = data.length > 1 ? data[data.length - 2] : null;
  const revDelta = prev && prev.revenue > 0 ? ((last.revenue - prev.revenue) / prev.revenue) * 100 : null;
  const avgOf = (key: 'revenue' | 'adr' | 'revpar') => data.reduce((s, d) => s + d[key], 0) / data.length;

  return (
    <Panel>
      <PanelHeader
        icon={TrendingUp}
        title="7-Day Performance"
        subtitle="Revenue, ADR & RevPAR trend"
        tone="indigo"
        actions={
          <>
            {revDelta !== null && (
              <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${revDelta >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                {revDelta >= 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
                {Math.abs(revDelta).toFixed(1)}%
              </span>
            )}
            <Tabs<Metric>
              value={metric}
              onChange={setMetric}
              items={FILTERS.map((f) => ({ key: f.key, label: f.label }))}
            />
          </>
        }
      />

      <div className="px-3 pb-2 pt-4" style={{ height: 200 }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
            <defs>
              <linearGradient id="revGradLight" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={TONE_HEX.indigo} stopOpacity={0.18} />
                <stop offset="100%" stopColor={TONE_HEX.indigo} stopOpacity={0.01} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
            <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} dy={6} />
            <YAxis
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 11, fill: '#64748b' }}
              tickFormatter={(v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}m` : v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v))}
              width={44}
            />
            <Tooltip content={<ChartTooltip cur={baseCurrency} />} cursor={{ stroke: '#cbd5e1', strokeWidth: 1 }} />

            {(metric === 'all' || metric === 'revenue') && (
              <Area type="monotone" dataKey="revenue" fill="url(#revGradLight)" stroke={TONE_HEX.indigo} strokeWidth={2}
                dot={false} activeDot={{ r: 4, fill: TONE_HEX.indigo, strokeWidth: 2, stroke: '#fff' }} name="Revenue" />
            )}
            {(metric === 'all' || metric === 'adr') && (
              <Line type="monotone" dataKey="adr" stroke={TONE_HEX.emerald} strokeWidth={1.75}
                dot={{ r: 2.5, fill: TONE_HEX.emerald, strokeWidth: 0 }} name="ADR"
                strokeDasharray={metric === 'all' ? '5 3' : undefined} />
            )}
            {(metric === 'all' || metric === 'revpar') && (
              <Line type="monotone" dataKey="revpar" stroke={TONE_HEX.sky} strokeWidth={1.75}
                dot={{ r: 2.5, fill: TONE_HEX.sky, strokeWidth: 0 }} name="RevPAR"
                strokeDasharray={metric === 'all' ? '2 4' : undefined} />
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="grid grid-cols-3 divide-x divide-slate-200 border-t border-slate-200 bg-slate-50/50">
        {[
          { label: 'Avg Revenue', value: money(avgOf('revenue'), baseCurrency, true), color: TONE_HEX.indigo },
          { label: 'Avg ADR', value: money(avgOf('adr'), baseCurrency, true), color: TONE_HEX.emerald },
          { label: 'Avg RevPAR', value: money(avgOf('revpar'), baseCurrency, true), color: TONE_HEX.sky },
        ].map((s) => (
          <div key={s.label} className="min-w-0 px-2 py-2.5 text-center sm:px-3">
            <p className="truncate text-[9px] font-semibold uppercase tracking-[0.08em] text-slate-500 sm:text-[10px] sm:tracking-[0.12em]">{s.label}</p>
            <p className="mt-0.5 truncate font-mono text-[11px] font-bold tabular-nums sm:text-xs" style={{ color: s.color }}>{s.value}</p>
          </div>
        ))}
      </div>
    </Panel>
  );
}
