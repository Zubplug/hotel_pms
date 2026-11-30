'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, CheckCircle2, Clock3, CreditCard, Loader2, PackageCheck, RefreshCw, Send, ShoppingBag, Utensils, X } from 'lucide-react';
import { toast } from 'sonner';
import { formatCurrency } from '@/lib/utils';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';

type OnlineOrdersPanelProps = {
  isOpen: boolean;
  onClose: () => void;
  sessionId: string;
  operatorToken: string;
  isRestaurantTerminal: boolean;
};

const ACTIVE_STATUSES = new Set(['OPEN', 'SUBMITTED', 'IN_SERVICE', 'READY']);

function commerceStatus(order: any): string {
  return String(order.fulfillmentStatus || order.notes?.match(/\[Commerce Status\]\s+([A-Z_]+)/i)?.[1] || order.status || '').toUpperCase();
}

function elapsed(createdAt: string): string {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60000));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function nextStatus(status: string): { label: string; value: string } | null {
  switch (status) {
    case 'OPEN':
    case 'SUBMITTED': return { label: 'Start preparing', value: 'IN_SERVICE' };
    case 'IN_SERVICE': return { label: 'Mark ready', value: 'READY' };
    case 'READY': return { label: 'Ready for pickup', value: 'READY_FOR_PICKUP' };
    case 'READY_FOR_PICKUP': return { label: 'Mark collected', value: 'CLOSED' };
    case 'OUT_FOR_DELIVERY': return { label: 'Mark delivered', value: 'CLOSED' };
    default: return null;
  }
}

