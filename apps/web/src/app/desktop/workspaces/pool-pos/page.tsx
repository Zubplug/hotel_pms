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
  classifyOfflinePaymentMethod,
  rememberActiveWorkspace,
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

type ReceiptView = {
  receiptNo: string;
  createdAt: string;
  customerName: string;
  roomNumber?: string;
  items: PoolCartLine[];
  subtotal: number;
  total: number;
  payments: Array<{ method: string; amount: number; label: string }>;
  paidSum: number;
  balanceDue: number;
  cashierName: string;
};

const POS_SESSION_POINTER_KEY = 'lodgecore_pos_session_id';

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
  const [deviceId, setDeviceId] = useState('');

  // SQLite-backed POS session, settlement details, movements, and orders
  const [sessionId, setSessionId] = useState<string>('');
  const [shiftContext, setShiftContext] = useState<any>(null);
  const [settlement, setSettlement] = useState<any>(null);
  const [cashMovements, setCashMovements] = useState<any[]>([]);
  const [serverOrders, setServerOrders] = useState<any[]>([]);
  const [salesSummary, setSalesSummary] = useState<any>(null);

  // Shift forms
  const [openingCashInput, setOpeningCashInput] = useState('0');
  const [cashMoveAmount, setCashMoveAmount] = useState('');
  const [cashMoveReason, setCashMoveReason] = useState('');
  const [closingCashInput, setClosingCashInput] = useState('');
  const [shiftBusy, setShiftBusy] = useState(false);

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
  const [receiptSale, setReceiptSale] = useState<ReceiptView | null>(null);

  useEffect(() => {
    if (sessionStatus === 'authenticated' && session?.user) {
      rememberActiveWorkspace('pool-pos');
      setAuthenticated(true);
    }
  }, [sessionStatus, session]);

  const loadShiftDetails = useCallback(
    async (sid: string) => {
      if (!sid) {
        setShiftContext(null);
        setSettlement(null);
        setCashMovements([]);
        return;
      }
      const [ctxRes, setRes, mvRes] = await Promise.all([
        provider.pos.getSessionContext(sid).catch(() => null),
        provider.pos.getSessionSettlementDetails(sid).catch(() => null),
        provider.pos.getCashMovements(sid).catch(() => null),
      ]);
      const ctxData = ctxRes?.data ?? null;
      const status = String(ctxData?.status ?? ctxData?.Status ?? ctxData?.session?.status ?? '').toUpperCase();
      if (!ctxData || status === 'CLOSED' || status === 'SETTLED') {
        setShiftContext(null);
        setSettlement(null);
        setCashMovements([]);
        if (typeof window !== 'undefined' && (!ctxData || status === 'CLOSED' || status === 'SETTLED')) {
          localStorage.removeItem(POS_SESSION_POINTER_KEY);
          setSessionId('');
        }
        return;
      }
      setShiftContext(ctxData);
      setSettlement(setRes?.data ?? null);
      setCashMovements(Array.isArray(mvRes?.data) ? mvRes.data : []);
    },
    [provider.pos],
  );

  const loadPoolWorkspace = useCallback(async () => {
    if (!authenticated) return;
    setLoading(true);
    try {
      const term = await provider.system?.getTerminalStatus?.().catch(() => null);
      const pid = (term as any)?.propertyId || (session?.user as any)?.propertyId || '';
      const devId = (term as any)?.terminalId || '';
      setPropertyId(pid);
      setDeviceId(devId);

      const snapRes = await provider.pool.getSnapshot(pid, null).catch(() => null);
      const snap = snapRes?.data ?? {};
      const fac = snap?.facility ?? snap?.facilities?.[0] ?? null;
      setFacility(fac);
      setPassTypes(Array.isArray(snap?.passTypes) ? snap.passTypes : []);
      setPoolEntries(
        Array.isArray(snap?.todayEntries)
          ? snap.todayEntries
          : Array.isArray(snap?.entries)
            ? snap.entries
            : [],
      );
      setPoolMetrics({
        occupancy: Number(snap?.metrics?.occupancy ?? 0),
        capacity: Number(snap?.metrics?.capacity ?? fac?.capacity ?? 0),
        admissions: Number(snap?.metrics?.admissions ?? 0),
      });

      const resolvedPoolOutlet = String(snap?.poolOutletId || (term as any)?.outletId || '');
      setPoolOutletId(resolvedPoolOutlet);

      const storedSid =
        typeof window !== 'undefined' ? localStorage.getItem(POS_SESSION_POINTER_KEY) || '' : '';
      if (storedSid) {
        setSessionId(storedSid);
        await loadShiftDetails(storedSid);
      } else {
        setShiftContext(null);
        setSettlement(null);
        setCashMovements([]);
      }

      const [prodRes, ordersRes, salesRes] = await Promise.all([
        pid ? provider.pos.getProducts(pid, resolvedPoolOutlet || undefined).catch(() => null) : Promise.resolve(null),
        provider.pos.getServerOrders('today', 'all', storedSid || undefined).catch(() => null),
        provider.pos.getServerSales('today', storedSid || undefined).catch(() => null),
      ]);

      setProducts(Array.isArray(prodRes?.data) ? prodRes.data : []);
      setServerOrders(Array.isArray(ordersRes?.data) ? ordersRes.data : []);
      setSalesSummary(salesRes?.data ?? null);
    } finally {
      setLoading(false);
    }
  }, [authenticated, provider, session, loadShiftDetails]);

  useEffect(() => {
    void loadPoolWorkspace();
  }, [loadPoolWorkspace]);

  const operatorName = (session?.user as any)?.name || 'Pool Cashier';
  const operatorRole = (session?.user as any)?.role || 'POOL_ATTENDANT';
  const operatorId = (session?.user as any)?.staffId || (session?.user as any)?.id || '';

  const expectedCash = Number(
    settlement?.expectedCash ?? settlement?.ExpectedCash ?? shiftContext?.expectedCash ?? 0,
  );
  const openingFloat = Number(
    settlement?.openingFloat ?? settlement?.OpeningFloat ?? shiftContext?.openingCash ?? 0,
  );
  const cashSales = Number(settlement?.cashSales ?? settlement?.CashSales ?? 0);
  const cardSales = Number(settlement?.cardSales ?? settlement?.CardSales ?? 0);
  const transferSales = Number(settlement?.bankTransferSales ?? settlement?.BankTransferSales ?? 0);
  const roomChargeSales = Number(settlement?.roomChargeSales ?? settlement?.RoomChargeSales ?? 0);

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
    const validOrders = serverOrders.filter((o) => {
      const st = String(o?.status || '').toUpperCase();
      return st !== 'VOIDED' && st !== 'CANCELLED';
    });
    const revenue = Number(
      salesSummary?.totalSales ??
        validOrders.reduce((sum, o) => sum + Number(o?.total ?? o?.totalAmount ?? 0), 0),
    );
    const productsSold = validOrders.reduce((sum, o) => {
      const items = Array.isArray(o?.items) ? o.items : [];
      return sum + items.reduce((a: number, b: any) => a + Number(b?.quantity ?? 1), 0);
    }, 0);
    const unpaidCount = validOrders.filter((o) => {
      const ps = String(o?.paymentStatus || o?.status || '').toUpperCase();
      return ps === 'UNPAID' || ps === 'PARTIALLY_PAID' || ps === 'OPEN' || ps === 'SUBMITTED';
    }).length;
    const byMethod: Record<string, number> = {};
    if (salesSummary?.byMethod && typeof salesSummary.byMethod === 'object') {
      for (const [k, v] of Object.entries(salesSummary.byMethod)) {
        byMethod[k] = Number(v || 0);
      }
    } else if (settlement) {
      if (cashSales > 0) byMethod.CASH = cashSales;
      if (cardSales > 0) byMethod.CARD = cardSales;
      if (transferSales > 0) byMethod.BANK_TRANSFER = transferSales;
      if (roomChargeSales > 0) byMethod.ROOM_CHARGE = roomChargeSales;
    }
    return {
      revenue,
      txCount: Number(salesSummary?.orderCount ?? validOrders.length),
      productsSold,
      unpaidCount,
      byMethod,
    };
  }, [serverOrders, salesSummary, settlement, cashSales, cardSales, transferSales, roomChargeSales]);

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
    if (!sessionId || !shiftContext) {
      toast.error('Open a Pool POS cashier shift first (SQLite PosSession required).');
      setTab('shift');
      return;
    }
    setPayments([{ method: 'CASH', amount: cartTotal, reference: '' }]);
    setAllowPartial(false);
    setCheckoutOpen(true);
  };

  const paidSum = payments.reduce((sum, p) => sum + Math.max(0, Number(p.amount) || 0), 0);
  const balanceDue = Math.max(0, cartTotal - paidSum);
  const overpaid = paidSum > cartTotal + 0.01;

  const completeSale = async () => {
    if (cart.length === 0 || submitting) return;
    if (!sessionId || !shiftContext) {
      toast.error('No open Pool POS shift. Open a shift before processing sales.');
      return;
    }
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
      const enrichedPayments = payments
        .filter((p) => Number(p.amount) > 0)
        .map((p) => {
          const cls = classifyOfflinePaymentMethod(p.method);
          return {
            method: p.method,
            amount: Number(p.amount),
            reference: p.reference,
            label: cls.label,
          };
        });

      const res = await provider.pool.createSale({
        propertyId,
        outletId: poolOutletId || undefined,
        sessionId,
        folioId: selectedGuest?.folioId || null,
        notes: selectedGuest ? `Guest: ${selectedGuest.name}` : `Walk-In: ${customerName || 'Guest'}`,
        items: cart.map((l) => ({
          productId: l.kind === 'PRODUCT' ? l.refId : null,
          productName: l.name,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          total: l.unitPrice * l.quantity,
        })),
        payments: enrichedPayments.map((p) => ({
          method: p.method,
          amount: p.amount,
          reference: p.reference || null,
        })),
      });

      if (res?.success === false || res?.error) {
        toast.error(res?.error || 'Unable to record Pool POS sale in SQLite.');
        return;
      }

      const savedOrder = res?.data?.order ?? res?.data ?? {};
      const receiptNo =
        savedOrder?.orderNumber ||
        savedOrder?.OrderNumber ||
        `PL-${String(savedOrder?.id || Date.now()).slice(-6).toUpperCase()}`;

      setReceiptSale({
        receiptNo,
        createdAt: savedOrder?.createdAt || new Date().toISOString(),
        customerName: selectedGuest?.name || customerName || 'Walk-In Guest',
        roomNumber: selectedGuest?.roomNumber,
        items: [...cart],
        subtotal: cartTotal,
        total: Number(savedOrder?.total ?? cartTotal),
        payments: enrichedPayments,
        paidSum,
        balanceDue,
        cashierName: operatorName,
      });

      setCart([]);
      setSelectedGuest(null);
      setCustomerName('Walk-In Guest');
      setCheckoutOpen(false);
      await loadPoolWorkspace();
      toast.success(`Sale ${receiptNo} saved to SQLite & queued for SyncEngine`);
    } catch (err: any) {
      toast.error(err?.message || 'Unable to complete Pool POS sale');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenShift = async () => {
    setShiftBusy(true);
    try {
      const opening = Math.max(0, Number(openingCashInput) || 0);
      const res = await provider.pos.startSession({
        userId: operatorId,
        propertyId,
        deviceId,
        outletId: poolOutletId,
        openingCash: opening,
      });
      if (res?.error) throw new Error(res.error);
      const newSessionId = String(res?.data?.id ?? res?.data?.Id ?? '');
      if (!newSessionId) throw new Error('Desktop engine did not return a PosSession ID.');
      if (typeof window !== 'undefined') {
        localStorage.setItem(POS_SESSION_POINTER_KEY, newSessionId);
      }
      setSessionId(newSessionId);
      await loadShiftDetails(newSessionId);
      toast.success('Pool POS shift opened in SQLite & queued for sync.');
    } catch (err: any) {
      toast.error(err?.message || 'Unable to open Pool POS shift');
    } finally {
      setShiftBusy(false);
    }
  };

  const handleCashMovement = async (type: 'CASH_IN' | 'CASH_OUT') => {
    if (!sessionId) return;
    const amt = Number(cashMoveAmount) || 0;
    if (amt <= 0 || !cashMoveReason.trim()) {
      toast.error('Enter a valid amount and reason.');
      return;
    }
    setShiftBusy(true);
    try {
      const res = await provider.pos.createCashMovement(
        propertyId,
        sessionId,
        amt,
        type,
        type,
        cashMoveReason.trim(),
      );
      if (res?.error) throw new Error(res.error);
      setCashMoveAmount('');
      setCashMoveReason('');
      await loadShiftDetails(sessionId);
      toast.success(`${type === 'CASH_IN' ? 'Cash added' : 'Cash drop'} saved to SQLite & queued for sync.`);
    } catch (err: any) {
      toast.error(err?.message || 'Unable to record cash movement');
    } finally {
      setShiftBusy(false);
    }
  };

  const handleCloseShift = async () => {
    if (!sessionId) return;
    setShiftBusy(true);
    try {
      const actual = Math.max(0, Number(closingCashInput === '' ? expectedCash : closingCashInput) || 0);
      const res = await provider.pos.settleSession(sessionId, actual, operatorId);
      if (res?.error) throw new Error(res.error);
      const variance = actual - expectedCash;
      if (typeof window !== 'undefined') {
        localStorage.removeItem(POS_SESSION_POINTER_KEY);
      }
      setSessionId('');
      setShiftContext(null);
      setSettlement(null);
      setCashMovements([]);
      setClosingCashInput('');
      toast.success(`Shift settled in SQLite (Variance: ${formatCurrency(variance)}) & queued for sync.`);
    } catch (err: any) {
      toast.error(err?.message || 'Unable to close Pool POS shift');
    } finally {
      setShiftBusy(false);
    }
  };

  const handlePrintReceipt = async (sale: ReceiptView) => {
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
              Complete SQLite Sale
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
                Poolside Hospitality · SQLite Outbox &amp; PosSession Engine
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
              { label: 'Items Sold', value: String(dashboardMetrics.productsSold), icon: Package, color: 'text-emerald-300', sub: `${products.length} catalog items` },
              { label: 'Open / Unpaid', value: String(dashboardMetrics.unpaidCount), icon: Wallet, color: 'text-amber-300', sub: shiftContext ? 'SQLite Shift Open' : 'Shift Closed' },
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
                Payment Summary (SQLite)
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
                Cashier Shift Status (SQLite)
              </h3>
              {shiftContext ? (
                <div className="mt-4 space-y-2 text-xs">
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
                    Open PosSession
                  </span>
                  <p className="text-slate-300">Cashier: <strong className="text-white">{operatorName}</strong></p>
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
            {!shiftContext && (
              <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
                <span className="flex items-center gap-2 font-semibold">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  Open a Pool POS cashier shift before completing sales (required by SQLite PosSession).
                </span>
                <button
                  type="button"
                  onClick={() => setTab('shift')}
                  className="shrink-0 rounded-lg bg-amber-400 px-3 py-1.5 text-[11px] font-black text-slate-950"
                >
                  Open Shift
                </button>
              </div>
            )}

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
                  Sync once to download pool passes and poolside products into SQLite.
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

      {/* TAB 3: TRANSACTIONS (SQLite LocalPosOrders) */}
      {tab === 'orders' && (
        <div className="mx-auto max-w-6xl space-y-4 p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-black text-white">Pool POS Transactions (SQLite)</h2>
            <button
              type="button"
              onClick={() => void loadPoolWorkspace()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-slate-200"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
          {serverOrders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 p-12 text-center text-xs text-slate-400">
              No Pool POS orders recorded in SQLite yet today.
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.03]">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/[0.07] bg-black/20 text-[10px] uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Order</th>
                      <th className="px-4 py-3">Notes / Guest</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {serverOrders.map((o: any) => (
                      <tr key={o.id} className="hover:bg-white/[0.03]">
                        <td className="px-4 py-3 font-mono font-bold text-white">
                          {o.orderNumber || String(o.id).slice(0, 8)}
                        </td>
                        <td className="px-4 py-3 text-slate-300">
                          {o.notes || o.displayName || 'Walk-In Guest'}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${String(o.paymentStatus || '').toUpperCase() === 'PAID' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-200'}`}>
                            {o.paymentStatus || o.status || 'SUBMITTED'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-white">
                          {formatCurrency(Number(o.total ?? o.totalAmount ?? 0))}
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

      {/* TAB 4: SHIFT (SQLite LocalPosSession & LocalPosCashMovement) */}
      {tab === 'shift' && (
        <div className="mx-auto max-w-4xl space-y-6 p-6">
          {!shiftContext ? (
            <section className="rounded-3xl border border-sky-400/25 bg-white/[0.03] p-6">
              <h2 className="text-lg font-black text-white">Open Pool POS Shift (SQLite)</h2>
              <p className="mt-1 text-xs text-slate-400">
                Creates an authoritative SQLite <code className="text-sky-200">PosSession</code> and queues <code className="text-sky-200">POS_SESSION_STARTED</code> on <code className="text-sky-200">SyncEngine</code> — matching PMS POS.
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
                  disabled={shiftBusy}
                  onClick={() => void handleOpenShift()}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-400 to-teal-400 px-5 py-2.5 text-xs font-black uppercase tracking-wider text-slate-950 disabled:opacity-50"
                >
                  {shiftBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Open Shift
                </button>
              </div>
            </section>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <section className="rounded-3xl border border-sky-400/25 bg-white/[0.03] p-6 space-y-3 text-xs">
                <span className="inline-flex rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
                  Active SQLite PosSession
                </span>
                <p className="text-slate-300">Cashier: <strong className="text-white">{operatorName}</strong></p>
                <p className="text-slate-300">Opening Float: <strong className="text-white">{formatCurrency(openingFloat)}</strong></p>
                <p className="text-slate-300">Cash Sales: <strong className="text-emerald-300">{formatCurrency(cashSales)}</strong></p>
                <p className="text-slate-300">Card / Transfer: <strong className="text-white">{formatCurrency(cardSales + transferSales)}</strong></p>
                <p className="text-slate-300">Room Charges: <strong className="text-white">{formatCurrency(roomChargeSales)}</strong></p>
                <div className="border-t border-white/10 pt-3 flex justify-between text-sm font-black text-sky-300">
                  <span>Expected Cash</span>
                  <span>{formatCurrency(expectedCash)}</span>
                </div>
              </section>

              <section className="space-y-4">
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">Cash Movement (SQLite)</h3>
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
                    placeholder="Reason (e.g. Change float, cash drop)"
                    className="w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-xs text-white"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={shiftBusy}
                      onClick={() => void handleCashMovement('CASH_IN')}
                      className="flex-1 rounded-xl bg-emerald-500/20 border border-emerald-400/30 py-2 text-xs font-bold text-emerald-200 disabled:opacity-50"
                    >
                      Cash In
                    </button>
                    <button
                      type="button"
                      disabled={shiftBusy}
                      onClick={() => void handleCashMovement('CASH_OUT')}
                      className="flex-1 rounded-xl bg-rose-500/20 border border-rose-400/30 py-2 text-xs font-bold text-rose-200 disabled:opacity-50"
                    >
                      Cash Out
                    </button>
                  </div>
                </div>

                <div className="rounded-2xl border border-amber-400/25 bg-amber-500/[0.06] p-5 space-y-3">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-200">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Close &amp; Settle PosSession
                  </h3>
                  <input
                    type="number"
                    value={closingCashInput}
                    onChange={(e) => setClosingCashInput(e.target.value)}
                    placeholder={`Actual counted cash (${expectedCash})`}
                    className="w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-xs font-bold text-white"
                  />
                  <button
                    type="button"
                    disabled={shiftBusy}
                    onClick={() => void handleCloseShift()}
                    className="w-full rounded-xl bg-amber-400 py-2.5 text-xs font-black uppercase tracking-wider text-slate-950 disabled:opacity-50"
                  >
                    Settle &amp; Close Shift
                  </button>
                </div>
              </section>
            </div>
          )}

          {cashMovements.length > 0 && (
            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-3">
                Cash Drawer Movements (SQLite Audit)
              </h3>
              <div className="space-y-2 text-xs">
                {cashMovements.map((m: any) => (
                  <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-black/20 px-3.5 py-2">
                    <span className="font-bold text-white">{m.type}</span>
                    <span className="text-slate-300">{m.notes || m.reasonCode}</span>
                    <span className="font-bold text-sky-300">{formatCurrency(Number(m.amount || 0))}</span>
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
