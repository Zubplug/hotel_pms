'use client';
import React from 'react';
import { NightAuditData } from '@/types/night-audit';
import {
  BedDouble, TrendingUp, CreditCard, AlertOctagon, Users, DollarSign,
} from 'lucide-react';
import { Sparkline, Delta, money, cx } from './ui';

interface Tile {
  id: string;
  label: string;
  value: string;
  sub?: string;
  delta?: number | null;
  spark?: number[];
  icon: React.ElementType;
  accentColor: string;
  isAlert?: boolean;
}

export function KpiStrip({ data }: { data: NightAuditData }) {
  const cur = data.property.baseCurrency;
  const trend = data.analytics.trend || [];
  const last = trend[trend.length - 1];
  const prev = trend.length > 1 ? trend[trend.length - 2] : null;

  const revenue = last ? Number(last.totalRevenue) : data.analytics.revenue || 0;
  const prevRevenue = prev ? Number(prev.totalRevenue) : null;
  const adr = last ? Number(last.adr) : 0;
  const prevAdr = prev ? Number(prev.adr) : null;
  const revpar = last ? Number(last.revpar) : 0;
  const prevRevpar = prev ? Number(prev.revpar) : null;
  const occ = last
    ? Math.round(Number(last.occupancy))
    : data.analytics.rooms?.total
    ? Math.round((data.analytics.rooms.occupied / data.analytics.rooms.total) * 100)
    : 0;

  const delta = (a: number | null, b: number | null) =>
    a !== null && b !== null && b > 0 ? ((a - b) / b) * 100 : null;

  const sparkVals = (key: 'totalRevenue' | 'adr' | 'revpar') =>
    trend.map((t) => Number(t[key]) || 0).slice(-7);

  const occColor = occ >= 80 ? '#059669' : occ >= 60 ? '#4f46e5' : occ >= 40 ? '#d97706' : '#e11d48';
  const cashVariance = data.analytics.cashVariance;
  const varianceColor = cashVariance === 0 ? '#059669' : cashVariance > 0 ? '#d97706' : '#e11d48';

  const tiles: Tile[] = [
    {
      id: 'occ', label: 'Occupancy', value: `${occ}%`,
      sub: `${data.analytics.rooms?.occupied ?? 0} / ${data.analytics.rooms?.total ?? 0} rms`,
      icon: BedDouble, accentColor: occColor,
    },
    {
      id: 'adr', label: 'ADR', value: money(adr, cur, true),
      delta: delta(adr, prevAdr), spark: sparkVals('adr'),
      icon: TrendingUp, accentColor: '#4f46e5',
    },
    {
      id: 'revpar', label: 'RevPAR', value: money(revpar, cur, true),
      delta: delta(revpar, prevRevpar), spark: sparkVals('revpar'),
      icon: DollarSign, accentColor: '#0284c7',
    },
    {
      id: 'rev', label: 'Net Revenue', value: money(revenue, cur, true),
      delta: delta(revenue, prevRevenue), spark: sparkVals('totalRevenue'),
      icon: TrendingUp, accentColor: '#059669',
    },
    {
      id: 'pay', label: 'Payments', value: money(data.analytics.payments, cur, true),
      sub: 'Captured today', icon: CreditCard, accentColor: '#7c3aed',
    },
    {
      id: 'var', label: 'Cash Variance',
      value: money(Math.abs(cashVariance), cur, true),
      sub: cashVariance === 0 ? 'Balanced' : cashVariance > 0 ? 'Over' : 'Short',
      icon: AlertOctagon, accentColor: varianceColor, isAlert: cashVariance !== 0,
    },
    {
      id: 'guests', label: 'In-house', value: String(data.analytics.inHouseGuests),
      sub: 'Registered guests', icon: Users, accentColor: '#0891b2',
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
      {tiles.map((t) => {
        const Icon = t.icon;
        const color = t.accentColor;
        return (
          <div
            key={t.id}
            className="flex min-h-[108px] flex-col rounded-2xl border border-slate-200/85 bg-white p-3.5 shadow-xs transition-shadow hover:shadow-sm"
          >
            <div className="flex flex-1 flex-col gap-2">
              <div className="flex items-start justify-between gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                  {t.label}
                </span>
                <span
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                  style={{ background: `${color}12`, borderColor: `${color}28` }}
                >
                  <Icon className="h-3.5 w-3.5" style={{ color }} />
                </span>
              </div>
              <div className="flex-1">
                <p
                  className={cx('font-mono font-bold leading-none tabular-nums', t.id === 'guests' ? 'text-2xl' : 'text-xl')}
                  style={{ color: t.isAlert ? color : '#0f172a' }}
                >
                  {t.value}
                </p>
                {t.sub && <p className="mt-1 text-[10.5px] text-slate-500">{t.sub}</p>}
                {t.delta !== undefined && <div className="mt-1"><Delta value={t.delta} /></div>}
              </div>
              {t.spark && t.spark.length > 2 && (
                <div className="mt-auto">
                  <Sparkline data={t.spark} color={color} width={110} height={24} />
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
