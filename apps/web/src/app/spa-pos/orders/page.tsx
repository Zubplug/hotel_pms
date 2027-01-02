'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Clock,
  CreditCard,
  MapPin,
  Package,
  PauseCircle,
  Play,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Truck,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { resolveSpaWorkspaceAccess } from '@/lib/spa/workspace-access';
import { formatNaira } from '@/lib/spa/phase2-types';
import {
  encodeFulfillmentStatus,
  getFulfillmentBadgeMeta,
  getNextFulfillmentActions,
  parseOrderFulfillment,
  type SpaFulfillmentStatus,
} from '@/lib/spa/order-fulfillment';
import {
  SpaEmptyState,
  SpaPageHeader,
  SpaSectionCard,
} from '@/components/spa/admin/SpaAdminPrimitives';
import { SpaModal } from '@/components/spa/admin/SpaModal';
import { SpaSelect } from '@/components/spa/admin/SpaSelect';
import { PosReceiptModal } from '@/components/spa/pos/PosReceiptModal';
import type {
  HeldTransaction,
  PosPropertyInfo,
  RecentOrderRow,
} from '@/components/spa/pos/types';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

type OrderTab = 'ALL' | 'DELIVERY' | 'PICKUP' | 'UNPAID' | 'PARTIAL' | 'HELD' | 'COMPLETED' | 'REFUNDED';

const SETTLE_METHODS = [
  { value: 'CASH', label: 'Cash' },
  { value: 'POS', label: 'Card / POS Terminal' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'MOBILE_PAYMENT', label: 'Mobile Payment' },
];

