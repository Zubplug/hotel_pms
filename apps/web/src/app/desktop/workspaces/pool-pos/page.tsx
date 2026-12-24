'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  LayoutDashboard,
  Loader2,
  Minus,
  Package,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  ShoppingCart,
  Ticket,
  Trash2,
  TrendingUp,
  User,
  Users,
  Wallet,
  Waves,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { WorkspacePinLogin } from '@/components/desktop/WorkspacePinLogin';
import { WorkspaceDashboardFrame } from '@/components/desktop/WorkspaceDashboardFrame';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { HardwareBridge } from '@/lib/desktop/HardwareBridge';
import { formatCurrency } from '@/lib/utils';
import {
  appendOfflineShiftHistory,
  classifyOfflinePaymentMethod,
  readOfflineShift,
  readOfflineShiftHistory,
  rememberActiveWorkspace,
  saveOfflineShift,
  type OfflineShiftRecord,
} from '@/lib/desktop/workspaces';

type PoolTab = 'dashboard' | 'sales' | 'orders' | 'shift';

type PoolCartLine = {
  id: string;
  kind: 'PASS' | 'PRODUCT';
  refId: string;
  name: string;
  unitPrice: number;
  quantity: number;
};

type PoolPaymentLeg = {
  method: 'CASH' | 'CARD' | 'TRANSFER' | 'ROOM_CHARGE';
  amount: number;
  reference: string;
};

type LocalPoolSale = {
  id: string;
  receiptNo: string;
  createdAt: string;
  customerName: string;
  roomNumber?: string;
  folioId?: string;
  guestId?: string;
  items: PoolCartLine[];
  subtotal: number;
  total: number;
  payments: Array<PoolPaymentLeg & { status: string; label: string }>;
  paidSum: number;
  balanceDue: number;
  paymentStatus: 'PAID' | 'PARTIALLY_PAID' | 'UNPAID';
  cashierName: string;
  syncedVia: 'POOL_IPC' | 'LOCAL_QUEUE';
};

const POOL_LOCAL_SALES_KEY = 'lc_pool_pos_local_sales_v1';

function readLocalPoolSales(): LocalPoolSale[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(POOL_LOCAL_SALES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalPoolSales(sales: LocalPoolSale[]) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(POOL_LOCAL_SALES_KEY, JSON.stringify(sales.slice(0, 200)));
  } catch {
    // ignore storage quota errors
  }
}