export function OnlineOrdersPanel({ isOpen, onClose, sessionId, operatorToken, isRestaurantTerminal }: OnlineOrdersPanelProps) {
  const { provider } = useLodgeCoreProvider();
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [updating, setUpdating] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    if (!isRestaurantTerminal || !operatorToken) return;
    setLoading(true);
    try {
      const result = await provider.pos.getActiveOrders(sessionId, operatorToken, 'online_orders');
      if (result.error) throw new Error(result.error);
      setOrders((result.data || []).filter((order: any) => ACTIVE_STATUSES.has(String(order.status || '').toUpperCase())));
    } catch (error: any) {
      toast.error(error?.message || 'Unable to load online orders');
    } finally {
      setLoading(false);
    }
  }, [isRestaurantTerminal, operatorToken, provider.pos, sessionId]);

  useEffect(() => {
    if (!isOpen || !isRestaurantTerminal) return;
    void loadOrders();
    const timer = window.setInterval(() => void loadOrders(), 10000);
    return () => window.clearInterval(timer);
  }, [isOpen, isRestaurantTerminal, loadOrders]);

  const grouped = useMemo(() => ({
    new: orders.filter(order => ['OPEN', 'SUBMITTED'].includes(String(order.status).toUpperCase())),
    preparing: orders.filter(order => commerceStatus(order) === 'IN_SERVICE'),
    ready: orders.filter(order => commerceStatus(order) === 'READY'),
    handover: orders.filter(order => ['READY_FOR_PICKUP', 'OUT_FOR_DELIVERY'].includes(commerceStatus(order))),
  }), [orders]);

  const changeStatus = async (order: any, requestedStatus?: string) => {
    const action = requestedStatus
      ? { label: requestedStatus === 'CANCELLED' ? 'cancelled' : requestedStatus.toLowerCase().replace('_', ' '), value: requestedStatus }
      : nextStatus(commerceStatus(order));
    if (!action) return;
    setUpdating(order.id);
    try {
      const result = await provider.pos.updateOrderStatus(order.id, action.value, undefined, operatorToken);
      if (result.error) throw new Error(result.error);
      toast.success(`${order.orderNumber || 'Online order'} marked ${action.value.toLowerCase().replace('_', ' ')}`);
      await loadOrders();
    } catch (error: any) {
      toast.error(error?.message || 'Could not update order');
    } finally {
      setUpdating(null);
    }
  };

  if (!isOpen || !isRestaurantTerminal) return null;

  const columns = [
    { key: 'new', label: 'New orders', hint: 'Paid and awaiting preparation', color: 'amber', icon: Send },
    { key: 'preparing', label: 'Preparing', hint: 'Kitchen or bar in progress', color: 'indigo', icon: Utensils },
    { key: 'ready', label: 'Ready for service', hint: 'Choose pickup or delivery', color: 'emerald', icon: Check },
    { key: 'handover', label: 'In handover', hint: 'Pickup or delivery in progress', color: 'indigo', icon: Send },
  ] as const;

  const totalValue = orders.reduce((sum, order) => sum + Number(order.total || 0), 0);
  const statusLabel = (status: string) => status.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());

  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-[#f5f7fb] text-slate-900">
      <header className="shrink-0 border-b border-slate-200/80 bg-white px-5 py-4 shadow-[0_1px_0_rgba(15,23,42,0.03)] sm:px-8">
        <div className="mx-auto flex max-w-[1800px] items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <div className="hidden rounded-2xl bg-indigo-600 p-3 text-white shadow-lg shadow-indigo-600/20 sm:block"><ShoppingBag className="h-6 w-6" /></div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2"><p className="text-[10px] font-black uppercase tracking-[0.22em] text-indigo-600">POS service desk</p><span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-black uppercase tracking-wider text-emerald-700"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Live</span></div>
              <h1 className="mt-1 truncate text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">Online orders</h1>
              <p className="mt-1 max-w-2xl text-xs text-slate-500 sm:text-sm">Paid web orders for this outlet. Keep preparation, pickup, and delivery moving from one service view.</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button onClick={() => void loadOrders()} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-black text-slate-700 shadow-sm transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-50 sm:text-sm"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /><span className="hidden sm:inline">Refresh</span></button>
            <button onClick={onClose} className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-400 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-700" aria-label="Close online orders"><X className="h-5 w-5" /></button>
          </div>
        </div>
        <div className="mx-auto mt-5 grid max-w-[1800px] grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { label: 'Open orders', value: orders.length, detail: 'Across all service stages', icon: ShoppingBag, tone: 'indigo' },
            { label: 'New to accept', value: grouped.new.length, detail: 'Awaiting kitchen action', icon: Send, tone: 'amber' },
            { label: 'Ready / handover', value: grouped.ready.length + grouped.handover.length, detail: 'Pickup or delivery next', icon: PackageCheck, tone: 'emerald' },
            { label: 'Open value', value: formatCurrency(totalValue), detail: 'Paid online orders', icon: CreditCard, tone: 'violet' },
          ].map((metric) => {
            const Icon = metric.icon;
            const tone = metric.tone === 'amber' ? 'bg-amber-50 text-amber-600' : metric.tone === 'emerald' ? 'bg-emerald-50 text-emerald-600' : metric.tone === 'violet' ? 'bg-violet-50 text-violet-600' : 'bg-indigo-50 text-indigo-600';
            return <div key={metric.label} className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm"><div className="flex items-center justify-between gap-3"><p className="text-[10px] font-black uppercase tracking-[0.14em] text-slate-400">{metric.label}</p><span className={`rounded-xl p-2 ${tone}`}><Icon className="h-4 w-4" /></span></div><p className="mt-2 truncate text-xl font-black tracking-tight text-slate-950">{metric.value}</p><p className="mt-0.5 truncate text-[11px] text-slate-500">{metric.detail}</p></div>;
          })}
        </div>
      </header>
      <main className="min-h-0 flex-1 overflow-auto px-5 py-5 sm:px-8">
        <div className="mx-auto grid min-h-full max-w-[1800px] grid-cols-1 gap-4 xl:grid-cols-4">
          {columns.map(column => {
            const Icon = column.icon;
            const items = grouped[column.key];
            const accent = column.color === 'amber'
              ? { panel: 'bg-amber-50', text: 'text-amber-600' }
              : column.color === 'indigo'
                ? { panel: 'bg-indigo-50', text: 'text-indigo-600' }
                : { panel: 'bg-emerald-50', text: 'text-emerald-600' };
            return (
              <section key={column.key} className="flex min-h-[420px] flex-col rounded-2xl border border-slate-200/80 bg-white p-3 shadow-[0_8px_28px_rgba(15,23,42,0.04)]">
                <div className="mb-3 flex items-start justify-between rounded-xl bg-slate-50/80 p-3">
                  <div className="flex items-center gap-3">
                    <div className={`rounded-xl ${accent.panel} p-2.5 ${accent.text}`}><Icon className="h-5 w-5" /></div>
                    <div><h2 className="text-sm font-black text-slate-900">{column.label}</h2><p className="mt-0.5 text-[11px] text-slate-400">{column.hint}</p></div>
                  </div>
                  <span className="rounded-lg bg-white px-2.5 py-1 text-xs font-black text-slate-600 shadow-sm ring-1 ring-slate-200">{items.length}</span>
                </div>
                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-0.5">
                  {items.map(order => (
                    <article key={order.id} className="group rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0"><div className="flex items-center gap-2"><p className="truncate text-sm font-black text-slate-950">{order.orderNumber || 'Online order'}</p><span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-indigo-600">{statusLabel(commerceStatus(order))}</span></div><p className="mt-1 truncate text-xs font-semibold text-slate-500">{order.displayName || 'Online customer'}</p></div>
                        <span className="flex shrink-0 items-center gap-1 rounded-lg bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-500"><Clock3 className="h-3.5 w-3.5" />{elapsed(order.createdAt)}</span>
                      </div>
                      <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                        {(order.items || []).map((item: any) => (
                          <div key={item.id} className="flex justify-between gap-3 text-xs"><span className="min-w-0 truncate text-slate-700"><strong className="mr-1 text-slate-950">{item.quantity}×</strong>{item.productName}</span><span className="shrink-0 font-bold text-slate-600">{formatCurrency(Number(item.total || item.unitPrice || 0))}</span></div>
                        ))}
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
                        <div><p className="text-sm font-black text-slate-950">{formatCurrency(Number(order.total || 0))}</p><p className="mt-0.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-600"><CheckCircle2 className="h-3 w-3" /> Paid online</p></div>
                        <div className="flex items-center gap-2">
                          {commerceStatus(order) === 'READY' ? (
                            <>
                              <button onClick={() => void changeStatus(order, 'READY_FOR_PICKUP')} disabled={updating === order.id} className="rounded-xl border border-indigo-200 px-2.5 py-2 text-xs font-black text-indigo-600 transition hover:bg-indigo-50 disabled:opacity-50">Pickup</button>
                              <button onClick={() => void changeStatus(order, 'OUT_FOR_DELIVERY')} disabled={updating === order.id} className="rounded-xl bg-indigo-600 px-3 py-2 text-xs font-black text-white shadow-sm shadow-indigo-600/20 transition hover:bg-indigo-700 disabled:opacity-50">Send out</button>
                            </>
                          ) : nextStatus(commerceStatus(order)) && <button onClick={() => void changeStatus(order)} disabled={updating === order.id} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-black text-white shadow-sm shadow-indigo-600/20 transition hover:bg-indigo-700 disabled:opacity-50">{updating === order.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <>{nextStatus(commerceStatus(order))?.label}<Check className="h-3.5 w-3.5" /></>}</button>}
                        </div>
                      </div>
                      {order.orderType && <div className="mt-3"><span className="rounded-md bg-slate-50 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">{order.orderType}</span></div>}
                    </article>
                  ))}
                  {!items.length && <div className="flex min-h-[240px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 px-4 text-center"><div className="rounded-2xl bg-white p-3 text-slate-300 shadow-sm"><Icon className="h-5 w-5" /></div><p className="mt-3 text-xs font-black text-slate-500">Nothing here yet</p><p className="mt-1 text-[11px] text-slate-400">New activity will appear automatically.</p></div>}
                </div>
              </section>
            );
          })}
        </div>
      </main>
    </div>
  );
}
