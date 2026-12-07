'use client';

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
import { ArrowUpRight, Building2, Filter } from 'lucide-react';
import type { SupportMetricsSummary } from './support-utils';

const TOOLTIP_STYLE = {
  background: '#111d31',
  border: '1px solid rgba(148,163,184,.18)',
  borderRadius: 12,
  color: '#e2e8f0',
  fontSize: 11,
};

export function SupportChartsRow({
  summary,
  activeOrgFilter,
  onSelectOrgFilter,
}: {
  summary: SupportMetricsSummary;
  activeOrgFilter: string;
  onSelectOrgFilter: (orgId: string) => void;
}) {
  return (
    <section className="grid gap-4 lg:grid-cols-12">
      <div className="rounded-2xl border border-white/10 bg-[#101b2f] p-4 shadow-[0_12px_34px_rgba(0,0,0,.16)] lg:col-span-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-white">14-day intake vs resolution</p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Opened cases, sync alerts, and closed resolution velocity
            </p>
          </div>
          <div className="flex items-center gap-3 text-[10px] text-slate-400">
            <span className="inline-flex items-center gap-1">
              <span className="size-2 rounded-full bg-sky-400" /> Opened
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="size-2 rounded-full bg-amber-400" /> Sync
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="size-2 rounded-full bg-emerald-400" /> Resolved
            </span>
          </div>
        </div>
        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={summary.dailyVolume} margin={{ top: 6, right: 6, left: -24, bottom: 0 }}>
              <defs>
                <linearGradient id="hqSuppOpened" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#38bdf8" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="hqSuppResolved" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#34d399" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#34d399" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="rgba(148,163,184,0.08)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: '#64748b', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                interval={2}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: '#64748b', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Area
                type="monotone"
                dataKey="opened"
                name="Opened"
                stroke="#38bdf8"
                strokeWidth={2}
                fill="url(#hqSuppOpened)"
              />
              <Area
                type="monotone"
                dataKey="syncOpened"
                name="Sync Diagnostics"
                stroke="#f59e0b"
                strokeWidth={1.6}
                fillOpacity={0}
              />
              <Area
                type="monotone"
                dataKey="resolved"
                name="Resolved"
                stroke="#34d399"
                strokeWidth={2}
                fill="url(#hqSuppResolved)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="rounded-2xl border border-white/10 bg-[#101b2f] p-4 shadow-[0_12px_34px_rgba(0,0,0,.16)] lg:col-span-3">
        <p className="text-xs font-semibold text-white">Priority & intake mix</p>
        <p className="mt-0.5 text-[11px] text-slate-400">Distribution across severity & channels</p>
        <div className="mt-2 flex items-center gap-3">
          <div className="h-32 w-32 shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={
                    summary.priorityBreakdown.length
                      ? summary.priorityBreakdown
                      : [{ name: 'NONE', value: 1, color: '#1e293b' }]
                  }
                  dataKey="value"
                  nameKey="name"
                  innerRadius={28}
                  outerRadius={50}
                  paddingAngle={3}
                  stroke="none"
                >
                  {(summary.priorityBreakdown.length
                    ? summary.priorityBreakdown
                    : [{ name: 'NONE', value: 1, color: '#1e293b' }]
                  ).map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip contentStyle={TOOLTIP_STYLE} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            {summary.priorityBreakdown.map((item) => (
              <div key={item.name} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-slate-300">
                  <span className="size-2 rounded-full" style={{ backgroundColor: item.color }} />
                  {item.name}
                </span>
                <span className="font-mono font-semibold text-white">{item.value}</span>
              </div>
            ))}
            {!summary.priorityBreakdown.length && (
              <p className="text-xs text-slate-500">No ticket data yet.</p>
            )}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5 border-t border-white/8 pt-3">
          {summary.sourceBreakdown.slice(0, 4).map((src) => (
            <span
              key={src.name}
              className="rounded-lg border border-white/8 bg-white/[.03] px-2 py-1 text-[10px] text-slate-300"
            >
              {src.name}: <strong className="text-white">{src.value}</strong>
            </span>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-white/10 bg-[#101b2f] p-4 shadow-[0_12px_34px_rgba(0,0,0,.16)] lg:col-span-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-white">Property escalation hotspots</p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Click an organisation to isolate its queue
            </p>
          </div>
          <Building2 className="size-4 text-indigo-300" />
        </div>
        <div className="mt-3 space-y-2">
          {summary.orgHotspots.map((org) => {
            const isFiltered = activeOrgFilter === org.organizationId;
            return (
              <div
                key={org.organizationId}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition ${
                  isFiltered
                    ? 'border-indigo-400/50 bg-indigo-500/15'
                    : 'border-white/8 bg-white/[.025] hover:bg-white/[.05]'
                }`}
              >
                <button
                  type="button"
                  onClick={() =>
                    onSelectOrgFilter(isFiltered ? '' : org.organizationId)
                  }
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center gap-1.5">
                    <Filter className="size-3 shrink-0 text-indigo-300" />
                    <p className="truncate text-xs font-medium text-white">
                      {org.organizationName}
                    </p>
                  </div>
                  <p className="mt-0.5 text-[10px] text-slate-400">
                    {org.activeCount} active · {org.syncCount} sync alerts
                  </p>
                </button>
                <div className="flex shrink-0 items-center gap-1.5">
                  {org.urgentOrBreachedCount > 0 && (
                    <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-300">
                      {org.urgentOrBreachedCount} critical
                    </span>
                  )}
                  <a
                    href={`/hq/organizations/${org.organizationId}`}
                    title={`Open ${org.organizationName}`}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                  >
                    <ArrowUpRight className="size-3.5" />
                  </a>
                </div>
              </div>
            );
          })}
          {!summary.orgHotspots.length && (
            <div className="flex h-32 items-center justify-center rounded-xl border border-dashed border-white/10 text-xs text-slate-500">
              All monitored organisations have zero open tickets.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
