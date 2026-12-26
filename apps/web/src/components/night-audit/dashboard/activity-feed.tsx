'use client';
import React, { useState } from 'react';
import {
  Activity, AlertTriangle, AlertCircle, Info, CalendarClock,
  ShieldAlert, MonitorDot, Banknote, Users, Filter,
  ChevronDown, ChevronUp, ArrowRight,
} from 'lucide-react';
import Link from 'next/link';
import { NightAuditData } from '@/types/night-audit';
import { Panel, PanelHeader, Tabs, EmptyState, cx, TONE_HEX } from './ui';

type Category = 'ALL' | 'FINANCIAL' | 'SECURITY' | 'FRONT_DESK' | 'NIGHT_AUDIT' | 'SYSTEM';
type Severity = 'ALL' | 'CRITICAL' | 'WARNING' | 'INFO';

const CAT_META: Record<string, { label: string; color: string; icon: React.ElementType }> = {
  FINANCIAL:   { label: 'Financial',   color: TONE_HEX.amber,  icon: Banknote },
  SECURITY:    { label: 'Security',    color: TONE_HEX.rose,   icon: ShieldAlert },
  FRONT_DESK:  { label: 'Front Desk',  color: TONE_HEX.indigo, icon: Users },
  NIGHT_AUDIT: { label: 'Night Audit', color: TONE_HEX.violet, icon: CalendarClock },
  SYSTEM:      { label: 'System',      color: TONE_HEX.sky,    icon: MonitorDot },
};

const SEV_META = {
  CRITICAL: { icon: AlertCircle,   color: TONE_HEX.rose,  label: 'Critical' },
  WARNING:  { icon: AlertTriangle, color: TONE_HEX.amber, label: 'Warning' },
  INFO:     { icon: Info,          color: '#64748b',      label: 'Info' },
};

const relTime = (d: string) => {
  const s = Math.floor((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};

const COMPACT_SHOW = 5;

export function ActivityFeed({ data }: { data: NightAuditData }) {
  const events = data.activityFeed || [];
  const [sevFilter, setSevFilter] = useState<Severity>('ALL');
  const [catFilter, setCatFilter] = useState<Category>('ALL');
  const [expanded, setExpanded] = useState(false);

  const filtered = events.filter((e: any) =>
    (sevFilter === 'ALL' || e.severity === sevFilter) &&
    (catFilter === 'ALL' || e.category === catFilter),
  );

  const compactEvents = filtered.slice(-COMPACT_SHOW).reverse();
  const allEvents = [...filtered].reverse();
  const visible = expanded ? allEvents : compactEvents;
  const uniqueCats = Array.from(new Set(events.map((e: any) => e.category as Category)));

  return (
    <Panel>
      <PanelHeader
        icon={Activity}
        title="Event Timeline"
        subtitle="Operational log · this business date"
        tone="indigo"
        count={events.length}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Filter className="h-3.5 w-3.5 text-slate-400" />
            <Tabs<Severity>
              value={sevFilter}
              onChange={setSevFilter}
              items={[
                { key: 'ALL', label: 'All' },
                { key: 'CRITICAL', label: 'Critical', count: events.filter((e: any) => e.severity === 'CRITICAL').length, tone: 'rose' },
                { key: 'WARNING',  label: 'Warn',     count: events.filter((e: any) => e.severity === 'WARNING').length,  tone: 'amber' },
                { key: 'INFO',     label: 'Info' },
              ]}
            />
            <Link
              href="/night-audit/activity"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-50"
            >
              View all
              <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
        }
      />

      {uniqueCats.length > 0 && (
        <div className="flex flex-wrap gap-1.5 border-b border-slate-100 bg-slate-50/40 px-4 py-2">
          {(['ALL', ...uniqueCats] as (Category | 'ALL')[]).map((cat) => {
            const m = cat !== 'ALL' ? CAT_META[cat] : null;
            const active = catFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCatFilter(cat as Category)}
                className={cx(
                  'inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition-colors',
                  active
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900',
                )}
              >
                {m && <m.icon className="h-3 w-3" style={{ color: active ? '#ffffff' : m.color }} />}
                {cat === 'ALL' ? 'All' : m?.label ?? cat}
              </button>
            );
          })}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {events.length === 0 ? (
          <EmptyState icon={MonitorDot} title="No events yet" hint="Activity logged during this shift will appear here." />
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
            <p className="text-xs text-slate-500">No events match filters</p>
            <button
              type="button"
              onClick={() => { setSevFilter('ALL'); setCatFilter('ALL'); }}
              className="text-xs font-semibold text-indigo-700 hover:text-indigo-800"
            >
              Clear filters
            </button>
          </div>
        ) : (
          <div className="relative px-4 py-3">
            <div className="absolute bottom-3 left-[27px] top-3 w-px bg-slate-200" />
            <div className="space-y-2">
              {visible.map((event: any) => {
                const sev = SEV_META[event.severity as keyof typeof SEV_META] || SEV_META.INFO;
                const cat = CAT_META[event.category] || { label: event.category, color: '#64748b', icon: MonitorDot };
                const SevIcon = sev.icon;
                const CatIcon = cat.icon;

                return (
                  <div key={event.id} className="relative flex items-start gap-3">
                    <div
                      className="relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white ring-1 ring-slate-200"
                      style={{ background: `${sev.color}18` }}
                    >
                      <SevIcon className="h-3 w-3" style={{ color: sev.color }} />
                    </div>
                    <div className="flex-1 rounded-xl border border-slate-200/80 bg-slate-50/40 p-2.5 transition-colors hover:bg-slate-50">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <p className="truncate text-xs font-semibold leading-snug text-slate-900">{event.title}</p>
                          <span
                            className="inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-px text-[9.5px] font-semibold uppercase tracking-wide"
                            style={{ borderColor: `${cat.color}30`, background: `${cat.color}10`, color: cat.color }}
                          >
                            <CatIcon className="h-2.5 w-2.5" />
                            {cat.label}
                          </span>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="font-mono text-[10.5px] font-semibold tabular-nums text-slate-700">
                            {new Date(event.occurredAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </p>
                          <p className="text-[9.5px] text-slate-400">{relTime(event.occurredAt)}</p>
                        </div>
                      </div>
                      {event.description && (
                        <p className="mt-0.5 line-clamp-1 text-[11px] leading-relaxed text-slate-600">{event.description}</p>
                      )}
                      {(event.actorName || event.amount != null) && (
                        <div className="mt-1 flex items-center gap-2">
                          {event.actorName && <span className="text-[10px] text-slate-500">· {event.actorName}</span>}
                          {event.amount != null && event.currency && (
                            <span className="ml-auto font-mono text-[11px] font-bold tabular-nums text-slate-900">
                              {new Intl.NumberFormat('en', { style: 'currency', currency: event.currency }).format(event.amount)}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {filtered.length > COMPACT_SHOW && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex w-full items-center justify-center gap-1.5 border-t border-slate-100 py-2.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
        >
          {expanded
            ? <><ChevronUp className="h-3.5 w-3.5" /> Show less</>
            : <><ChevronDown className="h-3.5 w-3.5" /> Show {filtered.length - COMPACT_SHOW} more events</>}
        </button>
      )}

      {events.length > 0 && (
        <Link
          href="/night-audit/activity"
          className="flex w-full items-center justify-center gap-1.5 border-t border-slate-100 bg-slate-50/40 py-2.5 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-50/60"
        >
          View full audit intelligence
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      )}
    </Panel>
  );
}
