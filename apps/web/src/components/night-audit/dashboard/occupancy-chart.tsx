'use client';
import React from 'react';
import { BedDouble } from 'lucide-react';
import { RoomAnalytics } from '@/types/night-audit';
import { Panel, PanelHeader, TONE_HEX } from './ui';

export function OccupancyChart({ rooms }: { rooms: RoomAnalytics | undefined }) {
  if (!rooms) return null;

  const { total = 0, occupied = 0, available = 0, outOfOrder = 0 } = rooms;
  const complimentary = (rooms as any).complimentary || 0;
  const occ = total > 0 ? Math.round((occupied / total) * 100) : 0;
  const color =
    occ >= 80 ? TONE_HEX.emerald :
    occ >= 60 ? TONE_HEX.indigo :
    occ >= 40 ? TONE_HEX.amber : TONE_HEX.rose;

  const r = 54;
  const circ = 2 * Math.PI * r;
  const dash = Math.min(occ / 100, 1) * circ;

  const segments = [
    { label: 'Occupied',  value: occupied,   color: TONE_HEX.indigo },
    { label: 'Available', value: available,  color: TONE_HEX.emerald },
    { label: 'OOO',       value: outOfOrder, color: TONE_HEX.rose },
    ...(complimentary > 0 ? [{ label: 'Comp', value: complimentary, color: TONE_HEX.amber }] : []),
  ].filter((b) => b.value > 0);

  return (
    <Panel className="h-full">
      <PanelHeader
        icon={BedDouble}
        title="Room Status"
        subtitle="Business date · live"
        tone="indigo"
        actions={<span className="font-mono text-sm font-bold tabular-nums" style={{ color }}>{occ}% OCC</span>}
      />

      <div className="flex flex-col gap-4 p-4">
        <div className="flex items-center gap-4">
          <div className="relative flex shrink-0 items-center justify-center" style={{ width: 120, height: 120 }}>
            <svg width={120} height={120} className="-rotate-90">
              <circle cx={60} cy={60} r={r} fill="none" stroke="#e2e8f0" strokeWidth={12} />
              <circle
                cx={60} cy={60} r={r}
                fill="none"
                stroke={color}
                strokeWidth={12}
                strokeDasharray={`${dash} ${circ}`}
                strokeLinecap="round"
                style={{ transition: 'stroke-dasharray 0.7s cubic-bezier(0.4,0,0.2,1)' }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="font-mono text-xl font-bold leading-none text-slate-900">{occ}%</span>
              <span className="mt-0.5 text-[9.5px] font-semibold uppercase tracking-widest text-slate-400">OCC</span>
            </div>
          </div>

          <div className="flex flex-1 flex-col gap-2">
            {[
              { label: 'Occupied',  value: occupied,   color: TONE_HEX.indigo },
              { label: 'Available', value: available,  color: TONE_HEX.emerald },
              { label: 'OOO',       value: outOfOrder, color: TONE_HEX.rose },
            ].map((s) => (
              <div key={s.label} className="flex items-center gap-2">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: s.color }} />
                <span className="w-16 text-xs text-slate-600">{s.label}</span>
                <span className="font-mono text-sm font-bold tabular-nums text-slate-900">{s.value}</span>
              </div>
            ))}
          </div>
        </div>

        {total > 0 && segments.length > 0 && (
          <div className="space-y-2">
            <div className="flex h-2 overflow-hidden rounded-full bg-slate-100">
              {segments.map((seg) => (
                <div
                  key={seg.label}
                  className="h-full transition-all duration-500"
                  style={{ width: `${(seg.value / total) * 100}%`, background: seg.color }}
                />
              ))}
            </div>
            {segments.map((seg) => (
              <div key={seg.label} className="flex items-center gap-2">
                <span className="w-14 text-[11px] text-slate-500">{seg.label}</span>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full" style={{ width: `${(seg.value / total) * 100}%`, background: seg.color }} />
                </div>
                <span className="w-6 text-right font-mono text-[11px] font-semibold tabular-nums text-slate-700">{seg.value}</span>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between border-t border-slate-100 pt-2.5">
          <span className="text-xs text-slate-500">Total rooms</span>
          <span className="font-mono text-sm font-bold tabular-nums text-slate-900">{total}</span>
        </div>
      </div>
    </Panel>
  );
}
