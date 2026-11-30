'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  Banknote,
  ClipboardList,
  CloudOff,
  Calculator,
  RefreshCw,
  ShieldCheck,
  Wallet,
  Wifi,
} from 'lucide-react';
import { formatCurrency } from '@/lib/utils';

type CashierControlCenterProps = {
  provider: any;
  posSessionId: string;
  operator: any;
  bankingModel: string;
  isOnline: boolean;
  syncPending: number;
  onOpenShiftBank: () => void;
  onOpenOrders: () => void;
  onOpenSales: () => void;
  onOpenSync: () => void;
  onOpenCalculator: () => void;
  currentOrderId: string | null;
  cart: Array<{ id: string; name: string; quantity: number; price: number }>;
  total: number;
  onOpenCharge: () => void;
  onPrintReceipt: () => void;
  isPrintingReceipt: boolean;
  onCloseTransaction: () => void;
};

function amount(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function labelForBankingModel(value: string): string {
  const normalized = String(value || '').toUpperCase();
  if (normalized === 'STATION_BANKING') return 'Station banking';
  if (normalized === 'SERVER_BANKING') return 'Server banking';
  return 'Central cashier';
}

export function CashierControlCenter({
  provider,
  posSessionId,
  operator,
  bankingModel,
  isOnline,
  syncPending,
  onOpenShiftBank,
  onOpenOrders,
  onOpenSales,
  onOpenSync,
  onOpenCalculator,
  currentOrderId,
  cart,
  total,
  onOpenCharge,
  onPrintReceipt,
  isPrintingReceipt,
  onCloseTransaction,
}: CashierControlCenterProps) {
  const [sessionDetails, setSessionDetails] = useState<any | null>(null);
  const [pendingOrders, setPendingOrders] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!posSessionId) {
      setSessionDetails(null);
      setPendingOrders([]);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const [sessionResult, ordersResult] = await Promise.all([
        provider.pos.getSessionContext(posSessionId),
        provider.pos.getPendingOrdersForSession(posSessionId),
      ]);
      setSessionDetails(sessionResult?.data || sessionResult || null);
      const rawOrdersResult: any = ordersResult;
      const orders = rawOrdersResult?.data?.orders || rawOrdersResult?.orders || rawOrdersResult?.data || [];
      setPendingOrders(Array.isArray(orders) ? orders : []);
    } catch {
      // The local provider can be temporarily busy while the terminal is
      // switching operators. Keep the dashboard usable with its last state.
    } finally {
      setIsLoading(false);
    }
  }, [posSessionId, provider.pos]);

  useEffect(() => { void refresh(); }, [refresh]);

  const operatorName = `${operator?.firstName || ''} ${operator?.lastName || ''}`.trim() || operator?.name || 'Cashier';
  const expectedCash = amount(sessionDetails?.expectedCash ?? sessionDetails?.cashExpected);
  const cashSales = amount(sessionDetails?.cashSales ?? sessionDetails?.cashTendered);
  const pendingTotal = useMemo(() => pendingOrders.reduce((sum, order) => sum + amount(order.total ?? order.totalAmount), 0), [pendingOrders]);
  const businessDate = sessionDetails?.businessDate || sessionDetails?.BusinessDate || 'Current business date';

  const kpis = [
    { label: 'Expected cash', value: formatCurrency(expectedCash), icon: Wallet, tone: 'indigo' },
    { label: 'Cash tenders', value: formatCurrency(cashSales), icon: Banknote, tone: 'emerald' },
    { label: 'Open checks', value: String(pendingOrders.length), icon: ClipboardList, tone: 'amber', detail: pendingTotal ? formatCurrency(pendingTotal) : 'No balance loaded' },
  ];

  if (currentOrderId) {
    return (
      <main className="flex-1 min-h-0 overflow-y-auto bg-[#f5f7fb] p-4 sm:p-6 lg:p-8">
        <div className="mx-auto max-w-5xl space-y-6">
          <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="mb-2 text-[10px] font-black uppercase tracking-[0.22em] text-emerald-600">Cashier transaction</p>
              <h1 className="text-3xl font-black tracking-tight text-slate-900">Review and charge order</h1>
              <p className="mt-1 text-sm font-medium text-slate-500">The order is loaded locally. Review the cart before taking payment.</p>
            </div>
            <button type="button" onClick={onCloseTransaction} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-black text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700">Back to cashier control</button>
          </header>

          <section className="grid gap-5 lg:grid-cols-[1fr_320px]">
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div><p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">Open check</p><h2 className="mt-1 text-lg font-black text-slate-900">Order {currentOrderId.slice(0, 8)}</h2></div>
                <span className="rounded-full bg-amber-50 px-3 py-1 text-[10px] font-black uppercase tracking-wide text-amber-700">Awaiting payment</span>
              </div>
              <div className="divide-y divide-slate-100">
                {cart.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-4 py-4">
                    <div><p className="text-sm font-bold text-slate-800">{item.name}</p><p className="mt-1 text-xs font-semibold text-slate-400">{item.quantity} × {formatCurrency(item.price)}</p></div>
                    <p className="text-sm font-black text-slate-900">{formatCurrency(item.price * item.quantity)}</p>
                  </div>
                ))}
              </div>
              {cart.length === 0 && <p className="py-10 text-center text-sm font-semibold text-slate-400">No billable items were returned for this order.</p>}
            </div>
            <div className="h-fit rounded-3xl border border-slate-200 bg-slate-900 p-6 text-white shadow-sm">
              <p className="text-[10px] font-black uppercase tracking-[0.18em] text-emerald-300">Settlement</p>
              <p className="mt-5 text-xs font-bold uppercase tracking-widest text-slate-400">Amount due</p>
              <p className="mt-1 text-4xl font-black tracking-tight">{formatCurrency(total)}</p>
              <button type="button" onClick={onPrintReceipt} disabled={cart.length === 0 || isPrintingReceipt} className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/10 px-4 py-3 text-sm font-black text-white transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-50">{isPrintingReceipt ? 'Printing bill…' : 'Print customer bill'}</button>
              <button type="button" onClick={onOpenCharge} disabled={cart.length === 0} className="mt-2 flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-4 py-4 text-sm font-black text-white shadow-lg shadow-emerald-950/30 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"><Banknote className="h-5 w-5" /> Open payment</button>
              <p className="mt-4 text-center text-[11px] leading-5 text-slate-400">Cash, card, transfer, split tender, room charge, and approved complimentary settlement remain available in the payment dialog.</p>
            </div>
          </section>
        </div>
      </main>
    );
  }

  return (
    <main className="flex-1 min-h-0 overflow-y-auto bg-[#f5f7fb] p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.22em] text-emerald-600">
              <ShieldCheck className="h-4 w-4" /> Cash operations
            </div>
            <h1 className="text-3xl font-black tracking-tight text-slate-900">Cashier Control Center</h1>
            <p className="mt-1 max-w-2xl text-sm font-medium leading-6 text-slate-500">A focused financial workspace for tender accountability, shift settlement, and cashier handover.</p>
          </div>
          <div className="flex items-center gap-2 self-start rounded-2xl border border-slate-200 bg-white px-3 py-2 shadow-sm lg:self-auto">
            <div className={`flex h-8 w-8 items-center justify-center rounded-xl ${isOnline ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600'}`}>
              {isOnline ? <Wifi className="h-4 w-4" /> : <CloudOff className="h-4 w-4" />}
            </div>
            <div>
              <p className="text-xs font-black text-slate-800">{isOnline ? 'Connected' : 'Offline-ready'}</p>
              <p className="text-[10px] font-semibold text-slate-400">{syncPending ? `${syncPending} event${syncPending === 1 ? '' : 's'} queued` : 'Terminal is up to date'}</p>
            </div>
          </div>
        </header>

        <section className="grid gap-3 md:grid-cols-3">
          {kpis.map(({ label, value, icon: Icon, tone, detail }) => (
            <div key={label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between">
                <p className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-400">{label}</p>
                <span className={`rounded-xl p-2 ${tone === 'emerald' ? 'bg-emerald-50 text-emerald-600' : tone === 'amber' ? 'bg-amber-50 text-amber-600' : 'bg-indigo-50 text-indigo-600'}`}><Icon className="h-4 w-4" /></span>
              </div>
              <p className="mt-4 text-2xl font-black tracking-tight text-slate-900">{isLoading ? '—' : value}</p>
              {detail && <p className="mt-1 text-xs font-semibold text-slate-400">{detail}</p>}
            </div>
          ))}
        </section>

        <section className="grid gap-5 lg:grid-cols-[1.35fr_0.65fr]">
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-emerald-600">Current responsibility</p>
                <h2 className="mt-1 text-xl font-black text-slate-900">{posSessionId ? 'Shift bank is open' : 'Open a shift bank to begin'}</h2>
                <p className="mt-1 text-sm font-medium text-slate-500">{operatorName} · {labelForBankingModel(bankingModel)} · {businessDate}</p>
              </div>
              <button type="button" onClick={() => void refresh()} className="inline-flex h-9 items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 text-xs font-black text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700">
                <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} /> Refresh
              </button>
            </div>
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              <button type="button" onClick={onOpenShiftBank} className="flex items-center gap-3 rounded-2xl bg-indigo-600 px-4 py-4 text-left text-white shadow-lg shadow-indigo-600/20 transition hover:bg-indigo-700">
                <span className="rounded-xl bg-white/15 p-2"><Wallet className="h-5 w-5" /></span>
                <span><span className="block text-sm font-black">Shift bank</span><span className="mt-0.5 block text-[11px] font-medium text-indigo-100">Reconcile, submit, or review the current bank</span></span>
              </button>
              <button type="button" onClick={onOpenOrders} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4 text-left text-slate-800 transition hover:border-indigo-200 hover:bg-indigo-50">
                <span className="rounded-xl bg-white p-2 text-indigo-600 shadow-sm"><ClipboardList className="h-5 w-5" /></span>
                <span><span className="block text-sm font-black">Review open checks</span><span className="mt-0.5 block text-[11px] font-medium text-slate-500">Inspect unsettled orders before handover</span></span>
              </button>
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-slate-900 p-6 text-white shadow-sm">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-indigo-300">Cashier tools</p>
            <div className="mt-4 space-y-2">
              <button type="button" onClick={onOpenCalculator} className="flex w-full items-center justify-between rounded-xl bg-white/10 px-4 py-3 text-left text-sm font-bold transition hover:bg-white/15"><span>Calculator</span><Calculator className="h-4 w-4 text-slate-400" /></button>
              <button type="button" onClick={onOpenSales} className="flex w-full items-center justify-between rounded-xl bg-white/10 px-4 py-3 text-left text-sm font-bold transition hover:bg-white/15"><span>Sales & tenders</span><ArrowDownToLine className="h-4 w-4 text-slate-400" /></button>
              <button type="button" onClick={onOpenSync} className="flex w-full items-center justify-between rounded-xl bg-white/10 px-4 py-3 text-left text-sm font-bold transition hover:bg-white/15"><span>Sync center</span><span className="flex items-center gap-2 text-xs text-slate-400">{syncPending || 'Clear'} <ArrowDownToLine className="h-4 w-4" /></span></button>
            </div>
            <div className="mt-6 border-t border-white/10 pt-4 text-xs leading-5 text-slate-400">All cashier actions are recorded on this terminal first and synchronized with their event ID when connectivity is available.</div>
          </div>
        </section>
      </div>
    </main>
  );
}
