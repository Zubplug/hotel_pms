'use client';

import { useEffect, useState } from 'react';
import { GitMerge, Loader2, X } from 'lucide-react';
import { formatCurrency } from '@/lib/utils';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { PosSelectionMenu } from '@/components/pos/PosSelectionMenu';

export function PosOrderMergeModal({ isOpen, onClose, currentOrderId, sessionId, operatorToken, onComplete }: { isOpen: boolean; onClose: () => void; currentOrderId?: string | null; sessionId?: string | null; operatorToken?: string | null; onComplete: () => void }) {
  const { provider } = useLodgeCoreProvider();
  const [orders, setOrders] = useState<any[]>([]);
  const [targetOrderId, setTargetOrderId] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen || !sessionId) return;
    let cancelled = false;
    const load = async () => {
      setIsLoading(true); setError(''); setTargetOrderId('');
      try {
        const result = await provider.pos.getActiveOrders(sessionId, operatorToken || '', 'all_open', 1, 100);
        if (!cancelled) setOrders((result.data ?? []).filter((order: any) => order.id !== currentOrderId));
      } catch (caught: any) { if (!cancelled) setError(caught.message || 'Could not load open orders.'); }
      finally { if (!cancelled) setIsLoading(false); }
    };
    void load();
    return () => { cancelled = true; };
  }, [currentOrderId, isOpen, operatorToken, provider, sessionId]);

  if (!isOpen) return null;
  const selectedOrder = orders.find((order) => order.id === targetOrderId);
  const orderOptions = orders.map((order) => ({ id: order.id, label: `${order.orderNumber || order.id.slice(0, 8)} · ${order.tableNumber || 'Walk-in'}`, secondary: formatCurrency(Number(order.total || 0)) }));
  const submit = async () => {
    setIsSubmitting(true); setError('');
    try {
      if (!currentOrderId) throw new Error('Open the order that should receive the items first.');
      if (!targetOrderId) throw new Error('Select an eligible open order to merge.');
      const result = await provider.pos.mergeOpenOrders(targetOrderId, currentOrderId);
      if (result.error) throw new Error(result.error);
      onComplete(); onClose();
    } catch (caught: any) { setError(caught.message || 'Order merge could not be completed.'); }
    finally { setIsSubmitting(false); }
  };

  return <div className="fixed inset-0 z-[170] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="order-merge-title">
    <section className="w-full max-w-lg overflow-hidden rounded-3xl bg-white shadow-2xl">
      <header className="flex items-center justify-between bg-slate-950 px-5 py-4 text-white"><div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-500/20 text-indigo-300"><GitMerge className="h-5 w-5" /></span><div><p className="text-[10px] font-black uppercase tracking-[.18em] text-indigo-300">POS utility</p><h2 id="order-merge-title" className="text-lg font-black">Order Merge</h2></div></div><button type="button" onClick={onClose} aria-label="Close order merge" className="rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white"><X className="h-5 w-5" /></button></header>
      <div className="p-5"><p className="text-sm leading-6 text-slate-600">Combine an eligible open order into the currently active order. Paid, pending-payment, split-bill, closed, and cross-shift orders remain protected.</p><label className="mt-5 block text-xs font-black uppercase tracking-wider text-slate-500">Order to merge into this order</label><div className="mt-2"><PosSelectionMenu value={targetOrderId} onChange={setTargetOrderId} options={orderOptions} loading={isLoading} placeholder="Select an eligible open order" searchPlaceholder="Search orders…" /></div>{selectedOrder && <div className="mt-4 rounded-xl bg-indigo-50 p-3 text-xs font-semibold text-indigo-800">This order will be absorbed into the active order. Its items and audit history are preserved.</div>}{error && <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">{error}</p>}</div>
      <footer className="flex justify-end gap-3 border-t border-slate-100 bg-slate-50 px-5 py-4"><button type="button" onClick={onClose} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-600">Cancel</button><button type="button" onClick={() => void submit()} disabled={isSubmitting || isLoading} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-black text-white shadow hover:bg-indigo-700 disabled:opacity-50">{isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}Merge orders</button></footer>
    </section>
  </div>;
}
