'use client';

import React from 'react';
import { Clock, Play, Trash2, X } from 'lucide-react';
import { formatNaira } from '@/lib/spa/phase2-types';
import type { HeldTransaction } from './types';

export function PosHeldOrdersDrawer({
  open,
  heldOrders,
  onClose,
  onRetrieve,
  onDelete,
}: {
  open: boolean;
  heldOrders: HeldTransaction[];
  onClose: () => void;
  onRetrieve: (held: HeldTransaction) => void;
  onDelete: (id: string) => void;
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
      <div className="flex h-full w-full max-w-md flex-col border-l border-white/10 bg-[#0b1523] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-white">Held Transactions ({heldOrders.length})</h2>
            <p className="text-xs text-slate-400">Paused carts saved on this terminal (works offline).</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {heldOrders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 py-14 text-center text-xs text-slate-400">
              No held transactions right now.
            </div>
          ) : (
            heldOrders.map((h) => (
              <div
                key={h.id}
                className="rounded-2xl border border-white/[0.08] bg-[#060d17] p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-white">{h.customerName || 'Walk-In Guest'}</div>
                    <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-slate-400">
                      <Clock className="h-3 w-3" />
                      {new Date(h.heldAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} ·{' '}
                      {h.cart.reduce((s, c) => s + c.quantity, 0)} item(s)
                    </div>
                  </div>
                  <span className="text-sm font-bold text-[#e5c176]">{formatNaira(h.total)}</span>
                </div>

                <div className="max-h-24 space-y-1 overflow-y-auto border-y border-white/[0.06] py-2 text-[11px] text-slate-300">
                  {h.cart.map((c) => (
                    <div key={c.key} className="flex justify-between gap-2">
                      <span className="truncate">
                        {c.quantity}× {c.name}
                      </span>
                      <span className="shrink-0 text-slate-400">{formatNaira(c.quantity * c.unitPrice)}</span>
                    </div>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onRetrieve(h)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-500 py-2 text-xs font-bold text-slate-950 hover:bg-teal-400"
                  >
                    <Play className="h-3.5 w-3.5" /> Resume Cart
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(h.id)}
                    className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-2 text-rose-300 hover:bg-rose-500/20"
                    title="Discard held cart"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