export default function PoolPosWorkspacePage() {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const { data: session, status: sessionStatus } = useLodgeCoreSession();

  const [authenticated, setAuthenticated] = useState(false);
  const [tab, setTab] = useState<PoolTab>('dashboard');
  const [loading, setLoading] = useState(false);
  const [facility, setFacility] = useState<any>(null);
  const [passTypes, setPassTypes] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [poolEntries, setPoolEntries] = useState<any[]>([]);
  const [poolMetrics, setPoolMetrics] = useState({ occupancy: 0, capacity: 0, admissions: 0 });
  const [poolOutletId, setPoolOutletId] = useState('');
  const [propertyId, setPropertyId] = useState('');

  // Local sales ledger & shift
  const [localSales, setLocalSales] = useState<LocalPoolSale[]>([]);
  const [shift, setShift] = useState<OfflineShiftRecord | null>(null);
  const [shiftHistory, setShiftHistory] = useState<OfflineShiftRecord[]>([]);
  const [openingCashInput, setOpeningCashInput] = useState('0');
  const [cashMoveAmount, setCashMoveAmount] = useState('');
  const [cashMoveReason, setCashMoveReason] = useState('');
  const [closingCashInput, setClosingCashInput] = useState('');

  // Cart & Customer
  const [catalogFilter, setCatalogFilter] = useState<'ALL' | 'PASS' | 'PRODUCT'>('ALL');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<PoolCartLine[]>([]);
  const [customerName, setCustomerName] = useState('Walk-In Guest');
  const [guestSearch, setGuestSearch] = useState('');
  const [guestResults, setGuestResults] = useState<any[]>([]);
  const [selectedGuest, setSelectedGuest] = useState<{
    id?: string;
    name: string;
    roomNumber?: string;
    folioId?: string;
  } | null>(null);

  // Checkout / Receipt
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [payments, setPayments] = useState<PoolPaymentLeg[]>([
    { method: 'CASH', amount: 0, reference: '' },
  ]);
  const [allowPartial, setAllowPartial] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [receiptSale, setReceiptSale] = useState<LocalPoolSale | null>(null);

  useEffect(() => {
    if (sessionStatus === 'authenticated' && session?.user) {
      rememberActiveWorkspace('pool-pos');
      setAuthenticated(true);
    }
  }, [sessionStatus, session]);

  const loadPoolWorkspace = useCallback(async () => {
    if (!authenticated) return;
    setLoading(true);
    try {
      const term = await provider.system?.getTerminalStatus?.().catch(() => null);
      const pid = (term as any)?.propertyId || (session?.user as any)?.propertyId || '';
      setPropertyId(pid);

      const snapRes = await provider.pool.getSnapshot(pid, null).catch(() => null);
      const snap = snapRes?.data ?? {};
      const fac = snap?.facility ?? snap?.facilities?.[0] ?? null;
      setFacility(fac);
      setPassTypes(Array.isArray(snap?.passTypes) ? snap.passTypes : []);
      setPoolEntries(Array.isArray(snap?.todayEntries) ? snap.todayEntries : Array.isArray(snap?.entries) ? snap.entries : []);
      setPoolMetrics({
        occupancy: Number(snap?.metrics?.occupancy ?? 0),
        capacity: Number(snap?.metrics?.capacity ?? fac?.capacity ?? 0),
        admissions: Number(snap?.metrics?.admissions ?? 0),
      });

      const resolvedPoolOutlet = String(snap?.poolOutletId || (term as any)?.outletId || '');
      setPoolOutletId(resolvedPoolOutlet);

      if (pid) {
        const prodRes = await provider.pos.getProducts(pid, resolvedPoolOutlet || undefined).catch(() => null);
        setProducts(Array.isArray(prodRes?.data) ? prodRes.data : []);
      }

      const locKey = fac?.id || resolvedPoolOutlet || 'default';
      setLocalSales(readLocalPoolSales());
      setShift(readOfflineShift('pool-pos', locKey));
      setShiftHistory(readOfflineShiftHistory('pool-pos', locKey));
    } finally {
      setLoading(false);
    }
  }, [authenticated, provider, session]);

  useEffect(() => {
    void loadPoolWorkspace();
  }, [loadPoolWorkspace]);

  const locKey = facility?.id || poolOutletId || 'default';
  const operatorName = (session?.user as any)?.name || 'Pool Cashier';
  const operatorRole = (session?.user as any)?.role || 'POOL_ATTENDANT';

  // Catalog items
  const filteredPasses = useMemo(() => {
    if (catalogFilter === 'PRODUCT') return [];
    const q = search.trim().toLowerCase();
    return passTypes.filter((p: any) => !q || String(p.name || '').toLowerCase().includes(q));
  }, [passTypes, catalogFilter, search]);

  const filteredProducts = useMemo(() => {
    if (catalogFilter === 'PASS') return [];
    const q = search.trim().toLowerCase();
    return products.filter((p: any) => !q || String(p.name || '').toLowerCase().includes(q));
  }, [products, catalogFilter, search]);

  const cartTotal = useMemo(
    () => cart.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0),
    [cart],
  );

  const dashboardMetrics = useMemo(() => {
    const todayKey = new Date().toISOString().slice(0, 10);
    const todaySales = localSales.filter((s) => s.createdAt.slice(0, 10) === todayKey);
    const revenue = todaySales.reduce((sum, s) => sum + s.total, 0);
    const productsSold = todaySales.reduce(
      (sum, s) => sum + s.items.filter((i) => i.kind === 'PRODUCT').reduce((a, b) => a + b.quantity, 0),
      0,
    );
    const unpaidCount = localSales.filter((s) => s.paymentStatus !== 'PAID').length;
    const byMethod: Record<string, number> = {};
    for (const s of todaySales) {
      for (const p of s.payments) {
        byMethod[p.method] = (byMethod[p.method] || 0) + p.amount;
      }
    }
    return { revenue, txCount: todaySales.length, productsSold, unpaidCount, byMethod };
  }, [localSales]);

  const addLine = (kind: 'PASS' | 'PRODUCT', refId: string, name: string, unitPrice: number) => {
    setCart((prev) => {
      const idx = prev.findIndex((l) => l.kind === kind && l.refId === refId);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + 1 };
        return copy;
      }
      return [...prev, { id: `${kind}-${refId}-${Date.now()}`, kind, refId, name, unitPrice, quantity: 1 }];
    });
  };

  const updateQty = (lineId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((l) => (l.id === lineId ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0),
    );
  };

  const handleGuestSearch = async (q: string) => {
    setGuestSearch(q);
    if (q.trim().length < 2) {
      setGuestResults([]);
      return;
    }
    try {
      const res = await provider.pool.searchGuests(q.trim());
      const matches = res?.data?.guestMatches ?? res?.data ?? [];
      setGuestResults(Array.isArray(matches) ? matches : []);
    } catch {
      setGuestResults([]);
    }
  };

  const openCheckout = () => {
    if (cart.length === 0) return;
    setPayments([{ method: 'CASH', amount: cartTotal, reference: '' }]);
    setAllowPartial(false);
    setCheckoutOpen(true);
  };

  const paidSum = payments.reduce((sum, p) => sum + Math.max(0, Number(p.amount) || 0), 0);
  const balanceDue = Math.max(0, cartTotal - paidSum);
  const overpaid = paidSum > cartTotal + 0.01;

  const completeSale = async () => {
    if (cart.length === 0 || submitting) return;
    if (overpaid) {
      toast.error('Payment total cannot exceed the bill amount.');
      return;
    }
    if (!allowPartial && balanceDue > 0.01) {
      toast.error('Enter the full payment amount or enable Partial / Unpaid.');
      return;
    }
    const usesRoomCharge = payments.some((p) => p.method === 'ROOM_CHARGE' && p.amount > 0);
    if (usesRoomCharge && !selectedGuest?.folioId) {
      toast.error('Select an in-house guest with an active folio for Room Charge.');
      return;
    }

    setSubmitting(true);
    try {
      const saleId = `pool-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const receiptNo = `PL-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}`;
      const enrichedPayments = payments
        .filter((p) => Number(p.amount) > 0)
        .map((p) => {
          const cls = classifyOfflinePaymentMethod(p.method);
          return {
            ...p,
            amount: Number(p.amount),
            status: cls.settledOffline ? 'RECORDED_LOCAL' : 'PENDING_VERIFICATION',
            label: cls.label,
          };
        });

      let syncedVia: 'POOL_IPC' | 'LOCAL_QUEUE' = 'LOCAL_QUEUE';
      try {
        await provider.pool.createSale({
          id: saleId,
          operationId: saleId,
          propertyId,
          facilityId: facility?.id,
          outletId: poolOutletId || undefined,
          customerName: selectedGuest?.name || customerName || 'Walk-In Guest',
          guestId: selectedGuest?.id,
          folioId: selectedGuest?.folioId,
          items: cart.map((l) => ({
            kind: l.kind,
            id: l.refId,
            productId: l.kind === 'PRODUCT' ? l.refId : undefined,
            passTypeId: l.kind === 'PASS' ? l.refId : undefined,
            name: l.name,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
          })),
          total: cartTotal,
          payments: enrichedPayments,
        });
        syncedVia = 'POOL_IPC';
      } catch {
        // Still persist locally so completed offline orders are never lost.
        syncedVia = 'LOCAL_QUEUE';
      }

      const status: LocalPoolSale['paymentStatus'] =
        paidSum <= 0 ? 'UNPAID' : balanceDue > 0.01 ? 'PARTIALLY_PAID' : 'PAID';

      const saleRecord: LocalPoolSale = {
        id: saleId,
        receiptNo,
        createdAt: new Date().toISOString(),
        customerName: selectedGuest?.name || customerName || 'Walk-In Guest',
        roomNumber: selectedGuest?.roomNumber,
        folioId: selectedGuest?.folioId,
        guestId: selectedGuest?.id,
        items: [...cart],
        subtotal: cartTotal,
        total: cartTotal,
        payments: enrichedPayments,
        paidSum,
        balanceDue,
        paymentStatus: status,
        cashierName: operatorName,
        syncedVia,
      };

      const nextSales = [saleRecord, ...localSales];
      setLocalSales(nextSales);
      saveLocalPoolSales(nextSales);

      // Update open offline shift totals
      if (shift && shift.status === 'OPEN') {
        const cashAdd = enrichedPayments.filter((p) => p.method === 'CASH').reduce((s, p) => s + p.amount, 0);
        const cardAdd = enrichedPayments.filter((p) => p.method === 'CARD').reduce((s, p) => s + p.amount, 0);
        const trfAdd = enrichedPayments.filter((p) => p.method === 'TRANSFER').reduce((s, p) => s + p.amount, 0);
        const rmAdd = enrichedPayments.filter((p) => p.method === 'ROOM_CHARGE').reduce((s, p) => s + p.amount, 0);
        const updatedShift: OfflineShiftRecord = {
          ...shift,
          cashSalesTotal: shift.cashSalesTotal + cashAdd,
          cardSalesTotal: shift.cardSalesTotal + cardAdd,
          transferSalesTotal: shift.transferSalesTotal + trfAdd,
          roomChargeTotal: shift.roomChargeTotal + rmAdd,
          transactionCount: shift.transactionCount + 1,
        };
        setShift(updatedShift);
        saveOfflineShift(updatedShift, 'pool-pos', locKey);
      }

      setCart([]);
      setSelectedGuest(null);
      setCustomerName('Walk-In Guest');
      setCheckoutOpen(false);
      setReceiptSale(saleRecord);
      toast.success(
        syncedVia === 'POOL_IPC'
          ? `Sale ${receiptNo} saved to local database`
          : `Sale ${receiptNo} saved in local offline queue`,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenShift = () => {
    const opening = Math.max(0, Number(openingCashInput) || 0);
    const created: OfflineShiftRecord = {
      id: `pool-shift-${Date.now()}`,
      workspaceId: 'pool-pos',
      locationId: locKey,
      cashierName: operatorName,
      cashierId: (session?.user as any)?.staffId || (session?.user as any)?.id,
      openingCash: opening,
      openedAt: new Date().toISOString(),
      status: 'OPEN',
      cashMovements: [],
      cashSalesTotal: 0,
      cardSalesTotal: 0,
      transferSalesTotal: 0,
      roomChargeTotal: 0,
      refundTotal: 0,
      transactionCount: 0,
    };
    setShift(created);
    saveOfflineShift(created, 'pool-pos', locKey);
    toast.success('Pool POS shift opened locally.');
  };

  const handleCashMovement = (type: 'CASH_IN' | 'CASH_OUT') => {
    if (!shift || shift.status !== 'OPEN') return;
    const amt = Number(cashMoveAmount) || 0;
    if (amt <= 0 || !cashMoveReason.trim()) {
      toast.error('Enter a valid amount and reason.');
      return;
    }
    const updated: OfflineShiftRecord = {
      ...shift,
      cashMovements: [
        {
          id: `mv-${Date.now()}`,
          type,
          amount: amt,
          reason: cashMoveReason.trim(),
          createdAt: new Date().toISOString(),
          createdBy: operatorName,
        },
        ...shift.cashMovements,
      ],
    };
    setShift(updated);
    saveOfflineShift(updated, 'pool-pos', locKey);
    setCashMoveAmount('');
    setCashMoveReason('');
    toast.success(`${type === 'CASH_IN' ? 'Cash added' : 'Cash withdrawn'} locally.`);
  };

  const expectedCash = useMemo(() => {
    if (!shift) return 0;
    const cashIn = shift.cashMovements.filter((m) => m.type === 'CASH_IN').reduce((s, m) => s + m.amount, 0);
    const cashOut = shift.cashMovements.filter((m) => m.type === 'CASH_OUT').reduce((s, m) => s + m.amount, 0);
    return shift.openingCash + shift.cashSalesTotal + cashIn - cashOut - shift.refundTotal;
  }, [shift]);

  const handleCloseShift = () => {
    if (!shift || shift.status !== 'OPEN') return;
    const actual = Math.max(0, Number(closingCashInput) || 0);
    const closed: OfflineShiftRecord = {
      ...shift,
      status: 'CLOSED',
      closedAt: new Date().toISOString(),
      expectedCash,
      actualCash: actual,
      variance: actual - expectedCash,
    };
    appendOfflineShiftHistory(closed, 'pool-pos', locKey);
    saveOfflineShift(null, 'pool-pos', locKey);
    setShift(null);
    setShiftHistory(readOfflineShiftHistory('pool-pos', locKey));
    setClosingCashInput('');
    toast.success(`Shift closed. Variance: ${formatCurrency(actual - expectedCash)}`);
  };

  const handlePrintReceipt = async (sale: LocalPoolSale) => {
    if (isDesktopMode && HardwareBridge.isAvailable()) {
      try {
        await HardwareBridge.printReceipt({
          orderNumber: sale.receiptNo,
          outletName: facility?.name || 'Poolside POS',
          items: sale.items.map((i) => ({
            name: i.name,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
            total: i.unitPrice * i.quantity,
          })),
          subtotal: sale.subtotal,
          taxAmount: 0,
          total: sale.total,
          paymentMethod: sale.payments.map((p) => p.method).join(' + ') || 'UNPAID',
          currency: 'NGN',
          serverName: sale.cashierName,
          printedAt: new Date().toISOString(),
        });
        toast.success('Sent to thermal printer');
        return;
      } catch {
        // fall through to browser print
      }
    }
    window.print();
  };

  const handleLock = async () => {
    try {
      await provider.auth.lock?.();
    } catch {
      // ignore
    }
    setAuthenticated(false);
  };

  if (!authenticated) {
    return (
      <WorkspacePinLogin
        workspaceId="pool-pos"
        onAuthenticated={() => {
          rememberActiveWorkspace('pool-pos');
          setAuthenticated(true);
        }}
      />
    );
  }

  return (
    <WorkspaceDashboardFrame
      workspaceId="pool-pos"
      operatorName={operatorName}
      operatorRole={operatorRole}
      activeNav={tab}
      onLock={handleLock}
      navItems={[
        { id: 'dashboard', label: 'Pool Dashboard', icon: LayoutDashboard, onClick: () => setTab('dashboard') },
        { id: 'sales', label: 'Poolside Sales', icon: ShoppingCart, onClick: () => setTab('sales'), badge: cart.length || undefined },
        { id: 'orders', label: 'Transactions', icon: Receipt, onClick: () => setTab('orders'), badge: dashboardMetrics.unpaidCount || undefined },
        { id: 'shift', label: 'Cashier Shift', icon: Clock, onClick: () => setTab('shift') },
        { id: 'ops', label: 'Pool Operations', icon: Waves, href: '/pos/swimming-pool' },
      ]}
      headerExtra={
        <button
          type="button"
          onClick={() => setTab('sales')}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-400 to-teal-400 px-3.5 py-1.5 text-xs font-black text-slate-950 transition hover:brightness-105"
        >
          <ShoppingCart className="h-3.5 w-3.5" />
          New Sale {cart.length > 0 ? `(${cart.length})` : ''}
        </button>
      }
    >
      {/* Receipt Modal */}
      {receiptSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl border border-sky-400/25 bg-[#091522] p-6 text-slate-100 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-sky-300">
                  LodgeCore Pool POS
                </p>
                <h3 className="text-lg font-black text-white">Receipt {receiptSale.receiptNo}</h3>
              </div>
              <button
                type="button"
                onClick={() => setReceiptSale(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 space-y-1 text-[11px] text-slate-400">
              <p>Facility: <span className="text-slate-200">{facility?.name || 'Poolside'}</span></p>
              <p>Guest: <span className="text-slate-200">{receiptSale.customerName}{receiptSale.roomNumber ? ` (Room ${receiptSale.roomNumber})` : ''}</span></p>
              <p>Cashier: <span className="text-slate-200">{receiptSale.cashierName}</span></p>
              <p>Date: <span className="text-slate-200">{new Date(receiptSale.createdAt).toLocaleString()}</span></p>
            </div>
            <div className="my-4 space-y-1.5 border-y border-dashed border-white/15 py-3 text-xs">
              {receiptSale.items.map((item) => (
                <div key={item.id} className="flex justify-between gap-2">
                  <span>{item.quantity}× {item.name}</span>
                  <span className="font-semibold">{formatCurrency(item.unitPrice * item.quantity)}</span>
                </div>
              ))}
            </div>
            <div className="space-y-1 text-xs">
              <div className="flex justify-between font-black text-white text-sm">
                <span>Total</span>
                <span>{formatCurrency(receiptSale.total)}</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Paid</span>
                <span>{formatCurrency(receiptSale.paidSum)}</span>
              </div>
              {receiptSale.balanceDue > 0 && (
                <div className="flex justify-between font-bold text-amber-300">
                  <span>Balance Due</span>
                  <span>{formatCurrency(receiptSale.balanceDue)}</span>
                </div>
              )}
              <div className="pt-2 space-y-1">
                {receiptSale.payments.map((p, idx) => (
                  <div key={idx} className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>{p.method} · {p.label}</span>
                    <span>{formatCurrency(p.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => void handlePrintReceipt(receiptSale)}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-sky-400 py-2.5 text-xs font-black text-slate-950"
              >
                <Printer className="h-3.5 w-3.5" />
                Print
              </button>
              <button
                type="button"
                onClick={() => setReceiptSale(null)}
                className="rounded-xl border border-white/15 px-4 py-2.5 text-xs font-semibold text-slate-200"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Checkout Modal */}
      {checkoutOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl border border-sky-400/25 bg-[#091522] p-6 text-slate-100 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-black text-white">Pool POS Checkout</h3>
              <button type="button" onClick={() => setCheckoutOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-white/10">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              {selectedGuest ? `${selectedGuest.name}${selectedGuest.roomNumber ? ` · Room ${selectedGuest.roomNumber}` : ''}` : customerName}
            </p>

            <div className="mt-4 rounded-2xl border border-white/10 bg-black/25 p-3.5 flex items-center justify-between">
              <span className="text-xs text-slate-300">Amount Payable</span>
              <span className="text-xl font-black text-sky-300">{formatCurrency(cartTotal)}</span>
            </div>

            <div className="mt-4 space-y-2.5">
              {payments.map((leg, i) => {
                const info = classifyOfflinePaymentMethod(leg.method);
                return (
                  <div key={i} className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-2">
                    <div className="flex items-center gap-2">
                      <select
                        value={leg.method}
                        onChange={(e) => {
                          const next = [...payments];
                          next[i] = { ...next[i], method: e.target.value as PoolPaymentLeg['method'] };
                          setPayments(next);
                        }}
                        className="rounded-lg border border-white/15 bg-[#0b1b2b] px-2.5 py-2 text-xs font-semibold text-white"
                      >
                        <option value="CASH">Cash</option>
                        <option value="CARD">POS Terminal / Card</option>
                        <option value="TRANSFER">Bank Transfer</option>
                        <option value="ROOM_CHARGE">Room Charge</option>
                      </select>
                      <input
                        type="number"
                        value={leg.amount}
                        onChange={(e) => {
                          const next = [...payments];
                          next[i] = { ...next[i], amount: Number(e.target.value) };
                          setPayments(next);
                        }}
                        className="flex-1 rounded-lg border border-white/15 bg-[#0b1b2b] px-2.5 py-2 text-xs font-bold text-white"
                        placeholder="Amount"
                      />
                      {payments.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setPayments(payments.filter((_, idx) => idx !== i))}
                          className="rounded-lg p-1.5 text-rose-300 hover:bg-rose-500/15"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <p className={`text-[10px] font-medium ${info.settledOffline ? 'text-emerald-300' : 'text-amber-300'}`}>
                      {info.label}
                    </p>
                  </div>
                );
              })}

              <button
                type="button"
                onClick={() => setPayments([...payments, { method: 'CARD', amount: Math.max(0, balanceDue), reference: '' }])}
                className="w-full rounded-xl border border-dashed border-sky-400/35 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-400/10"
              >
                + Add Split Payment
              </button>

              <label className="flex items-center gap-2 text-xs text-slate-300 pt-1">
                <input
                  type="checkbox"
                  checked={allowPartial}
                  onChange={(e) => setAllowPartial(e.target.checked)}
                />
                Allow partial / unpaid order
              </label>
            </div>

            <div className="mt-4 flex justify-between text-xs">
              <span className="text-slate-400">Paid: <strong className="text-white">{formatCurrency(paidSum)}</strong></span>
              <span className={overpaid ? 'text-rose-300 font-bold' : balanceDue > 0 ? 'text-amber-300 font-bold' : 'text-emerald-300 font-bold'}>
                {overpaid ? 'Overpaid!' : `Balance: ${formatCurrency(balanceDue)}`}
              </span>
            </div>

            <button
              type="button"
              disabled={submitting || overpaid || (!allowPartial && balanceDue > 0.01)}
              onClick={() => void completeSale()}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-400 to-teal-400 py-3 text-xs font-black uppercase tracking-wider text-slate-950 disabled:opacity-40"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              Complete Offline Sale
            </button>
          </div>
        </div>
      )}

      {/* TAB 1: DASHBOARD */}
      {tab === 'dashboard' && (
        <div className="mx-auto max-w-6xl space-y-6 p-6">
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-sky-400/25 bg-gradient-to-r from-sky-500/15 via-teal-500/10 to-transparent p-6">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-sky-300">
                Poolside Hospitality · Independent Offline Workspace
              </p>
              <h2 className="mt-1 text-2xl font-black text-white">
                {facility?.name || 'Poolside POS Terminal'}
              </h2>
              <p className="mt-1 text-xs text-slate-300">
                {passTypes.length} pool passes · {products.length} poolside products · {poolEntries.length} admissions today
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => void loadPoolWorkspace()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.1]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={() => setTab('sales')}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-400 to-teal-400 px-5 py-2.5 text-xs font-black uppercase tracking-wider text-slate-950"
              >
                Open Poolside Sales
              </button>
            </div>
          </section>

          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: 'Pool Sales Today', value: formatCurrency(dashboardMetrics.revenue), icon: TrendingUp, color: 'text-sky-300', sub: `${dashboardMetrics.txCount} transactions` },
              { label: 'Pool Occupancy', value: `${poolMetrics.occupancy}/${poolMetrics.capacity || '—'}`, icon: Users, color: 'text-teal-300', sub: `${poolMetrics.admissions} admissions` },
              { label: 'Products Sold', value: String(dashboardMetrics.productsSold), icon: Package, color: 'text-emerald-300', sub: `${products.length} catalog items` },
              { label: 'Unpaid / Shift', value: String(dashboardMetrics.unpaidCount), icon: Wallet, color: 'text-amber-300', sub: shift ? 'Shift open' : 'Shift closed' },
            ].map((k) => {
              const Icon = k.icon;
              return (
                <div key={k.label} className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{k.label}</p>
                    <Icon className={`h-4 w-4 ${k.color}`} />
                  </div>
                  <p className="mt-3 text-2xl font-black text-white">{k.value}</p>
                  <p className="mt-1 text-[11px] text-slate-400">{k.sub}</p>
                </div>
              );
            })}
          </section>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
              <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                <CreditCard className="h-4 w-4 text-sky-300" />
                Payment Summary (Today)
              </h3>
              <div className="mt-4 space-y-2">
                {Object.keys(dashboardMetrics.byMethod).length === 0 ? (
                  <p className="text-xs text-slate-400">No poolside payments recorded yet today.</p>
                ) : (
                  Object.entries(dashboardMetrics.byMethod).map(([m, amt]) => (
                    <div key={m} className="flex justify-between rounded-xl border border-white/[0.07] bg-black/20 px-3.5 py-2.5 text-xs">
                      <span className="font-semibold text-slate-300">{m.replace(/_/g, ' ')}</span>
                      <span className="font-bold text-white">{formatCurrency(amt)}</span>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
              <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                <Clock className="h-4 w-4 text-amber-300" />
                Cashier Shift Status
              </h3>
              {shift && shift.status === 'OPEN' ? (
                <div className="mt-4 space-y-2 text-xs">
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
                    Open Shift
                  </span>
                  <p className="text-slate-300">Cashier: <strong className="text-white">{shift.cashierName}</strong></p>
                  <p className="text-slate-300">Expected Drawer Cash: <strong className="text-sky-300">{formatCurrency(expectedCash)}</strong></p>
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  <p className="text-xs text-slate-400">No Pool POS cashier shift is open yet.</p>
                  <button
                    type="button"
                    onClick={() => setTab('shift')}
                    className="rounded-xl border border-sky-400/35 bg-sky-500/15 px-3.5 py-2 text-xs font-bold text-sky-200"
                  >
                    Open Cashier Shift
                  </button>
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: POOLSIDE SALES TERMINAL */}
      {tab === 'sales' && (
        <div className="grid h-full grid-cols-1 lg:grid-cols-12">
          {/* Catalog */}
          <section className="flex flex-col border-b border-white/[0.08] p-5 lg:col-span-8 lg:border-b-0 lg:border-r overflow-y-auto">
            <div className="flex flex-wrap items-center gap-2 mb-4">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search pool passes or F&B items…"
                  className="w-full rounded-xl border border-white/10 bg-black/25 py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500"
                />
              </div>
              {(['ALL', 'PASS', 'PRODUCT'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setCatalogFilter(f)}
                  className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                    catalogFilter === f
                      ? 'border-sky-400/40 bg-sky-500/20 text-sky-200'
                      : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-white'
                  }`}
                >
                  {f === 'ALL' ? 'All Items' : f === 'PASS' ? 'Pool Passes' : 'F&B / Products'}
                </button>
              ))}
            </div>

            {filteredPasses.length === 0 && filteredProducts.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 py-16 text-center">
                <Waves className="h-8 w-8 text-sky-400/60" />
                <p className="mt-3 text-sm font-bold text-white">No Pool Catalogue Items Found</p>
                <p className="mt-1 max-w-xs text-xs text-slate-400">
                  Sync once to download pool passes and poolside products into local storage.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {filteredPasses.map((p: any) => (
                  <button
                    key={`pass-${p.id}`}
                    type="button"
                    onClick={() => addLine('PASS', p.id, p.name, Number(p.price || 0))}
                    className="flex flex-col justify-between rounded-2xl border border-sky-400/20 bg-sky-500/[0.07] p-4 text-left transition hover:border-sky-400/50 active:scale-[0.98]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Ticket className="h-4 w-4 text-sky-300" />
                      <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-sky-200">
                        Pass
                      </span>
                    </div>
                    <p className="mt-3 text-xs font-bold text-white line-clamp-2">{p.name}</p>
                    <p className="mt-2 text-sm font-black text-sky-300">{formatCurrency(Number(p.price || 0))}</p>
                  </button>
                ))}
                {filteredProducts.map((p: any) => (
                  <button
                    key={`prod-${p.id}`}
                    type="button"
                    onClick={() => addLine('PRODUCT', p.id, p.name, Number(p.price ?? p.sellingPrice ?? 0))}
                    className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 text-left transition hover:border-teal-400/45 active:scale-[0.98]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Package className="h-4 w-4 text-teal-300" />
                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-300">
                        {p.category?.name || 'Item'}
                      </span>
                    </div>
                    <p className="mt-3 text-xs font-bold text-white line-clamp-2">{p.name}</p>
                    <p className="mt-2 text-sm font-black text-teal-300">
                      {formatCurrency(Number(p.price ?? p.sellingPrice ?? 0))}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Cart */}
          <aside className="flex flex-col bg-black/25 p-5 lg:col-span-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-sky-300">Guest / Walk-In</h3>
            <div className="mt-2 space-y-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  value={guestSearch}
                  onChange={(e) => void handleGuestSearch(e.target.value)}
                  placeholder="Lookup in-house guest or room…"
                  className="w-full rounded-xl border border-white/10 bg-black/30 py-2 pl-8 pr-2.5 text-xs text-white placeholder:text-slate-500"
                />
              </div>
              {guestResults.length > 0 && (
                <div className="max-h-32 overflow-y-auto rounded-xl border border-white/10 bg-[#091522] divide-y divide-white/[0.06]">
                  {guestResults.slice(0, 6).map((g: any) => {
                    const activeRes = g.reservations?.[0];
                    const folio = activeRes?.folios?.[0];
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => {
                          setSelectedGuest({
                            id: g.id,
                            name: `${g.firstName || ''} ${g.lastName || ''}`.trim(),
                            roomNumber: activeRes?.roomNumber,
                            folioId: folio?.id,
                          });
                          setGuestResults([]);
                          setGuestSearch('');
                        }}
                        className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-white/[0.06]"
                      >
                        <span className="font-semibold text-white">{g.firstName} {g.lastName}</span>
                        <span className="text-[10px] text-sky-300">{folio ? 'Folio Ready' : 'Guest'}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              {selectedGuest ? (
                <div className="flex items-center justify-between rounded-xl border border-sky-400/30 bg-sky-500/12 px-3 py-2 text-xs">
                  <span className="flex items-center gap-1.5 font-bold text-white">
                    <Building2 className="h-3.5 w-3.5 text-sky-300" />
                    {selectedGuest.name}
                  </span>
                  <button type="button" onClick={() => setSelectedGuest(null)} className="text-slate-300 hover:text-white">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-1.5">
                  <User className="h-3.5 w-3.5 text-slate-400" />
                  <input
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="flex-1 bg-transparent text-xs text-white focus:outline-none"
                    placeholder="Walk-In Guest"
                  />
                </div>
              )}
            </div>

            <div className="mt-4 flex-1 space-y-2 overflow-y-auto border-y border-white/[0.08] py-3">
              {cart.length === 0 ? (
                <p className="py-12 text-center text-xs text-slate-500">Tap passes or products to build an order.</p>
              ) : (
                cart.map((line) => (
                  <div key={line.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-white">{line.name}</p>
                      <p className="text-[10px] text-slate-400">{formatCurrency(line.unitPrice)} each</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button type="button" onClick={() => updateQty(line.id, -1)} className="rounded-lg border border-white/10 p-1 hover:bg-white/10">
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-5 text-center text-xs font-bold">{line.quantity}</span>
                      <button type="button" onClick={() => updateQty(line.id, 1)} className="rounded-lg border border-white/10 p-1 hover:bg-white/10">
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="mt-4 space-y-3">
              <div className="flex items-center justify-between text-sm font-black text-white">
                <span>Total</span>
                <span className="text-lg text-sky-300">{formatCurrency(cartTotal)}</span>
              </div>
              <button
                type="button"
                disabled={cart.length === 0}
                onClick={openCheckout}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-400 to-teal-400 py-3 text-xs font-black uppercase tracking-wider text-slate-950 disabled:opacity-40"
              >
                <Banknote className="h-4 w-4" />
                Proceed to Checkout
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* TAB 3: TRANSACTIONS */}
      {tab === 'orders' && (
        <div className="mx-auto max-w-6xl space-y-4 p-6">
          <h2 className="text-lg font-black text-white">Pool POS Transaction History</h2>
          {localSales.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 p-12 text-center text-xs text-slate-400">
              No Pool POS transactions recorded yet.
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.03]">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/[0.07] bg-black/20 text-[10px] uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Receipt</th>
                      <th className="px-4 py-3">Customer</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Sync</th>
                      <th className="px-4 py-3 text-right">Total</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {localSales.map((s) => (
                      <tr key={s.id} className="hover:bg-white/[0.03]">
                        <td className="px-4 py-3 font-mono font-bold text-white">{s.receiptNo}</td>
                        <td className="px-4 py-3 text-slate-300">{s.customerName}</td>
                        <td className="px-4 py-3">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${s.paymentStatus === 'PAID' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-200'}`}>
                            {s.paymentStatus}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-[11px] text-slate-400">
                          {s.syncedVia === 'POOL_IPC' ? 'Queued (SQLite)' : 'Local Queue'}
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-white">{formatCurrency(s.total)}</td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setReceiptSale(s)}
                            className="rounded-lg border border-sky-400/30 bg-sky-500/12 px-2.5 py-1 text-[11px] font-semibold text-sky-200"
                          >
                            Receipt
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: SHIFT */}
      {tab === 'shift' && (
        <div className="mx-auto max-w-4xl space-y-6 p-6">
          {!shift || shift.status !== 'OPEN' ? (
            <section className="rounded-3xl border border-sky-400/25 bg-white/[0.03] p-6">
              <h2 className="text-lg font-black text-white">Open Pool POS Shift</h2>
              <p className="mt-1 text-xs text-slate-400">
                Tracks cash sales, drawer additions/withdrawals, and variance offline in local storage.
              </p>
              <div className="mt-4 flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Opening Cash Float
                  </label>
                  <input
                    type="number"
                    value={openingCashInput}
                    onChange={(e) => setOpeningCashInput(e.target.value)}
                    className="rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm font-bold text-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleOpenShift}
                  className="rounded-xl bg-gradient-to-r from-sky-400 to-teal-400 px-5 py-2.5 text-xs font-black uppercase tracking-wider text-slate-950"
                >
                  Open Shift
                </button>
              </div>
            </section>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <section className="rounded-3xl border border-sky-400/25 bg-white/[0.03] p-6 space-y-3 text-xs">
                <span className="inline-flex rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
                  Active Local Shift
                </span>
                <p className="text-slate-300">Cashier: <strong className="text-white">{shift.cashierName}</strong></p>
                <p className="text-slate-300">Opening Float: <strong className="text-white">{formatCurrency(shift.openingCash)}</strong></p>
                <p className="text-slate-300">Cash Sales: <strong className="text-emerald-300">{formatCurrency(shift.cashSalesTotal)}</strong></p>
                <p className="text-slate-300">Card / Transfer: <strong className="text-white">{formatCurrency(shift.cardSalesTotal + shift.transferSalesTotal)}</strong></p>
                <p className="text-slate-300">Room Charges: <strong className="text-white">{formatCurrency(shift.roomChargeTotal)}</strong></p>
                <div className="border-t border-white/10 pt-3 flex justify-between text-sm font-black text-sky-300">
                  <span>Expected Cash</span>
                  <span>{formatCurrency(expectedCash)}</span>
                </div>
              </section>

              <section className="space-y-4">
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">Cash Movement</h3>
                  <input
                    type="number"
                    value={cashMoveAmount}
                    onChange={(e) => setCashMoveAmount(e.target.value)}
                    placeholder="Amount"
                    className="w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-xs text-white"
                  />
                  <input
                    value={cashMoveReason}
                    onChange={(e) => setCashMoveReason(e.target.value)}
                    placeholder="Reason (e.g. Change float, drop)"
                    className="w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-xs text-white"
                  />
                  <div className="flex gap-2">
                    <button type="button" onClick={() => handleCashMovement('CASH_IN')} className="flex-1 rounded-xl bg-emerald-500/20 border border-emerald-400/30 py-2 text-xs font-bold text-emerald-200">
                      Cash In
                    </button>
                    <button type="button" onClick={() => handleCashMovement('CASH_OUT')} className="flex-1 rounded-xl bg-rose-500/20 border border-rose-400/30 py-2 text-xs font-bold text-rose-200">
                      Cash Out
                    </button>
                  </div>
                </div>

                <div className="rounded-2xl border border-amber-400/25 bg-amber-500/[0.06] p-5 space-y-3">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-200">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Close &amp; Reconcile Shift
                  </h3>
                  <input
                    type="number"
                    value={closingCashInput}
                    onChange={(e) => setClosingCashInput(e.target.value)}
                    placeholder="Actual counted cash"
                    className="w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-xs font-bold text-white"
                  />
                  <button
                    type="button"
                    onClick={handleCloseShift}
                    className="w-full rounded-xl bg-amber-400 py-2.5 text-xs font-black uppercase tracking-wider text-slate-950"
                  >
                    Close Shift
                  </button>
                </div>
              </section>
            </div>
          )}

          {shiftHistory.length > 0 && (
            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-3">Shift History</h3>
              <div className="space-y-2 text-xs">
                {shiftHistory.slice(0, 8).map((h) => (
                  <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-black/20 px-3.5 py-2">
                    <div>
                      <p className="font-bold text-white">{h.cashierName}</p>
                      <p className="text-[10px] text-slate-400">{h.closedAt ? new Date(h.closedAt).toLocaleString() : ''}</p>
                    </div>
                    <span className="text-slate-300">Counted: {formatCurrency(h.actualCash ?? 0)}</span>
                    <span className={`font-bold ${(h.variance ?? 0) === 0 ? 'text-emerald-300' : 'text-amber-300'}`}>
                      Variance: {formatCurrency(h.variance ?? 0)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </WorkspaceDashboardFrame>
  );
}