export default function SpaPosOrdersPage() {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const { data: session } = useLodgeCoreSession();
  const access = useMemo(
    () => resolveSpaWorkspaceAccess(session?.user as any),
    [session?.user],
  );

  const [tab, setTab] = useState<OrderTab>('ALL');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [locationId, setLocationId] = useState('');
  const [locationName, setLocationName] = useState('Spa Terminal');
  const [property, setProperty] = useState<PosPropertyInfo | null>(null);
  const [shiftOpen, setShiftOpen] = useState<boolean>(true);
  const [orders, setOrders] = useState<RecentOrderRow[]>([]);
  const [heldOrders, setHeldOrders] = useState<HeldTransaction[]>([]);
  const [receiptOrder, setReceiptOrder] = useState<RecentOrderRow | null>(null);

  // Settle Balance modal
  const [settleOrder, setSettleOrder] = useState<RecentOrderRow | null>(null);
  const [settleMethod, setSettleMethod] = useState('CASH');
  const [settleAmount, setSettleAmount] = useState('');
  const [settleRef, setSettleRef] = useState('');
  const [settling, setSettling] = useState(false);

  // Refund / Void modal
  const [refundOrder, setRefundOrder] = useState<RecentOrderRow | null>(null);
  const [refundMode, setRefundMode] = useState<'REFUND' | 'VOID'>('REFUND');
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [refunding, setRefunding] = useState(false);
  const [fulfillingOrderId, setFulfillingOrderId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const initialTab = params.get('tab')?.toUpperCase() as OrderTab | undefined;
    if (initialTab && ['ALL', 'DELIVERY', 'PICKUP', 'UNPAID', 'PARTIAL', 'HELD', 'COMPLETED', 'REFUNDED'].includes(initialTab)) {
      setTab(initialTab);
    }
  }, []);

  const loadHeld = useCallback((locId: string) => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(`lodgecore_spa_pos_held_${locId || 'default'}`);
      const parsed = raw ? JSON.parse(raw) : [];
      setHeldOrders(Array.isArray(parsed) ? parsed : []);
    } catch {
      setHeldOrders([]);
    }
  }, []);

  const [hasLoaded, setHasLoaded] = useState(false);

  const loadOrders = useCallback(async (silent = false) => {
    const cacheKey = 'spa_pos_orders';
    type OrdersCache = {
      locationId: string;
      locationName: string;
      property: PosPropertyInfo | null;
      shiftOpen: boolean;
      orders: RecentOrderRow[];
    };
    const cached = !silent ? getSpaViewCache<OrdersCache>(cacheKey) : null;
    if (cached) {
      setLocationId(cached.locationId);
      setLocationName(cached.locationName);
      setProperty(cached.property);
      setShiftOpen(cached.shiftOpen);
      setOrders(cached.orders);
      loadHeld(cached.locationId);
      setHasLoaded(true);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    try {
      const [res, shiftRes] = await Promise.all([
        provider.spa.getPosWorkspace({}),
        provider.spa.getShiftOverview({}).catch(() => ({ data: null, error: null })),
      ]);
      if (res.error) {
        if (!silent && !cached) toast.error(res.error);
        return;
      }
      const ws = res.data ?? {};
      const locId = ws.location?.id || '';
      const locName = ws.location?.name || 'Spa Terminal';
      const prop = ws.property ?? null;
      const nextOrders = Array.isArray(ws.recentOrders) ? ws.recentOrders : [];
      const activeShift = shiftRes?.data?.activeShift;
      const nextShiftOpen = Boolean(
        activeShift && String(activeShift.status || '').toUpperCase() === 'OPEN',
      );
      setLocationId(locId);
      setLocationName(locName);
      setProperty(prop);
      setOrders(nextOrders);
      setShiftOpen(nextShiftOpen);
      loadHeld(locId);
      setHasLoaded(true);
      setSpaViewCache<OrdersCache>(cacheKey, {
        locationId: locId,
        locationName: locName,
        property: prop,
        shiftOpen: nextShiftOpen,
        orders: nextOrders,
      });
    } finally {
      if (!silent) setLoading(false);
    }
  }, [provider.spa, loadHeld]);

  useSpaPageLoading(loading && !hasLoaded);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const computePaid = (o: RecentOrderRow) =>
    (o.payments ?? [])
      .filter((p) => ['CONFIRMED', 'PAID'].includes(String(p.status || '').toUpperCase()))
      .reduce((s, p) => s + Number(p.amount || 0), 0);

  const filteredOrders = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders.filter((o) => {
      const st = String(o.status || '').toUpperCase();
      const ps = String(o.paymentStatus || '').toUpperCase();
      const f = parseOrderFulfillment(o.notes, o.fulfillmentStatus);
      if (tab === 'DELIVERY' && f.mode !== 'DELIVERY') return false;
      if (tab === 'PICKUP' && f.mode !== 'PICKUP') return false;
      if (tab === 'UNPAID' && ps !== 'UNPAID' && !(st !== 'VOIDED' && computePaid(o) === 0 && Number(o.total || 0) > 0)) {
        return false;
      }
      if (tab === 'PARTIAL' && ps !== 'PARTIALLY_PAID') return false;
      if (tab === 'COMPLETED' && (st === 'VOIDED' || ps !== 'PAID')) return false;
      if (tab === 'REFUNDED' && !['REFUNDED', 'VOIDED', 'PARTIALLY_REFUNDED'].includes(st) && ps !== 'REFUNDED') {
        return false;
      }
      if (!q) return true;
      return (
        String(o.orderNumber || '').toLowerCase().includes(q) ||
        String(o.displayName || '').toLowerCase().includes(q) ||
        String(f.deliveryAddress || '').toLowerCase().includes(q)
      );
    });
  }, [orders, tab, query]);

  const handleFulfillmentUpdate = async (order: RecentOrderRow, nextStatus: SpaFulfillmentStatus) => {
    setFulfillingOrderId(order.id);
    const res = await provider.spa.updateOrderFulfillment({
      orderId: order.id,
      fulfillmentStatus: nextStatus,
    });
    setFulfillingOrderId(null);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    const nextNotes = res.data?.notes ?? encodeFulfillmentStatus(order.notes, nextStatus);
    setOrders((prev) =>
      prev.map((row) =>
        row.id === order.id ? { ...row, notes: nextNotes, fulfillmentStatus: nextStatus } : row,
      ),
    );
    const meta = getFulfillmentBadgeMeta(nextStatus);
    toast.success(
      isDesktopMode
        ? `${order.orderNumber}: ${meta.label} (saved offline & queued for Cloud sync)`
        : `${order.orderNumber}: ${meta.label}`,
    );
  };

  const deleteHeld = (id: string) => {
    const next = heldOrders.filter((h) => h.id !== id);
    setHeldOrders(next);
    try {
      window.localStorage.setItem(
        `lodgecore_spa_pos_held_${locationId || 'default'}`,
        JSON.stringify(next),
      );
      toast.success('Held cart discarded');
    } catch {
      // ignore storage errors
    }
  };

  const openSettle = (o: RecentOrderRow) => {
    if (!shiftOpen) {
      toast.error('Open a cashier shift before collecting balance payments.');
      return;
    }
    const due = Math.max(0, Number(o.total || 0) - computePaid(o));
    setSettleOrder(o);
    setSettleMethod('CASH');
    setSettleAmount(due > 0 ? String(due) : '');
    setSettleRef('');
  };

  const submitSettle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleOrder) return;
    const amt = Number(settleAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error('Enter a valid amount');
      return;
    }
    setSettling(true);
    const res = await provider.spa.mutateSetup('pos/settle', 'POST', {
      orderId: settleOrder.id,
      payments: [{ method: settleMethod, amount: amt, reference: settleRef.trim() || null }],
    });
    setSettling(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Balance payment recorded');
    setSettleOrder(null);
    await loadOrders(true);
  };

  const openRefund = (o: RecentOrderRow) => {
    setRefundOrder(o);
    setRefundMode('REFUND');
    setRefundAmount(String(Number(o.total || 0)));
    setRefundReason('');
  };

  const submitRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundOrder) return;
    if (refundReason.trim().length < 3) {
      toast.error('Enter a brief reason (min 3 characters)');
      return;
    }
    setRefunding(true);
    const res = await provider.spa.refundPosOrder({
      orderId: refundOrder.id,
      mode: refundMode,
      reason: refundReason.trim(),
      ...(refundMode === 'REFUND' && Number(refundAmount) > 0
        ? { amount: Number(refundAmount) }
        : {}),
    });
    setRefunding(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(refundMode === 'VOID' ? 'Transaction voided' : 'Refund recorded');
    setRefundOrder(null);
    await loadOrders(true);
  };

  const tabs: Array<{ id: OrderTab; label: string; count?: number }> = [
    { id: 'ALL', label: 'All', count: orders.length },
    {
      id: 'DELIVERY',
      label: 'Delivery',
      count: orders.filter((o) => parseOrderFulfillment(o.notes, o.fulfillmentStatus).mode === 'DELIVERY').length,
    },
    {
      id: 'PICKUP',
      label: 'Pickup',
      count: orders.filter((o) => parseOrderFulfillment(o.notes, o.fulfillmentStatus).mode === 'PICKUP').length,
    },
    {
      id: 'UNPAID',
      label: 'Unpaid',
      count: orders.filter((o) => String(o.paymentStatus || '').toUpperCase() === 'UNPAID').length,
    },
    {
      id: 'PARTIAL',
      label: 'Partial',
      count: orders.filter((o) => String(o.paymentStatus || '').toUpperCase() === 'PARTIALLY_PAID').length,
    },
    { id: 'HELD', label: 'Held Carts', count: heldOrders.length },
    {
      id: 'COMPLETED',
      label: 'Paid',
      count: orders.filter((o) => String(o.paymentStatus || '').toUpperCase() === 'PAID').length,
    },
    { id: 'REFUNDED', label: 'Refunds / Voids' },
  ];

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5 overflow-x-hidden">
      <SpaPageHeader
        eyebrow="Cashier Ledger"
        title="Orders, Bills & Receipts"
        description="Collect unpaid balances, manage held carts, reprint receipts, and process authorized refunds or voids."
        actions={
          <div className="flex items-center gap-2">
            <Link
              href="/spa-pos/register"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-500 px-4 text-xs font-bold text-[#041410]"
            >
              <CreditCard className="h-3.5 w-3.5" />
              New Sale
            </Link>
          </div>
        }
      />

      {/* Tabs & Search */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                tab === t.id
                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                  : 'border-white/[0.08] bg-[#0c1624] text-slate-400 hover:text-white'
              }`}
            >
              <span>{t.label}</span>
              {typeof t.count === 'number' && (
                <span className="rounded-md bg-white/[0.07] px-1.5 py-0.5 text-[10px] text-slate-200">
                  {t.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {tab !== 'HELD' && (
          <div className="relative w-full lg:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search receipt # or customer…"
              className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#0c1624] pl-9 pr-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-emerald-400/50"
            />
          </div>
        )}
      </div>

      {/* Held Carts View */}
      {tab === 'HELD' ? (
        <SpaSectionCard
          title={`Held Carts (${heldOrders.length})`}
          subtitle="Paused carts stored locally on this POS terminal."
          icon={PauseCircle}
        >
          {heldOrders.length === 0 ? (
            <SpaEmptyState
              compact
              icon={PauseCircle}
              title="No held carts on this terminal"
              description="Pause a sale inside the POS Register to recall it here."
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {heldOrders.map((h) => (
                <div
                  key={h.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#08111e] p-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-white">
                          {h.customerName || 'Walk-In Guest'}
                        </p>
                        <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-slate-400">
                          <Clock className="h-3 w-3" />
                          {new Date(h.heldAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}{' '}
                          · {h.cart.reduce((s, c) => s + c.quantity, 0)} item(s)
                        </p>
                      </div>
                      <span className="shrink-0 text-sm font-bold text-[#e5c176]">
                        {formatNaira(h.total)}
                      </span>
                    </div>
                    <div className="mt-3 space-y-1 border-t border-white/[0.06] pt-2 text-[11px] text-slate-300">
                      {h.cart.slice(0, 4).map((c) => (
                        <div key={c.key} className="flex justify-between gap-2">
                          <span className="truncate">
                            {c.quantity}× {c.name}
                          </span>
                          <span className="shrink-0 text-slate-400">
                            {formatNaira(c.quantity * c.unitPrice)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Link
                      href="/spa-pos/register"
                      className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 text-xs font-bold text-[#041410]"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Open in Register
                    </Link>
                    <button
                      type="button"
                      onClick={() => deleteHeld(h.id)}
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
                      title="Discard held cart"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SpaSectionCard>
      ) : (
        <SpaSectionCard title={`Transactions (${filteredOrders.length})`} icon={Receipt}>
          {loading && !hasLoaded ? (
            <SpaContentSkeleton variant="table" rows={6} />
          ) : filteredOrders.length === 0 ? (
            <SpaEmptyState
              compact
              icon={Receipt}
              title="No matching transactions"
              description="Try a different status filter or search query."
            />
          ) : (
            <div className="space-y-2.5">
              {filteredOrders.map((o) => {
                const total = Number(o.total || 0);
                const paid = computePaid(o);
                const due = Math.max(0, total - paid);
                const st = String(o.status || '').toUpperCase();
                const ps = String(o.paymentStatus || (due > 0.5 ? 'UNPAID' : 'PAID')).toUpperCase();
                const isVoided = st === 'VOIDED' || ps === 'VOIDED';
                const badgeClass =
                  ps === 'PAID' && !isVoided
                    ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                    : isVoided || ps === 'REFUNDED'
                      ? 'border-rose-400/30 bg-rose-500/10 text-rose-300'
                      : 'border-amber-400/30 bg-amber-500/10 text-amber-200';

                const f = parseOrderFulfillment(o.notes, o.fulfillmentStatus);
                const fMeta = f.isOnlineOrder ? getFulfillmentBadgeMeta(f.status) : null;
                const fActions = f.isOnlineOrder && !isVoided ? getNextFulfillmentActions(f.mode, f.status) : [];
                const isUpdatingF = fulfillingOrderId === o.id;

                return (
                  <div
                    key={o.id}
                    className="flex min-w-0 flex-col gap-3 rounded-xl border border-white/[0.07] bg-[#08111e] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-white">
                          {o.orderNumber}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${badgeClass}`}
                        >
                          {isVoided ? 'VOIDED' : ps.replace(/_/g, ' ')}
                        </span>
                        {f.mode === 'DELIVERY' && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-indigo-400/35 bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold uppercase text-indigo-200">
                            <Truck className="h-3 w-3" /> Delivery
                          </span>
                        )}
                        {f.mode === 'PICKUP' && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-teal-400/35 bg-teal-500/15 px-2 py-0.5 text-[10px] font-bold uppercase text-teal-200">
                            <Package className="h-3 w-3" /> Pickup
                          </span>
                        )}
                        {fMeta && (
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${fMeta.badgeClass}`}>
                            {fMeta.label}
                          </span>
                        )}
                        <span className="text-[11px] text-slate-400">
                          {new Date(o.createdAt).toLocaleString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="truncate text-xs text-slate-300">
                        {o.displayName || 'Walk-In Guest'} ·{' '}
                        <span className="text-slate-400">
                          {o.items?.length || 0} item(s)
                        </span>
                      </p>
                      {f.deliveryAddress && (
                        <p className="flex items-start gap-1.5 text-[11px] text-indigo-200/90">
                          <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-indigo-300" />
                          <span className="break-words">
                            {f.deliveryAddress}
                            {f.zone ? ` · ${f.zone}` : ''}
                            {f.deliveryFee && f.deliveryFee > 0 ? ` (${formatNaira(f.deliveryFee)} fee)` : ''}
                          </span>
                        </p>
                      )}
                      <div className="flex flex-wrap gap-3 text-[11px]">
                        <span className="text-slate-400">
                          Total: <strong className="text-white">{formatNaira(total)}</strong>
                        </span>
                        <span className="text-emerald-300">
                          Paid: <strong>{formatNaira(paid)}</strong>
                        </span>
                        {due > 0.5 && !isVoided && (
                          <span className="text-amber-300">
                            Due: <strong>{formatNaira(due)}</strong>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {fActions.map((act) => (
                        <button
                          key={act.status}
                          type="button"
                          disabled={isUpdatingF}
                          onClick={() => void handleFulfillmentUpdate(o, act.status)}
                          className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition disabled:opacity-40 ${
                            act.style === 'primary'
                              ? 'bg-gradient-to-r from-indigo-500 to-teal-500 font-bold text-white hover:brightness-110'
                              : 'border border-white/12 bg-white/[0.05] text-slate-200 hover:bg-white/[0.1]'
                          }`}
                        >
                          {f.mode === 'DELIVERY' ? <Truck className="h-3.5 w-3.5" /> : <Package className="h-3.5 w-3.5" />}
                          {isUpdatingF ? 'Updating…' : act.label}
                        </button>
                      ))}
                      {due > 0.5 && !isVoided && !isDesktopMode && (
                        <button
                          type="button"
                          onClick={() => openSettle(o)}
                          className="inline-flex h-9 items-center gap-1 rounded-xl bg-emerald-500 px-3 text-xs font-bold text-[#041410] hover:bg-emerald-400"
                        >
                          <CreditCard className="h-3.5 w-3.5" />
                          Collect Balance
                        </button>
                      )}
                      {access.canRefund && !isVoided && (
                        <button
                          type="button"
                          onClick={() => openRefund(o)}
                          className="inline-flex h-9 items-center gap-1 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 text-xs font-semibold text-rose-200 hover:bg-rose-500/20"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Refund
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setReceiptOrder(o)}
                        className="inline-flex h-9 items-center gap-1 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 text-xs font-semibold text-slate-200 hover:bg-white/[0.09]"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        Receipt
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SpaSectionCard>
      )}

      {/* Settle Balance Modal */}
      <SpaModal
        open={Boolean(settleOrder)}
        onOpenChange={(open) => !open && setSettleOrder(null)}
        eyebrow={settleOrder?.orderNumber || 'Balance Collection'}
        title="Collect Outstanding Balance"
        maxWidth="max-w-md"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setSettleOrder(null)}
              className="h-10 rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="settle-balance-form"
              disabled={settling}
              className="h-10 rounded-xl bg-emerald-500 px-5 text-xs font-bold text-[#041410] disabled:opacity-50"
            >
              {settling ? 'Recording…' : 'Record Payment'}
            </button>
          </div>
        }
      >
        <form id="settle-balance-form" onSubmit={submitSettle} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Payment Method
            </label>
            <SpaSelect
              value={settleMethod}
              onValueChange={setSettleMethod}
              options={SETTLE_METHODS}
              searchable={false}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Amount (₦)
            </label>
            <input
              type="number"
              min={1}
              step="0.01"
              required
              value={settleAmount}
              onChange={(e) => setSettleAmount(e.target.value)}
              className="h-10 w-full rounded-xl border border-white/[0.11] bg-[#0c1624] px-3 text-sm text-white outline-none focus:border-emerald-400/60"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Reference (Optional)
            </label>
            <input
              value={settleRef}
              onChange={(e) => setSettleRef(e.target.value)}
              placeholder="POS slip / transfer ref"
              className="h-10 w-full rounded-xl border border-white/[0.11] bg-[#0c1624] px-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-emerald-400/60"
            />
          </div>
        </form>
      </SpaModal>

      {/* Refund / Void Modal */}
      <SpaModal
        open={Boolean(refundOrder)}
        onOpenChange={(open) => !open && setRefundOrder(null)}
        eyebrow={refundOrder?.orderNumber || 'Authorized Adjustment'}
        title="Refund or Void Transaction"
        subtitle="Creates an audited reversal record without deleting the original sale."
        maxWidth="max-w-md"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRefundOrder(null)}
              className="h-10 rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="refund-order-form"
              disabled={refunding}
              className="h-10 rounded-xl bg-rose-500 px-5 text-xs font-bold text-white disabled:opacity-50"
            >
              {refunding ? 'Submitting…' : refundMode === 'VOID' ? 'Void Order' : 'Process Refund'}
            </button>
          </div>
        }
      >
        <form id="refund-order-form" onSubmit={submitRefund} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {(['REFUND', 'VOID'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setRefundMode(m)}
                className={`h-10 rounded-xl border text-xs font-semibold ${
                  refundMode === m
                    ? 'border-rose-400/40 bg-rose-500/20 text-rose-200'
                    : 'border-white/[0.08] bg-[#0c1624] text-slate-400'
                }`}
              >
                {m === 'REFUND' ? 'Refund' : 'Void Order'}
              </button>
            ))}
          </div>
          {refundMode === 'REFUND' && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Refund Amount (₦)
              </label>
              <input
                type="number"
                min={1}
                step="0.01"
                value={refundAmount}
                onChange={(e) => setRefundAmount(e.target.value)}
                className="h-10 w-full rounded-xl border border-white/[0.11] bg-[#0c1624] px-3 text-sm text-white outline-none focus:border-rose-400/60"
              />
            </div>
          )}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Reason (Required for Audit Trail)
            </label>
            <textarea
              required
              rows={3}
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="Explain why this transaction is being refunded or voided…"
              className="w-full rounded-xl border border-white/[0.11] bg-[#0c1624] p-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-rose-400/60"
            />
          </div>
        </form>
      </SpaModal>

      <PosReceiptModal
        order={receiptOrder}
        property={property}
        locationName={locationName}
        isDesktopMode={isDesktopMode}
        onClose={() => setReceiptOrder(null)}
      />
    </div>
  );
}
